'use strict';
/*
 * Geometry, trigonometry and unit conversion.  Formulas are evaluated
 * locally with exact rationals where possible and readable decimals where a
 * square root or pi is involved.
 */

const R = require('./rational');
const E = require('./expr');
const { fmt, clean, step, result, fail } = require('./solvers');

const PI = Math.PI;
const num = (v) => (typeof v === 'number' ? R.formatNumber(v) : fmt(v));

function getNum(text, names) {
  const s = clean(text).toLowerCase();
  for (const name of names) {
    const re = new RegExp(`\\b(?:${name})\\b\\s*(?:=|:|of|is)?\\s*(-?\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\d+)?)`, 'i');
    const m = s.match(re);
    if (m) {
      if (m[1].includes('/')) {
        const [a, b] = m[1].split('/').map((x) => Number(x.trim()));
        if (b) return a / b;
      }
      return Number(m[1]);
    }
  }
  return null;
}

function getPoint(text, names) {
  for (const name of names) {
    const re = new RegExp(`\\b(?:${name})\\b\\s*(?:=|:)?\\s*\\(?\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\)?`, 'i');
    const m = clean(text).match(re);
    if (m) return [Number(m[1]), Number(m[2])];
  }
  return null;
}

function wants(text, ...words) {
  const s = clean(text).toLowerCase();
  return words.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(s));
}

function areaUnit(text) {
  if (/\b(?:cm|centimet)/i.test(text)) return 'cm²';
  if (/\b(?:mm|millimet)/i.test(text)) return 'mm²';
  if (/\b(?:km|kilomet)/i.test(text)) return 'km²';
  if (/\b(?:feet|foot|ft)\b/i.test(text)) return 'ft²';
  if (/\b(?:inch|in)\b/i.test(text)) return 'in²';
  if (/\b(?:metre|meter|m)\b/i.test(text)) return 'm²';
  return 'square units';
}

function linearUnit(text) {
  return areaUnit(text).replace('²', '').replace('square units', 'units');
}

function volumeUnit(text) {
  if (/\b(?:cm|centimet)/i.test(text)) return 'cm³';
  if (/\b(?:mm|millimet)/i.test(text)) return 'mm³';
  if (/\b(?:km|kilomet)/i.test(text)) return 'km³';
  if (/\b(?:feet|foot|ft)\b/i.test(text)) return 'ft³';
  if (/\b(?:inch|in)\b/i.test(text)) return 'in³';
  if (/\b(?:metre|meter|m)\b/i.test(text)) return 'm³';
  return 'cubic units';
}

function geoAnswer(text, answer, topic, formula, substitution, extraSteps = []) {
  return result(topic, answer, [
    step('Use the formula', formula),
    step('Substitute the values', substitution),
    ...extraSteps,
    step('Compute', answer),
  ]);
}

/* ------------------------------- geometry ------------------------------- */

function sector(text) {
  if (!/\bsector\b|\barc\b/i.test(text)) return null;
  const radius = getNum(text, ['radius', 'r']);
  if (radius == null) return fail('Tell me the radius of the circle or sector.', { topic: 'Geometry' });
  const angle = getNum(text, ['central angle', 'angle', 'theta', 'θ']) ??
    Number((clean(text).match(/(\d+(?:\.\d+)?)\s*(?:degrees?|°)/i) || [])[1]);
  if (!Number.isFinite(angle)) return fail('Tell me the central angle in degrees.', { topic: 'Geometry' });
  const fraction = angle / 360;
  const isArc = /arc\s*length|\barc\b/i.test(text) && !/\barea\b/i.test(text);
  if (isArc) {
    const length = 2 * PI * radius * fraction;
    return result('Geometry', `${num(length)} ${linearUnit(text)}`, [
      step('Use the arc-length formula', 'arc length = 2πr × (θ/360)'),
      step('Substitute', `2π × ${num(radius)} × (${num(angle)}/360) = ${num(length)}`),
      step('State the arc length', `${num(length)} ${linearUnit(text)}`),
    ], { value: length });
  }
  const area = PI * radius * radius * fraction;
  return result('Geometry', `${num(area)} ${areaUnit(text)}`, [
    step('Use the sector-area formula', 'A = πr² × (θ/360)'),
    step('Substitute', `π × ${num(radius)}² × (${num(angle)}/360) = ${num(area)}`),
    step('State the sector area', `${num(area)} ${areaUnit(text)}`),
  ], { value: area });
}

function circle(text) {
  if (!/\bcircle\b/i.test(text)) return null;
  const radius = getNum(text, ['radius', 'r']);
  const diameter = getNum(text, ['diameter', 'd']);
  const r = radius != null ? radius : (diameter != null ? diameter / 2 : null);
  if (r == null) return fail('Tell me the radius or diameter of the circle.', { topic: 'Geometry' });
  if (/chord/i.test(text)) {
    const distM = clean(text).match(/(\d+(?:\.\d+)?)\s*(?:cm|mm|m|units?)?\s+from the (?:centre|center)/i)
      || clean(text).match(/(?:distance[^0-9]{0,24})(\d+(?:\.\d+)?)\s*(?:cm|mm|m|units?)?\s+(?:from|to)/i);
    if (distM) {
      const d = Number(distM[1]);
      if (d >= r) return fail('A chord cannot lie at or beyond the radius from the centre.', { topic: 'Geometry' });
      const half = Math.sqrt(r * r - d * d);
      const len = 2 * half;
      return result('Geometry', `${num(len)} ${linearUnit(text)}`, [
        step('Use Pythagoras with the radius', `Half the chord, the radius ${num(r)} and the distance ${num(d)} form a right triangle: half-chord = √(r² − d²) = √(${num(r)}² − ${num(d)}²) = √${num(r * r - d * d)} ≈ ${num(half)}`),
        step('Double it for the full chord', `Chord = 2 × ${num(half)} ≈ ${num(len)} ${linearUnit(text)}`),
      ], { value: len });
    }
  }
  const unit = areaUnit(text);
  const area = PI * r * r;
  const circumference = 2 * PI * r;
  const wantArea = wants(text, 'area');
  const wantCirc = wants(text, 'circumference', 'perimeter');
  const steps = [
    step('Identify the radius', radius != null ? `r = ${num(r)}` : `diameter = ${num(diameter)}, so r = ${num(r)}`),
  ];
  if (wantArea || !wantCirc) {
    const exact = Number.isInteger(r) ? `${r * r}π` : `${num(r * r)}π`;
    steps.push(step('Use the area formula', 'A = πr²'));
    steps.push(step('Substitute', `A = π × ${num(r)}² = ${exact} ≈ ${num(area)}`));
    steps.push(step('State the area', `${num(area)} ${unit}`));
    if (!wantCirc) return result('Geometry', `${num(area)} ${unit}`, steps, { value: area });
  }
  if (wantCirc) {
    const exact = Number.isInteger(r) ? `${2 * r}π` : `${num(2 * r)}π`;
    steps.push(step('Use the circumference formula', 'C = 2πr'));
    steps.push(step('Substitute', `C = 2π × ${num(r)} = ${exact} ≈ ${num(circumference)}`));
    steps.push(step('State the circumference', `${num(circumference)} ${linearUnit(text)}`));
  }
  const answer = wantArea && wantCirc
    ? `Area = ${num(area)} ${unit}; circumference = ${num(circumference)} ${linearUnit(text)}`
    : `${num(circumference)} ${linearUnit(text)}`;
  return result('Geometry', answer, steps, { value: wantArea && wantCirc ? { area, circumference } : circumference });
}

