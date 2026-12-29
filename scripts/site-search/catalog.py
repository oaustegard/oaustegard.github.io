#!/usr/bin/env python3
"""Lexical multilabeler catalog for the unified site search (ARCHITECTURE.md section 2).

Documents are labelled automatically and deterministically against a curated, versioned
`labels.yml`; the vocabulary is proposed by a map/score/reduce pass and then edited by hand.

  catalog.py propose  -> labels.proposed.yml   (map: candidates, score, reduce: <=300 labels, 16 parents)
  catalog.py build    -> labels.json, doclabels.bin   (scores documents against labels.yml)
  catalog.py eval     -> eval.json (E1, E3, E4; E2 needs paid calls and is not run)
  catalog.py review   -> catalog-review.html
  catalog.py all      -> build + eval + review

Inputs: corpus.jsonl.gz and docs.json from corpus.py, Shimmer (`--model DIR`, default minishlab/shimmer),
and data/tools.json, which carries each page's own tags (build_tools.py reads them from the page's
<meta name="tags">, and an experiment page's from the experiments repo's pages.json) as well as its
district and facets. Requires numpy, scipy, scikit-learn, PyYAML, beautifulsoup4 and model2vec[sparse].
"""
from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import html as htmllib
import json
import math
import re
import struct
import sys
import urllib.parse
from pathlib import Path

import numpy as np
import yaml
from scipy.sparse import csr_matrix

HERE = Path(__file__).resolve().parent
QW_CUT = 0.1          # query-weight cut for label tokens (section 1.3 qwCut)
COV_G = 0.25          # chunk counts as covering a label when g >= this
A_MIN, LIFT_MIN = 0.30, 2.5
MAX_PER_DOC = 8
STRUCT_SCORE = 0.5
SCORE_MAX = 1.2       # k1 + 1, the saturation ceiling
N_LABELS, N_PARENTS = 300, 16
SEED = 20260607

STOP = set(
    "a about above after again all also am an and any are as at be because been before being below between both but by "
    "can could did do does doing down during each few for from further had has have having he her here hers him his how "
    "i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own "
    "same she should so some such than that the their theirs them then there these they this those through to too under "
    "until up very was we were what when where which while who whom why will with would you your yours via vs per "
    "using use used uses new one two get got can't don't it's that's".split())
WORD = re.compile(r"[a-z0-9]+(?:[-'][a-z0-9]+)*")


# ---------------------------------------------------------------------------------------------- data
def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def norm(s: str) -> str:
    return " ".join(WORD.findall(s.lower().replace("’", "'")))


def canon(url: str) -> str:
    p = urllib.parse.urlsplit(url.strip())
    path = re.sub(r"index\.html$", "", p.path)
    path = path.rstrip("/") or "/"
    return urllib.parse.urlunsplit((p.scheme, p.netloc.lower(), path, "", ""))


class Corpus:
    def __init__(self, corpus: Path, docs: Path):
        by = collections.defaultdict(list)
        with gzip.open(corpus, "rt") as f:
            for line in f:
                r = json.loads(line)
                by[r["doc_id"]].append(r)
        # document ids are build_index.load_corpus's: documents with chunks, sorted by (source, section, url);
        # doclabels.bin is indexed by them
        self.docs = sorted((d for d in json.load(open(docs)) if by.get(d["doc_id"])),
                           key=lambda d: (d["source"], d["section"], d["url"]))
        self.nd = len(self.docs)
        self.idx = {d["doc_id"]: i for i, d in enumerate(self.docs)}
        self.chunks, self.chunk_doc, self.chunk_text = [], [], []
        self.doc_text, self.head_text, self.headings, self.nchunk = [], [], [], np.zeros(self.nd)
        for i, d in enumerate(self.docs):
            cs = by.get(d["doc_id"], [])
            self.nchunk[i] = len(cs)
            hs = [d["title"]] + [h for c in cs for h in c["heading"].split(" › ") if h]
            hs = list(dict.fromkeys(hs))
            self.headings.append(hs)
            self.head_text.append(". ".join(hs))
            parts = [d["title"]]
            for c in cs:
                pre = c["title"] + ". " + (c["heading"].replace(" › ", " > ") + "." if c["heading"] else "")
                self.chunk_doc.append(i)
                self.chunk_text.append(pre + "\n" + c["text"])
                parts.append(((c["heading"] + "\n") if c["heading"] else "") + c["text"])
            self.doc_text.append("\n\n".join(parts))
        self.chunk_doc = np.array(self.chunk_doc)
        self.district = [d["section"] if d["source"] == "austegard.com" else None for d in self.docs]


