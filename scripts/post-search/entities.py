"""Entity correction for the post-search snapshot: deterministic, CPU only, no model beyond what build.py has.

GLiNER labels each mention on its own and is consistently wrong about some names ("Claude" comes out as a person
twice as often as an AI model). This pass decides per name instead, using every post that mentions it:

1. Group mentions by name (ent_key, the page's entKey rule), after the aliases in entities.json.
2. Split a name with several meanings: names with at least N_MIN posts are clustered on their posts' SparseUp
   vectors (cosine, average linkage, k = 2 or 3 kept only when its silhouette reaches SIL_MIN and every
   cluster has MIN_SENSE posts). The name's own terms are removed from the vectors first, so posts are
   compared by their context. Each cluster is a sense: "haiku#0", "haiku#1"; a name with one sense keeps
   its plain key.
3. Label each sense: 0.5 x (similarity of the sense's centroid to a one-line description of each label,
   encoded with SparseUp, rescaled so the mean label scores 0 and the best 1) + 0.5 x (GLiNER's votes for
   that label in the sense). Rescaling against the mean rather than dividing by the best label keeps a
   corpus-wide lean (every post here is near "AI model") from flattening the differences between labels:
   on entity-eval.json it scores 85/100 against 76/100 for dividing by the best (chosen on that same set).
4. Apply entities.json, which wins over steps 2-3: "aliases" {alias: {name, label}} merges an alias into a
   canonical name and fixes that name's label (an alias equal to its name just fixes the label), "drop"
   lists names or senses that are not named entities, "senses" {key#k: {name, label}} fixes one sense.
5. Return the senses, each post's senses, and a review list of senses entities.json does not cover yet.
"""
from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

N_MIN = 5          # posts a name needs before it is clustered
MIN_SENSE = 3      # posts every cluster needs
SIL_MIN = 0.10     # silhouette a split needs
REVIEW_MIN = 2     # posts a sense needs to go on the review list
REVIEW_MAX = 400   # senses on the review list, most posts first
SAMPLES = 5        # sample posts per reviewed sense

LABEL_DESCRIPTIONS = {
    "person": "person: a human being referred to by name, such as a writer, politician, scientist, friend or family member",
    "organization": "organization: a company, institution, agency, newspaper, university or team, such as Google, Anthropic, NASA or the New York Times",
    "AI model": "AI model: a large language model or AI system such as GPT-4, Claude, Gemini or Llama",
    "software": "software: an application, website, library, framework, browser, tool or operating system, such as Chrome, GitHub, jQuery or Windows",
    "programming language": "programming language: a language for writing code, such as Python, JavaScript, Rust or SQL",
    "product": "product: a physical device or commercial product, such as an iPhone, a bicycle, a car or a camera",
    "location": "location: a place such as a city, country, region, street or building, such as Oslo, Norway, Michigan or Paris",
    "event": "event: a named occurrence such as a conference, an election, a war, a holiday, a race or a product launch",
}


def ent_key(text: str) -> str:
    t = unicodedata.normalize("NFKC", text).lower()
    t = re.sub(r"^[@#]+", "", t)
    t = re.sub(r"['’]s$", "", t)
    return re.sub(r"\s+", " ", t).strip()


def load_overrides(path: Path) -> dict:
    o = json.loads(path.read_text()) if path.exists() else {}
    return {"aliases": {ent_key(k): v for k, v in o.get("aliases", {}).items()},
            "drop": {d if "#" in d else ent_key(d) for d in o.get("drop", [])},
            "senses": dict(o.get("senses", {}))}


def _dense(vecs, rows_idx, drop_ids):
    """Rows of L2-normalised weights over the union of the posts' term ids, minus drop_ids."""
    dims = sorted({int(i) for r in rows_idx for i in vecs[r][0]} - drop_ids)
    col = {d: j for j, d in enumerate(dims)}
    X = np.zeros((len(rows_idx), len(dims)), np.float32)
    for a, r in enumerate(rows_idx):
        ids, vals, scale = vecs[r]
        for i, v in zip(ids, vals):
            j = col.get(int(i))
            if j is not None:
                X[a, j] = v * scale
    n = np.linalg.norm(X, axis=1, keepdims=True)
    X = np.divide(X, n, out=np.zeros_like(X), where=n > 0)
    return X, col


SIM_MODE = "contrast"   # "max": similarity / best label's; "contrast": (similarity - mean) / (best - mean), floored at 0


def _normalise(sims):
    if sims.max() <= 0:
        return np.zeros_like(sims)
    if SIM_MODE == "contrast":
        m = sims.mean()
        return np.clip((sims - m) / (sims.max() - m), 0, None) if sims.max() > m else np.zeros_like(sims)
    return sims / sims.max()


