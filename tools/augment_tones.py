#!/usr/bin/env python3
"""Tone-augment the math corpus for the 10M-parameter training run.

Reads datasets_math/train.txt (one chat example per line), keeps every
original example, and adds a toned copy of ~55% of them: casual, urgent,
polite and slang prefixes/suffixes, occasional upper-case prompts.  The
assistant answers are unchanged, so the model learns that the same math
request means the same thing in many tones.  val.txt is copied unchanged.
Pack the result with tools/pack_corpus.py.
"""
from __future__ import annotations

import json
import random
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "datasets_math"
DST = ROOT / "datasets_math10"
SEED = 20261205

PREFIXES = [
    "please ",
    "Please solve: ",
    "hey, can you solve this? ",
    "hi! pls help: ",
    "URGENT: ",
    "quick one: ",
    "yo, ",
    "bro pls ",
    "can u pls ",
    "Could you please work out ",
    "help me with this: ",
    "",
    "",
]
SUFFIXES = [" pls", " please", " thanks!", " (show steps)", " please show your steps", "", "", ""]


def toned(prompt: str, rng: random.Random) -> str:
    p = prompt.strip()
    if rng.random() < 0.06:
        return p.upper()
    prefix = rng.choice(PREFIXES)
    suffix = rng.choice(SUFFIXES)
    core = p
    if suffix and core.endswith("?"):
        core = core[:-1].rstrip()
    out = f"{prefix}{core}{suffix}"
    if rng.random() < 0.3 and not out.endswith(("?", "!", ".")):
        out += "?"
    return out


def main() -> None:
    rng = random.Random(SEED)
    lines = [ln.rstrip("\n") for ln in (SRC / "train.txt").read_text(encoding="utf-8").splitlines() if ln.strip()]
    out_lines: list[str] = []
    added = 0
    pat = re.compile(r"^(<\|system\|>.*?<\|user\|>)(.*?)(<\|assistant\|>.*)$")
    for line in lines:
        out_lines.append(line)
        m = pat.match(line)
        if not m:
            continue
        if rng.random() < 0.55:
            new_prompt = toned(m.group(2), rng)
            if new_prompt != m.group(2):
                out_lines.append(f"{m.group(1)}{new_prompt}{m.group(3)}")
                added += 1
    rng.shuffle(out_lines)
    DST.mkdir(parents=True, exist_ok=True)
    (DST / "train.txt").write_text("\n".join(out_lines) + "\n", encoding="utf-8")
    shutil.copy2(SRC / "val.txt", DST / "val.txt")
    meta = json.loads((SRC / "meta.json").read_text(encoding="utf-8"))
    meta["train_examples_raw"] = len(lines)
    meta["train_examples"] = len(out_lines)
    meta["tone_augmented_added"] = added
    meta["source_dataset"] = "datasets_math + tone augmentation (tools/augment_tones.py)"
    (DST / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"original train examples: {len(lines):,}")
    print(f"tone-augmented copies:   {added:,}")
    print(f"total train examples:    {len(out_lines):,}")
    print(f"written to {DST} (pack with tools/pack_corpus.py)")


if __name__ == "__main__":
    main()
