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
  s = s.replace(/\bwhat\s+(?:actually|exactly|really|precisely)\s+(is|are)\b/g, 'what $1');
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
  length: /\b(?:long|length|kilometers?|kilometres?|km|miles|meters?|metres?)\b/i,
  depth: /\b(?:deep|depth|meters?|metres?|feet|foot|ft|m)\b/i,
  diameter: /\b(?:diameter|kilometers?|kilometres?|\bkm\b)\b/i,
  atomicnumber: /\b(?:atomic number|proton number|\bnumber\s+\d+\b)/i,
  elementtype: /\b(?:element|metal|nonmetal|metalloid|halogen|gas)\b/i,
  distance: /\b(?:far|distance|kilometers?|kilometres?|miles|\bkm\b)/i,
  importance: /\b(?:important|because|matters?|significant)/i,
  example: /\b(?:example|such as|for instance|include)/i,
  inventor: /\b(?:discovered|invented|credited|developed|built|founded)/i,
  when: /\b(?:\d{3,4}|year|bce|ce)\b/i,
  composition: /\b(?:made\s+of|composed\s+of|hydrogen|oxygen|carbon|rock|metal|water)/i,
};

const LEN_UNITS = {
  m: 1, meter: 1, metre: 1, meters: 1, metres: 1,
  km: 1000, kilometer: 1000, kilometre: 1000, kilometers: 1000, kilometres: 1000,
  cm: 0.01, centimeter: 0.01, centimetre: 0.01, centimeters: 0.01, centimetres: 0.01,
  mm: 0.001, millimeter: 0.001, millimetre: 0.001, millimeters: 0.001, millimetres: 0.001,
  inch: 0.0254, inches: 0.0254, in: 0.0254,
  ft: 0.3048, foot: 0.3048, feet: 0.3048,
  yd: 0.9144, yard: 0.9144, yards: 0.9144,
  mile: 1609.344, miles: 1609.344,
};
const MASS_UNITS = {
  g: 1, gram: 1, grams: 1,
  kg: 1000, kilogram: 1000, kilograms: 1000,
  oz: 28.349523, ounce: 28.349523, ounces: 28.349523,
  lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237,
};
const TEMP_UNITS = new Set(['c', 'celsius', 'centigrade', 'f', 'fahrenheit', 'k', 'kelvin']);

function unitKey(u) { return String(u || '').toLowerCase(); }

// Convert a referenced measurement from the previous answer into a new unit.
function conversionFollowup(s, prevAssistant) {
  const text = String(prevAssistant || '');
  if (!text) return null;
  // Detect a conversion request and the target unit.  Longest names first so
  // "miles" is preferred over "m", and a trailing boundary prevents matching
  // inside longer words.
  const allLen = Object.keys(LEN_UNITS);
  const allMass = Object.keys(MASS_UNITS);
  const unitKeys = [...allLen, ...allMass, ...TEMP_UNITS].sort((a, b) => b.length - a.length);
  const targetUnitRe = '(' + unitKeys.join('|') + ')';
  const ask =
    new RegExp(`\\bhow many ${targetUnitRe}\\b.*\\b(?:that|it|this)\\b`, 'i').test(s) ||
    new RegExp(`\\bconvert (?:that|it|this) to ${targetUnitRe}\\b`, 'i').test(s) ||
    new RegExp(`\\b(?:that|it|this) in ${targetUnitRe}\\b`, 'i').test(s);
  if (!ask) return null;
  const tm = s.match(new RegExp(`\\b(?:how many ${targetUnitRe}|convert (?:that|it|this) to ${targetUnitRe}|(?:that|it|this) in ${targetUnitRe})\\b`, 'i'));
  if (!tm) return null;
  const target = unitKey(tm[1] || tm[2] || tm[3]);
  const round = (x) => String(Math.round(x * 100) / 100);

  // Find measurements in the previous answer.
  const lenMassKeys = [...allLen, ...allMass].sort((a, b) => b.length - a.length).join('|');
  const measRe = new RegExp(`(-?\\d[\\d,]*\\.?\\d*)\\s*(${lenMassKeys})\\b`, 'gi');
  const tempRe = /(-?\d[\d,]*\.?\d*)\s*(?:degrees?\s*)?(?:°\s*)?(c|celsius|centigrade|f|fahrenheit|k|kelvin)\b/gi;
  const measures = [];
  let mm;
  while ((mm = measRe.exec(text)) !== null) {
    measures.push({ value: parseFloat(mm[1].replace(/,/g, '')), unit: unitKey(mm[2]) });
  }
  while ((mm = tempRe.exec(text)) !== null) {
    measures.push({ value: parseFloat(mm[1].replace(/,/g, '')), unit: unitKey(mm[2]) });
  }
  if (!measures.length) return null;

  // temperature target
  if (TEMP_UNITS.has(target)) {
    const t = measures.find((m) => TEMP_UNITS.has(m.unit));
    if (!t) return null;
    const toC = (v, u) => {
      if (u === 'f' || u === 'fahrenheit') return (v - 32) * 5 / 9;
      if (u === 'k' || u === 'kelvin') return v - 273.15;
      return v;
    };
    const celsius = toC(t.value, t.unit);
    const orig = `${t.value}`;
    if (target === 'f' || target === 'fahrenheit') {
      return `${orig}${t.unit.startsWith('f') ? 'F' : ''} is about ${round(celsius * 9 / 5 + 32)} degrees Fahrenheit.`;
    }
    if (target === 'k' || target === 'kelvin') {
      return `${orig} is about ${round(celsius + 273.15)} kelvin.`;
    }
    return `${orig} is about ${round(celsius)} degrees Celsius.`;
  }

  if (allLen.includes(target)) {
    const m = measures.find((x) => allLen.includes(x.unit)) || measures[0];
    if (!allLen.includes(m.unit)) return null;
    const base = m.value * LEN_UNITS[m.unit];
    return `${m.value} ${m.unit} is about ${round(base / LEN_UNITS[target])} ${target}.`;
  }
  if (allMass.includes(target)) {
    const m = measures.find((x) => allMass.includes(x.unit)) || measures[0];
    if (!allMass.includes(m.unit)) return null;
    const base = m.value * MASS_UNITS[m.unit];
    return `${m.value} ${m.unit} is about ${round(base / MASS_UNITS[target])} ${target}.`;
  }
  return null;
}

