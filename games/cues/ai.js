// The computer player. It has no tricks the rules or the table do not give it: it lists strokes, plays each
// one out in the same physics engine the page uses, asks rules.js for the ruling, and judges the table that
// is left. The best few are then played again and again with its own cueing error added, and the one with the
// best average is the stroke it tries, with that error.
import { createEngine, copyBalls, rng, ballSpeed, squirt, GONE, REST } from "./physics.js";
import * as R from "./rules.js";

export const ENGINES = {}; for (const k in R.TABLES) ENGINES[k] = createEngine(R.TABLES[k]);
export const engineOf = (st) => ENGINES[R.GAMES[st.game].table];

// aim: standard deviation of the cueing direction, rad; speed: of the cue speed, as a share; tip: of the tip's
// place, in ball radii. A professional snooker player's aim is about 0.0005 rad (see snooker-break_README.md).
export const LEVELS = {
  easy: { name: "Easy", aim: { snooker: 0.0030, pool: 0.0080, carom: 0.0090 }, speed: 0.10, tip: 0.06, pots: 3, spins: 1, tries: 5, sweep: 9, run: 2, sides: false },
  medium: { name: "Medium", aim: { snooker: 0.0014, pool: 0.0032, carom: 0.0040 }, speed: 0.06, tip: 0.04, pots: 5, spins: 3, tries: 8, sweep: 15, run: 6, sides: false },
  hard: { name: "Hard", aim: { snooker: 0.0007, pool: 0.0012, carom: 0.0015 }, speed: 0.04, tip: 0.03, pots: 7, spins: 4, tries: 12, sweep: 21, run: 14, sides: true },
};
const now = () => performance.now();
const erf = (x) => { const t = 1 / (1 + 0.47047 * x); return 1 - t * (0.3480242 + t * (-0.0958798 + t * 0.7478556)) * Math.exp(-x * x); };
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// ---- which pots are on ------------------------------------------------------------------------------------
function clear(s, D, ax, ay, bx, by, skipA, skipB) {
  const ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy || 1e-9;
  for (let k = 0; k < s.n; k++) {
    if (k === skipA || k === skipB || s.st[k] === GONE) continue;
    const qx = s.x[k] - ax, qy = s.y[k] - ay, t = Math.max(0, Math.min(1, (qx * ux + qy * uy) / l2)), ex = qx - t * ux, ey = qy - t * uy; if (ex * ex + ey * ey < D * D) return false;
  }
  return true;
}
// The directions from (x, y) that pass between a pocket's two jaws: [middle, half width].
export function pocketWindow(T, x, y, k) {
  const [A, B] = T.arcs[k], base = Math.atan2((A[1] + B[1]) / 2 - y, (A[0] + B[0]) / 2 - x), give = T.id === "pool" ? 0.002 : 0.004;
  const side = (J) => { const qx = J[0] - x, qy = J[1] - y, d = Math.hypot(qx, qy), r = J[2] + T.R - give; if (d <= r) return null; const a = wrap(Math.atan2(qy, qx) - base); return a > 0 ? [1, a - Math.asin(r / d)] : [-1, a + Math.asin(r / d)]; };
  const a = side(A), b = side(B); if (!a || !b || a[0] === b[0]) return [base, -1];
  const hi = a[0] > 0 ? a[1] : b[1], lo = a[0] > 0 ? b[1] : a[1]; return [base + (hi + lo) / 2, (hi - lo) / 2];
}
// Straight pots from (cx, cy), with the chance that an aiming error of sd radians still drops the ball.
export function potOptions(T, s, cue, targets, sd, cx = s.x[cue], cy = s.y[cue]) {
  const out = [], { D, L, W, R: r } = T; if (!T.pockets) return out;
  for (const i of targets) for (let k = 0; k < 6; k++) {
    const x = s.x[i], y = s.y[i], [th, w] = pocketWindow(T, x, y, k); if (w <= 0) continue;
    const ux = Math.cos(th), uy = Math.sin(th), gx = x - D * ux, gy = y - D * uy, dx = gx - cx, dy = gy - cy, d = Math.hypot(dx, dy), c = d < 1e-3 ? 1 : (dx * ux + dy * uy) / d;
    if (c < 0.2 || gx < r || gx > L - r || gy < r || gy > W - r) continue;
    const [A, B] = T.arcs[k], px = (A[0] + B[0]) / 2, py = (A[1] + B[1]) / 2, run = Math.hypot(px - x, py - y);
    if (!clear(s, D, cx, cy, gx, gy, cue, i) || !clear(s, D, x, y, x + run * ux, y + run * uy, cue, i)) continue;
    const bx = dx > 0 ? (cx - r) / Math.max(1e-6, dx / d) : (L - r - cx) / Math.max(1e-6, -dx / d), by = dy > 0 ? (cy - r) / Math.max(1e-6, dy / d) : (W - r - cy) / Math.max(1e-6, -dy / d);
    const e = Math.hypot(sd * (1 + 0.8 * Math.max(0, 1 - Math.min(bx, by) / 0.12)) * d / (D * c), 0.0035 + 0.006 * (1 - c));
    out.push({ ball: i, pocket: k, p: erf(w / (Math.SQRT2 * e)), cut: Math.acos(Math.min(1, c)), d, run, gx, gy, th, w });
  }
  return out.sort((a, b) => b.p - a.p);
}
export function nearPocket(T, s, i) { let b = 0; const d = (k) => Math.hypot(T.drops[k][0] - s.x[i], T.drops[k][1] - s.y[i]); for (let k = 1; k < T.pockets; k++) if (d(k) < d(b)) b = k; return b; }
// Where the aim has to be for the object ball to leave along th, given speed and spin: throw, squirt and swerve
// are found by playing the stroke up to the contact and correcting.
export function solveAim(E, st, opt, shot) {
  const s0 = st.balls, cue = st.cue, D = E.T.D, x = s0.x[cue], y = s0.y[cue], cap = { after: 0, cue, tMax: 12 };
  let aim = Math.atan2(opt.gy - y, opt.gx - x) - squirt(E.T, shot.side), last = null;
  for (let n = 0; n < 5; n++) {
    const s = copyBalls(s0); E.strike(s, { ...shot, aim }, cue); const out = E.simulate(s, cap); let err;
    if (out.first !== opt.ball) { if (last === null) { aim += (n % 2 ? -1 : 1) * 0.3 * (n + 1) * D / opt.d * 0.2; continue; } return null; }
    err = wrap(Math.atan2(s.vy[opt.ball], s.vx[opt.ball]) - opt.th); if (Math.abs(err) < 2e-4) return aim;
    const slope = last && Math.abs(aim - last[0]) > 1e-9 ? (err - last[1]) / (aim - last[0]) : -opt.d / (D * Math.max(0.2, Math.cos(opt.cut))); last = [aim, err];
    aim -= Math.max(-0.05, Math.min(0.05, err / (slope || -1)));
  }
  return last && Math.abs(last[1]) < 4e-3 ? aim : null;
}

