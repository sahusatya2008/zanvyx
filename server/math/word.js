'use strict';
/*
 * Natural-language word problems.  Each handler recognises a well-defined
 * situation, extracts the quantities, writes the equation or formula and
 * solves it.  When the situation is ambiguous the handler declines instead of
 * inventing an answer.
 */

const R = require('./rational');
const { fmt, clean, step, result, fail, solveEquation, solveLinearSystem } = require('./solvers');

const num = (v) => (typeof v === 'number' ? R.formatNumber(v) : fmt(v));

function numberWord(s) {
  const small = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
    eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  };
  return String(s || '').replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/gi, (w) => String(small[w.toLowerCase()] ?? w));
}

function unitsOf(timeUnit) {
  if (/hour|hr|h\b/i.test(timeUnit)) return 'hours';
  if (/minute|min/i.test(timeUnit)) return 'minutes';
  if (/second|sec/i.test(timeUnit)) return 'seconds';
  if (/day/i.test(timeUnit)) return 'days';
  return 'hours';
}

function distanceRateTime(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/(?:travel|drive|ride|run|walk|fly|journey|trip|speed|distance|goes|going|went|move|moves|cover|covers)/.test(s)) return null;
  const speedMentions = (s.match(/(\d+(?:\.\d+)?)\s*(?:km\s*\/\s*h|mph|miles?\s*per\s*hour)/gi) || []).length;
  if (speedMentions >= 2 && /(?:first|next|then|finally|remaining|segment|rest stop|roadwork)/.test(s)) return null;
  const speed = s.match(/(\d+(?:\.\d+)?)\s*(km\s*\/\s*h|km\s*per\s*hour|kilomet(?:er|re)s?\s*per\s*hour|mph|miles?\s*per\s*hour|m\s*\/\s*s|meters?\s*per\s*second|metres?\s*per\s*second)/i);
  let time = s.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?|days?)/i);
  const compositeDur = s.match(/(\d+(?:\.\d+)?)\s*hours?\s*(?:and|,)?\s*(\d+(?:\.\d+)?)\s*minutes?/i);
  if (compositeDur) {
    time = [compositeDur[0], String(Number(compositeDur[1]) + Number(compositeDur[2]) / 60), 'hours'];
  }
  // Remove the speed phrase before looking for a distance.
  const withoutSpeed = speed ? s.replace(speed[0], ' ') : s;
  const dist = withoutSpeed.match(/(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|miles?|mi|m|meters?|metres?|feet|ft)/i);
  const asksDistance = /how far|what distance|distance (?:travelled|traveled|covered)/.test(s);
  const asksTime = /how long|what time|time (?:taken|needed)/.test(s);
  const asksSpeed = /what speed|how fast|average speed|speed of|\bspeed\b/.test(s);

  if (speed && time && (asksDistance || !dist)) {
    const r = Number(speed[1]);
    const t = Number(time[1]);
    let minutes = t;
    if (/minute|min/i.test(time[2])) minutes = t / 60;
    if (/second|sec/i.test(time[2])) minutes = t / 3600;
    if (/day/i.test(time[2])) minutes = t * 24;
    const unit = /mph|miles?\s*per\s*hour/i.test(speed[2]) ? 'miles' : /m\/s|meters?\s*per\s*second|metres?\s*per\s*second/i.test(speed[2]) ? 'metres' : 'kilometres';
    const d = r * minutes;
    return result('Word problem', `${num(d)} ${unit}`, [
      step('Identify the formula', 'distance = speed × time'),
      step('Substitute', `d = ${num(r)} × ${num(minutes)}`),
      step('Compute', `${num(d)} ${unit}`),
    ], { value: d });
  }
  if (dist && time && asksDistance && !speed) {
    // Same-speed proportionality: "180 km in 2.5 hours; how far in 4 hours?"
    const toHours = (val, unit) => (/min/i.test(unit) ? val / 60 : /sec/i.test(unit) ? val / 3600 : /day/i.test(unit) ? val * 24 : val);
    const allTimes = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?|days?)/gi)]
      .map((mm) => ({ val: Number(mm[1]), unit: mm[2], hours: toHours(Number(mm[1]), mm[2]) }));
    const targetM = s.match(/how far[^.]*?\bin\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?|days?)/i);
    const t2 = targetM ? toHours(Number(targetM[1]), targetM[2]) : (allTimes.length >= 2 ? allTimes[1].hours : null);
    if (t2 != null && allTimes.length >= 1) {
      const d1 = Number(dist[1]);
      const unit = /^(?:km|kilomet)/i.test(dist[2]) ? 'km' : /^(?:miles?|mi)$/i.test(dist[2]) ? 'miles' : 'metres';
      const spd = d1 / allTimes[0].hours;
      const d2 = spd * t2;
      return result('Word problem', `${num(d2)} ${unit}`, [
        step('Find the average speed', `${num(d1)} ${unit} / ${num(allTimes[0].val)} ${allTimes[0].unit} = ${num(spd)} ${unit} per hour`),
        step('Use the same speed for the new time', `${num(spd)} × ${num(t2)} = ${num(d2)} ${unit}`),
      ], { value: d2 });
    }
  }
  if (dist && time && asksTime && /same/.test(s)) {
    const toHours2 = (val, unit) => (/min/i.test(unit) ? val / 60 : /sec/i.test(unit) ? val / 3600 : /day/i.test(unit) ? val * 24 : val);
    const allDists = [...withoutSpeed.matchAll(/(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|miles?|mi|m|meters?|metres?|feet|ft)/gi)].map((mm) => Number(mm[1]));
    if (allDists.length >= 2) {
      const t1 = toHours2(Number(time[1]), time[2]);
      const d1 = allDists[0];
      const d2 = allDists[1];
      const t = (d2 / d1) * t1;
      return result('Word problem', `${num(t)} hours`, [
        step('Use the same speed', `Time scales with distance: ${num(d2)} / ${num(d1)} × ${num(t1)} hours`),
        step('Compute', `${num(t)} hours`),
      ], { value: t });
    }
  }
  if (dist && time && asksSpeed) {
    const d = Number(dist[1]);
    const t = Number(time[1]);
    const distanceUnit = /^(?:km|kilomet)/i.test(dist[2]) ? 'km'
      : /^(?:miles?|mi)$/i.test(dist[2]) ? 'miles'
        : 'metres';
    let r;
    let unit;
    if (distanceUnit === 'metres' && /second|sec/i.test(time[2])) {
      r = d / t;
      unit = 'm/s';
    } else {
      let hours = t;
      if (/minute|min/i.test(time[2])) hours = t / 60;
      if (/second|sec/i.test(time[2])) hours = t / 3600;
      r = d / hours;
      unit = distanceUnit === 'km' ? 'km/h' : distanceUnit === 'miles' ? 'mph' : 'metres per hour';
    }
    return result('Word problem', `${num(r)} ${unit}`, [
      step('Identify the formula', 'speed = distance / time'),
      step('Substitute', `r = ${num(d)} ${distanceUnit} / ${num(t)} ${time[2]}`),
      step('Compute', `${num(r)} ${unit}`),
    ], { value: r });
  }
  if (dist && speed && asksTime) {
    const d = Number(dist[1]);
    const r = Number(speed[1]);
    const t = d / r;
    return result('Word problem', `${num(t)} hours`, [
      step('Identify the formula', 'time = distance / speed'),
      step('Substitute', `t = ${num(d)} / ${num(r)}`),
      step('Compute', `${num(t)} hours`),
    ], { value: t });
  }
  if (dist && time && /average speed|speed/.test(s)) {
    const d = Number(dist[1]);
    const t = Number(time[1]);
    const r = d / t;
    return result('Word problem', `${num(r)} per hour`, [
      step('Use average speed', 'speed = total distance / total time'),
      step('Substitute', `${num(d)} / ${num(t)} = ${num(r)}`),
    ], { value: r });
  }
  return null;
}

function shopping(text) {
  const s = numberWord(clean(text).toLowerCase());
  // Ticket problems have their own handler; do not let the generic unit-price
  // pattern claim them and return a single ticket's price.
  if (/\btickets?\b|\badults?\b|\bchild(?:ren)?\b/.test(s)) return null;
  // Composite problems (production rates, unsold stock, conditional fees,
  // multi-part journeys) belong to the multi-step handlers; never let a
  // lone "for 4 hours" be misread as a $4 unit price.
  if (/unsold|delivery charge|bulk dispatch|per hour for \d|remaining\s+\w+\s+at\b/.test(s)) return null;
  if (/\bgst\b|\bvat\b|\btax\b/i.test(s)) return null;

  // Bulk pricing: "If 5 pens cost $40, how much do 8 pens cost?"  This must be
  // checked before the plain unit-price pattern, which would otherwise read
  // $40 as the price of one pen.
  let m = s.match(/(\d+)\s+([a-z ]+?)\s+costs?\s*(?:₹|rs\.?|\$)?\s*(\d+(?:\.\d+)?)[^.]*?(?:how much|what)\s+(?:do|will|would|does)?\s*(\d+)/);
  if (m) {
    const q1 = Number(m[1]);
    const c1 = Number(m[3]);
    const q2 = Number(m[4]);
    const unit = c1 / q1;
    const total = unit * q2;
    return result('Word problem', `$${num(total)}`, [
      step('Find the unit price', `${num(c1)} / ${q1} = ${num(unit)} per item`),
      step('Multiply by the new quantity', `${num(unit)} × ${q2} = ${num(total)}`),
    ], { value: total });
  }

  // Unit price first (after bulk pricing): "A pen costs 15 rupees, how much for 12 pens?"
  {
    const um = s.match(/(?:costs?|priced\s+at|is)\s*(?:₹|rs\.?|\$)?\s*(\d+(?:\.\d+)?)\s*(?:rupees?|dollars?|rs\.?)?[^.]*?how much[^.]*?(\d+)\s+[a-z]+/);
    if (um) {
      const price = Number(um[1]);
      const qty = Number(um[2]);
      const total = price * qty;
      return result('Word problem', `$${num(total)}`, [
        step('Identify the unit price', `${num(price)} each`),
        step('Multiply', `${num(price)} × ${qty} = ${num(total)}`),
      ], { value: total });
    }
  }

  // Plain unit price: "Sam buys 3 apples at $2 each. What is the total cost?"
  m = s.match(/(\d+)\s+([a-z ]+?)\s+(?:cost|costs|at|for)\s+\$?\s*(\d+(?:\.\d+)?)\s*(?:each|apiece|per item)?/);
  if (m && /(?:total|altogether|how much|cost)/.test(s) && !/^\s*(?:hours?|hrs?|minutes?|mins?|seconds?|days?)\b/.test(s.slice(m.index + m[0].length))) {
    const qty = Number(m[1]);
    const price = Number(m[3]);
    const total = qty * price;
    return result('Word problem', `$${num(total)}`, [
      step('Identify the unit price', `${qty} items at $${num(price)} each`),
      step('Multiply', `${qty} × ${num(price)} = ${num(total)}`),
    ], { value: total });
  }

  // Discount with the percentage first: "20% off $80", "20% discount on $80".
  m = s.match(/(\d+(?:\.\d+)?)\s*%\s+(?:discount|off)[^0-9]*\$?\s*(\d+(?:\.\d+)?)/);
  if (m) {
    const pct = Number(m[1]);
    const price = Number(m[2]);
    const discount = price * pct / 100;
    const total = price - discount;
    return result('Word problem', `$${num(total)}`, [
      step('Find the discount', `${num(pct)}% of $${num(price)} = $${num(discount)}`),
      step('Subtract from the price', `$${num(price)} - $${num(discount)} = $${num(total)}`),
    ], { value: total });
  }

  // Discount with the price first: "A shirt costs $80 with a 20% discount."
  m = s.match(/(?:costs?|priced?|marked|price)\s*(?:at|is|of)?\s*\$?\s*(\d+(?:\.\d+)?)[^.]*?(\d+(?:\.\d+)?)\s*%\s*(?:discount|off)/);
  if (!m) {
    m = s.match(/\$\s*(\d+(?:\.\d+)?)[^.]*?(\d+(?:\.\d+)?)\s*%\s*(?:discount|off)/);
  }
  if (m) {
    const price = Number(m[1]);
    const pct = Number(m[2]);
    const discount = price * pct / 100;
    const total = price - discount;
    return result('Word problem', `$${num(total)}`, [
      step('Find the discount', `${num(pct)}% of $${num(price)} = $${num(discount)}`),
      step('Subtract from the price', `$${num(price)} - $${num(discount)} = $${num(total)}`),
    ], { value: total });
  }
  return null;
}

