'use strict';
/*
 * Expression parser, exact evaluator and small symbolic engine.
 *
 * The grammar is a conventional recursive-descent parser with implicit
 * multiplication (2x, 3(x+1), (x+1)(x-1)), right-associative powers and
 * postfix factorial.  Polynomials are represented as Map<exponent, Rat>, so
 * expand/simplify/differentiate/integrate stay exact for rational
 * coefficients.  Functions outside the polynomial subset fall back to
 * floating point or are honestly reported as unsupported.
 */

const R = require('./rational');

const CONSTANTS = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
};

const FUNCTION_NAMES = new Set([
  'sqrt', 'cbrt', 'abs', 'sin', 'cos', 'tan', 'csc', 'sec', 'cot',
  'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'sind', 'cosd', 'tand',
  'ln', 'log', 'log2', 'log10', 'exp', 'floor', 'ceil', 'round',
  'sign', 'min', 'max', 'gcd', 'lcm', 'ncr', 'npr', 'factorial',
  'deg', 'rad',
]);

const TOKEN_RE = /\s*(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z_0-9]*|\*\*|<=|>=|!=|[+\-*/^%(),!|[\]=<>])/y;

function parseTexGroup(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return [s.slice(openIdx + 1, i), i + 1];
    }
  }
  return null;
}

function convertTexFracs(s) {
  let out = String(s);
  let guard = 0;
  while (guard++ < 60) {
    const cmd = out.match(/\\[dt]?frac\s*\{/);
    if (!cmd) break;
    const idx = cmd.index;
    const braceIdx = idx + cmd[0].length - 1;
    const a = parseTexGroup(out, braceIdx);
    if (!a) break;
    let j = a[1];
    while (out[j] === ' ') j++;
    if (out[j] !== '{') break;
    const b = parseTexGroup(out, j);
    if (!b) break;
    out = out.slice(0, idx) + `((${a[0]})/(${b[0]}))` + out.slice(b[1]);
  }
  return out;
}

function polishTex(s) {
  let t = String(s || '');
  t = t.replace(/\\\(|\\\)|\\\[|\\\]|\$/g, ' ');
  t = t.replace(/\\[,;:!]/g, ' ');
  t = t.replace(/\\quad\b|\\qquad\b/g, ' ');
  // Drop \left / \right sizing wrappers; keep the actual delimiters.
  t = t.replace(/\\left(?:\.)?/g, '').replace(/\\right(?:\.)?/g, '').replace(/\\middle/g, '');
  t = t.replace(/\\mid\b/g, '|').replace(/\\middle\|/g, '|');
  t = t.replace(/\\left\{|\\{/g, '(').replace(/\\right\}|\\}/g, ')');
  t = t.replace(/\\log_\{?\s*2\s*\}?/g, 'log2').replace(/\\log_\{?\s*10\s*\}?/g, 'log10').replace(/\\log_\{?\s*e\s*\}?/g, 'ln');
  t = t.replace(/\\log_\{?\s*([a-zA-Z0-9]+)\s*\}?\s*\(\s*([a-zA-Z0-9]+)\s*\)/g, '(ln($2)/ln($1))');
  let intLo = null;
  let intHi = null;
  const intIdx = t.indexOf('\\int');
  if (intIdx >= 0) {
    let i = intIdx + 4;
    for (let k = 0; k < 2; k++) {
      while (t[i] === ' ') i++;
      if (t[i] !== '_' && t[i] !== '^') break;
      const kind = t[i];
      i++;
      while (t[i] === ' ') i++;
      if (t[i] === '{') {
        const g = parseTexGroup(t, i);
        if (!g) break;
        if (kind === '_') intLo = g[0];
        else intHi = g[0];
        i = g[1];
      } else {
        const mm = t.slice(i).match(/^[^\s^_]+/);
        if (!mm) break;
        if (kind === '_') intLo = mm[0];
        else intHi = mm[0];
        i += mm[0].length;
      }
    }
    t = t.slice(0, intIdx) + '∫ ' + t.slice(i);
  }
  let guardS = 0;
  // \sqrt[n]{...} -> ((...)^(1/n))
  let guardR = 0;
  while (guardR++ < 30) {
    const idx = t.indexOf('\\sqrt[');
    if (idx < 0) break;
    const closeBracket = t.indexOf(']', idx + 6);
    if (closeBracket < 0) break;
    const nText = t.slice(idx + 6, closeBracket).trim();
    let j = closeBracket + 1;
    while (t[j] === ' ') j++;
    if (t[j] !== '{') break;
    const g = parseTexGroup(t, j);
    if (!g) break;
    t = t.slice(0, idx) + `((${g[0]})^(1/(${nText})))` + t.slice(g[1]);
  }
  while (guardS++ < 30) {
    const idx = t.indexOf('\\sqrt');
    if (idx < 0) break;
    let j = idx + 5;
    while (t[j] === ' ') j++;
    if (t[j] !== '{') break;
    const g = parseTexGroup(t, j);
    if (!g) break;
    t = t.slice(0, idx) + `sqrt(${g[0]})` + t.slice(g[1]);
  }
  t = t.replace(/\\[dt]?frac\s*\{\s*d\s*\}\s*\{\s*d([a-zA-Z])\s*\}/g, ' d/d$1 ');
  t = convertTexFracs(t);
  t = t.replace(/\\cdot\b|\\times\b/g, '*').replace(/\\div\b/g, '/');
  t = t.replace(/\\pi\b/g, 'pi');
  t = t.replace(/\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|ln|log|exp)\b/g, '$1');
  t = t.replace(/\b(sin|cos|tan|ln|log|exp)\s*\^\{([^{}]+)\}\s*(\([^()]*\)|[a-zA-Z])/g, (mm, name, pow, arg) => {
    const call = arg.startsWith('(') ? `${name}${arg}` : `${name}(${arg})`;
    return `(${call})^(${pow})`;
  });
  t = t.replace(/\^\{([^{}]+)\}/g, '^($1)');
  t = t.replace(/_\{([^{}]+)\}/g, '$1');
  t = t.replace(/\\([a-zA-Z]+)/g, ' $1 ');
  if (intLo !== null || intHi !== null) {
    const convBound = (raw) => {
      if (raw == null) return null;
      return convertTexFracs(String(raw))
        .replace(/\\pi\b/g, 'pi')
        .replace(/\(\(pi\)\/\((\d+(?:\.\d+)?)\)\)/g, 'pi/$1')
        .replace(/\^\{([^{}]+)\}/g, '^($1)')
        .replace(/\\([a-zA-Z]+)/g, ' $1 ')
        .replace(/\s+/g, ' ')
        .trim();
    };
    const lo = convBound(intLo);
    const hi = convBound(intHi);
    t = t.trim();
    if (lo != null && hi != null) t = `${t} from ${lo} to ${hi}`;
  }
  return t;
}