function mentionsAll(answer, candidate) {
  const toks = contentTokens(candidate).filter((t) => !META_WORDS.has(t));
  if (!toks.length) return false;
  const ac = ' ' + contentTokens(answer).join(' ') + ' ';
  return toks.every((t) => ac.includes(' ' + t + ' ') || ac.includes(t));
}

/* ---- local language understanding -------------------------------------
 * The retrieval scorer is strong on exact and near-exact phrasings, but it
 * can mis-route a politely worded or paraphrased question.  This parser
 * extracts an intent and a subject from ordinary English and lets the caller
 * build a canonical lookup, which is then verified against the answer.
 * It is deterministic regex logic over the same normalised text, not a
 * per-question table. */
function stripLeadIns(s) {
  let t = String(s || '').trim();
  for (let i = 0; i < 3; i++) {
    const before = t;
    t = t
      .replace(/^(?:hey|hi|hello|ok|okay)\s+(?:there\s+)?/i, '')
      .replace(/^please\s+/i, '')
      .replace(/^(?:can|could|would|will|do|does|did)\s+you\s+(?:please\s+)?/i, '')
      .replace(/^(?:i\s+(?:want|wanna|would\s+like|need)\s+to\s+know|i\s+wanna\s+know|i\s+am\s+curious\s+about|tell\s+me|i\s+need)\s+/i, '')
      .replace(/^(?:what|how)\s+(?:can|do)\s+you\s+tell\s+me\s+about\s+/i, 'tell me about ')
      .trim();
    if (t === before) break;
  }
  return t;
}

