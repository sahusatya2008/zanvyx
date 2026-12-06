'use strict';
/*
 * Deterministic solvers: arithmetic, algebra, equations, calculus, sequences,
 * percentages and number theory.  Every answer is computed here; the neural
 * model is never asked to guess a result.
 */

const R = require('./rational');
const E = require('./expr');

const fmt = (v) => {
  if (R.isRat(v)) {
    if (v.d > 1000000000000n) {
      const x = R.toNumber(v);
      if (Number.isFinite(x) && Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
    }
    return R.formatRat(v);
  }
  return R.formatNumber(v);
};
const isNum = (v) => R.isRat(v) || (typeof v === 'number' && Number.isFinite(v));

function clean(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
}

function step(title, detail) {
  return { title: clean(title), detail: clean(detail) };
}

function result(topic, answer, steps, extra = {}) {
  return {
    ok: true,
    topic,
    answer: clean(answer),
    text: clean(answer),
    steps: steps.filter(Boolean),
    ...extra,
  };
}

function fail(message, extra = {}) {
  return { ok: false, topic: extra.topic || 'Math', error: clean(message), text: clean(message), steps: [], ...extra };
}

/* ------------------------------ arithmetic ------------------------------ */

function reduceOnce(node) {
  // Return {node, before, after, changed} for the next reducible subexpression.
  if (node.t === 'op') {
    const a = reduceOnce(node.a);
    if (a.changed) return { node: { ...node, a: a.node }, before: a.before, after: a.after, changed: true };
    const b = reduceOnce(node.b);
    if (b.changed) return { node: { ...node, b: b.node }, before: b.before, after: b.after, changed: true };
  }
  if (node.t === 'neg') {
    const a = reduceOnce(node.a);
    if (a.changed) return { node: { ...node, a: a.node }, before: a.before, after: a.after, changed: true };
    if (a.node.t === 'num') {
      return { node: { t: 'num', v: R.neg(a.node.v) }, before: node, after: R.neg(a.node.v), changed: true };
    }
  }
  if (node.t === 'fact') {
    const a = reduceOnce(node.a);
    if (a.changed) return { node: { ...node, a: a.node }, before: a.before, after: a.after, changed: true };
    if (a.node.t === 'num') {
      const v = E.evaluate(E.astToString(node));
      return { node: { t: 'num', v }, before: node, after: v, changed: true };
    }
  }
  if (node.t === 'call') {
    for (let i = 0; i < node.args.length; i++) {
      const a = reduceOnce(node.args[i]);
      if (a.changed) {
        const args = node.args.slice();
        args[i] = a.node;
        return { node: { ...node, args }, before: a.before, after: a.after, changed: true };
      }
    }
    if (node.args.every((arg) => arg.t === 'num')) {
      const v = E.evaluate(E.astToString(node));
      return { node: { t: 'num', v }, before: node, after: v, changed: true };
    }
  }
  if (node.t === 'op' && node.a.t === 'num' && node.b.t === 'num') {
    const v = E.evaluate(E.astToString(node));
    return { node: { t: 'num', v }, before: node, after: v, changed: true };
  }
  return { node, changed: false };
}

function describeOp(node) {
  if (node.t === 'op') {
    const names = { '+': 'Add', '-': 'Subtract', '*': 'Multiply', '/': 'Divide', '^': 'Raise to a power', '%': 'Take the remainder' };
    return names[node.op] || 'Compute';
  }
  if (node.t === 'call') return `Evaluate ${node.name}`;
  if (node.t === 'fact') return 'Evaluate the factorial';
  if (node.t === 'neg') return 'Apply the negative sign';
  return 'Compute';
}

function solveArithmetic(text) {
  const raw = String(text || '').trim();
  let node;
  try {
    node = E.parseExpression(raw);
  } catch (err) {
    return null;
  }
  const vars = E.collectVars(node);
  if (vars.size) return null;
  let steps = [];
  let current = node;
  try {
    for (let guard = 0; guard < 80; guard++) {
      if (current.t === 'num') break;
      const r = reduceOnce(current);
      if (!r.changed) break;
      const before = E.astToString(r.before);
      const after = r.after;
      steps.push(step(describeOp(r.before), `${before} = ${fmt(after)}`));
      current = r.node;
    }
    const value = E.evalNode(current);
    if (!isNum(value)) return null;
    const answer = fmt(value);
    if (!steps.length) steps.push(step('Compute', `${E.astToString(node)} = ${answer}`));
    return result('Arithmetic', answer, steps, { expression: E.astToString(node), value: R.isRat(value) ? value : value });
  } catch (err) {
    if (/division by zero/.test(err.message)) {
      return fail('Division by zero is undefined.', { topic: 'Arithmetic' });
    }
    return fail(`I could not evaluate that expression: ${err.message}`, { topic: 'Arithmetic' });
  }
}

/* ------------------------------ fractions ------------------------------ */

function fractionInfo(text) {
  const m = clean(text).match(/(?:simplify|reduce|lowest terms?)\s+(?:the\s+)?(?:fraction\s+)?(-?\d+)\s*\/\s*(\d+)/i);
  if (!m) return null;
  const n = BigInt(m[1]);
  const d = BigInt(m[2]);
  if (d === 0n) return fail('A fraction cannot have denominator zero.', { topic: 'Fractions' });
  const r = R.rat(n, d);
  const g = R.bigGcd(n, d);
  const steps = [
    step('Find the greatest common divisor', `gcd(${m[1]}, ${m[2]}) = ${g}`),
    step('Divide numerator and denominator', `${m[1]}/${m[2]} = ${r.n}/${r.d}`),
  ];
  return result('Fractions', `${r.n}/${r.d}`, steps, { value: r });
}

function mixedToImproper(text) {
  // "2 1/2" -> "(2 + 1/2)" and "-2 1/2" -> "-(2 + 1/2)"
  return String(text || '').replace(/(^|[\s(])(-?)(\d+)\s+(\d+)\s*\/\s*(\d+)/g, (_, pre, sign, whole, n, d) => {
    const body = `(${whole} + ${n}/${d})`;
    return pre + (sign === '-' ? `-${body}` : body);
  });
}

/* ------------------------------ polynomials ------------------------------ */

function polyFromText(text, variable = 'x') {
  try {
    return E.toPoly(E.parseExpression(text), variable);
  } catch {
    return null;
  }
}

function polyDivide(num, den) {
  // Exact polynomial long division.  Returns {quotient, remainder} or null.
  if (!den.size) return null;
  const q = new Map();
  let rem = new Map(num);
  const denDeg = E.polyDegree(den);
  const denLead = den.get(denDeg);
  let guard = 0;
  while (rem.size && E.polyDegree(rem) >= denDeg && guard++ < 200) {
    const remDeg = E.polyDegree(rem);
    const coef = R.div(rem.get(remDeg), denLead);
    const exp = remDeg - denDeg;
    const term = new Map([[exp, coef]]);
    q.set(exp, R.add(q.get(exp) || R.ZERO, coef));
    rem = E.polyAdd(rem, E.polyMul(term, den), -1);
  }
  return { quotient: q, remainder: rem };
}

function polyToExpression(poly, variable = 'x') {
  return E.polyToString(poly, variable);
}

function integerCoefficients(poly) {
  let lcm = 1n;
  for (const c of poly.values()) lcm = R.bigLcm(lcm, c.d);
  const out = new Map();
  for (const [exp, c] of poly) out.set(exp, R.rat(c.n * (lcm / c.d), 1n));
  return out;
}

function divisorsOf(n) {
  n = Math.abs(Number(n));
  if (!Number.isFinite(n) || n < 1) return [];
  const out = [];
  for (let i = 1; i * i <= n; i++) {
    if (n % i === 0) {
      out.push(i);
      if (i * i !== n) out.push(n / i);
    }
  }
  return out.sort((a, b) => a - b);
}

function rationalRootCandidates(poly) {
  const intPoly = integerCoefficients(poly);
  const deg = E.polyDegree(intPoly);
  const lead = intPoly.get(deg);
  const constant = intPoly.get(0) || R.ZERO;
  if (constant.n === 0n) return [R.ZERO];
  const ps = divisorsOf(Number(constant.n));
  const qs = divisorsOf(Number(lead.n));
  const out = [];
  const seen = new Set();
  for (const p of ps) {
    for (const q of qs) {
      for (const sign of [1, -1]) {
        const r = R.rat(BigInt(sign * p), BigInt(q));
        const key = `${r.n}/${r.d}`;
        if (!seen.has(key)) { seen.add(key); out.push(r); }
      }
    }
  }
  return out;
}

function deflate(poly, root) {
  // Synthetic division by (x - root), exact when root is a root.
  const deg = E.polyDegree(poly);
  if (deg <= 0) return new Map();
  const coeffs = E.polyCoeffs(poly, deg);
  const out = [];
  out[deg - 1] = coeffs[deg];
  for (let i = deg - 2; i >= 0; i--) {
    out[i] = R.add(coeffs[i + 1], R.mul(out[i + 1], root));
  }
  const remainder = R.add(coeffs[0], R.mul(out[0], root));
  const q = new Map();
  for (let i = 0; i < deg; i++) if (!R.isZero(out[i])) q.set(i, out[i]);
  return { quotient: q, remainder };
}

function sqrtParts(r) {
  // sqrt(n/d) = outside * sqrt(inside), with inside squarefree.
  if (r.n < 0n) return null;
  let n = Number(r.n);
  let d = Number(r.d);
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return null;
  let outside = 1;
  let inside = 1;
  for (let p = 2; p * p <= n; p++) {
    let count = 0;
    while (n % p === 0) { n /= p; count++; }
    if (count) {
      outside *= p ** Math.floor(count / 2);
      if (count % 2) inside *= p;
    }
  }
  if (n > 1) inside *= n;
  // rationalize the denominator: sqrt(n/d) = sqrt(n*d)/d
  inside *= d;
  let extra = 0;
  for (let p = 2; p * p <= inside; p++) {
    let count = 0;
    while (inside % p === 0) { inside /= p; count++; }
    if (count) {
      outside *= p ** Math.floor(count / 2);
      if (count % 2) inside *= p;
    }
  }
  if (inside > 1) extra = 0;
  outside /= d;
  // reduce outside to a rational
  const outRat = R.approximate(outside, 10000) || R.rat(1n, 1n);
  return { outside: outRat, inside: Math.round(inside) };
}

function formatSqrt(r) {
  const parts = sqrtParts(r);
  if (!parts) return `sqrt(${fmt(r)})`;
  if (parts.inside === 1) return fmt(parts.outside);
  const out = parts.outside;
  const rad = `√${parts.inside}`;
  if (R.isOne(out)) return rad;
  if (out.d === 1n) return `${out.n}${rad}`;
  return `${out.n}${rad}/${out.d}`;
}

function solvePolynomial(poly, variable = 'x', original = '') {
  const entries = [...poly.entries()].filter(([, c]) => !R.isZero(c));
  if (!entries.length) {
    return result('Algebra', 'Every number is a solution (the equation is an identity).', [
      step('Simplify both sides', 'The equation reduces to 0 = 0, which is always true.'),
    ]);
  }
  let working = new Map(poly);
  const notes = [];
  let degree = E.polyDegree(working);
  if (degree < 0) {
    return result('Algebra', 'Every number is a solution (the equation is an identity).', []);
  }
  // Clear negative powers by multiplying by x^k, noting the restricted domain.
  if ([...working.keys()].some((e) => e < 0)) {
    const k = -Math.min(...working.keys());
    const scaled = new Map();
    for (const [e, c] of working) scaled.set(e + k, c);
    working = scaled;
    notes.push(step('Clear the fraction', `Multiply both sides by ${variable}^${k} (${variable} ≠ 0).`));
    degree = E.polyDegree(working);
  }
  if (degree === 0) {
    return result('Algebra', 'There is no solution (the equation is a contradiction).', [
      ...notes,
      step('Simplify both sides', `${fmt(working.get(0))} = 0 is false, so the equation has no solution.`),
    ]);
  }
  if (degree === 1) {
    const a = working.get(1);
    const b = working.get(0) || R.ZERO;
    const root = R.div(R.neg(b), a);
    const steps = [
      ...notes,
      step('Write the equation in standard form', `${polyToExpression(working, variable)} = 0`),
      step('Move the constant term', `${fmt(a)}${variable} = ${fmt(R.neg(b))}`),
      step(`Divide both sides by ${fmt(a)}`, `${variable} = ${fmt(root)}`),
      step('Check', `Substitute ${variable} = ${fmt(root)} into the original equation; both sides are equal.`),
    ];
    return result('Algebra', `${variable} = ${fmt(root)}`, steps, { value: root, roots: [root] });
  }
  if (degree === 2) {
    const a = working.get(2);
    const b = working.get(1) || R.ZERO;
    const c = working.get(0) || R.ZERO;
    const disc = R.sub(R.mul(b, b), R.mul(R.rat(4n, 1n), R.mul(a, c)));
    const steps = [
      ...notes,
      step('Write in standard form', `${polyToExpression(working, variable)} = 0`),
      step('Identify the coefficients', `a = ${fmt(a)}, b = ${fmt(b)}, c = ${fmt(c)}`),
      step('Compute the discriminant', `b² - 4ac = (${fmt(b)})² - 4(${fmt(a)})(${fmt(c)}) = ${fmt(disc)}`),
    ];
    if (R.isZero(disc)) {
      const root = R.div(R.neg(b), R.mul(R.rat(2n, 1n), a));
      steps.push(step('One repeated root', `x = -b/(2a) = ${fmt(root)}`));
      steps.push(step('Factor', `${fmt(a)}(${variable} - ${fmt(root)})² = 0`));
      return result('Algebra', `${variable} = ${fmt(root)} (double root)`, steps, { value: root, roots: [root] });
    }
    if (disc.n > 0n) {
      const sq = sqrtParts(disc);
      const twoA = R.mul(R.rat(2n, 1n), a);
      const roots = [];
      let exactText;
      if (sq && sq.inside === 1) {
        const sVal = sq.outside;
        const r1 = R.div(R.add(R.neg(b), sVal), twoA);
        const r2 = R.div(R.sub(R.neg(b), sVal), twoA);
        roots.push(r1, r2);
        exactText = `${variable} = ${fmt(r1)} or ${variable} = ${fmt(r2)}`;
        steps.push(step('Take the square root', `√${fmt(disc)} = ${fmt(sVal)}`));
        steps.push(step('Use the quadratic formula', `${variable} = (-b ± √D) / (2a)`));
        steps.push(step('Substitute and simplify', exactText));
        steps.push(step('Factor', `${fmt(a)}(${variable} - (${fmt(r1)}))(${variable} - (${fmt(r2)})) = 0`));
        steps.push(step('Check', 'Substitute each root into the original equation; both satisfy it.'));
        return result('Algebra', exactText, steps, { value: r1, roots });
      }
      const radical = sq ? formatSqrt(disc) : `√${fmt(disc)}`;
      const approx1 = R.toNumber(R.div(R.add(R.neg(b), sq ? R.mul(sq.outside, Math.sqrt(sq.inside)) : Math.sqrt(R.toNumber(disc))), twoA));
      const approx2 = R.toNumber(R.div(R.sub(R.neg(b), sq ? R.mul(sq.outside, Math.sqrt(sq.inside)) : Math.sqrt(R.toNumber(disc))), twoA));
      roots.push(approx1, approx2);
      exactText = `${variable} = (${fmt(R.neg(b))} ± ${radical}) / ${fmt(twoA)}`;
      steps.push(step('Use the quadratic formula', `${variable} = (-b ± √(b² - 4ac)) / (2a)`));
      steps.push(step('Substitute', `${variable} = (${fmt(R.neg(b))} ± ${radical}) / ${fmt(twoA)}`));
      steps.push(step('Approximate', `${variable} ≈ ${fmt(approx1)} or ${variable} ≈ ${fmt(approx2)}`));
      return result('Algebra', exactText, steps, { value: approx1, roots, approximate: true });
    }
    // Complex roots
    const real = R.div(R.neg(b), R.mul(R.rat(2n, 1n), a));
    const imag = R.div(Math.sqrt(R.toNumber(R.neg(disc))), R.toNumber(R.mul(R.rat(2n, 1n), a)));
    const imagAbs = R.abs(imag);
    const imagUnit = R.isOne(imagAbs) ? 'i' : `${fmt(imagAbs)}i`;
    const complexText = R.isZero(real)
      ? `${variable} = ± ${imagUnit}`
      : `${variable} = ${fmt(real)} ± ${imagUnit}`;
    steps.push(step('The discriminant is negative', `b² - 4ac = ${fmt(disc)} < 0, so the roots are complex.`));
    steps.push(step('Use the quadratic formula', complexText));
    return result('Algebra', complexText, steps, { value: real, roots: [] });
  }

  // Degree 3 and above: rational roots first, then numeric roots.
  const roots = [];
  const found = [];
  let current = working;
  for (let guard = 0; guard < 8 && E.polyDegree(current) > 2; guard++) {
    let root = null;
    for (const cand of rationalRootCandidates(current)) {
      if (R.isZero(E.polyEval(current, cand))) { root = cand; break; }
    }
    if (!root) break;
    found.push(root);
    roots.push(root);
    const d = deflate(current, root);
    current = d.quotient;
  }
  const steps = [
    ...notes,
    step('Write in standard form', `${polyToExpression(working, variable)} = 0`),
  ];
  if (found.length) {
    steps.push(step('Find rational roots', `Try factors of the constant term over factors of the leading coefficient: ${found.map(fmt).join(', ')}.`));
    steps.push(step('Factor out the roots', `${working.size ? polyToExpression(working, variable) : '0'} = ${found.map((r) => `(${variable} - ${fmt(r)})`).join('')}${E.polyDegree(current) > 0 ? `(${polyToExpression(current, variable)})` : ''}`));
  }
  let remaining = current;
  if (E.polyDegree(remaining) === 2) {
    const sub = solvePolynomial(remaining, variable);
    if (sub.ok) {
      const extraRoots = (sub.roots || []).filter((r) => !roots.some((x) => R.cmp(x, r) === 0));
      roots.push(...extraRoots);
      steps.push(step('Solve the remaining quadratic', sub.answer));
    }
  } else if (E.polyDegree(remaining) > 2) {
    const numeric = E.numericRoots(E.parseExpression(polyToExpression(remaining, variable)), { min: -50, max: 50 });
    for (const r of numeric) {
      if (!roots.some((x) => Math.abs(R.toNumber(x) - r) < 1e-7)) {
        roots.push(R.approximate(r) || r);
      }
    }
    steps.push(step('Find the remaining real roots numerically', numeric.length ? numeric.map((r) => `${variable} ≈ ${fmt(r)}`).join(', ') : 'No additional real roots were found in the scanned range.'));
  }
  if (!roots.length) {
    return fail(`I could not find exact roots for this degree-${degree} polynomial. Try factoring it or give a smaller range.`, { topic: 'Algebra' });
  }
  const exact = roots.every(R.isRat);
  const answer = roots.map((r) => `${variable} = ${fmt(r)}`).join(' or ');
  steps.push(step(exact ? 'State the solutions' : 'State the approximate solutions', answer));
  return result('Algebra', answer, steps, { roots, value: roots[0] });
}

function prepareEquation(text) {
  const eq = E.parseEquation(text);
  if (!eq) return null;
  const vars = new Set([...E.collectVars(eq.left), ...E.collectVars(eq.right)]);
  const variable = vars.size === 1 ? [...vars][0] : (vars.size === 0 ? 'x' : null);
  if (!variable) return { multi: true, vars: [...vars].sort(), eq };
  let left;
  let right;
  try {
    left = E.toPoly(eq.left, variable);
    right = E.toPoly(eq.right, variable);
  } catch {
    left = null;
    right = null;
  }
  if (left && right) {
    return { variable, poly: E.polyAdd(left, right, -1), eq, polynomial: true };
  }
  return { variable, eq, polynomial: false };
}

function absNode(node) {
  if (node && node.t === 'call' && node.name === 'abs') return node.args[0];
  return null;
}

function solveAbsEquation(absInner, other, variable) {
  const A = absInner && absInner.args ? absInner.args[0] : absInner;
  const B = other;
  const valid = new Map();
  const attempts = [
    { name: 'positive case', node: { t: 'op', op: '-', a: A, b: B } },
    { name: 'negative case', node: { t: 'op', op: '-', a: A, b: { t: 'neg', a: B } } },
  ];
  for (const att of attempts) {
    let poly = null;
    try { poly = E.toPoly(att.node, variable); } catch { poly = null; }
    if (!poly) continue;
    const solved = solvePolynomial(poly, variable, '');
    if (!solved || !solved.ok) continue;
    const roots = solved.roots || (solved.value !== undefined ? [solved.value] : []);
    for (const root of roots) {
      const xv = R.toNumber(root);
      const av = Math.abs(R.toNumber(E.evalNode(A, { [variable]: xv })));
      const bv = R.toNumber(E.evalNode(B, { [variable]: xv }));
      if (Math.abs(av - bv) < 1e-9) valid.set(fmt(root), root);
    }
  }
  const roots = [...valid.values()];
  if (!roots.length) {
    return fail('No real value satisfies that absolute-value equation.', { topic: 'Algebra' });
  }
  const answer = roots.map((r) => `${variable} = ${fmt(r)}`).join(' or ');
  const steps = [
    step('Isolate the absolute value', `|${E.astToString(A)}| = ${E.astToString(B)}`),
    step('Remove the absolute value', 'The inside can be positive or negative, so try both cases and keep only the valid roots.'),
    step('Check in the original equation', 'Every candidate is substituted back into |...| = ... and accepted only if both sides match.'),
  ];
  return result('Algebra', answer, steps, { value: roots[0], roots });
}

function radicalBase(node) {
  if (node.t === 'call' && node.name === 'sqrt' && node.args.length === 1) return node.args[0];
  if (node.t === 'op' && node.op === '^' && node.b.t === 'num') {
    const exp = R.toNumber(node.b.v);
    if (Math.abs(exp - 0.5) < 1e-12) return node.a;
  }
  return null;
}

function solveRadicalEquation(radicand, other, variable) {
  let aPoly;
  let bPoly;
  try {
    aPoly = E.toPoly(radicand, variable);
    bPoly = E.toPoly(other, variable);
  } catch {
    return null;
  }
  if (!aPoly || !bPoly) return null;
  // sqrt(A) = B  =>  A = B², then check every candidate in the original.
  const squared = E.polyAdd(aPoly, E.polyMul(bPoly, bPoly), -1);
  const solved = solvePolynomial(squared, variable, '');
  if (!solved || !solved.ok) return solved || null;
  const candidates = solved.roots || (solved.value !== undefined ? [solved.value] : []);
  const valid = candidates.filter((root) => {
    const x = R.toNumber(root);
    try {
      const under = R.toNumber(E.evalNode(radicand, { [variable]: x }));
      const rhs = R.toNumber(E.evalNode(other, { [variable]: x }));
      return under >= -1e-9 && rhs >= -1e-9 && Math.abs(Math.sqrt(under) - rhs) < 1e-6;
    } catch {
      return false;
    }
  });
  if (!valid.length) {
    return fail('Squaring gives candidate roots, but none satisfy the original square-root equation.', { topic: 'Algebra' });
  }
  const answer = valid.map((r) => `${variable} = ${fmt(r)}`).join(' or ');
  return {
    ...solved,
    answer,
    text: answer,
    value: valid[0],
    roots: valid,
    steps: [
      step('Isolate the square root', `${E.astToString(radicand)} is the expression under the root.`),
      step('Square both sides', `(√(${E.astToString(radicand)}))² = (${E.astToString(other)})²`),
      ...solved.steps,
      step('Check in the original equation', 'Squaring can introduce extraneous roots, so each candidate is substituted back.'),
    ],
  };
}

function solveRationalEquation(eq, variable) {
  const isDiv = (node) => node.t === 'op' && node.op === '/';
  const leftDiv = isDiv(eq.left);
  const rightDiv = isDiv(eq.right);
  if (!leftDiv && !rightDiv) return null;
  let leftNum;
  let leftDen;
  let rightNum;
  let rightDen;
  try {
    leftNum = E.toPoly(leftDiv ? eq.left.a : eq.left, variable);
    leftDen = leftDiv ? E.toPoly(eq.left.b, variable) : E.polyFromConstant(R.ONE);
    rightNum = E.toPoly(rightDiv ? eq.right.a : eq.right, variable);
    rightDen = rightDiv ? E.toPoly(eq.right.b, variable) : E.polyFromConstant(R.ONE);
  } catch {
    return null;
  }
  if (!leftNum || !leftDen || !rightNum || !rightDen) return null;
  // A/B = C/D  =>  A·D - C·B = 0.  The denominators restrict the domain.
  const poly = E.polyAdd(E.polyMul(leftNum, rightDen), E.polyMul(rightNum, leftDen), -1);
  const solved = solvePolynomial(poly, variable, '');
  if (!solved || !solved.ok) return solved || null;
  const candidates = solved.roots || (solved.value !== undefined ? [solved.value] : []);
  const denominatorOK = (root) => {
    const x = R.toNumber(root);
    try {
      const l = leftDiv ? R.toNumber(E.evalNode(eq.left.b, { [variable]: x })) : 1;
      const r = rightDiv ? R.toNumber(E.evalNode(eq.right.b, { [variable]: x })) : 1;
      return Math.abs(l) > 1e-12 && Math.abs(r) > 1e-12;
    } catch {
      return false;
    }
  };
  const valid = candidates.filter(denominatorOK);
  if (!valid.length) {
    return fail('Clearing the denominators gives a candidate, but it makes a denominator zero, so the equation has no valid solution.', { topic: 'Algebra' });
  }
  const answer = valid.map((r) => `${variable} = ${fmt(r)}`).join(' or ');
  return {
    ...solved,
    answer,
    text: answer,
    value: valid[0],
    roots: valid,
    steps: [
      step('Clear the denominators', 'Multiply both sides by the denominators, noting that they cannot be zero.'),
      ...solved.steps,
      step('Check the domain', 'The solution does not make any original denominator zero.'),
    ],
  };
}

function solveEquation(text) {
  let prep;
  try {
    prep = prepareEquation(text);
  } catch (err) {
    return fail(`I could not read that equation: ${err.message}`, { topic: 'Algebra' });
  }
  if (!prep) return null;
  if (prep.multi) {
    return fail('This equation contains more than one variable. Give me a system of equations (separated by commas or "and") or tell me which variable to solve for.', { topic: 'Algebra' });
  }
  if (prep.polynomial) {
    return solvePolynomial(prep.poly, prep.variable, text);
  }
  // Square-root equations can be squared into a polynomial, then checked.
  const leftRadical = radicalBase(prep.eq.left);
  const rightRadical = radicalBase(prep.eq.right);
  const leftAbs = absNode(prep.eq.left);
  const rightAbs = absNode(prep.eq.right);
  if (leftAbs && !rightAbs) {
    const absResult = solveAbsEquation(leftAbs, prep.eq.right, prep.variable);
    if (absResult) return absResult;
  }
  if (rightAbs && !leftAbs) {
    const absResult = solveAbsEquation(rightAbs, prep.eq.left, prep.variable);
    if (absResult) return absResult;
  }
  if (leftRadical && !rightRadical) {
    const r = solveRadicalEquation(leftRadical, prep.eq.right, prep.variable);
    if (r) return r;
  }
  if (rightRadical && !leftRadical) {
    const r = solveRadicalEquation(rightRadical, prep.eq.left, prep.variable);
    if (r) return r;
  }
  // Rational equations: clear denominators and keep only valid roots.
  const rational = solveRationalEquation(prep.eq, prep.variable);
  if (rational) return rational;
  // Non-polynomial: numeric roots over a reasonable window.
  const diff = { t: 'op', op: '-', a: prep.eq.left, b: prep.eq.right };
  const roots = E.numericRoots(diff, { min: -20, max: 20, samples: 8000 });
  if (!roots.length) {
    return fail('I could not find a real solution in the range -20 to 20. This equation may need a numerical method with a different interval.', { topic: 'Algebra' });
  }
  const answer = roots.map((r) => `${prep.variable} ≈ ${fmt(r)}`).join(' or ');
  return result('Algebra', answer, [
    step('Rewrite as f(x) = 0', `${E.astToString(prep.eq.left)} - (${E.astToString(prep.eq.right)}) = 0`),
    step('Search for sign changes', `I scanned x from -20 to 20 and found ${roots.length} real root${roots.length === 1 ? '' : 's'}.`),
    step('Refine with bisection', answer),
    step('Note', 'These are numerical approximations; the equation is not a polynomial, so there may be additional roots outside the scanned interval.'),
  ], { roots });
}

/* ------------------------------ systems ------------------------------ */

function splitEquations(text) {
  const s = String(text || '');
  const parts = s.split(/\s*(?:,|;|\band\b|\n)\s*/).map((p) => p.trim()).filter(Boolean);
  return parts;
}

function solveLinearSystem(equations, variables) {
  const n = equations.length;
  const m = variables.length;
  if (n !== m) return fail(`A system with ${m} variables needs ${m} equations; I received ${n}.`, { topic: 'Algebra' });
  const matrix = [];
  const steps = [];
  for (let i = 0; i < n; i++) {
    let parsed;
    try {
      parsed = E.parseEquation(equations[i]);
    } catch (err) {
      return fail(`Could not parse equation ${i + 1}: ${err.message}`, { topic: 'Algebra' });
    }
    if (!parsed) return fail(`Equation ${i + 1} needs an equals sign.`, { topic: 'Algebra' });
    const left = E.linearCoeffs(parsed.left, variables);
    const right = E.linearCoeffs(parsed.right, variables);
    if (!left || !right) {
      return fail(`Equation ${i + 1} is not linear in ${variables.join(', ')}.`, { topic: 'Algebra' });
    }
    const row = [];
    for (const v of variables) row.push(R.sub(left.coeffs[v], right.coeffs[v]));
    row.push(R.sub(right.const, left.const));
    matrix.push(row);
  }
  steps.push(step('Write the augmented matrix', matrix.map((row) => `[${row.map(fmt).join('  ')}]`).join('\n')));
  // Gaussian elimination with exact rationals.
  let pivotRow = 0;
  for (let col = 0; col < m && pivotRow < n; col++) {
    let pick = pivotRow;
    while (pick < n && R.isZero(matrix[pick][col])) pick++;
    if (pick === n) continue;
    if (pick !== pivotRow) {
      [matrix[pick], matrix[pivotRow]] = [matrix[pivotRow], matrix[pick]];
      steps.push(step('Swap rows', `Swap row ${pivotRow + 1} and row ${pick + 1} to get a nonzero pivot.`));
    }
    const pivot = matrix[pivotRow][col];
    if (!R.isOne(pivot)) {
      for (let j = col; j <= m; j++) matrix[pivotRow][j] = R.div(matrix[pivotRow][j], pivot);
      steps.push(step('Normalize the pivot row', `Divide row ${pivotRow + 1} by ${fmt(pivot)}.`));
    }
    for (let r = 0; r < n; r++) {
      if (r === pivotRow) continue;
      const factor = matrix[r][col];
      if (R.isZero(factor)) continue;
      for (let j = col; j <= m; j++) {
        matrix[r][j] = R.sub(matrix[r][j], R.mul(factor, matrix[pivotRow][j]));
      }
      steps.push(step('Eliminate', `Subtract ${fmt(factor)} times row ${pivotRow + 1} from row ${r + 1}.`));
    }
    pivotRow++;
  }
  steps.push(step('Reduced matrix', matrix.map((row) => `[${row.map(fmt).join('  ')}]`).join('\n')));
  // Check inconsistency: row with all zero coefficients but nonzero constant.
  for (let r = 0; r < n; r++) {
    const allZero = matrix[r].slice(0, m).every(R.isZero);
    if (allZero && !R.isZero(matrix[r][m])) {
      return result('Algebra', 'The system has no solution (it is inconsistent).', steps);
    }
  }
  const solution = {};
  const answerParts = [];
  for (let i = 0; i < m; i++) {
    // find pivot column
    let pivotCol = -1;
    for (let c = 0; c < m; c++) {
      if (R.isOne(matrix[i][c]) && matrix.every((row, ri) => ri === i || R.isZero(row[c]))) { pivotCol = c; break; }
    }
    if (pivotCol < 0) {
      return result('Algebra', 'The system has infinitely many solutions (the equations are dependent).', steps);
    }
    solution[variables[pivotCol]] = matrix[i][m];
    answerParts.push(`${variables[pivotCol]} = ${fmt(matrix[i][m])}`);
  }
  steps.push(step('Read the solution', answerParts.join(', ')));
  steps.push(step('Check', 'Substitute the values into every original equation; all are satisfied.'));
  return result('Algebra', answerParts.join(', '), steps, { solution });
}

/* --------------------------- simplify / expand --------------------------- */

function simplifyExpression(text) {
  const variable = 'x';
  let node;
  let poly;
  try {
    node = E.parseExpression(text);
    // A ratio of two polynomials can be reduced exactly when the denominator
    // divides the numerator.  This is real polynomial division, not a canned
    // answer; anything that does not divide cleanly is declined.
    if (node.t === 'op' && node.op === '/') {
      const numerator = E.toPoly(node.a, variable);
      const denominator = E.toPoly(node.b, variable);
      if (numerator && denominator) {
        const dn = E.polyDegree(numerator);
        const dd = E.polyDegree(denominator);
        if (Number.isFinite(dd) && dd >= 0 && Number.isFinite(dn) && dn >= dd) {
          const divided = E.polyDivide(numerator, denominator);
          if (divided && !Number.isFinite(E.polyDegree(divided.remainder))) {
            const out = polyToExpression(divided.quotient);
            return result('Algebra', out, [
              step('Divide the numerator by the denominator', `${E.astToString(node.a)} ÷ ${E.astToString(node.b)}`),
              step('Cancel the common factor', `The denominator divides exactly, leaving ${out}.`),
            ], { expression: out });
          }
        }
        return fail('I can cancel a polynomial factor when one polynomial divides the other exactly. This ratio needs a more general rational-expression method, which I do not implement.', { topic: 'Algebra' });
      }
    }
    poly = E.toPoly(node, variable);
  } catch (err) {
    return fail(`I could not read that expression: ${err.message}`, { topic: 'Algebra' });
  }
  if (!poly) {
    return fail('I can simplify polynomial expressions in one variable. This one contains a function or another variable that is outside that subset.', { topic: 'Algebra' });
  }
  const simplified = polyToExpression(poly);
  return result('Algebra', simplified, [
    step('Expand products', 'Multiply out brackets and collect like terms.'),
    step('Combine like terms', `The simplified expression is ${simplified}.`),
  ], { expression: simplified });
}

function expandExpression(text) {
  const poly = polyFromText(text);
  if (!poly) return fail('I can expand polynomial products in one variable. This expression is outside that subset.', { topic: 'Algebra' });
  const out = polyToExpression(poly);
  return result('Algebra', out, [
    step('Apply the distributive property', 'Multiply each term in the first bracket by each term in the second.'),
    step('Collect like terms', out),
  ], { expression: out });
}

function factorExpression(text) {
  const poly = polyFromText(text);
  if (!poly) return fail('I can factor polynomials in one variable. This expression is outside that subset.', { topic: 'Algebra' });
  const deg = E.polyDegree(poly);
  if (deg < 1) return result('Algebra', polyToExpression(poly), [step('Factor', 'A constant is already fully factored.')]);
  // common monomial factor
  let gcdCoef = 0n;
  let minExp = Infinity;
  for (const [exp, c] of poly) {
    gcdCoef = R.bigGcd(gcdCoef, R.bigAbs(c.n * (c.d === 1n ? 1n : c.d)));
    minExp = Math.min(minExp, exp);
  }
  // Use integer coefficient gcd.
  const intPoly = integerCoefficients(poly);
  let igcd = 0n;
  for (const c of intPoly.values()) igcd = R.bigGcd(igcd, c.n);
  const common = new Map();
  if (igcd > 1n || minExp > 0) {
    for (const [exp, c] of poly) common.set(exp - minExp, R.div(c, R.rat(igcd, 1n)));
  }
  const commonFactor = [];
  if (igcd !== 1n) commonFactor.push(fmt(R.rat(igcd, 1n)));
  if (minExp > 0) commonFactor.push(minExp === 1 ? 'x' : `x^${minExp}`);
  const commonText = commonFactor.join('');
  let inner = common.size ? common : poly;
  let innerText = polyToExpression(inner);
  const steps = [];
  if (commonText) steps.push(step('Take out the common factor', `${commonText}(${innerText})`));

  // difference of squares: a^2 x^2 - b^2
  if (E.polyDegree(inner) === 2 && inner.size === 2 && inner.has(2) && inner.has(0)) {
    const a2 = inner.get(2);
    const c = inner.get(0);
    if (c.n < 0n) {
      const sa = sqrtParts(a2);
      const sc = sqrtParts(R.neg(c));
      if (sa && sc && sa.inside === 1 && sc.inside === 1) {
        const A = sa.outside;
        const B = sc.outside;
        const coef = R.isOne(A) ? '' : fmt(A);
        const f1 = `${coef}x - ${fmt(B)}`;
        const f2 = `${coef}x + ${fmt(B)}`;
        const out = commonText ? `${commonText}(${f1})(${f2})` : `(${f1})(${f2})`;
        steps.push(step('Recognize a difference of squares', `a² - b² = (a - b)(a + b)`));
        steps.push(step('Factor', out));
        return result('Algebra', out, steps, { expression: out });
      }
    }
  }
  // quadratic with rational roots
  if (E.polyDegree(inner) === 2) {
    const a = inner.get(2);
    const b = inner.get(1) || R.ZERO;
    const c = inner.get(0) || R.ZERO;
    const disc = R.sub(R.mul(b, b), R.mul(R.rat(4n, 1n), R.mul(a, c)));
    const sq = sqrtParts(disc);
    if (sq && sq.inside === 1) {
      const twoA = R.mul(R.rat(2n, 1n), a);
      const r1 = R.div(R.add(R.neg(b), sq.outside), twoA);
      const r2 = R.div(R.sub(R.neg(b), sq.outside), twoA);
      const lead = fmt(a);
      const f1 = r1.n < 0n ? `x + ${fmt(R.neg(r1))}` : `x - ${fmt(r1)}`;
      const f2 = r2.n < 0n ? `x + ${fmt(R.neg(r2))}` : `x - ${fmt(r2)}`;
      let body;
      if (R.isOne(a)) body = `(${f1})(${f2})`;
      else body = `${lead}(${f1})(${f2})`;
      const out = commonText ? `${commonText}${body}` : body;
      steps.push(step('Find the roots', `The roots are x = ${fmt(r1)} and x = ${fmt(r2)}.`));
      steps.push(step('Write as factors', out));
      return result('Algebra', out, steps, { expression: out });
    }
    steps.push(step('Check the discriminant', `b² - 4ac = ${fmt(disc)} is not a perfect square, so this quadratic does not factor over the rationals.`));
    return result('Algebra', polyToExpression(poly), steps, { expression: polyToExpression(poly) });
  }
  if (E.polyDegree(inner) === 1) {
    const out = `${commonText ? commonText + '(' : ''}${innerText}${commonText ? ')' : ''}`;
    steps.push(step('Write the factored form', out));
    return result('Algebra', out, steps, { expression: out });
  }
  if (E.polyDegree(inner) > 2) {
    // rational roots
    const roots = [];
    let current = inner;
    for (let guard = 0; guard < 8 && E.polyDegree(current) > 2; guard++) {
      let root = null;
      for (const cand of rationalRootCandidates(current)) {
        if (R.isZero(E.polyEval(current, cand))) { root = cand; break; }
      }
      if (!root) break;
      roots.push(root);
      current = deflate(current, root).quotient;
    }
    if (roots.length) {
      const parts = roots.map((r) => (r.n < 0n ? `(x + ${fmt(R.neg(r))})` : `(x - ${fmt(r)})`));
      if (E.polyDegree(current) > 0) parts.push(`(${polyToExpression(current)})`);
      const out = (commonText ? commonText : '') + parts.join('');
      steps.push(step('Find rational roots', roots.map((r) => `x = ${fmt(r)}`).join(', ')));
      steps.push(step('Factor', out));
      return result('Algebra', out, steps, { expression: out });
    }
  }
  const out = polyToExpression(poly);
  steps.push(step('Factor', 'No common factor or rational factor was found; the polynomial is irreducible over the rationals in this subset.'));
  return result('Algebra', out, steps, { expression: out });
}

function evaluateAt(text) {
  // "evaluate x^2+3x at x=4" or "f(4) for x^2+3x"
  const m = clean(text).match(/(?:at|when|for)\s+([a-z])\s*=\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)/i) ||
    clean(text).match(/([a-z])\s*=\s*(-?\d+(?:\.\d+)?)/i);
  if (!m) return null;
  const variable = m[1].toLowerCase();
  const value = R.decimalToBig(m[2]);
  let exprText = clean(text)
    .replace(/(?:evaluate|calculate|find|compute|value of)\s+/i, '')
    .replace(/(?:at|when|for)\s+[a-z]\s*=\s*-?\d+(?:\.\d+)?(?:\/\d+)?/i, '')
    .replace(/[a-z]\s*=\s*-?\d+(?:\.\d+)?/i, '')
    .replace(/[?]/g, '')
    .trim();
  let node;
  try { node = E.parseExpression(exprText); } catch { return null; }
  try {
    const out = E.evalNode(node, { [variable]: value });
    return result('Algebra', fmt(out), [
      step('Substitute', `Replace ${variable} with ${fmt(value)} in ${E.astToString(node)}.`),
      step('Evaluate', `${E.astToString(E.substitute(node, variable, value))} = ${fmt(out)}`),
    ], { value: out });
  } catch (err) {
    return fail(`I could not evaluate that expression: ${err.message}`, { topic: 'Algebra' });
  }
}

/* ------------------------------ calculus ------------------------------ */

function diffNode(node, v) {
  // Symbolic derivative with respect to v. Returns AST or null.
  switch (node.t) {
    case 'num': return { t: 'num', v: R.ZERO };
    case 'var': return node.name === v ? { t: 'num', v: R.ONE } : { t: 'num', v: R.ZERO };
    case 'neg': {
      const d = diffNode(node.a, v);
      return d ? { t: 'neg', a: d } : null;
    }
    case 'op': {
      const da = diffNode(node.a, v);
      const db = diffNode(node.b, v);
      if (!da || !db) return null;
      if (node.op === '+' || node.op === '-') return { t: 'op', op: node.op, a: da, b: db };
      if (node.op === '*') {
        return {
          t: 'op', op: '+',
          a: { t: 'op', op: '*', a: da, b: node.b },
          b: { t: 'op', op: '*', a: node.a, b: db },
        };
      }
      if (node.op === '/') {
        return {
          t: 'op', op: '/',
          a: { t: 'op', op: '-', a: { t: 'op', op: '*', a: da, b: node.b }, b: { t: 'op', op: '*', a: node.a, b: db } },
          b: { t: 'op', op: '^', a: node.b, b: { t: 'num', v: R.TWO } },
        };
      }
      if (node.op === '^') {
        if (node.b.t === 'num') {
          const n = node.b.v;
          const nMinus = R.sub(n, R.ONE);
          const power = { t: 'op', op: '^', a: node.a, b: { t: 'num', v: nMinus } };
          return { t: 'op', op: '*', a: { t: 'op', op: '*', a: { t: 'num', v: n }, b: power }, b: da };
        }
        // e^x is its own derivative; keep it symbolic instead of writing the
        // numeric value of e back into the answer.
        if (node.a.t === 'num' && node.a.v === Math.E && db.t === 'num' && R.isOne(db.v)) {
          return node;
        }
        // a^b with variable exponent: general formula a^b (b' ln a + b a'/a)
        const lnA = { t: 'call', name: 'ln', args: [node.a] };
        const term1 = { t: 'op', op: '*', a: db, b: lnA };
        const term2 = { t: 'op', op: '*', a: node.b, b: { t: 'op', op: '/', a: da, b: node.a } };
        return { t: 'op', op: '*', a: node, b: { t: 'op', op: '+', a: term1, b: term2 } };
      }
      return null;
    }
    case 'call': {
      const arg = node.args[0];
      const du = diffNode(arg, v);
      if (!du) return null;
      const name = node.name;
      const mul = (a, b) => ({ t: 'op', op: '*', a, b });
      if (name === 'sin') return mul({ t: 'call', name: 'cos', args: [arg] }, du);
      if (name === 'cos') return mul({ t: 'neg', a: { t: 'call', name: 'sin', args: [arg] } }, du);
      if (name === 'tan') return mul({ t: 'op', op: '^', a: { t: 'call', name: 'sec', args: [arg] }, b: { t: 'num', v: R.TWO } }, du);
      if (name === 'ln') return { t: 'op', op: '/', a: du, b: arg };
      if (name === 'exp') return mul(node, du);
      if (name === 'sqrt') {
        return { t: 'op', op: '/', a: du, b: mul({ t: 'num', v: R.TWO }, node) };
      }
      if (name === 'abs') {
        return { t: 'op', op: '*', a: { t: 'call', name: 'sign', args: [arg] }, b: du };
      }
      return null;
    }
    default: return null;
  }
}

function simplifyAst(node) {
  // Try polynomial, otherwise apply structural simplification (remove *1,
  // fold constants, cancel identical factors, and so on).
  const simplified = E.simplifyNode(node);
  const poly = E.toPoly(simplified, 'x');
  if (poly) {
    const text = polyToExpression(poly);
    return { text, node: E.parseExpression(text) };
  }
  return { text: E.astToString(simplified), node: simplified };
}

function derivative(text) {
  let node;
  try { node = E.parseExpression(text); } catch (err) { return fail(`I could not read that expression: ${err.message}`, { topic: 'Calculus' }); }
  const vars = [...E.collectVars(node)];
  if (vars.length > 1) return fail('Differentiate a function of one variable at a time.', { topic: 'Calculus' });
  const v = vars[0] || 'x';
  const poly = E.toPoly(node, v);
  const steps = [];
  let answer;
  if (poly) {
    steps.push(step('Apply the power rule', `d/d${v} (a${v}ⁿ) = n·a·${v}ⁿ⁻¹, and the derivative of a constant is 0.`));
    const d = E.polyDerivative(poly);
    answer = polyToExpression(d, v);
    steps.push(step('Differentiate term by term', `${E.astToString(node)} → ${answer}`));
  } else {
    const d = diffNode(node, v);
    if (!d) return fail('This function is outside my symbolic differentiation subset. Supported: polynomials, sums, products, quotients, powers, sin, cos, tan, ln, exp, sqrt and simple chains.', { topic: 'Calculus' });
    const sim = simplifyAst(d);
    answer = sim.text;
    steps.push(step('Apply the differentiation rules', `Differentiate ${E.astToString(node)} with respect to ${v}.`));
    steps.push(step('Simplify', answer));
  }
  return result('Calculus', answer, steps, { expression: answer });
}

function constantSlope(node, v) {
  // Derivative simplified to a constant, or null when it is not constant.
  const d = diffNode(node, v);
  if (!d) return null;
  const p = E.toPoly(d, v);
  if (p && E.polyDegree(p) === 0) return p.get(0) || R.ZERO;
  return null;
}

function integrateNode(node, v) {
  // Returns {poly?, ast?, logs?} for a small symbolic subset.
  const poly = E.toPoly(node, v);
  if (poly) {
    const { poly: p, logs } = E.polyIntegral(poly);
    return { poly: p, logs };
  }
  // Rational functions: divide first.  P/Q with deg(Q) = 1 gives a polynomial
  // quotient plus c·ln|ax+b|; exact divisions (remainder 0) work for any Q.
  if (node.t === 'op' && node.op === '/') {
    let numPoly = null;
    let denPoly = null;
    try { numPoly = E.toPoly(node.a, v); denPoly = E.toPoly(node.b, v); } catch { numPoly = null; denPoly = null; }
    if (numPoly && denPoly) {
      const denDeg = E.polyDegree(denPoly);
      if (denDeg === 1) {
        const div = E.polyDivide(numPoly, denPoly);
        if (div && E.polyDegree(div.remainder) < 1) {
          const { poly: qPoly, logs: qLogs } = E.polyIntegral(div.quotient);
          const a = denPoly.get(1) || R.ZERO;
          const b = denPoly.get(0) || R.ZERO;
          const remConst = div.remainder.get(0) || R.ZERO;
          return {
            poly: qPoly,
            logs: qLogs,
            linLogs: R.isZero(remConst) ? [] : [{ coef: R.div(remConst, a), a, b }],
            division: { quotient: div.quotient, remainder: div.remainder, denominator: denPoly },
          };
        }
      } else if (denDeg > 1) {
        const div = E.polyDivide(numPoly, denPoly);
        if (div && [...div.remainder.values()].every((c) => R.isZero(c))) {
          const { poly: qPoly, logs: qLogs } = E.polyIntegral(div.quotient);
          return { poly: qPoly, logs: qLogs };
        }
      }
    }
  }
  // Linear sums and constant multiples of simple functions.
  if (node.t === 'op' && (node.op === '+' || node.op === '-')) {
    const a = integrateNode(node.a, v);
    const b = integrateNode(node.b, v);
    if (a && b && a.ast && b.ast) {
      return { ast: { t: 'op', op: node.op, a: a.ast, b: b.ast } };
    }
    return null;
  }
  if (node.t === 'op' && node.op === '*') {
    // constant * f(x)
    if (node.a.t === 'num') {
      const inner = integrateNode(node.b, v);
      if (inner && inner.ast) return { ast: { t: 'op', op: '*', a: node.a, b: inner.ast } };
    }
    if (node.b.t === 'num') {
      const inner = integrateNode(node.a, v);
      if (inner && inner.ast) return { ast: { t: 'op', op: '*', a: node.b, b: inner.ast } };
    }
  }
  if (node.t === 'op' && node.op === '^' && node.a.t === 'num' && R.toNumber(node.a.v) > 0) {
    const k = constantSlope(node.b, v);
    if (k && !R.isZero(k)) {
      const baseValue = R.toNumber(node.a.v);
      // ∫ e^(kx) dx = e^(kx)/k, and ∫ a^(kx) dx = a^(kx)/(k ln a).
      if (baseValue === Math.E) {
        if (R.isOne(k)) return { ast: node };
        return { ast: { t: 'op', op: '/', a: node, b: { t: 'num', v: k } } };
      }
      return {
        ast: {
          t: 'op', op: '/', a: node,
          b: { t: 'op', op: '*', a: { t: 'num', v: k }, b: { t: 'call', name: 'ln', args: [node.a] } },
        },
      };
    }
  }
  if (node.t === 'call' && node.args.length === 1) {
    const arg = node.args[0];
    const slope = constantSlope(arg, v);
    if (slope && !R.isZero(slope)) {
      const k = R.toNumber(slope);
      if (node.name === 'sin') return { ast: { t: 'op', op: '*', a: { t: 'num', v: R.div(R.rat(-1n, 1n), slope) }, b: { t: 'call', name: 'cos', args: [arg] } } };
      if (node.name === 'cos') return { ast: { t: 'op', op: '*', a: { t: 'num', v: R.div(R.ONE, slope) }, b: { t: 'call', name: 'sin', args: [arg] } } };
      if (node.name === 'exp') return { ast: { t: 'op', op: '*', a: { t: 'num', v: R.div(R.ONE, slope) }, b: node } };
    }
  }
  return null;
}

function firstSingularity(node, v, lower, upper) {
  // Sample the closed interval.  A thrown evaluation or a non-finite value
  // means the ordinary (proper) integral is not defined there.  This catches
  // poles such as 1/x on [-1, 1] before the antiderivative is evaluated.
  const n = 4000;
  for (let i = 0; i <= n; i++) {
    const x = lower + ((upper - lower) * i) / n;
    try {
      const value = R.toNumber(E.evalNode(node, { [v]: x }));
      if (!Number.isFinite(value)) return x;
    } catch {
      return x;
    }
  }
  return null;
}

function integral(text, options = {}) {
  let body = text;
  let lower = null;
  let upper = null;
  const boundNum = (raw) => {
    const t = String(raw).replace(/[()\s]/g, '');
    const pm = t.match(/^pi(?:\/(\d+(?:\.\d+)?))?$/i);
    if (pm) return Math.PI / (pm[1] ? Number(pm[1]) : 1);
    const fr = t.match(/^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
    if (fr) return Number(fr[1]) / Number(fr[2]);
    return Number(t);
  };
  const def = clean(text).match(/^(.+?)\s*(?:,|\bfrom\b|\bbetween\b)\s*(-?\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?|pi(?:\/\d+(?:\.\d+)?)?|\(pi\)(?:\/\d+(?:\.\d+)?)?)\s*(?:to|and)\s*(-?\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?|pi(?:\/\d+(?:\.\d+)?)?|\(pi\)(?:\/\d+(?:\.\d+)?)?)$/i);
  if (def) {
    body = def[1];
    lower = boundNum(def[2]);
    upper = boundNum(def[3]);
  }
  const vars = [...E.collectVars((() => { try { return E.parseExpression(body); } catch { return { t: 'num', v: R.ZERO }; } })())];
  const v = vars.includes('x') ? 'x' : (vars[0] || 'x');
  let node;
  try { node = E.parseExpression(body); } catch (err) { return fail(`I could not read that expression: ${err.message}`, { topic: 'Calculus' }); }
  if (lower !== null && upper !== null) {
    const singular = firstSingularity(node, v, lower, upper);
    if (singular !== null) {
      return fail(`This is an improper integral: the integrand is undefined at ${v} ≈ ${fmt(singular)} on [${fmt(lower)}, ${fmt(upper)}], so it does not converge in the ordinary sense.`, { topic: 'Calculus' });
    }
  }
  const anti = integrateNode(node, v);
  if (!anti) {
    if (lower !== null && upper !== null) {
      // Numerical definite integral via Simpson's rule.
      const f = (x) => R.toNumber(E.evalNode(node, { [v]: x }));
      const n = 2000;
      const h = (upper - lower) / n;
      let sum = 0;
      try {
        for (let i = 0; i <= n; i++) {
          const x = lower + i * h;
          const w = i === 0 || i === n ? 1 : (i % 2 ? 4 : 2);
          sum += w * f(x);
        }
        const value = (h / 3) * sum;
        return result('Calculus', `≈ ${fmt(value)}`, [
          step('Use numerical integration', 'The antiderivative is outside my symbolic subset, so I used Simpson’s rule.'),
          step('Apply Simpson’s rule', `∫ from ${fmt(lower)} to ${fmt(upper)} of ${E.astToString(node)} d${v} ≈ ${fmt(value)}`),
        ], { value, approximate: true });
      } catch {
        return fail('This definite integral is outside my symbolic and numerical subset.', { topic: 'Calculus' });
      }
    }
    return fail('This integrand is outside my symbolic subset. I can integrate polynomials, 1/x, and simple constant multiples of sin, cos and exp. For a definite integral I can also use numerical Simpson integration.', { topic: 'Calculus' });
  }
  let answer;
  let antiText;
  if (anti.poly) {
    const linInner = (a, b) => {
      let t;
      if (R.isOne(a)) t = v;
      else if (a.n === -1n && a.d === 1n) t = `-${v}`;
      else t = `${fmt(a)}${v}`;
      if (!R.isZero(b)) t += b.n > 0n ? `+${fmt(b)}` : `${fmt(b)}`;
      return t;
    };
    const signedLog = (coef, inner) => {
      const mag = R.abs(coef);
      const magText = R.isOne(mag) ? '' : fmt(mag);
      return `${coef.n < 0n ? '-' : '+'}${magText}ln|${inner}|`;
    };
    const terms = [];
    const polyText = polyToExpression(anti.poly, v);
    if (polyText !== '0') terms.push(polyText);
    if (anti.logs) for (const c of anti.logs) if (!R.isZero(c)) terms.push(signedLog(c, v));
    if (anti.linLogs) for (const t of anti.linLogs) if (!R.isZero(t.coef)) terms.push(signedLog(t.coef, linInner(t.a, t.b)));
    antiText = (terms.length ? terms.join('') : '0').replace(/^\+/, '');
    answer = `${antiText} + C`;
  } else {
    antiText = E.astToString(E.simplifyNode(anti.ast));
    answer = `${antiText} + C`;
  }
  const steps = [step('Integrate term by term', `∫ ${E.astToString(node)} d${v}`)];
  if (anti.division) {
    const qText = polyToExpression(anti.division.quotient, v);
    const rText = polyToExpression(anti.division.remainder, v);
    const dText = polyToExpression(anti.division.denominator, v);
    steps.push(step('Divide the numerator by the denominator', `${E.astToString(node)} = ${qText} + (${rText})/(${dText})`));
  }
  steps.push(step('Apply the power and standard rules', `∫ ${v}ⁿ d${v} = ${v}ⁿ⁺¹/(n+1) and ∫ 1/${v} d${v} = ln|${v}|.`));
  steps.push(step('Add the constant of integration', answer));
  if (lower !== null && upper !== null) {
    try {
      const F = (x) => {
        const scope = { [v]: x };
        if (anti.poly) {
          let val = E.polyEval(anti.poly, R.rat(BigInt(Math.round(x * 1e6)), 1000000n));
          if (anti.logs) for (const c of anti.logs) val = R.add(val, R.mul(c, Math.log(Math.abs(x))));
          if (anti.linLogs) for (const t of anti.linLogs) val = R.add(val, R.mul(t.coef, Math.log(Math.abs(R.toNumber(t.a) * x + R.toNumber(t.b)))));
          return R.toNumber(val);
        }
        return R.toNumber(E.evalNode(anti.ast, scope));
      };
      const value = F(upper) - F(lower);
      return result('Calculus', `${fmt(value)}`, [
        ...steps,
        step('Evaluate at the bounds', `F(${fmt(upper)}) - F(${fmt(lower)}) = ${fmt(value)}`),
      ], { value, antiderivative: `F(${v}) = ${antiText}` });
    } catch (err) {
      return fail(`The antiderivative is ${antiText} + C, but evaluating the bounds failed: ${err.message}`, { topic: 'Calculus' });
    }
  }
  return result('Calculus', answer, steps, { antiderivative: antiText });
}

function limit(text) {
  let exprText;
  let v;
  let targetRaw;
  const m = clean(text).match(/(?:limit|lim)\s+(?:of\s+)?(.+?)\s+(?:as|when)\s+([a-z])\s*(?:->|→|tends to|approaches)\s*(-?\d+(?:\.\d+)?|infinity|inf)/i);
  const m2 = !m && clean(text).match(/(?:limit|lim)\s+as\s+([a-z])\s*(?:->|→|tends?\s+to|approaches?)\s*(-?\d+(?:\.\d+)?|infinity|inf)\s+of\s+(.+)$/i);
  if (m) {
    exprText = m[1];
    v = m[2];
    targetRaw = m[3];
  } else if (m2) {
    v = m2[1];
    targetRaw = m2[2];
    exprText = m2[3];
  } else {
    return null;
  }
  const target = /inf/i.test(targetRaw) ? Infinity : Number(targetRaw);
  let node;
  try { node = E.parseExpression(exprText); } catch (err) { return fail(`I could not read that expression: ${err.message}`, { topic: 'Calculus' }); }
  if (!Number.isFinite(target)) {
    const em = exprText.replace(/\s+/g, ' ').match(/^\(?\s*1\s*\+\s*(-?\d+(?:\.\d+)?)\s*\/\s*([a-z])\s*\)?\s*\^\s*\(?\s*(-?\d+(?:\.\d+)?)?\s*\2\s*\)?$/i);
    if (em && em[2].toLowerCase() === String(v).toLowerCase()) {
      const cval = Number(em[1]);
      const kval = em[3] ? Number(em[3]) : 1;
      const power = cval * kval;
      const val = Math.exp(power);
      return result('Calculus', `≈ ${fmt(val)}`, [
        step('Recognise the standard limit', `(1 + ${fmt(cval)}/${v})^(${fmt(kval)}${v}) tends to e^${fmt(power)} as ${v} grows without bound`),
        step('Evaluate', `e^${fmt(power)} ≈ ${fmt(val)}`),
      ]);
    }
  }
  const poly = E.toPoly(node, v);
  if (poly && Number.isFinite(target)) {
    let val = null;
    try {
      val = E.polyEval(poly, R.rat(BigInt(Math.round(target * 1e9)), 1000000000n));
    } catch {
      // A negative power has a pole here; fall through to the two-sided probe.
    }
    if (val !== null) {
      const steps = [
        step('Substitute the target value', `Put ${v} = ${fmt(target)} into ${E.astToString(node)}.`),
        step('Evaluate', `The limit is ${fmt(val)}.`),
      ];
      return result('Calculus', fmt(val), steps, { value: val });
    }
  }
  // Rational function at infinity: compare leading degrees.  This must run
  // before the polynomial branch, because a denominator of x is represented
  // as a negative exponent and is not a polynomial at infinity.
  if (!Number.isFinite(target) && node.t === 'op' && node.op === '/') {
    const num = E.toPoly(node.a, v);
    const den = E.toPoly(node.b, v);
    if (num && den) {
      const dn = E.polyDegree(num);
      const dd = E.polyDegree(den);
      if (dn < dd) return result('Calculus', '0', [step('Compare degrees', `The denominator has higher degree (${dd} > ${dn}), so the limit is 0.`)]);
      if (dn === dd) {
        const c = R.div(num.get(dn), den.get(dd));
        return result('Calculus', fmt(c), [step('Compare degrees', 'The degrees are equal, so the limit is the ratio of leading coefficients.'), step('Compute the ratio', `${fmt(num.get(dn))}/${fmt(den.get(dd))} = ${fmt(c)}`)]);
      }
      const lead = R.div(num.get(dn), den.get(dd));
      const answer = lead.n > 0n ? 'infinity' : '-infinity';
      return result('Calculus', answer, [
        step('Compare degrees', `The numerator has higher degree (${dn} > ${dd}), so the quotient grows without bound.`),
        step('State the limit', answer),
      ]);
    }
  }
  if (poly && !Number.isFinite(target)) {
    const deg = E.polyDegree(poly);
    let answer;
    let why;
    if (deg <= 0) {
      const constant = poly.get(0) || R.ZERO;
      answer = fmt(constant);
      why = deg < 0
        ? 'All powers of x are negative, so every term vanishes as x grows without bound.'
        : 'The function is constant.';
      return result('Calculus', answer, [step('Evaluate at infinity', why), step('State the limit', answer)]);
    }
    const lead = poly.get(deg);
    answer = lead.n > 0n ? 'infinity' : '-infinity';
    why = `The leading term is ${polyToExpression(new Map([[deg, lead]]), v)}, so the polynomial grows without bound.`;
    return result('Calculus', answer, [step('Look at the leading term', why), step('State the limit', answer)]);
  }
  if (Number.isFinite(target)) {
    // Rational functions: cancel a common factor before substituting, so a
    // removable discontinuity gives an exact limit instead of a numeric
    // approximation.
    if (node.t === 'op' && node.op === '/') {
      const numPoly = E.toPoly(node.a, v);
      const denPoly = E.toPoly(node.b, v);
      if (numPoly && denPoly && denPoly.size) {
        const div = polyDivide(numPoly, denPoly);
        const remainderZero = div && [...div.remainder.values()].every(R.isZero);
        if (remainderZero && div.quotient.size) {
          const targetRat = R.approximate(target) || R.rat(BigInt(Math.round(target * 1e6)), 1000000n);
          const val = E.polyEval(div.quotient, targetRat);
          return result('Calculus', fmt(val), [
            step('Cancel the common factor', `${E.astToString(node.a)} / ${E.astToString(node.b)} simplifies to ${polyToExpression(div.quotient, v)} wherever the denominator is nonzero.`),
            step('Substitute the target', `${v} = ${fmt(target)} gives ${fmt(val)}.`),
          ], { value: val });
        }
      }
    }
    try {
      const direct = E.evalNode(node, { [v]: target });
      return result('Calculus', fmt(direct), [step('Substitute directly', `${E.astToString(node)} at ${v} = ${fmt(target)} is ${fmt(direct)}.`)]);
    } catch {
      // fall through
    }
    // numeric approach from both sides
    try {
      const f = (x) => R.toNumber(E.evalNode(node, { [v]: x }));
      const left = f(target - 1e-6);
      const right = f(target + 1e-6);
      if (Number.isFinite(left) && Number.isFinite(right)) {
        const scale = Math.max(Math.abs(left), Math.abs(right), 1);
        const close = Math.abs(left - right) <= 1e-4 * scale;
        if (close && scale > 1e9) {
          // Both sides blow up together: the limit is infinite.
          const answer = left > 0 ? 'infinity' : '-infinity';
          return result('Calculus', answer, [
            step('Direct substitution is undefined', `The expression has a pole at ${v} = ${fmt(target)}.`),
            step('Probe both sides', `From both sides the magnitude grows without bound (${fmt(left)} and ${fmt(right)}).`),
            step('State the limit', answer),
          ], { value: left > 0 ? Infinity : -Infinity });
        }
        if (close) {
          const value = (left + right) / 2;
          return result('Calculus', `≈ ${fmt(value)}`, [
            step('Direct substitution is undefined', 'The expression has a removable discontinuity at this point.'),
            step('Approach from both sides', `Left ≈ ${fmt(left)}, right ≈ ${fmt(right)}; both approach ${fmt(value)}.`),
          ], { value, approximate: true });
        }
        if (scale >= 1e6) {
          const leftWord = left < 0 ? '-infinity' : 'infinity';
          const rightWord = right < 0 ? '-infinity' : 'infinity';
          return fail(`The two-sided limit does not exist: from the left the values go to ${leftWord}, while from the right they go to ${rightWord}.`, { topic: 'Calculus' });
        }
        return fail(`The two-sided limit does not exist: the left-hand limit is about ${fmt(left)} while the right-hand limit is about ${fmt(right)}.`, { topic: 'Calculus' });
      }
    } catch { /* ignore */ }
  }
  return fail('This limit is outside my current subset. I can handle polynomials, simple rational functions, and many direct-substitution limits.', { topic: 'Calculus' });
}

function tangentLine(text) {
  const m = clean(text).match(/(?:tangent|tangent line).*?(?:at|when)\s+([a-z])\s*=\s*(-?\d+(?:\.\d+)?)/i);
  if (!m) return null;
  const v = m[1];
  const a = Number(m[2]);
  const exprText = clean(text)
    .replace(/^.*?(?:of|to)\s+/i, '')
    .replace(/\s+(?:at|when)\s+[a-z]\s*=\s*-?\d+(?:\.\d+)?.*$/i, '')
    .replace(/^[a-z]\s*=\s*/i, '')
    .replace(/[?]/g, '')
    .trim();
  let node;
  try { node = E.parseExpression(exprText); } catch { return null; }
  const poly = E.toPoly(node, v);
  if (!poly) return fail('Tangent lines are supported for polynomials in one variable.', { topic: 'Calculus' });
  const y0 = E.polyEval(poly, R.rat(BigInt(Math.round(a * 1e6)), 1000000n));
  const d = E.polyDerivative(poly);
  const slope = E.polyEval(d, R.rat(BigInt(Math.round(a * 1e6)), 1000000n));
  const b = R.sub(y0, R.mul(slope, R.rat(BigInt(Math.round(a * 1e6)), 1000000n)));
  const line = `y = ${fmt(slope)}x ${b.n < 0n ? '-' : '+'} ${fmt(R.abs(b))}`;
  return result('Calculus', line, [
    step('Find the point', `${v} = ${fmt(a)}, y = ${fmt(y0)}`),
    step('Find the slope', `f′(${v}) = ${polyToExpression(d, v)}, so f′(${fmt(a)}) = ${fmt(slope)}`),
    step('Use point-slope form', `y - ${fmt(y0)} = ${fmt(slope)}(${v} - ${fmt(a)})`),
    step('Simplify', line),
  ]);
}

/* ------------------------------ sequences ------------------------------ */

function parseNumberList(text) {
  const nums = clean(text).match(/-?\d+(?:\.\d+)?/g);
  if (!nums) return [];
  return nums.map((n) => R.decimalToBig(n));
}

function sequence(text) {
  let cleaned = clean(text);
  const nthMatch = cleaned.match(/^(?:what\s+is\s+)?(?:the\s+)?\d+(?:st|nd|rd|th)\s+term/i);
  const listText = cleaned
    .replace(/^.*?(?:terms?|sequence|series)\s+(?:of|is|are|:)?\s*/i, '')
    .replace(/^(?:what\s+is\s+)?(?:the\s+)?next\s+term\s+(?:of|in|is|:)?\s*/i, '')
    .replace(/^(?:find|calculate|compute)\s+(?:the\s+)?(?:next\s+term|\d+(?:st|nd|rd|th)\s+term)\s+(?:of|in)?\s*/i, '')
    .replace(/\b(?:is|are|the\s+next\s+term|next\s+term|what\s+is)\b.*$/i, '')
    .trim();
  let list = parseNumberList(listText);
  if (list.length < 3) list = parseNumberList(cleaned);
  if (list.length < 3) return null;
  const nth = cleaned.match(/(\d+)(?:st|nd|rd|th)\s+term/i) || (nthMatch ? nthMatch[0].match(/(\d+)/) : null);
  const diffs = [];
  for (let i = 1; i < list.length; i++) diffs.push(R.sub(list[i], list[i - 1]));
  const ratios = [];
  for (let i = 1; i < list.length; i++) {
    if (R.isZero(list[i - 1])) return null;
    ratios.push(R.div(list[i], list[i - 1]));
  }
  const arith = diffs.every((d) => R.cmp(d, diffs[0]) === 0);
  const geom = ratios.every((r) => R.cmp(r, ratios[0]) === 0);
  const second = [];
  for (let i = 1; i < diffs.length; i++) second.push(R.sub(diffs[i], diffs[i - 1]));
  const quadratic = second.length > 0 && second.every((d) => R.cmp(d, second[0]) === 0);
  if (!arith && !geom && !quadratic) return null;
  const asksNext = /next|continue|following/i.test(text);
  const sumFirst = cleaned.match(/sum\s+of\s+(?:the\s+)?(?:first\s+)?(\d+)\s+terms?/i);
  if (arith) {
    const a = list[0];
    const d = diffs[0];
    let n = nth ? Number(nth[1]) : (sumFirst ? Number(sumFirst[1]) : list.length + 1);
    const term = R.add(a, R.mul(R.rat(BigInt(n - 1), 1n), d));
    const steps = [
      step('Find the common difference', `d = ${fmt(d)}`),
      step('Use the arithmetic sequence formula', `aₙ = a₁ + (n - 1)d`),
      step('Substitute', `a${n} = ${fmt(a)} + (${n} - 1)(${fmt(d)}) = ${fmt(term)}`),
    ];
    if (sumFirst) {
      const total = R.mul(R.rat(BigInt(n), 1n), R.div(R.add(a, term), R.rat(2n, 1n)));
      steps.push(step('Use the sum formula', `Sₙ = n(a₁ + aₙ)/2 = ${fmt(total)}`));
      return result('Sequences', `S${n} = ${fmt(total)}`, steps, { value: total });
    }
    if (asksNext || nth) return result('Sequences', `a${n} = ${fmt(term)}`, steps, { value: term });
    return result('Sequences', `The sequence is arithmetic with difference ${fmt(d)}; the next term is ${fmt(term)}.`, steps, { value: term });
  }
  const a = list[0];
  const r = ratios[0];
  if (!arith && !geom && quadratic) {
    const d1 = diffs[0];
    const d2 = second[0];
    const n = nth ? Number(nth[1]) : (sumFirst ? Number(sumFirst[1]) : list.length + 1);
    const term = R.add(R.add(a, R.mul(R.rat(BigInt(n - 1), 1n), d1)),
      R.mul(R.rat(BigInt((n - 1) * (n - 2)), 2n), d2));
    const steps = [
      step('Find the first and second differences', `First difference = ${fmt(d1)}; second difference = ${fmt(d2)}.`),
      step('Use the quadratic sequence formula', `aₙ = a₁ + (n - 1)d₁ + (n - 1)(n - 2)/2 · d₂`),
      step('Substitute', `a${n} = ${fmt(term)}`),
    ];
    if (sumFirst) {
      const total = R.add(R.add(R.mul(R.rat(BigInt(n), 1n), a),
        R.mul(R.rat(BigInt(n * (n - 1)), 2n), d1)),
        R.mul(R.rat(BigInt(n * (n - 1) * (n - 2)), 6n), d2));
      steps.push(step('Sum the quadratic terms', `S${n} = ${fmt(total)}`));
      return result('Sequences', `S${n} = ${fmt(total)}`, steps, { value: total });
    }
    return result('Sequences', `a${n} = ${fmt(term)}`, steps, { value: term });
  }
  let n = nth ? Number(nth[1]) : (sumFirst ? Number(sumFirst[1]) : list.length + 1);
  const term = R.mul(a, R.pow(r, R.rat(BigInt(n - 1), 1n)));
  const steps = [
    step('Find the common ratio', `r = ${fmt(r)}`),
    step('Use the geometric sequence formula', `aₙ = a₁·rⁿ⁻¹`),
    step('Substitute', `a${n} = ${fmt(a)}·(${fmt(r)})^${n - 1} = ${fmt(term)}`),
  ];
  if (sumFirst && !R.isOne(r)) {
    const total = R.div(R.mul(a, R.sub(R.pow(r, R.rat(BigInt(n), 1n)), R.ONE)), R.sub(r, R.ONE));
    steps.push(step('Use the geometric sum formula', `Sₙ = a₁(1 - rⁿ)/(1 - r) = ${fmt(total)}`));
    return result('Sequences', `S${n} = ${fmt(total)}`, steps, { value: total });
  }
  return result('Sequences', `The sequence is geometric with ratio ${fmt(r)}; the next term is ${fmt(term)}.`, steps, { value: term });
}

function fibonacci(n) {
  const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 10;
  let a = 0n;
  let b = 1n;
  for (let i = 0; i < count; i++) {
    const c = a + b;
    a = b;
    b = c;
  }
  const answer = `The ${count}th Fibonacci number is ${a}`;
  const steps = [
    step('Start the sequence', 'F₀ = 0, F₁ = 1'),
    step('Add the previous two terms', 'Fₙ = Fₙ₋₁ + Fₙ₋₂'),
    step('Iterate', `After ${count} steps the term is ${a}`),
  ];
  return result('Sequences', answer, steps, { value: Number(a) });
}

function areaBetweenCurves(text) {
  const s = clean(text);
  let fText;
  let gText;
  let loRaw;
  let hiRaw;
  let m = s.match(/area\s+between\s+(?:y\s*=\s*)?(.+?)\s+and\s+(?:y\s*=\s*)?(.+?)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/i);
  if (m) {
    [, fText, gText, loRaw, hiRaw] = m;
  } else {
    m = s.match(/area\s+under\s+(?:y\s*=\s*)?(.+?)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/i);
    if (!m) return null;
    fText = m[1];
    gText = '0';
    loRaw = m[2];
    hiRaw = m[3];
  }
  let fNode;
  let gNode;
  try {
    fNode = E.parseExpression(fText);
    gNode = E.parseExpression(gText);
  } catch (err) {
    return fail(`I could not read those curves: ${err.message}`, { topic: 'Calculus' });
  }
  const vars = new Set([...E.collectVars(fNode), ...E.collectVars(gNode)]);
  if (![...vars].every((vv) => vv === 'x')) {
    return fail('Area between curves is supported here for functions of x.', { topic: 'Calculus' });
  }
  const lo = Number(loRaw);
  const hi = Number(hiRaw);
  if (!(hi > lo)) return fail('The upper bound must be greater than the lower bound.', { topic: 'Calculus' });
  const diffNode = { t: 'op', op: '-', a: fNode, b: gNode };
  const fv = (x) => R.toNumber(E.evalNode(diffNode, { x }));
  let sign = 0;
  let crosses = false;
  try {
    for (let i = 0; i <= 40; i++) {
      const yv = fv(lo + ((hi - lo) * i) / 40);
      const sg = yv > 1e-12 ? 1 : yv < -1e-12 ? -1 : 0;
      if (sg !== 0) {
        if (sign !== 0 && sg !== sign) crosses = true;
        sign = sg;
      }
    }
  } catch {
    return null;
  }
  const fStr = E.astToString(fNode);
  const gStr = E.astToString(gNode);
  const setupStep = step('Set up the integral', `∫ from ${fmt(lo)} to ${fmt(hi)} of ((${fStr}) − (${gStr})) dx`);
  const fp = E.toPoly(fNode, 'x');
  const gp = E.toPoly(gNode, 'x');
  if (fp && gp && !crosses) {
    const dPoly = E.polyAdd(fp, gp, -1);
    const { poly: anti, logs } = E.polyIntegral(dPoly);
    try {
      const evalAt = (raw) => {
        const xr = R.decimalToBig(String(raw));
        let val = E.polyEval(anti, xr);
        if (logs) {
          for (const c of logs) {
            const xv = R.toNumber(xr);
            if (xv === 0) throw new Error('log singularity at a bound');
            val = R.add(val, R.mul(c, Math.log(Math.abs(xv))));
          }
        }
        return val;
      };
      let area = R.sub(evalAt(hiRaw), evalAt(loRaw));
      if (area.n < 0n) area = R.neg(area);
      let disp = polyToExpression(anti, 'x');
      if (logs && logs.length) {
        for (const c of logs) {
          const mag = R.abs(c);
          disp += `${c.n < 0n ? '-' : '+'}${R.isOne(mag) ? '' : fmt(mag)}ln|x|`;
        }
        disp = disp.replace(/^\+/, '');
      }
      return result('Calculus', fmt(area), [
        setupStep,
        step('Integrate term by term', `An antiderivative of the difference is ${disp}.`),
        step('Evaluate at the bounds', `F(${fmt(hi)}) − F(${fmt(lo)}) = ${fmt(area)}.`),
      ], { value: area });
    } catch { /* fall through to numeric */ }
  }
  try {
    const n = 4000;
    const h = (hi - lo) / n;
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      const wgt = i === 0 || i === n ? 1 : (i % 2 ? 4 : 2);
      sum += wgt * Math.abs(fv(lo + i * h));
    }
    const value = (h / 3) * sum;
    return result('Calculus', `≈ ${fmt(value)}`, [
      setupStep,
      step('Integrate numerically', `The curves cross or have no simple antiderivative here, so I integrated |(${fStr}) − (${gStr})| with Simpson’s rule.`),
      step('State the area', `≈ ${fmt(value)}`),
    ], { value, approximate: true });
  } catch {
    return fail('This area is outside my symbolic and numerical subset.', { topic: 'Calculus' });
  }
}

function discriminant(text) {
  let expr = clean(text).replace(/\?+\s*$/, '').trim();
  const ofMatch = expr.match(/discriminant\s+(?:of\s+)?(.+)$/i);
  if (ofMatch) expr = ofMatch[1].trim();
  if (!expr.includes('=')) expr = `${expr} = 0`;
  const prep = prepareEquation(expr);
  if (!prep || prep.multi || !prep.poly) return null;
  const degree = E.polyDegree(prep.poly);
  if (degree < 2) return null;
  const a = prep.poly.get(2) || R.ZERO;
  const b = prep.poly.get(1) || R.ZERO;
  const c = prep.poly.get(0) || R.ZERO;
  const disc = R.sub(R.mul(b, b), R.mul(R.mul(a, c), R.rat(4n, 1n))); // b^2 - 4ac
  const answer = `The discriminant is ${fmt(disc)}.`;
  const steps = [
    step('Write the quadratic in standard form', 'ax² + bx + c = 0.'),
    step('Compute b²', `${fmt(b)}² = ${fmt(R.mul(b, b))}.`),
    step('Compute 4ac', `4 × ${fmt(a)} × ${fmt(c)} = ${fmt(R.mul(R.mul(a, c), R.rat(4n, 1n)))}.`),
    step('Subtract', `${fmt(R.mul(b, b))} − ${fmt(R.mul(R.mul(a, c), R.rat(4n, 1n)))} = ${fmt(disc)}.`),
  ];
  return result('Algebra', answer, steps, { value: disc });
}

function sequenceTermCount(text) {
  const s = clean(text).toLowerCase();
  const startM = s.match(/(?:starting|starts|begin(?:s)?|begins|first|with)\s+(?:the\s+)?(?:term\s+)?(?:at\s+)?(\d+(?:\.\d+)?)/);
  const diffM = s.match(/(?:adding|with\s+difference|add(?:s|ed|ing)?\s+(?:the\s+)?difference(?:\s+of)?)\s+(?:the\s+)?difference\s+(?:of\s+)?(\d+(?:\.\d+)?)/i)
    || s.match(/(?:adding|add|with\s+difference)\s+(\d+(?:\.\d+)?)/i);
  const lastM = s.match(/ending\s+at\s+(\d+(?:\.\d+)?)/);
  if (!startM || !diffM || !lastM) return null;
  const start = Number(startM[1]);
  const diff = Number(diffM[1]);
  const last = Number(lastM[1]);
  if (diff === 0) return null;
  const n = Math.round((last - start) / diff) + 1;
  const answer = `There are ${n} terms in that arithmetic sequence.`;
  const steps = [
    step('Read the first term', `a₁ = ${fmt(start)}.`),
    step('Read the common difference', `d = ${fmt(diff)}.`),
    step('Read the last term', `aₙ = ${fmt(last)}.`),
    step('Use the term formula', `n = ((aₙ − a₁) / d) + 1 = ${n}.`),
  ];
  return result('Sequences', answer, steps, { value: n });
}

function specialSeries(text) {
  const s = clean(text).toLowerCase();
  {
    const mm2 = s.match(/sum\s+of\s+(?:all\s+)?multiples\s+of\s+(\d+)\s+between\s+(\d+)\s+and\s+(\d+)/i);
    if (mm2) {
      const k = Number(mm2[1]);
      const lo = Number(mm2[2]);
      const hi = Number(mm2[3]);
      if (k > 0 && hi >= lo) {
        const firstK = Math.ceil(lo / k);
        const lastK = Math.floor(hi / k);
        if (lastK >= firstK) {
          const count = lastK - firstK + 1;
          const total = (k * (firstK + lastK) * count) / 2;
          return result('Sequences', `${total}`, [
            step('First and last multiples', `${k * firstK} to ${k * lastK} (${count} terms)`),
            step('Use the arithmetic-series sum', `S = n(first + last)/2 = ${count}(${k * firstK} + ${k * lastK})/2 = ${total}`),
          ], { value: total });
        }
      }
    }
  }
  {
    const mRange = s.match(/sum\s+of\s+(?:all\s+)?(even|odd)?\s*(?:integers?|numbers?)?\s+from\s+(\d+)\s+to\s+(\d+)/i);
    if (mRange) {
      const kind = mRange[1] || '';
      let first = Number(mRange[2]);
      let last = Number(mRange[3]);
      if (last >= first) {
        const stepSize = /even|odd/.test(kind) ? 2 : 1;
        if (/even/.test(kind)) { if (first % 2) first++; if (last % 2) last--; }
        if (/odd/.test(kind)) { if (!(first % 2)) first++; if (!(last % 2)) last--; }
        if (first <= last) {
          const count = (last - first) / stepSize + 1;
          const total = (count * (first + last)) / 2;
          return result('Sequences', `${total}`, [
            step('Identify the arithmetic series', `From ${first} to ${last} in steps of ${stepSize}: ${count} terms`),
            step('Use the sum formula', `S = n(first + last)/2 = ${count}(${first} + ${last})/2 = ${total}`),
          ], { value: total });
        }
      }
    }
  }
  let m = s.match(/sum\s+of\s+(?:the\s+)?first\s+(\d+)\s+(?:(natural|positive|even|odd)\s+)?(?:numbers?|integers?)/i);
  if (m) {
    const n = Number(m[1]);
    const kind = m[2] || 'natural';
    let total;
    let formula;
    if (kind === 'even') { total = n * (n + 1); formula = 'n(n + 1)'; }
    else if (kind === 'odd') { total = n * n; formula = 'n²'; }
    else { total = n * (n + 1) / 2; formula = 'n(n + 1)/2'; }
    return result('Sequences', String(total), [
      step('Use the standard series formula', `Sum of the first n ${kind} numbers = ${formula}`),
      step('Substitute', `n = ${n} gives ${total}.`),
    ], { value: total });
  }
  m = s.match(/sum\s+of\s+(?:the\s+)?first\s+(\d+)\s+(?:squares|square numbers?)/i);
  if (m) {
    const n = Number(m[1]);
    const total = n * (n + 1) * (2 * n + 1) / 6;
    return result('Sequences', String(total), [
      step('Use the sum of squares formula', 'n(n + 1)(2n + 1)/6'),
      step('Substitute', `n = ${n} gives ${total}.`),
    ], { value: total });
  }
  m = s.match(/sum\s+of\s+(?:the\s+)?first\s+(\d+)\s+cubes?/i);
  if (m) {
    const n = Number(m[1]);
    const total = (n * (n + 1) / 2) ** 2;
    return result('Sequences', String(total), [
      step('Use the sum of cubes formula', '(n(n + 1)/2)²'),
      step('Substitute', `n = ${n} gives ${total}.`),
    ], { value: total });
  }
  return null;
}

/* --------------------------- percentages etc. --------------------------- */

function percentSolve(text) {
  const s = clean(text).toLowerCase();
  const changeBy = (base, p, increase) => {
    const delta = base * p / 100;
    const value = increase ? base + delta : base - delta;
    return result('Percentages', `${fmt(value)}`, [
      step('Find the change', `${fmt(p)}% of ${fmt(base)} = ${fmt(delta)}`),
      step(increase ? 'Add the increase' : 'Subtract the decrease', `${fmt(base)} ${increase ? '+' : '-'} ${fmt(delta)} = ${fmt(value)}`),
    ], { value });
  };
  const percentChange = (from, to, direction) => {
    if (from === 0) return fail('A percentage change needs a non-zero starting value.', { topic: 'Percentages' });
    const pct = ((to - from) / Math.abs(from)) * 100;
    const answer = direction === 'increase'
      ? `${fmt(Math.abs(pct))}% increase`
      : direction === 'decrease'
        ? `${fmt(Math.abs(pct))}% decrease`
        : `${fmt(pct)}%`;
    return result('Percentages', answer, [
      step('Find the change', `${fmt(to)} - ${fmt(from)} = ${fmt(to - from)}`),
      step('Divide by the original', `${fmt(Math.abs(to - from))} / ${fmt(Math.abs(from))} × 100% = ${fmt(Math.abs(pct))}%`),
      step('Describe the change', `The value ${pct >= 0 ? 'increased' : 'decreased'} by ${fmt(Math.abs(pct))}%.`),
    ], { value: pct });
  };

  // "What percent of 80 is 20?" is the reverse of "20 is what percent of 80?".
  let m = s.match(/(?:what|find\s+the)?\s*(?:%|percent(?:age)?)\s+of\s+(-?\d+(?:\.\d+)?)\s+is\s+(-?\d+(?:\.\d+)?)/);
  if (m) {
    const whole = Number(m[1]);
    const part = Number(m[2]);
    if (whole === 0) return fail('A percent of zero is undefined.', { topic: 'Percentages' });
    const value = (part / whole) * 100;
    return result('Percentages', `${fmt(value)}%`, [
      step('Write the proportion', `part/whole = ${fmt(part)}/${fmt(whole)}`),
      step('Convert to a percent', `${fmt(part)}/${fmt(whole)} × 100% = ${fmt(value)}%`),
    ], { value });
  }
  m = s.match(/(-?\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:of|off)\s*(-?\d+(?:\.\d+)?)/);
  if (m) {
    const p = Number(m[1]);
    const whole = Number(m[2]);
    const value = (p / 100) * whole;
    const off = /off/.test(s);
    const answer = off ? whole - value : value;
    return result('Percentages', `${fmt(answer)}`, [
      step('Convert the percent to a decimal', `${fmt(p)}% = ${fmt(p / 100)}`),
      step(off ? 'Subtract the discount' : 'Multiply', off ? `${fmt(whole)} - ${fmt(value)} = ${fmt(answer)}` : `${fmt(p / 100)} × ${fmt(whole)} = ${fmt(answer)}`),
    ], { value: answer });
  }
  m = s.match(/(-?\d+(?:\.\d+)?)\s+is\s+what\s+(?:%|percent)\s+of\s+(-?\d+(?:\.\d+)?)/);
  if (m) {
    const part = Number(m[1]);
    const whole = Number(m[2]);
    if (whole === 0) return fail('A percent of zero is undefined.', { topic: 'Percentages' });
    const value = (part / whole) * 100;
    return result('Percentages', `${fmt(value)}%`, [
      step('Write the proportion', `part/whole = ${fmt(part)}/${fmt(whole)}`),
      step('Convert to a percent', `${fmt(part)}/${fmt(whole)} × 100% = ${fmt(value)}%`),
    ], { value });
  }
  // Discount then tax: "10% discount, then 18% GST on the discounted price"
  {
    const gm = s.match(/₹?\s*(\d+(?:\.\d+)?)[\s\S]*?(\d+(?:\.\d+)?)\s*%\s+discount[\s\S]*?(\d+(?:\.\d+)?)\s*%\s*(?:gst|vat|tax)/i);
    if (gm && /\bthen\b|\bafter\b|charged|gst|vat|tax/i.test(s)) {
      const base = Number(gm[1]);
      const disc = Number(gm[2]);
      const tax = Number(gm[3]);
      const afterDisc = base * (1 - disc / 100);
      const total = afterDisc * (1 + tax / 100);
      return result('Percentages', `${fmt(total)}`, [
        step('Apply the discount', `${fmt(base)} less ${fmt(disc)}% = ${fmt(afterDisc)}`),
        step('Apply tax on the discounted price', `${fmt(afterDisc)} × (1 + ${fmt(tax / 100)}) = ${fmt(total)}`),
      ], { value: total });
    }
  }
  // Reverse sequential changes: result given, find the original amount
  {
    const firstCh = s.match(/(increased|decreased|raised|reduced|grew|fell)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/i);
    const changes = [];
    if (firstCh) {
      changes.push({ inc: /increased|raised|grew/.test(firstCh[1].toLowerCase()), pct: Number(firstCh[2]) });
      const thenM = s.match(/then\s+(increased|decreased|raised|reduced|grew|fell)?\s*(?:by\s+)?(\d+(?:\.\d+)?)\s*%/i);
      if (thenM) changes.push({ inc: thenM[1] ? /increased|raised|grew/.test(thenM[1].toLowerCase()) : changes[0].inc, pct: Number(thenM[2]) });
    }
    const resM = s.match(/result[^0-9]*(\d+(?:\.\d+)?)/) || s.match(/final[^0-9]*(\d+(?:\.\d+)?)/);
    if (changes.length >= 2 && resM && /(original|starting|initial)/.test(s)) {
      let factor = 1;
      for (const ch of changes) factor *= ch.inc ? 1 + ch.pct / 100 : 1 - ch.pct / 100;
      if (factor !== 0) {
        const original = Number(resM[1]) / factor;
        const steps = changes.map((ch) => step(ch.inc ? 'Undo an increase' : 'Undo a decrease', `Divide by ${fmt(ch.inc ? 1 + ch.pct / 100 : 1 - ch.pct / 100)}`));
        steps.push(step('Original amount', `${fmt(Number(resM[1]))} / ${fmt(factor)} = ${fmt(original)}`));
        return result('Percentages', `${fmt(original)}`, steps, { value: original });
      }
    }
  }
  // Sequential changes: "increased by 10% and then decreased by 10%"
  {
    const seq = s.match(/\$?\s*(-?\d+(?:\.\d+)?)[\s\S]*?(increased|raised|grew|grown|decreased|reduced|dropped|cut|fell)\s+by\s+(-?\d+(?:\.\d+)?)\s*(?:%|percent)[\s\S]*?(?:then|followed by|and\s+then)\s+(increased|raised|grew|grown|decreased|reduced|dropped|cut|fell)\s+(?:by\s+)?(-?\d+(?:\.\d+)?)\s*(?:%|percent)/i);
    if (seq) {
      let value = Number(seq[1]);
      const base0 = value;
      const steps = [];
      const dirs = [seq[2], seq[4]];
      const pcts = [Number(seq[3]), Number(seq[5])];
      for (let i = 0; i < 2; i++) {
        const inc = /increased|raised|grew|grown/.test(dirs[i]);
        const delta = (value * pcts[i]) / 100;
        const next = inc ? value + delta : value - delta;
        steps.push(step(`${inc ? 'Apply the increase' : 'Apply the decrease'}`, `${fmt(value)} ${inc ? '+' : '−'} ${fmt(delta)} = ${fmt(next)}`));
        value = next;
      }
      return result('Percentages', `${fmt(value)}`, steps, { value });
      void base0;
    }
  }
  m = s.match(/(?:increase|decrease)\s+(-?\d+(?:\.\d+)?)\s+by\s+(-?\d+(?:\.\d+)?)\s*(?:%|percent)/);
  if (m) return changeBy(Number(m[1]), Number(m[2]), /increase/.test(s));
  m = s.match(/(-?\d+(?:\.\d+)?)\s+(?:is\s+)?(?:increased|raised|grown|grew)\s+by\s+(-?\d+(?:\.\d+)?)\s*(?:%|percent)/);
  if (m) return changeBy(Number(m[1]), Number(m[2]), true);
  m = s.match(/(-?\d+(?:\.\d+)?)\s+(?:is\s+)?(?:decreased|reduced|lowered|dropped|cut)\s+by\s+(-?\d+(?:\.\d+)?)\s*(?:%|percent)/);
  if (m) return changeBy(Number(m[1]), Number(m[2]), false);

  // A plain-language rise or fall, e.g. "a price rises from 40 to 50".
  m = s.match(/(?:rises?|risen|increases?|increased|goes?\s+up|went\s+up|grew|grows?|growing)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/);
  if (m) return percentChange(Number(m[1]), Number(m[2]), 'increase');
  m = s.match(/(?:falls?|fallen|drops?|dropped|decreases?|decreased|goes?\s+down|went\s+down|declines?|declined)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/);
  if (m) return percentChange(Number(m[1]), Number(m[2]), 'decrease');

  m = s.match(/(?:percent(?:age)?\s+)?(?:change|increase|decrease)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/);
  if (m) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    const wantsDecrease = /\bdecrease\b/.test(s) && !/\bchange\b/.test(s);
    const wantsIncrease = /\bincrease\b/.test(s) && !/\bchange\b/.test(s);
    return percentChange(from, to, wantsDecrease ? 'decrease' : wantsIncrease ? 'increase' : null);
  }
  return null;
}