function normalizeMathText(text) {
  let s = String(text == null ? '' : text)
    .replace(/\u2212/g, '-')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00d7/g, '*')
    .replace(/\u00b7/g, '*')
    .replace(/\u22c5/g, '*')
    .replace(/\u00f7/g, '/')
    .replace(/\u221a/g, 'sqrt')
    .replace(/\u03c0/g, 'pi')
    .replace(/\u221e/g, 'infinity')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u00b2/g, '^2')
    .replace(/\u00b3/g, '^3')
    .replace(/\u2070/g, '^0')
    .replace(/\u00b9/g, '^1')
    .replace(/\u2074/g, '^4')
    .replace(/\u2075/g, '^5')
    .replace(/\u2076/g, '^6')
    .replace(/\u2077/g, '^7')
    .replace(/\u2078/g, '^8')
    .replace(/\u2079/g, '^9')
    .replace(/\u00bd/g, '(1/2)')
    .replace(/\u00bc/g, '(1/4)')
    .replace(/\u00be/g, '(3/4)')
    .replace(/\u2044/g, '/');
  return polishTex(s);
}

function tokenize(text) {
  const s = normalizeMathText(text);
  const tokens = [];
  TOKEN_RE.lastIndex = 0;
  let pos = 0;
  while (pos < s.length) {
    if (/\s/.test(s[pos])) { pos++; continue; }
    TOKEN_RE.lastIndex = pos;
    const m = TOKEN_RE.exec(s);
    if (!m || m.index !== pos) {
      throw new Error(`unexpected character "${s[pos]}" at position ${pos + 1}`);
    }
    let value = m[1];
    if (value === '**') value = '^';
    if (/^\d|^\.\d/.test(value)) tokens.push({ type: 'num', value });
    else if (/^[A-Za-z_]/.test(value)) tokens.push({ type: 'ident', value: value.toLowerCase() });
    else tokens.push({ type: 'op', value });
    pos = TOKEN_RE.lastIndex;
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

class Parser {
  constructor(text) {
    this.tokens = tokenize(text);
    this.i = 0;
    this.source = String(text || '');
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.i + offset, this.tokens.length - 1)];
  }

  next() {
    return this.tokens[this.i++];
  }

  expect(value) {
    const t = this.next();
    if (t.value !== value) throw new Error(`expected "${value}" but found "${t.value || 'end'}"`);
    return t;
  }

  parse() {
    const node = this.parseExpr();
    if (this.peek().type !== 'eof') {
      throw new Error(`unexpected "${this.peek().value}" at the end`);
    }
    return node;
  }

  parseExpr() {
    let node = this.parseTerm();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      const right = this.parseTerm();
      node = { t: 'op', op, a: node, b: right };
    }
    return node;
  }

  startsPrimary(tok) {
    if (tok.type === 'num' || tok.type === 'ident') return true;
    return tok.type === 'op' && tok.value === '(';
  }

  parseTerm() {
    let node = this.parseUnary();
    for (;;) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        const op = this.next().value;
        const right = this.parseUnary();
        node = { t: 'op', op, a: node, b: right };
      } else if (this.startsPrimary(tok)) {
        // Implicit multiplication: 2x, 3(x+1), (x+1)(x-1), 2 sin x.
        const right = this.parseUnary();
        node = { t: 'op', op: '*', a: node, b: right };
      } else {
        break;
      }
    }
    return node;
  }

  parseUnary() {
    const tok = this.peek();
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.next();
      const value = this.parseUnary();
      return tok.value === '-' ? { t: 'neg', a: value } : value;
    }
    return this.parsePower();
  }

  parsePower() {
    const base = this.parsePostfix();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.next();
      const exponent = this.parseUnary();
      return { t: 'op', op: '^', a: base, b: exponent };
    }
    return base;
  }

  parsePostfix() {
    let node = this.parsePrimary();
    for (;;) {
      const tok = this.peek();
      if (tok.type === 'op' && tok.value === '!') {
        this.next();
        node = { t: 'fact', a: node };
      } else {
        break;
      }
    }
    return node;
  }

  parsePrimary() {
    const tok = this.peek();
    if (tok.type === 'num') {
      this.next();
      return { t: 'num', v: R.decimalToBig(tok.value) };
    }
    if (tok.type === 'ident') {
      this.next();
      const name = tok.value;
      if (name === 'infinity' || name === 'inf') return { t: 'num', v: Infinity };
      if (name in CONSTANTS) return { t: 'num', v: CONSTANTS[name] };
      if (FUNCTION_NAMES.has(name)) {
        if (this.peek().type === 'op' && this.peek().value === '(') {
          this.next();
          const args = [];
          if (!(this.peek().type === 'op' && this.peek().value === ')')) {
            args.push(this.parseExpr());
            while (this.peek().type === 'op' && this.peek().value === ',') {
              this.next();
              args.push(this.parseExpr());
            }
          }
          this.expect(')');
          return { t: 'call', name, args };
        }
        // Power of a function: "sin^2 x", "sin^(3)(x)" mean (sin(x))² / (sin(x))³.
        if (this.peek().type === 'op' && this.peek().value === '^') {
          this.next();
          const expNode = this.parsePostfix();
          let arg;
          if (this.peek().type === 'op' && this.peek().value === '(') {
            this.next();
            arg = this.parseExpr();
            this.expect(')');
          } else {
            arg = this.parseTerm();
          }
          return { t: 'op', op: '^', a: { t: 'call', name, args: [arg] }, b: expNode };
        }
        // Bare function argument: "sin x", "sqrt 9", "ln x".
        const arg = this.parseTerm();
        return { t: 'call', name, args: [arg] };
      }
      if (name === 'sqrt') {
        const arg = this.parseTerm();
        return { t: 'call', name, args: [arg] };
      }
      return { t: 'var', name };
    }
    if (tok.type === 'op' && tok.value === '(') {
      this.next();
      const node = this.parseExpr();
      this.expect(')');
      return node;
    }
    if (tok.type === 'op' && tok.value === '|') {
      this.next();
      const node = this.parseExpr();
      this.expect('|');
      return { t: 'call', name: 'abs', args: [node] };
    }
    if (tok.type === 'op' && tok.value === '[') {
      this.next();
      const items = [];
      if (!(this.peek().type === 'op' && this.peek().value === ']')) {
        items.push(this.parseExpr());
        while (this.peek().type === 'op' && this.peek().value === ',') {
          this.next();
          items.push(this.parseExpr());
        }
      }
      this.expect(']');
      return { t: 'list', items };
    }
    throw new Error(`unexpected "${tok.value || 'end of expression'}"`);
  }
}

