#!/usr/bin/env python3
"""Evaluate a trained SatyaAI checkpoint on datasets/eval.json.

The script talks to the real C inference engine over its line protocol, using
greedy decoding.  It reports exact and contains accuracy overall and by
category, plus latency.  No network access and no third-party packages.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "engine" / "satya"
MODEL_CANDIDATES = [ROOT / "checkpoints" / "satya_best.bin", ROOT / "checkpoints" / "satya.bin"]
VOCAB = ROOT / "datasets" / "vocab.bin"
EVAL = ROOT / "datasets" / "eval.json"
SYSTEM_PROMPT = "You are SatyaAI, a helpful AI assistant."


def normalize(text: str) -> str:
    text = text.lower().replace("\u2019", "'").replace("\u2014", " ")
    text = re.sub(r"[^a-z0-9.'+\- ]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def numbers(text: str) -> list[int]:
    out = []
    for raw in re.findall(r"-?\d[\d,]*", text):
        try:
            out.append(int(raw.replace(",", "")))
        except ValueError:
            pass
    return out


def is_arithmetic(item: dict) -> bool:
    return item.get("category") == "arithmetic" or bool(
        re.fullmatch(r"-?\d+(?:\.\d+)?", str(item.get("expected", "")).strip())
    )


def score(item: dict, response: str) -> tuple[bool, bool]:
    expected = str(item.get("expected", "")).strip()
    if is_arithmetic(item):
        try:
            want = int(float(expected.replace(",", "")))
        except ValueError:
            want = None
        if want is not None:
            got = numbers(response)
            exact = bool(got) and got[-1] == want
            contains = want in got
            return exact, contains
    exp = normalize(expected)
    got = normalize(response)
    exact = got == exp
    contains = bool(exp) and exp in got
    return exact, contains


def build_prompt(prompt: str) -> str:
    return f"<|system|>{SYSTEM_PROMPT}<|user|>{prompt}<|assistant|>"


class Engine:
    def __init__(self, model: Path):
        self.proc = subprocess.Popen(
            [str(ENGINE), "serve", "--model", str(model), "--vocab", str(VOCAB)],
            cwd=str(ROOT),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        assert self.proc.stdout is not None
        ready = self.proc.stdout.readline().strip()
        if not ready.startswith("READY "):
            err = ""
            if self.proc.stderr is not None:
                try:
                    err = self.proc.stderr.read(2000)
                except Exception:
                    pass
            raise RuntimeError(f"engine failed to start: {ready!r} {err}")
        parts = ready.split()
        self.params = int(parts[1])
        self.vocab = int(parts[2])
        self.context = int(parts[3])

    def generate(self, prompt: str, max_new: int, seed: int) -> tuple[str, int, float]:
        assert self.proc.stdin is not None and self.proc.stdout is not None
        hex_prompt = prompt.encode("utf-8").hex()
        started = time.perf_counter()
        self.proc.stdin.write(f"GEN {hex_prompt} {max_new} 0.010 1 1.000 {seed}\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            raise RuntimeError("engine closed its output")
        line = line.strip()
        if line.startswith("ERR "):
            raise RuntimeError(f"engine error: {line[4:]}")
        if line != "R" and not line.startswith("R "):
            raise RuntimeError(f"unexpected engine line: {line[:120]!r}")
        payload = line[2:].strip() if line.startswith("R ") else ""
        text = bytes.fromhex(payload).decode("utf-8", "replace") if payload else ""
        done = self.proc.stdout.readline().strip()
        if not done.startswith("DONE "):
            raise RuntimeError(f"missing DONE line: {done[:120]!r}")
        elapsed = time.perf_counter() - started
        return text, int(done.split()[1]), elapsed

    def close(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.write("QUIT\n")
                self.proc.stdin.flush()
        except Exception:
            pass
        try:
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.kill()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0, help="evaluate only N examples (0 = all)")
    parser.add_argument("--max-new", type=int, default=32)
    parser.add_argument("--seed", type=int, default=12345)
    parser.add_argument("--out", default=str(ROOT / "eval_report.json"))
    parser.add_argument(
        "--model",
        default="",
        help="checkpoint to evaluate (default: checkpoints/satya_best.bin)",
    )
    args = parser.parse_args()

    if args.model:
        model = Path(args.model)
        if not model.is_absolute():
            model = (ROOT / model).resolve()
    else:
        model = next((p for p in MODEL_CANDIDATES if p.exists()), None)
    if model is None or not model.exists():
        print("no checkpoint found; train the model first", file=sys.stderr)
        return 1
    items = json.loads(EVAL.read_text())
    if args.limit > 0:
        # Keep the category balance while limiting the arithmetic majority.
        non_arith = [x for x in items if not is_arithmetic(x)]
        arith = [x for x in items if is_arithmetic(x)]
        keep_arith = max(1, args.limit - min(len(non_arith), args.limit))
        items = non_arith[: args.limit] + arith[:keep_arith]
        items = items[: args.limit]

    engine = Engine(model)
    try:
        label = model.relative_to(ROOT)
    except ValueError:
        label = model
    print(f"model: {label}  params: {engine.params:,}  ctx: {engine.context}")
    print(f"examples: {len(items)}  greedy decoding, max_new={args.max_new}")

    by_cat = defaultdict(lambda: {"total": 0, "exact": 0, "contains": 0, "latency_ms": 0.0})
    samples = []
    started = time.perf_counter()
    try:
        for index, item in enumerate(items):
            prompt = build_prompt(item["prompt"])
            response, generated, elapsed = engine.generate(prompt, args.max_new, args.seed + index)
            exact, contains = score(item, response)
            cat = item.get("category", "unknown")
            row = by_cat[cat]
            row["total"] += 1
            row["exact"] += int(exact)
            row["contains"] += int(contains)
            row["latency_ms"] += elapsed * 1000.0
            if len(samples) < 25:
                samples.append(
                    {
                        "prompt": item["prompt"],
                        "expected": item["expected"],
                        "response": response.strip(),
                        "exact": exact,
                        "contains": contains,
                        "generated_tokens": generated,
                        "latency_ms": round(elapsed * 1000.0, 1),
                    }
                )
            if (index + 1) % 100 == 0:
                print(f"  {index + 1}/{len(items)} ...", flush=True)
    finally:
        engine.close()

    total = sum(row["total"] for row in by_cat.values())
    exact = sum(row["exact"] for row in by_cat.values())
    contains = sum(row["contains"] for row in by_cat.values())
    wall = time.perf_counter() - started
    categories = {}
    for cat, row in sorted(by_cat.items()):
        categories[cat] = {
            "total": row["total"],
            "exact": row["exact"],
            "contains": row["contains"],
            "exact_accuracy": round(row["exact"] / row["total"], 4) if row["total"] else 0.0,
            "contains_accuracy": round(row["contains"] / row["total"], 4) if row["total"] else 0.0,
            "mean_latency_ms": round(row["latency_ms"] / row["total"], 1) if row["total"] else 0.0,
        }
    report = {
        "model": str(model.relative_to(ROOT)),
        "params": engine.params,
        "context": engine.context,
        "examples": total,
        "max_new_tokens": args.max_new,
        "decoding": "greedy (temperature 0.01)",
        "exact_correct": exact,
        "contains_correct": contains,
        "exact_accuracy": round(exact / total, 4) if total else 0.0,
        "contains_accuracy": round(contains / total, 4) if total else 0.0,
        "wall_seconds": round(wall, 2),
        "mean_latency_ms": round(sum(r["latency_ms"] for r in by_cat.values()) / total, 1) if total else 0.0,
        "categories": categories,
        "samples": samples,
    }
    out = Path(args.out)
    out.write_text(json.dumps(report, indent=2) + "\n")
    print()
    print(f"exact accuracy:    {exact}/{total} = {report['exact_accuracy'] * 100:.1f}%")
    print(f"contains accuracy: {contains}/{total} = {report['contains_accuracy'] * 100:.1f}%")
    print(f"mean latency:      {report['mean_latency_ms']:.1f} ms/example")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
