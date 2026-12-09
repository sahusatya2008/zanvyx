#!/usr/bin/env node
/*
 * SatyaAI math tutor server.
 *
 * Pure Node.js standard library. It serves the static UI and answers
 * mathematics requests with the local symbolic/numeric engine in ./math.
 * A small from-scratch transformer is still available as an explicit,
 * opt-in fallback for inputs the solvers decline; it is never used to
 * manufacture a math answer and is off by default.
 *
 * There is no external API and no npm dependency anywhere in this project.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const M = require('./math');

const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const ENGINE = path.join(ROOT, 'engine', 'satya');
const VOCAB = path.join(ROOT, 'datasets', 'vocab.bin');
// Port 3000 is reserved by the SNSX SPACE app (which owns the snsx.earth
// tunnel). SatyaAI Math uses 3100 so the two never shadow each other.
const PORT = Number(process.env.PORT || process.argv[2] || 3100);
const HOST = process.env.HOST || '127.0.0.1';
const SYSTEM_PROMPT =
  process.env.SATYA_SYSTEM ||
  'You are SatyaAI, a mathematics tutor. Answer with a short, clear mathematical response.';

const SESSION_TTL_MS = 1000 * 60 * 60 * 6;
const MAX_SESSIONS = 5000;

function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

function readJSON(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function chooseModel() {
  const candidates = [
    process.env.SATYA_MODEL,
    path.join(ROOT, 'checkpoints', 'satya_math_best.bin'),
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

const datasetMeta = readJSON(path.join(ROOT, 'datasets', 'meta.json'), {});
const tokenizerMeta = readJSON(path.join(ROOT, 'datasets', 'tokenizer.json'), {});
const header = modelPath ? readModelHeader(modelPath) : null;

/* ------------------------------------------------------------------ */
/* conversation state                                                  */
/* ------------------------------------------------------------------ */

// Each conversation remembers its last solved problem and how many steps
// have been revealed, so "next step", "step 3", "explain", and "show all"
// work without the client having to resend the solution.
const sessions = new Map();

function sessionKey(value) {
  const s = String(value == null ? '' : value).trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(s)) return null;
  return s;
}

function getSession(id) {
  const key = sessionKey(id);
  if (!key) return null;
  const session = sessions.get(key);
  if (!session) return null;
  if (Date.now() - session.updatedAt > SESSION_TTL_MS) {
    sessions.delete(key);
    return null;
  }
  return session;
}

function createSession(requestedId) {
  const id = sessionKey(requestedId) || crypto.randomUUID();
  const existing = sessions.get(id);
  if (existing) return existing;
  const session = { id, last: null, cursor: 0, updatedAt: Date.now() };
  sessions.set(id, session);
  if (sessions.size > MAX_SESSIONS) {
    // Drop the least recently used sessions; the map is small in practice.
    const ordered = [...sessions.values()].sort((a, b) => a.updatedAt - b.updatedAt);
    for (let i = 0; i < ordered.length - MAX_SESSIONS; i++) sessions.delete(ordered[i].id);
  }
  return session;
}

function touch(session) {
  session.updatedAt = Date.now();
}

