'use strict';
/*
 * Exact rational arithmetic for the SatyaAI math engine.
 *
 * Everything here is implemented with BigInt so that fractions, arithmetic,
 * polynomial coefficients and equation roots stay exact instead of drifting
 * through binary floating point.  No third-party code is used.
 */

function bigAbs(a) {
  return a < 0n ? -a : a;
}

function bigGcd(a, b) {
  a = bigAbs(a);
  b = bigAbs(b);
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a || 1n;
}

function bigLcm(a, b) {
  if (a === 0n || b === 0n) return 0n;
  return bigAbs((a / bigGcd(a, b)) * b);
}

function toBig(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite number');
    if (Number.isInteger(value)) return BigInt(value);
    // Convert the shortest decimal representation instead of the binary noise.
    return decimalToBig(String(value));
  }
  if (typeof value === 'string') return decimalToBig(value);
  throw new Error(`cannot convert ${typeof value} to BigInt`);
}

function decimalToBig(text) {
  const s = String(text).trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
    throw new Error(`not a decimal: ${text}`);
  }
  let sign = 1n;
  let body = s;
  if (body[0] === '+') body = body.slice(1);
  else if (body[0] === '-') { sign = -1n; body = body.slice(1); }
  let exp = 0;
  const e = body.search(/[eE]/);
  if (e >= 0) {
    exp = Number(body.slice(e + 1));
    body = body.slice(0, e);
  }
  const dot = body.indexOf('.');
  let digits = body;
  if (dot >= 0) {
    digits = body.slice(0, dot) + body.slice(dot + 1);
    exp -= body.length - dot - 1;
  }
  let n = BigInt(digits || '0');
  if (exp > 0) n *= 10n ** BigInt(exp);
  else if (exp < 0) {
    const den = 10n ** BigInt(-exp);
    return rat(sign * n, den);
  }
  return rat(sign * n, 1n);
}

/** Construct a normalized rational. */
function rat(n, d = 1n) {
  n = toBig(n);
  d = toBig(d);
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = bigGcd(n, d);
  return { n: n / g, d: d / g };
}

const ZERO = rat(0n);
const ONE = rat(1n);
const TWO = rat(2n);
const HALF = rat(1n, 2n);

function isRat(v) {
  return v && typeof v === 'object' && typeof v.n === 'bigint' && typeof v.d === 'bigint';
}

function isZero(v) {
  return isRat(v) ? v.n === 0n : v === 0;
}

function isOne(v) {
  return isRat(v) ? v.n === 1n && v.d === 1n : v === 1;
}

function isInteger(v) {
  return isRat(v) ? v.d === 1n : Number.isInteger(v);
}

function add(a, b) {
  if (isRat(a) && isRat(b)) return rat(a.n * b.d + b.n * a.d, a.d * b.d);
  return toNumber(a) + toNumber(b);
}

function sub(a, b) {
  if (isRat(a) && isRat(b)) return rat(a.n * b.d - b.n * a.d, a.d * b.d);
  return toNumber(a) - toNumber(b);
}

function mul(a, b) {
  if (isRat(a) && isRat(b)) return rat(a.n * b.n, a.d * b.d);
  return toNumber(a) * toNumber(b);
}

function div(a, b) {
  if (isRat(a) && isRat(b)) {
    if (b.n === 0n) throw new Error('division by zero');
    return rat(a.n * b.d, a.d * b.n);
  }
  const db = toNumber(b);
  if (db === 0) throw new Error('division by zero');
  return toNumber(a) / db;
}

function pow(a, b) {
  if (isRat(a) && isRat(b) && b.d === 1n) {
    const exp = Number(b.n);
    if (!Number.isSafeInteger(exp) || Math.abs(exp) > 4096) {
      throw new Error('exponent too large for exact arithmetic');
    }
    if (exp === 0) return ONE;
    if (exp > 0) return rat(a.n ** BigInt(exp), a.d ** BigInt(exp));
    if (a.n === 0n) throw new Error('division by zero');
    return rat(a.d ** BigInt(-exp), a.n ** BigInt(-exp));
  }
  return Math.pow(toNumber(a), toNumber(b));
}

function neg(a) {
  if (isRat(a)) return rat(-a.n, a.d);
  return -a;
}

function abs(a) {
  if (isRat(a)) return rat(bigAbs(a.n), a.d);
  return Math.abs(a);
}

function cmp(a, b) {
  if (isRat(a) && isRat(b)) {
    const left = a.n * b.d;
    const right = b.n * a.d;
    return left < right ? -1 : left > right ? 1 : 0;
  }
  const x = toNumber(a);
  const y = toNumber(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function toNumber(a) {
  if (isRat(a)) {
    if (a.d === 1n) {
      const n = Number(a.n);
      if (Number.isSafeInteger(n) && BigInt(n) === a.n) return n;
    }
    return Number(a.n) / Number(a.d);
  }
  return Number(a);
}

function formatRat(a) {
  if (!isRat(a)) return formatNumber(a);
  if (a.d === 1n) return a.n.toString();
  return `${a.n.toString()}/${a.d.toString()}`;
}

function formatNumber(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) {
    if (Number.isNaN(n)) return 'undefined';
    return n > 0 ? 'infinity' : '-infinity';
  }
  if (n === 0) return '0';
  const absN = Math.abs(n);
  if (absN >= 1e15 || absN < 1e-9) return n.toExponential(8).replace(/\.?0+e/, 'e');
  let s = n.toPrecision(12);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s;
}

/**
 * A rational approximation of a float, useful for turning numeric results
 * (square roots, trigonometry) back into readable fractions when they are
 * close to a simple one.  Returns null if no small denominator matches.
 */
function approximate(v, maxDen = 1000) {
  if (isRat(v)) return v;
  const x = Number(v);
  if (!Number.isFinite(x)) return null;
  if (Number.isInteger(x)) return rat(BigInt(x), 1n);
  const sign = x < 0 ? -1n : 1n;
  const ax = Math.abs(x);
  let bestN = 0n;
  let bestD = 1n;
  let bestErr = Infinity;
  for (let d = 1; d <= maxDen; d++) {
    const n = Math.round(ax * d);
    const err = Math.abs(ax - n / d);
    if (err < bestErr - 1e-12) {
      bestErr = err;
      bestN = BigInt(n);
      bestD = BigInt(d);
      if (err < 1e-12) break;
    }
  }
  if (bestErr > 1e-9) return null;
  return rat(sign * bestN, bestD);
}

function rationalize(v) {
  if (isRat(v)) return v;
  const approx = approximate(v);
  if (approx) return approx;
  return v;
}

module.exports = {
  ZERO, ONE, TWO, HALF,
  rat, isRat, isZero, isOne, isInteger,
  add, sub, mul, div, pow, neg, abs, cmp, toNumber, toBig,
  formatRat, formatNumber, approximate, rationalize,
  bigGcd, bigLcm, bigAbs, decimalToBig,
};