function cleanSubject(s) {
  return String(s || '')
    .replace(/[\s?.!]+$/, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .replace(/^(?:the\s+)?(?:city|country|planet|element|animal)\s+of\s+/i, '')
    .trim();
}

/* Return { intent, subject, target } for a factual question. */
function parseIntent(text) {
  const q = canonical(text);
  const t = stripLeadIns(q);
  const out = { q, t, intent: null, subject: null, target: null };
  if (!t) return out;

  // Comparison / difference first: they carry two subjects.
  let m = t.match(/^(?:what\s+is\s+the\s+)?(?:difference\s+between|compare)\s+(.+?)\s+(?:and|versus|vs)\s+(.+)$/);
  if (m) {
    out.intent = 'difference';
    out.subject = cleanSubject(m[1]);
    out.target = cleanSubject(m[2]);
    return out;
  }
  m = t.match(/^how\s+is\s+(?:a|an|the)?\s*(.+?)\s+different\s+from\s+(?:a|an|the)?\s*(.+)$/);
  if (m) {
    out.intent = 'difference';
    out.subject = cleanSubject(m[1]);
    out.target = cleanSubject(m[2]);
    return out;
  }
  m = t.match(/^(?:which|what)\s+(?:one\s+)?is\s+(?:bigger|larger|smaller)\b/);
  if (m) {
    out.intent = 'compare';
    return out;
  }

  // Attribute questions of the form "<attribute> of X".
  m = t.match(/\b(capital city|type of element|atomic number|chemical symbol|capital|currency|money|language|continent|population|area|size|diameter|symbol|moons?|diet|food|habitat|height|depth|distance)\s+of\s+(.+)$/);
  if (m) {
    const attrWord = m[1];
    const map = {
      capital: 'capital', 'capital city': 'capital', currency: 'currency', money: 'currency',
      language: 'language', continent: 'continent', population: 'population', area: 'area',
      size: 'area', diameter: 'diameter', symbol: 'symbol', 'chemical symbol': 'symbol',
      'atomic number': 'atomicnumber', 'type of element': 'elementtype', moon: 'moons',
      moons: 'moons', diet: 'diet', food: 'diet', habitat: 'habitat', height: 'height',
      depth: 'depth', distance: 'distance',
    };
    out.intent = map[attrWord] || attrWord;
    out.subject = cleanSubject(m[2]);
    return out;
  }

  // Natural-language attribute phrasings.
  if (/\b(?:population|how many people|how many inhabitants|people live|how many live)\b/.test(t)) {
    m = t.match(/(?:population\s+of|people\s+(?:live|living)\s+in|inhabitants?\s+of|live\s+in)\s+(.+)$/);
    out.intent = 'population';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:how\s+(?:big|large)|size)\b/.test(t)) {
    m = t.match(/^how\s+(?:big|large)\s+is\s+(?:the\s+)?(.+)$/) ||
        t.match(/^(?:what\s+is\s+)?the\s+size\s+of\s+(?:the\s+)?(.+)$/);
    out.intent = 'area';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:which|what)\s+continent\b/.test(t)) {
    m = t.match(/^(?:on\s+)?(?:which|what)\s+continent\s+(?:is|are)\s+(?:the\s+)?(.+?)(?:\s+(?:in|on|located))?$/) ||
        t.match(/^(?:which|what)\s+continent\s+does\s+(?:the\s+)?(.+?)\s+belong\s+to$/);
    out.intent = 'continent';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:what|which)\s+language\b|\blanguage\s+(?:is\s+spoken|do\s+they\s+speak)\b/.test(t)) {
    m = t.match(/(?:language\s+(?:is\s+spoken|do\s+they\s+speak)\s+in|language\s+of|language\s+in)\s+(?:the\s+)?(.+)$/);
    out.intent = 'language';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:how tall|how high|height)\b/.test(t)) {
    m = t.match(/^how\s+(?:tall|high)\s+is\s+(?:the\s+)?(.+)$/);
    out.intent = 'height';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:how deep|depth)\b/.test(t)) {
    m = t.match(/^(?:how\s+deep\s+is|what\s+is\s+the\s+depth\s+of)\s+(?:the\s+)?(.+)$/);
    out.intent = 'depth';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:how far|distance)\b/.test(t)) {
    m = t.match(/^how\s+far\s+is\s+(?:the\s+)?(.+?)(?:\s+from\s+(?:the\s+)?(.+))?$/);
    out.intent = 'distance';
    out.subject = m ? cleanSubject(m[1]) : null;
    out.target = m && m[2] ? cleanSubject(m[2]) : null;
    return out;
  }
  if (/\b(?:how many moons|moons does|satellites does)\b/.test(t)) {
    m = t.match(/(?:moons?|satellites?)\s+(?:does|do|of)\s+(?:the\s+)?(.+?)(?:\s+have)?$/);
    out.intent = 'moons';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:why is|why does|why do|importance)\b/.test(t) && /\bimportant\b|\bmatter\b/.test(t)) {
    m = t.match(/^why\s+(?:is|does|do)\s+(?:the\s+)?(.+?)\s+(?:important|matter)$/);
    out.intent = 'importance';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\bexample\b/.test(t)) {
    m = t.match(/(?:example\s+of)\s+(?:a|an|the)?\s*(.+)$/);
    out.intent = 'example';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:tell me more|more about|elaborate)\b/.test(t)) {
    m = t.match(/(?:more about|about)\s+(?:a|an|the)?\s*(.+)$/);
    out.intent = 'detail';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:who\s+(?:discovered|invented|created|built|founded)|what\s+did\s+.+?\s+(?:invent|discover))\b/.test(t)) {
    m = t.match(/^(?:who\s+(?:discovered|invented|created|built|founded)|what\s+did\s+.+?\s+(?:invent|discover))\s+(?:the\s+)?(.+)$/);
    out.intent = 'inventor';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\bwhen\b/.test(t)) {
    m = t.match(/^when\s+(?:did|was|were|is)\s+(?:the\s+)?(.+?)(?:\s+happen|\s+occur|\s+begin|\s+start|\s+end)?$/);
    out.intent = 'when';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:made of|made from|composed of|composition)\b/.test(t)) {
    m = t.match(/(?:made\s+of|made\s+from|composed\s+of|composition\s+of)\s+(?:the\s+)?(.+)$/);
    out.intent = 'composition';
    out.subject = m ? cleanSubject(m[1]) : null;
    return out;
  }
  if (/\b(?:how\s+(?:do|does)|why\s+(?:is|does|do)|explain|describe|what\s+is|what\s+are|define|tell\s+me\s+about)\b/.test(t)) {
    m = t.match(/^(?:how\s+(?:do|does)\s+(?:.+?\s+)?(?:work|happen)|why\s+(?:is|does|do)\s+(?:the\s+)?(.+?)(?:\s+work|\s+happen)?|explain\s+(?:the\s+)?(.+?)(?:\s+simply)?|describe\s+(?:the\s+)?(.+)|what\s+(?:is|are)\s+(?:the\s+|a\s+|an\s+)?(.+?)(?:\s+mean)?|define\s+(?:the\s+)?(.+)|tell\s+me\s+about\s+(?:the\s+|a\s+|an\s+)?(.+))$/);
    if (m) {
      out.intent = 'definition';
      out.subject = cleanSubject(m.slice(1).find(Boolean));
    }
    return out;
  }
  // Bare topic: "photosynthesis?", "black hole".
  if (!/\b(?:what|who|how|why|when|where|which)\b/.test(t) && t.split(' ').length <= 4) {
    out.intent = 'definition';
    out.subject = cleanSubject(t);
  }
  return out;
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
    .replace(/\bsquare\b(?!\s*(?:root|kilomet|kilometer|kilometre|mile|meter|metre|foot|feet|inch|unit|km|cm|mm))/g, 'squared')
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