function parseExpression(text) {
  return new Parser(text).parse();
}

function splitTopLevel(text, sep) {
  const s = normalizeMathText(text);
  let depth = 0;
  let inAbs = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '|') { inAbs = !inAbs; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === sep && depth === 0 && !inAbs) return [s.slice(0, i), s.slice(i + 1)];
  }
  return null;
}

function parseEquation(text) {
  const parts = splitTopLevel(text, '=');
  if (!parts) return null;
  const [leftText, rightText] = parts;
  if (!leftText.trim() || !rightText.trim()) throw new Error('an equation needs both sides');
  return { left: parseExpression(leftText), right: parseExpression(rightText), leftText, rightText };
}

/* ----------------------------- evaluation ----------------------------- */

function factorialRat(n) {
  if (!Number.isInteger(n) || n < 0) throw new Error('factorial needs a non-negative integer');
  if (n > 500) throw new Error('factorial is too large');
  let v = 1n;
  for (let i = 2; i <= n; i++) v *= BigInt(i);
  return R.rat(v, 1n);
}

function toInt(v, what = 'value') {
  if (R.isRat(v)) {
    if (v.d !== 1n) throw new Error(`${what} must be an integer`);
    return Number(v.n);
  }
  if (!Number.isInteger(v)) throw new Error(`${what} must be an integer`);
  return v;
}

