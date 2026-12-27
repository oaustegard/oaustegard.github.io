// The three bridges at Flatøy. Lines, deck widths, pylon, pontoon, lamp and cable positions are measured in the 25 cm surface model;
// what the survey cannot see from above (girders, columns, bearings) follows photographs and published dimensions.
import * as T from "../vendor/three-lite.js";
import { Builder, M, lines, lineMat } from "./build.js";
import { prop, fine } from "./props.js";
import { scene } from "./world.js";
const TAU = Math.PI * 2, CONC = 0xb4b0a6, WHITE = 0xdfe2e2, STEEL = 0x6a7176, ROAD = 0x3b3d41, PATH = 0x55565a, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// The surveyed line of a bridge, measured along the ground. `at(s, off, up)` is a point `off` metres to the left of the line and `up` above the road.
export class Line {
  constructor(p) { this.p = p; this.s = [0]; for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); this.L = this.s.at(-1); }
  k(s) { s = clamp(s, 0, this.L); let a = 0, b = this.s.length - 1; while (b - a > 1) { const m = (a + b) >> 1; this.s[m] <= s ? a = m : b = m; } return [a, (s - this.s[a]) / (this.s[b] - this.s[a] || 1)]; }
  raw(s) { const [i, t] = this.k(s), a = this.p[i], b = this.p[i + 1]; return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; }
  dir(s) { const a = this.raw(s - 4), b = this.raw(s + 4), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
  at(s, off = 0, up = 0) { const q = this.raw(s), d = this.dir(s); return [q[0] - d[1] * off, q[1] + d[0] * off, q[2] + up]; }
  yaw(s) { const d = this.dir(s); return Math.atan2(d[1], d[0]); }
}
// Every small part of a bridge is cut into lengths, so that only those close by are drawn.
function near(m, reach) { m.geometry.computeBoundingSphere(); const c = m.geometry.boundingSphere; m.boundingSphere = c; m.layers.set(1); fine.push([m, reach]); return m; }
const cuts = (L, n) => Array.from({ length: Math.ceil(L / n) }, (_, i) => [i * n, Math.min(L, (i + 1) * n)]);
// Road surface as strips side by side: asphalt, edge lines, the yellow centre line, the foot and cycle path, and the kerbs between them.
function surface(b, l, s0, s1, edge, path) {
  const [R, L] = edge, left = path > 0, inner = left ? path - 1.75 : path + 1.75, outer = left ? L : R, road = !path ? [R + .35, L - .35] : left ? [R + .35, inner - .3] : [inner + .3, L - .35];
  const strips = [[R, R + .35, CONC, .12], [road[0], -3.62, ROAD, 0], [-3.62, -3.48, 0xd8d8d4, 0], [-3.48, -.07, ROAD, 0], [-.07, .07, 0xc9a02a, 0], [.07, 3.48, ROAD, 0], [3.48, 3.62, 0xd8d8d4, 0], [3.62, road[1], ROAD, 0], [L - .35, L, CONC, .12]];
  if (!path) ; else if (left) strips.push([road[1], inner, CONC, .14], [inner, L - .35, PATH, .02]); else strips.push([inner, road[0], CONC, .14], [R + .35, inner, PATH, .02]);
  for (let s = s0; s < s1 - .01; s += 6) { const e = Math.min(s1, s + 6); for (const [a, c, col, up] of strips) { if (c - a < .02) continue; b.color(col === 0xc9a02a && Math.floor(s / 6) % 3 === 2 ? ROAD : col, col === CONC ? 0 : M.road); b.quad(l.at(s, a, up), l.at(e, a, up), l.at(e, c, up), l.at(s, c, up)); } }
  return outer;
}
// A girder swept along the line: `ring(s)` gives [offset, height] corners, left to right underneath. `flat` counts heights from the sea.
export function sweep(b, l, s0, s1, step, ring, flat = false) {
  const n = Math.max(1, Math.round((s1 - s0) / step)), S = Array.from({ length: n + 1 }, (_, i) => { const s = mix(s0, s1, i / n); return ring(s).map(([o, h]) => { const q = l.at(s, o, h); if (flat) q[2] = h; return q; }); });
  for (let i = 1; i <= n; i++) for (let j = 1; j < S[0].length; j++) b.quad(S[i - 1][j - 1], S[i][j - 1], S[i][j], S[i - 1][j]);
  for (const e of [S[0], S[n]]) for (let j = 2; j < e.length; j++) b.tri(e[0], e[j - 1], e[j]); return b;
}
const rail = (b, l, s0, s1, off, { h = 1.1, bars = [.45, .78, 1.1], gap = 3, up = 0, r = .035 } = {}) => { for (let s = s0; s < s1 - .1; s += 6) { const e = Math.min(s1, s + 6); for (const z of bars) b.tube(l.at(s, off, z + up), l.at(e, off, z + up), r, r, 3); } for (let s = s0; s < s1; s += gap) b.tube(l.at(s, off, up), l.at(s, off, h + up), r * 1.15, r * 1.15, 3); };
// Guard rail along the carriageway: a broad steel band on short posts.
const guard = (b, l, s0, s1, off) => { for (let s = s0; s < s1 - .1; s += 6) { const e = Math.min(s1, s + 6); b.quad(l.at(s, off, .48), l.at(e, off, .48), l.at(e, off, .8), l.at(s, off, .8)); } for (let s = s0; s < s1; s += 4) b.tube(l.at(s, off, 0), l.at(s, off, .75), .05, .05, 4); };
// A post set beside the road, its arm reaching out over it.
function lamp(b, l, s, off, up) { const f = l.at(s, off), h = l.at(s, off - Math.sign(off) * 2.1, up), m = [f[0], f[1], f[2] + up - 1.1], k = [mix(f[0], h[0], .35), mix(f[1], h[1], .35), f[2] + up - .25]; b.color(STEEL, M.gloss).tube(f, m, .09, .06, 6).tube(m, k, .06, .05, 5).tube(k, h, .05, .05, 5); const y = l.yaw(s); b.push(h[0], h[1], h[2], y).color(0x8d9498).box(0, 0, -.02, .32, .8, .14).color(0xffd9a0, M.glow).box(0, 0, -.06, .24, .6, .05).pop(); }
// A rectangular leg from z0 to z1, `a` long along the road and `c` across it.
export const leg = (b, x, y, yaw, z0, z1, a0, c0, a1 = a0, c1 = c0, n = 1) => { b.push(x, y, 0, yaw); const S = [z0, z1].map((z, i) => { const a = (i ? a1 : a0) / 2, c = (i ? c1 : c0) / 2, m = .22; return [[a, -c + m], [a, c - m], [a - m, c], [-a + m, c], [-a, c - m], [-a, -c + m], [-a + m, -c], [a - m, -c]].map((q) => [q[0], q[1], z]); }); b.loft(S, { close: true, flat: true }); b.prism(S[1].map((q) => [q[0], q[1]]), z1 - .01, z1, [], false).pop(); return b; };
export const along = (l, x, y) => { let best = 1e9, s = 0; for (let t = 0; t <= l.L; t += .5) { const q = l.raw(t), d = Math.hypot(q[0] - x, q[1] - y); if (d < best) { best = d; s = t; } } return s; };
export const offset = (l, s, x, y) => { const q = l.raw(s), d = l.dir(s); return (y - q[1]) * d[0] - (x - q[0]) * d[1]; };