/* ------------------------- symbolic integration ------------------------- */
// Integrate simple polynomials (and 1/x) in x.  Returns a human-readable
// result or null when the integrand is outside this small symbolic subset.
function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; }

function renderTerm(t, first) {
  // t = { num, den, xpow|null } rendered as a signed term num/den * x^xpow.
  let { num, den, xpow } = t;
  if (num === 0) return '';
  const g = gcd(num, den); num /= g; den /= g;
  if (den < 0) { num = -num; den = -den; }
  const sign = num < 0 ? '-' : (first ? '' : '+');
  const a = Math.abs(num);
  if (xpow === null || xpow === 0) {
    return sign + (den === 1 ? `${a}` : `${a}/${den}`);
  }
  const x = xpow === 1 ? 'x' : `x^${xpow}`;
  let body;
  if (a === 1 && den === 1) body = x;
  else if (den === 1) body = `${a}${x}`;
  else if (a === 1) body = `${x}/${den}`;
  else body = `${a}${x}/${den}`;
  return sign + body;
}

function splitPolyTerms(s) {
  // split on top-level + and - (ignore sign after '^')
  const out = []; let cur = ''; let prev = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ((ch === '+' || ch === '-') && cur !== '' && prev !== '^' && prev !== '+' && prev !== '-' && prev !== '*' && prev !== '/' && prev !== 'e') {
      out.push(cur); cur = ch; prev = ch; continue;
    }
    cur += ch; prev = ch;
  }
  if (cur !== '') out.push(cur);
  return out;
}

function parsePolyTerm(term) {
  let t = term.replace(/\s+/g, '').toLowerCase();
  if (t === '') return null;
  // 1/x is x^-1
  if (t === '1/x' || t === '1/x^1') return { coef: 1, exp: -1, ok: true };
  t = t.replace(/(\d(?:\.\d+)?)x/g, '$1*x').replace(/x(\d(?:\.\d+)?)/g, 'x*$1');
  // constant
  if (!t.includes('x')) {
    const v = Number(t);
    if (Number.isFinite(v)) return { constant: v, ok: true };
    return null;
  }
  // coefficient * x ^ exponent  (coefficient may be implicit, exponent optional)
  const m = t.match(/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))?\*?x(?:\^([+-]?\d+(?:\.\d+)?))?$/);
  if (m) {
    const coef = m[1] !== undefined ? Number(m[1]) : 1;
    const exp = m[2] !== undefined ? Number(m[2]) : 1;
    if (Number.isFinite(coef) && Number.isFinite(exp)) return { coef, exp, ok: true };
  }
  // x * coefficient
  const m2 = t.match(/^x\*([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:\^([+-]?\d+(?:\.\d+)?))?$/);
  if (m2) {
    const coef = Number(m2[1]);
    const exp = m2[2] !== undefined ? Number(m2[2]) : 1;
    if (Number.isFinite(coef) && Number.isFinite(exp)) return { coef, exp, ok: true };
  }
  return null;
}

