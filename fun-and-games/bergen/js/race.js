// The courses of the road World Championships that Bergen held in September 2017: the road, the riders on it, the crowd beside it, and what is put up for a race.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { Builder, M, propMat, propDepth } from "./build.js";
import { scene, cast, shadowScene } from "./world.js";
import { prop, instanced, place, dodge } from "./props.js";
import { sign, signMesh } from "./movers.js";
import { V3 } from "./figures.js";
import { Cyclist } from "./bike.js";
const DS = 2, G = 9.81, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, ease = (k, dt) => 1 - Math.exp(-k * dt), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const lin = (hex) => [hex >> 16, hex >> 8 & 255, hex & 255].map((v) => (v / 255) ** 2.2);
// `spots` are places to join the course, in kilometres. `pace` is the average speed of the winner in 2017 in km/h, or his time in seconds.
export const RACES = [
  { id: "uci-road", name: "2017 Worlds, road race", title: "Road race", about: "One lap with the bunch, over Salmon Hill and along Bryggen. The men rode more than eleven of them.", km: 19.1, climb: 279, bunch: true, pace: 41.35, won: "Peter Sagan won the race in 2017. At his average speed this lap takes", spots: [["Puddefjordsbroen", .7], ["Salmon Hill", 6.7], ["Bryggen", 17.9]] },
  { id: "uci-tt", name: "2017 Worlds, time trial", title: "Men's time trial", about: "Alone against the clock: two laps of the city, and then up the bends to the top of Fløyen.", km: 31.1, climb: 666, time: 2681, won: "Tom Dumoulin won in 2017, on a wet road, with", spots: [["The second lap", 16], ["The climb to Fløyen", 27.7]] },
];
// How many people stand on each metre of a side of the road. Elsewhere there are a few, here and there.
const PACKED = { "Landåslien": 2.4, "Christies gate": 2.2, "Bryggen": 1.8, "Torget": 1.9, "Torgallmenningen": 1.9, "Småstrandgaten": 1.6, "Sollien": .45, "Øvregaten": .7, "Vetrlidsallmenningen": 1.5, "Slottsgaten": .6, "Kalfarveien": .3, "Årstadveien": .3, "Søndre Blekeveien": 1.3, "Øvre Blekeveien": 1.3, "Skanselien": 1.2, "Skansebakken": 1.2, "Skansemyrsveien": 1, "Kamveien": .9, "Byfjellene": .8, "Fløyfjellet": 2.2 }, FENCED = 330, WT = 4.7;

