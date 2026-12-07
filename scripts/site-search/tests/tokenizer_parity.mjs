#!/usr/bin/env node
// Parity of search/shimmer.js with the Python reference (model2vec 0.12.1, minishlab/shimmer).
//
//   node scripts/site-search/tests/tokenizer_parity.mjs [--sweep FILE]
//
// Every case in fixtures/tokenizer_fixtures.json (written by gen_tokenizer_fixtures.py) is a string with the
// token ids and the query weights Python produced for it. Passing means, for every string:
//   - tokenize() returns exactly the reference ids;
//   - encodeQuery() holds exactly the reference tokens, and each weight is within TOLERANCE (0.5%) relative error
//     of the reference float32 weight.
// It also checks that the decoded weights are what export_model.py stored, that both loaders (the default one,
// for file: URLs, and an injected one) give the same model, and that search/model/ is under 400 KB.
//
// --sweep FILE (made by `gen_tokenizer_fixtures.py --sweep FILE`) adds the exhaustive check: all 1,112,064
// Unicode scalar values, alone, inside "a?b" and before a combining mark.
//
// Runs on Node 18+, no dependencies. Exit code 1 on any mismatch.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadShimmer, decodeWeights } from '../../../search/shimmer.js';

const TOLERANCE = 0.005;
const MODEL_LIMIT_BYTES = 400 * 1024;
const here = new URL('.', import.meta.url);
const modelUrl = new URL('../../../search/model/', import.meta.url);
const failures = [];
const fail = (msg) => {
  failures.push(msg);
  if (failures.length <= 15) console.log(`  FAIL ${msg}`);
};
const show = (s) => JSON.stringify(s.length > 70 ? `${s.slice(0, 70)}...(${s.length} chars)` : s);
const fmt = (n) => n.toLocaleString('en-US');

const args = process.argv.slice(2);
const sweepFile = args.includes('--sweep') ? args[args.indexOf('--sweep') + 1] : null;

// ---- the model: default loader (a file: URL), then an injected one ---------------------------------
const shimmer = await loadShimmer(modelUrl);
const injected = await loadShimmer('anything/', {
  loader: async (url) => readFileSync(fileURLToPath(new URL(url.pathname.split('/').pop(), modelUrl))),
});
const sameModel =
  injected.tokens.length === shimmer.tokens.length &&
  injected.tokens.every((t, i) => t === shimmer.tokens[i]) &&
  injected.queryWeights.every((w, i) => w === shimmer.queryWeights[i]);
if (!sameModel) fail('injected loader gives a different model');

// ---- model assets -----------------------------------------------------------------------------------
const meta = shimmer.meta;
const files = readdirSync(modelUrl).sort();
let total = 0;
console.log('search/model/');
for (const f of files) {
  const bytes = statSync(new URL(f, modelUrl)).size;
  total += bytes;
  console.log(`  ${f.padEnd(14)} ${String(bytes).padStart(8)} bytes`);
}
console.log(`  ${'total'.padEnd(14)} ${String(total).padStart(8)} bytes (limit ${MODEL_LIMIT_BYTES})`);
if (total >= MODEL_LIMIT_BYTES) fail(`search/model/ is ${total} bytes, over ${MODEL_LIMIT_BYTES}`);
if (shimmer.tokens.length !== 30000) fail(`vocabulary has ${shimmer.tokens.length} tokens, not 30000`);

const decoded = Buffer.alloc(shimmer.queryWeights.length * 4);
shimmer.queryWeights.forEach((w, i) => decoded.writeFloatLE(w, i * 4));
if (createHash('sha256').update(decoded).digest('hex') !== meta.qweights.decoded_float32_sha256) {
  fail('decoded query weights differ from the ones export_model.py checked');
}
{
  // decodeWeights is the one piece of the weights path a fixture cannot reach for the other encodings: try them.
  const f32 = new Uint8Array(new Float32Array([0.5, 1.25, 4.3515234]).buffer);
  const got = decodeWeights(f32, { count: 3, encoding: 'float32' });
  if (got[1] !== 1.25) fail('float32 decode');
  const half = decodeWeights(Uint8Array.from([0x00, 0x3c, 0x00, 0x34, 0x01, 0x00]), { count: 3, encoding: 'float16' });
  if (half[0] !== 1 || half[1] !== 0.25 || half[2] !== 2 ** -24) fail('float16 decode');
  const u8 = decodeWeights(Uint8Array.from([0, 255]), { count: 2, encoding: 'uint8-log', scale: { ln_min: -9, ln_step: 0.04 } });
  if (Math.abs(u8[0] - Math.exp(-9)) > 1e-9 || Math.abs(u8[1] - Math.exp(-9 + 255 * 0.04)) > 1e-4) fail('uint8-log decode');
}