function integrateSimple(exprRaw) {
  let expr = String(exprRaw || '').toLowerCase().replace(/\s+/g, '').trim();
  if (!expr) return null;
  expr = expr.replace(/dx$/, '');
  if (expr.startsWith('(') && expr.endsWith(')')) expr = expr.slice(1, -1);
  // implicit multiplication 2x -> 2*x
  expr = expr.replace(/(\d(?:\.\d+)?)x/g, '$1*x');
  // 1/x or x^-1 -> ln|x|
  const inverse = /^(?:1\/x|x\^-1|x\^\(-1\))$/.test(expr);
  const terms = splitPolyTerms(expr);
  const parts = [];
  let first = true;
  if (inverse) return 'ln|x| + C';
  for (const term of terms) {
    const p = parsePolyTerm(term);
    if (!p) return null;
    if (p.constant !== undefined) {
      const v = p.constant;
      if (v !== 0) {
        // integer/decimal constant -> c*x  (render as fraction when possible)
        const num = Math.round(v * 1e9); const den = 1e9;
        parts.push(renderTerm({ num, den, xpow: 1 }, first)); first = false;
      }
      continue;
    }
    const exp = p.exp;
    if (exp === -1) {
      parts.push((first ? '' : '+') + 'ln|x|'); first = false; continue;
    }
    // integral of a*x^n = a*x^(n+1)/(n+1)
    const n1 = exp + 1;
    const coef = p.coef;
    let num, den;
    if (Number.isInteger(coef) && Number.isInteger(n1)) { num = coef; den = n1; }
    else { num = Math.round(coef * 1e6); den = Math.round(n1 * 1e6); }
    parts.push(renderTerm({ num, den, xpow: n1 }, first)); first = false;
  }
  if (!parts.length) return '0 + C';
  let out = parts.join('').replace(/^\+/, '').replace(/\+-/g, '-').replace(/--/g, '+');
  return out + ' + C';
}

