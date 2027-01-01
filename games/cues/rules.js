// The rules of the five games, kept apart from drawing and input so that tests and the computer player
// run exactly what the page runs. A state is plain data; apply() takes the events of one stroke and
// returns the ruling, changing the state it is given (copy it first with clone()).
import { makeTable, newBalls, copyBalls, packBalls, unpackBalls, rng, GONE, REST } from "./physics.js";

export const TABLES = { snooker: makeTable("snooker"), pool: makeTable("pool"), carom: makeTable("carom") };
const SN = TABLES.snooker, PO = TABLES.pool, CA = TABLES.carom;
export const BAULK = 0.737, D_RADIUS = 0.292;
export const SPOTS = { 16: [BAULK, SN.W / 2 - D_RADIUS], 17: [BAULK, SN.W / 2 + D_RADIUS], 18: [BAULK, SN.W / 2], 19: [SN.L / 2, SN.W / 2], 20: [0.75 * SN.L, SN.W / 2], 21: [SN.L - 0.324, SN.W / 2] };
export const FOOT = [0.75 * PO.L, PO.W / 2];

// ---- the balls ---------------------------------------------------------------------------------------
const B = (name, css, extra) => ({ name, css, ...extra });
const WHITE = B("white", "#f4eddb", { dots: true });
const POOL = ["#f2b705", "#1446a0", "#d21f26", "#4b2a86", "#ef6a1a", "#0d6b3c", "#7a1420", "#111214"];
const poolBall = (n) => B(`${n}`, POOL[(n - 1) % 8], { num: n, stripe: n > 8 });
export const GAMES = {
  snooker: { name: "Snooker", table: "snooker", balls: [WHITE, ...Array.from({ length: 15 }, () => B("red", "#b3131b", { value: 1 })),
    B("yellow", "#f0c020", { value: 2 }), B("green", "#0b6b3a", { value: 3 }), B("brown", "#6e3a1c", { value: 4 }), B("blue", "#1b4fc4", { value: 5 }), B("pink", "#ef8aa5", { value: 6 }), B("black", "#131316", { value: 7 })] },
  english: { name: "English billiards", table: "snooker", balls: [WHITE, B("yellow", "#f0c020", { dots: true }), B("red", "#b3131b", { value: 3 })] },
  carom: { name: "Carom billiards", table: "carom", balls: [WHITE, B("yellow", "#f0c020", { dots: true }), B("red", "#b3131b", { dots: true })] },
  eight: { name: "8-ball", table: "pool", balls: [WHITE, ...Array.from({ length: 15 }, (_, i) => poolBall(i + 1))] },
  nine: { name: "9-ball", table: "pool", balls: [WHITE, ...Array.from({ length: 9 }, (_, i) => poolBall(i + 1))] },
};
export const tableOf = (st) => TABLES[GAMES[st.game].table];
export const COLOURS = [16, 17, 18, 19, 20, 21];
const value = (i) => GAMES.snooker.balls[i]?.value ?? 0;
export const nameOf = (st, i) => GAMES[st.game].balls[i].name;

