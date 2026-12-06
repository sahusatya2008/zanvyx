'use strict';
/*
 * Statistics, probability/combinatorics and matrices.
 */

const R = require('./rational');
const { fmt, clean, step, result, fail } = require('./solvers');

const num = (v) => (typeof v === 'number' ? R.formatNumber(v) : fmt(v));

function numbersIn(text) {
  const s = clean(text);
  const m = s.match(/(?:of|are|:|for)\s+([\d\s.,;+-]+)$/i);
  const body = m ? m[1] : s;
  return (body.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
}

function listNumbers(text) {
  const s = clean(text);
  // Prefer numbers after "of" / "for" / a colon so the statistic name itself
  // (for example "median of 3 values") does not leak into the list.
  const m = s.match(/(?:of|for|are|is|:)\s+(.+)$/i);
  const body = m ? m[1] : s;
  const found = (body.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  return found;
}

function stats(text) {
  const s = clean(text).toLowerCase();
  if (/probabilit|chance|dice|die|coin|flip|card|deck|marble|ball/.test(s)) return null;
  // Weighted average: values must be paired with their weights, never pooled
  // into one unweighted list ("80 with weight 2 and 90 with weight 3").
  if (/weight/.test(s)) {
    let pairStrs = [...s.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:with\s+(?:a\s+)?weight|weight(?:ed)?(?:\s+of)?)\s*(-?\d+(?:\.\d+)?)/g)].map((mm) => [mm[1], mm[2]]);
    if (pairStrs.length < 2) {
      const wm = s.match(/weighted[^.]*?of\s+([-\d.,\s]+?)\s+with\s+weights?\s+([-\d.,\s]+?)(?:\.|$)/);
      if (wm) {
        const vs = wm[1].match(/-?\d+(?:\.\d+)?/g) || [];
        const ws = wm[2].match(/-?\d+(?:\.\d+)?/g) || [];
        if (vs.length >= 2 && vs.length === ws.length) pairStrs = vs.map((v, i) => [v, ws[i]]);
      }
    }
    if (pairStrs.length >= 2) {
      let num = R.ZERO;
      let den = R.ZERO;
      const shown = [];
      for (const [vs, ws] of pairStrs) {
        const v = R.decimalToBig(vs);
        const w = R.decimalToBig(ws);
        num = R.add(num, R.mul(v, w));
        den = R.add(den, w);
        shown.push(`${fmt(v)}×${fmt(w)}`);
      }
      if (!R.isZero(den)) {
        const ans = R.div(num, den);
        return result('Statistics', fmt(ans), [
          step('Multiply each value by its weight', `${shown.join(' + ')} = ${fmt(num)}`),
          step('Divide by the total weight', `${fmt(num)} / ${fmt(den)} = ${fmt(ans)}`),
        ], { value: R.toNumber(ans) });
      }
    }
  }
  const feo = s.match(/first\s+(\d+)\s+(even|odd)/);
  if (feo && /\b(?:mean|average|sum)\b/.test(s) && !/variance|median|mode|range|quartile|standard/.test(s)) {
    const nn = Number(feo[1]);
    const gen = Array.from({ length: nn }, (_, i) => (/even/.test(feo[2]) ? 2 * (i + 1) : 2 * i + 1));
    const gsum = gen.reduce((a2, b2) => a2 + b2, 0);
    if (/\bsum\b/.test(s) && !/\b(?:mean|average)\b/.test(s)) {
      return result('Statistics', `${num(gsum)}`, [
        step('List the terms', gen.join(', ')),
        step('Add them', `${gen.join(' + ')} = ${num(gsum)}`),
      ], { value: gsum });
    }
    const gm = gsum / nn;
    return result('Statistics', `${num(gm)}`, [
      step('List the terms', gen.join(', ')),
      step('Divide the sum by the count', `${num(gsum)} / ${nn} = ${num(gm)}`),
    ], { value: gm });
  }
  const kind = /interquartile/.test(s) ? 'iqr'
    : /(?:first|lower)\s+quartile|\bq1\b/.test(s) ? 'q1'
    : /(?:third|upper)\s+quartile|\bq3\b/.test(s) ? 'q3'
    : /\b(?:standard deviation|std\.? ?dev\.?|sd)\b/.test(s) ? 'sd'
    : /\bvariance\b/.test(s) ? 'variance'
    : /\bmedian\b/.test(s) ? 'median'
    : /\bmode\b/.test(s) ? 'mode'
    : /\brange\b/.test(s) ? 'range'
    : /\bsum\b/.test(s) ? 'sum'
    : /\b(?:mean|average)\b/.test(s) ? 'mean'
    : null;
  if (!kind) return null;

  // Reverse average: "The average of 4 numbers is 12. What is their sum?"
  // This must run before the generic list parser, which would otherwise treat
  // the count and the average as two data values.
  if (kind === 'sum') {
    const rev = s.match(/(?:mean|average)\s+(?:of\s+)?(\d+)\s+(?:numbers?|values?|items?|observations?)[^.]*?(?:is|=|was)\s*(-?\d+(?:\.\d+)?)/);
    if (rev) {
      const count = Number(rev[1]);
      const average = Number(rev[2]);
      const sum = count * average;
      return result('Statistics', num(sum), [
        step('Use the average formula', 'average = sum / count, so sum = average × count'),
        step('Substitute', `${num(average)} × ${count} = ${num(sum)}`),
      ], { value: sum });
    }
  }

  const list = listNumbers(text);
  if (!list.length) return fail('Give me a list of numbers, for example: mean of 4, 8, 15, 16, 23, 42.', { topic: 'Statistics' });
  const n = list.length;
  const sum = list.reduce((a, b) => a + b, 0);
  const sorted = [...list].sort((a, b) => a - b);
  const mean = sum / n;
  const range = sorted[n - 1] - sorted[0];
  const askedStats = [
    ['mean', /\b(?:mean|average)\b/],
    ['median', /\bmedian\b/],
    ['mode', /\bmode\b/],
    ['range', /\brange\b/],
    ['variance', /\bvariance\b/],
    ['standard deviation', /(?:standard\s+deviation|std\.?\s*dev\.?)/],
    ['sum', /\bsum\b/],
  ].filter(([, re]) => re.test(s))
    .sort((aa, bb) => s.search(aa[1]) - s.search(bb[1]));
  const isReverseAverage = /(?:mean|average)\s+(?:of\s+)?\d+\s+(?:numbers?|values?|items?|observations?)/.test(s);
  if (askedStats.length > 1 && !isReverseAverage) {
    const countsM = new Map();
    for (const x of list) countsM.set(x, (countsM.get(x) || 0) + 1);
    const maxCount = Math.max(...countsM.values());
    const modeStr = maxCount === 1 ? 'no mode' : [...countsM.entries()].filter(([, c]) => c === maxCount).map(([x]) => num(x)).join(', ');
    const medianVal = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const varianceVal = list.reduce((acc, x) => acc + (x - mean) ** 2, 0) / n;
    const meanExact = R.approximate(mean);
    const values = {
      mean: meanExact ? fmt(meanExact) : num(mean),
      median: num(medianVal),
      mode: modeStr,
      range: num(range),
      variance: num(varianceVal),
      'standard deviation': num(Math.sqrt(varianceVal)),
      sum: num(sum),
    };
    const answer = askedStats.map(([name]) => `${name[0].toUpperCase()}${name.slice(1)} = ${values[name]}`).join('; ');
    return result('Statistics', answer, [
      step('Sort the values', sorted.join(', ')),
      step('Compute each requested statistic', answer),
    ], { value: mean });
  }
  if (kind === 'sum') {
    return result('Statistics', `${num(sum)}`, [
      step('Add the values', list.join(' + ') + ` = ${num(sum)}`),
      step('Count the values', `There are ${n} values.`),
    ], { value: sum });
  }
  if (kind === 'mean') {
    const exact = R.approximate(mean);
    return result('Statistics', exact ? fmt(exact) : num(mean), [
      step('Add the values', list.join(' + ') + ` = ${num(sum)}`),
      step('Divide by the number of values', `${num(sum)} / ${n} = ${exact ? fmt(exact) : num(mean)}`),
    ], { value: mean });
  }
  if (kind === 'median') {
    let med;
    let detail;
    if (n % 2 === 1) {
      med = sorted[(n - 1) / 2];
      detail = `The middle value of the sorted list is ${num(med)}.`;
    } else {
      med = (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
      detail = `The two middle values are ${num(sorted[n / 2 - 1])} and ${num(sorted[n / 2])}; their mean is ${num(med)}.`;
    }
    return result('Statistics', num(med), [
      step('Sort the values', sorted.join(', ')),
      step('Find the middle', detail),
    ], { value: med });
  }
  if (kind === 'mode') {
    const counts = new Map();
    for (const x of list) counts.set(x, (counts.get(x) || 0) + 1);
    const max = Math.max(...counts.values());
    const modes = [...counts.entries()].filter(([, c]) => c === max).map(([x]) => x);
    const answer = max === 1 ? 'No mode (every value appears once).' : modes.map(num).join(', ');
    return result('Statistics', answer, [
      step('Count how often each value appears', [...counts.entries()].map(([x, c]) => `${num(x)}: ${c}`).join(', ')),
      step('Pick the most frequent', answer),
    ], { value: modes });
  }
  if (kind === 'q1' || kind === 'q3' || kind === 'iqr') {
    const medianOf = (arr) => {
      const m2 = arr.length;
      if (m2 % 2 === 1) return arr[(m2 - 1) / 2];
      return (arr[m2 / 2 - 1] + arr[m2 / 2]) / 2;
    };
    if (n < 4) return fail('Quartiles need at least four values in this method.', { topic: 'Statistics' });
    const half = Math.floor(n / 2);
    const lowerHalf = sorted.slice(0, half);
    const upperHalf = n % 2 === 1 ? sorted.slice(half + 1) : sorted.slice(half);
    const q1 = medianOf(lowerHalf);
    const q3 = medianOf(upperHalf);
    const iqr = q3 - q1;
    if (kind === 'iqr') {
      return result('Statistics', num(iqr), [
        step('Sort the values', sorted.join(', ')),
        step('Find the quartiles (median of each half)', `Q1 = ${num(q1)}, Q3 = ${num(q3)}`),
        step('Subtract', `IQR = Q3 − Q1 = ${num(q3)} − ${num(q1)} = ${num(iqr)}`),
      ], { value: iqr });
    }
    const which = kind === 'q1' ? q1 : q3;
    const label = kind === 'q1' ? 'first quartile (Q1)' : 'third quartile (Q3)';
    const halfUsed = kind === 'q1' ? lowerHalf : upperHalf;
    return result('Statistics', num(which), [
      step('Sort the values', sorted.join(', ')),
      step(`Take the ${kind === 'q1' ? 'lower' : 'upper'} half`, halfUsed.join(', ')),
      step(`Median of that half (${label})`, num(which)),
    ], { value: which });
  }
  if (kind === 'range') {
    return result('Statistics', num(range), [
      step('Find the largest and smallest', `largest = ${num(sorted[n - 1])}, smallest = ${num(sorted[0])}`),
      step('Subtract', `${num(sorted[n - 1])} - ${num(sorted[0])} = ${num(range)}`),
    ], { value: range });
  }
  if (kind === 'variance' || kind === 'sd') {
    const squared = list.map((x) => (x - mean) ** 2);
    const variance = squared.reduce((a, b) => a + b, 0) / n;
    const sampleVariance = n > 1 ? squared.reduce((a, b) => a + b, 0) / (n - 1) : 0;
    const sd = Math.sqrt(variance);
    const sampleSd = Math.sqrt(sampleVariance);
    if (/\bsample\b/.test(s)) {
      return result('Statistics', num(sampleSd), [
        step('Find the mean', `${num(mean)}`),
        step('Sum the squared deviations', `Σ(x - mean)² = ${num(squared.reduce((a, b) => a + b, 0))}`),
        step('Divide by n - 1', `${num(sampleVariance)}`),
        step('Take the square root', `s = ${num(sampleSd)}`),
      ], { value: sampleSd });
    }
    if (kind === 'variance') {
      return result('Statistics', num(variance), [
        step('Find the mean', `${num(mean)}`),
        step('Square each deviation from the mean', squared.map(num).join(', ')),
        step('Average the squared deviations', `${num(squared.reduce((a, b) => a + b, 0))} / ${n} = ${num(variance)}`),
      ], { value: variance });
    }
    return result('Statistics', num(sd), [
      step('Find the mean', `${num(mean)}`),
      step('Find the variance', `Σ(x - mean)² / n = ${num(variance)}`),
      step('Take the square root', `σ = √${num(variance)} = ${num(sd)}`),
    ], { value: sd });
  }
  return null;
}

/* ----------------------------- probability ----------------------------- */

function fracText(n, d) {
  const r = R.rat(BigInt(n), BigInt(d));
  return r.d === 1n ? String(r.n) : `${r.n}/${r.d}`;
}

function probability(text) {
  const s = clean(text).toLowerCase();
  if (!/probabilit|chance|odds|expected value|expected\s+(?:number\s+of\s+)?rolls|how many ways|combinations?|permutations?|choose|arrange/.test(s)) return null;

  // nPr direct phrasing.
  let m = s.match(/permutations?\s+of\s+(\d+)\s+(?:items?|objects?|things?)?\s*(?:taken|chosen|selected|picked)\s+(\d+)\s+at\s+a\s+time/);
  if (m) {
    const n = Number(m[1]);
    const k = Number(m[2]);
    const v = permutation(n, k);
    return result('Probability', String(v), [
      step('Use the permutation formula', 'P(n, k) = n! / (n-k)!'),
      step('Substitute', `P(${n}, ${k}) = ${n}! / ${n - k}! = ${v}`),
    ], { value: v });
  }
  m = s.match(/(?:how many ways (?:can|to) (?:choose|select|pick)|combinations? of)\s+(\d+)\s+(?:from|out of|among)\s+(\d+)/);
  if (m) {
    const k = Number(m[1]);
    const n = Number(m[2]);
    const v = combination(n, k);
    return result('Probability', String(v), [
      step('Use the combination formula', 'C(n, k) = n! / (k!(n-k)!)'),
      step('Substitute', `C(${n}, ${k}) = ${n}! / (${k}! × ${n - k}!) = ${v}`),
    ], { value: v });
  }
  m = s.match(/(?:how many ways (?:can|to) (?:arrange|order|line up)|permutations? of)\s+(\d+)/);
  if (m) {
    const n = Number(m[1]);
    const v = permutation(n, n);
    return result('Probability', String(v), [
      step('Use the permutation formula', 'P(n, n) = n!'),
      step('Compute', `${n}! = ${v}`),
    ], { value: v });
  }
  m = s.match(/choose\s+(\d+)\s+(?:from|out of|among)\s+(\d+)/);
  if (m) {
    const k = Number(m[1]);
    const n = Number(m[2]);
    const v = combination(n, k);
    return result('Probability', String(v), [step('Use C(n, k)', `C(${n}, ${k}) = ${v}`)], { value: v });
  }

  // Expected number of rolls until the cumulative sum reaches a target.
  if (/expected\s+(?:number\s+of\s+)?rolls/.test(s) && /die|dice|rolls?/.test(s)) {
    const sideWords = { four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 };
    let sides = 6;
    const sidesNum = s.match(/(\d+)-sided/);
    if (sidesNum) sides = Number(sidesNum[1]);
    else for (const [w, v] of Object.entries(sideWords)) if (s.includes(`${w}-sided`) || s.includes(`${w} sided`)) sides = v;
    let target = null;
    const tm = s.match(/(?:greater than or equal to|at least|reach(?:es|ing)?|>=)\s*(\d+)/) || s.match(/(?:until|when)[^.]*?(?:sum|total)[^.]*?(\d+)/);
    if (tm) {
      target = Number(tm[1]);
    } else {
      const tm2 = s.match(/(?:exceeds?|greater than|more than|above)\s*(\d+)/);
      if (tm2) target = Number(tm2[1]) + 1;
    }
    if (target != null && target >= 1 && target <= 200 && sides >= 2) {
      const F = [R.ZERO];
      for (let n = 1; n <= target; n++) {
        let sum = R.ZERO;
        for (let face = 1; face <= sides; face++) {
          sum = R.add(sum, n - face > 0 ? F[n - face] : R.ZERO);
        }
        F[n] = R.add(R.ONE, R.div(sum, R.rat(BigInt(sides), 1n)));
      }
      const ans = F[target];
      const shown = F.slice(1, Math.min(target, 12) + 1).map((v, i) => `f(${i + 1}) = ${fmt(v)}`).join(', ');
      const steps = [
        step('Model the remaining amount', `Let f(n) be the expected rolls still needed to reach a total of at least ${target} when n more is needed. One roll is always spent, then the needed amount drops by the face rolled.`),
        step('Use the recurrence', `f(0) = 0 and f(n) = 1 + (1/${sides})·Σ f(max(n − face, 0)) over faces 1…${sides}.`),
        step('Compute the values', shown + (target > 12 ? ', …' : '')),
        step('Answer', `Expected rolls = ${fmt(ans)} ≈ ${num(R.toNumber(ans))}`),
      ];
      return result('Probability', fmt(ans), steps, { value: R.toNumber(ans) });
    }
  }

  // Expected value of a fair die.
  if (/expected value/.test(s) && /die|dice/.test(s)) {
    const wordNums = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    let dice = 1;
    const dm = s.match(/(\d+|one|two|three|four|five|six)\s+(?:dice|die)\b/) || s.match(/\b(two|three|four|five|six)\s+dice\b/);
    if (dm) dice = /^\d+$/.test(dm[1]) ? Number(dm[1]) : (wordNums[dm[1]] || 1);
    const val = 3.5 * dice;
    return result('Probability', `${num(val)}`, [
      step('Expected value of one die', '(1+2+3+4+5+6)/6 = 3.5'),
      step(dice === 1 ? 'Use it directly' : `Add the expectations for ${dice} dice`, dice === 1 ? 'E = 3.5' : `${dice} × 3.5 = ${num(val)}`),
    ], { value: val });
  }

  // Dice.
  if (/die|dice|rolling|roll/.test(s)) {
    const two = /two dice|2 dice|pair of dice|both dice/.test(s);
    const dieCount = two ? 2 : 1;

    // "At least one six" does not always use the word "rolling".
    const faceWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const atLeast = s.match(/at least\s+(?:one|a)\s+(\d+|one|two|three|four|five|six)/);
    if (atLeast) {
      const face = Number(atLeast[1]) || faceWords[atLeast[1]];
      const total = 6 ** dieCount;
      const complement = 5 ** dieCount;
      const favorable = total - complement;
      return result('Probability', fracText(favorable, total), [
        step('Use the complement', `P(at least one ${face}) = 1 - P(no ${face})`),
        step('Count the complement', `Each die avoids ${face} with probability 5/6, so P(no ${face}) = ${fracText(complement, total)}.`),
        step('Subtract', `1 - ${fracText(complement, total)} = ${fracText(favorable, total)}`),
      ], { value: favorable / total });
    }

    const target = s.match(/(?:rolling|roll(?:ing)?|getting)\s+(?:an|a)?\s*(\d+|sum of \d+|doubles|even|odd)/);
    if (target) {
      const what = target[1];
      if (/^sum of (\d+)$/.test(what)) {
        const sumTarget = Number(what.match(/(\d+)/)[1]);
        if (!two) {
          const favorable = sumTarget >= 1 && sumTarget <= 6 ? 1 : 0;
          return result('Probability', fracText(favorable, 6), [
            step('Check possible values', `A single die shows 1 to 6, so a sum of ${sumTarget} is ${favorable ? 'possible' : 'impossible'}.`),
            step('Write the probability', `${favorable}/6 = ${fracText(favorable, 6)}`),
          ], { value: favorable / 6 });
        }
        const countFavorable = countDiceSums(sumTarget);
        const total = 36;
        return result('Probability', fracText(countFavorable, total), [
          step('Count the total outcomes', 'Two fair dice give 6 × 6 = 36 equally likely outcomes.'),
          step('Count favorable outcomes', `${countFavorable} ordered pairs sum to ${sumTarget}.`),
          step('Write the probability', `${countFavorable}/${total} = ${fracText(countFavorable, total)}`),
        ], { value: countFavorable / total });
      }
      if (what === 'doubles') {
        return result('Probability', '1/6', [
          step('Count the total outcomes', 'Two dice give 36 ordered outcomes.'),
          step('Count doubles', 'There are 6 doubles: 1-1, 2-2, 3-3, 4-4, 5-5 and 6-6.'),
          step('Write the probability', '6/36 = 1/6'),
        ], { value: 1 / 6 });
      }
      if (/even|odd/.test(what)) {
        const favorable = 3;
        return result('Probability', '1/2', [
          step('Count favorable faces', `${what === 'even' ? '2, 4, 6' : '1, 3, 5'} are ${favorable} of 6 faces.`),
          step('Write the probability', `${favorable}/6 = 1/2`),
        ], { value: 0.5 });
      }
      const face = Number((what.match(/(\d+)/) || [])[1]);
      if (face >= 1 && face <= 6) {
        if (two) {
          // "Rolling a 6 with two dice" means at least one 6.
          const total = 36;
          const favorable = 36 - 25;
          return result('Probability', fracText(favorable, total), [
            step('Interpret the event', `With two dice, "rolling a ${face}" means at least one die shows ${face}.`),
            step('Use the complement', `P(at least one ${face}) = 1 - (5/6)² = 1 - 25/36`),
            step('Write the probability', fracText(favorable, total)),
          ], { value: favorable / total });
        }
        return result('Probability', '1/6', [
          step('Count the total outcomes', 'A fair die has 6 equally likely faces.'),
          step('Count favorable outcomes', `Only the face ${face} is favorable.`),
          step('Write the probability', `1/6`),
        ], { value: 1 / 6 });
      }
      // A face value outside 1..6 is impossible on a single die.
      return result('Probability', '0', [
        step('Check the possible values', `A single die can only show 1 to 6, so rolling a ${face} is impossible.`),
        step('Write the probability', '0/6 = 0'),
      ], { value: 0 });
    }
  }

  // Coins.
  if (/coin|flip|toss/.test(s)) {
    const headWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const wordDigits = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
    const cs = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => wordDigits[w])
      .replace(/\btwice\b/g, '2').replace(/\bthrice\b/g, '3').replace(/\bonce\b/g, '1');
    // "At least" and "at most" must be handled before the exact-count pattern,
    // otherwise "at least 1 head" is silently read as "exactly 1 head".
    const atLeast = cs.match(/at least\s+(\d+|one|two|three|four|five|six)\s+heads?\s+(?:in|out of|from)\s+(\d+)/);
    if (atLeast) {
      const k = Number(atLeast[1]) || headWords[atLeast[1]];
      const n = Number(atLeast[2]);
      let favorable = 0;
      for (let i = k; i <= n; i++) favorable += combination(n, i);
      const total = 2 ** n;
      return result('Probability', fracText(favorable, total), [
        step('Count the total outcomes', `2^${n} = ${total}`),
        step('Add favorable counts', `Σ C(${n}, i) for i = ${k}…${n} = ${favorable}`),
        step('Write the probability', `${favorable}/${total} = ${fracText(favorable, total)}`),
      ], { value: favorable / total });
    }
    const atMost = cs.match(/at most\s+(\d+|one|two|three|four|five|six)\s+heads?\s+(?:in|out of|from)\s+(\d+)/);
    if (atMost) {
      const k = Number(atMost[1]) || headWords[atMost[1]];
      const n = Number(atMost[2]);
      let favorable = 0;
      for (let i = 0; i <= k; i++) favorable += combination(n, i);
      const total = 2 ** n;
      return result('Probability', fracText(favorable, total), [
        step('Count the total outcomes', `2^${n} = ${total}`),
        step('Add favorable counts', `Σ C(${n}, i) for i = 0…${k} = ${favorable}`),
        step('Write the probability', `${favorable}/${total} = ${fracText(favorable, total)}`),
      ], { value: favorable / total });
    }
    const exact = cs.match(/(?:exactly\s+)?(\d+)\s+heads?\s+(?:in|out of|from)\s+(\d+)\s+(?:coin\s+)?(?:flips?|tosses?)/);
    if (exact) {
      const k = Number(exact[1]);
      const n = Number(exact[2]);
      const favorable = combination(n, k);
      const total = 2 ** n;
      return result('Probability', fracText(favorable, total), [
        step('Count the total outcomes', `2^${n} = ${total}`),
        step('Count the favorable outcomes', `C(${n}, ${k}) = ${favorable}`),
        step('Write the probability', `${favorable}/${total} = ${fracText(favorable, total)}`),
      ], { value: favorable / total });
    }
    if (/heads?|tails?/.test(s)) {
      const nMatch = cs.match(/(\d+)\s+(?:flips?|flipped|tosses?|tossed|coins?|times)\b/) || cs.match(/(?:flips?|flipped|tosses?|tossed)\s+(?:a\s+)?(?:coin\s+)?(\d+)\b/);
      const n = nMatch ? Number(nMatch[1]) : 1;
      if (/at least one/.test(s)) {
        const favorable = 2 ** n - 1;
        return result('Probability', fracText(favorable, 2 ** n), [
          step('Use the complement', `P(at least one head) = 1 - P(all tails)`),
          step('Compute', `1 - 1/${2 ** n} = ${fracText(favorable, 2 ** n)}`),
        ], { value: favorable / 2 ** n });
      }
      const allMatch = s.match(/all\s+(heads?|tails?)/) || s.match(/both\s+heads?/) || s.match(/every\s+(?:flip|toss)[^.]*?\bheads?\b/) || s.match(/every\s+(?:flip|toss)[^.]*?\btails?\b/);
      if (allMatch) {
        const which = /tails?/.test(allMatch[0]) ? 'tails' : 'heads';
        return result('Probability', fracText(1, 2 ** n), [
          step('Count the total outcomes', `${n} flips give 2^${n} = ${2 ** n} equally likely sequences.`),
          step('Count the favorable outcomes', `Only 1 sequence has ${which} on every flip.`),
          step('Write the probability', `1/${2 ** n} = ${fracText(1, 2 ** n)}`),
        ], { value: 1 / (2 ** n) });
      }
      return result('Probability', '1/2', [step('A fair coin has two equally likely outcomes', 'P(heads) = 1/2')], { value: 0.5 });
    }
  }

  // Cards.
  if (/\bcard|\bdeck\b|\b(?:hearts?|diamonds?|spades?|clubs?|aces?|jacks?|queens?|kings?|face\s+cards?)\b/.test(s)) {
    const deck = 52;
    const rankCounts = {
      ace: 4, aces: 4, king: 4, kings: 4, queen: 4, queens: 4, jack: 4, jacks: 4,
      heart: 13, hearts: 13, diamond: 13, diamonds: 13, spade: 13, spades: 13,
      club: 13, clubs: 13, 'face card': 12, 'face cards': 12,
      'red card': 26, 'red cards': 26, 'black card': 26, 'black cards': 26,
    };
    if (/\bking\s+of\s+hearts\b/.test(s)) return cardResult('the king of hearts', 1, deck);
    // Two or more cards drawn without replacement.  The count can precede the
    // cards directly ("two hearts") or the word "cards" ("three cards ... all
    // aces").
    const countWords = { two: 2, three: 3, four: 4, five: 5, 2: 2, 3: 3, 4: 4, 5: 5 };
    const kMatch = s.match(/\b(two|three|four|five|[2-5])\b/);
    if (kMatch && countWords[kMatch[1]]) {
      const k = countWords[kMatch[1]];
      const tail = s.slice(kMatch.index + kMatch[0].length);
      const targetMatch = tail.match(/\b(hearts?|aces?|kings?|queens?|jacks?|diamonds?|spades?|clubs?|red\s+cards?|black\s+cards?|face\s+cards?)\b/);
      if (targetMatch) {
        const target = targetMatch[1].replace(/\s+/g, ' ');
        const c = rankCounts[target];
        if (c) {
          if (k > c) {
            return result('Probability', '0', [
              step('Check the available cards', `There are only ${c} ${target} in a deck, so drawing ${k} of them is impossible.`),
              step('Write the probability', '0'),
            ], { value: 0 });
          }
          const favorable = combination(c, k);
          const total = combination(deck, k);
          return result('Probability', fracText(favorable, total), [
            step('Count the favorable draws', `C(${c}, ${k}) = ${favorable} ways to choose ${k} ${target}.`),
            step('Count all draws', `C(${deck}, ${k}) = ${total} ways to choose ${k} cards.`),
            step('Divide', `${favorable}/${total} = ${fracText(favorable, total)}`),
          ], { value: favorable / total });
        }
      }
    }
    let notMatch = s.match(/\bnot\s+(?:drawing|picking|getting|selecting)\s+(?:an|a)?\s*(\w+)/) ||
      s.match(/\bnot\s+(?:an|a)\s+(\w+)/);
    if (notMatch) {
      const rank = notMatch[1].replace(/s$/, '');
      const bad = rankCounts[rank];
      if (bad) return cardResult(`not a ${rank}`, deck - bad, deck);
    }
    if (/\baces?\b/.test(s)) return cardResult('aces', 4, deck);
    if (/\bhearts?\b/.test(s)) return cardResult('hearts', 13, deck);
    if (/\bdiamonds?\b/.test(s)) return cardResult('diamonds', 13, deck);
    if (/\bspades?\b/.test(s)) return cardResult('spades', 13, deck);
    if (/\bclubs?\b/.test(s)) return cardResult('clubs', 13, deck);
    if (/\bkings?\b/.test(s)) return cardResult('kings', 4, deck);
    if (/\bqueens?\b/.test(s)) return cardResult('queens', 4, deck);
    if (/\bjacks?\b/.test(s)) return cardResult('jacks', 4, deck);
    if (/\bface\s+cards?\b/.test(s)) return cardResult('face cards', 12, deck);
    if (/\bred\s+cards?\b/.test(s)) return cardResult('red cards', 26, deck);
    if (/\bblack\s+cards?\b/.test(s)) return cardResult('black cards', 26, deck);
  }

  // Balls / marbles with counts.
  const colorCounts = [...s.matchAll(/(\d+)\s+(red|blue|green|yellow|white|black|orange|purple|pink)\b/g)];
  if (colorCounts.length) {
    const counts = {};
    for (const m2 of colorCounts) counts[m2[2]] = (counts[m2[2]] || 0) + Number(m2[1]);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const wanted = Object.keys(counts).find((c) => new RegExp(`\\b${c}\\b`).test(s.replace(/\d+\s+/g, '')));
    const chosen = s.match(/(?:probability|chance) of (?:drawing|picking|getting|selecting)\s+(?:an|a)?\s*(\w+)/);
    const color = chosen ? chosen[1] : wanted;
    if (color && counts[color]) {
      const twoDraws = /two|2\s+(?:draws|balls|marbles)/.test(s);
      if (twoDraws && /same|both|two/.test(s)) {
        const c = counts[color];
        const p1 = c / total;
        const p2 = (c - 1) / (total - 1);
        return result('Probability', fracText(c, total) + ' × ' + fracText(c - 1, total - 1), [
          step('First draw', `${c}/${total}`),
          step('Second draw without replacement', `${c - 1}/${total - 1}`),
          step('Multiply', `${fracText(c, total)} × ${fracText(c - 1, total - 1)} = ${fracText(c * (c - 1), total * (total - 1))}`),
        ], { value: p1 * p2 });
      }
      return result('Probability', fracText(counts[color], total), [
        step('Count favorable outcomes', `${counts[color]} ${color}`),
        step('Count total outcomes', `${total} in total`),
        step('Write the probability', `${counts[color]}/${total} = ${fracText(counts[color], total)}`),
      ], { value: counts[color] / total });
    }
  }

  // Binomial with explicit p.
  m = s.match(/(?:exactly\s+)?(\d+)\s+(?:successes?|wins?)\s+(?:in|out of)\s+(\d+)\s+(?:trials?|attempts?)[^0-9]*?(?:p\s*=\s*)?(\d+(?:\.\d+)?)\s*%?/);
  if (m && /binomial|trials?|probability/.test(s)) {
    const k = Number(m[1]);
    const n = Number(m[2]);
    let p = Number(m[3]);
    if (p > 1) p /= 100;
    const q = 1 - p;
    const v = combination(n, k) * p ** k * q ** (n - k);
    return result('Probability', num(v), [
      step('Use the binomial formula', 'P(X = k) = C(n,k) p^k (1-p)^(n-k)'),
      step('Substitute', `C(${n}, ${k}) × ${num(p)}^${k} × ${num(q)}^${n - k}`),
      step('Compute', num(v)),
    ], { value: v });
  }

  return fail('I can handle dice, coins, cards, colored balls, combinations, permutations and binomial probabilities. Rephrase the event with its counts.', { topic: 'Probability' });
}