class Scorer:
    """Encodes the corpus with Shimmer and scores label variants against chunks, headings and documents."""

    def __init__(self, model, corp: Corpus):
        self.m, self.c = model, corp
        self.tok = model.tokenizer
        self.qw = np.asarray(model.query_weights)
        enc = lambda t: model.encode_document(t, max_length=None).tocsc()  # noqa: E731
        self.chunk = _Cols(enc(corp.chunk_text))
        self.docv = enc(corp.doc_text)
        self.doc = _Cols(self.docv)
        self.head = _Cols(enc(corp.head_text))
        self.tokcache: dict[str, list[int]] = {}

    def tokens(self, text: str) -> list[int]:
        if text not in self.tokcache:
            ids = self.tok.encode(text, add_special_tokens=False).ids
            ts = [t for t in dict.fromkeys(ids) if self.qw[t] >= QW_CUT]
            # a word reduced to bare suffix pieces ("wasm" -> "##m") would match any text with that piece
            if ts and all(self.tok.id_to_token(t).startswith("##") for t in ts):
                ts = []
            self.tokcache[text] = ts
        return self.tokcache[text]

    def about(self, variants: list[str]):
        """Soft-AND aboutness of a label (OR over its name and aliases). Returns A, B, H, cov, best-variant index."""
        nd = self.c.nd
        best = None
        for vi, v in enumerate(variants):
            ts = self.tokens(v)
            if not ts:
                continue
            g = np.minimum.reduce([self.chunk.col(t) for t in ts])
            cov = np.bincount(self.c.chunk_doc, weights=(g >= COV_G), minlength=nd) / np.maximum(self.c.nchunk, 1)
            B = np.minimum.reduce([self.doc.col(t) for t in ts])
            H = np.minimum.reduce([self.head.col(t) for t in ts])
            A = np.maximum(H, B * np.sqrt(cov))
            cur = (A, B, H, cov, np.full(nd, vi))
            if best is None:
                best = cur
            else:
                win = A > best[0]
                best = tuple(np.where(win, x, y) for x, y in zip(cur, best))
        if best is None:
            z = np.zeros(nd)
            return z, z, z, z, np.zeros(nd, int)
        return best

    def plain(self, text: str) -> np.ndarray:
        """Plain Shimmer query dot the whole-document vectors, scaled by the query mass."""
        q = self.m.encode_query([text])
        s = np.asarray((self.docv @ q.T).todense()).ravel()
        return s / max(float(q.sum()), 1e-9)

    def qvec(self, text: str) -> csr_matrix:
        q = self.m.encode_query([text])
        n = math.sqrt(float(q.multiply(q).sum())) or 1.0
        return q / n


class _Cols:
    def __init__(self, M):
        self.csc = M.tocsc()
        self.n = M.shape[0]
        self.cache: dict[int, np.ndarray] = {}

    def col(self, t: int) -> np.ndarray:
        c = self.cache.get(t)
        if c is None:
            c = np.asarray(self.csc[:, t].todense(), dtype=np.float32).ravel()
            self.cache[t] = c
        return c


# ---------------------------------------------------------------------------------------------- links
def load_links(corp: Corpus, cache: Path | None, clones: Path | None):
    """Internal hyperlinks between corpus documents: list of (src doc idx, dst doc idx, anchor text)."""
    from bs4 import BeautifulSoup
    key = {}
    for i, d in enumerate(corp.docs):
        key[canon(d["url"])] = i
    out, seen_html = [], 0
    for i, d in enumerate(corp.docs):
        url = d["url"]
        raw = []   # (href, anchor)
        if d["source"] == "repo":
            if not clones:
                continue
            p = clones / d["repo"]["name"] / d["path"]
            if not p.exists():
                continue
            txt = p.read_text(errors="ignore")
            raw += [(m.group(2), m.group(1)) for m in re.finditer(r"\[([^\]\n]*)\]\(([^)\s]+)", txt)]
            raw += [(m.group(1), "") for m in re.finditer(r'href="([^"]+)"', txt)]
        else:
            if not cache:
                continue
            body = None
            base = url.rstrip("/")
            for u in dict.fromkeys([url, base, base + "/", base + "/index.html", base + ".html", url + "index.html"]):
                h = hashlib.sha1(u.encode()).hexdigest()
                f = cache / h[:2] / (h + ".body")
                if f.exists():
                    body = f.read_bytes().decode("utf-8", "ignore")
                    break
            if body is None:
                continue
            seen_html += 1
            soup = BeautifulSoup(body, "html.parser")
            for t in soup.find_all(["nav", "header", "footer", "aside", "script", "style"]):
                t.decompose()
            raw += [(a["href"], a.get_text(" ", strip=True)) for a in soup.find_all("a", href=True)]
        for href, anchor in raw:
            if href.startswith(("mailto:", "javascript:", "#")):
                continue
            j = key.get(canon(urllib.parse.urljoin(url, href)))
            if j is not None and j != i:
                out.append((i, j, anchor))
    return out, seen_html


# ---------------------------------------------------------------------------------------------- tags
def load_tags(tools: dict, corp: Corpus):
    """tools.json -> {doc idx: [tags]}, each page's own tags as it declares them.

    Until 2026-12 these came from data/tool-tags.json, a dated one-time pass that covered
    128 tool pages and no experiment. They now live in each page's <meta name="tags">, which
    build_tools.py collects into tools.json, so a new page carries its own."""
    key = {canon(d["url"]): i for i, d in enumerate(corp.docs)}
    base = "https://austegard.com"
    res = {}
    for t in tools.get("tools", []):
        tags = [x.strip() for x in t.get("tags", []) if x.strip()]
        if not tags:
            continue
        u = t["path"]
        i = key.get(canon(u if u.startswith("http") else base + u))
        if i is not None:
            res[i] = tags
    return res


# ---------------------------------------------------------------------------------------------- map
def ngrams(text: str, nmax=3):
    words = WORD.findall(text.lower().replace("’", "'"))
    runs, cur = [], []
    for w in words:
        if w in STOP:
            if cur:
                runs.append(cur)
            cur = []
        else:
            cur.append(w)
    if cur:
        runs.append(cur)
    for r in runs:
        for n in range(1, nmax + 1):
            for s in range(len(r) - n + 1):
                yield " ".join(r[s:s + n])