// ---- set-up --------------------------------------------------------------------------------------------
const GAP = 6e-5;
function put(s, i, x, y) { s.x[i] = x; s.y[i] = y; s.z[i] = s.R0; s.vx[i] = s.vy[i] = s.vz[i] = s.wx[i] = s.wy[i] = s.wz[i] = 0; s.st[i] = REST; }
function triangle(s, T, x0, y0, order, rows, r, fromApex = 0) {     // order: ball for each place, row by row
  const step = T.D + GAP; let k = 0;
  for (const [row, count] of rows.entries()) for (let c = 0; c < count; c++) {
    const a = 2 * Math.PI * r(), q = 0.5 * GAP * Math.sqrt(r()), i = order[k++];
    put(s, i, x0 + fromApex + row * step * Math.sqrt(3) / 2 + q * Math.cos(a), y0 + (c - (count - 1) / 2) * step + q * Math.sin(a));
  }
}
const shuffle = (a, r) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function create(game, opts = {}, seed = Date.now() >>> 0) {
  const g = GAMES[game], T = TABLES[g.table], r = rng(seed), s = newBalls(g.balls.length, T.R); s.R0 = T.R;
  const st = { game, opts: { ...opts }, seed, balls: s, turn: opts.first ?? 0, cue: 0, scores: [0, 0], brk: 0, high: [0, 0], inHand: null, choice: null, over: null, shots: 0, phase: g.table === "pool" ? "break" : "play" };
  if (game === "snooker") {
    const reds = opts.reds ?? 15, rows = [1, 2, 3, 4, 5].slice(0, reds === 6 ? 3 : reds === 10 ? 4 : 5);
    triangle(s, T, SPOTS[20][0] + T.D + 0.0015, T.W / 2, Array.from({ length: 15 }, (_, i) => i + 1), rows, r);
    for (const c of COLOURS) put(s, c, ...SPOTS[c]);
    Object.assign(st, { on: "red", free: false, inHand: "D", misses: 0, prev: null, touching: [] });
  } else if (game === "english") {
    put(s, 2, ...SPOTS[21]); Object.assign(st, { cue: st.turn, inHand: "D", target: opts.target ?? 100, redRun: 0, hazards: 0, cannons: 0 });
  } else if (game === "carom") {
    st.cue = st.turn; put(s, 2, 0.75 * T.L, T.W / 2); put(s, 1 - st.cue, 0.25 * T.L, T.W / 2); put(s, st.cue, 0.25 * T.L, T.W / 2 - 0.1825);
    Object.assign(st, { target: opts.target ?? 10, need: opts.cushions ?? 3, innings: [0, 0] });
  } else if (game === "eight") {
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7], r), stripes = shuffle([9, 10, 11, 12, 13, 14, 15], r), order = Array(15).fill(0);
    const flip = r() < 0.5; order[10] = flip ? solids.pop() : stripes.pop(); order[14] = flip ? stripes.pop() : solids.pop(); order[4] = 8;
    const rest = shuffle([...solids, ...stripes], r); for (let k = 0; k < 15; k++) if (!order[k]) order[k] = rest.pop();
    triangle(s, T, ...FOOT, order, [1, 2, 3, 4, 5], r); Object.assign(st, { groups: null, inHand: "kitchen" });
  } else {
    const rest = shuffle([2, 3, 4, 5, 6, 7, 8], r), order = [1, rest.pop(), rest.pop(), rest.pop(), 9, rest.pop(), rest.pop(), rest.pop(), rest.pop()];
    triangle(s, T, ...FOOT, order, [1, 2, 3, 2, 1], r); Object.assign(st, { inHand: "kitchen", fouls: [0, 0], canPush: false });
  }
  if (st.inHand) homeCue(st);
  return st;
}
export function clone(st) { const { balls, prev, ...rest } = st, c = structuredClone(rest); c.balls = copyBalls(balls); c.balls.R0 = balls.R0; c.prev = prev ?? null; return c; }
export function save(st) { const { balls, ...rest } = st; return { ...structuredClone(rest), balls: packBalls(balls) }; }
export function load(o) { const T = tableOf(o), st = { ...structuredClone(o), balls: unpackBalls(o.balls, T.R) }; st.balls.R0 = T.R; return st; }

