"""Build the bsky/post-search snapshot: every post in one Bluesky repo, with SparseUp v2 document vectors.

    python3 scripts/post-search/build.py SNAP_DIR [--model HF_DIR] [--did DID]

Reads SNAP_DIR/post-search.bin if present and re-encodes only records whose cid changed, so a daily run
encodes just the new posts. Writes SNAP_DIR/post-search.bin and SNAP_DIR/index.json.

The file is one self-describing blob, so a CDN can never pair parts of two builds:
    b"PSN1", u32 header length (LE), header JSON, then the sections the header locates (offset, length):
    posts   gzip(JSON list), one row per post, newest first:
            [rkey, createdAt, text, source, replyParentRkeyOrNull, facets, embed, cid, entities]
            facets = [[byteStart, byteEnd, uri]] (links and mentions), embed = short dict or null,
            entities = [[text, labelIndex]] from GLiNER (header "labels" names the indexes)
    vecs    gzip(u32 offsets[n+1] | u16 ids[total] | u8 vals[total] | f32 scale[n])
            doc i's terms are ids[off[i]:off[i+1]], weight = vals * scale[i]; folded SparseUp ids
    vocab   gzip(JSON {word: [term ids]}) for the ids the documents use (query lookup without the model)
    lsa     gzip(int8 [n x lsa_dims]) topic coordinates per post (lsa_section), x127, rows in post order
    senses  gzip(JSON {"senses": [[key, name, labelIndex, posts, nameKey, how]], "posts": [[sense index]],
                       "liked": [[sense index]], "aliases": {alias: nameKey}, "drop": [name or sense keys]})
            entities after the correction pass in entities.py (one list of sense indexes per post, then one per
            liked post: the senses are resolved over both)
    liked   gzip(JSON list), one row per post the account has liked, most recently liked first:
            [uri, createdAt, text, "bluesky", replyParentUriOrNull, facets, embed, cid, entities,
             [authorDid, authorHandle, authorDisplayName], likedAt]
            The text comes from the public AppView on every build, so a deleted post drops out the next day.
            Posts by the account itself (already in posts) and by authors who asked not to be shown to
            logged-out viewers (the !no-unauthenticated label) are left out.
    liked_vecs, liked_lsa   as vecs and lsa, for the liked rows (lsa projected into the posts' SVD basis,
            so the posts' topics stay what they were)
Also writes SNAP_DIR/entities-review.json: senses that scripts/post-search/entities.json does not settle yet.
Text indexed and encoded = the post text without the archive prefix, plus image alt text and the
link card's title and description.
"""
from __future__ import annotations

import gzip
import json
import re
import struct
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

DID = "did:plc:r2whjvupgfw55mllpksnombn"   # austegard.com
TOPK = 128
MODEL_ID = "Linkup-Platform/linkup-sparseup-embed-v2"
MODEL_REV = "7165075edb8c7e5e6d1125aa8a6a753d3c50c5d8"
NER_ID = "knowledgator/gliner-bi-base-v2.0"
NER_REV = "3fdae58db008a8b4e0a803a920ce9bf6566aceed"
NER_LABELS = ["person", "organization", "AI model", "software", "programming language", "product", "location", "event"]
NER_THRESHOLD = 0.5
NER_KEY = f"{NER_ID}@{NER_REV}:{','.join(NER_LABELS)}:{NER_THRESHOLD}"
PREFIX = re.compile(r"^(🐦|🐘) Archive(?: \(reply to (\S+)\))?:\s*")
UA = {"User-Agent": "austegard.com post-search build"}
APPVIEW = "https://public.api.bsky.app"


def get(url):
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001 - transient network errors, retried
            if attempt == 5:
                raise
            print(f"retry {url[:80]}: {e}", flush=True)
            time.sleep(5 * (attempt + 1))


def pds_of(did):
    doc = get(f"https://plc.directory/{did}")
    return next(s["serviceEndpoint"] for s in doc["service"] if s["id"] == "#atproto_pds")


