# SatyaAI

**A small language model built completely from scratch — its own tokenizer, dataset, transformer, training loop, inference engine, server, grounding layer, and chat UI.**

There is no PyTorch, no NumPy, no Transformers library, no cloud API, and no hidden model. The network, gradients, AdamW optimizer, byte-level BPE tokenizer, KV-cache decoder, HTTP bridge, local knowledge index, arithmetic parser, and frontend are all implemented in this repository using only the C, Python, Node.js, and browser standard libraries.

The result is a **1.51M-parameter decoder-only transformer** plus a **deterministic local grounding layer**. The neural model handles free-form generation; the grounding layer answers supported factual and arithmetic questions from the project's own curated knowledge base and an exact arithmetic parser. Both paths run entirely on the local machine. It is genuinely small: treat it as a transparent, inspectable assistant, not as a replacement for a large cloud model.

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

`scripts/train.sh` regenerates the dataset and tokenizer when needed, runs base pretraining followed by answer-only fine-tune stages, builds the expanded factual corpus, and writes `checkpoints/model_info.json`. The full run takes several hours on an Apple Silicon laptop (it is CPU-only and single-process).

The live server also loads `datasets/knowledge.json`, a locally generated index of 18,625 question/answer pairs. Supported factual questions and arithmetic are answered by the grounding layer with zero generation latency; everything else falls back to the neural model only when explicitly requested, so the default chat path never emits random token soup.

Retrieval is deliberately conservative. It repairs common typos and spelling variants against words that actually exist in the index (`pollin` → `pollen`, `wavelngth` → `wavelength`), expands a small alias table (`diet` → `eat`, `currency` → `money`), and answers single-topic definition questions directly. A local intent parser also understands paraphrases such as “I want to know the population of Japan”, “could you tell me who discovered gravity”, and “what’s the diameter of Jupiter”: it extracts the attribute and subject, builds the canonical local query, and only returns the answer after checking that it mentions the requested subject and attribute. It does **not** map an unknown proper noun onto a different word: if no close local match exists, the entry stays unknown and the system returns an honest “not in my local knowledge base” reply.

Short follow-ups use the full conversation as local context instead of answering in isolation: `what is 2+2` → `and 3+3` computes 6, `what is the capital of India` → `what is its currency` answers with the rupee, and `what is gravity` → `who discovered it` answers with Newton. Contextual follow-ups also cover population (`how many people live there`), attribute inheritance (`population of Japan` → `what about Brazil`), size comparisons from structured country/planet statistics (`which one is bigger`), importance (`why is it important`), examples, differences (`how is it different from a reptile`), height/depth/diameter (`how tall is it`), composition, distance, and running arithmetic chains. The arithmetic parser also handles factorials, percentages, and square roots in addition to `+ - * / % ^`.

---

## What is actually implemented

| Layer | Implementation |
| --- | --- |
| Tokenizer | Byte-level BPE trained from scratch (`tools/train_bpe.py`), 1,460 tokens, four special tokens |
| Dataset | Procedurally generated from curated fact tables (`tools/facts.py`, `tools/build_dataset.py`) |
| Model | Decoder-only transformer: 4 layers, 4 heads, 160 embedding dims, 640 FFN dims, 256-token context, learned positional embeddings, pre-LN, GELU, tied output embedding |
| Training | Forward + manual backward pass, AdamW, gradient clipping, warmup + cosine LR, multi-threaded gradient accumulation, checkpoint/resume, optional answer-only loss masking |
| Inference | Incremental KV-cache decoder, temperature / top-k / top-p sampling, repetition penalty, stop tokens |
| Grounding | 18,625-pair local knowledge index (`datasets/knowledge.json`) with IDF-weighted retrieval, typo/alias handling, a paraphrase intent parser, direct concept definitions, structured comparisons (`datasets/relations.json`), and a recursive-descent arithmetic parser (`server/reasoning.js`) |
| Server | Node.js standard-library HTTP server; persistent C subprocess over a hex line protocol |
| UI | Vanilla HTML/CSS/JS chat interface; every answer comes from `POST /api/chat`, with a source badge (`knowledge base`, `arithmetic engine`, `neural model`, or honest `no local match`) |

### Model configuration

```text
layers      4
heads       4
embedding   160
FFN         640
context     256 tokens
vocabulary  1,460 tokens
parameters  1,512,000
```

