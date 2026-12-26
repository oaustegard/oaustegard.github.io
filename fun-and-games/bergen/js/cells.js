// The region around the two detailed squares: 2 km cells that load near the camera, coarse hills and plain houses beyond them, and traffic on the main roads.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { scene, shadowScene, cast, plainDepth, groundDepth, texture, groundMat, WVS, WFS, RVS, RFS } from "./world.js";
import { kit, TFS, structures, moored, instanced, place, bound, fine, prop, carGeo, CARS, rng, dodge } from "./props.js";
import { Builder, M } from "./build.js";
import { busGeo } from "./movers.js";
import { free, bitmap, inside, join16, join32, planks, CARRIES } from "./data.js";
const C = 2000, SC = 1 / 32, Z0 = 480, SEA = (-3 - Z0) * 32, G = 801, attr = (a, n, norm = false) => new T.BufferAttribute(a, n, norm), gap = (x0, y0, x, y) => Math.hypot(Math.max(x0 - x, 0, x - x0 - C), Math.max(y0 - y, 0, y - y0 - C));

// ---- workers --------------------------------------------------------------------------------------------------------
export class Crew {
  constructor(n) { this.jobs = new Map(); this.id = 0; this.w = Array.from({ length: n }, () => { const w = new Worker(new URL("./cellwork.js", import.meta.url), { type: "module" }); w.load = 0; w.onmessage = ({ data }) => { const j = this.jobs.get(data.id); this.jobs.delete(data.id); w.load--; data.error ? j.no(new Error(data.error)) : j.yes(data.out); }; w.onerror = (e) => { for (const [k, j] of this.jobs) if (j.w === w) { this.jobs.delete(k); j.no(new Error(e.message || "worker failed")); } w.load = 0; }; return w; }); }
  ask(kind, data) { const w = this.w.reduce((a, b) => b.load < a.load ? b : a), id = ++this.id; w.load++; return new Promise((yes, no) => { this.jobs.set(id, { yes, no, w }); w.postMessage({ id, kind, ...data, url: new URL(data.url, document.baseURI).href }); }); }
}

// ---- what a cell answers to the camera and the walker ---------------------------------------------------------------
class CellGround {
  constructor(D) {
    const [i, j] = D.meta.cell; this.x = i * C + C / 2; this.y = j * C + C / 2; this.hg = D.g.hg; this.land = D.g.land; this.solid = D.h?.solid; this.tall = D.h?.tall; this.deck = new Map(); this.foot = new Set(); this.slots = D.g.slots; this.lakes = D.meta.lakes.map((l) => ({ ...l, b: [Math.min(...l.r.map((p) => p[0])), Math.min(...l.r.map((p) => p[1])), Math.max(...l.r.map((p) => p[0])), Math.max(...l.r.map((p) => p[1]))] }));
    for (const p of D.meta.piers) { let b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of p.r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; for (let x = Math.floor(b[0]) + .5; x <= b[2] + 1; x++) for (let y = Math.floor(b[1]) + .5; y <= b[3] + 1; y++) if (inside(p.r, x, y)) this.set(x, y, p.z, true); }
    for (const g of D.meta.bridges) for (let k = 1; k < g.p.length; k++) { const [x0, y0, z0] = g.p[k - 1], [x1, y1, z1] = g.p[k], L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.ceil(L / .7), nx = -(y1 - y0) / L, ny = (x1 - x0) / L, foot = !CARRIES.test(g.k); for (let s = 0; s <= n; s++) for (let w = -g.w / 2; w <= g.w / 2; w += .7) { const t = s / n; this.set(x0 + (x1 - x0) * t + nx * w, y0 + (y1 - y0) * t + ny * w, z0 + (z1 - z0) * t, foot); } }
  }
  key(x, y) { return Math.floor(y - this.y + 1000) * C + Math.floor(x - this.x + 1000); }
  set(x, y, z, foot) { const k = this.key(x, y); if (!foot) this.foot.delete(k); else if (this.deck.has(k)) { if (!this.foot.has(k)) return; } else this.foot.add(k); this.deck.set(k, z); }
  footway(x, y) { return this.foot.has(this.key(x, y)); }
  bit(a, x, y, s) { if (!a) return 0; const n = C / s, c = Math.floor((x - this.x + 1000) / s), r = Math.floor((y - this.y + 1000) / s); if (c < 0 || r < 0 || c >= n || r >= n) return 0; const k = r * n + c; return a[k >> 3] >> (7 - (k & 7)) & 1; }
  lake(x, y) { for (const l of this.lakes) if (x > l.b[0] && x < l.b[2] && y > l.b[1] && y < l.b[3] && inside(l.r, x, y) && !l.h.some((h) => inside(h, x, y))) return l; return null; }
  // Around the mouth of an underpass the ground comes from a grid of half a metre, 28 m across.
  bed(x, y) { for (const s of this.slots) { const u = (x - this.x - s.x) * 2 + 27.5, v = (y - this.y - s.y) * 2 + 27.5; if (u < 0 || v < 0 || u >= 55 || v >= 55) continue; const c = u | 0, r = v | 0, f = u - c, g = v - r, i = r * 56 + c, a = s.g, z = (a[i] * (1 - f) + a[i + 1] * f) * (1 - g) + (a[i + 56] * (1 - f) + a[i + 57] * f) * g; if (z === z) return z / 32 + Z0; } return this.coarse(x, y); }
  coarse(x, y) { const u = Math.max(0, Math.min(799.999, (x - this.x + 1000) / 2.5)), v = Math.max(0, Math.min(799.999, (y - this.y + 1000) / 2.5)), c = u | 0, r = v | 0, f = u - c, g = v - r, i = r * G + c, a = this.hg; let s = 0, w = 0; for (const [z, k] of [[a[i], (1 - f) * (1 - g)], [a[i + 1], f * (1 - g)], [a[i + G], (1 - f) * g], [a[i + G + 1], f * g]]) if (z > SEA) { s += z * (k + 1e-6); w += k + 1e-6; } return w ? s / w / 32 + Z0 : -3; }
  at(x, y) { if (!this.isLand(x, y)) return Math.min(0, this.bed(x, y)); const l = this.lake(x, y), z = this.bed(x, y); return l ? Math.max(z, l.z) : z; }
  isLand(x, y) { return !!this.bit(this.land, x, y, 2); }
  roof(x, y) { let z = Math.max(0, this.at(x, y)) + 16; if (this.tall) { const c = Math.floor((x - this.x + 1000) / 8), r = Math.floor((y - this.y + 1000) / 8); for (let i = Math.max(0, r - 1); i <= Math.min(249, r + 1); i++) for (let j = Math.max(0, c - 1); j <= Math.min(249, c + 1); j++) z = Math.max(z, this.tall[i * 250 + j] / 32 + Z0); } return z; }
  top(x, y, z) { const d = this.deck.get(this.key(x, y)); return d !== undefined && d < z + 2 ? d : this.at(x, y); }
  over(x, y, z) { return this.deck.size ? planks((u, v) => Math.abs(u - this.x) < 1000 && Math.abs(v - this.y) < 1000 ? this.deck.get(this.key(u, v)) : undefined, x, y, z) : null; }
  step(x, y, z) { const d = this.deck.get(this.key(x, y)); if (d !== undefined && Math.abs(d - z) < 1.6) return d; if (!this.isLand(x, y) || this.bit(this.solid, x, y, 1) || this.lake(x, y)) return null; return Math.max(.7, this.bed(x, y)); }
}