# Structural and everyday words that head sections or carry no topic. Applied to single-word candidates only.
GENERIC = set("""what's doesn't didn't isn't won't world type second long make made date round arm fly watch read reads written
real first six five four fourth three third second hand live key full note notes names word words work works working
check checking set sets step steps task tasks line path paths open next last best good better old plain plus every
nothing never actually without against found finding findings method methods caveats caveat result results summary
overview background introduction conclusion conclusions usage setup example examples details context structure
section sections contents content reason reasons point points case cases side left right back turn hold moved
added ran went look looks means mean base single simple current known required toward worth shared count counts
time times day days age number numbers size sizes list lists order max min core gap gaps change changes changed
start started stop break catch fetch call calls pass passes verify verifying questions question problem problems
issue issues error errors failure failures decision decisions record records report reports local plain
reference references source sources table tables rule rules story people drawn scale target targets sample
effect part parts small large big thing things way ways file files page pages post posts text item items
first second final output input outputs inputs run runs running built build builds building""".replace("\n", " ").split())


def bad_cand(s: str) -> bool:
    ws = s.split()
    if all(w.isdigit() for w in ws) or all(re.fullmatch(r"[\d-]+", w) for w in ws) or "'" in s:
        return True
    if len(ws) == 1 and ws[0] in GENERIC:
        return True
    if len(ws) == 1 and (len(s) < 3 or re.fullmatch(r"[a-z]\d+", s) or re.fullmatch(r"[a-z]?\d[a-z0-9]*", s)):
        return True
    return False


def candidates(corp: Corpus, sc: Scorer, links, tags, districts):
    nd = corp.nd
    df = collections.defaultdict(set)
    src = collections.defaultdict(set)
    whole = collections.Counter()
    for i, hs in enumerate(corp.headings):
        for h in hs:
            n = norm(h)
            if n:
                whole[n] += 1  # counts docs having this exact heading (headings are unique per doc)
            for g in set(ngrams(h)):
                df[g].add(i)
                src[g].add("heading")
    adf = collections.defaultdict(set)
    for i, j, a in links:
        for g in set(ngrams(a, 3)):
            adf[g].add(i)
    cands = collections.defaultdict(lambda: {"df": 0, "src": set()})
    for g, s in df.items():
        if len(s) >= 3 and whole.get(g, 0) < 5 and not bad_cand(g):
            cands[g]["df"] = max(cands[g]["df"], len(s)); cands[g]["src"].add("heading")
    for g, s in adf.items():
        if len(s) >= 3 and whole.get(g, 0) < 5 and not bad_cand(g):
            cands[g]["df"] = max(cands[g]["df"], len(s)); cands[g]["src"].add("anchor")
    # words WordPiece fragments, df >= 5: a free jargon detector (inflections of in-vocabulary stems skipped)
    wdf = collections.Counter()
    for t in corp.doc_text:
        wdf.update(set(w for w in WORD.findall(t.lower()) if w.isalpha() and len(w) >= 4 and w not in STOP))
    suffix = {"##s", "##es", "##ed", "##ing", "##ly", "##d", "##er", "##ers"}
    for w, n in wdf.items():
        if n < 5 or bad_cand(w):
            continue
        pieces = sc.tok.encode(w, add_special_tokens=False).tokens
        if len(pieces) > 1 and not (len(pieces) == 2 and pieces[1] in suffix):
            cands[w]["df"] = max(cands[w]["df"], n); cands[w]["src"].add("jargon")
    for i, ts in tags.items():
        for t in ts:
            n = norm(t)
            if n and not bad_cand(n):
                cands[n]["src"].add("tag"); cands[n]["df"] += 1
    for d in districts:
        cands[norm(d["title"])]["src"].add("district")
    return cands


def fold_classes(model, token_ids):
    """Union-find over tokens that are mutual code neighbours with weight >= 0.4 x diag."""
    E = model.embedding.tocsr()
    diag = np.asarray(E.diagonal())
    ids = sorted(set(token_ids))
    S = set(ids)
    parent = {t: t for t in ids}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for t in ids:
        row = E.getrow(t)
        for u, w in zip(row.indices, row.data):
            if u != t and u in S and w >= 0.4 * diag[t]:
                r = E.getrow(u)
                v = r[0, t] if True else 0
                if v >= 0.4 * diag[u]:
                    parent[find(t)] = find(u)
    return {t: find(t) for t in ids}