// ---- where the cue ball may go ---------------------------------------------------------------------------
export function zone(st) {
  const T = tableOf(st), e = T.R + 1e-4, box = (far) => (x, y) => [Math.max(e, Math.min(far, x)), Math.max(e, Math.min(T.W - e, y))];   // near: the point of the zone closest to (x, y)
  if (st.inHand === "D") return { inside: (x, y) => x <= BAULK + 1e-9 && Math.hypot(x - BAULK, y - T.W / 2) <= D_RADIUS + 1e-9, near: (x, y) => { const p = Math.min(x, BAULK) - BAULK, q = y - T.W / 2, k = Math.min(1, D_RADIUS / Math.hypot(p, q)); return [BAULK + p * k, T.W / 2 + q * k]; }, home: [BAULK - 0.02, T.W / 2 + 0.11] };
  if (st.inHand === "kitchen") return { inside: (x, y) => x >= e && x <= T.L / 4 && y >= e && y <= T.W - e, near: box(T.L / 4), home: [T.L / 4 - 0.02, T.W / 2 - 0.12] };
  return { inside: (x, y) => x >= e && x <= T.L - e && y >= e && y <= T.W - e, near: box(T.L - e), home: [T.L / 4, T.W / 2] };
}
export function isFree(st, x, y, skip = st.cue) {
  const s = st.balls, D = tableOf(st).D + 2e-4; for (let i = 0; i < s.n; i++) if (i !== skip && s.st[i] !== GONE && Math.hypot(s.x[i] - x, s.y[i] - y) < D) return false; return true;
}
export const canPlace = (st, x, y) => zone(st).inside(x, y) && isFree(st, x, y);
export function place(st, x, y) { if (!canPlace(st, x, y)) return false; put(st.balls, st.cue, x, y); return true; }
// The allowed place nearest to (x, y): back into the zone, and round the balls that are in the way.
export function nearestPlace(st, x, y) {
  const T = tableOf(st), s = st.balls, { near } = zone(st); [x, y] = near(x, y); let p = [x, y];
  for (let n = 0; n < 12; n++) {
    if (canPlace(st, ...p)) return p; let i = -1, l = T.D + 2e-4; for (let k = 0; k < s.n; k++) if (k !== st.cue && s.st[k] !== GONE) { const q = Math.hypot(p[0] - s.x[k], p[1] - s.y[k]); if (q < l) { l = q; i = k; } }
    if (i < 0) break; const ux = l > 1e-9 ? (p[0] - s.x[i]) / l : -1, uy = l > 1e-9 ? (p[1] - s.y[i]) / l : 0; p = near(s.x[i] + ux * (T.D + 3e-4), s.y[i] + uy * (T.D + 3e-4));
  }
  let best = null, d = Infinity;
  for (let r = 0.005; r < T.L && r < d + 0.02; r += r < 0.1 ? 0.005 : 0.02) for (let k = 0; k < 32; k++) { const a = 2 * Math.PI * k / 32, p = x + r * Math.cos(a), q = y + r * Math.sin(a); if (r < d && canPlace(st, p, q)) { d = r; best = [p, q]; } }
  return best;
}
function homeCue(st) { const p = nearestPlace(st, ...zone(st).home); if (p) put(st.balls, st.cue, ...p); }

