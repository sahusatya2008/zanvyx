/* SatyaAI frontend — vanilla JavaScript, no dependencies.
 *
 * Every reply shown here comes from the local server through POST /api/chat:
 * either the deterministic grounding layer (knowledge base / arithmetic) or,
 * when explicitly requested, the local C transformer.  Nothing is canned,
 * scripted, or fetched from a cloud API.
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const messagesEl = $('messages');
  const emptyState = $('emptyState');
  const form = $('chatForm');
  const input = $('input');
  const sendBtn = $('sendBtn');
  const clearBtn = $('clearBtn');
  const settingsBtn = $('settingsBtn');
  const settingsPopover = $('settingsPopover');
  const closeSettings = $('closeSettings');
  const tempRange = $('tempRange');
  const tempValue = $('tempValue');
  const maxRange = $('maxRange');
  const maxValue = $('maxValue');
  const tokenHint = $('tokenHint');
  const toastEl = $('toast');
  const statusDot = $('statusDot');
  const statusText = $('statusText');
  const statusSub = $('statusSub');
  const modelStats = $('modelStats');
  const trainingStats = $('trainingStats');
  const modelSub = $('modelSub');
  const menuBtn = $('menuBtn');
  const sidebarClose = $('sidebarClose');
  const sidebarBackdrop = $('sidebarBackdrop');
  const suggestions = $('suggestions');

  const STORAGE_KEY = 'satya.settings.v1';
  const DEFAULT_SETTINGS = { temperature: 0.7, maxTokens: 96, topK: 40, topP: 0.95 };
  const SYSTEM_HINT = 'Local model · no external API';
  const SOURCE_LABELS = {
    knowledge: 'knowledge base',
    arithmetic: 'arithmetic engine',
    unknown: 'no local match',
    model: 'neural model',
  };
  const sourceLabel = (source) => SOURCE_LABELS[source] || 'local';

  const state = {
    conversation: [],
    busy: false,
    ready: false,
    settings: { ...DEFAULT_SETTINGS },
    lastUserText: '',
    currentController: null,
    requestId: 0,
    toastTimer: 0,
    statusTimer: 0,
  };

  /* ------------------------------------------------------------------ */
  /* small utilities                                                     */
  /* ------------------------------------------------------------------ */
  const escapeHtml = (value) => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const formatInt = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '—';
    return n.toLocaleString('en-US');
  };

  const formatParams = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '—';
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return String(n);
  };

  const formatLoss = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n.toFixed(4) : '—';
  };

  const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const formatElapsed = (milliseconds) => {
    const ms = Number(milliseconds);
    if (!Number.isFinite(ms) || ms < 0) return '—';
    return ms < 1000 ? `${Math.max(1, Math.round(ms))}ms` : `${(ms / 1000).toFixed(1)}s`;
  };

  const scrollToBottom = (smooth = true) => {
    requestAnimationFrame(() => {
      messagesEl.scrollTo({
        top: messagesEl.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    });
  };

  const showToast = (message) => {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  };

  const setHint = (text) => {
    tokenHint.textContent = text || SYSTEM_HINT;
  };

  /* ------------------------------------------------------------------ */
  /* safe markdown rendering                                             */
  /* ------------------------------------------------------------------ */
  function inlineMarkdown(raw) {
    // Protect inline code before applying emphasis rules.
    const codeSlots = [];
    let text = raw.replace(/`([^`\n]+)`/g, (_, code) => {
      const slot = `\u0000CODE${codeSlots.length}\u0000`;
      codeSlots.push(`<code>${escapeHtml(code)}</code>`);
      return slot;
    });

    text = escapeHtml(text);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    text = text.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1<em>$2</em>');

    return text.replace(/\u0000CODE(\d+)\u0000/g, (_, index) => codeSlots[Number(index)] || '');
  }

  function renderTextBlocks(raw) {
    const lines = String(raw).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let paragraph = [];
    let list = null;
    let quote = [];

    const flushParagraph = () => {
      if (!paragraph.length) return;
      out.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (!list) return;
      const tag = list.ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${list.items.map((item) => `<li>${inlineMarkdown(item)}</li>`).join('')}</${tag}>`);
      list = null;
    };
    const flushQuote = () => {
      if (!quote.length) return;
      out.push(`<blockquote>${quote.map(inlineMarkdown).join('<br>')}</blockquote>`);
      quote = [];
    };
    const flushAll = () => {
      flushParagraph();
      flushList();
      flushQuote();
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        flushAll();
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushAll();
        const level = Math.min(4, heading[1].length + 2); // h3..h4 inside a bubble
        out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
        continue;
      }
      const unordered = line.match(/^\s*[-*+]\s+(.*)$/);
      if (unordered) {
        flushParagraph();
        flushQuote();
        if (!list || list.ordered) {
          flushList();
          list = { ordered: false, items: [] };
        }
        list.items.push(unordered[1]);
        continue;
      }
      const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ordered) {
        flushParagraph();
        flushQuote();
        if (!list || !list.ordered) {
          flushList();
          list = { ordered: true, items: [] };
        }
        list.items.push(ordered[1]);
        continue;
      }
      const quoted = line.match(/^\s*>\s?(.*)$/);
      if (quoted) {
        flushParagraph();
        flushList();
        quote.push(quoted[1]);
        continue;
      }
      flushList();
      flushQuote();
      paragraph.push(trimmed);
    }
    flushAll();
    return out.join('');
  }

  function renderMarkdown(raw) {
    const text = String(raw ?? '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    const parts = [];
    const fence = /```([A-Za-z0-9_+-]*)[^\n]*\n?([\s\S]*?)```/g;
    let last = 0;
    let match;
    while ((match = fence.exec(text)) !== null) {
      if (match.index > last) parts.push(renderTextBlocks(text.slice(last, match.index)));
      const lang = (match[1] || '').replace(/[^A-Za-z0-9_+-]/g, '');
      const code = match[2].replace(/\n$/, '');
      parts.push(
        `<pre>${lang ? `<code class="language-${lang}">` : '<code>'}` +
        `${escapeHtml(code)}</code></pre>`,
      );
      last = match.index + match[0].length;
    }
    if (last < text.length) parts.push(renderTextBlocks(text.slice(last)));
    return parts.join('') || `<p>${escapeHtml(text)}</p>`;
  }

  /* ------------------------------------------------------------------ */
  /* message UI                                                          */
  /* ------------------------------------------------------------------ */
  function assistantAvatar() {
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = 'S';
    return avatar;
  }

  function buildMessage(role, html, metaText) {
    const msg = document.createElement('div');
    msg.className = `msg ${role}`;
    if (role === 'assistant') msg.appendChild(assistantAvatar());

    const body = document.createElement('div');
    body.className = 'msg-body';

    const head = document.createElement('div');
    head.className = 'msg-head';
    const name = document.createElement('span');
    name.className = 'msg-name';
    name.textContent = role === 'assistant' ? 'SatyaAI' : 'You';
    const meta = document.createElement('span');
    meta.className = 'msg-meta';
    meta.textContent = metaText || nowTime();
    head.append(name, meta);

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = html;

    body.append(head, bubble);
    msg.appendChild(body);
    return { msg, bubble, meta, body };
  }

  function addTools(body) {
    const tools = document.createElement('div');
    tools.className = 'msg-tools';
    body.appendChild(tools);
    return tools;
  }

  function addUserMessage(text) {
    emptyState.hidden = true;
    const { msg } = buildMessage('user', escapeHtml(text).replace(/\n/g, '<br>'));
    messagesEl.appendChild(msg);
    scrollToBottom();
  }

  function addAssistantPlaceholder() {
    emptyState.hidden = true;
    const { msg, bubble, meta, body } = buildMessage(
      'assistant',
      '<span class="typing" aria-label="Generating"><span></span><span></span><span></span></span>',
      'thinking…',
    );
    msg.dataset.pending = 'true';
    messagesEl.appendChild(msg);
    scrollToBottom();
    return { msg, bubble, meta, body };
  }

  function addNote(text, kind = 'note') {
    const { msg } = buildMessage(kind, `<p>${escapeHtml(text)}</p>`);
    messagesEl.appendChild(msg);
    scrollToBottom();
  }

  function addCopyButton(body, rawText) {
    const tools = addTools(body);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-btn';
    button.textContent = 'Copy';
    button.addEventListener('click', async () => {
      try {
        await copyText(rawText);
        button.textContent = 'Copied';
        setTimeout(() => { button.textContent = 'Copy'; }, 1400);
      } catch {
        showToast('Could not copy to clipboard');
      }
    });
    tools.appendChild(button);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy failed');
  }

  function addErrorMessage(message, detail) {
    const { msg, bubble, body } = buildMessage('assistant', '', nowTime());
    msg.classList.add('error');
    const text = detail ? `${message}\n\n${detail}` : message;
    bubble.innerHTML = `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
    const tools = addTools(body);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'copy-btn';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => {
      msg.remove();
      retryLast();
    });
    tools.appendChild(retry);
    messagesEl.appendChild(msg);
    scrollToBottom();
  }

  function failCurrentRequest(placeholder, message, detail) {
    if (placeholder) placeholder.msg.remove();
    addErrorMessage(message, detail);
    if (state.conversation.length && state.conversation[state.conversation.length - 1].role === 'user') {
      state.lastUserText = state.conversation.pop().content;
    }
  }

  /* ------------------------------------------------------------------ */
  /* settings                                                           */
  /* ------------------------------------------------------------------ */
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (Number.isFinite(saved.temperature)) state.settings.temperature = saved.temperature;
      if (Number.isFinite(saved.maxTokens)) state.settings.maxTokens = saved.maxTokens;
      if (Number.isFinite(saved.topK)) state.settings.topK = saved.topK;
      if (Number.isFinite(saved.topP)) state.settings.topP = saved.topP;
    } catch {
      /* ignore corrupt settings */
    }
    state.settings.temperature = Math.min(1.5, Math.max(0.1, state.settings.temperature));
    state.settings.maxTokens = Math.min(160, Math.max(16, Math.round(state.settings.maxTokens / 8) * 8));
    tempRange.value = String(state.settings.temperature);
    maxRange.value = String(state.settings.maxTokens);
    syncSettingsLabels();
  }

  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings)); } catch { /* ignore */ }
  }

  function syncSettingsLabels() {
    tempValue.textContent = Number(state.settings.temperature).toFixed(2);
    maxValue.textContent = String(state.settings.maxTokens);
  }

  function toggleSettings(force) {
    const open = typeof force === 'boolean' ? force : settingsPopover.hidden;
    settingsPopover.hidden = !open;
    settingsBtn.setAttribute('aria-expanded', String(open));
  }

  /* ------------------------------------------------------------------ */
  /* status + stats                                                     */
  /* ------------------------------------------------------------------ */
  function setStatus(mode, text, sub) {
    statusDot.classList.remove('loading', 'ready', 'error');
    statusDot.classList.add(mode);
    statusText.textContent = text;
    statusSub.textContent = sub || '';
  }

  function renderStats(data) {
    const header = data.model || {};
    const training = data.training || {};
    const dataset = data.dataset || {};
    const tokenizer = dataset.tokenizer || {};

    const params = training.params || header.params || header.runtime?.params || 0;
    const layers = header.layers || training.layers || 4;
    const heads = header.heads || training.heads || 4;
    const embd = header.embd || training.embd || 160;
    const ctx = header.context || header.runtime?.context || training.context || 256;
    const vocab = header.vocabSize || header.runtime?.vocabSize || training.vocab_size || tokenizer.vocab_size || 0;

    const modelRows = modelStats.querySelectorAll('dd');
    if (modelRows.length >= 4) {
      modelRows[0].textContent = formatParams(params);
      modelRows[0].classList.remove('skeleton');
      modelRows[1].textContent = `${layers}L · ${heads}H · ${embd}d`;
      modelRows[1].classList.remove('skeleton');
      modelRows[2].textContent = ctx ? `${formatInt(ctx)} tokens` : '—';
      modelRows[2].classList.remove('skeleton');
      modelRows[3].textContent = vocab ? `${formatInt(vocab)} tokens` : '—';
      modelRows[3].classList.remove('skeleton');
    }

    const trainRows = trainingStats.querySelectorAll('dd');
    if (trainRows.length >= 4) {
      trainRows[0].textContent = dataset.train_examples ? `${formatInt(dataset.train_examples)} examples` : '—';
      trainRows[0].classList.remove('skeleton');
      trainRows[1].textContent = tokenizer.train_tokens ? formatInt(tokenizer.train_tokens) : '—';
      trainRows[1].classList.remove('skeleton');
      trainRows[2].textContent = training.step ? formatInt(training.step) : '—';
      trainRows[2].classList.remove('skeleton');
      const loss = training.best_val_loss ?? training.val_loss ?? training.final_val_loss;
      trainRows[3].textContent = formatLoss(loss);
      trainRows[3].classList.remove('skeleton');
    }

    modelSub.textContent = params
      ? `${layers}-layer transformer · ${formatParams(params)} parameters · ${ctx} token context · 100% local`
      : 'Loading model information…';
  }

  async function refreshStatus() {
    clearTimeout(state.statusTimer);
    try {
      const response = await fetch('/api/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const data = await response.json();
      renderStats(data);
      state.ready = Boolean(data.ready);
      if (data.ready) {
        const info = data.model?.runtime || {};
        setStatus('ready', 'Online', `${formatParams(info.params)} parameters · local engine`);
        document.body.dataset.ready = 'true';
        state.statusTimer = setTimeout(refreshStatus, 30000);
      } else {
        const reason = data.error || 'the local engine is starting';
        setStatus('loading', 'Starting…', reason);
        state.statusTimer = setTimeout(refreshStatus, 3500);
      }
    } catch (error) {
      state.ready = false;
      setStatus('error', 'Offline', 'server not reachable');
      state.statusTimer = setTimeout(refreshStatus, 5000);
    }
  }

  /* ------------------------------------------------------------------ */
  /* chat                                                               */
  /* ------------------------------------------------------------------ */
  function setBusy(busy) {
    state.busy = busy;
    sendBtn.disabled = busy;
    input.disabled = busy;
    sendBtn.setAttribute('aria-busy', String(busy));
    if (!busy) input.focus();
  }

  async function requestReply() {
    if (state.busy) return;
    if (!state.ready) {
      failCurrentRequest(null, 'SatyaAI is not ready yet.', 'The local inference engine is still starting. Give it a moment, then retry.');
      return;
    }
    const placeholder = addAssistantPlaceholder();
    const requestId = ++state.requestId;
    setBusy(true);
    setHint('Generating locally…');
    const controller = new AbortController();
    state.currentController = controller;
    const timeout = setTimeout(() => controller.abort(), 125000);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: state.conversation,
          temperature: state.settings.temperature,
          maxTokens: state.settings.maxTokens,
          topK: state.settings.topK,
          topP: state.settings.topP,
        }),
        signal: controller.signal,
      });
      if (requestId !== state.requestId) return;
      const data = await response.json().catch(() => ({}));
      if (requestId !== state.requestId) return;
      if (!response.ok) {
        throw new Error(data.detail ? `${data.error || 'inference failed'}: ${data.detail}` : (data.error || `HTTP ${response.status}`));
      }
      const text = String(data.text || '').trim();
      if (!text) {
        failCurrentRequest(placeholder, 'The model produced no text.', 'Try rephrasing, or raise “Max new tokens”.');
        setHint(SYSTEM_HINT);
        return;
      }
      state.conversation.push({ role: 'assistant', content: text });
      placeholder.bubble.innerHTML = renderMarkdown(text);
      const source = sourceLabel(data.source);
      if (data.generatedTokens > 0) {
        placeholder.meta.textContent = `${source} · ${formatElapsed(data.elapsedMs)} · ${formatInt(data.generatedTokens)} tok`;
        setHint(`${source} · ${formatInt(data.generatedTokens)} tokens · ${formatElapsed(data.elapsedMs)} · local`);
      } else {
        placeholder.meta.textContent = `${source} · instant`;
        setHint(`${source} · answered locally without the neural model`);
      }
      placeholder.msg.dataset.pending = 'false';
      addCopyButton(placeholder.body, text);
      scrollToBottom();
    } catch (error) {
      if (requestId !== state.requestId) return;
      if (error.name === 'AbortError') {
        failCurrentRequest(placeholder, 'Generation timed out.', 'The local model took longer than expected. Try a shorter response.');
      } else {
        failCurrentRequest(placeholder, 'The model could not answer.', error.message || String(error));
        refreshStatus();
      }
      setHint(SYSTEM_HINT);
    } finally {
      clearTimeout(timeout);
      if (requestId === state.requestId) {
        state.currentController = null;
        setBusy(false);
        if (tokenHint.textContent === 'Generating locally…') setHint(SYSTEM_HINT);
      }
    }
  }

  function retryLast() {
    if (state.busy) return;
    if (!state.lastUserText) {
      addNote('Nothing to retry. Send a new message.');
      return;
    }
    state.conversation.push({ role: 'user', content: state.lastUserText });
    state.lastUserText = '';
    requestReply();
  }

  function sendMessage(text) {
    const clean = String(text || '').trim();
    if (!clean || state.busy) return;
    state.lastUserText = '';
    state.conversation.push({ role: 'user', content: clean });
    addUserMessage(clean);
    input.value = '';
    resizeInput();
    requestReply();
  }

  /* ------------------------------------------------------------------ */
  /* composer + chrome                                                  */
  /* ------------------------------------------------------------------ */
  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
  }

  function clearConversation() {
    state.requestId += 1;
    if (state.currentController) {
      state.currentController.abort();
      state.currentController = null;
    }
    state.conversation = [];
    state.lastUserText = '';
    messagesEl.querySelectorAll('.msg').forEach((node) => node.remove());
    emptyState.hidden = false;
    setHint(SYSTEM_HINT);
    setBusy(false);
    showToast('Conversation cleared');
    input.focus();
  }

  function openSidebar(open) {
    app.classList.toggle('sidebar-open', open);
    sidebarBackdrop.setAttribute('aria-hidden', String(!open));
  }

  function wireEvents() {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      sendMessage(input.value);
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    input.addEventListener('input', resizeInput);

    clearBtn.addEventListener('click', clearConversation);

    settingsBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleSettings();
    });
    closeSettings.addEventListener('click', () => toggleSettings(false));
    settingsPopover.addEventListener('click', (event) => event.stopPropagation());
    document.addEventListener('click', () => toggleSettings(false));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        toggleSettings(false);
        openSidebar(false);
      }
    });

    tempRange.addEventListener('input', () => {
      state.settings.temperature = Number(tempRange.value);
      syncSettingsLabels();
      saveSettings();
    });
    maxRange.addEventListener('input', () => {
      state.settings.maxTokens = Number(maxRange.value);
      syncSettingsLabels();
      saveSettings();
    });

    suggestions.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-prompt]');
      if (!button || state.busy) return;
      input.value = button.dataset.prompt;
      resizeInput();
      form.requestSubmit();
      openSidebar(false);
    });

    menuBtn.addEventListener('click', () => openSidebar(true));
    sidebarClose.addEventListener('click', () => openSidebar(false));
    sidebarBackdrop.addEventListener('click', () => openSidebar(false));
  }

  /* ------------------------------------------------------------------ */
  /* boot                                                               */
  /* ------------------------------------------------------------------ */
  loadSettings();
  wireEvents();
  resizeInput();
  setHint(SYSTEM_HINT);
  refreshStatus();
})();
