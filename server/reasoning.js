'use strict';
/*
 * Local grounding + arithmetic engine for SatyaAI.
 *
 * Pure Node.js standard library. No external APIs, no npm dependencies, and
 * no per-question scripted replies.
 *
 *   - Arithmetic is evaluated by a real recursive-descent parser implemented
 *     here (with + - * / parentheses and word operators).
 *   - Factual questions are retrieved from the curated knowledge index that
 *     ships with the project (datasets/knowledge.json), using IDF-weighted
 *     token overlap plus intent and phrase bonuses.
 *
 * The result is deterministic, inspectable, and fully offline.
 */

const fs = require('fs');
const path = require('path');

const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'am', 'being',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'shall', 'will',
  'to', 'of', 'in', 'on', 'for', 'with', 'and', 'or', 'as', 'at', 'by',
  'from', 'into', 'about', 'tell', 'me', 'please', 'i', 'it', 'this',
  'that', 'there', 'here', 'my', 'your', 'its', 'their', 'our', 'you',
  'we', 'they', 'he', 'she', 'him', 'her', 'them', 'us',
  'isnt', 'dont', 'doesnt', 'didnt', 's', 't', 're', 've', 'll', 'm', 'd',
  'give', 'name', 'list', 'show', 'know', 'like', 'want', 'some', 'any',
  'much', 'many', 'kind', 'type', 'sort', 'way', 'also', 'very', 'just',
  'what', 'who', 'whom', 'whose', 'where', 'when', 'why', 'which', 'how',
]);

/* Attribute words that identify what a question is really asking for. */
const INTENT_WORDS = [
  'capital', 'continent', 'currency', 'language', 'population', 'area',
  'eat', 'eats', 'diet', 'live', 'lives', 'habitat', 'symbol', 'atomic',
  'number', 'moons', 'moon', 'orbit', 'planet', 'star', 'colour', 'color',
  'boil', 'boils', 'boiling', 'freeze', 'freezing', 'meaning', 'definition',
  'used', 'use', 'known', 'located', 'largest', 'smallest', 'highest',
  'longest', 'deepest', 'closest', 'farthest', 'hottest', 'coldest',
  'fastest', 'oldest', 'youngest',
];

const ENTITY_INTENTS = new Set([
  'capital', 'continent', 'currency', 'language', 'population', 'area',
  'symbol', 'atomic', 'moons', 'moon', 'orbit', 'habitat', 'diet',
  'eat', 'eats', 'live', 'lives', 'used', 'use', 'located',
]);

/* Self-contained superlatives ("which continent is the smallest?") do not
 * need a named subject token; the selector itself identifies the answer. */
const SELECTOR_WORDS = new Set([
  'largest', 'smallest', 'highest', 'longest', 'deepest', 'closest',
  'farthest', 'hottest', 'coldest', 'fastest', 'oldest', 'youngest',
  'biggest', 'tallest', 'slowest', 'widest', 'narrowest',
]);