// ---- trees ----------------------------------------------------------------------------------------------------------
// Far from the camera a tree is a little dome or cone, and ever fewer and wider ones stand for all of them. Those inside uNear are drawn by Grove instead.
const PVS = /* glsl */`
in vec3 position; in vec4 tA, tB; uniform vec3 uEye, uNear; uniform float uThin; out vec3 vR; out vec3 vN; out vec4 vT; out vec2 vU;
void main(){ vec3 o = (modelMatrix * vec4(tA.xyz, 1.)).xyz; float k = floor(tB.y * 255. + .5), s = tB.z, h = tA.w / 32., r = tB.x * 12.75, f = min(1., pow(uThin / max(distance(o, uEye), 1.), 1.4));
  if (tB.w > f || distance(o.xy, uNear.xy) < uNear.z || piste(o.xy).x > -.4 * r) { gl_Position = vec4(0., 0., -2., 1.); vR = vN = vec3(0.); vT = vec4(0.); vU = vec2(0.); return; }
  r *= pow(f, -.42); h *= pow(f, -.1); float l = position.z, a = position.x * 1.0472 + s * 6.283 + l * .52, j = .84 + .32 * hash(vec2(position.x + l * 7., s * 91.)); vec2 q = k > 1.5 ? (l < .5 ? vec2(.6, .5) : l < 1.5 ? vec2(.95, .72) : vec2(0., .97)) : k > .5 ? (l < .5 ? vec2(1., .07) : l < 1.5 ? vec2(.52, .5) : vec2(0., 1.)) : (l < .5 ? vec2(.72, .16) : l < 1.5 ? vec2(.98, .6) : vec2(0., 1.));
  vec2 e = vec2(cos(a), sin(a)); vec3 p = vec3(e * q.x * j * r, q.y * h); vN = l < .5 ? vec3(e, -.1) : l < 1.5 ? vec3(e * .8, .55) : vec3(0., 0., 1.); vR = p + o - cameraPosition; vU = vec2(-.7, 0.); vT = vec4(q.y, k + (h < 8.5 && o.z < 60. ? .2 : 0.), s, 0.); gl_Position = project(vR); }`;
const puff = (() => { const p = [], ix = []; for (const l of [0, 1]) for (let i = 0; i < 6; i++) p.push(i, 0, l); p.push(0, 0, 2); for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; ix.push(i, j, 6 + i, j, 6 + j, 6 + i, 6 + i, 6 + j, 12); } return { p: attr(new Float32Array(p), 3), ix: attr(new Uint16Array(ix), 1) }; })();
const tu = { uEye: { value: new T.Vector3() }, uNear: { value: new T.Vector3(0, 0, 0) }, uThin: { value: 900 } }; let pm = null, pd = null;
// Trees near the camera, copied out of the cells into a few buffers whenever the camera has moved.
class Grove {
  constructor(small) {
    const K = this.kit = kit(); this.R = small ? 170 : 300; this.at = [1e9, 1e9]; this.sets = []; this.bare = false; for (const [k, names] of [["leafy", "blob1"], ["fir", "cone1"], ["pine", "pine1"]].entries()) names.forEach((name, lod) => { const n = lod ? small ? 1500 : 4200 : 90, g = new T.InstancedBufferGeometry(), a = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), b = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3); a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage); for (const q of ["position", "nrm", "uv"]) g.setAttribute(q, K.base[name][q]); g.setIndex(K.base[name].index); g.setAttribute("tA", a); g.setAttribute("tB", b); g.instanceCount = 0; const m = new T.Mesh(g, k ? k > 1 ? K.mn : K.m : K.m); m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m); cast(m, k > 1 ? K.dn : K.dm); this.sets.push({ k, lod, n, g, a, b, m, name, i: 0 }); });
  }
  season(s) { const w = s === "winter"; if (w === this.bare) return; this.bare = w; for (const q of this.sets) if (q.k === 0) { const o = this.kit.base[w ? q.lod ? "bare1" : "bare0" : q.name]; for (const k of ["position", "nrm", "uv"]) q.g.setAttribute(k, o[k]); q.g.setIndex(o.index); } }
  fill(cells, x, y, force, k = 1) {
    if (!force && Math.hypot(x - this.at[0], y - this.at[1]) < 7) return; this.at = [x, y]; const R = this.R, near = 32 * k, S = this.sets; for (const q of S) q.i = 0; let far = R;
    for (const c of cells) { if (!c.shown || gap(c.x0, c.y0, x, y) > R) continue; const { A, K, at } = c.D.t, u = (x - c.x0 - 1000) * 32, v = (y - c.y0 - 1000) * 32;
      for (let b = 0; b < 16; b++) { const bx = (b % 4) * 16000 - 32000, by = (b >> 2) * 16000 - 32000; if (Math.max(bx - u, 0, u - bx - 16000) > R * 32 || Math.max(by - v, 0, v - by - 16000) > R * 32) continue;
        for (let i = at[b]; i < at[b + 1]; i++) { const o = i * 4, dx = (A[o] - u) / 32, dy = (A[o + 1] - v) / 32, d = Math.hypot(dx, dy); if (d >= far) continue; let q = S[K[o + 1] * 2 + (d < near ? 0 : 1)]; if (q.i >= q.n && !q.lod) q = S[K[o + 1] * 2 + 1]; if (q.i >= q.n) { far = Math.min(far, d); continue; } q.a.array.set([c.x0 + 1000 + A[o] / 32, c.y0 + 1000 + A[o + 1] / 32, A[o + 2] / 32 + Z0, A[o + 3] / 32], q.i * 4); q.b.array.set([K[o] / 20, K[o + 1], K[o + 2] / 255], q.i * 3); q.i++; } } }
    for (const q of S) { q.g.instanceCount = q.i; q.m.visible = q.m.twin.visible = q.i > 0; for (const [t, w] of [[q.a, 4], [q.b, 3]]) { t.clearUpdateRanges(); t.addUpdateRange(0, q.i * w); t.needsUpdate = true; } } tu.uNear.value.set(x, y, far);
  }
}