### Training data

The corpus is generated locally, not downloaded:

- Deployed stage-3 corpus: 27,848 training / 424 validation examples, 927,637 training tokens / 13,915 validation tokens
- Optional stage-4 rebalanced corpus: 30,739 training / 724 validation examples, 1,038,941 training tokens / 25,480 validation tokens
- 19,715 arithmetic examples and 4,991 word problems, including multi-digit addition, subtraction, multiplication, division, sequences, parity, primes, and rounding
- Curated facts about countries, planets, animals, science, history, elements, geography, programming, and identity
- 18,625 grounded question/answer pairs exported to `datasets/knowledge.json` and reused as additional factual chat examples
- Procedural arithmetic, word problems, multi-turn conversations, and simple logic
- Chat format: `<|system|>…<|user|>…<|assistant|>…<|end|>`

Stage 1 pretrains the transformer on the full chat corpus (2,400 steps, batch 12, lr 0.0008, warmup 150). Stages 2 and 3 use **answer-only loss** to focus the parameter budget on assistant replies rather than the prompt templates.

Stage 2 fine-tunes for 2,000 steps (lr 0.00002, warmup 100) from the best base checkpoint on the augmented token stream: the original corpus ⊕ exhaustive two-digit arithmetic pairs, with evaluation holdouts excluded. Stage 3 continues for a further 4,000 steps (lr 0.000005, warmup 100).

Stage 4 is an **optional experiment** (`RUN_STAGE4=1 ./scripts/train.sh`): `tools/build_extended_corpus.py` + `tools/pack_corpus.py` rebalance the corpus with factual examples and fine-tune without changing the tokenizer, so checkpoints stay compatible. The experiment was measured against stage 3 and was not adopted: an intermediate stage-4 checkpoint scored 8.7% exact on 150 held-out factual prompts versus 9.3% for stage 3, and arithmetic fell from 67.3% to 56.2% on a 200-prompt slice. The stage-4 experiment was not adopted; the stage-4 corpus and tools are kept so the result is reproducible.

### Deployed model

The deployed checkpoint `checkpoints/satya_best.bin` is a short incremental fine-tune on top of the measured stage-3 FT3 model. It was trained locally for 400 steps (batch 12, answer-only loss, lr 3e-6, warmup 40) on a freshly rebuilt, arithmetic-augmented corpus built from the 18,595-pair knowledge-index snapshot (`datasets_v4_ft`, fixed BPE tokenizer reused unchanged). On the shared 400-example neural evaluation it scores **56.8% exact / 57.0% contains**, versus **52.5% / 52.8%** for the FT3 baseline, so it was adopted only because it improves. The stage-3 FT3 checkpoint is preserved unchanged as `checkpoints/satya_ft3_best.bin`. Knowledgeable facts are served by the grounding layer regardless; the neural model only handles explicitly requested `modelFallback`.

Because the neural data is curated and synthetic, the model itself is strongest on the patterns it was trained on. The grounding layer exists precisely so that supported factual questions do not depend on the tiny model's memory.

---

## Reproduce from zero