function callFunction(name, args) {
  const a = args[0];
  const x = R.toNumber(a);
  switch (name) {
    case 'sqrt': {
      if (R.isRat(a) && a.n >= 0n) {
        const sn = bigIntSqrt(a.n);
        const sd = bigIntSqrt(a.d);
        if (sn * sn === a.n && sd * sd === a.d) return R.rat(sn, sd);
      }
      if (x < 0) throw new Error('square root of a negative number is not real');
      return Math.sqrt(x);
    }
    case 'cbrt': {
      if (R.isRat(a) && a.d === 1n) {
        const c = bigIntCbrt(a.n);
        if (c * c * c === a.n) return R.rat(c, 1n);
      }
      return Math.cbrt(x);
    }
    case 'abs': return R.abs(a);
    case 'sin': return Math.sin(x);
    case 'cos': return Math.cos(x);
    case 'tan': return Math.tan(x);
    case 'csc': return 1 / Math.sin(x);
    case 'sec': return 1 / Math.cos(x);
    case 'cot': return 1 / Math.tan(x);
    case 'asin': case 'arcsin': return Math.asin(x);
    case 'acos': case 'arccos': return Math.acos(x);
    case 'atan': case 'arctan': return Math.atan(x);
    case 'sinh': return Math.sinh(x);
    case 'cosh': return Math.cosh(x);
    case 'tanh': return Math.tanh(x);
    case 'sind': return Math.sin(x * Math.PI / 180);
    case 'cosd': return Math.cos(x * Math.PI / 180);
    case 'tand': return Math.tan(x * Math.PI / 180);
    case 'ln': if (x <= 0) throw new Error('ln needs a positive argument'); return Math.log(x);
    case 'log': case 'log10': if (x <= 0) throw new Error('log needs a positive argument'); return Math.log10(x);
    case 'log2': if (x <= 0) throw new Error('log2 needs a positive argument'); return Math.log2(x);
    case 'exp': return Math.exp(x);
    case 'floor': return Math.floor(x);
    case 'ceil': return Math.ceil(x);
    case 'round': return Math.round(x);
    case 'sign': return Math.sign(x);
    case 'min': return Math.min(...args.map(R.toNumber));
    case 'max': return Math.max(...args.map(R.toNumber));
    case 'gcd': {
      let g = 0n;
      for (const arg of args) g = R.bigGcd(g, BigInt(toInt(R.rationalize(arg), 'gcd argument')));
      return R.rat(g, 1n);
    }
    case 'lcm': {
      let l = 1n;
      for (const arg of args) l = R.bigLcm(l, BigInt(toInt(R.rationalize(arg), 'lcm argument')));
      return R.rat(l, 1n);
    }
    case 'factorial': return factorialRat(toInt(a, 'factorial argument'));
    case 'ncr': {
      const n = toInt(a, 'n');
      const k = toInt(args[1], 'k');
      if (k < 0 || k > n) return R.ZERO;
      let v = 1n;
      for (let i = 0; i < k; i++) v = (v * BigInt(n - i)) / BigInt(i + 1);
      return R.rat(v, 1n);
    }
    case 'npr': {
      const n = toInt(a, 'n');
      const k = toInt(args[1], 'k');
      if (k < 0 || k > n) return R.ZERO;
      let v = 1n;
      for (let i = 0; i < k; i++) v *= BigInt(n - i);
      return R.rat(v, 1n);
    }
    case 'deg': return x * 180 / Math.PI;
    case 'rad': return x * Math.PI / 180;
    default:
      throw new Error(`unknown function "${name}"`);
  }
}

function bigIntSqrt(n) {
  if (n < 0n) throw new Error('negative square root');
  if (n < 2n) return n;
  let x = n;
  let y = (x + 1n) / 2n;
  while (y < x) {
    x = y;
    y = (x + n / x) / 2n;
  }
  return x;
}

function bigIntCbrt(n) {
  const negative = n < 0n;
  if (negative) n = -n;
  if (n < 2n) return negative ? -n : n;
  let x = n;
  let y = (2n * x + n / (x * x)) / 3n;
  while (y < x) {
    x = y;
    y = (2n * x + n / (x * x)) / 3n;
  }
  return negative ? -x : x;
}

function evalNode(node, scope = {}) {
  switch (node.t) {
    case 'num': return node.v;
    case 'var': {
      if (Object.prototype.hasOwnProperty.call(scope, node.name)) {
        const v = scope[node.name];
        return R.isRat(v) || typeof v === 'number' ? v : R.toNumber(v);
      }
      if (node.name in CONSTANTS) return CONSTANTS[node.name];
      throw new Error(`unknown variable "${node.name}"`);
    }
    case 'neg': return R.neg(evalNode(node.a, scope));
    case 'fact': return factorialRat(toInt(R.rationalize(evalNode(node.a, scope)), 'factorial argument'));
    case 'op': {
      const a = evalNode(node.a, scope);
      const b = evalNode(node.b, scope);
      switch (node.op) {
        case '+': return R.add(a, b);
        case '-': return R.sub(a, b);
        case '*': return R.mul(a, b);
        case '/': return R.div(a, b);
        case '^': return R.pow(a, b);
        case '%': {
          const x = R.toNumber(a);
          const y = R.toNumber(b);
          if (y === 0) throw new Error('modulo by zero');
          return ((x % y) + y) % y;
        }
        default: throw new Error(`unknown operator "${node.op}"`);
      }
    }
    case 'call': return callFunction(node.name, node.args.map((arg) => evalNode(arg, scope)));
    case 'list': return node.items.map((item) => evalNode(item, scope));
    default: throw new Error(`unknown node type "${node.t}"`);
  }
}