// ---- the fixtures -----------------------------------------------------------------------------------
const fixtures = JSON.parse(readFileSync(new URL('fixtures/tokenizer_fixtures.json', here), 'utf8'));
const { header, cases } = fixtures;
if (header.revision !== meta.model.revision) {
  fail(`fixtures were made from model revision ${header.revision}, search/model/ is ${meta.model.revision}`);
}
if (cases.length < 3000) fail(`only ${cases.length} fixture strings, at least 3000 are required`);

let idMismatches = 0;
let queryMismatches = 0;
let tokensCompared = 0;
let weightsCompared = 0;
let maxRel = 0;
let maxRelAt = '';
const perCategory = new Map();
const started = performance.now();

for (const [category, text, ids, weights] of cases) {
  const c = perCategory.get(category) ?? { n: 0, bad: 0 };
  c.n++;
  perCategory.set(category, c);

  const got = shimmer.tokenize(text);
  tokensCompared += ids.length;
  if (got.length !== ids.length || got.some((id, i) => id !== ids[i])) {
    idMismatches++;
    c.bad++;
    const at = got.findIndex((id, i) => id !== ids[i]);
    fail(`ids [${category}] ${show(text)}: expected ${ids.length} ids, got ${got.length}, first difference at ${at === -1 ? got.length : at}`);
    continue;
  }

  const q = shimmer.encodeQuery(text);
  const keys = [...q.keys()];
  const expectKeys = [...new Set(ids)].sort((a, b) => a - b);
  if (keys.length !== expectKeys.length || keys.some((k, i) => k !== expectKeys[i])) {
    queryMismatches++;
    c.bad++;
    fail(`query tokens [${category}] ${show(text)}: expected ${expectKeys.length} tokens, got ${keys.length}`);
    continue;
  }
  let bad = false;
  weights.forEach((ref, i) => {
    const want = Number(ref);
    const rel = Math.abs(q.get(keys[i]) - want) / want;
    weightsCompared++;
    if (rel > maxRel) {
      maxRel = rel;
      maxRelAt = `[${category}] ${show(text)} token ${keys[i]}`;
    }
    if (!(rel <= TOLERANCE)) bad = true;
  });
  if (bad) {
    queryMismatches++;
    c.bad++;
    fail(`query weights [${category}] ${show(text)}: a weight is off by more than ${TOLERANCE}`);
  }
}
const elapsed = ((performance.now() - started) / 1000).toFixed(1);

console.log(`\nfixtures: model ${header.model} @ ${header.revision.slice(0, 12)}, model2vec ${header.model2vec}`);
for (const [category, { n, bad }] of [...perCategory].sort()) {
  console.log(`  ${category.padEnd(15)} ${String(n).padStart(5)} strings  ${bad} mismatches`);
}

// ---- the exhaustive sweep (optional) ---------------------------------------------------------------
let sweepCount = 0;
let sweepMismatches = 0;
if (sweepFile) {
  const contexts = [(c) => c, (c) => `a${c}b`, (c) => `ab${c}́`];
  for (const line of readFileSync(sweepFile, 'utf8').split('\n')) {
    if (!line) continue;
    const f = line.split('\t');
    const ch = String.fromCodePoint(Number(f[0]));
    sweepCount++;
    contexts.forEach((ctx, k) => {
      if (shimmer.tokenize(ctx(ch)).join(',') !== f[k + 1]) {
        sweepMismatches++;
        fail(`sweep U+${Number(f[0]).toString(16).toUpperCase().padStart(4, '0')} context ${k}`);
      }
    });
  }
  console.log(`\nsweep: ${fmt(sweepCount)} code points x 3 contexts, ${sweepMismatches} mismatches`);
}

// ---- verdict ----------------------------------------------------------------------------------------
console.log(`\nstrings compared:        ${fmt(cases.length)} (${elapsed}s)`);
console.log(`token ids compared:      ${fmt(tokensCompared)}`);
console.log(`id mismatches:           ${idMismatches}`);
console.log(`query vector mismatches: ${queryMismatches}`);
console.log(`weights compared:        ${fmt(weightsCompared)}`);
console.log(`max relative weight error: ${maxRel.toExponential(3)} (limit ${TOLERANCE}) at ${maxRelAt}`);
console.log(`qweights.bin encoding:   ${meta.qweights.encoding}, ${meta.qweights.bytes} bytes, max relative error vs float32 ${meta.qweights.max_rel_error.toExponential(3)}`);
const mismatches = idMismatches + queryMismatches + sweepMismatches;
console.log(`\nstrings = ${cases.length}, mismatches = ${mismatches}, max relative weight error = ${maxRel.toExponential(3)}`);
const ok = failures.length === 0;
console.log(ok ? '\nPASS' : `\nFAIL (${failures.length} problems)`);
process.exit(ok ? 0 : 1);