function workProblem(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/(?:together|both|combined)/.test(s)) return null;
  if (!/(?:finish|complete|do|build|fill|paint|clean).*(?:job|work|task|pool|tank|wall|house)/.test(s)) return null;
  const times = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|days?|minutes?|mins?)/g)].map((m) => ({ value: Number(m[1]), unit: m[2] }));
  if (times.length < 2) return null;
  const [a, b] = times;
  // Convert both to the smaller unit so the arithmetic is consistent.
  const toHours = (t) => (/day/i.test(t.unit) ? t.value * 24 : /minute|min/i.test(t.unit) ? t.value / 60 : t.value);
  const ta = toHours(a);
  const tb = toHours(b);
  const together = 1 / (1 / ta + 1 / tb);
  const unit = /day/i.test(a.unit) && /day/i.test(b.unit) ? 'days' : 'hours';
  const shown = unit === 'days' ? together / 24 : together;
  return result('Word problem', `${num(shown)} ${unit}`, [
    step('Use the work formula', 'together time = 1 / (1/a + 1/b)'),
    step('Substitute', `1 / (1/${num(ta)} + 1/${num(tb)})`),
    step('Compute', `${num(shown)} ${unit}`),
  ], { value: shown });
}

function mixture(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/(\d+(?:\.\d+)?)\s*(liters?|litres?|l|ml|gallons?|cups?)\s+of\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*%\s*(?:solution|acid|sugar|salt|alcohol)?[^.]*?(?:with|and)\s+(\d+(?:\.\d+)?)\s*(liters?|litres?|l|ml|gallons?|cups?)\s+of\s+(?:a\s+)?(\d+(?:\.\d+)?)\s*%/);
  if (m) {
    const v1 = Number(m[1]);
    const p1 = Number(m[3]);
    const v2 = Number(m[4]);
    const p2 = Number(m[6]);
    const total = v1 + v2;
    const concentration = (v1 * p1 + v2 * p2) / total;
    return result('Word problem', `${num(concentration)}%`, [
      step('Find the amount of pure substance', `${num(v1)} × ${num(p1)}% + ${num(v2)} × ${num(p2)}% = ${num(v1 * p1 / 100 + v2 * p2 / 100)}`),
      step('Divide by the total volume', `${num(v1 * p1 / 100 + v2 * p2 / 100)} / ${num(total)} × 100%`),
      step('Compute', `${num(concentration)}%`),
    ], { value: concentration });
  }
  // Unknown amount first: "How many liters of 20% acid must be mixed with
  // 10 liters of 50% acid to get a 35% solution?"
  const m2 = s.match(/how\s+many\s+(liters?|litres?|l|ml|gallons?|grams?|kg)?[^.]*?(\d+(?:\.\d+)?)\s*%\s*(?:solution|acid|sugar|salt|alcohol)?[^.]*?(?:mixed\s+with|plus|add(?:ed)?(?:\s+to)?)\s+(\d+(?:\.\d+)?)\s*(liters?|litres?|l|ml|gallons?|grams?|kg)?\s*(?:of\s+)?(?:a\s+)?(\d+(?:\.\d+)?)\s*%[^.]*?(?:to\s+(?:get|make)|get|make)\s*(?:a\s+)?(\d+(?:\.\d+)?)\s*%/);
  if (m2) {
    const c1 = Number(m2[2]);
    const v2 = Number(m2[3]);
    const c2 = Number(m2[5]);
    const ct = Number(m2[6]);
    const unit = m2[1] || m2[4] || 'liters';
    if (ct !== c1 && (ct - c1) * (c2 - ct) >= 0) {
      const x = (v2 * (c2 - ct)) / (ct - c1);
      if (x > 0) {
        return result('Word problem', `${num(x)} ${unit}`, [
          step('Let the unknown amount be x', `${num(c1)}%·x + ${num(c2)}%·${num(v2)} = ${num(ct)}%·(x + ${num(v2)})`),
          step('Solve for x', `x = ${num(v2)} × (${num(c2)} − ${num(ct)}) / (${num(ct)} − ${num(c1)}) = ${num(x)} ${unit}`),
        ], { value: x });
      }
    }
  }
  // "How much 30% acid do I add to 50 liters of 10% acid to get 20%?"
  const m3 = s.match(/(\d+(?:\.\d+)?)\s*%\s*(?:solution|acid|sugar|salt|alcohol)?[^.]*?(?:add|mix|pour)[^.]*?(?:to|with|into)\s+(\d+(?:\.\d+)?)\s*(liters?|litres?|l|ml|gallons?|grams?|kg)?\s*(?:of\s+)?(?:a\s+)?(\d+(?:\.\d+)?)\s*%(?:\s*(?:solution|acid|sugar|salt|alcohol))?[^.]*?(?:get|make|to\s+(?:get|make))\s*(?:a\s+)?(\d+(?:\.\d+)?)\s*%/);
  if (m3) {
    const c1 = Number(m3[1]);
    const v2 = Number(m3[2]);
    const c2 = Number(m3[4]);
    const ct = Number(m3[5]);
    const unit = m3[3] || 'liters';
    if (ct !== c1 && (ct - c1) * (c2 - ct) >= 0) {
      const x = (v2 * (ct - c2)) / (c1 - ct);
      if (x > 0) {
        return result('Word problem', `${num(x)} ${unit}`, [
          step('Let the amount to add be x', `${num(c1)}%·x + ${num(c2)}%·${num(v2)} = ${num(ct)}%·(x + ${num(v2)})`),
          step('Solve for x', `x = ${num(v2)} × (${num(ct)} − ${num(c2)}) / (${num(c1)} − ${num(ct)}) = ${num(x)} ${unit}`),
        ], { value: x });
      }
    }
  }
  return null;
}

function consecutiveIntegers(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/sum\s+of\s+(\d+)\s+consecutive\s+(integers?|even\s+(?:integers?|numbers?)|odd\s+(?:integers?|numbers?))\s+(?:is|=|to)\s+(-?\d+)/) ||
    s.match(/(\d+)\s+consecutive\s+(integers?|even\s+(?:integers?|numbers?)|odd\s+(?:integers?|numbers?))\s+(?:whose\s+)?sum\s+(?:to|is|=)\s+(-?\d+)/);
  if (!m) return null;
  const count = Number(m[1]);
  const kind = m[2];
  const total = Number(m[3]);
  const stepSize = /even|odd/.test(kind) ? 2 : 1;
  // a + (a+step) + ... = count*a + step*count*(count-1)/2
  const a = (total - stepSize * count * (count - 1) / 2) / count;
  if (!Number.isInteger(a)) return fail('Those conditions do not give integer values.', { topic: 'Word problem' });
  const values = [];
  for (let i = 0; i < count; i++) values.push(a + i * stepSize);
  const kindLabel = /even/.test(kind) ? 'consecutive even integers' : /odd/.test(kind) ? 'consecutive odd integers' : 'consecutive integers';
  return result('Word problem', values.join(', '), [
    step('Let the first number be x', `The ${kindLabel} are x, x+${stepSize}, …, x+${stepSize * (count - 1)}.`),
    step('Write the sum', `${count}x + ${stepSize * count * (count - 1) / 2} = ${total}`),
    step('Solve for x', `x = ${num(a)}`),
    step('List the numbers', values.join(', ')),
  ], { value: values });
}

function ageProblem(text) {
  const s = numberWord(clean(text).toLowerCase());
  let m = s.match(/([a-z]+)\s+is\s+(\d+)\s+times\s+as\s+old\s+as\s+(?:his|her|the)?\s*([a-z]+)/);
  if (m && /sum/.test(s)) {
    const sumMatch = s.match(/sum\s+of\s+(?:their\s+)?ages?\s+(?:is|=|to)\s+(\d+)/) ||
      s.match(/(?:their\s+)?ages?\s+sum\s+(?:is|=|to)\s+(\d+)/);
    if (sumMatch) {
      const k = Number(m[2]);
      const total = Number(sumMatch[1]);
      const younger = total / (k + 1);
      const older = k * younger;
      return result('Word problem', `${m[3]} is ${num(younger)} and ${m[1]} is ${num(older)}`, [
        step('Assign a variable', `Let ${m[3]} = x. Then ${m[1]} = ${k}x.`),
        step('Write the sum', `x + ${k}x = ${total}`),
        step('Solve', `x = ${num(younger)}; ${m[1]} = ${num(older)}`),
      ], { value: { younger, older } });
    }
  }
  m = s.match(/([a-z]+)\s+is\s+(\d+)\s+years?\s+older\s+than\s+([a-z]+)/);
  if (m && /sum/.test(s)) {
    const diff = Number(m[2]);
    const sumMatch = s.match(/sum\s+of\s+(?:their\s+)?ages?\s+(?:is|=|to)\s+(\d+)/) ||
      s.match(/(?:their\s+)?ages?\s+sum\s+(?:is|=|to)\s+(\d+)/);
    if (sumMatch) {
      const total = Number(sumMatch[1]);
      const younger = (total - diff) / 2;
      const older = younger + diff;
      return result('Word problem', `${m[3]} is ${num(younger)} and ${m[1]} is ${num(older)}`, [
        step('Assign a variable', `Let ${m[3]} = x. Then ${m[1]} = x + ${diff}.`),
        step('Write the sum', `x + (x + ${diff}) = ${total}`),
        step('Solve', `x = ${num(younger)}; ${m[1]} = ${num(older)}`),
      ], { value: { younger, older } });
    }
  }
  // Future/past ages: "In how many years will the father be twice as old?"
  {
    const ageMatches = [...s.matchAll(/\bis\s+(\d+)(?:\s+years?\s+old)?\b/g)].map((mm) => Number(mm[1])).filter((v) => v >= 0 && v < 1000);
    const multMatch = s.match(/\b(twice|double|(\d+(?:\.\d+)?)\s+times)\b/) || s.match(/\b(\d+(?:\.\d+)?)\s+times\s+as\s+old\b/);
    if (ageMatches.length >= 2 && multMatch && /in\s+how\s+many\s+years|how\s+many\s+years|years\s+(?:from\s+now|later|ago)|when\s/.test(s)) {
      const k = /twice|double/.test(multMatch[1]) ? 2 : Number(multMatch[2] || multMatch[1]);
      const older = Math.max(ageMatches[0], ageMatches[1]);
      const younger = Math.min(ageMatches[0], ageMatches[1]);
      if (k && k !== 1) {
        const t = (older - k * younger) / (k - 1);
        if (t >= 0) {
          return result('Word problem', `${num(t)} years`, [
            step('Set up the equation', `${num(older)} + t = ${num(k)}(${num(younger)} + t)`),
            step('Solve for t', `t = ${num(t)} years`),
          ], { value: t });
        }
        return result('Word problem', `That was ${num(-t)} years ago`, [
          step('Set up the equation', `${num(older)} + t = ${num(k)}(${num(younger)} + t) with t negative for the past`),
          step('Solve for t', `t = ${num(t)}, so it happened ${num(-t)} years ago`),
        ], { value: t });
      }
    }
  }
  return null;
}

