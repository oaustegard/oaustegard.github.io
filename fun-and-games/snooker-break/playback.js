// One break, recorded so that it can be watched at any speed: the state after every event, the forces
// inside the pack, and the sounds.
import { N, R, D, setup, perturb, simulate, strike, SPOTS, W, GONE } from "./engine.js";
import { judge } from "./judge.js";

const STRIDE = N * 4 + 4;                                   // x y vx vy per ball, then the white's orientation
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];

export function record(shot, { skill, seed = 1, gap, opp = 0.0005, from, phys } = {}) {
  const played = perturb(shot, skill, seed), s = from ? structuredClone(from) : setup(played, { seed, gap });
  if (from) { s.t = 0; strike(s, played); }
  const T = [], data = [], sounds = [], drops = [], forces = []; let q = [0, 0, 0, 1], w = [s.wx[0], s.wy[0], s.wz[0]], last = 0;
  const frame = (s) => {
    const h = s.t - last, wx = (w[0] + s.wx[0]) / 2, wy = (w[1] + s.wy[0]) / 2, wz = (w[2] + s.wz[0]) / 2, m = Math.hypot(wx, wy, wz), a = m * h / 2;
    if (a > 0) { const k = Math.sin(a) / m; q = qmul([wx * k, wy * k, wz * k, Math.cos(a)], q); const l = Math.hypot(...q); q = q.map(v => v / l); }
    w = [s.wx[0], s.wy[0], s.wz[0]]; last = s.t; const f = new Float32Array(STRIDE);
    for (let i = 0; i < N; i++) { f[i * 4] = s.x[i]; f[i * 4 + 1] = s.y[i]; f[i * 4 + 2] = s.vx[i]; f[i * 4 + 3] = s.vy[i]; } f.set(q, N * 4);
    T.push(s.t); data.push(f);
  };
  frame(s); const start = s;
  const out = simulate(s, phys, { record: {
    frame, hit: (t, i, j, vn) => { if (vn > 0.01) sounds.push({ t, kind: "ball", v: vn, i, j }); }, wall: (t, i, v) => { if (v > 0.03) sounds.push({ t, kind: "cushion", v, i }); },
    drop: (t, i, k) => { sounds.push({ t, kind: "pocket", v: 1, i }); drops.push({ t, i, k }); }, force: (s, list) => { if (list?.length) forces.push({ t: s.t, list: Float32Array.from(list) }); } } });
  const verdict = judge(s, out, opp), firstHit = sounds.find(e => e.kind === "ball" && e.i * e.j === 0);
  // the burst: from the first touch until no contact carries 3% of the peak force
  let t0 = firstHit?.t ?? Infinity, t1 = t0, peak = 0; const top = (f) => { let m = 0; for (let k = 2; k < f.list.length; k += 3) m = Math.max(m, f.list[k]); return m; };
  for (const f of forces) if (f.t > t0 - 1e-4 && f.t < t0 + 1e-2) peak = Math.max(peak, top(f));
  for (const f of forces) if (f.t > t0 - 1e-4 && f.t < t1 + 4e-3 && top(f) > 0.03 * peak) t1 = f.t;
  return { shot: played, T: Float64Array.from(T), data, sounds, drops, forces, end: s, out, verdict, duration: s.t, t0, t1, peak, start };
}

