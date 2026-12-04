#!/usr/bin/env python3
"""Compare checkpoints on factual questions held out from training.

The expanded corpus writes a fraction of the curated knowledge pairs to
``val.txt`` instead of the training stream.  This script recovers those pairs,
then asks each checkpoint to answer them with greedy decoding from the real C
engine.  It is deliberately local: no network, no third-party packages.

Usage:
    python3 tools/heldout_eval.py --model checkpoints/satya_ft3_best.bin
    python3 tools/heldout_eval.py \
        --model checkpoints_v3/satya_best.bin checkpoints/satya_ft3_best.bin

The score is the same style used elsewhere in the project: an answer counts as
"contains" when the normalised expected text appears in the normalised reply.
"""
from __future__ import annotations

import argparse
import json
import random
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from evaluate import Engine  # noqa: E402

CONV_RE = re.compile(
    r"<\|system\|>.*?<\|user\|>(.*?)<\|assistant\|>(.*?)<\|end\|>", re.S
)


def normalize(text: str) -> str:
    text = str(text).lower().replace("\u2019", "'").replace("\u2014", " ")
    text = re.sub(r"[^a-z0-9.'+\- ]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def score(expected: str, response: str) -> tuple[bool, bool]:
    exp = normalize(expected)
    got = normalize(response)
    exact = got == exp
    contains = bool(exp) and exp in got
    return exact, contains


def load_heldout(data_dir: Path, limit: int) -> list[dict]:
    knowledge = json.loads((data_dir / "knowledge.json").read_text(encoding="utf-8"))
    known = {(normalize(e["q"]), normalize(e["a"])) for e in knowledge}
    train_text = (data_dir / "train.txt").read_text(encoding="utf-8")
    train_lines = set(train_text.splitlines())
    val_text = (data_dir / "val.txt").read_text(encoding="utf-8")

    items = []
    seen = set()
    for line in val_text.splitlines():
        if not line.strip() or line in train_lines:
            continue
        m = CONV_RE.fullmatch(line.strip())
        if not m:
            continue
        q, a = m.group(1).strip(), m.group(2).strip()
        key = (normalize(q), normalize(a))
        if key not in known or key in seen:
            continue
        seen.add(key)
        items.append({"q": q, "a": a})

    random.Random(20261204).shuffle(items)
    if limit > 0:
        items = items[:limit]
    return items


def run_model(model: Path, items: list[dict], max_new: int, seed: int) -> dict:
    engine = Engine(model)
    exact = contains = 0
    misses = []
    try:
        print(f"\nmodel: {model}  params: {engine.params:,}")
        for i, item in enumerate(items):
            prompt = (
                "<|system|>You are SatyaAI, a helpful AI assistant."
                f"<|user|>{item['q']}<|assistant|>"
            )
            response, _generated, _elapsed = engine.generate(prompt, max_new, seed + i)
            e, c = score(item["a"], response)
            exact += int(e)
            contains += int(c)
            if not c and len(misses) < 12:
                misses.append((item["q"], item["a"], response.strip()))
    finally:
        engine.close()
    total = len(items)
    return {
        "model": str(model),
        "total": total,
        "exact": exact,
        "contains": contains,
        "exact_accuracy": round(exact / total, 4) if total else 0.0,
        "contains_accuracy": round(contains / total, 4) if total else 0.0,
        "misses": misses,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default=str(ROOT / "datasets"))
    parser.add_argument("--limit", type=int, default=200)
    parser.add_argument("--max-new", type=int, default=48)
    parser.add_argument("--seed", type=int, default=4242)
    parser.add_argument("--out", default=str(ROOT / "heldout_report.json"))
    parser.add_argument("models", nargs="+", help="checkpoint path(s) to compare")
    args = parser.parse_args()

    items = load_heldout(Path(args.data), args.limit)
    if not items:
        print("no held-out factual pairs found", file=sys.stderr)
        return 1
    print(f"held-out factual questions: {len(items)}")

    reports = []
    for raw in args.models:
        model = Path(raw)
        if not model.is_absolute():
            model = (ROOT / model).resolve()
        if not model.exists():
            print(f"missing checkpoint: {model}", file=sys.stderr)
            return 1
        reports.append(run_model(model, items, args.max_new, args.seed))

    for report in reports:
        print(
            f"\n{Path(report['model']).name}: exact {report['exact']}/{report['total']} "
            f"({report['exact_accuracy'] * 100:.1f}%), contains "
            f"{report['contains']}/{report['total']} ({report['contains_accuracy'] * 100:.1f}%)"
        )
        for q, expected, got in report["misses"]:
            print(f"  MISS {q}\n       want: {expected[:90]}\n       got:  {got[:90]}")

    Path(args.out).write_text(json.dumps(reports, indent=2) + "\n", encoding="utf-8")
    print(f"\nwrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