function status() {
  const modelInfo = readJSON(path.join(ROOT, 'checkpoints', 'model_info.json'), {});
  return {
    product: 'SatyaAI Math',
    ready: true,
    architecture: 'deterministic math engine + optional local transformer',
    math: {
      engine: 'local symbolic and numeric solvers',
      deterministic: true,
      capabilities: M.CAPABILITIES,
      followUps: ['next step', 'step N', 'explain', 'show all', 'hint', 'answer', 'check', 'another method'],
    },
    model: {
      path: modelPath ? path.relative(ROOT, modelPath) : null,
      ready: client.ready,
      error: client.lastError,
      role: 'optional fallback for non-math conversation; never the source of a math answer',
      fallbackDefault: false,
      ...(header || {}),
      runtime: client.info,
    },
    dataset: { ...datasetMeta, tokenizer: tokenizerMeta },
    training: modelInfo,
    sessions: sessions.size,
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

/* ------------------------------------------------------------------ */
/* prompt building (fallback only)                                     */
/* ------------------------------------------------------------------ */

function buildPrompt(messages, maxTokens, contextSize) {
  const cleaned = [];
  for (const m of messages.slice(-4)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const text = parseSpecialFree(m.content, m.role === 'user' ? 420 : 260);
    if (!text) continue;
    cleaned.push({ role: m.role, content: text });
  }
  while (cleaned.length && cleaned[cleaned.length - 1].role !== 'user') cleaned.pop();
  if (!cleaned.length) throw new Error('a user message is required');

  const charBudget = Math.max(200, Math.min(640, (contextSize - maxTokens - 12) * 3.4));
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

/* ------------------------------------------------------------------ */
/* chat                                                                */
/* ------------------------------------------------------------------ */

function presentation(result, session, followType) {
  const steps = Array.isArray(result.steps) ? result.steps : [];
  const fallbackRevealed = Math.max(0, Math.min(session.cursor || 0, steps.length));
  const revealed = Number.isInteger(result.revealed)
    ? Math.max(0, Math.min(result.revealed, steps.length))
    : fallbackRevealed;
  return {
    sessionId: session.id,
    ok: result.ok !== false,
    topic: result.topic || 'Math',
    answer: result.answer || '',
    text: result.text || result.answer || '',
    steps,
    revealed,
    cursor: Number.isInteger(result.cursor) ? result.cursor : revealed,
    followUp: result.followUp === true,
    followType: followType ? followType.type : null,
    source: result.source || 'math',
    approximate: result.approximate === true,
    capabilities: result.ok === false && (!result.steps || !result.steps.length)
      ? M.CAPABILITIES
      : undefined,
  };
}

async function fallbackChat(messages, session, mathResult) {
  if (!client.ready) {
    return {
      ...presentation(mathResult, session, null),
      source: 'math',
      modelError: client.lastError || 'the optional local model is not ready',
    };
  }
  const ctx = header?.context || client.info?.context || 256;
  const maxTokens = 80;
  const prompt = buildPrompt(messages, maxTokens, ctx);
  const seed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
  const result = await client.request(prompt, {
    maxTokens,
    temperature: 0.45,
    topK: 40,
    topP: 0.92,
    seed,
  });
  const text = result.text
    .replace(/<\|\s*(system|user|assistant|end)\s*\|>/gi, '')
    .replace(/\u0000/g, '')
    .trim();
  if (!text) throw new Error('the local model returned an empty response');
  return {
    sessionId: session.id,
    ok: true,
    topic: 'Experimental model',
    answer: '',
    text,
    steps: [],
    revealed: 0,
    cursor: 0,
    followUp: false,
    followType: null,
    source: 'model',
    warning: 'Generated by the small experimental transformer, not by the math engine. Treat it as a fallback, not a verified answer.',
    generatedTokens: result.generatedTokens,
    elapsedMs: result.elapsedMs,
    seed,
    promptChars: prompt.length,
  };
}

async function handleChat(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return sendJSON(res, 400, { error: 'invalid JSON body' });
  }

  const messages = Array.isArray(body.messages)
    ? body.messages
    : (typeof body.message === 'string' ? [{ role: 'user', content: body.message }] : []);
  if (!messages.length) return sendJSON(res, 400, { error: 'messages array is required' });

  const lastUser = [...messages].reverse().find((m) => m && m.role === 'user');
  if (!lastUser || !String(lastUser.content || '').trim()) {
    return sendJSON(res, 400, { error: 'a non-empty user message is required' });
  }
  const text = String(lastUser.content).slice(0, 4000);

  let session = getSession(body.sessionId) || getSession(req.headers['x-session-id']);
  if (!session) {
    session = createSession(body.sessionId || req.headers['x-session-id']);
  }

  const follow = M.detectFollowUp(text);
  let result;
  try {
    result = M.answerMath(text, {
      last: session.last,
      cursor: session.cursor,
    });
  } catch (err) {
    console.error('[math] solver error:', err && err.stack || err);
    return sendJSON(res, 500, {
      error: 'math engine error',
      detail: 'The solver hit an internal error on that input. Try rephrasing it.',
    });
  }
  touch(session);

  // A follow-up keeps the stored solution and only advances the cursor.
  if (follow && session.last) {
    if (Number.isInteger(result.cursor)) session.cursor = result.cursor;
    if (Number.isInteger(result.revealed)) session.cursor = result.revealed;
  } else if (result.ok && (result.answer || (Array.isArray(result.steps) && result.steps.length))) {
    session.last = result;
    session.cursor = 0;
  }

  // Optional neural fallback: only for inputs the math engine declined, only
  // when the caller explicitly opts in, and never for a follow-up.
  const wantsFallback = body.modelFallback === true;
  const declined = result.ok === false;
  const fallbackEligible = wantsFallback && declined && !follow &&
    !/^Follow-up$/i.test(result.topic || '');
  if (fallbackEligible) {
    try {
      const fallback = await fallbackChat(messages, session, result);
      console.log(`[chat] fallback model for "${text.slice(0, 60)}"`);
      return sendJSON(res, 200, fallback);
    } catch (err) {
      console.log(`[chat] fallback failed: ${err.message}`);
      const out = presentation(result, session, follow);
      out.modelError = err.message;
      return sendJSON(res, 200, out);
    }
  }

  const out = presentation(result, session, follow);
  console.log(`[chat] ${result.ok ? 'math' : 'decline'} topic=${out.topic} follow=${out.followType || '-'} text="${text.slice(0, 70)}"`);
  return sendJSON(res, 200, out);
}

function handleClear(req, res) {
  readBody(req).then((raw) => {
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* ignore */ }
    const id = sessionKey(body.sessionId);
    if (id) sessions.delete(id);
    const session = createSession();
    sendJSON(res, 200, { ok: true, sessionId: session.id });
  }).catch(() => sendJSON(res, 400, { error: 'invalid request' }));
}

/* ------------------------------------------------------------------ */
/* static files                                                        */
/* ------------------------------------------------------------------ */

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
    return sendJSON(res, 200, {
      ready: true,
      math: true,
      model: client.ready,
      error: client.ready ? null : client.lastError,
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    return handleChat(req, res);
  }
  if (req.method === 'POST' && url.pathname === '/api/session/clear') {
    return handleClear(req, res);
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(req, res, url.pathname);
  }
  return sendJSON(res, 405, { error: 'method not allowed' });
});

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.updatedAt > SESSION_TTL_MS) sessions.delete(id);
  }
}, 1000 * 60 * 10).unref();

server.listen(PORT, HOST, () => {
  console.log(`\n  SatyaAI Math is running at http://${HOST}:${PORT}`);
  console.log(`  math engine: server/math (deterministic, no external API)`);
  console.log(`  fallback model: ${modelPath || '(none)'}`);
  if (!client.ready) console.log(`  fallback status: ${client.lastError || 'starting'}`);
  console.log('');
});

function shutdown() {
  console.log('\nShutting down...');
  client.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
