'use strict';
/*
 * SatyaAI math orchestration layer.
 *
 * The job of this module is to understand a natural-language math request,
 * choose the right deterministic solver, and return a uniform result:
 *
 *   { ok, topic, answer, text, steps: [{ title, detail }], source: 'math' }
 *
 * Answers are always computed by the local symbolic/numeric engine.  This
 * module never guesses a numeric answer and never calls an external service.
 * When a request is outside the solvers it declines honestly and explains
 * what it can handle.
 */

const R = require('./rational');
const E = require('./expr');
const S = require('./solvers');
const G = require('./geometry');
const D = require('./data');
const W = require('./word');
const C = require('./concepts');

const CAPABILITIES = [
  'arithmetic with exact fractions and decimals',
  'linear, quadratic, cubic and higher polynomial equations',
  'systems of linear equations',
  'simplify, expand, factor, evaluate at a point',
  'derivatives, integrals, limits and tangent lines',
  'geometry: circles, triangles, rectangles, volumes, Pythagorean, coordinates',
  'trigonometry: exact values, identities, degree/radian conversion',
  'statistics: mean, median, mode, range, variance, standard deviation',
  'probability and combinatorics: dice, coins, cards, combinations',
  'matrices: determinant, inverse, transpose, multiply, rank',
  'percentages, interest, profit, ratios, number theory, bases, Roman numerals',
  'word problems: rate/time/distance, shopping, work, mixtures, ages, tickets',
  'unit conversion for length, mass, time, volume, speed, data and temperature',
];

const HELP_TEXT = [
  'I am SatyaAI, a local mathematics tutor. I solve a request by computing it, not by pattern-matching a canned answer.',
  '',
  'I can help with:',
  ...CAPABILITIES.map((item) => `• ${item}`),
  '',
  'For any solved problem I keep the full derivation, so you can ask for the next step, a numbered step, an explanation, a hint, the final answer, or the whole solution.',
  '',
  'I am honest about coverage: if a problem is outside the solvers, I say so instead of inventing a result.',
].join('\n');

const GREETING_TEXT = "Hi! I'm SatyaAI, your local math tutor. Send an expression, an equation, a geometry problem, or a word problem — for example `2x + 5 = 17`, `integral of x^2`, or `area of a circle with radius 4`.";
const IDENTITY_TEXT = "I'm SatyaAI, a mathematics-only tutor running entirely on this machine. My answers come from a from-scratch symbolic and numerical math engine written for this project, with a small local transformer available only as an optional fallback. I don't call any external API.";
const THANKS_TEXT = "You're welcome. Send another math problem whenever you're ready.";
const EMPTY_TEXT = "Send me a math problem. For example: `2 + 3 * 4`, `x^2 - 5x + 6 = 0`, `area of a circle with radius 5`, or `A train travels 60 km/h for 3 hours; how far does it go?`";

function normalizeInput(text) {
  return E.normalizeMathText(String(text == null ? '' : text))
    .replace(/\s+/g, ' ')
    .trim();
}

function finish(r, original) {
  if (!r) return null;
  const answer = r.answer != null ? String(r.answer) : (r.text != null ? String(r.text) : '');
  const text = r.text != null ? String(r.text) : answer;
  return {
    ok: r.ok !== false,
    topic: r.topic || 'Math',
    answer,
    text,
    steps: Array.isArray(r.steps) ? r.steps : [],
    source: 'math',
    input: original,
    expression: r.expression,
    equation: r.equation,
    roots: r.roots,
    value: r.value,
    approximate: r.approximate === true,
    antiderivative: r.antiderivative,
    solution: r.solution,
    error: r.ok === false ? text : undefined,
  };
}

function message(topic, text, extra = {}) {
  return {
    ok: true,
    topic,
    answer: '',
    text,
    steps: [],
    source: 'math',
    ...extra,
  };
}

function decline(topic, text) {
  return {
    ok: false,
    topic,
    answer: '',
    text,
    steps: [],
    source: 'math',
    error: text,
  };
}

