#!/usr/bin/env python3
r"""Build the Shimmer static search index (ARCHITECTURE.md sections 1.2-1.6).

  python3 scripts/site-search/build_index.py --corpus CORPUS.jsonl.gz --docs DOCS.json --out INDEX_DIR \
      [--model scripts/site-search/model-wide] [--aliases aliases.json]

Reads the corpus written by corpus.py (chunks already heading-bounded, at most 350 tokens; they are not
re-chunked) and writes exactly the files of section 1.3, all little-endian:

  manifest.json     build, counts, impact scale, floor, diag scale, qwCut, model parameters, aliases, sources, kinds
  vocab.txt         one token per line, id = line number
  diag.u8           one byte per token: round(diag / diagMax * 255); query weight = (b/255*diagMax)^normCoefficient
  docs.bin   gzip   u32 docStart[nDocs+1], u16 docFile[nDocs], u8 source[nDocs], u8 kind[nDocs],
                    u16 section[nDocs] (index into manifest.sections; the repo name for repo documents)
  p/XXXX.bin gzip   postings of the tokens with tokenId % nShards == XXXX (hex)
  w/XXX.bin  gzip   which chunks hold each pair of neighbouring words, for quoted phrases (see build_pairs)
  d/NNNN.json       whole documents until ~16 chunks: [{u, t, src, kind, sec, date, chunks:[null | {a, h, x}]}]

Per document the first chunk is a title-only chunk (its entry in d/*.json is null); the body chunks follow in
corpus order. A body chunk is encoded as `Title. H2 > H3. text`; the prefix is not stored. Not written here:
labels.json and doclabels.bin (the catalog track).

Index rules: dimensions whose quantized query weight is below qwCut (0.1) are dropped, impacts are
round(w / (k1+1) * 255) as uint8, and the impact floor starts at 16 and rises until postings average at most
--max-postings (300) per chunk. The number of shards is the smallest power of two keeping the mean shard at or
under --shard-kb (20) gzipped.

The alias table (manifest `aliases`, [[surface, token]]) rewrites query AND document text before tokenizing,
by whole-word, case-insensitive match, longest surface first; `apply_aliases` is mirrored in search/search.js.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
import struct
import sys
import unicodedata
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix

HERE = Path(__file__).resolve().parent
DEFAULT_MODEL = HERE / "model-wide"  # the wider codebook; catalog.py keeps stock Shimmer in model/
RUNTIME_MODEL = HERE.parent.parent / "search" / "model"
QW_CUT = 0.1
IMPACT_FLOOR_START = 16
DOC_FILE_CHUNKS = 16
FORMAT = 1


# ---- aliases (mirrored in search/search.js) --------------------------------------------------------------


def compile_aliases(aliases):
    """[[surface, token]] -> list of (compiled regex, token), longest surface first."""
    out = []
    for surface, token in sorted(aliases, key=lambda a: (-len(a[0]), a[0])):
        words = surface.split()
        if not words:
            continue
        body = r"\s+".join(re.escape(w) for w in words)
        out.append((re.compile(r"(?<!\w)" + body + r"(?!\w)", re.IGNORECASE), token))
    return out


def apply_aliases(text, compiled):
    for rx, token in compiled:
        text = rx.sub(lambda _m, t=token: t, text)
    return text


# ---- small helpers -----------------------------------------------------------------------------------------


def slug(heading: str) -> str:
    """Anchor of the last heading segment: lowercase, accents stripped, words joined by hyphens."""
    last = heading.split(" › ")[-1]
    s = unicodedata.normalize("NFKD", last).encode("ascii", "ignore").decode().lower()
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s)).strip("-")


def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def gz(data: bytes) -> bytes:
    return gzip.compress(data, compresslevel=9, mtime=0)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def encode_texts(model, texts, batch=2000):
    mats = [model.encode_document(texts[i : i + batch]) for i in range(0, len(texts), batch)]
    from scipy.sparse import vstack

    return csr_matrix(vstack(mats))


# ---- the corpus --------------------------------------------------------------------------------------------


def load_corpus(corpus_path, docs_path):
    """-> docs (sorted by source, section, url) each with `chunks` (the body chunk records)."""
    import gzip as _gz

    docs = {d["doc_id"]: dict(d, chunks=[]) for d in json.load(open(docs_path))}
    with _gz.open(corpus_path, "rt", encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            docs[r["doc_id"]]["chunks"].append(r)
    out = [d for d in docs.values() if d["chunks"]]
    for d in out:
        d["chunks"].sort(key=lambda r: r["chunk_id"])
    out.sort(key=lambda d: (d["source"], d["section"], d["url"]))
    return out


def chunk_inputs(docs, compiled_aliases):
    """The encoded texts, in chunk-id order: title chunk first, then body chunks with the context prefix."""
    texts = []
    for d in docs:
        texts.append(apply_aliases(d["title"], compiled_aliases))
        for r in d["chunks"]:
            heading = r["heading"].replace(" › ", " > ")
            prefix = f"{d['title']}. {heading}. " if heading else f"{d['title']}. "
            texts.append(apply_aliases(prefix + r["text"], compiled_aliases))
    return texts


# ---- quantization ------------------------------------------------------------------------------------------


def quantize_diag(diag, norm_coefficient):
    """-> (diag_u8, diag_max, qw float64 as the runtime computes it from the bytes)."""
    diag_max = float(diag.max())
    b = np.rint(diag / diag_max * 255).astype(np.uint8)
    return b, diag_max, query_weights(b, diag_max, norm_coefficient)


def query_weights(b, diag_max, norm_coefficient):
    x = b.astype(np.float64) / 255.0 * diag_max
    return x * x if norm_coefficient == 2 else x**norm_coefficient


def quantize_impacts(m: csr_matrix, impact_max):
    q = m.copy()
    q.data = np.clip(np.rint(q.data.astype(np.float64) / impact_max * 255), 0, 255)
    return q


def pick_floor(counts_by_u8, n_chunks, max_postings):
    """Smallest floor >= 16 with postings(u8 >= floor) / n_chunks <= max_postings."""
    tail = np.cumsum(counts_by_u8[::-1])[::-1]  # tail[f] = postings with u8 >= f
    for f in range(IMPACT_FLOOR_START, 256):
        if tail[f] / n_chunks <= max_postings:
            return f
    return 255


# ---- shards ------------------------------------------------------------------------------------------------


def build_shard(tokens, csc, n_tokens_dir=None):
    """One p/XXXX.bin payload (before gzip) for the sorted token ids `tokens`."""
    directory, gaps, impacts = [], [], []
    for t in tokens:
        lo, hi = csc.indptr[t], csc.indptr[t + 1]
        rows = csc.indices[lo:hi]
        vals = csc.data[lo:hi].astype(np.uint8)
        order = np.argsort(rows, kind="stable")
        rows, vals = rows[order], vals[order]
        if not len(rows):
            continue
        prev = np.concatenate(([-1], rows[:-1]))
        g = b"".join(varint(int(x)) for x in (rows - prev))
        directory.append((int(t), len(rows), len(g)))
        gaps.append(g)
        impacts.append(vals.tobytes())
    head = struct.pack("<4sI", b"SHM1", len(directory)) + b"".join(struct.pack("<III", *e) for e in directory)
    return head + b"".join(gaps) + b"".join(impacts)


def build_shards(csc, kept_tokens, n_shards):
    by_shard = [[] for _ in range(n_shards)]
    for t in kept_tokens:
        by_shard[int(t) % n_shards].append(int(t))
    return [gz(build_shard(sorted(ts), csc)) for ts in by_shard]


# ---- word pairs of quoted phrases (read by pairChunks in search/search.js) ----------------------------------

PAIR_BITS = 20
PAIR_SHARDS = 1024


def fnv1a(b: bytes) -> int:
    h = 0x811C9DC5
    for x in b:
        h = (h ^ x) * 0x01000193 & 0xFFFFFFFF
    return h


def pair_words(normalize, text):
    return re.sub(r"[\W_]+", " ", normalize(text)).split()


def build_pairs(docs, normalize):
    """One gzipped shard per value of the low 10 bits of a pair's 20-bit key, FNV-1a of "word word" in UTF-8.

    A shard is a run of varints: for each key in ascending order, its high bits minus those of the previous key
    (which starts at 0), the number of chunks, then the gaps between the chunk ids (from -1). Two pairs can share a
    key, so a phrase found here is still checked against the text. The words of a title count for the title chunk.
    """
    chunks_of, chunk = {}, 0
    for d in docs:
        fields = [[d["title"]]] + [[r["heading"], r["text"]] for r in d["chunks"]]
        for texts in fields:
            keys = set()
            for text in texts:
                words = pair_words(normalize, text or "")
                keys.update(fnv1a(f"{a} {b}".encode()) & (1 << PAIR_BITS) - 1 for a, b in zip(words, words[1:]))
            for key in keys:
                chunks_of.setdefault(key, []).append(chunk)
            chunk += 1
    shards = [bytearray() for _ in range(PAIR_SHARDS)]
    last = [0] * PAIR_SHARDS
    for key in sorted(chunks_of):
        s, high = key % PAIR_SHARDS, key // PAIR_SHARDS
        shards[s] += varint(high - last[s]) + varint(len(chunks_of[key]))
        last[s], prev = high, -1
        for c in chunks_of[key]:
            shards[s] += varint(c - prev)
            prev = c
    return [gz(bytes(s)) for s in shards]


# ---- main --------------------------------------------------------------------------------------------------


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--docs", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default=str(DEFAULT_MODEL), help="model2vec save_pretrained directory")
    ap.add_argument("--aliases", help="JSON file: [[surface, token], ...]")
    ap.add_argument("--max-postings", type=float, default=300.0)
    ap.add_argument("--shard-kb", type=float, default=20.0)
    ap.add_argument("--runtime-model", default=str(RUNTIME_MODEL), help="search/model, whose tokenizer the browser uses")
    args = ap.parse_args(argv)

    from model2vec.sparse import SparseStaticModel

    model_dir = Path(args.model)
    model = SparseStaticModel.from_pretrained(model_dir, force_download=False)

    # The browser tokenizes with search/model/ (meta.json, charclass.json); the index must agree with it.
    rt_meta = Path(args.runtime_model) / "meta.json"
    if rt_meta.exists():
        want = json.load(open(rt_meta))["model"]["source_sha256"]["tokenizer.json"]
        if sha(model_dir / "tokenizer.json") != want:
            sys.exit(f"{model_dir}/tokenizer.json differs from the tokenizer search/model/ was exported from")

    aliases = json.load(open(args.aliases)) if args.aliases else []
    compiled = compile_aliases(aliases)

    docs = load_corpus(args.corpus, args.docs)
    texts = chunk_inputs(docs, compiled)
    n_docs, n_chunks = len(docs), len(texts)
    print(f"{n_docs} documents, {n_chunks} chunks (incl. {n_docs} title chunks)", file=sys.stderr)

    cfg = model.config
    k1, nc, le = model.k1, model.norm_coefficient, model.length_exponent
    impact_max = k1 + 1.0

    # diag and query weights, exactly what the runtime derives from diag.u8
    diag = np.asarray(model.embedding.diagonal(), dtype=np.float64)
    diag_u8, diag_max, qw = quantize_diag(diag, nc)
    keep = qw >= QW_CUT

    # document vectors -> uint8 impacts, kept dimensions only
    m = encode_texts(model, texts)
    q = quantize_impacts(m, impact_max)
    q.data = np.where(keep[q.indices], q.data, 0)  # CSR: indices are token ids
    q.eliminate_zeros()
    n_before_floor = q.nnz
    hist = np.bincount(q.data.astype(np.int64), minlength=256)
    floor = pick_floor(hist, n_chunks, args.max_postings)
    q.data = np.where(q.data >= floor, q.data, 0)
    q.eliminate_zeros()
    q.data = q.data.astype(np.uint8)
    csc = q.tocsc()
    csc.sort_indices()
    kept_tokens = np.nonzero(np.diff(csc.indptr) > 0)[0]
    print(
        f"dims kept {int(keep.sum())}/{len(keep)}, postings {m.nnz} -> {n_before_floor} (qw cut) -> {q.nnz} "
        f"(floor {floor}) = {q.nnz / n_chunks:.1f}/chunk",
        file=sys.stderr,
    )

    # shards
    n_shards = 16
    while True:
        shards = build_shards(csc, kept_tokens, n_shards)
        mean_kb = sum(len(s) for s in shards) / n_shards / 1024
        if mean_kb <= args.shard_kb or n_shards >= 32768:
            break
        n_shards *= 2
    print(f"{n_shards} shards, mean {mean_kb:.1f} KB", file=sys.stderr)

    # documents
    chunk_start = [0]
    for d in docs:
        chunk_start.append(chunk_start[-1] + 1 + len(d["chunks"]))
    sources = sorted({d["source"] for d in docs})
    kinds = sorted({d["kind"] for d in docs})
    sections = sorted({d["section"] or "" for d in docs})
    if len(sections) > 65535:
        raise SystemExit(f"{len(sections)} sections do not fit the u16 section table")
    doc_file = []
    files, cur, cur_chunks = [], [], 0
    for i, d in enumerate(docs):
        doc_file.append(len(files))
        cur.append(i)
        cur_chunks += 1 + len(d["chunks"])
        if cur_chunks >= DOC_FILE_CHUNKS:
            files.append(cur)
            cur, cur_chunks = [], 0
    if cur:
        files.append(cur)

    def doc_json(d):
        return {
            "u": d["url"],
            "t": d["title"],
            "src": sources.index(d["source"]),
            "kind": kinds.index(d["kind"]),
            "sec": d["section"],
            "date": d["date"],
            "chunks": [None] + [{"a": slug(r["heading"]), "h": r["heading"], "x": r["text"]} for r in d["chunks"]],
        }

    out = Path(args.out)
    if out.exists():
        for p in out.rglob("*"):
            if p.is_file():
                p.unlink()
    (out / "p").mkdir(parents=True, exist_ok=True)
    (out / "d").mkdir(exist_ok=True)
    (out / "w").mkdir(exist_ok=True)

    pairs = build_pairs(docs, model.tokenizer.normalizer.normalize_str)
    print(f"{len(pairs)} word-pair shards, {sum(map(len, pairs)) / 1e6:.1f} MB, largest {max(map(len, pairs)) / 1024:.1f} KB", file=sys.stderr)
    for i, s in enumerate(pairs):
        (out / "w" / f"{i:03x}.bin").write_bytes(s)

    for i, s in enumerate(shards):
        (out / "p" / f"{i:04x}.bin").write_bytes(s)
    for i, idxs in enumerate(files):
        payload = json.dumps([doc_json(docs[j]) for j in idxs], ensure_ascii=False, separators=(",", ":"))
        (out / "d" / f"{i:04d}.json").write_text(payload, encoding="utf-8")
    docs_bin = (
        np.array(chunk_start, "<u4").tobytes()
        + np.array(doc_file, "<u2").tobytes()
        + np.array([sources.index(d["source"]) for d in docs], "u1").tobytes()
        + np.array([kinds.index(d["kind"]) for d in docs], "u1").tobytes()
        + np.array([sections.index(d["section"] or "") for d in docs], "<u2").tobytes()
    )
    (out / "docs.bin").write_bytes(gz(docs_bin))
    (out / "vocab.txt").write_text("\n".join(model.tokens) + "\n", encoding="utf-8")
    (out / "diag.u8").write_bytes(diag_u8.tobytes())

    h = hashlib.sha256()
    for part in (docs_bin, diag_u8.tobytes(), *shards, *pairs):
        h.update(part)
    manifest = {
        "format": FORMAT,
        "build": h.hexdigest()[:16],
        "nChunks": n_chunks,
        "nDocs": n_docs,
        "nShards": n_shards,
        "nDocFiles": len(files),
        "nTokens": len(model.tokens),
        "impactFloor": floor,
        "impactMax": impact_max,
        "diagMax": diag_max,
        "qwCut": QW_CUT,
        "k1": k1,
        "normCoefficient": nc,
        "lengthExponent": le,
        "poolExponent": 0.7,
        "codebook": cfg.get("codebook"),
        "model": {"dir": model_dir.name, "tokenizerSha256": sha(model_dir / "tokenizer.json")},
        "aliases": aliases,
        "sources": sources,
        "kinds": kinds,
        "sections": sections,
        "pairs": {"bits": PAIR_BITS, "shards": PAIR_SHARDS},
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