// The suspension bridge at Alversund, which the map gives as a plain deck: two towers 149 m apart, read off the 25 cm survey, with their cables.
const HANG = { box: [-4060, 19800, -3790, 19880], a: [-3824, 19845.6, 28.5], b: [-4025, 19831.2, 28.1], s: [25, 174], top: 42.5, sag: 31.2, half: 4 };
function hang(bridges) {
  const { box: q, a, b, s, top, sag, half } = HANG, L = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], over = bridges.filter((g) => g.p.every(([x, y]) => x > q[0] && x < q[2] && y > q[1] && y < q[3])); if (!over.length) return bridges;
  const wide = over.reduce((m, g) => g.w > m.w ? g : m); wide.hang = true; const at = (t, o, z) => [a[0] + d[0] * t - d[1] * o, a[1] + d[1] * t + d[0] * o, z], B = new Builder(), mid = (s[0] + s[1]) / 2, r = (s[1] - s[0]) / 2, h = (t) => t < s[0] ? a[2] + (top - a[2]) * t / s[0] : t > s[1] ? b[2] + (top - b[2]) * (L - t) / (L - s[1]) : sag + (top - sag) * ((t - mid) / r) ** 2;
  for (const t of s) { B.color(0xb4b0a6); for (const o of [-half, half]) B.tube(at(t, o, 2), at(t, o, top), .75, .5, 4); for (const z of [top - .5, a[2] - 1.6]) B.tube(at(t, -half, z), at(t, half, z), .5, .5, 4); }
  B.color(0x5a6066, M.gloss); for (const o of [-half, half]) { for (let t = 0; t < L; t += 6) B.tube(at(t, o, h(t)), at(Math.min(L, t + 6), o, h(Math.min(L, t + 6))), .13, .13, 5); for (let t = s[0] + 5; t < s[1] - 2; t += 5) B.tube(at(t, o, 28.6), at(t, o, h(t)), .035, .035, 3); }
  prop(B); return bridges.filter((g) => g === wide || !over.includes(g));
}