// The aim that sends the cue ball's middle past the object ball's by `off` diameters, to the right if positive.
export function solveContact(E, st, ball, off, shot) {
  const s0 = st.balls, cue = st.cue, D = E.T.D, dx = s0.x[ball] - s0.x[cue], dy = s0.y[ball] - s0.y[cue], d = Math.hypot(dx, dy);
  const first = Math.atan2(dy, dx) - Math.asin(Math.max(-1, Math.min(1, off * D / d))) - squirt(E.T, shot.side); let aim = first;
  for (let n = 0; n < 7; n++) {
    const s = copyBalls(s0); let v = null, near = Infinity; E.strike(s, { ...shot, aim }, cue);
    const out = E.simulate(s, { after: 0, cue, tMax: 12, record: { frame(s) { const q = Math.hypot(s0.x[ball] - s.x[cue], s0.y[ball] - s.y[cue]); if (q < near && s.st[ball] === REST && s.st[cue] !== GONE) { near = q; v = [s.vx[cue], s.vy[cue], s.x[cue], s.y[cue]]; } } } });
    if (!v || (out.first !== ball && near > 4 * D)) return first;
    const err = (v[0] * (s0.y[ball] - v[3]) - v[1] * (s0.x[ball] - v[2])) / (Math.hypot(v[0], v[1]) * D) - off; if (Math.abs(err) < 5e-4) break; aim += err * D / d;
  }
  return aim;
}

