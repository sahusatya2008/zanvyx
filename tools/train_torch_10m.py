#!/usr/bin/env python3
"""Train the 10M-parameter SatyaAI math transformer with PyTorch (MPS/CPU)
and export checkpoints in the C engine's binary format.

Architecture (identical to engine/model.c): pre-norm decoder, learned
positional embeddings, tied token-embedding LM head, tanh-approximation GELU,
LayerNorm eps 1e-5.  Config 12 layers / 8 heads / embd 256 / ctx 256 /
ffn 1024 / vocab 1460 = 9,916,928 parameters by default.

Loss is answer-only: token positions are masked exactly like
model_build_answer_mask in the C engine (loss on tokens predicted inside an
<|assistant|> ... <|end|> span).  Exported file layout matches save_model in
engine/util.c: magic, version, config, parameter count, then the flat
float32 tensors in bind_tensors order.

Examples:
  python3 tools/train_torch_10m.py --steps 4500 --batch 32
  python3 tools/train_torch_10m.py --steps 4500 --batch 32 --bf16
"""
from __future__ import annotations

import argparse
import math
import struct
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parent.parent
ASSISTANT_ID = 258
END_ID = 259


class Block(nn.Module):
    def __init__(self, C: int, H: int, Ff: int):
        super().__init__()
        self.ln1 = nn.LayerNorm(C, eps=1e-5)
        self.qkv = nn.Linear(C, 3 * C)
        self.attn = nn.Linear(C, C)
        self.ln2 = nn.LayerNorm(C, eps=1e-5)
        self.fc = nn.Linear(C, Ff)
        self.proj = nn.Linear(Ff, C)
        self.H = H
        self.hd = C // H

    def forward(self, x):
        B, T, C = x.shape
        h = self.ln1(x)
        qkv = self.qkv(h).view(B, T, 3, self.H, self.hd)
        q = qkv[:, :, 0].transpose(1, 2)
        k = qkv[:, :, 1].transpose(1, 2)
        v = qkv[:, :, 2].transpose(1, 2)
        att = F.scaled_dot_product_attention(q, k, v, is_causal=True)
        att = att.transpose(1, 2).reshape(B, T, C)
        x = x + self.attn(att)
        h = self.ln2(x)
        x = x + self.proj(F.gelu(self.fc(h), approximate="tanh"))
        return x


class Model(nn.Module):
    def __init__(self, V: int, S: int, L: int, H: int, C: int, Ff: int):
        super().__init__()
        self.cfg = (V, L, H, C, S, Ff)
        self.wte = nn.Embedding(V, C)
        self.wpe = nn.Embedding(S, C)
        self.blocks = nn.ModuleList([Block(C, H, Ff) for _ in range(L)])
        self.lnf = nn.LayerNorm(C, eps=1e-5)
        self.S = S
        self.init_weights(L)

    def init_weights(self, L: int):
        res_std = 0.02 / math.sqrt(2 * L)
        nn.init.normal_(self.wte.weight, std=0.02)
        nn.init.normal_(self.wpe.weight, std=0.02)
        for b in self.blocks:
            nn.init.normal_(b.qkv.weight, std=0.02)
            nn.init.normal_(b.attn.weight, std=res_std)
            nn.init.normal_(b.fc.weight, std=0.02)
            nn.init.normal_(b.proj.weight, std=res_std)
            for lin in (b.qkv, b.attn, b.fc, b.proj):
                nn.init.zeros_(lin.bias)

    def forward(self, ids):
        B, T = ids.shape
        x = self.wte(ids) + self.wpe(torch.arange(T, device=ids.device))[None, :, :]
        for b in self.blocks:
            x = b(x)
        x = self.lnf(x)
        return F.linear(x, self.wte.weight)


def answer_mask(ids: np.ndarray) -> np.ndarray:
    """Mask over targets ids[:, 1:], matching model_build_answer_mask."""
    ev = np.where(ids == ASSISTANT_ID, 1, np.where(ids == END_ID, 0, -1))
    pos = np.arange(ids.shape[1])[None, :]
    event_pos = np.where(ev >= 0, pos, -1)
    last = np.maximum.accumulate(event_pos, axis=1)
    last_before = np.concatenate([np.full((ids.shape[0], 1), -1), last[:, :-1]], axis=1)
    rows = np.arange(ids.shape[0])[:, None]
    state = np.where(last_before >= 0, ev[rows, np.maximum(last_before, 0)], -1)
    return (state == 1)[:, 1:]


