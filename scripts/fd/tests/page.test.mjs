// Checks on fd.html and the modules together: one version number, no missing elements, no unknown modules.
// Run: node --test scripts/fd/tests/page.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../', import.meta.url);
const html = readFileSync(new URL('../../fd.html', dir), 'utf8');
const modules = readdirSync(dir).filter((f) => f.endsWith('.js'));
const source = Object.fromEntries(modules.map((f) => [f, readFileSync(new URL(f, dir), 'utf8')]));

test('every import and script tag asks for the same version', () => {
  const asked = [...html.matchAll(/\/scripts\/fd\/[\w-]+\.js(\?v=\d+)?/g), ...Object.values(source).flatMap((s) => [...s.matchAll(/from '\.\/[\w-]+\.js(\?v=\d+)?'/g)])];
  assert.ok(asked.length >= modules.length);
  assert.deepEqual([...new Set(asked.map((m) => m[1]))].length, 1, asked.map((m) => m[0]).join('\n'));
  assert.ok(asked[0][1], 'the version is present');
});

test('the page preloads every module and no other', () => {
  const preloaded = [...html.matchAll(/modulepreload" href="\/scripts\/fd\/([\w-]+\.js)/g)].map((m) => m[1]);
  assert.deepEqual(preloaded.sort(), modules.slice().sort());
});

test('every element app.js names exists in fd.html', () => {
  const ids = new Set([...html.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1]));
  const app = source['app.js'];
  const named = [...app.matchAll(/(?:\$|setText)\('([\w-]+)'/g), ...app.matchAll(/'((?:btn|sender|receiver|file|dir)-[\w-]+)'/g)].map((m) => m[1])
    .filter((id) => !id.endsWith('-'));
  assert.ok(named.length > 30);
  assert.deepEqual(named.filter((id) => !ids.has(id)), []);
  for (const which of ['invite', 'reply']) for (const id of [`btn-${which}-qr`, `${which}-qr`, `${which}-qr-block`]) assert.ok(ids.has(id), id);
});