// ---- what a table is worth to the player whose turn it is ------------------------------------------------------
function prospects(st, lv, sd) {
  if (st.over) return 0; const T = R.tableOf(st), s = st.balls, g = st.game, run = lv.run;
  if (g === "carom") { const d = Math.hypot(s.x[0] - s.x[1], s.y[0] - s.y[1]) + Math.hypot(s.x[0] - s.x[2], s.y[0] - s.y[2]); return 0.5 - 0.05 * d; }
  if (st.inHand === "table") return 0.95 * (1 + run * 0.4) + 1.5;
  const val = (i) => (g === "snooker" ? (R.GAMES.snooker.balls[i].value ?? 1) : g === "english" ? (i === 2 ? 3 : 2) : 1), gain = g === "snooker" ? run : g === "english" ? run * 0.5 : run * 0.4;
  const targets = R.legal(st), spots = st.inHand ? [[R.BAULK, T.W / 2 + 0.2], [R.BAULK, T.W / 2 - 0.2], [R.BAULK, T.W / 2 + 0.05]] : [[s.x[st.cue], s.y[st.cue]]];
  let best = 0; for (const p of spots) for (const o of potOptions(T, s, st.cue, targets, sd, ...p)) best = Math.max(best, o.p * (val(o.ball) + gain));
  return best + (g === "english" ? 1 : 0);
}
function standing(st, me) {
  const you = 1 - me; if (st.over) return st.over.winner === me ? 60 : -60;
  if (st.game === "eight") return st.groups ? R.groupLeft(st, you).length - R.groupLeft(st, me).length : 0;
  if (st.game === "nine") return 0; return (st.scores[me] - st.scores[you]) * (st.game === "carom" ? 2 : 1);
}