// ---- what may be hit first ---------------------------------------------------------------------------------
const onTable = (st, list) => list.filter(i => st.balls.st[i] !== GONE);
export const reds = (st) => onTable(st, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
const SOLIDS = [1, 2, 3, 4, 5, 6, 7], STRIPES = [9, 10, 11, 12, 13, 14, 15];
export const groupOf = (i) => (i === 8 ? null : i < 8 ? "solids" : "stripes");
export const groupLeft = (st, p) => (st.groups ? onTable(st, st.groups[p] === "solids" ? SOLIDS : STRIPES) : []);
export const lowest = (st) => onTable(st, [1, 2, 3, 4, 5, 6, 7, 8, 9])[0];

export function mustNominate(st) { return st.game === "snooker" && (st.on === "colour" || st.free); }
export function nominees(st) { return st.on === "colour" ? onTable(st, COLOURS) : st.free ? [...reds(st).slice(0, 1), ...onTable(st, COLOURS)] : []; }
export function legal(st, call = {}) {
  if (st.game === "snooker") {
    if (st.on === "colour") return call.ball > 15 ? [call.ball] : onTable(st, COLOURS);
    if (st.free && call.ball > 15) return [call.ball];
    return st.on === "red" ? reds(st) : [st.on];
  }
  if (st.game === "english" || st.game === "carom") return onTable(st, [0, 1, 2].filter(i => i !== st.cue));
  if (st.game === "eight") {
    if (st.phase === "break") return onTable(st, [...SOLIDS, 8, ...STRIPES]);
    if (!st.groups) return onTable(st, [...SOLIDS, ...STRIPES]);
    const left = groupLeft(st, st.turn); return left.length ? left : [8];
  }
  return [lowest(st)];
}
export const needsPocket = (st) => st.game === "eight" && st.phase !== "break" && !!st.groups && !groupLeft(st, st.turn).length;

// With the option "call every shot", a pot counts only for the ball and the pocket that were called. The break is exempt.
export const mustCall = (st) => !!st.opts.call && (st.game === "eight" || st.game === "nine") && st.phase !== "break";
const asCalled = (c) => c.pots.some(p => p.ball === c.call.ball && p.pocket === c.call.pocket);

// The snooker balls the white is touching: playing away from one counts as hitting it.
const touching = (st) => { const s = st.balls, a = []; if (!st.inHand) for (let i = 1; i < s.n; i++) if (s.st[i] !== GONE && Math.hypot(s.x[i] - s.x[0], s.y[i] - s.y[0]) < SN.D + 3e-5) a.push(i); return a; };

// Is every ball in `on` at least partly hidden from (x, y) by a ball that is not on?
export function snookered(st, on, x = st.balls.x[st.cue], y = st.balls.y[st.cue]) {
  const s = st.balls, D = tableOf(st).D;
  const blocked = (gx, gy) => { const ux = gx - x, uy = gy - y, l2 = ux * ux + uy * uy; for (let k = 0; k < s.n; k++) { if (k === st.cue || s.st[k] === GONE || on.includes(k)) continue; const px = s.x[k] - x, py = s.y[k] - y, t = Math.max(0, Math.min(1, (px * ux + py * uy) / l2)); if (Math.hypot(px - t * ux, py - t * uy) < D - 1e-5) return true; } return false; };
  return on.every(b => { const dx = s.x[b] - x, dy = s.y[b] - y, d = Math.hypot(dx, dy), nx = -dy / d, ny = dx / d; return [1, -1].some(q => blocked(s.x[b] + q * D * 0.998 * nx, s.y[b] + q * D * 0.998 * ny)); });
}

// ---- the ruling on a stroke ----------------------------------------------------------------------------------
// out: the engine's result; after: the balls as the engine left them; call: { ball, pocket, push }
// Returns { foul, points, to, text, again, over }.
export function apply(st, out, after, call = {}) {
  const before = { balls: packBalls(st.balls), on: st.on, free: st.free, turn: st.turn, brk: st.brk, inHand: st.inHand };
  const ev = out.events, pots = ev.filter(e => e.drop !== undefined).map(e => ({ ball: e.drop, pocket: e.k })), offs = ev.filter(e => e.off !== undefined).map(e => e.off);
  after.R0 = st.balls.R0; st.balls = after; st.shots++; st.choice = null;
  const c = { st, out, ev, pots, offs, call, before, was: st.inHand, cueGone: after.st[st.cue] === GONE, me: st.turn, you: 1 - st.turn }; st.inHand = null;
  const r = { foul: false, points: 0, to: c.me, text: "", again: false, ...RULES[st.game](c) };
  if (r.points && !r.foul) { st.brk += r.points; st.high[c.me] = Math.max(st.high[c.me], st.brk); }
  if (r.points) st.scores[r.to] += r.points;
  if (r.finish) r.finish();
  if (!st.over) { if (!r.again) { st.turn = c.you; st.brk = 0; } if (st.game === "english" || st.game === "carom") st.cue = st.turn; RULES.next[st.game]?.(c, r); if (after.st[st.cue] === GONE && !st.inHand) st.inHand = "table"; if (st.inHand) homeCue(st); }
  r.over = st.over; return r;
}
const win = (st, winner, why) => { st.over = { winner, why }; };
const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1));

function respot(st, i) {                                    // a snooker colour: its own spot, else the highest free one, else as near its own as it fits
  const open = (p) => isFree(st, p[0], p[1], i), own = SPOTS[i], spot = open(own) ? own : [...COLOURS].reverse().map(c => SPOTS[c]).find(open);
  if (spot) return put(st.balls, i, ...spot);
  for (let d = 0.001; d < 0.4; d += 0.001) for (const q of [1, -1]) { const p = [own[0] + q * d, own[1]]; if (p[0] < SN.L - SN.R && open(p)) return put(st.balls, i, ...p); }
}
function footSpot(st, i) { for (let d = 0; d < 0.6; d += 0.001) if (isFree(st, FOOT[0] + d, FOOT[1], i)) return put(st.balls, i, FOOT[0] + d, FOOT[1]); }
const railAfter = (c) => c.pots.length > 0 || c.ev.some(e => e.wall !== undefined && e.t >= c.out.tFirst);
const drove = (c) => new Set(c.ev.filter(e => e.wall > 0).map(e => e.wall)).size;       // object balls that reached a cushion