def records(did, collection="app.bsky.feed.post", pds=None):
    pds = pds or pds_of(did)
    cur, out = None, []
    while True:
        url = f"{pds}/xrpc/com.atproto.repo.listRecords?repo={did}&collection={collection}&limit=100"
        d = get(url + (f"&cursor={cur}" if cur else ""))
        out += d["records"]
        cur = d.get("cursor")
        if not cur or not d["records"]:
            return out


def liked_posts(did):
    """-> [(like record, post view)], most recently liked first, for the posts the account has liked that the
    public AppView still serves. Leaves out the account's own posts and authors labelled !no-unauthenticated."""
    likes = records(did, "app.bsky.feed.like")
    likes.sort(key=lambda r: rkey(r["uri"]), reverse=True)
    seen, todo = set(), []
    for r in likes:
        uri = r["value"].get("subject", {}).get("uri", "")
        if "/app.bsky.feed.post/" in uri and not uri.startswith(f"at://{did}/") and uri not in seen:
            seen.add(uri)
            todo.append((r, uri))
    views = {}
    for j in range(0, len(todo), 25):
        q = "&".join("uris=" + urllib.request.quote(u, safe="") for _, u in todo[j:j + 25])
        for pv in get(f"{APPVIEW}/xrpc/app.bsky.feed.getPosts?{q}").get("posts", []):
            views[pv["uri"]] = pv
    hidden = lambda pv: any(lab.get("val") == "!no-unauthenticated" for lab in pv.get("author", {}).get("labels") or [])
    out = [(r, views[u]) for r, u in todo if u in views and not hidden(views[u])]
    print(f"{len(likes)} likes, {len(todo)} of posts by others, {len(out)} served", flush=True)
    return out


def rkey(uri):
    return uri.rsplit("/", 1)[-1]


def summarize_embed(e):
    """-> (compact dict for display, extra text for indexing)."""
    if not e:
        return None, ""
    t = e.get("$type", "")
    if t == "app.bsky.embed.recordWithMedia":
        a, ta = summarize_embed(e.get("media"))
        b, tb = summarize_embed(e.get("record"))
        return {**(a or {}), **(b or {})}, (ta + " " + tb).strip()
    if t == "app.bsky.embed.images":
        alts = [i.get("alt", "") for i in e.get("images", [])]
        return {"img": len(alts)}, " ".join(a for a in alts if a)
    if t == "app.bsky.embed.video":
        return {"video": 1}, e.get("alt", "") or ""
    if t == "app.bsky.embed.external":
        x = e.get("external", {})
        return {"link": x.get("uri"), "title": x.get("title", "")[:200]}, f"{x.get('title', '')} {x.get('description', '')}".strip()
    if t == "app.bsky.embed.record":
        return {"quote": e.get("record", {}).get("uri")}, ""
    return None, ""


def facets_of(v):
    out = []
    for f in v.get("facets") or []:
        ix = f.get("index", {})
        for feat in f.get("features", []):
            ft = feat.get("$type", "")
            if ft.endswith("#link"):
                out.append([ix.get("byteStart"), ix.get("byteEnd"), feat.get("uri")])
            elif ft.endswith("#mention"):
                out.append([ix.get("byteStart"), ix.get("byteEnd"), "at:" + feat.get("did", "")])
    return out


def classify(recs):
    """Source per rkey: twitter / mastodon by the archive prefix of the thread root, else bluesky."""
    by = {rkey(r["uri"]): r for r in recs}
    src = {}
    for k, r in by.items():
        v = r["value"]
        root = rkey(v["reply"]["root"]["uri"]) if v.get("reply") and v["reply"].get("root", {}).get("uri", "").startswith(f"at://{DID}/") else k
        m = PREFIX.match(by.get(root, r)["value"].get("text", "")) or PREFIX.match(v.get("text", ""))
        src[k] = {"🐦": "twitter", "🐘": "mastodon"}[m.group(1)] if m else "bluesky"
    return src


