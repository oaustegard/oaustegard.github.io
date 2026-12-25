// Post Search: every post in one Bluesky repo, searched in the browser.
//
// Text BM25 answers at once from a snapshot (post-search.bin on the bsky-post-search-data branch, rebuilt daily by
// scripts/post-search/build.py). A second ranking, fused with it, scores the query's own SparseUp tokens against
// the documents' SparseUp vectors; it needs the tokenizer (3.6 MB) but no model. Hybrid is opt-in: it loads
// SparseUp v2 (151 MB, WebGPU, cached after the first time), encodes the query into weighted vocabulary terms,
// scores them against the documents' SparseUp vectors from the snapshot, and ranks by that score alone. Posts
// newer than the snapshot come straight from the PDS; they get BM25 at once and SparseUp vectors once the model
// is loaded.
//
// Three kinds of post can be searched, each with its own checkbox (in=mine,likes,saved; mine alone by default): the
// account's own posts, the posts it has liked (in the snapshot, with vectors and entities, plus likes since then
// from the PDS and the public AppView), and its saved posts (bookmarks), which are private and so are read in the
// browser after a Bluesky sign-in. A post can be of several kinds; idx.kind holds a bit per kind.

import { Timeline } from "./timeline.js";
import { Topics, denseRows } from "./topics.js";
import { BskyOAuth } from "/bsky/atproto-oauth.js";

const BUILD = "2026-12-25-1";
const DID = "did:plc:r2whjvupgfw55mllpksnombn";
const HANDLE = "austegard.com";
const DATA = new URLSearchParams(location.search).get("data")
  || "https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/bsky-post-search-data/post-search.bin";
const PACK = "https://model-packs.austegard.workers.dev/sparseup-v2/int8-v1/";
const TOKENIZERS = "https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@0.2.0/dist/tokenizers.mjs";   // as sparseup/sparseup.js
const SNAP_CACHE = "post-search-snap-v1", MODEL_CACHE = "post-search-model-v1";
const PAGE = 50, RRF_K = 60, ARM_DEPTH = 300;
const APPVIEW = "https://public.api.bsky.app";
const KIND = { mine: 1, likes: 2, saved: 4 }, KIND_NAMES = Object.keys(KIND);
const NO_CATCHUP = new URLSearchParams(location.search).get("catchup") === "0";   // tests: the snapshot alone

const $ = (id) => document.getElementById(id);
const R = globalThis.Relay ?? { log() {}, warn() {}, error() {} };
const t0 = performance.now();
const ms = () => Math.round(performance.now() - t0);
function status(msg, kind = "") { $("status").textContent = msg; $("status").className = kind; R.log(msg); }

// ---------- snapshot ----------

async function gunzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

async function loadSnapshot() {
  let cache = null, buf = null, from = "network";
  try { cache = await caches.open(SNAP_CACHE); } catch (e) { /* private mode */ }
  try {
    const r = await fetch(DATA, { cache: "no-cache" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    buf = await r.clone().arrayBuffer();
    cache?.put(DATA, r).catch(() => {});
  } catch (e) {
    const hit = await cache?.match(DATA);
    if (!hit) throw e;
    buf = await hit.arrayBuffer(); from = "cache";
    R.warn("snapshot from cache", { err: String(e) });
  }
  const b = new Uint8Array(buf);
  if (String.fromCharCode(...b.subarray(0, 4)) !== "PSN1") throw new Error("not a post-search snapshot");
  const hl = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + hl)));
  const sec = (name) => { const [o, n] = header.sections[name]; return b.subarray(8 + hl + o, 8 + hl + o + n); };
  const posts = JSON.parse(new TextDecoder().decode(await gunzip(sec("posts"))));
  R.log("snapshot", { n: posts.length, built: header.built, bytes: buf.byteLength, from, ms: ms() });
  const json = async (name) => header.sections[name] ? JSON.parse(new TextDecoder().decode(await gunzip(sec(name)))) : null;
  const lsa = header.sections.lsa ? new Int8Array((await gunzip(sec("lsa"))).buffer) : null;
  // Posts the account has liked (older snapshots have none).
  const liked = (await json("liked")) ?? [];
  const likedLsa = header.sections.liked_lsa ? new Int8Array((await gunzip(sec("liked_lsa"))).buffer) : null;
  return { header, posts, vecsGz: sec("vecs"), vocab: await json("vocab"), senses: await json("senses"), lsa,
           liked, likedVecsGz: header.sections.liked_vecs ? sec("liked_vecs") : null, likedLsa };
}

async function parseVecs(gz, n) {
  const v = await gunzip(gz);
  const off = new Uint32Array(v.buffer, 0, n + 1), tot = off[n];
  const ids = new Uint16Array(v.buffer.slice(4 * (n + 1), 4 * (n + 1) + 2 * tot));
  const vals = v.subarray(4 * (n + 1) + 2 * tot, 4 * (n + 1) + 3 * tot);
  const scale = new Float32Array(v.buffer.slice(4 * (n + 1) + 3 * tot, 4 * (n + 1) + 3 * tot + 4 * n));
  return { off, ids, vals, scale };
}

// ---------- posts newer than the snapshot, from the PDS ----------

const PREFIX = /^(🐦|🐘) Archive(?: \(reply to (\S+)\))?:\s*/u;

// Links in the indexed text, exactly as scripts/post-search/build.py's normalize_links (the vectors and tags were
// made from that text): tag and mention links become #tag and @handle, platform links go, others shrink to their
// domain. The displayed text keeps the links.
const TLDS = "(?:com|org|net|io|ly|social|app|co|no|be|gl|me|us|uk|ai|dev|edu|gov|tv|fm|news|blog|info|de|se|dk|fr)";
const LINK = new RegExp("(?:https?://)?((?:[\\p{L}\\p{N}_-]+\\.)+" + TLDS + ")(?![\\p{L}\\p{N}_])(/\\S*)?", "giu");
const PLATFORM = new Set(["twitter.com", "x.com", "t.co", "mastodon.social", "files.mastodon.social", "bsky.app", "bsky.social",
  "fedi.simonwillison.net", "pbs.twimg.com", "instagram.com"]);
function normalizeLinks(text) {
  return text.replace(LINK, (_, dom, path = "") => {
    let domain = dom.toLowerCase();
    if (domain.startsWith("www.")) domain = domain.slice(4);
    const tag = /^\/tags\/([\p{L}\p{N}_]+)/u.exec(path);
    if (tag) return "#" + tag[1];
    const who = /^\/@([\p{L}\p{N}_]+)/u.exec(path);
    if (who) return "@" + who[1];
    return PLATFORM.has(domain) ? "" : domain;
  }).replace(/[ \t]{2,}/g, " ");
}
const rkeyOf = (uri) => uri.split("/").pop();

async function pdsOf(did) {
  const d = await (await fetch(`https://plc.directory/${did}`)).json();
  return d.service.find((s) => s.id === "#atproto_pds").serviceEndpoint;
}

function rowOf(r, bySource) {
  const v = r.value, k = rkeyOf(r.uri);
  const par = v.reply?.parent?.uri, root = v.reply?.root?.uri;
  const m = PREFIX.exec(v.text ?? "");
  const rootSrc = root?.startsWith(`at://${DID}/`) ? bySource(rkeyOf(root)) : null;
  const src = m ? (m[1] === "🐦" ? "twitter" : "mastodon") : rootSrc ?? "bluesky";
  const facets = [];
  for (const f of v.facets ?? []) for (const ft of f.features ?? []) {
    if (ft.$type?.endsWith("#link")) facets.push([f.index.byteStart, f.index.byteEnd, ft.uri]);
    else if (ft.$type?.endsWith("#mention")) facets.push([f.index.byteStart, f.index.byteEnd, "at:" + ft.did]);
  }
  const e = v.embed, t = e?.$type ?? "";
  const media = t.endsWith("recordWithMedia") ? e.media : e, mt = media?.$type ?? "";
  const embed = mt.endsWith("images") ? { img: media.images.length } : mt.endsWith("video") ? { video: 1 }
    : mt.endsWith("external") ? { link: media.external.uri, title: media.external.title } : t.endsWith("record") ? { quote: e.record?.uri } : null;
  const extra = mt.endsWith("images") ? media.images.map((i) => i.alt ?? "").join(" ")
    : mt.endsWith("external") ? `${media.external.title ?? ""} ${media.external.description ?? ""}` : "";
  return { row: [k, v.createdAt ?? "", v.text ?? "", src, par ? (par.startsWith(`at://${DID}/`) ? rkeyOf(par) : par) : null, facets, embed, r.cid], extra };
}

