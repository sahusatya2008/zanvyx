<div align="center">

<img src="docs/banner.svg" width="100%" alt="SatyaAI — a fully local mathematics intelligence"/>

# &nbsp;

**A mathematics-only AI tutor that computes, verifies, and teaches — entirely on your machine.**

[![License: Proprietary](https://img.shields.io/badge/LICENSE-PROPRIETARY-ef4444?style=for-the-badge&logo=shield&logoColor=white)](./LICENSE)
[![Runtime](https://img.shields.io/badge/RUNTIME-100%25%20LOCAL-22d3ee?style=for-the-badge&logo=lightning&logoColor=white)](#)
[![Dependencies](https://img.shields.io/badge/RUNTIME%20DEPS-ZERO-34d399?style=for-the-badge&logo=checkmarx&logoColor=white)](#)
[![Model](https://img.shields.io/badge/MODEL-9.92M%20FROM%20SCRATCH-8b5cf6?style=for-the-badge&logo=openai&logoColor=white)](#the-992m-parameter-transformer)
[![Tests](https://img.shields.io/badge/CHECKS-300%2F300%20PASS-34d399?style=for-the-badge&logo=testcafe&logoColor=white)](#evaluation--verification)
[![Port](https://img.shields.io/badge/PORT-3100-f59e0b?style=for-the-badge&logo=localhost&logoColor=white)](#quick-start)
[![Node](https://img.shields.io/badge/NODE-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](#quick-start)

<br/>

**Exact arithmetic · symbolic algebra · calculus · geometry · trigonometry · statistics**  
**probability · matrices · number theory · units · multi-step word problems**

**Every step revealed. Every answer verified. Nothing invented. No cloud.**

<br/>

> **Copyright © 2026 Satya Narayan Sahu. All rights reserved.**  
> This project is **strictly prohibited** to copy, modify, or use for any commercial purpose  
> without explicit prior written permission from the copyright holder.  
> **Publication does not grant a license.** See **[LICENSE](./LICENSE)**.

<br/>

[**Quick start**](#quick-start) · [**Capabilities**](#capabilities) · [**Architecture**](#architecture) · [**The model**](#the-992m-parameter-transformer) · [**API**](#http-api) · [**Testing**](#evaluation--verification) · [**Learning manual**](#-learn-how-it-was-built)

</div>

---

## The idea in one sentence

> **Most chatbots *recall* mathematics. SatyaAI *computes* it.**

SatyaAI is not a thin wrapper around a pretrained model. It is a ground-up mathematical instrument: a deterministic symbolic and numeric engine that parses a human question, solves it, checks the result, and exposes the derivation — plus a small transformer that was built and trained from scratch and is kept strictly as an **optional, labelled, experimental fallback**.

If the engine cannot verify an answer, it says so. **"I don't know" beats "wrong."**

<br/>

<div align="center">

| Typical math chatbot | **SatyaAI** |
| :--- | :--- |
| Recites a plausible-looking answer | **Computes** the answer |
| Hides its reasoning | **Reveals every step** |
| Sends your data to a cloud API | **Runs 100% locally** |
| Cannot verify its output | **Checks by substitution, domain, units** |
| Guesses when unsure | **Declines honestly** |
| Depends on npm / cloud / keys | **Zero runtime dependencies** |

</div>

---

## At a glance

<div align="center">

| ⚡ | 🧠 | 🤖 | 🧪 | 🔒 |
| :---: | :---: | :---: | :---: | :---: |
| **9.92M**<br/>parameters, from scratch | **1,460**<br/>byte-level BPE tokens | **4.66M**<br/>training tokens | **300**<br/>passing checks | **0**<br/>runtime dependencies |
| **12**<br/>transformer layers | **256**<br/>token context | **61,016**<br/>corpus examples | **275**<br/>solver cases | **3100**<br/>local-only port |

</div>

<br/>

```text
              ┌──────────────────────────────────────────────────────────────┐
              │  deterministic engine   ████████████████████████████████ 100% │  verified answers
              │  exact rational math    ████████████████████████████████ 100% │  no float drift
              │  step-by-step tutor     ████████████████████████████████ 100% │  answer + derivation
              │  neural fallback        ██░░░░░░░░░░░░░░░░░░░░░░░░░░░░  10% │  optional, labelled
              └──────────────────────────────────────────────────────────────┘
```

---

## Why it feels like another universe

### 🧮 It treats numbers as exact objects, not floats

`2/3 ÷ 4/9` is exactly `3/2`. `1/3 + 1/6` is exactly `1/2`. Probabilities stay as reduced fractions. Polynomial coefficients stay exact. Results are rendered from exact rationals whenever mathematics allows it.

### 🧠 It understands the *mathematical situation*, not a keyword

The natural-language front end normalises Unicode, LaTeX, superscripts, number words, conversational prefixes, urgency, slang, emoji noise, typos, missing spaces, and trailing remarks. Then it routes to a real solver:

```text
"Solve for x: 5x + 10 = 25"
"hey can you solve this for me? 5x + 10 = 25"
"BROOO solve 5x+10=25 plz 😭"
"\(5x+10=25\)"
```

All four reach the same verified algebra. None of them is answered by a lookup table.

### 🪜 It teaches, not just answers

Every solved problem retains its full derivation in the session. Ask for the next step, a numbered step, an explanation, a hint, the final answer, a verification prompt, an alternative route, or a simplification.

### 🛡️ It refuses to bluff

The engine declines proofs, ambiguous problems, unsupported symbolic forms, divergent integrals, impossible geometry, and out-of-scope requests. A decline lists what would make the problem solvable. The transformer is never allowed to override a verified solver.

### 📴 It is genuinely offline

No external API. No API keys. No telemetry. No hidden model download. The browser, the Node server, the math engine, and the C inference engine all run on your machine.

---

## Quick start

**Requirements:** a C compiler, **Node.js 18+**, and (only for rebuilding datasets) **Python 3**.

```bash
# 1. enter the project
cd satya-ai

# 2. build the C engine (optional for solver-only use)
make

# 3. start the tutor
./scripts/start.sh
```

Open **<http://127.0.0.1:3100>**.

No `npm install`. No internet. No GPU.

### Try these

```text
2 + 3 * 4
x^2 - 5x + 6 = 0
integral of x^2 from 0 to 3
derivative of sin(x^2)
area of a circle with radius 5
mean of 4, 8, 15, 16, 23, 42
probability of rolling a sum of 7 with two dice
A train travels 60 km/h for 3 hours. How far does it travel?
What is the maximum area of a rectangle with perimeter 40 metres?
Convert 50 miles per hour to metres per second
A snail is at the bottom of a 10-foot well. Each day it climbs 3 feet and each night slips back 2 feet. On which day does it reach the top?
```

Then continue the conversation:

```text
next step
step 3
hint
show all
explain
check
another method
simplify
```

### Stop / restart

```bash
lsof -nP -iTCP:3100 -sTCP:LISTEN -t | xargs kill
./scripts/start.sh
```

> **Port note:** SatyaAI owns **3100**. Port **3000** and `snsx.earth` belong to **SNSX SPACE** and are never touched by this project.

---

## Architecture

```mermaid
flowchart TB
    U["Human question<br/>any tone · any format"] --> N["NLU + normalisation<br/>LaTeX · Unicode · typos · intent"]
    N --> R{"Deterministic router"}

    R -->|"math"| E["Symbolic + numeric engine<br/>exact BigInt rationals"]
    R -->|"conversation"| T["Tutor layer<br/>steps · hints · follow-ups"]
    R -->|"unsupported"| D["Honest decline<br/>explain what is missing"]

    E --> A["Verified answer<br/>+ full derivation<br/>+ provenance"]

    A --> S["Node HTTP server<br/>sessions · cursor · API"]
    S --> B["Browser UI<br/>vanilla JS · zero deps"]

    R -.->|"only if declined AND<br/>modelFallback: true"| M["9.92M transformer<br/>experimental fallback"]
    M -.-> L["Clearly labelled<br/>NOT verified"]

    subgraph "C engine"
        M
    end

    subgraph "Pure JavaScript"
        N
        R
        E
        T
        D
    end
```

### Request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant Browser
    participant Server as Node server
    participant Router as NLU router
    participant Solver as Math engine
    participant Model as C transformer

    Browser->>Server: POST /api/chat {message, sessionId}
    Server->>Router: answerMath(text, session)
    Router->>Router: normalise + repair + route

    alt supported and verifiable
        Router->>Solver: solve / differentiate / integrate / convert
        Solver-->>Router: answer + steps + checks
        Router-->>Server: source = "math"
        Server-->>Browser: verified answer + steps
    else ambiguous or unsupported
        Router-->>Server: source = "decline"
        Note over Server,Model: Fallback is consulted ONLY if modelFallback is explicitly true
        Server-->>Browser: honest decline + capabilities<br/>(or a labelled experimental reply)
    end
```

### The three tiers

| Tier | Role | Technology | Trust |
| :---: | :--- | :--- | :---: |
| **1** | Understand the question | Hand-written NLU, LaTeX normaliser, intent routing | — |
| **2** | Compute the answer | Exact rationals, symbolic AST, polynomial engine, numeric methods | ✅ **Verified** |
| **3** | Optional fallback | 9.92M decoder-only transformer, trained from scratch | ⚠️ **Experimental** |

Tier 3 exists for exploration and conversational inputs the solvers decline. It is **never** the source of a mathematical answer. It is off by default, requires explicit opt-in, and every reply is labelled.

---

## Capabilities

<details open>
<summary><b>🧮 Arithmetic & number</b></summary>

- Integer, fraction, decimal arithmetic with exact rationals
- Order of operations, brackets, powers, roots, factorials, percent
- Fraction ↔ decimal ↔ percent conversion
- Mixed numbers ↔ improper fractions
- Percent of a number, percent change, increase/decrease
- Sequential percentages, reverse percentages, find the original
- Discounts, GST/VAT/tax, markup, profit & loss
- Simple and compound interest, compounding periods, EMI
- Ratios, proportions, direct/inverse variation, unit rates
- Number theory: primes, factorisation, divisors, GCD/HCF/LCM
- Modular arithmetic, modular exponentiation, remainders, last digits
- Number bases (binary, octal, decimal, hex, base-k, fractional bases)
- Roman numerals, Fibonacci, arithmetic and geometric sequences

</details>

<details>
<summary><b>📐 Algebra, equations & functions</b></summary>

- Linear equations, multi-step, brackets, fractions, absolute value
- Quadratics: factoring, completing the square, quadratic formula, discriminant
- Exact roots, surd simplification, repeated roots, complex roots
- Cubic and higher polynomials, rational-root extraction, deflation
- Radical equations with extraneous-root rejection
- Rational equations with domain checks
- Exponential and logarithmic equations (`a^x = b`, `e^x = a`, `ln x = k`, base changes)
- Inequalities: linear, quadratic, sign intervals, interval notation
- Systems of linear equations (2×2, 3×3, n×n) via exact Gaussian elimination
- Simplify, expand, factor, evaluate at a point
- Conditional evaluation (`if 3x + 7 = 22, what is 5x − 2?`)
- Functions: evaluation, composition `f(g(3))`, inverse linear functions
- Complex arithmetic: `a + bi`, modulus, powers

</details>

<details>
<summary><b>∫ Calculus</b></summary>

- Derivatives: power, sum, product, quotient, chain rule
- `sin`, `cos`, `tan`, `ln`, `exp`, `sqrt`, `x^x`, nested functions
- LaTeX derivative notation `\frac{d}{dx}`
- Indefinite and definite integrals
- Polynomials, powers, constant multiples, `1/x`, `ln`, trig, exponentials
- Rational functions via polynomial division + `ln|ax+b|`
- `∫1/(x²+1)` and selected inverse-trig forms
- Area under a curve, area between curves
- Simpson's rule fallback for definite integrals
- Divergence detection: improper integrals are declined, never faked
- Limits: substitution, `0/0` factor cancellation, infinity, `sin(x)/x`, `(1+1/x)^x`
- Tangent lines, point-slope and slope-intercept forms
- Optimisation: fixed perimeter/area, open-box volume, inscribed cylinder in a cone

</details>

<details>
<summary><b>📏 Geometry & trigonometry</b></summary>

- Circle, square, rectangle, triangle, parallelogram, trapezoid, rhombus
- Triangle area by base×height, Heron, coordinates (shoelace)
- Similar triangles, scale factor, area scale `k²`
- Pythagoras: hypotenuse, missing leg, ladders, chords, triples
- Right-triangle angles from side ratios
- Sector area and arc length, degrees and radians
- Regular polygons: interior/exterior angles, sides from angle sum
- 3D: cube, rectangular prism, sphere, cylinder, cone, pyramid
- Inscribed cylinder in a cone, border/path/frame width problems
- Coordinate geometry: distance, midpoint, slope, line equations
- Vectors: dot product, magnitude, components
- Exact trig values, identities, degree ↔ radian conversion
- Law of sines and cosines
- Trig equations with ranges and no-solution detection

</details>

<details>
<summary><b>📊 Statistics, probability & matrices</b></summary>

- Mean, median, mode, range, sum, count
- Quartiles Q1/Q3, IQR, percentiles where supported
- Population/sample variance and standard deviation
- Weighted averages, reverse averages, first-n even/odd sums
- Coins, dice, cards, marbles, tickets, raffles
- With/without replacement, complements, exhaustive finite enumeration
- Expected value, expected number of rolls, threshold recurrences
- Combinations `C(n,k)`, permutations `P(n,k)`, arrangements
- Binomial probability
- Matrices: determinant, inverse, transpose, multiply, add, subtract, scalar, rank

</details>

<details>
<summary><b>🧩 Multi-step word problems</b></summary>

- Rate · time · distance, meeting/chasing trains, round trips, average speed
- Segmented journeys with fuel, rest stops, overtime thresholds, total cost
- Shopping, discounts, tax, change, unit price, bulk pricing
- Profit/loss, markup, margins, shopkeeper scenarios
- Work-rate: A alone, B alone, together, partial completion
- Mixtures: concentration, dilution, adding pure solution, final concentration
- Ages: sum/difference, multipliers, past/future, ratios
- Two numbers: sum/product, sum/difference, ratios, consecutive integers
- Coins and tickets: counts + total value
- Digit problems, reversed digits, place value
- Tank fill/drain with inlet and outlet rates, leaks, overflow
- Border/path/frame/deck width, garden/field/room dimensions
- Bakery/production pipelines: rates, defects, packs, conditional delivery fees, revenue
- Two-machine production with relative speed and defect rates
- Physics-style work, acceleration, unit conversions in context
- Recipes, map scales, proportions, inverse proportion
- Compound durations, clock arithmetic, elapsed time

</details>

<details>
<summary><b>🔄 Units & conversion</b></summary>

- Length, area, volume, mass, time, speed, temperature, data
- Metric and imperial units
- Compound units: `km/h`, `m/s`, `mph`, `km/L`, `m²`, `m³`
- Composite time (`2 h 30 min`), 12/24-hour clock, elapsed time
- Affine temperature conversion (Celsius, Fahrenheit, Kelvin)
- Dimensional consistency checks: incompatible units are refused, never silently converted

</details>

<details>
<summary><b>💬 Conversation & concepts</b></summary>

- Greetings, thanks, identity, capability questions
- Math definitions and intuition: prime, fraction, mean, Pythagoras, terminology
- Frustrated users, "wrong", "it doesn't work", emoji-only noise
- Out-of-scope honest declines: poetry, coding, trivia, professional advice
- Follow-ups scoped to the current problem
- Session memory: greetings and tangents do not destroy the stored derivation

</details>

---

## The interactive tutor

Every solved problem is retained in the session with a step cursor.

| Command | What happens |
| :--- | :--- |
| `next` · `next step` · `continue` · `go on` | Reveal the next step |
| `step N` · `show step N` · `go to step N` | Jump to step N |
| `show all` · `full solution` · `all steps` | Reveal the complete derivation |
| `explain` · `explain N` · `why N` | Explain a step in plain language |
| `hint` · `nudge` | Nudge toward the next step without the answer |
| `answer` · `final answer` | Reveal only the final answer |
| `check` · `verify` · `is that right` | Get verification guidance |
| `another method` · `alternative way` | Request an alternative route |
| `simplify` · `simpler` | Simplify the answer |

**Session model:** in-memory, per process, 6-hour TTL, LRU-capped, isolated by `sessionId`. A new math problem supersedes the old one. A greeting does not.

---

## Correctness policy

```text
✓ exact rational arithmetic        — no binary floating-point drift
✓ substitute-back verification     — roots re-inserted into the original equation
✓ extraneous-root rejection        — radicals, logs, denominators, domains
✓ singularity detection            — divergent integrals declined, not faked
✓ dimension checks                 — incompatible units refused
✓ geometry sanity checks           — triangle inequality, positive dimensions
✓ probability validation           — p ∈ [0, 1], complements, exhaustive counts
✓ statistical consistency          — list completeness, denominator counts
✓ multi-phrasing regression tests  — every feature tested against variants
```

**What it will not do:**

- invent a number,
- pick a reading of an ambiguous problem without saying so,
- square both sides without rejecting extraneous roots,
- integrate a divergent integral,
- claim a general proof,
- answer out-of-scope trivia,
- let the neural fallback masquerade as a verified result.

---

## The 9.92M-parameter transformer

The optional fallback is a genuine transformer, built and trained from scratch.

<div align="center">

| Property | Value |
| :--- | :--- |
| Architecture | decoder-only, pre-norm, causal self-attention |
| Layers | **12** |
| Heads | **8** |
| Embedding width | **256** |
| Feed-forward width | **1,024** |
| Context window | **256 tokens** |
| Vocabulary | **1,460** (256 bytes + 4 specials + 1,200 BPE merges) |
| Parameters | **9,916,928** |
| Activation | GELU (tanh approximation) |
| Normalisation | LayerNorm, ε = 1e-5 |
| Output head | tied to token embeddings |
| Checkpoint | ~38 MB float32 |
| Best validation loss | **0.5746** |
| Greedy short-answer check | **2/11** — published honestly |

</div>

### Built from scratch means *from scratch*

- **Tokenizer:** byte-level BPE, trained locally, digit-aligned pretokenisation, fixed 1,460-token vocabulary.
- **Forward pass:** embeddings, attention, MLP, LayerNorm, GELU, tied head — all implemented in C.
- **Backward pass:** hand-written gradients for every operation, verified by `gradcheck`.
- **Optimiser:** AdamW with decay/no-decay parameter groups, warmup + cosine schedule, gradient clipping.
- **Loss:** answer-only masking; only tokens inside `<|assistant|> … <|end|>` contribute.
- **Inference:** KV cache, temperature, top-k, top-p, repetition penalty, stop token.
- **Serving:** persistent `engine/satya serve` subprocess with a hex-framed line protocol.
- **Checkpoint:** `SATYAMOD` binary format shared by the C trainer and the optional PyTorch exporter.

### Training facts

```text
Corpus          datasets_math10 (tone-augmented)
Train examples  59,801
Train tokens    4,662,571
Val examples    1,215
Steps           1,500
Batch           32
Learning rate   0.0012 (warmup 150 + cosine)
Seed            20261206
Best val loss   0.5746
```

### The honesty clause

A 9.92M model trained on a narrow synthetic corpus learns **style and format**, not reliable free-running arithmetic. It is retained because it is a complete, self-contained systems artifact and a useful experimental fallback. It is:

- **off by default,**
- **only used when the solver declines,**
- **only when the client explicitly sets `"modelFallback": true`,**
- **never used for follow-ups,**
- **always labelled `source: "model"` with a warning.**

> **The deterministic engine is the answer. The transformer is the experiment.**

---

## The data pipeline

```mermaid
flowchart LR
    A["Procedural generators<br/>answers computed locally"] --> B["datasets_math<br/>40,527 examples"]
    B --> C["Tone augmentation<br/>+20,489 examples<br/>answers unchanged"]
    C --> D["datasets_math10<br/>59,801 train examples"]
    B --> E["Byte-level BPE<br/>1,200 merges"]
    E --> F["vocab.bin<br/>1,460 tokens"]
    E --> G["merges.json<br/>stable token IDs"]
    D --> H["pack_corpus.py<br/>uint16 packing"]
    G --> H
    H --> I["train.bin<br/>4,662,571 tokens"]
    I --> J["Training<br/>answer-only loss"]
    F --> J
    J --> K["Checkpoint<br/>9,916,928 params"]
    K --> L["Node server<br/>optional fallback"]
    F --> L

    subgraph "Deterministic path (no model needed)"
        M["server/math<br/>pure JavaScript"]
    end
```

**Critical separation:** the deterministic engine does not read the dataset or the model. The corpus trains only the fallback. The verified path is independent.

<div align="center">

| Category | Examples |
| :--- | ---: |
| Arithmetic | 9,500 |
| Algebra | 8,400 |
| Word problems | 8,000 |
| Geometry | 4,000 |
| Trigonometry | 985 |
| Statistics & probability | 3,500 |
| Matrices | 1,500 |
| Number misc | 4,000 |
| Concepts | 455 |
| Conversation | 187 |
| **Total** | **40,527** |

</div>

---

## HTTP API

Base URL: `http://127.0.0.1:3100` · Content-Type: `application/json`

### `POST /api/chat`

```json
{
  "sessionId": "optional-stable-id",
  "message": "Solve x^2 - 5x + 6 = 0",
  "modelFallback": false
}
```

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
  "totalSteps": 4,
  "followUps": ["next step", "step N", "explain", "show all", "hint", "answer", "check", "another method"]
}
```

`source` values:

| Source | Meaning |
| :--- | :--- |
| `math` | Verified deterministic answer |
| `math` + `ok: false` | Honest, helpful decline |
| `model` | Experimental transformer reply — labelled, **not verified** |

### Other endpoints

| Method | Path | Purpose |
| :---: | :--- | :--- |
| `GET` | `/api/health` | `{ ready, math, model, error }` |
| `GET` | `/api/status` | engine, checkpoint, dataset, tokenizer, sessions |
| `POST` | `/api/session/clear` | clear the stored problem and cursor |
| `GET` | `/` | serve the web UI |

### curl

```bash
curl -s http://127.0.0.1:3100/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"integral of x^2 from 0 to 3"}'
```

### Python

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

---

## Project structure

```text
satya-ai/
├── README.md                     this page
├── LEARNING_MANUAL.md            the full engineering course
├── LICENSE                       proprietary — all rights reserved
├── Makefile                      C build
├── package.json                  metadata only; private, UNLICENSED
│
├── docs/
│   └── banner.svg                animated README artwork
│
├── engine/                       from-scratch C transformer
│   ├── satya.h                   types, config, API
│   ├── tokenizer.c               byte-level BPE
│   ├── model.c                   forward, backward, KV cache, sampling
│   ├── util.c                    tensors, checkpoints, RNG
│   └── main.c                    train / generate / serve / tokenize / gradcheck
│
├── server/
│   ├── server.js                 HTTP, sessions, fallback client
│   ├── reasoning.js              legacy grounding module (not on the math path)
│   └── math/
│       ├── index.js              NLU router + follow-ups + orchestration
│       ├── expr.js               parser, AST, polynomials, LaTeX
│       ├── rational.js           exact BigInt rationals
│       ├── solvers.js            algebra, calculus, finance, number theory
│       ├── geometry.js           geometry, trigonometry, units
│       ├── data.js               statistics, probability, matrices
│       ├── word.js               multi-step word-problem schemas
│       └── concepts.js           exact-phrase definitions
│
├── web/                          vanilla UI
│   ├── index.html
│   ├── app.js
│   └── style.css
│
├── tools/
│   ├── build_math_dataset.py     procedural corpus
│   ├── augment_tones.py          answer-preserving tone augmentation
│   ├── train_bpe.py              byte-level BPE + packing
│   ├── pack_corpus.py            reuse merges, re-pack text
│   ├── train_torch_10m.py        optional PyTorch CPU trainer + export
│   ├── test_math.js              regression + live HTTP suite
│   └── …                         evaluation and diagnostics
│
├── scripts/
│   ├── start.sh                  build if needed, then serve
│   ├── train.sh                  base pipeline
│   └── train_10m.sh              9.92M pipeline
│
├── checkpoints/                  model_info.json + local weights
├── datasets_math/                base corpus + vocab + packed tokens
└── datasets_math10/              tone-augmented corpus + packed tokens
```

---

## Evaluation & verification

```bash
node tools/test_math.js                  # full suite: solvers + live HTTP + model checks
node tools/test_math.js --skip-model     # fast solver suite
node tools/test_math.js --base-url http://127.0.0.1:3100
node tools/test_math.js --models checkpoints/satya_math_1p5m_best.bin checkpoints/satya_math_best.bin
```

**Current status:**

```text
solver cases   275/275 passed
checks         300, failures: 0
full run       PASS
```

The suite covers arithmetic, algebra, calculus, geometry, trigonometry, statistics, probability, matrices, number theory, bases, units, word problems, concepts, follow-ups, session state, HTTP transport, and fallback shape.

The model-comparison section measures **short greedy replies**, not solver correctness, and says so in its own output.

> Every real-world failure is expected to become a permanent regression case.

---

## Reproducibility

```bash
# rebuild the deterministic engine
make clean && make

# regenerate the corpus
python3 tools/build_math_dataset.py
python3 tools/augment_tones.py

# re-pack with the fixed vocabulary
python3 tools/pack_corpus.py --src datasets_math10 --out datasets_math10

# train the 9.92M transformer (optional)
./scripts/train_10m.sh

# verify
node tools/test_math.js
```

Deterministic seeds, deterministic procedural generation, fixed tokenizer merges, and committed metadata (`checkpoints/model_info.json`). Large binaries stay local; source, tests, metadata, and documentation are committed.

**Environment variables**

| Variable | Meaning | Default |
| :--- | :--- | :--- |
| `PORT` | HTTP port | `3100` |
| `HOST` | bind address | `127.0.0.1` |
| `SATYA_MODEL` | explicit checkpoint path | auto-select |
| `SATYA_SYSTEM` | system prompt override | built-in |
| `NODE_ENV` | Node environment | unset |

**No checkpoint?** The app still works fully on the deterministic engine. The transformer is optional.

---

## Honest limitations

Correctness is sacred, so the boundaries are published:

- **Proofs** — concrete claims can be checked; general theorem proving is out of scope.
- **Advanced symbolic calculus** — multi-variable calculus, differential equations, Laplace transforms, and some non-elementary integrals are declined.
- **Deep rational simplification** — broad but not complete.
- **Complex roots beyond quadratics** — some higher-degree cases are numeric-only.
- **Nonlinear inequalities** — supported polynomial cases only.
- **Ambiguous problems** — a clarifying decline instead of an invented reading.
- **Novel composite word problems** — supported schemas only; no guessing.
- **The transformer** — experimental, not reliable for free-running arithmetic, never the answer path.
- **General knowledge** — no poetry, coding, trivia, or professional advice.

**The governing rule:** a verified `"I can't do that yet"` is always better than a confident `"here is the answer"` that happens to be wrong.

---

## 📘 Learn how it was built

The full engineering course lives in **[LEARNING_MANUAL.md](./LEARNING_MANUAL.md)**.

It teaches, systematically:

- how the deterministic engine is designed and implemented,
- how exact rational arithmetic works,
- how the parser, AST, polynomials, derivatives, and integrals work,
- how the transformer is built, parameter by parameter,
- how the tokenizer and checkpoint format work,
- how the corpus is generated, augmented, tokenized, and packed,
- how the dataset connects to the model, the server, and the UI,
- how to train, evaluate, debug, and extend the system,
- worked traces, a debugging playbook, a glossary, and lab exercises.

If the README is the front door, the manual is the entire building.

---

## Copyright & license

<div align="center">

# ⚠️ PROPRIETARY — ALL RIGHTS RESERVED

**Copyright © 2026 Satya Narayan Sahu. All rights reserved.**

</div>

This project — including every source file, module, test, dataset, training script, generated corpus, checkpoint, configuration, documentation page, artwork, brand name, logo, user interface, and derivative material (the **“Work”**) — is the copyrighted intellectual property of **Satya Narayan Sahu**.

### Strictly prohibited without explicit prior written permission

- ❌ **Copying** any part of the Work, in any form, to any place
- ❌ **Cloning**, downloading for reuse, reproducing, sharing, mirroring, re-uploading, or publishing the Work
- ❌ **Modifying**, adapting, translating, refactoring, extending, patching, re-training derivatives of, or creating derivative works
- ❌ **Commercial use** — selling, renting, leasing, sublicensing, paid services, SaaS hosting, integration into commercial products, monetisation, advertising-supported use, client work, or any revenue-generating use
- ❌ **Any use at all** beyond what explicit written permission allows
- ❌ **Removing or altering** any copyright, license, attribution, or proprietary notice

### Terms

No permission is granted by virtue of this repository being visible, accessible, forked, cloned, or published. **Publication does not equal licensing. Silence does not equal permission.** Nothing here creates an open-source, freeware, shared-source, evaluation, or royalty-free arrangement.

Any permission must be **explicit, in writing, and signed by Satya Narayan Sahu**, and is revocable. The Work is provided **“as is”**, without warranty of any kind. Violations automatically terminate any permission granted. The copyright holder reserves every right not expressly granted, including injunctive relief, monetary damages, and all remedies under copyright, contract, and other applicable law.

**Licensing inquiries:** contact **Satya Narayan Sahu**, copyright holder.  
See **[LICENSE](./LICENSE)** for the full proprietary license text.

---

<div align="center">

<br/>

### **SATYA AI**

**Compute. Verify. Teach.**

*Exact mathematics. Real steps. No cloud. No guessing.*

<br/>

`C` · `Node.js` · `Python 3` · `Browser`  
`9,916,928 parameters` · `1,460 tokens` · `300 checks` · `0 runtime dependencies`

<br/>

**Copyright © 2026 Satya Narayan Sahu. All rights reserved.**  
**Strictly prohibited to copy, modify, or use for commercial purposes without explicit written permission.**

<br/>

</div>