function differentiateSimple(exprRaw) {
  let expr = String(exprRaw || '').toLowerCase().replace(/\s+/g, '').trim();
  if (!expr) return null;
  if (expr.startsWith('(') && expr.endsWith(')')) expr = expr.slice(1, -1);
  expr = expr.replace(/(\d(?:\.\d+)?)x/g, '$1*x');
  const terms = splitPolyTerms(expr);
  const parts = [];
  let first = true;
  for (const term of terms) {
    const p = parsePolyTerm(term);
    if (!p) return null;
    if (p.constant !== undefined) continue;            // derivative of constant = 0
    // a*x^n -> a*n*x^(n-1)
    const newCoef = p.coef * p.exp;
    if (newCoef === 0) continue;
    const newExp = p.exp - 1;
    let num, den;
    if (Number.isInteger(newCoef)) { num = newCoef; den = 1; }
    else { num = Math.round(newCoef * 1e6); den = 1e6; }
    parts.push(renderTerm({ num, den, xpow: newExp }, first)); first = false;
  }
  if (!parts.length) return '0';
  let out = parts.join('').replace(/^\+/, '').replace(/\+-/g, '-').replace(/--/g, '+');
  return out;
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

  // Symbolic differentiation of simple polynomials in x.
  const rawDeriv = String(text || '').toLowerCase().replace(/[?]/g, ' ').replace(/\s+/g, ' ').trim();
  const arcsinDerivative = /\bderivat\w*\b/.test(rawDeriv) && /\b(sin\s*inverse|inverse\s*sin|arcsin|asin)\b/.test(rawDeriv);
  if (!arcsinDerivative && /\b(derivat\w*|differentiat\w*|d\s*\/\s*dx)\b/.test(rawDeriv)) {
    const dm = rawDeriv.match(/(?:derivative\s+of|differentiate|d\/dx|derivative)\s*(?:the\s+)?(.+)$/);
    if (dm) {
      let fn = dm[1].trim().replace(/\s+dx$/, '').trim();
      fn = fn.replace(/^\(/, '(').replace(/\)$/, ')');
      const result = differentiateSimple(fn);
      if (result !== null) return `The derivative of ${fn} is ${result}.`;
      return `I can differentiate simple polynomials in x, but I cannot symbolically differentiate "${fn}". Try a term like 2x, x^2, x^3 + 1, or 1/x.`;
    }
  }

  // Symbolic integration of simple polynomials in x (and 1/x).  Uses the raw
  // text so "x^2" is not mangled by normalization.  Handled here so it never
  // falls through to noisy retrieval.  Unsupported integrands are declined
  // honestly rather than guessing.
  const rawLower = String(text || '').toLowerCase().replace(/[?]/g, ' ').replace(/\s+/g, ' ').trim();
  const arcsinIntegral = /\b(integrat\w*|integral)\b/.test(rawLower) &&
    /\b(sin\s*inverse|inverse\s*sin|arcsin|asin|sin\^-?1)\b/.test(rawLower);
  if (!arcsinIntegral && /\b(integrat\w*|integral|∫)\b/.test(rawLower)) {
    const im = rawLower.match(/(?:integration|integral|integrate|∫)\s*(?:of\s+)?(.+)$/);
    if (im) {
      let integrand = im[1].trim()
        .replace(/\s+(?:with\s+respect\s+to|wrt|w\.r\.t\.)\s+x.*$/, '')
        .replace(/\s+dx\b.*$/, '')
        .replace(/\bdx$/, '')
        .trim();
      integrand = integrand.replace(/^the\s+/, '');
      const result = integrateSimple(integrand);
      if (result) return `The integral of ${integrand} dx is ${result}.`;
      return `I can integrate simple polynomials in x, but I cannot symbolically integrate "${integrand}". Try a term like 2x, x^2, x^3 + 1, or 1/x.`;
    }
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

  // Elementary geometry with explicit measurements.  These are computed, not
  // looked up, so any reasonable numbers work.
  const round = (x) => {
    const v = Math.round(x * 100) / 100;
    return String(v);
  };
  let m = s.match(/area of a circle (?:with )?(?:a )?radius ([\d.]+)/);
  if (m) {
    const r = Number(m[1]);
    return `The area of a circle with radius ${m[1]} is about ${round(Math.PI * r * r)} square units.`;
  }
  m = s.match(/area of a circle (?:with )?(?:a )?diameter ([\d.]+)/);
  if (m) {
    const r = Number(m[1]) / 2;
    return `The area of a circle with diameter ${m[1]} is about ${round(Math.PI * r * r)} square units.`;
  }
  m = s.match(/circumference of a circle (?:with )?(?:a )?radius ([\d.]+)/);
  if (m) {
    return `The circumference of a circle with radius ${m[1]} is about ${round(2 * Math.PI * Number(m[1]))} units.`;
  }
  m = s.match(/circumference of a circle (?:with )?(?:a )?diameter ([\d.]+)/);
  if (m) {
    return `The circumference of a circle with diameter ${m[1]} is about ${round(Math.PI * Number(m[1]))} units.`;
  }
  m = s.match(/area of a square (?:with )?(?:a )?side (?:of )?([\d.]+)/);
  if (m) {
    return `The area of a square with side ${m[1]} is ${round(Number(m[1]) ** 2)} square units.`;
  }
  m = s.match(/area of a rectangle (?:with )?length ([\d.]+) (?:and )?(?:width|width of) ([\d.]+)/);
  if (m) {
    return `The area of the rectangle is ${round(Number(m[1]) * Number(m[2]))} square units.`;
  }
  m = s.match(/area of a triangle (?:with )?base ([\d.]+) (?:and )?(?:height|height of) ([\d.]+)/);
  if (m) {
    return `The area of the triangle is ${round(0.5 * Number(m[1]) * Number(m[2]))} square units.`;
  }
  m = s.match(/volume of a cube (?:with )?(?:a )?side (?:of )?([\d.]+)/);
  if (m) {
    return `The volume of a cube with side ${m[1]} is ${round(Number(m[1]) ** 3)} cubic units.`;
  }
  m = s.match(/volume of a (?:box|rectangular prism) (?:with )?length ([\d.]+) (?:and )?width ([\d.]+) (?:and )?height ([\d.]+)/);
  if (m) {
    return `The volume of the box is ${round(Number(m[1]) * Number(m[2]) * Number(m[3]))} cubic units.`;
  }
  m = s.match(/hypotenuse of a right triangle (?:with )?(?:legs|sides) ([\d.]+) (?:and )?([\d.]+)/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return `The hypotenuse is about ${round(Math.sqrt(a * a + b * b))} units.`;
  }
  const polyNames = { pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10 };
  const pm = s.match(/sum of (?:the )?(?:interior )?angles (?:in|of) (?:a |an )?(pentagon|hexagon|heptagon|octagon|nonagon|decagon)/);
  if (pm) {
    const n = polyNames[pm[1]];
    const art = /^[aeiou]/.test(pm[1]) ? 'an' : 'a';
    return `The sum of the interior angles of ${art} ${pm[1]} is ${(n - 2) * 180} degrees.`;
  }
  const gp = s.match(/sum of (?:the )?(?:interior )?angles (?:in|of) a polygon (?:with )?(\d+) sides/);
  if (gp) {
    const n = Number(gp[1]);
    if (n >= 3) return `The sum of the interior angles of a polygon with ${n} sides is ${(n - 2) * 180} degrees.`;
  }
  if (/sum of (?:the )?angles in a triangle|angles of a triangle add up/.test(s)) {
    return 'The sum of the angles in a triangle is 180 degrees.';
  }
  if (/sum of (?:the )?angles in a quadrilateral|angles of a quadrilateral add up/.test(s)) {
    return 'The sum of the angles in a quadrilateral is 360 degrees.';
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

  resolve(text, opts = {}) {
    const raw = String(text || '').trim();
    const q = canonical(raw);
    if (!q) return null;
    if (/^(?:what|huh|sorry|pardon|eh)$/.test(q)) {
      return { text: 'Could you clarify what you mean? Ask a factual question, a math problem, or something about how I work.', source: 'knowledge' };
    }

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

    // Structured language understanding for paraphrased questions.  It builds
    // a canonical query from the parsed intent and verifies the answer before
    // returning it, so it cannot invent facts for unknown subjects.
    if (opts.structured !== false) {
      const structured = this.structuredLookup(raw);
      if (structured) return structured;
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
      const stripped = collapseRepeats(q.replace(/\s+(?:buddy|friend|dude|mate|man|pal|bro|sis|there|you|folks|guys)\s*$/, ''));
      for (const s of this.short) {
        if (s.nq.length > 16 || s.nq.split(' ').length > 2) continue;
        const d = Math.min(editDistance(squashed, collapseRepeats(s.nq), 2), editDistance(stripped, collapseRepeats(s.nq), 2));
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
    // "How many continents are there?" is a complete question.  Existential
    // "there" is not a reference to the previous turn, so only treat it as a
    // follow-up when another pronoun or a contextual verb is present.
    if (/^how many\b.*\bare there\b/.test(s) &&
        !/\b(?:live|it|its|this|that|them|they)\b/.test(s)) {
      return false;
    }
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

  /* Turn a parsed intent into the canonical question the knowledge index
   * already stores, then verify that the retrieved answer really talks about
   * the requested attribute and subject.  This is deterministic local NLU:
   * the templates are general English phrasings, not per-question answers. */
  structuredLookup(text) {
    const p = parseIntent(text);
    if (!p.intent) return null;

    const findRelation = (map, name) => {
      const low = String(name || '').toLowerCase();
      for (const key of Object.keys(map || {})) {
        if (key.toLowerCase() === low) return [key, map[key]];
      }
      return null;
    };

    if (p.intent === 'difference') {
      if (!p.subject || !p.target) return null;
      const diff = this.compareTopics(p.subject, p.target);
      if (diff) return diff;
      // "compare France and Japan" has no curated prose difference, but the
      // structured tables can still compare area and population honestly.
      const ca = findRelation(this.relations.countries, p.subject);
      const cb = findRelation(this.relations.countries, p.target);
      if (ca && cb) return this.compareSize(ca[0], cb[0]);
      const pa = findRelation(this.relations.planets, p.subject);
      const pb = findRelation(this.relations.planets, p.target);
      if (pa && pb) return this.compareSize(pa[0], pb[0]);
      return null;
    }
    // "which one is bigger?" needs the conversation, not a single query.
    if (p.intent === 'compare') return null;

    const subject = p.subject ? cleanSubject(p.subject) : '';
    if (!subject) return null;

    const lookup = (q) => this.resolve(q, { structured: false });

    // Structured tables answer a few attributes more precisely than prose.
    if (p.intent === 'diameter') {
      const hit = findRelation(this.relations.planets, subject);
      if (hit && hit[1].diameter_km) {
        return {
          text: `${hit[0]} is about ${formatInt(hit[1].diameter_km)} kilometers in diameter.`,
          source: 'knowledge',
        };
      }
    }
    if (p.intent === 'population') {
      const hit = findRelation(this.relations.countries, subject);
      if (hit && hit[1].population) {
        return {
          text: `${hit[0]} has a population of about ${humanCount(hit[1].population)} people.`,
          source: 'knowledge',
        };
      }
    }
    if (p.intent === 'area') {
      const hit = findRelation(this.relations.countries, subject);
      if (hit && hit[1].area_km2) {
        return {
          text: `${hit[0]} covers about ${formatInt(hit[1].area_km2)} square kilometers.`,
          source: 'knowledge',
        };
      }
    }

    const templates = {
      population: ['what is the population of {s}', 'how many people live in {s}'],
      capital: ['what is the capital of {s}', 'tell me the capital of {s}'],
      currency: ['what is the currency of {s}', 'what currency is used in {s}'],
      language: ['what language is spoken in {s}', 'what is the main language of {s}'],
      continent: ['what continent is {s} in', 'on which continent is {s}'],
      area: ['what is the area of {s}', 'how large is {s}', 'how big is {s}'],
      diameter: ['what is the diameter of {s}', 'how big is {s}'],
      symbol: ['what is the symbol of {s}'],
      atomicnumber: ['what is the atomic number of {s}'],
      elementtype: ['what type of element is {s}', 'what kind of element is {s}'],
      moons: ['how many moons does {s} have'],
      diet: ['what does {s} eat', 'what does a {s} eat'],
      habitat: ['where does {s} live', 'where does a {s} live', 'what is the habitat of {s}'],
      height: ['how tall is {s}', 'how high is {s}'],
      depth: ['how deep is {s}', 'what is the depth of {s}'],
      distance: ['how far is {s} from {t}'],
      importance: ['why is {s} important', 'why does {s} matter'],
      example: ['what is an example of {s}', 'give me an example of {s}'],
      detail: ['tell me more about {s}'],
      inventor: ['who discovered {s}', 'who invented {s}', 'what did {s} invent', 'what did {s} discover'],
      when: ['when did {s} happen', 'when did {s}', 'when was {s}'],
      composition: ['what is {s} made of'],
      definition: ['what is {s}', 'what is a {s}', 'tell me about {s}'],
    };

    const queries = [];
    const push = (q) => { if (q && !queries.includes(q)) queries.push(q); };
    // The lead-in-stripped wording is often already the stored question.
    push(p.t);
    const tpls = templates[p.intent] || [];
    const subjectForms = Array.from(new Set([subject, `the ${subject}`]));
    const targetForms = p.target
      ? Array.from(new Set([p.target, `the ${p.target}`]))
      : [null];
    for (const s of subjectForms) {
      for (const tpl of tpls) {
        for (const t of targetForms) {
          if (tpl.includes('{t}') && !t) continue;
          push(tpl.replace(/\{s\}/g, s).replace(/\{t\}/g, t || ''));
        }
      }
    }

    // A trailing verb in a "when" subject ("berlin wall fall") is not part of
    // the entity name, so it must not block the answer check.
    const verifySubject = p.intent === 'when'
      ? subject.replace(/\s+(?:fall|end|begin|start|happen|occur|rise|dissolve)$/, '')
      : subject;

    for (const q of queries) {
      const out = lookup(q);
      if (!out || out.source !== 'knowledge') continue;
      if (ATTR_OK[p.intent] && !ATTR_OK[p.intent].test(out.text)) continue;
      if (verifySubject && !mentionsAll(out.text, verifySubject)) continue;
      return out;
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

    // 8b. "what was he known for?" -> "what was <person> known for?".
    if (/\bknown for\b/.test(s)) {
      for (const c of candidates) {
        for (const q of [`what was ${c} known for`, `what is ${c} known for`]) {
          const out = this.resolve(q);
          if (out && out.source === 'knowledge' && mentionsAll(out.text, c)) return out;
        }
      }
    }

    // 8c. Unit conversion of a referenced measurement ("how many feet is that?").
    const conv = conversionFollowup(s, `${prevAssistant} ${prevUser}`);
    if (conv) return { text: conv, source: 'arithmetic' };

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
      ['length', /\b(?:how long|length)\b/],
      ['depth', /\b(?:deep|depth)\b/],
      ['diameter', /\b(?:diameter|how big|how large)\b/],
    ];
    for (const [attr, re] of attrMap) {
      if (!re.test(s)) continue;
      for (const c of candidates) {
        const queries = [`what is the ${attr} of ${c}`, `what are the ${attr} of ${c}`];
        if (attr === 'moons') queries.unshift(`how many moons does ${c} have`);
        if (attr === 'population') {
          queries.unshift(`what is the population of ${c}`, `how many people live in ${c}`);
        }
        if (attr === 'language') {
          queries.unshift(`what language is spoken in ${c}`, `what is the main language of ${c}`);
        }
        if (attr === 'continent') {
          queries.unshift(`what continent is ${c} in`, `on which continent is ${c}`);
        }
        if (attr === 'diameter') {
          queries.unshift(`what is the diameter of ${c}`, `how big is ${c}`, `how large is ${c}`);
        }
        if (attr === 'height') {
          queries.unshift(`how tall is ${c}`, `how high is ${c}`, `how tall is the ${c}`, `how high is the ${c}`);
        }
        if (attr === 'length') {
          queries.unshift(`how long is ${c}`, `how long is the ${c}`, `what is the length of ${c}`);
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

    // 11. "what about X" / "and X".  If the previous question asked for an
    // attribute, carry that attribute over to the new topic ("population of
    // Japan" -> "what about Brazil") before treating X as a fresh subject.
    const topicOnly = s.match(/^(?:what about|how about|and)\s+(.+)$/);
    if (topicOnly) {
      const topic = cleanSubject(topicOnly[1]);
      const prevIntent = parseIntent(prevUser).intent;
      const inherit = {
        population: `what is the population of ${topic}`,
        capital: `what is the capital of ${topic}`,
        currency: `what is the currency of ${topic}`,
        language: `what language is spoken in ${topic}`,
        continent: `what continent is ${topic} in`,
        area: `what is the area of ${topic}`,
        diameter: `what is the diameter of ${topic}`,
        height: `how tall is ${topic}`,
        depth: `how deep is ${topic}`,
        moons: `how many moons does ${topic} have`,
        diet: `what does ${topic} eat`,
        habitat: `where does ${topic} live`,
      }[prevIntent];
      if (inherit) {
        const out = this.resolve(inherit);
        if (out && out.source === 'knowledge') return out;
      }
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