const cable = lineMat([.045, .047, .05], .85, 520);
function nordhordland(S, g) {
  const l = new Line(S.p), P = S.pylons[0], pier = S.piers[0], sp = along(l, pier[0], pier[1]), sT = P.s, E0 = [-6, 9.25], E1 = [-4.75, 8.75], edge = (s) => [mix(E0[0], E1[0], sm(330, 700, s)), mix(E0[1], E1[1], sm(330, 700, s))], end = 1643, yT = P.angle * Math.PI / 180;
  const b = new Builder(), GT = 10.1, GB = 4.6, box = (s) => { const t = s < 780 ? GT - .45 : l.raw(s)[2] - .45; return [[-4.75, t], [-6.25, t - 1.15], [-6.25, t - 2.3], [-3.4, GB], [7.2, GB], [10, t - 2.3], [10, t - 1.15], [8.75, t]]; };
  // floating box girder, from between the legs of the transition pier to the abutment on Flatøy
  b.color(WHITE, M.plaster); sweep(b, l, sp - 6, end, 10, (s) => [...box(s), box(s)[0]], true); sweep(b, l, 742, end, 10, (s) => { const [r, L] = edge(s); return [[r, .1], [r, -.5], [L, -.5], [L, .1]]; });
  // high deck: a shallow concrete double T as far as the pier, then a white steel deck that comes down on columns
  b.color(CONC, M.plaster); sweep(b, l, 0, sp, 8, (s) => { const [r, L] = edge(s); return [[r, .1], [r, -.75], [r + .5, -2.1], [r + 1.9, -2.1], [r + 2.3, -.6], [L - 2.3, -.6], [L - 1.9, -2.1], [L - .5, -2.1], [L, -.75], [L, .1]]; }); for (let s = 6; s < sp; s += 6) { const [r, L] = edge(s), a = l.at(s, r + 2.2, -1.1), c = l.at(s, L - 2.2, -1.1); b.push((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, a[2] - .55, l.yaw(s)).box(0, 0, 0, .35, L - r - 4.4, .95).pop(); }
  b.color(WHITE, M.plaster); sweep(b, l, sp, 742, 8, (s) => { const [r, L] = edge(s), d = Math.min(1.5, Math.max(.35, l.raw(s)[2] - GT)); return [[r, .1], [r, -.4], [r + 1.6, -d], [L - 1.6, -d], [L, -.4], [L, .1]]; });
  // columns of the ramp stand in pairs on the floating girder; every other pair is cross-braced
  let k = 0; for (let s = sp + 26; s < 722; s += 113.3 / 4, k++) { const z = l.raw(s)[2] - 1.35, a = l.at(s, -3.4), c = l.at(s, 7.4), h = z - GT + .45; if (h < .4) break; b.color(WHITE); for (const q of [a, c]) b.tube([q[0], q[1], GT - .45], [q[0], q[1], z], .42, .42, 10).tube([q[0], q[1], GT - .45], [q[0], q[1], GT - .1], .8, .8, 10, true); if (h > 5) { b.push((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, z - .9, l.yaw(s)).box(0, 0, 0, .7, 11, .9).pop(); if (k % 2 === 0) b.tube([a[0], a[1], GT + .3], [c[0], c[1], z - 1.2], .16, .16, 6).tube([c[0], c[1], GT + .3], [a[0], a[1], z - 1.2], .16, .16, 6); } }
  // pontoons lie across the bridge, each with a pedestal under the girder
  for (const p of S.pontoons) { const a = (90 - p.angle) * Math.PI / 180, y = l.yaw(p.s) + Math.PI / 2, R = p.breadth / 2, h = p.length / 2 - R, ring = []; for (let i = 0; i <= 12; i++) ring.push([h + Math.cos(-Math.PI / 2 + i / 12 * Math.PI) * R, Math.sin(-Math.PI / 2 + i / 12 * Math.PI) * R]); for (let i = 0; i <= 12; i++) ring.push([-h + Math.cos(Math.PI / 2 + i / 12 * Math.PI) * R, Math.sin(Math.PI / 2 + i / 12 * Math.PI) * R]);
    b.push(p.x, p.y, 0, y).color(0xa39f94, M.plaster).prism(ring, -3, p.top).color(0x6f6b62, M.plaster).prism(ring.map((q) => [q[0] * 1.004, q[1] * 1.008]), -3, .5, [], true).color(0x8f938f); for (const [r, z] of [[.985, p.top + 1]]) for (let i = 0; i < ring.length; i++) { const q = ring[i], v = ring[(i + 1) % ring.length]; b.tube([q[0] * r, q[1] * r, z], [v[0] * r, v[1] * r, z], .035, .035, 3).tube([q[0] * r, q[1] * r, z - .5], [v[0] * r, v[1] * r, z - .5], .025, .025, 3).tube([q[0] * r, q[1] * r, p.top], [q[0] * r, q[1] * r, z], .04, .04, 3); } b.pop();
    const c = l.at(p.s, 1.9); b.push(c[0], c[1], 0, l.yaw(p.s)).color(CONC, M.plaster).loft([[8.2, 7, p.top - .05], [5.6, 6, GB - .75]].map(([u, v, z]) => [[-u, -v, z], [u, -v, z], [u, v, z], [-u, v, z]]), { close: true, flat: true }).quad([-5.6, -6, GB - .75], [5.6, -6, GB - .75], [5.6, 6, GB - .75], [-5.6, 6, GB - .75]).color(0x3a3c3e); for (const u of [-4, 4]) for (const v of [-4.4, 4.4]) b.box(u, v, GB - .78, 1.5, 1.5, .85); b.pop(); }
  // transition pier: two legs on a round caisson, with the low girder passing between them
  { const y = l.yaw(sp), r = pier[4] / 2; b.color(0x9c988d, M.plaster).tube([pier[0], pier[1], -4], [pier[0], pier[1], pier[2]], r, r, 32, true); for (const o of [-7.6, 11.2]) { const q = l.at(sp, o); leg(b.color(CONC, M.plaster), q[0], q[1], y, pier[2] - .1, l.raw(sp)[2] - 2.2, 4, 2.2); } const q = l.at(sp, 1.8), z = l.raw(sp)[2] - 4.6; b.push(q[0], q[1], 0, y).box(0, 0, z, 3.4, 21, 2.5).pop(); }
  // pylon
  { const [A, C] = P.legs, mx = (A[0] + C[0]) / 2, my = (A[1] + C[1]) / 2, w = Math.hypot(A[0] - C[0], A[1] - C[1]); b.color(CONC, M.plaster); for (const q of [A, C]) { leg(b, q[0], q[1], yT, q[3] - 4, q[2], 5.6, 3.6, 4.3, 2.7); b.push(q[0], q[1], 0, yT).box(0, 0, q[3] - 4, 9, 7, 4.6).pop(); } b.push(mx, my, 0, yT).box(0, 0, P.beam - 4.2, 3.2, w, 4.2).box(0, 0, P.deck - 5.6, 3.6, w, 3.2).pop(); b.color(0xff3020, M.red); for (const q of [A, C]) b.tube([q[0], q[1], q[2]], [q[0], q[1], q[2] + .8], .22, .22, 6, true); }
  // six pairs of round columns carry the side span over the headland
  b.color(CONC, M.plaster); for (let i = 1; i <= 6; i++) { const s = i * sT / 7, z = l.raw(s)[2] - 2.1; for (const o of [E0[0] + 1.2, E0[1] - 1.2]) { const q = l.at(s, o), v = g.at(q[0], q[1]); if (z - v > .5) b.tube([q[0], q[1], v - 1], [q[0], q[1], z], .85, .85, 14); } }
  { const q = l.at(end + 4, 2), y = l.yaw(end); b.push(q[0], q[1], 0, y).box(0, 0, -3, 12, 13.4, l.raw(end)[2] + 2.5).pop(); const c = l.at(1, 1.6); b.push(c[0], c[1], 0, l.yaw(1)).box(-3, 0, l.raw(0)[2] - 9, 6, 15.4, 8.8).pop(); }
  prop(b);
  // stays: twelve from each leg to either side, 12 m apart on the main span and 9.33 m on the side span
  const st = new Builder(), seg = []; st.color(0x24282b, M.gloss); const leg3 = [P.legs[0], P.legs[1]].map((q) => ({ q, o: offset(l, sT, q[0], q[1]) })); for (const { q, o } of leg3) { const e = o > 0 ? E0[1] - .5 : E0[0] + .5; for (let i = 0; i < 12; i++) for (const d of [25 + 12 * i, -(23.5 + 9.33 * i)]) { const a = l.at(sT + d, e, .5), z = 72 + i * 2.1, t = [q[0] + Math.cos(yT) * Math.sign(d) * 1.6, q[1] + Math.sin(yT) * Math.sign(d) * 1.6, z + .6]; st.tube(a, t, .085, .085, 5); const f = [0, 1, 2].map((v) => mix(a[v], t[v], .045)); st.tube(a, f, .16, .13, 6); seg.push([a, t]); } } prop(st); scene.add(lines(seg, cable));
  // surface, rails and lamps
  for (const [a, c] of cuts(end, 206)) { const f = new Builder(); const mid = (a + c) / 2, cutE = edge; for (let s = a; s < c - .1; s += 12) surface(f, l, s, Math.min(c, s + 12), cutE(s + 6), 6.03); prop(f, [1, 1, 1], 0, false); const d = new Builder(); d.color(STEEL); for (let s = a; s < c - .1; s += 12) { const [r, L] = cutE(s + 6), e = Math.min(c, s + 12); d.color(0x4c5358); rail(d, l, s, e, L - .18, { up: .12, gap: 2 }); rail(d, l, s, e, r + .16, { up: .12, gap: 2 }); d.color(0x9aa0a3); guard(d, l, s, e, r + .6); guard(d, l, s, e, 4.12); } near(prop(d, [1, 1, 1], 0, false), 520); }
  const lp = new Builder(); for (const q of S.lamps) lamp(lp, l, q[3], edge(q[3])[1] - .3, 9.4); near(prop(lp), 2600);
  // the small light on the rock below the pylon
  { const f = new Builder(); let q = null; for (let s = sT + 6; s < sT + 60 && !q; s += 1) { const v = l.at(s, -13); if (!g.isLand(v[0], v[1])) { const w = l.at(s - 4, -13); q = [w[0], w[1], Math.max(.6, g.shore(w[0], w[1]))]; } } if (q) { f.push(...q).color(CONC, M.plaster).tube([0, 0, -1.5], [0, 0, .5], 1.7, 1.6, 16, true).color(0xf0f0ec).tube([0, 0, .5], [0, 0, 3.3], .95, .85, 14).color(0x222222, M.gloss).tube([0, 0, 3.3], [0, 0, 4], .62, .62, 10).color(0xc2261c).tube([0, 0, 3.98], [0, 0, 4.9], .98, .08, 14).tube([0, 0, 3.2], [0, 0, 3.34], 1.02, 1.02, 14, true).pop(); near(prop(f), 1500); } }
  return { l, edge, end, lamps: S.lamps };
}

function hagelsund(S, g) {
  const l = new Line(S.p), [A, C] = S.pylons, E = [-3.5, 6.25], cx = 1.4, b = new Builder(), yaw = A.angle * Math.PI / 180, oR = -4, oL = 6.85, s0 = A.s, s1 = C.s, sag = (s) => 55.4 + 25.05 * ((s - (s0 + s1) / 2) / ((s1 - s0) / 2)) ** 2;
  // approaches: concrete beams on single columns
  b.color(CONC, M.plaster); for (const [a, c] of [[0, s0], [s1, l.L]]) sweep(b, l, a, c, 8, () => [[E[0], .08], [E[0], -.35], [E[0] + 1.6, -.6], [E[0] + 2.1, -2.2], [E[1] - 2.1, -2.2], [E[1] - 1.6, -.6], [E[1], -.35], [E[1], .08]]);
  for (let s = 36; s < s0 - 12; s += 35.6) { const q = l.at(s, cx), z = g.at(q[0], q[1]), t = l.raw(s)[2] - 2.2; if (t - z > 1.5) leg(b, q[0], q[1], l.yaw(s), z - 1, t, 1.3, 3.4); } { const s = 604, q = l.at(s, cx), z = g.at(q[0], q[1]), t = l.raw(s)[2] - 2.2; leg(b, q[0], q[1], l.yaw(s), z - 1, t, 1.3, 3.4); }
  // main span: a thin deck on two open steel trusses
  const tr = new Builder(); tr.color(0x4d5150); sweep(tr, l, s0, s1, 8, () => [[E[0], .08], [E[0], -.4], [E[1], -.4], [E[1], .08]]); const n = 50, H = 2.9; tr.color(0x3b403f); for (const o of [E[0] + .7, E[1] - .7]) for (let i = 0; i < n; i++) { const a = mix(s0 + 1.5, s1 - 1.5, i / n), c = mix(s0 + 1.5, s1 - 1.5, (i + 1) / n); tr.tube(l.at(a, o, -.55), l.at(c, o, -.55), .2, .2, 4).tube(l.at(a, o, -H), l.at(c, o, -H), .2, .2, 4).tube(l.at(a, o, -.55), l.at(a, o, -H), .11, .11, 4).tube(l.at(a, o, i % 2 ? -.55 : -H), l.at(c, o, i % 2 ? -H : -.55), .12, .12, 4); if (o < 0) tr.tube(l.at(a, E[0] + .7, -H), l.at(a, E[1] - .7, -H), .12, .12, 4).tube(l.at(a, i % 2 ? E[0] + .7 : E[1] - .7, -H), l.at(c, i % 2 ? E[1] - .7 : E[0] + .7, -H), .09, .09, 4); } prop(tr);
  // towers
  for (const P of [A, C]) { const [p, q] = P.legs, w = Math.hypot(p[0] - q[0], p[1] - q[1]); b.color(CONC, M.plaster); for (const v of [p, q]) { leg(b, v[0], v[1], yaw, Math.min(v[3], g.at(v[0], v[1])) - 3, v[2], 3.6, 2.9, 2.7, 2.1); b.push(v[0], v[1], 0, yaw).box(0, 0, Math.min(v[3], g.at(v[0], v[1])) - 3, 7, 5.5, 4).pop(); } b.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0, yaw).box(0, 0, P.beam - 3, 2, w, 3).box(0, 0, P.deck - 6.4, 2.4, w, 2.6).pop().color(0xff3020, M.red); for (const v of [p, q]) b.tube([v[0], v[1], v[2]], [v[0], v[1], v[2] + .7], .2, .2, 6, true); }
  for (const s of [246, 645]) for (const o of [oR, oL]) { const q = l.at(s, o), z = g.at(q[0], q[1]); b.push(q[0], q[1], 0, l.yaw(s)).color(0x9c988d, M.plaster).box(0, 0, z - 2, 7, 3.4, Math.max(3, l.raw(s)[2] - 2 - z + 1.2)).pop(); } prop(b);
  // main cables and hangers
  const c = new Builder(), seg = [], at = (s, o) => { const q = l.at(s, o); q[2] = s < s0 ? mix(l.raw(246)[2] - 1.4, 80.4, (s - 246) / (s0 - 246)) : s > s1 ? mix(80.4, l.raw(645)[2] - 1.4, (s - s1) / (645 - s1)) : sag(s); return q; }; c.color(0x6d7376, M.gloss); for (const o of [oR, oL]) { const N = 40; for (let i = 0; i < N; i++) c.tube(at(mix(s0, s1, i / N), o), at(mix(s0, s1, (i + 1) / N), o), .2, .2, 7); c.tube(at(246, o), at(s0, o), .2, .2, 7).tube(at(s1, o), at(645, o), .2, .2, 7); for (let s = s0 + 10; s < s1 - 6; s += 10) { const t = at(s, o), d = l.at(s, o > 0 ? E[1] - .3 : E[0] + .3, -.3); c.tube(d, t, .045, .045, 4); seg.push([d, t]); } } prop(c); scene.add(lines(seg, cable));
  finish(l, E, 4.86, S.lamps, 9.2, 0, l.L, 1); return { l, edge: () => E, end: l.L, lamps: S.lamps };
}
// Surface, railings and lamps for a bridge of constant width.
export function finish(l, E, path, lamps, up, a0, a1, side) { for (const [a, c] of cuts(a1 - a0, 210)) { const f = new Builder(), d = new Builder(); for (let s = a; s < c - .1; s += 12) { const e = Math.min(c, s + 12); surface(f, l, s, e, E, path); d.color(0x596065); for (const o of [E[0] + .16, E[1] - .16]) rail(d, l, s, e, o, { up: .1, gap: 2.4 }); d.color(0x9aa0a3); for (const o of path > 0 ? [path - 1.9, E[0] + .5] : path < 0 ? [path + 1.9, E[1] - .5] : [E[0] + .5, E[1] - .5]) guard(d, l, s, e, o); } prop(f, [1, 1, 1], 0, false); near(prop(d, [1, 1, 1], 0, false), 480); } const b = new Builder(); for (const q of lamps) lamp(b, l, q[3], side > 0 ? E[1] - .3 : E[0] + .3, up); if (lamps.length) near(prop(b), 2200); }

function krossnes(S, g) {
  const l = new Line(S.p), E = [-5.5, 5.25], b = new Builder(), a = 137.5, c = 312.5, mid = (a + c) / 2, depth = (s) => { const d = Math.min(Math.abs(s - a), Math.abs(s - c)); return 2.9 + 6.6 * (1 - clamp(d / 87.5, 0, 1)) ** 1.9; };
  b.color(0xb9b3a4, M.plaster); sweep(b, l, 8, 402, 6, (s) => { const h = depth(s); return [[E[0], .1], [E[0], -.35], [E[0] + 2.6, -.8], [E[0] + 2.8, -h], [E[1] - 2.8, -h], [E[1] - 2.6, -.8], [E[1], -.35], [E[1], .1]]; });
  for (const s of [a, c]) { const q = l.at(s, -.1), z = g.at(q[0], q[1]); leg(b, q[0], q[1], l.yaw(s), Math.min(z, 0) - 4, l.raw(s)[2] - depth(s) + .4, 5.4, 5.2); b.push(q[0], q[1], 0, l.yaw(s)).box(0, 0, Math.min(z, 0) - 4, 10, 9, Math.max(5, z + 4.8)).pop(); }
  for (const s of [40, 88, 360]) { const q = l.at(s, -.1), z = g.at(q[0], q[1]), t = l.raw(s)[2] - depth(s); if (t - z > 1) leg(b, q[0], q[1], l.yaw(s), z - 1, t + .2, 1.6, 5); }
  prop(b); finish(l, E, -3.57, S.lamps, 9.5, 0, l.L, -1); return { l, edge: () => E, end: l.L, lamps: S.lamps, mid };
}

// Builds those that stand in the year shown, lays their decks into the walkable ground, and returns the lines that traffic follows.
export function bridges(spans, g) {
  const make = { Nordhordlandsbrua: nordhordland, "Gamle Hagelsundbrua": hagelsund, Krossnessundbrua: krossnes }, out = spans.map((s) => make[s.name](s, g));
  for (const q of out) for (let s = 0; s <= q.end + 6; s += .5) { const [r, L] = q.edge(s); for (let o = r + .5; o < L - .3; o += .5) { const v = q.l.at(s, o); g.set(v[0], v[1], v[2] + .03); } g.lift(q.l.raw(s)[0], q.l.raw(s)[1], q.l.raw(s)[2] + 3); }
  return out;
}
