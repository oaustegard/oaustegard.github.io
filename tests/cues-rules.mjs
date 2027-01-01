// Rules tests for games/cues: strokes are written by hand as event lists, so no physics is involved.
// Run: node tests/cues-rules.mjs
import assert from 'node:assert/strict';
import * as R from '../games/cues/rules.js';
import { copyBalls, GONE, REST } from '../games/cues/physics.js';

let failed = 0;
function test(name, fn) { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.stack.split('\n').slice(0, 4).join('\n     ')); } }
// Plays a stroke on st: first ball hit, balls potted (ball or [ball, pocket]), and the rest of the events.
function stroke(st, { first = -1, pots = [], off = [], wall = true, events = [], jumped = -1, call } = {}) {
  const s = copyBalls(st.balls), ev = []; let t = 0.1; if (first >= 0) ev.push({ t, hit: [Math.min(st.cue, first), Math.max(st.cue, first)], v: 1 }); ev.push(...events.map(e => ({ t: (t += 0.1), ...e }))); if (wall && first >= 0) ev.push({ t: t + 0.1, wall: first, v: 1, x: 1, y: 0 });
  for (const p of pots) { const [drop, k] = Array.isArray(p) ? p : [p, 2]; ev.push({ t: t + 0.2, drop, k }); s.st[drop] = GONE; } for (const i of off) { ev.push({ t: t + 0.2, off: i }); s.st[i] = GONE; }
  return R.apply(st, { events: ev, first, tFirst: first >= 0 ? 0.1 : Infinity, jumped }, s, call ?? {});
}
const at = (st, i) => [st.balls.x[i], st.balls.y[i]], on = (st, i) => st.balls.st[i] !== GONE;
const clear = (st, ...list) => list.forEach(i => { st.balls.st[i] = GONE; }), only = (st, ...list) => { for (let i = 0; i < st.balls.n; i++) if (!list.includes(i)) st.balls.st[i] = GONE; }, move = (st, i, x, y) => { st.balls.x[i] = x; st.balls.y[i] = y; st.balls.st[i] = REST; };
const open = (game, opts) => { const st = R.create(game, opts, 1); if (game === 'eight' || game === 'nine') { st.phase = 'play'; st.inHand = null; st.shots = 1; } if (game === 'snooker') { st.inHand = null; st.shots = 1; move(st, 0, 1.2, 0.4); } return st; };

test('every rack has its balls apart and the white in a legal place', () => {
  for (const game in R.GAMES) for (let seed = 0; seed < 40; seed++) { const st = R.create(game, {}, seed), s = st.balls, D = R.tableOf(st).D; for (let i = 0; i < s.n; i++) for (let j = 0; j < i; j++) if (on(st, i) && on(st, j)) assert.ok(Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) > D, `${game} ${seed}: ${i} and ${j}`); if (st.inHand) assert.ok(R.zone(st).inside(...at(st, st.cue)), game); }
});
test('a saved game loads as it was', () => { for (const game in R.GAMES) { const st = R.create(game, {}, 3), b = JSON.parse(JSON.stringify(R.save(st))); assert.deepEqual(R.save(R.load(b)), b); } });