```bash
# 1. Generate the text corpus and evaluation set
python3 tools/build_dataset.py

# 2. Train the byte-level BPE tokenizer and pack token files
python3 tools/train_bpe.py

# 3. Build the C transformer
make

# 3a. Stage 1 — pretrain on the full corpus
./engine/satya train \
  --data datasets --out checkpoints \
  --steps 2400 --batch 12 --threads 6 \
  --model 4,4,160,256,640 \
  --lr 0.0008 --warmup 150 \
  --val-every 100 --save-every 200 > train_base.log

# 3b. Stage 2 — answer-only fine-tune from the best base checkpoint
cp checkpoints/satya_best.bin checkpoints/satya_base_best.bin
./engine/satya train \
  --data datasets_ft --out checkpoints \
  --init-model checkpoints/satya_base_best.bin \
  --steps 2000 --batch 12 --threads 6 \
  --lr 0.00002 --warmup 100 --answer-loss \
  --val-every 100 --save-every 200 > train2.log

# 3c. Stage 3 — longer, gentler answer-only fine-tune from the stage-2 best
cp checkpoints/satya_best.bin checkpoints/satya_ft2_best.bin
./engine/satya train \
  --data datasets_ft --out checkpoints \
  --init-model checkpoints/satya_ft2_best.bin \
  --steps 4000 --batch 12 --threads 6 \
  --lr 0.000005 --warmup 100 --answer-loss \
  --val-every 100 --save-every 200 > train3.log

# 3d. Optional stage-4 experiment — rebalanced factual corpus, same tokenizer.
#     This does NOT replace checkpoints/satya_best.bin; see Evaluation below.
#     python3 tools/build_knowledge.py
#     python3 tools/build_extended_corpus.py
#     python3 tools/pack_corpus.py
#     cp checkpoints/satya_best.bin checkpoints/satya_ft3_best.bin
#     ./engine/satya train \
#       --data datasets_v2 --out checkpoints_v2 \
#       --init-model checkpoints/satya_ft3_best.bin \
#       --steps 2000 --batch 12 --threads 6 \
#       --lr 0.000004 --warmup 100 --answer-loss \
#       --val-every 100 --save-every 100 > train4.log

# 4. Summarize the checkpoint and evaluate both the model and the live system
python3 tools/write_model_info.py --log train3.log
python3 tools/evaluate.py            # neural model only
python3 tools/evaluate_system.py     # server + grounding layer
node tools/test_reasoning.js         # 241 local grounding regressions
python3 tools/test_live_quality.py   # 134 live single/multi-turn replies (needs the server)
python3 tools/evaluate_system.py     # live system accuracy (this run: 98.0% exact / 100% contains on 1347)
python3 tools/conversation_audit.py  # realistic multi-topic conversation gap report (needs the server)
python3 tools/heldout_eval.py checkpoints/satya_ft3_best.bin checkpoints/satya_best.bin  # held-out factual comparison
python3 tools/broad_audit.js tools/audit_questions.txt  # offline knowledge-gap audit
```

The training loop prints loss, learning rate, gradient norm, step time, and validation loss. `checkpoints/satya_best.bin` is written whenever validation loss improves; `checkpoints/satya_state.bin` supports `--resume`. During the fine-tune stages the validation loss is also computed with the answer-only mask, so it measures reply quality rather than prompt copying.

### Useful engine commands

```bash
# Interactive-style single generation
./engine/satya generate \
  --model checkpoints/satya_best.bin \
  --vocab datasets/vocab.bin \
  --prompt "What is the capital of Japan?" \
  --max 64 --temp 0.7

# Inspect tokenization
./engine/satya tokenize --vocab datasets/vocab.bin --text "Hello, SatyaAI!"

# Numerical gradient check
./engine/satya gradcheck

# Persistent inference server (used by the Node bridge)
./engine/satya serve \
  --model checkpoints/satya_best.bin \
  --vocab datasets/vocab.bin
```

---

## Evaluation

`tools/evaluate.py` starts the real C inference engine, runs the examples in `datasets/eval.json` with greedy decoding, and writes `eval_report.json`. It reports exact and contains accuracy overall and by category, plus latency.

```bash
python3 tools/evaluate.py
# or a quick stratified subset:
python3 tools/evaluate.py --limit 200
# compare any checkpoint on the same examples:
python3 tools/evaluate.py --model checkpoints_v2/satya_best.bin --limit 200 --out eval_stage4.json

# compare checkpoints on factual questions held out from the training corpus:
python3 tools/heldout_eval.py checkpoints/satya_ft3_best.bin checkpoints_v3/satya_best.bin
```

The evaluation set contains 1,347 prompts: 1,300 arithmetic questions plus country, science, geography, and history questions. See `eval_report.json` for the latest neural-model numbers and `eval_system_report.json` for the full system. Both reports are generated from actual output, including failures.

Latest measured result (stage-3 neural checkpoint, greedy decoding, `max_new=32`):

- Exact accuracy: **484 / 1,347 = 35.9%**
- Contains accuracy: **487 / 1,347 = 36.1%**
- Mean latency: **10.1 ms/example** (local CPU inference, all 1,347 prompts)

Latest measured result through the live `POST /api/chat` path (grounding + arithmetic + honest fallback):

- Exact accuracy: **1,320 / 1,347 = 98.0%**
- Contains accuracy: **1,347 / 1,347 = 100.0%**
- Mean latency: **0.4 ms/example**
- Sources: **1,300 arithmetic**, **47 knowledge**, **0 unknown** on the evaluation set

