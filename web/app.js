/* SatyaAI Math frontend — vanilla JavaScript, no dependencies.
 *
 * Every reply comes from the local server through POST /api/chat. Math
 * answers are produced by the deterministic solvers; the optional small
 * transformer is only used when the user turns it on and the solvers
 * decline an input. Nothing is fetched from a cloud API.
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
  const toastEl = $('toast');
  const statusDot = $('statusDot');
  const statusText = $('statusText');
  const statusSub = $('statusSub');
  const modelStats = $('modelStats');
  const capabilityList = $('capabilityList');
  const modelSub = $('modelSub');
  const composerHint = $('composerHint');
  const fallbackToggle = $('fallbackToggle');
  const fallbackNote = $('fallbackNote');
  const menuBtn = $('menuBtn');
  const sidebar = $('sidebar');
  const sidebarClose = $('sidebarClose');
  const sidebarBackdrop = $('sidebarBackdrop');
  const suggestions = $('suggestions');

  const FALLBACK_KEY = 'satya.math.fallback.v1';
  const SYSTEM_HINT = 'Deterministic math engine · no external API';
  const FOLLOW_LABELS = {
    next: 'next step',
    step: 'show a step',
    all: 'show all',
    explain: 'explain',
    hint: 'hint',
    answer: 'answer',
    check: 'check',
    alternative: 'another method',
    simplify: 'simplify',
  };

  const state = {
    sessionId: null,
    busy: false,
    modelFallback: false,
    modelReady: false,
    activeCard: null,
    cards: [],
    history: [],
    controller: null,
    toastTimer: 0,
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

  const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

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
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
  };

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 168)}px`;
  };

  const updateComposer = () => {
    sendBtn.disabled = state.busy || !input.value.trim();
    composerHint.textContent = state.busy ? 'Computing locally…' : SYSTEM_HINT;
  };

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

  /* ------------------------------------------------------------------ */
  /* safe prose rendering                                                */
  /* ------------------------------------------------------------------ */

  function renderProse(raw) {
    const text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').trim();
    if (!text) return '';

    const code = [];
    let s = text.replace(/`([^`\n]+)`/g, (_, value) => {
      code.push(value);
      return `\u0000CODE${code.length - 1}\u0000`;
    });
    s = escapeHtml(s);
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

    const out = [];
    let paragraph = [];
    let list = null;
    let ordered = false;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      out.push(`<p>${paragraph.join('<br>')}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (!list) return;
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${list.map((item) => `<li>${item}</li>`).join('')}</${tag}>`);
      list = null;
    };
    const flushAll = () => {
      flushParagraph();
      flushList();
    };

    for (const line of s.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) {
        flushAll();
        continue;
      }
      const bullet = trimmed.match(/^(?:[•\-*])\s+(.*)$/);
      if (bullet) {
        flushParagraph();
        if (!list || ordered) {
          flushList();
          list = [];
          ordered = false;
        }
        list.push(bullet[1]);
        continue;
      }
      const numbered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (numbered) {
        flushParagraph();
        if (!list || !ordered) {
          flushList();
          list = [];
          ordered = true;
        }
        list.push(numbered[1]);
        continue;
      }
      flushList();
      paragraph.push(trimmed);
    }
    flushAll();

    return out.join('').replace(/\u0000CODE(\d+)\u0000/g, (_, index) => {
      return `<code>${escapeHtml(code[Number(index)] || '')}</code>`;
    });
  }

  /* ------------------------------------------------------------------ */
  /* message scaffolding                                                 */
  /* ------------------------------------------------------------------ */

  function buildShell(role) {
    const msg = document.createElement('div');
    msg.className = `msg ${role}`;

    if (role === 'assistant') {
      const avatar = document.createElement('div');
      avatar.className = 'msg-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = '∑';
      msg.appendChild(avatar);
    }

    const body = document.createElement('div');
    body.className = 'msg-body';

    const head = document.createElement('div');
    head.className = 'msg-head';

    const name = document.createElement('span');
    name.className = 'msg-name';
    name.textContent = role === 'assistant' ? 'SatyaAI' : 'You';

    const meta = document.createElement('span');
    meta.className = 'msg-meta';
    meta.textContent = nowTime();

    head.append(name, meta);

    const bubble = document.createElement('div');
    bubble.className = 'bubble';

    body.append(head, bubble);
    msg.appendChild(body);
    return { msg, body, head, bubble, meta };
  }

  function addBadge(head, text, className) {
    const badge = document.createElement('span');
    badge.className = `topic-badge${className ? ` ${className}` : ''}`;
    badge.textContent = text;
    head.insertBefore(badge, head.children[1] || null);
    return badge;
  }

  function setEmptyVisible(visible) {
    emptyState.hidden = !visible;
  }

  function addUserMessage(text) {
    setEmptyVisible(false);
    const { msg, bubble } = buildShell('user');
    bubble.textContent = text;
    messagesEl.appendChild(msg);
    scrollToBottom();
  }

  function addPending() {
    setEmptyVisible(false);
    const { msg, bubble, meta } = buildShell('assistant');
    meta.textContent = 'working…';
    bubble.innerHTML = '<span class="typing" aria-label="Computing"><span></span><span></span><span></span></span>';
    messagesEl.appendChild(msg);
    scrollToBottom();
    return { remove() { msg.remove(); } };
  }

  function addErrorBubble(title, detail) {
    setEmptyVisible(false);
    const { msg, bubble, meta } = buildShell('assistant');
    meta.textContent = 'request error';
    msg.classList.add('error');
    bubble.innerHTML = `<p>${escapeHtml(title)}</p>` +
      (detail ? `<p><code>${escapeHtml(detail)}</code></p>` : '');
    messagesEl.appendChild(msg);
    scrollToBottom();
  }

  function addProse(data) {
    setEmptyVisible(false);
    const { msg, bubble, head, meta } = buildShell('assistant');
    const isModel = data.source === 'model';
    const declined = data.ok === false;
    addBadge(head, isModel ? 'Experimental' : (data.topic || 'Math'),
      isModel ? 'model' : (declined ? 'decline' : ''));
    meta.textContent = `${isModel ? 'experimental model' : 'computed locally'} · ${nowTime()}`;

    bubble.innerHTML = renderProse(data.text || data.answer || '');
    if (!bubble.innerHTML) bubble.textContent = '(empty response)';

    if (data.warning) {
      const warning = document.createElement('div');
      warning.className = 'warning-box';
      warning.textContent = data.warning;
      bubble.appendChild(warning);
    }
    if (data.modelError) {
      const warning = document.createElement('div');
      warning.className = 'warning-box';
      warning.textContent = `Optional model fallback unavailable: ${data.modelError}`;
      bubble.appendChild(warning);
    }
    if (declined && Array.isArray(data.capabilities) && data.capabilities.length) {
      const hints = document.createElement('div');
      hints.className = 'capability-hints';
      const labels = [
        'arithmetic', 'algebra', 'equations', 'calculus', 'geometry', 'trigonometry',
        'statistics', 'probability', 'matrices', 'word problems', 'unit conversion',
      ];
      // Prefer short topic labels when the full capability text is available.
      const text = data.capabilities.join(' ');
      const chosen = labels.filter((label) => new RegExp(label.split(' ')[0], 'i').test(text)).slice(0, 7);
      for (const label of chosen.length ? chosen : labels.slice(0, 6)) {
        const chip = document.createElement('span');
        chip.textContent = label;
        hints.appendChild(chip);
      }
      bubble.appendChild(hints);
    }

    messagesEl.appendChild(msg);
    scrollToBottom();
    return msg;
  }

  /* ------------------------------------------------------------------ */
  /* solution cards                                                      */
  /* ------------------------------------------------------------------ */

  function markCardsStale() {
    for (const card of state.cards) {
      card.stale = true;
      card.el.classList.add('stale');
      card.updateButtons();
    }
  }

  function addSolution(data) {
    markCardsStale();
    setEmptyVisible(false);

    const steps = Array.isArray(data.steps) ? data.steps : [];
    const revealed = Math.max(0, Math.min(Number.isInteger(data.revealed) ? data.revealed : 0, steps.length));

    const { msg, bubble, head, meta } = buildShell('assistant');
    msg.classList.add('solution');
    addBadge(head, data.topic || 'Math', '');
    meta.textContent = `${data.source === 'math' ? 'computed locally' : 'local result'} · ${nowTime()}`;

    const answerBlock = document.createElement('div');
    answerBlock.className = 'answer-block';
    const answerLabel = document.createElement('span');
    answerLabel.className = 'answer-label';
    answerLabel.textContent = 'Answer';
    const answerValue = document.createElement('div');
    answerValue.className = 'answer-value';
    answerValue.textContent = data.answer || data.text || '—';
    answerBlock.append(answerLabel, answerValue);
    if (data.approximate) {
      const note = document.createElement('div');
      note.className = 'approx-note';
      note.textContent = 'Numerical approximation computed by the local engine.';
      answerBlock.appendChild(note);
    }
    bubble.appendChild(answerBlock);

    const card = {
      el: msg,
      bubble,
      steps: steps.slice(),
      stepItems: [],
      revealed,
      busy: state.busy,
      stale: false,
      data: { ...data, steps },
      progressEl: null,
      noteEl: null,
      updateButtons: () => {},
    };

    let nextBtn = null;
    let allBtn = null;
    let explainBtn = null;
    let hintBtn = null;
    let checkBtn = null;
    let copyBtn = null;

    if (steps.length) {
      const stepArea = document.createElement('div');
      stepArea.className = 'step-area';

      const progress = document.createElement('div');
      progress.className = 'step-progress';
      card.progressEl = progress;
      stepArea.appendChild(progress);

      const list = document.createElement('ol');
      list.className = 'steps';
      steps.forEach((step, index) => {
        const item = document.createElement('li');
        item.className = 'step-item';
        item.hidden = index >= revealed;

        const number = document.createElement('span');
        number.className = 'step-number';
        number.textContent = String(index + 1);

        const content = document.createElement('div');
        content.className = 'step-content';

        const title = document.createElement('div');
        title.className = 'step-title';
        title.textContent = step.title || `Step ${index + 1}`;

        const detail = document.createElement('div');
        detail.className = 'step-detail';
        detail.textContent = step.detail || '';

        content.append(title, detail);
        item.append(number, content);
        list.appendChild(item);
        card.stepItems.push(item);
      });
      stepArea.appendChild(list);

      const note = document.createElement('div');
      note.className = 'step-note';
      note.hidden = true;
      card.noteEl = note;
      stepArea.appendChild(note);

      bubble.appendChild(stepArea);
      updateProgress(card);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const makeAction = (label, className, onClick) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `action-btn${className ? ` ${className}` : ''}`;
      button.textContent = label;
      button.addEventListener('click', onClick);
      actions.appendChild(button);
      return button;
    };

    if (steps.length) {
      nextBtn = makeAction('Next step', 'primary', () => runFollow('next step', card));
      allBtn = makeAction('Show all', '', () => runFollow('show all', card));
      explainBtn = makeAction('Explain', '', () => runFollow('explain', card));
      hintBtn = makeAction('Hint', '', () => runFollow('hint', card));
    }
    checkBtn = makeAction('Check', '', () => runFollow('check', card));
    copyBtn = makeAction('Copy answer', '', async () => {
      try {
        await copyText(data.answer || data.text || '');
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy answer'; }, 1400);
      } catch {
        showToast('Could not copy to the clipboard.');
      }
    });

    card.updateButtons = () => {
      const done = card.revealed >= card.steps.length;
      const disabled = card.busy || card.stale;
      if (nextBtn) nextBtn.disabled = disabled || done;
      if (allBtn) allBtn.disabled = disabled || done;
      if (explainBtn) explainBtn.disabled = disabled || !card.steps.length;
      if (hintBtn) hintBtn.disabled = disabled || !card.steps.length;
      if (checkBtn) checkBtn.disabled = disabled;
      if (copyBtn) copyBtn.disabled = false;
    };

    bubble.appendChild(actions);
    card.updateButtons();

    messagesEl.appendChild(msg);
    state.cards.push(card);
    state.activeCard = card;
    scrollToBottom();
    return card;
  }

  function updateProgress(card) {
    if (!card.progressEl) return;
    const count = card.steps.length;
    if (card.busy) {
      card.progressEl.textContent = 'Working…';
      return;
    }
    if (card.revealed <= 0) {
      card.progressEl.textContent = `${count} step${count === 1 ? '' : 's'} ready — reveal them one at a time.`;
    } else if (card.revealed < count) {
      card.progressEl.textContent = `Step ${card.revealed} of ${count} shown.`;
    } else {
      card.progressEl.textContent = `All ${count} step${count === 1 ? '' : 's'} shown.`;
    }
  }

  function setCardBusy(card, busy) {
    if (!card || card.stale) return;
    card.busy = busy;
    card.updateButtons();
    updateProgress(card);
  }

  function showNote(card, text, kind) {
    if (!card.noteEl) return;
    card.noteEl.className = `step-note${kind ? ` ${kind}` : ''}`;
    card.noteEl.textContent = text;
    card.noteEl.hidden = false;
  }

  function hideNote(card) {
    if (!card.noteEl) return;
    card.noteEl.hidden = true;
    card.noteEl.textContent = '';
  }

  function flashCard(card) {
    card.bubble.classList.remove('flash');
    // Force a reflow so the animation can restart.
    void card.bubble.offsetWidth;
    card.bubble.classList.add('flash');
    setTimeout(() => card.bubble.classList.remove('flash'), 700);
  }

  function noteKind(type) {
    if (type === 'hint') return 'hint';
    if (type === 'check') return 'check';
    if (type === 'explain' || type === 'alternative') return 'explain';
    return 'all';
  }

  function updateCard(card, data) {
    if (!card || card.stale) {
      addProse(data);
      return;
    }
    const previous = card.revealed;
    const count = card.steps.length;
    const revealed = Math.max(0, Math.min(
      Number.isInteger(data.revealed) ? data.revealed : card.revealed,
      count,
    ));
    card.revealed = revealed;
    card.stepItems.forEach((item, index) => {
      item.hidden = index >= revealed;
    });
    updateProgress(card);

    const type = data.followType;
    if (!data.ok) {
      showNote(card, data.text || 'That follow-up did not work.', 'hint');
    } else if (!count) {
      showNote(card, data.text || '', noteKind(type));
    } else if (type === 'all') {
      if (previous < count) hideNote(card);
      else showNote(card, 'All steps are already shown.', 'all');
    } else if (type === 'next' || type === 'step') {
      if (revealed > previous) hideNote(card);
      else showNote(card, data.text || '', 'all');
    } else {
      showNote(card, data.text || '', noteKind(type));
    }

    card.updateButtons();
    flashCard(card);
    let focus = card.el;
    if ((type === 'next' || type === 'step') && revealed > 0) {
      focus = card.stepItems[revealed - 1] || card.el;
    } else if (card.noteEl && !card.noteEl.hidden) {
      focus = card.noteEl;
    }
    focus.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ------------------------------------------------------------------ */
  /* chat requests                                                       */
  /* ------------------------------------------------------------------ */

  function handleResponse(data, { card }) {
    if (!data || typeof data !== 'object') {
      addErrorBubble('The server returned an empty response.', '');
      return;
    }
    const target = (card && !card.stale)
      ? card
      : (state.activeCard && !state.activeCard.stale ? state.activeCard : null);

    if (data.followUp && target) {
      updateCard(target, data);
      return;
    }
    if (data.ok && data.answer && data.source !== 'model') {
      addSolution(data);
      return;
    }
    addProse(data);
  }

  async function requestChat(text, opts = {}) {
    if (state.busy) return undefined;
    const silent = opts.silent === true;
    const card = opts.card || null;

    state.busy = true;
    updateComposer();
    if (silent && card) setCardBusy(card, true);

    let pending = null;
    if (!silent) pending = addPending();

    const controller = new AbortController();
    state.controller = controller;

    try {
      const messages = opts.messages || [{ role: 'user', content: text }];
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: state.sessionId,
          messages,
          modelFallback: state.modelFallback,
        }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || data.error || `request failed (${response.status})`);
      }
      if (data.sessionId) state.sessionId = data.sessionId;
      if (pending) pending.remove();
      pending = null;
      handleResponse(data, { card });
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') return undefined;
      if (pending) {
        pending.remove();
        pending = null;
        addErrorBubble('I could not complete that request.', err.message);
      } else {
        showToast(err.message || 'Request failed');
        if (card) showNote(card, `I couldn't complete that: ${err.message}`, 'hint');
      }
      return undefined;
    } finally {
      if (state.controller === controller) state.controller = null;
      state.busy = false;
      if (silent && card) setCardBusy(card, false);
      if (state.activeCard && state.activeCard !== card) setCardBusy(state.activeCard, false);
      updateComposer();
    }
  }

  async function sendMessage(rawText) {
    const text = String(rawText == null ? '' : rawText).trim();
    if (!text) return;
    if (state.busy) {
      showToast('Still computing the previous problem.');
      return;
    }

    addUserMessage(text);
    state.history.push({ role: 'user', content: text });
    if (state.history.length > 12) state.history = state.history.slice(-12);

    const data = await requestChat(text, { messages: state.history.slice() });
    if (data) {
      const content = data.answer || data.text || '';
      if (content) {
        state.history.push({ role: 'assistant', content });
        if (state.history.length > 12) state.history = state.history.slice(-12);
      }
    } else {
      // The request failed; drop the optimistic user turn from model context.
      state.history.pop();
    }
  }

  async function runFollow(command, card) {
    if (state.busy) {
      showToast('Still computing the previous step.');
      return;
    }
    if (!card || card.stale) {
      showToast('Start a new problem first.');
      return;
    }
    await requestChat(command, { silent: true, card });
  }

  /* ------------------------------------------------------------------ */
  /* new problem / session                                               */
  /* ------------------------------------------------------------------ */

  async function startNewProblem() {
    if (state.controller) {
      try { state.controller.abort(); } catch { /* ignore */ }
      state.controller = null;
    }
    state.busy = false;

    for (const msg of messagesEl.querySelectorAll('.msg')) msg.remove();
    setEmptyVisible(true);
    state.activeCard = null;
    state.cards = [];
    state.history = [];
    input.value = '';
    autoResize();
    updateComposer();

    try {
      const response = await fetch('/api/session/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: state.sessionId }),
      });
      const data = await response.json().catch(() => ({}));
      if (data.sessionId) state.sessionId = data.sessionId;
    } catch {
      // A failed reset is harmless: the next message creates a fresh session.
      state.sessionId = null;
    }

    showToast('Started a new problem.');
    if (window.matchMedia('(pointer: fine)').matches) input.focus();
    messagesEl.scrollTop = 0;
  }

  /* ------------------------------------------------------------------ */
  /* status and sidebar                                                  */
  /* ------------------------------------------------------------------ */

  function setStatus(kind, text, sub) {
    statusDot.className = `status-dot ${kind}`;
    statusText.textContent = text;
    statusSub.textContent = sub;
  }

  function setModelReady(ready) {
    const was = state.modelReady;
    state.modelReady = ready === true;
    if (!state.modelReady && state.modelFallback) {
      state.modelFallback = false;
      fallbackToggle.checked = false;
      try { localStorage.setItem(FALLBACK_KEY, '0'); } catch { /* ignore */ }
      updateFallbackUI();
      if (was) showToast('The experimental model stopped; fallback is off.');
    }
    if (!state.modelReady) fallbackToggle.disabled = true;
    else fallbackToggle.disabled = false;
    fallbackToggle.title = state.modelReady
      ? 'Use the small local transformer only when the solvers decline an input'
      : 'The optional transformer is not loaded';
  }

  function updateFallbackUI() {
    fallbackToggle.checked = state.modelFallback;
    fallbackNote.classList.toggle('active', state.modelFallback);
    fallbackNote.textContent = state.modelFallback
      ? 'On. Declined inputs may get an experimental transformer reply. It is not a verified math answer.'
      : 'Off by default. It is never used to answer a math problem.';
  }

  function fillModelStats(model) {
    const rows = [
      ['Solver', 'exact symbolic + numeric'],
      ['Model', model.path ? `${formatParams(model.params)} params` : 'not loaded'],
      ['Context', model.context ? `${formatInt(model.context)} tokens` : '—'],
      ['Vocabulary', model.vocabSize ? formatInt(model.vocabSize) : '—'],
    ];
    modelStats.replaceChildren();
    for (const [name, value] of rows) {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = name;
      const dd = document.createElement('dd');
      dd.textContent = value;
      row.append(dt, dd);
      modelStats.appendChild(row);
    }
    const layers = Number(model.layers);
    const heads = Number(model.heads);
    const embd = Number(model.embd);
    if (layers && heads && embd) {
      modelStats.title = `${layers} layers · ${heads} heads · ${embd}-dim embeddings`;
    }
  }

  function fillCapabilities(capabilities) {
    capabilityList.replaceChildren();
    if (!Array.isArray(capabilities) || !capabilities.length) {
      const li = document.createElement('li');
      li.textContent = 'The math engine is still loading its capability list.';
      capabilityList.appendChild(li);
      return;
    }
    // The API sends detailed descriptions; the sidebar shows compact labels.
    const labels = [
      [/arithmetic/i, 'Arithmetic'],
      [/linear|quadratic|polynomial/i, 'Equations'],
      [/systems/i, 'Systems'],
      [/simplify|expand|factor/i, 'Algebra'],
      [/derivatives|integrals|limits|tangent/i, 'Calculus'],
      [/geometry/i, 'Geometry'],
      [/trigonometry/i, 'Trigonometry'],
      [/statistics/i, 'Statistics'],
      [/probability|combinatorics/i, 'Probability'],
      [/matrices/i, 'Matrices'],
      [/percentages|interest|profit|ratios/i, 'Percent & ratio'],
      [/word problems/i, 'Word problems'],
      [/unit conversion/i, 'Units'],
    ];
    const seen = new Set();
    for (const capability of capabilities) {
      const match = labels.find(([pattern]) => pattern.test(capability));
      const label = match ? match[1] : capability;
      if (seen.has(label)) continue;
      seen.add(label);
      const li = document.createElement('li');
      li.textContent = label;
      capabilityList.appendChild(li);
    }
  }

  async function loadStatus() {
    try {
      const response = await fetch('/api/status');
      if (!response.ok) throw new Error(`status ${response.status}`);
      const status = await response.json();
      const model = status.model || {};
      fillModelStats(model);
      fillCapabilities(status.math && status.math.capabilities);
      setModelReady(model.ready === true);

      modelSub.textContent = [
        'Exact solvers',
        model.ready ? 'experimental fallback ready' : 'optional model unavailable',
        'no external API',
      ].join(' · ');
      setStatus('ready', 'Math engine ready', 'deterministic · local');
    } catch {
      setStatus('offline', 'Server offline', 'start ./scripts/start.sh');
      modelStats.replaceChildren();
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = 'Status';
      const dd = document.createElement('dd');
      dd.textContent = 'unreachable';
      row.append(dt, dd);
      modelStats.appendChild(row);
      modelSub.textContent = 'Waiting for the local service on port 3100…';
      setModelReady(false);
    }
  }

  async function refreshHealth() {
    try {
      const response = await fetch('/api/health');
      const health = await response.json();
      if (response.ok && health.ready) {
        setStatus('ready', 'Math engine ready', 'deterministic · local');
      } else {
        setStatus('offline', 'Server unavailable', 'check the local process');
      }
      setModelReady(health.model === true);
    } catch {
      setStatus('offline', 'Server offline', 'start ./scripts/start.sh');
      setModelReady(false);
    }
  }

  function openSidebar() {
    sidebar.classList.add('open');
    sidebarBackdrop.classList.add('show');
    app.classList.add('sidebar-open');
  }

  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('show');
    app.classList.remove('sidebar-open');
  }

  /* ------------------------------------------------------------------ */
  /* events                                                              */
  /* ------------------------------------------------------------------ */

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.busy) {
      showToast('Still computing the previous problem.');
      return;
    }
    const text = input.value;
    input.value = '';
    autoResize();
    updateComposer();
    sendMessage(text);
  });

  input.addEventListener('input', () => {
    autoResize();
    updateComposer();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  clearBtn.addEventListener('click', () => {
    startNewProblem();
  });

  fallbackToggle.addEventListener('change', () => {
    if (fallbackToggle.checked && !state.modelReady) {
      fallbackToggle.checked = false;
      showToast('The experimental model is not loaded.');
      return;
    }
    state.modelFallback = fallbackToggle.checked;
    try { localStorage.setItem(FALLBACK_KEY, state.modelFallback ? '1' : '0'); } catch { /* ignore */ }
    updateFallbackUI();
    showToast(state.modelFallback
      ? 'Experimental fallback is on — it is not a verified math source.'
      : 'Experimental fallback is off.');
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prompt]');
    if (!button) return;
    const prompt = button.getAttribute('data-prompt');
    closeSidebar();
    if (state.busy) {
      showToast('Still computing the previous problem.');
      return;
    }
    sendMessage(prompt);
  });

  menuBtn.addEventListener('click', openSidebar);
  sidebarClose.addEventListener('click', closeSidebar);
  sidebarBackdrop.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSidebar();
  });

  /* ------------------------------------------------------------------ */
  /* boot                                                                */
  /* ------------------------------------------------------------------ */

  try {
    state.modelFallback = localStorage.getItem(FALLBACK_KEY) === '1';
  } catch {
    state.modelFallback = false;
  }
  updateFallbackUI();
  updateComposer();
  autoResize();

  loadStatus().finally(() => {
    if (!state.modelReady && state.modelFallback) {
      state.modelFallback = false;
      updateFallbackUI();
    }
  });
  refreshHealth();
  setInterval(refreshHealth, 20000);

  if (window.matchMedia('(pointer: fine)').matches) {
    setTimeout(() => input.focus(), 300);
  }
})();