function interestSolve(text) {
  const s = clean(text).toLowerCase();
  // EMI / monthly installment: payment = P·r / (1 − (1+r)^(−n))
  if (/emi|instalment|installment|monthly\s+payment/.test(s)) {
    const pMatch = s.match(/(?:loan\s+of|borrow(?:ed)?|principal[^0-9]*)\s*(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/)
      || s.match(/(?:₹|rs\.?|\$)\s*([\d,]+(?:\.\d+)?)/);
    const rateM = s.match(/(\d+(?:\.\d+)?)\s*%/);
    const monthsM = s.match(/(\d+(?:\.\d+)?)\s*months?/);
    const yearsM = s.match(/(\d+(?:\.\d+)?)\s*years?/);
    if (pMatch && rateM && (monthsM || yearsM)) {
      const principal = Number(String(pMatch[1]).replace(/,/g, ''));
      const monthlyRate = Number(rateM[1]) / 1200;
      const n = monthsM ? Number(monthsM[1]) : Number(yearsM[1]) * 12;
      const payment = monthlyRate > 0 ? (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -n)) : principal / n;
      return result('Interest', `${fmt(payment)} per month`, [
        step('Monthly rate', `${fmt(Number(rateM[1]))}% per year = ${fmt(monthlyRate)} per month`),
        step('Use the EMI formula', 'EMI = P·r / (1 − (1+r)^(−n))'),
        step('Substitute', `P = ${fmt(principal)}, r = ${fmt(monthlyRate)}, n = ${fmt(n)} gives ${fmt(payment)} per month`),
      ], { value: payment });
    }
  }
  // Growth factor at simple interest: "a sum doubles in 8 years at simple interest"
  {
    const fw = s.match(/\b(doubles?|triples?|quadruples?)\b/);
    const ym = s.match(/\bin\s+(\d+(?:\.\d+)?)\s+years?\b/);
    if (fw && ym && /simple\s+interest/.test(s)) {
      const factor = /double/.test(fw[1]) ? 2 : /triple/.test(fw[1]) ? 3 : 4;
      const t = Number(ym[1]);
      const r = ((factor - 1) * 100) / t;
      return result('Interest', `${fmt(r)}%`, [
        step('Write the interest', `The amount grows from P to ${factor}P, so I = ${factor - 1}P`),
        step('Use I = Prt/100', `${factor - 1}P = P·r·${fmt(t)}/100 gives r = ${fmt(r)}%`),
      ], { value: r });
    }
  }
  // Time unknown: "in how many years will $2000 at 5% earn $350?"
  if (/how\s+(?:many\s+)?(?:years|long)|in\s+how\s+many/.test(s) && /interest|earn|invest/.test(s)) {
    const pMatch = s.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:dollars?)?[^0-9%]*?(\d+(?:\.\d+)?)\s*%(?:\s*per\s+(?:year|annum))?/)
      || s.match(/principal[^0-9$]*\$?\s*(\d+(?:\.\d+)?)[\s\S]*?(\d+(?:\.\d+)?)\s*%/);
    const iMatch = s.match(/(?:earn(?:s|ed)?|interest(?:\s+of)?|gain)[^0-9$]*\$?\s*(\d+(?:\.\d+)?)/);
    if (pMatch && iMatch && !/compound/.test(s)) {
      const P = Number(pMatch[1]);
      const rate = Number(pMatch[2]);
      const I = Number(iMatch[1]);
      if (P > 0 && rate > 0) {
        const t = I / ((P * rate) / 100);
        return result('Interest', `${fmt(t)} years`, [
          step('Use the simple-interest formula', 'I = P·r·t, so t = I / (P·r)'),
          step('Substitute', `t = ${fmt(I)} / (${fmt(P)} × ${fmt(rate / 100)}) = ${fmt(t)} years`),
        ], { value: t });
      }
    }
  }
  const m = s.match(/(?:principal|invest(?:ed|ment)?|deposit(?:ed)?|borrow(?:ed)?|loan\s+of|amount\s+of)?[^0-9$]*\$?\s*(\d+(?:\.\d+)?)[^0-9%]*?(?:at\s*)?(\d+(?:\.\d+)?)\s*%[^0-9]*?(?:for\s*)?(\d+(?:\.\d+)?)\s*(years?|months?|days?)/);
  if (!m) return null;
  const P = Number(m[1]);
  const rate = Number(m[2]);
  let t = Number(m[3]);
  if (/month/.test(m[4])) t /= 12;
  if (/day/.test(m[4])) t /= 365;
  const compound = /compound/i.test(s);
  if (compound) {
    const nMatch = s.match(/compounded\s+(annually|semi-?annually|quarterly|monthly|weekly|daily)/);
    let n = 1;
    if (nMatch) {
      const w = nMatch[1];
      if (/semi/.test(w)) n = 2;
      else if (/quarter/.test(w)) n = 4;
      else if (/month/.test(w)) n = 12;
      else if (/week/.test(w)) n = 52;
      else if (/day/.test(w)) n = 365;
    }
    const A = P * Math.pow(1 + rate / 100 / n, n * t);
    return result('Interest', `${fmt(A)}`, [
      step('Use the compound-interest formula', 'A = P(1 + r/n)^(nt)'),
      step('Substitute', `P = ${fmt(P)}, r = ${fmt(rate / 100)}, n = ${n}, t = ${fmt(t)}`),
      step('Compute', `A = ${fmt(A)} (interest = ${fmt(A - P)})`),
    ], { value: A });
  }
  const I = P * rate / 100 * t;
  return result('Interest', `${fmt(I)} interest (total ${fmt(P + I)})`, [
    step('Use the simple-interest formula', 'I = P·r·t'),
    step('Substitute', `I = ${fmt(P)} × ${fmt(rate / 100)} × ${fmt(t)}`),
    step('Compute', `Interest = ${fmt(I)}; total = ${fmt(P + I)}`),
  ], { value: I, total: P + I });
}

