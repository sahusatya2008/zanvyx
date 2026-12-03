#!/usr/bin/env python3
"""Pack a text corpus into uint16 token files using an existing BPE vocab.

This lets us grow the corpus without changing token IDs, which would invalidate
the current checkpoint.  It reuses ``tools/train_bpe.py``'s encoder logic and
the merges stored in ``datasets/merges.json``.
"""
from __future__ import annotations

import argparse
import array
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from train_bpe import build_encoder, encode_text  # noqa: E402


def pack(text_path: Path, out_path: Path, encode_chunk) -> int:
    ids: list[int] = []
    for line in text_path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            ids.extend(encode_text(line, encode_chunk))
    arr = array.array("H", ids)
    if sys.byteorder != "little":
        arr.byteswap()
    out_path.write_bytes(arr.tobytes())
    return len(ids)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", default=str(ROOT / "datasets_v2"))
    parser.add_argument("--out", default=str(ROOT / "datasets_v2"))
    parser.add_argument("--merges", default=str(ROOT / "datasets" / "merges.json"))
    parser.add_argument("--vocab", default=str(ROOT / "datasets" / "vocab.bin"))
    args = parser.parse_args()

    src = Path(args.src)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    merges = [tuple(row) for row in json.loads(Path(args.merges).read_text(encoding="utf-8"))]
    encode_chunk, cache = build_encoder(merges)
    print(f"reusing {len(merges)} merges (vocab {260 + len(merges)})")

    train_tokens = pack(src / "train.txt", out / "train.bin", encode_chunk)
    val_tokens = pack(src / "val.txt", out / "val.bin", encode_chunk)
    (out / "vocab.bin").write_bytes(Path(args.vocab).read_bytes())

    # Sanity: every token id must fit in the model's vocabulary.
    vocab_size = 260 + len(merges)
    for name in ("train.bin", "val.bin"):
        data = array.array("H")
        data.frombytes((out / name).read_bytes())
        if sys.byteorder != "little":
            data.byteswap()
        top = max(data) if data else -1
        if top >= vocab_size:
            raise SystemExit(f"{name}: token id {top} exceeds vocab {vocab_size}")
        print(f"  {name}: {len(data):,} tokens, max id {top}")
    print(f"encoded chunks: {len(cache):,}")
    print(f"train tokens: {train_tokens:,}  val tokens: {val_tokens:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
