// Physics tests for games/cues. Run: node tests/cues-physics.mjs
import assert from 'node:assert/strict';
import * as P from '../games/cues/physics.js';
import * as R from '../games/cues/rules.js';
import { ENGINES, LEVELS, openingShot, solveContact, think } from '../games/cues/ai.js';
import { fate, preview, record, poseAt, Pose } from '../games/cues/stroke.js';

let failed = 0;
function test(name, fn) { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); } }
const DEG = Math.PI / 180, { pool, snooker, carom } = ENGINES, deg = (a) => a / DEG, within = (v, a, b, what) => assert.ok(v >= a && v <= b, `${what}: ${v.toFixed(3)}, expected ${a} to ${b}`);
const two = (E, x0, y0, x1, y1) => { const s = P.newBalls(2, E.T.R); [s.x[0], s.y[0], s.x[1], s.y[1]] = [x0, y0, x1, y1]; s.st[0] = s.st[1] = P.REST; return s; };
const shot = (o) => ({ aim: 0, V: 2, side: 0, vert: 0, elev: 0, ...o });
// A ball moving at v meets another `off` diameters to the right of full, from 4 mm away: how far the object ball's path
// is turned from the line of centres, in degrees, and the table just after.
function throwOf(E, off, v, spin = 0) {
  const { L, W, D } = E.T, s = two(E, L / 2 - Math.sqrt(1 - off * off) * D - 0.004, W / 2 - off * D, L / 2, W / 2); s.vx[0] = v; s.wz[0] = spin; s.st[0] = P.SLIDE; let line = 0;
  E.simulate(s, { after: 0.0005, record: { frame(s) { if (s.st[1] === P.REST) line = Math.atan2(s.y[1] - s.y[0], s.x[1] - s.x[0]); } } }); return deg(line - Math.atan2(s.vy[1], s.vx[1]));
}

