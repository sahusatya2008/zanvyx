#!/usr/bin/env python3
"""System-level evaluation of the running SatyaAI server.

This measures what a user actually sees: the ``POST /api/chat`` response,
including the local grounding layer (knowledge retrieval + arithmetic parser).
It reuses the same scoring rules as ``tools/evaluate.py`` so model-only and
system-level numbers are directly comparable.

No third-party packages and no external network access.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

from evaluate import EVAL, ROOT, is_arithmetic, score


def ask(base_url: str, prompt: str, model_fallback: bool) -> dict:
    payload = json.dumps(
        {
            "messages": [{"role": "user", "content": prompt}],
            "modelFallback": model_fallback,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        base_url.rstrip("/") + "/api/chat",
        data=payload,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.load(response)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:3100")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--model-fallback", action="store_true")
    parser.add_argument("--out", default=str(ROOT / "eval_system_report.json"))
    args = parser.parse_args()

    items = json.loads(EVAL.read_text())
    if args.limit > 0:
        non_arith = [x for x in items if not is_arithmetic(x)]
        arith = [x for x in items if is_arithmetic(x)]
        keep_arith = max(1, args.limit - min(len(non_arith), args.limit))
        items = (non_arith[: args.limit] + arith[:keep_arith])[: args.limit]

    by_cat = defaultdict(
        lambda: {"total": 0, "exact": 0, "contains": 0, "latency_ms": 0.0, "sources": defaultdict(int)}
    )
    samples = []
    failures = []
    started = time.perf_counter()

    for index, item in enumerate(items):
        t0 = time.perf_counter()
        try:
            data = ask(args.url, item["prompt"], args.model_fallback)
        except urllib.error.URLError as exc:
            print(f"server not reachable at {args.url}: {exc}", flush=True)
            return 1
        elapsed = (time.perf_counter() - t0) * 1000.0
        response = data.get("text", "")
        source = data.get("source", "model")
        exact, contains = score(item, response)
        cat = item.get("category", "unknown")
        row = by_cat[cat]
        row["total"] += 1
        row["exact"] += int(exact)
        row["contains"] += int(contains)
        row["latency_ms"] += elapsed
        row["sources"][source] += 1
        if len(samples) < 25:
            samples.append(
                {
                    "prompt": item["prompt"],
                    "expected": item["expected"],
                    "response": response.strip(),
                    "source": source,
                    "exact": exact,
                    "contains": contains,
                    "latency_ms": round(elapsed, 1),
                }
            )
        if not contains and len(failures) < 40:
            failures.append(
                {
                    "prompt": item["prompt"],
                    "expected": item["expected"],
                    "response": response.strip(),
                    "source": source,
                }
            )
        if (index + 1) % 200 == 0:
            print(f"  {index + 1}/{len(items)} ...", flush=True)

    total = sum(row["total"] for row in by_cat.values())
    exact = sum(row["exact"] for row in by_cat.values())
    contains = sum(row["contains"] for row in by_cat.values())
    wall = time.perf_counter() - started
    categories = {}
    all_sources = defaultdict(int)
    for cat, row in sorted(by_cat.items()):
        for source, count in row["sources"].items():
            all_sources[source] += count
        categories[cat] = {
            "total": row["total"],
            "exact": row["exact"],
            "contains": row["contains"],
            "exact_accuracy": round(row["exact"] / row["total"], 4) if row["total"] else 0.0,
            "contains_accuracy": round(row["contains"] / row["total"], 4) if row["total"] else 0.0,
            "mean_latency_ms": round(row["latency_ms"] / row["total"], 1) if row["total"] else 0.0,
            "sources": dict(row["sources"]),
        }
    report = {
        "mode": "system (grounding + arithmetic + optional neural fallback)",
        "url": args.url,
        "model_fallback": args.model_fallback,
        "examples": total,
        "exact_correct": exact,
        "contains_correct": contains,
        "exact_accuracy": round(exact / total, 4) if total else 0.0,
        "contains_accuracy": round(contains / total, 4) if total else 0.0,
        "wall_seconds": round(wall, 2),
        "mean_latency_ms": round(sum(r["latency_ms"] for r in by_cat.values()) / total, 1) if total else 0.0,
        "sources": dict(all_sources),
        "categories": categories,
        "samples": samples,
        "failures": failures,
    }
    out = Path(args.out)
    out.write_text(json.dumps(report, indent=2) + "\n")
    print()
    print(f"exact accuracy:    {exact}/{total} = {report['exact_accuracy'] * 100:.1f}%")
    print(f"contains accuracy: {contains}/{total} = {report['contains_accuracy'] * 100:.1f}%")
    print(f"mean latency:      {report['mean_latency_ms']:.1f} ms/example")
    print(f"sources:           {dict(all_sources)}")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