function twoNumbers(text) {
  const s = numberWord(clean(text).toLowerCase());
  let m = s.match(/(?:2|two)\s+numbers?\s+sum\s+(?:to|is|=)\s+(-?\d+)(?:\.\d+)?[^.]*?difference\s+(?:is|=|of)\s+(-?\d+)(?:\.\d+)?/)
    || s.match(/sum\s+of\s+(?:two|2)\s+numbers?\s+(?:is|=)\s+(-?\d+)[^.]*?difference\s+(?:is|=)\s+(-?\d+)/);
  if (m) {
    const sum = Number(m[1]);
    const diff = Number(m[2]);
    const a = (sum + diff) / 2;
    const b = (sum - diff) / 2;
    return result('Word problem', `${num(a)} and ${num(b)}`, [
      step('Set up equations', `x + y = ${sum}; x - y = ${diff}`),
      step('Add the equations', `2x = ${sum + diff}, so x = ${num(a)}`),
      step('Find the other number', `y = ${num(b)}`),
    ], { value: [a, b] });
  }
  m = s.match(/sum\s+of\s+(?:two|2)\s+numbers?\s+(?:is|=)\s+(-?\d+)[^.]*?(?:one|first|1)\s+(?:is|=)\s+(?:(\d+)\s+times\s+(?:the\s+)?(?:other|second)|twice\s+(?:the\s+)?(?:other|second))/);
  if (m) {
    const sum = Number(m[1]);
    const k = m[2] ? Number(m[2]) : 2;
    const b = sum / (k + 1);
    const a = sum - b;
    return result('Word problem', `${num(a)} and ${num(b)}`, [
      step('Set up equations', `x + y = ${sum}; x = ${k}y`),
      step('Substitute', `${k}y + y = ${sum}`),
      step('Solve', `y = ${num(b)}, x = ${num(a)}`),
    ], { value: [a, b] });
  }
  m = s.match(/sum\s+of\s+(?:two|2)\s+numbers?\s+(?:is|=)\s+(-?\d+)[^.]*?(?:one|first|1)\s+(?:of\s+(?:them|the\s+numbers?)\s+)?(?:is|=)\s+(-?\d+)(?!\s*times)/);
  if (m) {
    const sum = Number(m[1]);
    const one = Number(m[2]);
    const other = sum - one;
    return result('Word problem', `${num(other)}`, [
      step('Set up the relationship', `x + y = ${sum} and x = ${num(one)}`),
      step('Substitute', `${num(one)} + y = ${sum}`),
      step('Subtract to isolate the other number', `y = ${num(other)}`),
    ], { value: other });
  }
  m = s.match(/product\s+of\s+(?:the\s+)?(?:2|two)\s+numbers?\s*(?:is|=|:)?\s*(-?\d+(?:\.\d+)?)[^.]*?\bsum\s*(?:is|=|:)?\s*(-?\d+(?:\.\d+)?)/)
    || s.match(/sum\s*(?:is|=|:)?\s*(-?\d+(?:\.\d+)?)[^.]*?product\s+of\s+(?:the\s+)?(?:2|two)\s+numbers?\s*(?:is|=|:)?\s*(-?\d+(?:\.\d+)?)/);
  if (m) {
    const lowerMatch = m[0].toLowerCase();
    const productFirst = lowerMatch.indexOf('product') < lowerMatch.indexOf('sum');
    const P = Number(productFirst ? m[1] : m[2]);
    const S = Number(productFirst ? m[2] : m[1]);
    const disc = S * S - 4 * P;
    const steps = [
      step('Set up equations', `x + y = ${num(S)} and x·y = ${num(P)}`),
      step('Use the quadratic', `x and y are the roots of t² − (${num(S)})t + (${num(P)}) = 0`),
      step('Compute the discriminant', `${num(S)}² − 4(${num(P)}) = ${num(disc)}`),
    ];
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const a = (S + sq) / 2;
      const b = (S - sq) / 2;
      const exact = Number.isInteger(sq);
      steps.push(step('Solve', exact ? `The numbers are ${num(a)} and ${num(b)}.` : `√${num(disc)} is irrational, so the numbers are approximately ${num(a)} and ${num(b)}.`));
      return result('Word problem', exact ? `${num(a)} and ${num(b)}` : `≈ ${num(a)} and ≈ ${num(b)}`, steps, { value: [a, b] });
    }
    const answer = `No real numbers have sum ${num(S)} and product ${num(P)} (the discriminant ${num(disc)} is negative); the complex pair is (${num(S)} ± i√${num(-disc)})/2.`;
    steps.push(step('Conclude', answer));
    return result('Word problem', answer, steps, { value: [] });
  }
  return null;
}

function coinProblem(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/(\d+)\s+coins?[^.]*?(?:dimes?|quarters?|nickels?)[^.]*?(?:total|worth)\s+\$?\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  if (!/dimes?/.test(s) || !/quarters?/.test(s)) return null;
  const count = Number(m[1]);
  const total = Number(m[2]);
  const q = (total - 0.1 * count) / 0.15;
  const d = count - q;
  if (q < 0 || d < 0 || Math.abs(q - Math.round(q)) > 1e-9) return fail('Those coin values do not give a whole number of coins.', { topic: 'Word problem' });
  return result('Word problem', `${Math.round(q)} quarters and ${Math.round(d)} dimes`, [
    step('Let the number of quarters be q', `dimes = ${count} - q`),
    step('Write the value equation', `0.25q + 0.10(${count} - q) = ${num(total)}`),
    step('Solve', `q = ${Math.round(q)}, dimes = ${Math.round(d)}`),
  ], { value: { quarters: Math.round(q), dimes: Math.round(d) } });
}

function ticketProblem(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/tickets?/.test(s) || !/adults?/.test(s) || !/child(?:ren)?/.test(s)) return null;

  // Prices can be written "adult tickets cost $10" or "$10 for adults".
  const adultPrice = ticketPrice(s, 'adult', 'child');
  const childPrice = ticketPrice(s, 'child', 'adult');
  if (adultPrice == null || childPrice == null) return null;
  // The number of tickets may come before or after the word "tickets".
  const totalTickets = firstNumber([
    s.match(/(\d+)\s+tickets?\b/),
    s.match(/tickets?[^0-9]*?(\d+)\s+(?:were\s+)?(?:sold|total|altogether)/),
    s.match(/(?:sold|total)[^0-9]*?(\d+)\s+tickets?/),
  ]);
  const revenue = firstNumber([
    s.match(/(?:total|raised|collected|sold\s+for)[^0-9]*?(?:a\s+total\s+of\s+|an\s+amount\s+of\s+)?\$?\s*(\d+(?:\.\d+)?)/),
    s.match(/\$\s*(\d+(?:\.\d+)?)/g) ? String((s.match(/\$\s*(\d+(?:\.\d+)?)/g) || []).slice(-1)[0]).replace(/[^0-9.]/g, '') : null,
  ]);
  if (adultPrice == null || childPrice == null || totalTickets == null || revenue == null) return null;
  if (adultPrice === childPrice) return null;

  const adults = (revenue - childPrice * totalTickets) / (adultPrice - childPrice);
  const children = totalTickets - adults;
  if (!Number.isFinite(adults) || adults < 0 || children < 0 || Math.abs(adults - Math.round(adults)) > 1e-9) {
    return fail('Those ticket prices and totals do not give a whole number of tickets.', { topic: 'Word problem' });
  }
  return result('Word problem', `${Math.round(adults)} adult and ${Math.round(children)} child tickets`, [
    step('Set up equations', `a + c = ${totalTickets}; ${num(adultPrice)}a + ${num(childPrice)}c = ${num(revenue)}`),
    step('Eliminate c', `Subtract ${num(childPrice)} × (a + c) from the revenue equation.`),
    step('Solve', `a = ${Math.round(adults)}, c = ${Math.round(children)}`),
  ], { value: { adults: Math.round(adults), children: Math.round(children) } });
}

function firstNumber(matches) {
  for (const m of matches) {
    if (!m) continue;
    const value = Number(m[1] != null ? m[1] : m[0]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function ticketPrice(s, who, other) {
  const whoPlural = who === 'child' ? 'child(?:ren)?' : `${who}s?`;
  // "$10 for adults" / "$5 per child"
  let m = s.match(new RegExp(`\\$\\s*(\\d+(?:\\.\\d+)?)\\s*(?:for|per)\\s+${whoPlural}`));
  if (m) return Number(m[1]);
  // "adult tickets cost $10" (make sure the other group does not intervene)
  m = s.match(new RegExp(`${whoPlural}[^.$]{0,40}?\\$\\s*(\\d+(?:\\.\\d+)?)`));
  if (m && !new RegExp(`${whoPlural}[^.$]*${other}`).test(m[0])) return Number(m[1]);
  return null;
}

function ratioKnownPart(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/ratio\s+of\s+([a-z]+)\s+to\s+([a-z]+)\s+is\s+(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const first = m[1].replace(/s$/, '');
  const second = m[2].replace(/s$/, '');
  const p1 = Number(m[3]);
  const p2 = Number(m[4]);
  const firstGiven = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${first}s?\\b`));
  const secondGiven = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s+${second}s?\\b`));
  const askedFirst = new RegExp(`how\\s+many\\s+${first}s?\\b|number\\s+of\\s+${first}s?\\b`).test(s);
  const askedSecond = new RegExp(`how\\s+many\\s+${second}s?\\b|number\\s+of\\s+${second}s?\\b`).test(s);
  let given;
  let givenPart;
  let askedPart;
  if (askedFirst && secondGiven) {
    given = Number(secondGiven[1]);
    givenPart = p2;
    askedPart = p1;
  } else if (askedSecond && firstGiven) {
    given = Number(firstGiven[1]);
    givenPart = p1;
    askedPart = p2;
  } else {
    return null;
  }
  if (!givenPart) return null;
  const unit = given / givenPart;
  const answer = askedPart * unit;
  const askedName = askedFirst ? first : second;
  return result('Word problem', `${num(answer)} ${askedName}s`, [
    step('Use the ratio', `${first}:${second} = ${p1}:${p2}`),
    step('Find one ratio part', `${num(given)} / ${givenPart} = ${num(unit)}`),
    step('Multiply by the asked share', `${askedPart} × ${num(unit)} = ${num(answer)}`),
  ], { value: answer });
}

function mapScale(text) {
  const s = numberWord(clean(text).toLowerCase());
  const scale = s.match(/(?:scale\s*(?:is|of)?\s*)?\b1\s*:\s*(\d+)\b/);
  if (!scale || !/\b(?:map|scale)\b/.test(s)) return null;
  if (!/how\s+(?:many|much|far|long)\b|what\s+is\s+the\s+(?:actual|real)\s+distance/.test(s)) return null;
  const measured = s.match(/(\d+(?:\.\d+)?)\s*(cm|mm|km|m|inches?|in|feet|ft)\b/);
  if (!measured) return null;
  const factors = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, inch: 0.0254, inches: 0.0254, ft: 0.3048, foot: 0.3048, feet: 0.3048 };
  const mapLength = Number(measured[1]);
  const mapUnit = measured[2];
  const ask = s.match(/how\s+(?:many|much|far|long)\s+(cm|mm|km|m|inches?|in|feet|ft)\b/);
  const targetUnit = ask ? ask[1] : mapUnit;
  if (!factors[mapUnit] || !factors[targetUnit]) return null;
  const mapMetres = mapLength * factors[mapUnit];
  const realMetres = mapMetres * Number(scale[1]);
  const answer = realMetres / factors[targetUnit];
  return result('Word problem', `${num(answer)} ${targetUnit}`, [
    step('Read the scale', `1 ${mapUnit} on the map represents ${num(scale[1])} ${mapUnit} in reality.`),
    step('Multiply by the scale', `${num(mapLength)} × ${num(scale[1])} = ${num(mapLength * Number(scale[1]))} ${mapUnit}`),
    step('Convert to the asked unit', `${num(mapLength * Number(scale[1]))} ${mapUnit} = ${num(answer)} ${targetUnit}`),
  ], { value: answer });
}

function inverseProportion(text) {
  const s = numberWord(clean(text).toLowerCase());
  const nounMatch = s.match(/\b(workers?|men|women|people|machines?|pumps?|pipes?|taps?)\b/);
  if (!nounMatch) return null;
  if (!/\b(?:days?|hours?|weeks?|minutes?)\b/.test(s)) return null;
  const first = s.match(/(\d+)\s+(workers?|men|women|people|machines?|pumps?|pipes?|taps?)\b[^.]*?(?:in|takes?|take|for|within)\s*(\d+(?:\.\d+)?)\s*(days?|hours?|weeks?|minutes?)/);
  if (!first) return null;
  const noun = first[2].replace(/s$/, '');
  const questionPart = s.split(/\bhow\b/)[1] || '';
  let askedCount = null;
  const qm = questionPart.match(new RegExp(`(\\d+)\\s+${noun}s?\\b`));
  if (qm) askedCount = Number(qm[1]);
  if (!askedCount) {
    const mentions = [...s.matchAll(new RegExp(`(\\d+)\\s+${noun}s?\\b`, 'g'))];
    if (mentions.length >= 2) askedCount = Number(mentions[mentions.length - 1][1]);
  }
  if (!askedCount || askedCount === Number(first[1])) return null;
  const totalWork = Number(first[1]) * Number(first[3]);
  const answer = totalWork / askedCount;
  const unit = first[4];
  return result('Word problem', `${num(answer)} ${unit}`, [
    step('Recognise inverse proportion', 'More workers do the same job in less time, so workers × time is constant.'),
    step('Find the total work', `${first[1]} × ${num(first[3])} = ${num(totalWork)} worker-${unit.replace(/s$/, '')}`),
    step('Divide by the new number of workers', `${num(totalWork)} / ${askedCount} = ${num(answer)} ${unit}`),
  ], { value: answer });
}

function ratioProblem(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/(?:ratio\s+of\s+([a-z]+)\s+to\s+([a-z]+)\s+is\s+(\d+)\s*:\s*(\d+)|([a-z]+)\s*:\s*([a-z]+)\s*=\s*(\d+)\s*:\s*(\d+))[^.]*?(?:total|altogether)[^0-9]*(\d+)/);
  if (m) {
    const a = Number(m[3] || m[7]);
    const b = Number(m[4] || m[8]);
    const total = Number(m[9]);
    const unit = total / (a + b);
    return result('Word problem', `${num(a * unit)} and ${num(b * unit)}`, [
      step('Add the ratio parts', `${a} + ${b} = ${a + b}`),
      step('Find one part', `${total} / ${a + b} = ${num(unit)}`),
      step('Multiply each part', `${a} × ${num(unit)} = ${num(a * unit)}; ${b} × ${num(unit)} = ${num(b * unit)}`),
    ], { value: [a * unit, b * unit] });
  }
  // One share is known: "A and B in ratio 3:5. If B gets 40, what does A get?"
  const pair = s.match(/(\d+)\s*:\s*(\d+)/);
  const names = s.match(/between\s+([a-z]+)\s+and\s+([a-z]+)/);
  const given = s.match(/\bif\s+([a-z]+)\s+gets?\s+(\d+(?:\.\d+)?)/);
  const asked = s.match(/what\s+does\s+([a-z]+)\s+get|\bhow\s+much\s+does\s+([a-z]+)\s+get/);
  if (/\bratio\b/.test(s) && pair && names && given && asked) {
    const [r1, r2] = [Number(pair[1]), Number(pair[2])];
    const [, first, second] = names;
    const giver = given[1];
    const receiver = asked[1] || asked[2];
    const givenPart = giver === first ? r1 : giver === second ? r2 : null;
    const askedPart = receiver === first ? r1 : receiver === second ? r2 : null;
    if (givenPart && askedPart) {
      const amount = Number(given[2]);
      const unit = amount / givenPart;
      const answer = askedPart * unit;
      return result('Word problem', `${num(answer)}`, [
        step('Use the ratio', `${first}:${second} = ${r1}:${r2}`),
        step('Find one ratio part', `${num(amount)} / ${givenPart} = ${num(unit)}`),
        step('Multiply by the asked share', `${askedPart} × ${num(unit)} = ${num(answer)}`),
      ], { value: answer });
    }
  }
  return null;
}

