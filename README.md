# SatyaAI — Local Mathematics Tutor

**A small, fully local mathematics tutor: a deterministic symbolic and numeric solver that computes answers and walks through derivations, plus a tiny from-scratch transformer that only handles the optional fallback.**

There is no PyTorch, no NumPy, no Transformers library, no cloud API, and no hidden model. The byte-level BPE tokenizer, the decoder-only transformer, the manual training loop (forward + backward, AdamW, KV-cache decoder), the procedural math corpus, the deterministic math engine, the HTTP bridge, and the chat UI are all implemented in this repository using only the C, Python, Node.js, and browser standard libraries.

The result is a **1.51M-parameter decoder-only transformer** (4 layers, 4 heads, 160 embedding dims, 640 FFN dims, 256-token context, 1,460-token vocabulary) that was fine-tuned on a small mathematics corpus, and a **deterministic mathematical reasoning engine** that supplies verified answers for the supported math. The neural model never answers a math question by default — it is an experimental fallback only, and only when explicitly requested via `modelFallback: true`.

---

## Quick start

Requirements: a C compiler, Python 3, and Node.js 18+.

```bash
cd satya-ai
make                 # build the C engine
./scripts/start.sh   # serve the UI and local inference engine
```

Open <http://127.0.0.1:3100>.

> Port note: SatyaAI listens on **3100**. Port 3000 is used by the separate
> SNSX SPACE app, whose Cloudflare tunnel serves `snsx.earth`; keeping the
> ports distinct prevents either project from being served under the other's
> domain. Override with `PORT=xxxx ./scripts/start.sh` if needed.

If no checkpoint exists yet, train one first:

```bash
./scripts/train.sh
```

`scripts/train.sh` regenerates the mathematics corpus and tokenizer when needed, runs the training stages, and writes `checkpoints/model_info.json`. The full run takes several hours on an Apple Silicon laptop (it is CPU-only and single-process).

The live server answers supported mathematics from the deterministic solver first. Only when the solver declines does it consult the trained transformer, and only when the client asks for `modelFallback: true`. The default chat path therefore never emits random token soup.

---

## What SatyaAI can do

The tutor handles mathematics only: arithmetic, fractions and decimals, percentages, powers and roots, algebra and equations, systems, sequences, calculus (derivatives, integrals, limits, tangent lines), geometry, trigonometry, statistics, probability, matrices, combinatorics, number theory, units, and mathematical word problems. Questions are understood with paraphrases and follow-up context rather than keyword matching.

Every supported answer is computed locally and comes from real arithmetic — exact rationals where possible, exact symbols (`√2`, `π`, `e`, fractions) where they help, and honest declines when the problem is out of scope or would require guessing.

### Interactive step-by-step commands

Once a solution is shown, the tutor keeps a per-session step cursor:

- `next` / `step N` — reveal the next step
- `show all` / `show N` — jump to a specific step
- `explain` — re-derive the reasoning
- `hint` — a nudge without the answer
- `answer` — reveal the final answer
- `check` — verify a proposed value against the solution
- `another method` — offer a different derivation
- `simplify` — simplify a chosen expression

Follow-ups are resolved server-side against the current conversation, so `what is 2 + 2` after `2x + 5 = 17` correctly means `and 3 + 3`, and `what is its coefficient` refers to the last coefficient. Stored solutions survive greetings and declines.

---

## Architecture

```text
Browser (vanilla JS)  ── POST /api/chat ──>  Node.js server (server/server.js)
                                              │
                                              ├─ server/math/*        deterministic math engine
                                              ├─ server/math/index.js NLU router + follow-ups + concepts
                                              └─ (only on solver decline, only with modelFallback) transformer
                                                    ──> C engine (engine/satya serve) ──> R <hex> / DONE

Deterministic solver path: answer + steps + source "math"
Fallback path:            model output + warning banner + source "model"
```

| Layer | Implementation |
| --- | --- |
| Tokenizer | Byte-level BPE trained from scratch (`tools/train_bpe.py`), 1,460 tokens, four special tokens |
| Corpus | Deterministic procedural math templates (`tools/build_math_dataset.py`) — exact arithmetic, `math`-module computation, no downloads |
| Model | Decoder-only transformer: 4 layers, 4 heads, 160 embedding dims, 640 FFN dims, 256-token context, learned positional embeddings, pre-LN, GELU, tied output embedding |
| Training | Forward + manual backward pass, AdamW, gradient clipping, warmup + cosine LR, multi-threaded gradient accumulation, checkpoint/resume, answer-only loss |
| Inference | Incremental KV-cache decoder, temperature / top-k / top-p sampling, repetition penalty, stop tokens |
| Math engine | Exact rational core, recursive-descent expression parser, polynomial engine, solvers (arithmetic, algebra, calculus, sequences, percentages, interest, profit, word problems), geometry/trig/units, statistics/probability/matrices, combinatorics, number theory, exact-phrase concept lookup |
| Server | Node.js standard-library HTTP server; persistent C subprocess over a hex line protocol |
| UI | Vanilla HTML/CSS/JS chat interface; progressive step card; every answer from `POST /api/chat` |