function cardResult(what, favorable, total) {
  return result('Probability', fracText(favorable, total), [
    step('Count the total cards', `${total}`),
    step('Count favorable cards', `${favorable} ${what}`),
    step('Write the probability', `${favorable}/${total} = ${fracText(favorable, total)}`),
  ], { value: favorable / total });
}

function combination(n, k) {
  if (k < 0 || k > n) return 0;
  let v = 1;
  for (let i = 0; i < k; i++) v = (v * (n - i)) / (i + 1);
  return Math.round(v);
}

function permutation(n, k) {
  if (k < 0 || k > n) return 0;
  let v = 1;
  for (let i = 0; i < k; i++) v *= n - i;
  return v;
}

function countDiceSums(target) {
  let count = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b === target) count++;
  return count;
}

/* ------------------------------- matrices ------------------------------- */

function parseMatrixRows(text) {
  const s = clean(text);
  const matrices = [];
  // Outer groups such as [[1,2],[3,4]] (one or more matrices).
  const groups = [...s.matchAll(/\[\s*\[[^\[\]]*\]\s*(?:,\s*\[[^\[\]]*\]\s*)+\]/g)];
  for (const g of groups) {
    const rows = [...g[0].matchAll(/\[([^\[\]]*)\]/g)]
      .map((r) => (r[1].match(/-?\d+(?:\.\d+)?/g) || []).map(Number))
      .filter((r) => r.length);
    if (rows.length >= 1 && rows.every((r) => r.length === rows[0].length)) matrices.push(rows);
  }
  if (matrices.length) return matrices;
  // Semicolon form: "matrix [1 2; 3 4]"
  const semi = s.match(/\[\s*([^\[\]]*;[^\[\]]*)\]/);
  if (semi) {
    const rows = semi[1].split(';').map((r) => (r.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)).filter((r) => r.length);
    if (rows.length >= 2 && rows.every((r) => r.length === rows[0].length)) { matrices.push(rows); return matrices; }
  }
  // "matrix 1 2, 3 4" fallback
  const m = s.match(/(?:matrix|matrices)\s+([\d\s,;-]+)$/i);
  if (m) {
    const rows = m[1].split(';').map((r) => (r.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)).filter((r) => r.length);
    if (rows.length >= 2 && rows.every((r) => r.length === rows[0].length)) matrices.push(rows);
  }
  return matrices;
}