const RULES = {
  // ---- snooker
  snooker(c) {
    const { st, out, pots, offs, call } = c, s = st.balls, seq = typeof st.on === "number", nominated = call.ball > 15 && (st.on === "colour" || st.free) ? call.ball : null;
    const onValue = seq ? value(st.on) : st.on === "colour" ? value(nominated ?? (out.first > 15 ? out.first : 16)) : 1, ball = nominated ?? (st.on === "colour" && out.first > 15 ? out.first : null);
    const good = seq ? (ball ? [ball] : [st.on]) : st.on === "colour" ? [ball] : ball ? [ball] : null, isOn = (i) => (good ? good.includes(i) : i > 0 && i < 16);
    const touched = st.touching.some(isOn), why = []; let cost = Math.max(4, onValue);
    const firstBad = out.first < 0 ? !touched : !isOn(out.first) && !touched;
    if (firstBad) { why.push(out.first < 0 ? "no ball hit" : `hit the ${nameOf(st, out.first)} first`); if (out.first > 0) cost = Math.max(cost, value(out.first)); }
    const fell = pots.map(p => p.ball).filter(b => b > 0), extra = st.free && ball ? (b) => b === ball || (seq ? b === st.on : b < 16) : isOn, wrong = fell.filter(b => !extra(b));
    if (wrong.length) { why.push(`potted the ${list([...new Set(wrong.map(b => nameOf(st, b)))])}`); cost = Math.max(cost, ...wrong.map(value)); }
    if (c.cueGone) why.push(offs.includes(0) ? "white off the table" : "in-off");
    const off = offs.filter(b => b > 0); if (off.length) { why.push("ball off the table"); cost = Math.max(cost, ...off.map(value)); }
    if (out.jumped > 0) why.push("jumped over a ball");
    const foul = why.length > 0, down = [...fell, ...off], points = foul ? cost : seq ? (down.length ? onValue : 0) : st.on === "colour" ? (fell.length ? onValue : 0) : fell.length;
    for (const b of down) if (b > 15 && (foul || !seq || b !== st.on)) respot(st, b);
    const scored = !foul && points > 0, left = reds(st).length, prevOn = st.on;
    st.on = scored && prevOn === "red" ? "colour" : left ? "red" : onTable(st, COLOURS)[0] ?? 21;
    st.free = false; c.miss = foul && firstBad; c.foul = foul; st.misses = c.miss ? st.misses + 1 : 0;
    const finish = () => {                       // the black settles it: a pot or a foul on it ends the frame, a tie puts it back
      if (!seq || prevOn !== 21 || !(foul || scored)) return; const [a, b] = st.scores;
      if (a === b) { respot(st, 21); st.on = 21; s.st[0] = GONE; st.tie = true; } else win(st, a > b ? 0 : 1, `${Math.max(a, b)}–${Math.min(a, b)}`);
    };
    const names = list([...new Set(fell.map(b => nameOf(st, b)))]);
    return { foul, points, to: foul ? c.you : c.me, again: scored, finish, text: foul ? `Foul: ${why.join(", ")}` : scored ? (fell.length > 1 && prevOn === "red" ? `${fell.length} reds` : `Potted the ${names}`) : "" };
  },
  // ---- English billiards
  english(c) {
    const { st, out, ev, offs, pots } = c, cue = st.cue, opp = 1 - cue, hits = new Set(), why = []; let first = -1, leftBaulk = false;
    for (const e of ev) {
      if (e.hit?.includes(cue)) { const o = e.hit[0] === cue ? e.hit[1] : e.hit[0]; if (first < 0) first = o; hits.add(o); }
      if (first < 0 && e.wall === cue && e.x > BAULK) leftBaulk = true;
    }
    if (first < 0) why.push("no ball hit");
    else if (c.was === "D" && !leftBaulk && c.before.balls[first] && c.before.balls[first][0] <= BAULK) why.push("played straight at a ball in baulk");
    if (offs.length) why.push("ball off the table"); if (out.jumped >= 0) why.push("jumped over a ball");
    const foul = why.length > 0, redDown = pots.some(p => p.ball === 2), oppDown = pots.some(p => p.ball === opp), inOff = pots.some(p => p.ball === cue), cannon = hits.size > 1, bits = [];
    let points = 0; const add = (n, t) => { points += n; bits.push(`${t} ${n}`); };
    if (!foul) { if (cannon) add(2, "Cannon"); if (redDown) add(3, "Red"); if (oppDown) add(2, "White ball"); if (inOff) add(first === 2 ? 3 : 2, "In-off"); }
    if (!foul && points) { if (cannon) { st.hazards = 0; st.cannons = bits.length === 1 ? st.cannons + 1 : 0; } else { st.hazards++; st.cannons = 0; } }
    const limit = st.hazards >= 15 || st.cannons >= 75, again = points > 0 && !foul && !limit;
    if (redDown || offs.includes(2)) {
      st.redRun = redDown && bits.length === 1 && !foul ? st.redRun + 1 : 0; const centre = st.redRun >= 2; if (centre) st.redRun = 0;
      const spot = (centre ? [SPOTS[19], SPOTS[21], SPOTS[20]] : [SPOTS[21], SPOTS[20], SPOTS[19]]).find(p => isFree(st, ...p, 2)); put(st.balls, 2, ...(spot ?? SPOTS[21]));
    } else st.redRun = 0;
    c.foul = foul;
    return { foul, points: foul ? 2 : points, to: foul ? c.you : c.me, again, text: foul ? `Foul: ${why.join(", ")}` : bits.join(", ").replace("White ball", opp ? "Yellow" : "White") + (limit && points ? ". The run is at its limit" : ""),
      finish: () => { if (!again) st.hazards = st.cannons = 0; const w = st.scores.findIndex(v => v >= st.target); if (w >= 0) win(st, w, `${st.scores[w]}–${st.scores[1 - w]}`); } };
  },
  // ---- carom: three cushions, one cushion or straight rail
  carom(c) {
    const { st, ev, offs } = c, cue = st.cue; let walls = 0, first = -1, ok = false, rails = null; const done = st.shots > 1;
    for (const e of ev) {
      if (e.wall === cue) walls++;
      if (e.hit?.includes(cue)) { const o = e.hit[0] === cue ? e.hit[1] : e.hit[0]; if (first < 0) first = o; else if (o !== first) { rails = walls; ok = walls >= st.need; break; } }
    }
    if (!done && first !== 2) ok = false; if (offs.length) ok = false;
    for (const b of offs) { const T = CA, p = [[0.25 * T.L, T.W / 2], [0.5 * T.L, T.W / 2], [0.75 * T.L, T.W / 2]].sort((p, q) => (b === 2 ? q[0] - p[0] : p[0] - q[0])).find(p => isFree(st, ...p, b)); put(st.balls, b, ...p); }
    if (!ok) st.innings[c.me]++;
    return { points: ok ? 1 : 0, again: ok, text: offs.length ? "Ball off the table" : ok ? (st.need ? `Point, off ${rails} cushion${rails === 1 ? "" : "s"}` : "Point") : rails !== null ? (done ? `Both balls, but ${rails} cushion${rails === 1 ? "" : "s"}` : "The first stroke has to hit the red first") : "",
      finish: () => { if (st.scores[c.me] >= st.target) win(st, c.me, `${st.scores[c.me]}–${st.scores[c.you]}`); } };
  },
  // ---- 8-ball
  eight(c) {
    const { st, out, pots, offs, call } = c, fell = pots.map(p => p.ball).filter(b => b > 0), why = [], on8 = c.before.on8 = st.phase !== "break" && st.groups && !groupWas(c, c.me).length, breaking = st.phase === "break";
    if (out.first < 0) why.push("no ball hit");
    else if (!breaking && !firstOk(c)) why.push(`hit the ${out.first} first`);
    else if (!breaking && !railAfter(c)) why.push("nothing reached a cushion");
    if (c.cueGone) why.push("scratch"); if (offs.some(b => b > 0)) why.push("ball off the table");
    const foul = why.length > 0, down = new Set([...fell, ...offs]);
    if (breaking) {
      st.phase = "play"; if (down.has(8)) footSpot(st, 8);
      c.weak = !foul && !fell.length && drove(c) < 4; c.hand = foul ? "kitchen" : null;
      return { foul, again: !foul && fell.length > 0, text: foul ? `Foul on the break: ${why.join(", ")}` : c.weak ? "Weak break: fewer than four balls reached a cushion" : fell.length ? `Broke and potted ${list(fell.map(String))}` : "Dry break" };
    }
    if (down.has(8)) {
      const pocket = pots.find(p => p.ball === 8)?.pocket, right = call.pocket === pocket;
      if (on8 && !foul && right) win(st, c.me, "potted the 8"); else win(st, c.you, !on8 ? "the 8 went down early" : foul ? "fouled on the 8" : "the 8 went in the wrong pocket");
      return { foul, text: st.over.why[0].toUpperCase() + st.over.why.slice(1) };
    }
    let text = foul ? `Foul: ${why.join(", ")}` : fell.length ? `Potted ${list(fell.map(String))}` : "", again = false;
    if (!foul && fell.length) {
      if (st.opts.call && !asCalled(c)) text += ", not as called";
      else if (!st.groups) { const g = groupOf(st.opts.call ? call.ball : fell[0]), o = g === "solids" ? "stripes" : "solids"; st.groups = c.me ? [o, g] : [g, o]; text += `: ${g}`; again = true; }
      else again = (st.opts.call ? [call.ball] : fell).some(b => groupOf(b) === st.groups[c.me]);
    }
    c.hand = foul ? "table" : null; return { foul, again, text };
  },
  // ---- 9-ball
  nine(c) {
    const { st, out, pots, offs, call } = c, fell = pots.map(p => p.ball).filter(b => b > 0), why = [], low = c.before.balls.findIndex((p, i) => i > 0 && p), breaking = st.phase === "break", push = !!call.push && st.canPush;
    if (!push) {
      if (out.first < 0) why.push("no ball hit"); else if (out.first !== low) why.push(`hit the ${out.first} before the ${low}`);
      else if (!breaking && !railAfter(c)) why.push("nothing reached a cushion");
    }
    if (c.cueGone) why.push("scratch"); if (offs.some(b => b > 0)) why.push("ball off the table");
    const foul = why.length > 0, nine = fell.includes(9) || offs.includes(9); st.phase = "play"; st.canPush = breaking && !foul; c.hand = foul ? "table" : null;
    if (nine && (foul || push)) footSpot(st, 9);
    if (foul) {
      st.fouls[c.me]++; if (st.fouls[c.me] >= 3) win(st, c.you, "three fouls in a row");
      return { foul, text: `Foul: ${why.join(", ")}` + (st.fouls[c.me] === 2 ? ". One more in a row loses the game" : "") };
    }
    st.fouls[c.me] = 0; const wild = st.opts.call && !breaking && !push && fell.length > 0 && !asCalled(c);
    if (nine && st.opts.call && !breaking && !push && !(call.ball === 9 && !wild)) { footSpot(st, 9); return { again: !wild, text: `Potted ${list(fell.map(String))}. The 9 was not called and goes back on its spot` }; }
    if (wild) return { again: false, text: `Potted ${list(fell.map(String))}, not as called` };
    if (nine && !push) { win(st, c.me, breaking ? "the 9 on the break" : "potted the 9"); return { text: breaking ? "The 9 on the break" : "Potted the 9" }; }
    if (push) { c.pushed = true; return { text: "Push out" }; }
    c.weak = breaking && !fell.length && drove(c) < 4;
    return { again: fell.length > 0, text: c.weak ? "Weak break: fewer than four balls reached a cushion" : fell.length ? `Potted ${list(fell.map(String))}` : breaking ? "Dry break" : "" };
  },
  // what the next player finds
  next: {
    snooker(c, r) {
      const { st } = c, s = st.balls;
      if (s.st[0] === GONE) { st.inHand = "D"; }
      st.touching = touching(st); if (st.tie) { st.tie = false; st.prev = null; st.brk = 0; st.turn = rng(st.seed + st.shots)() < 0.5 ? 0 : 1; r.text += ". Level: the black goes back on its spot"; return; }
      if (!c.foul) return;
      const on = legal(st); if (!st.inHand && !st.touching.some(i => on.includes(i)) && snookered(st, on)) { st.free = true; r.text += ". Free ball"; }
      const behind = st.scores[c.me] - st.scores[c.you], red = reds(st).length, rest = red ? red * 8 + 27 : onTable(st, COLOURS).reduce((a, i) => a + value(i), 0);
      st.prev = c.miss && !st.prev?.chain && Math.abs(behind) <= rest ? { ...c.before, scores: null } : null;
      st.choice = { who: st.turn, options: [{ id: "play", label: "Play on" }, { id: "again", label: "Make them play again" }, ...(st.prev ? [{ id: "back", label: "Put the balls back (miss)" }] : [])] };
    },
    english(c) {
      const { st } = c, s = st.balls; if (s.st[st.cue] === GONE) st.inHand = "D";
      if (c.foul && !st.inHand) st.choice = { who: st.turn, options: [{ id: "play", label: "Play them as they lie" }, { id: "spot", label: "Spot the balls, play from the D" }] };
    },
    eight(c) { const { st } = c; if (c.hand) { st.inHand = c.hand; } if (c.weak) st.choice = { who: st.turn, options: [{ id: "play", label: "Play on" }, { id: "rerack", label: "Rack again and break" }] }; },
    nine(c) {
      const { st } = c; if (c.hand) st.inHand = c.hand;
      if (c.weak) st.choice = { who: st.turn, options: [{ id: "play", label: "Play on" }, { id: "rerack", label: "Rack again and break" }] };
      if (c.pushed) st.choice = { who: st.turn, options: [{ id: "play", label: "Take the shot" }, { id: "pass", label: "Make them shoot" }] };
    },
  },
};
const groupWas = (c, p) => (c.st.groups[p] === "solids" ? SOLIDS : STRIPES).filter(i => c.before.balls[i]);
const firstOk = (c) => { const f = c.out.first, g = c.st.groups; if (!g) return f !== 8; const left = groupWas(c, c.me); return left.length ? left.includes(f) : f === 8; };