export class Course {
  constructor(race, d, hill) {
    const at = (k, s) => { let v = 0; return d[k].map((q) => (v += q) / s); }, I = at("i", 1), n0 = I.at(-1) + 1, open = (a) => { const o = new Float64Array(n0); for (let k = 1; k < I.length; k++) for (let i = I[k - 1]; i <= I[k]; i++) o[i] = mix(a[k - 1], a[k], (i - I[k - 1]) / (I[k] - I[k - 1])); return o; };
    let X = open(at("x", 10)), Y = open(at("y", 10)), Z = open(at("z", 20)), W = open(at("w", 10)); this.wild = this.course = true; this.race = race; this.hill = hill; this.names = d.names; this.tunnels = d.tunnels.map((t) => t.map((s) => s / DS)); this.end = n0 - 9;
    // A lap ends where it began, so the road goes on behind the finish.
    const gap = Math.hypot(X[0] - X[n0 - 1], Y[0] - Y[n0 - 1]); if (gap < 40) { this.end = n0 - 1; const k = Math.round(gap / DS), on = (a) => Float64Array.from([...a, ...Array.from({ length: k - 1 }, (_, i) => mix(a[n0 - 1], a[0], (i + 1) / k)), ...a.slice(0, 60)]); [X, Y, Z, W] = [X, Y, Z, W].map(on); }
    const n = this.n = X.length; Object.assign(this, { X, Y, W, zc: Z, tx: new Float64Array(n), ty: new Float64Array(n) }); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(X[b] - X[a], Y[b] - Y[a]) || 1; this.tx[i] = (X[b] - X[a]) / l; this.ty[i] = (Y[b] - Y[a]) / l; }
    // the second time round, a tunnel has the floor that it had the first time
    this.tunnels.forEach(([a, b], k) => { const f = this.tunnels.slice(0, k).find(([c]) => Math.hypot(X[c] - X[a], Y[c] - Y[a]) < 30); if (f) for (let i = a - 2; i <= b + 2; i++) Z[i] = Z[clamp(Math.round(f[0] + (i - a) * (f[1] - f[0]) / (b - a)), 0, n - 1)]; });
    this.cells = new Map(); for (let i = 0; i < n; i++) { const k = (X[i] >> 4) + "," + (Y[i] >> 4); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(i); }
    this.limits(); this.i = this.from = 6; this.hit = { i: 6, r: 6, o: 0, d: 0, f: 0, s: 0, out: false }; this.u = {}; this.parts = []; this.own = new Int8Array(n); this.mats = new Map(); this.strips = []; this.cut = new Map(); this.build(); this.bunch = new Bunch(this, race.bunch ? hill.small ? 9 : 15 : 4); this.crowd = new Crowd(this, hill.small ? 380 : 950);
  }
  // The speed at which each bend can be ridden, and the pace of a bunch: about 5 watts per kilo, out of the wind.
  limits() {
    const { n, tx, ty, zc } = this, L = this.lim = new Float32Array(n), V = this.pace = new Float32Array(n); for (let i = 0; i < n; i++) { let k = 1e-4; for (const w of [1, 2]) { const a = Math.max(0, i - w), b = Math.min(n - 1, i + w); k = Math.max(k, Math.abs(Math.atan2(tx[a] * ty[b] - ty[a] * tx[b], tx[a] * tx[b] + ty[a] * ty[b])) / ((b - a) * DS)); } L[i] = clamp(Math.min(Math.sqrt(6 / k), 1.25 / k), 2.6, 24); } for (let i = n - 2; i >= 0; i--) L[i] = Math.min(L[i], Math.sqrt(L[i + 1] ** 2 + 2 * 3.2 * DS));
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 6), b = Math.min(n - 1, i + 6), g = (zc[b] - zc[a]) / ((b - a) * DS); let v = 8; for (let k = 0; k < 12; k++) v = mix(v, clamp(5 / Math.max(.12, G * (.006 + g) + .0021 * v * v), 3, 17), .4); V[i] = Math.min(v, L[i] * .97); } for (let i = 1; i < n; i++) V[i] = Math.min(V[i], Math.sqrt(V[i - 1] ** 2 + 2 * 1.1 * DS)); V[0] = V[1];
  }
  slope(r) { const a = clamp(Math.round(r) - 5, 0, this.n - 1), b = clamp(Math.round(r) + 5, 0, this.n - 1); return (this.zc[b] - this.zc[a]) / ((b - a) * DS || 1); }
  street(r) { let v = ""; for (const [s, t] of this.names) if (s <= r * DS + 1) v = t; return v; }
  val(a, r) { const i = clamp(Math.floor(r), 0, this.n - 2), f = clamp(r - i); return a[i] + (a[i + 1] - a[i]) * f; }
  // The place `o` metres left of the middle of the road at row r.
  spot(r, o, q = {}) { const x = this.val(this.tx, r), y = this.val(this.ty, r), l = Math.hypot(x, y) || 1; q.tx = x / l; q.ty = y / l; q.x = this.val(this.X, r) - q.ty * o; q.y = this.val(this.Y, r) + q.tx * o; return q; }
  // The nearest place on the course to (x, y) among the rows close to i. It is never looked for on the whole course, which meets itself again and again.
  near(x, y, i, win = 14, q = this.u) { const { X, Y, tx, ty, n } = this; let b = 1e18, k = i; for (let j = Math.max(0, i - win); j <= Math.min(n - 1, i + win); j++) { const d = (X[j] - x) ** 2 + (Y[j] - y) ** 2; if (d < b) { b = d; k = j; } } const s = (x - X[k]) * tx[k] + (y - Y[k]) * ty[k]; q.r = clamp(k + clamp(s / DS, -.6, .6), 0, n - 1); q.o = (y - Y[k]) * tx[k] - (x - X[k]) * ty[k]; q.d = Math.sqrt(b); q.i = k; return q; }
  seek(i) { this.i = clamp(Math.round(i), 3, this.n - 4); }
  find(x, y) { const h = this.near(x, y, this.i, 5, this.hit); this.i = h.i; h.s = h.r * DS; return h; }
  height() { return null; } edge() { return 0; }
  kerb(x, y) { const q = this.near(x, y, this.i, 6); return Math.min(this.val(this.W, q.r) - Math.abs(q.o), q.r * DS - 6, (this.n - 1 - q.r) * DS - 4) - .9; }
  // Steering that takes the bike round the bends and keeps its place across the road.
  lead(m, v, most) { const h = this.hit, L = Math.max(2.8, 1.6 + v * .65), r = Math.min(this.n - 1, h.r + L / DS), w = this.val(this.W, r) - .9, t = this.spot(r, clamp(h.o, -w, w), this.p || (this.p = {})); return clamp(2 * v * Math.sin(wrap(Math.atan2(t.y - m.y, t.x - m.x) - m.h)) / L / most, -1, 1); }
  // How far row r is inside a tunnel, from 0 at the mouth to 1; three rows outside it the floor meets the ground.
  inside(r) { let k = 0; for (const [a, b] of this.tunnels) k = Math.max(k, Math.min((r - a + 4) / 3, (b + 4 - r) / 3)); return clamp(k); }
  // The height of the road at (x, y): the floor of a tunnel, a bridge, or the ground as it is drawn where that is close to the level of the road. Where it is not, the course has its own surface (see `mend`).
  floor(x, y, z, r) { const k = this.inside(r); if (k === 1) return this.val(this.zc, r); const c = this.val(this.zc, r), g = this.hill.ground.over(x, y, c + .4) ?? this.hill.drawn(x, y), a = Math.abs(g - c), t = Math.abs((y - this.val(this.Y, r)) * this.val(this.tx, r) - (x - this.val(this.X, r)) * this.val(this.ty, r)) > this.val(this.W, r) + .4 ? g : a < .15 ? g : c + (g > c ? .15 : -.15) * clamp((.45 - a) / .3); return k ? mix(t, c, k) : t; }
  bare(x, y, z) { return this.floor(x, y, z, this.near(x, y, this.i, 6).r); }
  // Whether a place is off every part of the course by `m` metres.
  clear(x, y, m) { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const k of this.cells.get(((x >> 4) + i) + "," + ((y >> 4) + j)) || []) if (Math.hypot(this.X[k] - x, this.Y[k] - y) < this.W[k] + m) return false; return true; }
  packed(r) { const s = r * DS, e = this.end * DS; return s > e - FENCED || s < 160 ? 2.4 : s > e - 700 ? 1.8 : PACKED[this.street(r)] ?? .1; }
  fenced(r) { const s = r * DS, e = this.end * DS; return s > e - FENCED || s < 110; }
  show(v) {
    if (!v) { for (const m of this.strips) { scene.remove(m); m.geometry.dispose(); } this.strips = []; } for (const m of this.parts) { m.visible = v; if (m.twin) m.twin.visible = v; } this.bunch.show(v); this.crowd.show(v); dodge.closed = v; U.uMouths.value = 0; if (v) { this.mouths.forEach((q, i) => U.uMouth.value[i].copy(q)); U.uMouths.value = this.mouths.length; this.at = null; this.paint(); U.uPiste.value = this.tex; } else { this.tex && (this.at = null); U.uPisteB.value.set(0, 0, 0, 0); }
  }
  // Between the mouths of a tunnel; and half the width of the road, which grows to that of the tunnel in the last metres before it.
  deep(i) { return this.tunnels.some(([a, b]) => i > a && i < b); } wide(i) { return mix(this.W[i], Math.max(this.W[i], WT), this.inside(i)); }
  // Rows where the ground as it is drawn is more than a quarter of a metre off the level of the road: where two squares of the map meet, at the ends of bridges, before tunnels, and on steep hillsides, where its triangles are too large
  // for a narrow road. There the course is drawn as a strip with the same picture on it, and the ground under the strip is left out. A row waits until its part of the map has been loaded.
  look(i) {
    if (this.own[i]) return; const { hill } = this, W = this.W[i], z = this.zc[i], q = this.p2 ||= {}; if (this.deep(i)) { this.own[i] = 1; return; } hill.drawn(this.X[i], this.Y[i]); const t = hill.tile; if (!t?.m) return; let m = 0;
    for (let k = -4; k <= 4; k++) { const s = this.spot(i, k / 4 * (W - .4), q); m = Math.max(m, Math.abs((hill.ground.over(s.x, s.y, z + .4) ?? hill.drawn(s.x, s.y)) - z)); } this.own[i] = m > .25 || this.inside(i) ? 2 : 1; this.mats.set(i, t.m);
  }
  mend(lo, hi) {
    const { own, X, Y, tx, ty, zc, W, hill } = this; for (let i = lo; i <= hi; i++) this.look(i); for (const m of this.strips) { scene.remove(m); m.geometry.dispose(); } this.strips = []; this.cut = new Map(); const near = (i, d) => { for (let k = -d; k <= d; k++) if (own[clamp(i + k, 0, this.n - 1)] === 2) return true; return false; };
    for (let i = lo; i < hi; i++) { if (!near(i, 4)) continue; let e = i; while (e < hi && near(e + 1, 4) && this.mats.get(e + 1) === this.mats.get(i)) e++; const M = this.mats.get(i), on = e; if (e < hi && near(e + 1, 4) && this.mats.has(e + 1)) e++; if (!M || e === i) continue;
      const P = [], N = [], I = [], x0 = X[i], y0 = Y[i], ends = [!near(i - 1, 4), !near(e + 1, 4)]; for (let r = i; r <= e; r++) { const k = Math.min(ends[0] ? (r - i) / 3 : 1, ends[1] ? (e - r) / 3 : 1, 1), w = this.wide(r), O = [-w - 1.6, -w - .2, -w / 2, 0, w / 2, w + .2, w + 1.6], sl = this.slope(r), z = O.map((o, c) => { const s = this.spot(r, o, {}), g = hill.ground.over(s.x, s.y, zc[r] + .4) ?? hill.drawn(s.x, s.y); P.push(s.x - x0, s.y - y0, 0); return (c % 6 ? mix(g, zc[r], k) : g) + .02; });
        z.forEach((v, c) => { P[P.length - (7 - c) * 3 + 2] = v; const s = c ? c === 6 ? (z[6] - z[5]) / 1.4 : 0 : (z[0] - z[1]) / -1.4, a = -sl * tx[r] + s * ty[r], b = -sl * ty[r] - s * tx[r], l = Math.hypot(a, b, 1); N.push(a / l, b / l); }); if ((!ends[0] || r - i > 1) && (!ends[1] || e - r > 1)) this.cut.set(r, 1); if (r > i) for (let c = 0; c < 6; c++) { const v = (r - i) * 7 + c; I.push(v - 7, v, v - 6, v - 6, v, v + 1); } }
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(N, 2)); g.setIndex(I); g.computeBoundingSphere(); const m = new T.Mesh(g, M); m.position.set(x0, y0, 0); m.updateMatrixWorld(true); m.matrixAutoUpdate = false;
      let was; m.onBeforeRender = () => { was = [U.uPisteB.value.z, U.uMouths.value]; U.uPisteB.value.z = U.uMouths.value = 0; M.uniformsNeedUpdate = true; }; m.onAfterRender = () => { [U.uPisteB.value.z, U.uMouths.value] = was; M.uniformsNeedUpdate = true; }; scene.add(m); this.strips.push(m); i = on; }
  }
  // Cars, trees and lamps are left out where the race goes. The page has one picture for this, which here follows the rider: 1 km square, in eighths of a metre around 128.
  paint() {
    const N = 512, px = 2, { X, Y, W, tx, ty } = this, x = X[this.i], y = Y[this.i]; if (this.at && Math.hypot(this.at[0] - x, this.at[1] - y) < 200) return; this.at = [x, y]; this.tex ||= Object.assign(new T.DataTexture(new Uint8Array(N * N * 4), N, N, T.RGBAFormat), { magFilter: T.LinearFilter, minFilter: T.LinearFilter }); const D = this.tex.image.data.fill(0), x0 = x - N * px / 2, y1 = y + N * px / 2, lo = Math.max(0, this.i - 130), hi = Math.min(this.n - 1, this.i + 240); this.mend(lo, hi); this.wait = 0; for (let i = lo; i <= hi; i++) if (!this.own[i]) this.wait = 1.5;
    for (let i = 0; i < this.n; i++) { if (Math.abs(X[i] - x) > N * px / 2 - 12 || Math.abs(Y[i] - y) > N * px / 2 - 12 || this.deep(i)) continue; const c = (X[i] - x0) / px - .5, r = (y1 - Y[i]) / px - .5, more = W[i] > 4.9 ? 4 : 1.4; for (let v = Math.ceil(r - 6); v <= r + 6; v++) for (let u = Math.ceil(c - 6); u <= c + 6; u++) { const dx = (u - c) * px, dy = (r - v) * px, d = W[i] - Math.hypot(dx, dy), j = (v * N + u) * 4, own = this.cut.has(i) ? Math.min(this.wide(i) + 1.7 - Math.abs(dy * tx[i] - dx * ty[i]), 2.2 - Math.abs(dx * tx[i] + dy * ty[i])) : 0; D[j] = Math.max(D[j], clamp(128 + Math.max(Math.min(.4, d), own) * 8, 0, 255)); D[j + 1] = Math.max(D[j + 1], clamp(128 + (d + more) * 8, 0, 255)); } }
    this.tex.needsUpdate = true; U.uPisteB.value.set(x0, y1, 1 / (N * px), 1 / (N * px));
  }
  // The arches at the start, the finish and the hills, the boards that count down the kilometres, and the two tunnels.
  build() {
    const b = new Builder(), S = [], E = this.end, arch = (i, text, bg, fg = "#fff", h = 4.7) => { const w = this.W[i] + .7, a = Math.atan2(this.ty[i], this.tx[i]), z = this.zc[i], hex = parseInt(bg.slice(1), 16); b.push(this.X[i], this.Y[i], z, a); b.color(hex, M.gloss); for (const s of [-1, 1]) b.box(0, s * (w + .3), -.8, .6, .6, h + 2); b.box(0, 0, h, .6, w * 2 + 1.2, 1.2); b.pop(); for (const q of [0, Math.PI]) S.push([text, this.X[i] + Math.cos(a + q) * .32, this.Y[i] + Math.sin(a + q) * .32, z + h + .12, w * 2, .96, a + q, bg, fg]); };
    arch(E, "MÅL", "#10386b"); arch(4, "START", "#10386b"); { const i = E - 500, a = Math.atan2(this.ty[i], this.tx[i]); arch(i, "1 km", "#c4161c", "#fff", 5.2); b.push(this.X[i], this.Y[i], this.zc[i], a).color(0xc4161c).tri([-.02, -.5, 5.2], [-.02, .5, 5.2], [-.02, 0, 4.1]).pop(); }
    const hill = this.names.find(([, t]) => t === "Landåslien"); if (hill) { arch(hill[0] / DS + 24, "LAKSEBAKKEN", "#e2725b"); arch(hill[0] / DS + 530, "SALMON HILL", "#e2725b"); }
    for (const k of [25, 20, 15, 10, 5, 4, 3, 2]) { const i = E - k * 500; if (i < 100 || this.inside(i)) continue; const a = Math.atan2(this.ty[i], this.tx[i]), o = -this.W[i] - .7, x = this.X[i] - this.ty[i] * o, y = this.Y[i] + this.tx[i] * o; b.push(x, y, this.zc[i], a).color(0x3a3d40).box(0, -.4, -.6, .06, .06, 2.5).box(0, .4, -.6, .06, .06, 2.5).color(0xf4f4f2, M.gloss).box(0, 0, 1.5, .05, 1.1, .8).pop(); S.push([`${k} km`, x - Math.cos(a) * .04, y - Math.sin(a) * .04, this.zc[i] + 1.55, 1.04, .7, a + Math.PI, "#f4f4f2", "#1a1c1e"]); }
    const P = prop(b, [1, 1, 1], 99); this.parts.push(P); for (const [t, x, y, z, w, h, a, bg, fg] of S) this.parts.push(signMesh(scene, sign(t, w, h, { bg, fg, px: 96 }), x, y, z, w, h, a, .25)); this.tubes();
  }
  tubes() {
    const c = new Builder(), f = new Builder(), seen = []; this.mouths = []; for (const [a, b] of this.tunnels) {
      const { X, Y, zc: Z } = this; if (seen.some((m) => Math.hypot(X[m] - X[a], Y[m] - Y[a]) < 30)) continue; seen.push(a); const side = (i, s, h) => [X[i] - this.ty[i] * s, Y[i] + this.tx[i] * s, Z[i] + h], arc = Array.from({ length: 11 }, (_, k) => [-Math.cos(k / 10 * Math.PI) * WT, 2.2 + Math.sin(k / 10 * Math.PI) * 3.7]), ring = (i) => [side(i, -WT, -.02), ...arc.map(([s, h]) => side(i, s, h)), side(i, WT, -.02)];
      for (let i = a; i < b; i++) { const j = i + 1, q = (s0, s1, h, hex, k) => c.color(hex, k).quad(side(i, s1, h), side(j, s1, h), side(j, s0, h), side(i, s0, h)); if (i >= a && i < b) c.color(0x77736b, M.cave).loft([ring(i), ring(j)], { flat: true }); q(-WT, WT, .02, 0x343436, i >= a && i < b ? M.cave : M.road); if (i >= a && i < b) { for (const s of [-3.3, 3.3]) q(s - .07, s + .07, .035, 0xb8b4a8, M.cave); if (i % 4 === 0) c.color(0xffdca0, M.head).tube(side(i, 0, 5.7), side(j, 0, 5.7), .09, .09, 4); } }
      for (const [i, s] of [[a, 1], [b, -1]]) { const w = Math.atan2(this.ty[i] * s, this.tx[i] * s); this.mouths.push(new T.Vector4(X[i], Y[i], Z[i], w)); f.push(X[i], Y[i], Z[i], w).color(0x9a968d, M.stone); const I = (d) => [[d, WT, -1], ...arc.map(([p, q]) => [d, -p, q]), [d, -WT, -1]], O = (d) => [[d, WT + 1.2, -1], ...arc.map(([p, q]) => [d, -p * (WT + 1.2) / WT, 2.2 + (q - 2.2) * 1.32]), [d, -WT - 1.2, -1]]; f.loft([O(-.6), I(-.6)], { flat: true }).loft([I(-.6), I(1)], { flat: true }).loft([O(5), O(-.6)], { flat: true }); f.pop(); }
    }
    if (!seen.length) return; const g = new T.Mesh(c.geo(), propMat([1, 1, 1], 99)); g.layers.set(1); scene.add(g); const m = new T.Mesh(f.geo(), propMat()); scene.add(cast(m, propDepth)); this.parts.push(g, m);
  }
  reset(m) { this.crowd.clear(); this.bunch.reset(this.i * DS); this.update(0, m); }
  update(dt, m) { if (this.wait && (this.wait -= dt) <= 0) { this.wait = 0; this.at = null; } this.paint(); this.bunch.update(dt, m); this.crowd.update(this.i * DS, m); }
  tell(m) { const h = this.hit, s = Math.min(h.r, this.end) * DS; return { km: s / 1000, of: this.end * DS / 1000, street: this.street(h.r), up: Math.round(this.slope(h.r) * 100), place: this.race.bunch ? this.bunch.place(s) : 0, field: this.bunch.n + 1 }; }
  // What the winner of 2017 would have needed; only for someone who rode all of it.
  result() { const R = this.race; return this.from > 8 ? null : { won: R.won, time: R.time || this.end * DS / 1000 / R.pace * 3600 }; }
}