export class Player {
  constructor() { this.balls = new Float32Array(N * 4); this.rot = [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  // positions of every ball at time t
  pose(rec, t) {
    const { T, data } = rec; let a = 0, b = T.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= t) a = m; else b = m; }
    const A = data[a], B = data[b], h = T[b] - T[a], u = h > 0 ? Math.min(1, Math.max(0, (t - T[a]) / h)) : 1;
    for (let i = 0; i < N; i++) { const o = i * 4; for (let k = 0; k < 2; k++) { const v = A[o + 2 + k] * h; this.balls[o + k] = A[o + k] + v * u + (B[o + k] - A[o + k] - v) * u * u; } this.balls[o + 2] = R; this.balls[o + 3] = 1; }
    for (const d of rec.drops) if (t >= d.t) this.#fall(d, A, B, t);
    const o = N * 4; let q = [0, 1, 2, 3].map(k => A[o + k] * (1 - u) + B[o + k] * u); if (u > 0 && u < 1) { const l = Math.hypot(...q) || 1; q = q.map(v => v / l); }
    const [x, y, z, w] = q; this.rot = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
    return this;
  }
  #fall(d, A, B, t) {
    const o = d.i * 4, k = Math.min(1, (t - d.t) * 9), hx = d.hx, hy = d.hy; const z = R - 4.9 * (t - d.t) ** 2 * 1.4;
    this.balls[o] = A[o] + (hx === undefined ? 0 : (hx - A[o]) * k * 0.6); this.balls[o + 1] = A[o + 1] + (hy === undefined ? 0 : (hy - A[o + 1]) * k * 0.6); this.balls[o + 2] = z; this.balls[o + 3] = z > -0.12 ? 1 : 0;
  }
  rest(s) { for (let i = 0; i < N; i++) this.balls.set([s.x[i], s.y[i], R, s.st[i] === GONE ? 0 : 1], i * 4); this.rot = [1, 0, 0, 0, 1, 0, 0, 0, 1]; return this; }
}

const RED = [0.95, 0.10, 0.10], TINT = [[1, 0.97, 0.86], ...Array(15).fill(RED), [1, 0.8, 0.1], [0.1, 0.55, 0.3], [0.5, 0.25, 0.12], [0.2, 0.45, 1], [1, 0.6, 0.7], [0.1, 0.1, 0.1]];
export const segment = (x0, y0, x1, y1, w, [r, g, b], a, t = 0, z = 0.0014) => [x0, y0, z, w, x1, y1, z, t, r, g, b, a];
// The path of every ball that moved, as flat line segments that appear as playback reaches them.
export function paths(rec, { reds = true } = {}) {
  const out = [];
  for (let i = N - 1; i >= 0; i--) {
    if (i && !reds) continue; const o = i * 4; let x = rec.data[0][o], y = rec.data[0][o + 1], gone = rec.drops.find(d => d.i === i)?.t ?? Infinity;
    for (let k = 1; k < rec.T.length; k++) {
      const f = rec.data[k], q = rec.data[k - 1], turned = Math.hypot(f[o + 2] - q[o + 2], f[o + 3] - q[o + 3]) > 0.05, d = Math.hypot(f[o] - x, f[o + 1] - y);
      if (d > 0.03 || (d > 0.002 && (turned || k === rec.T.length - 1))) { out.push(...segment(x, y, f[o], f[o + 1], i ? 0.0016 : 0.0030, TINT[i], i ? 0.55 : 0.9, rec.T[k])); x = f[o]; y = f[o + 1]; }
      if (rec.T[k] > gone) break;
    }
  }
  return new Float32Array(out);
}
// Contact forces around time t as glowing lines between ball centres.
export function chains(rec, t, balls) {
  // the lines glow on for a quarter of a millisecond; the number is the force right now
  const hold = 2.6e-4, F = new Map(); let sum = 0;  let lo = 0, hi = rec.forces.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rec.forces[m].t < t - hold) lo = m + 1; else hi = m; }
  for (let k = lo; k < rec.forces.length && rec.forces[k].t <= t; k++) { const { t: tk, list } = rec.forces[k]; if (t - tk < 3e-5) for (let q = 2; q < list.length; q += 3) sum = Math.max(sum, list[q]); const fade = (1 - (t - tk) / hold) ** 1.5; for (let q = 0; q < list.length; q += 3) { const id = list[q] * 32 + list[q + 1], v = list[q + 2] * fade; if (v > (F.get(id) ?? 0)) F.set(id, v); } }
  const out = [];
  for (const [id, v] of F) {
    const i = id >> 5, j = id & 31, s = Math.sqrt(Math.min(1, v / rec.peak)); if (s < 0.02) continue; const a = i * 4, b = j * 4, z = 2 * R + 0.004;
    out.push(balls[a], balls[a + 1], z, 0.006 + 0.022 * s, balls[b], balls[b + 1], z, 0, 1.0, 0.55 + 0.40 * s, 0.12 + 0.75 * s * s, Math.min(1, 0.3 + 1.2 * s));
  }
  return { lines: new Float32Array(out), force: sum, count: F.size };
}