# Links in the indexed text (what SparseUp encodes, GLiNER tags and the page's BM25 indexes; the displayed text
# keeps them). Hashtag and mention links become the tag or handle, platform links (where a post was written, not
# what it is about) go, and any other link shrinks to its domain. Left whole, the Mastodon archive's tag links and
# the old tweets' photo links made "mastodon" and "twitter" the leading topics of their eras. search.js's
# normalizeLinks must match this exactly; TEXT_VERSION invalidates cached vectors and tags when it changes.
TEXT_VERSION = 2
TLDS = r"(?:com|org|net|io|ly|social|app|co|no|be|gl|me|us|uk|ai|dev|edu|gov|tv|fm|news|blog|info|de|se|dk|fr)"
LINK = re.compile(r"(?:https?://)?((?:[\w-]+\.)+" + TLDS + r")\b(/\S*)?", re.I)
PLATFORM = {"twitter.com", "x.com", "t.co", "mastodon.social", "files.mastodon.social", "bsky.app", "bsky.social",
            "fedi.simonwillison.net", "pbs.twimg.com", "instagram.com"}


def normalize_links(text):
    def one(m):
        domain, path = m.group(1).lower(), m.group(2) or ""
        if domain.startswith("www."):
            domain = domain[4:]
        tag = re.match(r"/tags/([\w]+)", path)
        if tag:
            return "#" + tag.group(1)
        who = re.match(r"/@(\w+)", path)
        if who:
            return "@" + who.group(1)
        return "" if domain in PLATFORM else domain
    return re.sub(r"[ \t]{2,}", " ", LINK.sub(one, text))


def index_text(text, extra):
    return normalize_links((PREFIX.sub("", text) + ("\n" + extra if extra else "")).strip()).strip()


def read_snapshot(path):
    """-> ({cid: (vector or None, entities or None)}, header or {}), for the posts and the liked posts."""
    if not path.exists():
        return {}, {}
    b = path.read_bytes()
    assert b[:4] == b"PSN1", "not a post-search snapshot"
    hl = struct.unpack("<I", b[4:8])[0]
    h = json.loads(b[8:8 + hl])
    base = 8 + hl
    sec = lambda name: gzip.decompress(b[base + h["sections"][name][0]: base + h["sections"][name][0] + h["sections"][name][1]])
    same_text = h.get("text_version") == TEXT_VERSION
    same_model, same_ner = same_text and h.get("model_rev") == MODEL_REV, same_text and h.get("ner") == NER_KEY
    out = {}
    for rows_name, vecs_name in (("posts", "vecs"), ("liked", "liked_vecs")):
        if rows_name not in h["sections"]:
            continue
        posts = json.loads(sec(rows_name))
        v = sec(vecs_name)
        n = len(posts)
        off = np.frombuffer(v, np.uint32, n + 1)
        tot = int(off[-1])
        ids = np.frombuffer(v, np.uint16, tot, 4 * (n + 1))
        vals = np.frombuffer(v, np.uint8, tot, 4 * (n + 1) + 2 * tot)
        scale = np.frombuffer(v, np.float32, n, 4 * (n + 1) + 3 * tot)
        out.update({p[7]: ((ids[off[i]:off[i + 1]].copy(), vals[off[i]:off[i + 1]].copy(), float(scale[i])) if same_model else None,
                           p[8] if same_ner and len(p) > 8 else None) for i, p in enumerate(posts)})
    return out, h


def tag(rows, texts, todo):
    """GLiNER entities for rows[i] (i in todo), written into rows[i][8] as [[text, labelIndex]]."""
    from gliner import GLiNER
    model = GLiNER.from_pretrained(NER_ID, revision=NER_REV)
    t1 = time.time()
    for j in range(0, len(todo), 32):
        batch = todo[j:j + 32]
        out = model.inference([texts[i][:2000] or " " for i in batch], NER_LABELS, threshold=NER_THRESHOLD, batch_size=32)
        for i, ents in zip(batch, out):
            seen, keep = set(), []
            for e in ents:
                key = (e["text"].strip(), e["label"])
                if key[0] and key not in seen:
                    seen.add(key)
                    keep.append([key[0], NER_LABELS.index(e["label"])])
            rows[i][8] = keep
        if j % 1024 == 0:
            print(f"tagged {j}/{len(todo)} ({time.time() - t1:.0f}s)", flush=True)
    print(f"tagged {len(todo)} in {time.time() - t1:.0f}s", flush=True)