function rectangle(text) {
  if (!/\b(?:rectangle|rectangular)\b/i.test(text)) return null;
  let length = getNum(text, ['length', 'l']);
  let width = getNum(text, ['width', 'w', 'breadth']);
  if (length == null || width == null) {
    // Also accept "a rectangle 6 by 9" / "6 cm x 9 cm rectangle".
    const m = clean(text).match(/(\d+(?:\.\d+)?)\s*(?:cm|mm|km|m|ft|in|metres?|meters?|units?)?\s*(?:by|x|×|\*)\s*(\d+(?:\.\d+)?)/i);
    if (m) {
      length = Number(m[1]);
      width = Number(m[2]);
    }
  }
  // Relation between sides: "length is twice its width" + perimeter or area.
  if (length == null || width == null) {
    const rel = clean(text).match(/length[^.]*?(?:is\s+)?(twice|double|(\d+(?:\.\d+)?)\s*times|half)\s*(?:its|the)?\s*width/i);
    const relRev = !rel && clean(text).match(/width[^.]*?(?:is\s+)?(twice|double|(\d+(?:\.\d+)?)\s*times|half)\s*(?:its|the)?\s*length/i);
    if (rel || relRev) {
      const tok = (rel || relRev)[1];
      const mult = /half/i.test(tok) ? 0.5 : /twice|double/i.test(tok) ? 2 : Number((rel || relRev)[2]);
      const k = rel ? mult : 1 / mult;
      const perMatch0 = clean(text).match(/perimeter\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
      const areaMatch0 = clean(text).match(/\barea\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
      if (!rel && relRev) { /* width = mult*length handled by k invert below */ }
      if (relRev) {
        // width = mult * length  =>  length = width / mult
        const kk = 1 / mult;
        if (perMatch0) { const P = Number(perMatch0[1]); width = (P / 2) * (mult / (1 + mult)); length = P / 2 - width; void kk; }
        else if (areaMatch0) { const A = Number(areaMatch0[1]); length = Math.sqrt(A / mult); width = mult * length; }
      } else if (perMatch0) {
        const P = Number(perMatch0[1]);
        width = P / (2 * (k + 1));
        length = k * width;
      } else if (areaMatch0) {
        const A = Number(areaMatch0[1]);
        width = Math.sqrt(A / k);
        length = k * width;
      }
    }
  }
  // One dimension plus area or perimeter is enough to recover the other.
  if (length != null && width == null) {
    const perMatch = clean(text).match(/perimeter\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
    const areaMatch = clean(text).match(/\barea\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
    const per = perMatch ? Number(perMatch[1]) : null;
    const ar = areaMatch ? Number(areaMatch[1]) : null;
    if (per != null && per > 0) width = per / 2 - length;
    else if (ar != null && length !== 0) width = ar / length;
  } else if (width != null && length == null) {
    const perMatch = clean(text).match(/perimeter\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
    const areaMatch = clean(text).match(/\barea\b[^0-9]{0,40}?(-?\d+(?:\.\d+)?)/i);
    const per = perMatch ? Number(perMatch[1]) : null;
    const ar = areaMatch ? Number(areaMatch[1]) : null;
    if (per != null && per > 0) length = per / 2 - width;
    else if (ar != null && width !== 0) length = ar / width;
  }
  if (length == null || width == null) return fail('Tell me both the length and the width of the rectangle.', { topic: 'Geometry' });
  const area = length * width;
  const perimeter = 2 * (length + width);
  const diagonal = Math.sqrt(length * length + width * width);
  const unit = areaUnit(text);
  const asksWidth = /(?:find|what\s+is|calculate|determine|solve\s+for)\s+(?:the\s+|its\s+)?width\b|\bwidth\s*\?/i.test(text);
  const asksLength = /(?:find|what\s+is|calculate|determine|solve\s+for)\s+(?:the\s+|its\s+)?length\b|\blength\s*\?/i.test(text);
  const wantPerimeter = wants(text, 'perimeter');
  const wantDiagonal = wants(text, 'diagonal');
  if (asksWidth) {
    return geoAnswer(text, `${num(width)} ${linearUnit(text)}`, 'Geometry', 'w = P/2 - l or w = A/l', `w = ${num(width)}`, [step('Use the given information', `With length ${num(length)}, the width is ${num(width)}.`)]);
  }
  if (asksLength) {
    return geoAnswer(text, `${num(length)} ${linearUnit(text)}`, 'Geometry', 'l = P/2 - w or l = A/w', `l = ${num(length)}`, [step('Use the given information', `With width ${num(width)}, the length is ${num(length)}.`)]);
  }
  if (wantPerimeter && wants(text, 'area')) {
    return result('Geometry', `Area = ${num(area)} ${unit}; perimeter = ${num(perimeter)} ${linearUnit(text)}`, [
      step('Area', `A = l × w = ${num(length)} × ${num(width)} = ${num(area)} ${unit}`),
      step('Perimeter', `P = 2(l + w) = 2(${num(length)} + ${num(width)}) = ${num(perimeter)} ${linearUnit(text)}`),
    ], { value: { area, perimeter } });
  }
  if (wantPerimeter) {
    return geoAnswer(text, `${num(perimeter)} ${linearUnit(text)}`, 'Geometry', 'P = 2(l + w)', `P = 2(${num(length)} + ${num(width)})`, [step('Add length and width', `${num(length)} + ${num(width)} = ${num(length + width)}`)]);
  }
  if (wantDiagonal) {
    return geoAnswer(text, `${num(diagonal)} ${linearUnit(text)}`, 'Geometry', 'd = √(l² + w²)', `d = √(${num(length)}² + ${num(width)}²) = √${num(length * length + width * width)}`);
  }
  return geoAnswer(text, `${num(area)} ${unit}`, 'Geometry', 'A = l × w', `A = ${num(length)} × ${num(width)}`);
}

function square(text) {
  if (!/\bsquare\b/i.test(text) || /\b(?:square root|square units?|square meters?|square centimet)/i.test(text)) return null;
  if (/\b(?:area of a square|perimeter of a square|side of a square)\b/i.test(text) === false && !/\bsquare\b/i.test(text)) return null;
  const side = getNum(text, ['side', 's']);
  if (side == null) return null;
  const unit = areaUnit(text);
  const area = side * side;
  const perimeter = 4 * side;
  const diagonal = side * Math.SQRT2;
  if (wants(text, 'perimeter')) {
    return geoAnswer(text, `${num(perimeter)} ${linearUnit(text)}`, 'Geometry', 'P = 4s', `P = 4 × ${num(side)}`);
  }
  if (wants(text, 'diagonal')) {
    return geoAnswer(text, `${num(diagonal)} ${linearUnit(text)}`, 'Geometry', 'd = s√2', `d = ${num(side)}√2 ≈ ${num(diagonal)}`);
  }
  return geoAnswer(text, `${num(area)} ${unit}`, 'Geometry', 'A = s²', `A = ${num(side)}²`);
}

function similarTriangles(text) {
  const s = clean(text).toLowerCase();
  if (!/\btriangles?\b/.test(s) || !/\bsimilar\b|\bscale\s+factor\b/.test(s)) return null;
  const scaleM = s.match(/(?:scale\s+factor|factor|ratio)\s+(?:of\s+)?(\d+(?:\.\d+)?)/);
  const sidesM = s.match(/sides?\s*(?:of\s+)?([\d.,\s]+?)(?:\s+(?:and|with|by)|$)/);
  if (!scaleM || !sidesM) return null;
  const k = Number(scaleM[1]);
  const sides = sidesM[1].split(/[,\s]+/).map(Number).filter((v) => Number.isFinite(v));
  if (!(k > 0) || sides.length < 2) return null;
  const scaled = sides.map((v) => v * k);
  return result('Geometry', `sides ${scaled.map((v) => num(v)).join(', ')}; area × ${num(k * k)}`, [
    step('Multiply every side by the scale factor', `${sides.map((v) => num(v)).join(', ')} × ${num(k)} = ${scaled.map((v) => num(v)).join(', ')}`),
    step('Scale the perimeter', `The perimeter is multiplied by ${num(k)}.`),
    step('Scale the area', `Areas are multiplied by the square of the scale factor: ${num(k)}² = ${num(k * k)}.`),
  ], { value: scaled });
}

function triangle(text) {
  if (!/\btriangle\b/i.test(text)) return null;
  if (/\b(?:right triangle|pythagor)/i.test(text)) return null;
  const base = getNum(text, ['base', 'b']);
  const height = getNum(text, ['height', 'h', 'altitude']);
  let sideA = getNum(text, ['side a', 'a']);
  let sideB = getNum(text, ['side b', 'b']);
  let sideC = getNum(text, ['side c', 'c']);
  const triple = clean(text).match(/\bsides?\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,?\s*(?:and\s*)?(\d+(?:\.\d+)?)/i);
  if (triple) { sideA = Number(triple[1]); sideB = Number(triple[2]); sideC = Number(triple[3]); }
  const unit = areaUnit(text);
  if (base != null && height != null) {
    const area = 0.5 * base * height;
    return geoAnswer(text, `${num(area)} ${unit}`, 'Geometry', 'A = ½ × base × height', `A = ½ × ${num(base)} × ${num(height)}`);
  }
  // Triangle described only by three coordinates: area = ½|x₁(y₂−y₃) + x₂(y₃−y₁) + x₃(y₁−y₂)|.
  const pointList = [...clean(text).matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)];
  if (pointList.length >= 3 && sideA == null) {
    const x1 = Number(pointList[0][1]);
    const y1 = Number(pointList[0][2]);
    const x2 = Number(pointList[1][1]);
    const y2 = Number(pointList[1][2]);
    const x3 = Number(pointList[2][1]);
    const y3 = Number(pointList[2][2]);
    const area = Math.abs(x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2)) / 2;
    return geoAnswer(text, `${num(area)} ${unit}`, 'Geometry', 'A = ½|x₁(y₂−y₃) + x₂(y₃−y₁) + x₃(y₁−y₂)|', `A = ½|(${num(x1)})(${num(y2)} − ${num(y3)}) + (${num(x2)})(${num(y3)} − ${num(y1)}) + (${num(x3)})(${num(y1)} − ${num(y2)})|`);
  }
  if (sideA != null && sideB != null && sideC != null) {
    const perimeter = sideA + sideB + sideC;
    if (wants(text, 'perimeter')) {
      return geoAnswer(text, `${num(perimeter)} ${linearUnit(text)}`, 'Geometry', 'P = a + b + c', `P = ${num(sideA)} + ${num(sideB)} + ${num(sideC)} = ${num(perimeter)}`);
    }
    const s = (sideA + sideB + sideC) / 2;
    const radicand = s * (s - sideA) * (s - sideB) * (s - sideC);
    if (radicand < 0) return fail('Those three side lengths cannot form a triangle.', { topic: 'Geometry' });
    const area = Math.sqrt(radicand);
    return geoAnswer(text, `${num(area)} ${unit}`, 'Geometry', "Heron's formula: A = √(s(s-a)(s-b)(s-c))", `s = (${num(sideA)} + ${num(sideB)} + ${num(sideC)})/2 = ${num(s)}; A = √(${num(s)}×${num(s - sideA)}×${num(s - sideB)}×${num(s - sideC)})`);
  }
  if (/third/.test(text) && /\bangles?\b/i.test(text)) {
    const angles = [...clean(text).matchAll(/(\d+(?:\.\d+)?)\s*(?:degrees|°)/g)].map((mm) => Number(mm[1]));
    if (angles.length >= 2) {
      const third = 180 - angles[0] - angles[1];
      return result('Geometry', `${num(third)}°`, [
        step('Use the angle-sum property', 'The interior angles of a triangle add to 180°.'),
        step('Subtract the two given angles', `180 − ${num(angles[0])} − ${num(angles[1])} = ${num(third)}`),
      ], { value: third });
    }
  }
  if (/\bangles?\b/i.test(text) && /\b(?:sum|add)\b/i.test(text)) {
    return result('Geometry', '180°', [step('Use the angle-sum property', 'The interior angles of a triangle add to 180°.')]);
  }
  return null;
}

function parallelogram(text) {
  if (!/\bparallelogram\b/i.test(text)) return null;
  const base = getNum(text, ['base', 'b']);
  const height = getNum(text, ['height', 'h']);
  if (base == null || height == null) return null;
  const area = base * height;
  return geoAnswer(text, `${num(area)} ${areaUnit(text)}`, 'Geometry', 'A = base × height', `A = ${num(base)} × ${num(height)}`);
}

function trapezoid(text) {
  if (!/\btrapez(?:oid|ium)\b/i.test(text)) return null;
  let a = getNum(text, ['parallel side a', 'side a', 'a', 'base a', 'base 1']);
  let b = getNum(text, ['parallel side b', 'side b', 'b', 'base b', 'base 2']);
  const pair = clean(text).match(/\bparallel sides?\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:and|,)\s*(\d+(?:\.\d+)?)/i) ||
    clean(text).match(/\bbases?\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:and|,)\s*(\d+(?:\.\d+)?)/i);
  if (pair) { a = Number(pair[1]); b = Number(pair[2]); }
  const height = getNum(text, ['height', 'h']);
  if (a == null || b == null || height == null) return null;
  const area = 0.5 * (a + b) * height;
  return geoAnswer(text, `${num(area)} ${areaUnit(text)}`, 'Geometry', 'A = ½(a + b)h', `A = ½(${num(a)} + ${num(b)}) × ${num(height)}`);
}

function rhombus(text) {
  if (!/\brhombus\b/i.test(text)) return null;
  let d1 = getNum(text, ['diagonal 1', 'd1', 'first diagonal']);
  let d2 = getNum(text, ['diagonal 2', 'd2', 'second diagonal']);
  const pair = clean(text).match(/\bdiagonals?\s*(?:are|is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*(?:cm|mm|m|units?)?\s*(?:and|,)\s*(\d+(?:\.\d+)?)/i);
  if (pair) { d1 = Number(pair[1]); d2 = Number(pair[2]); }
  if (d1 == null || d2 == null) return null;
  const area = 0.5 * d1 * d2;
  return geoAnswer(text, `${num(area)} ${areaUnit(text)}`, 'Geometry', 'A = ½ × d₁ × d₂', `A = ½ × ${num(d1)} × ${num(d2)}`);
}

function cube(text) {
  if (!/\bcube\b/i.test(text) || /\bcube root\b/i.test(text)) return null;
  const side = getNum(text, ['side', 'edge', 's']);
  if (side == null) return null;
  const volume = side ** 3;
  const surface = 6 * side * side;
  const unit = volumeUnit(text);
  if (wants(text, 'surface')) {
    return geoAnswer(text, `${num(surface)} ${areaUnit(text)}`, 'Geometry', 'SA = 6s²', `SA = 6 × ${num(side)}²`);
  }
  return geoAnswer(text, `${num(volume)} ${unit}`, 'Geometry', 'V = s³', `V = ${num(side)}³`);
}

function rectangularPrism(text) {
  if (!/\b(?:rectangular prism|cuboid|box)\b/i.test(text)) return null;
  const length = getNum(text, ['length', 'l']);
  const width = getNum(text, ['width', 'w']);
  const height = getNum(text, ['height', 'h']);
  if (length == null || width == null || height == null) return null;
  const volume = length * width * height;
  const surface = 2 * (length * width + length * height + width * height);
  if (wants(text, 'surface')) {
    return geoAnswer(text, `${num(surface)} ${areaUnit(text)}`, 'Geometry', 'SA = 2(lw + lh + wh)', `SA = 2(${num(length * width)} + ${num(length * height)} + ${num(width * height)})`);
  }
  return geoAnswer(text, `${num(volume)} ${volumeUnit(text)}`, 'Geometry', 'V = l × w × h', `V = ${num(length)} × ${num(width)} × ${num(height)}`);
}

function sphere(text) {
  if (!/\bsphere\b/i.test(text)) return null;
  const radius = getNum(text, ['radius', 'r']);
  const diameter = getNum(text, ['diameter', 'd']);
  const r = radius != null ? radius : (diameter != null ? diameter / 2 : null);
  if (r == null) return null;
  const volume = (4 / 3) * PI * r ** 3;
  const surface = 4 * PI * r * r;
  if (wants(text, 'surface')) {
    return geoAnswer(text, `${num(surface)} ${areaUnit(text)}`, 'Geometry', 'SA = 4πr²', `SA = 4π × ${num(r)}² ≈ ${num(surface)}`);
  }
  return geoAnswer(text, `${num(volume)} ${volumeUnit(text)}`, 'Geometry', 'V = (4/3)πr³', `V = (4/3)π × ${num(r)}³ ≈ ${num(volume)}`);
}

function inscribedCylinder(text) {
  const low = clean(text).toLowerCase();
  if (!/inscribed/.test(low) || !/cylinder/.test(low) || !/cone/.test(low)) return null;
  const Rr = getNum(text, ['base radius', 'radius', 'r']);
  const H = getNum(text, ['height', 'h']);
  if (Rr == null || H == null || !(Rr > 0) || !(H > 0)) {
    return fail('Tell me the cone base radius and its height.', { topic: 'Geometry' });
  }
  const rMax = (2 * Rr) / 3;
  const hMax = H / 3;
  const coeff = (4 * Rr * Rr * H) / 27;
  const value = coeff * PI;
  const unit = volumeUnit(text);
  const lin = linearUnit(text);
  let exactPart = null;
  if (Number.isInteger(Rr) && Number.isInteger(H)) {
    exactPart = fmt(R.rat(BigInt(4 * Rr * Rr * H), 27n));
  }
  const answer = exactPart ? `${exactPart}π ${unit} (≈ ${num(value)} ${unit})` : `${num(value)} ${unit}`;
  const steps = [
    step('Use similar triangles', `For a cylinder of radius r and height h in the cone, (H − h)/H = r/R, so h = ${num(H)}(1 − r/${num(Rr)}) with R = ${num(Rr)} and H = ${num(H)}.`),
    step('Write V in terms of r', `V = πr²h = ${num(H)}π(r² − r³/${num(Rr)})`),
    step('Maximise', `Setting dV/dr = 0 gives r = 2R/3 = ${num(rMax)} ${lin} and h = H/3 = ${num(hMax)} ${lin}; the endpoints give V = 0, so this critical point is the maximum.`),
    step('Maximum volume', answer),
  ];
  return result('Geometry', answer, steps, { value });
}

function cylinder(text) {
  if (!/\bcylinder\b/i.test(text)) return null;
  const radius = getNum(text, ['radius', 'r']);
  const diameter = getNum(text, ['diameter', 'd']);
  const height = getNum(text, ['height', 'h']);
  const r = radius != null ? radius : (diameter != null ? diameter / 2 : null);
  if (r == null || height == null) return null;
  const volume = PI * r * r * height;
  const surface = 2 * PI * r * (r + height);
  if (wants(text, 'surface')) {
    return geoAnswer(text, `${num(surface)} ${areaUnit(text)}`, 'Geometry', 'SA = 2πr(r + h)', `SA = 2π × ${num(r)} × (${num(r)} + ${num(height)}) ≈ ${num(surface)}`);
  }
  return geoAnswer(text, `${num(volume)} ${volumeUnit(text)}`, 'Geometry', 'V = πr²h', `V = π × ${num(r)}² × ${num(height)} ≈ ${num(volume)}`);
}

function cone(text) {
  if (!/\bcone\b/i.test(text)) return null;
  const radius = getNum(text, ['radius', 'r']);
  const diameter = getNum(text, ['diameter', 'd']);
  const height = getNum(text, ['height', 'h']);
  const r = radius != null ? radius : (diameter != null ? diameter / 2 : null);
  if (r == null || height == null) return null;
  const slant = Math.sqrt(r * r + height * height);
  const volume = (1 / 3) * PI * r * r * height;
  const surface = PI * r * (r + slant);
  if (wants(text, 'surface')) {
    return geoAnswer(text, `${num(surface)} ${areaUnit(text)}`, 'Geometry', 'SA = πr(r + l), l = √(r² + h²)', `l = √(${num(r)}² + ${num(height)}²) ≈ ${num(slant)}; SA ≈ ${num(surface)}`);
  }
  return geoAnswer(text, `${num(volume)} ${volumeUnit(text)}`, 'Geometry', 'V = (1/3)πr²h', `V = (1/3)π × ${num(r)}² × ${num(height)} ≈ ${num(volume)}`);
}

function pyramid(text) {
  if (!/\bpyramid\b/i.test(text)) return null;
  const baseArea = getNum(text, ['base area', 'area of base']);
  const height = getNum(text, ['height', 'h']);
  if (baseArea == null || height == null) return null;
  const volume = (1 / 3) * baseArea * height;
  return geoAnswer(text, `${num(volume)} ${volumeUnit(text)}`, 'Geometry', 'V = (1/3) × base area × height', `V = (1/3) × ${num(baseArea)} × ${num(height)}`);
}

function polygon(text) {
  {
    const low = clean(text).toLowerCase();
    const sumM = low.match(/sum[^.]*?(\d+(?:\.\d+)?)/);
    if (/polygon|sides/.test(low) && /sum/.test(low) && /angle/.test(low) && sumM) {
      const sumDeg = Number(sumM[1]);
      const nSides = sumDeg / 180 + 2;
      if (Math.abs(nSides - Math.round(nSides)) < 1e-9 && nSides >= 3) {
        return result('Geometry', `${Math.round(nSides)} sides`, [
          step('Use the angle-sum formula', 'Sum of interior angles = (n − 2) × 180°'),
          step('Solve for n', `n = ${num(sumDeg)}/180 + 2 = ${Math.round(nSides)}`),
        ], { value: Math.round(nSides) });
      }
      return fail('That angle sum does not give a whole number of sides.', { topic: 'Geometry' });
    }
  }
  const m = clean(text).match(/\b(?:regular\s+)?(triangle|quadrilateral|pentagon|hexagon|heptagon|octagon|nonagon|decagon|dodecagon|(\d+)-?gon)\b/i);
  if (!m) return null;
  let n;
  if (m[1].toLowerCase() === 'triangle') n = 3;
  else if (m[1].toLowerCase() === 'quadrilateral') n = 4;
  else if (m[1].toLowerCase() === 'pentagon') n = 5;
  else if (m[1].toLowerCase() === 'hexagon') n = 6;
  else if (m[1].toLowerCase() === 'heptagon') n = 7;
  else if (m[1].toLowerCase() === 'octagon') n = 8;
  else if (m[1].toLowerCase() === 'nonagon') n = 9;
  else if (m[1].toLowerCase() === 'decagon') n = 10;
  else if (m[1].toLowerCase() === 'dodecagon') n = 12;
  else n = Number(m[2]);
  if (!n || n < 3) return null;
  const side = getNum(text, ['side length', 'side', 's']);
  const wantArea = wants(text, 'area');
  const wantPerimeter = wants(text, 'perimeter');
  if (side != null && (wantArea || wantPerimeter)) {
    const area = (n * side * side) / (4 * Math.tan(PI / n));
    const perimeter = n * side;
    if (wantArea && wantPerimeter) {
      return result('Geometry', `Area = ${num(area)} ${areaUnit(text)}; perimeter = ${num(perimeter)} ${linearUnit(text)}`, [
        step('Use the regular-polygon area formula', 'A = n·s² / (4·tan(π/n))'),
        step('Substitute', `A = ${n} × ${num(side)}² / (4·tan(π/${n})) = ${num(area)}`),
        step('Find the perimeter', `P = n·s = ${n} × ${num(side)} = ${num(perimeter)}`),
      ], { value: { area, perimeter } });
    }
    if (wantArea) {
      return result('Geometry', `${num(area)} ${areaUnit(text)}`, [
        step('Use the regular-polygon area formula', 'A = n·s² / (4·tan(π/n))'),
        step('Substitute', `A = ${n} × ${num(side)}² / (4·tan(π/${n})) = ${num(area)}`),
      ], { value: area });
    }
    return result('Geometry', `${num(perimeter)} ${linearUnit(text)}`, [
      step('Use the perimeter formula', 'P = n·s'),
      step('Substitute', `P = ${n} × ${num(side)} = ${num(perimeter)}`),
    ], { value: perimeter });
  }
  const sum = (n - 2) * 180;
  const each = sum / n;
  if (/regular|each/i.test(text)) {
    return result('Geometry', `${num(each)}°`, [
      step('Use the interior-angle sum', `(n - 2) × 180° = ${sum}°`),
      step('Divide by the number of sides', `${sum}° / ${n} = ${num(each)}°`),
    ]);
  }
  return result('Geometry', `${num(sum)}°`, [
    step('Use the polygon angle-sum formula', `(n - 2) × 180°`),
    step('Substitute n = ' + n, `(${n} - 2) × 180° = ${num(sum)}°`),
  ]);
}

function rightTriangleAngle(text) {
  const low = clean(text).toLowerCase();
  if (!/right triangle/.test(low) || !/angle/.test(low)) return null;
  const grabSide = (re) => {
    const mm = low.match(re);
    return mm ? Number(mm[1]) : null;
  };
  const opp = grabSide(/opposite[^0-9]*(\d+(?:\.\d+)?)/);
  const adj = grabSide(/adjacent[^0-9]*(\d+(?:\.\d+)?)/);
  const hyp = grabSide(/hypotenuse[^0-9]*(\d+(?:\.\d+)?)/);
  let fnName = null;
  let ratio = null;
  let ratioText = '';
  if (opp != null && hyp != null) { fnName = 'sin'; ratio = opp / hyp; ratioText = `opposite/hypotenuse = ${num(opp)}/${num(hyp)}`; }
  else if (adj != null && hyp != null) { fnName = 'cos'; ratio = adj / hyp; ratioText = `adjacent/hypotenuse = ${num(adj)}/${num(hyp)}`; }
  else if (opp != null && adj != null) { fnName = 'tan'; ratio = opp / adj; ratioText = `opposite/adjacent = ${num(opp)}/${num(adj)}`; }
  if (fnName == null) return null;
  if (fnName !== 'tan' && ratio > 1) return fail('Those side lengths cannot form that angle in a right triangle.', { topic: 'Trigonometry' });
  const rad = fnName === 'sin' ? Math.asin(ratio) : fnName === 'cos' ? Math.acos(ratio) : Math.atan(ratio);
  const deg = (rad * 180) / Math.PI;
  return result('Trigonometry', `${num(deg)}°`, [
    step('Form the ratio', `${fnName}(angle) = ${ratioText}`),
    step('Take the inverse function', `angle = ${fnName}⁻¹(${num(ratio)}) ≈ ${num(deg)}°`),
  ], { value: deg });
}

function pythagorean(text) {
  if (/ladder/i.test(text)) {
    const L = (clean(text).match(/ladder\s*(?:of\s*)?(?:length\s*)?(\d+(?:\.\d+)?)\s*(?:cm|mm|m|feet|ft|metres?|meters?)?\s*(?:long|length)?/i) || [])[1];
    const d = (clean(text).match(/(\d+(?:\.\d+)?)\s*(?:cm|mm|m|feet|ft|metres?|meters?)?\s+from the wall/i) || clean(text).match(/(?:foot|base)[^0-9]*(\d+(?:\.\d+)?)/i) || [])[1];
    if (L != null && d != null) {
      const len = Number(L);
      const dist = Number(d);
      if (dist >= len) return fail('The foot cannot be farther from the wall than the ladder length.', { topic: 'Geometry' });
      const h = Math.sqrt(len * len - dist * dist);
      return result('Geometry', `${num(h)} ${linearUnit(text)}`, [
        step('Use Pythagoras (ladder is the hypotenuse)', `h² = ${num(len)}² − ${num(dist)}² = ${num(len * len - dist * dist)}`),
        step('Take the square root', `h ≈ ${num(h)} ${linearUnit(text)}`),
      ], { value: h });
    }
  }
  if (!/(?:pythagor|right triangle|hypotenuse)/i.test(text)) return null;
  let a = getNum(text, ['leg a', 'side a', 'a']);
  let b = getNum(text, ['leg b', 'side b', 'b']);
  const c = getNum(text, ['hypotenuse', 'c']);
  const legs = clean(text).match(/\blegs?\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:and|,)\s*(\d+(?:\.\d+)?)/i);
  if (legs) { a = Number(legs[1]); b = Number(legs[2]); }
  if (a != null && b != null) {
    const h = Math.sqrt(a * a + b * b);
    const exact = Number.isInteger(a * a + b * b) ? `√${a * a + b * b}` : `√${num(a * a + b * b)}`;
    return result('Geometry', `${num(h)}`, [
      step('Use the Pythagorean theorem', 'a² + b² = c²'),
      step('Substitute', `${num(a)}² + ${num(b)}² = c²`),
      step('Add and take the square root', `c² = ${num(a * a + b * b)}, so c = ${exact} ≈ ${num(h)}`),
    ]);
  }
  if (c != null && a != null) {
    const b2 = c * c - a * a;
    if (b2 < 0) return fail('The hypotenuse must be longer than a leg.', { topic: 'Geometry' });
    const b = Math.sqrt(b2);
    return result('Geometry', `${num(b)}`, [
      step('Use the Pythagorean theorem', 'a² + b² = c²'),
      step('Solve for the missing leg', `b² = ${num(c)}² - ${num(a)}² = ${num(b2)}`),
      step('Take the square root', `b = √${num(b2)} ≈ ${num(b)}`),
    ]);
  }
  return null;
}

function vectorOps(text) {
  const low = clean(text).toLowerCase();
  const lists = [...clean(text).matchAll(/\(\s*(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)+)\s*\)/g)]
    .map((mm) => mm[1].split(',').map(Number));
  if (/dot\s+product/.test(low)) {
    if (lists.length < 2 || lists[0].length !== lists[1].length) {
      return fail('Give two vectors of the same length, for example: dot product of (1,2,3) and (4,5,6).', { topic: 'Geometry' });
    }
    const [A, B] = lists;
    const val = A.reduce((acc, x, i) => acc + x * B[i], 0);
    return result('Geometry', `${num(val)}`, [
      step('Multiply corresponding components', A.map((x, i) => `${num(x)}×${num(B[i])}`).join(' + ')),
      step('Add the products', `${A.map((x, i) => num(x * B[i])).join(' + ')} = ${num(val)}`),
    ], { value: val });
  }
  if (/magnitude|norm/.test(low) && /vector/.test(low)) {
    if (!lists.length) return fail('Give the vector components, for example: magnitude of vector (3,4).', { topic: 'Geometry' });
    const A = lists[0];
    const ss = A.reduce((acc, x) => acc + x * x, 0);
    const val = Math.sqrt(ss);
    const isPerfect = Math.abs(val - Math.round(val)) < 1e-12;
    const answer = isPerfect ? `${Math.round(val)}` : `√${num(ss)} ≈ ${num(val)}`;
    return result('Geometry', answer, [
      step('Square each component', A.map((x) => `${num(x)}² = ${num(x * x)}`).join(', ')),
      step('Add and take the square root', `√(${A.map((x) => num(x * x)).join(' + ')}) = ${answer}`),
    ], { value: val });
  }
  return null;
}

