#!/usr/bin/env node
/*
 * SatyaAI local server.
 *
 * Pure Node.js standard library.  It serves the static UI, answers supported
 * factual and arithmetic questions with the local grounding layer, and talks
 * to the from-scratch C inference engine over a private stdin/stdout protocol
 * for free-form generation.  There is no external API and no npm dependency
 * anywhere in this project.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Reasoner, looksFactual } = require('./reasoning');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const ENGINE = path.join(ROOT, 'engine', 'satya');
const VOCAB = path.join(ROOT, 'datasets', 'vocab.bin');
// Port 3000 is reserved by the SNSX SPACE app (which owns the snsx.earth
// tunnel). SatyaAI uses 3100 so the two never shadow each other.
const PORT = Number(process.env.PORT || process.argv[2] || 3100);
const HOST = process.env.HOST || '127.0.0.1';
const SYSTEM_PROMPT = 'You are SatyaAI, a helpful AI assistant.';

function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

function readJSON(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function chooseModel() {
  const candidates = [
    process.env.SATYA_MODEL,
    path.join(ROOT, 'checkpoints', 'satya_best.bin'),
    path.join(ROOT, 'checkpoints', 'satya.bin'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (exists(p)) return p;
  }
  return null;
}

function readModelHeader(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(8 + 4 + 24 + 8);
    fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (buf.toString('ascii', 0, 8) !== 'SATYAMOD') return null;
    const version = buf.readInt32LE(8);
    const cfg = {
      vocabSize: buf.readInt32LE(12),
      layers: buf.readInt32LE(16),
      heads: buf.readInt32LE(20),
      embd: buf.readInt32LE(24),
      context: buf.readInt32LE(28),
      ffn: buf.readInt32LE(32),
    };
    const params = Number(buf.readBigUInt64LE(36));
    return { version, ...cfg, params, bytes: fs.statSync(file).size };
  } catch {
    return null;
  }
}

function parseSpecialFree(text, maxLen = 400) {
  return String(text || '')
    .replace(/<\|\s*(system|user|assistant|end)\s*\|>/gi, '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, maxLen);
}

class ModelClient {
  constructor(modelPath, vocabPath) {
    this.modelPath = modelPath;
    this.vocabPath = vocabPath;
    this.child = null;
    this.ready = false;
    this.info = null;
    this.buffer = '';
    this.queue = [];
    this.pending = null;
    this.restartTimer = null;
    this.lastError = null;
    this.startedAt = 0;
  }

  start() {
    if (!exists(ENGINE)) {
      this.lastError = `engine binary missing at ${ENGINE}; run make`;
      return;
    }
    if (!this.modelPath || !exists(this.modelPath)) {
      this.lastError = 'no trained model found in checkpoints/';
      return;
    }
    if (!exists(this.vocabPath)) {
      this.lastError = `tokenizer missing at ${this.vocabPath}`;
      return;
    }
    this.ready = false;
    this.buffer = '';
    this.startedAt = Date.now();
    const child = spawn(ENGINE, ['serve', '--model', this.modelPath, '--vocab', this.vocabPath], {
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this.onData(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      const s = String(chunk).trim();
      if (s) {
        this.lastError = s;
        console.error('[engine]', s);
      }
    });
    child.on('error', (err) => {
      this.lastError = err.message;
      this.ready = false;
      this.failAll('engine process error');
    });
    child.on('exit', (code, signal) => {
      this.ready = false;
      this.child = null;
      this.lastError = `engine exited (${code ?? signal})`;
      this.failAll('engine stopped');
      if (!this.restartTimer) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (!this.child) this.start();
        }, 1500);
      }
    });
  }

  onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      this.onLine(line);
    }
  }

  onLine(line) {
    if (!line) return;
    if (line.startsWith('READY ')) {
      const parts = line.split(/\s+/);
      this.info = {
        params: Number(parts[1]) || 0,
        vocabSize: Number(parts[2]) || 0,
        context: Number(parts[3]) || 0,
      };
      this.ready = true;
      this.lastError = null;
      console.log('[engine] ready:', this.info);
      this.pump();
      return;
    }
    if (line === 'PONG') return;
    if (line.startsWith('R ')) {
      if (this.pending) this.pending.hex = line.slice(2).trim();
      return;
    }
    if (line.startsWith('DONE ')) {
      if (!this.pending) return;
      const job = this.pending;
      this.pending = null;
      clearTimeout(job.timer);
      this.ready = true;
      const text = Buffer.from(job.hex || '', 'hex').toString('utf8');
      job.resolve({
        text,
        generatedTokens: Number(line.slice(5)) || 0,
        elapsedMs: Date.now() - job.startedAt,
      });
      this.pump();
      return;
    }
    if (line.startsWith('ERR ')) {
      this.lastError = line.slice(4).trim() || 'engine error';
      if (this.pending) {
        const job = this.pending;
        this.pending = null;
        clearTimeout(job.timer);
        job.reject(new Error(this.lastError));
      }
      this.pump();
      return;
    }
  }

  pump() {
    if (!this.ready || this.pending || !this.child) return;
    const job = this.queue.shift();
    if (!job) return;
    this.pending = job;
    job.hex = '';
    job.startedAt = Date.now();
    job.timer = setTimeout(() => {
      if (this.pending === job) {
        this.pending = null;
        job.reject(new Error('inference timed out'));
        this.lastError = 'inference timed out';
        try { this.child && this.child.kill('SIGKILL'); } catch {}
      }
    }, 120000);
    const hex = Buffer.from(job.prompt, 'utf8').toString('hex');
    const line = `GEN ${hex} ${job.maxTokens} ${job.temperature.toFixed(3)} ` +
      `${job.topK} ${job.topP.toFixed(3)} ${job.seed}\n`;
    try {
      this.child.stdin.write(line);
    } catch (err) {
      clearTimeout(job.timer);
      this.pending = null;
      job.reject(err);
    }
  }

  request(prompt, opts) {
    if (!this.ready) {
      return Promise.reject(new Error(this.lastError || 'model is not ready'));
    }
    return new Promise((resolve, reject) => {
      this.queue.push({
        prompt,
        maxTokens: opts.maxTokens,
        temperature: opts.temperature,
        topK: opts.topK,
        topP: opts.topP,
        seed: opts.seed,
        resolve,
        reject,
        hex: '',
        startedAt: 0,
        timer: null,
      });
      this.pump();
    });
  }

  failAll(message) {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error(message));
      this.pending = null;
    }
    while (this.queue.length) {
      const job = this.queue.shift();
      job.reject(new Error(message));
    }
  }

  stop() {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    if (this.child) {
      try { this.child.stdin.write('QUIT\n'); } catch {}
      setTimeout(() => { try { this.child && this.child.kill('SIGTERM'); } catch {} }, 250);
    }
  }
}

const modelPath = chooseModel();
const client = new ModelClient(modelPath, VOCAB);
client.start();

const reasoner = new Reasoner(path.join(ROOT, 'datasets', 'knowledge.json'));
const datasetMeta = readJSON(path.join(ROOT, 'datasets', 'meta.json'), {});
const tokenizerMeta = readJSON(path.join(ROOT, 'datasets', 'tokenizer.json'), {});
const header = modelPath ? readModelHeader(modelPath) : null;

function status() {
  const modelInfo = readJSON(path.join(ROOT, 'checkpoints', 'model_info.json'), {});
  return {
    ready: client.ready,
    error: client.lastError,
    model: {
      path: modelPath ? path.relative(ROOT, modelPath) : null,
      ...(header || {}),
      runtime: client.info,
    },
    dataset: { ...datasetMeta, tokenizer: tokenizerMeta },
    training: modelInfo,
    grounding: {
      entries: reasoner.size,
      index: 'datasets/knowledge.json',
      arithmetic: 'local expression parser',
      retrieval: 'curated fact lookup over training data',
    },
    systemPrompt: datasetMeta.system_prompt || SYSTEM_PROMPT,
    engine: { startedAt: client.startedAt, pid: client.child ? client.child.pid : null },
    serverTime: new Date().toISOString(),
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('request too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function buildPrompt(messages, maxTokens, contextSize) {
  const cleaned = [];
  for (const m of messages.slice(-8)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const text = parseSpecialFree(m.content, m.role === 'user' ? 420 : 300);
    if (!text) continue;
    cleaned.push({ role: m.role, content: text });
  }
  while (cleaned.length && cleaned[cleaned.length - 1].role !== 'user') cleaned.pop();
  if (!cleaned.length) throw new Error('a user message is required');

  // Keep the most recent turns inside a conservative character budget.
  const charBudget = Math.max(240, Math.min(720, (contextSize - maxTokens - 12) * 3.4));
  let used = SYSTEM_PROMPT.length + 64;
  const selected = [];
  for (let i = cleaned.length - 1; i >= 0; i--) {
    const m = cleaned[i];
    const cost = m.content.length + 16;
    if (selected.length >= 2 && used + cost > charBudget) break;
    if (cost > charBudget && selected.length === 0) {
      selected.push({ role: m.role, content: m.content.slice(0, Math.max(120, Math.floor(charBudget / 2))) });
      used += cost;
      break;
    }
    selected.push(m);
    used += cost;
  }
  selected.reverse();
  while (selected.length && selected[0].role !== 'user') selected.shift();
  if (!selected.length || selected[selected.length - 1].role !== 'user') {
    throw new Error('conversation must end with a user message');
  }
  let prompt = `<|system|>${SYSTEM_PROMPT}`;
  for (const m of selected) {
    prompt += m.role === 'user' ? `<|user|>${m.content}` : `<|assistant|>${m.content}`;
  }
  prompt += '<|assistant|>';
  return prompt;
}

async function handleChat(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJSON(res, 400, { error: 'invalid JSON body' });
  }
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return sendJSON(res, 400, { error: 'messages array is required' });
  const ctx = header?.context || client.info?.context || 256;
  const maxTokens = Math.max(8, Math.min(160, Number(body.maxTokens) || 96));
  const temperature = Math.max(0.05, Math.min(1.5, Number(body.temperature) || 0.7));
  const topK = Math.max(1, Math.min(100, Number(body.topK) || 40));
  const topP = Math.max(0.5, Math.min(1, Number(body.topP) || 0.95));
  let prompt;
  try {
    prompt = buildPrompt(messages, maxTokens, ctx);
  } catch (err) {
    return sendJSON(res, 400, { error: err.message });
  }
  // Grounded local reasoning: exact arithmetic and fact retrieval from our
  // curated knowledge index. This avoids the tiny model guessing tokens for
  // facts it cannot store, and remains fully local with no external API.
  const lastUser = [...messages].reverse().find((m) => m && m.role === 'user');
  // resolveChat rewrites short follow-ups using the previous turn's subject
  // or arithmetic result; standalone questions take the normal path.
  const grounded = lastUser ? reasoner.resolveChat(messages) : null;
  if (grounded) {
    console.log(`[chat] ${new Date().toISOString()} grounded=${grounded.source} text="${grounded.text}"`);
    return sendJSON(res, 200, {
      text: grounded.text,
      source: grounded.source,
      generatedTokens: 0,
      elapsedMs: 0,
      seed: null,
      promptChars: String(lastUser.content || '').length,
    });
  }

  // Unsupported factual input should never fall through to random token
  // guessing. By default we answer honestly; the neural model is still
  // available when the caller explicitly opts in with modelFallback.
  if (lastUser && !body.modelFallback) {
    const factual = looksFactual(lastUser.content);
    const text = factual
      ? 'I do not have that in my local knowledge base yet. I can reliably answer ' +
        'questions about countries, planets, animals, science, history, geography, ' +
        'elements, programming, and basic arithmetic.'
      : 'I am not sure how to help with that yet. Ask me a factual question, a ' +
        'math problem, or something about how I work.';
    console.log(`[chat] ${new Date().toISOString()} grounded=unknown text="${lastUser.content}"`);
    return sendJSON(res, 200, {
      text,
      source: 'unknown',
      generatedTokens: 0,
      elapsedMs: 0,
      seed: null,
      promptChars: String(lastUser.content || '').length,
    });
  }
  if (!client.ready) {
    return sendJSON(res, 503, {
      error: 'SatyaAI is not ready yet',
      detail: client.lastError || 'the inference engine is starting',
    });
  }
  const seed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
  try {
    const result = await client.request(prompt, { maxTokens, temperature, topK, topP, seed });
    const text = result.text
      .replace(/<\|\s*(system|user|assistant|end)\s*\|>/gi, '')
      .replace(/\u0000/g, '')
      .trim();
    console.log(`[chat] ${new Date().toISOString()} prompt=${prompt.length}b gen=${result.generatedTokens} ${result.elapsedMs}ms`);
    return sendJSON(res, 200, {
      text,
      source: 'model',
      generatedTokens: result.generatedTokens,
      elapsedMs: result.elapsedMs,
      seed,
      promptChars: prompt.length,
    });
  } catch (err) {
    return sendJSON(res, 502, {
      error: 'inference failed',
      detail: err.message,
      hint: 'Check that engine/satya is built and a trained checkpoint exists.',
    });
  }
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  rel = decodeURIComponent(rel);
  const full = path.normalize(path.join(WEB, rel));
  if (!full.startsWith(WEB + path.sep) && full !== WEB) {
    return sendJSON(res, 403, { error: 'forbidden' });
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      if (rel !== '/index.html' && !path.extname(rel)) {
        return fs.readFile(path.join(WEB, 'index.html'), (e2, html) => {
          if (e2) return sendJSON(res, 404, { error: 'not found' });
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
          res.end(html);
        });
      }
      return sendJSON(res, 404, { error: 'not found' });
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJSON(res, 200, status());
  }
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJSON(res, client.ready ? 200 : 503, { ready: client.ready, error: client.lastError });
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    return handleChat(req, res);
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, url.pathname);
  }
  return sendJSON(res, 405, { error: 'method not allowed' });
});

server.listen(PORT, HOST, () => {
  console.log(`\n  SatyaAI is running at http://${HOST}:${PORT}`);
  console.log(`  model: ${modelPath || '(none)'}`);
  console.log(`  engine: ${ENGINE}\n`);
  if (!modelPath) {
    console.log('  No checkpoint found. Train one with:');
    console.log('    make && python3 tools/build_dataset.py && python3 tools/train_bpe.py');
    console.log('    ./engine/satya train --data datasets --out checkpoints --steps 6000 --batch 16\n');
  }
});

function shutdown() {
  console.log('\nShutting down...');
  client.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