// A post by someone else (liked or saved), from an AppView post view: the row has the full at:// uri in place
// of the rkey, the parent as a full uri, and the author as row[9] = [did, handle, display name].
function foreignRow(pv) {
  const { row, extra } = rowOf({ uri: pv.uri, cid: pv.cid, value: pv.record ?? {} }, () => null);
  row[0] = pv.uri; row[3] = "bluesky"; row[4] = pv.record?.reply?.parent?.uri ?? null; row[8] = null;
  row[9] = [pv.author?.did ?? "", pv.author?.handle ?? "", pv.author?.displayName ?? ""];
  return { row, extra };
}
const hiddenAuthor = (pv) => (pv.author?.labels ?? []).some((l) => l.val === "!no-unauthenticated");

// Likes made since the snapshot: the like records newer than its newest, then the posts from the public AppView.
async function catchUpLikes(maxRkey) {
  const pds = await pdsOf(DID);
  const uris = [];
  let cur = null;
  for (let page = 0; page < 10; page++) {
    const u = `${pds}/xrpc/com.atproto.repo.listRecords?repo=${DID}&collection=app.bsky.feed.like&limit=100` + (cur ? `&cursor=${cur}` : "");
    const d = await (await fetch(u)).json();
    let done = false;
    for (const r of d.records ?? []) {
      if (rkeyOf(r.uri) <= maxRkey) { done = true; break; }
      const s = r.value?.subject?.uri ?? "";
      if (s.includes("/app.bsky.feed.post/") && !s.startsWith(`at://${DID}/`)) uris.push(s);
    }
    cur = d.cursor;
    if (done || !cur) break;
  }
  const out = [];
  for (let i = 0; i < uris.length; i += 25) {
    const q = uris.slice(i, i + 25).map((u) => "uris=" + encodeURIComponent(u)).join("&");
    const d = await (await fetch(`${APPVIEW}/xrpc/app.bsky.feed.getPosts?${q}`)).json();
    for (const pv of d.posts ?? []) if (!hiddenAuthor(pv)) out.push(foreignRow(pv));
  }
  return out;
}

async function catchUp(maxRkey, bySource) {
  const pds = await pdsOf(DID);
  const out = [];
  let cur = null;
  for (let page = 0; page < 20; page++) {
    const u = `${pds}/xrpc/com.atproto.repo.listRecords?repo=${DID}&collection=app.bsky.feed.post&limit=100` + (cur ? `&cursor=${cur}` : "");
    const d = await (await fetch(u)).json();
    let done = false;
    for (const r of d.records ?? []) {
      if (rkeyOf(r.uri) <= maxRkey) { done = true; break; }
      out.push(rowOf(r, bySource));
    }
    cur = d.cursor;
    if (done || !cur) break;
  }
  return out;
}

// ---------- BM25 ----------

const STOP = new Set(("a an and are as at be but by for from has have he her his i if in into is it its me my no not of on or " +
  "our she so that the their them then there these they this to was we were what when which who will with you your").split(" "));

function stem(w) {   // Harman's S-stemmer: plurals only, so it never merges unrelated words
  if (w.length > 4 && w.endsWith("ies") && !/[ae]ies$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("es") && !/[aeo]es$/.test(w)) return w.slice(0, -1);
  if (w.length > 3 && w.endsWith("s") && !/[us]s$/.test(w)) return w.slice(0, -1);
  return w;
}
const WORD = /[\p{L}\p{N}]+/gu;
const words = (s) => (s.normalize("NFKC").toLowerCase().match(WORD) ?? []);
const terms = (s) => words(s).filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w))).map(stem);

class BM25 {
  constructor() { this.vocab = new Map(); this.post = []; this.len = []; this.text = []; this.k1 = 1.2; this.b = 0.75; }
  add(text) {
    const d = this.len.length, tf = new Map(), ts = terms(text);
    for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const [t, n] of tf) {
      let id = this.vocab.get(t);
      if (id === undefined) { id = this.post.length; this.vocab.set(t, id); this.post.push([]); }
      this.post[id].push(d, n);
    }
    this.len.push(ts.length); this.text.push(text.normalize("NFKC").toLowerCase());
    this.sorted = null;
    return d;
  }
  finish() { this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, this.len.length); }
  prefixTerms(p, cap = 40) {   // vocabulary terms starting with p, most frequent first
    this.sorted ??= [...this.vocab.keys()].sort();
    const s = this.sorted; let lo = 0, hi = s.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] < p) lo = m + 1; else hi = m; }
    const out = [];
    for (let i = lo; i < s.length && s[i].startsWith(p); i++) out.push(s[i]);
    return out.sort((a, b) => this.post[this.vocab.get(b)].length - this.post[this.vocab.get(a)].length).slice(0, cap);
  }
  // groups: [[term, ...]] — a doc's score for a group is its best term (so a prefix's expansions do not add up).
  score(groups) {
    const N = this.len.length, sc = new Float32Array(N), hit = new Uint8Array(N);
    groups.forEach((g, gi) => {
      const best = new Map();
      for (const t of g) {
        const id = this.vocab.get(t); if (id === undefined) continue;
        const p = this.post[id], df = p.length / 2, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        for (let i = 0; i < p.length; i += 2) {
          const d = p[i], f = p[i + 1];
          const s = idf * f * (this.k1 + 1) / (f + this.k1 * (1 - this.b + this.b * this.len[d] / this.avg));
          if (s > (best.get(d) ?? 0)) best.set(d, s);
        }
      }
      for (const [d, s] of best) { sc[d] += s; hit[d]++; }
    });
    return { sc, hit };
  }
}

// ---------- query parsing ----------

// +word: the post must contain the word; -word: it must not. Both are whole words (after the same plural
// stemming BM25 uses), in the text, image alt text or link card, and apply to every ranking. A +word still
// being typed counts as a prefix. "a phrase" must appear exactly.
function parseQuery(q, typing) {
  const phrases = [], neg = [], req = [];
  q = q.replace(/"([^"]+)"/g, (_, p) => { phrases.push(p.toLowerCase()); return " " + p + " "; });
  q = q.replace(/(^|\s)-([\p{L}\p{N}]+)/gu, (_, s, w) => { neg.push(stem(w.toLowerCase())); return s; });
  q = q.replace(/(^|\s)\+([\p{L}\p{N}]+)/gu, (_, s, w) => { req.push(w.toLowerCase()); return s + w; });
  const ws = words(q);
  const open = typing && ws.length && /[\p{L}\p{N}]$/u.test(q);   // still typing the last word: treat it as a prefix
  const groups = [];
  ws.forEach((w, i) => {
    const t = stem(w);
    if (open && i === ws.length - 1 && w.length >= 2) {
      const ex = idx.bm.prefixTerms(w);
      if (!ex.includes(t)) ex.unshift(t);
      groups.push(ex);
    } else if (!STOP.has(w) && (w.length > 1 || /\d/.test(w))) groups.push([t]);
  });
  // A required word still being typed matches as a prefix, so results do not blank out mid-word.
  const reqSets = req.map((w) => {
    const last = open && ws.length && ws[ws.length - 1] === w;
    return termDocs(last ? [stem(w), ...idx.bm.prefixTerms(w, 200)] : [stem(w)]);
  });
  return { groups, phrases, neg, reqSets, negSets: neg.map((t) => termDocs([t])), text: q.trim() };
}

function termDocs(terms) {   // posts whose BM25 tokens include any of terms
  const out = new Set();
  for (const t of terms) {
    const id = idx.bm.vocab.get(t);
    if (id === undefined) continue;
    const p = idx.bm.post[id];
    for (let i = 0; i < p.length; i += 2) out.add(p[i]);
  }
  return out;
}

// ---------- hybrid (SparseUp) ----------

let sp = null, spLoading = null, sparse = null;

// One engine call at a time: the WGSL engine reuses its buffers, so overlapping calls corrupt each other.
// Background encoding takes the lock per batch, so a query waits for at most one batch.
let gpuTail = Promise.resolve();
function onGpu(fn) {
  const run = gpuTail.then(fn, fn);
  gpuTail = run.catch(() => {});
  return run;
}

async function cachedFetch(url, onBytes) {
  url = String(url);
  let cache = null;
  try { cache = await caches.open(MODEL_CACHE); } catch (e) { /* private mode */ }
  const hit = await cache?.match(url);
  if (hit) { onBytes(Number(hit.headers.get("content-length")) || 0, true); return hit; }
  const r = await fetch(url);
  if (!r.ok || !r.body) return r;
  const reader = r.body.getReader(), chunks = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); onBytes(value.byteLength, false); }
  const blob = new Blob(chunks);
  const headers = { "content-type": r.headers.get("content-type") ?? "application/octet-stream", "content-length": String(blob.size) };
  cache?.put(url, new Response(blob, { headers })).catch((e) => R.warn("model cache put failed", { url, err: String(e) }));
  return new Response(blob, { headers });
}

