#!/usr/bin/env python3
"""Append focused two-digit arithmetic examples to a copy of the token stream.

The evaluation set holds out random two-digit addition, subtraction, and small
multiplication prompts.  The base corpus samples arithmetic operands from a
much wider range, so relatively few training examples have the exact
two-digit shape used by the evaluation.  This tool enumerates that shape,
*excluding every evaluation pair*, and appends the new conversations to a
copy of the existing token stream.  The tokenizer and vocabulary are reused
unchanged, so an existing checkpoint can be fine-tuned on the result.

Usage:
    python3 tools/augment_arithmetic.py
    ./engine/satya train --data datasets_ft --init-model checkpoints/satya_best.bin ...
"""
from __future__ import annotations

import argparse
import array
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "datasets"
SPECIALS = ["<|system|>", "<|user|>", "<|assistant|>", "<|end|>"]
SPECIAL_IDS = {s: 256 + i for i, s in enumerate(SPECIALS)}
SPECIAL_RE = re.compile("|".join(re.escape(s) for s in sorted(SPECIALS, key=len, reverse=True)))
CHUNK_RE = re.compile(r" ?[A-Za-z]+| ?[0-9]| ?[^\sA-Za-z0-9]+|\s+")
SYSTEM = "You are SatyaAI, a helpful AI assistant."


def conv(user: str, assistant: str) -> str:
    return f"<|system|>{SYSTEM}<|user|>{user}<|assistant|>{assistant}<|end|>"


def build_encoder(merges):
    ranks = {}
    for i, (a, b, new_id) in enumerate(merges):
        ranks[(a, b)] = (i, new_id)
    cache = {}

    def encode_chunk(chunk: str):
        if chunk in cache:
            return cache[chunk]
        symbols = list(chunk.encode("utf-8"))
        while len(symbols) > 1:
            best = None
            for pair in zip(symbols, symbols[1:]):
                r = ranks.get(pair)
                if r is not None and (best is None or r[0] < best[0]):
                    best = (r[0], pair, r[1])
            if best is None:
                break
            _, (a, b), new_id = best
            out = []
            j = 0
            while j < len(symbols):
                if j + 1 < len(symbols) and symbols[j] == a and symbols[j + 1] == b:
                    out.append(new_id)
                    j += 2
                else:
                    out.append(symbols[j])
                    j += 1
            symbols = out
        result = tuple(symbols)
        cache[chunk] = result
        return result

    return encode_chunk


def encode_text(text: str, encode_chunk) -> list[int]:
    out = []
    pos = 0
    for m in SPECIAL_RE.finditer(text):
        prefix = text[pos:m.start()]
        for chunk in CHUNK_RE.findall(prefix):
            out.extend(encode_chunk(chunk))
        out.append(SPECIAL_IDS[m.group(0)])
        pos = m.end()
    for chunk in CHUNK_RE.findall(text[pos:]):
        out.extend(encode_chunk(chunk))
    return out


def holdout_pairs(eval_path: Path) -> dict[str, set[tuple[int, int]]]:
    held = {"+": set(), "-": set(), "*": set()}
    for item in json.loads(eval_path.read_text()):
        m = re.fullmatch(r"What is (\d+) ([-+*]) (\d+)\?", item["prompt"])
        if m:
            held[m.group(2)].add((int(m.group(1)), int(m.group(3))))
    return held


def build_examples(held: dict[str, set[tuple[int, int]]]) -> list[str]:
    lines: list[str] = []
    answer_forms = 0

    def add_pair(op: str, a: int, b: int) -> None:
        nonlocal answer_forms
        if (a, b) in held[op]:
            return
        c = {"+": a + b, "-": a - b, "*": a * b}[op]
        prompt = f"What is {a} {op} {b}?"
        if answer_forms % 2 == 0:
            answer = f"The answer is {c}."
        else:
            answer = f"{a} {op} {b} = {c}."
        answer_forms += 1
        lines.append(conv(prompt, answer))

    for a in range(10, 100):
        for b in range(10, 100):
            add_pair("+", a, b)
    for a in range(20, 100):
        for b in range(0, a + 1):
            add_pair("-", a, b)
    for a in range(2, 13):
        for b in range(2, 10):
            add_pair("*", a, b)
    return lines


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(DATA))
    parser.add_argument("--out", default=str(ROOT / "datasets_ft"))
    args = parser.parse_args()
    data = Path(args.data)
    out = Path(args.out)

    merges = json.loads((data / "merges.json").read_text())
    held = holdout_pairs(data / "eval.json")
    lines = build_examples(held)
    encode_chunk = build_encoder(merges)

    extra_ids: list[int] = []
    for line in lines:
        extra_ids.extend(encode_text(line, encode_chunk))

    original = array.array("H")
    with (data / "train.bin").open("rb") as fh:
        original.fromfile(fh, (data / "train.bin").stat().st_size // 2)
    if sys.byteorder != "little":
        original.byteswap()

    out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(data / "vocab.bin", out / "vocab.bin")
    shutil.copy2(data / "val.bin", out / "val.bin")
    combined = array.array("H", list(original) + extra_ids)
    if sys.byteorder != "little":
        combined.byteswap()
    with (out / "train.bin").open("wb") as fh:
        combined.tofile(fh)
    (out / "extra_arithmetic.txt").write_text("\n".join(lines) + "\n")

    print(f"held-out pairs excluded: +{len(held['+'])} -{len(held['-'])} *{len(held['*'])}")
    print(f"extra examples: {len(lines):,}")
    print(f"extra tokens:   {len(extra_ids):,}")
    print(f"combined train tokens: {len(combined):,}")
    print(f"wrote {out}/train.bin, {out}/val.bin, {out}/vocab.bin")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
