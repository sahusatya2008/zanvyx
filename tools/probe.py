#!/usr/bin/env python3
"""Quick qualitative probe of a SatyaAI checkpoint.

Unlike tools/evaluate.py (which scores the held-out eval set), this script asks
a small fixed set of representative questions and prints the raw model output.
It is useful for checking a new checkpoint by hand before running the full
evaluation.  Every answer comes from the real C engine.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "engine" / "satya"
VOCAB = ROOT / "datasets" / "vocab.bin"
SYSTEM = "You are SatyaAI, a helpful AI assistant."

PROBES = [
    ("What is the capital of Japan?", "Tokyo"),
    ("What is the capital of France?", "Paris"),
    ("Who are you?", "SatyaAI"),
    ("What is 47 + 86?", "133"),
    ("What is 12 + 13?", "25"),
    ("What is 91 - 37?", "54"),
    ("What is 7 * 8?", "56"),
    ("What is the largest planet?", "Jupiter"),
    ("What is the boiling point of water?", "100"),
    ("Why is the sky blue?", "blue"),
    ("Tell me about Saturn.", "Saturn"),
    ("What does a honey bee eat?", "nectar"),
]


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
            raise RuntimeError(f"engine failed to start: {ready!r}")

    def generate(self, prompt: str, max_new: int, temp: float, seed: int):
        assert self.proc.stdin is not None and self.proc.stdout is not None
        started = time.perf_counter()
        self.proc.stdin.write(f"GEN {prompt.encode().hex()} {max_new} {temp} 1 1.0 {seed}\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline().strip()
        if line.startswith("ERR "):
            raise RuntimeError(line[4:])
        payload = line[2:].strip() if line.startswith("R ") else ""
        text = bytes.fromhex(payload).decode("utf-8", "replace") if payload else ""
        done = self.proc.stdout.readline().strip()
        elapsed = time.perf_counter() - started
        return text.strip(), int(done.split()[1]), elapsed

    def close(self):
        try:
            if self.proc.stdin:
                self.proc.stdin.write("QUIT\n")
                self.proc.stdin.flush()
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.kill()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default=str(ROOT / "checkpoints" / "satya_best.bin"))
    parser.add_argument("--max-new", type=int, default=40)
    parser.add_argument("--temp", type=float, default=0.01)
    parser.add_argument("--seed", type=int, default=777)
    args = parser.parse_args()

    model = Path(args.model)
    if not model.is_absolute():
        model = ROOT / model
    if not model.exists():
        print(f"checkpoint not found: {model}", file=sys.stderr)
        return 1

    engine = Engine(model)
    passed = 0
    print(f"model: {model.relative_to(ROOT) if model.is_relative_to(ROOT) else model}")
    try:
        for index, (question, expected) in enumerate(PROBES):
            prompt = f"<|system|>{SYSTEM}<|user|>{question}<|assistant|>"
            answer, generated, elapsed = engine.generate(
                prompt, args.max_new, args.temp, args.seed + index
            )
            ok = expected.lower() in answer.lower()
            passed += int(ok)
            print(f"\nQ: {question}")
            print(f"A: {answer}")
            print(f"   expected~{expected!r}  {'PASS' if ok else 'MISS'}  "
                  f"({generated} tok, {elapsed * 1000:.0f} ms)")
    finally:
        engine.close()
    print(f"\ncontains-match: {passed}/{len(PROBES)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