### Model configuration

```text
layers      12
heads       8
embedding   256
FFN         1024
context     256 tokens
vocabulary  1,460 tokens
parameters  9,916,928
```

### Training data and training

- Math corpus: **40,527 examples** generated locally (39,312 train / 1,215 val in `datasets_math`), tone-augmented to **59,801 train examples / 4,662,571 train tokens** in `datasets_math10` (20,489 casual/urgent/polite/uppercase copies with identical answers, via `tools/augment_tones.py`), max 176 tokens per example, vocab 1,460.
- Categories: arithmetic 9,500 · algebra 8,400 · word problems 8,000 · geometry 4,000 · statistics/probability 3,500 · number theory/misc 8,000 · matrices 1,500 · trigonometry 985 · concepts 455 · conversation 187.

The 9.92M model was trained from scratch with PyTorch (CPU BLAS) using `tools/train_torch_10m.py`, which mirrors the C engine architecture exactly and exports checkpoints in the engine binary format. Answer-only loss, 1,500 steps, batch 32, lr 0.0012 cosine:

```bash
./scripts/train_10m.sh
# equivalently:
python3 tools/train_torch_10m.py --device cpu --data datasets_math10 \
  --out checkpoints_10m --steps 1500 --batch 32 --lr 0.0012 \
  --warmup 150 --eval-every 100 --seed 20261206
```

Final result: **step 1500, best validation loss 0.5746**. Best checkpoint adopted as `checkpoints/satya_math_best.bin` (previous 1,512,000-parameter checkpoint kept locally as `checkpoints/satya_math_1p5m_best.bin`, val 0.6212). The C engine trainer can also train this shape (`./engine/satya train --model 12,8,256,256,1024 ...`) but is much slower on CPU.

---

## Evaluation

```bash
node tools/test_math.js --skip-model   # deterministic solver + follow-up + HTTP checks
node tools/test_math.js --models checkpoints/satya_best.bin checkpoints_math/satya_best.bin
```

Latest full run: **194/194 solver cases passed**, **219/219 checks passed**, HTTP smoke test against the running server on 3100 passed, follow-ups and session state passed.

Neural fallback comparison (greedy, experimental only, `tools/test_math.js --models ...`):

- `checkpoints/satya_best.bin` (pre-math fine-tune, 1.5M): 0/11 short-answer heuristics matched.
- `checkpoints/satya_math_1p5m_best.bin` (1.5M math fine-tune): 1/11 short-answer heuristics matched.
- `checkpoints/satya_math_best.bin` (9.92M, tone-augmented corpus): 2/11 short-answer heuristics matched, val loss 0.5746 vs 0.6212.

These greedy short-replies are weak by design; even at 9.92M parameters the transformer is not the answer path and stays off by default behind `modelFallback`. The deterministic engine is what carries correctness, tone/intent routing, and step-by-step solutions.

---

## How the pieces fit together

```text
Browser (vanilla JS)
   │  POST /api/chat  { messages, temperature, maxTokens, topK, topP, modelFallback? }
   ▼
Node.js server (server/server.js)
   │
   ├─ server/math/… (router → solver chain → answer + steps)
   │
   └─ if the solver declines AND modelFallback === true, sparse fallback
         │  GEN <hex prompt> <max_new> <temp> <top_k> <top_p> <seed>
         ▼
      C engine (engine/satya serve)
         │  tokenize → KV-cache transformer → sample → detokenize
         ▼
      R <hex text> / DONE <n>
   │
   ▼
JSON response → progressive step card in the chat UI
```

- The solver answers supported mathematics with `source: "math"` and real computed values.
- The fallback returns `source: "model"` only on a solver decline, only with `modelFallback: true`, and only after adding a warning banner. It is labeled experimental.
- Unsupported or ambiguous mathematics returns an honest, helpful decline (`source: "unsupported"` / `"decline"`) instead of a guess.

---

## Honest limitations

- **Small neural model, math corpus.** The transformer has 1.51M parameters and a synthetic mathematics corpus. Its free-form output is weak outside the training distribution — which is why the default chat path prefers the deterministic engine.
- **Grounding coverage is bounded.** Mathematical answers are reliable only for topics the solver recognizes; anything else returns an honest "I could not solve that reliably" reply rather than an invented answer.
- **Correctness over coverage.** Singular limits, divergent improper integrals, proofs, and ambiguous problems are declined rather than guessed.
- **No general proof engine.** The tutor verifies concrete computations and checks proposed values; it does not produce formal proofs.
- **Short context.** The neural window is 256 tokens. The server trims older turns to stay inside it.
- **CPU only.** The C implementation favors clarity and portability over BLAS-level speed. Inference is local and fast enough for a local chat demo.
- **No safety tuning.** The dataset is benign and small, but the model has no alignment or moderation layer.

---

## Why this exists

Most "build an AI from scratch" demos stop at a notebook that calls a library. SatyaAI is an end-to-end artifact: the data generator, tokenizer, gradients, optimizer, sampler, HTTP bridge, deterministic math engine, and interface are all here. The UI displays exactly which local path produced each answer — and the tutor says "I could not solve that reliably" instead of inventing one.