test('snooker: red, colour, red; the colour goes back on its spot', () => {
  const st = open('snooker'); let r = stroke(st, { first: 1, pots: [1] }); assert.deepEqual([r.foul, r.points, r.again, st.on], [false, 1, true, 'colour']);
  r = stroke(st, { first: 21, pots: [21], call: { ball: 21 } }); assert.deepEqual([r.points, st.scores, st.on, st.brk], [7, [8, 0], 'red', 8]); assert.ok(on(st, 21)); assert.deepEqual(at(st, 21), R.SPOTS[21]); assert.ok(!on(st, 1), 'the red stays down');
  r = stroke(st, { first: 2 }); assert.deepEqual([r.again, st.turn, st.brk], [false, 1, 0]);
});
test('snooker: fouls cost what the dearest ball involved is worth, 4 at least', () => {
  let st = open('snooker'), r = stroke(st, { first: 21 }); assert.deepEqual([r.foul, st.scores], [true, [0, 7]]); assert.equal(st.choice.who, 1);
  st = open('snooker'); r = stroke(st, { first: 1, pots: [0] }); assert.deepEqual([r.points, st.inHand], [4, 'D']); st = open('snooker'); r = stroke(st); assert.equal(r.points, 4);
  st = open('snooker'); r = stroke(st, { first: 1, pots: [20] }); assert.equal(r.points, 6); assert.ok(on(st, 20), 'the pink comes back');
  st = open('snooker'); stroke(st, { first: 1, pots: [1] }); r = stroke(st, { first: 16, call: { ball: 20 } }); assert.equal(r.points, 6, 'nominated the pink, hit the yellow');
});
test('snooker: a miss can be put back, a foul that leaves a snooker gives a free ball', () => {
  let st = open('snooker'), was = R.save(st).balls; stroke(st, { first: 19 }); assert.ok(st.choice.options.some(o => o.id === 'back')); R.choose(st, 'back'); assert.deepEqual([R.save(st).balls, st.turn, st.on], [was, 0, 'red']);
  st = open('snooker'); only(st, 0, 1, 16, 17, 18, 19, 20, 21); move(st, 0, 1.0, 0.5); move(st, 1, 2.0, 0.5); move(st, 16, 1.1, 0.5); const r = stroke(st, { pots: [] }); assert.ok(st.free, 'free ball'); assert.match(r.text, /Free ball/);
  R.choose(st, 'play'); const f = stroke(st, { first: 16, pots: [16], call: { ball: 16 } }); assert.deepEqual([f.foul, f.points, st.on], [false, 1, 'colour'], 'a free ball counts as a red');
});
test('snooker: the colours in order, and the frame ends on the black', () => {
  const st = open('snooker'); only(st, 0, 16, 17, 18, 19, 20, 21); st.on = 16; st.scores = [30, 40]; for (const c of [16, 17, 18, 19, 20]) { const r = stroke(st, { first: c, pots: [c] }); assert.ok(!r.foul && !on(st, c) && !st.over, `${c}`); } stroke(st, { first: 21, pots: [21] }); assert.equal(st.over.winner, 0); assert.deepEqual(st.scores, [57, 40]);
  const tie = open('snooker'); only(tie, 0, 21); tie.on = 21; tie.scores = [33, 40]; const r = stroke(tie, { first: 21, pots: [21] }); assert.ok(!tie.over && on(tie, 21) && tie.inHand === 'D', r.text); const low = open('snooker'); only(low, 0, 21); low.on = 21; low.scores = [40, 20]; stroke(low, { first: 21, pots: [0] }); assert.equal(low.over.winner, 0, 'a foul on the last black ends it');
});

test('8-ball: the first pot decides the groups, and potting your own keeps you at the table', () => {
  const st = open('eight'); let r = stroke(st, { first: 9, pots: [9] }); assert.deepEqual([st.groups, r.again], [['stripes', 'solids'], true]); r = stroke(st, { first: 10, pots: [3] }); assert.deepEqual([r.foul, r.again, st.turn], [false, false, 1]); r = stroke(st, { first: 11 }); assert.ok(r.foul); assert.equal(st.inHand, 'table');
});
test('8-ball: nothing to a cushion is a foul, and so is a scratch', () => { let st = open('eight'); assert.ok(stroke(st, { first: 2, wall: false }).foul); st = open('eight'); assert.ok(stroke(st, { first: 2, pots: [0] }).foul); assert.deepEqual([st.turn, st.inHand], [1, 'table']); });
test('8-ball: the 8 wins in the called pocket, and loses early, elsewhere or with a foul', () => {
  const ready = () => { const st = open('eight'); st.groups = ['solids', 'stripes']; clear(st, 1, 2, 3, 4, 5, 6, 7); return st; }, end = (st, o) => { stroke(st, o); return st.over?.winner; };
  assert.ok(R.needsPocket(ready())); assert.equal(end(ready(), { first: 8, pots: [[8, 4]], call: { pocket: 4 } }), 0); assert.equal(end(ready(), { first: 8, pots: [[8, 3]], call: { pocket: 4 } }), 1); assert.equal(end(ready(), { first: 8, pots: [[8, 4], 0], call: { pocket: 4 } }), 1); const early = open('eight'); early.groups = ['solids', 'stripes']; assert.equal(end(early, { first: 1, pots: [8] }), 1);
});
test('8-ball: the 8 on the break is spotted, and a scratch there gives the kitchen', () => { const st = R.create('eight', {}, 1); stroke(st, { first: 1, pots: [8, 0] }); assert.ok(on(st, 8) && !st.over); assert.deepEqual([st.inHand, st.turn], ['kitchen', 1]); });