The exact-accuracy gap comes from strict string equality between the evaluation's short expected answer (for example `seven`) and the full natural sentence the system returns; the expected answer is present in every response. Run `python3 tools/evaluate_system.py` to reproduce this against a running server. This is the number that reflects what a user actually sees, and it is the reason the chat path no longer produces random token streams for supported questions.

---

## How the pieces fit together

```text
Browser (vanilla JS)
   │  POST /api/chat  { messages, temperature, maxTokens, topK, topP }
   ▼
Node.js server (server/server.js)
   │
   ├─ server/reasoning.js
   │     ├─ arithmetic parser  → exact computed answer
   │     └─ knowledge index    → IDF-weighted curated answer
   │
   └─ (only if requested) sparse fallback
         │  GEN <hex prompt> <max_new> <temp> <top_k> <top_p> <seed>
         ▼
      C engine (engine/satya serve)
         │  tokenize → KV-cache transformer → sample → detokenize
         ▼
      R <hex text> / DONE <n>
   │
   ▼
JSON response → rendered markdown in the chat UI
```

- The Node process owns one persistent C subprocess and serializes generation requests.
- Grounded answers return `source: "knowledge"` or `source: "arithmetic"` with zero generated tokens.
- Unsupported input returns an honest, helpful reply (`source: "unknown"`) instead of random model text.
- The neural model is still available (`modelFallback: true`) and remains the only path for free-form generation.
- The browser never sees a fake response path: if the engine is not ready, the UI says so.
- Model output is treated as untrusted text and escaped before markdown formatting.
- The system prompt and chat template are identical in training, CLI generation, and the web app.

---

## Project layout

```text
satya-ai/
├── engine/             C transformer, tokenizer, training, inference, CLI
│   ├── model.c         forward/backward, AdamW loop, KV-cache decoder
│   ├── tokenizer.c     byte-level BPE encode/decode
│   ├── util.c          tensor storage, RNG, checkpoint I/O
│   ├── main.c          train / generate / serve / tokenize / gradcheck
│   └── satya.h
├── tools/
│   ├── facts.py        curated knowledge tables
│   ├── build_dataset.py
│   ├── build_knowledge.py        exports the local knowledge index
│   ├── build_extended_corpus.py  rebalanced factual corpus
│   ├── pack_corpus.py            packs text with the existing BPE vocab
│   ├── train_bpe.py
│   ├── write_model_info.py
│   ├── test_reasoning.js         grounding regression tests
│   ├── test_live_quality.py      live single/multi-turn reply checks
│   ├── evaluate.py               neural-model-only eval
│   └── evaluate_system.py        live server + grounding eval
├── server/
│   ├── server.js       Node standard-library HTTP + engine bridge
│   └── reasoning.js    arithmetic parser + knowledge retrieval
├── web/                index.html, style.css, app.js
├── datasets/           generated corpus, tokenizer, token files, eval set, knowledge.json
├── datasets_v2/        rebalanced corpus packed with the same tokenizer
├── checkpoints/        model weights, training state, model_info.json
├── scripts/            start.sh, train.sh
└── Makefile
```

---

## Limitations

- **Small neural model, curated knowledge.** The transformer has 1.51M parameters and a synthetic corpus. Its free-form output is weak outside the training distribution — which is why the default chat path prefers deterministic grounding.
- **Grounding coverage is bounded.** Factual answers are reliable only for topics present in `datasets/knowledge.json`. Anything else returns an honest "not in my local knowledge base" reply rather than a guess.
- **Arithmetic is computed, not guessed.** The parser handles `+ - * / % ^`, parentheses, factorials, percentages, square roots, and common word problems. It does not solve general algebra or symbolic math.
- **Short context.** The neural window is 256 tokens. The server trims older turns to stay inside it.
- **CPU only.** The C implementation favors clarity and portability over BLAS-level speed. Generation is fast enough for a local chat demo but not for production serving.
- **No safety tuning.** The dataset is benign and small, but the model has no alignment or moderation layer.

---

## Why this exists

Most “build an AI from scratch” demos stop at a notebook that calls a library. SatyaAI is an end-to-end artifact: the data generator, tokenizer, gradients, optimizer, sampler, HTTP bridge, grounding layer, and interface are all here. The UI displays exactly which local path produced each answer — and the system says “I do not know” instead of inventing one.