// Vertex data that nothing reads again is dropped from memory as soon as the graphics card has it.
const NONE = new Uint8Array(0), once = (a, n, norm) => attr(a, n, norm).onUpload(function () { free(this.array); this.array = NONE; });
const FULL = 350;     // on a phone, squares farther off than this get a smaller picture of their ground
// ---- a cell in the scene --------------------------------------------------------------------------------------------
const pole = () => { const b = new Builder(); b.color(0x6d7478, M.gloss).tube([0, 0, 0], [0, 0, 7.2], .075, .05, 5).tube([0, 0, 7.2], [1.5, 0, 7.5], .04, .035, 4); b.color(0x3a3f42, M.gloss).box(1.65, 0, 7.46, .62, .2, .08); b.color(0xffd9a0, M.glow).box(1.65, 0, 7.41, .5, .16, .05); return b.geo(); }; let lampGeo = null, none = null;
const mesh = (g, m, x, y, z = Z0, s = SC) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.scale.setScalar(s); o.updateMatrixWorld(true); o.matrixAutoUpdate = false; return o; };
class Cell {
  constructor(id) { const [i, j] = id.split("_").map(Number); Object.assign(this, { id, i, j, x0: i * C, y0: j * C, D: null, shown: false, used: 0, boats: null, late: null }); this.g = new T.Group(); this.s = new T.Group(); this.g.matrixAutoUpdate = this.s.matrixAutoUpdate = false; this.g.visible = this.s.visible = false; }
  // Collect what a builder adds to the scenes, so that it can be shown and dropped with the cell.
  take(f) { const a = scene.children.length, b = shadowScene.children.length, r = f(); for (const [from, n, to] of [[scene, a, this.g], [shadowScene, b, this.s]]) for (const m of from.children.slice(n)) to.add(m); return r; }
  build(D, sat, box) {
    this.D = D; this.ground = new CellGround(D); const x = this.x0 + 1000, y = this.y0 + 1000, g = D.g; this.tex = [];
    const T1 = (t) => { this.tex.push(t); return t; }, data = (a, n, f) => { const t = T1(new T.DataTexture(a, n, n, f, T.UnsignedByteType)); t.minFilter = t.magFilter = T.LinearFilter; t.flipY = false; t.needsUpdate = true; t.onUpdate = () => { t.image = { width: n, height: n }; }; return t; };
    const own = this.own = { uCore: { value: new T.Vector3(this.x0, this.y0 + C, C) }, uGB: { value: data(D.t.cover, 320, T.RGBAFormat) }, uLamp: { value: D.lampMap ? data(D.lampMap, 800, T.RedFormat) : none ||= Object.assign(new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat), { needsUpdate: true }) } };
    this.take(() => {
      const q = new T.BufferGeometry(); q.setAttribute("position", attr(g.p, 4)); q.setAttribute("nrm", once(g.nr, 4, true)); q.setIndex(attr(g.ix, 1)); q.computeBoundingSphere(); scene.add(cast(mesh(q, this.mat = groundMat({ ga: this.ga = T1(texture(D.ga)), mid: T1(texture(D.mid)), far: sat }, 1, [this.x0 - 20, this.y0 - 20, this.x0 + C + 20, this.y0 + C + 20], own), x, y), groundDepth));
      if (D.h) { const h = D.h, t = T1(new T.DataTexture(h.bt, 2048, h.rows, T.RGBAFormat, T.FloatType)); t.needsUpdate = true; const u = { ...own, uB: { value: t } }, r = new T.BufferGeometry(), w = new T.BufferGeometry(); r.setAttribute("position", once(h.rp, 4)); r.setAttribute("nrm", once(h.rn, 4, true)); r.setIndex(once(h.ri, 1)); w.setAttribute("position", once(h.wp, 4)); w.setAttribute("fac", once(h.wf, 4)); w.setAttribute("nrm", once(h.wn, 4, true)); w.setIndex(once(h.wi, 1)); for (const [k, m] of [[r, mat(RVS, RFS, u, { side: T.DoubleSide })], [w, mat(WVS.replaceAll("/ 80.", "/ 32."), WFS, u, { side: T.DoubleSide })]]) { k.computeBoundingSphere(); scene.add(cast(mesh(k, m, x, y), plainDepth)); } }
      const K = kit(); pm ||= mat(PVS, TFS, { ...tu, ...K.leaf }, { side: T.DoubleSide, alphaToCoverage: true }); pd ||= depthMat(PVS, tu); const A = D.t.A, B = D.t.K; this.trees = [];
      for (let b = 0; b < 16; b++) { const a = D.t.at[b], n = D.t.at[b + 1] - a; if (!n) continue; const f = new T.InstancedBufferGeometry(); f.setAttribute("position", puff.p); f.setIndex(puff.ix); f.setAttribute("tA", new T.InstancedBufferAttribute(A.subarray(a * 4, (a + n) * 4), 4)); f.setAttribute("tB", new T.InstancedBufferAttribute(B.subarray(a * 4, (a + n) * 4), 4, true)); f.instanceCount = n; let lo = 1e9, hi = -1e9; for (let i = a; i < a + n; i++) { lo = Math.min(lo, A[i * 4 + 2]); hi = Math.max(hi, A[i * 4 + 2] + A[i * 4 + 3]); } const cx = (b % 4) * 16000 - 24000, cy = (b >> 2) * 16000 - 24000; f.boundingSphere = new T.Sphere(new T.Vector3(cx, cy, (lo + hi) / 2), Math.hypot(8300, 8300, (hi - lo) / 2)); const m = mesh(f, pm, x, y); scene.add(cast(m, pd)); this.trees.push({ f, m, n, x: x + cx / 32, y: y + cy / 32, z: (lo + hi) / 64 + Z0 }); }
    });
    this.pic = D.pic; this.px = this.ga.image.width; g.nr = D.ga = D.mid = D.lampMap = D.t.cover = null; if (D.h) D.h = { n: D.h.n };
    this.late = () => { this.take(() => { const m = D.meta; m.bridges = hang(m.bridges); if (m.piers.length || m.bridges.length || m.lakes.length) structures({ piers: m.piers, bridges: m.bridges, lakes: m.lakes, cable: {} }); if (m.boats.length) this.boats = moored({ boats: m.boats, facades: [] }, this.ground); if (D.lamps) { const L = D.lamps, n = L.length / 3, q = instanced(lampGeo ||= pole(), n, () => [1, 1, 1, 0]); for (let i = 0; i < n; i++) { const u = x + L[i * 3], v = y + L[i * 3 + 1]; place(q, i, u, v, this.ground.bed(u, v), L[i * 3 + 2]); } bound(q, 420); } }); this.late = null; };
  }
  // The picture of the ground in another size: a square some way off does with a quarter of the pixels.
  async sharpen(px) { if (this.busy || this.px === px) return; this.busy = true; try { const b = await bitmap(this.pic, null, px); if (this.gone) { b.close(); return; } this.ga.dispose(); this.ga.image = b; this.ga.needsUpdate = true; this.px = px; } catch { this.px = px; } finally { this.busy = false; } }
  show(v) { if (this.shown !== v) { this.shown = v; this.g.visible = this.s.visible = v; } }
  thin(eye, k) { for (const q of this.trees) { const d = Math.max(1, Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z) - 420); q.f.instanceCount = Math.ceil(q.n * Math.min(1, (900 * k / d) ** 1.4)); } }
  drop() {
    this.gone = true;
    this.show(false); scene.remove(this.g); shadowScene.remove(this.s); const mine = new Set(); this.g.traverse((o) => { if (!o.geometry) return; const g = o.geometry; mine.add(o); if (g.attributes.position === puff.p) { g.deleteAttribute("position"); g.index = null; } g.dispose(); if (o.material !== pm && o.material.uniforms?.uCore === this.own.uCore) o.material.dispose(); if (o.isInstancedMesh) { o.dispose(); o.twin?.dispose(); } }); for (let i = fine.length - 1; i >= 0; i--) if (mine.has(fine[i][0])) fine.splice(i, 1); for (const t of this.tex) { t.image?.close?.(); t.dispose(); } const { g, t } = this.D || {}; if (g) free(g.hg, g.land, this.ground.solid, this.ground.tall, t.A, t.K); this.D = this.ground = this.boats = this.late = null;
  }
}