function rectangleSides(text) {
  const s = clean(text).toLowerCase();
  const area = s.match(/(?:area|area\s+is|the\s+area)\s+(\d+(?:\.\d+)?)/);
  const perimeter = s.match(/(?:perimeter|perimeter\s+is|the\s+perimeter)\s+(\d+(?:\.\d+)?)/);
  if (!area || !perimeter) return null;
  const a = Number(area[1]);
  const p = Number(perimeter[1]);
  const half = p / 2;
  const disc = half * half - 4 * a;
  const sides = [];
  if (disc >= 0) {
    const root = Math.sqrt(disc);
    sides.push((half + root) / 2);
    if (root > 1e-9) sides.push((half - root) / 2);
  }
  return result('Word problem', `The sides are ${sides.map((v) => num(v)).join(' and ')}`, [
    step('Use the rectangle relations', 'Area = length × width and perimeter = 2(length + width).'),
    step('Substitute', `A = ${num(a)}, P = ${num(p)}.`),
    step('Solve the quadratic', `length + width = ${num(half)}; length × width = ${num(a)}.`),
    step('Read off the sides', sides.map((v) => `one side = ${num(v)}`).join('; ')),
  ], { value: sides });
}

function pizzaFraction(text) {
  const s = clean(text).toLowerCase();
  const wholeM = s.match(/(?:cut|split|divided|made|shared|cut\s+into|divided\s+into|made\s+into|cut\s+into\s+parts)\s+(?:into\s+)?(\d+(?:\.\d+)?)/);
  const eatenM = s.match(/(?:ate|had|took|used|consumed|lost|eating)\s+(?:a\s+)?(\d+(?:\.\d+)?)/);
  if (!wholeM || !eatenM) return null;
  const whole = Number(wholeM[1]);
  const eaten = Number(eatenM[1]);
  if (whole <= 0) return null;
  const left = whole - eaten;
  return result('Word problem', `${num(left)}/${num(whole)}`, [
    step('Find the whole', `${num(whole)} slices were cut.`),
    step('Subtract what was eaten', `${num(eaten)} eaten, ${num(left)} left.`),
    step('Write the fraction left', `${num(left)}/${num(whole)}`),
  ], { value: left / whole });
}

function netRate(text) {
  const s = clean(text).toLowerCase();
  const leakM = s.match(/leaks?\b[^.]{0,40}?(\d+(?:\.\d+)?)\s*(?:per\s+|an?\s+|each\s+)?(?:hour|hr|hrs|hour|hours?|min(?:ute)?s?|minute|minutes?|second|seconds?)/) || s.match(/(\d+(?:\.\d+)?)\s*(?:gallons?|liters?|litres?|quarts?|oz|units?|pints?|cups?)\b[^.]*?(?:leaks?|loses?|drains?|drain|empties?|empty|escapes?|escape)/);
  const fillM = s.match(/(?:fills?|refills?|pours?|inflows?|add(?:s|ed)?|adds|replenish(?:s|ed)?)\s+(?:at\s+)?(\d+(?:\.\d+)?)\s*(?:per\s+|an?\s+|each\s+)?(?:hour|hr|hrs|hour|hours?|min(?:ute)?s?|minute|minutes?|second|seconds?)/);
  if (!leakM || !fillM) return null;
  const leak = Number(leakM[1]);
  const fill = Number(fillM[1]);
  const net = fill - leak;
  const unit = /gallon|liter|litre|quart|oz|unit|pint|cup/i.test(fillM[0] || leakM[0] || '') ? 'gal/h' : 'units/h';
  return result('Word problem', `${num(Math.abs(net))} ${unit}`, [
    step('Find the fill rate', `Fills at ${num(fill)}.`),
    step('Find the leak rate', `Leaks at ${num(leak)}.`),
    step('Subtract', `${num(fill)} - ${num(leak)} = ${num(net)}; net rate is ${num(Math.abs(net))} ${unit}.`),
  ], { value: net });
}

function growthDoubling(text) {
  const s = clean(text).toLowerCase();
  const doubleM = s.match(/doubles?\s+every\s+(?:hour|hr|hrs|hour|hours?|day|days|week|weeks|minute|minutes?|second|seconds?)/);
  const startM = s.match(/(?:starts?|start|begins?|begin|initial(?:ly)?(?:\s+value)?(?:\s+is)?)\s+(?:at\s+)?(\d+(?:\.\d+)?)/);
  const afterM = s.match(/(?:after|in|later)\s+(?:an?\s+)?(?:hours?|hrs?|hour|days?|weeks?|minutes?|seconds?|steps?|turns?|doublings?)\s*(?:is\s+)?(\d+(?:\.\d+)?)/) || s.match(/(?:after|in|later)\s+(\d+(?:\.\d+)?)\s*(?:hours?|days?|steps?|doublings?)/);
  const baseM = s.match(/(?:starts?|start|begins?|begin|initial(?:ly)?(?:\s+value)?(?:\s+is)?)\s+(?:at\s+)?(\d+(?:\.\d+)?)/);
  if (!doubleM) return null;
  const base = baseM ? Number(baseM[1]) : 2;
  const after = afterM ? Number(afterM[1]) : 10;
  const unit = /hour|hr/.test(doubleM[1]) ? 'hours' : /day/.test(doubleM[1]) ? 'days' : /week/.test(doubleM[1]) ? 'weeks' : /minute|second/.test(doubleM[1]) ? 'minutes' : 'hours';
  const value = base * Math.pow(2, after);
  return result('Word problem', `${num(value)}`, [
    step('Read the starting amount', `${num(base)}.`),
    step('Read the doubling time', `It doubles every ${doubleM[1]}.`),
    step('Read how long', `${num(after)} ${unit}(s).`),
    step('Apply the doubling formula', `${num(base)} × 2^${Math.floor(after)} = ${num(value)}.`),
  ], { value });
}

function trainsApproach(text) {
  const s = clean(text).toLowerCase();
  if (!/\b(?:approach|towards?\s+each\s+other|meet)\b/.test(s)) return null;
  const distM = s.match(/(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|miles?|mi)\b[^.]*?\b(?:apart|separation)\b/)
    || s.match(/(?:apart|separation)[^.]*?(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|miles?|mi)\b/)
    || s.match(/(\d+(?:\.\d+)?)\s*(km|kilomet(?:er|re)s?|miles?|mi)\b[^.]*?\bapproach\b/);
  if (!distM) return null;
  const speedUnit = '(?:km\\/h|mph|kilomet(?:er|re)s?\\/h|miles?\\s+per\\s+hour)';
  let speeds = null;
  const pair = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s+and\\s+(\\d+(?:\\.\\d+)?)\\s*(${speedUnit})`, 'i'));
  if (pair) {
    speeds = [Number(pair[1]), Number(pair[2])];
  } else {
    const all = [...s.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${speedUnit})\\b`, 'gi'))];
    if (all.length >= 2) speeds = [Number(all[0][1]), Number(all[1][1])];
  }
  if (!speeds) return null;
  const D = Number(distM[1]);
  const closing = speeds[0] + speeds[1];
  if (!(D > 0) || !(closing > 0)) return null;
  const t = D / closing;
  return result('Word problem', `${num(t)} hours`, [
    step('Find the closing speed', `The gap shrinks at ${num(speeds[0])} + ${num(speeds[1])} = ${num(closing)} per hour.`),
    step('Divide the distance by the closing speed', `${num(D)} / ${num(closing)} = ${num(t)} hours.`),
  ], { value: t });
}

function accelerationSimple(text) {
  const s = clean(text).toLowerCase();
  if (!/accelerat/.test(s)) return null;
  const unitRe = '(?:km\\/h|kmph|mph|m\\/s|kilomet(?:er|re)s?\\/h|miles?\\s+per\\s+hour|met(?:er|re)s?\\s+per\\s+second)';
  const m1 = s.match(new RegExp(`from\\s+(-?\\d+(?:\\.\\d+)?)\\s*(${unitRe})?\\s*(?:to|through)\\s+(-?\\d+(?:\\.\\d+)?)\\s*(${unitRe})`, 'i'));
  const m2 = !m1 && s.match(new RegExp(`(?:reaches|goes\\s+(?:up\\s+)?to|increases?\\s+to)\\s+(-?\\d+(?:\\.\\d+)?)\\s*(${unitRe})`, 'i'));
  if (!m1 && !m2) return null;
  let fromVal = 0;
  let toVal;
  let fromUnit;
  let toUnit;
  if (m1) {
    fromVal = Number(m1[1]);
    fromUnit = m1[2] || m1[4];
    toVal = Number(m1[3]);
    toUnit = m1[4];
  } else {
    toVal = Number(m2[1]);
    fromUnit = m2[2];
    toUnit = m2[2];
  }
  if (!toUnit) return null;
  const timeM = s.match(/in\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/)
    || s.match(/over\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/);
  if (!timeM) return null;
  const toMps = (u) => {
    const uu = u.replace(/\s+/g, ' ');
    if (uu === 'km/h' || uu === 'kmph' || /kilomet/.test(uu)) return 1 / 3.6;
    if (uu === 'mph' || /miles?/.test(uu)) return 0.44704;
    return 1;
  };
  const tVal = Number(timeM[1]);
  const tUnit = timeM[2];
  const tSec = /min/.test(tUnit) ? tVal * 60 : /hour|hr/.test(tUnit) ? tVal * 3600 : tVal;
  if (!(tSec > 0)) return null;
  const v1 = fromVal * toMps(fromUnit || toUnit);
  const v2 = toVal * toMps(toUnit);
  const a = (v2 - v1) / tSec;
  return result('Word problem', `${num(a)} m/s²`, [
    step('Convert the speeds to m/s', `${num(v1)} m/s → ${num(v2)} m/s`),
    step('Convert the time to seconds', `${num(tVal)} ${tUnit} = ${num(tSec)} s`),
    step('Use a = (v₂ − v₁) / t', `(${num(v2)} − ${num(v1)}) / ${num(tSec)} = ${num(a)} m/s²`),
  ], { value: a });
}