// ---- thinking ------------------------------------------------------------------------------------------------------
export function think(state, level = "medium", seed = 1, ms = 1200) {
  const lv = LEVELS[level], E = engineOf(state), T = E.T, r = rng(seed), t0 = now(), me = state.turn, sd = lv.aim[T.id]; let st = state, sims = 0; const answer = {};
  if (st.choice) {
    answer.choice = st.choice.options.map(o => { const c = R.choose(R.clone(st), o.id), w = prospects(c, lv, sd); return { id: o.id, v: (c.turn === me ? w : -w) + (o.id === "play" ? 0.5 : 0) + (o.id === "back" && (level !== "hard" || st.misses > 2) ? -9 : 0) }; }).sort((a, b) => b.v - a.v)[0].id;
    return answer;                         // the page applies it and asks again if it is still this player's turn
  }
  const noisy = (shot, q = r) => ({ ...shot, aim: shot.aim + sd * q.gauss(), V: shot.V * (1 + lv.speed * q.gauss()), ...tip(shot.side + lv.tip * q.gauss(), shot.vert + lv.tip * q.gauss()) });
  const play = (st, shot, call) => {
    sims++; const s = copyBalls(st.balls); s.R0 = st.balls.R0; E.strike(s, { ...shot, elev: Math.max(shot.elev ?? 0, E.minElev(s, shot.aim, shot.vert, st.cue)) }, st.cue);
    const out = E.simulate(s, { cue: st.cue }); if (R.needsPocket(st)) call.pocket ??= out.events.find(e => e.drop === 8)?.k ?? nearPocket(T, st.balls, 8);   // a stroke at the 8 calls the pocket it is meant for
    else if (R.mustCall(st) && call.pocket === undefined) { const own = R.legal(st), d = out.events.filter(e => e.drop > 0), e = st.game === "nine" ? d.find(e => e.drop === 9) ?? d[0] : d.find(e => own.includes(e.drop)); if (e) call.ball = e.drop; call.pocket = e?.k ?? nearPocket(T, st.balls, call.ball); }
    const t = R.clone(st), b = standing(t, me), ruling = R.apply(t, out, s, call), w = prospects(t, lv, sd); return { v: standing(t, me) - b + (t.turn === me ? w : -w), ruling };
  };
  const cands = [], add = (st, shot, call, tag) => { const q = play(st, shot, call); cands.push({ st, shot, call, v: q.v, tag, ok: !q.ruling.foul }); };
  const late = (share) => now() - t0 > ms * share;

  const opening = openingShot(st, r, E); if (opening) { const p = R.clone(st); R.place(p, ...opening.place); return { place: opening.place, shot: noisy(opening.shot), call: {}, tag: "break" }; }

  // places for a ball in hand: behind good pots, or about the D
  const tables = []; const at = (x, y) => { const c = R.clone(st); return R.place(c, x, y) ? c : null; };
  if (st.inHand) {
    const spots = [], on = R.legal(st);
    if (st.inHand !== "D") for (const i of on) for (let k = 0; k < T.pockets; k++) {
      const [th, w] = pocketWindow(T, st.balls.x[i], st.balls.y[i], k); if (w <= 0) continue;
      for (const c of [0.15, -0.15, 0.5, -0.5]) for (const d of [0.3, 0.55]) spots.push([st.balls.x[i] - T.D * Math.cos(th) - d * Math.cos(th + c), st.balls.y[i] - T.D * Math.sin(th) - d * Math.sin(th + c)]);
    } else for (const y of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) for (const x of [0, 0.5]) spots.push([R.BAULK - x * R.D_RADIUS * Math.sqrt(1 - y * y), T.W / 2 + y * R.D_RADIUS]);
    const rated = spots.map(p => at(...p)).filter(Boolean).map(c => ({ c, w: Math.max(0, ...potOptions(T, c.balls, c.cue, on, sd).map(o => o.p)) + 0.01 * r() })).sort((a, b) => b.w - a.w);
    for (const q of rated) { if (tables.length >= (level === "easy" ? 2 : 4)) break; if (tables.every(c => Math.hypot(c.balls.x[c.cue] - q.c.balls.x[c.cue], c.balls.y[c.cue] - q.c.balls.y[c.cue]) > 0.08)) tables.push(q.c); }
  }
  if (!tables.length) tables.push(st);

  const vLow = T.id === "snooker" ? 0.55 : 0.5, top = T.cue.vMax * 0.8, call = (i, pocket) => ({ ball: i, pocket: R.needsPocket(st) || R.mustCall(st) ? pocket : undefined });
  let bestPot = 0;
  tables.forEach((st, n) => {
    const on = R.legal(st), val = (i) => (st.game === "snooker" ? R.GAMES.snooker.balls[i].value + 2 : 1), opts = potOptions(T, st.balls, st.cue, on, sd).filter(o => o.p > 0.03).sort((a, b) => b.p * val(b.ball) - a.p * val(a.ball)).slice(0, lv.pots);
    for (const o of opts) {
      bestPot = Math.max(bestPot, o.p); const a = T.P.aRoll, vo = 1.45 * Math.sqrt(2 * a * (o.run + 0.25)), vc = vo / Math.max(0.3, Math.cos(o.cut)), v0 = Math.hypot(vc, Math.sqrt(2 * a * o.d)) / ballSpeed(T, 1, 0);
      for (const f of [1.05, 1.6, 2.4, 3.4]) for (const vert of [0.1, -0.35, 0.4, -0.1].slice(0, lv.spins)) for (const side of lv.sides ? [0, 0.3, -0.3] : [0]) {
        const V = v0 * f; if (V > top || late(0.5 * (n + 1) / tables.length + 0.05)) continue; if (side && vert === -0.1) continue;
        const shot = { V: Math.max(vLow * 0.6, V), side, vert, elev: 0.03, aim: 0 }; shot.elev = Math.max(0.03, E.minElev(st.balls, Math.atan2(o.gy - st.balls.y[st.cue], o.gx - st.balls.x[st.cue]), vert, st.cue));
        const aim = solveAim(E, st, o, shot); if (aim === null) continue; add(st, { ...shot, aim }, call(o.ball, o.pocket), "pot");
      }
    }
    // every thickness of contact on every ball on, for cannons, in-offs, safeties and lucky finds
    const wide = !T.pockets || st.game === "english"; if (bestPot > 0.6 && !wide) return;
    const s = st.balls, x = s.x[st.cue], y = s.y[st.cue], near = on.map(i => [i, Math.hypot(s.x[i] - x, s.y[i] - y)]).sort((a, b) => a[1] - b[1]).slice(0, wide ? 2 : 5), m = wide ? lv.sweep * 2 + 1 : lv.sweep;
    const speeds = T.id === "carom" ? [1.6, 2.3, 3.2] : wide ? [0.7, 1.2, 1.9, 2.8] : [0.6, 1.0, 1.6, 2.4], spins = wide ? [[0, 0.2], [0.35, 0.2], [-0.35, 0.2], [0, -0.35]].slice(0, 1 + lv.spins) : [[0, 0.1], [0, -0.3]];
    const grid = []; for (const [i, d] of near) for (let k = 0; k < m; k++) for (const V of speeds) for (const [side, vert] of spins) grid.push([i, d, k, V, side, vert]);
    for (let k = grid.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [grid[k], grid[j]] = [grid[j], grid[k]]; }
    for (const [i, d, k, V, side, vert] of grid) { if (late(0.35 + 0.4 * (n + 1) / tables.length)) break; const off = 0.97 * (2 * (k + 0.5) / m - 1), aim = Math.atan2(s.y[i] - y, s.x[i] - x) + Math.asin(Math.max(-1, Math.min(1, off * T.D / Math.max(d, T.D)))) - squirt(T, side); add(st, { aim, V, side, vert, elev: 0.03 }, call(i), "sweep"); }
  });
  // nothing legal found: look for a way round off the cushions
  if (!cands.some(c => c.ok)) {
    const s0 = tables[0], on = R.legal(s0), found = []; for (let k = 0; k < 360 && !late(1.1); k++) for (const V of [1.3, 2.2]) { const s = copyBalls(s0.balls), aim = 2 * Math.PI * (k + r()) / 360; sims++; E.strike(s, { aim, V, side: 0, vert: 0.1, elev: 0.03 }, s0.cue); const o = E.simulate(s, { after: 0, cue: s0.cue, tMax: 8 }); if (on.includes(o.first)) found.push([aim, V, o.first]); }
    for (const [aim, V, i] of found.slice(0, 40)) add(s0, { aim, V, side: 0, vert: 0.1, elev: 0.03 }, call(i), "kick");
  }
  cands.sort((a, b) => b.v - a.v);
  // the best few again, with the player's own error
  const final = cands.slice(0, level === "easy" ? 5 : 9); for (const c of final) { c.sum = 0; c.n = 0; }
  for (let n = 0; n < lv.tries && !late(1.6); n++) for (const c of final) { c.sum += play(c.st, noisy(c.shot), c.call).v; c.n++; }
  for (const c of final) c.mean = c.n ? c.sum / c.n : c.v;
  final.sort((a, b) => b.mean - a.mean); const pick = final[0] ?? { st: tables[0], shot: { aim: r() * 6.28, V: 1.5, side: 0, vert: 0.1, elev: 0.03 }, call: call(R.legal(tables[0])[0], nearPocket(T, st.balls, R.legal(tables[0])[0])), tag: "hope" };
  return { place: st.inHand ? [pick.st.balls.x[st.cue], pick.st.balls.y[st.cue]] : null, plan: pick.shot, shot: noisy(pick.shot), call: pick.call, tag: pick.tag, value: pick.mean, sims, ms: now() - t0 };
}
function tip(side, vert) { const l = Math.hypot(side, vert), k = l > 0.49 ? 0.49 / l : 1; return { side: side * k, vert: vert * k }; }