function coordinateGeometry(text) {
  let p1 = getPoint(text, ['point 1', 'p1', 'first point', 'a']);
  let p2 = getPoint(text, ['point 2', 'p2', 'second point', 'b']);
  if (!p1 || !p2) {
    const all = [...clean(text).matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)];
    if (all.length >= 2) { p1 = [Number(all[0][1]), Number(all[0][2])]; p2 = [Number(all[1][1]), Number(all[1][2])]; }
  }
  if (!p1 || !p2) return null;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const mid = [(x1 + x2) / 2, (y1 + y2) / 2];
  if (wants(text, 'midpoint')) {
    return result('Geometry', `(${num(mid[0])}, ${num(mid[1])})`, [
      step('Use the midpoint formula', 'M = ((x₁ + x₂)/2, (y₁ + y₂)/2)'),
      step('Substitute', `M = ((${num(x1)} + ${num(x2)})/2, (${num(y1)} + ${num(y2)})/2)`),
      step('Simplify', `M = (${num(mid[0])}, ${num(mid[1])})`),
    ]);
  }
  if (wants(text, 'slope')) {
    if (dx === 0) return result('Geometry', 'The slope is undefined (vertical line).', [step('Use the slope formula', 'm = (y₂ - y₁)/(x₂ - x₁)'), step('The denominator is zero', 'The line is vertical.')]);
    const m = dy / dx;
    return result('Geometry', `${num(m)}`, [
      step('Use the slope formula', 'm = (y₂ - y₁)/(x₂ - x₁)'),
      step('Substitute', `m = (${num(y2)} - ${num(y1)})/(${num(x2)} - ${num(x1)}) = ${num(dy)}/${num(dx)}`),
      step('Simplify', `m = ${num(m)}`),
    ]);
  }
  return result('Geometry', `${num(dist)}`, [
    step('Use the distance formula', 'd = √((x₂ - x₁)² + (y₂ - y₁)²)'),
    step('Substitute', `d = √((${num(x2)} - ${num(x1)})² + (${num(y2)} - ${num(y1)})²)`),
    step('Simplify', `d = √(${num(dx * dx)} + ${num(dy * dy)}) = √${num(dx * dx + dy * dy)} ≈ ${num(dist)}`),
  ]);
}

