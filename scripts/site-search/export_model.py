#!/usr/bin/env python3
r"""Export the query side of minishlab/shimmer to search/model/ for search/shimmer.js.

Writes
  vocab.txt      one token per line, in id order (30,000 lines, UTF-8, LF)
  qweights.bin   the 30,000 per-token query weights, diag(token) ** norm_coefficient
  charclass.json the Unicode classes the reference tokenizer uses, as code point ranges (see below)
  meta.json      encoding choice and scale, the shimmer config, the HF revision sha

The query weights are what model2vec 0.12.1's SparseStaticModel.query_weights holds (float32).
Two encodings are tried and the one that keeps every weight within TOLERANCE relative error of
float32 in fewer bytes wins:

  float16     2 bytes per weight, IEEE half, little endian
  uint8-log   1 byte per weight, a 256-step log-scale codebook between the smallest and largest weight

charclass.json exists because the reference tokenizer (model2vec_rs, Rust) carries Unicode general-category
tables of about Unicode 8 (U+08E2, added in Unicode 9, is an ordinary character to it): a character assigned
or reclassified later (U+2E55 and the other new punctuation, new combining marks, new format characters) is an
ordinary word character to it, while a current JavaScript engine would call it punctuation or a mark.
Unassigned code points (Cn) are not dropped either. So the classes are not taken from the engine's \p{...}:
every code point is probed against the reference and the observed class is frozen:

  vanish  the character disappears (control, format, private use, nonspacing marks)
  punct   the character is isolated as its own word (ASCII punctuation, symbols BERT counts, \p{P})
  space   White_Space (not probed: whitespace and punctuation outside the vocabulary look alike)
  cjk     HF's `is_chinese_char` ranges, padded with spaces (same reason)

Needs: pip install "model2vec[sparse]>=0.12.1" huggingface_hub numpy. Run it from anywhere:

  python3 scripts/site-search/export_model.py [--repo minishlab/shimmer] [--out search/model]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

TOLERANCE = 0.005  # every decoded weight within 0.5% relative error of its float32 value
FORMAT = 1
REPO_ROOT = Path(__file__).resolve().parents[2]


def resolve_snapshot(repo: str) -> tuple[Path, str]:
    """Return the local snapshot folder of `repo` and its commit sha, offline if the cache has it."""
    from huggingface_hub import snapshot_download

    patterns = ["config.json", "tokenizer.json", "model.safetensors"]
    try:
        folder = snapshot_download(repo, allow_patterns=patterns, local_files_only=True)
    except Exception:  # not cached yet: download
        folder = snapshot_download(repo, allow_patterns=patterns)
    return Path(folder), Path(folder).name


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def encode_float16(w: np.ndarray) -> tuple[bytes, np.ndarray, dict]:
    half = w.astype("<f2")
    return half.tobytes(), half.astype(np.float64), {"type": "ieee-binary16", "note": "exponent-scaled, no codebook"}


def encode_uint8_log(w: np.ndarray) -> tuple[bytes, np.ndarray, dict]:
    ln = np.log(w.astype(np.float64))
    ln_min, ln_max = float(ln.min()), float(ln.max())
    ln_step = (ln_max - ln_min) / 255
    q = np.clip(np.rint((ln - ln_min) / ln_step), 0, 255).astype(np.uint8)
    decoded = np.exp(ln_min + q.astype(np.float64) * ln_step)
    return q.tobytes(), decoded, {"type": "log-codebook", "ln_min": ln_min, "ln_step": ln_step, "levels": 256}


def max_rel_error(w: np.ndarray, decoded: np.ndarray) -> float:
    return float(np.max(np.abs(decoded - w.astype(np.float64)) / w.astype(np.float64)))


# Unicode White_Space, and the ranges of HF's BertNormalizer `is_chinese_char`. Neither can be told from
# punctuation by probing (a separator outside the vocabulary produces no token), so they are fixed here.
WHITE_SPACE = [(0x9, 0xD), (0x20, 0x20), (0x85, 0x85), (0xA0, 0xA0), (0x1680, 0x1680), (0x2000, 0x200A),
               (0x2028, 0x2029), (0x202F, 0x202F), (0x205F, 0x205F), (0x3000, 0x3000)]
CJK = [(0x4E00, 0x9FFF), (0x3400, 0x4DBF), (0x20000, 0x2A6DF), (0x2A700, 0x2B73F), (0x2B740, 0x2B81F),
       (0x2B920, 0x2CEAF), (0xF900, 0xFAFF), (0x2F800, 0x2FA1F)]


def to_ranges(cps: list[int]) -> list[list[int]]:
    out: list[list[int]] = []
    for cp in sorted(cps):
        if out and cp == out[-1][1] + 1:
            out[-1][1] = cp
        else:
            out.append([cp, cp])
    return out


def in_ranges(ranges, cp: int) -> bool:
    return any(lo <= cp <= hi for lo, hi in ranges)


def derive_charclass(model) -> dict:
    """Probe every Unicode scalar value against the reference tokenizer and freeze what it does."""
    tok = model.tokenize
    search, engine = tok(["search"])[0], tok(["engine"])[0]
    assert len(search) == len(engine) == 1
    joined, apart = tok(["searchengine"])[0], search + engine
    assert joined != apart, "probe words cannot tell a vanishing character from a separator"
    cps = [cp for cp in range(0x110000) if not 0xD800 <= cp <= 0xDFFF]
    vanish, sep, plain = [], [], []
    for start in range(0, len(cps), 50_000):
        chunk = cps[start:start + 50_000]
        for cp, ids in zip(chunk, tok(["search" + chr(cp) + "engine" for cp in chunk])):
            if ids == joined:
                vanish.append(cp)
            elif ids == apart or (len(ids) == 3 and ids[0] == search[0] and ids[2] == engine[0]):
                sep.append(cp)  # a separator, or a punctuation character that is itself a token
            else:
                plain.append(cp)
    sep_set, vanish_set = set(sep), set(vanish)
    # The fixed classes must be consistent with what the reference does with them. VT, FF and NEL are control
    # characters, which are dropped before whitespace is looked at; every other White_Space is a separator.
    assert {0xB, 0xC, 0x85} <= vanish_set
    for lo, hi in WHITE_SPACE:
        for cp in range(lo, hi + 1):
            assert cp in sep_set or cp in vanish_set, f"White_Space U+{cp:04X} is neither a separator nor dropped"
    assert all(cp in sep_set for lo, hi in CJK for cp in range(lo, hi + 1)), "a CJK ideograph is not a separator"
    punct = [cp for cp in sep if not in_ranges(WHITE_SPACE, cp) and not in_ranges(CJK, cp)]
    # BERT's ASCII punctuation, symbols included, must all be there.
    ascii_punct = [cp for cp in range(0x21, 0x7F) if not chr(cp).isalnum()]
    assert set(ascii_punct) <= set(punct), "an ASCII punctuation character is not isolated by the reference"
    assert not (set(punct) & vanish_set)
    return {
        "format": 1,
        "about": "Unicode classes of the reference tokenizer, probed over every scalar value; see export_model.py",
        "vanish": [x for lo, hi in to_ranges(vanish) for x in (lo, hi)],
        "punct": [x for lo, hi in to_ranges(punct) for x in (lo, hi)],
        "space": [x for lo, hi in WHITE_SPACE for x in (lo, hi)],
        "cjk": [x for lo, hi in sorted(CJK) for x in (lo, hi)],  # sorted: shimmer.js bisects
        "counts": {"vanish": len(vanish), "punct": len(punct), "separator_probed": len(sep), "plain": len(plain)},
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", default="minishlab/shimmer")
    ap.add_argument("--out", type=Path, default=REPO_ROOT / "search" / "model")
    args = ap.parse_args()

    import model2vec
    from model2vec.sparse import SparseStaticModel

    folder, revision = resolve_snapshot(args.repo)
    model = SparseStaticModel.from_pretrained(args.repo, force_download=False)

    tokenizer_json = json.loads((folder / "tokenizer.json").read_text(encoding="utf-8"))
    config = json.loads((folder / "config.json").read_text(encoding="utf-8"))
    wp = tokenizer_json["model"]
    by_id = sorted(wp["vocab"].items(), key=lambda kv: kv[1])
    tokens = [t for t, _ in by_id]
    assert [i for _, i in by_id] == list(range(len(tokens))), "vocab ids are not 0..n-1"
    assert tokens == list(model.tokens), "tokenizer.json vocab differs from the model's tokens"
    assert len(tokens) == len(set(tokens)) == 30000, "expected 30,000 distinct tokens"
    for t in tokens:
        assert t and "\n" not in t and "\r" not in t, f"token {t!r} cannot live in a one-per-line file"
    assert wp["type"] == "WordPiece" and tokenizer_json["post_processor"] is None
    unk_id = wp["vocab"][wp["unk_token"]]
    assert model.unk_token_id == unk_id

    weights = np.asarray(model.query_weights, dtype=np.float32)
    assert weights.shape == (len(tokens),) and np.all(weights > 0) and np.all(np.isfinite(weights))
    # The definition, recomputed from the stored code matrix, so the export cannot drift from it.
    expect = np.asarray(model.embedding.diagonal(), dtype=np.float32) ** np.float32(config["norm_coefficient"])
    assert np.array_equal(weights, expect.astype(np.float32)), "query_weights is not diag ** norm_coefficient"

    candidates = {}
    for name, fn in (("uint8-log", encode_uint8_log), ("float16", encode_float16)):
        blob, decoded, scale = fn(weights)
        candidates[name] = {
            "blob": blob,
            "decoded_f32": decoded.astype("<f4"),
            "scale": scale,
            "bytes": len(blob),
            "max_rel_error": max_rel_error(weights, decoded),
        }
    ok = [n for n, c in candidates.items() if c["max_rel_error"] <= TOLERANCE]
    if not ok:
        print(f"neither encoding is within {TOLERANCE:.3%}: {[(n, c['max_rel_error']) for n, c in candidates.items()]}",
              file=sys.stderr)
        return 1
    choice = min(ok, key=lambda n: (candidates[n]["bytes"], candidates[n]["max_rel_error"]))
    chosen = candidates[choice]

    args.out.mkdir(parents=True, exist_ok=True)
    vocab_bytes = ("\n".join(tokens) + "\n").encode("utf-8")
    (args.out / "vocab.txt").write_bytes(vocab_bytes)
    (args.out / "qweights.bin").write_bytes(chosen["blob"])

    charclass = derive_charclass(model)
    charclass_bytes = (json.dumps(charclass, separators=(",", ":")) + "\n").encode("utf-8")
    (args.out / "charclass.json").write_bytes(charclass_bytes)

    meta = {
        "format": FORMAT,
        "model": {
            "repo": args.repo,
            "revision": revision,
            "model2vec": model2vec.__version__,
            "source_sha256": {
                name: sha256(folder / name) for name in ("config.json", "tokenizer.json", "model.safetensors")
            },
        },
        "shimmer_config": config,
        "tokenizer": {
            "type": wp["type"],
            "unk_token": wp["unk_token"],
            "unk_id": unk_id,
            "continuing_subword_prefix": wp["continuing_subword_prefix"],
            "max_input_chars_per_word": wp["max_input_chars_per_word"],
            "max_length": model.max_length,
            "median_token_length": model.median_token_length,
            "normalizer": tokenizer_json["normalizer"],
            "pre_tokenizer": tokenizer_json["pre_tokenizer"],
        },
        "vocab": {
            "file": "vocab.txt",
            "size": len(tokens),
            "bytes": len(vocab_bytes),
            "sha256": hashlib.sha256(vocab_bytes).hexdigest(),
        },
        "charclass": {
            "file": "charclass.json",
            "bytes": len(charclass_bytes),
            "sha256": hashlib.sha256(charclass_bytes).hexdigest(),
            "counts": charclass["counts"],
        },
        "qweights": {
            "file": "qweights.bin",
            "count": len(tokens),
            "meaning": "diag(token) ** norm_coefficient; query weight = sqrt(count) * this",
            "encoding": choice,
            "endianness": "little",
            "scale": chosen["scale"],
            "bytes": chosen["bytes"],
            "max_rel_error": chosen["max_rel_error"],
            "tolerance": TOLERANCE,
            "min": float(weights.min()),
            "max": float(weights.max()),
            "sha256": hashlib.sha256(chosen["blob"]).hexdigest(),
            # What a decoder must reproduce: the decoded weights as little-endian float32 (tokenizer_parity.mjs checks it).
            "decoded_float32_sha256": hashlib.sha256(chosen["decoded_f32"].tobytes()).hexdigest(),
            "candidates": {
                n: {"bytes": c["bytes"], "max_rel_error": c["max_rel_error"], "scale": c["scale"]}
                for n, c in candidates.items()
            },
        },
    }
    (args.out / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"revision {revision}")
    for n, c in candidates.items():
        print(f"  {n:10s} {c['bytes']:6d} bytes  max relative error {c['max_rel_error']:.3e}"
              f"{'  <- chosen' if n == choice else ''}")
    for p in sorted(args.out.iterdir()):
        print(f"  {p.name:14s} {p.stat().st_size:7d} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