function borderPath(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/\b(?:path|walkway|border|frame|margin|strip|deck|patio|terrace)\b/.test(s)) return null;
  if (!/\b(?:rectangle|rectangular|garden|field|plot|room|hall|yard|lawn|pool|picture|photo|painting|poster)\b/.test(s)) return null;
  let L = null;
  let Wd = null;
  let em;
  if ((em = s.match(/length\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)[^.]*?width\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/))) {
    L = Number(em[1]); Wd = Number(em[2]);
  } else if ((em = s.match(/width\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)[^.]*?length\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/))) {
    Wd = Number(em[1]); L = Number(em[2]);
  } else if ((em = s.match(/(\d+(?:\.\d+)?)\s*(?:meters?|metres?|feet|ft|m|cm)?\s+(?:long|in length)\b[^.]*?(\d+(?:\.\d+)?)\s*(?:meters?|metres?|feet|ft|m|cm)?\s+(?:wide|in width)\b/))) {
    L = Number(em[1]); Wd = Number(em[2]);
  } else if ((em = s.match(/(\d+(?:\.\d+)?)\s*(?:meters?|metres?|feet|ft|inches|in|m)\s*(?:by|x)\s*(\d+(?:\.\d+)?)/))) {
    L = Number(em[1]); Wd = Number(em[2]);
  }
  if (L == null || Wd == null || !(L > 0) || !(Wd > 0)) return null;
  const areaM = s.match(/(?:combined|total|overall)\s+area[^.]*?(\d+(?:\.\d+)?)/)
    || s.match(/area[^.]*?(?:is|=|:)\s*(\d+(?:\.\d+)?)\s*(?:square|sq\b)/)
    || s.match(/(?:remaining|inner|left(?:\s+over)?)\s+area[^.]*?(\d+(?:\.\d+)?)/);
  if (!areaM) return null;
  const A = Number(areaM[1]);
  const combined = /(?:combined|total|overall)\s+area/.test(s);
  const insideRemaining = !combined && /\binside\b|\bwithin\b/.test(s) && /remaining|inner|left/.test(s);
  const unitM = s.match(/\b(meters?|metres?|feet|ft|inches|inch|cm)\b/) || s.match(/\b(\d+(?:\.\d+)?)\s*(m)\b/);
  const unit = unitM ? ({ meter: 'meters', meters: 'meters', metre: 'meters', metres: 'meters', m: 'meters', feet: 'feet', ft: 'feet', cm: 'cm', inches: 'inches', inch: 'inches' }[unitM[unitM.length - 1]] || 'meters') : 'units';
  const sign = insideRemaining ? -1 : 1;
  if (!insideRemaining && !(A > L * Wd)) return null;
  if (insideRemaining && !(A < L * Wd)) return null;
  // (L + 2s·w)(W + 2s·w) = A with s=+1 outside, s=-1 inside:
  // 4w² + 2s(L+W)w + (LW − A) = 0.
  const aq = 4;
  const bq = 2 * sign * (L + Wd);
  const cq = L * Wd - A;
  const disc = bq * bq - 4 * aq * cq;
  if (!(disc >= 0)) return null;
  const sqrtDisc = Math.sqrt(disc);
  const root = insideRemaining ? (-bq - sqrtDisc) / (2 * aq) : (-bq + sqrtDisc) / (2 * aq);
  if (!(root > 0)) return null;
  if (insideRemaining && !(root < Math.min(L, Wd) / 2)) {
    return fail(`A path that wide would not fit inside a ${num(L)} by ${num(Wd)} rectangle.`, { topic: 'Geometry' });
  }
  const gcd = (x, y) => (y === 0 ? x : gcd(y, x % y));
  let exactText = null;
  if (Number.isInteger(L) && Number.isInteger(Wd) && Number.isInteger(A)) {
    const bInt = Math.round(bq);
    const discInt = Math.round(disc);
    let out = 1;
    let rem = discInt;
    for (let f = 2; f * f <= rem && f <= 1000000; f++) {
      while (rem % (f * f) === 0) { rem /= f * f; out *= f; }
    }
    if (rem === 1) {
      const rootRat = R.div(R.rat(BigInt(-bInt + (insideRemaining ? -out : out)), 1n), R.rat(BigInt(2 * aq), 1n));
      exactText = fmt(rootRat);
    } else {
      const g = gcd(gcd(Math.abs(-bInt), out), 2 * aq);
      const n1 = -bInt / g;
      const co = out / g;
      const den = (2 * aq) / g;
      const rad = co === 1 ? `√${rem}` : `${co}√${rem}`;
      const expr = insideRemaining ? `${n1} - ${rad}` : `${n1} + ${rad}`;
      exactText = den === 1 ? expr : `(${expr})/${den}`;
    }
  }
  const dimsText = insideRemaining
    ? `Remaining length = ${num(L)} − 2w and remaining width = ${num(Wd)} − 2w.`
    : `Outer length = ${num(L)} + 2w and outer width = ${num(Wd)} + 2w.`;
  const eqText = insideRemaining
    ? `(${num(L)} − 2w)(${num(Wd)} − 2w) = ${num(A)}`
    : `(${num(L)} + 2w)(${num(Wd)} + 2w) = ${num(A)}`;
  const steps = [
    step('Model the new dimensions', dimsText),
    step('Write the area equation', eqText),
    step('Expand and simplify', `${num(aq)}w² ${bq >= 0 ? '+' : '−'} ${num(Math.abs(bq))}w ${cq >= 0 ? '+' : '−'} ${num(Math.abs(cq))} = 0.`),
    step('Solve the quadratic', exactText ? `w = ${exactText} (the other root is negative / does not fit, so it is rejected).` : `w = (−b + √disc)/(2a) gives w ≈ ${num(root)} (the negative root is rejected).`),
  ];
  const answer = exactText
    ? (exactText === num(root) ? `w = ${exactText} ${unit}` : `w = ${exactText} ≈ ${num(root)} ${unit}`)
    : `w ≈ ${num(root)} ${unit}`;
  return result('Geometry', answer, steps, { value: root });
}

function roundTripSpeed(text) {
  const s = clean(text).toLowerCase();
  if (!/average\s+speed/.test(s)) return null;
  if (!/return|back|round\s*trip|whole\s+journey|entire\s+journey|both\s+ways/.test(s)) return null;
  const speeds = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(km\s*\/\s*h|mph|miles?\s+per\s+hour|kilomet(?:er|re)s?\s*per\s+hour)\b/gi)];
  if (speeds.length < 2) return null;
  const s1 = Number(speeds[0][1]);
  const s2 = Number(speeds[1][1]);
  if (!(s1 > 0) || !(s2 > 0)) return null;
  const avg = (2 * s1 * s2) / (s1 + s2);
  const unit = /mph|miles/i.test(speeds[0][2]) ? 'mph' : 'km/h';
  return result('Word problem', `${num(avg)} ${unit}`, [
    step('Same distance each way', 'Let the one-way distance be d. Total distance is 2d and total time is d/s₁ + d/s₂.'),
    step('Average speed = total distance / total time', `2d / (d/${num(s1)} + d/${num(s2)}) = ${num(avg)} ${unit}`),
  ], { value: avg });
}

function maxRectangleArea(text) {
  const s = clean(text).toLowerCase();
  if (/rectangle/.test(s) && /minimum|smallest|least/.test(s) && /perimeter/.test(s)) {
    const am = s.match(/area[^0-9]*(\d+(?:\.\d+)?)/);
    if (am) {
      const A = Number(am[1]);
      const side = Math.sqrt(A);
      const P = 4 * side;
      const unitM = s.match(/\b(meters?|metres?|cm|feet|ft|m)\b/);
      const unitWord = unitM ? ({ meter: 'meters', meters: 'meters', metre: 'meters', metres: 'meters', m: 'meters', cm: 'cm', feet: 'feet', ft: 'feet' }[unitM[1]] || 'meters') : null;
      const answer = unitWord ? `${num(P)} ${unitWord}` : `${num(P)} units`;
      return result('Word problem', answer, [
        step('For a fixed area the perimeter is smallest for a square', `With sides x and ${num(A)}/x, the perimeter 2(x + ${num(A)}/x) is minimised when x = √${num(A)}`),
        step('Side and minimum perimeter', `Side = ${num(side)}, so P = 4 × ${num(side)} = ${answer}`),
      ], { value: P });
    }
  }
  if (!/rectangle/.test(s) || !/maximum|max\.?|largest|greatest/.test(s) || !/perimeter/.test(s)) return null;
  const pm = s.match(/perimeter\s*(?:of\s*)?(?:is|=|:)?\s*(\d+(?:\.\d+)?)/) || s.match(/(\d+(?:\.\d+)?)\s*(?:meters?|metres?|cm|feet|ft|m)?\s*perimeter/);
  if (!pm) return null;
  const P = Number(pm[1]);
  const side = P / 4;
  const A = side * side;
  const unitM = s.match(/perimeter[^.]*?\b(meters?|metres?|cm|feet|ft|m)\b/);
  const unitWord = unitM ? ({ meter: 'meters', meters: 'meters', metre: 'meters', metres: 'meters', m: 'meters', cm: 'cm', feet: 'feet', ft: 'feet' }[unitM[1]] || 'meters') : null;
  const answer = unitWord ? `${num(A)} square ${unitWord}` : `${num(A)} square units`;
  return result('Word problem', answer, [
    step('Write the area in terms of one side', `If one side is x, the other is ${num(P / 2)} − x, so A = x(${num(P / 2)} − x).`),
    step('Maximise', `dA/dx = 0 gives x = ${num(side)}, so both sides equal ${num(side)} (a square).`),
    step('Maximum area', answer),
  ], { value: A });
}

function tankFillTime(text) {
  const s = clean(text).toLowerCase();
  if (!/\b(?:tank|container|pool|bathtub|bucket|reservoir)\b/.test(s)) return null;
  const grab = (re) => {
    const mm = s.match(re);
    return mm ? Number(mm[1]) : null;
  };
  const V0 = grab(/contains?\s+(\d+(?:\.\d+)?)/) ?? grab(/currently\s+(?:has|holds?)\s+(\d+(?:\.\d+)?)/);
  const leak = grab(/leaks?\s+(?:at\s+)?(\d+(?:\.\d+)?)/);
  const fill = grab(/fill(?:s|ed|ing)?\s+(?:at\s+)?(\d+(?:\.\d+)?)/);
  const target = grab(/reach(?:es|ed)?\s+(\d+(?:\.\d+)?)/);
  if (V0 == null || target == null || leak == null || fill == null) return null;
  const net = fill - leak;
  if (net > 0 && target > V0) {
    const t = (target - V0) / net;
    return result('Word problem', `${num(t)} hours`, [
      step('Find the net rate', `Fill ${num(fill)} − leak ${num(leak)} = ${num(net)} per hour`),
      step('Divide the needed gain by the net rate', `(${num(target)} − ${num(V0)}) / ${num(net)} = ${num(t)} hours`),
    ], { value: t });
  }
  if (net < 0 && target < V0) {
    const t = (V0 - target) / -net;
    return result('Word problem', `${num(t)} hours`, [
      step('Find the net rate', `Fill ${num(fill)} − leak ${num(leak)} = ${num(net)} per hour (losing ${num(-net)} per hour)`),
      step('Divide the needed loss by the net rate', `(${num(V0)} − ${num(target)}) / ${num(-net)} = ${num(t)} hours`),
    ], { value: t });
  }
  return null;
}