test('a stun shot straight at a near ball stops the cue ball within 10 cm', () => {
  for (const E of [pool, snooker, carom]) { const s = two(E, 0.6, E.T.W / 2, 0.75, E.T.W / 2); let x = null; E.strike(s, shot({ V: 2.2, vert: -0.06 })); E.simulate(s, { after: 0.45, record: { frame(s) { if (x === null && s.st[1] !== P.REST) x = s.x[0]; } } }); within(Math.abs(s.x[0] - x), 0, 0.10, E.T.id); }
});
test('no stroke adds energy, and every ball comes to rest', () => {
  for (const [id, E] of Object.entries(ENGINES)) { const r = P.rng(5), { T } = E; for (let k = 0; k < 60; k++) {
    const s = P.newBalls(6, T.R); for (let i = 0; i < 6; i++) { s.x[i] = 0.3 + (T.L - 0.6) * (i + 0.2 + 0.6 * r()) / 6; s.y[i] = 0.2 + (T.W - 0.4) * r(); s.st[i] = P.REST; }
    const energy = (s) => { let e = 0; for (let i = 0; i < 6; i++) e += s.vx[i] ** 2 + s.vy[i] ** 2 + s.vz[i] ** 2 + 0.4 * T.R ** 2 * (s.wx[i] ** 2 + s.wy[i] ** 2 + s.wz[i] ** 2) + (s.st[i] === P.GONE ? 0 : 2 * P.G * (s.z[i] - T.R)); return e; };
    E.strike(s, shot({ aim: 2 * Math.PI * r(), V: 0.5 + T.cue.vMax * 0.8 * r(), side: 0.4 * (r() - 0.5), vert: 0.6 * (r() - 0.5), elev: 0.05 })); let last = energy(s), worst = 0; const out = E.simulate(s, { record: { frame(s, near) { if (near) return; const e = energy(s); worst = Math.max(worst, e - last); last = e; } } });
    assert.ok(worst < 2e-3 * T.cue.vMax ** 2, `${id} ${k}: energy rose by ${worst}`); assert.ok(out.done, `${id} ${k}: did not finish`);
    for (let i = 0; i < 6; i++) { assert.ok(s.st[i] === P.REST || s.st[i] === P.GONE); for (let j = 0; j < i; j++) if (s.st[i] !== P.GONE && s.st[j] !== P.GONE) assert.ok(Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) > T.D - 1e-5, `${id} ${k}: ${i} and ${j} overlap`); }
  } }
});
test('the 30 degree rule: a rolling cue ball leaves a half-ball hit about 34 degrees off its path', () => {
  const { T } = pool, s = two(pool, 0.9, T.W / 2 - 0.5 * T.D, 1.3, T.W / 2); s.vx[0] = 1.5; s.wy[0] = 1.5 / T.R; s.st[0] = P.ROLL; let a = 0; pool.simulate(s, { after: 0.6, record: { frame(s) { if (s.st[0] === P.ROLL && s.vy[0] < -0.01) a = -deg(Math.atan2(s.vy[0], s.vx[0])); } } }); within(a, 31, 36, 'degrees');
});
test('throw: more on a slow cut than a fast one, and side spin throws the other way', () => {
  const slow = throwOf(pool, 0.5, 0.45), fast = throwOf(pool, 0.5, 4); within(slow, 3.5, 6, 'slow half-ball stun, degrees'); within(fast, 0.5, 2, 'fast half-ball stun, degrees');
  const right = throwOf(pool, 0, 0.6, 12), left = throwOf(pool, 0, 0.6, -12); within(Math.abs(right), 1, 5, 'spin throw, degrees'); assert.ok(right * left < 0, 'left and right side throw opposite ways');
});
test('side pushes the cue ball off the line of the cue, and a raised cue brings it back', () => {
  within(deg(Math.abs(P.squirt(pool.T, 0.5))), 1, 3, 'squirt at the most side, degrees');
  const end = (elev) => { const s = P.newBalls(1, pool.T.R); s.x[0] = 0.4; s.y[0] = pool.T.W / 2; s.st[0] = P.REST; pool.strike(s, shot({ side: 0.4, V: 2, elev })); let y = 0; pool.simulate(s, { tMax: 3, record: { frame(s) { if (s.x[0] < 1.9 && s.vx[0] > 0) y = s.y[0]; } } }); return y - pool.T.W / 2; };
  assert.ok(end(0) > 0.02, 'right side sends it left'); assert.ok(end(8 * DEG) < end(0) - 0.02, 'swerve pulls it back to the right');
});
test('a steep cue jumps over a ball, a level one does not', () => {
  const jump = (elev, V) => { const s = two(pool, 0.6, pool.T.W / 2, 0.95, pool.T.W / 2); pool.strike(s, shot({ elev, V })); return pool.simulate(s, { tMax: 6 }); };
  assert.equal(jump(0.02, 4).first, 1); assert.equal(jump(0.02, 4).jumped, -1); assert.equal(jump(45 * DEG, 5).jumped, 1);
});
test('full power crosses the table 3 to 6 times', () => {
  for (const [id, E] of Object.entries(ENGINES)) { const { T } = E, s = P.newBalls(1, T.R); s.x[0] = T.L * 0.2; s.y[0] = T.W * 0.37; s.st[0] = P.REST; E.strike(s, shot({ V: T.cue.vMax })); let d = 0, x = s.x[0]; E.simulate(s, { record: { frame(s) { d += Math.abs(s.x[0] - x); x = s.x[0]; } } }); within(d / T.L, 3, 6, id); }
});
test('pool: a ball rolled up and down the table goes as far as in Alciatore, TP B.6', () => {
  const E = pool, { T } = E; for (const [mph, want] of [[1.5, 0.903], [3, 1.684], [7, 3.005], [12, 3.69], [20, 4.715]]) {
    const v = mph * 0.44704, s = P.newBalls(1, T.R); s.x[0] = T.R + 0.001; s.y[0] = T.W * 0.3; s.vx[0] = v; s.wy[0] = v / T.R; s.st[0] = P.ROLL; const n = E.simulate(s).events.filter(e => e.wall === 0).length, at = (s.x[0] - T.R) / (T.L - T.D); within((n + (n % 2 ? 1 - at : at)) / want, 0.96, 1.04, `${mph} mph, share of the published distance`);
  }
});
test('no contact is reported with a negative speed, in the packs where it used to happen', () => {
  for (const [game, seeds] of [['snooker', [53, 54, 55]], ['eight', [1, 2]], ['nine', [1, 2]]]) for (const seed of seeds) { const st = R.create(game, {}, seed), E = ENGINES[R.GAMES[game].table]; if (seed === 53) R.place(st, 0.737, 0.833); E.strike(st.balls, seed === 53 ? { V: 2.5290642501390175, side: 0.49, vert: -0.1, elev: 0.037253707189944585, aim: -0.05866929553900273 } : shot({ V: 3, elev: 0.05 }), 0); for (const e of E.simulate(st.balls, { cue: 0 }).events) if (e.v !== undefined) assert.ok(e.v >= 0, `${game} ${seed}: ${e.v}`); }
});
test('where the struck ball goes is known before it gets there: its pocket, or a place on the table', () => {
  let pots = 0; for (const game of ['eight', 'nine', 'snooker', 'english']) { const r = P.rng(5), E = ENGINES[R.GAMES[game].table]; for (let n = 0; n < 60; n++) {
    const st = R.create(game, {}, n), s = st.balls; for (let i = 0; i < s.n; i++) { let ok; do { s.x[i] = 0.1 + r() * (E.T.L - 0.2); s.y[i] = 0.1 + r() * (E.T.W - 0.2); ok = true; for (let j = 0; j < i; j++) if (Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) < E.T.D * 1.05) ok = false; } while (!ok); }
    const a = 2 * Math.PI * r(), rec = record(E, s, shot({ aim: a, V: 1 + 3 * r(), elev: E.minElev(s, a, 0, st.cue) }), st.cue, new Pose().rest(s)), i = rec.out.first; if (i < 0) continue; const f = fate(rec, i, E.T.drops), e = rec.ends.find(e => e.i === i && e.k !== undefined);
    assert.equal(f.k, e?.k); pots += !!e; assert.ok([...f.from, ...f.to, f.t0, f.t1].every(Number.isFinite) && f.t1 >= f.t0 && f.to[0] > -0.2 && f.to[0] < E.T.L + 0.2, `${game} ${n}: ${JSON.stringify(f)}`);
  } } assert.ok(pots >= 5, `${pots} pots in the sample`);
});
test('the same stroke gives the same table to the last digit', () => {
  const play = () => { const st = R.create('eight', {}, 9), o = openingShot(st, P.rng(1)); R.place(st, ...o.place); pool.strike(st.balls, o.shot); pool.simulate(st.balls); return [...st.balls.x, ...st.balls.y]; }; assert.deepEqual(play(), play());
});
test('what the guide shows is what the stroke does', () => {
  for (const game of ['eight', 'nine', 'snooker', 'carom', 'english']) { const r = P.rng(3); for (let k = 0; k < 12; k++) {
    const st = R.create(game, {}, k), E = ENGINES[R.GAMES[game].table], sh = shot({ aim: 0.25 * (r() - 0.5), V: 1 + 2 * r(), side: 0.5 * (r() - 0.5), vert: 0.3 * (r() - 0.5), elev: 0.04 }), p = preview(E, st, sh), pose = new Pose().rest(st.balls), rec = record(E, st.balls, sh, st.cue, pose);
    assert.equal(p.ball, rec.out.first, `${game} ${k}: first ball`); poseAt(rec, rec.duration, E, pose, E.T.drops); for (let i = 0; i < st.balls.n; i++) if (rec.end.st[i] !== P.GONE) assert.ok(Math.hypot(pose.pos[i * 4] - rec.end.x[i], pose.pos[i * 4 + 1] - rec.end.y[i]) < 1e-4, `${game} ${k}: ball ${i} is drawn where it stops`);
  } }
});
test('the aim solver finds the contact it is asked for, with side and swerve in the way', () => {
  for (const off of [-0.8, -0.5, 0, 0.3, 0.7]) for (const side of [-0.4, 0, 0.4]) { const s = two(pool, 0.5, 0.5, 1.7, 0.7), st = { balls: s, cue: 0 }, sh = shot({ side, V: 1.8, elev: 0.06 }); sh.aim = solveContact(pool, st, 1, off, sh); const p = preview(pool, st, sh, 0); assert.equal(p.ball, 1); within(p.off - off, -0.02, 0.02, `off ${off}, side ${side}`); }
});
test('a white that hits nothing is shown with the ball it is meant for', () => {
  const E = ENGINES.snooker, D = E.T.D, blue = 19, black = 21, st = R.create('snooker', {}, 1), s = st.balls; s.st.fill(P.GONE); const put = (i, x, y) => { s.x[i] = x; s.y[i] = y; s.st[i] = P.REST; }; put(0, 1.2, 0.75); put(blue, 3.2, 0.35); put(black, 2.7, 0.335); st.on = blue;
  const look = (off, V, meant) => { const sh = shot({ V, elev: 0.03 }); sh.aim = solveContact(E, st, blue, off, shot({ V: 3, elev: 0.03 })); return preview(E, st, sh, 0.35, meant); }, hard = look(0.4, 3), called = { ball: blue, sure: true, on: [blue] };
  const soft = look(0.4, 0.6); assert.equal(hard.ball, blue); assert.equal(soft.ball, -1); const end = soft.path.at(-1), n = soft.near; assert.ok(soft.path.some(p => Math.hypot(p[0] - s.x[black], p[1] - s.y[black]) < 2.2 * D), 'the white passes close by the black');
  assert.deepEqual([n.ball, n.miss], [blue, 0]); within(Math.hypot(n.at[0] - hard.ghost[0], n.at[1] - hard.ghost[1]), 0, 1e-3, 'where a harder stroke touches the blue'); within(n.short - Math.hypot(n.at[0] - end[0], n.at[1] - end[1]), -1e-9, 1e-9, 'how far short'); within(soft.dir - soft.shot.aim, -0.01, 0.01, 'the way it was going');
  const wide = look(1.3, 0.6); assert.equal(wide.near.ball, black, 'nothing picked: the ball the white passes'); assert.deepEqual([look(1.3, 0.6, called).near.ball, look(1.3, 3, called).near.ball], [blue, blue]); within(look(1.3, 3, called).near.miss, 0.2 * D, 0.4 * D, 'the gap to the blue');
  assert.equal(look(1.3, 0.6, { on: [blue] }).near.ball, blue, 'the ball on before another'); assert.equal(look(-6, 0.6).near, null); assert.equal(look(-6, 0.6, called).near.ball, blue); assert.equal(look(-6, 0.6, { ball: blue }).near, null);
  put(black, 3.0, 0.39); assert.equal(look(0, 0.4, called).near.ball, black, 'a ball in the way is the one a harder stroke would hit');
});
test('the computer opens every game without a foul, at every level', () => {
  for (const level of Object.keys(LEVELS)) for (const [game, n] of [['eight', 4], ['nine', 4], ['snooker', 6]]) for (let k = 0; k < n; k++) {
    const st = R.create(game, {}, 40 + k), E = ENGINES[R.GAMES[game].table], a = think(st, level, k, 200); R.place(st, ...a.place); const s = P.copyBalls(st.balls); E.strike(s, a.shot, st.cue); const out = E.simulate(s, { cue: st.cue }), r = R.apply(st, out, s, a.call); if (out.events.some(e => e.drop === 0)) continue;   // a scratch is bad luck
    assert.ok(!r.foul || level === 'easy', `${game}, ${level}, ${k}: ${r.text}`);
  }
});
process.exit(failed ? 1 : 0);
