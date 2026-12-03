#!/usr/bin/env bash
# Start the SatyaAI web app.  Builds the C engine on first run.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -x engine/satya ]; then
  echo "Building the C engine..."
  make
fi

if [ ! -f checkpoints/satya_best.bin ] && [ ! -f checkpoints/satya.bin ]; then
  echo "No trained checkpoint found in checkpoints/."
  echo "Run scripts/train.sh first, or copy a SatyaAI checkpoint there."
  exit 1
fi

exec node server/server.js "$@"
