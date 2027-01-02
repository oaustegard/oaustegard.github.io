// One stroke, recorded so the page can play it back at any speed, and the look ahead that draws the guide.
// Both run the same engine, so the guide already holds squirt, swerve, throw and the speed of the cushions.
import { copyBalls, GONE, REST } from "./physics.js";
import { pocketWindow } from "./ai.js";
import { N } from "./scene.js";

const F = 13;                                                          // x y z  vx vy vz  wx wy wz  quaternion
const qmul = (o, a, ax, ay, az, aw) => {                                // o[a..] = (ax ay az aw) * o[a..]
  const x = o[a], y = o[a + 1], z = o[a + 2], w = o[a + 3];
  o[a] = aw * x + ax * w + ay * z - az * y; o[a + 1] = aw * y - ax * z + ay * w + az * x; o[a + 2] = aw * z + ax * y - ay * x + az * w; o[a + 3] = aw * w - ax * x - ay * y - az * z;
};
const turn = (o, a, rx, ry, rz) => { const l = Math.hypot(rx, ry, rz); if (l < 1e-9) return; const k = Math.sin(l / 2) / l; qmul(o, a, rx * k, ry * k, rz * k, Math.cos(l / 2)); };

// A ball's pose: where it is and how it is turned. One Pose is what every view draws.
export class Pose {
  pos = new Float32Array(N * 4); quat = new Float32Array(N * 4); n = 0;
  constructor() { for (let i = 0; i < N; i++) this.quat[i * 4 + 3] = 1; }
  // A new rack: every ball turned its own way, and the numbers mostly in sight.
  scatter(n, r) { this.n = n; for (let i = 0; i < N; i++) { const q = this.quat, a = i * 4; q[a] = q[a + 1] = q[a + 2] = 0; q[a + 3] = 1; turn(q, a, 0, -Math.PI / 2 * (0.55 + 0.5 * r()), 0); turn(q, a, 0, 0, 2 * Math.PI * r()); turn(q, a, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5, 0); } return this; }
  rest(s) { this.n = s.n; for (let i = 0; i < N; i++) this.pos.set(i < s.n && s.st[i] !== GONE ? [s.x[i], s.y[i], s.z[i], 1] : [0, 0, 0, 0], i * 4); return this; }
}

export function record(E, balls, shot, cue, pose) {
  const s = copyBalls(balls), n = s.n, T = [], data = []; let last = null, tl = 0; s.R0 = balls.R0;
  const frame = (s, near) => {
    if (near && last && s.t - tl < 2.5e-4) return; const f = new Float32Array(n * F), h = s.t - tl;
    for (let i = 0; i < n; i++) {
      const a = i * F; f[a] = s.x[i]; f[a + 1] = s.y[i]; f[a + 2] = s.z[i]; f[a + 3] = s.vx[i]; f[a + 4] = s.vy[i]; f[a + 5] = s.vz[i]; f[a + 6] = s.wx[i]; f[a + 7] = s.wy[i]; f[a + 8] = s.wz[i];
      if (last) { for (let k = 9; k < 13; k++) f[a + k] = last[a + k]; turn(f, a + 9, (last[a + 6] + f[a + 6]) * h / 2, (last[a + 7] + f[a + 7]) * h / 2, (last[a + 8] + f[a + 8]) * h / 2); } else for (let k = 0; k < 4; k++) f[a + 9 + k] = pose.quat[i * 4 + k];
    }
    T.push(s.t); data.push(f); last = f; tl = s.t;
  };
  E.strike(s, shot, cue); const out = E.simulate(s, { cue, record: { frame } }); frame(s, false);
  const ends = out.events.filter(e => e.at).map(e => ({ t: e.t, i: e.drop ?? e.off, k: e.k, at: e.at })), stop = Math.max(s.t, ...ends.map(e => e.t + 0.45));
  return { shot, cue, n, T, data, out, end: s, ends, duration: stop, before: packed(balls) };
}
const packed = (s) => copyBalls(s);

// Where the middle of ball i is t seconds after the stroke, as x and y.
export function ballAt(rec, i, t) {
  const { T, data } = rec, p = i * F; let a = 0, b = T.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= t) a = m; else b = m; }
  const A = data[a], B = data[b], h = T[b] - T[a], u = h > 0 ? Math.min(1, Math.max(0, (t - T[a]) / h)) : 1; return [0, 1].map(k => { const v = A[p + 3 + k] * h; return A[p + k] + v * u + (B[p + k] - A[p + k] - v) * u * u; });
}