// ---- the other riders ---------------------------------------------------------------------------------------------------
// One jointed cyclist poses for all of them in turn, and each of his parts is one instanced mesh.
class Rig extends Cyclist {
  constructor(n, look) {
    super("road", true); this.sets = []; this.slot = new Map(); this.k = 0; const P = this.part;
    for (const [name, q] of Object.entries(P)) { const two = Array.isArray(q) ? q : [q], im = instanced(two[0].geometry, n * two.length, (i) => [...look(Math.floor(i / two.length), name), 99], { free: true }); im.visible = im.twin.visible = false; two.forEach((m, i) => { scene.remove(m); shadowScene.remove(m.twin); m.geometry.dispose(); this.slot.set(m, [im, two.length, i]); }); this.sets.push(im); }
  }
  put(m, o, x, y, z) { const [im, w, i] = this.slot.get(m), a = im.instanceMatrix.array, k = (this.k * w + i) * 16; a[k] = x.x; a[k + 1] = x.y; a[k + 2] = x.z; a[k + 4] = y.x; a[k + 5] = y.y; a[k + 6] = y.z; a[k + 8] = z.x; a[k + 9] = z.y; a[k + 10] = z.z; a[k + 12] = o.x; a[k + 13] = o.y; a[k + 14] = o.z; a[k + 15] = 1; }
  none(k) { for (const im of this.sets) { const w = im.count / this.n; for (let i = 0; i < w; i++) im.instanceMatrix.array.fill(0, (k * w + i) * 16, (k * w + i + 1) * 16); } }
  show(v) { if (this.sets) for (const m of this.sets) m.visible = m.twin.visible = v; else super.show(v); }
}
// Jerseys in the colours of nations that rode, with bikes and helmets to go with them.
const KITS = [0xc8102e, 0xf36c21, 0x1f6fc0, 0x6fb1e0, 0xe9edf2, 0xc8102e, 0x1c3f94, 0x1c7a45, 0xf2c21a, 0xb5152b, 0xf4f0ee, 0x24365f, 0xc8102e, 0xd9dde3, 0x2f8f8a], FRAME = [0x1b1c1e, 0xd8dadc, 0xb0262a, 0x1f4fa0, 0x1b1c1e, 0xe0b020], LID = [0xf2f2ee, 0x1b1c1e, 0xb0262a, 0xf2f2ee, 0x1f4fa0];
// Places in the bunch: metres behind its front, and which file from the left.
const FILES = [[0, 0], [2.1, -.55], [2.9, .5], [4.8, -1], [5.2, .05], [5.6, 1], [7.7, -.5], [8.3, .55], [10.2, -1], [10.6, 0], [11.1, 1], [13, -.5], [13.6, .6], [15.5, -.95], [16, .2]], SOLO = [190, 640, 1250, -260];
class Bunch {
  constructor(C, n) {
    this.C = C; this.n = n; this.solo = !C.race.bunch; this.rig = new Rig(n, (i, part) => lin(part === "torso" || part === "upper" ? KITS[i % KITS.length] : part === "frame" || part === "steer" ? FRAME[i * 5 % 6] : part === "head" ? LID[i % 5] : 0xffffff)); this.rig.n = n;
    this.R = Array.from({ length: n }, (_, i) => ({ i, ph: hash(i, 3) * 6.28, s: 0, o: 0, v: 0, z: 0, lean: 0, a: 0, pose: { crank: hash(i, 1) * 6, roll: 0, turn: 0, stand: 0, tuck: this.solo ? 1 : .3, crouch: 0, foot: 1 }, f: .9 + .09 * hash(i, 9) })); this.p = {}; this.q = {};
  }
  show(v) { this.rig.show(v); }
  reset(s) { this.S = s + 7; this.V = 0; this.t = 0; for (const r of this.R) { r.s = this.solo ? s + SOLO[r.i] : this.S - FILES[r.i][0]; r.o = this.solo ? 0 : FILES[r.i][1] * 1.1; r.v = 0; r.z = NaN; r.a = null; } }
  place(s) { return 1 + this.R.filter((r) => r.s > s).length; }
  // The bunch rides at its own pace, waits a little for someone who falls behind and works harder to catch someone who gets away.
  update(dt, m) {
    const C = this.C, me = C.hit.r * DS, mo = C.hit.o, go = m.go && !m.done || m.done, E = (C.n - 4) * DS; this.t += dt; m.shelter = 0;
    if (!this.solo) { const g = me - (this.S - 7), k = g > 0 ? 1 + Math.min(.3, g / 160) : Math.max(.3, 1 + (g + 6) / 130), want = go && this.S < C.end * DS + 70 ? C.val(C.pace, this.S / DS) * Math.min(k, 1.3) : 0; this.V += clamp(want - this.V, -3.5 * dt, 1.5 * dt); this.S += this.V * dt; }
    for (const r of this.R) {
      let v, o; if (this.solo) { const far = r.s - me; if (far > 1700 || far < -520) { r.s = me + (far > 0 ? -420 : 1300); r.z = NaN; r.a = null; } const on = r.s > 12 && r.s < E - 10; v = go || r.i !== 0 ? C.val(C.pace, r.s / DS) * r.f : 0; r.v += clamp(v - r.v, -3.5 * dt, 1.5 * dt); if (dt && !r.v) r.v = v; r.s += r.v * dt; o = .5 * Math.sin(this.t * .1 + r.ph); if (!on) { this.rig.none(r.i); continue; } }
      else { const F = FILES[r.i], w = C.val(C.W, r.s / DS), to = this.S - F[0] + 1.3 * Math.sin(this.t * .09 + r.ph) * Math.min(1, this.V / 6), room = Math.min(1.25, (w - .7) / 1.15); o = F[1] * room + .18 * Math.sin(this.t * .23 + r.ph * 2); v = this.V + clamp((to - r.s) * .8, -2, 2) * Math.min(1, this.V / 3); r.v += (v - r.v) * ease(3, dt); r.s = Math.min(E, r.s + r.v * dt); }
      // room for the visitor, and for the view from behind
      const w = C.val(C.W, r.s / DS) - .5, ds = r.s - me, dl = o - mo; if (ds > -7.5 && ds < 2.4 && Math.abs(dl) < 1.05) { let q = dl >= 0 ? 1 : -1; if (Math.abs(mo + q * 1.05) > w) q = -q; o = mo + q * 1.05; } o = clamp(o, -w, w); const was = r.o; r.o += clamp((o - r.o) * 1.8, -1.6, 1.6) * dt * Math.min(1, .15 + r.v / 5); if (ds > .8 && ds < 8 && Math.abs(r.o - mo) < .75) m.shelter = Math.max(m.shelter, .38 * (1 - ds / 11));
      this.draw(r, dt, dt ? (r.o - was) / dt : 0);
    }
    for (const im of this.rig.sets) im.instanceMatrix.needsUpdate = true;
  }
  draw(r, dt, drift) {
    const C = this.C, p = C.spot(r.s / DS, r.o, this.p), R = this.rig, q = r.pose, v = r.v, a = Math.atan2(p.ty, p.tx) + Math.atan2(drift, Math.max(v, 3)) * .8, c = Math.cos(a), s = Math.sin(a), z0 = Number.isNaN(r.z) ? C.val(C.zc, r.s / DS) : r.z, f = C.floor(p.x + c * .5, p.y + s * .5, z0 + .3, r.s / DS + .25), b = C.floor(p.x - c * .5, p.y - s * .5, z0 + .3, r.s / DS - .25), h = (f + b) / 2; r.z = Number.isNaN(r.z) || !dt ? h : r.z + (h - r.z) * ease(22, dt); r.g = r.g === undefined ? f - b : r.g + (f - b - r.g) * ease(8, dt);
    const w = r.a === null || !dt ? 0 : wrap(a - r.a) / dt; r.a = a; r.lean += (clamp(Math.atan(w * v / G), -.6, .6) - r.lean) * ease(6, dt); const X = V3(c, s, clamp(r.g, -.3, .3)).normalize(), Z0 = V3(0, 0, 1).addScaledVector(X, -X.z).normalize(), Y0 = V3().copy(Z0).cross(X), up = r.g > .05 && v > 2 && Math.sin(this.t * .21 + r.ph * 3) > .1 ? 1 : 0, sway = q.stand * .13 * Math.sin(q.crank), tilt = (k) => V3().copy(Z0).multiplyScalar(Math.cos(k)).addScaledVector(Y0, Math.sin(k)), free = r.g < -.045 && v > 13 || C.val(C.lim, r.s / DS) < v * 1.04;
    q.roll = (q.roll + v * dt / R.F.r) % 6.2832; if (v > .5 && !free) q.crank += clamp(v / R.F.r * .3, 5.5, 9.5) * dt; else { const t = Math.round(q.crank / Math.PI) * Math.PI; q.crank += (t - q.crank) * ease(7, dt); } const to = (k, x, e) => { q[k] += (x - q[k]) * ease(e, dt); }; to("foot", v < .5 ? 1 : 0, 6); to("stand", up * .8, 2); to("tuck", this.solo ? 1 - up : r.g < -.03 && v > 12 ? .9 : .3, 2.5);
    R.k = r.i; R.pose = q; const foot = q.foot * .13; R.draw(V3(p.x, p.y, r.z + .015), X, tilt(r.lean + foot + sway), tilt(r.lean * .9 + foot - sway * .3));
  }
}