function evaluate(text, scope = {}) {
  return evalNode(parseExpression(text), scope);
}

/* ----------------------------- formatting ----------------------------- */

const PRECEDENCE = {
  '+': 1, '-': 1, '*': 2, '/': 2, '^': 4, neg: 3, fact: 5, call: 6, num: 7, var: 7, list: 7,
};

function astToString(node, parentPrec = 0, side = '') {
  switch (node.t) {
    case 'num': {
      // The parser folds the constant e to its double value.  Print it back as
      // the symbol so exponential expressions stay readable and exact-looking.
      if (typeof node.v === 'number' && node.v === Math.E) return 'e';
      const text = typeof node.v === 'number' ? R.formatNumber(node.v) : R.formatRat(node.v);
      // A rational literal such as 2/3 must be parenthesised when it is an
      // operand, otherwise printing and re-parsing changes the expression.
      return parentPrec > 0 && R.isRat(node.v) && node.v.d !== 1n ? `(${text})` : text;
    }
    case 'var': return node.name;
    case 'neg': {
      const inner = astToString(node.a, PRECEDENCE.neg, 'right');
      const s = `-${inner}`;
      return PRECEDENCE.neg < parentPrec ? `(${s})` : s;
    }
    case 'fact': {
      const inner = astToString(node.a, PRECEDENCE.fact, 'left');
      return `${inner}!`;
    }
    case 'list': return `[${node.items.map((item) => astToString(item)).join(', ')}]`;
    case 'call': return `${node.name}(${node.args.map((arg) => astToString(arg)).join(', ')})`;
    case 'op': {
      const prec = PRECEDENCE[node.op] || 0;
      let left = astToString(node.a, prec, 'left');
      let right = astToString(node.b, node.op === '^' ? prec : prec + 1, 'right');
      if (node.op === '^' && (node.a.t === 'op' || node.a.t === 'neg' || node.a.t === 'fact')) {
        left = `(${astToString(node.a)})`;
      }
      if (node.op === '^' && node.b.t === 'neg') right = `(${astToString(node.b)})`;
      const s = node.op === '^'
        ? `${left}^${right}`
        : `${left} ${node.op} ${right}`.replace(/\s+([+\-])/g, ' $1');
      if (prec < parentPrec) return `(${s})`;
      return s;
    }
    default: return '?';
  }
}

/* -------------------------- polynomial engine -------------------------- */

function polySet(poly, exp, value) {
  if (R.isZero(value)) poly.delete(exp);
  else poly.set(exp, value);
}

function polyCopy(poly) {
  return new Map(poly);
}

function polyAdd(a, b, sign = 1) {
  const out = polyCopy(a);
  for (const [exp, coef] of b) {
    const next = R.add(out.get(exp) || R.ZERO, sign === 1 ? coef : R.neg(coef));
    polySet(out, exp, next);
  }
  return out;
}

function polyScale(poly, factor) {
  const out = new Map();
  if (R.isZero(factor)) return out;
  for (const [exp, coef] of poly) out.set(exp, R.mul(coef, factor));
  return out;
}

function polyMul(a, b) {
  const out = new Map();
  for (const [ea, ca] of a) {
    for (const [eb, cb] of b) {
      const exp = ea + eb;
      const coef = R.add(out.get(exp) || R.ZERO, R.mul(ca, cb));
      polySet(out, exp, coef);
    }
  }
  return out;
}

function polyPow(base, n) {
  if (!Number.isInteger(n)) return null;
  if (n === 0) return new Map([[0, R.ONE]]);
  if (n < 0) {
    if (base.size === 1) {
      const [[exp, coef]] = [...base.entries()];
      return new Map([[exp * n, R.pow(coef, R.rat(n, 1n))]]);
    }
    return null;
  }
  if (n > 64) return null;
  let out = new Map([[0, R.ONE]]);
  let factor = base;
  let k = n;
  while (k > 0) {
    if (k & 1) out = polyMul(out, factor);
    k >>= 1;
    if (k) factor = polyMul(factor, factor);
  }
  return out;
}

function polyFromConstant(value) {
  const out = new Map();
  if (!R.isZero(value)) out.set(0, R.rationalize(value));
  return out;
}

function polyDegree(poly) {
  let d = -Infinity;
  for (const exp of poly.keys()) d = Math.max(d, exp);
  return d;
}

/**
 * Convert an AST into a single-variable polynomial when possible.
 * Returns null when the expression contains another variable, a non-integer
 * power, an unsupported function, or a non-monomial denominator.
 */