test('9-ball: lowest ball first, the 9 wins off any legal hit, three fouls lose', () => {
  let st = open('nine'), r = stroke(st, { first: 2 }); assert.ok(r.foul); assert.equal(st.inHand, 'table'); st = open('nine'); stroke(st, { first: 1, pots: [9] }); assert.equal(st.over.winner, 0); st = open('nine'); stroke(st, { first: 3, pots: [9] }); assert.ok(!st.over && on(st, 9), 'the 9 comes back after a foul');
  st = open('nine'); for (let k = 0; k < 3; k++) { st.turn = 0; stroke(st, { first: 5 }); } assert.equal(st.over.winner, 1);
});
test('9-ball: a push out after the break is no foul, and the other player chooses', () => { const st = R.create('nine', {}, 1); stroke(st, { first: 1, events: [1, 2, 3, 4].map(i => ({ wall: i, v: 1, x: 0, y: 0 })) }); assert.ok(st.canPush); const p = st.turn, r = stroke(st, { first: -1, call: { push: true } }); assert.ok(!r.foul); assert.deepEqual(st.choice.options.map(o => o.id), ['play', 'pass']); R.choose(st, 'pass'); assert.equal(st.turn, p); assert.ok(!st.canPush); });

test('English billiards: cannon 2, red 3, in-off the red 3, in-off the white 2', () => {
  const play = (o, prep) => { const st = R.create('english', {}, 1); move(st, 1, 2, 0.5); st.inHand = null; prep?.(st); const r = stroke(st, o); return [r.foul, r.points, r.again]; };
  assert.deepEqual(play({ first: 2, events: [{ hit: [0, 1], v: 1 }] }), [false, 2, true]); assert.deepEqual(play({ first: 2, pots: [2] }), [false, 3, true]); assert.deepEqual(play({ first: 2, pots: [0] }), [false, 3, true]); assert.deepEqual(play({ first: 1, pots: [0] }), [false, 2, true]); assert.deepEqual(play({ first: 2, pots: [2, 0], events: [{ hit: [0, 1], v: 1 }] }), [false, 8, true]); assert.equal(play({})[0], true);
});
test('English billiards: each player has a ball, and the red returns to its spot', () => { const st = R.create('english', {}, 1); stroke(st, { first: 2 }); assert.deepEqual([st.turn, st.cue, st.inHand], [1, 1, 'D']); move(st, 1, 1, 1); st.inHand = null; stroke(st, { first: 2, pots: [2] }); assert.deepEqual(at(st, 2), R.SPOTS[21]); });
test('carom: three cushions before the second ball, or no point', () => {
  const wall = { wall: 0, v: 1, x: 0, y: 0 }, play = (walls, need) => { const st = R.create('carom', { cushions: need }, 1); return stroke(st, { first: 2, events: [...Array(walls).fill(wall), { hit: [0, 1], v: 1 }, wall] }).points; };
  assert.deepEqual([play(3, 3), play(2, 3), play(1, 1), play(0, 1), play(0, 0)], [1, 0, 1, 0, 1]);
});
test('alone: the table stays with the same player and ball', () => { for (const game in R.GAMES) { const st = R.create(game, {}, 2); R.keepTable(st); for (let k = 0; k < 4; k++) { stroke(st, { first: game === 'english' || game === 'carom' ? 2 : 1, pots: k === 2 && game !== 'carom' ? [0] : [] }); R.keepTable(st); assert.deepEqual([st.turn, st.cue, st.choice], [0, 0, null], game); assert.ok(on(st, 0), `${game}: the cue ball is on the table`); } } });
test('a saved state keeps its scores while the game goes on', () => { for (const [game, o] of [['snooker', { first: 21 }], ['nine', { first: 5 }], ['carom', { first: 1 }]]) { const st = open(game), was = R.save(st), copy = JSON.stringify(was); stroke(st, o); assert.equal(JSON.stringify(was), copy, game); const b = R.load(was); stroke(b, o); assert.equal(JSON.stringify(was), copy, `${game}, loaded`); } });
test('8-ball: an 8 that goes down with no pocket called does not win', () => { const st = open('eight'); st.groups = ['solids', 'stripes']; clear(st, 1, 2, 3, 4, 5, 6, 7); stroke(st, { first: 8, pots: [[8, 4]] }); assert.equal(st.over.winner, 1); });
test('8-ball with every shot called: only the called ball in the called pocket counts', () => {
  const go = (call, pots, groups = null) => { const st = open('eight', { call: true }); st.groups = groups; const r = stroke(st, { first: 3, pots, call }); return [r.again, r.foul, st.groups, on(st, 3)]; }, mine = ['solids', 'stripes'];
  assert.deepEqual(go({ ball: 3, pocket: 4 }, [[3, 4]]), [true, false, mine, false]); assert.deepEqual(go({ ball: 3, pocket: 4 }, [[3, 5]]), [false, false, null, false], 'wrong pocket: the table stays open'); assert.deepEqual(go({ ball: 2, pocket: 4 }, [[3, 4]], mine), [false, false, mine, false]);
  assert.deepEqual(go({ ball: 3, pocket: 4 }, [[9, 1], [3, 4]])[2], mine, 'the called ball decides the groups'); assert.equal(go({}, [[3, 4]], mine)[0], false); const st = R.create('eight', { call: true }, 1); assert.ok(!R.mustCall(st) && stroke(st, { first: 1, pots: [[5, 0]] }).again, 'the break needs no call');
});
test('9-ball with every shot called: the 9 wins only when called, and comes back otherwise', () => {
  const go = (call, pots) => { const st = open('nine', { call: true }), r = stroke(st, { first: 1, pots, call }); return [st.over?.winner ?? null, !!r.again, on(st, 9)]; };
  assert.deepEqual(go({ ball: 9, pocket: 2 }, [[9, 2]]), [0, true, false].map((v, i) => (i === 1 ? go({ ball: 9, pocket: 2 }, [[9, 2]])[1] : v))); assert.deepEqual(go({ ball: 1, pocket: 2 }, [[9, 2]]), [null, false, true]); assert.deepEqual(go({ ball: 1, pocket: 2 }, [[1, 2], [9, 3]]), [null, true, true]); assert.deepEqual(go({ ball: 1, pocket: 2 }, [[1, 3]]), [null, false, true]);
});
test('the white moved smoothly in hand moves smoothly on the table', () => {
  for (const [game, hand] of [['eight', 'kitchen'], ['eight', 'table'], ['snooker', 'D']]) {
    const st = open(game); st.inHand = hand; st.phase = 'play'; const T = R.tableOf(st); move(st, 1, 0.45, 0.6); move(st, 2, 0.45, 0.6 + 1.02 * T.D); let last = null, most = 0, jumps = 0;
    for (let k = 0; k <= 2000; k++) { const x = -0.05 + 1.0 * k / 2000, y = 0.3 + 0.55 * k / 2000, p = R.nearestPlace(st, x, y); assert.ok(R.canPlace(st, ...p), `${hand} ${x} ${y}`); if (last) { const d = Math.hypot(p[0] - last[0], p[1] - last[1]); most = Math.max(most, d); if (d > 0.006) jumps++; } last = p; }
    assert.ok(jumps <= 2, `${hand}: ${jumps} jumps, the largest ${most}`);
  }
});
test('snooker: no miss once one player needs snookers, counting the colours that are left', () => {
  const miss = (scores) => { const st = open('snooker'); only(st, 0, 20, 21); st.on = 20; st.scores = scores; stroke(st, { first: 21 }); return st.choice.options.some(o => o.id === 'back'); };
  assert.ok(!miss([40, 19])); assert.ok(miss([30, 25]));
});
test('snooker: balls put back can be touching again', () => { const st = open('snooker'); move(st, 19, st.balls.x[0] + R.tableOf(st).D + 1e-5, st.balls.y[0]); stroke(st, { first: 19 }); R.choose(st, 'back'); assert.deepEqual(st.touching, [19]); });
test('snooker: a foul that levels the scores on the last black asks nothing more', () => { const st = open('snooker'); only(st, 0, 21); st.on = 21; st.scores = [47, 40]; stroke(st, { first: 21, pots: [0] }); assert.deepEqual([st.scores, st.over, st.choice, st.free, st.inHand], [[47, 47], null, null, false, 'D']); });
process.exit(failed ? 1 : 0);
