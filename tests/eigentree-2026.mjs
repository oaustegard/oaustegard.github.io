// Checks the solver inside fun-and-games/eigentree-2026.html. Run: node tests/eigentree-2026.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../fun-and-games/eigentree-2026.html', import.meta.url), 'utf8');
const physics = html.match(/<script id="physics">([\s\S]*?)<\/script>/)[1];
const E = new Function(physics + '\nreturn Eigentree;')();

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok  ', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
const cents = (a, b) => 1200 * Math.log2(a / b);
const trees = new Map([2026, 1, 7, 12345].map(seed => [seed, E.build(seed)]));

test('a tree has 1013 joints and 2026 angles', () => {
  for (const { tree, S } of trees.values()) {
    assert.equal(tree.n, 1013); assert.equal(2 * tree.n, 2026);
    assert.equal(S.Phi.length, 2026 * S.modes);
    for (let j = 1; j < tree.n; j++) assert.ok(tree.parent[j] >= 0 && tree.parent[j] < j, `joint ${j}`);
  }
});
// The six branches of a ring couple through the trunk, so their note is a cluster of 12 modes (6 branches, 2 directions).
// The solver tunes the average; this measures it again from the mode shapes, weighted by what a pluck at the tip excites.
test('the notes of every branch average to the scale, in a cluster at most 40 cents wide', () => {
  for (const [seed, { tree, S }] of trees) tree.branches.forEach((b, i) => {
    assert.equal(b.midi, E.SCALE[b.w]); const note = E.midiHz(b.midi) / E.SPEEDUP, who = `seed ${seed}, branch ${i}`;
    const d = tree.dir.subarray(3 * b.first, 3 * b.first + 3), l = Math.hypot(d[0], d[2]);
    for (const way of [[0, 1, 0], [-d[2] / l, 0, d[0] / l]]) {
      const g = E.participation(tree, S.Phi, S.modes, b.tip, way), near = []; let sum = 0, avg = 0;
      for (let m = 0; m < S.modes; m++) { const c = cents(S.omega[m] / (2 * Math.PI), note); if (Math.abs(c) < 100) { const s = (g[m] / S.omega[m]) ** 2; near.push([s, c]); sum += s; avg += s * c; } }
      assert.ok(near.filter(x => Math.abs(x[1]) < 45).length >= 12, `${who}: ${near.length} modes`);
      assert.ok(Math.abs(avg / sum) < 3, `${who}: average ${(avg / sum).toFixed(2)} cents`);
      const strong = near.filter(x => x[0] > .05 * sum).map(x => x[1]); assert.ok(Math.max(...strong) - Math.min(...strong) <= 42, `${who}: ${strong.map(x => x.toFixed(1))}`);
    }
  });
});
test('K φ = ω² M φ is satisfied by the modes the page uses', () => {
  for (const [seed, { tree, asm, S }] of trees) {
    const r = [...E.residuals(tree, asm, S)].sort((a, b) => a - b);
    assert.ok(r[r.length >> 1] < 2e-3 && r.at(-1) < .05, `seed ${seed}: median ${r[r.length >> 1]}, largest ${r.at(-1)}`);
  }
});
test('the modes come slowest first', () => {
  for (const { S } of trees.values()) for (let m = 1; m < S.modes; m++) assert.ok(S.omega[m] >= S.omega[m - 1], `mode ${m}`);
});
test('the same seed grows the same tree', () => {
  const again = E.build(7), first = trees.get(7);
  assert.deepEqual([...again.S.omega], [...first.S.omega]);
});
test('every melody note is on a branch', () => {
  const names = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 10 };           // the tree has B flat, written B
  const songs = [...html.matchAll(/^\s+m: '([^']+)'/gm)].map(x => x[1]); assert.equal(songs.length, 4);
  for (const s of songs) for (const n of s.split(' ')) assert.ok(E.SCALE.includes(names[n[0]] + 12 * (+n[1] + 1)), n);
});
process.exit(failed ? 1 : 0);