def propose(corp, sc, links, tags, tools, out: Path, max_share=0.12):
    districts = tools["districts"]
    cands = candidates(corp, sc, links, tags, districts)
    surf = sorted(cands)
    toks = {s: tuple(sc.tokens(s)) for s in surf}
    surf = [s for s in surf if toks[s]]
    cls = fold_classes(sc.m, [t for s in surf for t in toks[s]])
    groups = collections.defaultdict(list)
    for s in surf:
        groups[tuple(sorted({cls[t] for t in toks[s]}))].append(s)
    labels = []
    for k in sorted(groups):
        ss = sorted(groups[k], key=lambda s: (-cands[s]["df"], len(s), s))
        labels.append({"name": ss[0], "aliases": ss[1:6], "srcs": sorted(set().union(*[cands[s]["src"] for s in ss]))})
    print(f"[propose] {len(surf)} candidates -> {len(labels)} classes", file=sys.stderr)
    # districts: structured
    dist_of = {slugify(d["title"]): d for d in districts}
    nd = corp.nd
    Am = np.zeros((len(labels), nd), np.float32)
    for li, L in enumerate(labels):
        A = sc.about([L["name"]] + L["aliases"])[0]
        Am[li] = A
    lift = Am / (Am.mean(1, keepdims=True) + 0.001)
    asg = (Am >= A_MIN) & (lift >= LIFT_MIN)
    W = np.where(asg, Am, 0).astype(np.float32)
    # structured district labels, pinned
    pins = []
    for d in districts:
        mem = np.array([corp.district[i] == d["slug"] for i in range(nd)])
        if not mem.any():
            continue
        name = norm(d["title"])
        li = next((i for i, L in enumerate(labels) if L["name"] == name or name in L["aliases"]), None)
        if li is None:
            labels.append({"name": name, "aliases": [], "srcs": ["district"]})
            Am = np.vstack([Am, np.zeros((1, nd), np.float32)]); asg = np.vstack([asg, np.zeros((1, nd), bool)])
            W = np.vstack([W, np.zeros((1, nd), np.float32)]); lift = np.vstack([lift, np.zeros((1, nd), np.float32)])
            li = len(labels) - 1
        labels[li].update(district=d["slug"], title=d["title"], pin=True)
        asg[li] |= mem
        W[li] = np.where(mem, np.maximum(W[li], STRUCT_SCORE), W[li])
        pins.append(li)
    tag_docs = collections.defaultdict(set)
    for i, ts in tags.items():
        for t in ts:
            tag_docs[norm(t)].add(i)
    for li, L in enumerate(labels):
        mem = set().union(*[tag_docs.get(norm(x), set()) for x in [L["name"]] + L["aliases"]])
        for i in mem:
            asg[li, i] = True
            W[li, i] = max(W[li, i], STRUCT_SCORE)
    cnt = asg.sum(1)
    ok = (cnt >= 3) & (cnt <= max_share * nd)
    for p in pins:
        ok[p] = True
    A_b = asg.astype(np.float32)
    inter = A_b @ A_b.T
    jac = inter / np.maximum(cnt[:, None] + cnt[None, :] - inter, 1)
    picked, alive, have = [], ok.copy(), np.zeros(nd)
    def take(li):
        picked.append(li); alive[li] = False
        nonlocal have
        have = have + (W[li] > 0)
        alive[jac[li] > 0.5] = False
    for p in pins:
        take(p)
    for p in pins:
        alive[p] = False
    while len(picked) < N_LABELS and alive.any():
        gain = (W * (0.5 ** have)[None, :]).sum(1)
        gain[~alive] = -1
        li = int(np.argmax(gain))
        if gain[li] <= 0:
            break
        take(li)
    # 16 clusters by document-set cosine, average link
    from scipy.cluster.hierarchy import fcluster, linkage
    M = A_b[picked]
    Mn = M / np.maximum(np.linalg.norm(M, axis=1, keepdims=True), 1e-9)
    Z = linkage(Mn, "average", metric="cosine")
    cl = fcluster(Z, N_PARENTS, "maxclust")
    parents = {}
    for c in sorted(set(cl)):
        mem = [picked[k] for k in range(len(picked)) if cl[k] == c]
        union = A_b[mem].max(0) > 0
        stru = [m for m in mem if labels[m].get("pin")]
        pool = stru or mem
        parents[c] = max(pool, key=lambda m: ((A_b[m] * union).sum(), -picked.index(m)))
    rank = {li: k for k, li in enumerate(picked)}
    plist = sorted(parents.values(), key=lambda m: rank[m])
    rows = []
    used = set()
    def lid(li):
        base = slugify(labels[li]["name"]) or f"l{li}"
        s, n = base, 2
        while s in used:
            s, n = f"{base}-{n}", n + 1
        used.add(s)
        return s
    ids = {li: lid(li) for li in plist + [m for m in picked if m not in plist]}
    parent_of = {}
    for k, li in enumerate(picked):
        p = parents[cl[k]]
        if li != p:
            parent_of[li] = p
    lines = ["# labels.proposed.yml: generated by `catalog.py propose`; edit labels.yml, not this file.",
             f"# {len(picked)} labels, {len(plist)} parents. n = documents assigned (A >= {A_MIN}, lift >= {LIFT_MIN}); "
             "p = P(parent | child), '!' when under 0.3.", "labels:"]
    for li in plist + [m for m in picked if m not in plist]:
        L = labels[li]
        o = [f"- id: {ids[li]}", f"  name: {json.dumps(L['name'])}"]
        if L["aliases"]:
            o.append(f"  aliases: {json.dumps(L['aliases'])}")
        if li in parent_of:
            p = parent_of[li]
            pr = float((A_b[li] * A_b[p]).sum() / max(A_b[li].sum(), 1))
            o.append(f"  parent: {ids[p]}   # p={pr:.2f}{' !' if pr < 0.3 else ''}")
        if L.get("district"):
            o.append(f"  district: {L['district']}")
            o.append("  pin: true")
        o.append(f"  # n={int(cnt[li])} src={'+'.join(L['srcs'])}")
        lines += o
    Path(out).write_text("\n".join(lines) + "\n")
    sizes = collections.Counter(cl)
    print(f"[propose] picked {len(picked)}, cluster sizes {sorted(sizes.values(), reverse=True)}", file=sys.stderr)


# ---------------------------------------------------------------------------------------------- build
def variants(L) -> list[str]:
    """Texts a label matches on: its name (unless `match: aliases`) and every alias."""
    return ([] if L.get("match") == "aliases" else [L["name"]]) + list(L["aliases"])


def load_labels(path: Path):
    y = yaml.safe_load(open(path))["labels"]
    seen = set()
    for L in y:
        assert L["id"] not in seen, L["id"]
        seen.add(L["id"])
        L.setdefault("aliases", [])
        L.setdefault("parent", None)
    for L in y:
        assert L["parent"] is None or L["parent"] in seen, (L["id"], L["parent"])
    return y


