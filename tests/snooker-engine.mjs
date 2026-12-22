// Physics tests for fun-and-games/snooker-break. Run: node tests/snooker-engine.mjs
import assert from 'node:assert/strict';
import * as E from '../fun-and-games/snooker-break/engine.js';
import { BREAKS, PRO, STUDY } from '../fun-and-games/snooker-break/breaks.js';
import { potOptions } from '../fun-and-games/snooker-break/judge.js';

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok  ', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
const closest = (s) => {
  let m = 1;
  for (let i = 0; i < E.N; i++) for (let j = 0; j < i; j++) m = Math.min(m, Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) - E.D);
  return m;
};

// A search once won with the white 36 mm inside the brown.
test('no two balls overlap at the start, for any break on offer', () => {
  for (const k in BREAKS) for (let seed = 1; seed <= 50; seed++) assert.ok(closest(E.setup(BREAKS[k].shot, { seed })) > -1e-9, `${k}, rack ${seed}`);
});
test('every place the page allows clears the yellow, brown and green', () => {
  for (let dy = -0.3; dy <= 0.3; dy += 0.001) assert.ok(closest(E.setup({ y0: E.W / 2 + E.placeWhite(dy), aim: 0, v: 3, side: 0, vert: 0 })) > 0, `${dy.toFixed(3)} m`);
});
test('each break strikes the red it is named for', () => {
  for (const k in BREAKS) for (let seed = 1; seed <= 25; seed++) {
    const s = E.setup(E.perturb(BREAKS[k].shot, PRO, seed), { seed });
    assert.equal(E.simulate(s).first, BREAKS[k].red, `${k}, play ${seed}`);
  }
});
test('the same seed gives the same table to the last digit', () => {
  const play = () => { const s = E.setup(BREAKS.third.shot, { seed: 7 }); E.simulate(s); return [...s.x, ...s.y]; };
  assert.deepEqual(play(), play());
});
test('every ball ends at rest, on the table or in a pocket, with none overlapping', () => {
  for (const k in BREAKS) for (let seed = 1; seed <= 25; seed++) {
    const s = E.setup(E.perturb(BREAKS[k].shot, PRO, seed), { seed }); E.simulate(s);
    const on = [...s.st.keys()].slice(0, E.N).filter(i => s.st[i] !== E.GONE);
    for (const i of on) {
      assert.equal(s.st[i], E.REST, `${k} ${seed}: ball ${i} still moving`);
      assert.ok(s.x[i] > 0 && s.x[i] < E.L && s.y[i] > 0 && s.y[i] < E.W, `${k} ${seed}: ball ${i} off the table`);
      for (const j of on) if (j < i) assert.ok(Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) - E.D > -1e-5, `${k} ${seed}: balls ${i} and ${j} overlap`);
    }
  }
});
test('400 plays of each break agree with the published 100,000', () => {
  for (const k in BREAKS) {
    let sum = 0; const n = 400;
    for (let seed = 1; seed <= n; seed++) {
      const s = E.setup(E.perturb(BREAKS[k].shot, PRO, seed), { seed }); E.simulate(s);
      sum += potOptions(s, PRO.aim).reduce((m, o) => Math.max(m, o.p), 0);
    }
    // the spread of one play is under 0.25, so four standard errors are under 0.05
    assert.ok(Math.abs(sum / n - STUDY[k].pot) < 0.05, `${k}: ${(sum / n).toFixed(3)} against ${STUDY[k].pot}`);
  }
});
process.exit(failed ? 1 : 0);