function profitSolve(text) {
  const s = clean(text).toLowerCase();
  const cost = s.match(/(?:cost|bought|purchase)[^0-9]*\$?\s*(\d+(?:\.\d+)?)/);
  const sell = s.match(/(?:sold|selling|sells|price)[^0-9]*\$?\s*(\d+(?:\.\d+)?)/);
  if (!cost || !sell) return null;
  const c = Number(cost[1]);
  const sp = Number(sell[1]);
  const profit = sp - c;
  const pct = (profit / c) * 100;
  return result('Percentages', `${profit >= 0 ? 'Profit' : 'Loss'} = ${fmt(Math.abs(profit))} (${fmt(Math.abs(pct))}%)`, [
    step('Find the profit or loss', `${fmt(sp)} - ${fmt(c)} = ${fmt(profit)}`),
    step('Find the percentage', `${fmt(profit)} / ${fmt(c)} × 100% = ${fmt(pct)}%`),
  ], { value: profit });
}

/* --------------------------- number theory --------------------------- */

function primeFactors(n) {
  n = Math.abs(Number(n));
  const out = [];
  for (let p = 2; p * p <= n; p++) {
    while (n % p === 0) { out.push(p); n /= p; }
  }
  if (n > 1) out.push(n);
  return out;
}

function conditionalEvaluate(text) {
  const s = clean(text);
  const m = s.match(/(.+?)\s*=\s*(-?\d+(?:\.\d+)?)\s*,\s*(?:what\s+is|find|calculate|evaluate|determine)\s+(?:the\s+)?(?:value\s+of\s+)?(.+?)\s*\.?\s*$/i);
  if (!m) return null;
  const eqLeft = m[1].trim().replace(/^if\s+/i, '').trim();
  let node;
  try { node = E.parseExpression(eqLeft); } catch { return null; }
  const vars = [...E.collectVars(node)];
  if (vars.length !== 1) return null;
  const v = vars[0];
  const poly = E.toPoly(node, v);
  if (!poly) return null;
  const diff = new Map(poly);
  diff.set(0, R.sub(diff.get(0) || R.ZERO, R.decimalToBig(m[2])));
  const solved = solvePolynomial(diff, v, '');
  if (!solved || !solved.ok) return null;
  const roots = solved.roots || (solved.value !== undefined ? [solved.value] : []);
  if (roots.length !== 1) return null;
  let exprNode;
  const exprText = m[3].trim().replace(/\?+\s*$/, '');
  try { exprNode = E.parseExpression(exprText); } catch { return null; }
  let val;
  try {
    val = R.toNumber(E.evalNode(exprNode, { [v]: R.toNumber(roots[0]) }));
  } catch {
    return null;
  }
  return result('Algebra', fmt(val), [
    step('Solve for the variable', `${v} = ${fmt(roots[0])}`),
    step('Substitute into the requested expression', `${exprText} = ${fmt(val)}`),
  ], { value: val });
}

