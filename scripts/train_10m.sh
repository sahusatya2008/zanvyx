#!/usr/bin/env bash
# Train the 10M-parameter SatyaAI math transformer from scratch.
#
# Architecture: 12 layers, 8 heads, embd 256, ctx 256, ffn 1024, vocab 1460
# -> 9,916,928 parameters.  Corpus: datasets_math tone-augmented to
# datasets_math10 (tools/augment_tones.py + tools/pack_corpus.py).
#
# Training uses tools/train_torch_10m.py (PyTorch CPU BLAS; the architecture
# and exported checkpoint format are identical to the C engine's, verified by
# loading exports with ./engine/satya generate).  The C engine trainer can
# also train this shape via --model 12,8,256,256,1024 but is much slower.
# Answer-only loss; the best checkpoint by validation loss is exported to
# checkpoints_10m/satya_best.bin in engine format every time it improves.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f datasets_math10/train.bin ]; then
  echo "== building tone-augmented dataset =="
  python3 tools/augment_tones.py
  python3 tools/pack_corpus.py --src datasets_math10 --out datasets_math10
fi

mkdir -p checkpoints_10m
echo "== training 9.92M model (1500 steps, answer-only loss, PyTorch CPU) =="
python3 tools/train_torch_10m.py \
  --device cpu \
  --data datasets_math10 \
  --out checkpoints_10m \
  --steps 1500 \
  --batch 32 \
  --lr 0.0012 \
  --warmup 150 \
  --eval-every 100 \
  "$@" 2>&1 | tee train_10m_torch.log

echo "== done: checkpoints_10m/satya_best.bin =="
echo "Evaluate with: node tools/test_math.js --models checkpoints/satya_math_best.bin checkpoints_10m/satya_best.bin"