function digitNumber(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/(?:two|2)-digit/.test(s)) return null;
  const sumM = s.match(/digits?\s*(?:sum|summing|add(?:s|ed)?\s+up)(?:\s+to)?[^0-9]*?(\d+)/) || s.match(/sum[^0-9]*?(\d+)[^.]*?digits?/);
  if (!sumM) return null;
  const S = Number(sumM[1]);
  const revBig = s.match(/revers\w*[^.]*?(\d+)\s*(?:larger|greater|more|bigger)\s+than/);
  const revSmall = s.match(/revers\w*[^.]*?(\d+)\s*(?:smaller|less|fewer)\s+than/);
  let diffBA = null;
  if (revBig) diffBA = Number(revBig[1]) / 9;
  else if (revSmall) diffBA = -Number(revSmall[1]) / 9;
  else return null;
  if (!Number.isInteger(diffBA)) {
    return fail('That difference is not a multiple of 9, so no two-digit number fits those conditions.', { topic: 'Word problem' });
  }
  const b = (S + diffBA) / 2;
  const a = S - b;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 0 || b > 9) {
    return fail('Those conditions do not give a two-digit number.', { topic: 'Word problem' });
  }
  const answer = String(10 * a + b);
  return result('Word problem', answer, [
    step('Let the digits be a (tens) and b (units)', `a + b = ${S}; the number is 10a + b and its reverse is 10b + a.`),
    step('Use the reversal difference', `Reversed − original = 9(b − a) = ${num(diffBA * 9)}, so b − a = ${num(diffBA)}.`),
    step('Solve', `a = ${a} and b = ${b}, so the number is ${answer}`),
  ], { value: Number(answer) });
}

function peopleMoney(text) {
  const s = numberWord(clean(text).toLowerCase());
  if (!/\bpeople\b/.test(s) || !/adult/.test(s) || !/child/.test(s)) return null;
  const nM = s.match(/(\d+)\s+people/);
  const paM = s.match(/adults?\s*(?:paid|pay|pays)?[^.]*?\$?\s*(\d+(?:\.\d+)?)/);
  const pcM = s.match(/child(?:ren)?\s*(?:paid|pay|pays)?[^.]*?\$?\s*(\d+(?:\.\d+)?)/);
  const tM = s.match(/total[^0-9$]*\$?\s*(\d+(?:\.\d+)?)/);
  if (!nM || !paM || !pcM || !tM) return null;
  const n = Number(nM[1]);
  const pa = Number(paM[1]);
  const pc = Number(pcM[1]);
  const total = Number(tM[1]);
  if (pa === pc) return null;
  const adults = (total - pc * n) / (pa - pc);
  const children = n - adults;
  if (!Number.isInteger(adults) || adults < 0 || children < 0) return null;
  return result('Word problem', `${adults} adults and ${children} children`, [
    step('Set up equations', `a + c = ${n}; ${num(pa)}a + ${num(pc)}c = ${num(total)}`),
    step('Eliminate c', `Subtract ${num(pc)} × (a + c) from the money equation.`),
    step('Solve', `a = ${adults} adults, c = ${children} children`),
  ], { value: { adults, children } });
}

function physicsWork(text) {
  const s = clean(text).toLowerCase();
  if (!/work|gravity|lift|raised|potential/.test(s)) return null;
  const massM = s.match(/(\d+(?:\.\d+)?)\s*kg\b/);
  const heightM = s.match(/(?:lifted|raised|height of|up)\s*(\d+(?:\.\d+)?)\s*(?:meters?|metres?|m)\b/) || s.match(/(\d+(?:\.\d+)?)\s*(?:meters?|metres?|m)\s+(?:up|high|above)\b/);
  if (!massM || !heightM) return null;
  const gM = s.match(/\bg\s*=\s*(\d+(?:\.\d+)?)/);
  const g = gM ? Number(gM[1]) : 9.8;
  const mval = Number(massM[1]);
  const hval = Number(heightM[1]);
  const W = mval * g * hval;
  return result('Word problem', `${num(W)} J`, [
    step('Use the work-energy relation', 'Work against gravity W = mgh'),
    step('Substitute', `W = ${num(mval)} × ${num(g)} × ${num(hval)} = ${num(W)} J`),
  ], { value: W });
}