function lineThroughPoints(text) {
  if (!/\b(?:line|equation)\b/i.test(text)) return null;
  let p1 = getPoint(text, ['point 1', 'p1', 'first point', 'a']);
  let p2 = getPoint(text, ['point 2', 'p2', 'second point', 'b']);
  if (!p1 || !p2) {
    const all = [...clean(text).matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)];
    if (all.length >= 2) { p1 = [Number(all[0][1]), Number(all[0][2])]; p2 = [Number(all[1][1]), Number(all[1][2])]; }
  }
  if (!p1 || !p2) return null;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2) return result('Geometry', `x = ${num(x1)}`, [step('Find the slope', 'The line is vertical.'), step('Write the equation', `x = ${num(x1)}`)]);
  const m = (y2 - y1) / (x2 - x1);
  const b = y1 - m * x1;
  const slopeText = m === 1 ? 'x' : m === -1 ? '-x' : `${num(m)}x`;
  const equation = b === 0
    ? `y = ${slopeText}`
    : m === 0
      ? `y = ${num(b)}`
      : `y = ${slopeText} ${b < 0 ? '-' : '+'} ${num(Math.abs(b))}`;
  return result('Geometry', equation, [
    step('Find the slope', `m = (${num(y2)} - ${num(y1)})/(${num(x2)} - ${num(x1)}) = ${num(m)}`),
    step('Use point-slope form', `y - ${num(y1)} = ${num(m)}(x - ${num(x1)})`),
    step('Simplify', equation),
  ]);
}