// ---- houses from afar -----------------------------------------------------------------------------------------------
const HVS = /* glsl */`
in vec4 position; in vec4 hP; in vec4 hS; in vec4 hW, hR; uniform vec3 uEye; out vec3 vR, vN; flat out vec3 vC; out vec4 vL;
void main(){ vec3 o = vec3(hP.xy * .5, hP.z * .25) + modelMatrix[3].xyz; vec4 s = hS * 255.; float d = distance(o, uEye), a = s.z / 255. * PI, c = cos(a), q = sin(a); vec2 l = s.xy * .25; float e = s.w * .25, rf = hP.w * .125;
  if (l.x * l.y * 4. < d * .011 - 26.) { gl_Position = vec4(0., 0., -2., 1.); vR = vN = vC = vec3(0.); vL = vec4(0.); return; }
  float grow = 1. + smoothstep(2500., 9000., d) * .35; vec3 p = vec3(position.xy * l * grow, position.z > 1.5 ? e + rf : position.z > .5 ? e : -2.5); bool top = position.w > .5; vec3 n = top ? normalize(vec3(0., sign(position.w - 1.5) * rf, l.y + .01)) : position.w < -1.5 ? vec3(sign(position.x), 0., 0.) : vec3(0., sign(position.y), 0.); mat2 m = mat2(c, q, -q, c);
  vN = vec3(m * n.xy, n.z); vR = vec3(m * p.xy, p.z) + o - cameraPosition; vC = pow(top ? hR.rgb : hW.rgb, vec3(2.)); vL = vec4(position.w < -1.5 ? p.y : p.x, p.z, hP.x * .37 + hP.y * .73, top ? 0. : 1.); gl_Position = project(vR); }`;
const HFS = /* glsl */`
in vec3 vR, vN; flat in vec3 vC; in vec4 vL;
void main(){ vec3 w = vR + cameraPosition; clipLow(w.z); vec3 N = normalize(vN), a = vC; float g = 0.; if (vL.w > .5) { vec2 q = vL.xy / vec2(2.6, 2.8), f = abs(fract(q) - .5), px = fwidth(q); float in1 = clamp((.24 - f.x) / px.x + .5, 0., 1.) * clamp((.24 - f.y) / px.y + .5, 0., 1.), avg = .23, k = smoothstep(.35, .9, max(px.x, px.y)); g = mix(in1, avg, k) * step(0., vL.y); float on = mix(step(hash(floor(q) + vL.z), .5), .5, k); a *= 1. - .75 * g; g *= on; }
  outC = finish(lit(a, N, w, -normalize(vR), .9, 0., 9.) + vec3(1., .68, .34) * g * uNight * .6, vR); }`;
// A box with a ridge: corners in units of half the length and width; z 0 foot, 1 eaves, 2 ridge; w tells walls from the two halves of the roof.
const shed = (() => { const p = [], ix = [], q = (...v) => { const s = p.length / 4; for (const k of v) p.push(...k); for (let i = 2; i < v.length; i++) ix.push(s, s + i - 1, s + i); }; for (const y of [-1, 1]) q([-1, y, 0, -1], [1, y, 0, -1], [1, y, 1, -1], [-1, y, 1, -1]); for (const x of [-1, 1]) q([x, -1, 0, -2], [x, 1, 0, -2], [x, 1, 1, -2], [x, 0, 2, -2], [x, -1, 1, -2]); q([-1, -1, 1, 1], [1, -1, 1, 1], [1, 0, 2, 1], [-1, 0, 2, 1]); q([-1, 1, 1, 2], [1, 1, 1, 2], [1, 0, 2, 2], [-1, 0, 2, 2]); return { p: attr(new Float32Array(p), 4), ix: attr(new Uint16Array(ix), 1) }; })();
function homes(D) {
  const P = join16(D.p), n = P.length / 3, k = D.k, m = mat(HVS, HFS, tu, { side: T.DoubleSide }), out = new Map(); let o = 0;
  for (let c = 0; c < k.length; c += 3) { const [i, j, q] = k.subarray(c, c + 3), A = new Int16Array(q * 4), S = new Uint8Array(q * 4), W = new Uint8Array(q * 4), R = new Uint8Array(q * 4); let x = 0, y = 0, z = 0, lo = 1e9, hi = -1e9; for (let a = 0; a < q; a++, o++) { A[a * 4] = x += P[o]; A[a * 4 + 1] = y += P[o + n]; A[a * 4 + 2] = z += P[o + 2 * n]; A[a * 4 + 3] = D.s[o + 4 * n]; lo = Math.min(lo, z / 4); hi = Math.max(hi, z / 4 + 30); for (let b = 0; b < 4; b++) S[a * 4 + b] = D.s[o + b * n]; for (let b = 0; b < 3; b++) { W[a * 4 + b] = D.c[o + b * n]; R[a * 4 + b] = D.c[o + (b + 3) * n]; } }
    const g = new T.InstancedBufferGeometry(); g.setAttribute("position", shed.p); g.setIndex(shed.ix); g.setAttribute("hP", new T.InstancedBufferAttribute(A, 4)); g.setAttribute("hS", new T.InstancedBufferAttribute(S, 4, true)); g.setAttribute("hW", new T.InstancedBufferAttribute(W, 4, true)); g.setAttribute("hR", new T.InstancedBufferAttribute(R, 4, true)); g.instanceCount = q; g.boundingSphere = new T.Sphere(new T.Vector3(1000, 1000, (lo + hi) / 2), Math.hypot(1040, 1040, (hi - lo) / 2)); const h = mesh(g, m, i * C, j * C, 0, 1); scene.add(h); out.set(i + "_" + j, h); }
  return out;
}