function buildSparseIndex(segs) {
  // Inverted index over the snapshot's document vectors (the posts, then the liked posts: segs[i] = { v, base, n },
  // doc ids base..base+n-1): term id -> (doc, weight) postings.
  let maxId = 0, tot = 0;
  for (const { v: { ids } } of segs) { tot += ids.length; for (let i = 0; i < ids.length; i++) if (ids[i] > maxId) maxId = ids[i]; }
  const start = new Uint32Array(maxId + 2);
  for (const { v: { ids } } of segs) for (let i = 0; i < ids.length; i++) start[ids[i] + 1]++;
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const fill = start.slice(0, -1), doc = new Uint32Array(tot), w = new Float32Array(tot);
  for (const { v: { off, ids, vals, scale }, base, n } of segs) {
    for (let d = 0; d < n; d++) {
      for (let j = off[d]; j < off[d + 1]; j++) { const p = fill[ids[j]]++; doc[p] = base + d; w[p] = vals[j] * scale[d]; }
    }
  }
  return { start, doc, w, extra: new Map() };   // extra: doc -> {id: weight} for posts encoded in the browser
}

async function ensureModel() {
  if (sp) return sp;
  if (spLoading) return spLoading;
  spLoading = (async () => {
    if (!navigator.gpu) throw new Error("This browser has no WebGPU, which the hybrid encoder needs.");
    const tl = performance.now();
    let got = 0, fromCache = true;
    const tick = () => {
      setToggle("loading", `${(got / 1e6).toFixed(0)} of 151 MB${fromCache ? " (cached)" : ""}`);
      $("prog").style.width = `${Math.min(100, got / 1.51e6)}%`;
    };
    const timer = setInterval(tick, 250);
    try {
      const { loadSparseUp } = await import("./sparseup/sparseup.js");
      const model = await loadSparseUp(PACK, { maxSeqs: 16, maxTokens: 512, fetch: (u) => cachedFetch(u, (n, c) => { got += n; if (!c) fromCache = false; }) });
      await ensureSparse();
      R.log("model ready", { ms: Math.round(performance.now() - tl), mb: Math.round(got / 1e6), fromCache, adapter: model.info.adapter });
      const a = model.info.adapter ?? {};
      $("gpu").textContent = `SparseUp on ${[a.vendor, a.architecture].filter(Boolean).join(" ") || "WebGPU"}`;
      $("prog").style.width = "0";
      sp = model;
      // Posts newer than the snapshot get their vectors in the background; search again once they have them.
      encodeFresh(model).then((n) => { if (n) { R.log("fresh encoded", { n }); if ($("hybrid").checked) search(); } })
        .catch((e) => R.warn("fresh encode failed", { err: String(e) }));
      return model;
    } finally { clearInterval(timer); }
  })();
  try { return await spLoading; } catch (e) { spLoading = null; throw e; }
}

// Posts newer than the snapshot (and saved posts) have no vectors yet: encode them in the browser.
let freshBusy = null;
async function encodeFresh(model) {
  while (freshBusy) await freshBusy;   // one pass at a time (catch-up can add rows mid-pass)
  let done;
  freshBusy = new Promise((r) => (done = r));
  try { return await encodeFreshPass(model); } finally { freshBusy = null; done(); }
}

async function encodeFreshPass(model) {
  const todo = [];
  for (let d = idx.nVec; d < idx.rows.length; d++) if (!sparse.extra.has(d)) todo.push(d);
  for (let i = 0; i < todo.length; i += 16) {
    const batch = todo.slice(i, i + 16);
    const vecs = await onGpu(() => model.encode(batch.map((d) => idx.indexText[d].slice(0, 1500) || " "), "document", 128));
    batch.forEach((d, j) => sparse.extra.set(d, vecs[j]));
  }
  return todo.length;
}

async function sparseScores(q) {
  const [qv] = await onGpu(() => sp.encode([q], "query", 0));
  const N = idx.rows.length, sc = new Float32Array(N);
  const { start, doc, w, extra } = sparse;
  for (const k in qv) {
    const id = +k, qw = qv[k];
    if (id + 1 >= start.length) continue;
    for (let p = start[id]; p < start[id + 1]; p++) sc[doc[p]] += qw * w[p];
  }
  for (const [d, dv] of extra) for (const k in qv) if (k in dv) sc[d] += qv[k] * dv[k];
  return { sc, qv };
}

async function ensureSparse() {
  if (sparse) return;
  idx.segs = [{ v: await parseVecs(idx.vecsGz, idx.nSnap), base: 0, n: idx.nSnap }];
  if (idx.likedVecsGz && idx.nLiked) idx.segs.push({ v: await parseVecs(idx.likedVecsGz, idx.nLiked), base: idx.nSnap, n: idx.nLiked });
  sparse = buildSparseIndex(idx.segs);
}

// ---------- the query's own tokens against the SparseUp terms (no model) ----------
// Every post's SparseUp vector is a bag of weighted vocabulary terms, many of them words the post never uses.
// The query goes through SparseUp's tokenizer and each token counts once: a post's score is the sum of its
// weights on the query's tokens. It finds posts by their expansions with no model to run. On 1,000 posts with
// written queries it put the post in the top 10 for 96% of keyword queries and 74% of natural-language ones,
// against 76% and 45% for the BM25 lookup of whole query words in each post's 16 heaviest terms that it replaced
// (oaustegard/experiments, sparseup-static-query).
//
// The tokenizer is case-sensitive. The model's fold merges case variants that are both tokens ("apple" and
// "Apple" are one term), but "Musk" is one token and "musk" is the pieces "mus" and "k", which no Musk post
// carries. So a query word that the tokenizer splits and that the snapshot's vocab section knows (itself or
// its stem) uses the vocab's term ids in place of its pieces. For the 142 such words that 5 or more posts use,
// 65% of the top 10 contain the word, against 26% with the pieces.
//
// A split word the vocab section does not know ("bluesky" is "blues" and "ky") keeps its pieces, and they add
// to a post's score. But a post is ranked only if it matches another of the query's terms or carries every
// piece of one such word; otherwise a mistyped word, or one no post uses, returns hundreds of posts through
// pieces like "q" and "z". Random strings returned posts 100% of the time without this and 0.5% with it, at
// no change on the written queries.

let vocab = null, idWord = [];   // the snapshot's vocab section: word -> term ids (chip labels, split query words)

function setVocab(v) {
  vocab = new Map(Object.entries(v ?? {}));
  idWord = [];
  for (const [word, ids] of vocab) for (const id of ids) idWord[id] ??= word;
}

// The tokenizer and the fold (token id -> term id; SparseUp merges tokens that differ in case or leading space
// into one term). The fold is 50,370 u16, copied out of the model pack because the pack host has no range requests.
let qtok = null, qtokLoading = null;
function ensureTokens() {
  qtokLoading ??= (async () => {
    const tl = performance.now(), quiet = () => {};
    const get = (u, kind) => cachedFetch(u, quiet).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r[kind](); });
    const [manifest, tj, foldBuf, { Tokenizer }] = await Promise.all([
      get(new URL("manifest.json", PACK), "json"), get(new URL("tokenizer.json", PACK), "json"),
      fetch(new URL("./sparseup/fold.bin", import.meta.url)).then((r) => { if (!r.ok) throw new Error(`fold.bin: HTTP ${r.status}`); return r.arrayBuffer(); }),
      import(TOKENIZERS)]);
    const tok = new Tokenizer(tj, {}), fold = new Uint16Array(foldBuf);
    if (fold.length !== manifest.vocab) throw new Error(`fold.bin has ${fold.length} entries, the pack's vocabulary ${manifest.vocab}`);
    // As the model tokenizes a query (sparseup.js): a leading space, the "[Q]" prefix token, CLS ... SEP. The
    // prefix and the two special tokens are not part of the query.
    const dims = (text) => {
      if (manifest.add_prefix_space && !text.startsWith(" ")) text = " " + text;
      const ids = Array.from(tok.encode(manifest.query_prefix + text).ids).slice(0, 512);
      const out = new Set();
      ids.forEach((id, j) => { if (j !== 1 && id !== manifest.cls && id !== manifest.sep && id < fold.length) out.add(fold[id]); });
      return out;
    };
    // The term ids of one word's pieces, one entry per token.
    const pieces = (word) => Array.from(tok.encode(" " + word).ids).filter((id) => id !== manifest.cls && id !== manifest.sep && id < fold.length).map((id) => fold[id]);
    qtok = { dims, pieces };
    R.log("tokenizer ready", { ms: Math.round(performance.now() - tl) });
    return qtok;
  })();
  return qtokLoading;
}