def snap_tags(sc: Scorer, labels, tags, thr):
    """tag -> label index: exact or alias match first, else best query-vector cosine >= thr."""
    names = [[norm(L["name"])] + [norm(a) for a in L["aliases"]] for L in labels]  # display name counts for snapping
    exact = {}
    for li, ns in enumerate(names):
        for n in ns:
            exact.setdefault(n, li)
    lv = [[sc.qvec(x) for x in [L["name"]] + L["aliases"]] for L in labels]
    res = {}
    for t in sorted({t for ts in tags.values() for t in ts}):
        n = norm(t)
        if n in exact:
            res[t] = (exact[n], 1.0, "exact"); continue
        q = sc.qvec(t)
        best, bi = -1.0, None
        for li, vs in enumerate(lv):
            c = max(float(q.multiply(v).sum()) for v in vs)
            if c > best:
                best, bi = c, li
        res[t] = (bi if best >= thr else None, best, "cos", bi)
    return res


def assign(corp, sc, labels, tags=None, tags_thr=0.65, drop=None):
    """Score documents against labels. Returns dict with per-doc assignments and the A matrix."""
    nd, nl = corp.nd, len(labels)
    A = np.zeros((nl, nd), np.float32)
    evid = [None] * nl
    for li, L in enumerate(labels):
        a, B, H, cov, vi = sc.about(variants(L))
        A[li] = a
        evid[li] = (B, H, vi)
    struct_ = np.zeros((nl, nd), np.float32)
    for li, L in enumerate(labels):
        if L.get("district"):
            struct_[li] = [STRUCT_SCORE if corp.district[i] == L["district"] else 0 for i in range(nd)]
    snapped = {}
    if tags:
        snapped = snap_tags(sc, labels, tags, tags_thr)
        for i, ts in tags.items():
            for t in ts:
                s = snapped[t]
                if s[0] is not None:
                    struct_[s[0], i] = STRUCT_SCORE
    keep = np.ones(nd, bool) if drop is None else ~drop
    mean = A[:, keep].mean(1, keepdims=True)
    lift = A / (mean + 0.001)
    lex = (A >= A_MIN) & (lift >= LIFT_MIN)
    score = np.where(lex, A, 0)
    score = np.maximum(score, struct_)
    rankkey = score * np.log1p(np.maximum(lift, LIFT_MIN))
    per_doc = []
    for i in range(nd):
        cand = np.nonzero(score[:, i] > 0)[0]
        order = sorted(cand, key=lambda l: (-rankkey[l, i], l))[:MAX_PER_DOC]
        per_doc.append([(int(l), float(score[l, i])) for l in order])
    return {"per_doc": per_doc, "A": A, "lift": lift, "score": score, "evid": evid, "snapped": snapped,
            "struct": struct_, "lex": lex}


