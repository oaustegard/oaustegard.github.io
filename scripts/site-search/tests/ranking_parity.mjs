#!/usr/bin/env node
// Ranking parity of search/search.js with the numpy reference (ref_index.py) over the same quantized index.
//
//   node scripts/site-search/tests/ranking_parity.mjs [--index DIR] [--corpus F] [--docs F] [--build]
//
// Queries: 200 from the corpus (50 titles, 50 headings, 100 random 2-5 word spans) and the 300 muninn-search-ettin
// queries. For each, the JS top 10 document ids must equal the reference's (ties broken by lower document id) and
// the scores must be bit-identical. Also checks quoted-phrase and source/kind filters, prints the size report
// and the bytes fetched per query. Defaults point at the scratchpad build; --build runs build_index.py first.
// Needs Node 18+ and python3 with model2vec[sparse], numpy, scipy. Exit code 1 on any failure.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSearch } from '../../../search/search.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(name) ? args[args.indexOf(name) + 1] : dflt);
const scratch = '/tmp/claude-0/s/871167151740/scratchpad/site-search';
const indexDir = opt('--index', `${scratch}/index`);
const corpus = opt('--corpus', `${scratch}/corpus.jsonl.gz`);
const docsJson = opt('--docs', `${scratch}/docs.json`);

const run = (cmd, argv) => {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (r.status !== 0) { console.error(`${cmd} ${argv.join(' ')} failed`); process.exit(1); }
  return r.stdout;
};

if (args.includes('--build') || !existsSync(`${indexDir}/manifest.json`)) {
  run('python3', [`${here}../build_index.py`, '--corpus', corpus, '--docs', docsJson, '--out', indexDir]);
}
const tmp = mkdtempSync(join(tmpdir(), 'ssparity-'));
const fixturePath = join(tmp, 'fixture.json');
console.log(run('python3', [`${here}ref_index.py`, 'fixture', '--index', indexDir, '--corpus', corpus, '--docs', docsJson, '--out', fixturePath]).trim());
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));

// ---- a loader that records what each request would cost on the wire -------------------------------------
const base = pathToFileURL(`${indexDir}/`);
const gzCache = new Map();
let wire = 0; // bytes: .bin as stored, .json gzipped (what a compressing host sends), static files as stored
const loader = async (url) => {
  const buf = readFileSync(url);
  if (String(url).startsWith(String(base))) {
    const rel = String(url).slice(String(base).length).split('?')[0];
    if (rel.startsWith('d/')) {
      if (!gzCache.has(rel)) gzCache.set(rel, gzipSync(buf, { level: 9 }).length);
      wire += gzCache.get(rel);
    } else wire += buf.length;
  }
  return buf;
};

const failures = [];
const fail = (m) => { failures.push(m); if (failures.length <= 15) console.log(`  FAIL ${m}`); };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const kb = (n) => (n / 1024).toFixed(1);

// ---- ranking parity (cache off: every query pays for its own shards) -----------------------------------
const cold = createSearch(base, { loader, cache: false });
await cold.ready();
const initWire = wire;
const initStats = JSON.parse(JSON.stringify(cold.stats));
let mismatches = 0;
let maxScoreDiff = 0;
const perQuery = [];
const perQueryPostings = [];
const byKind = {};
for (const c of fixture.cases) {
  const before = wire;
  const pBefore = cold.stats.byKind.postings;
  const r = await cold.search(c.q, { k: 10 });
  perQuery.push(wire - before);
  perQueryPostings.push(cold.stats.byKind.postings - pBefore);
  const ids = r.map((x) => x.id);
  const same = ids.length === c.top.length && ids.every((d, i) => d === c.top[i]);
  byKind[c.kind] ??= { n: 0, bad: 0 };
  byKind[c.kind].n++;
  if (!same) {
    mismatches++; byKind[c.kind].bad++;
    fail(`${JSON.stringify(c.q)}: js [${ids}] != ref [${c.top}]`);
  } else {
    for (let i = 0; i < r.length; i++) maxScoreDiff = Math.max(maxScoreDiff, Math.abs(r[i].score - c.scores[i]));
  }
}
if (maxScoreDiff !== 0) fail(`scores differ by up to ${maxScoreDiff}`);

console.log(`queries compared: ${fixture.cases.length}`);
for (const [k, v] of Object.entries(byKind)) console.log(`  ${k.padEnd(22)} ${String(v.n).padStart(4)} queries, ${v.bad} mismatches`);
console.log(`queries with a tie at the top-10 boundary: ${fixture.boundaryTies} (broken by lower document id, as in the reference)`);
console.log(`mismatches = ${mismatches}`);
console.log(`max |score(js) - score(numpy)| over matching top-10s = ${maxScoreDiff}`);