function matText(m) {
  return '[' + m.map((row) => '[' + row.map(num).join(', ') + ']').join(', ') + ']';
}

function det2(m) {
  return m[0][0] * m[1][1] - m[0][1] * m[1][0];
}

function det3(m) {
  return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
    + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
}

function determinant(m) {
  if (m.length === 1 && m[0].length === 1) return m[0][0];
  if (m.length === 2 && m[0].length === 2) return det2(m);
  if (m.length === 3 && m[0].length === 3) return det3(m);
  return null;
}

function matrixSolve(text) {
  if (!/matrix|matrices|determinant|\bdet\b|inverse|transpose|multiply|product|rank|scalar|scale|add|subtract|sum|plus|minus/.test(text.toLowerCase())) return null;
  const matrices = parseMatrixRows(text);
  if (!matrices.length) return null;
  const m = matrices[0];
  const s = clean(text).toLowerCase();

  if (/determinant|\bdet\b/.test(s)) {
    const d = determinant(m);
    if (d == null) return fail('Determinants here are supported for 2×2 and 3×3 matrices.', { topic: 'Matrices' });
    const steps = [step('Write the matrix', matText(m))];
    if (m.length === 2) {
      steps.push(step('Use ad - bc', `${m[0][0]}×${m[1][1]} - ${m[0][1]}×${m[1][0]}`));
      steps.push(step('Compute', `${num(d)}`));
    } else {
      steps.push(step('Expand along the first row', `a(ei - fh) - b(di - fg) + c(dh - eg)`));
      steps.push(step('Substitute', `${m[0][0]}(${m[1][1]}×${m[2][2]} - ${m[1][2]}×${m[2][1]}) - ${m[0][1]}(${m[1][0]}×${m[2][2]} - ${m[1][2]}×${m[2][0]}) + ${m[0][2]}(${m[1][0]}×${m[2][1]} - ${m[1][1]}×${m[2][0]})`));
      steps.push(step('Compute', `${num(d)}`));
    }
    return result('Matrices', num(d), steps, { value: d });
  }

  if (/inverse/.test(s)) {
    if (m.length === 1) return result('Matrices', '[[1/' + num(m[0][0]) + ']]', [step('Invert a 1×1 matrix', `1/${num(m[0][0])}`)]);
    const d = determinant(m);
    if (d == null) return fail('Inverses here are supported for 2×2 and 3×3 matrices.', { topic: 'Matrices' });
    if (Math.abs(d) < 1e-12) return fail('This matrix is singular (determinant 0), so it has no inverse.', { topic: 'Matrices' });
    let inv;
    if (m.length === 2) {
      inv = [
        [m[1][1] / d, -m[0][1] / d],
        [-m[1][0] / d, m[0][0] / d],
      ];
    } else {
      inv = invert3(m, d);
    }
    const invText = matText(inv);
    return result('Matrices', invText, [
      step('Write the matrix', matText(m)),
      step('Compute the determinant', `det = ${num(d)}`),
      step('Use the adjugate formula', m.length === 2 ? 'A⁻¹ = (1/det) × [[d, -b], [-c, a]]' : 'A⁻¹ = (1/det) × adj(A)'),
      step('Compute the inverse', invText),
    ], { value: inv });
  }

  if (/transpose/.test(s)) {
    const t = m[0].map((_, j) => m.map((row) => row[j]));
    return result('Matrices', matText(t), [
      step('Write the matrix', matText(m)),
      step('Swap rows and columns', matText(t)),
    ], { value: t });
  }

  if (/multiply|product|times/.test(s)) {
    if (matrices.length < 2) return fail('Give me two matrices to multiply, for example [[1,2],[3,4]] × [[5,6],[7,8]].', { topic: 'Matrices' });
    const a = matrices[0];
    const b = matrices[1];
    if (a[0].length !== b.length) return fail(`The dimensions do not match: ${a.length}×${a[0].length} times ${b.length}×${b[0].length}.`, { topic: 'Matrices' });
    const out = a.map((row) => b[0].map((_, j) => row.reduce((sum, x, k) => sum + x * b[k][j], 0)));
    return result('Matrices', matText(out), [
      step('Check the dimensions', `${a.length}×${a[0].length} × ${b.length}×${b[0].length} → ${out.length}×${out[0].length}`),
      step('Multiply rows by columns', 'Each entry is the dot product of a row of A and a column of B.'),
      step('Result', matText(out)),
    ], { value: out });
  }

  if (/add|sum|plus|\+/.test(s) && matrices.length >= 2) {
    const a = matrices[0];
    const b = matrices[1];
    if (a.length !== b.length || a[0].length !== b[0].length) return fail('Matrices must have the same dimensions to add.', { topic: 'Matrices' });
    const out = a.map((row, i) => row.map((x, j) => x + b[i][j]));
    return result('Matrices', matText(out), [step('Add corresponding entries', matText(out))], { value: out });
  }

  if (/subtract|minus|-/.test(s) && matrices.length >= 2) {
    const a = matrices[0];
    const b = matrices[1];
    if (a.length !== b.length || a[0].length !== b[0].length) return fail('Matrices must have the same dimensions to subtract.', { topic: 'Matrices' });
    const out = a.map((row, i) => row.map((x, j) => x - b[i][j]));
    return result('Matrices', matText(out), [step('Subtract corresponding entries', matText(out))], { value: out });
  }

  if (/\brank\b/.test(s)) {
    const rank = matrixRank(m);
    return result('Matrices', String(rank), [
      step('Row-reduce the matrix', 'Perform Gaussian elimination.'),
      step('Count nonzero rows', `rank = ${rank}`),
    ], { value: rank });
  }

  if (/scalar|scale|\d+\s*(?:times|×)/.test(s)) {
    const k = Number(
      ((s.match(/(-?\d+(?:\.\d+)?)\s*(?:times|×)/) || [])[1]) ||
      ((s.match(/\bscale\b.*?\bby\s*(-?\d+(?:\.\d+)?)/) || [])[1])
    );
    if (Number.isFinite(k)) {
      const out = m.map((row) => row.map((x) => x * k));
      return result('Matrices', matText(out), [step('Multiply every entry by ' + num(k), matText(out))], { value: out });
    }
  }

  return fail('Tell me the matrix operation: determinant, inverse, transpose, multiply, add, subtract, rank or scalar multiply.', { topic: 'Matrices' });
}

