#!/usr/bin/env bash
# Reproduce the SatyaAI dataset, tokenizer, and full training run.
#
# Stage 1 pretrains the transformer on the full chat corpus.
# Stages 2-3 fine-tune with answer-only loss so gradient capacity is spent
# on assistant replies rather than the prompt templates.
# Stage 4 is an optional experiment (RUN_STAGE4=1) on a rebalanced factual
# corpus.  It was measured against stage 3 and did not improve factual
# accuracy, so it is off by default and never replaces the deployed
# checkpoint.
set -euo pipefail
cd "$(dirname "$0")/.."

BASE_STEPS="${BASE_STEPS:-2400}"
FINETUNE_STEPS="${FINETUNE_STEPS:-2000}"
BATCH="${BATCH:-12}"
THREADS="${THREADS:-6}"
BASE_LR="${BASE_LR:-0.0008}"
FINETUNE_LR="${FINETUNE_LR:-0.00002}"
STAGE3_STEPS="${STAGE3_STEPS:-4000}"
STAGE3_LR="${STAGE3_LR:-0.000005}"
EXTENDED_STEPS="${EXTENDED_STEPS:-2000}"
EXTENDED_LR="${EXTENDED_LR:-0.000004}"
RUN_STAGE4="${RUN_STAGE4:-0}"

command -v python3 >/dev/null || { echo "python3 is required"; exit 1; }
command -v cc >/dev/null || { echo "a C compiler is required"; exit 1; }

echo "== building engine =="
make

if [ ! -f datasets/train.txt ] || [ ! -f datasets/eval.json ]; then
  echo "== generating dataset =="
  python3 tools/build_dataset.py
fi

if [ ! -f datasets/vocab.bin ] || [ ! -f datasets/train.bin ]; then
  echo "== training byte-level BPE =="
  python3 tools/train_bpe.py
fi

mkdir -p checkpoints

echo "== stage 1: pretraining (${BASE_STEPS} steps, batch ${BATCH}, ${THREADS} threads) =="
./engine/satya train \
  --data datasets \
  --out checkpoints \
  --steps "${BASE_STEPS}" \
  --batch "${BATCH}" \
  --threads "${THREADS}" \
  --model 4,4,160,256,640 \
  --lr "${BASE_LR}" \
  --warmup 150 \
  --val-every 100 \
  --save-every 200 > train_base.log

cp -p checkpoints/satya_best.bin checkpoints/satya_base_best.bin
cp -p checkpoints/satya_state.bin checkpoints/satya_base_state.bin

echo "== stage 2: answer-only fine-tune (${FINETUNE_STEPS} steps) =="
./engine/satya train \
  --data datasets_ft \
  --out checkpoints \
  --init-model checkpoints/satya_base_best.bin \
  --steps "${FINETUNE_STEPS}" \
  --batch "${BATCH}" \
  --threads "${THREADS}" \
  --lr "${FINETUNE_LR}" \
  --warmup 100 \
  --answer-loss \
  --val-every 100 \
  --save-every 200 > train2.log

cp -p checkpoints/satya_best.bin checkpoints/satya_ft2_best.bin

echo "== stage 3: long answer-only fine-tune (${STAGE3_STEPS} steps) =="
./engine/satya train \
  --data datasets_ft --out checkpoints \
  --init-model checkpoints/satya_ft2_best.bin \
  --steps "${STAGE3_STEPS}" \
  --batch "${BATCH}" \
  --threads "${THREADS}" \
  --lr "${STAGE3_LR}" \
  --warmup 100 \
  --answer-loss \
  --val-every 100 \
  --save-every 200 > train3.log

if [ "${RUN_STAGE4}" = "1" ]; then
  echo "== stage 4 experiment: rebalanced factual corpus (${EXTENDED_STEPS} steps) =="
  python3 tools/build_knowledge.py
  python3 tools/build_extended_corpus.py
  python3 tools/pack_corpus.py
  cp -p checkpoints/satya_best.bin checkpoints/satya_ft3_best.bin
  ./engine/satya train \
    --data datasets_v2 --out checkpoints_v2 \
    --init-model checkpoints/satya_ft3_best.bin \
    --steps "${EXTENDED_STEPS}" \
    --batch "${BATCH}" \
    --threads "${THREADS}" \
    --lr "${EXTENDED_LR}" \
    --warmup 100 \
    --answer-loss \
    --val-every 100 \
    --save-every 100 > train4.log
  echo "stage 4 output is experimental: checkpoints_v2/ (the deployed checkpoint is unchanged)"
else
  echo "== stage 4 skipped (experimental; run with RUN_STAGE4=1 to reproduce) =="
fi
echo "== summarizing checkpoint =="
python3 tools/write_model_info.py --log train3.log
echo
echo "Done. Evaluate with: python3 tools/evaluate.py"
echo "Start the app with: ./scripts/start.sh"