def vocab_section(rows_vec, hf_dir):
    """{word: [term ids]} for every term id the documents use, so the page can look query words up among the
    documents' SparseUp terms without the model. Word = the token lowercased, without its word-start marker."""
    if hf_dir:
        path = Path(hf_dir) / "tokenizer.json"
    else:
        from huggingface_hub import hf_hub_download
        path = Path(hf_hub_download(MODEL_ID, "tokenizer.json", revision=MODEL_REV))
    tj = json.loads(path.read_text())
    tok = {i: s for s, i in tj["model"]["vocab"].items()}
    tok.update({a["id"]: a["content"] for a in tj.get("added_tokens", [])})
    used = sorted({int(i) for x in rows_vec for i in x[0]})
    out = {}
    for i in used:
        w = tok.get(i, "").replace("Ġ", " ").strip().lower()
        if w:
            out.setdefault(w, []).append(i)
    return out


LSA_DIMS = 100


def lsa_section(rows_vec, vocab, extra_vec=(), n_vocab=50400):
    """Dense topic coordinates per post for the page's clustering: the SparseUp vectors, IDF-weighted (terms in
    fewer than 3 posts and byte-level tokenizer pieces dropped), reduced by truncated SVD to LSA_DIMS and
    L2-normalised, as int8 (x127). k-means on the raw sparse vectors puts most posts in one cluster (short
    posts share few terms); on these it finds coherent subjects. extra_vec (the liked posts) is projected into
    the same basis without changing it. -> (int8 rows for rows_vec, int8 rows for extra_vec)."""
    from scipy.sparse import csr_matrix
    from sklearn.decomposition import TruncatedSVD
    from sklearn.preprocessing import normalize
    word = {}
    for w, ids_ in vocab.items():
        for i in ids_:
            word.setdefault(i, w)
    junk = re.compile(r"[\u00a0-\u00bf\u0100-\u024f]|^[^\w]")
    # Terms that come from link text rather than subject: twitter.com/i/web/status photo links on old tweets,
    # files.mastodon.social/.../original/... attachments, bsky.app/profile links. Left in, they make clusters of
    # "posts with that kind of link".
    url_terms = {"http", "https", "www", "com", "org", "net", "html", "htm", "status", "statuses", "web", "twitter",
                 "original", "files", "media", "attachments", "attachment", "mastodon", "social", "bsky", "app",
                 "profile", "tags", "users", "pic", "amp", "utm", "jpg", "png", "gif", "ly", "bit"}
    n = len(rows_vec)
    df = np.bincount(np.concatenate([x[0] for x in rows_vec]).astype(np.int64), minlength=n_vocab)
    idf = np.where(df >= 3, np.log(n / np.maximum(df, 1)), 0.0)
    for i in range(n_vocab):
        w = word.get(i, "")
        if idf[i] and (len(w) < 2 or junk.search(w) or w in url_terms):
            idf[i] = 0.0
    def matrix(vecs):
        r, c, d = [np.zeros(0, np.int64)], [np.zeros(0, np.int64)], [np.zeros(0)]
        for k, (ids_, vals, scale) in enumerate(vecs):
            ids_ = ids_.astype(np.int64)
            w = vals.astype(np.float64) * scale * idf[ids_]
            keep = w > 0
            r.append(np.full(int(keep.sum()), k)); c.append(ids_[keep]); d.append(w[keep])
        return normalize(csr_matrix((np.concatenate(d), (np.concatenate(r), np.concatenate(c))), shape=(len(vecs), n_vocab)))
    svd = TruncatedSVD(LSA_DIMS, random_state=1)
    Z = normalize(svd.fit_transform(matrix(rows_vec)))
    Ze = normalize(svd.transform(matrix(extra_vec))) if len(extra_vec) else np.zeros((0, LSA_DIMS))
    q = lambda z: np.clip(np.rint(z * 127), -127, 127).astype(np.int8)
    return q(Z), q(Ze)


def pack_vecs(rows_vec):
    off = np.zeros(len(rows_vec) + 1, np.uint32)
    off[1:] = np.cumsum([len(x[0]) for x in rows_vec])
    cat = lambda i, dt: np.concatenate([np.asarray(x[i]) for x in rows_vec] or [np.zeros(0)]).astype(dt).tobytes()
    return off.tobytes() + cat(0, "<u2") + cat(1, np.uint8) + np.array([x[2] for x in rows_vec], "<f4").tobytes()