function tokenScores(text) {
  const { start, doc, w, extra } = sparse;
  const N = idx.rows.length, sc = new Float32Array(N), qv = {};
  const dims = qtok.dims(text), whole = new Set(), groups = [];
  for (const word of new Set(words(text))) {
    const pc = qtok.pieces(word);
    if (pc.length < 2) continue;
    const t = stem(word), ids = [...(vocab?.get(word) ?? []), ...(t !== word ? vocab?.get(t) ?? [] : [])];
    for (const p of pc) dims.delete(p);
    if (ids.length) for (const id of ids) whole.add(id);
    else groups.push([...new Set(pc)]);
  }
  for (const id of whole) dims.add(id);
  const add = (id, cnt) => {
    if (!cnt) qv[id] = 1;   // the chips name whole terms, not the pieces of a word
    if (id + 1 < start.length) for (let p = start[id]; p < start[id + 1]; p++) { sc[doc[p]] += w[p]; if (cnt) cnt[doc[p]]++; }
    for (const [d, dv] of extra) if (id in dv) { sc[d] += dv[id]; if (cnt) cnt[d]++; }
  };
  for (const id of dims) add(id, null);
  if (groups.length) {
    const ok = new Uint8Array(N);
    for (let d = 0; d < N; d++) if (sc[d] > 0) ok[d] = 1;
    for (const g of groups) {
      const cnt = new Uint8Array(N);
      for (const id of g) add(id, cnt);
      for (let d = 0; d < N; d++) if (cnt[d] === g.length) ok[d] = 1;
    }
    for (let d = 0; d < N; d++) if (!ok[d]) sc[d] = 0;
  }
  return { sc, qv };
}

const tokenOf = (id) => (sp ? sp.token(id) : idWord[id] ?? "").trim().toLowerCase();

function docTermWeights(d) {   // {id: weight} for one document (for the expansion chips)
  if (sparse.extra.has(d)) return sparse.extra.get(d);
  const out = {};
  const seg = idx.segs.find((g) => d >= g.base && d < g.base + g.n);
  if (!seg) return out;
  const v = seg.v, i = d - seg.base;
  for (let j = v.off[i]; j < v.off[i + 1]; j++) out[v.ids[j]] = v.vals[j] * v.scale[i];
  return out;
}

// ---------- entities (GLiNER, tagged at build time) ----------