// ---- the crowd ----------------------------------------------------------------------------------------------------------
// Parts of a person, in the fourth byte of the colour: 0 as painted, 1 jacket, 2 the arm with the flag, 3 the other arm, 4 the cloth, 5 its stick, 6 legs, 7 hair or hat. The cloth carries its place on the flag, 22 by 16, in its colour.
const PVS = /* glsl */`
in vec3 position; in vec3 nrm; in vec4 col; in vec4 who, kit; uniform vec3 uStar; out vec3 vR, vN, vC; out vec2 vF; flat out float vK;
vec3 turnX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 turnY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
vec3 turnZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
void main(){
  float bits = floor(kit.w), id = fract(kit.w), k = floor(col.w + .5), flag = mod(bits, 2.), kid = mod(floor(bits / 2.), 2.), big = mod(floor(bits / 4.), 2.), i2 = fract(id * 57.3), i3 = fract(id * 131.7), t = uTime * (4.6 + 2.6 * i2) + id * 40.; vec3 p = position, n = nrm;
  vec2 to = uStar.xy - who.xy; float d = length(to), joy = 1. - smoothstep(22., 80., d), a = atan(to.y, to.x) - who.w; a = atan(sin(a), cos(a));
  if (k > 1.5 && k < 5.5) {
    bool right = k != 3.; float y = right ? -.2 : .2, rest = i3 < .5 ? .25 : 1.15, clap = joy * step(.45, i2) * (right ? 1. - flag : 1.), up = right && flag > .5 ? 2.35 + .2 * sin(t * .7) : i2 < .45 ? 2.6 + .3 * sin(t * 1.4) : 1.2 + .5 * i3, r = mix(right && flag > .5 ? 1.9 : rest, up, joy), out1 = (right ? -1. : 1.) * (.12 + .25 * step(1.6, r)) + (right ? 1. : -1.) * clap * (.62 + .22 * sin(t * 2.6)); vec3 s = vec3(0., y, 1.42);
    if (k < 3.5) { p = s + turnX(turnY((p - s) * vec3(1., 1., 1. - .32 * clap), -r), out1); n = turnX(turnY(n, -r), out1); }
    else { if (flag < .5) p = vec3(0.); else { vec3 hand = s + turnX(turnY(vec3(0., 0., -.6), -r), out1), q = p * (1. + 1.3 * big); if (k == 4.) { float u = col.r / 220., g = sin(u * 5.5 - t * 2.) * .085 * u * (1. + big); q.y += g; n = normalize(n + vec3(.6 * cos(u * 5.5 - t * 2.) * u, 0., 0.)); q.z -= .05 * u * u; } float z = (i3 - .5) * 2.4 + .25 * sin(t * .5), w = mix(.12, .5, joy) * sin(t * (1. - .45 * big)); p = hand + turnX(turnZ(q, z), w); n = turnX(turnZ(n, z), w); } }
  }
  float s = kid > .5 ? .66 + .12 * i3 : .93 + .13 * i3, h = who.w + clamp(a, -1.1, 1.1) * (.35 + .65 * joy) + (i2 - .5) * .5; p.z += joy * step(.62, i3) * abs(sin(t * .8)) * .13 * step(.01, p.z + n.z + 1.); if (kit.w < 0.) p = vec3(0.);
  vec3 w = who.xyz + turnZ(p * s, h); vR = w - cameraPosition; vN = turnZ(n, h); vec3 c = pow(col.rgb / 255., vec3(2.2));
  if (k == 1. || (k == 2. || k == 3.) && col.b > 200.) c = kit.rgb; else if (k == 6.) c = i2 < .4 ? vec3(.02, .03, .07) : i2 < .75 ? vec3(.016) : vec3(.16, .13, .09); else if (k == 7.) c = i2 < .3 ? vec3(.42, .015, .03) : i2 < .4 ? vec3(.01, .02, .11) : i2 < .5 ? vec3(.55) : mix(vec3(.03, .018, .01), vec3(.28, .18, .08), i3);
  vC = c; vF = col.rg / 10.; vK = k; gl_Position = project(vR); }`, PFS = /* glsl */`
in vec3 vR, vN, vC; in vec2 vF; flat in float vK;
float bar(float x, float a, float b, float f){ return smoothstep(a - f, a + f, x) - smoothstep(b - f, b + f, x); }
void main(){ vec3 w = vR + cameraPosition, V = -normalize(vR), N = normalize(vN), a = vC; clipLow(w.z); if (dot(N, V) < 0.) N = -N; float em = 0.;
  if (vK == 4.) { vec2 f = fwidth(vF) * .6 + .02; float wh = max(bar(vF.x, 6., 10., f.x), bar(vF.y, 6., 10., f.y)), bl = max(bar(vF.x, 7., 9., f.x), bar(vF.y, 7., 9., f.y)); a = mix(mix(vec3(.491, .004, .028), vec3(.8), wh), vec3(0., .014, .105), bl); em = .18; }
  noSnow = 1.; vec3 c = lit(a, N, w, V, .86, 0., 1.) + a * em * uSunC * .3; outC = finish(c, vR); }`;