function invert3(m, d) {
  const c = (r, col) => {
    const rows = [0, 1, 2].filter((x) => x !== r);
    const cols = [0, 1, 2].filter((x) => x !== col);
    return m[rows[0]][cols[0]] * m[rows[1]][cols[1]] - m[rows[0]][cols[1]] * m[rows[1]][cols[0]];
  };
  const cof = [
    [c(0, 0), -c(0, 1), c(0, 2)],
    [-c(1, 0), c(1, 1), -c(1, 2)],
    [c(2, 0), -c(2, 1), c(2, 2)],
  ];
  const adj = cof[0].map((_, j) => cof.map((row) => row[j]));
  return adj.map((row) => row.map((x) => x / d));
}

function matrixRank(m) {
  const a = m.map((row) => row.slice());
  let rank = 0;
  const rows = a.length;
  const cols = a[0].length;
  for (let col = 0; col < cols && rank < rows; col++) {
    let pivot = rank;
    while (pivot < rows && Math.abs(a[pivot][col]) < 1e-12) pivot++;
    if (pivot === rows) continue;
    [a[rank], a[pivot]] = [a[pivot], a[rank]];
    const pv = a[rank][col];
    for (let j = col; j < cols; j++) a[rank][j] /= pv;
    for (let r = 0; r < rows; r++) {
      if (r === rank) continue;
      const f = a[r][col];
      for (let j = col; j < cols; j++) a[r][j] -= f * a[rank][j];
    }
    rank++;
  }
  return rank;
}

module.exports = {
  stats, probability, matrixSolve,
  parseMatrixRows, determinant, matText, combination, permutation,
};