function toPoly(node, variable = 'x') {
  switch (node.t) {
    case 'num': return polyFromConstant(node.v);
    case 'var':
      if (node.name === variable) return new Map([[1, R.ONE]]);
      return null;
    case 'neg': {
      const p = toPoly(node.a, variable);
      return p ? polyScale(p, R.rat(-1n, 1n)) : null;
    }
    case 'fact': return null;
    case 'call': return null;
    case 'list': return null;
    case 'op': {
      if (node.op === '+' || node.op === '-') {
        const a = toPoly(node.a, variable);
        const b = toPoly(node.b, variable);
        if (!a || !b) return null;
        return polyAdd(a, b, node.op === '+' ? 1 : -1);
      }
      if (node.op === '*') {
        const a = toPoly(node.a, variable);
        const b = toPoly(node.b, variable);
        if (!a || !b) return null;
        return polyMul(a, b);
      }
      if (node.op === '/') {
        const a = toPoly(node.a, variable);
        const b = toPoly(node.b, variable);
        if (!a || !b) return null;
        if (b.size === 1) {
          const [[exp, coef]] = [...b.entries()];
          if (exp === 0) return polyScale(a, R.div(R.ONE, coef));
          if (R.isZero(coef)) return null;
          const out = new Map();
          for (const [ea, ca] of a) out.set(ea - exp, R.div(ca, coef));
          return out;
        }
        return null;
      }
      if (node.op === '^') {
        const a = toPoly(node.a, variable);
        if (!a) return null;
        if (node.b.t !== 'num' || !R.isRat(node.b.v)) return null;
        const exp = node.b.v;
        if (exp.d !== 1n) return null;
        return polyPow(a, Number(exp.n));
      }
      return null;
    }
    default: return null;
  }
}

function polyToString(poly, variable = 'x') {
  const entries = [...poly.entries()].filter(([, c]) => !R.isZero(c));
  if (!entries.length) return '0';
  entries.sort((a, b) => b[0] - a[0]);
  let out = '';
  let first = true;
  for (const [exp, coef] of entries) {
    const negative = coef.n < 0n;
    const absCoef = R.abs(coef);
    const sign = negative ? '-' : (first ? '' : '+');
    const num = absCoef.n;
    const den = absCoef.d;
    const magOne = num === 1n && den === 1n;
    if (exp === 0) {
      out += `${sign}${R.formatRat(absCoef)}`;
    } else if (exp < 0) {
      const power = exp === -1 ? variable : `${variable}^${-exp}`;
      if (magOne) out += `${sign}1/${power}`;
      else if (den === 1n) out += `${sign}${num}/${power}`;
      else out += `${sign}${num}/${den}${variable === '' ? '' : '/'}${power}`;
    } else {
      const variablePart = exp === 1 ? variable : `${variable}^${exp}`;
      if (magOne) out += `${sign}${variablePart}`;
      else if (den === 1n) out += `${sign}${num}${variablePart}`;
      else if (num === 1n) out += `${sign}${variablePart}/${den}`;
      else out += `${sign}${num}${variablePart}/${den}`;
    }
    first = false;
  }
  return out.replace(/^\+/, '');
}

function polyDerivative(poly) {
  const out = new Map();
  for (const [exp, coef] of poly) {
    if (exp === 0) continue;
    out.set(exp - 1, R.mul(coef, R.rat(BigInt(exp), 1n)));
  }
  return out;
}

function polyIntegral(poly) {
  const out = new Map();
  const logs = [];
  for (const [exp, coef] of poly) {
    if (exp === -1) {
      if (!R.isZero(coef)) logs.push(coef);
      continue;
    }
    out.set(exp + 1, R.div(coef, R.rat(BigInt(exp + 1), 1n)));
  }
  return { poly: out, logs };
}

/**
 * Divide one polynomial by another over the rationals.
 * Returns { quotient, remainder } or null when the divisor is zero.
 */
function polyDivide(a, b) {
  const db = polyDegree(b);
  if (!Number.isFinite(db) || db < 0) return null;
  const leadB = b.get(db);
  const quotient = new Map();
  const remainder = polyCopy(a);
  for (;;) {
    const dr = polyDegree(remainder);
    if (!Number.isFinite(dr) || dr < db) break;
    const factor = R.div(remainder.get(dr), leadB);
    const shift = dr - db;
    polySet(quotient, shift, R.add(quotient.get(shift) || R.ZERO, factor));
    for (const [exp, coef] of b) {
      const target = exp + shift;
      polySet(remainder, target, R.sub(remainder.get(target) || R.ZERO, R.mul(factor, coef)));
    }
  }
  return { quotient, remainder };
}

function polyEval(poly, x) {
  let out = R.ZERO;
  for (const [exp, coef] of poly) {
    let term;
    if (exp >= 0) term = R.mul(coef, R.pow(x, R.rat(BigInt(exp), 1n)));
    else term = R.div(coef, R.pow(x, R.rat(BigInt(-exp), 1n)));
    out = R.add(out, term);
  }
  return out;
}

function polyCoeffs(poly, degree = polyDegree(poly)) {
  const out = [];
  for (let i = 0; i <= degree; i++) out.push(poly.get(i) || R.ZERO);
  return out;
}

function isNumNode(node) {
  return node && node.t === 'num';
}

function numValue(node) {
  return node && node.t === 'num' ? node.v : null;
}