// ---- moving cars on the main roads ----------------------------------------------------------------------------------
class Traffic {
  constructor(D, small) {
    const P = join32(D.p), n = P.length / 3; this.r = []; let o = 0; for (let k = 0; k < D.n.length; k++) { const m = D.n[k], mid = D.o?.subarray(o, o + m), p = new Float32Array(m * 3), s = new Float32Array(m), b = [1e9, 1e9, -1e9, -1e9]; let x = 0, y = 0, z = 0; for (let i = 0; i < m; i++, o++) { p[i * 3] = (x += P[o]) / 4; p[i * 3 + 1] = (y += P[o + n]) / 4; p[i * 3 + 2] = (z += P[o + 2 * n]) / 32; b[0] = Math.min(b[0], x / 4); b[1] = Math.min(b[1], y / 4); b[2] = Math.max(b[2], x / 4); b[3] = Math.max(b[3], y / 4); if (i) s[i] = s[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]); } if (s[m - 1] > 150) this.r.push({ p, s, mid, b, L: s[m - 1], south: b[0] > -1660 && b[1] > 13690 && b[2] < -1370 && b[3] < 13900, fast: D.k[k] & 1, one: D.k[k] >> 1, w: D.w[k] / 10, k }); }
    this.reach = small ? 600 : 1000; this.N = small ? 90 : 220; const rr = rng(5); this.cars = instanced(carGeo(), this.N, () => [...CARS[Math.floor(rr() * 10)], rr()]); this.bus = instanced(busGeo(12.2).geo(), 16, (i) => [1, 1, 1, i / 16]); this.near = []; this.last = -9;
  }
  // `side` is metres to the right of the line. Where a line passes from a carriageway to one lane of a two-way road, the two lanes of the carriageway close up (mid, 255 to 0).
  pose(r, s, back, side) { let lo = 0, hi = r.s.length - 1; const e = back ? r.L - s : s; while (hi - lo > 1) { const m = (lo + hi) >> 1; r.s[m] <= e ? lo = m : hi = m; } const p = r.p, a = lo * 3, b = hi * 3, f = (e - r.s[lo]) / (r.s[hi] - r.s[lo] || 1); if (r.one && r.mid) side *= (r.mid[lo] + (r.mid[hi] - r.mid[lo]) * f) / 255; const d = back ? -1 : 1, dx = (p[b] - p[a]) * d, dy = (p[b + 1] - p[a + 1]) * d, dz = (p[b + 2] - p[a + 2]) * d, l = Math.hypot(dx, dy) || 1; return [p[a] + (p[b] - p[a]) * f + dy / l * side, p[a + 1] + (p[b + 1] - p[a + 1]) * f - dx / l * side, p[a + 2] + (p[b + 2] - p[a + 2]) * f + .04, Math.atan2(dy, dx), Math.atan2(dz, l)]; }
  update(t, eye) { dodge.on = dodge.want; this.drive(t, eye); dodge.on = false; }
  drive(t, eye) {
    if (eye.z > 900 || this.off) { this.cars.visible = this.bus.visible = false; return; } this.cars.visible = this.bus.visible = true; const R = this.reach;
    if (Math.hypot(eye.x - (this.x ?? 1e9), eye.y - (this.y ?? 1e9)) > 60) { this.x = eye.x; this.y = eye.y; this.near = []; for (const r of this.r) { if (Math.max(r.b[0] - eye.x, eye.x - r.b[2], r.b[1] - eye.y, eye.y - r.b[3]) > R) continue; let a = null, z = 0; for (let i = 0; i < r.s.length; i++) if (Math.hypot(r.p[i * 3] - eye.x, r.p[i * 3 + 1] - eye.y) < R + 130) { a ??= r.s[Math.max(0, i - 1)]; z = r.s[Math.min(r.s.length - 1, i + 1)]; } if (a !== null) this.near.push([r, a, z]); } this.near.sort((a, b) => b[0].fast - a[0].fast); }
    let i = 0, j = 0; for (const [r, a, z] of this.near) for (const back of r.south && this.whole ? [] : r.one ? [0] : [0, 1]) {     // Flatøy's own cars drive up to the bridge from the south
      const v = r.fast ? r.one ? 22 : 18 : 11, G = r.fast ? 95 : 170, n = Math.max(1, Math.floor(r.L / G)), W = r.L / n, lo = back ? r.L - z : a, hi = back ? r.L - a : z, off = (r.k * 37.7 + back * 61 + t * v) % r.L; for (let q = Math.ceil((lo - off) / W); q * W + off < hi; q++) { const id = ((q % n) + n) % n, turn = Math.floor((q * W + off) / r.L), s = q * W + off - turn * r.L, jit = ((id * .618 + r.k * .37) % 1 - .5) * W * .7, u = Math.max(0, Math.min(r.L, s + jit)), big = r.fast && id % 9 === 4, end = Math.min(1, u / 8, (r.L - u) / 8); if (end <= 0) continue; const [x, y, h, ang, pit] = this.pose(r, u, back, r.one ? (id % 3 ? 1 : -1) * Math.min(1.75, r.w / 4) : Math.max(1.3, r.w / 4)); if (Math.hypot(x - eye.x, y - eye.y) > R) continue; if (big) { if (j < 16) place(this.bus, j++, x, y, h, ang, end, pit); } else if (i < this.N) place(this.cars, i++, x, y, h, ang, end, pit); } }
    for (const [m, n] of [[this.cars, i], [this.bus, j]]) { m.count = m.twin.count = n; m.instanceMatrix.needsUpdate = true; }
  }
}

