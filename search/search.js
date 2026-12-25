// Shimmer static search: the browser runtime for the index written by scripts/site-search/build_index.py.
//
//   import { createSearch } from './search.js';
//   const s = createSearch('https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/site-search-data/');
//   const hits = await s.search('persistent memory for agents', { k: 10, filter: { source: 'muninn' } });
//   // hit: { id, chunk, url, title, source, kind, section, date, score, snippet, anchor, heading,
//   //        matched: [token, ...], matchedDetail: [{ token, via: 'exact' | 'expanded', score }] }
//
// Pipeline (ARCHITECTURE.md 1.5, 1.6):
//   1. alias rewrite (manifest.aliases), then the WordPiece tokenizer of shimmer.js;
//   2. query weight of a token = sqrt(count) * (diag^normCoefficient), diag from the index's own diag.u8;
//      tokens whose weight is under manifest.qwCut have no postings and are skipped;
//   3. fetch the postings shards (tokenId % nShards) in parallel, gunzip with DecompressionStream, and add
//      coef * impact into a Float64Array over chunks, tokens in ascending id order (so the numpy reference in
//      scripts/site-search/tests/ref_index.py gets bit-identical sums);
//   4. document score = max over its chunks (the first chunk of a document is its title chunk); ties go to the
//      lower chunk id inside a document and the lower document id between documents;
//   5. quoted phrases are a filter: the word-pair shards (w/XXX.bin) name the chunks that hold every pair of
//      neighbouring words, and the best-scoring of them are verified by substring on normalized text, until k
//      documents pass. A quoted single word, or an index without pair shards, falls back to the chunks that hold
//      most of the phrase's tokens; its caps (150 chunks, 24 document files) can miss matches.
//      options.phrase overrides { candidates, maxDocFiles, wave }.
//
// Why a chunk matched: `matched` lists the query tokens that have a posting in the best chunk, strongest first.
// `matchedDetail[i].via` is 'exact' when the chunk's own text (with its title and heading) tokenizes to that
// token, and 'expanded' when the posting comes from a neighbouring token's code (the code matrix is build-time
// only, so the neighbour itself is not known here).
//
// Needs fetch (or the injected loader), DecompressionStream, and search/model/ next to this file for the
// tokenizer's metadata and character classes (vocabulary and query weights come from the index).

import { loadShimmer } from './shimmer.js';

// 50 / 8 / 3 found the source document for 20 of 30 random phrases on the 1,816-document corpus (2026-12-07)
const PHRASE_DEFAULTS = { candidates: 150, maxDocFiles: 24, wave: 6 };
const SNIPPET_CHARS = 220;
const WORD_EDGE = '[\\p{L}\\p{N}_]';

async function defaultLoader(url) {
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
    const [{ readFile }, { fileURLToPath }] = await Promise.all([import('node:fs/promises'), import('node:url')]);
    try {
      return await readFile(fileURLToPath(url));
    } catch (e) {
      if (e.code === 'ENOENT') throw Object.assign(new Error(`GET ${url} -> 404`), { status: 404 });
      throw e;
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error(`GET ${url} -> ${res.status}`), { status: res.status });
  return res.arrayBuffer();
}

function bytesOf(buf) {
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Alias rewrite, mirrored by compile_aliases / apply_aliases in build_index.py. */
export function compileAliases(aliases) {
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...aliases]
    .sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([surface, token]) => [surface.split(/\s+/).filter(Boolean), token])
    .filter(([words]) => words.length)
    .map(([words, token]) => [
      new RegExp(`(?<!${WORD_EDGE})${words.map(esc).join('\\s+')}(?!${WORD_EDGE})`, 'giu'),
      token,
    ]);
}

export function applyAliases(text, compiled) {
  for (const [rx, token] of compiled) text = text.replace(rx, () => token);
  return text;
}

function fnv1a(text) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(text)) h = Math.imul(h ^ b, 0x01000193);
  return h >>> 0;
}

function lowerBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Document-level filter from { source, kind } (string or array of names) or a function(doc) -> bool. */
function makeFilter(filter, manifest) {
  if (!filter) return null;
  if (typeof filter === 'function') return filter;
  const want = (v) => (v == null ? null : new Set(Array.isArray(v) ? v : [v]));
  const sources = want(filter.source);
  const kinds = want(filter.kind);
  return (doc) => (!sources || sources.has(manifest.sources[doc.source])) && (!kinds || kinds.has(manifest.kinds[doc.kind]));
}

export function createSearch(indexBaseUrl, options = {}) {
  const loader = options.loader ?? defaultLoader;
  const useCache = options.cache !== false;
  const phraseCfg = { ...PHRASE_DEFAULTS, ...options.phrase };
  const modelUrl = options.modelUrl ?? new URL('./model/', import.meta.url);
  let base = String(indexBaseUrl);
  if (!base.endsWith('/')) base += '/';
  const root = new URL(base, globalThis.location?.href ?? import.meta.url);

  const stats = { requests: 0, bytes: 0, byKind: { static: 0, postings: 0, pairs: 0, docs: 0, model: 0 } };
  let state = null; // the loaded manifest and the tables derived from it
  let shardCache = new Map();
  let docFileCache = new Map();
  let pairCache = new Map();
  let reloaded = false;

  async function get(name, kind, { bust = false } = {}) {
    const url = new URL(name, root);
    if (bust) url.searchParams.set('b', String(Date.now()));
    const bytes = bytesOf(await loader(url));
    stats.requests++;
    stats.bytes += bytes.byteLength;
    stats.byKind[kind] += bytes.byteLength;
    return bytes;
  }

  async function load({ bust = false } = {}) {
    const text = new TextDecoder('utf-8', { fatal: true });
    const manifest = JSON.parse(text.decode(await get('manifest.json', 'static', { bust })));
    if (manifest.format !== 1) throw new Error(`search: unsupported index format ${manifest.format}`);
    const [vocabBytes, diag, docsGz] = await Promise.all([
      get('vocab.txt', 'static'),
      get('diag.u8', 'static'),
      get('docs.bin', 'static'),
    ]);
    const tokens = text.decode(vocabBytes).split('\n');
    if (tokens[tokens.length - 1] === '') tokens.pop();
    if (tokens.length !== manifest.nTokens || diag.length !== tokens.length) throw new Error('search: vocab.txt and diag.u8 disagree');

    // Query weight of every token, from the quantized diagonal: the same arithmetic as the Python reference.
    const nc = manifest.normCoefficient;
    const qw = new Float64Array(tokens.length);
    for (let i = 0; i < qw.length; i++) {
      const x = (diag[i] / 255) * manifest.diagMax;
      qw[i] = nc === 2 ? x * x : Math.pow(x, nc);
    }
    const shimmer = await loadShimmer(modelUrl, {
      tokens,
      queryWeights: qw,
      loader: async (url) => {
        const b = bytesOf(await loader(url));
        stats.requests++;
        stats.bytes += b.byteLength;
        stats.byKind.model += b.byteLength;
        return b;
      },
    });

    const docs = await gunzip(docsGz);
    const n = manifest.nDocs;
    const view = new DataView(docs.buffer, docs.byteOffset, docs.byteLength);
    const docStart = new Uint32Array(n + 1);
    for (let i = 0; i <= n; i++) docStart[i] = view.getUint32(4 * i, true);
    let off = 4 * (n + 1);
    const docFile = new Uint16Array(n);
    for (let i = 0; i < n; i++) docFile[i] = view.getUint16(off + 2 * i, true);
    off += 2 * n;
    const docSource = docs.subarray(off, off + n);
    const docKind = docs.subarray(off + n, off + 2 * n);
    off += 2 * n;
    // u16 section of each document (manifest.sections), absent from indexes built before 2026-12-12
    let docSection = null;
    if (Array.isArray(manifest.sections) && docs.byteLength >= off + 2 * n) {
      docSection = new Uint16Array(n);
      for (let i = 0; i < n; i++) docSection[i] = view.getUint16(off + 2 * i, true);
    }
    const firstDocOfFile = new Int32Array(manifest.nDocFiles).fill(-1);
    for (let i = n - 1; i >= 0; i--) firstDocOfFile[docFile[i]] = i;

    state = {
      manifest, tokens, qw, shimmer, docStart, docFile, docSource, docKind, docSection, firstDocOfFile,
      aliases: compileAliases(manifest.aliases ?? []),
      coefScale: manifest.impactMax / 255,
    };
    shardCache = new Map();
    docFileCache = new Map();
    pairCache = new Map();
  }

  let ready = load();

  async function reload() {
    // A 404 on a shard or document file usually means the index was rebuilt under us: reload the manifest once.
    if (reloaded) throw new Error('search: index files missing after a manifest reload');
    reloaded = true;
    const before = state.manifest.build;
    ready = load({ bust: true });
    await ready;
    return state.manifest.build !== before;
  }

  // ---- postings ----------------------------------------------------------------------------------------

  async function fetchShard(id) {
    const s = state;
    const key = `${s.manifest.build}:${id}`;
    if (useCache && shardCache.has(key)) return shardCache.get(key);
    const p = (async () => {
      const buf = await gunzip(await get(`p/${id.toString(16).padStart(4, '0')}.bin`, 'postings'));
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      if (dv.getUint32(0, true) !== 0x314d4853) throw new Error('search: bad shard magic'); // "SHM1"
      const nTokens = dv.getUint32(4, true);
      const dir = new Map();
      let gapOff = 8 + 12 * nTokens;
      let total = 0;
      const entries = [];
      for (let i = 0; i < nTokens; i++) {
        const t = dv.getUint32(8 + 12 * i, true);
        const np = dv.getUint32(12 + 12 * i, true);
        const gb = dv.getUint32(16 + 12 * i, true);
        entries.push([t, np, gb, gapOff, total]);
        gapOff += gb;
        total += np;
      }
      const impBase = gapOff;
      for (const [t, np, gb, go, tot] of entries) dir.set(t, { n: np, gapOff: go, gapEnd: go + gb, impOff: impBase + tot });
      return { buf, dir };
    })();
    if (useCache) shardCache.set(key, p);
    return p;
  }

  /** Decode one token's postings: { chunks: Int32Array, imps: Uint8Array } (empty if it has none). */
  function decodePostings(shard, t) {
    const e = shard.dir.get(t);
    if (!e) return { chunks: new Int32Array(0), imps: new Uint8Array(0) };
    const chunks = new Int32Array(e.n);
    const b = shard.buf;
    let pos = e.gapOff;
    let prev = -1;
    for (let i = 0; i < e.n; i++) {
      let v = 0;
      let shift = 0;
      for (;;) {
        const byte = b[pos++];
        v += (byte & 0x7f) * 2 ** shift;
        if (byte < 0x80) break;
        shift += 7;
      }
      prev += v;
      chunks[i] = prev;
    }
    return { chunks, imps: b.subarray(e.impOff, e.impOff + e.n) };
  }

  // ---- word pairs of quoted phrases (written by build_pairs in build_index.py) --------------------------

  function fetchPairShard(id) {
    const key = `${state.manifest.build}:${id}`;
    if (useCache && pairCache.has(key)) return pairCache.get(key);
    const p = get(`w/${id.toString(16).padStart(3, '0')}.bin`, 'pairs').then(gunzip);
    if (useCache) pairCache.set(key, p);
    return p;
  }

  /** Chunk ids stored under one pair key: varints of [key gap, count, chunk gaps...]. */
  function pairPostings(b, high) {
    let pos = 0;
    const next = () => {
      let v = 0;
      let shift = 0;
      for (;;) {
        const byte = b[pos++];
        v += (byte & 0x7f) * 2 ** shift;
        if (byte < 0x80) return v;
        shift += 7;
      }
    };
    let at = 0;
    while (pos < b.length) {
      at += next();
      const n = next();
      if (at > high) return [];
      const out = at === high ? new Array(n) : null;
      let c = -1;
      for (let i = 0; i < n; i++) { c += next(); if (out) out[i] = c; }
      if (out) return out;
    }
    return [];
  }

  /** Chunks that may hold every phrase of two words or more, or null when there is none or the index has no pairs. */
  async function pairChunks(phrases) {
    const s = state;
    const cfg = s.manifest.pairs;
    const long = phrases.map((p) => p.trim().split(' ')).filter((w) => w.length > 1);
    if (!cfg || !long.length) return null;
    const lists = await Promise.all(long.map(async (words) => {
      const keys = new Set();
      for (let i = 1; i < words.length; i++) keys.add(fnv1a(`${words[i - 1]} ${words[i]}`) % 2 ** cfg.bits);
      const found = await Promise.all([...keys].map(async (key) =>
        pairPostings(await fetchPairShard(key % cfg.shards), Math.floor(key / cfg.shards))));
      let hold = new Set(found[0]);
      for (const f of found.slice(1)) hold = new Set(f.filter((c) => hold.has(c)));
      // a phrase in the title counts for every chunk of the document
      for (const c of [...hold]) {
        const d = lowerBound(s.docStart, c + 1) - 1;
        if (c === s.docStart[d]) for (let x = c + 1; x < s.docStart[d + 1]; x++) hold.add(x);
      }
      return hold;
    }));
    return [...lists[0]].filter((c) => lists.every((l) => l.has(c)));
  }

  // ---- document files ----------------------------------------------------------------------------------

  async function fetchDocFile(f) {
    const key = `${state.manifest.build}:${f}`;
    if (useCache && docFileCache.has(key)) return docFileCache.get(key);
    const p = (async () => {
      const bytes = await get(`d/${String(f).padStart(4, '0')}.json`, 'docs');
      return JSON.parse(new TextDecoder().decode(bytes));
    })();
    if (useCache) docFileCache.set(key, p);
    return p;
  }

  async function docRecord(d) {
    const f = state.docFile[d];
    const file = await fetchDocFile(f);
    return file[d - state.firstDocOfFile[f]];
  }

  // ---- text helpers ------------------------------------------------------------------------------------

  const squash = (shimmer, s) =>
    ` ${shimmer.normalize(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

  function snippetOf(text, words) {
    if (!text) return '';
    const flat = text.replace(/\s+/g, ' ');
    const lower = flat.toLowerCase();
    let at = -1;
    for (const w of words) {
      const i = lower.indexOf(w);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    let start = at < 0 ? 0 : Math.max(0, at - 60);
    if (start > 0) {
      const sp = flat.indexOf(' ', start);
      if (sp >= 0 && sp < start + 30) start = sp + 1;
    }
    let end = Math.min(flat.length, start + SNIPPET_CHARS);
    if (end < flat.length) {
      const sp = flat.lastIndexOf(' ', end);
      if (sp > start + SNIPPET_CHARS / 2) end = sp;
    }
    return (start > 0 ? '… ' : '') + flat.slice(start, end) + (end < flat.length ? ' …' : '');
  }

  // ---- search ------------------------------------------------------------------------------------------

  async function run(query, k, filterSpec, select) {
    await ready;
    const s = state;
    const { manifest, shimmer } = s;
    const nChunks = manifest.nChunks;
    const nDocs = manifest.nDocs;
    const docOk = makeFilter(filterSpec, manifest);

    // quoted phrases are a filter; every word of the query, quoted or not, is also scored
    const phrases = [];
    for (const m of query.matchAll(/"([^"]*)"/g)) if (m[1].trim()) phrases.push(m[1].trim());
    const plain = query.replace(/"/g, ' ');

    const rewritten = applyAliases(plain, s.aliases);
    const counts = new Map();
    for (const id of shimmer.tokenize(rewritten)) counts.set(id, (counts.get(id) ?? 0) + 1);
    const q = [...counts.keys()]
      .sort((a, b) => a - b)
      .map((t) => ({ t, w: Math.sqrt(counts.get(t)) * s.qw[t] }))
      .filter((x) => s.qw[x.t] >= manifest.qwCut && x.w > 0);

    const phraseTokenSets = phrases.map((ph) => {
      const ids = new Set(shimmer.tokenize(applyAliases(ph, s.aliases)));
      return [...ids].filter((t) => s.qw[t] >= manifest.qwCut);
    });
    const phraseTokens = new Set(phraseTokenSets.flat());

    const need = new Set(q.map((x) => x.t));
    for (const t of phraseTokens) need.add(t);
    const shardIds = [...new Set([...need].map((t) => t % manifest.nShards))];
    const shards = new Map(await Promise.all(shardIds.map(async (id) => [id, await fetchShard(id)])));

    const scores = new Float64Array(nChunks);
    const postings = new Map(); // token id -> decoded postings, for `matched`
    const presence = new Map(); // phrase token id -> Uint8Array over chunks
    for (const t of [...need].sort((a, b) => a - b)) {
      const p = decodePostings(shards.get(t % manifest.nShards), t);
      postings.set(t, p);
      if (phraseTokens.has(t)) {
        const flags = new Uint8Array(nChunks);
        for (let i = 0; i < p.chunks.length; i++) flags[p.chunks[i]] = 1;
        presence.set(t, flags);
      }
    }
    for (const { t, w } of q) {
      const coef = w * s.coefScale;
      const { chunks, imps } = postings.get(t);
      for (let i = 0; i < chunks.length; i++) scores[chunks[i]] += coef * imps[i];
    }

    const docOfChunk = (c) => lowerBound(s.docStart, c + 1) - 1;
    const coefOf = new Map(q.map((x) => [x.t, x.w * s.coefScale]));

    // ---- which chunks may win: phrase mode ranks chunks by how many phrase tokens they hold (all of them
    // first, as in the spec; chunks missing a token pruned by the impact floor follow), then by score
    let held = null;
    if (phrases.length && phraseTokens.size) {
      held = new Uint8Array(nChunks);
      for (const t of phraseTokens) {
        const f = presence.get(t);
        for (let c = 0; c < nChunks; c++) held[c] += f[c];
      }
    }

    // ---- max-pool to documents
    const best = []; // [doc, chunk, score]
    const passed = new Map(); // phrase mode: doc -> [chunk, score]
    if (!phrases.length) {
      for (let d = 0; d < nDocs; d++) {
        if (docOk && !docOk({ id: d, source: s.docSource[d], kind: s.docKind[d] })) continue;
        let bc = -1;
        let bs = 0;
        for (let c = s.docStart[d]; c < s.docStart[d + 1]; c++) {
          if (scores[c] > bs) { bs = scores[c]; bc = c; }
        }
        if (bc >= 0) best.push([d, bc, bs]);
      }
    } else {
      // candidate chunks, best first, verified by substring on normalized text
      const normPhrases = phrases.map((p) => squash(shimmer, p));
      const exact = await pairChunks(normPhrases);
      const cands = exact ?? [];
      if (!exact) for (let c = 0; c < nChunks; c++) if (held ? held[c] > 0 : scores[c] > 0) cands.push(c);
      cands.sort((a, b) => (held && !exact ? held[b] - held[a] : 0) || scores[b] - scores[a] || a - b);
      const top = cands.filter((c) => {
        const d = docOfChunk(c);
        return !docOk || docOk({ id: d, source: s.docSource[d], kind: s.docKind[d] });
      }).slice(0, exact ? undefined : phraseCfg.candidates);
      const maxDocFiles = exact ? Infinity : phraseCfg.maxDocFiles;
      const filesRead = new Set();
      let i = 0;
      while (i < top.length && passed.size < k) {
        // a wave: the next few candidates whose document files are loaded or still affordable
        const wave = [];
        const newFiles = new Set();
        while (i < top.length && newFiles.size < phraseCfg.wave) {
          const f = s.docFile[docOfChunk(top[i])];
          if (!filesRead.has(f) && !newFiles.has(f)) {
            if (filesRead.size + newFiles.size >= maxDocFiles) { i++; continue; } // unaffordable
            newFiles.add(f);
          }
          wave.push(top[i++]);
        }
        await Promise.all([...newFiles].map(fetchDocFile));
        for (const f of newFiles) filesRead.add(f);
        for (const c of wave) {
          const d = docOfChunk(c);
          const rec = await docRecord(d);
          const ch = rec.chunks[c - s.docStart[d]];
          const hay = [squash(shimmer, ch ? ch.x : rec.t)];
          if (ch) hay.push(squash(shimmer, ch.h), squash(shimmer, rec.t));
          if (normPhrases.every((p) => hay.some((h) => h.includes(p)))) {
            const prev = passed.get(d);
            if (!prev || scores[c] > prev[1]) passed.set(d, [c, scores[c]]);
          }
        }
      }
      for (const [d, [c, sc]] of passed) best.push([d, c, sc]);
    }

    best.sort((a, b) => b[2] - a[2] || a[0] - b[0]);
    // `select(best, {docSource, docKind})` sees every matching document [doc, chunk, score], best first, and returns
    // the ones to keep (the page counts facets over the whole list there); it replaces `filter`.
    const kept = select ? select(best, { docSource: s.docSource, docKind: s.docKind }) : best;
    const top = kept.slice(0, k);

    // ---- results
    const querySurface = [...new Set(rewritten.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1))];
    const results = await Promise.all(top.map(async ([d, c, score]) => {
      const rec = await docRecord(d);
      const ci = c - s.docStart[d];
      const ch = rec.chunks[ci];
      // a title chunk shows the opening of the first body chunk
      const shown = ch ?? rec.chunks[1] ?? null;
      const chunkText = ch ? `${rec.t}. ${ch.h.replaceAll(' › ', ' > ')}. ${ch.x}` : rec.t;
      const have = new Set(shimmer.tokenize(chunkText));
      const detail = [];
      for (const { t } of q) {
        const p = postings.get(t);
        const at = lowerBound(p.chunks, c);
        if (at < p.chunks.length && p.chunks[at] === c) {
          detail.push({ token: s.tokens[t], via: have.has(t) ? 'exact' : 'expanded', score: coefOf.get(t) * p.imps[at] });
        }
      }
      detail.sort((a, b) => b.score - a.score);
      const words = detail.filter((x) => x.via === 'exact' && !x.token.startsWith('##')).map((x) => x.token);
      return {
        id: d,
        chunk: c,
        url: rec.u,
        title: rec.t,
        source: manifest.sources[rec.src],
        kind: manifest.kinds[rec.kind],
        section: rec.sec,
        date: rec.date,
        score,
        snippet: snippetOf(shown ? shown.x : '', words.length ? words : querySurface),
        anchor: ch ? ch.a : '',
        heading: ch ? ch.h : '',
        matched: detail.map((x) => x.token),
        matchedDetail: detail,
      };
    }));
    return results;
  }

  async function search(query, { k = 10, filter = null, select = null } = {}) {
    if (typeof query !== 'string') throw new TypeError('search: query must be a string');
    try {
      return await run(query, k, filter, select);
    } catch (e) {
      if (e?.status === 404 && !reloaded) {
        await reload();
        return await run(query, k, filter, select);
      }
      throw e;
    }
  }

  /** Metadata of documents by id (no score or snippet), for catalog lists: [{ id, url, title, source, kind, section, date }]. */
  async function docs(ids) {
    await ready;
    return Promise.all(ids.map(async (d) => {
      const rec = await docRecord(d);
      return { id: d, url: rec.u, title: rec.t, source: state.manifest.sources[rec.src], kind: state.manifest.kinds[rec.kind], section: rec.sec, date: rec.date };
    }));
  }

  return {
    search,
    docs,
    get corpus() { return state && { nDocs: state.manifest.nDocs, docSource: state.docSource, docKind: state.docKind, docSection: state.docSection }; },
    ready: () => ready,
    stats,
    get manifest() { return state?.manifest; },
    get tokens() { return state?.tokens; },
    tokenize: (text) => state.shimmer.tokenize(applyAliases(text, state.aliases)),
  };
}
