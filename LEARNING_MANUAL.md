<div align="center">

# THE SATYA AI LEARNING MANUAL

### How a fully local mathematics intelligence is designed, generated, trained, served, and verified

**A complete, systematic, first-principles walkthrough of the repository.**  
From one byte of a prompt to a verified mathematical answer — and every wire, tensor, template and test in between.

<br/>

[![Runtime](https://img.shields.io/badge/runtime-100%25%20local-22d3ee?style=for-the-badge)](#)
[![Engine](https://img.shields.io/badge/engine-C%20%C2%B7%20Node.js%20%C2%B7%20Python-8b5cf6?style=for-the-badge)](#)
[![Model](https://img.shields.io/badge/model-9.92M%20from--scratch-f472b6?style=for-the-badge)](#)
[![Tests](https://img.shields.io/badge/verified-300%20checks-34d399?style=for-the-badge)](#)

**Copyright © 2026 Satya Narayan Sahu. All rights reserved.**  
**Strictly prohibited to copy, modify, or use this project for commercial purposes without explicit written permission.**  
See [LICENSE](./LICENSE).

</div>

---

> **How to read this manual.** It is written as a course, not as API docs. Chapters 1–4 build the mental model. Chapters 5–7 are the machinery. Chapters 8–12 are operations, training, and testing. Chapters 13–18 are the workshop: extending, debugging, worked traces, glossary, and a study path. Every claim here maps to a real file in this repository. When code and prose disagree, the code is the source of truth — this manual points you to it.

---

## Table of contents

1. [What SatyaAI is — and what it refuses to be](#1-what-satyaai-is--and-what-it-refuses-to-be)
2. [The design philosophy](#2-the-design-philosophy)
3. [The repository at a glance](#3-the-repository-at-a-glance)
4. [One request, end to end](#4-one-request-end-to-end)
5. [The deterministic mathematics engine](#5-the-deterministic-mathematics-engine)
6. [The language model, from first principles](#6-the-language-model-from-first-principles)
7. [The data pipeline: how the corpus is made](#7-the-data-pipeline-how-the-corpus-is-made)
8. [The HTTP server and the API](#8-the-http-server-and-the-api)
9. [The web interface](#9-the-web-interface)
10. [Build, run, configure, troubleshoot](#10-build-run-configure-troubleshoot)
11. [Training and reproducibility](#11-training-and-reproducibility)
12. [Evaluation and the test suite](#12-evaluation-and-the-test-suite)
13. [Extending the system](#13-extending-the-system)
14. [The debugging playbook](#14-the-debugging-playbook)
15. [Three complete traces](#15-three-complete-traces)
16. [Limits, trade-offs, and why honesty is engineered](#16-limits-trade-offs-and-why-honesty-is-engineered)
17. [Glossary](#17-glossary)
18. [A guided study path and lab exercises](#18-a-guided-study-path-and-lab-exercises)
19. [Copyright and license](#19-copyright-and-license)

---

## 1. What SatyaAI is — and what it refuses to be

SatyaAI is a **mathematics-only tutor** that runs entirely on your machine. It has two brains:

| Brain | What it does | Where it lives | Is it trusted? |
| --- | --- | --- | --- |
| **Deterministic math engine** | Parses the question, solves it symbolically or numerically, checks the answer, and generates step-by-step derivations. | `server/math/*.js` | **Yes.** This is the source of every verified answer. |
| **Small transformer** | A 9.92M-parameter decoder-only language model trained from scratch on a mathematics corpus. | `engine/*.c`, `checkpoints/*.bin` | **No.** Experimental fallback only, off by default, never used to manufacture a math answer. |

The product is therefore not "a chatbot that has memorised some maths." It is a **mathematical instrument with a chat interface**. The interesting part is not that it can talk; the interesting part is that it *computes*, *shows its work*, and *declines when it cannot verify*.

### What it is

- A local web app on `http://127.0.0.1:3100`.
- A deterministic symbolic/numeric engine covering arithmetic, algebra, equations, calculus, geometry, trigonometry, statistics, probability, matrices, number theory, units, and multi-step word problems.
- An interactive tutor that remembers the current problem in a session and can reveal `next step`, `step N`, `show all`, `explain`, `hint`, `answer`, `check`, `another method`, and `simplify`.
- A from-scratch transformer stack: byte-level BPE tokenizer, transformer forward/backward, AdamW, KV-cache inference, binary checkpoint format, and a line-protocol inference server — all implemented in C.
- A reproducible corpus generator and training pipeline.

### What it refuses to be

- **Not a cloud service.** No external API calls at runtime. No API keys. No telemetry.
- **Not a wrapper around a pretrained model.** The vocabulary, weights, tokenizer and training loop are built here.
- **Not a general chatbot.** It will decline poetry, coding, trivia, medical/legal/financial advice, and out-of-scope requests.
- **Not a guesser.** If the input is ambiguous or outside the solvers, it says so. A wrong confident answer is treated as a defect, not a feature.
- **Not a proof engine.** It can verify concrete claims and computations, but it does not prove arbitrary theorems.
- **Not port 3000.** Port `3000` / `snsx.earth` belongs to **SNSX SPACE**. SatyaAI owns **3100**.

> **The one-sentence version:** SatyaAI is a local symbolic mathematics engine wearing a conversational interface, with a tiny from-scratch transformer kept on a leash as an explicitly-labelled experimental fallback.

---

## 2. The design philosophy

Every architectural decision follows from four rules.

### Rule 1 — Correctness beats coverage

A solver that handles 60% of questions and is always right is more valuable than one that handles 95% and occasionally invents an answer. The engine is therefore allowed to **decline**. Declines are productive: they explain what is missing and what would make the question solvable.

This is why:

- Equations are checked by substitution.
- Extraneous roots from radicals are rejected.
- Divergent integrals are detected and declined.
- Statistics validates list lengths and probability ranges.
- Ambiguous word problems return a clarifying decline instead of picking one reading.
- The neural model is never the answer path.

### Rule 2 — Compute, don't recall

The engine does not store "if the user asks X, reply Y." It stores **mathematical procedures**: rational arithmetic, polynomial manipulation, symbolic differentiation, integration rules, geometric formulas, combinatorial enumeration, unit tables, and word-problem schemas.

The corpus is generated from those same procedures, so the training data is a *shadow* of the engine, not a substitute for it.

### Rule 3 — Every answer must be explainable

A result is a triple: **answer + steps + provenance**.

- `answer` is the final value.
- `steps[]` is an ordered derivation with a title and a detail string.
- `source` says whether the answer came from `math`, a `decline`, or the experimental `model`.

The UI can reveal steps progressively; the server stores the cursor per session.

### Rule 4 — Runtime independence is non-negotiable

The shipped application has **zero npm dependencies** and **zero Python runtime dependencies**. Node's standard library serves HTTP and runs the solvers. The C engine uses only libc/libm/pthreads. The browser UI is vanilla HTML/CSS/JS.

The optional training script (`tools/train_torch_10m.py`) uses PyTorch and NumPy because training is a build-time activity, not a runtime dependency. The C engine can train the same architecture without them, just more slowly.

---

## 3. The repository at a glance

```text
satya-ai/
├── README.md                  public front page
├── LEARNING_MANUAL.md         this document
├── LICENSE                    proprietary license (all rights reserved)
├── Makefile                   builds the C engine
├── package.json               metadata only; private, UNLICENSED
│
├── engine/                    from-scratch C transformer
│   ├── satya.h                types, config, API
│   ├── tokenizer.c            byte-level BPE encode/decode
│   ├── model.c                forward, manual backward, KV cache, sampling
│   ├── util.c                 tensors, checkpoints, RNG, file I/O
│   └── main.c                 CLI: train / generate / serve / tokenize / gradcheck
│
├── server/
│   ├── server.js              Node HTTP server, sessions, fallback client
│   ├── reasoning.js           legacy grounding module (not on the math path)
│   └── math/
│       ├── index.js           NLU router, follow-ups, small talk, orchestration
│       ├── expr.js            tokenizer, parser, AST, polynomials, LaTeX
│       ├── rational.js        exact BigInt rational arithmetic
│       ├── solvers.js         algebra, calculus, sequences, finance, number theory
│       ├── geometry.js        geometry, trigonometry, vectors, units
│       ├── data.js            statistics, probability, matrices
│       ├── word.js            multi-step word-problem schemas
│       └── concepts.js        exact-phrase math definitions
│
├── web/                       vanilla UI
│   ├── index.html
│   ├── app.js
│   └── style.css
│
├── tools/                     corpus builders, tokenizer, trainer, tests
│   ├── build_math_dataset.py  deterministic procedural corpus
│   ├── augment_tones.py       answer-preserving tone augmentation
│   ├── train_bpe.py           byte-level BPE + packing
│   ├── pack_corpus.py         re-pack text with the existing vocabulary
│   ├── train_torch_10m.py     optional PyTorch CPU trainer + engine export
│   ├── test_math.js           regression suite + live HTTP checks
│   └── …                      evaluation, probes, legacy builders
│
├── scripts/
│   ├── start.sh               build if needed, then serve
│   ├── train.sh               base pipeline
│   └── train_10m.sh           9.92M pipeline
│
├── checkpoints/
│   ├── model_info.json        committed model metadata
│   └── *.bin                  local weights (ignored by git)
│
├── datasets_math/             base corpus + vocabulary + packed tokens
├── datasets_math10/           tone-augmented corpus + packed tokens
└── docs/banner.svg            README artwork
```

### The dependency rule

```text
browser  ──HTTP──►  Node server  ──require──►  server/math/*  (pure JS)
                        │
                        └──spawn──►  engine/satya  (C, optional fallback)
                                        │
                                        └──reads──►  checkpoints/*.bin + datasets/vocab.bin
```

`server/math/*` **must never** require the model, spawn processes, or call the network. It is a pure function library. The model is an optional leaf, reachable only through `server/server.js`.

---

## 4. One request, end to end

Let us trace a single question:

```text
"bro pls solve x^2 - 5x + 6 = 0, due tomorrow 😭"
```

### Step 1 — Browser

`web/app.js` sends:

```json
POST /api/chat
{
  "sessionId": "…",
  "message": "bro pls solve x^2 - 5x + 6 = 0, due tomorrow 😭",
  "modelFallback": false
}
```

### Step 2 — Server session lookup

`server/server.js`:

1. Parses JSON (64 KB limit).
2. Extracts the last user message (max 4,000 chars).
3. Finds or creates a session (`sessionId` validated against `[A-Za-z0-9_-]{8,80}`).
4. Calls `M.answerMath(text, { last: session.last, cursor: session.cursor })`.

### Step 3 — Normalisation

`server/math/index.js` → `normalizeInput` → `expr.normalizeMathText`:

- Unicode minus `−` → `-`
- `×`, `·`, `⋅` → `*`; `÷` → `/`
- `√` → `sqrt`; `π` → `pi`; `∞` → `infinity`
- superscripts `² ³` → `^2 ^3`; `½` → `(1/2)`
- LaTeX `\frac`, `\dfrac`, `\sqrt[n]`, `\int`, `\sin`, `\left…\right`, `\log_2`, `$…$`, `\(…\)` → plain math
- conversational cleanup and typo repair (`intgrate` → `integrate`, `derivitive` → `derivative`, `sinx` → `sin(x)`)

The result is roughly:

```text
solve x^2 - 5x + 6 = 0
```

### Step 4 — Routing

`answerMath` runs a carefully ordered cascade:

1. Small talk / greetings.
2. Follow-up commands (`next`, `step 2`, `hint`, …).
3. Proof requests → honest decline.
4. Concept lookups (`what is a prime number`).
5. Decimal ↔ fraction conversions.
6. Function definitions/evaluation/composition.
7. Area between/under curves.
8. **Word problems** (first claim on sentence-shaped input).
9. Calculus (derivative/integral/limit/tangent).
10. Sequences and Fibonacci.
11. Percentages, interest, profit.
12. Number theory, bases, Roman numerals.
13. Ratios.
14. Statistics.
15. Probability/combinatorics.
16. Matrices.
17. Geometry.
18. Trigonometry.
19. Unit conversion.
20. Simplify/expand/factor/evaluate.
21. Discriminant, complex, exp/log, inequalities, trig equations.
22. **Equations and systems**.
23. Plain arithmetic.
24. Honest decline.

Order is not cosmetic. Comments in `server/math/index.js` explain the traps:

- Function evaluation must run before word problems, otherwise `f(2)` is read as an equation.
- Area-between-curves must run before geometry, otherwise "area between `y=x²` and `y=x`" is read as a rectangle.
- Word problems get first claim on sentences, so "a train travels…" is not parsed as arithmetic.
- Conditional evaluation must run before generic equation solving.

### Step 5 — Equation solver

`solvers.solveEquation`:

1. Parse both sides into ASTs (`expr.parseEquation`).
2. Move everything to one side.
3. Convert to a polynomial (`expr.toPoly`).
4. Find rational roots via the rational-root theorem.
5. Deflate the polynomial for each root.
6. Solve the remaining quadratic with the exact quadratic formula.
7. Simplify surds symbolically.
8. Fall back to numeric scanning + bisection if needed.
9. Substitute roots back into the original equation to reject extraneous roots.
10. Build human-readable steps.

For `x² − 5x + 6 = 0`:

```text
Step 1  Identify a quadratic with a = 1, b = -5, c = 6.
Step 2  Factor: (x - 2)(x - 3) = 0.
Step 3  Apply the zero-product rule: x - 2 = 0 or x - 3 = 0.
Step 4  Solve each linear factor: x = 2 or x = 3.
Step 5  Check by substitution: both roots satisfy the original equation.
```

### Step 6 — Presentation

`finish()` normalises the result to:

```json
{
  "ok": true,
  "topic": "Algebra",
  "answer": "x = 2 or x = 3",
  "text": "x = 2 or x = 3",
  "steps": [ … ],
  "source": "math",
  "value": "2, 3",
  "followUps": [ … ]
}
```

`presentation()` in `server.js` adds `sessionId`, `revealed`, `cursor`, `followUp`, and `totalSteps`.

### Step 7 — Session memory

Because the result is `ok` with an answer and steps:

```js
session.last = result;
session.cursor = 0;
```

The next message `next step` will advance the cursor without re-solving anything.

### Step 8 — Browser render

`web/app.js` creates a math card:

- topic label,
- answer,
- progress indicator,
- collapsible step list,
- action buttons: **Next step**, **Hint**, **Explain**, **Copy answer**.

The optional fallback toggle is off by default. If it is on and the solver **declines**, the server may ask the transformer — and labels the reply as experimental.

---

## 5. The deterministic mathematics engine

The engine is seven JavaScript modules with one shared contract:

```js
{
  ok: true,
  topic: 'Algebra',
  answer: 'x = 2 or x = 3',
  text: 'x = 2 or x = 3',
  steps: [{ title: '…', detail: '…' }],
  value: …,
  approximate: false
}
```

### 5.1 `rational.js` — exact arithmetic with BigInt

Floating point is unacceptable for a tutor: `0.1 + 0.2` must be `0.3`, not `0.30000000000000004`. The engine therefore uses exact rational numbers:

```js
{ n: 3n, d: 4n }   // 3/4, always normalized, denominator > 0
```

Key operations:

| Function | Purpose |
| --- | --- |
| `rat(n, d)` | Construct a normalized rational, reducing by GCD, fixing sign |
| `decimalToBig("1.25")` | Convert a decimal string to `5/4` exactly |
| `add`, `sub`, `mul`, `div` | Exact rational arithmetic |
| `pow(a, b)` | Integer powers, including negative exponents |
| `formatRat` | Human-readable `n/d`; integers shown without denominator |
| `formatNumber` | Decimal formatting with sensible trimming |
| `approximate(v, maxDen)` | Find a small-denominator fraction near a float |
| `bigGcd`, `bigLcm` | BigInt number theory |

Why this matters:

- `1/3 + 1/6` is exactly `1/2`.
- `2/3 ÷ 4/9` is exactly `3/2`.
- Probability answers stay as simplified fractions (`5/33`), not rounded decimals.
- Interest and percentage calculations avoid binary drift.
- Polynomial coefficients remain exact, so factoring and roots are reliable.

`toBig` deliberately converts a JavaScript number through its shortest decimal representation (`String(value)`) rather than its binary expansion. That is the difference between `0.1` meaning one tenth and meaning `0.10000000000000000555…`.

### 5.2 `expr.js` — the language of mathematics

This is the compiler front end. It turns text into an abstract syntax tree (AST).

#### Tokenizer

The tokenizer recognises:

- numbers: `12`, `3.14`, `.5`, `2e-3`
- identifiers: `x`, `sin`, `pi`
- operators: `+ - * / ^ % ( ) , ! [ ] = < > <= >= != **`
- vertical bars for absolute value

It rejects unknown characters with a clear error.

#### Parser

A recursive-descent parser with proper precedence:

```text
expression  → term (('+' | '-') term)*
term        → unary (('*' | '/' | '%') unary | implicit-multiplication)*
unary       → ('+' | '-') unary | power
power       → postfix ('^' unary)?          // right-associative
postfix     → primary ('!' | '%')*
primary     → number | identifier | '(' expression ')' | '|' expression '|'
```

Supported conveniences:

- **Implicit multiplication:** `2x`, `3(x+1)`, `(x+1)(x-1)`, `2 sin x`.
- **Function application:** `sin(x)`, `sin x`, `sqrt(x)`, `log2(8)`.
- **Factorials** and postfix percent.
- **Equation parsing:** top-level `=` splits into left/right ASTs.
- **Variable collection:** `collectVars` walks the AST.

#### LaTeX normalisation

`polishTex` handles:

- `$…$`, `\(…\)`, `\[…\]`
- `\frac{a}{b}`, `\dfrac`, `\tfrac`
- `\sqrt{x}`, `\sqrt[3]{x}`
- `\int_{a}^{b}`, including `\,dx`
- `\sin`, `\cos`, `\tan`, `\ln`, `\log`, `\log_2`, `\log_{10}`, `\log_e`, `\log_{b}`
- `\left( … \right)`, `\left.`, `\right.`, `\mid`, `\middle|`
- `\cdot`, `\times`, `\div`, `\pi`
- powers like `\sin^{3} x` → `(sin(x))^3`

This is why the engine accepts real textbook notation, not just CLI-friendly input.

#### Polynomial machinery

An AST can be converted to a polynomial:

```js
[{ coef: 1n, exp: 2n }, { coef: -5n, exp: 1n }, { coef: 6n, exp: 0n }]
```

Operations:

- `toPoly` — AST → polynomial in one variable
- `polyAdd`, `polyMul`, `polyPow`, `polyScale`
- `polyDerivative`, `polyIntegral`
- `polyDivide` — polynomial long division
- `polyEval` — exact evaluation
- `polyToString` — readable output

This single representation powers equation solving, factoring, calculus, and polynomial checks.

#### Symbolic simplification

`simplifyNode` performs safe local rewrites:

- constant folding,
- `x + 0`, `x * 1`, `x * 0`,
- double negation,
- combining like terms where representable,
- power identities,
- function-specific simplifications where exact.

It is intentionally conservative: it never claims a simplification it cannot justify.

#### Numeric fallback

`numericRoots` samples a range, detects sign changes, and bisects. This catches roots that are not rational and not quadratic-solvable. Results are labelled approximate.

### 5.3 `solvers.js` — the algebra and calculus workhorse

This is the largest module. Its major groups:

#### Arithmetic

- `solveArithmetic` — parse and evaluate an expression exactly.
- `fractionInfo` — simplification, mixed ↔ improper.
- `englishArithmetic` — word operators ("plus", "times", "divided by").

#### Polynomial equations

- `solvePolynomial` — rational roots, deflation, quadratic formula, surd simplification, numeric fallback.
- `solveEquation` — dispatch to linear/quadratic/polynomial, absolute value, radical, rational, exp/log.
- `solveLinearSystem` — exact Gaussian elimination for 2×2, 3×3, n×n.
- `solveAbsEquation`, `solveRadicalEquation`, `solveRationalEquation` — with domain and extraneous-root checks.
- `solveExpLog` — `a^x = b`, `e^x = a`, `ln x = k`, base changes, compound forms.
- `solveInequality` — linear and quadratic intervals, sign analysis.
- `trigEquationSolve` — `sin x = k`, `cos x = k`, `tan x = k`, with range handling and `|k| > 1` honesty.
- `complexSolve` — arithmetic on `a + bi`, modulus, powers.

#### Symbolic manipulation

- `simplifyExpression`
- `expandExpression`
- `factorExpression`
- `evaluateAt`
- `conditionalEvaluate` (`if 3x + 7 = 22, what is 5x − 2?`)
- `functionSolve` (`f(x)`, `f(g(3))`, inverse linear functions)

#### Calculus

- `derivative` — recursive AST differentiation:
  - power, sum, constant multiple,
  - product rule,
  - quotient rule,
  - chain rule,
  - `sin`, `cos`, `tan`, `ln`, `exp`, `sqrt`, `x^x`.
- `integral` — recursive symbolic integration for supported families:
  - polynomials and powers,
  - `1/x`, `ln`, `sin`, `cos`, `e^(kx)`,
  - `sin²`, `cos²`, `sin³`, `cos³`,
  - rational functions via polynomial division + `ln|ax+b|`,
  - `∫1/(x²+1)`,
  - definite bounds,
  - Simpson's rule fallback for definite integrals,
  - **singularity detection** (`firstSingularity`) so divergent integrals are declined, not faked.
- `limit` — direct substitution, `0/0` factor cancellation, leading-degree analysis, `sin(x)/x`, `(1+1/x)^x`, `(e^x−1)/x`, `ln` forms.
- `tangentLine` — derivative at a point, point-slope form, simplified slope-intercept form.
- `areaBetweenCurves` — integrate upper minus lower.

#### Sequences and series

- `sequence` — arithmetic, geometric, next term, nth term, sums.
- `sequenceTermCount` — how many terms in a range.
- `specialSeries` — sums of evens, odds, multiples, first-n.
- `fibonacci`.

#### Finance and percentages

- `percentSolve` — percent of a number, percent change, reverse percent, sequential discounts, GST/VAT, markup.
- `interestSolve` — simple and compound interest, compounding periods, EMI, doubling time, find rate/time.
- `profitSolve` — cost, selling price, profit/loss, margin.
- `ratioSolve`.

#### Number theory and representations

- `numberTheory` — primality, factorisation, divisors, GCD/HCF/LCM, remainders, modular powers (`a^n mod m`), last digits, divisibility.
- `baseSolve` — binary/octal/decimal/hex/base-k conversion, including fractional bases.
- `romanSolve` — Roman numerals both directions.

Each solver returns steps. The steps are generated from the computation, not copied from a template of final answers.

### 5.4 `geometry.js` — shape, space, trig, units

#### Geometry dispatch

`solveGeometry` is an ordered dispatcher. The order prevents misclassification:

1. Triangle area from coordinates (shoelace) — before generic coordinate logic.
2. Inscribed-cylinder-in-cone — before generic cylinder/cone.
3. Vectors (dot product, magnitude).
4. Coordinate geometry (distance, midpoint, slope, line through points).
5. Pythagoras / right-triangle / ladder.
6. Sector / arc.
7. Circle, rectangle, square, similar triangles, triangle, parallelogram, trapezoid, rhombus, cube, prism, sphere, cylinder, cone, pyramid, polygon.

Supported formulas include:

- circle: area, circumference, radius from area;
- triangle: base×height, Heron, SAS/SSS where supported, angle sum, triangle inequality;
- rectangle/square: area, perimeter, sides from area+perimeter or relations;
- parallelogram, trapezoid, rhombus (sides or diagonals);
- similar triangles: scale factor, missing side, area scale `k²`;
- Pythagoras: hypotenuse, missing leg, ladder, chord, triples;
- sector: area, arc length, degrees/radians;
- regular polygons: interior/exterior angles, sum, sides from sum, area/perimeter;
- 3D: cube, rectangular prism, sphere, cylinder, cone, pyramid;
- inscribed cylinder in a cone (optimisation);
- border/path/frame/deck width problems;
- coordinate geometry: distance, midpoint, slope, line equations;
- vectors: dot product, magnitude.

#### Trigonometry

- exact values for special angles and `π` fractions,
- degree ↔ radian conversion,
- `sin`, `cos`, `tan`, `sec`, `csc`, `cot`, inverse functions,
- hyperbolic functions where supported,
- law of sines and law of cosines,
- trig identities,
- right-triangle angle from side ratios,
- trig equations with range handling.

#### Units

`UNIT_TABLE` maps each unit to a base dimension and a factor:

```js
km:   { base: 'length', factor: 1000, label: 'kilometres' }
cm:   { base: 'length', factor: 0.01, label: 'centimetres' }
kg:   { base: 'mass',   factor: 1,    label: 'kilograms' }
```

`convertValue` refuses cross-dimension conversions:

```text
Cannot convert kilograms to kilometres because they measure different quantities.
```

Temperature is affine, not multiplicative, so Celsius/Fahrenheit/Kelvin use a separate converter.

### 5.5 `data.js` — statistics, probability, matrices

#### Statistics

- mean, median, mode (multi-modal, no mode),
- range, sum, count,
- quartiles Q1/Q3, IQR,
- population/sample variance,
- population/sample standard deviation,
- weighted average with explicit weights,
- first-n even/odd sums,
- reverse average (sum = mean × count).

It computes with exact rationals where possible. Its guard rejects probability-shaped input so the dispatcher can route correctly.

#### Probability and combinatorics

- fair coins: exactly/at least/at most k heads, all heads/tails, patterns;
- fair dice: single, two, n dice; sums; comparisons; expected value; expected rolls until a threshold;
- cards: suits, ranks, faces, with/without replacement;
- colored balls/marbles: single and compound draws, simplified fractions;
- combinations `C(n,k)`, permutations `P(n,k)`, arrangements;
- binomial probability;
- ticket/raffle scenarios.

Finite cases are often enumerated exhaustively, then cross-checked against complements. Probabilities are validated to lie in `[0,1]`.

#### Matrices

- parse `[[1,2],[3,4]]`,
- determinant (2×2, 3×3),
- inverse (with singularity detection),
- transpose,
- multiplication,
- addition/subtraction,
- scalar multiplication,
- rank via elimination.

### 5.6 `word.js` — multi-step word problems

Word problems are the hardest part of any math tutor, because the same numbers can support many readings. SatyaAI uses **schemas**, not keyword-to-answer tables.

`solveWordProblem` runs an ordered list of handlers. Each handler:

1. Checks whether the sentence matches its *structure*.
2. Extracts quantities with units and roles.
3. Computes the result.
4. Generates steps that explain the extraction and the arithmetic.
5. Returns `null` if the structure does not match, so the next handler can try.

Handler order (abridged):

```text
bakeryRevenue → journeyCost → printersPacks → shopProfit → openBoxVolume
→ snailClimb → trainMeet → trainsApproach → borderPath → accelerationSimple
→ roundTripSpeed → maxRectangleArea → tankFillTime → physicsWork
→ distanceRateTime → shopping → workProblem → mixture → consecutiveIntegers
→ ageProblem → twoNumbers → coinProblem → ticketProblem → peopleMoney
→ numberTimes → digitNumber → rectangleSides → pizzaFraction → netRate
→ growthDoubling → ratioKnownPart → mapScale → inverseProportion
→ ratioProblem → recipeScale → translateLinear
```

Examples of schemas:

| Family | Example structure | What is extracted |
| --- | --- | --- |
| Rate/time/distance | speed × time, meeting trains, round trip | speeds, times, distances, relative motion |
| Shopping | buy n at price, discount, tax, change | quantities, unit prices, rates |
| Work | A alone t₁, B alone t₂, together | rates, combined rate, remaining work |
| Mixture | concentration, volume, added solution | concentrations, volumes, conservation equation |
| Ages | sum/difference/multipliers, past/future | current ages, time offsets |
| Two numbers | sum + difference/product/ratio | linear system |
| Coins/tickets | counts + total value | denomination system |
| Border/path | outer minus inner area | dimensions, width |
| Tank fill | inlet/outlet rates, target level | net rate, time |
| Bakery/production | rates, defects, packs, fees, revenue | staged quantities and conditional fees |
| Segmented journey | phases with speeds/fuel/overtime | per-phase costs, thresholds |
| Growth | doubling, compound growth | time or final amount |

Crucially, if a handler cannot confidently extract every required quantity, it returns `null` or declines. It does not guess.

### 5.7 `concepts.js` — definitions without hallucination

Concept questions ("what is a prime number?") are answered by an exact-phrase lookup table. This runs **before** the solvers because a bare term is not a computation.

If the exact term is absent, the request falls through to the honest decline path. The tutor does not invent definitions.

### 5.8 `index.js` — the router

The router is the conductor. Its responsibilities:

- normalise text,
- repair common math typos,
- recognise small talk,
- detect follow-ups,
- run the ordered handler cascade,
- enforce proof/out-of-scope declines,
- return a uniform result.

The router is deliberately conservative: it would rather decline than send a malformed input into a solver that might mis-parse it.

### 5.9 Follow-ups and session state

`detectFollowUp` recognises:

| Command | Effect |
| --- | --- |
| `next` / `next step` / `continue` / `go on` | reveal the next step |
| `step N` / `show step N` / `go to step N` | reveal step N |
| `show all` / `full solution` / `all steps` | reveal everything |
| `explain` / `explain N` / `why N` | explain a step |
| `hint` / `nudge` | nudge without revealing |
| `answer` / `final answer` | reveal only the final answer |
| `check` / `verify` / `is that right` / `are you sure` | verification guidance |
| `another method` / `alternative way` / `different approach` | alternative route |
| `simplify` / `simplify the answer` / `simpler` | simplify the answer |

Follow-ups operate on `session.last` and `session.cursor`. They never re-run the solver. A greeting or an unrelated aside does **not** erase the stored problem, so `hello` followed by `next step` still continues the derivation. A new math problem replaces the stored solution.

Session lifetime:

- in-memory, per server process,
- 6-hour TTL,
- capped at 5,000 sessions with LRU eviction,
- isolated by `sessionId`,
- cleared by `POST /api/session/clear`.

---

## 6. The language model, from first principles

The model is real: a decoder-only transformer with 9,916,928 parameters, trained from scratch on a mathematics corpus. It is also **not** the answer engine. This chapter explains both facts.

### 6.1 What kind of model is it?

A **decoder-only, pre-norm transformer language model**, the same family as GPT-style models, but tiny:

| Hyperparameter | Value |
| --- | --- |
| Layers (`n_layer`) | 12 |
| Attention heads (`n_head`) | 8 |
| Embedding width (`n_embd`) | 256 |
| Feed-forward width (`n_ff`) | 1,024 |
| Context length (`block_size`) | 256 tokens |
| Vocabulary (`vocab_size`) | 1,460 tokens |
| Head dimension | 256 / 8 = 32 |
| Parameters | **9,916,928** |
| Normalisation | LayerNorm, ε = 1e-5 |
| Activation | GELU (tanh approximation) |
| Positional encoding | learned absolute embeddings |
| Output head | tied to token embeddings |

It predicts the next token, one token at a time, conditioned on the preceding tokens. That is all a language model does.

### 6.2 The tokenizer: byte-level BPE from scratch

File: `tools/train_bpe.py` (training) and `engine/tokenizer.c` (runtime).

The vocabulary is built as:

```text
256 byte tokens
+ 4 special chat tokens
+ 1,200 learned BPE merges
= 1,460 tokens
```

The four specials:

```text
<|system|>      256
<|user|>        257
<|assistant|>   258
<|end|>         259
```

Design choices that matter:

1. **Byte-level base.** Any UTF-8 text can be encoded; there are no unknown tokens.
2. **Digit-aligned pretokenisation.** A run of digits is split into individual digits before merges. This keeps arithmetic positional and avoids learning `123` as an opaque symbol that cannot generalise to `124`.
3. **No cross-chunk merges.** Merges never combine across word/punctuation boundaries, which keeps the tokenizer interpretable.
4. **Deterministic merge tie-breaking.** Most frequent pair wins; ties break lexicographically.
5. **Fixed vocabulary reuse.** `pack_corpus.py` re-encodes new text with the existing `datasets/merges.json`, so token IDs remain stable and old checkpoints stay valid.

Encoding a prompt:

```text
"<|system|>You are SatyaAI…<|user|>Solve x^2 - 5x + 6 = 0<|assistant|>"
  → [256, … bytes/merges …, 257, … , 258]
```

The model is then asked to continue until `<|end|>`.

### 6.3 The transformer block, mathematically

For an input sequence of token IDs, the model computes:

```text
x = wte[token] + wpe[position]

for each layer:
    h = LayerNorm(x)
    q, k, v = split(W_qkv · h)
    attention = softmax(QKᵀ / √d_head + causal_mask) · V
    x = x + W_attn · attention

    h = LayerNorm(x)
    f = GELU(W_fc · h)
    x = x + W_proj · f

x = LayerNorm(x)
logits = x · wteᵀ          # tied embedding
```

The causal mask ensures position `t` can only attend to positions `≤ t`. That is what makes generation autoregressive.

The C implementation unrolls these operations manually:

- `layernorm_forward` / `layernorm_backward`
- `linear_forward` / `linear_backward`
- `attention_forward` / `attention_backward`
- `gelu_forward` / `gelu_backward`
- `output_forward` / `output_backward`
- `ce_loss_backward` / `ce_loss_only`

No autograd. No BLAS requirement. Just loops over `float` arrays.

### 6.4 Where 9,916,928 comes from

This is worth doing by hand, because it teaches you how transformer size is accounted.

**Embeddings**

```text
wte: 1,460 × 256 = 373,760
wpe:   256 × 256 =  65,536
```

**One block**

```text
ln1 weight + bias:        2 × 256          =    512
qkv weight + bias:      256 × (3×256) + 768 = 197,376
attn weight + bias:     256 × 256 + 256     =  65,792
ln2 weight + bias:        2 × 256          =    512
fc weight + bias:       256 × 1,024 + 1,024 = 263,168
proj weight + bias:   1,024 × 256 + 256     = 262,400
                                            ---------
one block                                   = 789,760
```

**Twelve blocks**

```text
12 × 789,760 = 9,477,120
```

**Final LayerNorm**

```text
lnf: 2 × 256 = 512
```

**Total**

```text
373,760 + 65,536 + 9,477,120 + 512 = 9,916,928
```

The output head is tied to `wte`, so it adds no parameters. This is why the checkpoint is about 38 MB: `9,916,928 × 4 bytes ≈ 39.7 MB` of float32 weights, plus a small header.

### 6.5 Forward inference and the KV cache

Naive generation recomputes the entire prefix for every new token: `O(T²)` work per step. The engine uses a **KV cache**:

- Each layer stores the keys and values already computed for previous positions.
- A new token computes only its own query/key/value and attends to the cached keys/values.
- `infer_step` appends to the cache, computes attention over `0…pos`, and produces logits for the next token.

`InferCtx` in `engine/satya.h` holds:

```c
float *k, *v;   // per-layer caches
int L, cap, C;
int pos;
```

This makes generation linear in the number of new tokens, which is why the fallback can answer in a second or two even on CPU.

### 6.6 Training objective: answer-only loss

The corpus is a chat transcript:

```text
<|system|>…<|user|>…<|assistant|>…<|end|>
```

If we trained on every token, most loss would come from re-learning the prompt. Instead, the loss is computed **only on assistant tokens**:

1. Scan the sequence for `<|assistant|>` and `<|end|>`.
2. Maintain a state: inside assistant span or not.
3. For each target position, include it only if the *preceding* token was inside an assistant span.
4. Divide the summed cross-entropy by the number of included positions.

The exact algorithm exists twice:

- C: `model_build_answer_mask` in `engine/model.c`
- Python: `answer_mask` in `tools/train_torch_10m.py`

They must agree, or the PyTorch-exported checkpoint would be trained under a different objective than the C engine expects.

This is a subtle and important detail: **the model learns to produce answers, not to reproduce questions.**

### 6.7 The optimiser and schedule

Training uses AdamW with two parameter groups:

- **Decay group:** matrices (`ndim >= 2`), weight decay `0.01`.
- **No-decay group:** biases and LayerNorm parameters, weight decay `0.0`.

Learning-rate schedule:

```text
warmup:  lr = base × (step + 1) / warmup
cosine:  lr = base × (0.05 + 0.95 × 0.5 × (1 + cos(π × progress)))
```

Other details:

- gradient clipping at norm `1.0`,
- batch size 32,
- context window 256,
- 1,500 steps,
- base learning rate `0.0012`,
- warmup 150 steps,
- seed `20261206`,
- bfloat16 autocast on MPS; float32 on CPU,
- validation every 100 steps; export the best checkpoint.

Recorded validation curve:

| Step | Val loss |
| ---: | ---: |
| 100 | 1.6158 |
| 200 | 1.0271 |
| 300 | 0.9056 |
| 400 | 0.8372 |
| 500 | 0.7956 |
| 600 | 0.7542 |
| 700 | 0.7397 |
| 800 | 0.6969 |
| 900 | 0.6798 |
| 1000 | 0.6575 |
| 1100 | 0.6363 |
| 1200 | 0.6110 |
| 1300 | 0.6043 |
| 1400 | 0.5881 |
| **1500** | **0.5746** |

Final batch loss: `0.5755`. Best validation loss: `0.5746`.

### 6.8 The checkpoint format

Files: `engine/util.c` (`save_model`, `load_model`) and `tools/train_torch_10m.py` (`export_engine`).

Binary layout:

```text
magic        8 bytes   "SATYAMOD"
version      int32     1
vocab_size   int32
n_layer      int32
n_head       int32
n_embd       int32
block_size   int32
n_ff         int32
param_count  uint64
weights      param_count × float32, in bind_tensors order
```

`bind_tensors` defines the order:

```text
wte, wpe,
per layer: ln1w, ln1b, wqkv, bqkv, wattn, battn, ln2w, ln2b, wfc, bfc, wproj, bproj,
lnfw, lnfb
```

The PyTorch exporter stacks per-layer tensors in exactly this order, converts to little-endian float32, and writes the header. The result can be loaded by `./engine/satya generate` or `./engine/satya serve` without conversion.

The model metadata (`checkpoints/model_info.json`) records architecture, parameter count, data counts, training settings, validation history, tokenizer details, and the honest greedy-heuristic score.

### 6.9 Sampling

`sample_token` supports:

- **temperature** — scales logits; lower is more deterministic,
- **top-k** — keep the k highest-probability tokens,
- **top-p** (nucleus) — keep the smallest set whose cumulative probability exceeds p,
- **repetition penalty** — discourage repeated tokens,
- **seed** — reproducible sampling.

The fallback uses:

```text
maxTokens: 80
temperature: 0.45
topK: 40
topP: 0.92
seed: random ^ time
```

Lower temperature and nucleus sampling keep the tiny model from wandering.

### 6.10 The C engine files

| File | Responsibility |
| --- | --- |
| `engine/satya.h` | config, tensors, workspaces, tokenizer, inference context |
| `engine/tokenizer.c` | load `vocab.bin`, BPE encoding, special-token detection |
| `engine/model.c` | LayerNorm, GELU, linear, attention, loss, backward pass, KV cache, sampling, generation |
| `engine/util.c` | parameter binding, tensor allocation, RNG, checkpoint/state I/O |
| `engine/main.c` | CLI commands and the serve protocol |

CLI:

```bash
./engine/satya train    --train datasets_math/train.bin --val datasets_math/val.bin \
                        --vocab datasets_math/vocab.bin --model 12,8,256,256,1024 \
                        --steps 1500 --batch 32 --lr 0.0012 --warmup 150 \
                        --answer-loss --out checkpoints_10m
./engine/satya generate --model checkpoints/satya_math_best.bin \
                        --vocab datasets/vocab.bin --prompt "Solve x^2-4=0" --max 80
./engine/satya serve    --model checkpoints/satya_math_best.bin --vocab datasets/vocab.bin
./engine/satya tokenize --vocab datasets/vocab.bin --text "2 + 2"
./engine/satya gradcheck
```

`gradcheck` is a finite-difference verification of the manual backward pass. It is the reason we can trust the hand-written gradients.

### 6.11 The serve protocol

`server/server.js` spawns `engine/satya serve` once and keeps it alive. Communication is line-based and hex-encoded so arbitrary UTF-8 prompts cannot break parsing.

```text
engine → READY <params> <vocab> <context>
node   → GEN <hex-prompt> <max> <temp> <top_k> <top_p> <seed>
engine → R <hex-output>
engine → DONE <generated_tokens>
engine → ERR <hex-error>
node   → PING
engine → PONG
node   → QUIT
```

Why hex? Because prompts contain spaces, quotes, emoji, and newlines. Hex makes framing unambiguous.

Node enforces a **120-second** timeout per generation, serialises requests through a queue, and restarts the child process 1.5 seconds after an unexpected exit.

### 6.12 Why the model is not the answer source

The model is trained on a narrow synthetic corpus. At 9.92M parameters it learns **style, format, and shallow associations**. It does not reliably perform multi-digit arithmetic or multi-step reasoning. The project's own greedy short-answer check scores **2/11** — a deliberately published honesty metric.

Therefore:

- the solver runs first;
- the model is consulted only if the solver declines;
- the request must explicitly set `"modelFallback": true`;
- follow-ups never use the model;
- every model reply carries a `warning` and `source: "model"`;
- the UI labels it **experimental**.

This is not a limitation hidden in fine print. It is the architecture.

---

## 7. The data pipeline: how the corpus is made

The corpus is **procedurally generated mathematics**. It is not scraped, not downloaded, and not copied from a pretrained model.

### 7.1 The generator

File: `tools/build_math_dataset.py` (~1,426 lines).

Structure:

```text
helpers        fmt, fmt2, money, plural, ordinal, ask, short_answer, eval_arith
generators     arithmetic, algebra, word, geometry, trig, stats_prob,
               matrices, number_misc, concepts, conversation
main()         run generators to targets, deduplicate, shuffle, split, write
```

Each generator:

1. Samples parameters from a seeded RNG.
2. Computes the answer **locally** using Python integers, `Fraction`, and `math`.
3. Formats a natural-language prompt and a short answer.
4. Calls `add(category, prompt, answer)`.
5. `add` rejects duplicates (case-insensitive prompt) and tracks counts.

This is the key property: **the answer is computed by the generator, not looked up.** The corpus cannot contain an answer the generator cannot derive.

Example shape (simplified):

```python
x = rng.randint(-10, 10)
a = rng.choice([2, 3, 4, 5])
b = rng.randint(-8, 8)
c = a * (x + b)
prompt = f"Solve {a}(x {'+' if b >= 0 else '-'} {abs(b)}) = {c}."
answer = f"Divide both sides by {a}: x … so x = {x}."
add("algebra", prompt, answer)
```

### 7.2 The chat format

One example per line:

```text
<|system|>You are SatyaAI, a mathematics tutor. Answer with a short, clear mathematical response.<|user|>Solve 2x + 5 = 17.<|assistant|>x = 6.<|end|>
```

Why this format:

- It matches the inference prompt builder exactly.
- Special tokens give the model clear role boundaries.
- `<|end|>` gives generation a stop condition.
- Answer-only loss can mask everything outside the assistant span.

### 7.3 The actual corpus counts

`datasets_math/meta.json` records the built corpus:

| Category | Examples |
| --- | ---: |
| arithmetic | 9,500 |
| algebra | 8,400 |
| word problems | 8,000 |
| geometry | 4,000 |
| trigonometry | 985 |
| statistics & probability | 3,500 |
| matrices | 1,500 |
| number misc | 4,000 |
| concepts | 455 |
| conversation | 187 |
| **Total** | **40,527** |

Split:

```text
train: 39,312
val:    1,215   (≈3%)
```

Some categories produce fewer than their requested target because the generator's prompt pool is exhausted or duplicates are filtered. That is expected and honest: the metadata records what actually exists, not what was hoped for.

### 7.4 Tone augmentation

File: `tools/augment_tones.py`.

The base corpus is grammatically clean. Real users are not. The augmenter keeps every original line and adds a toned copy of about **55%** of them:

- prefixes: `please`, `hey, can you solve this?`, `URGENT:`, `yo`, `bro pls`, `Could you please work out`, empty
- suffixes: `pls`, `please`, `thanks!`, `(show steps)`, `please show your steps`, empty
- occasional uppercase
- occasional added `?`

The assistant reply is copied **unchanged**. This teaches a useful invariance:

```text
"Solve 2x + 5 = 17."
"bro pls Solve 2x + 5 = 17"
"URGENT: Solve 2x + 5 = 17?!"
```

all map to the same answer. The augmentation is **answer-preserving** and seeded for reproducibility.

Result:

```text
base train examples:        39,312
tone-augmented additions:   20,489
final train examples:       59,801
```

### 7.5 Tokenisation and packing

Two paths exist:

**Full rebuild** — `tools/train_bpe.py`:

1. Read `datasets/train.txt` and `val.txt`.
2. Train byte-level BPE for 1,200 merges.
3. Build a chunk encoder with a cache.
4. Encode every line, including special tokens.
5. Write `train.bin`, `val.bin` as little-endian `uint16`.
6. Write `vocab.bin` (tokens + merges) and `tokenizer.json` (stats).

**Reuse** — `tools/pack_corpus.py`:

1. Load `datasets/merges.json`.
2. Build the same encoder.
3. Encode new text.
4. Write new `train.bin` / `val.bin`.
5. Copy the existing `vocab.bin`.

Why reuse? Because changing the vocabulary invalidates every checkpoint. If token IDs shift, the embedding rows no longer mean the same tokens. Reusing the merge table keeps ID stability across corpus updates.

Final packed sizes for the 10M run:

```text
train.bin: 9,325,142 bytes → 4,662,571 tokens
val.bin:     180,152 bytes →    90,076 tokens
vocab.bin:    25,878 bytes
```

### 7.6 Dataset → behaviour map

This is the most important diagram in the manual. Follow the arrows.

```mermaid
flowchart LR
    A["build_math_dataset.py<br/>procedural templates<br/>answers computed locally"] --> B["datasets_math/train.txt<br/>chat-format examples"]
    B --> C["augment_tones.py<br/>tone variants<br/>answers unchanged"]
    C --> D["datasets_math10/train.txt<br/>59,801 examples"]
    B --> E["train_bpe.py<br/>byte-level BPE<br/>1,200 merges"]
    E --> F["datasets/vocab.bin<br/>1,460 tokens"]
    E --> G["merges.json<br/>stable token IDs"]
    D --> H["pack_corpus.py<br/>reuse merges<br/>uint16 packing"]
    G --> H
    H --> I["datasets_math10/train.bin<br/>4,662,571 tokens"]
    I --> J["train_torch_10m.py<br/>or engine/satya train<br/>answer-only loss"]
    F --> J
    J --> K["checkpoints/satya_math_best.bin<br/>9,916,928 float32 params"]
    K --> L["engine/satya serve<br/>KV-cache inference"]
    F --> L
    L --> M["server/server.js<br/>optional fallback only"]
    M --> N["web UI<br/>labelled experimental"]
```

Notice the separation: the **engine** (`server/math`) does not read the dataset at all. The dataset trains the **fallback**. The deterministic path is independent of the corpus.

### 7.7 What the model actually learns from this data

With a small model and a narrow corpus, the realistic learning is:

- the chat format and role boundaries,
- the shape of a math answer (short, numeric, symbolic),
- common prompt phrasings and tone variants,
- shallow arithmetic patterns,
- when to stop (`<|end|>`).

It does **not** reliably learn:

- long multiplication,
- multi-step algebra,
- novel word-problem composition,
- proof,
- generalisation far outside the templates.

That is why the solvers remain the answer source. The corpus is a teaching aid for the fallback, not a replacement for computation.

---

## 8. The HTTP server and the API

File: `server/server.js`. Pure Node.js standard library.

### 8.1 Startup

```js
const M = require('./math');           // deterministic engine
const PORT = process.env.PORT || 3100; // never 3000
```

On boot:

1. Choose a checkpoint: `SATYA_MODEL` → `checkpoints/satya_math_best.bin` → `satya_best.bin` → `satya.bin`.
2. Read the checkpoint header (magic, config, parameter count).
3. Spawn the C engine in `serve` mode if a model and vocabulary exist.
4. Read dataset metadata for `/api/status`.
5. Start the HTTP server.

If no model exists, the server still runs: the deterministic engine is fully functional. The fallback is optional.

### 8.2 Session model

```js
sessions: Map<sessionId, { id, last, cursor, updatedAt }>
```

- `last` holds the last solved result (answer, steps, topic, input, value, antiderivative, equation).
- `cursor` tracks how many steps have been revealed.
- TTL: 6 hours.
- Max: 5,000 sessions, LRU eviction.
- IDs: `[A-Za-z0-9_-]{8,80}`.

### 8.3 Request handling

```text
POST /api/chat
  → read body (64 KB limit)
  → parse JSON
  → extract messages or message
  → validate non-empty user message
  → truncate to 4,000 chars
  → find/create session
  → detect follow-up
  → answerMath(text, { last, cursor })
  → update session
  → optional fallback if eligible
  → presentation()
  → JSON response
```

Fallback eligibility is strict:

```js
wantsFallback = body.modelFallback === true
declined      = result.ok === false
eligible      = wantsFallback && declined && !follow
```

Even then, the reply is labelled:

```json
{
  "source": "model",
  "warning": "Generated by the small experimental transformer, not by the math engine. Treat it as a fallback, not a verified answer."
}
```

### 8.4 The endpoints

#### `POST /api/chat`

Request:

```json
{
  "sessionId": "optional-stable-id",
  "message": "Solve x^2 - 5x + 6 = 0",
  "modelFallback": false
}
```

Response (verified math):

```json
{
  "sessionId": "…",
  "ok": true,
  "topic": "Algebra",
  "answer": "x = 2 or x = 3",
  "text": "x = 2 or x = 3",
  "steps": [{ "title": "…", "detail": "…" }],
  "source": "math",
  "value": "2, 3",
  "revealed": 0,
  "cursor": 0,
  "followUp": false,
  "followType": null,
  "totalSteps": 4,
  "followUps": ["next step", "step N", "explain", "show all", "hint", "answer", "check", "another method"]
}
```

Response (honest decline):

```json
{
  "ok": false,
  "topic": "Proof",
  "answer": "",
  "text": "I can check concrete computations … but I don't have a general proof engine.",
  "source": "math",
  "steps": [],
  "capabilities": [ … ]
}
```

Response (experimental fallback):

```json
{
  "ok": true,
  "topic": "Experimental model",
  "answer": "",
  "text": "…",
  "source": "model",
  "warning": "Generated by the small experimental transformer …",
  "generatedTokens": 42,
  "elapsedMs": 800
}
```

#### `GET /api/health`

```json
{ "ready": true, "math": true, "model": true, "error": null }
```

#### `GET /api/status`

Returns:

- product and architecture,
- math capabilities and follow-ups,
- model path, readiness, header info, runtime info,
- dataset metadata and tokenizer stats,
- training metadata,
- session count and server time.

#### `POST /api/session/clear`

```json
{ "sessionId": "…" }
```

Returns `{ "ok": true, "sessionId": "…" }`. The old session is removed and a fresh one is created.

#### `GET /`

Serves `web/index.html` and static assets. Path traversal is blocked by normalising and checking the resolved path stays inside `web/`.

### 8.5 Error handling

- Invalid JSON → HTTP 400 with `{ error: "invalid JSON body" }`.
- Missing message → HTTP 400.
- Oversized body → request destroyed with a clean error.
- Solver exception → HTTP 500 with a generic message; the stack is logged, not returned.
- Engine failure → the fallback is marked unavailable; math still works.
- Unknown method → HTTP 405.

The server never crashes on user input.

### 8.6 Security posture

- No `eval` of user input.
- No shell interpolation of user text.
- Bounded request size and message size.
- Local bind by default (`127.0.0.1`).
- No outbound network calls.
- No secrets in the repo or in prompts.
- Static file serving restricted to `web/`.
- Model prompts strip special-token injections from user text.

---

## 9. The web interface

Files: `web/index.html`, `web/style.css`, `web/app.js`. No framework, no build step.

### 9.1 Layout

- Left sidebar:
  - brand and status dot,
  - engine/model stats,
  - experimental fallback toggle,
  - capabilities list,
  - suggested questions.
- Main chat:
  - message history,
  - composer with auto-resize,
  - send/stop controls.
- Math cards:
  - topic,
  - answer,
  - step progress,
  - step list,
  - actions.

### 9.2 State

```js
state = {
  sessionId, busy, modelFallback, modelReady,
  activeCard, cards, history, controller, toastTimer
}
```

`sessionId` is generated and persisted locally. `modelFallback` is stored in `localStorage` under `satya.math.fallback.v1`; it is off by default.

### 9.3 Rendering a result

`renderResult(data)`:

1. Creates a message card.
2. Shows the topic and answer.
3. Builds a step area with a progress indicator.
4. Creates one DOM node per step.
5. Reveals only `data.revealed` steps initially.
6. Adds action buttons if steps exist.
7. Adds **Copy answer**.

Follow-up actions call `runFollow(command, card)`:

```text
next step
hint
explain
show all
answer
check
another method
simplify
```

They send the same `/api/chat` endpoint with the current `sessionId`; the server advances the cursor.

### 9.4 UX details

- Status polling via `/api/health` and `/api/status`.
- Skeleton loaders while connecting.
- Toast notifications for copy errors.
- Abort controller to cancel an in-flight request.
- Keyboard: Enter sends, Shift+Enter newline.
- Responsive sidebar with backdrop on small screens.
- Accessible labels and focus states.
- Dark, premium visual system with ambient gradients.

---

## 10. Build, run, configure, troubleshoot

### 10.1 Requirements

- A C compiler (`cc`, `clang`, or `gcc`).
- Node.js 18+.
- Python 3 (for regenerating datasets/tokenizer; not needed to run).
- macOS, Linux, or Windows with a POSIX-like build environment.

No `npm install`. No GPU. No internet.

### 10.2 Build

```bash
cd satya-ai
make
```

This compiles:

```text
engine/util.c engine/tokenizer.c engine/model.c engine/main.c
→ engine/satya
```

Flags:

```text
-O3 -ffast-math -fno-math-errno -mcpu=native -std=gnu11 -Wall -Wextra
-lm -lpthread
```

`-mcpu=native` tunes for the current CPU. If you move the binary to another machine, rebuild.

### 10.3 Run

```bash
./scripts/start.sh
```

`start.sh`:

1. Builds if `engine/satya` is missing.
2. Checks for a checkpoint.
3. Starts `node server/server.js`.

Open <http://127.0.0.1:3100>.

### 10.4 Configuration

| Variable | Meaning | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `3100` |
| `HOST` | bind address | `127.0.0.1` |
| `SATYA_MODEL` | explicit checkpoint path | auto-select |
| `SATYA_SYSTEM` | system prompt override | built-in |
| `NODE_ENV` | Node environment | unset |

Checkpoint selection order:

```text
$SATYA_MODEL
checkpoints/satya_math_best.bin
checkpoints/satya_best.bin
checkpoints/satya.bin
```

### 10.5 Stop and restart

```bash
lsof -nP -iTCP:3100 -sTCP:LISTEN -t | xargs kill
./scripts/start.sh
```

### 10.6 Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `engine binary missing` | C engine not built | `make` |
| `no trained model found` | checkpoint absent | run `scripts/train_10m.sh` or rely on solvers |
| `tokenizer missing` | `datasets/vocab.bin` absent | regenerate with `train_bpe.py` |
| `model/tokenizer vocabulary mismatch` | checkpoint and vocab differ | use matching pair |
| Port already in use | another process on 3100 | kill it or set `PORT` |
| Slow first reply | model spawning / loading | wait for `[engine] ready` |
| Model replies nonsense | tiny model, out-of-distribution prompt | ignore fallback; use solvers |
| `checks: failures > 0` | regression | inspect the failing case in `test_math.js` |
| Blank UI | static assets not served | confirm `web/` exists and server is on 3100 |

---

## 11. Training and reproducibility

### 11.1 The full pipeline

```bash
# 1. Build the base corpus
python3 tools/build_math_dataset.py
# writes datasets_math/{train,val}.txt, meta.json

# 2. Tone-augment it
python3 tools/augment_tones.py
# writes datasets_math10/{train,val}.txt, meta.json

# 3. Pack tokens with the existing vocabulary
python3 tools/pack_corpus.py --src datasets_math10 --out datasets_math10
# writes train.bin, val.bin, copies vocab.bin

# 4. Train 9.92M parameters
python3 tools/train_torch_10m.py \
  --device cpu --data datasets_math10 --out checkpoints_10m \
  --steps 1500 --batch 32 --lr 0.0012 --warmup 150 --eval-every 100
```

Or simply:

```bash
./scripts/train_10m.sh
```

### 11.2 The tokenizer pipeline

```bash
python3 tools/train_bpe.py
```

This writes:

- `datasets/vocab.bin` — runtime vocabulary
- `datasets/train.bin`, `val.bin` — packed tokens
- `datasets/tokenizer.json` — human-readable stats
- `datasets/merges.json` — merge table for reuse
- `datasets/vocab_preview.json` — sample tokens

If you change the vocabulary, you **must** retrain the model. Old checkpoints are incompatible.

### 11.3 The C trainer

The C engine can train the same architecture:

```bash
./engine/satya train \
  --train datasets_math10/train.bin \
  --val datasets_math10/val.bin \
  --vocab datasets_math10/vocab.bin \
  --model 12,8,256,256,1024 \
  --steps 1500 --batch 32 --lr 0.0012 --warmup 150 \
  --answer-loss --eval-every 100 --out checkpoints_10m
```

It uses pthreads for batch parallelism. It is slower than the PyTorch CPU path, which is why the shipped 10M checkpoint was trained with PyTorch and exported to the engine format. The C trainer remains the dependency-free reference implementation and is verified by `gradcheck`.

### 11.4 Verifying an exported checkpoint

```bash
./engine/satya generate \
  --model checkpoints/satya_math_best.bin \
  --vocab datasets/vocab.bin \
  --prompt "Solve x^2 - 4 = 0" \
  --max 40
```

If it loads and generates, the header, tensor order, and parameter count are consistent.

### 11.5 Determinism

- Corpus generation: seeded (`20261205`).
- Shuffling and splitting: seeded.
- Tone augmentation: seeded.
- Training: seeded (`20261206`).
- Tokenizer merges: deterministic tie-breaking.
- Numerical results: exact rationals where possible.

Exact bit-for-bit reproducibility across different hardware is not guaranteed (floating-point reduction order, BLAS, CPU features), but the pipeline is deterministic in structure and seeds.

---

## 12. Evaluation and the test suite

File: `tools/test_math.js` (731 lines).

### 12.1 Running

```bash
node tools/test_math.js                  # full suite incl. live HTTP + model checks
node tools/test_math.js --skip-model     # skip model comparison
node tools/test_math.js --base-url http://127.0.0.1:3100
node tools/test_math.js --models checkpoints/satya_math_1p5m_best.bin checkpoints/satya_math_best.bin
```

Current status:

```text
solver cases: 275/275 passed
checks:       300, failures: 0
full run:     PASS
```

### 12.2 What it checks

| Section | Coverage |
| --- | --- |
| Solver cases | arithmetic, algebra, calculus, geometry, trig, stats, probability, matrices, number theory, bases, units, word problems, concepts |
| Follow-ups | `next`, `step N`, `show all`, `explain`, `hint`, `answer`, `check`, `another method`, `simplify` |
| Session state | cursor advancement, persistence, isolation |
| HTTP | live `/api/chat`, `/api/health`, `/api/status`, `/api/session/clear` |
| Fallback shape | source, warning, opt-in behaviour |
| Model comparison | short greedy replies for the 1.5M and 9.92M checkpoints |

The model comparison explicitly notes: **"this score measures short greedy replies, not solver correctness."**

### 12.3 How to add a regression

When you find a wrong answer or a crash:

1. Reproduce it with a single `answerMath` call.
2. Add a case to the appropriate battery in `tools/test_math.js`.
3. Assert the expected answer or the expected honest decline.
4. Run `node tools/test_math.js --skip-model`.
5. Fix the solver until the case passes without breaking others.

The suite is the project's memory. Every real-world failure should become a permanent test.

### 12.4 Interpreting failures

- **Wrong answer** — a solver bug; fix the computation, not the test.
- **Unexpected decline** — a routing or extraction gap; add a schema or pattern.
- **Unexpected success** — a loose pattern is claiming input it should decline; tighten the guard.
- **HTTP failure** — server not running on the expected port, or session state leaked between tests.
- **Model mismatch** — checkpoint/vocabulary mismatch, not a solver issue.

---

## 13. Extending the system

### 13.1 Add a deterministic solver

Use this contract:

```js
function mySolver(text) {
  const s = text.toLowerCase();
  if (!/my trigger/.test(s)) return null;      // not mine
  const value = computeSomething(text);         // exact computation
  if (value == null) return null;               // cannot extract
  return result('My topic', String(value), [
    step('Identify the quantities', '…'),
    step('Apply the rule', '…'),
    step('Compute', '…'),
  ], { value });
}
```

Then:

1. Export it from the module.
2. Route to it in `server/math/index.js` at the correct priority.
3. Add tests for a correct case, a decline case, and a boundary case.
4. Run the full suite.

Rules:

- Never return a guessed value.
- Prefer exact rationals.
- Include units when relevant.
- Return `null` when the shape does not match.
- Keep steps derived from the computation.

### 13.2 Add a word-problem schema

1. Write a handler in `server/math/word.js`.
2. Extract every required quantity; if any is missing, return `null`.
3. Compute with exact arithmetic.
4. Add it to the `handlers` array in `solveWordProblem` at the right priority.
5. Add at least two phrasings and one near-miss to the test suite.

Priority matters: specific schemas should run before generic ones.

### 13.3 Add a concept

Add an exact phrase and definition to `DEFINITIONS` in `server/math/concepts.js`. Keep definitions mathematically correct and concise. Add a test that the lookup succeeds and that a near-miss falls through.

### 13.4 Add a unit

Add an entry to `UNIT_TABLE` in `server/math/geometry.js`:

```js
furlong: { base: 'length', factor: 201.168, label: 'furlongs' }
```

Then add:

- a conversion test,
- a cross-dimension refusal test.

### 13.5 Add a corpus category

1. Write a generator in `tools/build_math_dataset.py`.
2. Compute answers locally; never hard-code.
3. Call `add("category", prompt, answer)`.
4. Add it to `generators` and `targets` in `main()`.
5. Regenerate, augment, pack, retrain.
6. Update `model_info.json` via `tools/write_model_info.py` or manually with measured values.

### 13.6 Retrain after changing the corpus

```bash
python3 tools/build_math_dataset.py
python3 tools/augment_tones.py
python3 tools/pack_corpus.py --src datasets_math10 --out datasets_math10
python3 tools/train_torch_10m.py --device cpu --data datasets_math10 --out checkpoints_10m \
  --steps 1500 --batch 32 --lr 0.0012 --warmup 150
```

Then point `SATYA_MODEL` at the new checkpoint or replace `checkpoints/satya_math_best.bin`.

### 13.7 Add an API client

Minimal Python:

```python
import json, urllib.request

def ask(message, session_id=None, fallback=False):
    body = json.dumps({
        "message": message,
        "sessionId": session_id,
        "modelFallback": fallback,
    }).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:3100/api/chat",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req) as r:
        return json.load(r)

print(ask("Solve 2x + 5 = 17")["answer"])
```

Minimal curl:

```bash
curl -s http://127.0.0.1:3100/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"integral of x^2 from 0 to 3"}'
```

---

## 14. The debugging playbook

### 14.1 "It gave a wrong answer"

1. Reproduce with `node -e` calling `answerMath`.
2. Print the normalised input (`normalizeInput`).
3. Check which handler claimed it by adding temporary logging in `answerMath`.
4. Inspect the extraction (`getNum`, regex matches).
5. Fix the solver; add a regression test.

### 14.2 "It declined something it should solve"

1. Check the normalised text — LaTeX or unicode may not have been converted.
2. Check routing order — a later solver may be unreachable because an earlier loose pattern claims the input.
3. Check the guard — the solver may require a quantity the phrasing did not supply.
4. Add a phrasing variant to the tests.

### 14.3 "It solved something it should decline"

This is worse than a decline. A loose regex is over-claiming. Tighten it:

- require the relevant operation word,
- require at least two quantities,
- verify units/dimensions,
- reject if an unknown quantity is referenced.

### 14.4 "The model is bad"

Expected. The model is experimental. Check:

- `checkpoints/model_info.json` for the honest score,
- the fallback toggle (it must be explicitly on),
- the warning in the response.

Do not "fix" the model by making it the answer path.

### 14.5 "The server won't start"

Check in order:

1. `node --version` ≥ 18.
2. `make` succeeded.
3. `datasets/vocab.bin` exists.
4. A checkpoint exists (or accept solver-only mode).
5. Port 3100 is free.
6. `server.log` / terminal output for the first error.

### 14.6 "Tests fail only over HTTP"

Likely session leakage or a stale server process. Restart the server, clear sessions, and re-run. The solver suite (`--skip-model`) isolates engine correctness from transport.

---

## 15. Three complete traces

### Trace A — arithmetic with exact fractions

Input:

```text
What is 2/3 divided by 4/9?
```

1. Normalise → `what is 2/3 divided by 4/9`
2. No small talk, no follow-up, no concept.
3. Word-problem handlers return `null`.
4. Arithmetic path: `englishArithmetic` maps "divided by" → `/`.
5. Parser builds `((2/3) / (4/9))`.
6. Exact rational evaluation:
   ```text
   (2/3) ÷ (4/9) = (2/3) × (9/4) = 18/12 = 3/2
   ```
7. Answer: `3/2`.
8. Steps show the reciprocal multiplication and reduction.

Why exact? A float path might produce `1.4999999999999998`. The rational path produces `3/2`.

### Trace B — quadratic equation

Input:

```text
bro pls solve x^2 - 5x + 6 = 0 due tomorrow
```

1. Normalise and strip conversational noise.
2. Router reaches the equation branch.
3. Parse `x^2 - 5x + 6 = 0`.
4. Move all terms to one side.
5. `toPoly` → `x² - 5x + 6`.
6. Rational-root candidates: divisors of 6 over divisors of 1 → `±1, ±2, ±3, ±6`.
7. Test `x = 2`: `4 - 10 + 6 = 0` ✓.
8. Deflate by `(x - 2)` → `x - 3`.
9. Root `x = 3`.
10. Substitute both back.
11. Answer: `x = 2 or x = 3`.
12. Steps: quadratic identification, factoring, zero-product rule, check.

### Trace C — multi-step word problem

Input:

```text
A bakery bakes 45 croissants per hour for 4 hours. 10% are burnt and thrown away.
The rest are packed into boxes of 6 and sold at $3 per box. How much money is made?
```

1. Router gives word problems first claim.
2. `bakeryRevenue` checks the structure: production rate, hours, defect rate, pack size, price.
3. Extract:
   ```text
   rate = 45/hour
   time = 4 hours
   defect = 10%
   pack size = 6
   price = $3/box
   ```
4. Compute:
   ```text
   baked   = 45 × 4 = 180
   good    = 180 × 0.90 = 162
   boxes   = floor(162 / 6) = 27
   revenue = 27 × 3 = $81
   ```
5. Return a step for each stage.
6. If any quantity is missing, the handler returns `null` rather than inventing a number.

This is the pattern for every composite schema: **extract → validate → compute → explain**.

---

## 16. Limits, trade-offs, and why honesty is engineered

### 16.1 Known limits

- **Proofs.** No general theorem prover.
- **Advanced symbolic integration.** Only supported elementary families; divergent integrals are declined.
- **Multi-variable calculus.** Partial derivatives, Jacobians, line/surface integrals, differential equations, and Laplace transforms are out of scope.
- **General rational simplification.** Broad but not complete for deeply nested forms.
- **Complex roots beyond quadratics.** Some higher-degree cases are numeric-only.
- **Nonlinear inequalities** beyond supported polynomial cases.
- **Ambiguous word problems.** Missing quantities or multiple readings produce a clarifying decline.
- **Novel composite schemas.** If a problem does not match a known structure, it declines.
- **The transformer.** 9.92M parameters; experimental; not reliable for free-running arithmetic; never the answer path.
- **Scope.** No general knowledge, coding, poetry, trivia, or professional advice.

### 16.2 Why not just use a bigger model?

Because the goal is **verified mathematics**, not plausible text. A larger model would still hallucinate, still lack step-level provenance, and still be unable to guarantee correctness. The deterministic engine gives:

- exactness,
- reproducibility,
- explainability,
- offline operation,
- zero API cost,
- testability.

The transformer is kept because it is an interesting, self-contained systems artifact and a useful fallback for conversational inputs the solvers decline. It is deliberately not promoted beyond that role.

### 16.3 The honesty contract

Every response carries provenance:

```text
source: "math"      verified computation
source: "model"     experimental, unverified, labelled
ok: false           honest decline, with capabilities
```

This lets clients build trust boundaries: a UI can hide or badge `source: "model"`, and an API consumer can refuse unverified output.

---

## 17. Glossary

| Term | Meaning |
| --- | --- |
| **AST** | Abstract syntax tree; the parsed structure of an expression. |
| **BPE** | Byte-pair encoding; a tokenizer that iteratively merges frequent symbol pairs. |
| **Checkpoint** | A binary file containing model weights and config. |
| **Context window** | Maximum number of tokens the model can attend to (256 here). |
| **Cosine schedule** | Learning-rate decay following a cosine curve after warmup. |
| **Deterministic engine** | The symbolic/numeric solver that produces verified answers. |
| **Extraneous root** | A solution introduced by an operation (e.g. squaring) that does not satisfy the original equation. |
| **GELU** | Gaussian Error Linear Unit; the activation used in the transformer. |
| **KV cache** | Stored keys/values from previous tokens to speed up autoregressive generation. |
| **LayerNorm** | Normalisation across the embedding dimension. |
| **Logits** | Raw unnormalised scores over the vocabulary. |
| **Pre-norm** | Applying LayerNorm before attention/MLP rather than after. |
| **Rational** | An exact fraction of two integers. |
| **Schema (word problem)** | A structural pattern for extracting quantities and computing a result. |
| **Special token** | A reserved token such as `<|user|>` that marks roles. |
| **Tied embeddings** | Reusing the token-embedding matrix as the output head. |
| **Top-k / top-p** | Sampling strategies that restrict the candidate token set. |
| **Warmup** | Gradually increasing the learning rate at the start of training. |

---

## 18. A guided study path and lab exercises

### Week 1 — The deterministic engine

Read:

1. `server/math/rational.js`
2. `server/math/expr.js` (tokenizer, parser, `toPoly`)
3. `server/math/solvers.js` (`solveEquation`, `derivative`, `integral`)
4. `server/math/index.js` (`answerMath` routing)

Labs:

- Evaluate `1/3 + 1/6` and explain why the result is exact.
- Trace `2x + 5 = 17` through the parser and solver.
- Add a regression for a phrasing that currently declines.

### Week 2 — Geometry, data, and word problems

Read:

1. `server/math/geometry.js`
2. `server/math/data.js`
3. `server/math/word.js`

Labs:

- Compute the area of a triangle from three coordinates by hand, then trace the code.
- Add a new unit and a conversion test.
- Write a new word-problem schema with a near-miss decline test.

### Week 3 — The transformer

Read:

1. `engine/satya.h`
2. `engine/model.c` (forward, backward, attention, sampling)
3. `engine/tokenizer.c`
4. `engine/util.c` (checkpoint format)

Labs:

- Derive the parameter count on paper.
- Run `./engine/satya gradcheck`.
- Tokenize a sentence and inspect the IDs.
- Generate with different temperatures and explain the difference.

### Week 4 — Data and training

Read:

1. `tools/build_math_dataset.py`
2. `tools/augment_tones.py`
3. `tools/train_bpe.py`
4. `tools/pack_corpus.py`
5. `tools/train_torch_10m.py`

Labs:

- Add a corpus category, regenerate, and inspect the counts.
- Verify that tone augmentation preserves answers.
- Explain why the vocabulary must remain fixed when re-packing.
- Train a small model for a few steps and watch the validation loss.

### Week 5 — Serving and testing

Read:

1. `server/server.js`
2. `web/app.js`
3. `tools/test_math.js`

Labs:

- Add an API client.
- Test session follow-ups with curl.
- Break a solver intentionally and add a failing test, then fix it.
- Measure the latency of the solver path vs the fallback path.

### Capstone

Build a new feature end to end:

1. Choose a math family (e.g. logarithmic inequalities).
2. Implement the solver.
3. Route it correctly.
4. Add steps and verification.
5. Add tests, including declines.
6. (Optional) Add corpus examples and retrain.
7. Document it in the README capability catalog.

---

## 19. Copyright and license

**Copyright © 2026 Satya Narayan Sahu. All rights reserved.**

This manual, the SatyaAI software, its source code, models, checkpoints, datasets, documentation, user interface, branding, and all derivative works are the proprietary intellectual property of **Satya Narayan Sahu**.

Without explicit prior written permission from the copyright holder, you are **strictly prohibited** from:

- copying, reproducing, publishing, sharing, or redistributing any part of this work;
- modifying, adapting, translating, reverse engineering, or creating derivative works;
- using any part of this work for commercial purposes, paid services, SaaS, client work, or revenue generation;
- using this work for any purpose other than personal, non-commercial evaluation with permission;
- removing or altering any copyright, license, or proprietary notice.

No permission is granted by the work being visible, accessible, cloned, forked, or published. Any permission must be explicit, in writing, and signed by **Satya Narayan Sahu**, and is revocable. The work is provided “as is”, without warranty of any kind. Violations terminate any permission and reserve all remedies under copyright, contract, and other applicable law.

See [LICENSE](./LICENSE) for the full text.

<div align="center">

**SatyaAI — compute. verify. teach.**  
Built from scratch. Runs anywhere. Belongs to **Satya Narayan Sahu**.

*Copyright © 2026 Satya Narayan Sahu. All rights reserved.*

</div>