const JACKET = [0xb5152b, 0x1c2c55, 0x17181b, 0x8a8f94, 0xe2b32a, 0x2f7f86, 0xe8e8e4, 0x2a62b0, 0xc8102e, 0x4a5a3a, 0xd9772b, 0x5b2a55].map(lin);
class Crowd {
  constructor(C, n) {
    this.C = C; this.n = n; this.who = new Float32Array(n * 4); this.kit = new Float32Array(n * 4).fill(-1); this.star = { value: new T.Vector3() }; const b = new Builder(), six = (r, q, z, x = 0) => Array.from({ length: 6 }, (_, k) => [x + Math.cos(k * 1.047) * r, Math.sin(k * 1.047) * q, z]);
    b.color(0x2a3040, 6).tube([0, .1, 0], [0, .09, .9], .06, .09, 5).tube([0, -.1, 0], [0, -.09, .9], .06, .09, 5); b.color(0x26282b).box(.04, .1, 0, .27, .1, .07).box(.04, -.1, 0, .27, .1, .07); b.color(0xffffff, 1).loft([six(.13, .19, .82), six(.14, .19, 1.1), six(.14, .22, 1.4), six(.06, .09, 1.52)], { close: true }); b.color(0xd9a98a).loft([six(.05, .05, 1.48), six(.095, .085, 1.58), six(.105, .09, 1.68), six(.06, .06, 1.79)], { close: true }); b.color(0x3a2a1e, 7).loft([six(.118, .1, 1.66, -.025), six(.115, .1, 1.75, -.012), six(.03, .03, 1.83, -.01)], { close: true });
    for (const [k, y] of [[2, -.2], [3, .2]]) { b.color(0xffffff, k).tube([0, y, 1.44], [0, y, .92], .058, .046, 5); b.color(0xd9a98a, k).tube([0, y, .92], [0, y, .82], .045, .035, 5, true); }
    b.color(0xe8e2d2, 5).tube([0, 0, -.1], [0, 0, .86], .009, .009, 3); const L = .66, H = .48, K = 7, id = []; for (let i = 0; i <= K; i++) for (const v of [0, 1]) { b.color(Math.round(i / K * 220) << 16 | v * 160 << 8, 4); id.push(b.v(-i / K * L, 0, .37 + v * H, 0, 1, 0)); } for (let i = 0; i < K; i++) b.i.push(id[i * 2], id[i * 2 + 2], id[i * 2 + 3], id[i * 2], id[i * 2 + 3], id[i * 2 + 1]);
    const q = b.geo(), g = new T.InstancedBufferGeometry(); for (const k of ["position", "nrm", "col"]) g.setAttribute(k, q.getAttribute(k)); g.setIndex(q.index); g.setAttribute("who", this.a = new T.InstancedBufferAttribute(this.who, 4)); g.setAttribute("kit", this.k = new T.InstancedBufferAttribute(this.kit, 4)); g.instanceCount = n; g.boundingSphere = new T.Sphere(V3(), 1e6); const u = { uStar: this.star }, m = this.m = new T.Mesh(g, mat(PVS, PFS, u, { side: T.DoubleSide })); m.frustumCulled = false; m.matrixAutoUpdate = false; cast(m, depthMat(PVS.replace("vC = c; vF = col.rg / 10.; vK = k;", ""), u)); m.layers.set(1); scene.add(m);
    // steel barriers with a banner, for the last stretch
    const e = new Builder(); e.color(0xa4a9ad, M.gloss); for (const z of [.12, 1.08]) e.tube([-1.12, 0, z], [1.12, 0, z], .02, .02, 5); for (const x of [-1.12, 1.12]) e.tube([x, 0, .12], [x, 0, 1.08], .02, .02, 5).box(x * .8, 0, 0, .05, .5, .04); e.color(0xffffff, M.tint).box(0, 0, .3, 2.14, .025, .66); this.nb = 260; this.bar = instanced(e.geo(), this.nb, (i) => [...lin([0x10386b, 0xf0f0ec, 0xc4161c, 0xf0f0ec][i % 4]), 99], { free: true }); this.clear(); this.show(false);
  }
  show(v) { for (const m of [this.m, this.bar]) m.visible = m.twin.visible = v; }
  clear() { this.kit.fill(-1); this.k.needsUpdate = true; this.free = Array.from({ length: this.n }, (_, i) => i); this.bars = Array.from({ length: this.nb }, (_, i) => this.nb - 1 - i); this.bar.instanceMatrix.array.fill(0); this.bar.instanceMatrix.needsUpdate = true; this.rows = new Map(); this.lo = this.hi = null; }
  // People stand along the next stretch of road, and those far behind go on ahead. The same places are always taken.
  update(s, m) {
    this.star.value.set(m.x, m.y, m.z); const lo = Math.max(2, Math.floor(s - 40)), hi = Math.min((this.C.end + 20) * DS, Math.floor(s + (this.C.hill.small ? 150 : 260))); if (this.lo === null || lo < this.lo - 30 || lo > this.hi) { if (this.lo !== null) this.clear(); this.lo = this.hi = lo; } let first = this.hi === lo; if (!first && lo - this.lo < 6) return;
    for (; this.lo < lo; this.lo++) { const q = this.rows.get(this.lo); if (!q) continue; this.rows.delete(this.lo); for (const i of q.p) { this.kit[i * 4 + 3] = -1; this.free.push(i); } for (const i of q.b) { this.bars.push(i); this.bar.instanceMatrix.array.fill(0, i * 16, i * 16 + 16); } }
    for (let k = 0; this.hi < hi && this.free.length > 14 && (first || k < 40); this.hi++, k++) this.stand(this.hi); this.a.needsUpdate = this.k.needsUpdate = this.bar.instanceMatrix.needsUpdate = true;
  }
  stand(s) {
    const C = this.C, r = s / DS, row = { p: [], b: [] }, W = C.val(C.W, r), z0 = C.val(C.zc, r), fence = C.fenced(r), few = C.hill.small ? .6 : 1; let D = C.packed(r) * few; if (D < .2) D *= .4 + 3.2 * Math.max(0, hash(Math.floor(s / 17), 5) - .55) * 2.2; if (C.inside(Math.min(r + 1, C.n - 1)) || C.inside(Math.max(0, r - 1))) return; this.rows.set(s, row);
    for (const e of [-1, 1]) {
      if (fence && s % 9 % 2.25 < 1) { const q = C.spot(r, e * (W + .3)), z = this.ground(q.x, q.y, z0); if (z !== null && C.clear(q.x, q.y, .1) && this.bars.length) { const i = this.bars.pop(); place(this.bar, i, q.x, q.y, z, Math.atan2(q.ty, q.tx)); row.b.push(i); } }
      const n = Math.floor(D + hash(s, e * 7 + 1)); for (let k = 0; k < n && this.free.length; k++) {
        const h = (j) => hash(s * 1.37 + k * 17.3, e * 3.1 + j), o = e * (W + (fence ? .95 : .5) + (D > 1.2 ? k * .62 : 0) + h(2) * .45), q = C.spot(r + (h(3) - .5) * .5, o); if (!C.clear(q.x, q.y, .35)) continue; const z = this.ground(q.x, q.y, z0, .9 + Math.abs(o) * .16); if (z === null) continue;
        const i = this.free.pop(), id = h(4) * .998 + .001, flag = h(5) < (D > 1 ? .5 : .36), kid = h(6) < .16, big = flag && h(7) < .09; this.who.set([q.x, q.y, z, Math.atan2(-q.tx * e, q.ty * e)], i * 4); this.kit.set([...JACKET[Math.floor(h(8) * JACKET.length)], id + (flag ? 1 : 0) + (kid && !big ? 2 : 0) + (big ? 4 : 0)], i * 4); row.p.push(i);
      }
    }
  }
  // Where someone can stand: on land or a bridge, outside the houses, and level with the road or nearly so.
  ground(x, y, z0, by = .8) { const g = this.C.hill.ground; if (g.step(x, y, z0 + .3) === null) return null; const z = g.over(x, y, z0 + .3) ?? this.C.hill.drawn(x, y); return Math.abs(z - z0) > by ? null : z; }
}