function bakeryRevenue(text) {
  const s = numberWord(clean(text).toLowerCase());
  const singular = (w) => (w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.endsWith('ses') ? w.slice(0, -2) : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  const prodRe = /(?:bakes?|produces?|makes?|manufactures?|prepares?|creates?)\s+([a-z][a-z\s]*?)\s+at\s+(?:a\s+)?(?:rate\s+of\s+)?(\d+(?:\.\d+)?)\s*(?:per hour|\/\s*hour|an hour|each hour)\s+for\s+(\d+(?:\.\d+)?)\s*hours?/g;
  const prodRe2 = /(?:,\s*and|;\s*also|\balso\b)\s+([a-z][a-z\s]*?)\s+at\s+(?:a\s+)?(?:rate\s+of\s+)?(\d+(?:\.\d+)?)\s*(?:per hour|\/\s*hour|an hour|each hour)\s+for\s+(\d+(?:\.\d+)?)\s*hours?/g;
  const items = [];
  const seenItems = new Set();
  const collectProd = (re) => {
    for (const mm of s.matchAll(re)) {
      const words = mm[1].trim().replace(/^(?:the\s+|a\s+|an\s+)+/i, '').trim().split(/\s+/).filter(Boolean);
      const rawItem = words[words.length - 1];
      if (!rawItem) continue;
      const sing = singular(rawItem);
      if (seenItems.has(sing)) continue;
      seenItems.add(sing);
      items.push({ item: sing, rate: Number(mm[2]), hours: Number(mm[3]) });
    }
  };
  collectProd(prodRe);
  collectProd(prodRe2);
  if (items.length < 2) return null;
  const unsoldSeg = (s.split('.').find((seg) => /unsold/.test(seg)) || '');
  for (const it of items) {
    const um = unsoldSeg.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%\\s+of\\s+(?:the\\s+)?${it.item}s?\\b`));
    if (!um) return null;
    it.unsoldPct = Number(um[1]);
    it.produced = it.rate * it.hours;
    it.remaining = (it.produced * it.unsoldPct) / 100;
    const dm1 = s.match(new RegExp(`remaining\\s+${it.item}s?\\b[^.]*?(\\d+(?:\\.\\d+)?)\\s*%\\s+discount[^0-9]*?(?:₹|rs\\.?|\\$)?\\s*([\\d,]+(?:\\.\\d+)?)`));
    const dm2 = !dm1 && s.match(new RegExp(`remaining\\s+${it.item}s?\\b[^.]*?(?:₹|rs\\.?|\\$)?\\s*([\\d,]+(?:\\.\\d+)?)[^.]*?(\\d+(?:\\.\\d+)?)\\s*%\\s+discount`));
    if (dm1) {
      it.discPct = Number(dm1[1]);
      it.price = Number(dm1[2].replace(/,/g, ''));
    } else if (dm2) {
      it.price = Number(dm2[1].replace(/,/g, ''));
      it.discPct = Number(dm2[2]);
    } else {
      return null;
    }
    it.discPrice = it.price * (1 - it.discPct / 100);
    it.revenue = it.remaining * it.discPrice;
  }
  const feeM = s.match(/(?:adds?|charges?)[^.]*?(?:flat\s+)?(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)\s+delivery/)
    || s.match(/delivery\s+(?:charge|fee)\s+of\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/)
    || s.match(/(?:fee|charge)\s+of\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)[^.]*?delivery/);
  const thrM = s.match(/(?:less than|below|under|reaches)\s*(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/);
  const itemTotal = items.reduce((acc, it) => acc + it.revenue, 0);
  let fee = 0;
  let feeAmount = 0;
  let threshold = null;
  if (feeM && thrM) {
    feeAmount = Number(feeM[1].replace(/,/g, ''));
    threshold = Number(thrM[1].replace(/,/g, ''));
    fee = itemTotal < threshold ? feeAmount : 0;
  }
  const cur = /₹/.test(text) ? '₹' : (/\$/.test(text) ? '$' : '');
  const steps = [];
  for (const it of items) {
    steps.push(step(`How many ${it.item}s were baked`, `${num(it.rate)} per hour × ${num(it.hours)} hours = ${num(it.produced)}`));
    steps.push(step(`How many ${it.item}s remain`, `${num(it.unsoldPct)}% of ${num(it.produced)} are unsold, leaving ${num(it.remaining)}`));
    steps.push(step(`Tuesday revenue for ${it.item}s`, `Price ${cur}${num(it.price)} less ${num(it.discPct)}% = ${cur}${num(it.discPrice)}; ${num(it.remaining)} × ${cur}${num(it.discPrice)} = ${cur}${num(it.revenue)}`));
  }
  steps.push(step('Add the Tuesday item total', items.map((it) => `${cur}${num(it.revenue)}`).join(' + ') + ` = ${cur}${num(itemTotal)}`));
  if (feeM && thrM) {
    steps.push(step('Check the delivery charge', `${cur}${num(itemTotal)} is ${itemTotal < threshold ? 'less than' : 'at least'} ${cur}${num(threshold)}, so ${fee ? `the ${cur}${num(feeAmount)} delivery charge applies` : 'no delivery charge applies'}`));
  }
  const total = itemTotal + fee;
  steps.push(step('Total Tuesday revenue', `${cur}${num(total)}`));
  return result('Word problem', `${cur}${num(total)}`, steps, { value: total });
}

function journeyCost(text) {
  const s = clean(text).toLowerCase();
  const grab = (re) => {
    const mm = s.match(re);
    return mm ? Number(String(mm[1]).replace(/,/g, '')) : null;
  };
  const D = grab(/([\d,]+(?:\.\d+)?)\s*(?:kilometers?|km)\s+apart/) ?? grab(/(?:total distance|distance of)\s*(?:is\s*)?([\d,]+(?:\.\d+)?)/);
  const speeds = [...s.matchAll(/(\d+(?:\.\d+)?)\s*km\/h/g)].map((mm) => Number(mm[1]));
  const dur1 = grab(/first\s+(\d+(?:\.\d+)?)\s*hours?/) ?? grab(/for\s+(?:the\s+)?(?:first\s+)?(\d+(?:\.\d+)?)\s*hours?/);
  const dur2 = grab(/next\s+(\d+(?:\.\d+)?)\s*hours?/);
  const dur3 = grab(/remaining distance[^.]*?\bin\s+(\d+(?:\.\d+)?)\s*hours?/) ?? grab(/final[^.]*?\bin\s+(\d+(?:\.\d+)?)\s*hours?/);
  if (D == null || speeds.length < 2 || dur1 == null || dur2 == null || dur3 == null) return null;
  if (!/fuel|diesel|petrol|gasoline|overtime|bonus/.test(s)) return null;
  let restHours = 0;
  const restM = s.match(/(\d+(?:\.\d+)?)\s*[- ]?\s*(minutes?|mins?|hours?|hrs?)\s*(?:rest|stop|break)/) || s.match(/(?:rest stop|break)[^0-9]*?(\d+(?:\.\d+)?)\s*-?\s*(minutes?|hours?)/);
  if (restM) restHours = /min/.test(restM[2]) ? Number(restM[1]) / 60 : Number(restM[1]);
  const d1 = speeds[0] * dur1;
  const d2 = speeds[1] * dur2;
  const d3 = D - d1 - d2;
  if (!(d3 > 0)) return null;
  const fuelRates = [...s.matchAll(/1\s+liters?\s+every\s+(\d+(?:\.\d+)?)\s*kilometers?/gi)].map((mm) => Number(mm[1]));
  const per100 = s.match(/(\d+(?:\.\d+)?)\s+liters?\s+per\s+100\s*km/);
  let fuelLiters = null;
  const segLiters = [];
  if (fuelRates.length >= 3) {
    segLiters.push(d1 / fuelRates[0], d2 / fuelRates[1], d3 / fuelRates[2]);
    fuelLiters = segLiters.reduce((a, b) => a + b, 0);
  } else if (per100) {
    fuelLiters = (D * Number(per100[1])) / 100;
  } else {
    return null;
  }
  const priceM = s.match(/diesel[^0-9]*?(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)\s*(?:per|a|\/)\s*liter/)
    || s.match(/(?:costs?|price)[^0-9]*?(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)\s*(?:per|a|\/)\s*liter/)
    || s.match(/([\d,]+(?:\.\d+)?)\s*(?:₹|rs\.?|\$)\s*(?:per|a|\/)\s*liter/);
  if (!priceM) return null;
  const price = Number(priceM[1].replace(/,/g, ''));
  const bonusM = s.match(/bonus of\s*(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/);
  const thrM = s.match(/exceeds\s+(\d+(?:\.\d+)?)\s*hours?/);
  const totalDur = dur1 + dur2 + restHours + dur3;
  const overtime = bonusM && thrM && totalDur > Number(thrM[1]) ? Number(bonusM[1].replace(/,/g, '')) : 0;
  const fuelCost = fuelLiters * price;
  const total = fuelCost + overtime;
  const cur = /₹/.test(text) ? '₹' : (/\$/.test(text) ? '$' : '');
  const steps = [
    step('Distance in each part', `${num(d1)} km at ${num(speeds[0])} km/h, then ${num(d2)} km at ${num(speeds[1])} km/h; remaining ${num(d3)} km`),
  ];
  if (segLiters.length === 3) {
    steps.push(step('Fuel used in each part', `${num(segLiters[0])} L + ${num(segLiters[1])} L + ${num(segLiters[2])} L = ${num(fuelLiters)} L`));
  } else {
    steps.push(step('Fuel used', `${num(fuelLiters)} L in total`));
  }
  steps.push(step('Fuel cost', `${num(fuelLiters)} L × ${cur}${num(price)} per liter = ${cur}${num(fuelCost)}`));
  steps.push(step('Total trip duration', `${num(dur1)} + ${num(dur2)}${restHours ? ` + ${num(restHours)} (rest)` : ''} + ${num(dur3)} = ${num(totalDur)} hours`));
  if (bonusM && thrM) {
    steps.push(step('Check the overtime bonus', `${num(totalDur)} hours ${totalDur > Number(thrM[1]) ? 'exceeds' : 'does not exceed'} ${num(Number(thrM[1]))} hours, so overtime is ${cur}${num(overtime)}`));
  }
  steps.push(step('Total combined cost', `${cur}${num(fuelCost)} + ${cur}${num(overtime)} = ${cur}${num(total)}`));
  return result('Word problem', `${cur}${num(total)}`, steps, { value: total });
}

function printersPacks(text) {
  const orig = clean(text);
  const s = orig.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  if (!/packs?\s+of/.test(s)) return null;
  const labelByLetter = new Map();
  for (const lm of orig.matchAll(/\b(Printer|Machine|Engine|Worker)s?\s+([A-Za-z])\b/g)) {
    const key = lm[2].toLowerCase();
    if (!labelByLetter.has(key)) labelByLetter.set(key, `${lm[1]} ${lm[2].toUpperCase()}`);
  }
  const label = (key) => labelByLetter.get(key) || key.toUpperCase();
  let fastKey = null;
  let slowKey = null;
  let ratio = null;
  let m = s.match(/\b([a-z])\s+(?:prints|works|runs|produces|is)\b[^.]*?(\d+(?:\.\d+)?)\s*%\s+faster\s+than[^.]*?\b([a-z])\b/);
  if (m) {
    fastKey = m[1]; slowKey = m[3]; ratio = 1 + Number(m[2]) / 100;
  } else if ((m = s.match(/\b([a-z])\s+(?:prints|works|runs|produces|is)\b[^.]*?(\d+(?:\.\d+)?)\s*%\s+slower\s+than[^.]*?\b([a-z])\b/))) {
    const p = Number(m[2]);
    if (p >= 100) return null;
    slowKey = m[1]; fastKey = m[3]; ratio = 1 / (1 - p / 100);
  } else if ((m = s.match(/\b([a-z])\b[^.]*?(twice|double|three times|(\d+(?:\.\d+)?)\s+times)\s+as\s+fast\s+as[^.]*?\b([a-z])\b/))) {
    fastKey = m[1];
    slowKey = m[4];
    ratio = /twice|double/.test(m[2]) ? 2 : /three/.test(m[2]) ? 3 : Number(m[3]);
  }
  if (!fastKey || !slowKey || !(ratio > 0)) return null;
  const Q = (s.match(/(?:bulk\s+)?order\s+of\s*(\d+(?:\.\d+)?)/) || s.match(/entire\s+(\d+(?:\.\d+)?)[-\s]/) || s.match(/job\s+of\s*(\d+(?:\.\d+)?)/) || s.match(/(\d+(?:\.\d+)?)\s+(?:brochures|items|units|pages|copies|books|bottles)\b[^.]*?\bin\s+(?:exactly\s+)?\d+(?:\.\d+)?\s*hours?/))?.[1];
  const T = (s.match(/finish[^.]*?\bin\s+(?:exactly\s+)?(\d+(?:\.\d+)?)\s*hours?/) || s.match(/in\s+(?:exactly\s+)?(\d+(?:\.\d+)?)\s*hours?/))?.[1];
  const packM = s.match(/packs?\s+of\s+(\d+)\s+at\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/);
  if (Q == null || T == null || !packM) return null;
  const totalQty = Number(Q);
  const hours = Number(T);
  const packSize = Number(packM[1]);
  const packPrice = Number(packM[2].replace(/,/g, ''));
  if (!(totalQty > 0) || !(hours > 0) || !(packSize > 0)) return null;
  const defects = new Map();
  for (const dm of s.matchAll(/(\d+(?:\.\d+)?)\s*%\s+of[^.]*?(?:printed|made|produced)\s+by\s+(?:printer\s+|machine\s+|worker\s+)?([a-z])\b/g)) {
    defects.set(dm[2], Number(dm[1]));
  }
  const combinedRate = totalQty / hours;
  const slowRate = combinedRate / (ratio + 1);
  const fastRate = ratio * slowRate;
  const producedSlow = slowRate * hours;
  const producedFast = fastRate * hours;
  const goodSlow = producedSlow * (1 - (defects.get(slowKey) || 0) / 100);
  const goodFast = producedFast * (1 - (defects.get(fastKey) || 0) / 100);
  const goodTotal = goodFast + goodSlow;
  const packs = Math.floor(goodTotal / packSize);
  const leftover = goodTotal - packs * packSize;
  const revenue = packs * packPrice;
  const cur = /₹/.test(text) ? '₹' : (/\$/.test(text) ? '$' : '');
  const steps = [
    step('Combined rate', `${num(totalQty)} in ${num(hours)} hours means ${num(combinedRate)} per hour together`),
    step('Split by relative speed', `${label(fastKey)} is ${num(ratio)}× as fast as ${label(slowKey)}, so ${label(slowKey)} does ${num(slowRate)} per hour and ${label(fastKey)} does ${num(fastRate)} per hour`),
    step('How many each produced', `${label(slowKey)}: ${num(producedSlow)}; ${label(fastKey)}: ${num(producedFast)}`),
    step('Remove the misprinted/defective ones', defects.size
      ? `${label(fastKey)}: ${num(producedFast)} − ${num(defects.get(fastKey) || 0)}% = ${num(goodFast)} good; ${label(slowKey)}: ${num(producedSlow)} − ${num(defects.get(slowKey) || 0)}% = ${num(goodSlow)} good`
      : `No defect percentages were given, so all ${num(goodTotal)} are good`),
    step('Total good items', `${num(goodFast)} + ${num(goodSlow)} = ${num(goodTotal)}`),
    step('Complete packs', `${num(goodTotal)} ÷ ${packSize} = ${packs} complete packs (${num(leftover)} leftover donated/not sold)`),
    step('Total revenue', `${packs} packs × ${cur}${num(packPrice)} = ${cur}${num(revenue)}`),
  ];
  return result('Word problem', `${cur}${num(revenue)}`, steps, { value: revenue });
}

function shopProfit(text) {
  const s = clean(text).toLowerCase();
  if (!/(?:buys?|bought|purchased)/.test(s) || !/(?:sells?|sold)/.test(s)) return null;
  const buyM = s.match(/buys?\s+(\d+(?:\.\d+)?)\s+(?:\w+\s+){0,2}?at\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/);
  const sellM = s.match(/sells?\s+(\d+(?:\.\d+)?)[^.]*?at\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)[^.]*?(?:rest|remaining|others)[^.]*?at\s+(?:₹|rs\.?|\$)?\s*([\d,]+(?:\.\d+)?)/);
  if (!buyM || !sellM) return null;
  const qtyB = Number(buyM[1]);
  const costEach = Number(buyM[2].replace(/,/g, ''));
  const q1 = Number(sellM[1]);
  const p1 = Number(sellM[2].replace(/,/g, ''));
  const p2 = Number(sellM[3].replace(/,/g, ''));
  const q2 = qtyB - q1;
  if (!(q2 >= 0)) return null;
  const cost = qtyB * costEach;
  const revenue = q1 * p1 + q2 * p2;
  const profit = revenue - cost;
  const cur = /₹/.test(text) ? '₹' : (/\$/.test(text) ? '$' : '');
  return result('Word problem', `${cur}${num(profit)}`, [
    step('Total cost', `${num(qtyB)} × ${cur}${num(costEach)} = ${cur}${num(cost)}`),
    step('Total revenue', `${num(q1)} × ${cur}${num(p1)} + ${num(q2)} × ${cur}${num(p2)} = ${cur}${num(revenue)}`),
    step('Profit', `${cur}${num(revenue)} − ${cur}${num(cost)} = ${cur}${num(profit)}`),
  ], { value: profit });
}

function openBoxVolume(text) {
  const s = clean(text).toLowerCase();
  if (!/open\s+(?:box|top)|folded\s+up|cut\s+from\s+the\s+(?:four\s+)?corners/.test(s)) return null;
  const sm = s.match(/square\s+sheet[^0-9]*(\d+(?:\.\d+)?)/)
    || s.match(/sheet[^0-9]*?(?:side|of)\s*(\d+(?:\.\d+)?)/)
    || s.match(/(\d+(?:\.\d+)?)\s*(?:cm|m|inches|in)?\s*(?:square\s+)?(?:sheet|cardboard|piece|board)/);
  if (!sm) return null;
  const S = Number(sm[1]);
  if (!(S > 0)) return null;
  const x = S / 6;
  const base = S - 2 * x;
  const V = x * base * base;
  const unit = /\bcm\b/.test(s) ? 'cm³' : /(?:meters?|metres?|\bm\b)/.test(s) ? 'm³' : /(?:inches|inch|\bin\b)/.test(s) ? 'in³' : 'cubic units';
  return result('Word problem', `${num(V)} ${unit}`, [
    step('Write the volume in terms of the cut size x', `V(x) = x(${num(S)} − 2x)²`),
    step('Differentiate and set to zero', `V′(x) = (${num(S)} − 2x)(${num(S)} − 6x) = 0 gives x = ${num(S)}/6 = ${num(x)}`),
    step('Dimensions at the maximum', `Height ${num(x)}, base ${num(base)} × ${num(base)}`),
    step('Maximum volume', `${num(x)} × ${num(base)}² = ${num(V)} ${unit}`),
  ], { value: V });
}

function snailClimb(text) {
  const s = clean(text).toLowerCase();
  if (!/(?:snail|frog|ant|insect|climber|monkey|rat|squirrel)/.test(s)) return null;
  if (!/(?:well|pole|wall|tree|ladder|building|cliff)/.test(s)) return null;
  const grab = (re) => {
    const mm = s.match(re);
    return mm ? Number(mm[1]) : null;
  };
  const depth = grab(/bottom\s+of\s+(?:an?\s+)?(\d+(?:\.\d+)?)\s*(?:-| )?(?:foot|feet|meter|metre|m|inch|inches|cm)?\s*(?:well|pole|wall|tree|ladder|building|cliff)/)
    ?? grab(/(\d+(?:\.\d+)?)\s*(?:-| )?(?:foot|feet|meter|metre|m|inch|inches)\s+(?:well|pole|wall|tree|ladder|building|cliff)/)
    ?? grab(/(?:well|pole|wall|tree|ladder|building|cliff)\s+(?:is\s+)?(\d+(?:\.\d+)?)\s*(?:foot|feet|meter|metre|m|inch|inches)?/);
  const climb = grab(/climbs?\s+(?:up\s+)?(\d+(?:\.\d+)?)\s*(?:feet|foot|meters?|metres?|m|inches|inch)?(?:\s|,)*(?:each day|per day|a day|every day|during the day|by day)?/)
    ?? grab(/goes?\s+up\s+(\d+(?:\.\d+)?)/)
    ?? grab(/up\s+(\d+(?:\.\d+)?)\s*(?:feet|foot|meters?|m)\s+(?:each|per|every|a)\s+day/);
  const slip = grab(/slips?\s+(?:back\s+)?(?:down\s+)?(\d+(?:\.\d+)?)\s*(?:feet|foot|meters?|metres?|m|inches|inch)?/)
    ?? grab(/slides?\s+(?:back\s+)?(?:down\s+)?(\d+(?:\.\d+)?)/)
    ?? grab(/falls?\s+(?:back\s+)?(\d+(?:\.\d+)?)/)
    ?? 0;
  if (depth == null || climb == null || !(depth > 0) || !(climb > 0)) return null;
  if (climb >= depth) {
    return result('Word problem', `Day 1`, [
      step('Compare one climb with the height', `It climbs ${num(climb)} on the first day, which already covers the ${num(depth)} height`),
      step('Answer', 'It reaches the top on day 1'),
    ], { value: 1 });
  }
  const net = climb - slip;
  if (!(net > 0)) {
    return result('Word problem', 'It never reaches the top', [
      step('Find the net gain per full day', `${num(climb)} − ${num(slip)} = ${num(net)}`),
      step('Conclude', 'The net gain is never positive, so it never gets higher overall'),
    ]);
  }
  const fullDays = Math.ceil((depth - climb) / net);
  const days = fullDays + 1;
  const beforeFinal = fullDays * net;
  return result('Word problem', `Day ${days}`, [
    step('Net gain per full day', `${num(climb)} climbed − ${num(slip)} slipped = ${num(net)} gained per day`),
    step('Height to gain before the final climb', `${num(depth)} − ${num(climb)} = ${num(depth - climb)} must be gained over full days first`),
    step('Full days needed', `${num(fullDays)} full days of net gain reach ${num(beforeFinal)}`),
    step('Final climb', `On day ${days} it climbs ${num(climb)} more and reaches ${num(beforeFinal + climb)}, which is the top`),
    step('Answer', `Day ${days}`),
  ], { value: days });
}

function numberTimes(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/(\d+(?:\.\d+)?)\s+times\s+(?:a\s+)?number[^.]*?(?:is|gives|equals?)\s+(-?\d+(?:\.\d+)?)/)
    || s.match(/number[^.]*?(?:multiplied\s+by|times)\s+(\d+(?:\.\d+)?)[^.]*?(?:gives|is|equals?)\s+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const k = Number(m[1]);
  const target = Number(m[2]);
  if (!k) return null;
  const x = target / k;
  return result('Word problem', `${num(x)}`, [
    step('Let the number be x', `${num(k)}x = ${num(target)}`),
    step('Solve', `x = ${num(target)} / ${num(k)} = ${num(x)}`),
  ], { value: x });
}

function trainMeet(text) {
  const s = clean(text).toLowerCase();
  const times = [...s.matchAll(/leaves?\s+(?:the\s+)?(?:at\s+)?(?:(\d{1,2})(?::(\d{1,2}))?\s*)?(am|pm|o'?clock)/gi)];
  if (times.length < 2) return null;
  const toHours = (m) => {
    let h = Number(m[1] || 0);
    const min = Number(m[2] || 0);
    const ap = (m[3] || 'am').toLowerCase();
    if (ap === 'pm') h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return h + min / 60;
  };
  const tA = toHours(times[0]);
  const tB = toHours(times[1]);
  const speedRe = /(\d+(?:\.\d+)?)\s*(?:km\/h|mph|kilomet(?:er|re)s?\/h|miles?\s+per\s+hour|meters?\s+per\s+second|m\/s|metres?\s+per\s+second)\b/gi;
  const speeds = [...s.matchAll(speedRe)].map((m) => Number(m[1]));
  const D = Number((s.match(/(?:total\s+)?(?:distance|separation|gap)\s+(?:of|is|between)?\s*(\d+(?:\.\d+)?)/i) || [])[1] || 0);
  const va = speeds[0];
  const vb = speeds[1];
  if (va == null || vb == null || !(va > 0) || !(vb > 0) || !(D > 0)) return null;
  const meet = (D + va * tA + vb * tB) / (va + vb);
  const h = Math.floor(meet);
  const mm = Math.round((meet - h) * 60);
  const ap = h < 12 ? 'am' : 'pm';
  const hr = h % 12 === 0 ? 12 : h % 12;
  const answer = `They meet at ${hr}:${String(mm).padStart(2, '0')} ${ap}`;
  return result('Word problem', answer, [
    step('Model both departures', `First traveler leaves at ${tA}h, second at ${tB}h.`),
    step('Use the closing-speed equation', `v1·(t − t1) + v2·(t − t2) = D`),
    step('Solve', `t = (${num(D)} + ${num(va * tA)} + ${num(vb * tB)}) / (${num(va)} + ${num(vb)}) = ${num(meet)}`),
    step('State the meeting time', answer),
  ], { value: meet });
}

function recipeScale(text) {
  const s = numberWord(clean(text).toLowerCase());
  const m = s.match(/(\d+(?:\.\d+)?)\s+([a-z]+)\s+for\s+(\d+(?:\.\d+)?)\s+([a-z]+)[\s\S]*?how\s+many\s+(?:[a-z]+\s+)?for\s+(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const amount = Number(m[1]);
  const unit = m[2];
  const base = Number(m[3]);
  const target = Number(m[5]);
  if (!base) return null;
  const answer = (amount / base) * target;
  return result('Word problem', `${num(answer)} ${unit}`, [
    step('Find the amount for one serving', `${num(amount)} / ${base} = ${num(amount / base)}`),
    step('Multiply by the new number of servings', `${num(amount / base)} × ${target} = ${num(answer)}`),
  ], { value: answer });
}

function translateLinear(text) {
  let s = numberWord(clean(text).toLowerCase());
  if (!/(?:number|find|what is the value)/.test(s)) return null;

  // Remove the question part so only the relation remains.
  s = s
    .replace(/\b(?:find|what\s+is|what's|whats|calculate|determine)\s+(?:the\s+)?(?:value\s+of\s+)?(?:the\s+)?(?:unknown\s+)?number\b/g, ' ')
    .replace(/\bwhat\s+is\s+(?:it|x)\b/g, ' ')
    .replace(/\bfind\s+(?:it|x)\b/g, ' ')
    .replace(/\?/g, ' ');
  // Reorder "less than" phrases before the generic operator substitutions.
  s = s
    .replace(/\b(\d+(?:\.\d+)?)\s+less\s+than\s+(?:a|the)\s+number\b/g, '(x - $1)')
    .replace(/\b(\d+(?:\.\d+)?)\s+more\s+than\s+(?:a|the)\s+number\b/g, '(x + $1)');

  // Word phrases to symbols.
  s = s
    .replace(/\bunknown\s+number\b/g, 'x')
    .replace(/\b(?:an|a|the)\s+number\b/g, 'x')
    .replace(/\btwice\b/g, '2 times')
    .replace(/\bthrice\b/g, '3 times')
    .replace(/\b(?:one|a)\s+half\s+of\b/g, '(1/2) times')
    .replace(/\bhalf\s+of\b/g, '(1/2) times')
    .replace(/\b(?:a|one)\s+third\s+of\b/g, '(1/3) times')
    .replace(/\bthe\s+sum\s+of\b/g, ' ')
    .replace(/\bsum\s+of\b/g, ' ')
    .replace(/\bthe\s+product\s+of\b/g, ' ')
    .replace(/\bproduct\s+of\b/g, ' ')
    .replace(/\bthe\s+difference\s+(?:between|of)\b/g, ' ')
    .replace(/\bdifference\s+(?:between|of)\b/g, ' ')
    .replace(/\bis\s+equal\s+to\b/g, ' = ')
    .replace(/\bis\s+added\s+to\b/g, ' + ')
    .replace(/\bis\s+subtracted\s+from\b/g, ' - ')
    .replace(/\bequals\b/g, ' = ')
    .replace(/\bmultiplied\s+by\b/g, ' * ')
    .replace(/\bdivided\s+by\b/g, ' / ')
    .replace(/\bdecreased\s+by\b/g, ' - ')
    .replace(/\bincreased\s+by\b/g, ' + ')
    .replace(/\badded\s+to\b/g, ' + ')
    .replace(/\bsubtracted\s+from\b/g, ' - ')
    .replace(/\bmore\s+than\b/g, ' + ')
    .replace(/\bless\s+than\b/g, ' - ')
    .replace(/\bplus\b/g, ' + ')
    .replace(/\bminus\b/g, ' - ')
    .replace(/\btimes\b/g, ' * ')
    .replace(/\band\b/g, ' + ')
    .replace(/\bis\b/g, ' = ');

  // Keep only equation characters.
  s = s
    .replace(/[^0-9x+\-*/^().= ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove empty parentheses and repeated/leading/trailing operators.
  s = s
    .replace(/\(\s*\)/g, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/=\s*[+\-*/]+/g, '=')
    .replace(/[+\-*/]+\s*=/g, '=')
    .replace(/[+\-*/]{2,}/g, (op) => (op.includes('*') || op.includes('/') ? '*' : '+'))
    .replace(/([+\-*/])\s*\)/g, '$1 0)')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[+\-*/=]+/, '')
    .replace(/[+\-*/=]+$/, '');

  if (!/=/.test(s) || !/x/.test(s)) return null;
  if ((s.match(/=/g) || []).length !== 1) return null;
  const [lhs, rhs] = s.split('=').map((part) => part.trim());
  if (!lhs || !rhs) return null;
  const equation = `${lhs}=${rhs}`;

  let solved;
  try {
    solved = solveEquation(equation);
  } catch {
    return null;
  }
  if (!solved || !solved.ok) return null;
  return result('Word problem', solved.answer, [
    step('Translate the sentence', `${clean(text)} → ${equation}`),
    ...solved.steps,
  ], { equation });
}

function solveWordProblem(text) {
  const s = clean(text).toLowerCase();
  const handlers = [
    bakeryRevenue,
    journeyCost,
    printersPacks,
    shopProfit,
    openBoxVolume,
    snailClimb,
    trainMeet,
    trainsApproach,
    borderPath,
    accelerationSimple,
    roundTripSpeed,
    maxRectangleArea,
    tankFillTime,
    physicsWork,
    distanceRateTime,
    shopping,
    workProblem,
    mixture,
    consecutiveIntegers,
    ageProblem,
    twoNumbers,
    coinProblem,
    ticketProblem,
    peopleMoney,
    numberTimes,
    digitNumber,
    rectangleSides,
    pizzaFraction,
    netRate,
    growthDoubling,
    ratioKnownPart,
    mapScale,
    inverseProportion,
    ratioProblem,
    recipeScale,
    translateLinear,
  ];
  for (const handler of handlers) {
    try {
      const r = handler(text);
      if (r && r.ok) return r;
    } catch { /* keep trying */ }
  }
  return null;
}

module.exports = { solveWordProblem, distanceRateTime, shopping, workProblem, mixture, consecutiveIntegers, ageProblem, twoNumbers, ratioKnownPart, mapScale, inverseProportion, ratioProblem, recipeScale, translateLinear, ticketProblem, coinProblem, numberWord, rectangleSides, pizzaFraction, netRate, growthDoubling, trainMeet, trainsApproach, borderPath, accelerationSimple, roundTripSpeed, maxRectangleArea, tankFillTime, digitNumber, peopleMoney, physicsWork, bakeryRevenue, journeyCost, printersPacks, snailClimb, numberTimes, shopProfit, openBoxVolume };