// ---- bytes per query ------------------------------------------------------------------------------------
// "later" queries: sessions of 5 consecutive queries with the shard cache on; queries 2-5 are measured.
const later = [];
for (let g = 0; g + 5 <= fixture.cases.length; g += 5) {
  const s = createSearch(base, { loader });
  await s.ready();
  for (let i = 0; i < 5; i++) {
    const b = wire;
    await s.search(fixture.cases[g + i].q, { k: 10 });
    if (i > 0) later.push(wire - b);
  }
}
const coldPost = perQueryPostings;
const docsGz = perQuery.map((w, i) => w - coldPost[i]);
console.log('\nbytes fetched per query (postings shards as stored + result document files gzipped)');
console.log(`  one-time load (manifest, vocab, diag, docs.bin, tokenizer meta): ${kb(initWire)} KB`);
console.log(`  no cache, each query alone: median ${kb(pct(perQuery, 0.5))} KB, p95 ${kb(pct(perQuery, 0.95))} KB, max ${kb(Math.max(...perQuery))} KB`);
console.log(`    of which postings: median ${kb(pct(coldPost, 0.5))} KB, p95 ${kb(pct(coldPost, 0.95))} KB; result documents (gz): median ${kb(pct(docsGz, 0.5))} KB, p95 ${kb(pct(docsGz, 0.95))} KB`);
console.log(`  later queries (2nd-5th of a session, shard cache on): median ${kb(pct(later, 0.5))} KB, p95 ${kb(pct(later, 0.95))} KB`);
console.log(`  first query on a cold page: ${kb(initWire + perQuery[0])} KB (load + query)`);

// ---- filters and phrases --------------------------------------------------------------------------------
const filtered = await cold.search('memory agents search', { k: 10, filter: { source: 'muninn' } });
if (filtered.length !== 10 || filtered.some((x) => x.source !== 'muninn')) fail('source filter');
const filtered2 = await cold.search('memory agents search', { k: 10, filter: { source: ['repo', 'austegard.com'], kind: 'readme' } });
if (filtered2.some((x) => x.kind !== 'readme' || x.source === 'muninn')) fail('source+kind filter');
console.log(`\nfilters: source=muninn -> ${filtered.length} hits, all muninn; source+kind -> ${filtered2.length} hits, all readme`);

const norm = (s) => ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const allDocs = [];
for (let f = 0; ; f++) {
  const path = `${indexDir}/d/${String(f).padStart(4, '0')}.json`;
  if (!existsSync(path)) break;
  allDocs.push(...JSON.parse(readFileSync(path, 'utf8')));
}
const starts = [0];
for (const d of allDocs) starts.push(starts[starts.length - 1] + d.chunks.length);
let phraseFound = 0, phraseEmpty = 0, phraseBad = 0, phraseFull = 0;
for (const p of fixture.phrases) {
  const r = await cold.search(p.q, { k: 10 });
  const phrase = ` ${p.text} `;
  for (const x of r) {
    const rec = allDocs[x.id];
    const ch = rec.chunks[x.chunk - starts[x.id]];
    const hay = ch ? [ch.x, ch.h, rec.t] : [rec.t];
    if (!hay.some((h) => norm(h).includes(phrase))) { phraseBad++; fail(`phrase ${p.q}: result ${x.url} lacks it`); }
  }
  if (!r.length) phraseEmpty++;
  if (r.some((x) => x.id === p.doc)) phraseFound++;
  else if (r.length >= 10) phraseFull++;
  else fail(`phrase ${p.q}: ${r.length} results, and the document it was taken from is not one of them`);
}
if (phraseBad) fail(`${phraseBad} phrase results do not contain the phrase`);
console.log(`phrases: ${fixture.phrases.length} quoted 2-3 word spans; every result contains the phrase (${phraseBad} violations); source document in top 10 for ${phraseFound}, ten other matches for ${phraseFull}, no result for ${phraseEmpty}`);
if (phraseFound < 0.7 * fixture.phrases.length) fail('phrase recall under 70%');

console.log('\n--- size report ---');
console.log(run('python3', [`${here}ref_index.py`, 'size', '--index', indexDir]).trimEnd());
console.log(failures.length ? `\nFAIL (${failures.length})` : '\nPASS');
process.exit(failures.length ? 1 : 0);