function solveGeometry(text) {
  const s = clean(text).toLowerCase();
  // Triangle area from coordinates (shoelace-style formula) must be handled
  // before the generic coordinate handlers, which only know about distances.
  if (/triangle/.test(s) && /\barea\b/.test(s)) {
    const tri = triangle(text);
    if (tri) return tri;
  }
  if (/inscribed/.test(s) && /cylinder/.test(s) && /cone/.test(s)) {
    const insc = inscribedCylinder(text);
    if (insc) return insc;
  }
  if (/dot\s+product/.test(s) || ((/magnitude|norm/.test(s)) && /vector/.test(s))) {
    const vo = vectorOps(text);
    if (vo) return vo;
  }
  if (/coordinate|points?|midpoint|distance|slope|line through|equation of the line/.test(s)) {
    if (/slope|midpoint|distance/.test(s)) {
      const coord = coordinateGeometry(text);
      if (coord) return coord;
    }
    const line = lineThroughPoints(text);
    if (line) return line;
    const coord = coordinateGeometry(text);
    if (coord) return coord;
  }
  if (/pythagor|right triangle|hypotenuse|ladder/.test(s)) { const ra = rightTriangleAngle(text); if (ra) return ra; const r = pythagorean(text); if (r) return r; }
  if (/sector|\barc\b/.test(s)) { const r = sector(text); if (r) return r; }
  if (/circle/.test(s)) { const r = circle(text); if (r) return r; }
  if (/rectangle|rectangular/.test(s) && !/prism|box/.test(s)) { const r = rectangle(text); if (r) return r; }
  if (/square/.test(s) && !/square root|square units?/.test(s)) { const r = square(text); if (r) return r; }
  if (/similar/.test(s) && /triangle/.test(s)) { const r = similarTriangles(text); if (r) return r; }
  if (/triangle/.test(s)) { const r = triangle(text); if (r) return r; }
  if (/parallelogram/.test(s)) { const r = parallelogram(text); if (r) return r; }
  if (/trapez/.test(s)) { const r = trapezoid(text); if (r) return r; }
  if (/rhombus/.test(s)) { const r = rhombus(text); if (r) return r; }
  if (/cube/.test(s) && !/cube root/.test(s)) { const r = cube(text); if (r) return r; }
  if (/rectangular prism|cuboid|box/.test(s)) { const r = rectangularPrism(text); if (r) return r; }
  if (/sphere/.test(s)) { const r = sphere(text); if (r) return r; }
  if (/cylinder/.test(s)) { const r = cylinder(text); if (r) return r; }
  if (/cone/.test(s)) { const r = cone(text); if (r) return r; }
  if (/pyramid/.test(s)) { const r = pyramid(text); if (r) return r; }
  if (/polygon|pentagon|hexagon|heptagon|octagon|nonagon|decagon|dodecagon|\d+-?gon/.test(s)) { const r = polygon(text); if (r) return r; }
  return null;
}

/* ----------------------------- trigonometry ----------------------------- */

const EXACT = {
  0: { sin: '0', cos: '1', tan: '0' },
  30: { sin: '1/2', cos: '√3/2', tan: '√3/3' },
  45: { sin: '√2/2', cos: '√2/2', tan: '1' },
  60: { sin: '√3/2', cos: '1/2', tan: '√3' },
  90: { sin: '1', cos: '0', tan: 'undefined' },
  120: { sin: '√3/2', cos: '-1/2', tan: '-√3' },
  135: { sin: '√2/2', cos: '-√2/2', tan: '-1' },
  150: { sin: '1/2', cos: '-√3/2', tan: '-√3/3' },
  180: { sin: '0', cos: '-1', tan: '0' },
  210: { sin: '-1/2', cos: '-√3/2', tan: '√3/3' },
  225: { sin: '-√2/2', cos: '-√2/2', tan: '1' },
  240: { sin: '-√3/2', cos: '-1/2', tan: '√3' },
  270: { sin: '-1', cos: '0', tan: 'undefined' },
  300: { sin: '-√3/2', cos: '1/2', tan: '-√3' },
  315: { sin: '-√2/2', cos: '√2/2', tan: '-1' },
  330: { sin: '-1/2', cos: '√3/2', tan: '-√3/3' },
  360: { sin: '0', cos: '1', tan: '0' },
};

function exactDegrees(deg) {
  const d = ((deg % 360) + 360) % 360;
  return EXACT[d] || null;
}

function angleExpression(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (/pi/.test(s)) {
    try { return { value: R.toNumber(E.evaluate(s.replace(/\s+/g, ''))), isRadians: true }; }
    catch { return null; }
  }
  const v = Number(s);
  return Number.isFinite(v) ? { value: v, isRadians: false } : null;
}

