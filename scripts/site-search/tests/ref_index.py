#!/usr/bin/env python3
"""Numpy reference for the Shimmer static index: an independent reader of the files, the scorer search/search.js
must match bit for bit, and the reports.

  ref_index.py fixture --index DIR --corpus C --docs D --out FIXTURE.json   # 200 corpus queries + 300 muninn queries
  ref_index.py quality --index DIR --corpus C --docs D                      # MRR@10 / hit@5: float vs quantized
  ref_index.py size    --index DIR                                          # file counts, bytes, shard sizes
  ref_index.py aliases --out FIXTURE.json                                   # alias rewrite cases for alias_parity.mjs

Scoring (same arithmetic as search.js, so sums are bit-identical): query tokens in ascending id order,
w = sqrt(count) * qw, coef = w * (impactMax / 255), scores[chunk] += coef * impact; a document scores the max of
its chunks; ties go to the lower document id.
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import math
import random
import re
import statistics
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import build_index as bi  # noqa: E402

MUNINN_DATA = Path(os.environ.get("MUNINN_QUERIES_DIR", "/home/user/experiments/muninn-search-ettin/data"))
SEED = 20261207


# ---- reading the index ------------------------------------------------------------------------------------


def decode_varints(b: np.ndarray) -> np.ndarray:
    if not len(b):
        return np.zeros(0, np.int64)
    ends = b < 128
    grp = np.cumsum(ends) - ends
    starts = np.flatnonzero(np.r_[True, ends[:-1]])
    pos = np.arange(len(b)) - starts[grp]
    vals = (b & 0x7F).astype(np.int64) << (7 * pos)
    return np.add.reduceat(vals, starts)


class Index:
    def __init__(self, path):
        self.path = p = Path(path)
        self.manifest = m = json.load(open(p / "manifest.json"))
        self.tokens = (p / "vocab.txt").read_text(encoding="utf-8").split("\n")[:-1]
        diag = np.frombuffer((p / "diag.u8").read_bytes(), np.uint8)
        self.qw = bi.query_weights(diag, m["diagMax"], m["normCoefficient"])
        raw = gzip.decompress((p / "docs.bin").read_bytes())
        n = m["nDocs"]
        self.doc_start = np.frombuffer(raw, "<u4", n + 1).astype(np.int64)
        off = 4 * (n + 1)
        self.doc_file = np.frombuffer(raw, "<u2", n, off)
        off += 2 * n
        self.doc_source = np.frombuffer(raw, "u1", n, off)
        self.doc_kind = np.frombuffer(raw, "u1", n, off + n)
        self.n_chunks, self.n_docs = m["nChunks"], n
        self.coef_scale = m["impactMax"] / 255
        self.post = {}  # token -> (chunk ids int64, impacts uint8)
        self.n_postings = 0
        for i in range(m["nShards"]):
            self._read_shard(p / "p" / f"{i:04x}.bin")
        self.aliases = bi.compile_aliases(m["aliases"])

    def _read_shard(self, f):
        buf = gzip.decompress(f.read_bytes())
        magic, nt = struct.unpack_from("<4sI", buf, 0)
        assert magic == b"SHM1"
        entries = [struct.unpack_from("<III", buf, 8 + 12 * i) for i in range(nt)]
        gap_off = 8 + 12 * nt
        imp_off = gap_off + sum(e[2] for e in entries)
        for t, npost, gb in entries:
            gaps = decode_varints(np.frombuffer(buf, np.uint8, gb, gap_off))
            assert len(gaps) == npost
            chunks = np.cumsum(gaps) - 1
            imps = np.frombuffer(buf, np.uint8, npost, imp_off)
            self.post[t] = (chunks, imps)
            gap_off += gb
            imp_off += npost
            self.n_postings += npost

    def chunk_scores(self, token_ids):
        counts: dict[int, int] = {}
        for t in token_ids:
            counts[t] = counts.get(t, 0) + 1
        scores = np.zeros(self.n_chunks, np.float64)
        cut = self.manifest["qwCut"]
        for t in sorted(counts):
            if not self.qw[t] >= cut:
                continue
            w = math.sqrt(counts[t]) * float(self.qw[t])
            if not w > 0 or t not in self.post:
                continue
            coef = w * self.coef_scale
            chunks, imps = self.post[t]
            scores[chunks] += coef * imps.astype(np.float64)
        return scores

    def doc_scores(self, chunk_scores):
        return np.maximum.reduceat(chunk_scores, self.doc_start[:-1])

    def rank(self, token_ids, k=10):
        ds = self.doc_scores(self.chunk_scores(token_ids))
        ids = np.flatnonzero(ds > 0)
        order = np.lexsort((ids, -ds[ids]))[:k]
        return [int(i) for i in ids[order]], [float(ds[i]) for i in ids[order]]


# ---- queries ----------------------------------------------------------------------------------------------


def corpus_queries(docs, n_title=50, n_heading=50, n_span=100):
    rng = random.Random(SEED)
    titles = sorted({d["title"] for d in docs})
    out = [("title", t) for t in rng.sample(titles, min(n_title, len(titles)))]
    headings = sorted({r["heading"].split(" › ")[-1] for d in docs for r in d["chunks"] if r["heading"]})
    out += [("heading", h) for h in rng.sample(headings, min(n_heading, len(headings)))]
    chunks = [r for d in docs for r in d["chunks"]]
    while sum(1 for k, _ in out if k == "span") < n_span:
        words = rng.choice(chunks)["text"].split()
        n = rng.randint(2, 5)
        if len(words) < n:
            continue
        i = rng.randrange(len(words) - n + 1)
        span = " ".join(words[i : i + n])
        if re.search(r"[A-Za-z]{3}", span) and '"' not in span:
            out.append(("span", span))
    return out


def phrase_queries(docs, usable, n=30):
    """(query, doc index) for quoted 2-3 word spans of body text; `usable(span)` can drop some,
    such as those made only of stopwords below the query-weight cut."""
    rng = random.Random(SEED + 1)
    out = []
    chunks = [(i, r) for i, d in enumerate(docs) for r in d["chunks"]]
    while len(out) < n:
        i, r = rng.choice(chunks)
        words = r["text"].split()
        k = rng.randint(2, 3)
        if len(words) < k + 1:
            continue
        j = rng.randrange(len(words) - k + 1)
        span = words[j : j + k]
        if not all(w.isascii() and w.isalnum() and len(w) > 1 for w in span):  # a literal substring of the text
            continue
        if usable(" ".join(span)):
            out.append(('"' + " ".join(span) + '"', i))
    return out


def muninn_queries():
    """The 300 muninn-search-ettin queries, or none where that checkout is absent (CI)."""
    out = []
    if not MUNINN_DATA.is_dir():
        return out
    for name in ("queries", "queries_hard"):
        for r in json.load(open(MUNINN_DATA / f"{name}.json")):
            out.append((name, r["query"], r["chunk_id"].split("#")[0]))
    return out


def muninn_doc(path, url_to_idx):
    for u in (f"https://muninn.austegard.com/{path}.html", f"https://muninn.austegard.com/{path.removesuffix('/index')}/"):
        if u in url_to_idx:
            return url_to_idx[u]
    return None


def load_model(index):
    from model2vec.sparse import SparseStaticModel

    return SparseStaticModel.from_pretrained(bi.DEFAULT_MODEL, force_download=False)


def tokenize(model, idx, q):
    return model.tokenize([bi.apply_aliases(q.replace('"', " "), idx.aliases)])[0]


# ---- commands ---------------------------------------------------------------------------------------------


def cmd_fixture(a):
    idx = Index(a.index)
    model = load_model(idx)
    docs = bi.load_corpus(a.corpus, a.docs)
    assert len(docs) == idx.n_docs
    queries = [(k, q) for k, q in corpus_queries(docs)] + [(f"muninn-{n}", q) for n, q, _ in muninn_queries()]
    queries = [(k, q.replace('"', " ")) for k, q in queries]  # a quote would make it a phrase filter
    cases, ties = [], 0
    for kind, q in queries:
        top, scores = idx.rank(tokenize(model, idx, q), 11)
        if len(scores) > 10 and scores[9] == scores[10]:
            ties += 1
        cases.append({"kind": kind, "q": q, "top": top[:10], "scores": scores[:10]})
    cut = idx.manifest["qwCut"]
    usable = lambda sp: len({t for t in tokenize(model, idx, sp) if idx.qw[t] >= cut}) >= 2  # noqa: E731
    phrases = [{"q": q, "doc": i, "text": " ".join(re.findall(r"[a-z0-9]+", q.lower()))} for q, i in phrase_queries(docs, usable, 60) + phrase_queries(docs, lambda sp: True, 60)]
    json.dump({"cases": cases, "boundaryTies": ties, "phrases": phrases}, open(a.out, "w"), ensure_ascii=False)
    print(f"fixture: {len(cases)} queries, {ties} with a tie at the top-10 boundary, {len(phrases)} phrase queries")


def cmd_aliases(a):
    table = [["bsky", "bluesky"], ["at protocol", "atproto"], ["k8s", "kubernetes"], ["C++", "cpp"], ["naïve bayes", "bayes"]]
    comp = bi.compile_aliases(table)
    texts = [
        "BSKY and bsky.app", "the AT   Protocol, at protocol", "running k8s; K8S!", "I write C++ and c++11", "Naïve Bayes naïve  bayes",
        "xbsky bsky_ bsky-x", "nothing here", "Bsky\nBsky", "at protocols",
    ]
    json.dump({"aliases": table, "cases": [[t, bi.apply_aliases(t, comp)] for t in texts]}, open(a.out, "w"), ensure_ascii=False)
    print(f"alias fixture: {len(texts)} cases")


def mrr_hit(ranks):
    mrr = sum(1 / r if r and r <= 10 else 0 for r in ranks) / len(ranks)
    hit5 = sum(1 for r in ranks if r and r <= 5) / len(ranks)
    return mrr, hit5


def rank_of(order, target):
    for i, d in enumerate(order[:10]):
        if d == target:
            return i + 1
    return None


def cmd_quality(a):
    idx = Index(a.index)
    model = load_model(idx)
    docs = bi.load_corpus(a.corpus, a.docs)
    url_to_idx = {d["url"]: i for i, d in enumerate(docs)}
    texts = bi.chunk_inputs(docs, idx.aliases)
    M = bi.encode_texts(model, texts).tocsr()
    keep = idx.qw >= idx.manifest["qwCut"]
    Mdrop = M.copy()
    Mdrop.data = np.where(keep[Mdrop.indices], Mdrop.data, 0)
    Mdrop.eliminate_zeros()
    rows = {"float, all dimensions": [], "float, qw<0.1 dims dropped": [], "uint8 + floor (shipped index)": []}
    sets = {}
    skipped = 0
    for name, q, path in muninn_queries():
        target = muninn_doc(path, url_to_idx)
        if target is None:
            skipped += 1
            continue
        sets.setdefault(name, {k: [] for k in rows})
        qv = model.encode_query([bi.apply_aliases(q, idx.aliases)])
        qd = qv.copy()
        qd.data = np.where(keep[qd.indices], qd.data, 0)
        qd.eliminate_zeros()
        for label, mat, vec in (("float, all dimensions", M, qv), ("float, qw<0.1 dims dropped", Mdrop, qd)):
            cs = np.asarray((mat @ vec.T).todense()).ravel().astype(np.float64)
            ds = idx.doc_scores(cs)
            ids = np.flatnonzero(ds > 0)
            order = [int(i) for i in ids[np.lexsort((ids, -ds[ids]))][:10]]
            sets[name][label].append(rank_of(order, target))
        order, _ = idx.rank(tokenize(model, idx, q), 10)
        sets[name]["uint8 + floor (shipped index)"].append(rank_of(order, target))
    print(f"muninn queries scored against the same corpus, doc level (title chunk + context prefix in all rows); {skipped} skipped (no doc)")
    print(f"floor {idx.manifest['impactFloor']}/255, {idx.n_postings / idx.n_chunks:.1f} postings/chunk")
    print(f"{'scoring':<34}" + "".join(f"{n + ' MRR@10':>22}{'hit@5':>8}" for n in sets))
    for label in rows:
        line = f"{label:<34}"
        for n in sets:
            mrr, h = mrr_hit(sets[n][label])
            line += f"{mrr:>22.4f}{h:>8.3f}"
        print(line)
    print("n = " + ", ".join(f"{n}: {len(next(iter(v.values())))}" for n, v in sets.items()))


def cmd_size(a):
    p = Path(a.index)
    m = json.load(open(p / "manifest.json"))
    files = [f for f in p.rglob("*") if f.is_file()]
    groups = {
        "manifest.json": [p / "manifest.json"], "vocab.txt": [p / "vocab.txt"], "diag.u8": [p / "diag.u8"],
        "docs.bin": [p / "docs.bin"], "p/*.bin": sorted((p / "p").glob("*.bin")),
        "w/*.bin": sorted((p / "w").glob("*.bin")), "d/*.json": sorted((p / "d").glob("*.json")),
    }
    # catalog.py's outputs (search/ facets) and build metadata, when present
    extra = [p / n for n in ("labels.json", "doclabels.bin", "tags-snap.json", "corpus-stats.json") if (p / n).exists()]
    if extra:
        groups["catalog etc."] = extra
    assert sum(len(v) for v in groups.values()) == len(files), "unexpected files in the index"
    print(f"{'files':<16}{'count':>7}{'bytes':>12}{'gzipped':>12}")
    tot = totgz = 0
    for name, fs in groups.items():
        raw = sum(f.stat().st_size for f in fs)
        gzs = raw if name in ("docs.bin", "p/*.bin", "w/*.bin") else sum(len(gzip.compress(f.read_bytes(), 9)) for f in fs)
        tot += raw
        totgz += gzs
        print(f"{name:<16}{len(fs):>7}{raw:>12,}{gzs:>12,}")
    print(f"{'total':<16}{len(files):>7}{tot:>12,}{totgz:>12,}")
    sh = [f.stat().st_size for f in groups["p/*.bin"]]
    df = [f.stat().st_size for f in groups["d/*.json"]]
    dgz = [len(gzip.compress(f.read_bytes(), 9)) for f in groups["d/*.json"]]
    idx = Index(p)
    print(f"postings shards: {len(sh)}, mean {statistics.mean(sh) / 1024:.1f} KB, max {max(sh) / 1024:.1f} KB (gzipped on disk)")
    print(f"doc files: {len(df)}, mean {statistics.mean(df) / 1024:.1f} KB raw / {statistics.mean(dgz) / 1024:.1f} KB gz, max {max(df) / 1024:.1f} / {max(dgz) / 1024:.1f} KB")
    print(f"chunks {m['nChunks']} (docs {m['nDocs']}), postings {idx.n_postings:,} = {idx.n_postings / m['nChunks']:.1f} per chunk, impact floor {m['impactFloor']}/255")
    longest = max(len(c) for c, _ in idx.post.values())
    print(f"longest posting list: {longest} chunks = {100 * longest / m['nChunks']:.1f}% of chunks (gate: < 80%)")
    print(f"bytes per posting (shards): {sum(sh) / idx.n_postings:.2f}")
    assert longest / m["nChunks"] < 0.8


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, fn in (("fixture", cmd_fixture), ("quality", cmd_quality), ("size", cmd_size), ("aliases", cmd_aliases)):
        s = sub.add_parser(name)
        s.set_defaults(fn=fn)
        if name != "aliases":
            s.add_argument("--index", required=True)
        if name in ("fixture", "quality"):
            s.add_argument("--corpus", required=True)
            s.add_argument("--docs", required=True)
        if name in ("fixture", "aliases"):
            s.add_argument("--out", required=True)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