// Where ball i goes once it is struck: from, to (the pocket it ends in, or else where it first meets a cushion or another
// ball, or stops), the times of both, the pocket k, and the time `end` from which it no longer moves. Nothing if it stays where it is.
export function fate(rec, i, holes) {
  const ev = rec.out.events, a = ev.find(e => e.hit?.includes(i)); if (!a) return null; const p = i * F, at = (t) => { let k = rec.T.findIndex(v => v >= t - 1e-9); if (k < 0) k = rec.T.length - 1; return [rec.data[k][p], rec.data[k][p + 1]]; };
  const from = [rec.before.x[i], rec.before.y[i]], drop = rec.ends.find(e => e.i === i && e.k !== undefined); if (drop) return { from, to: holes[drop.k].slice(0, 2), t0: a.t, t1: drop.t, end: drop.t, k: drop.k };
  const last = at(1e9), end = rec.T[Math.min(rec.T.length - 1, rec.data.findLastIndex(f => Math.hypot(f[p] - last[0], f[p + 1] - last[1]) > 0.01) + 1)];
  const far = (t) => { const q = at(t); return Math.hypot(q[0] - from[0], q[1] - from[1]) > 0.1; }, b = ev.find(e => e.t > a.t && (e.wall === i || e.off === i || e.hit?.includes(i)) && far(e.t)); let t1 = b?.t;
  if (t1 === undefined) { const q = at(1e9), k = rec.data.findIndex(f => Math.hypot(f[p] - q[0], f[p + 1] - q[1]) < 0.01); t1 = rec.T[Math.max(0, k)]; } return { from, to: at(t1), t0: a.t, t1, end };
}

// Fills pose with the balls as they are t seconds after the stroke.
export function poseAt(rec, t, E, pose, holes) {
  const { T, data, n } = rec; let a = 0, b = T.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= t) a = m; else b = m; }
  const A = data[a], B = data[b], h = T[b] - T[a], u = h > 0 ? Math.min(1, Math.max(0, (t - T[a]) / h)) : 1, { pos, quat } = pose, R = E.T.R; pose.n = n;
  for (let i = 0; i < n; i++) {
    const p = i * 4, o = i * F; for (let k = 0; k < 3; k++) { const v = A[o + 3 + k] * h; pos[p + k] = A[o + k] + v * u + (B[o + k] - A[o + k] - v) * u * u; }
    if (pos[p + 2] < R) pos[p + 2] = R; pos[p + 3] = rec.before.st[i] === GONE ? 0 : 1;
    for (let k = 0; k < 4; k++) quat[p + k] = A[o + 9 + k]; const g = (k) => h * (A[o + 6 + k] * u + (B[o + 6 + k] - A[o + 6 + k]) * u * u / 2); turn(quat, p, g(0), g(1), g(2));
  }
  for (const e of rec.ends) if (t >= e.t) {                             // into a pocket, or over the cushion and away
    const p = e.i * 4, q = t - e.t, [x, y, z, vx, vy, vz] = e.at;
    if (e.k === undefined) { pos[p] = x + vx * q; pos[p + 1] = y + vy * q; pos[p + 2] = z + vz * q - 4.9 * q * q; pos[p + 3] = pos[p + 2] > -0.8 ? 1 : 0; continue; }
    const [hx, hy, hr] = holes[e.k], slow = (1 - Math.exp(-9 * q)) / 9; let dx = x + vx * slow - hx, dy = y + vy * slow - hy; const d = Math.hypot(dx, dy), most = Math.max(0.004, hr * 0.92 - R) + Math.max(0, Math.hypot(x - hx, y - hy) - hr + R) * Math.exp(-16 * q); if (d > most) { dx *= most / d; dy *= most / d; }
    pos[p] = hx + dx; pos[p + 1] = hy + dy; pos[p + 2] = z - 4.9 * q * q; pos[p + 3] = pos[p + 2] > -0.12 ? 1 : 0;
  }
  return pose;
}

