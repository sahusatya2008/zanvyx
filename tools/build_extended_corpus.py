#!/usr/bin/env python3
"""Build an expanded, fact-balanced training corpus.

The original corpus is arithmetic-heavy (which is why the neural model learned
arithmetic but not facts).  This script keeps the original data and adds a
large block of factual chat examples generated from the curated knowledge
index, then writes a fresh train/val split to ``datasets_v2``.

The tokenizer is *not* retrained; ``tools/pack_corpus.py`` packs these text
files with the existing BPE merges so the current checkpoint stays compatible.
"""
from __future__ import annotations

import argparse
import json
import os
import random
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "datasets"
OUT = ROOT / "datasets_v2"
RNG = random.Random(20261203)
SYSTEM_PROMPT = "You are SatyaAI, a helpful AI assistant."


def clean(text: str) -> str:
    text = str(text).replace("\n", " ").replace("\r", " ").replace("\t", " ")
    return re.sub(r" +", " ", text).strip()


def conv(user: str, assistant: str) -> str:
    return (
        f"<|system|>{SYSTEM_PROMPT}<|user|>{clean(user)}"
        f"<|assistant|>{clean(assistant)}<|end|>"
    )


def load_lines(path: Path) -> list[str]:
    if not path.exists():
        return []
    return [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def main() -> int:
    global DATA, OUT
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DATA), help="directory with train/val/knowledge")
    parser.add_argument("--out", default=str(OUT), help="output directory for train/val text")
    args = parser.parse_args()
    DATA = Path(args.data)
    OUT = Path(args.out)

    OUT.mkdir(parents=True, exist_ok=True)
    train = load_lines(DATA / "train.txt")
    val = load_lines(DATA / "val.txt")

    knowledge = json.loads((DATA / "knowledge.json").read_text(encoding="utf-8"))
    existing = set(train) | set(val)

    extra: list[str] = []
    seen = set()
    for entry in knowledge:
        q, a = entry.get("q", ""), entry.get("a", "")
        if not q or not a:
            continue
        line = conv(q, a)
        if line in existing or line in seen:
            continue
        seen.add(line)
        extra.append(line)

    RNG.shuffle(extra)
    # Hold out a slice of the new factual examples for validation so the
    # validation loss also reflects the rebalanced distribution.
    val_extra = max(300, int(len(extra) * 0.04))
    new_val = extra[:val_extra]
    new_train = extra[val_extra:]

    train.extend(new_train)
    val.extend(new_val)
    RNG.shuffle(train)
    RNG.shuffle(val)

    (OUT / "train.txt").write_text("\n".join(train) + "\n", encoding="utf-8")
    (OUT / "val.txt").write_text("\n".join(val) + "\n", encoding="utf-8")

    meta = {
        "system_prompt": SYSTEM_PROMPT,
        "examples_train": len(train),
        "examples_val": len(val),
        "added_factual_train": len(new_train),
        "added_factual_val": len(new_val),
        "knowledge_pairs": len(knowledge),
        "source": "datasets/train.txt + datasets/val.txt + datasets/knowledge.json",
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