def _cluster(X):
    """-> cluster index per row (0 = largest), or all zeros when no split holds up."""
    from scipy.cluster.hierarchy import fcluster, linkage
    from scipy.spatial.distance import squareform
    from sklearn.metrics import silhouette_score
    n = len(X)
    D = np.clip(1.0 - X @ X.T, 0.0, 2.0).astype(np.float64)
    np.fill_diagonal(D, 0.0)
    D = (D + D.T) / 2
    Z = linkage(squareform(D, checks=False), "average")
    best, best_sil = np.zeros(n, int), SIL_MIN
    for k in (2, 3):
        if n < k * MIN_SENSE:
            break
        lab = fcluster(Z, k, "maxclust")
        sizes = Counter(lab)
        if len(sizes) < k or min(sizes.values()) < MIN_SENSE:
            continue
        sil = silhouette_score(D, lab, metric="precomputed")
        if sil > best_sil:
            order = [c for c, _ in sorted(sizes.items(), key=lambda x: (-x[1], list(lab).index(x[0])))]
            best, best_sil = np.array([order.index(c) for c in lab]), sil
    return best


def resolve(rows, vecs, texts, vocab, label_vecs, labels, overrides):
    """rows[i][8] = GLiNER [[text, labelIndex]]; vecs[i] = (ids, vals, scale); texts[i] = indexed text;
    vocab = {word: [term ids]}; label_vecs[label] = {id: weight}.
    -> senses [[key, name, labelIndex, posts, nameKey, how]], post_senses [[sense index]], review [dict]."""
    aliases, drop, fixes = overrides["aliases"], overrides["drop"], overrides["senses"]
    posts, votes, surface = defaultdict(list), {}, defaultdict(Counter)
    for i, row in enumerate(rows):
        in_post = defaultdict(set)   # name -> GLiNER labels it got in this post
        for text, li in row[8] or []:
            k = ent_key(text)
            if len(k) < 2:
                continue
            if k in aliases:
                k = ent_key(aliases[k].get("name", k))
            if k in drop:
                continue
            in_post[k].add(li)
            surface[k][text] += 1
        for k, lis in in_post.items():
            posts[k].append(i)
            votes[(k, i)] = lis

    L = len(labels)
    lab_mat = {lab: label_vecs[lab] for lab in labels}
    lab_norm = {lab: float(np.sqrt(sum(w * w for w in v.values()))) or 1.0 for lab, v in lab_mat.items()}
    senses, post_senses, review = [], [[] for _ in rows], []
    name_fix = {ent_key(v.get("name", k)): v for k, v in aliases.items() if v.get("label")}

    for k in sorted(posts, key=lambda x: (-len(posts[x]), x)):
        idx = posts[k]
        name_ids = {int(i) for w in re.findall(r"[\w.+#-]+", k) for i in vocab.get(w, [])}
        X, col = _dense(vecs, idx, name_ids)
        assign = _cluster(X) if len(idx) >= N_MIN and X.shape[1] else np.zeros(len(idx), int)
        nk = int(assign.max()) + 1
        for c in range(nk):
            members = [idx[a] for a in range(len(idx)) if assign[a] == c]
            skey = k if nk == 1 else f"{k}#{c}"
            if skey in drop:
                continue
            cen = X[assign == c].mean(axis=0)
            cn = float(np.linalg.norm(cen)) or 1.0
            sims = np.array([sum(cen[col[i]] * w for i, w in lab_mat[lab].items() if i in col) / (cn * lab_norm[lab])
                             for lab in labels], np.float64)
            simn = _normalise(sims)
            v = Counter()
            for r in members:
                v.update({li: 1 for li in votes[(k, r)]})
            share = np.array([v[j] for j in range(L)], np.float64) / max(1, len(members))
            score = 0.5 * simn + 0.5 * share
            label, how = int(np.argmax(score)), "computed"
            name = surface[k].most_common(1)[0][0]
            fix = fixes.get(skey) or name_fix.get(k)
            if fix:
                name = fix.get("name", name)
                if fix.get("label") in labels:
                    label = labels.index(fix["label"])
                how = "override"
            si = len(senses)
            senses.append([skey, name, label, len(members), k, how])
            for r in members:
                post_senses[r].append(si)
            if how == "computed" and len(members) >= REVIEW_MIN:
                step = max(1, len(members) // SAMPLES)
                review.append({"key": skey, "name_key": k, "name": name, "posts": len(members), "label": labels[label],
                               "gliner": {labels[j]: int(v[j]) for j in range(L) if v[j]},
                               "label_similarity": {labels[j]: round(float(simn[j]), 3) for j in range(L)},
                               "samples": [texts[r][:300] for r in members[::step][:SAMPLES]]})
    review.sort(key=lambda r: -r["posts"])
    return senses, post_senses, review[:REVIEW_MAX]