// ---- looking ahead --------------------------------------------------------------------------------------------
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
// Plays the stroke up to `after` seconds past the first contact.
//   path      the cue ball up to the contact          ghost   where it is at the contact
//   ball      what it hits first (-1: nothing)        dir     which way it was going, radians
//   off       how far its middle passes to the right of the object ball's, in diameters (0 full, ±1 a miss)
//   near      with no hit: the ball the stroke is for, and how it fails to reach it (see nearest)
//   on        the same numbers for the object ball: path, direction, and the pocket it drops in
// meant: { ball, sure, on }: the ball picked, whether a pocket is called for it too, and the balls that may be hit.
export function preview(E, st, shot, after = 3, meant = {}) {
  const s = copyBalls(st.balls), cue = st.cue, D = E.T.D, path = [], on = [], then = []; let ball = -1, ghost = null, v = null, vo = null, lx = 1e9, ly = 1e9, ox = 1e9, oy = 1e9;
  const add = (list, x, y, px, py, far) => { if (!far && Math.hypot(x - px, y - py) < 0.012) return false; list.push([x, y]); return true; };
  E.strike(s, shot, cue);
  const out = E.simulate(s, { cue, after, tMax: 14, record: { frame(s, near) {
    if (s.st[cue] === GONE) return; const x = s.x[cue], y = s.y[cue];
    if (ball < 0) {
      for (let i = 0; i < s.n; i++) if (i !== cue && s.st[i] !== REST && s.st[i] !== GONE) { ball = i; ghost = [x, y]; path.push(ghost); then.push(ghost); on.push([s.x[i], s.y[i]]); lx = x; ly = y; ox = s.x[i]; oy = s.y[i]; return; }
      v = [s.vx[cue], s.vy[cue]]; if (add(path, x, y, lx, ly)) { lx = x; ly = y; } return;
    }
    if (near) return; if (!vo && s.st[ball] !== GONE) vo = [s.vx[ball], s.vy[ball]];
    if (add(then, x, y, lx, ly)) { lx = x; ly = y; } if (s.st[ball] !== GONE && add(on, s.x[ball], s.y[ball], ox, oy)) { ox = s.x[ball]; oy = s.y[ball]; }
  } } });
  if (ball < 0) { if (s.st[cue] !== GONE) path.push([s.x[cue], s.y[cue]]); } else { then.push([s.x[cue], s.y[cue]]); }
  const r = { shot, out, path, ball, ghost, dir: v ? Math.atan2(v[1], v[0]) : shot.aim, off: 0, line: null, onDir: null, on, then, near: null, pocket: -1, cueDown: out.events.find(e => e.drop === cue)?.k ?? -1, V: v ? Math.hypot(...v) : 0 };
  if (ball >= 0) {
    const c = on[0]; r.line = Math.atan2(c[1] - ghost[1], c[0] - ghost[0]); r.off = Math.sin(wrap(r.line - r.dir)); r.cut = Math.abs(wrap(r.line - r.dir)); r.onDir = vo ? Math.atan2(vo[1], vo[0]) : r.line; r.throw = wrap(r.onDir - r.line); if (Math.abs(r.throw) > 0.15) r.throw = 0;
    const d = out.events.find(e => e.drop === ball); if (d) { r.pocket = d.k; on.push([d.at[0], d.at[1]]); }
  } else {
    r.dir = shot.aim; for (let k = path.length - 1; k > 0; k--) { const ux = path[k][0] - path[k - 1][0], uy = path[k][1] - path[k - 1][1]; if (Math.hypot(ux, uy) > 1e-4) { r.dir = Math.atan2(uy, ux); break; } }   // at rest it has no velocity to tell
    r.near = nearest(E.T, st, path, s.st[cue] !== GONE, r.dir, meant); r.dir = r.near?.dir ?? shot.aim;
  }
  return r;
}