def write_outputs(corp, labels, res, out: Path, build: str):
    nl = len(labels)
    idx = {L["id"]: i for i, L in enumerate(labels)}
    per_doc = res["per_doc"]
    cnt = np.zeros(nl, int)
    docsets = [set() for _ in range(nl)]
    for i, pd in enumerate(per_doc):
        for l, s in pd:
            cnt[l] += 1; docsets[l].add(i)
    kids = collections.defaultdict(list)
    for li, L in enumerate(labels):
        if L["parent"]:
            kids[idx[L["parent"]]].append(li)
    tree = []
    nodes = []
    for li, L in enumerate(labels):
        un = set(docsets[li]).union(*[docsets[k] for k in kids.get(li, [])])
        nodes.append({"i": li, "id": L["id"], "name": L["name"], "aliases": L["aliases"],
                      "parent": idx[L["parent"]] if L["parent"] else None, "n": int(cnt[li]),
                      "nTree": len(un), "pin": bool(L.get("pin"))})
    for li, L in enumerate(labels):
        if not L["parent"]:
            tree.append({"i": li, "id": L["id"], "name": L["name"], "n": nodes[li]["nTree"],
                         "children": [{"i": k, "id": labels[k]["id"], "name": labels[k]["name"], "n": int(cnt[k])}
                                      for k in sorted(kids.get(li, []), key=lambda k: (-cnt[k], k))]})
    lj = {"build": build, "nDocs": corp.nd, "nLabels": nl, "maxPerDoc": MAX_PER_DOC,
          "scoreScale": SCORE_MAX, "labels": nodes, "tree": tree}
    (out / "labels.json").write_text(json.dumps(lj, indent=1, ensure_ascii=False) + "\n")
    offs, body = [0], bytearray()
    for pd in per_doc:
        for l, s in pd:
            body += struct.pack("<HB", l, int(round(min(s, SCORE_MAX) / SCORE_MAX * 255)))
        offs.append(len(body) // 3)
    raw = struct.pack(f"<{len(offs)}I", *offs) + bytes(body)
    with open(out / "doclabels.bin", "wb") as f:
        with gzip.GzipFile(fileobj=f, mode="wb", mtime=0, filename="") as g:
            g.write(raw)
    return lj


# ---------------------------------------------------------------------------------------------- eval
def boot_ci(x, n=2000, seed=SEED):
    x = np.asarray(x, float)
    rng = np.random.default_rng(seed)
    m = rng.integers(0, len(x), (n, len(x)))
    b = x[m].mean(1)
    return float(x.mean()), float(np.percentile(b, 2.5)), float(np.percentile(b, 97.5))


def ap_ranked(y, s, rng):
    from sklearn.metrics import average_precision_score
    return average_precision_score(y, s) if y.any() else float("nan")


def p_at(y, s, k, rng):
    jit = s + rng.random(len(s)) * 1e-9
    top = np.argsort(-jit, kind="stable")[:k]
    return y[top].mean()


def e1(corp, sc, tools, folders_min=4):
    """Hide the structured path and recover districts / experiment folders from text alone."""
    rng = np.random.default_rng(SEED)
    sets = {}
    uni = np.array([d is not None for d in corp.district])
    dl = []
    for d in tools["districts"]:
        y = np.array([corp.district[i] == d["slug"] for i in range(corp.nd)])
        if y.sum() >= 1:
            dl.append((d["slug"], d["title"], d["blurb"], y))
    sets["districts (name only)"] = (uni, [(s, t, y) for s, t, b, y in dl])
    sets["districts (name + blurb)"] = (uni, [(s, t + ". " + b, y) for s, t, b, y in dl])
    repo = np.array([d["source"] == "repo" and d["repo"]["name"] == "experiments" and "/" in d["path"] for d in corp.docs])
    fol = np.array([d["path"].split("/")[0] if r else "" for d, r in zip(corp.docs, repo)])
    fl = []
    for f, n in collections.Counter(fol[repo]).most_common():
        if n >= folders_min:
            fl.append((f, re.sub(r"[-_]+", " ", f), fol == f))
    sets["experiment folders (repo-topic proxy)"] = (repo, fl)
    out = {}
    for name, (uni, L) in sets.items():
        U = np.nonzero(uni)[0]
        rows = {"soft-AND A": [], "soft-AND B": [], "plain query": []}
        for _, text, y in L:
            yu = y[U]
            a, B, H, cov, _ = sc.about([text])
            rows["soft-AND A"].append((yu, a[U])); rows["soft-AND B"].append((yu, B[U]))
            rows["plain query"].append((yu, sc.plain(text)[U]))
        res = {}
        per = {}
        for k, v in rows.items():
            per[k] = {"ap": np.array([ap_ranked(y, s, rng) for y, s in v]),
                      "p5": np.array([p_at(y, s, 5, rng) for y, s in v])}
            Y = np.concatenate([y for y, s in v]); S = np.concatenate([s for y, s in v])
            res[k] = {"micro_ap": ap_ranked(Y, S, rng), "macro_ap": boot_ci(per[k]["ap"]), "p5": boot_ci(per[k]["p5"])}
        # paired CI over labels: soft-AND A minus plain
        nl = len(L)
        rb = np.random.default_rng(SEED)
        idx = rb.integers(0, nl, (1000, nl))
        d_micro = []
        for r in idx:
            Y = np.concatenate([rows["soft-AND A"][j][0] for j in r])
            d_micro.append(ap_ranked(Y, np.concatenate([rows["soft-AND A"][j][1] for j in r]), rng)
                           - ap_ranked(Y, np.concatenate([rows["plain query"][j][1] for j in r]), rng))
        full = res["soft-AND A"]["micro_ap"] - res["plain query"]["micro_ap"]
        dm = per["soft-AND A"]["ap"] - per["plain query"]["ap"]
        dp = per["soft-AND A"]["p5"] - per["plain query"]["p5"]
        res["_delta"] = {"micro_ap": (full, float(np.percentile(d_micro, 2.5)), float(np.percentile(d_micro, 97.5))),
                         "macro_ap": boot_ci(dm), "p5": boot_ci(dp), "n_labels": nl, "n_docs": int(len(U))}
        out[name] = res
    return out


def e4(corp, labels, res, rng_seed=SEED):
    nd, nl = corp.nd, len(labels)
    idx = {L["id"]: i for i, L in enumerate(labels)}
    per_doc = res["per_doc"]
    par = [idx[L["parent"]] if L["parent"] else None for L in labels]
    has_kid = {p for p in par if p is not None}
    sets = [set() for _ in range(nl)]
    for i, pd in enumerate(per_doc):
        for l, s in pd:
            sets[l].add(i)
    n2 = float(np.mean([len(pd) >= 2 for pd in per_doc]))
    leaf = [l for l in range(nl) if l not in has_kid and par[l] is not None]
    leaf_share = max((len(sets[l]) / nd, labels[l]["id"]) for l in leaf)
    best = (0.0, None)
    best_leaf = (0.0, None)
    best_pc = (0.0, None)
    for a in range(nl):
        for b in range(a + 1, nl):
            u = len(sets[a] | sets[b])
            j = len(sets[a] & sets[b]) / u if u else 0
            if j > best_pc[0]:
                best_pc = (j, (labels[a]["id"], labels[b]["id"]))
            if par[a] == b or par[b] == a:
                continue   # a parent and its own child overlap by construction
            if j > best[0]:
                best = (j, (labels[a]["id"], labels[b]["id"]))
            if a in leaf and b in leaf and j > best_leaf[0]:
                best_leaf = (j, (labels[a]["id"], labels[b]["id"]))
    parents = [l for l in range(nl) if par[l] is None]
    first = set(parents[:N_PARENTS])
    direct = np.mean([any(l in first for l, s in pd) for pd in per_doc])
    anc = np.mean([any((l in first) or (par[l] in first) for l, s in pd) for pd in per_doc])
    # stability: drop 1% of documents, recount lift, share of (doc,label) pairs that change
    rng = np.random.default_rng(rng_seed)
    A, struct_ = res["A"], res["struct"]
    base = set((i, l) for i, pd in enumerate(per_doc) for l, s in pd)
    ch = []
    k = max(1, int(round(0.01 * nd))) - (0 if 0.01 * nd == round(0.01 * nd) else 0)
    k = min(k, max(1, math.ceil(0.01 * nd) - 1)) if nd >= 200 else 1
    for _ in range(30):
        drop = np.zeros(nd, bool); drop[rng.choice(nd, k, replace=False)] = True
        keep = ~drop
        lift = A / (A[:, keep].mean(1, keepdims=True) + 0.001)
        score = np.maximum(np.where((A >= A_MIN) & (lift >= LIFT_MIN), A, 0), struct_)
        key = score * np.log1p(np.maximum(lift, LIFT_MIN))
        new = set()
        for i in np.nonzero(keep)[0]:
            c = np.nonzero(score[:, i] > 0)[0]
            for l in sorted(c, key=lambda l: (-key[l, i], l))[:MAX_PER_DOC]:
                new.add((int(i), int(l)))
        b = {p for p in base if keep[p[0]]}
        ch.append(len(b ^ new) / max(len(b | new), 1))
    return {"docs_ge2": n2, "largest_leaf": leaf_share, "max_pair_jaccard_all": best, "max_pair_jaccard_leaf": best_leaf, "max_pair_jaccard_incl_parent_child": best_pc,
            "prefix16_via_ancestors": float(anc), "prefix16_direct": float(direct), "stability_mean": float(np.mean(ch)),
            "stability_max": float(np.max(ch)), "dropped_docs": int(k),
            "mean_labels_per_doc": float(np.mean([len(pd) for pd in per_doc])), "n_labels": nl, "n_parents": len(parents)}


def e3(corp, sc, labels, res, links):
    from sklearn.feature_extraction.text import TfidfVectorizer
    nd = corp.nd
    deg = collections.Counter(j for i, j, a in links)
    hub = {j for j, n in deg.items() if n > 0.10 * nd}
    rel = collections.defaultdict(set)
    for i, j, a in links:
        if j in hub:
            continue
        rel[i].add(j); rel[j].add(i)
    Q = sorted(i for i in rel if rel[i])
    idx = {L["id"]: i for i, L in enumerate(labels)}
    par = [idx[L["parent"]] if L["parent"] else None for L in labels]
    def lab_sets(prefix):
        out = []
        for pd in res["per_doc"]:
            s = set()
            for l, _ in pd:
                if prefix:
                    s.add(par[l] if par[l] is not None else l)
                else:
                    s.add(l)
            out.append(s)
        return out
    def jac_matrix(sets):
        r, c = [], []
        for i, s in enumerate(sets):
            for l in s:
                r.append(i); c.append(l)
        X = csr_matrix((np.ones(len(r), np.float32), (r, c)), shape=(nd, len(labels)))
        inter = (X @ X.T).toarray()
        n = np.asarray(X.sum(1)).ravel()
        return inter / np.maximum(n[:, None] + n[None, :] - inter, 1)
    J = jac_matrix(lab_sets(False)); Jp = jac_matrix(lab_sets(True))
    D = sc.docv.tocsr()
    Dn = D.multiply(1 / np.maximum(np.sqrt(np.asarray(D.multiply(D).sum(1)).ravel()), 1e-9)[:, None]).tocsr()
    S = (Dn @ Dn.T).toarray()
    tf = TfidfVectorizer(sublinear_tf=True, stop_words="english", min_df=2, token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z0-9]+\b")
    X = tf.fit_transform(corp.doc_text)
    T = (X @ X.T).toarray()
    rng = np.random.default_rng(SEED)
    jit = rng.random((nd, nd)) * 1e-6
    def z(M, q):
        r = np.delete(M[q], q)
        return (M[q] - r.mean()) / (r.std() + 1e-9)
    arms = {"labels (Jaccard)": lambda q: J[q] + jit[q], "labels (16-prefix Jaccard)": lambda q: Jp[q] + jit[q],
            "Shimmer doc-doc": lambda q: S[q], "TF-IDF doc-doc": lambda q: T[q]}
    def fz(*mats):
        return lambda q: sum(z(m, q) for m in mats)
    arms["z: labels + Shimmer"] = fz(J + jit, S)
    arms["z: labels + TF-IDF"] = fz(J + jit, T)
    arms["z: Shimmer + TF-IDF"] = fz(S, T)
    arms["z: labels + Shimmer + TF-IDF"] = fz(J + jit, S, T)
    arms["z: 16-prefix + Shimmer"] = fz(Jp + jit, S)
    arms["z: Shimmer + TF-IDF + 0.3 x labels"] = lambda q: z(S, q) + z(T, q) + 0.3 * z(J + jit, q)
    R = {}
    for name, f in arms.items():
        r = []
        for q in Q:
            s = np.array(f(q), float); s[q] = -1e9
            top = np.argpartition(-s, 10)[:10]
            r.append(len(set(top.tolist()) & rel[q]) / min(len(rel[q]), 10))
        R[name] = np.array(r)
    base_name = max(["Shimmer doc-doc", "TF-IDF doc-doc"], key=lambda k: R[k].mean())
    out = {"n_queries": len(Q), "n_links": sum(len(v) for v in rel.values()) // 2, "hubs_removed": len(hub),
           "baseline": base_name, "arms": {k: boot_ci(v) for k, v in R.items()}, "paired": {}}
    for k in R:
        if k != base_name:
            out["paired"][f"{k} - {base_name}"] = boot_ci(R[k] - R[base_name])
    out["paired"]["z: Shimmer + TF-IDF + 0.3 x labels - z: Shimmer + TF-IDF"] = boot_ci(
        R["z: Shimmer + TF-IDF + 0.3 x labels"] - R["z: Shimmer + TF-IDF"])
    out["paired"]["z: labels + Shimmer - Shimmer doc-doc"] = boot_ci(R["z: labels + Shimmer"] - R["Shimmer doc-doc"])
    out["paired"]["z: labels + Shimmer + TF-IDF - z: Shimmer + TF-IDF"] = boot_ci(
        R["z: labels + Shimmer + TF-IDF"] - R["z: Shimmer + TF-IDF"])
    return out


# ---------------------------------------------------------------------------------------------- review
def review(corp, sc, labels, res, out: Path, lj, n=30):
    rng = np.random.default_rng(SEED)
    pick = sorted(rng.choice(corp.nd, n, replace=False).tolist())
    e = htmllib.escape
    def tree_html():
        o = []
        for p in lj["tree"]:
            o.append(f"<details><summary><b>{e(p['name'])}</b> <i>{p['n']}</i></summary><ul>")
            for c in p["children"]:
                o.append(f"<li>{e(c['name'])} <i>{c['n']}</i></li>")
            o.append("</ul></details>")
        return "\n".join(o)
    cards = []
    for i in pick:
        d = corp.docs[i]
        rows = []
        for l, s in res["per_doc"][i]:
            L = labels[l]
            B, H, vi = res["evid"][l]
            variants_ = variants(L)
            ts = sc.tokens(variants_[int(vi[i])])
            toks = ", ".join(f"{sc.tok.id_to_token(t)}:{sc.doc.col(t)[i]:.2f}" for t in ts)
            how = []
            if res["lex"][l, i]:
                how.append(f"text A={res['A'][l, i]:.2f} lift={res['lift'][l, i]:.1f} via '{variants_[int(vi[i])]}'")
            if res["struct"][l, i]:
                how.append("district/tag")
            rows.append(f"<tr><td>{e(L['name'])}</td><td>{s:.2f}</td><td>{e('; '.join(how))}</td><td><code>{e(toks)}</code></td></tr>")
        cards.append(f"<section><h3><a href='{e(d['url'])}'>{e(d['title'])}</a></h3><small>{d['source']} / {e(str(d['section']))} / {d['kind']}</small>"
                     f"<table><tr><th>label</th><th>score</th><th>evidence</th><th>tokens fired (impact in doc)</th></tr>{''.join(rows)}</table></section>")
    page = f"""<!doctype html><meta charset=utf-8><title>Catalog review</title>
<style>body{{font:14px system-ui;max-width:1100px;margin:2em auto;padding:0 1em}}td,th{{padding:2px 8px;text-align:left;vertical-align:top}}
section{{border-top:1px solid #ccc;margin-top:1em}}code{{font-size:12px}}i{{color:#666}}</style>
<h1>Catalog review</h1><p>{lj['nLabels']} labels, {len(lj['tree'])} parents, {lj['nDocs']} documents. Counts are documents assigned (max {MAX_PER_DOC} labels each).</p>
<h2>Tree</h2>{tree_html()}<h2>{n} random documents</h2>{''.join(cards)}"""
    (out / "catalog-review.html").write_text(page)


# ---------------------------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["propose", "build", "eval", "review", "all"])
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--docs", required=True)
    ap.add_argument("--model", default="minishlab/shimmer")
    ap.add_argument("--labels", default=str(HERE / "labels.yml"))
    ap.add_argument("--tools", default=str(HERE.parent.parent / "data" / "tools.json"))
    ap.add_argument("--tags-threshold", type=float, default=0.65)
    ap.add_argument("--cache", help="corpus.py HTTP cache dir (page hrefs for links)")
    ap.add_argument("--clones", help="dir of repo clones (markdown links)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--build-id", default="dev")
    a = ap.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    from model2vec.sparse import SparseStaticModel
    model = SparseStaticModel.from_pretrained(a.model, force_download=False)
    corp = Corpus(Path(a.corpus), Path(a.docs))
    sc = Scorer(model, corp)
    tools = json.load(open(a.tools))
    tags = load_tags(tools, corp)
    print(f"[catalog] {corp.nd} docs, {len(corp.chunk_text)} chunks, tags for {len(tags)} pages", file=sys.stderr)
    links = []
    if a.cache or a.clones:
        links, seen = load_links(corp, Path(a.cache) if a.cache else None, Path(a.clones) if a.clones else None)
        print(f"[catalog] {len(links)} internal links ({seen} html pages read)", file=sys.stderr)
    if a.cmd == "propose":
        propose(corp, sc, links, tags, tools, out / "labels.proposed.yml")
        return
    labels = load_labels(Path(a.labels))
    res = assign(corp, sc, labels, tags or None, a.tags_threshold)
    lj = write_outputs(corp, labels, res, out, a.build_id)
    man = out / "manifest.json"
    if man.exists() and json.load(open(man))["nDocs"] != corp.nd:
        sys.exit(f"[catalog] {corp.nd} documents but the index has {json.load(open(man))['nDocs']}: ids would not align")
    if a.cmd in ("build", "all"):
        if tags:
            sn = res["snapped"]
            fr = collections.Counter(t for ts in tags.values() for t in ts)
            ok = sum(fr[t] for t, s in sn.items() if s[0] is not None)
            un = sorted(((fr[t], t, round(s[1], 2)) for t, s in sn.items() if s[0] is None), reverse=True)[:20]
            json.dump({"tag_instances": sum(fr.values()), "snapped": ok, "unsnapped_top20": un}, open(out / "tags-snap.json", "w"), indent=1)
    if a.cmd in ("eval", "all"):
        r = {"e1": e1(corp, sc, tools), "e4": e4(corp, labels, res)}
        if links:
            r["e3"] = e3(corp, sc, labels, res, links)
        if tags:
            import copy
            c2 = copy.copy(corp)
            tt = {i: ". ".join(ts) for i, ts in tags.items()}
            c2.doc_text = [t + ("\n\n" + tt[i] if i in tt else "") for i, t in enumerate(corp.doc_text)]
            c2.head_text = [t + (". " + tt[i] if i in tt else "") for i, t in enumerate(corp.head_text)]
            r["e1_with_tags"] = e1(c2, Scorer(model, c2), tools)
            res0 = assign(corp, sc, labels, None)
            r["e4_without_tags"] = e4(corp, labels, res0)
        json.dump(r, open(out / "eval.json", "w"), indent=1, default=float)
    if a.cmd in ("review", "all"):
        review(corp, sc, labels, res, out, lj)


if __name__ == "__main__":
    main()