const entKey = (t) => t.normalize("NFKC").toLowerCase().replace(/^[@#]+/, "").replace(/['’]s$/, "").replace(/\s+/g, " ").trim();
// ents: key -> { name, label, docs: Set, nameKey }. A name with one sense is keyed by its name ("claude"); a name the
// build split into senses has one entry per sense ("haiku#0", "haiku#1") and nameSenses maps the name to them.
let ents = new Map(), efilt = [], nameSenses = new Map(), aliasOf = new Map(), dropped = new Set(), docEnts = [];

function indexEntities() {
  ents = new Map(); nameSenses = new Map(); docEnts = idx.rows.map(() => []);
  const S = idx.senses;
  const add = (key, name, label, nameKey, d) => {
    if (!ents.has(key)) ents.set(key, { name, label, docs: new Set(), nameKey });
    ents.get(key).docs.add(d);
    if (!docEnts[d].includes(key)) docEnts[d].push(key);
  };
  if (S) {   // corrected entities from the build (scripts/post-search/entities.py)
    aliasOf = new Map(Object.entries(S.aliases ?? {})); dropped = new Set(S.drop ?? []);
    for (const [key, , , , nameKey] of S.senses) if (key !== nameKey) nameSenses.set(nameKey, [...(nameSenses.get(nameKey) ?? []), key]);
    const fromSenses = (lists, base) => lists?.forEach((list, i) => {
      for (const si of list) { const [key, name, label, , nameKey] = S.senses[si]; add(key, name, label, nameKey, base + i); }
    });
    fromSenses(S.posts, 0);
    fromSenses(S.liked, idx.nSnap);
  }
  // Posts the snapshot has no corrected entities for (newer than it, or an old snapshot): GLiNER's tags,
  // mapped through the build's aliases; a split name goes to its largest sense.
  const names = new Map(), labels = new Map();
  for (let d = S ? idx.nVec : 0; d < idx.rows.length; d++) {
    for (const [text, li] of idx.rows[d][8] ?? []) {
      let k = entKey(text);
      k = aliasOf.get(k) ?? k;
      if (k.length < 2 || dropped.has(k)) continue;
      const key = nameSenses.get(k)?.[0] ?? k;
      const known = ents.get(key);
      add(key, known?.name ?? text, known?.label ?? li, k, d);
      if (!known) { names.set(key, (names.get(key) ?? new Map()).set(text, (names.get(key)?.get(text) ?? 0) + 1));
                    labels.set(key, (labels.get(key) ?? new Map()).set(li, (labels.get(key)?.get(li) ?? 0) + 1)); }
    }
  }
  for (const [k, m] of names) { const e = ents.get(k); e.name = [...m].sort((a, b) => b[1] - a[1])[0][0]; e.label = [...labels.get(k)].sort((a, b) => b[1] - a[1])[0][0]; }
}

// A filter key from the URL or a chip: a sense key, a name (all its senses), or an alias of either.
function entFilterKey(raw) {
  const k = entKey(raw);
  const base = k.replace(/#\d+$/, ""), suffix = k.slice(base.length);
  const canon = (aliasOf.get(base) ?? base) + suffix;
  return ents.has(canon) || nameSenses.has(canon) ? canon : null;
}

function entDocs(k) {
  if (ents.has(k)) return ents.get(k).docs;
  const out = new Set();
  for (const s of nameSenses.get(k) ?? []) for (const d of ents.get(s).docs) out.add(d);
  return out;
}

const entName = (k) => ents.get(k)?.name ?? ents.get(nameSenses.get(k)?.[0])?.name ?? k;

const labelName = (li) => idx.header?.labels?.[li] ?? "";

function entButton(k, n) {
  const e = ents.get(k);
  if (!e) return "";
  const sense = k !== e.nameKey ? ` <small>· ${esc(labelName(e.label))}</small>` : "";   // one of several senses
  return `<button type="button" class="ent l${+e.label}" data-ent="${esc(k)}" title="${esc(labelName(e.label))}${n ? ` · ${n} post${n > 1 ? "s" : ""}` : ""}">${esc(e.name)}${sense}${n ? ` <small>${n}</small>` : ""}</button>`;
}

function renderEntityPanel(docs) {
  const count = new Map();
  for (const d of docs) for (const k of docEnts[d] ?? []) if (!efilt.includes(k) && !efilt.includes(ents.get(k)?.nameKey)) count.set(k, (count.get(k) ?? 0) + 1);
  const top = [...count].filter(([, n]) => n > 1 || docs.length < 20).sort((a, b) => b[1] - a[1]).slice(0, 14);
  const kinds = activeKinds(), all = docs.length === idx.kind.filter((m) => m & kinds).length;
  $("ents").innerHTML = top.length ? `<span class="lab">${all ? "Most mentioned" : "Mentioned in these posts"}</span>${top.map(([k, n]) => entButton(k, n)).join("")}` : "";
  $("efilters").innerHTML = (tfilt >= 0 && topics ? `<button type="button" class="ent on topic" data-untopic="1" style="--c:${(([r, g, b]) => `rgb(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0})`)(topics.colorOf(tfilt))}" title="remove topic filter">topic: ${esc(topics.label(tfilt))} ×</button>` : "") + efilt.map((k) => `<button type="button" class="ent on l${+(ents.get(k)?.label ?? ents.get(nameSenses.get(k)?.[0])?.label)}" data-unent="${esc(k)}" title="remove filter">${esc(entName(k))} ×</button>`).join("");
}

// ---------- search ----------

// rows: the snapshot's posts (nSnap), its liked posts (nLiked; nVec = nSnap + nLiked rows have vectors), then rows
// added in the browser (posts and likes since the snapshot, saved posts). kind[d]: KIND bits; uriDoc: at:// uri -> d.
const idx = { rows: [], indexText: [], kind: [], uriDoc: new Map(), bm: new BM25(), nSnap: 0, nLiked: 0, nVec: 0,
              vecsGz: null, likedVecsGz: null, segs: [], header: null };
let seq = 0, shown = PAGE, last = null;

function rank(sc, keep) {
  const ids = [];
  for (let d = 0; d < sc.length; d++) if (sc[d] > 0 && keep(d)) ids.push(d);
  return ids.sort((a, b) => sc[b] - sc[a]);
}

function filters() {   // kind, source and entity filters; the date range is applied after the timeline is counted
  const src = $("src").value, kinds = activeKinds();
  const sets = efilt.map(entDocs);
  return (d) => (idx.kind[d] & kinds) && (src === "all" || idx.rows[d][3] === src) && sets.every((s) => s.has(d));
}

// ---------- kinds: my posts, liked, saved ----------

const kindBox = (k) => $(`k-${k}`);
function activeKinds() { let m = 0; for (const k of KIND_NAMES) if (kindBox(k).checked) m |= KIND[k]; return m; }
const kindsParam = (v) => { const ks = (v ?? "mine").split(",").map((k) => (k === "liked" ? "likes" : k)).filter((k) => k in KIND); return ks.length ? ks : ["mine"]; };

// ---------- topics ----------

let topics = null, tfilt = -1;

async function initTopics(p) {
  $("topics-box").hidden = false;
  topics = new Topics($("topics"), { onPick: (c) => { tfilt = tfilt === c ? -1 : c; topics.setPicked(tfilt); shown = PAGE; search(); } });
  topics.monthName = (m) => months[m];
  const k = Math.max(6, Math.min(40, +(p.get("k") ?? 16) || 16));
  topics.kInput.value = k; $("topics").querySelector(".tp-kv").textContent = k;
  topics.kInput.addEventListener("input", () => { $("topics").querySelector(".tp-kv").textContent = topics.kInput.value; });
  topics.kInput.addEventListener("change", () => recluster(+topics.kInput.value));
  await recluster(k, +(p.get("topic") ?? -1));
}

// Label each topic with the words its posts use far more than posts overall: share of the topic's posts that
// contain the word, times log(that share / the word's share of all posts).
const LABEL_SKIP = new Set("http https www com org net html htm php status amp ly bit gt lt quot rt via cc pic jpg png gif utm ref".split(" "));
// Words are taken from the post text with links removed, so link paths ("original", "status") do not label topics.
const URLISH = /https?:\/\/\S+|\b[\w.-]+\.(?:com|org|net|io|ly|social|app|co|no|be|gl|me|us|uk|ai|dev)\b\S*/gi;
let _labelPosts = null;
function labelPosts() {   // word -> posts using it (the snapshot's posts and liked posts)
  if (_labelPosts) return _labelPosts;
  const m = new Map();
  for (let d = 0; d < idx.nVec; d++) for (const t of new Set(terms(idx.indexText[d].replace(URLISH, " ")))) {
    let a = m.get(t); if (!a) m.set(t, (a = [])); a.push(d);
  }
  return (_labelPosts = m);
}
// One cluster always gathers everyday asides and replies whose subject lives elsewhere ("worst part of the book
// honestly"): it survives dropping common terms, replies to others and low-fit posts from the clustering, so it is
// a real group, and it is named for what it is. A topic counts as such when at least two of its three label words
// are conversational. (A lift threshold looked cleaner offline but did not separate it on the page's own labels.)
const CHATTER = new Set(("yeah yes yep nope thanks thank lol haha joke never really sure guess honestly people don mean " +
  "agree right though actually maybe probably pretty feel love hate wow damn sorry fun funny stupid seriously exactly " +
  "true wrong point said saying ever always nothing anything everything someone anyone kind bit lot").split(" "));
function topicLabels(assign, k, size) {
  // Rates are over the clustered posts (assign >= 0): the kinds shown when clustering, with a vector.
  let N = 0;
  for (let d = 0; d < assign.length; d++) if (assign[d] >= 0) N++;
  const best = Array.from({ length: k }, () => []), cnt = new Float32Array(k);
  for (const [term, docs] of labelPosts()) {
    if (term.length < 3 || /^\d+$/.test(term) || STOP.has(term) || LABEL_SKIP.has(term)) continue;
    let df = 0;
    cnt.fill(0);
    for (const d of docs) if (assign[d] >= 0) { df++; cnt[assign[d]]++; }
    if (df < 4) continue;
    for (let c = 0; c < k; c++) {
      if (cnt[c] < 3) continue;
      const fc = cnt[c] / size[c], fa = df / N, lift = fc / fa, sc = fc * Math.log(lift);
      if (sc <= 0) continue;
      const b = best[c];
      if (b.length < 3 || sc > b[b.length - 1][0]) { b.push([sc, term, lift]); b.sort((x, y) => y[0] - x[0]); b.length = Math.min(b.length, 3); }
    }
  }
  const generic = best.map((b) => !b.length || b.filter(([, t]) => CHATTER.has(t)).length >= 2);
  // Prefer named entities as labels (cleaner than words): up to two that the topic's posts mention at least 3
  // times and at 3x or more their rate over all posts, ranked like the words; words fill the rest.
  const entBest = Array.from({ length: k }, () => []);
  for (const [key, e] of ents) {
    let df = 0; cnt.fill(0);
    for (const d of e.docs) if (d < assign.length && assign[d] >= 0) { df++; cnt[assign[d]]++; }
    if (df < 4) continue;
    for (let c = 0; c < k; c++) {
      if (cnt[c] < 3) continue;
      const fc = cnt[c] / size[c], lift = fc / (df / N);
      if (lift < 3) continue;
      const b = entBest[c], sc = fc * Math.log(lift);
      if (b.length < 2 || sc > b[b.length - 1][0]) { b.push([sc, e.name]); b.sort((x, y) => y[0] - x[0]); b.length = Math.min(b.length, 2); }
    }
  }
  const labels = best.map((b, c) => {
    if (generic[c]) return b.map(([, t]) => t);   // a topic without a subject: its words say so, stray names do not
    const out = entBest[c].map(([, n]) => n), low = new Set(out.map((n) => n.toLowerCase()));
    for (const [, t] of b) { if (out.length === 3) break; if (![...low].some((n) => n.includes(t) || t.includes(n))) { out.push(t); low.add(t); } }
    return out;
  });
  return { labels, generic };
}

let rowsLSA = null, clusteredKinds = 0;
async function recluster(k, pick = -1) {
  if (!idx.lsa) return;
  if (!rowsLSA) {   // the posts' rows, then the liked posts' (projected into the same basis by the build)
    const dims = idx.header.lsa_dims, n = idx.likedLsa ? idx.nVec : idx.nSnap, q = new Int8Array(n * dims);
    q.set(idx.lsa.subarray(0, idx.nSnap * dims));
    if (idx.likedLsa) q.set(idx.likedLsa.subarray(0, idx.nLiked * dims), idx.nSnap * dims);
    rowsLSA = { ...denseRows(q, n, dims), n };
  }
  // Cluster only the kinds shown, so liked posts shape the topics only when they are searched.
  const kinds = clusteredKinds = activeKinds() & (KIND.mine | KIND.likes), ok = rowsLSA.ok.slice();
  let left = 0;
  for (let d = 0; d < rowsLSA.n; d++) if (!(idx.kind[d] & kinds)) ok[d] = 0; else left += ok[d];
  if (left < 3 * k) { search(); return; }   // saved posts alone have no topic rows
  const r = await topics.cluster({ ...rowsLSA, ok }, k, { labeler: topicLabels });
  R.log("topics", r);
  tfilt = pick >= 0 && pick < k ? pick : -1;
  topics.setPicked(tfilt);
  shown = PAGE;
  search();
}

// ---------- timeline ----------

const SOURCES = ["twitter", "mastodon", "bluesky"];
const SRC_COLOR = { twitter: "#4cb3f4", mastodon: "#8a63f2", bluesky: "#0a5bd6" };
let tl = null, months = [], m0 = 0;
const monthNo = (iso) => +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1);
const monthOf = (d) => monthNo(idx.rows[d][1]) - m0;

function initTimeline(p) {
  // Others' posts (liked) can carry any createdAt a client wrote: keep the span between 2006 and this month.
  const now = monthNo(new Date().toISOString()), all = idx.rows.map((r) => monthNo(r[1])).filter((m) => m >= 2006 * 12 && m <= now);
  m0 = Math.min(...all);
  const m1 = Math.max(monthNo(new Date().toISOString()), ...all);
  months = [];
  for (let m = m0; m <= m1; m++) months.push(`${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, "0")}`);
  tl = globalThis.postSearchTimeline = new Timeline($("timeline"), { months, colors: SOURCES.map((s) => SRC_COLOR[s]), onRange: () => { shown = PAGE; search(); },
    onBackend: (b) => { R.log("timeline", { backend: b }); if (!sp) $("gpu").textContent = b === "webgpu" ? "timeline drawn with WebGPU" : ""; } });
  const at = (v) => { const i = months.indexOf(v?.length === 4 ? v + "-01" : v); return i < 0 ? null : i; };
  const lo = at(p.get("from")), hiRaw = p.get("to"), hi = hiRaw?.length === 4 ? at(hiRaw + "-12") : at(hiRaw);
  tl.setRange(lo ?? 0, hi ?? months.length - 1);
}

function inRange() {
  if (!tl) return () => true;
  const [lo, hi] = tl.range;
  if (lo === 0 && hi === months.length - 1) return () => true;
  return (d) => { const m = monthOf(d); return m >= lo && m <= hi; };
}

// Count the matches for the timeline and the topics, and return them with the topic filter applied. The
// streamgraph counts every topic, so a picked one shows against the rest; the timeline counts the picked topic's
// posts. Neither applies the date window, so it can be widened again.
function countTimeline(docs) {
  topics?.update(docs, (d) => monthOf(d), months.length, tl?.range ?? [0, months.length - 1]);
  const tA = topics?.assign, kept = tfilt >= 0 && tA ? docs.filter((d) => tA[d] === tfilt) : docs;
  if (!tl) return kept;
  const c = new Float32Array(months.length * SOURCES.length);
  for (const d of kept) { const m = monthOf(d); if (m >= 0 && m < months.length) c[m * SOURCES.length + SOURCES.indexOf(idx.rows[d][3])]++; }
  tl.setCounts(c);
  return kept;
}

async function search({ typing = false } = {}) {
  const my = ++seq, q = $("q").value, ts = performance.now();
  const hybrid = $("hybrid").checked && !!sp;
  const keep0 = filters();
  syncUrl();
  if (!q.trim()) {
    if (!efilt.length && tfilt < 0) { renderEmpty(); return; }
    const sort = $("sort").value;
    let order = idx.rows.map((_, d) => d).filter(keep0)
      .sort((a, b) => (idx.rows[a][1] < idx.rows[b][1] ? -1 : 1) * (sort === "old" ? 1 : -1));
    order = countTimeline(order).filter(inRange());
    if (!typing) shown = PAGE;
    last = { order, info: { arm: sort === "old" ? "oldest first" : "newest first", terms: new Set() }, q };
    renderResults(order, last.info, performance.now() - ts);
    return;
  }
  const pq = parseQuery(q, typing);
  const keep = (d) => keep0(d)
    && pq.phrases.every((p) => idx.indexText[d].toLowerCase().includes(p))
    && pq.reqSets.every((set) => set.has(d)) && !pq.negSets.some((set) => set.has(d));
  const { sc, hit } = idx.bm.score(pq.groups);
  // Every query word should match (AND); fall back to the best partial matches when none match them all.
  let bmRank = rank(sc, (d) => keep(d) && hit[d] === pq.groups.length);
  let partial = false;
  if (!bmRank.length && pq.groups.length > 1) { bmRank = rank(sc, keep); partial = true; }
  if (!pq.groups.length && pq.phrases.length) bmRank = idx.rows.map((_, d) => d).filter(keep);
  let order = bmRank, info = { arm: "BM25", partial, qv: null, terms: new Set(pq.groups.flat()) };
  // Second ranking: the SparseUp encoder's query vector (Hybrid), else the query's own tokens against the posts'
  // SparseUp terms.
  let second = null;
  if (hybrid && pq.text) {
    const te = performance.now();
    second = await sparseScores(pq.text);
    info.encodeMs = performance.now() - te;
    if (my !== seq) return;
  } else if (sparse && qtok && pq.text) second = tokenScores(pq.text);
  if (second && hybrid) {
    // The encoder's ranking alone. Fused with BM25 by reciprocal rank, a post that shares no word with the query
    // drops out: every post both rankings list outscores one that only the encoder lists.
    const spRank = rank(second.sc, keep);
    const noVec = (d) => d >= idx.nVec && !sparse.extra.has(d);   // newer than the snapshot, not encoded yet
    const inBm = new Set(bmRank.slice(0, ARM_DEPTH)), inSp = new Set(spRank);
    order = spRank.length ? [...spRank, ...bmRank.filter(noVec)] : bmRank;
    info = { ...info, arm: `SparseUp (query encoded on the GPU in ${info.encodeMs.toFixed(0)} ms)`, qv: second.qv, inBm, inSp, hybrid };
    if (spRank.length) info.partial = false;
  } else if (second) {
    const spRank = rank(second.sc, keep).slice(0, ARM_DEPTH);
    const fused = new Map();
    bmRank.slice(0, ARM_DEPTH).forEach((d, r) => fused.set(d, (fused.get(d) ?? 0) + 1 / (RRF_K + r + 1)));
    spRank.forEach((d, r) => fused.set(d, (fused.get(d) ?? 0) + 1 / (RRF_K + r + 1)));
    const inBm = new Set(bmRank.slice(0, ARM_DEPTH)), inSp = new Set(spRank);
    order = [...fused.keys()].sort((a, b) => fused.get(b) - fused.get(a));
    info = { ...info, arm: "BM25 · text + SparseUp terms", qv: second.qv, inBm, inSp, hybrid };
    if (partial && order.length > bmRank.length) info.partial = false;
  }
  if (my !== seq) return;
  const sort = $("sort").value;
  if (sort !== "rel") order = [...order].sort((a, b) => (idx.rows[a][1] < idx.rows[b][1] ? -1 : 1) * (sort === "old" ? 1 : -1));
  order = countTimeline(order).filter(inRange());
  if (!typing) shown = PAGE;
  last = { order, info, q };
  renderResults(order, info, performance.now() - ts);
  R.log("search", { q: q.slice(0, 80), arm: info.arm, n: order.length, ms: Math.round(performance.now() - ts) });
}

// ---------- rendering ----------

const enc = new TextEncoder(), dec = new TextDecoder();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const postUrl = (row) => row[9] ? `https://bsky.app/profile/${row[9][0]}/post/${rkeyOf(row[0])}` : `https://bsky.app/profile/${HANDLE}/post/${row[0]}`;
// A link out of a post, which a stranger may have written: only web addresses become links, never javascript: ones.
const link = (href, html) => /^https?:\/\//i.test(href) ? `<a href="${esc(href)}" rel="noopener">${html}</a>` : html;

function highlight(s, terms) {
  if (!terms?.size) return esc(s);
  let out = "", i = 0;
  for (const m of s.matchAll(WORD)) {
    out += esc(s.slice(i, m.index));
    const w = m[0];
    out += terms.has(stem(w.normalize("NFKC").toLowerCase())) ? `<mark>${esc(w)}</mark>` : esc(w);
    i = m.index + w.length;
  }
  return out + esc(s.slice(i));
}

function renderText(row, terms) {
  // Text with link/mention facets as anchors; the archive prefix becomes a "reply to" line instead.
  let text = row[2];
  const m = PREFIX.exec(text);
  const cut = m ? enc.encode(m[0]).length : 0;
  const bytes = enc.encode(text);
  let html = "", pos = cut;
  const facets = row[5].filter((f) => f[0] >= cut).sort((a, b) => a[0] - b[0]);
  for (const [s, e, uri] of facets) {
    if (s < pos || e > bytes.length) continue;
    html += highlight(dec.decode(bytes.subarray(pos, s)), terms);
    const href = uri.startsWith("at:") ? `https://bsky.app/profile/${uri.slice(3)}` : uri;
    html += link(href, highlight(dec.decode(bytes.subarray(s, e)), terms));
    pos = e;
  }
  html += highlight(dec.decode(bytes.subarray(pos)), terms);
  const replyTo = m?.[2] ? `<div class="pmeta">↩ reply to ${link(m[2], esc(m[2].replace(/^https?:\/\//, "")))}</div>` : "";
  return replyTo + `<div class="ptext">${html}</div>`;
}

function embedLine(e) {
  if (!e) return "";
  const parts = [];
  if (e.img) parts.push(`📷 ${+e.img} image${e.img > 1 ? "s" : ""}`);
  if (e.video) parts.push("🎞 video");
  if (e.link) parts.push(`🔗 ${link(e.link, esc(e.title || e.link))}`);
  if (e.quote) parts.push(`❝ quotes <a href="https://bsky.app/profile/${esc(e.quote.split("/")[2])}/post/${esc(rkeyOf(e.quote))}" rel="noopener">a post</a>`);
  return `<div class="pmeta">${parts.join(" · ")}</div>`;
}

function chips(d, info) {
  if (!info.qv) return "";
  const dv = docTermWeights(d), lit = info.terms, out = [];
  for (const k in info.qv) if (k in dv) out.push([info.qv[k] * dv[k], tokenOf(+k)]);
  out.sort((a, b) => b[0] - a[0]);
  const seen = new Set(), list = [];
  for (const [, t] of out) { if (!t || seen.has(t)) continue; seen.add(t); list.push(t); if (list.length === 6) break; }
  if (!list.length) return "";
  return `<div class="chips">${list.map((t) => `<span class="${lit.has(stem(t)) ? "lit" : "exp"}" title="${lit.has(stem(t)) ? "query word" : "SparseUp expansion"}">${esc(t)}</span>`).join("")}</div>`;
}

function entLine(d) {
  const keys = docEnts[d] ?? [];
  return keys.length ? `<div class="ents">${keys.slice(0, 8).map((k) => entButton(k, 0)).join("")}</div>` : "";
}

const SRC = { bluesky: "Bluesky", mastodon: "Mastodon", twitter: "Twitter" };

function card(d, info) {
  const row = idx.rows[d];
  const date = row[1].slice(0, 10);
  const reply = row[4] ? `<span class="badge">${row[4].startsWith("at://") ? "reply" : "thread"}</span>` : "";
  const [ta, tb] = info.hybrid ? ["BM25", "SparseUp"] : ["text", "SparseUp terms"];
  const arms = info.inBm ? `<span class="badge arms" title="found by ${info.inBm.has(d) && info.inSp.has(d) ? `${ta} and ${tb}` : info.inBm.has(d) ? ta : tb}">${info.inBm.has(d) && info.inSp.has(d) ? "both" : info.inBm.has(d) ? `${ta} only` : `${tb} only`}</span>` : "";
  const who = row[9] ? `<a class="who" href="https://bsky.app/profile/${esc(row[9][0])}" rel="noopener" title="${esc(row[9][2] || row[9][1])}">@${esc(row[9][1] || row[9][0])}</a>` : "";
  const kind = (idx.kind[d] & KIND.likes ? `<span class="badge kind" title="a post you liked">♥ liked</span>` : "")
    + (idx.kind[d] & KIND.saved ? `<span class="badge kind" title="a post you saved">saved</span>` : "");
  return `<li class="post"><div class="pmeta"><a href="${esc(postUrl(row))}" rel="noopener" class="date">${esc(date)}</a>
    ${who}<span class="badge src-${esc(row[3])}">${SRC[row[3]]}</span>${kind}${reply}${arms}</div>
    ${renderText(row, info.terms)}${embedLine(row[6])}${chips(d, info)}${entLine(d)}</li>`;
}

function renderResults(order, info, took) {
  const n = order.length;
  const textHits = info.inBm ? order.filter((d) => info.inBm.has(d)).length : n;
  $("summary").textContent = !n ? "No posts match."
    : !textHits && info.inBm ? `No post uses these words; ${n.toLocaleString()} post${n === 1 ? "" : "s"} about them, found by ${info.hybrid ? "SparseUp" : "their SparseUp terms"} · ${took.toFixed(0)} ms`
    : `${n.toLocaleString()} post${n === 1 ? "" : "s"}${info.partial ? " match some of the words" : ""} · ${info.arm} · ${took.toFixed(0)} ms`;
  $("results").innerHTML = order.slice(0, shown).map((d) => card(d, info)).join("");
  $("more").hidden = n <= shown;
  renderEntityPanel(order);
}

function renderEmpty() {
  const md = new Date().toISOString().slice(5, 10), keep0 = filters(), within = inRange();
  const base = countTimeline(idx.rows.map((_, d) => d).filter(keep0));
  const keep = (d) => within(d);
  const narrowed = tl && (tl.range[0] > 0 || tl.range[1] < months.length - 1);
  const today = narrowed ? [] : base.filter((d) => idx.rows[d][1].slice(5, 10) === md && !idx.rows[d][1].startsWith(new Date().getFullYear()));
  const recent = base.filter(keep).sort((a, b) => (idx.rows[a][1] < idx.rows[b][1] ? 1 : -1)).slice(0, 20);
  const info = { terms: new Set() };
  $("summary").textContent = "";
  $("results").innerHTML = (today.length ? `<h2>On this day</h2>${today.map((d) => card(d, info)).join("")}` : "")
    + `<h2>${narrowed ? `Newest from ${months[tl.range[0]]} to ${months[tl.range[1]]}` : "Newest"}</h2>${recent.map((d) => card(d, info)).join("")}`;
  $("more").hidden = true;
  renderEntityPanel(base.filter(keep));
}

// ---------- controls ----------

function syncUrl() {
  const p = new URLSearchParams();
  if ($("q").value) p.set("q", $("q").value);
  if ($("hybrid").checked) p.set("hybrid", "1");
  if ($("sort").value !== "rel") p.set("sort", $("sort").value);
  if ($("src").value !== "all") p.set("src", $("src").value);
  const kinds = KIND_NAMES.filter((k) => kindBox(k).checked);
  if (kinds.join() !== "mine") p.set("in", kinds.join());
  for (const k of efilt) p.append("e", k);
  if (tl && tl.range[0] > 0) p.set("from", months[tl.range[0]]);
  if (tl && tl.range[1] < months.length - 1) p.set("to", months[tl.range[1]]);
  if (topics?.k && topics.k !== 16) p.set("k", topics.k);
  if (tfilt >= 0) p.set("topic", tfilt);
  for (const k of ["data", "log"]) { const v = new URLSearchParams(location.search).get(k); if (v) p.set(k, v); }
  history.replaceState(null, "", p.toString() ? "?" + p.toString().replace(/%2C/g, ",") : location.pathname);
}

function setToggle(state, note = "") {
  const lab = $("hybrid-note");
  lab.textContent = state === "loading" ? `loading model… ${note}` : state === "ready" ? "SparseUp ready" : state === "error" ? note : "";
  lab.className = state;
}

async function onHybrid() {
  syncUrl();
  if (!$("hybrid").checked) { setToggle("off"); search(); return; }
  try {
    setToggle("loading", "");
    await ensureModel();
    setToggle("ready");
    search();
  } catch (e) {
    $("hybrid").checked = false; syncUrl();
    setToggle("error", String(e.message ?? e));
    R.error("hybrid failed", { err: String(e.stack ?? e) });
  }
}

let typeTimer = null;
function onType(ev) {
  clearTimeout(typeTimer);
  const q = $("q").value;
  // Search at a word end at once, otherwise after a 150 ms pause (the last word then counts as a prefix);
  // the newest query wins.
  if (/\s$/.test(q) || ev.inputType === "insertFromPaste") search({ typing: false });
  else typeTimer = setTimeout(() => search({ typing: true }), 150);
}

async function checkBuild() {
  try {
    const b = (await (await fetch("build.json", { cache: "no-store" })).json()).build;
    if (b && b !== BUILD && sessionStorage.getItem("post-search:reloaded") !== b) {
      sessionStorage.setItem("post-search:reloaded", b);
      location.reload();
    }
  } catch (e) { /* offline */ }
}

// Add a row of the given kind; a post already listed (by its at:// uri) only gains the kind. -> true when added.
function addRow(row, extra = "", kind = KIND.mine) {
  const uri = row[9] ? row[0] : `at://${DID}/app.bsky.feed.post/${row[0]}`, have = idx.uriDoc.get(uri);
  if (have !== undefined) { idx.kind[have] |= kind; return false; }
  idx.uriDoc.set(uri, idx.rows.length);
  idx.rows.push(row); idx.kind.push(kind);
  const t = normalizeLinks((row[2].replace(PREFIX, "") + (extra ? "\n" + extra : "")).trim()).trim();
  idx.indexText.push(t);
  idx.bm.add(t + (row[6]?.title ? " " + row[6].title : ""));
  return true;
}

// After rows were added in the browser: refresh the index, the entities and the vectors, then search again.
function rowsAdded() {
  idx.bm.finish();
  indexEntities();
  if (sp) encodeFresh(sp).then(() => $("hybrid").checked && search());
  updateCounts();
  if ($("q").value || efilt.length || tfilt >= 0) search(); else renderEmpty();
}

// ---------- liked posts since the snapshot ----------

let likesFresh = null;
function ensureLikesFresh() {
  if (likesFresh || idx.header?.max_like_rkey === undefined || NO_CATCHUP) return;
  likesFresh = catchUpLikes(idx.header.max_like_rkey).then((rows) => {
    let n = 0;
    for (const { row, extra } of rows) if (addRow(row, extra, KIND.likes)) n++;
    R.log("likes catch-up", { fresh: rows.length, added: n });
    if (rows.length) rowsAdded();
  }).catch((e) => R.warn("likes catch-up failed", { err: String(e) }));
}

// ---------- saved posts (bookmarks: private, so read after a Bluesky sign-in) ----------

const auth = new BskyOAuth({ onStatus: (t) => savedNote(t, "loading") });
let savedState = null;   // null, "loading", "ready" or "signin"

function savedNote(text, kind = "", signIn = false) {
  const el = $("saved-note");
  el.className = kind;
  el.textContent = text;
  if (signIn) {
    let last = null;
    try { last = JSON.parse(localStorage.getItem(`bsky-oauth:${location.pathname}:lastHandle`)); } catch (e) { /* none */ }
    el.insertAdjacentHTML("beforeend", ` <input id="saved-handle" size="14" aria-label="Bluesky handle" value="${esc(last || HANDLE)}"> <button type="button" id="saved-signin">Sign in to Bluesky</button>`);
  }
}

async function loadSaved(res) {
  if (savedState === "ready" || savedState === "loading") return;
  savedState = "loading";
  savedNote("loading saved posts…", "loading");
  try {
    if (res === undefined) res = await auth.init();
    if (!res) {
      savedState = "signin";
      savedNote(auth.stale ? "Sign in again: this browser holds an older sign-in." : "Saved posts are private:", "", true);
      return;
    }
    const n = await fetchSaved(res.session);
    savedState = "ready";
    savedNote(`${n.toLocaleString()} saved by @${res.handle}`, "ready");
    R.log("saved loaded", { n });
    rowsAdded();
  } catch (e) {
    R.warn("saved failed", { err: String(e.stack ?? e), status: e.status });
    if (e.status === 401 || e.status === 403) {   // a sign-in made before this page asked to read saved posts
      savedState = "signin";
      savedNote("Sign in again to let this page read your saved posts:", "", true);
    } else { savedState = null; savedNote(String(e.message ?? e), "error"); }
  }
}

async function fetchSaved(session) {
  let cur = null, n = 0;
  for (let page = 0; page < 50; page++) {
    const r = await session.fetchHandler(`/xrpc/app.bsky.bookmark.getBookmarks?limit=100${cur ? `&cursor=${encodeURIComponent(cur)}` : ""}`,
      { headers: { "atproto-proxy": "did:web:api.bsky.app#bsky_appview" } });
    if (!r.ok) {
      const e = new Error(`Could not read saved posts: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
      e.status = r.status;
      throw e;
    }
    const d = await r.json();
    for (const b of d.bookmarks ?? []) {
      const pv = b.item;
      if (!pv?.record || !pv.author) continue;   // deleted, or blocked
      n++;
      const own = idx.uriDoc.get(pv.uri);
      if (own !== undefined) { idx.kind[own] |= KIND.saved; continue; }
      const { row, extra } = foreignRow(pv);
      addRow(row, extra, KIND.saved);
    }
    cur = d.cursor;
    if (!cur || !d.bookmarks?.length) break;
  }
  return n;
}

async function onKinds(ev) {
  if (!activeKinds()) { ev.target.checked = true; return; }   // keep at least one kind
  syncUrl();
  if (kindBox("likes").checked) ensureLikesFresh();
  if (kindBox("saved").checked) loadSaved();
  else if (savedState !== "ready" && savedState !== "loading") { savedState = null; savedNote(""); }
  shown = PAGE;
  updateCounts();
  if (topics && clusteredKinds !== (activeKinds() & (KIND.mine | KIND.likes))) recluster(topics.k, -1);
  else if ($("q").value || efilt.length || tfilt >= 0) search(); else renderEmpty();
}

async function main() {
  globalThis.Relay?.start?.({ page: "post-search", build: BUILD });
  checkBuild();
  // On the load that returns from a Bluesky sign-in, the page's own address (with its in=saved) comes back
  // through auth.url, and auth.init() has to read the sign-in result before syncUrl replaces the address.
  const authP = auth.callback ? auth.init().catch((e) => { R.warn("sign-in failed", { err: String(e) }); savedNote(String(e.message ?? e), "error"); return null; }) : undefined;
  const p = auth.url.searchParams;
  $("q").value = p.get("q") ?? "";
  $("sort").value = p.get("sort") ?? "rel";
  $("src").value = p.get("src") ?? "all";
  const kinds = kindsParam(p.get("in"));
  for (const k of KIND_NAMES) kindBox(k).checked = kinds.includes(k);
  if (!navigator.gpu) { $("hybrid").disabled = true; setToggle("error", "needs WebGPU"); }
  status("Loading the snapshot…");
  const snap = await loadSnapshot();
  const authRes = authP === undefined ? undefined : await authP;
  idx.header = snap.header; idx.vecsGz = snap.vecsGz; idx.nSnap = snap.posts.length; idx.senses = snap.senses; idx.lsa = snap.lsa;
  idx.likedVecsGz = snap.likedVecsGz; idx.likedLsa = snap.likedLsa;
  idx.nLiked = snap.likedVecsGz ? snap.liked.length : 0; idx.nVec = idx.nSnap + idx.nLiked;
  if (snap.vocab) setVocab(snap.vocab);
  await ensureSparse();
  // The token ranking joins when the tokenizer has loaded; until then text BM25 answers alone.
  ensureTokens().then(() => { if ($("q").value.trim() && !($("hybrid").checked && sp)) search(); })
    .catch((e) => R.warn("tokenizer failed", { err: String(e.stack ?? e) }));
  const srcOf = new Map(snap.posts.map((r) => [r[0], r[3]]));
  const add = (row, extra = "") => addRow(row, extra, KIND.mine);
  // Snapshot rows go in by position (their vectors, senses and topic rows are in the same order), never merged.
  const place = (row, kind) => { idx.uriDoc.delete(row[9] ? row[0] : `at://${DID}/app.bsky.feed.post/${row[0]}`); addRow(row, "", kind); };
  for (const row of snap.posts) place(row, KIND.mine);
  for (const row of snap.liked.slice(0, idx.nLiked)) place(row, KIND.likes);
  idx.bm.finish();
  if (!snap.likedVecsGz) { kindBox("likes").disabled = true; $("k-likes").parentElement.title = "This snapshot has no liked posts yet."; }
  indexEntities();
  efilt = p.getAll("e").map(entFilterKey).filter(Boolean);
  initTimeline(p);
  if (idx.lsa) setTimeout(() => initTopics(p).catch((e) => R.warn("topics failed", { err: String(e.stack ?? e) })), 0);
  const built = new Date(snap.header.built);
  status(`${idx.nSnap.toLocaleString()} posts${idx.nLiked ? ` and ${idx.nLiked.toLocaleString()} liked` : ""}, snapshot of ${built.toLocaleDateString()}`);
  if (p.get("q") || efilt.length) search();
  else renderEmpty();
  // Hybrid asked for by the URL: BM25 above already answered; re-rank when the model is ready.
  if (p.get("hybrid") === "1" && navigator.gpu) { $("hybrid").checked = true; onHybrid(); }
  if (kinds.includes("saved")) loadSaved(authRes);
  if (kinds.includes("likes")) ensureLikesFresh();

  if (NO_CATCHUP) { updateCounts(); return; }
  try {
    const fresh = await catchUp(snap.header.max_rkey, (k) => srcOf.get(k));
    if (fresh.length) {
      // Appended after the snapshot rows, so snapshot doc ids (and the sparse index) stay as they are.
      for (const { row, extra } of fresh) add(row, extra);
      status(`${(idx.nSnap + fresh.length).toLocaleString()} posts (${fresh.length} since the snapshot of ${built.toLocaleDateString()})`);
      R.log("catch-up", { fresh: fresh.length });
      rowsAdded();
    }
  } catch (e) { R.warn("catch-up failed", { err: String(e) }); }
  updateCounts();
}

function updateCounts() {
  const c = { bluesky: 0, mastodon: 0, twitter: 0 }, yr = { bluesky: [], mastodon: [], twitter: [] };
  let liked = 0, saved = 0;
  idx.rows.forEach((r, d) => {
    const m = idx.kind[d];
    if (m & KIND.mine) { c[r[3]]++; yr[r[3]].push(r[1].slice(0, 4)); }
    if (m & KIND.likes) liked++;
    if (m & KIND.saved) saved++;
  });
  const years = (s) => { const ys = yr[s].sort(); return ys.length ? `${ys[0]}–${ys.at(-1)}` : ""; };
  const mine = Object.entries(c).filter(([, n]) => n).map(([s, n]) => `${n.toLocaleString()} ${SRC[s]} (${years(s)})`);
  if (liked) mine.push(`${liked.toLocaleString()} liked`);
  if (saved) mine.push(`${saved.toLocaleString()} saved`);
  $("counts").textContent = mine.join(" · ");
}

$("q").addEventListener("input", onType);
$("form").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(typeTimer); search(); });
$("hybrid").addEventListener("change", onHybrid);
$("sort").addEventListener("change", () => search());
$("src").addEventListener("change", () => search());
for (const k of KIND_NAMES) kindBox(k).addEventListener("change", onKinds);
document.addEventListener("click", (ev) => {
  if (ev.target.id !== "saved-signin") return;
  auth.signIn($("saved-handle").value, { intent: "saved" }).catch((e) => savedNote(String(e.message ?? e), "error", true));
});
document.addEventListener("click", (ev) => {
  if (ev.target.closest("[data-untopic]")) { tfilt = -1; topics?.setPicked(-1); search(); return; }
  const add = ev.target.closest("[data-ent]"), rm = ev.target.closest("[data-unent]");
  if (!add && !rm) return;
  ev.preventDefault();
  if (add && !efilt.includes(add.dataset.ent)) efilt.push(add.dataset.ent);
  if (rm) efilt = efilt.filter((k) => k !== rm.dataset.unent);
  search();
  window.scrollTo({ top: 0 });
});
$("more").addEventListener("click", () => { shown += PAGE; if (last) renderResults(last.order, last.info, 0); });
main().catch((e) => { status(`Could not load: ${e.message ?? e}`, "bad"); R.error("load failed", { err: String(e.stack ?? e) }); });