/** Exact rational coefficient of pi when the input is a simple pi expression. */
function piCoefficient(raw) {
  const s = cleanAngleText(raw).replace(/\s+/g, '').replace(/\*/g, '');
  const m = s.match(/^([+-]?(?:\d+(?:\.\d+)?)?)pi(?:\/(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  const coefText = m[1] === '' || m[1] === '+' ? '1' : m[1] === '-' ? '-1' : m[1];
  const den = m[2] ? R.decimalToBig(m[2]) : R.ONE;
  if (R.isZero(den)) return null;
  try { return R.div(R.decimalToBig(coefText), den); } catch { return null; }
}

function piFractionText(frac) {
  const n = frac.n;
  const d = frac.d;
  if (n === 0n) return '0';
  const sign = n < 0n ? '-' : '';
  const a = n < 0n ? -n : n;
  if (d === 1n) return `${sign}${a === 1n ? '' : a}pi`;
  return `${sign}${a === 1n ? '' : a}pi/${d}`;
}

function cleanAngleText(text) {
  return clean(text)
    .replace(/−/g, '-')
    .replace(/(\d)\s*pi/g, '$1*pi')
    .replace(/pi\s*(\d)/g, 'pi*$1');
}

function trigSolve(text) {
  const s = clean(text).toLowerCase().replace(/−/g, '-');
  // Degree/radian conversion.  Accepts numeric values and pi expressions.
  let m = s.match(/(?:convert\s+)?(.+?)\s*(?:degrees?|deg|°)\s*(?:to|in|into)\s*(?:radians?|rad)\b/);
  if (m) {
    const deg = Number(m[1]);
    if (Number.isFinite(deg)) {
      const rad = deg * PI / 180;
      let exact = null;
      try { exact = piFractionText(R.div(R.decimalToBig(String(deg)), R.rat(180n))); } catch { /* numeric only */ }
      return result('Trigonometry', exact ? `${exact} rad (approximately ${num(rad)})` : `${num(rad)} rad`, [
        step('Use the conversion factor', 'radians = degrees × π/180'),
        step('Substitute', `${num(deg)} × π/180${exact ? ` = ${exact}` : ''} = ${num(rad)}`),
      ], { value: rad });
    }
  }
  m = s.match(/(?:convert\s+)?(.+?)\s*(?:radians?|rad)\s*(?:to|in|into)\s*(?:degrees?|deg|°)/);
  if (m) {
    const angle = angleExpression(cleanAngleText(m[1]));
    if (angle) {
      const deg = angle.value * 180 / PI;
      const coeff = piCoefficient(m[1]);
      const degRat = coeff ? R.mul(coeff, R.rat(180n)) : null;
      const exact = degRat
        ? `${R.isInteger(degRat) ? degRat.n : R.formatRat(degRat)}°`
        : null;
      return result('Trigonometry', exact || `${num(deg)}°`, [
        step('Use the conversion factor', 'degrees = radians × 180/π'),
        step('Substitute', `${piCoefficient(m[1]) ? piFractionText(coeff) : num(angle.value)} × 180/π${exact ? ` = ${exact}` : ''} = ${num(deg)}`),
      ], { value: deg });
    }
  }

  // Sum or difference of two exact-degree trig values, for example
  // "sin 45 degrees + cos 45 degrees".  Without this, the single-value
  // pattern below would silently return only the first term.
  m = s.match(/\b(sin|cos|tan)\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:degrees?|deg|°)\s*([+-])\s*(sin|cos|tan)\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*(?:degrees?|deg|°)/);
  if (m) {
    const evalFn = (fn, deg) => fn === 'sin' ? Math.sin(deg * PI / 180) : fn === 'cos' ? Math.cos(deg * PI / 180) : Math.tan(deg * PI / 180);
    const a = evalFn(m[1], Number(m[2]));
    const b = evalFn(m[4], Number(m[5]));
    const value = m[3] === '+' ? a + b : a - b;
    const rounded = Math.abs(value) < 1e-12 ? 0 : value;
    return result('Trigonometry', num(rounded), [
      step('Evaluate each term', `${m[1]} ${m[2]}° ≈ ${num(a)}, ${m[4]} ${m[5]}° ≈ ${num(b)}`),
      step(m[3] === '+' ? 'Add the values' : 'Subtract the values', `${num(a)} ${m[3]} ${num(b)} = ${num(rounded)}`),
    ], { value: rounded });
  }

  // Inverse functions.
  m = s.match(/(?:sin\s*(?:inverse|\^-1)|arcsin|asin)\s*(?:of\s*)?\(?\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)\s*\)?/);
  if (m) {
    const x = evalSimple(m[1]);
    if (x < -1 || x > 1) return fail('arcsin is defined for values between -1 and 1.', { topic: 'Trigonometry' });
    const rad = Math.asin(x);
    return result('Trigonometry', `${num(rad * 180 / PI)}° (${num(rad)} rad)`, [
      step('Use the inverse sine', `sin θ = ${num(x)}`),
      step('Find the angle', `θ = arcsin(${num(x)}) ≈ ${num(rad * 180 / PI)}° or ${num(rad)} rad`),
    ], { value: rad * 180 / PI });
  }
  m = s.match(/(?:cos\s*(?:inverse|\^-1)|arccos|acos)\s*(?:of\s*)?\(?\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)\s*\)?/);
  if (m) {
    const x = evalSimple(m[1]);
    if (x < -1 || x > 1) return fail('arccos is defined for values between -1 and 1.', { topic: 'Trigonometry' });
    const rad = Math.acos(x);
    return result('Trigonometry', `${num(rad * 180 / PI)}° (${num(rad)} rad)`, [
      step('Use the inverse cosine', `cos θ = ${num(x)}`),
      step('Find the angle', `θ = arccos(${num(x)}) ≈ ${num(rad * 180 / PI)}°`),
    ], { value: rad * 180 / PI });
  }
  m = s.match(/(?:tan\s*(?:inverse|\^-1)|arctan|atan)\s*(?:of\s*)?\(?\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)\s*\)?/);
  if (m) {
    const x = evalSimple(m[1]);
    const rad = Math.atan(x);
    return result('Trigonometry', `${num(rad * 180 / PI)}° (${num(rad)} rad)`, [
      step('Use the inverse tangent', `tan θ = ${num(x)}`),
      step('Find the angle', `θ = arctan(${num(x)}) ≈ ${num(rad * 180 / PI)}°`),
    ], { value: rad * 180 / PI });
  }

  // Standard trig values, including pi expressions such as sin(pi/6).
  m = s.match(/\b(sin|cos|tan|csc|sec|cot)\s*(?:of\s*)?\(?\s*((?:\d+(?:\.\d+)?\s*\*?\s*)?pi(?:\s*\/\s*\d+)?|-?\d+(?:\.\d+)?)\s*(degrees?|deg|°|radians?|rad)?\s*\)?/);
  if (!m) return null;
  const fn = m[1];
  const value = Number(m[2]);
  const unit = m[3] || '';
  let deg = null;
  let rad;
  if (/pi/.test(m[2])) {
    const angle = angleExpression(cleanAngleText(m[2]));
    if (!angle) return null;
    rad = angle.value;
    deg = rad * 180 / PI;
  } else if (/rad/.test(unit)) {
    rad = value;
    deg = value * 180 / PI;
  } else {
    deg = value;
    rad = value * PI / 180;
  }
  const exact = exactDegrees(deg);
  let exactText = exact ? exact[fn] : null;
  let numeric;
  if (fn === 'sin') numeric = Math.sin(rad);
  else if (fn === 'cos') numeric = Math.cos(rad);
  else if (fn === 'tan') numeric = Math.tan(rad);
  else if (fn === 'csc') numeric = 1 / Math.sin(rad);
  else if (fn === 'sec') numeric = 1 / Math.cos(rad);
  else numeric = 1 / Math.tan(rad);
  // tan/cot blow up at 90°, 270°, and so on.  A huge floating-point value is
  // a numeric artifact of the pole, not a usable exact value.
  if (!Number.isFinite(numeric) || Math.abs(numeric) > 1e12) exactText = 'undefined';
  if (exactText === 'undefined') {
    return result('Trigonometry', 'undefined', [
      step('Identify the angle', `${num(deg)}° = ${num(rad)} radians`),
      step('Check the denominator', `${fn}(${num(deg)}°) is undefined because the corresponding ratio divides by zero.`),
    ], { value: null, exact: 'undefined' });
  }
  const answer = exactText
    ? (Number.isFinite(Number(exactText)) && Math.abs(Number(exactText) - numeric) < 1e-12
      ? exactText
      : `${exactText} (${num(numeric)})`)
    : num(numeric);
  return result('Trigonometry', answer, [
    step('Identify the angle', `${num(deg)}° = ${num(rad)} radians`),
    step('Evaluate the function', exactText ? `${fn}(${num(deg)}°) = ${exactText} = ${num(numeric)}` : `${fn}(${num(deg)}°) ≈ ${num(numeric)}`),
    step('Check the quadrant', 'The sign follows from the quadrant of the angle.'),
  ], { value: numeric, exact: exactText || null });
}

function evalSimple(frac) {
  if (frac.includes('/')) {
    const [a, b] = frac.split('/').map(Number);
    return a / b;
  }
  return Number(frac);
}

