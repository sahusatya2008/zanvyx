#!/usr/bin/env python3
"""Summarize the trained checkpoint and training log into model_info.json.

Everything here is derived from real artifacts: the binary checkpoint header,
the live training log, and the generated dataset metadata.  No numbers are
invented.
"""
from __future__ import annotations

import argparse
import json
import re
import struct
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHECKPOINTS = ROOT / "checkpoints"
DATASETS = ROOT / "datasets"


def read_header(path: Path) -> dict:
    with path.open("rb") as fh:
        raw = fh.read(44)
    if len(raw) < 44:
        raise ValueError(f"{path} is too small to be a SatyaAI checkpoint")
    magic, version, vocab, layers, heads, embd, context, ffn, params = struct.unpack(
        "<8si6iQ", raw
    )
    if magic != b"SATYAMOD":
        raise ValueError(f"{path} has bad magic {magic!r}")
    return {
        "version": version,
        "vocab_size": vocab,
        "layers": layers,
        "heads": heads,
        "embd": embd,
        "context": context,
        "ffn": ffn,
        "params": params,
    }


def parse_log(path: Path) -> dict:
    text = path.read_text(errors="replace") if path.exists() else ""
    step_re = re.compile(r"^step\s+(\d+)\s+\|\s+loss\s+([0-9.]+)")
    val_re = re.compile(r"^\s+val loss\s+([0-9.]+)")
    done_re = re.compile(r"^done\. best val\s+([0-9.]+) at step\s+(\d+)")
    header_re = re.compile(
        r"^\s+batch:\s+(\d+)\s+threads:\s+(\d+)\s+steps:\s+(\d+)\s+lr:\s+(\S+)"
        r"(?:\s+warmup:\s+(\d+))?"
    )
    step = 0
    loss = None
    val_loss = None
    best_val = None
    best_step = 0
    val_history = []
    header = {}
    init_model = None
    answer_only = None
    for line in text.splitlines():
        m = header_re.match(line)
        if m:
            header = {
                "batch": int(m.group(1)),
                "threads": int(m.group(2)),
                "max_steps": int(m.group(3)),
                "learning_rate": float(m.group(4)),
            }
            if m.group(5):
                header["warmup"] = int(m.group(5))
            continue
        if line.startswith("initialized weights from "):
            init_model = line[len("initialized weights from "):].strip()
            continue
        m = re.match(r"^\s+answer-only loss:\s+(on|off)", line)
        if m:
            answer_only = m.group(1) == "on"
            continue
        m = step_re.match(line)
        if m:
            step = int(m.group(1))
            loss = float(m.group(2))
            continue
        m = val_re.match(line)
        if m:
            val_loss = float(m.group(1))
            val_history.append({"step": step, "val_loss": val_loss})
            if best_val is None or val_loss < best_val:
                best_val = val_loss
                best_step = step
            continue
        m = done_re.match(line)
        if m:
            best_val = float(m.group(1))
            best_step = int(m.group(2))
    return {
        "step": step,
        "final_loss": loss,
        "val_loss": val_loss,
        "best_val_loss": best_val,
        "best_step": best_step,
        "val_history": val_history,
        "log_lines": len(text.splitlines()),
        "init_model": init_model,
        "answer_only_loss": answer_only,
        **header,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--log", default=str(ROOT / "train.log"))
    parser.add_argument("--checkpoint", default=None)
    args = parser.parse_args()

    if args.checkpoint:
        model_path = Path(args.checkpoint)
        if not model_path.is_absolute():
            model_path = ROOT / model_path
    else:
        preferred = [CHECKPOINTS / "satya_best.bin", CHECKPOINTS / "satya.bin"]
        model_path = next((p for p in preferred if p.exists()), None)
    if model_path is None or not model_path.exists():
        print("no checkpoint found in checkpoints/", file=sys.stderr)
        return 1

    header = read_header(model_path)
    log = parse_log(Path(args.log))
    meta = json.loads((DATASETS / "meta.json").read_text())
    tok = json.loads((DATASETS / "tokenizer.json").read_text())

    info = {
        "model": "SatyaAI",
        "checkpoint": str(model_path.relative_to(ROOT)),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "architecture": "decoder-only transformer",
        "params": header["params"],
        "layers": header["layers"],
        "heads": header["heads"],
        "embd": header["embd"],
        "context": header["context"],
        "ffn": header["ffn"],
        "vocab_size": header["vocab_size"],
        "step": log["step"],
        "best_step": log["best_step"],
        "final_loss": log["final_loss"],
        "val_loss": log["val_loss"],
        "best_val_loss": log["best_val_loss"],
        "val_history": log["val_history"],
        "dataset": {
            "examples_total": meta.get("examples_total"),
            "train_examples": meta.get("train_examples"),
            "val_examples": meta.get("val_examples"),
            "train_tokens": tok.get("train_tokens"),
            "val_tokens": tok.get("val_tokens"),
            "train_bytes": tok.get("train_bytes"),
            "val_bytes": tok.get("val_bytes"),
            "compression_bytes_per_token": tok.get("compression_bytes_per_token"),
            "categories": meta.get("categories", {}),
        },
        "training": {
            "batch": log.get("batch"),
            "threads": log.get("threads"),
            "max_steps": log.get("max_steps"),
            "learning_rate": log.get("learning_rate"),
            "warmup": log.get("warmup"),
            "optimizer": "AdamW",
            "schedule": "cosine decay with warmup",
            "answer_only_loss": log.get("answer_only_loss"),
            "init_model": log.get("init_model"),
            "log": str(Path(args.log).name),
        },
        "tokenizer": {
            "type": "byte-level BPE trained from scratch",
            "vocab_size": tok.get("vocab_size"),
            "merges": tok.get("merges"),
            "specials": tok.get("specials", {}),
        },
        "system_prompt": meta.get("system_prompt"),
    }
    out = CHECKPOINTS / "model_info.json"
    out.write_text(json.dumps(info, indent=2) + "\n")
    print(f"wrote {out}")
    print(f"  checkpoint: {info['checkpoint']}")
    print(f"  params: {info['params']:,}")
    print(f"  step: {info['step']:,}  best val: {info['best_val_loss']} @ {info['best_step']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
