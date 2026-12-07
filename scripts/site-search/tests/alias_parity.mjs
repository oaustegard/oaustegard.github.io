#!/usr/bin/env node
// Alias rewrite parity: search/search.js applyAliases vs build_index.py apply_aliases (fixture from ref_index.py aliases).
//   node scripts/site-search/tests/alias_parity.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileAliases, applyAliases } from '../../../search/search.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = join(mkdtempSync(join(tmpdir(), 'alias-')), 'f.json');
const r = spawnSync('python3', [`${here}ref_index.py`, 'aliases', '--out', out], { stdio: ['ignore', 'inherit', 'inherit'] });
if (r.status !== 0) process.exit(1);
const { aliases, cases } = JSON.parse(readFileSync(out, 'utf8'));
const comp = compileAliases(aliases);
let bad = 0;
for (const [input, want] of cases) {
  const got = applyAliases(input, comp);
  if (got !== want) { bad++; console.log(`  FAIL ${JSON.stringify(input)}: js ${JSON.stringify(got)} != py ${JSON.stringify(want)}`); }
}
console.log(`alias cases: ${cases.length}, mismatches = ${bad}`);
console.log(bad ? 'FAIL' : 'PASS');
process.exit(bad ? 1 : 0);