// For a white that hits nothing: { ball, at, dir, line, miss, short }. First choice is the ball a harder stroke along
// the same line would hit, as the white may only have stopped short of it; then the ball picked, then one that may be
// hit, then any. Without a called pocket the last three count only if the white passes close by.
// alive, a: whether the white is still on the table, and the way it was going at the end.
//   at     where the white touches the ball or passes closest to it     dir     which way it is going there
//   miss   the gap between the two, 0 if they would touch               short   how far before `at` the white stops
function nearest(T, st, path, alive, a, { ball, sure = false, on = [] }) {
  const s = st.balls, D = T.D, pts = path.slice(), end = pts.at(-1), there = (i) => i !== undefined && i !== st.cue && s.st[i] !== GONE, all = Array.from({ length: s.n }, (_, i) => i).filter(there); if (!end) return null;
  if (alive) {                                                           // on from where it stops, to the next ball or cushion
    const ux = Math.cos(a), uy = Math.sin(a), gap = (p, u, far) => (u > 1e-9 ? (far - T.R - p) / u : u < -1e-9 ? (T.R - p) / u : Infinity); let run = Math.max(0, Math.min(gap(end[0], ux, T.L), gap(end[1], uy, T.W))), hit;
    for (const i of all) { const px = s.x[i] - end[0], py = s.y[i] - end[1], q = px * ux + py * uy, h = D * D - (px * uy - py * ux) ** 2; if (q <= 0 || h <= 0) continue; const l = Math.max(0, q - Math.sqrt(h)); if (l < run) { run = l; hit = i; } }
    const at = [end[0] + ux * run, end[1] + uy * run]; if (hit !== undefined) return { ball: hit, at, dir: a, line: Math.atan2(s.y[hit] - at[1], s.x[hit] - at[0]), miss: 0, short: run };
    pts.push(at);
  }
  const pass = (list, most) => {
    let best = most, near = null;
    for (const i of list) for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy; if (l2 < 1e-12) continue;
      const q = Math.max(0, Math.min(1, ((s.x[i] - ax) * ux + (s.y[i] - ay) * uy) / l2)), at = [ax + q * ux, ay + q * uy], d = Math.hypot(s.x[i] - at[0], s.y[i] - at[1]), dir = Math.atan2(uy, ux);
      if (d < best) { best = d; near = { ball: i, at, dir, line: dir, miss: Math.max(0, d - D), short: k === path.length ? q * Math.sqrt(l2) : 0 }; }
    }
    return near;
  };
  return pass([ball].filter(there), sure ? Infinity : 2.2 * D) ?? pass(on.filter(there), 2.2 * D) ?? pass(all, 2.2 * D);
}

// Where the object ball has to be touched for each pocket it can reach: the direction it must leave in, less the
// throw this stroke gives it. Returns [{ pocket, line, half }], angles in radians.
export function contacts(E, st, pre) {
  const T = E.T, s = st.balls, i = pre.ball, out = []; if (i < 0) return out;
  for (let k = 0; k < T.pockets; k++) {
    const [th, half] = pocketWindow(T, s.x[i], s.y[i], k); if (half <= 0) continue; const line = th - (pre.throw ?? 0); if (Math.abs(wrap(line - pre.dir)) > 1.45) continue;
    const [A, B] = T.arcs[k], run = Math.hypot((A[0] + B[0]) / 2 - s.x[i], (A[1] + B[1]) / 2 - s.y[i]), ux = Math.cos(th), uy = Math.sin(th); let open = true;
    for (let j = 0; j < s.n && open; j++) if (j !== i && j !== st.cue && s.st[j] !== GONE) { const px = s.x[j] - s.x[i], py = s.y[j] - s.y[i], q = px * ux + py * uy; if (q > 0 && q < run && Math.abs(px * uy - py * ux) < T.D) open = false; }
    if (open) out.push({ pocket: k, line, half, off: wrap(pre.line - line) });
  }
  return out.sort((a, b) => Math.abs(a.off) - Math.abs(b.off));
}

// ---- lines on the cloth ------------------------------------------------------------------------------------------
export const segment = (x0, y0, x1, y1, w, [r, g, b], a, z = 0.0014) => [x0, y0, z, w, x1, y1, z, 0, r, g, b, a];
export function polyline(out, pts, w, rgb, a, { dash = 0, fade = 0, max = Infinity, z } = {}) {
  let run = 0; for (let k = 1; k < pts.length && run < max; k++) {
    let [x0, y0] = pts[k - 1], [x1, y1] = pts[k]; const l = Math.hypot(x1 - x0, y1 - y0); if (l < 1e-6) continue; if (run + l > max) { const q = (max - run) / l; x1 = x0 + (x1 - x0) * q; y1 = y0 + (y1 - y0) * q; }
    if (!dash || Math.floor(run / dash) % 2 === 0) out.push(...segment(x0, y0, x1, y1, w, rgb, a * (fade ? Math.exp(-run / fade) : 1), z)); run += l;
  }
}
export function circle(out, x, y, r, w, rgb, a, z, n = 40) { for (let k = 0; k < n; k++) { const p = 2 * Math.PI * k / n, q = 2 * Math.PI * (k + 1) / n; out.push(...segment(x + r * Math.cos(p), y + r * Math.sin(p), x + r * Math.cos(q), y + r * Math.sin(q), w, rgb, a, z)); } }