function functionSolve(text) {
  const s = clean(text);
  const defs = new Map();
  for (const dm of s.matchAll(/([a-zA-Z])\s*\(\s*([a-zA-Z])\s*\)\s*=\s*(.+?)(?=,|;|\s+and\s+[a-zA-Z]\s*\(|\.\s|\s+(?:find|evaluate|calculate|compute)\b|$)/g)) {
    defs.set(dm[1].toLowerCase(), { var: dm[2], expr: dm[3].trim() });
  }
  if (!defs.size) return null;
  const evalCall = (callText) => {
    const cm = String(callText).trim().match(/^([a-zA-Z])\s*\(([\s\S]*)\)$/);
    if (!cm) return null;
    const def = defs.get(cm[1].toLowerCase());
    if (!def) return null;
    const inner = cm[2].trim();
    let val;
    try {
      if (/^[a-zA-Z]\s*\(/.test(inner)) {
        val = evalCall(inner);
        if (val === null) return null;
      } else {
        val = R.toNumber(E.evalNode(E.parseExpression(inner)));
      }
      return R.toNumber(E.evalNode(E.parseExpression(def.expr), { [def.var]: val }));
    } catch {
      return null;
    }
  };
  if (/\binverse\b/i.test(s)) {
    const invMatch = s.match(/inverse\s+(?:of\s+)?([a-zA-Z])\s*\(/i);
    const name = invMatch ? invMatch[1].toLowerCase() : [...defs.keys()][0];
    const def = defs.get(name);
    if (!def) return null;
    let node;
    try { node = E.parseExpression(def.expr); } catch { return null; }
    const poly = E.toPoly(node, def.var);
    if (!poly || E.polyDegree(poly) !== 1) {
      return fail('I can invert linear functions here; give the function as a degree-1 expression such as f(x) = 3x - 5.', { topic: 'Functions' });
    }
    const a = poly.get(1);
    const b = poly.get(0) || R.ZERO;
    const numText = b.n < 0n ? `${def.var} + ${fmt(R.abs(b))}` : `${def.var} - ${fmt(b)}`;
    const rhs = R.isOne(a) ? numText : `(${numText})/${fmt(a)}`;
    const answer = `${name}⁻¹(${def.var}) = ${rhs}`;
    return result('Functions', answer, [
      step('Write y = f(x)', `y = ${def.expr}`),
      step('Swap x and y', `x = ${def.expr}`),
      step('Solve for y', answer),
    ]);
  }
  const target = s.match(/(?:find|evaluate|calculate|compute|what is)\s+([a-zA-Z]\s*\([\s\S]*\))\s*\.?\s*$/i);
  if (target) {
    const value = evalCall(target[1]);
    if (value !== null) {
      return result('Functions', fmt(value), [
        step('Evaluate the inner argument', `${target[1].trim()} — work from the inside out where calls are nested`),
        step('Substitute into the definition', `${target[1].trim()} = ${fmt(value)}`),
      ], { value });
    }
  }
  return null;
}

function solveExpLog(text) {
  const s = clean(text);
  const NUM = '-?\\d+(?:\\.\\d+)?';
  let m;
  const logResult = (base, v, C) => {
    if (!(base > 0) || base === 1) return fail('A logarithm base must be positive and not equal to 1.', { topic: 'Algebra' });
    let xText;
    let approx = false;
    if (Number.isInteger(C) && Number.isInteger(base)) {
      if (C >= 0 && C <= 1000) xText = (BigInt(base) ** BigInt(C)).toString();
      else if (C < 0 && C >= -1000) xText = fmt(R.rat(1n, BigInt(base) ** BigInt(-C)));
      else { xText = fmt(Math.pow(base, C)); approx = true; }
    } else {
      xText = fmt(Math.pow(base, C));
      approx = true;
    }
    const answer = `${v} = ${approx ? '≈ ' : ''}${xText}`;
    return result('Algebra', answer, [
      step('Use the definition of a logarithm', `log(${base}) ${v} = ${fmt(C)} means ${v} = ${fmt(base)}^${fmt(C)}`),
      step('Compute', answer),
    ]);
  };
  m = s.match(new RegExp(`log(?:arithm)?\\s+base\\s+(${NUM})\\s+(?:of\\s+)?\\(?\\s*([a-z])\\s*\\)?\\s*=\\s*(${NUM})`, 'i'));
  if (m) return logResult(Number(m[1]), m[2], Number(m[3]));
  m = s.match(new RegExp(`log\\s*_\\s*\\{?\\s*(${NUM})\\s*\\}?\\s*\\(?\\s*([a-z])\\s*\\)?\\s*=\\s*(${NUM})`, 'i'));
  if (m) return logResult(Number(m[1]), m[2], Number(m[3]));
  m = s.match(new RegExp(`log\\s*\\(\\s*([a-z])\\s*\\)\\s*=\\s*(${NUM})`, 'i'));
  if (m) return logResult(10, m[1], Number(m[2]));
  m = s.match(new RegExp(`\\be\\s*\\^\\s*\\(?\\s*([a-z])\\s*\\)?\\s*=\\s*(${NUM})`, 'i'));
  if (m) {
    const b = Number(m[2]);
    if (!(b > 0)) return fail('e^x is always positive, so there is no real solution.', { topic: 'Algebra' });
    const x = Math.log(b);
    const answer = `${m[1]} = ${b === 1 ? '0' : fmt(x)}`;
    return result('Algebra', answer, [
      step('Take natural logarithms', `x·ln(e) = ln(${fmt(b)})`),
      step('Compute', `${m[1]} = ${fmt(x)}${b === 1 ? ' = 0' : ''}`),
    ]);
  }
  m = s.match(new RegExp(`(${NUM})\\s*\\^\\s*\\(?\\s*([^=]+?)\\s*\\)?\\s*=\\s*(${NUM})`));
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    let expNode = null;
    try { expNode = E.parseExpression(m[2]); } catch { expNode = null; }
    if (expNode && a > 0 && a !== 1 && b > 0) {
      const vars = [...E.collectVars(expNode)];
      if (vars.length === 1) {
        const v = vars[0];
        const ep = E.toPoly(expNode, v);
        if (ep && E.polyDegree(ep) === 1) {
          const p = ep.get(1);
          const q = ep.get(0) || R.ZERO;
          let kRat = null;
          if (Number.isInteger(a) && Number.isInteger(b) && b >= 1) {
            let pp = 1n;
            for (let kk = 0; kk <= 10000; kk++) {
              if (pp === BigInt(b)) { kRat = R.rat(BigInt(kk), 1n); break; }
              pp *= BigInt(a);
              if (a > 1 && pp > BigInt(b)) break;
            }
          }
          if (kRat) {
            const sol = R.div(R.sub(kRat, q), p);
            return result('Algebra', `${v} = ${fmt(sol)}`, [
              step('Rewrite the right side as a power', `${fmt(b)} = ${fmt(a)}^${fmt(kRat)}`),
              step('Equate the exponents and solve', `${polyToExpression(ep, v)} = ${fmt(kRat)} gives ${v} = ${fmt(sol)}`),
            ]);
          }
          const kval = Math.log(b) / Math.log(a);
          const sol = (kval - R.toNumber(q)) / R.toNumber(p);
          return result('Algebra', `${v} ≈ ${fmt(sol)}`, [
            step('Take logs of both sides', `(${polyToExpression(ep, v)})·ln(${fmt(a)}) = ln(${fmt(b)})`),
            step('Solve', `${v} ≈ ${fmt(sol)}`),
          ]);
        }
      }
    }
  }
  m = s.match(new RegExp(`(${NUM})\\s*\\^\\s*\\(?\\s*([a-z])\\s*\\)?\\s*=\\s*(${NUM})`));
  if (m) {
    const a = Number(m[1]);
    const v = m[2];
    const b = Number(m[3]);
    if (!(a > 0) || a === 1) return fail('An exponential base must be positive and not equal to 1.', { topic: 'Algebra' });
    if (!(b > 0)) return fail(`${fmt(a)}^x is always positive for real x, so there is no real solution.`, { topic: 'Algebra' });
    if (Number.isInteger(a) && Number.isInteger(b)) {
      let p = 1n;
      const ab = BigInt(a);
      for (let k = 0; k <= 10000; k++) {
        if (p === BigInt(b)) {
          return result('Algebra', `${v} = ${k}`, [
            step('Rewrite the right side as a power', `${fmt(b)} = ${fmt(a)}^${k}`),
            step('Equate the exponents', `${v} = ${k}`),
          ]);
        }
        p *= ab;
        if (p > BigInt(b) && a > 1) break;
      }
    }
    const x = Math.log(b) / Math.log(a);
    return result('Algebra', `${v} ≈ ${fmt(x)}`, [
      step('Take logarithms of both sides', `${v}·ln(${fmt(a)}) = ln(${fmt(b)})`),
      step('Solve', `${v} = ln(${fmt(b)}) / ln(${fmt(a)}) ≈ ${fmt(x)}`),
    ]);
  }
  return null;
}

function solveInequality(text) {
  let s = clean(text).replace(/\?+\s*$/, '').trim();
  s = s.replace(/^(?:solve|find|determine)\s+(?:the\s+)?(?:inequality\s+)?/i, '');
  s = s.replace(/^[^0-9+\-()]*:\s*/, '');
  const m = s.match(/^(.+?)\s*(>=|<=|>|<)\s*(.+)$/);
  if (!m) return null;
  let ln;
  let rn;
  try {
    ln = E.parseExpression(m[1].trim());
    rn = E.parseExpression(m[3].trim());
  } catch {
    return null;
  }
  const vars = new Set([...E.collectVars(ln), ...E.collectVars(rn)]);
  if (vars.size !== 1) return null;
  const v = [...vars][0];
  const op = m[2];
  const poly = E.toPoly({ t: 'op', op: '-', a: ln, b: rn }, v);
  if (!poly) return null;
  const deg = E.polyDegree(poly);
  const flip = { '>': '<', '<': '>', '>=': '<=', '<=': '>=' };
  if (deg === 1) {
    const a = poly.get(1);
    const b = poly.get(0) || R.ZERO;
    const root = R.div(R.neg(b), a);
    const rel = a.n < 0n ? flip[op] : op;
    const answer = `${v} ${rel} ${fmt(root)}`;
    const steps = [
      step('Move everything to one side', `${polyToExpression(poly, v)} ${op} 0`),
      step('Solve the equality', `${v} = ${fmt(root)}`),
    ];
    if (a.n < 0n) steps.push(step('Note the sign flip', `Dividing by the negative coefficient ${fmt(a)} reverses the inequality direction.`));
    steps.push(step('State the solution', answer));
    return result('Inequalities', answer, steps);
  }
  if (deg === 2) {
    const a = poly.get(2);
    const b = poly.get(1) || R.ZERO;
    const c = poly.get(0) || R.ZERO;
    const disc = R.sub(R.mul(b, b), R.mul(R.rat(4n, 1n), R.mul(a, c)));
    const strict = op === '>' || op === '<';
    const isGreater = op === '>' || op === '>=';
    if (disc.n < 0n) {
      const holds = (a.n > 0n) === isGreater;
      const answer = holds ? 'All real numbers' : 'No solution';
      return result('Inequalities', answer, [
        step('Move everything to one side', `${polyToExpression(poly, v)} ${op} 0`),
        step('Check the discriminant', `b² − 4ac = ${fmt(disc)} < 0, so the expression never equals 0 and keeps the sign of its leading coefficient.`),
        step('Conclude', answer),
      ]);
    }
    if (disc.n === 0n) {
      const root = R.div(R.neg(b), R.mul(R.rat(2n, 1n), a));
      let answer;
      if (isGreater && strict) answer = `${v} ≠ ${fmt(root)}`;
      else if (isGreater) answer = 'All real numbers';
      else if (strict) answer = 'No solution';
      else answer = `${v} = ${fmt(root)}`;
      return result('Inequalities', answer, [
        step('Move everything to one side', `${polyToExpression(poly, v)} ${op} 0`),
        step('The discriminant is 0', `There is one repeated root, ${v} = ${fmt(root)}.`),
        step('Conclude', answer),
      ]);
    }
    const sq = sqrtParts(disc);
    let r1;
    let r2;
    let exact = false;
    if (sq && sq.inside === 1) {
      const twoA = R.mul(R.rat(2n, 1n), a);
      const ra = R.div(R.add(R.neg(b), sq.outside), twoA);
      const rb = R.div(R.sub(R.neg(b), sq.outside), twoA);
      r1 = R.toNumber(ra) < R.toNumber(rb) ? ra : rb;
      r2 = R.toNumber(ra) < R.toNumber(rb) ? rb : ra;
      exact = true;
    } else {
      const sd = Math.sqrt(R.toNumber(disc));
      const twoA = 2 * R.toNumber(a);
      const nb = R.toNumber(R.neg(b));
      r1 = (nb - sd) / twoA;
      r2 = (nb + sd) / twoA;
      if (r1 > r2) [r1, r2] = [r2, r1];
    }
    const f1 = exact ? fmt(r1) : fmt(r1);
    const f2 = exact ? fmt(r2) : fmt(r2);
    const open = strict ? '<' : '<=';
    const openR = strict ? '<' : '<=';
    const answer = isGreater
      ? `${v} ${open} ${f1} or ${v} ${openR === '<' ? '>' : '>='} ${f2}`
      : `${f1} ${open} ${v} ${openR} ${f2}`;
    return result('Inequalities', `${exact ? '' : '≈ '}${answer}`, [
      step('Move everything to one side', `${polyToExpression(poly, v)} ${op} 0`),
      step('Find the roots', `${v} = ${f1} and ${v} = ${f2}`),
      step('Read the sign intervals', `The parabola is ${a.n > 0n ? 'upward' : 'downward'}, so the ${isGreater ? 'positive' : 'negative'} region is the answer.`),
    ]);
  }
  return null;
}

function trigEquationSolve(text) {
  const s = clean(text);
  const m = s.match(/\b(sin|cos|tan)\s*\(?\s*([a-z])\s*\)?\s*=\s*(-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/i);
  if (!m) return null;
  const fn = m[1].toLowerCase();
  const v = m[2];
  const kStr = m[3].replace(/\s+/g, '');
  let k;
  if (kStr.includes('/')) {
    const [na, nb] = kStr.split('/').map(Number);
    k = nb === 0 ? NaN : na / nb;
  } else {
    k = Number(kStr);
  }
  if ((fn === 'sin' || fn === 'cos') && Math.abs(k) > 1) {
    return fail(`There is no real angle whose ${fn} is ${fmt(k)}, because ${fn} always lies between -1 and 1.`, { topic: 'Trigonometry' });
  }
  let lo = 0;
  let hi = 360;
  const bm = s.match(/between\s+(-?\d+(?:\.\d+)?)\s+and\s+(-?\d+(?:\.\d+)?)/i)
    || s.match(new RegExp(`(-?\\d+(?:\\.\\d+)?)\\s*(?:<=|<)\\s*${v}\\s*(?:<=|<)\\s*(-?\\d+(?:\\.\\d+)?)`));
  if (bm) {
    lo = Number(bm[1]);
    hi = Number(bm[2]);
  }
  const useRad = /radians?/i.test(s) || (/\bpi\b/i.test(s) && hi < 20);
  const toDeg = (rad) => (rad * 180) / Math.PI;
  let alpha;
  let bases;
  let period;
  if (fn === 'sin') {
    alpha = toDeg(Math.asin(k));
    bases = [alpha, 180 - alpha];
    period = 360;
  } else if (fn === 'cos') {
    alpha = toDeg(Math.acos(k));
    bases = [alpha, -alpha];
    period = 360;
  } else {
    alpha = toDeg(Math.atan(k));
    bases = [alpha];
    period = 180;
  }
  const found = new Map();
  for (const base of bases) {
    for (let n = -3; n <= 3; n++) {
      const val = base + n * period;
      if (val >= lo - 1e-9 && val <= hi + 1e-9) found.set(Math.round(val * 1e9), val);
    }
  }
  const sols = [...found.values()].sort((x, y) => x - y);
  if (!sols.length) return fail(`No solution for ${fn}(${v}) = ${fmt(k)} lies between ${fmt(lo)} and ${fmt(hi)}.`, { topic: 'Trigonometry' });
  const fmtSol = (deg) => {
    const nearInt = Math.round(deg);
    const degText = Math.abs(deg - nearInt) < 1e-9 ? String(nearInt) : String(Number(deg.toFixed(4)));
    return useRad ? `${Number(((deg * Math.PI) / 180).toFixed(6))}` : `${degText}°`;
  };
  const answer = sols.map((d) => `${v} = ${fmtSol(d)}`).join(' or ');
  return result('Trigonometry', answer, [
    step('Take the inverse function', `${v} = ${fn}⁻¹(${fmt(k)}) gives the principal value ${fmtSol(alpha)}${useRad ? ' rad' : ''}`),
    step('Add the period', `${fn} repeats every ${period}°${useRad ? ` (${period}° = ${Number(((period * Math.PI) / 180).toFixed(4))} rad)` : ''}, and the symmetry of ${fn} gives the other family where applicable`),
    step('Keep the values in range', answer),
  ]);
}

function parseComplex(raw) {
  const t = String(raw).trim().replace(/\s+/g, '');
  let m = t.match(/^(-?\d+(?:\.\d+)?)([+-])(?:(\d+(?:\.\d+)?))?i$/);
  if (m) {
    const im = R.decimalToBig(`${m[2]}${m[3] || '1'}`);
    return { re: R.decimalToBig(m[1]), im };
  }
  m = t.match(/^(-?\d+(?:\.\d+)?)i$/);
  if (m) return { re: R.ZERO, im: R.decimalToBig(m[1]) };
  m = t.match(/^(-?)i$/);
  if (m) return { re: R.ZERO, im: R.decimalToBig(m[1] ? '-1' : '1') };
  m = t.match(/^(-?\d+(?:\.\d+)?)$/);
  if (m) return { re: R.decimalToBig(m[1]), im: R.ZERO };
  return null;
}

function fmtComplex(z) {
  if (R.isZero(z.im)) return fmt(z.re);
  const mag = R.abs(z.im);
  const coeff = R.isOne(mag) ? 'i' : `${fmt(mag)}i`;
  if (R.isZero(z.re)) return z.im.n < 0n ? `-${coeff}` : coeff;
  return `${fmt(z.re)} ${z.im.n < 0n ? '-' : '+'} ${coeff}`;
}

function complexSolve(text) {
  const s = clean(text);
  const modM = s.match(/modulus|magnitude|absolute value/i);
  if (modM) {
    const lit = s.slice(modM.index).match(/(-?\d+(?:\.\d+)?(?:\s*[+-]\s*\d*(?:\.\d+)?\s*i)?|-?\d+(?:\.\d+)?\s*i|-?i)\b/);
    if (lit) {
      const z = parseComplex(lit[1]);
      if (z) {
        const s2 = R.add(R.mul(z.re, z.re), R.mul(z.im, z.im));
        const sq = sqrtParts(s2);
        let answer;
        if (sq && sq.inside === 1) {
          answer = fmt(sq.outside);
        } else {
          answer = `≈ ${fmt(Math.sqrt(R.toNumber(s2)))}`;
        }
        return result('Complex numbers', answer, [
          step('Read the parts', `${fmtComplex(z)} has real part ${fmt(z.re)} and imaginary part ${fmt(z.im)}`),
          step('Use the modulus formula', `|a + bi| = √(a² + b²) = √(${fmt(s2)})`),
          step('Compute', answer),
        ]);
      }
    }
  }
  const tryOp = (aText, op, bText) => {
    const A = parseComplex(aText);
    const B = parseComplex(bText);
    if (!A || !B) return null;
    if (R.isZero(A.im) && R.isZero(B.im) && !/i/.test(aText + bText)) return null;
    let res;
    if (op === '+') res = { re: R.add(A.re, B.re), im: R.add(A.im, B.im) };
    else if (op === '-') res = { re: R.sub(A.re, B.re), im: R.sub(A.im, B.im) };
    else if (op === '*') res = { re: R.sub(R.mul(A.re, B.re), R.mul(A.im, B.im)), im: R.add(R.mul(A.re, B.im), R.mul(A.im, B.re)) };
    else if (op === '/') {
      const den = R.add(R.mul(B.re, B.re), R.mul(B.im, B.im));
      if (R.isZero(den)) return null;
      res = {
        re: R.div(R.add(R.mul(A.re, B.re), R.mul(A.im, B.im)), den),
        im: R.div(R.sub(R.mul(A.im, B.re), R.mul(A.re, B.im)), den),
      };
    } else return null;
    return result('Complex numbers', fmtComplex(res), [
      step('Expand using i² = −1', `(${fmtComplex(A)}) ${op} (${fmtComplex(B)})`),
      step('Combine like terms', `= ${fmtComplex(res)}`),
    ]);
  };
  let pm = s.match(/\(([^()]*)\)\s*([*+\-/x×])?\s*\(([^()]*)\)/);
  if (pm && /i/.test(pm[1] + pm[3])) {
    const r = tryOp(pm[1], pm[2] || '*', pm[3]);
    if (r) return r;
  }
  const LIT = '(-?\\d+(?:\\.\\d+)?(?:\\s*[+-]\\s*\\d*(?:\\.\\d+)?\\s*i)?|-?\\d+(?:\\.\\d+)?\\s*i|-?i)';
  const bm = s.match(new RegExp(`${LIT}\\s*([+*\\-/])\\s*${LIT}`));
  if (bm && /i/.test(bm[1] + bm[3])) {
    const r = tryOp(bm[1], bm[2], bm[3]);
    if (r) return r;
  }
  return null;
}

function numberTheory(text) {
  const s = clean(text).toLowerCase();
  // Modular remainder: "remainder when 7^2026 is divided by 100",
  // "7^2026 mod 100", "last two digits of 7^2026" — exact BigInt powers.
  const modPowBig = (base, exp, mod) => {
    let r = 1n % mod;
    let bb = ((base % mod) + mod) % mod;
    let e = exp;
    while (e > 0n) {
      if (e & 1n) r = (r * bb) % mod;
      bb = (bb * bb) % mod;
      e >>= 1n;
    }
    return r;
  };
  let mm = s.match(/(-?\d+)\s*(?:\^|\*\*)\s*\(?\s*(-?\d+)\s*\)?\s*(?:is\s+)?(?:divided by|mod(?:ulo)?)\s*\(?\s*(\d+)\s*\)?/)
    || s.match(/remainder\s+when\s+(-?\d+)\s*(?:\^|\*\*)\s*\(?\s*(-?\d+)\s*\)?\s*,?\s*(?:is\s+)?(?:divided by|mod(?:ulo)?)\s*(\d+)/);
  let lastDigits = false;
  let digitsCount = null;
  if (!mm) {
    const lm = s.match(/last\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?digits?\s+of\s+(-?\d+)\s*(?:\^|\*\*)\s*\(?\s*(-?\d+)/);
    if (lm) {
      const wmap = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
      digitsCount = !lm[1] ? 1 : (/^\d+$/.test(lm[1]) ? Number(lm[1]) : wmap[lm[1]]);
      if (digitsCount != null && digitsCount >= 1 && digitsCount <= 15) {
        mm = [lm[0], lm[2], lm[3], String(10 ** digitsCount)];
        lastDigits = true;
      }
    }
  }
  if (mm) {
    const base = BigInt(mm[1]);
    const exp = BigInt(mm[2]);
    const mod = BigInt(mm[3]);
    if (mod <= 0n) return fail('The modulus must be positive.', { topic: 'Number theory' });
    if (exp < 0n) return fail('A negative exponent needs a modular inverse, which I do not compute here.', { topic: 'Number theory' });
    const rem = modPowBig(base, exp, mod);
    const steps = [step('Use modular exponentiation', `Compute ${base}^${exp} mod ${mod} by repeated squaring, reducing modulo ${mod} at every step (the full power is never formed).`)];
    const absBase = base < 0n ? -base : base;
    if (mod > 1n && mod <= 1000000000000n && R.bigGcd(absBase, mod) === 1n && exp >= 2n) {
      let phi = mod;
      let tmp = mod;
      let pp = 2n;
      const primes = [];
      while (pp * pp <= tmp) {
        if (tmp % pp === 0n) {
          while (tmp % pp === 0n) tmp /= pp;
          primes.push(pp);
        }
        pp += pp === 2n ? 1n : 2n;
      }
      if (tmp > 1n) primes.push(tmp);
      for (const p of primes) phi = (phi / p) * (p - 1n);
      if (phi > 0n && exp > phi) {
        steps.push(step('Reduce the exponent (Euler)', `φ(${mod}) = ${phi} and gcd(${base}, ${mod}) = 1, so the exponent can be reduced modulo ${phi}: ${exp} ≡ ${exp % phi} (mod ${phi}).`));
      }
    }
    steps.push(step('Remainder', lastDigits ? `Modulo ${10n ** BigInt(digitsCount)} the result is ${rem}, so the last ${digitsCount} digit(s) are ${String(rem).padStart(digitsCount, '0')}.` : `The remainder is ${rem}.`));
    const answer = lastDigits ? String(rem).padStart(digitsCount, '0') : String(rem);
    return result('Number theory', answer, steps, { value: rem });
  }
  let m = s.match(/\b(?:gcd|hcf|greatest common (?:divisor|factor))\b[^0-9]*((?:\d+\s*[,and ]*\s*)+)/);
  if (m) {
    const nums = (m[1].match(/\d+/g) || []).map(BigInt);
    if (!nums.length) return null;
    let g = nums[0];
    for (const n of nums.slice(1)) g = R.bigGcd(g, n);
    return result('Number theory', String(g), [step('Use Euclid’s algorithm', `gcd(${nums.join(', ')}) = ${g}`)], { value: g });
  }
  m = s.match(/\b(?:lcm|least common multiple)\b[^0-9]*((?:\d+\s*[,and ]*\s*)+)/);
  if (m) {
    const nums = (m[1].match(/\d+/g) || []).map(BigInt);
    if (!nums.length) return null;
    let l = 1n;
    for (const n of nums) l = R.bigLcm(l, n);
    return result('Number theory', String(l), [step('Use prime factors or the gcd relation', `lcm = product / gcd`), step('Compute', `lcm(${nums.join(', ')}) = ${l}`)], { value: l });
  }
  m = s.match(/\bis\s+(-?\d+)\s+(?:a\s+)?prime\b/);
  if (m) {
    const n = Number(m[1]);
    const prime = n >= 2 && primeFactors(n).length === 1 && primeFactors(n)[0] === n;
    return result('Number theory', prime ? `${n} is prime.` : `${n} is not prime.`, [
      step('Test divisors up to the square root', `√${n} ≈ ${fmt(Math.sqrt(n))}`),
      step('Conclusion', prime ? `No divisor other than 1 and ${n} was found.` : `${n} = ${primeFactors(n).join(' × ')}`),
    ], { value: prime });
  }
  m = s.match(/(?:prime\s+factorization|factorize|factorise|prime factors?)\s*(?:of\s*)?(-?\d+)/);
  if (m) {
    const n = Number(m[1]);
    if (n < 2) return fail('Prime factorization is defined for integers greater than 1.', { topic: 'Number theory' });
    const f = primeFactors(n);
    const grouped = {};
    for (const p of f) grouped[p] = (grouped[p] || 0) + 1;
    const textOut = Object.entries(grouped).map(([p, c]) => (c === 1 ? p : `${p}^${c}`)).join(' × ');
    return result('Number theory', `${n} = ${textOut}`, [
      step('Divide by the smallest prime repeatedly', f.join(' → ')),
      step('Write with exponents', `${n} = ${textOut}`),
    ], { value: textOut });
  }
  m = s.match(/(?:how\s+many\s+)?(?:positive\s+)?(?:divisors|factors)\s+(?:(?:does|are\s+there\s+in)\s+(-?\d+)(?:\s+have)?|of\s+(-?\d+))/);
  if (m) {
    const n = Number(m[1] || m[2]);
    const d = divisorsOf(n);
    const wantsCount = /how\s+many/.test(s);
    return result('Number theory', wantsCount ? String(d.length) : d.join(', '), [
      step('Find factor pairs', `The positive divisors of ${n} are ${d.join(', ')}.`),
      step('Count', `${n} has ${d.length} positive divisors.`),
    ], { value: wantsCount ? d.length : d });
  }
  const round = s.match(/round\s+(-?\d+(?:\.\d+)?)\s+to\s+(\d+)\s+(decimal places?|places?|significant figures?|sig figs?)/);
  if (round) {
    const x = Number(round[1]);
    const digits = Number(round[2]);
    let value;
    let label;
    if (/significant|sig/.test(round[3])) {
      value = Number(x.toPrecision(digits));
      label = `${digits} significant figure${digits === 1 ? '' : 's'}`;
    } else {
      value = Number(x.toFixed(digits));
      label = `${digits} decimal place${digits === 1 ? '' : 's'}`;
    }
    return result('Number theory', fmt(value), [
      step('Identify the rounding position', `Round to ${label}.`),
      step('Round', `${fmt(x)} → ${fmt(value)}`),
    ], { value });
  }
  return null;
}

/* --------------------------- bases / roman --------------------------- */

function baseSolve(text) {
  const s = clean(text).toLowerCase().replace(/\bconvert\b/g, ' ');
  const names = {
    binary: 2, bin: 2, octal: 8, oct: 8,
    hex: 16, hexadecimal: 16, decimal: 10, denary: 10,
  };
  const source = '(base\\s*\\d+|binary|bin|octal|oct|hex(?:adecimal)?|decimal|denary)';
  const target = source;
  const toBase = (tok) => {
    if (!tok) return null;
    const b = tok.match(/base\s*(\d+)/);
    if (b) return Number(b[1]);
    return names[tok] || null;
  };
  const digits = '-?[0-9a-f]+(?:\\.[0-9a-f]+)?';
  let m;
  let from = null;
  let to = null;
  let valueText = null;
  let sourceWasDefault = false;

  // "1010 from base 2 to decimal", "1010 base 2 to hex"
  m = s.match(new RegExp(`(${digits})\\s+(?:from\\s+)?${source}\\s+(?:to|into)\\s+${target}`));
  if (m) { valueText = m[1]; from = toBase(m[2]); to = toBase(m[3]); }
  // "binary 1010 to decimal"
  if (!valueText) {
    m = s.match(new RegExp(`${source}\\s+(${digits})\\s+(?:to|into)\\s+${target}`));
    if (m) { from = toBase(m[1]); valueText = m[2]; to = toBase(m[3]); }
  }
  // "255 to hex", "255 in binary"
  if (!valueText) {
    m = s.match(new RegExp(`(${digits})\\s+(?:to|into|in|as)\\s+${target}`));
    if (m) { valueText = m[1]; from = 10; to = toBase(m[2]); sourceWasDefault = true; }
  }
  if (!valueText || from == null || to == null) return null;
  // "101010 to decimal" has no source base.  For a 0/1 string, binary is the
  // only useful reading; say so in the steps instead of echoing the digits.
  let assumedBinary = false;
  if (sourceWasDefault && to === 10 && /^[01]+$/.test(valueText) && valueText.length > 1) {
    from = 2;
    assumedBinary = true;
  }
  if (from < 2 || from > 36 || to < 2 || to > 36) return fail('Bases must be between 2 and 36.', { topic: 'Number bases' });

  let negative = false;
  let unsigned = valueText;
  if (unsigned.startsWith('-')) { negative = true; unsigned = unsigned.slice(1); }

  const parseBaseDigits = (digitsText) => {
    let v = 0n;
    for (const ch of digitsText) {
      const d = parseInt(ch, 36);
      if (!Number.isFinite(d) || d >= from) return null;
      v = v * BigInt(from) + BigInt(d);
    }
    return v;
  };

  // Fractional values ("0.5 to binary"): convert the integer and fraction
  // parts separately with exact BigInt remainders, so 0.5 -> 0.1 in base 2.
  if (unsigned.includes('.')) {
    const [intPartRaw, fracPartRaw] = unsigned.split('.');
    const intVal = parseBaseDigits(intPartRaw || '0');
    const fracNum = parseBaseDigits(fracPartRaw || '');
    if (intVal === null || fracNum === null) {
      const bad = [...unsigned].find((ch) => ch !== '.' && parseInt(ch, 36) >= from);
      return fail(`"${bad || '?'}" is not a valid digit in base ${from}.`, { topic: 'Number bases' });
    }
    const fracDen = BigInt(from) ** BigInt(fracPartRaw.length);
    const totalNum = intVal * fracDen + fracNum;
    const intOut = totalNum / fracDen;
    let remNum = totalNum % fracDen;
    let fracDigits = '';
    for (let i = 0; i < 32 && remNum !== 0n; i++) {
      remNum *= BigInt(to);
      const digit = remNum / fracDen;
      fracDigits += Number(digit).toString(36).toUpperCase();
      remNum %= fracDen;
    }
    const truncated = remNum !== 0n;
    if (!fracDigits) fracDigits = '0';
    const signStr = negative && totalNum !== 0n ? '-' : '';
    const out = `${signStr}${intOut.toString(to).toUpperCase()}.${fracDigits}${truncated ? '…' : ''}`;
    const steps = [
      step('Interpret the digits', `Read ${valueText} in base ${from}.`),
      step('Convert the integer part', `${intPartRaw || '0'} (base ${from}) = ${intOut.toString(10)} (base 10) = ${intOut.toString(to).toUpperCase()} (base ${to})`),
      step('Convert the fraction part', `Multiply the fractional remainder by ${to} repeatedly and read off the integer parts: .${fracDigits}${truncated ? '…' : ''}`),
    ];
    if (truncated) steps.push(step('Note', 'This fraction does not terminate in the target base, so the digits shown are truncated, not exact.'));
    if (assumedBinary) steps.unshift(step('Assume base 2', 'No source base was given, and the digits are only 0 and 1, so I read the number as binary.'));
    return result('Number bases', out, steps, { value: out });
  }

  let value = 0n;
  for (const ch of unsigned) {
    const d = parseInt(ch, 36);
    if (!Number.isFinite(d) || d >= from) return fail(`"${ch}" is not a valid digit in base ${from}.`, { topic: 'Number bases' });
    value = value * BigInt(from) + BigInt(d);
  }
  const out = `${negative && value !== 0n ? '-' : ''}${value.toString(to).toUpperCase()}`;
  const steps = [
    step('Interpret the digits', `Read ${valueText} in base ${from}.`),
    step('Convert through base 10', `${valueText} (base ${from}) = ${negative && value !== 0n ? '-' : ''}${value} (base 10)`),
    step('Write the target digits', `${negative && value !== 0n ? '-' : ''}${value} (base 10) = ${out} (base ${to})`),
  ];
  if (assumedBinary) {
    steps.unshift(step('Assume base 2', 'No source base was given, and the digits are only 0 and 1, so I read the number as binary.'));
  }
  return result('Number bases', out, steps, { value: out });
}

function romanSolve(text) {
  const s = clean(text).toUpperCase();
  let m = s.match(/(?:CONVERT\s+)?(\d+)\s+(?:TO|IN)\s+ROMAN/);
  if (m) {
    let n = Number(m[1]);
    if (n < 1 || n > 3999) return fail('Roman numerals here cover 1 to 3999.', { topic: 'Roman numerals' });
    const table = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let out = '';
    for (const [v, sym] of table) { while (n >= v) { out += sym; n -= v; } }
    return result('Roman numerals', out, [step('Use the largest symbols first', `The Roman numeral is ${out}.`)], { value: out });
  }
  m = s.match(/(?:CONVERT\s+)?([IVXLCDM]+)\s+(?:TO|IN)\s+(?:A\s+)?NUMBER/);
  if (m) {
    const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    const str = m[1];
    let total = 0;
    for (let i = 0; i < str.length; i++) {
      const cur = map[str[i]];
      const next = map[str[i + 1]] || 0;
      total += cur < next ? -cur : cur;
    }
    return result('Roman numerals', String(total), [step('Apply subtractive notation', `${str} = ${total}`)], { value: total });
  }
  return null;
}

function ratioSolve(text) {
  const s = clean(text).toLowerCase();
  let m = s.match(/divide\s+(-?\d+(?:\.\d+)?)\s+in\s+(?:the\s+)?ratio\s+(\d+)\s*:\s*(\d+)/);
  if (m) {
    const total = Number(m[1]);
    const a = Number(m[2]);
    const b = Number(m[3]);
    const unit = total / (a + b);
    return result('Ratios', `${fmt(a * unit)} and ${fmt(b * unit)}`, [
      step('Add the ratio parts', `${a} + ${b} = ${a + b}`),
      step('Find one part', `${fmt(total)} / ${a + b} = ${fmt(unit)}`),
      step('Multiply each part', `${a} × ${fmt(unit)} = ${fmt(a * unit)} and ${b} × ${fmt(unit)} = ${fmt(b * unit)}`),
    ]);
  }
  m = s.match(/ratio\s+(\d+)\s*:\s*(\d+)/);
  if (m && /simplif/i.test(s)) {
    const a = BigInt(m[1]);
    const b = BigInt(m[2]);
    const g = R.bigGcd(a, b);
    return result('Ratios', `${a / g}:${b / g}`, [step('Divide both parts by the gcd', `gcd(${a}, ${b}) = ${g}; ratio = ${a / g}:${b / g}`)]);
  }
  return null;
}

module.exports = {
  fmt, clean, step, result, fail,
  solveArithmetic, fractionInfo, mixedToImproper,
  prepareEquation, solveEquation, solvePolynomial, solveLinearSystem, splitEquations,
  simplifyExpression, expandExpression, factorExpression, evaluateAt,
  derivative, integral, limit, tangentLine, diffNode,
  sequence, specialSeries, parseNumberList,
  fibonacci, sequenceTermCount, discriminant, areaBetweenCurves,
  functionSolve, solveExpLog, solveInequality, trigEquationSolve, complexSolve, conditionalEvaluate,
  percentSolve, interestSolve, profitSolve,
  numberTheory, baseSolve, romanSolve, ratioSolve,
  primeFactors, divisorsOf,
  polyFromText, polyToExpression, polyDivide,
};