// The player who has st.choice picks one of its options.
export function choose(st, id) {
  const ch = st.choice; st.choice = null; if (!ch || id === "play") { st.prev = null; return st; }
  if (id === "again" || id === "pass") { st.turn = 1 - st.turn; st.free = false; st.prev = null; }
  else if (id === "back") { const p = st.prev, T = tableOf(st), b = unpackBalls(p.balls, T.R); b.R0 = T.R; Object.assign(st, { balls: b, on: p.on, free: p.free, turn: p.turn, brk: p.brk, inHand: p.inHand, prev: null }); st.touching = touching(st); }
  else if (id === "spot") { st.balls.st[st.cue] = GONE; put(st.balls, 2, ...SPOTS[21]); put(st.balls, 1 - st.cue, ...SPOTS[19]); st.inHand = "D"; homeCue(st); }
  else if (id === "rerack") { const n = create(st.game, { ...st.opts, first: st.turn }, st.seed + st.shots + 1); Object.assign(st, n, { shots: st.shots }); }
  return st;
}

// Playing alone: the table stays with player 0 whatever the ruling, and nobody has to choose anything.
export function keepTable(st) {
  if (st.over) return st; const s = st.balls;
  if (st.turn === 1) {
    Object.assign(st, { turn: 0, choice: null, prev: null, free: false, canPush: false });
    if (st.cue === 1) { if (st.inHand) s.st[1] = GONE; st.cue = 0; st.inHand = s.st[0] === GONE ? "D" : null; if (st.inHand) homeCue(st); }
  }
  if (st.game === "english" && s.st[1] === GONE) { const p = [SPOTS[19], SPOTS[20], SPOTS[18]].find(p => isFree(st, ...p, 1)); if (p) put(s, 1, ...p); }
  return st;
}

// One line on what the player at the table has to do.
export function status(st, call = {}) {
  const g = st.game; if (st.over) return "";
  if (g === "snooker") { const n = mustNominate(st) ? (call.ball > 15 ? nameOf(st, call.ball) : null) : null; if (st.free) return n ? `Free ball: ${n}` : "Free ball"; if (st.on === "red") return "On: red"; return st.on === "colour" ? (n ? `On: ${n}` : "On: a colour") : `On: ${nameOf(st, st.on)}`; }
  if (g === "english") return st.inHand ? "From the D, out of baulk" : `To ${st.target}`;
  if (g === "carom") return st.need === 3 ? "Both balls, three cushions first" : st.need ? "Both balls, one cushion first" : "Hit both balls";
  if (g === "eight") return st.phase === "break" ? "Break" : !st.groups ? "Open table" : needsPocket(st) ? "The 8: call a pocket" : st.groups[st.turn] === "solids" ? "Solids" : "Stripes";
  return st.phase === "break" ? "Break: hit the 1" : call.push ? "Push out: anything goes" : `On: the ${lowest(st)}`;
}
