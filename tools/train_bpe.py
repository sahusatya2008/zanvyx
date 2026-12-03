#!/usr/bin/env python3
"""Train a byte-level BPE tokenizer and pack the corpus into uint16 files.

The tokenizer is deliberately simple and dependency-free.  Its rules are:

  * byte values 0..255 are the base vocabulary
  * four reserved chat markers follow them
  * digit chunks are always a single digit, so arithmetic stays digit-aligned
  * merges never cross a pretokenization boundary (spaces / words / punctuation)

Outputs:
  datasets/vocab.bin   binary vocabulary + merge table read by the C engine
  datasets/train.bin   uint16 token stream
  datasets/val.bin     uint16 token stream
  datasets/tokenizer.json  human-readable summary
"""

import array
import json
import os
import re
import struct
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "datasets")

SPECIALS = ["<|system|>", "<|user|>", "<|assistant|>", "<|end|>"]
SPECIAL_IDS = {s: 256 + i for i, s in enumerate(SPECIALS)}
N_MERGES = int(os.environ.get("SATYA_MERGES", "1200"))

SPECIAL_RE = re.compile("|".join(re.escape(s) for s in sorted(SPECIALS, key=len, reverse=True)))
CHUNK_RE = re.compile(r" ?[A-Za-z]+| ?[0-9]| ?[^\sA-Za-z0-9]+|\s+")
SPACE_RE = re.compile(r"\s+")


def split_normal(text):
    """Split ordinary text into pretokenization chunks."""
    return CHUNK_RE.findall(text)


def bpe_train(text, n_merges, verbose=True):
    counts = Counter()
    for segment in SPECIAL_RE.split(text):
        if not segment:
            continue
        for chunk in split_normal(segment):
            counts[chunk] += 1
    words = [(list(s.encode("utf-8")), freq) for s, freq in counts.items() if s]
    if verbose:
        print(f"  unique chunks: {len(words)}, total chunks: {sum(f for _, f in words):,}")

    merges = []
    for i in range(n_merges):
        pair_counts = Counter()
        for symbols, freq in words:
            for a, b in zip(symbols, symbols[1:]):
                pair_counts[(a, b)] += freq
        if not pair_counts:
            break
        # deterministic tie-break: most frequent, then lexicographically smallest
        best_pair, best_count = max(pair_counts.items(), key=lambda kv: (kv[1], -kv[0][0], -kv[0][1]))
        if best_count < 2:
            break
        new_id = 260 + len(merges)
        a, b = best_pair
        merges.append((a, b, new_id))
        new_words = []
        for symbols, freq in words:
            out = []
            i = 0
            while i < len(symbols):
                if i + 1 < len(symbols) and symbols[i] == a and symbols[i + 1] == b:
                    out.append(new_id)
                    i += 2
                else:
                    out.append(symbols[i])
                    i += 1
            new_words.append((out, freq))
        words = new_words
        if verbose and (i + 1) % 100 == 0:
            print(f"  merge {i+1}/{n_merges}: pair {best_pair} freq {best_count}")
    return merges


def build_encoder(merges):
    ranks = {}
    for i, (a, b, new_id) in enumerate(merges):
        ranks[(a, b)] = (i, new_id)
    cache = {}

    def encode_chunk(chunk):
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

    return encode_chunk, cache


def encode_text(text, encode_chunk):
    out = []
    pos = 0
    for m in SPECIAL_RE.finditer(text):
        prefix = text[pos:m.start()]
        for chunk in split_normal(prefix):
            out.extend(encode_chunk(chunk))
        out.append(SPECIAL_IDS[m.group(0)])
        pos = m.end()
    for chunk in split_normal(text[pos:]):
        out.extend(encode_chunk(chunk))
    return out


def write_vocab(path, merges):
    tokens = [bytes([i]) for i in range(256)]
    tokens += [s.encode("utf-8") for s in SPECIALS]
    for a, b, new_id in merges:
        assert new_id == len(tokens)
        tokens.append(tokens[a] + tokens[b])
    with open(path, "wb") as f:
        f.write(b"SATYATOK")
        f.write(struct.pack("<I", 1))                 # version
        f.write(struct.pack("<I", len(tokens)))       # vocab size
        f.write(struct.pack("<I", len(merges)))       # merges
        f.write(struct.pack("<I", len(SPECIALS)))     # specials
        for tok in tokens:
            f.write(struct.pack("<I", len(tok)))
            f.write(tok)
        for i, s in enumerate(SPECIALS):
            f.write(struct.pack("<II", 256 + i, len(s)))
            f.write(s.encode("utf-8"))
        for a, b, new_id in merges:
            f.write(struct.pack("<III", a, b, new_id))
    return tokens


def main():
    train_path = os.path.join(DATA, "train.txt")
    val_path = os.path.join(DATA, "val.txt")
    with open(train_path, "r", encoding="utf-8") as f:
        train_text = f.read()
    with open(val_path, "r", encoding="utf-8") as f:
        val_text = f.read()

    print(f"Training byte-level BPE with {N_MERGES} merges ...")
    merges = bpe_train(train_text.replace("\n", " "), N_MERGES)
    encode_chunk, cache = build_encoder(merges)
    print(f"  merges learned: {len(merges)}, chunk cache: {len(cache):,}")

    vocab_size = 260 + len(merges)
    train_ids = []
    for line in train_text.splitlines():
        ids = encode_text(line, encode_chunk)
        train_ids.extend(ids)
    val_ids = []
    for line in val_text.splitlines():
        ids = encode_text(line, encode_chunk)
        val_ids.extend(ids)
    if not train_ids:
        raise SystemExit("no training tokens produced")
    if max(train_ids + val_ids) >= 65536:
        raise SystemExit("vocabulary does not fit in uint16")

    for name, ids in (("train.bin", train_ids), ("val.bin", val_ids)):
        arr = array.array("H", ids)
        if sys.byteorder != "little":
            arr.byteswap()
        with open(os.path.join(DATA, name), "wb") as f:
            arr.tofile(f)

    tokens = write_vocab(os.path.join(DATA, "vocab.bin"), merges)
    stats = {
        "vocab_size": vocab_size,
        "merges": len(merges),
        "specials": SPECIAL_IDS,
        "train_tokens": len(train_ids),
        "val_tokens": len(val_ids),
        "train_bytes": len(train_text.encode("utf-8")),
        "val_bytes": len(val_text.encode("utf-8")),
        "compression_bytes_per_token": round(
            len(train_text.encode("utf-8")) / max(1, len(train_ids)), 3
        ),
        "examples_train": len(train_text.splitlines()),
        "examples_val": len(val_text.splitlines()),
    }
    with open(os.path.join(DATA, "tokenizer.json"), "w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)
    with open(os.path.join(DATA, "merges.json"), "w", encoding="utf-8") as f:
        json.dump([[a, b, nid] for a, b, nid in merges], f)
    with open(os.path.join(DATA, "vocab_preview.json"), "w", encoding="utf-8") as f:
        preview = []
        for i, tok in enumerate(tokens):
            if i < 260:
                continue
            try:
                s = tok.decode("utf-8")
            except UnicodeDecodeError:
                s = tok.hex()
            preview.append({"id": i, "token": s})
            if len(preview) >= 300:
                break
        json.dump(preview, f, indent=1)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