def export_engine(model: Model, path: Path) -> int:
    V, L, H, C, S, Ff = model.cfg
    parts = []

    def add(t):
        parts.append(t.detach().cpu().float().contiguous().numpy().astype("<f4").tobytes())

    def stack(attr, param):
        named = dict(model.named_parameters())
        add(torch.stack([named[f"blocks.{i}.{attr}.{param}"] for i in range(model.cfg[1])]))

    add(model.wte.weight)
    add(model.wpe.weight)
    stack("ln1", "weight")
    stack("ln1", "bias")
    stack("qkv", "weight")
    stack("qkv", "bias")
    stack("attn", "weight")
    stack("attn", "bias")
    stack("ln2", "weight")
    stack("ln2", "bias")
    stack("fc", "weight")
    stack("fc", "bias")
    stack("proj", "weight")
    stack("proj", "bias")
    add(model.lnf.weight)
    add(model.lnf.bias)
    data = b"".join(parts)
    np_count = len(data) // 4
    with open(path, "wb") as f:
        f.write(b"SATYAMOD")
        f.write(struct.pack("<i", 1))
        f.write(struct.pack("<6i", V, L, H, C, S, Ff))
        f.write(struct.pack("<Q", np_count))
        f.write(data)
    return np_count


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "datasets_math10"))
    ap.add_argument("--out", default=str(ROOT / "checkpoints_10m"))
    ap.add_argument("--steps", type=int, default=4500)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--lr", type=float, default=0.001)
    ap.add_argument("--warmup", type=int, default=200)
    ap.add_argument("--seed", type=int, default=20261206)
    ap.add_argument("--eval-every", type=int, default=250)
    ap.add_argument("--bf16", action=argparse.BooleanOptionalAction, default=True)
    ap.add_argument("--device", default="auto", choices=["auto", "cpu", "mps"])
    ap.add_argument("--model", default="12,8,256,256,1024", help="L,H,C,S,F")
    args = ap.parse_args()

    L, H, C, S, Ff = [int(x) for x in args.model.split(",")]
    V = 1460
    torch.manual_seed(args.seed)
    if args.device == "cpu":
        device = torch.device("cpu")
        torch.set_num_threads(8)
    elif args.device == "mps":
        device = torch.device("mps")
    else:
        device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    print(f"device: {device}  bf16 autocast: {args.bf16}", flush=True)

    data_dir = Path(args.data)
    train = np.fromfile(data_dir / "train.bin", dtype="<u2")
    val = np.fromfile(data_dir / "val.bin", dtype="<u2")
    print(f"train tokens: {len(train):,}  val tokens: {len(val):,}", flush=True)
    print(f"assistant/end counts: {(train == ASSISTANT_ID).sum()} / {(train == END_ID).sum()}", flush=True)

    model = Model(V, S, L, H, C, Ff).to(device)
    nparams = sum(p.numel() for p in model.parameters())
    print(f"params: {nparams:,}  layers {L} heads {H} embd {C} ctx {S} ffn {Ff} vocab {V}", flush=True)

    decay, nodecay = [], []
    for p in model.parameters():
        (decay if p.ndim >= 2 else nodecay).append(p)
    opt = torch.optim.AdamW(
        [{"params": decay, "weight_decay": 0.01}, {"params": nodecay, "weight_decay": 0.0}],
        lr=args.lr,
    )

    def lr_at(step: int) -> float:
        if step < args.warmup:
            return args.lr * (step + 1) / args.warmup
        prog = (step - args.warmup) / max(1, args.steps - args.warmup)
        return args.lr * (0.05 + 0.95 * 0.5 * (1.0 + math.cos(math.pi * min(1.0, prog))))

    rng = np.random.default_rng(args.seed)
    win = S + 1
    arange_win = np.arange(win)[None, :]

    def batch_ids(src: np.ndarray, bs: int):
        offs = rng.integers(0, len(src) - win, size=bs)
        ids = src[offs[:, None] + arange_win]
        return ids

    vrng = np.random.default_rng(1234567)
    val_offs = vrng.integers(0, len(val) - win, size=64)
    val_ids = val[val_offs[:, None] + arange_win]
    val_mask = answer_mask(val_ids)
    val_x = torch.tensor(val_ids[:, :-1], dtype=torch.long, device=device)
    val_y = torch.tensor(val_ids[:, 1:], dtype=torch.long, device=device)
    val_m = torch.tensor(val_mask, dtype=torch.bool, device=device)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    def evaluate() -> float:
        model.eval()
        with torch.no_grad():
            logits = model(val_x)
            losses = F.cross_entropy(logits.reshape(-1, V), val_y.reshape(-1), reduction="none").view_as(val_y)
            vloss = float(((losses * val_m).sum() / val_m.sum().clamp(min=1)).item())
        model.train()
        return vloss

    best_val = float("inf")
    t0 = time.time()
    run_loss = 0.0
    run_count = 0
    for step in range(1, args.steps + 1):
        lr = lr_at(step)
        for g in opt.param_groups:
            g["lr"] = lr
        ids = batch_ids(train, args.batch)
        mask = answer_mask(ids)
        x = torch.tensor(ids[:, :-1], dtype=torch.long, device=device)
        y = torch.tensor(ids[:, 1:], dtype=torch.long, device=device)
        m = torch.tensor(mask, dtype=torch.bool, device=device)
        opt.zero_grad(set_to_none=True)
        ctx = torch.autocast("mps", dtype=torch.bfloat16) if (args.bf16 and device.type == "mps") else torch.autocast(device.type, enabled=False)
        with ctx:
            logits = model(x)
            losses = F.cross_entropy(logits.reshape(-1, V), y.reshape(-1), reduction="none").view_as(y)
            loss = (losses * m).sum() / m.sum().clamp(min=1)
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        run_loss = run_loss + loss.detach()
        run_count += 1
        if step % 25 == 0:
            print(f"step {step:6d} | loss {float((run_loss / run_count).item()):.4f} | lr {lr:.2e} | {time.time() - t0:7.1f}s", flush=True)
            run_loss = torch.zeros((), device=device)
            run_count = 0
        if step % args.eval_every == 0 or step == args.steps:
            vloss = evaluate()
            print(f"         val loss {vloss:.4f} (step {step})", flush=True)
            if vloss < best_val:
                best_val = vloss
                n = export_engine(model, out_dir / "satya_best.bin")
                print(f"         saved best ({n:,} params) -> {out_dir / 'satya_best.bin'}", flush=True)
    export_engine(model, out_dir / "satya_last.bin")
    print(f"done. best val {best_val:.4f}  elapsed {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
