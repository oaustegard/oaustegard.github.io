// Bus trips along real routes: the road of each line, its stops, and one bus that drives it at the pace of the speed control.
import * as T from "../vendor/three-lite.js";
import { scene, cast } from "./world.js";
import { Builder, M, propMat, propDepth } from "./build.js";
import { join32 } from "./data.js";
import { prop, bound, dodge } from "./props.js";
import { busGeo } from "./movers.js";

export const TRIPS = [
  { id: "bus-flatoy", name: "Bergen to Flatøy", line: "300E", about: "From the bus terminal through Fløyfjelltunnelen, past Åsane and over Nordhordlandsbrua" },
  { id: "bus-austmarka", name: "Flatøy to Austmarka", line: "300", about: "Through Knarvik, over Alversundbrua to Radøy, and along Alverstraumen" },
  { id: "bus-skjelanger", name: "Flatøy to Skjelanger", line: "310", about: "Through Frekhaug and Rossland to the quay at the north end of Holsnøy" },
  { id: "bus-adland", name: "Flatøy to Ådland", line: "313", about: "Along the east side of Holsnøy by Litlebergen and Grasdal" },
];
const GRIP = 1.6, PULL = 1.1, HALT = 10;     // sideways and lengthwise acceleration in m/s², and the seconds at a terminal
class Trip {
  constructor(P, V, m) {
    const n = P.length / 3; Object.assign(this, { P, n, stops: m.stops, tubes: m.tubes }); const s = this.s = new Float64Array(n), v = new Float64Array(n), t = this.t = new Float64Array(n), at = (i) => P.subarray(i * 3, i * 3 + 3);
    for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(at(i)[0] - at(i - 1)[0], at(i)[1] - at(i - 1)[1]); this.L = s[n - 1];
    // As fast as the sign allows, slower in bends, and at rest at the terminals.
    for (let i = 0; i < n; i++) { v[i] = V[i] * 10 / 3.6; const a = at(Math.max(0, i - 3)), b = at(i), c = at(Math.min(n - 1, i + 3)), h = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]), k = Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / 15; if (k > 1e-4) v[i] = Math.max(4, Math.min(v[i], Math.sqrt(GRIP / k))); }
    this.halts = m.stops.map(([name, i], k) => ({ name, i: Math.round(i), stay: k === 0 || k === m.stops.length - 1 || /terminal/.test(name) })); for (const h of this.halts) if (h.stay) v[h.i] = 0; v[0] = v[n - 1] = 0;
    for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * PULL * (s[i] - s[i - 1]))); for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * PULL * (s[i + 1] - s[i])));
    this.wait = new Map(this.halts.filter((h) => h.stay && h.i > 0 && h.i < n - 1).map((h) => [h.i, HALT])); t[0] = 4; for (let i = 1; i < n; i++) t[i] = t[i - 1] + (this.wait.get(i - 1) || 0) + 2 * (s[i] - s[i - 1]) / Math.max(.8, v[i] + v[i - 1]); this.T = t[n - 1];
    const long = m.tubes.find(([a, b]) => s[b] - s[a] > 1500); this.quit = Infinity; if (long) for (let i = long[1]; i > long[0]; i--) if (this.deep(i)) this.quit = i;
  }
  // Nothing outside can be seen from here: a tunnel, with more than 300 m to either end.
  deep(i) { const { s } = this, d = s[Math.floor(i)]; return this.tubes.some(([a, b]) => d - s[a] > 300 && s[b] - d > 300); }
  // How far the bus has come after so many seconds.
  far(c) { const { t, s, n } = this; if (c <= t[0]) return 0; if (c >= t[n - 1]) return this.L; let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; t[m] <= c ? a = m : b = m; } const w = this.wait.get(a) || 0, f = Math.max(0, c - t[a] - w) / (t[b] - t[a] - w || 1); return s[a] + (s[b] - s[a]) * Math.min(1, f); }
  at(d, o) { const { s, P, n } = this; d = Math.max(0, Math.min(this.L, d)); let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; s[m] <= d ? a = m : b = m; } const f = (d - s[a]) / (s[b] - s[a] || 1); for (let k = 0; k < 3; k++) o[k] = P[a * 3 + k] + (P[b * 3 + k] - P[a * 3 + k]) * f; o.i = a + f; return o; }
}
const A = [], B = [];
export class Trips {
  constructor(D, ground) {
    this.ground = ground; const Q = join32(D.p), m = Q.length / 3; this.all = new Map(); let o = 0; D.meta.trips.forEach((q, k) => { const n = D.n[k], P = new Float32Array(n * 3); let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { x += Q[o + i]; y += Q[o + i + m]; z += Q[o + i + 2 * m]; P.set([x / 8, y / 8, z / 20], i * 3); } this.all.set(q.id, new Trip(P, D.v.subarray(o, o + n), q)); o += n; });
    this.bus = prop(busGeo(12.2), [1, 1, 1], .5); this.see(this.bus, false); this.q = { x: 0, y: 0, z: 0, a: 0, p: 0, dark: 0, tuck: 0 }; this.on = null; this.clock = 0; this.tubes();
  }
  see(m, v) { m.visible = m.twin.visible = v; }
  start(id, clock = 0) { this.on = this.all.get(id); this.clock = clock; this.move(0); }
  stop() { this.on = null; this.see(this.bus, false); dodge.want = false; }
  // The bus on the road, by two points an axle distance apart; `dark` tells the cabin how far into a tunnel it is, and `tuck` pulls the outside camera in under its roof.
  move(dt, aboard = false) {
    const t = this.on, q = this.q; if (!t) return; this.clock = Math.min(t.T + 1, this.clock + dt); const d = this.d = Math.max(3.2, Math.min(t.L - 3.2, t.far(this.clock))); t.at(d + 3, A); t.at(d - 3, B); const dx = A[0] - B[0], dy = A[1] - B[1], i = this.i = (A.i + B.i) / 2;
    q.x = (A[0] + B[0]) / 2; q.y = (A[1] + B[1]) / 2; q.z = (A[2] + B[2]) / 2 + .05; q.a = Math.atan2(dy, dx); q.p = Math.atan2(A[2] - B[2], Math.hypot(dx, dy) || 1); q.dark = q.tuck = 0; for (const [a, b] of t.tubes) { q.dark = Math.max(q.dark, Math.min(1, (i - a) / 6, (b - i) / 6)); q.tuck = Math.max(q.tuck, Math.min(1, (i - a + 1) / 5, (b + 8 - i) / 3)); }
    this.bus.rotation.set(0, -q.p, q.a, "ZYX"); this.bus.position.set(q.x, q.y, q.z); this.bus.updateMatrixWorld(true); this.see(this.bus, !aboard); dodge.want = true; dodge.x = q.x + dx * 1.5; dodge.y = q.y + dy * 1.5;
  }
  // Points along the road from here to `m` metres on, with their distance, but none from which only the walls of a tunnel can be seen.
  ahead(m) { const t = this.on, out = []; for (let a = 0; a <= m; a += 250) { t.at(this.d + a, A); if (!t.deep(A.i)) out.push([A[0], A[1], a]); if (this.d + a >= t.L) break; } return out; }
  // The bus has left the town for good: it is well into the long tunnel, or past it.
  gone() { return !!this.on && this.i > this.on.quit; }
  // What the display in the bus says.
  sign() { const t = this.on; if (!t) return ""; const L = t.halts, h = L.find((q) => q.i > this.i + 2); return this.clock >= t.T ? `${L.at(-1).name}, last stop` : h ? `Next stop: ${h.name}` : `Next stop: ${L.at(-1).name}`; }
  // Tubes with a road, walls and lamps, and a concrete face with a dark opening at each end.
  tubes() {
    const holes = new Builder(), faces = new Builder(), seen = [];
    for (const t of this.all.values()) for (const [a, b] of t.tubes) {
      const P = t.P, mid = P.subarray((a + b >> 1) * 3, (a + b >> 1) * 3 + 3); if (seen.some((m) => Math.hypot(m[0] - mid[0], m[1] - mid[1]) < 60)) continue; seen.push(mid);
      const c = new Builder(), W = 4.7, side = (i, s, h) => { const u = Math.max(a, i - 1) * 3, v = Math.min(b, i + 1) * 3, l = Math.hypot(P[v] - P[u], P[v + 1] - P[u + 1]) || 1; return [P[i * 3] - (P[v + 1] - P[u + 1]) / l * s, P[i * 3 + 1] + (P[v] - P[u]) / l * s, P[i * 3 + 2] + h]; };
      // the bus keeps to the right-hand lane of two
      const ring = (i) => [side(i, -W + 1.6, -.02), ...Array.from({ length: 9 }, (_, k) => { const w = k / 8 * Math.PI; return side(i, 1.6 - Math.cos(w) * W, 2.2 + Math.sin(w) * 3.7); }), side(i, W + 1.6, -.02)];
      for (let i = a; i < b; i++) { const j = i + 1, q = (s0, s1, h, hex, k) => c.color(hex, k).quad(side(i, s1, h), side(j, s1, h), side(j, s0, h), side(i, s0, h)); c.color(0x77736b, M.cave).loft([ring(i), ring(j)], { flat: true }); q(-W + 1.6, W + 1.6, 0, 0x2f2f31, M.cave); if (i % 3 === 0) q(1.53, 1.67, .015, 0xb8b4a8, M.cave); for (const s of [-1.85, 5.05]) q(s - .07, s + .07, .015, 0xb8b4a8, M.cave); if (i % 3 === 0) { const x = side(i, 1.6, 5.7), y = side(j, 1.6, 5.7); c.color(0xffdca0, M.head).tube(x, y, .09, .09, 4); } }
      const g = new T.Mesh(c.geo(), propMat()); g.twin = null; g.layers.set(1); scene.add(g); g.geometry.computeBoundingSphere();
      for (const [i, j] of [[a, a + 2], [b, b - 2]]) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], w = Math.atan2(P[j * 3 + 1] - y, P[j * 3] - x), s = i === a ? 1.6 : -1.6; for (const f of [holes, faces]) f.push(x, y, z, w); const arc = Array.from({ length: 13 }, (_, k) => { const u = k / 12 * Math.PI; return [Math.cos(u), Math.sin(u)]; }); holes.color(0x060606); for (let k = 1; k < 13; k++) holes.tri([-.4, s, 1], [-.4, s + arc[k - 1][0] * W, 2.2 + arc[k - 1][1] * 3.7], [-.4, s + arc[k][0] * W, 2.2 + arc[k][1] * 3.7]); holes.quad([-.4, s, 1], [-.4, s - W, 2.2], [-.4, s - W, -.3], [-.4, s, -.3]).quad([-.4, s, 1], [-.4, s, -.3], [-.4, s + W, -.3], [-.4, s + W, 2.2]);
        faces.color(0x9a968d, M.stone); const I = (d) => [[d, s + W, -1], ...arc.map(([p, q]) => [d, s + p * W, 2.2 + q * 3.7]), [d, s - W, -1]], O = (d) => [[d, s + W + 1.3, -1], ...arc.map(([p, q]) => [d, s + p * (W + 1.3), 2.2 + q * 4.9]), [d, s - W - 1.3, -1]]; faces.loft([O(-1.2), I(-1.2)], { flat: true }).loft([I(-1.2), I(1)], { flat: true }).loft([O(3), O(-1.2)], { flat: true }); for (const f of [holes, faces]) f.pop(); }
    }
    const f = new T.Mesh(faces.geo(), propMat()); scene.add(cast(f, propDepth)); bound(f, 9000); const h = new T.Mesh(holes.geo(), propMat()); h.material.side = T.BackSide; h.layers.set(1); scene.add(h);     // seen from outside only: from the bus the way out is open
  }
}