function lawOfSinesCosines(text) {
  const raw = clean(text);
  const s = raw.toLowerCase();
  if (!/(?:law of sines|law of cosines|solve the triangle|find the missing side|find the missing angle)/.test(s)) return null;
  // Parse "A=30, B=45, a=10" style values.  Angles are uppercase and sides
  // are lowercase, so the original case must be preserved while parsing.
  const angles = {};
  const sides = {};
  for (const m of raw.matchAll(/\b([ABC])\s*=\s*(\d+(?:\.\d+)?)/g)) angles[m[1]] = Number(m[2]);
  for (const m of raw.matchAll(/\b([abc])\s*=\s*(\d+(?:\.\d+)?)/g)) sides[m[1]] = Number(m[2]);
  const knownAngles = Object.keys(angles).length;
  const knownSides = Object.keys(sides).length;
  if (knownAngles >= 2 && knownSides >= 1) {
    const [A, B] = ['A', 'B'].filter((x) => x in angles).concat(Object.keys(angles)).slice(0, 2);
    const C = 180 - (angles[A] || 0) - (angles[B] || 0);
    const a = sides.a;
    if (a == null) return fail('The law of sines needs the side opposite a known angle.', { topic: 'Trigonometry' });
    const ratio = a / Math.sin((angles.A || angles[A]) * PI / 180);
    const b = ratio * Math.sin((angles[B] || angles.B) * PI / 180);
    return result('Trigonometry', `C = ${num(C)}°, b ≈ ${num(b)}`, [
      step('Find the third angle', `C = 180° - ${num(angles.A || angles[A])}° - ${num(angles.B || angles[B])}° = ${num(C)}°`),
      step('Use the law of sines', 'a/sin A = b/sin B'),
      step('Solve for b', `b = a·sin B / sin A ≈ ${num(b)}`),
    ]);
  }
  if (knownAngles >= 1 && knownSides >= 2) {
    const C = angles.C || angles.A || angles.B;
    const a = sides.a;
    const b = sides.b;
    if (C != null && a != null && b != null) {
      const c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(C * PI / 180));
      return result('Trigonometry', `c ≈ ${num(c)}`, [
        step('Use the law of cosines', 'c² = a² + b² - 2ab·cos C'),
        step('Substitute', `c² = ${num(a)}² + ${num(b)}² - 2(${num(a)})(${num(b)})cos ${num(C)}°`),
        step('Solve', `c ≈ ${num(c)}`),
      ]);
    }
  }
  return fail('Give two angles and a side, or two sides and the included angle. For example: "A = 30, B = 45, a = 10".', { topic: 'Trigonometry' });
}

function trigIdentity(text) {
  const s = clean(text).toLowerCase().replace(/\s+/g, ' ');
  if (/sin\s*\^?2\s*\(?\s*x\s*\)?\s*\+\s*cos\s*\^?2\s*\(?\s*x\s*\)?/.test(s) || /sin2\s*x\s*\+\s*cos2\s*x/.test(s)) {
    return result('Trigonometry', '1', [
      step('Use the Pythagorean identity', 'sin²x + cos²x = 1 for every x.'),
    ]);
  }
  if (/tan\s*x\s*=\s*sin\s*x\s*\/\s*cos\s*x/.test(s)) {
    return result('Trigonometry', 'tan x = sin x / cos x', [step('Use the quotient identity', 'tan x = sin x / cos x')]);
  }
  return null;
}

function solveTrig(text) {
  const ident = trigIdentity(text);
  if (ident) return ident;
  const law = lawOfSinesCosines(text);
  if (law) return law;
  return trigSolve(text);
}

/* ------------------------------- units ------------------------------- */

const UNIT_TABLE = {
  // length, base metre
  mm: { base: 'm', factor: 0.001, label: 'millimetres' },
  millimeter: { base: 'm', factor: 0.001, label: 'millimetres' },
  millimetre: { base: 'm', factor: 0.001, label: 'millimetres' },
  cm: { base: 'm', factor: 0.01, label: 'centimetres' },
  centimeter: { base: 'm', factor: 0.01, label: 'centimetres' },
  centimetre: { base: 'm', factor: 0.01, label: 'centimetres' },
  m: { base: 'm', factor: 1, label: 'metres' },
  meter: { base: 'm', factor: 1, label: 'metres' },
  metre: { base: 'm', factor: 1, label: 'metres' },
  km: { base: 'm', factor: 1000, label: 'kilometres' },
  kilometer: { base: 'm', factor: 1000, label: 'kilometres' },
  kilometre: { base: 'm', factor: 1000, label: 'kilometres' },
  in: { base: 'm', factor: 0.0254, label: 'inches' },
  inch: { base: 'm', factor: 0.0254, label: 'inches' },
  ft: { base: 'm', factor: 0.3048, label: 'feet' },
  foot: { base: 'm', factor: 0.3048, label: 'feet' },
  feet: { base: 'm', factor: 0.3048, label: 'feet' },
  yd: { base: 'm', factor: 0.9144, label: 'yards' },
  yard: { base: 'm', factor: 0.9144, label: 'yards' },
  mi: { base: 'm', factor: 1609.344, label: 'miles' },
  mile: { base: 'm', factor: 1609.344, label: 'miles' },
  miles: { base: 'm', factor: 1609.344, label: 'miles' },
  nmi: { base: 'm', factor: 1852, label: 'nautical miles' },

  // area, base square metre
  m2: { base: 'm2', factor: 1, label: 'square metres' },
  sqm: { base: 'm2', factor: 1, label: 'square metres' },
  cm2: { base: 'm2', factor: 0.0001, label: 'square centimetres' },
  sqcm: { base: 'm2', factor: 0.0001, label: 'square centimetres' },
  mm2: { base: 'm2', factor: 0.000001, label: 'square millimetres' },
  km2: { base: 'm2', factor: 1000000, label: 'square kilometres' },
  sqkm: { base: 'm2', factor: 1000000, label: 'square kilometres' },
  ft2: { base: 'm2', factor: 0.09290304, label: 'square feet' },
  sqft: { base: 'm2', factor: 0.09290304, label: 'square feet' },
  in2: { base: 'm2', factor: 0.00064516, label: 'square inches' },
  sqin: { base: 'm2', factor: 0.00064516, label: 'square inches' },
  hectare: { base: 'm2', factor: 10000, label: 'hectares' },
  ha: { base: 'm2', factor: 10000, label: 'hectares' },
  acre: { base: 'm2', factor: 4046.8564224, label: 'acres' },

  // mass, base kilogram
  mg: { base: 'kg', factor: 0.000001, label: 'milligrams' },
  milligram: { base: 'kg', factor: 0.000001, label: 'milligrams' },
  g: { base: 'kg', factor: 0.001, label: 'grams' },
  gram: { base: 'kg', factor: 0.001, label: 'grams' },
  kg: { base: 'kg', factor: 1, label: 'kilograms' },
  kilogram: { base: 'kg', factor: 1, label: 'kilograms' },
  t: { base: 'kg', factor: 1000, label: 'tonnes' },
  tonne: { base: 'kg', factor: 1000, label: 'tonnes' },
  oz: { base: 'kg', factor: 0.028349523125, label: 'ounces' },
  ounce: { base: 'kg', factor: 0.028349523125, label: 'ounces' },
  lb: { base: 'kg', factor: 0.45359237, label: 'pounds' },
  lbs: { base: 'kg', factor: 0.45359237, label: 'pounds' },
  pound: { base: 'kg', factor: 0.45359237, label: 'pounds' },
  stone: { base: 'kg', factor: 6.35029318, label: 'stone' },

  // time, base second
  ms: { base: 's', factor: 0.001, label: 'milliseconds' },
  s: { base: 's', factor: 1, label: 'seconds' },
  sec: { base: 's', factor: 1, label: 'seconds' },
  second: { base: 's', factor: 1, label: 'seconds' },
  min: { base: 's', factor: 60, label: 'minutes' },
  minute: { base: 's', factor: 60, label: 'minutes' },
  h: { base: 's', factor: 3600, label: 'hours' },
  hr: { base: 's', factor: 3600, label: 'hours' },
  hour: { base: 's', factor: 3600, label: 'hours' },
  day: { base: 's', factor: 86400, label: 'days' },
  week: { base: 's', factor: 604800, label: 'weeks' },
  year: { base: 's', factor: 31536000, label: 'years' },

  // volume, base litre
  ml: { base: 'l', factor: 0.001, label: 'millilitres' },
  milliliter: { base: 'l', factor: 0.001, label: 'millilitres' },
  millilitre: { base: 'l', factor: 0.001, label: 'millilitres' },
  l: { base: 'l', factor: 1, label: 'litres' },
  liter: { base: 'l', factor: 1, label: 'litres' },
  litre: { base: 'l', factor: 1, label: 'litres' },
  gal: { base: 'l', factor: 3.785411784, label: 'US gallons' },
  gallon: { base: 'l', factor: 3.785411784, label: 'US gallons' },
  qt: { base: 'l', factor: 0.946352946, label: 'US quarts' },
  quart: { base: 'l', factor: 0.946352946, label: 'US quarts' },
  pt: { base: 'l', factor: 0.473176473, label: 'US pints' },
  cup: { base: 'l', factor: 0.2365882365, label: 'US cups' },
  floz: { base: 'l', factor: 0.0295735295625, label: 'US fluid ounces' },
  m3: { base: 'l', factor: 1000, label: 'cubic metres' },
  cm3: { base: 'l', factor: 0.001, label: 'cubic centimetres' },
  km3: { base: 'l', factor: 1000000000, label: 'cubic kilometres' },
  ft3: { base: 'l', factor: 28.316846592, label: 'cubic feet' },
  in3: { base: 'l', factor: 0.016387064, label: 'cubic inches' },

  // speed, base m/s
  'm/s': { base: 'mps', factor: 1, label: 'metres per second' },
  mps: { base: 'mps', factor: 1, label: 'metres per second' },
  'km/h': { base: 'mps', factor: 1000 / 3600, label: 'kilometres per hour' },
  kph: { base: 'mps', factor: 1000 / 3600, label: 'kilometres per hour' },
  mph: { base: 'mps', factor: 1609.344 / 3600, label: 'miles per hour' },
  knot: { base: 'mps', factor: 1852 / 3600, label: 'knots' },
  knots: { base: 'mps', factor: 1852 / 3600, label: 'knots' },

  // data, base byte
  b: { base: 'b', factor: 1, label: 'bytes' },
  byte: { base: 'b', factor: 1, label: 'bytes' },
  kb: { base: 'b', factor: 1024, label: 'kilobytes' },
  mb: { base: 'b', factor: 1024 ** 2, label: 'megabytes' },
  gb: { base: 'b', factor: 1024 ** 3, label: 'gigabytes' },
  tb: { base: 'b', factor: 1024 ** 4, label: 'terabytes' },
};

