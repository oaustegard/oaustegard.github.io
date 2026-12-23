// Underpasses: where a road or a path goes under another one through the ground. The ground on top stays whole; pipeline/low.py cuts a slot in it at each mouth, and this hangs
// floor, walls and ceiling below it and tells walkers, wheels and the camera where the floor is.
import { Builder, M } from "./build.js";
import { prop, bound } from "./props.js";
const G = 16, key = (i, j) => i * 100003 + j, SILL = 2.2;
export class Low {
  constructor(J = []) {
    this.J = J; this.cells = new Map(); this.S = [];
    for (const q of J) for (const [x0, y0, z0, x1, y1, z1, h] of q.s) {
      const s = { x0: x0 + q.o[0], y0: y0 + q.o[1], z0, u: x1 - x0, v: y1 - y0, dz: z1 - z0, h, H: q.h, foot: q.k === "foot" }; s.L2 = s.u * s.u + s.v * s.v || 1e-6; this.S.push(s);
      const r = h + SILL; for (let i = Math.floor((Math.min(s.x0, s.x0 + s.u) - r) / G); i <= Math.floor((Math.max(s.x0, s.x0 + s.u) + r) / G); i++) for (let j = Math.floor((Math.min(s.y0, s.y0 + s.v) - r) / G); j <= Math.floor((Math.max(s.y0, s.y0 + s.v) + r) / G); j++) { const k = key(i, j); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(s); }
    }
  }
  // The passage at (x, y) that someone at height z is in: its floor and headroom there and the metres to its nearest wall, below 0 behind it. Null when there is none within SILL metres.
  find(x, y, z) {
    const L = this.cells.get(key(Math.floor(x / G), Math.floor(y / G))); if (!L) return null; let best = null;
    for (const s of L) { const dx = x - s.x0, dy = y - s.y0, t = Math.max(0, Math.min(1, (dx * s.u + dy * s.v) / s.L2)), o = s.h - Math.hypot(dx - s.u * t, dy - s.v * t), f = s.z0 + s.dz * t; if (o < -SILL || best && o <= best.o || z < f - 1.6 || z > f + s.H + .2) continue; best = { z: f, o, H: s.H, foot: s.foot }; } return best;
  }
  // The floor under someone whose feet are at height z.
  floor(x, y, z) { const q = this.find(x, y, z); return q && q.o > 0 && Math.abs(q.z - z) < 1.6 ? q.z : null; }
  // Just behind a wall the floor goes on, so that a wheel that touches the wall is not lifted onto the ground above.
  behind(x, y, z, ground) { const q = this.find(x, y, z); return q && q.o <= 0 && Math.abs(q.z - z) < 1.6 && ground.at(x, y) - z > 1.2 ? q.z : null; }
  footway(x, y, z) { const q = this.find(x, y, z); return !!q && q.o > 0 && q.foot; }
  // The height a camera has to stay under.
  roof(x, y, z) { const q = this.find(x, y, z); return q && q.o > 0 ? q.z + q.H : null; }
  build() {
    for (const q of this.J) {
      const V = [], n = q.v.length / 3; for (let i = 0; i < n; i++) V.push([q.o[0] + q.v[i * 3] / 100, q.o[1] + q.v[i * 3 + 1] / 100, q.v[i * 3 + 2] / 100]); const [ox, oy] = q.o, c = new Builder(), f = new Builder(), up = (p, h) => [p[0], p[1], p[2] + h], foot = q.k === "foot";
      c.color(foot ? 0x5b5a57 : 0x343436, M.cave); for (let i = 0; i < q.f.length; i += 3) c.tri(...[0, 1, 2].map((k) => up(V[q.f[i + k]], .03))); c.color(0x8d8a82, M.cave); for (let i = 0; i < q.f.length; i += 3) c.tri(...[2, 1, 0].map((k) => up(V[q.f[i + k]], q.h))); c.color(0x87847c, M.cave); for (let i = 0; i < q.w.length; i += 2) { const a = V[q.w[i]], b = V[q.w[i + 1]]; c.quad(up(a, -.3), up(b, -.3), up(b, q.h), up(a, q.h)); }
      // lamps along the middle of the ceiling
      for (const [x0, y0, z0, x1, y1, z1] of q.s.slice(0, q.s.length - q.m.length)) { const L = Math.hypot(x1 - x0, y1 - y0); for (let s = 3; s < L - 1; s += foot ? 6 : 8) { const t = s / L; c.color(0xffe2b0, M.head).push(ox + x0 + (x1 - x0) * t, oy + y0 + (y1 - y0) * t, z0 + (z1 - z0) * t + q.h - .07, Math.atan2(y1 - y0, x1 - x0)).box(0, 0, 0, .9, .14, .06).pop(); } }
      // the face of each mouth: a beam over the opening and a post on either side
      for (const [x, y, a, w, lo, cap] of q.m) { f.push(ox + x, oy + y, lo, a).color(0xa19d94, M.plaster).box(.5, 0, q.h, 1.24, 2 * w + .7, Math.max(.3, cap - lo - q.h + .14)); for (const s of [-1, 1]) f.box(.5, s * (w + .175), -.8, 1.24, .35, q.h + .8); f.pop(); }
      const g = prop(c, [1, 1, 1], 99, true); bound(g, 700); bound(prop(f), 1100);
    }
  }
}