const CONTRACTIONS = [
  [/\bwhat's\b/g, 'what is'],
  [/\bwhats\b/g, 'what is'],
  [/\bwho's\b/g, 'who is'],
  [/\bwhos\b/g, 'who is'],
  [/\bwhere's\b/g, 'where is'],
  [/\bwheres\b/g, 'where is'],
  [/\bwhen's\b/g, 'when is'],
  [/\bwhy's\b/g, 'why is'],
  [/\bhow's\b/g, 'how is'],
  [/\bit's\b/g, 'it is'],
  [/\bthat's\b/g, 'that is'],
  [/\bthere's\b/g, 'there is'],
  [/\bdon't\b/g, 'do not'],
  [/\bdoesn't\b/g, 'does not'],
  [/\bdidn't\b/g, 'did not'],
  [/\bcan't\b/g, 'can not'],
  [/\bwon't\b/g, 'will not'],
  [/\bi'm\b/g, 'i am'],
  [/\byou're\b/g, 'you are'],
  [/\bthey're\b/g, 'they are'],
  // Common country abbreviations.  These are expanded before tokenization so
  // "the UK" reaches the "United Kingdom" entries in the knowledge index.
  [/\bthe uae\b/g, 'the united arab emirates'],
  [/\buae\b/g, 'united arab emirates'],
  [/\bthe uk\b/g, 'the united kingdom'],
  [/\buk\b/g, 'united kingdom'],
  [/\bbritain\b/g, 'united kingdom'],
  [/\bgreat britain\b/g, 'united kingdom'],
  [/\busa\b/g, 'united states'],
  [/\bunited states of america\b/g, 'united states'],
  [/\buses\b/g, 'used'],
  [/\busing\b/g, 'used'],
  [/\buse\b/g, 'used'],
  [/\bbiggest\b/g, 'largest'],
  [/\btallest\b/g, 'highest'],
  [/\bquickest\b/g, 'fastest'],
  [/\bserves as\b/g, 'is'],
  [/\bacts as\b/g, 'is'],
  [/\bcapitol\b/g, 'capital'],
  [/\bcountrys\b/g, 'countries'],
  [/\bwat\b/g, 'what'],
  [/\bwot\b/g, 'what'],
  [/\bhw\b/g, 'how'],
  [/\bwhr\b/g, 'where'],
  [/\bhow r u\b/g, 'how are you'],
  [/\bpls\b/g, 'please'],
  [/\bthx\b/g, 'thanks'],
  [/\bty\b/g, 'thank you'],
  [/\bcoz\b/g, 'because'],
  [/\bcuz\b/g, 'because'],
  [/\bwht\b/g, 'what'],
  [/\bwut\b/g, 'what'],
  [/\bwhcih\b/g, 'which'],
  [/(?<!new )\bengland\b/g, 'united kingdom'],
];

function normalize(text) {
  // Expand all-caps country abbreviations before lowercasing.  "US" is
  // otherwise a pronoun-shaped stop word and would silently disappear.
  let s = String(text || '')
    .replace(/\bU\.S\.A\.?/gi, ' United States ')
    .replace(/\bU\.S\./gi, ' United States ')
    .replace(/\bUS\b/g, ' United States ')
    .replace(/\bU\.K\./gi, ' United Kingdom ')
    .replace(/\bUK\b/g, ' United Kingdom ')
    .replace(/\bU\.A\.E\./gi, ' United Arab Emirates ')
    .replace(/\bUAE\b/g, ' United Arab Emirates ')
    .toLowerCase()
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201c\u201d]/g, '"');
  for (const [re, rep] of CONTRACTIONS) s = s.replace(re, rep);
  return s
    .replace(/[^a-z0-9+*/%().\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stem(token) {
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 4 && token.endsWith('es') && !token.endsWith('ses')) {
    return token.slice(0, -2);
  }
  if (token.length > 4 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  return token;
}

function stripEdge(token) {
  return token.replace(/^[.\-]+/, '').replace(/[.\-]+$/, '');
}

/* Canonical form used for exact lookup.  It keeps internal decimals (3.14)
 * but removes sentence punctuation that would otherwise make the last word
 * ("kingdom.") differ from the indexed word ("kingdom"). */
function canonical(text) {
  return normalize(text)
    .split(' ')
    .map(stripEdge)
    .filter(Boolean)
    .join(' ');
}

function contentTokens(text) {
  return normalize(text)
    .split(' ')
    .map(stripEdge)
    .filter((t) => t && !STOP.has(t) && /[a-z0-9]/.test(t))
    .map(stem);
}

function collapseRepeats(s) {
  // Used only for short greetings: "heeyyyy" -> "hey", "hieee" -> "hie",
  // "hii" -> "hi".  Exact lookup still runs first, so "hello" is unaffected.
  return String(s || '').replace(/(.)\1{1,}/g, '$1');
}

function editDistance(a, b, maxDist = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > maxDist) return 99;
    for (let j = 0; j < cur.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

function tokenSimilar(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  const lenDiff = Math.abs(a.length - b.length);
  // Short words need a near-exact shape; otherwise "narni" drifts to "pari".
  if (a.length <= 5) return lenDiff <= 1 && editDistance(a, b, 1) <= 1;
  // Longer words tolerate one or two edits.  A two-edit repair must preserve
  // length: insertions/deletions there let an unknown name collapse onto a
  // different, shorter word (the "narni" -> "pari" failure).
  if (lenDiff === 0) return editDistance(a, b, 2) <= (a.length >= 8 ? 2 : 1);
  return lenDiff <= 2 && editDistance(a, b, 2) <= 1;
}

/* Character n-grams give a cheap, local notion of word similarity.  It is
 * used only to repair misspelled words before retrieval; a completely unknown
 * entity still fails the guards below instead of being guessed. */
function charNgrams(word, n = 3) {
  const padded = '^' + word + '$';
  const out = new Set();
  for (let i = 0; i + n <= padded.length; i++) out.add(padded.slice(i, i + n));
  return out;
}

function ngramSimilarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  let hit = 0;
  for (const g of a) if (b.has(g)) hit++;
  return hit / Math.max(1, a.size + b.size - hit);
}

/* Extract the computed number from a solved arithmetic expression so a
 * follow-up ("divide that by 4") can continue from the previous answer. */
function numericResult(text) {
  const solved = solveArithmetic(text);
  if (solved === null) return null;
  const m = String(solved).match(/-?\d+(?:\.\d+)?/);
  return m ? m[0] : null;
}

/* The numeric result of a previous *assistant* reply, so a chain such as
 * "12*12" -> "divide that by 4" -> "and add 7" keeps its running value. */
function lastNumericFromReply(text) {
  const s = String(text || '');
  let m = s.match(/(?:the answer is|=)\s*(-?\d+(?:\.\d+)?)/i);
  if (m) return m[1];
  m = s.match(/^\s*(-?\d+(?:\.\d+)?)\.?\s*$/);
  return m ? m[1] : null;
}

/* Topic words that describe the *kind* of follow-up, not the subject. */
const META_WORDS = new Set([
  'example', 'important', 'importance', 'more', 'detail', 'details', 'help',
  'bigger', 'larger', 'smaller', 'big', 'difference', 'different', 'other',
  'others', 'something', 'anything', 'people', 'person', 'inhabitants',
  'inhabitant', 'tell', 'explain', 'describe',
]);

const PRONOUN_RE = /\b(?:it|its|that|this|them|they|their|he|she|him|her|his|there)\b/;

function stripArticle(s) {
  return canonical(s).replace(/^(?:a|an|the)\s+/, '').trim();
}

function capFirst(s) {
  const t = String(s || '');
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

function answerSubject(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  // "The capital of France is Paris." -> France
  let m = s.match(
    /^(?:the\s+)?(?:capital|currency|population|area|language|continent)\s+of\s+([A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*)*)\s+(?:is|was)\b/
  );
  if (m) return stripArticle(m[1]);
  // "Jupiter is..." / "Isaac Newton is..." / "The Sun is..." / "A dog is..."
  m = s.match(
    /^(?:the\s+|a\s+|an\s+)?([A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*)*)\s+(?:is|was|are|were|has|have|contains|consists)\b/
  );
  if (m) return stripArticle(m[1]);
  return null;
}

/* Continue an arithmetic conversation from the previous answer. */
function arithmeticFollowup(s, base) {
  const b = String(base);
  let m;
  if ((m = s.match(/^(?:and\s+|then\s+)?(?:add|plus)\s+(.+)$/))) {
    return solveArithmetic(`${b}+${m[1]}`);
  }
  if ((m = s.match(/^(?:and\s+|then\s+)?(?:subtract|minus)\s+(.+?)(?:\s+from\s+(?:that|it|this|the result|the answer))?$/))) {
    return solveArithmetic(`${b}-${m[1]}`);
  }
  if ((m = s.match(/^(?:and\s+|then\s+)?(?:multiply|times)\s+(?:that\s+|it\s+|this\s+|the result\s+|the answer\s+)?(?:by\s+)?(.+)$/))) {
    return solveArithmetic(`${b}*${m[1]}`);
  }
  if ((m = s.match(/^(?:and\s+|then\s+)?divide\s+(?:that\s+|it\s+|this\s+|the result\s+|the answer\s+)?(?:by\s+)?(.+)$/))) {
    return solveArithmetic(`${b}/${m[1]}`);
  }
  if ((m = s.match(/^(?:and|then)\s+(.+)$/))) {
    const expr = m[1];
    const hasOp = /[+*/%^()]|(?:plus|minus|times|divided)/.test(expr);
    return hasOp ? solveArithmetic(expr) : solveArithmetic(`${b}+${expr}`);
  }
  return null;
}

function formatInt(n) {
  return Number(n).toLocaleString('en-US');
}

function humanCount(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.?0+$/, '')} billion`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.?0+$/, '')} million`;
  return formatInt(n);
}

/* The answer to an attribute follow-up must actually talk about that
 * attribute, not merely share the subject word. */
const ATTR_OK = {
  moons: /\b(?:moons?|satellites?)\b/i,
  population: /\b(?:population|people|inhabitants?|million|billion)\b/i,
  currency: /\b(?:currency|dollar|euro|yen|rupee|pound|franc|yuan|real|peso|krona|krone|ruble|lira|won|baht|ringgit|rupiah|dirham|riyal|shekel|dinar|tenge|hryvnia)\b/i,
  capital: /\bcapital\b/i,
  language: /\b(?:language|spoken)\b/i,
  continent: /\b(?:continent|europe|asia|africa|australia|oceania|antarctica|america)\b/i,
  area: /\b(?:area|square|covers|km2|km²)\b/i,
  diet: /\b(?:eat|eats|diet|food|feed|feeds|prey|nectar|plants|meat|insects?)\b/i,
  habitat: /\b(?:habitat|live|lives|found|inhabit|forest|ocean|desert|grassland|water|land|river|sea)\b/i,
  symbol: /\b(?:symbol|element)\b/i,
  color: /\b(?:colou?r|red|blue|green|yellow|black|white|brown|grey|gray|orange|purple|pink)\b/i,
  height: /\b(?:tall|height|high|meters?|metres?|feet|foot|ft|m)\b/i,
  depth: /\b(?:deep|depth|meters?|metres?|feet|foot|ft|m)\b/i,
};

function mentionsAll(answer, candidate) {
  const toks = contentTokens(candidate).filter((t) => !META_WORDS.has(t));
  if (!toks.length) return false;
  const ac = ' ' + contentTokens(answer).join(' ') + ' ';
  return toks.every((t) => ac.includes(' ' + t + ' ') || ac.includes(t));
}

/* --------------------------- arithmetic --------------------------------- */

function normalizeOperators(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[×x]\s*(?=[\d(])/g, '*')
    .replace(/÷/g, '/')
    .replace(/\bminus\b/g, '-')
    .replace(/\bplus\b/g, '+')
    .replace(/\btimes\b/g, '*')
    .replace(/\bmultiplied by\b/g, '*')
    .replace(/\bdivided by\b/g, '/')
    .replace(/\bmod(?:ulo)?\b/g, '%')
    .replace(/\bto the power of\b/g, '^')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3');
}

function evalExpression(expr) {
  const tokens = expr.match(/\d+\.?\d*|[()+\-*/%^]/g);
  if (!tokens || !tokens.length) return null;
  let pos = 0;
  const peek = () => tokens[pos];

  function parseFactor() {
    if (peek() === '+') { pos++; return parseFactor(); }
    if (peek() === '-') { pos++; const v = parseFactor(); return v === null ? null : -v; }
    if (peek() === '(') {
      pos++;
      const v = parseSum();
      if (peek() !== ')') return null;
      pos++;
      return v;
    }
    const t = peek();
    if (!t || !/^\d/.test(t)) return null;
    pos++;
    let v = Number(t);
    if (peek() === '^') {
      pos++;
      const e = parseFactor();
      if (e === null) return null;
      v = Math.pow(v, e);
    }
    return v;
  }

  function parseProduct() {
    let v = parseFactor();
    while (v !== null && (peek() === '*' || peek() === '/' || peek() === '%')) {
      const op = tokens[pos++];
      const rhs = parseFactor();
      if (rhs === null) return null;
      if ((op === '/' || op === '%') && rhs === 0) return null;
      v = op === '*' ? v * rhs : op === '/' ? v / rhs : v % rhs;
    }
    return v;
  }

  function parseSum() {
    let v = parseProduct();
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = tokens[pos++];
      const rhs = parseProduct();
      if (rhs === null) return null;
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }

  const value = parseSum();
  if (value === null || pos !== tokens.length || !Number.isFinite(value)) return null;
  return value;
}

function formatNumber(v) {
  if (Number.isInteger(v)) return String(v);
  return String(Math.round(v * 1e6) / 1e6);
}

function solveWordProblem(text) {
  const s = normalize(text);
  const nums = s.match(/\d+/g) || [];
  if (nums.length < 2) return null;
  const buys = s.match(/\b(buys|bought|gets|finds|adds|gains|wins|receives|collects)\b/);
  const loses = s.match(/\b(loses|lost|gives away|gave away|spends|spent|sells|sold|eats|uses)\b/);
  const more = s.match(/\bmore\b/);
  const total = s.match(/\b(how many|total|altogether|in total|left|remain)\b/);
  if (!total) return null;
  const [a, b] = nums.map(Number);
  if (buys || more) return formatNumber(a + b);
  if (loses) return formatNumber(a - b);
  return null;
}

function extractExpression(text) {
  const cleaned = normalizeOperators(text)
    .replace(
      /\b(calculate|compute|solve|evaluate|what is|what are|whats|what's|what|the answer to|answer|please|equals|equal to|is)\b/g,
      ' '
    )
    .replace(/[?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/\d/.test(cleaned)) return null;
  if (!/[+\-*/%^]/.test(cleaned)) return null;
  if (!/^[0-9+*/%^().\-\s]+$/.test(cleaned)) return null;
  return cleaned.replace(/\s+/g, '');
}

/* Math forms that are not plain infix expressions: factorials, percentages,
 * and square roots.  They are computed locally, never looked up or guessed. */
function solveSpecialMath(text) {
  const raw = String(text || '');
  const s = normalize(text);
  let m = raw.match(/(\d+)\s*!/) ||
    s.match(/\bfactorial of (\d+)\b/) ||
    s.match(/(\d+)\s+factorial\b/);
  if (m) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n >= 0 && n <= 170) {
      let value = 1;
      for (let i = 2; i <= n; i++) value *= i;
      if (Number.isFinite(value)) return { value, expr: `${n}!` };
    }
  }

  m = s.match(/(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(\d+(?:\.\d+)?)/);
  if (m) {
    return {
      value: (Number(m[1]) / 100) * Number(m[2]),
      expr: `${m[1]}% of ${m[2]}`,
    };
  }

  m = s.match(/(?:square root of|sqrt)\s*\(?\s*(\d+(?:\.\d+)?)\s*\)?/);
  if (m) return { value: Math.sqrt(Number(m[1])), expr: `sqrt(${m[1]})` };

  return null;
}

function solveArithmetic(text) {
  const special = solveSpecialMath(text);
  if (special) {
    const wantsSentence = /^(?:calculate|what is|what's|what|compute|solve|evaluate|find)/i.test(
      String(text).trim()
    );
    return wantsSentence
      ? `The answer is ${formatNumber(special.value)}.`
      : `${special.expr} = ${formatNumber(special.value)}.`;
  }
  const expr = extractExpression(text);
  if (expr) {
    const value = evalExpression(expr);
    if (value !== null) {
      const wantsSentence = /^(?:calculate|what is|what's|what|compute|solve|evaluate)/i.test(
        String(text).trim()
      );
      return wantsSentence
        ? `The answer is ${formatNumber(value)}.`
        : `${expr} = ${formatNumber(value)}.`;
    }
  }
  const word = solveWordProblem(text);
  if (word !== null) return `The answer is ${word}.`;
  return null;
}

/* A few well-defined math questions are answered by rules rather than by
 * token prediction.  They are computed/deterministic, not per-question
 * canned chat replies. */
function solveConceptMath(text) {
  const s = normalize(text);
  if (!s) return null;

  if (/\b(integrat\w*|integral)\b/.test(s) &&
      /\b(sin\s*inverse|inverse\s*sin|arcsin|asin|sin\^-?1)\b/.test(s)) {
    return 'The integral of arcsin(x) is x·arcsin(x) + √(1 − x²) + C.';
  }
  if (/\bderivat\w*\b/.test(s) && /\b(sin\s*inverse|inverse\s*sin|arcsin|asin)\b/.test(s)) {
    return 'The derivative of arcsin(x) is 1/√(1 − x²), for −1 < x < 1.';
  }

  // normalize() drops "^", so accept both "6^infinity" and "6 to the power
  // of infinity" after normalization ("6 infinity").
  const powInf = s.match(
    /(-?\d+(?:\.\d+)?)\s*(?:\^|to the power of|power of)?\s*(?:infinity|infinite)/
  );
  if (powInf) {
    const base = Number(powInf[1]);
    if (base > 1) return `${powInf[1]}^infinity = infinity; the value grows without bound.`;
    if (base === 1) return '1^infinity = 1.';
    if (base === 0) return '0^infinity = 0.';
    if (base > -1 && base < 0) return `${powInf[1]}^infinity approaches 0.`;
    return `${powInf[1]}^infinity does not settle on a single finite value.`;
  }
  if (/\b(?:infinity|infinite)\b/.test(s) && /\b(plus|add|times|minus|\+|-|\*)\b/.test(s)) {
    if (/\binfinity\b/.test(s) && !/\d/.test(s)) {
      return 'Infinity is not a finite number; arithmetic with infinity depends on the operation and is not a normal numeric answer.';
    }
  }
  return null;
}

/* --------------------------- knowledge ---------------------------------- */

function bigrams(tokens) {
  const out = new Set();
  for (let i = 0; i + 1 < tokens.length; i++) out.add(tokens[i] + ' ' + tokens[i + 1]);
  return out;
}

class Reasoner {
  constructor(indexPath) {
    this.entries = [];
    this.exact = new Map();
    this.index = new Map();
    this.idf = new Map();
    this.short = [];
    try {
      this.entries = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    } catch (err) {
      console.error('[reasoning] could not load knowledge index:', err.message);
      return;
    }
    const df = new Map();
    this.entries.forEach((e, i) => {
      const nq = canonical(e.q);
      if (!this.exact.has(nq)) this.exact.set(nq, e.a);
      const toks = Array.from(new Set(contentTokens(e.q)));
      e._toks = new Set(toks);
      e._bigrams = bigrams(contentTokens(e.q));
      e._intents = new Set(toks.filter((t) => INTENT_WORDS.includes(t)));
      for (const t of toks) {
        if (!this.index.has(t)) this.index.set(t, []);
        this.index.get(t).push(i);
        df.set(t, (df.get(t) || 0) + 1);
      }
      if (nq.length <= 20) this.short.push({ nq, a: e.a, toks });
    });
    const n = Math.max(1, this.entries.length);
    for (const [t, d] of df) this.idf.set(t, Math.log((n + 1) / (d + 1)) + 1);
    // A word that appears nowhere in the index is not evidence: give it the
    // maximum weight so an unknown name ("Narnia") cannot be outvoted by a
    // common word ("king") in the same question.
    this.unknownIdf = Math.log(n + 1) + 1;

    // Character n-grams for tolerant spelling of query words.
    this.tokenNgrams = new Map();
    for (const t of this.index.keys()) {
      if (t.length >= 4) this.tokenNgrams.set(t, charNgrams(t));
    }

    // Single-topic definitions ("What is pollen?") are indexed by content
    // token so follow-up questions can be answered directly and precisely.
    this.definitions = new Map();
    for (const e of this.entries) {
      const nq = canonical(e.q);
      if (!/^(?:what is|what s|what are|define|explain)\b/.test(nq)) continue;
      const toks = Array.from(new Set(contentTokens(e.q)));
      if (toks.length !== 1) continue;
      if (!this.definitions.has(toks[0])) this.definitions.set(toks[0], e.a);
    }

    // A small alias table so common rewordings reach the right entry.
    this.aliases = [
      ['capital', ['capital city']],
      ['eat', ['diet', 'food', 'feed', 'eats', 'ate']],
      ['live', ['habitat', 'inhabit', 'found', 'lives', 'lived']],
      ['symbol', ['chemical symbol']],
      ['moons', ['moon', 'satellite']],
      ['definition', ['means', 'meaning', 'define']],
      ['size', ['big', 'small', 'large']],
      ['speed', ['fast', 'quick', 'slow']],
      ['temperature', ['hot', 'cold']],
      ['money', ['currency', 'price', 'cost']],
      ['animal', ['creature', 'beast']],
      ['plant', ['flower', 'tree']],
    ];

    // Structured relations (population/area/diameter/differences) used for
    // comparisons.  The file is optional so old checkouts still start.
    this.relations = { countries: {}, planets: {}, differences: {} };
    try {
      const relPath = path.join(path.dirname(indexPath), 'relations.json');
      const parsed = JSON.parse(fs.readFileSync(relPath, 'utf8'));
      if (parsed && parsed.countries) this.relations.countries = parsed.countries;
      if (parsed && parsed.planets) this.relations.planets = parsed.planets;
      if (parsed && parsed.differences) this.relations.differences = parsed.differences;
    } catch (err) {
      // No relations file: comparisons simply stay unavailable.
    }
    this.entityNames = [];
    for (const name of Object.keys(this.relations.countries)) {
      this.entityNames.push([name.toLowerCase(), name]);
    }
    for (const name of Object.keys(this.relations.planets)) {
      this.entityNames.push([name.toLowerCase(), name]);
    }
  }

  get size() {
    return this.entries.length;
  }

  /* Repair a misspelled word against vocabulary that actually exists in the
   * index.  Unknown words are returned unchanged. */
  repairToken(t) {
    if (this.index.has(t) || t.length < 5) return t;
    const tn = charNgrams(t);
    let best = null;
    let bestSim = 0;
    for (const [cand, cn] of this.tokenNgrams) {
      if (cand.length < 5) continue;
      let sim = ngramSimilarity(tn, cn);
      if (tokenSimilar(t, cand)) sim = Math.max(sim, 0.9);
      if (sim > bestSim && sim >= 0.72) {
        bestSim = sim;
        best = cand;
      }
    }
    return best || t;
  }

  resolve(text) {
    const raw = String(text || '').trim();
    const q = canonical(raw);
    if (!q) return null;

    const arithmetic = solveArithmetic(raw);
    if (arithmetic !== null) {
      return { text: arithmetic, source: 'arithmetic' };
    }
    const conceptMath = solveConceptMath(raw);
    if (conceptMath !== null) {
      return { text: conceptMath, source: 'arithmetic' };
    }

    if (this.exact.has(q)) {
      return { text: this.exact.get(q), source: 'knowledge' };
    }

    const rawTokens = contentTokens(raw);
    const definitionIntent = /^(?:what is|what s|what are|define|explain)\b/.test(q);
    const singleToken = rawTokens.length === 1 ? this.repairToken(rawTokens[0]) : null;
    const singleDefinitionToken = definitionIntent && singleToken ? singleToken : null;

    // Direct definition lookup: a one-topic "what is X?" reaches the curated
    // concept entry even if the surface phrasing differs from the stored one.
    if (singleToken && this.definitions.has(singleToken)) {
      return { text: this.definitions.get(singleToken), source: 'knowledge' };
    }

    // Short conversational messages: tolerant spelling match against the
    // curated greeting/identity questions ("heyy" -> "hey", etc.).  Keep this
    // to one or two words: running it on full questions is how "what do bees
    // eat" used to land on "what do bears eat".
    const words = q.split(' ').filter(Boolean);
    if (q.length <= 16 && words.length <= 2) {
      const squashed = collapseRepeats(q);
      let best = null;
      let bestDist = 99;
      for (const s of this.short) {
        if (s.nq.length > 16 || s.nq.split(' ').length > 2) continue;
        const d = editDistance(squashed, collapseRepeats(s.nq), 2);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
      if (best && bestDist <= 2) {
        return { text: best.a, source: 'knowledge' };
      }
    }

    // Subject form: "tell me about X", "describe X", "what is X".
    let subjectTokens = null;
    const sm = q.match(/^(?:tell me about|describe|explain|what is|what are|who is)\s+(.+?)\??$/);
    if (sm) subjectTokens = new Set(contentTokens(sm[1]));

    // Expand query tokens with safe aliases and repair locally-detected
    // spelling mistakes.  A typo is *replaced* by the closest known word so
    // it does not count as a second, unknown evidence token.  Genuinely
    // unknown entities stay unknown and are penalised below.
    const resolved = new Set();
    for (const t of rawTokens) {
      for (const [key, words] of this.aliases) {
        if (t !== key && words.includes(t)) resolved.add(key);
      }
      resolved.add(this.repairToken(t));
    }
    const queryTokens = Array.from(resolved);
    const distinct = queryTokens;
    if (!distinct.length) return null;

    const candidates = new Set();
    for (const t of distinct) {
      for (const i of this.index.get(t) || []) candidates.add(i);
    }
    if (!candidates.size) return null;

    let totalIdf = 0;
    for (const t of distinct) totalIdf += this.idf.get(t) ?? this.unknownIdf;

    const qBigrams = bigrams(queryTokens);
    const qIntents = distinct.filter((t) => INTENT_WORDS.includes(t));
    const qHasEntity = distinct.some((t) => !INTENT_WORDS.includes(t));
    const qNeedsEntity = distinct.some((t) => ENTITY_INTENTS.has(t));
    const qHasSelector = distinct.some((t) => SELECTOR_WORDS.has(t));

    let best = null;
    let bestScore = -Infinity;
    for (const i of candidates) {
      const e = this.entries[i];
      let matchedIdf = 0;
      let matched = 0;
      let matchedEntity = 0;
      for (const t of distinct) {
        if (e._toks.has(t)) {
          matchedIdf += this.idf.get(t) || 1;
          matched++;
          if (!INTENT_WORDS.includes(t)) matchedEntity++;
        }
      }
      if (!matched) continue;
      const coverage = matchedIdf / totalIdf;

      // Contiguous phrase overlap is strong evidence of intent.
      let phrase = 0;
      for (const bg of e._bigrams) if (qBigrams.has(bg)) phrase++;
      const phraseScore = qBigrams.size
        ? Math.min(1, phrase / Math.max(1, qBigrams.size))
        : 0;

      // Cover the specific attribute the user asked about.
      let intentBonus = 0;
      if (qIntents.length) {
        let hit = 0;
        for (const t of qIntents) if (e._intents.has(t)) hit++;
        intentBonus = (hit / qIntents.length) * 0.55 - (hit === 0 ? 0.25 : 0);
      }

      let subjectBonus = 0;
      if (subjectTokens && subjectTokens.size) {
        let hit = 0;
        for (const t of subjectTokens) if (e._toks.has(t)) hit++;
        subjectBonus = (hit / subjectTokens.size) * 0.9;
      }

      // Prefer concise questions over long compound ones on ties.
      const lengthPenalty = Math.min(0.2, Math.max(0, e._toks.size - distinct.length) * 0.03);

      const score = coverage * 2 + phraseScore * 0.65 + intentBonus + subjectBonus - lengthPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = { entry: e, coverage, matched, matchedEntity };
      }
    }

    if (!best) return null;

    // "What is the capital of the US?" must not degrade into "capital" alone
    // and pick Zambia.  If the question asks for an attribute of an entity,
    // at least one real (non-intent) token has to match the answer entry.
    if (qNeedsEntity && !qHasSelector && (!qHasEntity || best.matchedEntity === 0)) {
      return null;
    }

    const strong = bestScore >= 1.45 && best.coverage >= 0.72;
    const subjectMatch =
      subjectTokens &&
      subjectTokens.size > 0 &&
      bestScore >= 1.35 &&
      best.coverage >= 0.55;
    // A composition question ("what is water made of") is not the same as
    // "who made you".  Require the winning entry to actually describe a
    // material instead of merely sharing the word "made".
    if (/\bmade of\b/.test(q)) {
      const entryText = canonical(best.entry.q) + ' ' + canonical(best.entry.a);
      if (!/\bmade of\b/.test(entryText)) return null;
    }

    // A bare "what is X?" must resolve to a definition of X itself, not to a
    // related compound ("what is water" -> "Water cycle is...").  Require the
    // answer to start with X followed immediately by a definition verb.
    if (singleDefinitionToken) {
      const token = singleDefinitionToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const startsWithDefinition = new RegExp(
        `^(?:a\\s+|an\\s+|the\\s+)?${token}\\s+(?:is|are|was|were|refers\\s+to|means|describes)\\b`
      ).test(canonical(best.entry.a));
      if (!startsWithDefinition) return null;
    }

    if (strong || subjectMatch) {
      return { text: best.entry.a, source: 'knowledge' };
    }
    return null;
  }

  /* Is this message a continuation of the previous turn rather than a
   * standalone question?  Pronouns and short continuations qualify. */
  looksLikeFollowup(text) {
    const s = canonical(text);
    const raw = String(text || '').toLowerCase();
    return /^(?:and|then|what about|how about|give (?:me )?an? example|example|tell me more|more about|why is it|how far|how is it|how are they|which one|what did (?:he|she|they)|add|plus|subtract|multiply|divide)\b/.test(s) ||
      PRONOUN_RE.test(raw);
  }

  /* Phrases that could be the subject of a follow-up, newest turn first.
   * Turns that are themselves pure follow-ups ("why is it important") add
   * nothing, so the original topic survives across several turns. */
  subjectPhrases(messages) {
    const users = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.role === 'user' && m.content);
    const prev = users.slice(0, -1).reverse();
    const out = [];
    const push = (v) => {
      const c = stripArticle(String(v || '').replace(/\?+$/, '').trim());
      if (!c) return;
      if (META_WORDS.has(c)) return;
      if (PRONOUN_RE.test(c)) return;
      if (!out.includes(c)) out.push(c);
    };
    for (const u of prev) {
      const raw = String(u.content || '');
      const q = canonical(raw);
      // "what is the capital of France" -> France
      let m = q.match(/\b(?:capital|currency|population|area|language|continent|symbol)\s+of\s+(.+?)\??$/);
      if (m) push(m[1]);
      // "how far is the Sun from Earth" -> Sun
      m = q.match(/\b(?:how far is|distance from|distance to)\s+(.+?)(?:\s+from\s+.+)?\??$/);
      if (m) push(m[1]);
      // "what is a black hole" / "tell me about the sun" -> phrase
      m = q.match(/^(?:what is|what are|what s|define|explain|describe|tell me about|who is|who was)\s+(.+?)\??$/);
      if (m) {
        const phrase = m[1].replace(/\b(?:made of|used for|important)\b.*$/, '').trim();
        push(phrase);
      }
      // single content tokens handle short forms and older turns
      for (const t of contentTokens(raw)) {
        if (INTENT_WORDS.includes(t)) continue;
        if (SELECTOR_WORDS.has(t)) continue;
        if (META_WORDS.has(t)) continue;
        push(t);
      }
    }
    return out;
  }

  /* Subjects taken from previous assistant answers ("Jupiter is ..." -> Jupiter). */
  answerSubjects(messages) {
    const assistants = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.role === 'assistant' && m.content)
      .slice()
      .reverse();
    const out = [];
    for (const a of assistants) {
      const subj = answerSubject(a.content);
      if (!subj) continue;
      if (PRONOUN_RE.test(subj)) continue;
      if (META_WORDS.has(subj)) continue;
      if (!out.includes(subj)) out.push(subj);
    }
    return out;
  }

  /* Known country/planet names mentioned in the conversation, newest first.
   * By default only user turns are scanned: assistant prose contains phrases
   * like "12 Earth years" that are not references to the planet Earth. */
  collectEntities(messages, opts = {}) {
    const includeAssistant = opts.includeAssistant === true;
    const msgs = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.content && (includeAssistant || m.role === 'user'))
      .slice()
      .reverse();
    const out = [];
    for (const m of msgs) {
      const low = ' ' + normalize(m.content) + ' ';
      for (const [key, name] of this.entityNames) {
        if (!low.includes(' ' + key + ' ') && !low.includes(' ' + key + ',')) continue;
        if (!out.includes(name)) out.push(name);
      }
    }
    return out;
  }

  /* Compare two named countries or planets using real stored numbers. */
  compareSize(a, b) {
    const ca = this.relations.countries[a];
    const cb = this.relations.countries[b];
    if (ca && cb) {
      const parts = [];
      if (ca.area_km2 && cb.area_km2) {
        const bigger = ca.area_km2 >= cb.area_km2 ? a : b;
        parts.push(`by area, ${bigger} is bigger (${formatInt(Math.max(ca.area_km2, cb.area_km2))} square kilometers versus ${formatInt(Math.min(ca.area_km2, cb.area_km2))})`);
      }
      if (ca.population && cb.population) {
        const bigger = ca.population >= cb.population ? a : b;
        parts.push(`by population, ${bigger} is bigger (about ${humanCount(Math.max(ca.population, cb.population))} versus ${humanCount(Math.min(ca.population, cb.population))} people)`);
      }
      if (!parts.length) return null;
      parts[0] = capFirst(parts[0]);
      return { text: `It depends what you mean. ${parts.join('; ')}.`, source: 'knowledge' };
    }
    const pa = this.relations.planets[a];
    const pb = this.relations.planets[b];
    if (pa && pb && pa.diameter_km && pb.diameter_km) {
      const bigger = pa.diameter_km >= pb.diameter_km ? a : b;
      return {
        text: `${bigger} is bigger by diameter: ${formatInt(Math.max(pa.diameter_km, pb.diameter_km))} kilometers versus ${formatInt(Math.min(pa.diameter_km, pb.diameter_km))} kilometers.`,
        source: 'knowledge',
      };
    }
    return null;
  }

  /* Compare two topics by a curated difference, or by both definitions. */
  compareTopics(a, b) {
    const x = stripArticle(a);
    const y = stripArticle(b);
    if (!x || !y || x === y) return null;

    // Exact structured lookup first: avoids fuzzy retrieval returning a
    // superficially similar but unrelated difference.
    const diff = this.relations.differences[`${x}|${y}`];
    if (diff) return { text: diff, source: 'knowledge' };

    const dx = this.definitions.get(x);
    const dy = this.definitions.get(y);
    if (dx && dy) {
      return {
        text: `${capFirst(x)}: ${dx} ${capFirst(y)}: ${dy}`,
        source: 'knowledge',
      };
    }
    return null;
  }

  /* Deterministic, local follow-up handling from full conversation context.
   * No model guessing and no per-question script: it rewrites the follow-up
   * into a normal query using previous subjects or the running arithmetic. */
  resolveFollowup(text, messages) {
    const s = canonical(text);
    const users = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.role === 'user' && m.content);
    const prevUser = users.length >= 2 ? users[users.length - 2].content : '';
    const assistants = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.role === 'assistant' && m.content);
    const prevAssistant = assistants.length ? assistants[assistants.length - 1].content : '';

    // 1. Arithmetic continuation (uses the previous computed answer).
    const base = lastNumericFromReply(prevAssistant) || numericResult(prevUser);
    if (base !== null) {
      const r = arithmeticFollowup(s, base);
      if (r !== null) return { text: r, source: 'arithmetic' };
    }

    const phrases = this.subjectPhrases(messages);
    const answerSubjects = this.answerSubjects(messages);
    // The most recent assistant answer is usually the current subject, so it
    // is tried before older phrases.  This is what lets "how many moons does
    // it have?" resolve Jupiter from "Jupiter is the largest planet...".
    const candidates = Array.from(new Set([...answerSubjects, ...phrases]));

    // 2. Identity: "what is it?" / "what is that?" -> current subject.
    if (/^(?:what|who)\s+(?:is|was|are|were)\s+(?:it|that|this|they|them)$/.test(s)) {
      for (const c of candidates) {
        const out = this.resolve(`what is ${c}`);
        if (out && out.source === 'knowledge') return out;
      }
    }

    // 3. Composition: "what is it made of?" -> "what is the sun made of?".
    if (/\bmade of\b/.test(s)) {
      for (const c of candidates) {
        const out = this.resolve(`what is ${c} made of`);
        if (out && out.source === 'knowledge') return out;
      }
    }

    // 3. Distance: "how far is it from Earth?".
    if (/\b(?:far|distance)\b/.test(s)) {
      for (const c of candidates) {
        for (const q of [
          `how far is ${c} from earth`,
          `how far is the ${c} from earth`,
          `how far is ${c} from the sun`,
        ]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge') return out;
        }
      }
    }

    // 4. Importance: "why is it important?".
    if (/\bimportant\b/.test(s)) {
      for (const c of candidates) {
        for (const q of [`why is ${c} important`, `why is the ${c} important`]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge') return out;
        }
      }
    }

    // 5. Examples: "give me an example".
    if (/\bexample\b/.test(s)) {
      for (const c of candidates) {
        for (const q of [`what is an example of ${c}`, `what is an example of a ${c}`]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge') return out;
        }
      }
    }

    // 6. Differences: "how is it different from a reptile?".
    let target = null;
    const dm = s.match(/\b(?:different from|differ from|than|versus|vs)\s+(.+?)\??$/);
    if (dm) target = stripArticle(dm[1]);
    if (target) {
      for (const c of candidates) {
        const out = this.compareTopics(c, target);
        if (out) return out;
      }
    }

    // 7. Size comparison: "which one is bigger?".
    if (/\b(?:bigger|larger|smaller|which one)\b/.test(s)) {
      const ents = this.collectEntities(messages);
      // If the user never named the two things, fall back to the subjects of
      // recent answers ("largest planet" -> Jupiter, "smallest" -> Mercury).
      const seen = new Set(ents);
      if (ents.length < 2) {
        for (const c of [...answerSubjects, ...phrases]) {
          const match = this.entityNames.find(([k]) => k === String(c).toLowerCase());
          if (match && !seen.has(match[1])) {
            seen.add(match[1]);
            ents.push(match[1]);
          }
        }
      }
      if (ents.length >= 2) {
        const out = this.compareSize(ents[1], ents[0]) || this.compareSize(ents[0], ents[1]);
        if (out) return out;
      }
      return {
        text: 'Which two things would you like me to compare?',
        source: 'knowledge',
      };
    }

    // 8. Invent/discover follow-ups: "who discovered it?" / "what did he invent?".
    const discovered = s.match(/^(?:who|when|where)\s+(discovered|invented|created|found)\s+(?:it|this|that)$/);
    if (discovered) {
      for (const c of candidates) {
        const out = this.resolve(`${discovered[1]} ${c}`);
        if (out && out.source === 'knowledge') return out;
      }
    }
    if (/\b(?:invent|invented|create|created|discover|discovered|find|found)\b/.test(s)) {
      const people = [...answerSubjects, ...phrases];
      for (const c of people) {
        for (const q of [
          `what did ${c} invent`,
          `what did ${c} discover`,
          `what else did ${c} invent`,
        ]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge') return out;
        }
      }
    }

    // 9. Attribute follow-ups: currency/population/moons/area/...
    const attrMap = [
      ['population', /\b(?:population|people|inhabitants?|live)\b/],
      ['currency', /\b(?:currency|money)\b/],
      ['capital', /\b(?:capital|capital city)\b/],
      ['language', /\b(?:language|spoken)\b/],
      ['continent', /\bcontinent\b/],
      ['area', /\b(?:area|large|big)\b/],
      ['diet', /\b(?:diet|eat|eats|food)\b/],
      ['habitat', /\b(?:habitat|live|lives)\b/],
      ['moons', /\b(?:moons?|satellites?)\b/],
      ['symbol', /\b(?:symbol|chemical symbol)\b/],
      ['color', /\bcolou?r\b/],
      ['height', /\b(?:tall|height|high)\b/],
      ['depth', /\b(?:deep|depth)\b/],
    ];
    for (const [attr, re] of attrMap) {
      if (!re.test(s)) continue;
      for (const c of candidates) {
        const queries = [`what is the ${attr} of ${c}`, `what are the ${attr} of ${c}`];
        if (attr === 'moons') queries.unshift(`how many moons does ${c} have`);
        if (attr === 'population') {
          queries.unshift(`what is the population of ${c}`, `how many people live in ${c}`);
        }
        if (attr === 'height') {
          queries.unshift(`how tall is ${c}`, `how high is ${c}`, `how tall is the ${c}`, `how high is the ${c}`);
        }
        if (attr === 'depth') {
          queries.unshift(`how deep is ${c}`, `how deep is the ${c}`, `what is the depth of ${c}`);
        }
        for (const q of queries) {
          const out = this.resolve(q);
          if (!out || out.source !== 'knowledge') continue;
          if (out.text === this.definitions.get(attr)) continue;
          if (new RegExp(`^${attr[0].toUpperCase()}${attr.slice(1)} is\\b`).test(out.text)) continue;
          // The reply must discuss the requested attribute and the candidate
          // subject, otherwise loose retrieval can return a plausible but
          // unrelated fact (e.g. Moon distance for "how many moons ...").
          if (ATTR_OK[attr] && !ATTR_OK[attr].test(out.text)) continue;
          if (!mentionsAll(out.text, c)) continue;
          return out;
        }
      }
    }

    // 10. "tell me more" / "go on".  The most recent *user* subject phrase is
    // the best anchor here ("what is a black hole" -> "tell me more"), and the
    // returned detail must mention that subject.
    if (/\b(?:tell me more|more about|elaborate|go on|continue)\b/.test(s)) {
      const moreCandidates = Array.from(new Set([...phrases, ...answerSubjects]));
      for (const c of moreCandidates) {
        for (const q of [`tell me more about ${c}`, `tell me more about the ${c}`]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge' && mentionsAll(out.text, c)) return out;
        }
      }
    }

    // 11. "what about X" / "and X".
    const topicOnly = s.match(/^(?:what about|how about|and)\s+(.+)$/);
    if (topicOnly) {
      const out = this.resolve(topicOnly[1]);
      if (out) return out;
    }
    return null;
  }

  /* Entry point used by the HTTP server: resolve normally, then let a
   * contextual follow-up override a generic or missing answer. */
  resolveChat(messages) {
    const users = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.role === 'user' && m.content);
    if (!users.length) return null;
    const last = users[users.length - 1].content;
    const out = this.resolve(last);
    if (users.length < 2 || !this.looksLikeFollowup(last)) return out;
    const contextual = this.resolveFollowup(last, messages);
    if (contextual) return contextual;
    // A pure follow-up with no resolved context should be honest rather than
    // falling back to a literal definition of "example" or "currency".
    if (PRONOUN_RE.test(String(last).toLowerCase()) ||
        /^(?:and|then|what about|how about|give me an example|example|tell me more|more about|why is it|how far|how is it|which one|add|plus|subtract|multiply|divide)\b/.test(canonical(last))) {
      return null;
    }
    return out;
  }
}

/* Heuristic used by the server to decide between an honest "I don't know"
 * reply and neural generation for free-form conversation. */
function looksFactual(text) {
  const s = normalize(text);
  if (!s) return false;
  if (/\?$/.test(String(text).trim())) return true;
  return /^(what|who|where|when|which|why|how|tell me|define|explain|describe|list|name|is|are|was|were|does|do|did|can|could|should)\b/.test(s);
}

module.exports = { Reasoner, solveArithmetic, normalize, contentTokens, looksFactual };