function nodeEqual(a, b) {
  if (!a || !b || a.t !== b.t) return false;
  if (a.t === 'num') return String(a.v) === String(b.v);
  if (a.t === 'var') return a.name === b.name;
  if (a.t === 'neg' || a.t === 'fact') return nodeEqual(a.a, b.a);
  if (a.t === 'op') return a.op === b.op && nodeEqual(a.a, b.a) && nodeEqual(a.b, b.b);
  if (a.t === 'call') return a.name === b.name && a.args.length === b.args.length && a.args.every((x, i) => nodeEqual(x, b.args[i]));
  if (a.t === 'list') return a.items.length === b.items.length && a.items.every((x, i) => nodeEqual(x, b.items[i]));
  return false;
}

function simplifyNode(node) {
  switch (node.t) {
    case 'num': return node;
    case 'var': return node;
    case 'neg': {
      const a = simplifyNode(node.a);
      if (isNumNode(a)) return { t: 'num', v: R.neg(a.v) };
      if (a.t === 'neg') return a.a;
      return { t: 'neg', a };
    }
    case 'fact': {
      const a = simplifyNode(node.a);
      if (isNumNode(a) && R.isRat(a.v) && a.v.d === 1n) {
        try { return { t: 'num', v: factorialRat(Number(a.v.n)) }; } catch { return { t: 'fact', a }; }
      }
      return { t: 'fact', a };
    }
    case 'call': {
      const args = node.args.map(simplifyNode);
      if (args.every(isNumNode)) {
        try {
          const v = callFunction(node.name, args.map((x) => x.v));
          if (R.isRat(v) || (typeof v === 'number' && Number.isInteger(v))) return { t: 'num', v };
        } catch { /* keep symbolic */ }
      }
      return { t: 'call', name: node.name, args };
    }
    case 'list': return { t: 'list', items: node.items.map(simplifyNode) };
    case 'op': {
      const a = simplifyNode(node.a);
      const b = simplifyNode(node.b);
      if (isNumNode(a) && isNumNode(b)) {
        try {
          const v = evalNode({ t: 'op', op: node.op, a, b });
          if (R.isRat(v) || (typeof v === 'number' && Number.isInteger(v))) return { t: 'num', v };
        } catch { /* keep symbolic */ }
      }
      if (node.op === '+') {
        if (isNumNode(a) && R.isZero(a.v)) return b;
        if (isNumNode(b) && R.isZero(b.v)) return a;
        if (nodeEqual(a, { t: 'neg', a: b })) return { t: 'num', v: R.ZERO };
      }
      if (node.op === '-') {
        if (isNumNode(b) && R.isZero(b.v)) return a;
        if (isNumNode(a) && R.isZero(a.v)) return { t: 'neg', a: b };
        if (nodeEqual(a, b)) return { t: 'num', v: R.ZERO };
      }
      if (node.op === '*') {
        if ((isNumNode(a) && R.isZero(a.v)) || (isNumNode(b) && R.isZero(b.v))) return { t: 'num', v: R.ZERO };
        if (isNumNode(a) && R.isOne(a.v)) return b;
        if (isNumNode(b) && R.isOne(b.v)) return a;
        if (isNumNode(a) && R.isRat(a.v) && a.v.n === -1n && a.v.d === 1n) return { t: 'neg', a: b };
        if (isNumNode(b) && R.isRat(b.v) && b.v.n === -1n && b.v.d === 1n) return { t: 'neg', a };
      }
      if (node.op === '/') {
        if (isNumNode(a) && R.isZero(a.v)) return { t: 'num', v: R.ZERO };
        if (isNumNode(b) && R.isOne(b.v)) return a;
        if (nodeEqual(a, b)) return { t: 'num', v: R.ONE };
        if (isNumNode(a) && isNumNode(b) && R.isRat(a.v) && R.isRat(b.v) && !R.isZero(b.v)) {
          const v = R.div(a.v, b.v);
          if (v.d === 1n) return { t: 'num', v };
        }
      }
      if (node.op === '^') {
        if (isNumNode(b) && R.isZero(b.v)) return { t: 'num', v: R.ONE };
        if (isNumNode(b) && R.isOne(b.v)) return a;
        if (isNumNode(a) && R.isOne(a.v)) return { t: 'num', v: R.ONE };
        if (isNumNode(a) && isNumNode(b) && R.isRat(a.v) && R.isRat(b.v) && b.v.d === 1n) {
          try {
            const v = R.pow(a.v, b.v);
            if (v.d === 1n) return { t: 'num', v };
          } catch { /* keep symbolic */ }
        }
      }
      return { t: 'op', op: node.op, a, b };
    }
    default: return node;
  }
}

function collectVars(node, out = new Set()) {
  if (!node) return out;
  if (node.t === 'var') out.add(node.name);
  else if (node.t === 'op') { collectVars(node.a, out); collectVars(node.b, out); }
  else if (node.t === 'neg' || node.t === 'fact') collectVars(node.a, out);
  else if (node.t === 'call') node.args.forEach((arg) => collectVars(arg, out));
  else if (node.t === 'list') node.items.forEach((item) => collectVars(item, out));
  return out;
}