// ---- set openings ---------------------------------------------------------------------------------------------------
export function openingShot(st, r = Math.random, E = engineOf(st)) {
  const T = E.T, s = st.balls;
  if (st.game === "snooker" && st.shots === 0) {     // thin off the end red with side, round the table and back to baulk
    const n = R.reds(st).length, i = n === 15 ? 11 : n === 10 ? 7 : 4, place = [R.BAULK, T.W / 2 - 0.056], at = R.clone(st); R.place(at, ...place);
    const shot = { V: 3.26 / ballSpeed(T, 1, 0.28), side: 0.49, vert: -0.1, elev: 0.03 }; return { place, shot: { ...shot, aim: solveContact(E, at, i, 0.697, shot) } };
  }
  if ((st.game === "eight" || st.game === "nine") && st.phase === "break") {
    const q = r() < 0.5 ? 1 : -1, x = T.L / 4 - 0.03, y = T.W / 2 + q * (st.game === "nine" ? 0.34 : 0.10), i = st.game === "nine" ? 1 : apex(st);
    return { place: [x, y], shot: { aim: Math.atan2(s.y[i] - y, s.x[i] - x), V: 6.0, side: 0, vert: 0.12, elev: 0.04 } };
  }
  return null;
}
const apex = (st) => { let b = 1; for (let i = 2; i < st.balls.n; i++) if (st.balls.x[i] < st.balls.x[b]) b = i; return b; };
