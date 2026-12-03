# SatyaAI

**A small language model built completely from scratch — its own tokenizer, dataset, transformer, training loop, inference engine, server, and chat UI.**

There is no PyTorch, no NumPy, no Transformers library, no cloud API, and no hidden model. The network, gradients, AdamW optimizer, byte-level BPE tokenizer, KV-cache decoder, HTTP bridge, and frontend are all implemented in this repository using only the C, Python, Node.js, and browser standard libraries.

The result is a **1.51M-parameter decoder-only transformer** that runs on CPU, answers questions from a curated dataset, does arithmetic, and holds short multi-turn conversations. It is genuinely small: treat it as a transparent, inspectable language model, not as a replacement for a large assistant.

---

## Quick start

Requirements: a C compiler, Python 3, and Node.js 18+.

```bash
cd satya-ai
make                 # build the C engine
./scripts/start.sh   # serve the UI and local inference engine
```

Open <http://127.0.0.1:3000>.

If no checkpoint exists yet, train one first:

```bash
./scripts/train.sh
```

`scripts/train.sh` regenerates the dataset and tokenizer when needed, runs base pretraining followed by two answer-only fine-tune stages, and writes `checkpoints/model_info.json`. The full run takes several hours on an Apple Silicon laptop (it is CPU-only and single-process).

---

## What is actually implemented

| Layer | Implementation |
| --- | --- |
| Tokenizer | Byte-level BPE trained from scratch (`tools/train_bpe.py`), 1,460 tokens, four special tokens |
| Dataset | Procedurally generated from curated fact tables (`tools/facts.py`, `tools/build_dataset.py`) |
| Model | Decoder-only transformer: 4 layers, 4 heads, 160 embedding dims, 640 FFN dims, 256-token context, learned positional embeddings, pre-LN, GELU, tied output embedding |
| Training | Forward + manual backward pass, AdamW, gradient clipping, warmup + cosine LR, multi-threaded gradient accumulation, checkpoint/resume, optional answer-only loss masking |
| Inference | Incremental KV-cache decoder, temperature / top-k / top-p sampling, repetition penalty, stop tokens |
| Server | Node.js standard-library HTTP server; persistent C subprocess over a hex line protocol |
| UI | Vanilla HTML/CSS/JS chat interface; every answer comes from `POST /api/chat` |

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

- 28,272 total examples (27,848 train / 424 validation)
- 927,637 training tokens, 13,915 validation tokens
- 19,715 arithmetic examples and 4,991 word problems, including multi-digit addition, subtraction, multiplication, division, sequences, parity, primes, and rounding
- Curated facts about countries, planets, animals, science, history, elements, geography, programming, and identity
- Procedural arithmetic, word problems, multi-turn conversations, and simple logic
- Chat format: `<|system|>…<|user|>…<|assistant|>…<|end|>`

Stage 1 pretrains the transformer on the full chat corpus (2,400 steps, batch 12, lr 0.0008, warmup 150). Stage 2 and stage 3 both use **answer-only loss** to focus the parameter budget on assistant replies (the arithmetic answers) rather than the prompt templates.

Stage 2 fine-tunes for 2,000 steps (lr 0.00002, warmup 100) from the best base checkpoint on the augmented token stream: the original corpus ⊕ exhaustive two-digit arithmetic pairs, with evaluation holdouts excluded. Stage 3 continues for a further 4,000 steps (lr 0.000005, warmup 100) from the best stage-2 checkpoint on the same augmented stream. Measured eval accuracy improved 6.4% → 27.9% → 35.9% across these stages.

Because the data is curated and synthetic, the model is strongest on the patterns it was trained on. It will not know arbitrary facts outside that distribution.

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

# 4. Summarize the checkpoint and evaluate it
python3 tools/write_model_info.py --log train3.log
python3 tools/evaluate.py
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
```

The evaluation set contains 1,347 prompts: 1,300 arithmetic questions plus country, science, geography, and history questions. See `eval_report.json` for the latest numbers from this checkpoint. The report is generated from the actual model output, including failures.

Latest measured result (final stage-3 checkpoint, greedy decoding, `max_new=32`):

- Exact accuracy: **484 / 1,347 = 35.9%**
- Contains accuracy: **487 / 1,347 = 36.1%**
- Mean latency: **10.1 ms/example** (local CPU inference, all 1,347 prompts)

The result of the final long answer-only fine-tune (4,000 steps, lr 5e-6, warmup 100, from the best stage-2 checkpoint, on the augmented arithmetic token stream). Measured exact accuracy progressed 6.4% → 27.9% → 35.9% across the three training stages. Factual answers are still imperfect, and arithmetic answers are still learned rather than computed. Treat the numbers as the real measured capability of this particular build, not an advertising figure.

---

## How the pieces fit together

```text
Browser (vanilla JS)
   │  POST /api/chat  { messages, temperature, maxTokens, topK, topP }
   ▼
Node.js server (server/server.js)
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
│   ├── train_bpe.py
│   ├── write_model_info.py
│   └── evaluate.py
├── server/server.js    Node standard-library HTTP + engine bridge
├── web/                index.html, style.css, app.js
├── datasets/           generated corpus, tokenizer, token files, eval set
├── checkpoints/        model weights, training state, model_info.json
├── scripts/            start.sh, train.sh
└── Makefile
```

---

## Limitations

- **Small and narrow.** 1.51M parameters and a synthetic corpus cannot cover open-ended world knowledge. Answers outside the training distribution will often be wrong or generic.
- **Arithmetic is learned, not calculated.** The model predicts digits; it does not invoke a calculator. Accuracy is measured in `eval_report.json`, not assumed.
- **Short context.** The window is 256 tokens. The server trims older turns to stay inside it.
- **CPU only.** The C implementation favors clarity and portability over BLAS-level speed. Generation is fast enough for a local chat demo but not for production serving.
- **No safety tuning.** The dataset is benign and small, but the model has no alignment or moderation layer.

---

## Why this exists

Most “build an AI from scratch” demos stop at a notebook that calls a library. SatyaAI is an end-to-end artifact: the data generator, tokenizer, gradients, optimizer, sampler, HTTP bridge, and interface are all here, and the UI displays the real model’s output — including when it is wrong.