function substitute(node, name, value) {
  switch (node.t) {
    case 'var': return node.name === name ? (R.isRat(value) ? { t: 'num', v: value } : { t: 'num', v: value }) : node;
    case 'op': return { t: 'op', op: node.op, a: substitute(node.a, name, value), b: substitute(node.b, name, value) };
    case 'neg': return { t: 'neg', a: substitute(node.a, name, value) };
    case 'fact': return { t: 'fact', a: substitute(node.a, name, value) };
    case 'call': return { t: 'call', name: node.name, args: node.args.map((arg) => substitute(arg, name, value)) };
    case 'list': return { t: 'list', items: node.items.map((item) => substitute(item, name, value)) };
    default: return node;
  }
}

/**
 * Coefficients of a linear expression in the supplied variables.
 * Returns { const: Rat, coeffs: { [name]: Rat } } or null.
 */
function linearCoeffs(node, variables) {
  const zero = () => {
    const coeffs = {};
    for (const v of variables) coeffs[v] = R.ZERO;
    return { const: R.ZERO, coeffs };
  };
  const add = (a, b, sign) => {
    const out = zero();
    out.const = R.add(a.const, sign === 1 ? b.const : R.neg(b.const));
    for (const v of variables) out.coeffs[v] = R.add(a.coeffs[v], sign === 1 ? b.coeffs[v] : R.neg(b.coeffs[v]));
    return out;
  };
  const scale = (a, k) => {
    const out = zero();
    out.const = R.mul(a.const, k);
    for (const v of variables) out.coeffs[v] = R.mul(a.coeffs[v], k);
    return out;
  };
  function walk(n) {
    switch (n.t) {
      case 'num': {
        const out = zero();
        out.const = R.rationalize(n.v);
        return out;
      }
      case 'var': {
        if (!variables.includes(n.name)) return null;
        const out = zero();
        out.coeffs[n.name] = R.ONE;
        return out;
      }
      case 'neg': {
        const a = walk(n.a);
        return a ? scale(a, R.rat(-1n, 1n)) : null;
      }
      case 'op': {
        if (n.op === '+' || n.op === '-') {
          const a = walk(n.a);
          const b = walk(n.b);
          return a && b ? add(a, b, n.op === '+' ? 1 : -1) : null;
        }
        if (n.op === '*') {
          const a = walk(n.a);
          const b = walk(n.b);
          if (!a || !b) return null;
          const aHasVar = variables.some((v) => !R.isZero(a.coeffs[v]));
          const bHasVar = variables.some((v) => !R.isZero(b.coeffs[v]));
          if (aHasVar && bHasVar) return null;
          if (aHasVar) return scale(a, b.const);
          if (bHasVar) return scale(b, a.const);
          const out = zero();
          out.const = R.mul(a.const, b.const);
          return out;
        }
        if (n.op === '/') {
          const a = walk(n.a);
          const b = walk(n.b);
          if (!a || !b) return null;
          if (variables.some((v) => !R.isZero(b.coeffs[v]))) return null;
          if (R.isZero(b.const)) return null;
          return scale(a, R.div(R.ONE, b.const));
        }
        return null;
      }
      default: return null;
    }
  }
  return walk(node);
}

/* -------------------------- numeric utilities -------------------------- */

function evalFunctionOfX(node, x) {
  return R.toNumber(evalNode(node, { x }));
}

/**
 * Find real roots of f(x)=0 by scanning and bisection.  Used only when a
 * polynomial representation is unavailable (for example sin(x)=0.5).
 */
function numericRoots(node, { min = -20, max = 20, samples = 4000, tolerance = 1e-10 } = {}) {
  const f = (x) => evalFunctionOfX(node, x);
  const roots = [];
  let prevX = min;
  let prevY;
  try { prevY = f(prevX); } catch { prevY = NaN; }
  for (let i = 1; i <= samples; i++) {
    const x = min + ((max - min) * i) / samples;
    let y;
    try { y = f(x); } catch { y = NaN; }
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (Math.abs(prevY) < 1e-9) addRoot(roots, prevX, tolerance);
      if (prevY * y < 0) {
        let lo = prevX;
        let hi = x;
        let ylo = prevY;
        for (let k = 0; k < 80; k++) {
          const mid = (lo + hi) / 2;
          let ymid;
          try { ymid = f(mid); } catch { ymid = NaN; }
          if (!Number.isFinite(ymid)) break;
          if (ylo * ymid <= 0) hi = mid;
          else { lo = mid; ylo = ymid; }
        }
        addRoot(roots, (lo + hi) / 2, tolerance);
      }
    }
    prevX = x;
    prevY = y;
  }
  return roots;
}

function addRoot(roots, x, tolerance) {
  const rounded = Math.round(x / tolerance) * tolerance;
  if (!roots.some((r) => Math.abs(r - rounded) < tolerance * 10)) roots.push(rounded);
}

module.exports = {
  CONSTANTS, FUNCTION_NAMES,
  normalizeMathText, tokenize, parseExpression, parseEquation,
  evalNode, evaluate, astToString,
  toPoly, polyAdd, polyMul, polyScale, polyPow, polyFromConstant,
  polyDegree, polyToString, polyDerivative, polyIntegral, polyDivide, polyEval, polyCoeffs,
  collectVars, substitute, linearCoeffs, simplifyNode, nodeEqual, isNumNode,
  numericRoots, callFunction,
  bigIntSqrt, bigIntCbrt,
};