const TEMPS = {
  c: { label: 'Celsius', toC: (x) => x, fromC: (x) => x },
  celsius: { label: 'Celsius', toC: (x) => x, fromC: (x) => x },
  f: { label: 'Fahrenheit', toC: (x) => (x - 32) * 5 / 9, fromC: (x) => x * 9 / 5 + 32 },
  fahrenheit: { label: 'Fahrenheit', toC: (x) => (x - 32) * 5 / 9, fromC: (x) => x * 9 / 5 + 32 },
  k: { label: 'Kelvin', toC: (x) => x - 273.15, fromC: (x) => x + 273.15 },
  kelvin: { label: 'Kelvin', toC: (x) => x - 273.15, fromC: (x) => x + 273.15 },
};

function unitSolve(text) {
  if (!/\b(?:convert|conversion|how many|how much|in|to|into)\b/i.test(text)) return null;
  const s = clean(text).toLowerCase()
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/\bcubic\s+(centimetres?|centimeters?)\b/g, 'cm^3')
    .replace(/\bcubic\s+(kilometres?|kilometers?)\b/g, 'km^3')
    .replace(/\bcubic\s+(metres?|meters?)\b/g, 'm^3')
    .replace(/\bcubic\s+(feet|foot)\b/g, 'ft^3')
    .replace(/\bcubic\s+(inches?|inch)\b/g, 'in^3')
    .replace(/\bsquare\s+(centimetres?|centimeters?)\b/g, 'cm^2')
    .replace(/\bsquare\s+(millimetres?|millimeters?)\b/g, 'mm^2')
    .replace(/\bsquare\s+(kilometres?|kilometers?)\b/g, 'km^2')
    .replace(/\bsquare\s+(metres?|meters?)\b/g, 'm^2')
    .replace(/\bsquare\s+(feet|foot)\b/g, 'ft^2')
    .replace(/\bsquare\s+(inches?|inch)\b/g, 'in^2')
    .replace(/°\s*c/g, ' c')
    .replace(/°\s*f/g, ' f')
    .replace(/\bdeg(?:rees?)?\.?\s+(celsius|fahrenheit|kelvin)\b/g, '$1')
    .replace(/\bdegrees?\s+([cfk])\b/g, '$1')
    .replace(/\bdeg(?:rees?)?\.?\s+([cfk])\b/g, '$1');
  let m = s.match(/(-?\d+(?:\.\d+)?)\s*(?:°\s*)?(celsius|fahrenheit|kelvin|deg\s*c|deg\s*f|c|f|k)\b\s*(?:to|in|into)\s*(?:°\s*)?(celsius|fahrenheit|kelvin|deg\s*c|deg\s*f|c|f|k)\b/);
  if (m) {
    const value = Number(m[1]);
    const from = TEMPS[m[2].replace(/deg\s*/, '').replace(/\s+/g, '').replace('°', '')];
    const to = TEMPS[m[3].replace(/deg\s*/, '').replace(/\s+/g, '').replace('°', '')];
    if (!from || !to) return null;
    const c = from.toC(value);
    const out = to.fromC(c);
    const sym = (label) => (label === 'Kelvin' ? 'K' : `°${label[0]}`);
    return result('Unit conversion', `${num(out)} ${sym(to.label)}`, [
      step('Convert to Celsius', from.label === 'Celsius' ? `Already ${num(value)} °C` : `${num(value)} ${sym(from.label)} = ${num(c)} °C`),
      step(`Convert to ${to.label}`, `${num(c)} °C = ${num(out)} ${sym(to.label)}`),
    ], { value: out });
  }
  // "A tank holds 2.5 cubic meters. How many liters is that?"
  {
    const hm = s.match(/(-?\d+(?:\.\d+)?)\s+([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*?)\s*\.?\s*how many\s+([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*?)\s+(?:is|are)\s+(?:that|this|there)?\s*[?!.]*\s*$/);
    if (hm) {
      const out = convertValue(Number(hm[1]), hm[2], hm[3]);
      if (out) return out;
    }
  }
  // "how many cm in 2.5 m" (target first).  Units may be multi-word such as
  // "miles per hour" or "meters per second".
  m = s.match(/how many\s+([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*?)\s+(?:are\s+)?(?:in|to)\s+(-?\d+(?:\.\d+)?)\s*([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*)/);
  if (m) {
    const out = convertValue(Number(m[2]), m[3], m[1]);
    if (out) return out;
  }
  // "5 km to miles"
  m = s.match(/(-?\d+(?:\.\d+)?)\s+([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*)\s+(?:to|into|in)\s+([a-z0-9/^]+(?:\s+[a-z0-9/^]+)*)/);
  if (m) {
    const out = convertValue(Number(m[1]), m[2], m[3]);
    if (out) return out;
  }
  return null;
}

function convertValue(value, fromRaw, toRaw) {
  const fromKey = normalizeUnit(fromRaw);
  const toKey = normalizeUnit(toRaw);
  const from = UNIT_TABLE[fromKey];
  const to = UNIT_TABLE[toKey];
  if (!from || !to) return null;
  if (from.base !== to.base) return fail(`I cannot convert ${from.label} to ${to.label} because they measure different quantities.`, { topic: 'Unit conversion' });
  const baseValue = value * from.factor;
  const out = baseValue / to.factor;
  const steps = [
    step('Convert to the base unit', `${num(value)} ${from.label} = ${num(baseValue)} ${from.base}`),
    step('Convert to the target unit', `${num(baseValue)} ${from.base} = ${num(out)} ${to.label}`),
  ];
  return result('Unit conversion', `${num(out)} ${to.label}`, steps, { value: out });
}

function normalizeUnit(raw) {
  let u = String(raw || '').toLowerCase().trim().replace(/\./g, '').replace(/\s+/g, '').replace(/²/g, '2').replace(/\^/g, '');
  const aliases = {
    kilometers: 'km', kilometres: 'km', kilometer: 'km', kilometre: 'km',
    meters: 'm', metres: 'm', meter: 'm', metre: 'm',
    centimeters: 'cm', centimetres: 'cm', centimeter: 'cm', centimetre: 'cm',
    millimeters: 'mm', millimetres: 'mm', millimeter: 'mm', millimetre: 'mm',
    miles: 'mi', mile: 'mi', feet: 'ft', foot: 'ft', inches: 'in', inch: 'in',
    yards: 'yd', yard: 'yd', pounds: 'lb', pound: 'lb', lbs: 'lb', ounces: 'oz', ounce: 'oz',
    grams: 'g', gram: 'g', kilograms: 'kg', kilogram: 'kg', tonnes: 't', tonne: 't',
    seconds: 's', second: 's', minutes: 'min', minute: 'min', hours: 'h', hour: 'h',
    days: 'day', weeks: 'week', years: 'year', liters: 'l', litres: 'l', liter: 'l', litre: 'l',
    gallons: 'gal', gallon: 'gal', milliliters: 'ml', millilitres: 'ml', liters: 'l', litres: 'l', liter: 'l', litre: 'l', bytes: 'b', byte: 'b', kilobytes: 'kb', megabytes: 'mb',
    gigabytes: 'gb', terabytes: 'tb', 'kmph': 'km/h', 'kmh': 'km/h', 'milesperhour': 'mph',
    hectares: 'hectare', acres: 'acre',
    meterspersecond: 'mps', metrespersecond: 'mps', meterpersecond: 'mps', metrepersecond: 'mps',
    kilometersperhour: 'km/h', kilometresperhour: 'km/h', kilometerperhour: 'km/h', kilometreperhour: 'km/h',
    milesperhour: 'mph', mileshour: 'mph',
    metersperhour: 'km/h', metresperhour: 'km/h',
    squaremetres: 'm2', squaremeters: 'm2', squaremetre: 'm2', squaremeter: 'm2',
    cubicmetres: 'm3', cubicmeters: 'm3', cubicmetre: 'm3', cubicmeter: 'm3',
    cubiccentimetres: 'cm3', cubiccentimeters: 'cm3', cubiccentimetre: 'cm3', cubiccentimeter: 'cm3',
    cubickilometres: 'km3', cubickilometers: 'km3', cubicfeet: 'ft3', cubicinches: 'in3',
    squarecentimetres: 'cm2', squarecentimeters: 'cm2', squarecentimetre: 'cm2', squarecentimeter: 'cm2',
    squaremillimetres: 'mm2', squaremillimeters: 'mm2',
    squarekilometres: 'km2', squarekilometers: 'km2',
    squarefeet: 'ft2', squarefoot: 'ft2', squareinches: 'in2', squareinch: 'in2',
  };
  u = aliases[u] || u;
  return u;
}

function solveUnits(text) {
  return unitSolve(text);
}

module.exports = {
  solveGeometry, solveTrig, solveUnits,
  circle, rectangle, square, triangle, cube, sphere, cylinder, cone, polygon,
  pythagorean, coordinateGeometry, lineThroughPoints,
  trigSolve, lawOfSinesCosines, exactDegrees, EXACT,
  unitSolve, convertValue, UNIT_TABLE,
};
