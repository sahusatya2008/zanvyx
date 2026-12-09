<div align="center">

# SATYA AI

### A fully local, mathematics-only AI tutor that doesn't guess — it *computes*.

**Another universe of mathematical intelligence.**  
Exact arithmetic. Symbolic algebra. Calculus. Geometry. Trigonometry.  
Statistics. Probability. Matrices. Optimisation. Word problems.  
Every step revealed. Every answer verified. Everything on your machine.

[![License: Proprietary](https://img.shields.io/badge/license-PROPRIETARY-red.svg)]()
[![Runtime](https://img.shields.io/badge/runtime-100%25%20local-brightgreen.svg)]()
[![Dependencies](https://img.shields.io/badge/dependencies-zero-blue.svg)]()
[![Engine](https://img.shields.io/badge/engine-C%20%C2%B7%20Node.js%20%C2%B7%20Python3-black.svg)]()
[![Port](https://img.shields.io/badge/port-3100-orange.svg)]()
[![Model](https://img.shields.io/badge/model-9.92M%20from--scratch-8A2BE2.svg)]()
[![Tests](https://img.shields.io/badge/tests-296%2F296%20checks-success.svg)]()

Copyright © 2026 **Satya Narayan Sahu**. **All rights reserved.**  
**Strictly prohibited** to copy, modify, or use this project or any part of it  
for commercial purposes, or any purposes, without explicit written permission.  
See [LICENSE](./LICENSE).

</div>

---

## Table of contents

1. [What makes it extraordinary](#what-makes-it-extraordinary)
2. [The brain: a three-tier reasoning architecture](#the-brain-a-three-tier-reasoning-architecture)
3. [Capabilities catalog](#capabilities-catalog)
4. [Interactive step-by-step engine](#interactive-step-by-step-engine)
5. [Understanding any way a human asks](#understanding-any-way-a-human-asks)
6. [Correctness policy: never a wrong answer](#correctness-policy-never-a-wrong-answer)
7. [The 9.92M-parameter transformer, trained from scratch](#the-992m-parameter-transformer-trained-from-scratch)
8. [Architecture](#architecture)
9. [HTTP API](#http-api)
10. [Quick start](#quick-start)
11. [Project structure](#project-structure)
12. [Evaluation & verification](#evaluation--verification)
13. [Reproducibility](#reproducibility)
14. [Honest limitations](#honest-limitations)
15. [Copyright & license](#copyright--license)

---

## What makes it extraordinary

Most chatbots are a large black box asked to *recite* math. **SatyaAI is the opposite.**  
It is a ground-up mathematical reasoning engine: nothing is remembered from a pretrained model,  
nothing is phoned home, and no answer is invented. A question in — a *proof-quality* answer out,  
computed on the spot, with every derivation exposed.

- **Zero third-party libraries.** No NumPy, no PyTorch serving, no SymPy, no Transformers,  
  no cloud API, no hidden model. The symbolic core, exact rationals, BPE tokenizer,  
  hand-coded backprop, AdamW optimiser, KV-cache decoder, HTTP server, NLU router,  
  and chat UI are implemented in this repository on the **C, Python 3, Node.js, and browser standard libraries**.
- **Fully local.** No network calls at inference. No telemetry. No data leaves your machine.  
  No external API keys. It runs on a laptop, offline, deterministic.
- **Mathematics only, but *all* mathematics.** Arithmetic → advanced school/college topics →  
  hard composite word problems → optimisation → statistical reasoning. Honest, helpful  
  declines for anything outside that; **never a confidently wrong answer.**
- **Genuine understanding, not keyword matching.** A natural-language-understanding router  
  reads intent across phrasings, paraphrases, sloppy spelling, LaTeX, `casual`/`urgent`/`slang`/`shouted` tones,  
  and mixed conversation. *“hey can you solve this for me? 5x + 10 = 25”* and  
  *“Solve for x: 5x + 10 = 25”* and *“BROOO solve 5x+10=25 plz”* all reach the same verified solver.
- **Step-by-step, conversationally.** The tutor retains per-session context; `next`, `step N`,  
  `show all`, `explain`, `hint`, `answer`, `check`, `another method`, `simplify` walk you through the derivation.
- **Interactive follow-ups.** Follow-up questions are resolved against the current problem,  
  its extracted quantities, and its last results.

---

## The brain: a three-tier reasoning architecture

```text
                          ┌──────────────────────────────────────────────┐
human question (any tone) │                                              │
─────────────────────────►│ 1. NLU router + intent + conversation clean  │
                          │    • phrase stripping      • LaTeX→math      │
                          │    • tone removal          • typo correction │
                          │    • number words          • prefix/suffix   │
                          │    • schema recognition    • follow-up state │
                          └──────────────────────┬───────────────────────┘
                                                 │
                        ┌────────────────────────▼────────────────────────┐
                        │ 2. DETERMINISTIC SOLVER CORE  (verified math)   │
                        │    • exact rationals (BigInt)  • symbolic AST   │
                        │    • polynomial engine         • equations      │
                        │    • calculus    • geometry    • trigonometry   │
                        │    • stats/probability         • matrices       │
                        │    • combinatorics • number theory • sequences  │
                        │    • units      • interest     • percentages    │
                        │    • word-problem schemas      • optimisation   │
                        │    • concepts   • steps + explanation + checks  │
                        └────────────────────────┬────────────────────────┘
                                                 │ verified answer + full steps
                                                 ▼
                        ┌────────────────────────────────────────────────┐
                        │ 3. OPTIONAL EXPERIMENTAL FALLBACK               │
                        │    • 9.92M-param transformer, trained from scr. │
                        │    • only if solver DECLINES **and** client     │
                        │      explicitly passes modelFallback: true      │
                        │    • clearly labeled, never presented as proof  │
                        └────────────────────────────────────────────────┘
```

**Tier 1 — Understanding.** A hand-built natural-language front end normalises Unicode math,  
LaTeX (`\frac`, `\int_{a}^{b}`, `\sin^{3}x`, `\,dx`, `\pi`, `\sqrt`, `\left/\right`, `\cdot`, `\times`, `\div`, …),  
power words (“x squared”, “x cubed”, “x to the power of 4”), conversational lead-ins,  
urgency, emoji, misspellings (“intgrate”, “derivitive”, “intigration”, “thissss”…),  
and trailing remarks. It extracts *what* is asked, *which* quantities matter, *which* operation to run.

**Tier 2 — The verified math core.** Everything is computed, nothing is canned:

```text
Exactness      exact BigInt rationals · symbolic AST · exact radicals · exact trig values
               (π/6, π/4, π/3, …) · exact combinatorics (BigInt) · exact modular powers
               finite-difference verification · substitute-back checks · domain checks
               (extraneous roots rejected, denominators checked, improper integrals declined)
Real compute   numeric scanning + bisection · Simpson integration · numeric roots · EMI
               Gaussian elimination (exact) · matrix inverse/transpose/determinant/rank
               recursion · constructive algorithm · proof-free but checkable computation
```

**Tier 3 — Tiny transformer (fallback only).** A real decoder-only language model,  
built, trained, and served from scratch on mathematics. It is *experimental*,  
it is *not* used for verified answers, it is *off by default*, and when it fires  
it is *labeled experimental*, not presented as a verified result.

---

## Capabilities catalog

### Arithmetic
- Integer / fraction / decimal arithmetic, order of operations, brackets, `%`, factorials `!`
- Exact rational results; improper fractions; mixed numbers; `+ - * / ^`, roots `sqrt`, `cbrt`
- Fraction ↔ decimal ↔ percent conversions, percentages, percent change, increase/decrease,  
  sequential percentages (apply, reverse, find original), discounts, GST/VAT/tax,  
  simple & compound interest (incl. quarterly/monthly/weekly/daily compounding,  
  interest-time, rate, doubling), EMI / monthly payments, profit & loss, ratios,  
  proportions, inverse & joint variation, unit rate, scaling, mixture & blend problems,  
  commission, shopping, pricing, sales tax scenarios

### Algebra
- Linear equations, multi-step equations, equations with brackets, fractions, absolute value
- Quadratics (factoring, completing square, quadratic formula, discriminant, exact + approx roots,  
  repeated roots, no-real roots, complex roots where supported), cubic & higher polynomials,  
  rational-root extraction, radical equations (extraneous rejection), logarithmic &  
  exponential equations (`a^x = b`, `a^(x+c) = k`, `a^(px+q) = k`, `e^x = a`, `ln x = k`,  
  log base `a`, `ln`, `log`, `log10`, `log2`), absolute-value equations,  
  inequalities (linear, quadratic, sign intervals, interval output, discriminant edge cases)
- Systems of linear equations (2×2, 3×3, n×n, exact Gaussian elimination)
- Simplify, expand, factor, evaluate at a point, conditional evaluation  
  (“if 3x + 7 = 22, what is 5x − 2?”), expression parsing, implicit multiplication `2x`, `(x+1)(x-1)`, `2 sin x`
- Functions: `f(x)`, `g(x)`, evaluation, composition `f(g(3))`, inverse (linear),  
  `f(x) = ...`, powers `sin^2 x`, `sin^3 x + cos^3 x`, products, quotients, chains

### Calculus
- Derivatives: polynomials, sums, products, quotients, powers, constant multiples,  
  chain rule, `sin`, `cos`, `tan`, `ln`, `exp`, `sqrt`, `e^(kx)`, `ln(x^2+1)`, `x^x`,  
  `sin(x^2)`, `sin^3`, `cos^3`, implicit-style `\frac{d}{dx}` LaTeX,  
  clean simplified output, “x cubed”, “x squared”
- Integrals: indefinite & definite, polynomials, powers, constant multiples,  
  `1/x`, `ln`, `sin`, `cos`, `e`, `e^(kx)`, `sin^2`, `cos^2`,  
  rational functions (polynomial division + `ln|ax+b|`, `ln|x|`, `ln|x+2|`,  
  exact-division quotients, `(x-2)/(x+2)`, `(x²-1)/(x-1)`, `x/(x+3)`, `(2x+3)/(x+1)`,  
  `(x-2)/(x+2)`, inverse-tangent `∫1/(x²+1)`, chain rule for simple `kx` arguments,  
  bounds evaluation, numerical Simpson fallback, **improper-divergence honesty**  
  (e.g. `∫1/x from 0 to 1`, `∫1/x from 1 to infinity` declined, never faked),  
  multi-part LaTeX `\int_{0}^{\pi/2}`, `\int_0^1`, `\int _{0}^{\pi /2}`,  
  area between curves (`y=x²` & `y=x`, `x²` & `0`), area under a curve
- Limits: direct substitution, removable `0/0` factors, rational functions at 0/±∞,  
  leading-degree analysis, infinity, `sin(x)/x`, `(1+1/x)^x`, `(e^x−1)/x`, `ln` forms,  
  one-variable real limits
- Tangent lines, point-slope + simplified slope form, tangent at `x = a`
- Optimisation: maximum area for fixed perimeter, *minimum perimeter* for fixed area,  
  maximum rectangle/open-box volume, inscribed-cylinder-in-cone max volume,  
  rectangle sides from area+perimeter, sides from relations, square vs rectangle extremes,  
  inscribed shapes, optimisation word problems
- Acceleration, rates of change, marginal-style discrete problems,  
  expected-value recurrences, accumulation scenarios

### Geometry
- Circle, square, rectangle, triangle (base+height, Heron, sides, angle-sum,  
  **area from 3 coordinates** shoelace, perimeter, third angle, right-triangle angle from  
  opposite/adjacent/hypotenuse, triangle inequality checks), parallelogram,  
  trapezoid, rhombus (sides or **diagonals**), cyclic shapes,  
  similar triangles (scale factor, corresponding sides, area scale `k²`),  
  similar shapes, Pythagoras (hypotenuse, missing leg, right-triangle checks,  
  **ladder**, **chord**, legs, right-triangle angle, elevation/depression style reads),  
  Pythagorean triples, triples generation, sector (area + arc length, degrees + radians),  
  arc length, regular polygons (n-gon, interior angle sum, interior/exterior angles,  
  **sides from angle sum**, area & perimeter), inscribed shapes,  
  cube, rectangular prism, sphere, cylinder, cone, pyramid,  
  **inscribed cylinder in cone**, **border / path / frame / deck / margin width**  
  (outside & inside), **maximum-area rectangle**, **minimum-perimeter rectangle**,  
  area & perimeter **and** both, volume, surface area, distance, midpoint, slope,  
  line through points, point-line forms, coordinate checks
- Constructions read in natural language; diagrams inferred from given quantities;  
  unit-aware output (cm², m², in², ft², km², m³, cm³, in³, square units, cubic units);  
  composite shapes where deterministic decomposition exists
- **Vectors:** dot product, magnitude/norm, components; magnitude `|a + bi|`

### Trigonometry
- `sin`, `cos`, `tan`, `sec`, `csc`, `cot`, `asin`, `acos`, `atan`, arcsin/arccos/arctan,  
  hyperbolic forms where supported, degrees & radians, `π`,  
  exact special angles (0°, 30°, 45°, 60°, 90°, 120°, …), `sin(pi/4)`, `cos(pi/3)`,  
  `sin(30°)`, `cosd`, `sind`, `tand`, degree↔radian conversion,  
  **trigonometric equations** (`sin x = k`, `cos x = k`, `tan x = k`,  
  range `between 0 and 360`, `0 ≤ x ≤ 360`, principal value + symmetry + period,  
  all solutions in range, no-solution detection `|sin| > 1`),  
  law of sines, law of cosines, ambiguous-case honesty,  
  right-triangle solving, sine ratio inversion, cosine ratio inversion, tangent ratio inversion
- Verified numerically + symbolically; trig *integrals/differentiation* supported  
  (`sin`, `cos`, `sin^2`, `cos^2`, `sin^3`, `cos^3`, `sin(x²)`, `cos(kx)`, `sin(3x)`, …)

### Statistics
- Mean (+ exact rational mean), median, mode (multi-modal + no-mode), range, sum, count,  
  **quartiles Q1/Q3**, **IQR**, percentiles where supported,  
  population variance, sample variance, population SD, sample SD,  
  data lists, stem-and-leaf style input, frequency-weighted input where supported,  
  **weighted average** (value + weight pairs, verified weights, `weighted average of 80  
  with weight 2 and 90 with weight 3`), reverse-average (find sum from mean×count),  
  multi-statistic questions (mean + median + mode together, area + perimeter together)
- Conditional-probability scenarios, tree-reasoning scenarios,  
  fair/unfair setups where counts are given

### Probability & combinatorics
- Fair coins (1..n flips, exactly k heads, at least k heads, at most k heads,  
  all heads, all tails, both heads, at least one head, at least one tail,  
  P(heads), P(at least one...), P(all...), probability of patterns in fair tosses)
- Fair dice (single die, two dice, n dice, sums, sum targets, max/min,  
  P(sum = k), P(sum ≥ k), P(sum ≤ k), matching faces, parity,  
  **expected value**, expected value of sums, **expected number of rolls**  
  (threshold sums, absorbing recurrences, e.g. rolls until sum ≥ n))
- Cards (52-card deck, suits, ranks, aces, kings, queens, jacks, face cards,  
  draw one, draw n without replacement, draw n with replacement,  
  P(suit), P(rank), P(suit + rank), two-hearts, both-red etc.)
- Colored balls / marbles (mixed bags, totals, P(color), P(color + color),  
  draws with/without replacement, simplified exact fractions, `5/33`, `5/12 × 4/11 → 5/33`)
- Tickets / raffle scenarios, matching problems, birthday-style scenarios  
  where supported, **combinations C(n,k)**, **permutations P(n,k)**,  
  arrangements, subsets, orderings, restrictions where modeled,  
  Binomial probability `C(n,k) p^k (1-p)^{n-k}`, **Poisson** where supported

### Number theory & discrete
- Primality, prime factors, prime factorisation, smallest/largest prime factor,  
  divisors, proper divisors, number of divisors, sum of divisors,  
  GCD, HCF, LCM (2+ numbers), Euclidean algorithm, gcd/lcm chains,  
  digit problems (digit sum, digit product, reversed digits, place value,  
  two-digit conditions, digit constraints), remainders,  
  **modular arithmetic**: `a mod m`, `a^n mod m`, **modular exponentiation**  
  (fast repeated squaring, BigInt, no giant powers),  
  **remainder when a^n is divided by m**, **last digit**, **last k digits**,  
  Euler φ / Euler reduction where gcd=1, Fermat checks where applicable,  
  **Chinese-remainder scenarios** where supported, congruences where solvable,  
  **Fibonacci**, arithmetic sequences, geometric sequences,  
  nth term, term count, sum of first n, sum from a to b, sums of evens/odds,  
  sum of multiples in a range, recursive sequences, recurrence checks,  
  **Roman numerals** both directions,  
  **Number bases** (binary, octal, decimal, hexadecimal, base-k up to 36,  
  conversion both directions, arithmetic-in-base checks,  
  **fractional-base conversion** (`0.5 → 0.1₂`, `10.5 → 1010.1₂`,  
  non-terminating expansion flagged truncated, exact integer part + fraction part,  
  leading `-`), number-base phrasing variants

### Word problems (multi-step composite schemas, any tone, real math)
- **Rate · time · distance:** speed, time, distance, unit conversion,  
  same-speed proportionality, average speed (arithmetic + harmonic / round trip),  
  two-mover meeting (same direction, opposite, chasing, head start,  
  relative speed, meeting time + place + distance),  
  trains (schedules, leave at X, arrival at Y, 12-hour + 24-hour time,  
  waiting periods, speed differences, rest stops),  
  **segmented journeys** (multi-phase speeds, per-phase distances/times,  
  remaining distance, rest breaks, fuel consumption per phase,  
  fuel price, overtime bonus on total-duration threshold, **total combined cost**),  
  fuel efficiency, upstream/downstream, current, wind,  
  boats, rivers, pipes, tanks, pools, reservoirs,  
  **fill + leak** (inlet + outlet rates, initial level, target level,  
  time to reach/overflow/drain, net rate),  
  tank levels, cistern problems, mixing flows
- **Money & commerce:** unit price, bulk pricing, profit, loss, markup, discount,  
  final price, percentage discount + tax, GST, VAT, invoice totals,  
  cashback, commission, revenue, sales, margins, shopkeeper profit  
  (buy n at X, sell k at Y, sell rest at Z, total profit/loss),  
  **bakery / production pipelines** (production rates per hour, production hours,  
  defect/misprint % per item source, unsold % per item,  
  discounted repricing, item subtotal, **conditional flat delivery fee**  
  threshold (added if total < X, waived if total ≥ X),  
  **packs** (complete packs from good items, pack size, price per pack,  
  leftover donation/rejection, total revenue)),  
  **two-machine production** (relative speed +X% faster, +X% slower,  
  twice as fast, k× as fast, combined output in hours, per-unit defect rates,  
  pack conversion, revenue),  
  simple/compound interest, installments, EMI,  
  depreciation, appreciation, investments, taxes, budgets,  
  expenses, savings, salary percentages, salary increase then decrease,  
  cost sharing, splitting bills, invoice arithmetic
- **Number relationships:** two numbers (sum + product, sum + difference,  
  sum + ratio, product + sum, consecutive integers, consecutive evens/odds,  
  digit relations, reversal), ages (current age, older/younger by k,  
  k times as old, sum of ages, future + past ages,  
  when will X be k times Y, years ago, years from now),  
  age with ratios, ages with sums + differences,  
  **conditional evaluation**, inverse numeric scenarios
- **Geometry word problems:** frames, borders, walking paths, decks, patios,  
  margins, picture frames, rectangular gardens/fields/lawns/pools,  
  perimeter + area + sides, sides from relations, inscribed shapes,  
  area + perimeter both, triangle + rectangle + circle composites where supported,  
  scaling, map scales, photo enlargement,  
  similar figures, scale factor, area scaling `k²`, volume scaling `k³`,  
  painting/fencing/tiling costs, cost per unit area,  
  room dimensions, flooring, land areas, unit conversion in word problems
- **Science-style word problems:** speed, distance, time, acceleration,  
  work against gravity, force-related `W = mgh`,  
  unit conversions embedded in sentences, averages over segments,  
  density/volume/mass relations where supported,  
  **mixture**: acid/sugar/salt/alcohol, concentration %, volumes,  
  dilution, adding pure/solution, finding amount to add,  
  final concentration, two-solution blending,  
  **work-rate**: A takes t₁, B takes t₂, together, inverse-work,  
  partial completion, workers × days × rate, remaining work,  
  **recipes & scaling**,  
  cooking quantities, ratio scaling, **map scale**,  
  **inverse proportion**, **direct proportion**, **ratio**,  
  measurement conversion, temperature conversion in context,  
  currency-style problems (₹, $, €, £, rupees/dollars/euros/pounds),  
  international wording, casual punctuation, emotional preambles,  
  multi-sentence context, instructions inside the question

### Conversation & concepts
- Greetings, “how are you”, thanks, help, capability questions,  
  “what can you do”, identity, math concepts (definitions, intuition,  
  “what is a prime number”, “what is a fraction”, “what is the mean”,  
  Pythagorean theorem, theorems, terminology),  
  frustrated users, “wrong”, “it doesn't work”, “same thing every day”,  
  non-English-style punctuation, emoji-only noise handling,  
  out-of-scope honest declines (no poetry, no coding, no trivia guessing,  
  no medical/legal/financial advice beyond arithmetic),  
  friendly refusal + offer to solve the math, safe handling of malformed input,  
  long messages, multi-problem messages where separable,  
  **follow-ups on your last solved problem in the same session**

### Units & conversion
- Length: mm, cm, m, km, inches, feet, yards, miles, nautical miles,  
  metre/meter variants, square units, cubic units, area, volume
- Mass: mg, g, kg, tonnes, ounces, pounds, stone, lbs, kilograms, grams
- Time: ms, s, min, h, days, weeks, years, hours, minutes, seconds,  
  composite `h + min`, `h h m`, clock time, 12/24-hour,  
  AM/PM, schedules, elapsed time, duration arithmetic
- Volume: ml, l, kl where supported, m³, cm³, in³, ft³,  
  gallons, quarts, pints, cups, fluid ounces, liters/litres  
- Speed: m/s, km/h, mph, knots, `km per hour`, `miles per hour`,  
  `meters per second`, conversion both ways
- Temperature: Celsius, Fahrenheit, Kelvin, degrees, conversions both ways,  
  temperature change vs absolute
- Data: bytes, kilobytes, megabytes, gigabytes, terabytes,  
  binary vs decimal KB confusion honesty
- Sound/power/etc. when supported; unknown units honestly declined  
- **Compound units:** `km/h`, `m/s`, `miles per hour`, `liters per minute`,  
  `₹ per kg`, `$ per hour`, `km/L`, `m²`, `m³`, `cm²`, `cm³`, `sq ft`, `cu ft`  
  (where supported), dimensional consistency checks —  
  never silently convert incompatible quantities

---

## Interactive step-by-step engine

When a math problem is solved, SatyaAI retains a per-session `last` solution  
and a `cursor` tracking revealed steps. The full derivation is generated  
by the solver itself — every step has a title + detail; nothing is padding.

**Conversation commands** (recognised flexibly, in any session):

| Command | What it does |
| --- | --- |
| `next` · `next step` · `continue` · `go on` | Reveal the next step in order |
| `step N` · `show step N` · `go to step N` | Jump directly to numbered step N |
| `show all` · `show everything` · `full solution` · `all steps` | Reveal everything remaining + full solution |
| `explain` · `explain N` · `why N` · `explain this step` | Explain a step (or re-derive) in plain language |
| `hint` · `give me a hint` · `nudge` | Nudge toward the next step *without* giving the answer |
| `answer` · `final answer` · `what's the result` | Reveal the final answer only |
| `check` · `verify` · `is that right?` · `are you sure` | Verify a proposed value against the solution |
| `another method` · `alternative method` · `another way` · `different approach` | Derive by an alternative route |
| `simplify` · `simplify the answer` | Simplify a chosen expression / the final answer |
| `answer` + proposed value + `check` | Check `x = 3` against the solution |

**Routing intelligence:** follow-ups are resolved against current session context.  
Greetings, tangents, and declines *don't* destroy the stored problem; `next`  
after `hello` still continues the current derivation. New math problems  
supersede the old; `sessionId` scopes memory; `/api/session/clear` resets.  
Stored solutions persist across follow-ups within a session (bounded retention,  
in-memory, single process); they are *not* shared across sessions.

---

## Understanding any way a human asks

The NLU layer does not match fixed keyword templates. It recognises the  
*mathematical situation* across wording. Real phrasings it accepts include:

```text
"What is 2 + 3 * 4?"          "Could you please work out (2/3) / (4/9)?"
"solve for x: 2x + 5 = 17"    "i am stuck on this problem can you walk me
                                through the steps for 3x + 7 = 22"
"URGENT: pls help solve 9x - 4 = 5x + 8!!!"   "SOLVE 2X + 3 = 11"
"PLSSS HELP 😭 derivative of x^5 - 2x^3 + x (due tomorrow!!)"
"brooo solve thissss 4x-3=17 i beg"   "yo whats the integral of x^2"
"integration of 2"            "intgrate sinx plz"      "∫ x^2 dx"
"Evaluate ∫ from 0 to pi/2 of sin^3 x dx"
"\(\int_{0}^{\pi /2}\frac{\sin^{3}x}{\sin^{3}x+\cos^{3}x}\,dx\)"
"find the area of a rectangle whose length is twice its width
 and perimeter is 54 cm; what is its area?"
"A snail is at the bottom of a 10-foot well. Each day it climbs up 3 feet,
 and each night it slips back 2 feet. On which day does it reach the top?"
"How much 30% acid do I add to 50 liters of 10% acid to get a 20% solution?"
"if every day you will say the same thing..."   (still answered kindly)
```

- **Tones:** shouting, casual slang, politeness, emotional preambles,  
  urgency, frustration, emoji noise, typos, missing spaces, shouty caps,  
  trailing remarks like *“(careful with convention)”* or *“(due tomorrow!!)”*,  
  conversational lead-ins, polite prefixes, “please”, “pls”, “plz”,  
  “can u”, “bro”, “yo”, “hi”, “hey”, “so”, “basically”,  
  mixed instructions + question, multi-sentence narrative setup
- **Formats:** plain text, Unicode math, LaTeX `\( \)`, `\[ \]`, `$`,  
  `\frac`, `\dfrac`, `\int`, `\sin`, `\cos`, `\sqrt`, `\pi`,  
  sub/superscripts, `x^2`, `x²`, `x³`, implicit multiplication,  
  absolute value `|x + 3|`, `abs(x)`, floor/ceil, factorial,  
  degree `°`, `π`, `e`, `i`, complex `a + bi`, vectors `(1,2,3)`,  
  matrices `[[1,2],[3,4]]`, piecewise reading where supported
- **Language:** clear English; casual grammar; misspellings corrected  
  for known math terms; number words (“twice”, “thrice”, “three times”,  
  “two-thirds”, “four fifths”, “x cubed”); Roman-numeral conversion;  
  honest request to clarify only when truly ambiguous;  
  honest decline only when truly unsupported — never a fabricated answer

---

## Correctness policy: never a wrong answer

**Correctness over coverage.** A safe-but-useless answer isn't acceptable;  
a confidently wrong answer is worse. Every answer shown as verified  
is *computed*, then checked where possible:

```text
✓ exact arithmetic        — integer/fraction exactness, no floating error
✓ substitute back         — candidate solutions re-inserted into original
✓ reject extraneous       — radicals, logs, domain, denominators rechecked
✓ verify identities       — numeric + symbolic cross-checks
✓ bound evaluation        — definite integrals re-evaluated; singularities caught
✓ check geometry          — triangle inequality, positive dimensions,
                            angle consistency, inscribed feasibility
✓ check statistics        — list completeness, denominator counts, p ∈ [0,1]
✓ check probability       — exhaustive enumeration for finite cases;
                            complement checks; normalisation
✓ check word problems     — re-read extracted quantities; unit consistency;
                            plausibility checks; result re-derivation
✓ multi-variant testing   — every shipped feature tested against variants
```

**What it will *not* do:** invent numbers; pick a random reading of an  
ambiguous problem; skip hypotheses; silently square both sides without  
rejecting extraneous roots; integrate a divergent integral; claim a proof;  
answer out-of-scope trivia; answer from the neural model unless explicitly  
requested. When something is outside the solvers it returns a short honest  
decline listing what would make it solvable. **“I don't know” beats “wrong.”**

---

## The 9.92M-parameter transformer, trained from scratch

The optional neural fallback is a real transformer — every piece hand-built:

- **Architecture:** decoder-only, pre-norm LayerNorm (`ε = 1e-5`),  
  learned token + positional embeddings, causal masked multi-head self-attention,  
  feed-forward `C → F → C`, **GELU** (tanh approximation),  
  final LayerNorm, **tied** output embedding (LM head shares `wte`),  
  KV-cache incremental inference, temperature + top-k + top-p sampling,  
  repetition penalty, stop tokens
- **Config:** `n_layer=12`, `n_head=8`, `n_embd=256`, `block_size=256`,  
  `n_ff=1024`, `vocab_size=1460` → **9,916,928 parameters**  
  (measured; no pretrained weights; vocabulary + merges built from scratch;  
  the vocabulary is a **byte-level BPE** (1,200 merges + 260 byte tokens +  
  4 special tokens `<|system|>`, `<|user|>`, `<|assistant|>`, `<|end|>`),  
  trained locally; vocabulary + merge table + tokenized corpus packed;  
  max example length; all artifacts generated on disk in `datasets_math*`)
- **Training from scratch:** `tools/train_torch_10m.py` (PyTorch CPU-BLAS trainer;  
  identical architecture; **answer-only loss** mask matching the C engine  
  `model_build_answer_mask`; only tokens inside `<|assistant|> ... <|end|>`  
  count; AdamW; separate decay/no-decay groups; **warmup + cosine schedule**;  
  gradient clipping; **checkpoint on best validation loss**;  
  engine-format export (`SATYAMOD`, version, config, packed float32,  
  tensor layout matching `bind_tensors`); verified by reloading + running  
  in the C engine; fallback C trainer available (`engine/satya train  
  --model 12,8,256,256,1024`, slower); `scripts/train_10m.sh` reproduces;  
  **1,500 steps**, batch 32, lr 0.0012, warmup 150, seed 20261206,  
  final checkpoint `checkpoints/satya_math_best.bin`  
- **Corpus:** ~40.5K procedural mathematics examples (exact arithmetic,  
  algebra, geometry, trig, statistics, probability, matrices,  
  number theory, word problems, concepts, conversation)  
  → tone-augmented ~59.8K (`tools/augment_tones.py`,  
  casual / polite / urgent / shouty / slang variants with **identical answers**,  
  answer-preserving augmentation, deterministic seed)  
  → `datasets_math10` packed; source categories + per-category counts  
  recorded in `datasets_math*/meta.json`
- **Measured result:** best validation loss **0.5746**  
  (vs 0.6212 for the earlier 1.5M checkpoint).  
  **Honesty check:** a small transformer at 9.92M *learns style;*  
  it is *not* reliable at raw arithmetic or hard reasoning.  
  Greedy short-answer checks score only ~2/11; free-form output can be wrong.  
  That is precisely why it is **never** the source of verified answers.
- **Safety:** no general-purpose pretrained content; mathematics-only corpus;  
  no cloud calls; no secrets in prompts; no external retrieval.

**The transformer is an *experimental fallback*,** not a replacement  
for the verified solver. It is used only when (1) the solver honestly  
declines, (2) `modelFallback` is explicitly `true`, and (3) the client  
knows output is unverified. Every such reply is prefixed  
*“Generated by the small experimental transformer, not by the math engine.  
Treat it as a fallback, not a verified answer.”*

---

## Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ BROWSER  (vanilla JS + CSS + HTML; progressive step card; dark premium UI) │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │ POST /api/chat   (sessionId + message)
                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ NODE.JS SERVER  (server/server.js; standard library only)                  │
│  • request validation     • session store      • step cursor               │
│  • follow-up dispatch     • JSON API           • static file serving       │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │
              ┌─────────────────────▼───────────────────────┐
              │ SERVER/MATH  (pure JS; exact; verified)     │
              │                                             │
              │  index.js       NLU router + orchestration  │
              │                 + conversational cleaning   │
              │                 + follow-ups + concepts     │
              │                 + LaTeX + power words       │
              │  expr.js        tokenizer · recursive-      │
              │                 descent parser · AST ·      │
              │                 evaluation · polynomials ·  │
              │                 derivative/integral helpers │
              │                 + symbolic simplification   │
              │  rational.js    exact BigInt fractions      │
              │  solvers.js     arithmetic · algebra ·      │
              │                 equations · inequalities ·  │
              │                 exp/log · trig equations ·  │
              │                 abs · complex · calculus ·  │
              │                 optimisation · sequences ·  │
              │                 percentages · interest ·    │
              │                 EMI · profit · ratios ·     │
              │                 number theory · modular ·   │
              │                 bases · Roman · function    │
              │  geometry.js    2D/3D geometry · trig ·     │
              │                 polygons · coordinates ·    │
              │                 vectors · units · conversion│
              │  data.js        statistics · probability ·  │
              │                 combinatorics · matrices    │
              │  word.js        multi-step word-problem     │
              │                 schemas (see catalog above) │
              │  concepts.js    exact-phrase math concepts  │
              └──────────────────┬──────────────────────────┘
                                 │ (only on honest decline + modelFallback)
                                 ▼
              ┌──────────────────────────────────────────┐
              │ C ENGINE  (engine/*.c; CPU; no deps)     │
              │  tokenizer.c  byte-level BPE encode/     │
              │               decode + special tokens    │
              │  model.c      transformer fwd + manual   │
              │               backward · KV cache ·      │
              │               sampling · verified export │
              │  util.c       tensor allocation ·        │
              │               checkpoint + state I/O     │
              │  main.c       `train` / `generate` /     │
              │               `serve` (hex line protocol)│
              └──────────────────────────────────────────┘
                                 │ persistent subprocess `engine/satya serve`
                                 ▼
             answer + full steps + source + session state  →  Browser
```

**Persistence model.** Sessions are in-memory per server process keyed by  
`sessionId`, retaining `last` (answer + steps + topic + input + value)  
and `cursor`; greetings/declines don't clear them. No database, no disk  
session logs, no telemetry. Checkpoint files (`.bin`) hold model weights;  
`checkpoints/model_info.json` records architecture + training provenance.  
**Security posture.** No eval of user input; user text never reaches a  
shell; safe JSON parsing; size limits; local-only bind; no outbound calls;  
no secrets; proprietary content flagged. The tutor cannot execute code  
requested by a user.

---

## HTTP API

Base URL `http://127.0.0.1:3100`. Content-Type `application/json`.  
CORS + `OPTIONS` supported for local front-end reuse. Static assets served  
from `web/`. Port: `PORT` env or first CLI arg; default **3100**; host  
defaults to loopback; override `HOST`. Port 3000 is reserved by another  
project on this machine and is *not* used; port 3000/`snsx.earth`  
belongs to **SNSX SPACE**; SatyaAI keeps **3100** separate.

### `POST /api/chat`

**Request**

```json
{
  "sessionId": "optional-stable-id",
  "message": "Solve x^2 - 5x + 6 = 0  (or 'next', 'step 2', 'show all', 'hint', ...)",
  "modelFallback": false
}
```

`modelFallback` defaults to `false`. Any instruction inside the message  
to enable it does not count; the caller itself must set it.

**Response** (always JSON; `ok` indicates a verified/handled answer  
vs honest decline; `source` says who produced it)

```json
{
  "sessionId": "…",
  "ok": true,
  "topic": "Algebra",
  "answer": "x = 3 or x = 2",
  "text": "x = 3 or x = 2",
  "steps": [ { "title": "…", "detail": "…" } ],
  "source": "math",
  "value": "3",
  "approximate": false,
  "revealed": 1,
  "totalSteps": 5,
  "followUp": false,
  "cursor": 0,
  "followUps": ["next step", "step N", "explain", "show all", "hint", "answer", "check", "another method"]
}
```

- `source: "math"` — verified deterministic answer  
- `source: "unsupported"` / `"decline"` — honest, helpful decline  
- `source: "model"` — *experimental* transformer fallback (explicitly  
  requested; `warning` banner included; **not verified**)  
- Follow-up responses keep `answer`, `text`, `steps`, `cursor`, `followUp: true`  
  and include which step(s) were revealed; `sessionId` echoed  
- Malformed JSON, empty message, oversize input → clean JSON error,  
  HTTP 4xx; server never crashes on bad user input

### `GET /api/health`
```json
{ "ready": true, "math": true, "model": true, "error": null }
```
Reports whether the math engine is loaded, whether an optional checkpoint  
is available, model header info when readable, session count, version.

### `GET /api/status`
Extended status: engine ready, checkpoint path + size + params,  
vocabulary, context, fallback readiness, model-info summary,  
session stats, uptime. No secrets.

### `POST /api/session/clear`
```json
{ "sessionId": "…" }
```
Clears retained problem + cursor for that session. Returns `{ "ok": true }`.

### `GET /`
Serves `web/index.html`. Static: `/app.js`, `/style.css`, icons.

---

## Quick start

**Requirements:** a C compiler (`cc`/`clang`/`gcc`), **Python 3**,  
**Node.js 18+**, macOS / Linux / Windows-with-POSIX-make  
(Apple Silicon + other architectures work; **CPU only**, no GPU needed,  
no `npm install`, no internet).

```bash
cd satya-ai          # repo root for this project
make                 # build the C engine (or rely on scripts/start.sh)
./scripts/start.sh   # start server + UI on http://127.0.0.1:3100
```

Open <http://127.0.0.1:3100>. Try:

```text
2 + 3 * 4
x^2 - 5x + 6 = 0
integral of x^2 from 0 to 3
area of a circle with radius 5
derivative of sin(x^2)
mean of 4, 8, 15, 16, 23, 42
probability of rolling a sum of 7 with two dice
A train travels 60 km/h for 3 hours. How far does it travel?
What is the maximum area of a rectangle with perimeter 40 meters?
Convert 50 miles per hour to meters per second
```

**Stop:** `lsof -nP -iTCP:3100 -sTCP:LISTEN -t | xargs kill`  
**Restart:** kill, then `./scripts/start.sh`

**If no checkpoint exists:** the app runs *fully correctly* on the  
deterministic engine. To reproduce the neural checkpoint  
(`checkpoints/satya_math_best.bin`, ~40 MB), run `./scripts/train_10m.sh`  
(several hours CPU) or `./scripts/train.sh` (base + earlier pipeline),  
then restart. No checkpoint download; no pretrained model.

**Environment:** `PORT`, `HOST`, `SATYA_MODEL` (explicit checkpoint  
path; checked first; falls back to `checkpoints/satya_math_best.bin` →  
`checkpoints/satya_best.bin` → `checkpoints/satya.bin`),  
`MODEL_FALLBACK`, `SATYA_SYSTEM`, `NODE_ENV`.  
Checkpoint selection prints which file loaded; startup failures in  
fallback mode don't affect verified answers.

---

## Project structure

```text
satya-ai/
├── LICENSE                     proprietary copyright — all rights reserved
├── README.md                   this document
├── package.json                metadata (private; UNLICENSED; no deps)
├── Makefile                    C build (-O3 -ffast-math -mcpu=native; POSIX)
│
├── engine/                     from-scratch C transformer engine
│   ├── satya.h                 public types + API
│   ├── tokenizer.c             byte-level BPE + specials
│   ├── model.c                 transformer forward + backward · KV cache
│   ├── util.c                  tensor + checkpoint I/O + model-info
│   └── main.c                  CLI: train / generate / serve / gradcheck / tokenize
│
├── server/
│   ├── server.js               Node HTTP server + session + routing + fallback
│   └── math/
│       ├── index.js            NLU router + follow-ups + concepts + LaTeX
│       ├── expr.js             expression tokenizer/parser/AST/symbolic
│       ├── rational.js         exact BigInt rationals
│       ├── solvers.js          algebra/calculus/number theory/percent/…
│       ├── geometry.js         geometry/trig/units/vectors
│       ├── data.js             stats/probability/matrices/combinatorics
│       ├── word.js             composite word-problem schemas
│       └── concepts.js         math concepts
│
├── web/                        vanilla UI (index.html / app.js / style.css)
│
├── tools/
│   ├── build_math_dataset.py   procedural corpus generator
│   ├── augment_tones.py        tone augmentation (answer-preserving)
│   ├── pack_corpus.py          uint16 packing + merge reuse
│   ├── train_bpe.py            byte-level BPE tokenizer trainer
│   ├── train_torch_10m.py      PyTorch trainer + engine-format export
│   ├── test_math.js            full verification suite + live HTTP
│   └── …                       evaluation + diagnostic tools
│
├── scripts/
│   ├── start.sh                build + serve
│   ├── train.sh                base reproducible pipeline
│   └── train_10m.sh            9.92M reproducible pipeline
│
├── checkpoints/                checkpoint(s) + model_info.json
├── checkpoints_10m/            10M run checkpoints (local)
├── datasets_math/              generated base corpus + vocab + val
├── datasets_math10/            tone-augmented + packed corpus
└── datasets/                   base-tokenizer artifacts
```

---

## Evaluation & verification

```bash
node tools/test_math.js             # FULL suite incl. live HTTP + model checks
node tools/test_math.js --skip-model
node tools/test_math.js --base-url http://127.0.0.1:3100
node tools/test_math.js --models checkpoints/satya_math_1p5m_best.bin checkpoints/satya_math_best.bin
```

**Current status: `checks: 296, failures: 0`; `271/271` solver cases;  
full run PASS.** (The suite prints live progress; “solver cases”,  
“follow-ups and session state”, optional “model comparison” sections.  
Model-comparison scores measure short greedy replies, **not** solver correctness.)

**Regression strategy.** Every reported failure from real testing becomes a  
locked regression case. Batteries in use:

| Battery | Scope |
| --- | --- |
| Base suite | arithmetic, algebra, calculus, geometry, trig, stats, probability, matrices, word problems, concepts, honesty, follow-ups, session, HTTP, model-fallback shape |
| Extreme battery 1 (67) | hard polynomials, exp/log, trig ranges, inequalities, quartiles, IQR, weighted, mixtures, round trip, ages, digits, complex, vectors, functions, sequences, optimisation |
| Extreme battery 2 (40) | tangent, area-between, EMI-checkable, maximisation, compound interest, two-digit, etc. |
| Extreme battery 3 (47) | random casual phrasings + snail-climb + conversational |
| Random human battery (80) | Fibonacci, unit conversions, percent, compound interest, discounts, similar triangles, discriminant, LaTeX, tones, trailing remarks, honest declines |
| Composite battery (70) | multi-step commerce, GST, production/packs, segmented journey fuel + overtime, conditional fees, shopkeeper, printers, printing pipeline, EMI, optimisation, geometry, calculus, LaTeX, tone chaos, follow-ups |

**Cumulative verified totals this project:** 450+ distinct problems  
re-tested across rounds; all live verified over HTTP; zero known  
wrong-answer regressions; honestly-declined items listed under  
[Honest limitations](#honest-limitations).

---

## Reproducibility

```bash
make clean && make            # rebuild C engine
./scripts/train_10m.sh        # rebuild corpus + train + export + evaluate
node tools/test_math.js       # verify
git diff                      # your changes
```

Deterministic procedural corpus; seeded shuffles; seeded training;  
checkpoint artifacts are local (`checkpoints*/`), not committed in full;  
git-committed source + tests + `checkpoints/model_info.json`.  
No network datasets. No third-party weights. No `npm install`.  
No changes to ports shared with other projects. No hidden telemetry.

---

## Honest limitations

Because correctness is sacred, here is precisely what remains outside  
the verified solver. These return honest, helpful declines — not wrong answers.

- **Proofs.** Concrete numeric/symbolic claims can be checked;  
  general theorem proving is out of scope. “Prove Fermat’s last theorem”  
  → declined. “Check whether 37 is prime” → computed.
- **Advanced symbolic.** Some nonlinear / non-polynomial integrals &  
  derivatives, improper integrals that diverge, indefinite integrals  
  outside the supported elementary families, multi-variable calculus,  
  partial derivatives, Jacobians, gradients, line/surface integrals,  
  differential equations, Laplace transforms, series convergence tests  
  beyond supported patterns, asymptotic analysis
- **General rational-expression cancellation** in simplify contexts;  
  simplification coverage is broad but not complete for every nested form
- **Complex roots beyond quadratics**; some higher-degree numeric-only cases
- **Multi-variable simplification**; matrix forms beyond supported shapes
- **Solving nonlinear inequalities** beyond supported polynomial cases;  
  piecewise/conditional scenarios beyond supported ones
- **Ambiguous problems.** Missing quantities, multiple readings,  
  unspecified conventions → a short clarifying question or honest decline,  
  never an invented reading
- **Singular limits, divergence, undefined forms.** e.g. `sin(1/x)` at 0  
  without a two-sided match, `0/0` not resolvable, `∞ - ∞`,  
  division by zero, log of non-positive, `acos` outside `[-1,1]`,  
  tan at π/2, nonexistent side triples, impossible geometry,  
  negative discriminant *for real* roots when complex isn't requested
- **Cryptographic-scale** enormous computations, huge matrix  
  factorisation, huge prime certification, arbitrary-precision  
  symbolic simplification at scale
- **Real-world domain extras.** Physics/chemistry/engineering/economics  
  problems are supported only insofar as they reduce to checkable  
  arithmetic / algebra / geometry / statistics / probability / units  
  shown above; nothing invents outside knowledge; no unit-physics  
  constants are silently assumed (e.g. `g = 10` only when given)
- **The neural model is weak.** 9.92M params; short synthetic math corpus;  
  it is *experimental*, off by default, never verified, never the answer  
  path; it may say plausible-but-wrong things when invoked
- **Scope discipline.** No general knowledge, no poetry/coding/writing,  
  no trivia guessing, no external retrieval, no unsafe content;  
  math questions it can't verify are declined rather than guessed

---

## Copyright & license

**Copyright © 2026 Satya Narayan Sahu. All rights reserved.**

This project — including every source file, module, test, dataset,  
training script, generated corpus, checkpoint, configuration,  
documentation page, brand name, logo, user interface, and derivative  
material (the **“Work”**) — is **copyrighted intellectual property**  
of **Satya Narayan Sahu**.

### Strictly prohibited without explicit prior written permission

- ❌ **Copying** any part of the Work, in any form, to any place  
- ❌ **Cloning**, downloading-for-reuse, reproducing, sharing,  
  re-uploading, mirroring, or publishing the Work  
- ❌ **Modifying**, adapting, translating, reformatting, refactoring,  
  extending, patching, re-training derivatives of,  
  or creating derivative works from the Work  
- ❌ **Commercial use** — selling, renting, leasing, sublicensing,  
  licensing, paid services, integration into commercial products,  
  SaaS hosting, monetisation, advertising-supported use,  
  client work, internal commercial tools, or any revenue-generating use  
- ❌ **Any use at all** beyond what explicit written permission allows  
- ❌ **Removing or altering** any copyright, license, attribution,  
  or proprietary notice

### Terms

No permission is granted by virtue of this repository being visible,  
accessible, forked, cloned, or published. **Publication does not equal  
licensing.** Silence does not equal permission. Nothing here creates  
an open-source, freeware, shared-source, evaluation, or royalty-free  
arrangement. Any permission must be **explicit, in writing, and signed**  
by **Satya Narayan Sahu**, and is revocable; it is granted per-case,  
never implied. The Work is provided “**as is**”, without warranty of any  
kind; the author disclaims all liability. Violations automatically  
terminate any permission granted; the copyright holder reserves every  
right not expressly granted, including **injunctive relief**,  
**monetary damages**, and **all remedies** under copyright, contract,  
and other applicable law in every jurisdiction.

**Licensing inquiries** (including academic, research, personal,  
commercial, modification, or redistribution requests):  
contact **Satya Narayan Sahu**, copyright holder.  
See [LICENSE](./LICENSE) for the full proprietary license text.

---

<div align="center">

**SatyaAI — precision. Steps. Verification. Nothing invented.**  
Built from scratch. Runs anywhere. Belongs to **Satya Narayan Sahu**.

*Copyright © 2026 Satya Narayan Sahu. All rights reserved.*  
*Copying, modification, commercial use, or any use without explicit written permission is strictly prohibited.*

</div>