function stripQuestionPrefix(text) {
  return String(text || '')
    .replace(/^\s*(?:hey|hi|hello)[,!\s]+/i, '')
    .replace(/^\s*(?:please\s+)?(?:can|could|would)\s+you\s+(?:please\s+)?(?:help\s+me\s+(?:to\s+)?)?/i, '')
    .replace(/^\s*(?:please\s+)?(?:solve|calculate|compute|evaluate|work\s+out|figure\s+out|find\s+the\s+value\s+of|find|determine|what\s+is|what's|whats|how\s+much\s+is|how\s+many\s+is)\s+/i, '')
    .replace(/\s*[?]+\s*$/, '')
    .trim();
}

const MATH_FUNCTION_NAMES = new Set([
  'sqrt', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'arctan', 'arcsin', 'arccos',
  'log', 'ln', 'exp', 'cbrt', 'abs', 'floor', 'ceil', 'round', 'pow', 'gcd', 'lcm',
  'comb', 'max', 'min', 'hypot',
]);

// Drop conversational lead-ins that precede a math expression, one English
// word at a time, stopping when the remainder actually starts with math.
// "sqrt(x) = 5" keeps its function name; "please help me with: x^2 - 4 = 0"
// reduces to "x^2 - 4 = 0"; "i am stuck ... for 3x + 7 = 22" reduces to
// "3x + 7 = 22".
function stripEquationJunk(s) {
  let t = String(s || '')
    .trim()
    .replace(/^[?!\s]+/, '')
    .replace(/[?!\s]+$/, '');
  let guard = 0;
  while (guard++ < 60) {
    const m = t.match(/^([a-zA-Z][a-zA-Z_0-9]*)([\s?!:;]*)(.*)$/s);
    if (!m) break;
    const word = m[1].toLowerCase();
    const rest = m[3].trim();
    if (MATH_FUNCTION_NAMES.has(word)) break; // function names are math: keep them
    if (/^[xX]$/.test(word) || /^[xyzXYZ]$/.test(word)) break; // single-letter math variable: keep it
    const restIsMath = /^[-+0-9xX(]/.test(rest) || /^[eE](?=[\^0-9(])/.test(rest);
    if (rest.startsWith('=') || restIsMath || /^[-+0-9]/.test(rest)) {
      // The next piece of text is mathematical: drop this filler word.
      t = rest.trim();
      break;
    }
    t = rest.trim();
  }
  t = t.replace(/^[a-zA-Z][a-zA-Z_0-9]*\s*:\s*/i, '').trim();
  t = t.replace(/[?!\s:]+$/, '').trim();
  return t;
}

function cleanEquationQuery(text) {
  let work = String(text || '');
  // Drop everything before the last sentence break ( ? ! ; ) or ": " that
  // precedes the equation, e.g. "URGENT!!! homework due in 10 mins: solve …".
  const eqIdx = work.indexOf('=');
  if (eqIdx > 0) {
    const head = work.slice(0, eqIdx);
    const cutPunct = Math.max(head.lastIndexOf('?'), head.lastIndexOf('!'), head.lastIndexOf(';'));
    if (cutPunct >= 0) {
      work = work.slice(cutPunct + 1);
    }
    const eqIdx2 = work.indexOf('=');
    if (eqIdx2 > 0) {
      const head2 = work.slice(0, eqIdx2);
      const colon = head2.lastIndexOf(': ');
      if (colon >= 0) work = work.slice(colon + 2);
    }
  }
  const eqText = stripEquationJunk(work);
  let out = eqText
    .replace(/\s+equal\s+to\s+/gi, ' = ')
    .replace(/\s+equals\s+/gi, ' = ')
    .replace(/\s+/g, ' ')
    .trim();
  out = out.replace(/^\s*(?:solve|find|determine|calculate|work\s+out|figure\s+out|compute)\s+(?:the\s+)?(?:equation\s+)?(?:system\s+(?:of\s+equations?\s*)?)?(?:for\s+[a-z]\s*)?:?\s*/i, '');
  out = out.replace(/^\s*(?:solve\s+)?for\s+[a-z]\s*:?\s*/i, '').trim();
  out = out.replace(/,\s*[a-zA-Z]\s*=\s*\??\s*$/, '').trim();
  out = out.replace(/,\s*(?:what\s+is|find|determine|calculate)\s+[a-zA-Z]\s*\??\s*$/i, '').trim();
  out = out.replace(/\s+by\s+(?:completing|factoring|factorisation|factorization|using|substitution|elimination|graphing)[a-z\s]*$/i, '').trim();
  {
    let remarkGuard = 0;
    let remarkStripped = false;
    while (remarkGuard++ < 8) {
      const tm = out.match(/\s([a-z]{2,})\s*$/i);
      if (tm && !/^(sin|cos|tan|ln|log|exp|sqrt|pi|tau)$/i.test(tm[1])) {
        const before = out.slice(0, tm.index);
        if (remarkStripped || /[\d)=]\s*$/.test(before) || /\s[a-z]\s*$/.test(before)) {
          out = before.trim();
          remarkStripped = true;
          continue;
        }
      }
      const sm = remarkStripped && out.match(/\s([a-bd-u])\s*$/i);
      if (sm) { out = out.slice(0, sm.index).trim(); continue; }
      break;
    }
  }
  out = out.replace(/\s*[?!\s]+$/, '').trim();
  return out;
}

function englishArithmetic(text) {
  let s = stripQuestionPrefix(text).toLowerCase();
  s = W.numberWord(s);
  // Group fraction operands around "divided by" before the operator becomes a
  // bare slash. Without this, "2/3 divided by 4/9" parses left-to-right as
  // ((2/3)/4)/9 instead of (2/3) / (4/9).
  const FRAC = String.raw`\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?`;
  s = s.replace(new RegExp(`(${FRAC})\\s+divided\\s+by\\s+(${FRAC})`, 'g'), '($1) / ($2)');
  // Strip conversational fillers such as "the answer to", "the result of",
  // "the value of" so math expressions are what remains.
  s = s
    .replace(/^\s*(?:the\s+)?(?:answer|answers|result|results|value|values|solution|solutions|number|numbers|calc|calculations?|compute|computations?|output|outputs|finding|findings|figure|figures|point|points)\b[^\d]{0,80}?(?=[-+0-9(])/i, '')
    .replace(/^(.+?)\s+less\s+than\s+(.+)$/, (m, value, base) => `${base} - ${value}`)
    .replace(/^\s*(?:the|a|an)\s+/i, '')
    .replace(/^\s*(?:calculate|compute|evaluate|work\s+out)\s+/i, '')
    .replace(/^\s*(?:find|what\s+is|what's)\s+the\s+value\s+of\s+/i, '')
    .replace(/^\s*subtract\s+(.+?)\s+from\s+(.+)$/i, '$2 - $1')
    .replace(/^\s*(?:add|sum\s+of)\s+(.+?)\s+and\s+(.+)$/i, '$1 + $2')
    .replace(/^\s*(?:the\s+)?product\s+of\s+(.+?)\s+and\s+(.+)$/i, '$1 * $2')
    .replace(/^\s*(?:the\s+)?quotient\s+of\s+(.+?)\s+(?:and|by)\s+(.+)$/i, '($1) / ($2)')
    .replace(/^\s*(?:the\s+)?difference\s+(?:of|between)\s+(.+?)\s+and\s+(.+)$/i, '$1 - $2')
    .replace(/^\s*multiply\s+(.+?)\s+(?:and|by)\s+(.+)$/i, '$1 * $2')
    .replace(/^\s*divide\s+(.+?)\s+by\s+(.+)$/i, '($1) / ($2)')
    .replace(/\bsquare\s+root\s+of\s*\(([^)]+)\)/gi, 'sqrt($1)')
    .replace(/\bsquare\s+root\s+of\s+(-?\d+(?:\.\d+)?(?:\s*[\^*/]\s*\d+(?:\.\d+)?)?)/gi, 'sqrt($1)')
    .replace(/\bcube\s+root\s+of\s*\(([^)]+)\)/gi, 'cbrt($1)')
    .replace(/\bcube\s+root\s+of\s+(-?\d+(?:\.\d+)?(?:\s*[\^*/]\s*\d+(?:\.\d+)?)?)/gi, 'cbrt($1)')
    .replace(/\babsolute\s+value\s+of\b/g, 'abs')
    .replace(/\blog\s+base\s+(\d+)\s+of\b/g, 'log$1')
    .replace(/\b(\d+(?:\.\d+)?)\s+squared\b/g, '$1^2')
    .replace(/\b(\d+(?:\.\d+)?)\s+cubed\b/g, '$1^3')
    .replace(/\b(\d+(?:\.\d+)?)\s+(?:to\s+the\s+power\s+(?:of\s+)?|raised\s+to\s+)(\d+(?:\.\d+)?)/g, '$1^$2')
    .replace(/\bfactorial\s+of\s+(\d+)/g, '$1!')
    .replace(/\b(\d+)\s+factorial\b/g, '$1!')
    .replace(/\b(?:one\s+)?half\s+of\b/g, '(1/2)*')
    .replace(/\b(?:one\s+)?third\s+of\b/g, '(1/3)*')
    .replace(/\b(?:one\s+)?quarter\s+of\b/g, '(1/4)*')
    .replace(/\bmultiplied\s+by\b/g, '*')
    .replace(/\bdivided\s+by\b/g, '/')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\btimes\b/g, '*')
    .replace(/\bover\b/g, '/')
    .replace(/\bpercent\s+of\b/g, '% of')
    .replace(/(\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?)\s+of\s+/g, '$1*')
    .replace(/\s*\([a-z][a-z\s]*\)\s*$/i, '')
    .replace(/[^0-9a-z+\-*/^().!%= ]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/g, '')
    .trim();
  return s;
}

/* --------------------------- small talk --------------------------- */

function smallTalk(lower) {
  const s = lower.replace(/[!.?,]+$/g, '').trim();
  if (/^(?:hi+|hello|hey|yo|namaste|greetings|good\s+(?:morning|afternoon|evening))$/.test(s)) return 'greeting';
  if (/^(?:thanks|thank\s+you|thx|ty|great|awesome|perfect|nice|cool|good\s+job|well\s+done|ok|okay|got\s+it|understood)$/.test(s)) return 'thanks';
  if (/^how\s+(?:are\s+you|are\s+u|are\s+you\s+doing|do\s+you\s+feel)(?:\s+\w+)*$|^how(?:'s| is)\s+it\s+going(?:\s+\w+)*$|^what(?:'s| is)\s+up$|^how(?:'s| is)\s+(?:everything|life)$/.test(s)) return 'howru';
  if (/^(?:wrong|incorrect|not\s+right|that's\s+wrong|thats\s+wrong)$/.test(s)) return 'wrong';
  if (!/\d/.test(s) && /(?:i\s+(?:cannot|can't|can not)\s+(?:do|complete|solve)|you\s+(?:will\s+)?(?:always\s+)?say\s+the\s+same|same\s+thing\s+(?:again|every)|every\s+day\s+you)/.test(s)) return 'frustrated';
  if (!/\d/.test(s) && /frustrat|annoying|useless|stupid|dumb|not\s+working|doesn'?t\s+work|bad\s+(?:ai|app|bot)/.test(s)) return 'frustrated';
  if (/^(?:please\s+)?(?:solve|complete)(\s+(?:it|this))?$/.test(s)) return 'help';
  if (/^(?:who|what)\s+are\s+you$|^what\s+is\s+satyaai$|^your\s+name$/.test(s)) return 'identity';
  if (/^(?:help|what\s+can\s+you\s+do|what\s+do\s+you\s+do|capabilities|how\s+do\s+you\s+work|what\s+can\s+i\s+ask)$/.test(s)) return 'help';
  if (s.length > 0 && !/[a-z0-9]/.test(s) && /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(s)) return 'greeting';
  return null;
}

function smallTalkResult(kind) {
  if (kind === 'greeting') return message('Greeting', GREETING_TEXT);
  if (kind === 'howru') return message('Greeting', "I'm doing well, thanks for asking! Ready when you are — send me any math problem, in any wording, and I'll work through it step by step.");
  if (kind === 'frustrated') return message('Greeting', "You're right to expect better — I'm sorry the last answers fell short. I solve exactly what's asked when I can compute it: send the problem in any words you like (an expression, equation, geometry, or word problem) and I'll work it through step by step. If I truly can't solve a form, I'll say so plainly instead of guessing.");
  if (kind === 'wrong') return message('Greeting', "Sorry about that — please resend the problem (or tell me the answer you expected) and I'll work through it carefully step by step.");
  if (kind === 'thanks') return message('Greeting', THANKS_TEXT);
  if (kind === 'identity') return message('About SatyaAI', IDENTITY_TEXT);
  return message('Help', HELP_TEXT);
}

/* --------------------------- follow-ups --------------------------- */

function detectFollowUp(text) {
  const s = normalizeInput(text).toLowerCase().replace(/[?.!]+$/g, '').trim();
  let m;
  if (/^(?:next|next\s+step|continue|go\s+on|step\s+by\s+step)$/.test(s)) return { type: 'next' };
  if ((m = s.match(/^(?:show\s+|go\s+to\s+)?(?:step|part)\s+(\d+)$/))) return { type: 'step', index: Number(m[1]) };
  if (/^(?:show\s+)?(?:all|full|entire|every)(?:\s+(?:the\s+)?steps?)?$/.test(s) || /^show\s+all(?:\s+steps)?$/.test(s)) return { type: 'all' };
  if ((m = s.match(/^(?:explain|why)(?:\s+(?:step\s+)?(\d+))?$/))) return { type: 'explain', index: m[1] ? Number(m[1]) : null };
  if (/^(?:final\s+)?answer$|^(?:the\s+)?result$/.test(s)) return { type: 'answer' };
  if (/^(?:give\s+me\s+)?(?:a\s+)?hint$|^nudge$/.test(s)) return { type: 'hint' };
  if (/^(?:another|alternative|different)\s+(?:method|way|approach)$/.test(s)) return { type: 'alternative' };
  if (/^(?:check|verify|is\s+that\s+right|are\s+you\s+sure)$/.test(s)) return { type: 'check' };
  if (/^(?:simplify\s+(?:the\s+)?answer|simpler)$/.test(s)) return { type: 'simplify' };
  return null;
}

function followResult(last, text, extra = {}) {
  return {
    ok: true,
    topic: last.topic || 'Math',
    answer: last.answer || '',
    text,
    steps: Array.isArray(last.steps) ? last.steps : [],
    source: 'math',
    followUp: true,
    ...extra,
  };
}

function buildFollowUp(follow, last, cursor = 0) {
  if (!last) {
    return decline('Follow-up', 'There is no previous solution in this conversation yet. Send a math problem first, then ask for a step, a hint, or the full solution.');
  }
  const steps = Array.isArray(last.steps) ? last.steps : [];
  const answer = last.answer || '';
  const count = steps.length;

  if (follow.type === 'next') {
    if (!count) return followResult(last, `This one is a direct computation, so it does not have numbered derivation steps. The final answer is ${answer}.`);
    const next = Math.min((cursor || 0) + 1, count);
    if ((cursor || 0) >= count) return followResult(last, `That was the last step. The final answer is ${answer}.`, { cursor: count, revealed: count });
    const s = steps[next - 1];
    return followResult(last, `Step ${next} of ${count} — ${s.title}\n${s.detail}`, { cursor: next, revealed: next });
  }

  if (follow.type === 'step') {
    if (!count) return followResult(last, `This answer did not need numbered steps. The final answer is ${answer}.`);
    const i = follow.index;
    if (!Number.isInteger(i) || i < 1 || i > count) {
      return followResult(last, `This solution has steps 1 to ${count}. Ask for one of those, or say "show all".`);
    }
    const s = steps[i - 1];
    return followResult(last, `Step ${i} of ${count} — ${s.title}\n${s.detail}`, { cursor: i, revealed: i });
  }

  if (follow.type === 'all') {
    if (!count) return followResult(last, `This answer did not need a derivation. The final answer is ${answer}.`, { cursor: 0, revealed: 0 });
    const body = steps.map((s, i) => `${i + 1}. ${s.title}: ${s.detail}`).join('\n');
    return followResult(last, `Full solution — ${last.topic || 'Math'}\n${body}\n\nFinal answer: ${answer}`, { cursor: count, revealed: count });
  }

  if (follow.type === 'explain') {
    if (!count) return followResult(last, `There is no multi-step derivation for this answer; it is a direct computation. The final answer is ${answer}.`);
    const i = follow.index || (cursor > 0 ? Math.min(cursor, count) : 1);
    const shown = Math.min(Math.max(i, 1), count);
    const s = steps[shown - 1];
    return followResult(last, `Explanation for step ${shown} of ${count}:\n${s.title}. ${s.detail}\n\nThis step applies the rule named in its title to the line above it. Say "show all" to see how it fits into the full solution.`, { cursor: shown, revealed: shown });
  }

  if (follow.type === 'answer') {
    return followResult(last, `Final answer: ${answer}`);
  }

  if (follow.type === 'hint') {
    if (!count) return followResult(last, 'Hint: this one is a direct computation — apply the usual order of operations.');
    return followResult(last, `Hint: start with the step titled "${steps[0].title}". Ask for "next step" when you want to see it worked out.`);
  }

  if (follow.type === 'check') {
    let text;
    if (/integral/i.test(last.topic || '')) {
      text = `Check: differentiate ${last.antiderivative ? `F(x) = ${last.antiderivative}` : 'the antiderivative'} and you should recover the original integrand.`;
    } else if (/algebra/i.test(last.topic || '')) {
      text = last.equation
        ? `Check: substitute ${answer} back into ${last.equation}. Both sides should be equal.`
        : `Check: substitute ${answer} back into the original equation. Both sides should be equal.`;
    } else if (/arithmetic/i.test(last.topic || '')) {
      text = `Check: recompute ${last.expression || 'the expression'} using the order of operations; the result should be ${answer}.`;
    } else if (/geometry|trigonometry|unit conversion/i.test(last.topic || '')) {
      text = `Check: re-substitute the given values into the formula and confirm the units of the result. The computed answer is ${answer}.`;
    } else {
      text = `Check: re-read the problem, confirm each extracted quantity, and substitute the answer back where the problem allows it. The computed answer is ${answer}.`;
    }
    return followResult(last, text);
  }

  if (follow.type === 'alternative') {
    if (/integral/i.test(last.topic || '')) {
      return followResult(last, `Another route: differentiate the answer to verify it, or use a numerical method (Simpson's rule) for a definite integral. The answer here is ${answer}.`);
    }
    if (/arithmetic/i.test(last.topic || '')) {
      let extra = '';
      try {
        const v = E.evaluate(englishArithmetic(last.input || ''));
        if (typeof v === 'number' || R.isRat(v)) {
          const n = R.toNumber(v);
          if (Number.isFinite(n)) extra = ` As a decimal it is ${R.formatNumber(n)}.`;
        }
      } catch { /* ignore */ }
      return followResult(last, `Another way to check: estimate first, then recompute exactly. The exact answer is ${answer}.${extra}`);
    }
    if (/algebra/i.test(last.topic || '')) {
      return followResult(last, `Another method: isolate the variable by doing the same operation to both sides, or solve by factoring and check each factor. The solution here is ${answer}.`);
    }
    return followResult(last, `This problem has one deterministic derivation in my solver. Say "show all" to see it again; the final answer is ${answer}.`);
  }

  if (follow.type === 'simplify') {
    if (answer.includes('/')) {
      const m = answer.match(/(-?\d+)\s*\/\s*(\d+)/);
      if (m) {
        const n = Number(m[1]);
        const d = Number(m[2]);
        return followResult(last, `The exact fraction is ${n}/${d}; as a decimal it is ${R.formatNumber(n / d)}.`);
      }
    }
    return followResult(last, `The answer is already in its simplest exact form: ${answer}`);
  }

  return decline('Follow-up', 'I did not recognise that follow-up. You can ask for "next step", "step 2", "explain", "show all", "hint", "answer", "check", or "another method".');
}

/* --------------------------- extraction --------------------------- */

const POWER_WORDS = {
  squared: '2', cubed: '3', third: '3', fourth: '4', fifth: '5', sixth: '6',
  seventh: '7', eighth: '8', ninth: '9', tenth: '10',
};

function powerNotation(s) {
  let t = String(s || '');
  const wordRe = new RegExp(`\\b([a-zA-Z_]\\w*|\\d+(?:\\.\\d+)?)\\s+(${Object.keys(POWER_WORDS).join('|')})\\b`, 'gi');
  t = t.replace(wordRe, (m, base, word) => `${base}^${POWER_WORDS[String(word).toLowerCase()]}`);
  t = t.replace(/([a-zA-Z_]\w*|\d+(?:\.\d+)?)\s+to\s+the\s+power\s+of\s+(-?\d+(?:\.\d+)?)/gi, '$1^$2');
  t = t.replace(/([a-zA-Z_]\w*|\d+(?:\.\d+)?)\s+to\s+the\s+power\s+(-?\d+(?:\.\d+)?)/gi, '$1^$2');
  t = t.replace(/([a-zA-Z_]\w*|\d+(?:\.\d+)?)\s+(?:raised|power|powered)\s+(?:to\s+)?(?:the\s+)?(?:power\s+of\s+)?(-?\d+(?:\.\d+)?)/gi, '$1^$2');
  t = t.replace(/\s+/g, ' ').trim();
  return t || null;
}

function derivativeBody(text) {
  const trimmed = String(text || '')
    .trim()
    .replace(/^[?!\s]+/, '')
    .replace(/[?!\s]+$/, '');
  const m = trimmed.match(/(?:\b(?:derivatives?|differentiate|diff)\b|∫)\s*(?:of|for)?\s*(.+)$/i) || trimmed.match(/d\s*\/\s*d[a-z]\s*(.+)$/i);
  if (!m) return null;
  let body = m[1].trim()
    .replace(/\s+with\s+respect\s+to\s+[a-z]\b.*$/i, ' ')
    .replace(/[?!\s]+$/, '')
    .trim();
  body = body.replace(/^[a-zA-Z]\s*\([^)]*\)\s*=\s*/i, '');
  body = body.replace(/\s+\([a-z\s!]*\)\s*[!.]*\s*$/i, '').trim();
  body = powerNotation(body);
  if (!body) return null;
  const after = body.replace(/^d\s*\/\s*d[a-z]\s*/i, '');
  return after.trim() || body;
}

function integralBody(text) {
  let s = String(text || '')
    .replace(/^\s*(?:what\s+is|what's|find|calculate|compute|evaluate|determine)\s+(?:the\s+)?/i, '')
    .replace(/\s*\?+\s*$/g, '')
    .trim();
  if (!/[∫]|integral|integrate|integration|antiderivative/i.test(s)) return null;

  // "∫ body dx from a to b" (the form LaTeX conversion produces)
  const boundPat = '(-?\\d+(?:\\.\\d+)?(?:\\s*/\\s*\\d+(?:\\.\\d+)?)?|pi(?:\\s*/\\s*\\d+(?:\\.\\d+)?)?|\\(pi\\)(?:\\s*/\\s*\\d+(?:\\.\\d+)?)?)';
  const mint = s.match(new RegExp(`[∫]\\s*(.+?)\\s+from\\s+${boundPat}\\s+to\\s+${boundPat}\\s*$`, 'i'));
  if (mint) {
    const ibody = mint[1].trim().replace(/\s*d[a-z]\s*$/i, '').trim();
    return `${ibody} from ${boundValue(mint[2])} to ${boundValue(mint[3])}`;
  }

  // "integral from 0 to 3 of x^2"
  let m = s.match(new RegExp(`(?:integral|integrate|integration|antiderivative)\\s*(?:of\\s+)?(?:from|between)\\s+${boundPat}\\s*(?:to|and)\\s+${boundPat}\\s*(?:of\\s+)?(.+)$`, 'i'));
  if (m) {
    const lo = boundValue(m[1]);
    const hi = boundValue(m[2]);
    return `${m[3].trim()} from ${lo} to ${hi}`;
  }

  let body = s.replace(/^[∫]\s*/, '');
  body = body.replace(/^(?:the\s+)?(?:definite\s+)?(?:integral|integration|antiderivative)\s*(?:of|for)?\s*/i, '');
  body = body.replace(/^integrate\s*/i, '');
  body = body.replace(/\s+(?:with\s+respect\s+to)\s+[a-z]\b.*$/i, '');
  // Drop the differential, keeping any bounds that follow it.
  body = body.replace(/\s*d[a-z]\s*(?=(?:,?\s*(?:from|between)\b))/i, ' ');
  body = body.replace(/\s+d[a-z]\s*$/i, ' ');
  body = body.replace(/\s*\?+\s*$/g, '');
  body = body.trim();
  // Conversational lead-ins ("how to integrate x^2", "can you do integrals"):
  // keep only what follows the integral keyword, and decline to parse a body
  // that contains no recognisable mathematical expression.
  const mid = body.match(/\b(?:integrals?|integration|antiderivative)\b\s*(?:of\s+)?(.+)$/i) || body.match(/\bintegrate\b\s+(.+)$/i);
  if (mid) body = mid[1].trim();
  body = body.replace(/\s+\([^()]*\)\s*[!.]*\s*$/i, '').replace(/\s+(?:plz|please|thanks|thank\s+you)\s*$/i, '').trim();
  body = body.replace(/\s*\?+\s*$/g, '').trim();
  if (!body) return null;
  const looksMathy = /[0-9^()]/.test(body) || /^[a-z](?:\s|$)/.test(body) || /\b(?:sin|cos|tan|ln|sqrt|exp|abs)\b/.test(body);
  if (!looksMathy) return null;
  return body || null;
}

function boundValue(raw) {
  const t = String(raw).replace(/[()\s]/g, '');
  const mm = t.match(/^pi(?:\/(\d+(?:\.\d+)?))?$/i);
  if (mm) return R.formatNumber(Math.PI / (mm[1] ? Number(mm[1]) : 1));
  return String(raw);
}

/* --------------------------- routing --------------------------- */

function answerMath(rawText, options = {}) {
  const original = String(rawText == null ? '' : rawText).trim();
  if (!original) return message('Math', EMPTY_TEXT);

  const text = normalizeInput(original)
    .replace(/\bintigration\b/gi, 'integration')
    .replace(/\bintergral\b/gi, 'integral')
    .replace(/\bderivitive\b/gi, 'derivative')
    .replace(/\bdiferentiate\b/gi, 'differentiate')
    .replace(/\bdifferentate\b/gi, 'differentiate')
    .replace(/\bintgrate\b/gi, 'integrate')
    .replace(/\bintergate\b/gi, 'integrate')
    .replace(/\b(sinx|cosx|tanx|lnx)\b/gi, (m, w) => `${w.slice(0, -1)}(${w.slice(-1)})`);
  const lower = text.toLowerCase();

  const talk = smallTalk(lower);
  if (talk) return smallTalkResult(talk);

  const follow = detectFollowUp(text);
  if (follow) {
    if (options.last) return buildFollowUp(follow, options.last, options.cursor || 0);
    return decline('Follow-up', 'There is no previous solution in this conversation yet. Send a math problem first, then ask for a step, a hint, or the full solution.');
  }

  if (/^\s*(?:prove|proof|show\s+that)\b/i.test(lower)) {
    return decline('Proof', "I can check concrete computations and verify a proposed value, but I don't have a general proof engine. Give me the numerical claim or the equation you want verified and I'll test it.");
  }

  // Mathematical definitions are exact-phrase lookups, so they are safe to
  // check before the solvers: a real computation never reduces to a bare term.
  const concept = C.lookup(text);
  if (concept) {
    return finish(S.result('Math concept', concept.definition, [
      S.step(`Definition of ${concept.term}`, concept.definition),
    ], { value: concept.definition }), original);
  }

  // Decimal <-> fraction conversions.
  let m = lower.match(/(?:convert|change|turn|write)?\s*(-?\d*\.\d+)\s+(?:as|to|into)\s+(?:a\s+)?fraction/);
  if (m) {
    const value = R.decimalToBig(m[1]);
    return finish(S.result('Fractions', `${value.n}/${value.d}`, [
      S.step('Read the decimal places', `${m[1]} has ${m[1].split('.')[1].length} decimal place(s).`),
      S.step('Write over a power of ten', `${m[1]} = ${value.n}/${value.d}`),
      S.step('Reduce', `The fraction in lowest terms is ${value.n}/${value.d}.`),
    ], { value }), original);
  }
  m = lower.match(/(?:convert|change|turn|write)?\s*(-?\d+)\s*\/\s*(\d+)\s+(?:as|to|into)\s+(?:a\s+)?decimal/);
  if (m) {
    const value = R.toNumber(R.rat(BigInt(m[1]), BigInt(m[2])));
    return finish(S.result('Fractions', R.formatNumber(value), [
      S.step('Divide the numerator by the denominator', `${m[1]} ÷ ${m[2]} = ${R.formatNumber(value)}`),
    ], { value }), original);
  }
  m = lower.match(/(?:convert|change|write)\s+(-?\d+)\s+(\d+)\s*\/\s*(\d+)\s+(?:to|as|into)\s+(?:an?\s+)?improper fraction/);
  if (m) {
    const whole = BigInt(m[1]);
    const n = BigInt(m[2]);
    const d = BigInt(m[3]);
    const top = whole * d + n;
    return finish(S.result('Fractions', `${top}/${d}`, [
      S.step('Multiply the whole part by the denominator', `${whole} × ${d} = ${whole * d}`),
      S.step('Add the numerator', `${whole * d} + ${n} = ${top}`),
      S.step('Keep the denominator', `${m[1]} ${m[2]}/${m[3]} = ${top}/${d}`),
    ], { value: R.rat(top, d) }), original);
  }

  // Function definitions/evaluation must run before word problems, whose
  // loose patterns otherwise read f(2) as an equation to solve for x.
  {
    const r = S.conditionalEvaluate(text);
    if (r && r.ok) return finish(r, original);
  }
  {
    const r = S.functionSolve(text);
    if (r && r.ok) return finish(r, original);
    if (r && /\binverse\b/i.test(lower)) return finish(r, original);
  }

  // Area between / under curves must run before word problems and geometry,
  // whose looser patterns otherwise claim phrases like "area between y=…".
  if (/area\s+(?:between|under)\b/i.test(lower)) {
    const r = S.areaBetweenCurves(text);
    if (r) return finish(r, original);
  }

  // Word problems get first claim on sentence-shaped input.
  try {
    const w = W.solveWordProblem(text);
    if (w) return finish(w, original);
  } catch { /* keep routing */ }

  // Calculus.
  if (/(?:\bderivatives?\b|differentiate|\bd\s*\/\s*d[a-z]\b)/i.test(text)) {
    const body = derivativeBody(text);
    if (body) {
      const r = S.derivative(body);
      if (r && r.ok) return finish(r, original);
      if (r) return finish(r, original);
    } else if (/\b(?:how|know|explain|can\s+you|could\s+you)\b/i.test(text)) {
      return finish(S.result('Calculus', 'Yes — send me the function and I will differentiate it step by step. I can handle polynomials, sums, products, quotients, powers, sin, cos, tan, ln, exp and sqrt, including simple chains. For example: "derivative of x^3", "derivative of sin(x)", or "derivative of e^(2x)".', [
        S.step('Give me a function', 'For example: derivative of x^3 + 2x'),
      ]), original);
    }
  }
  if (/[∫]|integral|integrate|integration|antiderivative/i.test(text)) {
    const body = integralBody(text);
    if (body) {
      const r = S.integral(body);
      if (r) return finish(r, original);
    } else if (/\b(?:how|know|explain|can\s+you|could\s+you)\b/i.test(text)) {
      return finish(S.result('Calculus', 'Yes — send me an integrand and I will integrate it step by step. I can do polynomials, 1/x, and simple constant multiples of sin, cos and exp, plus definite integrals over a finite interval. For example: "integral of x^2", "integrate sin(x)", or "integral of x^3 from 0 to 2".', [
        S.step('Give me an integrand', 'For example: integral of x^2 from 0 to 3'),
      ]), original);
    }
  }
  if (/\b(?:limit|lim)\b/i.test(text)) {
    const r = S.limit(text);
    if (r) return finish(r, original);
  }
  if (/tangent\s+line|\btangent\b[^.]*\bat\s+[a-z]\s*=/i.test(lower)) {
    const r = S.tangentLine(text);
    if (r && r.ok) return finish(r, original);
  }

  // Number of terms in an arithmetic/geometric sequence ("how many terms...").
  if (/sequence/i.test(lower) && /how\s+(?:many|much|long|far|terms)/.test(lower)) {
    const r = S.sequenceTermCount(text);
    if (r) return finish(r, original);
  }
  // Sequences and standard series.
  if (/(?:next\s+(?:term|number)|nth\s+term|\d+(?:st|nd|rd|th)\s+term|sequence|series|sum\s+of\s+(?:the\s+)?first|sum\s+of\s+all\b|sum\s+of\s+(?:even|odd)\s+numbers?\s+from)/i.test(text)) {
    const r = S.specialSeries(text) || S.sequence(text);
    if (r) return finish(r, original);
  }
  // Fibonacci numbers.
  if (/fibonacci/i.test(lower)) {
    const r = S.fibonacci(Number((lower.match(/(\d+)(?:st|nd|rd|th)?\s*fibonacci/i) || [])[1] || 10));
    if (r) return finish(r, original);
  }

  // Percentages, interest and profit.
  if (/%|\bpercent(?:age)?\b/i.test(lower)) {
    const r = S.percentSolve(text);
    if (r) return finish(r, original);
  }
  if (/\b(?:interest|compound(?:ed)?)\b/i.test(lower)) {
    const r = S.interestSolve(text);
    if (r) return finish(r, original);
  }
  if (/\b(?:profit|loss|sold|selling|cost|bought)\b/i.test(lower)) {
    const r = S.profitSolve(text);
    if (r) return finish(r, original);
  }

  // Number theory.
  if (/\b(?:gcd|hcf|lcm|prime|divisors?|factors?|factorization|factorisation|round|remainder|modulo|last\s+(?:\w+\s+)?digits?)\b/i.test(lower) || /\bmod\s+\d+/i.test(lower)) {
    const r = S.numberTheory(text);
    if (r) return finish(r, original);
  }

  // Number bases.
  if (/(?:\bbase\s*\d+|\bbinary\b|\boctal\b|\bhex(?:adecimal)?\b|\bdecimal\b)/i.test(lower) &&
      /\b(?:convert|to|into|in|as)\b/i.test(lower)) {
    const r = S.baseSolve(text);
    if (r) return finish(r, original);
  }

  if (/\broman\b/i.test(lower) ||
      (/\b[IVXLCDM]{2,}\b/.test(original) && /\b(?:to|into|in)\s+(?:an?\s+)?(?:number|decimal|arabic|digits?)\b/i.test(lower))) {
    const r = S.romanSolve(text);
    if (r) return finish(r, original);
  }

  if (/\bratio\b/i.test(lower)) {
    const r = S.ratioSolve(text);
    if (r) return finish(r, original);
  }

  // Statistics (its guard refuses probability-shaped input).
  if (/\b(?:mean|median|mode|range|variance|standard\s+deviation|std\.?\s*dev\.?|average|quartile|weighted|sum\s+of\s+[\d-])/i.test(lower)) {
    const r = D.stats(text);
    if (r) return finish(r, original);
  }

  // Probability and combinatorics.
  if (/probabilit|chance|odds|combination|permutation|expected\s+value|expected\s+(?:number\s+of\s+)?rolls|\bdice\b|\bdie\b|\bcoin|card|marble|ball|how\s+many\s+ways|\bchoose\b/i.test(lower)) {
    m = lower.match(/\b(\d+)\s+choose\s+(\d+)\b/);
    if (m) {
      const r = D.probability(`choose ${m[2]} from ${m[1]}`);
      if (r) return finish(r, original);
    }
    const r = D.probability(text);
    if (r) return finish(r, original);
  }

  // Matrices.
  if (/matrix|matrices|determinant|\bdet\b|transpose|\brank\b|scalar|\[\[/.test(lower)) {
    const r = D.matrixSolve(text);
    if (r) return finish(r, original);
  }

  // Geometry.
  if (/\b(?:circle|rectangle|rectangular|square|triangle|triangles|parallelogram|trapezoid|trapezium|rhombus|cube|prism|cuboid|box|sphere|cylinder|cone|pyramid|polygon|pentagon|hexagon|heptagon|octagon|nonagon|decagon|dodecagon|pythagor\w*|hypotenuse|coordinate|midpoint|slope|distance|line\s+through|area|perimeter|volume|surface|vector|magnitude|dot\s+product|ladder)\b/i.test(lower)) {
    const r = G.solveGeometry(text);
    if (r) return finish(r, original);
  }

  // Trigonometry.
  if (/\b(?:sin|cos|tan|asin|acos|atan|arcsin|arccos|arctan|sine|cosine|tangent|degrees?|radians?)\b|law\s+of\s+(?:sines|cosines)/i.test(lower)) {
    const trigText = text
      .replace(/\bsine\b/gi, 'sin')
      .replace(/\bcosine\b/gi, 'cos')
      .replace(/\btangent\b/gi, 'tan');
    const r = G.solveTrig(trigText);
    if (r) return finish(r, original);
  }

  // Unit conversion.
  if (/(?:convert|conversion|how\s+many|how\s+much)|(?:\b(?:km|m|cm|mm|miles?|mi|feet|ft|inches?|in|kg|g|lb|lbs|oz|liters?|litres?|ml|gallons?|hours?|minutes?|seconds?|days?|celsius|fahrenheit|kelvin)\b[^.]*\b(?:to|into|in)\b)|(?:\d+\s*(?:°\s*)?(?:c|f|k)\b\s*(?:to|in|into)\s*(?:°\s*)?(?:c|f|k)\b)/i.test(lower)) {
    const r = G.solveUnits(text);
    if (r) return finish(r, original);
  }

  // Simplify / expand / factor.
  if (/\b(?:simplif(?:y|ies)|reduce)\b/i.test(lower)) {
    const frac = S.fractionInfo(text);
    if (frac) return finish(frac, original);
    let body = stripQuestionPrefix(text).replace(/^(?:simplify|reduce)\s+(?:the\s+)?(?:expression|fraction)?\s*/i, '').trim();
    const r = S.simplifyExpression(body || text);
    if (r) return finish(r, original);
  }
  if (/\bexpand\b/i.test(lower)) {
    const body = stripQuestionPrefix(text).replace(/^expand\s+(?:the\s+)?(?:expression\s+|product\s+)?/i, '').trim();
    const r = S.expandExpression(body || text);
    if (r) return finish(r, original);
  }
  if (/\bfactor(?:ise|ize)?\b/i.test(lower) && !/\b(?:gcd|hcf|lcm|prime|scale\s+factor)\b/i.test(lower)) {
    const body = stripQuestionPrefix(text).replace(/^factor(?:ise|ize)?\s+(?:the\s+)?(?:expression\s+|polynomial\s+)?/i, '').trim();
    const r = S.factorExpression(body || text);
    if (r) return finish(r, original);
  }
  if (/\bat\s+[a-z]\s*=/i.test(lower) && /\b(?:evaluate|value|compute|calculate|find)\b/i.test(lower)) {
    const r = S.evaluateAt(text);
    if (r) return finish(r, original);
  }

  // Discriminant of a quadratic.
  if (/\bdiscriminant\b/i.test(lower)) {
    const r = S.discriminant(text);
    if (r) return finish(r, original);
  }

  // Function evaluation/inverse, complex numbers, exponential/logarithmic
  // equations, inequalities and trigonometric equations have specific
  // shapes that generic equation parsing would mangle.
  if (/\bmodulus\b/i.test(lower) || /\bcomplex\b/i.test(lower) || /\([^()]*\di[^()]*\)/.test(lower) || /[\d)]\s*(?:\*|x|\/)\s*\(?-?\d*\.?\d*\s*i\b/.test(lower) || /\d\s*i\s*\)\s*\(/.test(lower)) {
    const r = S.complexSolve(text);
    if (r && r.ok) return finish(r, original);
  }
  {
    const r = S.solveExpLog(text);
    if (r) return finish(r, original);
  }
  if (/(>=|<=|>|<)/.test(text)) {
    const r = S.solveInequality(text);
    if (r && r.ok) return finish(r, original);
  }
  {
    const r = S.trigEquationSolve(text);
    if (r) return finish(r, original);
  }

  // Equations and systems.
  if (text.includes('=')) {
    const eqText = cleanEquationQuery(text);
    if (eqText.includes('=')) {
      const eqCount = (eqText.match(/=/g) || []).length;
      if (eqCount >= 2) {
        const parts = eqText.split(/\s*(?:,|;|\band\b|&)\s*/).map((p) => p.trim()).filter((p) => p.includes('='));
        const vars = new Set();
        for (const part of parts) {
          try {
            const eq = E.parseEquation(part);
            for (const v of E.collectVars(eq.left)) vars.add(v);
            for (const v of E.collectVars(eq.right)) vars.add(v);
          } catch { /* ignore malformed fragment */ }
        }
        if (parts.length >= 2 && vars.size >= 2) {
          const r = S.solveLinearSystem(parts, [...vars].sort());
          if (r) return finish(r, original);
        }
      }

      let parsed = null;
      try { parsed = E.parseEquation(eqText); } catch { /* handled below */ }
      if (parsed) {
        const vars = new Set([...E.collectVars(parsed.left), ...E.collectVars(parsed.right)]);
        if (!vars.size) {
          try {
            const leftValue = E.evalNode(parsed.left);
            const rightValue = E.evalNode(parsed.right);
            const equal = Math.abs(R.toNumber(leftValue) - R.toNumber(rightValue)) < 1e-9;
            const lv = R.isRat(leftValue) ? R.formatRat(leftValue) : R.formatNumber(leftValue);
            const rv = R.isRat(rightValue) ? R.formatRat(rightValue) : R.formatNumber(rightValue);
            return finish(S.result('Arithmetic', equal ? 'True' : 'False', [
              S.step('Evaluate the left side', `${E.astToString(parsed.left)} = ${lv}`),
              S.step('Evaluate the right side', `${E.astToString(parsed.right)} = ${rv}`),
              S.step('Compare', equal ? 'Both sides are equal.' : 'The two sides are not equal.'),
            ], { value: equal }), original);
          } catch { /* fall through */ }
        } else {
          const r = S.solveEquation(eqText);
          if (r) return finish(r, original);
        }
      }
    }
  }

  // Plain arithmetic.
  const arithText = englishArithmetic(text);
  if (arithText && /[0-9]/.test(arithText)) {
    const r = S.solveArithmetic(arithText);
    if (r) return finish(r, original);
  }

  return unsupported(text, lower);
}

function unsupported(text, lower) {
  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  const looksMathy = /[0-9+\-*/^=()]/.test(text) ||
    /(?:solve|calculate|compute|area|perimeter|volume|mean|median|probability|derivative|integral|equation)/i.test(lower);
  if (!looksMathy && wordCount >= 4) {
    return decline('Out of scope', "I'm a mathematics tutor in this build, so general knowledge, coding, and writing requests are outside what I support. Send me a math expression, equation, geometry problem, or math word problem and I'll solve it step by step.");
  }
  return decline('Unsupported', "I couldn't map that to a math problem I can solve reliably. Include the actual expression, equation, or quantities — for example `2x + 5 = 17`, `integral of x^2`, `area of a circle with radius 4`, or `mean of 4, 8, 15, 16`. I won't invent an answer when the input is outside the solvers.");
}

module.exports = {
  answerMath,
  detectFollowUp,
  buildFollowUp,
  normalizeInput,
  englishArithmetic,
  cleanEquationQuery,
  derivativeBody,
  integralBody,
  CAPABILITIES,
  HELP_TEXT,
};