// ---- everything together --------------------------------------------------------------------------------------------
export class Region {
  constructor({ index, crew, sat, small, core, inner, gone, log, base = "data/region/" }) {
    Object.assign(this, { crew, sat, small, log, base, gone, places: index.places, index: index.cells, all: new Map(), ready: [], busy: 0, wide: new Map(), patch: new Set(), homes: null, traffic: null, era: null, R: small ? 1500 : 3000, eye: tu.uEye.value, north: false }); this.grove = new Grove(small); tu.uThin.value = small ? 520 : 900; this.hole = new T.Vector4(...core); this.failed = new Map();
    const over = (b) => Object.keys(this.index).filter((k) => { const [i, j] = k.split("_").map(Number); return b.some((q) => q[0] < i * C + C - .5 && q[2] > i * C + .5 && q[1] < j * C + C - .5 && q[3] > j * C + .5); }); this.town = { box: core, ids: over([core]) }; this.inner = { box: inner[0], ids: over(inner) }; this.innerSet = new Set(this.inner.ids); this.townSet = new Set(this.town.ids); this.townUp = true;
  }
  // The coarse land is drawn in squares of four by four blocks. Where a detailed cell shows, its block's triangles are left out.
  setWide({ blocks, hills, box, w, h }) {
    this.hills = { a: hills, box, w, h }; const m = groundMat({ ga: this.sat, mid: this.sat, far: this.sat }, 2, [0, 0, 1, 1], { uHole: { value: this.hole } }), G = new Map(); for (const b of blocks) { const k = Math.floor(b.i / 4) + "_" + Math.floor(b.j / 4); (G.get(k) || G.set(k, []).get(k)).push(b); }
    for (const [k, B] of G) {
      const [gi, gj] = k.split("_").map((v) => v * 4), sum = (f) => B.reduce((s, b) => s + f(b), 0), nv = sum((b) => b.p.length / 4), P = new B[0].p.constructor(nv * 4), N = new B[0].nr.constructor(nv * 4), g = new T.BufferGeometry(), q = { g, parts: [], mesh: null }, lo = Math.min(...B.map((b) => b.lo)), hi = Math.max(...B.map((b) => b.hi)); let o = 0;
      for (const b of B) { P.set(b.p, o * 4); N.set(b.nr, o * 4); const n = b.p.length / 4, x = (b.i - gi) * 200, y = (b.j - gj) * 200, part = { ix: b.ix, o, on: true, q }; for (let v = o; v < o + n; v++) { P[v * 4] += x; P[v * 4 + 1] += y; } free(b.p, b.nr); q.parts.push(part); this.wide.set(b.i + "_" + b.j, part); o += n; }
      g.setAttribute("position", once(P, 4)); g.setAttribute("nrm", once(N, 4, true)); const I = new (nv < 65536 ? Uint16Array : Uint32Array)(sum((b) => b.ix.length)); g.setIndex(attr(I, 1)); g.index.setUsage(T.DynamicDrawUsage); g.boundingBox = new T.Box3(new T.Vector3(0, 0, lo * 4), new T.Vector3(800, 800, hi * 4)); g.boundingSphere = new T.Sphere(new T.Vector3(400, 400, (lo + hi) * 2), Math.hypot(566, (hi - lo) / 20));
      const e = q.mesh = new T.Mesh(g, m); e.position.set(gi * C, gj * C, 0); e.scale.set(10, 10, .25); e.updateMatrixWorld(true); e.matrixAutoUpdate = false; scene.add(cast(e, plainDepth)); this.patch.add(q);
    }
    for (const [k, c] of this.all) if (c.shown) this.cover(k, true); this.mend();
  }
  mend() { for (const q of this.patch) { let n = 0; for (const p of q.parts) if (p.on) { const I = q.g.index.array, { ix, o } = p; for (let v = 0; v < ix.length; v++) I[n++] = ix[v] + o; } q.g.index.needsUpdate = true; q.g.setDrawRange(0, n); q.mesh.visible = q.mesh.twin.visible = n > 0; } this.patch.clear(); }
  setHomes(D) { this.homes = homes(D); for (const [k, c] of this.all) if (c.shown) this.cover(k, true); }
  setRoads(D) { this.traffic = new Traffic(D, this.small); this.traffic.off = !!this.era?.old; }
  cover(k, v) { const w = this.wide.get(k), m = this.homes?.get(k); if (w && w.on === v) { w.on = !v; this.patch.add(w.q); } if (m) { const far = !v && !(this.era?.old && k in this.era.codes); m.visible = far; if (m.twin) m.twin.visible = far; } }
  hill(x, y) { const h = this.hills; if (!h) return 0; const u = Math.max(0, Math.min(h.w - 1.001, (x - h.box[0]) / 100 - .5)), v = Math.max(0, Math.min(h.h - 1.001, (y - h.box[1]) / 100 - .5)), c = u | 0, r = v | 0, f = u - c, g = v - r, a = h.a, i = r * h.w + c; return Math.max(0, ((a[i] * (1 - f) + a[i + 1] * f) * (1 - g) + (a[i + h.w] * (1 - f) + a[i + h.w + 1] * f) * g) / 4); }
  cell(x, y) { const c = this.all.get(Math.floor(x / C) + "_" + Math.floor(y / C)); return c?.ground ? c : null; }
  // Which cells should be there for a camera at p: those within reach, and all around a detailed square that is in reach.
  want(p, R = this.R) { const out = []; for (const k in this.index) { const [i, j] = k.split("_").map(Number), d = Math.hypot(gap(i * C, j * C, p.x, p.y), Math.max(0, p.z - 700) * .8); if (d < R) out.push([d, k]); } for (const q of [this.town, this.inner]) { const b = q.box, d = Math.hypot(Math.max(b[0] - p.x, 0, p.x - b[2]), Math.max(b[1] - p.y, 0, p.y - b[3])); if (d < R * 1.1 && p.z < 3500) for (const k of q.ids) if (!out.some((o) => o[1] === k)) out.push([d + 1, k]); } return out.sort((a, b) => a[0] - b[0]); }
  // On a bus trip they are the ones beside the road ahead: `p` are points along it with their distance from here, and `r` is how far to its sides.
  along({ p, r }, more = 0) {
    const out = [], near = (b, x, y) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])), all = new Set(); for (const [q, m] of [[this.town, r], [this.inner, this.R * 1.1]]) if (p.some(([x, y]) => near(q.box, x, y) < m + more)) for (const k of q.ids) all.add(k);
    for (const k in this.index) { if (!this.townUp && this.townSet.has(k)) continue; const [i, j] = k.split("_").map(Number); let m = all.has(k) ? 4000 : 1e9; for (const [x, y, a] of p) { const d = gap(i * C, j * C, x, y); if (d < r + more) m = Math.min(m, a + d); } if (m < 1e9) out.push([m, k]); } return out.sort((a, b) => a[0] - b[0]);
  }
  async load(k, old = null) {
    const c = new Cell(k); if (!old) this.all.set(k, c); c.era = this.era; this.busy++; const [i, j] = [c.i, c.j], t = performance.now();
    try { const D = await this.crew.ask("cell", { url: this.base + k + ".bin.gz", px: this.small && (this.route?.fast || gap(c.x0, c.y0, this.eye.x, this.eye.y) > FULL) ? 512 : 0, era: this.era && { old: this.era.old, max: this.era.max, codes: this.era.codes[k] || "" }, gone: this.gone.filter((g) => Math.floor(g[0] / C) === i && Math.floor(g[1] / C) === j).map((g) => [g[0] - c.x0 - 1000, g[1] - c.y0 - 1000, g[2] || 14]) }); this.ready.push([c, D, old]); this.stat = { k, ms: Math.round(performance.now() - t), work: D.ms }; }
    catch (e) { if (this.all.get(k) === c) this.all.delete(k); const n = (this.failed.get(k)?.n || 0) + 1; this.failed.set(k, { n, t: performance.now() }); this.log?.("cell failed", { k, n, e: String(e?.message || e).slice(0, 200) }); } finally { this.busy--; }
  }
  attach() { const q = this.ready.shift(); if (!q) { for (const c of this.all.values()) if (c.late) { c.late(); return true; } return false; } const [c, D, old] = q; if (c.era !== this.era || this.route && !this.goal && this.far && !this.far.has(c.id) || old && this.all.get(c.id) !== old) { D.ga.close?.(); D.mid.close?.(); if (this.all.get(c.id) === c) this.all.delete(c.id); return true; } if (old) { const v = old.shown; old.drop(); this.all.set(c.id, c); c.show(v); } scene.add(c.g); shadowScene.add(c.s); c.build(D, this.sat, null); this.fresh = true; return true; }
  // The houses around Flatøy follow the year it is shown in: `codes` has a digit for every house of a cell, and those above `max` were built later.
  // The cells concerned are built again and take the place of the present ones as they come in.
  dated(era) { if (this.era === era) return; this.era = era; const L = Object.keys(this.codes ||= era.codes); if (this.traffic) this.traffic.off = !!era?.old; for (const k of L) { const c = this.all.get(k); if (c?.D) this.load(k, c); if (this.homes) this.cover(k, !!c?.shown); } }
  // Load everything a first view needs. Resolves when it is in the scene.
  async settle(p, R, onStep) { this.goal = { ...p, until: performance.now() + 15000 }; const L = this.want(p, R).map((o) => o[1]), jobs = L.filter((k) => !this.all.has(k)).map((k) => this.load(k).then(() => onStep?.(L.filter((q) => this.all.get(q)?.D || this.ready.some((r) => r[0].id === q)).length / L.length))); await Promise.all(jobs); while (this.attach()); this.reveal(); }
  reveal() {
    const full = (q) => q.ids.every((k) => this.all.get(k)?.D); this.whole = this.north && full(this.inner); let any = false;
    for (const [k, c] of this.all) { const v = !!c.D && (!this.innerSet.has(k) || this.whole) && (this.townUp || !this.townSet.has(k)); if (v !== c.shown) { c.show(v); this.cover(k, v); any = true; } } if (any) this.fresh = true; if (this.patch.size) this.mend();
  }
  update(cam, t, k, now) {
    this.eye.copy(cam); const p = cam;
    if (now - (this.tick || 0) > 200) { this.tick = now; const L = this.route ? this.along(this.route) : this.want(p); if (this.goal) { if (now > this.goal.until) this.goal = null; else L.push(...this.want(this.goal, Math.min(this.R, 1700))); } const keep = new Set(L.map((o) => o[1])); for (const [, q] of L) { if (this.busy >= (this.small ? 2 : 4)) break; const f = this.failed.get(q); if (!this.all.has(q) && !(f && now - f.t < 4000 * 2 ** f.n)) this.load(q); }
      const far = this.far = new Set((this.route ? this.along(this.route, 250) : this.want(p, this.R + (this.small ? 700 : 1300))).map((o) => o[1]).concat(...keep)); for (const [q, c] of this.all) if (c.D && !far.has(q)) { this.cover(q, false); c.drop(); this.all.delete(q); this.fresh = true; } }
    this.attach(); this.reveal(); const C2 = [...this.all.values()]; for (const c of C2) { if (!c.shown) continue; c.thin(p, k * tu.uThin.value / 900); const d = gap(c.x0, c.y0, p.x, p.y); if (c.boats && d < 500) c.boats.update(t); if (this.small && !this.route?.fast && (d < FULL ? c.px < 1024 : d > FULL + 250 && c.px > 512)) c.sharpen(d < FULL ? 1024 : 512); } const changed = this.fresh; this.grove.fill(C2, p.x, p.y, this.fresh, Math.min(1, k)); this.fresh = false; if (this.traffic) { this.traffic.whole = this.whole; this.traffic.update(t, p); } return changed;
  }
  // Which detailed square the camera is in, if any.
  area(x, y, north) { const b = this.town.box, c = this.inner.box; return x > b[0] && x < b[2] && y > b[1] && y < b[3] ? "town" : north && this.whole && x > c[0] && x < c[2] && y > c[1] && y < c[3] ? "flatoy" : null; }
  // The camera is on its way to p: the cells there are fetched before it arrives.
  head(p, dur) { this.goal = { x: p[0], y: p[1], z: p[2], until: performance.now() + (dur || 0) * 1000 + 3000 }; this.tick = 0; }
  has([x, y]) { const b = this.town.box, k = Math.floor(x / C) + "_" + Math.floor(y / C); return x > b[0] && x < b[2] && y > b[1] && y < b[3] || !(k in this.index) || !!this.all.get(k)?.D; }
  name(x, y, minor = true) { let best = [1e9, null]; for (const [n, a, b, r] of this.places) { if (r > 2 && !minor) continue; const d = Math.hypot(a - x, b - y) * [.3, .5, .65, .9, 1.1][r]; if (d < best[0]) best = [d, n]; } return best[0] < 3500 ? best[1] : null; }
}