def quantize(vec):
    nz = np.nonzero(vec)[0]
    if len(nz) > TOPK:
        nz = nz[np.argsort(-vec[nz], kind="stable")[:TOPK]]
    nz = np.sort(nz)
    w = vec[nz]
    mx = float(w.max()) if len(w) else 0.0
    scale = mx / 255 if mx > 0 else 0.0
    vals = np.clip(np.rint(w / scale), 1, 255).astype(np.uint8) if mx > 0 else np.zeros(0, np.uint8)
    return nz.astype(np.uint16), vals, scale


def main():
    args = sys.argv[1:]
    snap = Path(args[0])
    snap.mkdir(parents=True, exist_ok=True)
    hf_dir = args[args.index("--model") + 1] if "--model" in args else None
    did = args[args.index("--did") + 1] if "--did" in args else DID
    old, old_header = read_snapshot(snap / "post-search.bin")

    t0 = time.time()
    pds = pds_of(did)
    recs = records(did, pds=pds)
    print(f"{len(recs)} records in {time.time() - t0:.0f}s, {len(old)} vectors reusable", flush=True)
    likes = liked_posts(did)
    src = classify(recs)
    rows, todo, texts, rows_vec = [], [], [], []
    for r in recs:
        v = r["value"]
        k = rkey(r["uri"])
        disp, extra = summarize_embed(v.get("embed"))
        par = v.get("reply", {}).get("parent", {}).get("uri") if v.get("reply") else None
        par = rkey(par) if par and par.startswith(f"at://{did}/") else (par or None)
        prev_vec, prev_ents = old.get(r["cid"], (None, None))
        rows.append([k, v.get("createdAt", ""), v.get("text", ""), src[k], par, facets_of(v), disp, r["cid"], prev_ents])
        texts.append(index_text(v.get("text", ""), extra))
        if prev_vec is None:
            todo.append((len(rows) - 1, texts[-1]))
        rows_vec.append(prev_vec)
    n_own = len(rows)
    # Liked posts follow the account's own, through encoding, tagging and entity resolution; split off below.
    for like, pv in likes:
        v, a = pv.get("record", {}), pv.get("author", {})
        disp, extra = summarize_embed(v.get("embed"))
        par = v.get("reply", {}).get("parent", {}).get("uri") if v.get("reply") else None
        prev_vec, prev_ents = old.get(pv["cid"], (None, None))
        rows.append([pv["uri"], v.get("createdAt", ""), v.get("text", ""), "bluesky", par, facets_of(v), disp, pv["cid"], prev_ents,
                     [a.get("did", ""), a.get("handle", ""), a.get("displayName", "")], like["value"].get("createdAt", "")])
        texts.append(index_text(v.get("text", ""), extra))
        if prev_vec is None:
            todo.append((len(rows) - 1, texts[-1]))
        rows_vec.append(prev_vec)
    ref = None

    def model():
        nonlocal ref, hf_dir
        if ref is None:
            if not hf_dir:
                from huggingface_hub import snapshot_download
                hf_dir = snapshot_download(MODEL_ID, revision=MODEL_REV, allow_patterns=["*.json", "*.safetensors"])
            sys.path.insert(0, str(Path(__file__).parent))
            from sparseup_ref import Reference
            ref = Reference(hf_dir, threads=None)
        return ref

    if todo:
        ref = model()
        t1 = time.time()
        for j, (i, text) in enumerate(todo):
            vec = ref.encode([text or " "])[0].numpy()
            rows_vec[i] = quantize(vec)
            if j % 500 == 0:
                print(f"encoded {j}/{len(todo)} ({time.time() - t1:.0f}s)", flush=True)
        print(f"encoded {len(todo)} in {time.time() - t1:.0f}s", flush=True)
    ner_todo = [i for i, row in enumerate(rows) if row[8] is None]
    if ner_todo:
        tag(rows, texts, ner_todo)

    order = sorted(range(n_own), key=lambda i: rows[i][1], reverse=True) + list(range(n_own, len(rows)))
    rows = [rows[i] for i in order]
    rows_vec = [rows_vec[i] for i in order]
    texts = [texts[i] for i in order]

    # Entity correction (entities.py): label vectors are cached in the header, keyed by model and descriptions.
    sys.path.insert(0, str(Path(__file__).parent))
    import entities as E
    vocab = vocab_section(rows_vec, hf_dir)
    lv_key = f"{MODEL_REV}:" + json.dumps(E.LABEL_DESCRIPTIONS, sort_keys=True)
    cached = old_header.get("label_vecs", {})
    if cached.get("key") == lv_key:
        label_vecs = {lab: {int(i): w for i, w in pairs} for lab, pairs in cached["vecs"].items()}
    else:
        r = model()
        label_vecs = {}
        for lab, desc in E.LABEL_DESCRIPTIONS.items():
            v = r.encode([desc])[0].numpy()
            label_vecs[lab] = {int(i): float(v[i]) for i in np.nonzero(v)[0]}
    overrides = E.load_overrides(Path(__file__).parent / "entities.json")
    t2 = time.time()
    senses, post_senses, review = E.resolve(rows, rows_vec, texts, vocab, label_vecs, NER_LABELS, overrides)
    split = sum(1 for x in senses if x[0] != x[4])
    print(f"entities: {len(senses)} senses ({split} from split names), {len(review)} to review, {time.time() - t2:.0f}s", flush=True)
    liked, liked_vec, rows, rows_vec = rows[n_own:], rows_vec[n_own:], rows[:n_own], rows_vec[:n_own]
    lsa, liked_lsa = lsa_section(rows_vec, vocab, liked_vec)
    js = lambda x: gzip.compress(json.dumps(x, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0)
    sections = {"posts": js(rows),
                "vecs": gzip.compress(pack_vecs(rows_vec), 9, mtime=0),
                "vocab": js(vocab),
                "lsa": gzip.compress(lsa.tobytes(), 9, mtime=0),
                "senses": js({"senses": senses, "posts": post_senses[:n_own], "liked": post_senses[n_own:],
                              "aliases": {k: E.ent_key(v.get("name", k)) for k, v in overrides["aliases"].items()},
                              "drop": sorted(overrides["drop"])}),
                "liked": js(liked),
                "liked_vecs": gzip.compress(pack_vecs(liked_vec), 9, mtime=0),
                "liked_lsa": gzip.compress(liked_lsa.tobytes(), 9, mtime=0)}
    built = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    header = {"did": did, "n": len(rows), "built": built, "topk": TOPK, "model": MODEL_ID, "model_rev": MODEL_REV,
              "ner": NER_KEY, "labels": NER_LABELS, "lsa_dims": LSA_DIMS, "text_version": TEXT_VERSION,
              "label_vecs": {"key": lv_key, "vecs": {lab: [[i, round(w, 5)] for i, w in v.items()] for lab, v in label_vecs.items()}},
              "max_rkey": max(r[0] for r in rows), "n_liked": len(liked),
              "max_like_rkey": max((rkey(like["uri"]) for like, _ in likes), default=""), "sections": {}}
    o = 0
    for name, b in sections.items():
        header["sections"][name] = [o, len(b)]
        o += len(b)
    hb = json.dumps(header).encode()
    (snap / "post-search.bin").write_bytes(b"PSN1" + struct.pack("<I", len(hb)) + hb + b"".join(sections.values()))
    (snap / "entities-review.json").write_text(json.dumps({"built": built, "senses": review}, ensure_ascii=False, indent=1))
    counts = {s: sum(r[3] == s for r in rows) for s in ("bluesky", "mastodon", "twitter")}
    (snap / "index.json").write_text(json.dumps({"built": built, "n": len(rows), "liked": len(liked), "added": len(todo), "tagged": len(ner_todo), "sources": counts,
                                                 "bytes": (snap / "post-search.bin").stat().st_size}, indent=1))
    print(f"wrote {len(rows)} posts and {len(liked)} liked, {len(todo)} newly encoded, {(snap / 'post-search.bin').stat().st_size / 1e6:.2f} MB, {counts}")


if __name__ == "__main__":
    main()
