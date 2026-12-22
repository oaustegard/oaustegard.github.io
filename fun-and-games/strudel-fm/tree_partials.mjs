// Writes tree-partials.json: what a pluck at the tip of each branch of Eigentree 2026 sounds like, as [Hz, strength] pairs.
// Two branches per note, one for each ear. Run: node tree_partials.mjs > tree-partials.json
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../eigentree-2026.html', import.meta.url), 'utf8');
const E = new Function(html.match(/<script id="physics">([\s\S]*?)<\/script>/)[1] + '\nreturn Eigentree;')();
const { tree, S } = E.build(2026), rings = {};
tree.branches.forEach(b => (rings[b.midi] = rings[b.midi] || []).push(b));
const out = {};
for (const [midi, ring] of Object.entries(rings)) out[midi] = [ring[0], ring[3]].map(b => {   // opposite sides of the trunk
  const f0 = E.midiHz(b.midi), g = E.participation(tree, S.Phi, S.modes, b.tip, [0, 1, 0]), list = [];
  for (let m = 0; m < S.modes; m++) { const hz = S.omega[m] / (2 * Math.PI) * E.SPEEDUP; if (hz > 60) list.push([hz, g[m] ** 2 / S.omega[m] * (f0 / Math.max(f0, hz)) ** .75]); }
  list.sort((x, y) => y[1] - x[1]); list.length = 24; const sum = list.reduce((a, x) => a + x[1], 0);
  return list.map(([hz, s]) => [+hz.toFixed(3), +(s / sum).toFixed(5)]);
});
console.log(JSON.stringify(out));
