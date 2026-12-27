// The land around the camera: 1 km blocks loaded as they come near, coarse hills and plain houses beyond them, and traffic on the main roads.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { scene, shadowScene, cast, plainDepth, texture, groundMat, stripMat, riseU, TOPS, WVS, WFS, RVS, RFS } from "./world.js";
import { kit, TFS, structures, instanced, place, bound, fine, prop, carGeo, busGeo, CARS, rng } from "./props.js";
import { Builder, M } from "./build.js";
import { bitmap, inside, join16, join32, planks } from "./data.js";
import { squares, lift } from "../../shared/raised.js";
import { Cars } from "../../shared/cars.js";
import { mainRoads } from "../../shared/roads.js";
export const C = 1000;
const HALF = C / 2, SC = 1 / 32, Z0 = 480, SEA = (-60 - Z0) * 32, G = 401, W = 500, attr = (a, n, norm = false) => new T.BufferAttribute(a, n, norm), gap = (x0, y0, x, y) => Math.hypot(Math.max(x0 - x, 0, x - x0 - C), Math.max(y0 - y, 0, y - y0 - C)), lerp = (a, b, k) => a + (b - a) * k;

// ---- workers --------------------------------------------------------------------------------------------------------
export class Crew {
  constructor(n) { this.jobs = new Map(); this.id = 0; this.w = Array.from({ length: n }, () => { const w = new Worker(new URL("./cellwork.js", import.meta.url), { type: "module" }); w.load = 0; w.onmessage = ({ data }) => { const j = this.jobs.get(data.id); this.jobs.delete(data.id); w.load--; data.error ? j.no(new Error(data.error)) : j.yes(data.out); }; w.onerror = (e) => { for (const [k, j] of this.jobs) if (j.w === w) { this.jobs.delete(k); j.no(new Error(e.message || "worker failed")); } w.load = 0; }; return w; }); }
  ask(kind, data) { const w = this.w.reduce((a, b) => b.load < a.load ? b : a), id = ++this.id; w.load++; return new Promise((yes, no) => { this.jobs.set(id, { yes, no, w }); w.postMessage({ id, kind, ...data, url: new URL(data.url, document.baseURI).href }); }); }
}

// ---- bridges --------------------------------------------------------------------------------------------------------
// Heights of decks and jetties, one for each square metre, and several where roads cross above each other. A bridge can reach into the next block, so all blocks share this.
class Decks {
  constructor() { this.m = new Map(); }
  key(x, y) { return (Math.floor(x) + 1e5) * 2e5 + Math.floor(y) + 1e5; }
  add(own, x, y, z) { const k = this.key(x, y), a = this.m.get(k); if (!a) this.m.set(k, [z]); else if (a.some((q) => Math.abs(q - z) < 1)) return; else a.push(z); own.push(k, z); }
  drop(own) { for (let i = 0; i < own.length; i += 2) { const a = this.m.get(own[i]); if (!a) continue; const j = a.indexOf(own[i + 1]); if (j >= 0) a.splice(j, 1); if (!a.length) this.m.delete(own[i]); } }
  // The highest deck below z, and the one nearest to z.
  under(x, y, z) { const a = this.m.get(this.key(x, y)); let b; if (a) for (const q of a) if (q < z && !(b > q)) b = q; return b; }
  near(x, y, z) { const a = this.m.get(this.key(x, y)); let b; if (a) for (const q of a) if (b === undefined || Math.abs(q - z) < Math.abs(b - z)) b = q; return b; }
}
const decks = new Decks();

// Middle lines of the roads and paths in a block: width, one-way or not, points, bounds.
function ways(a) { const out = []; for (let i = 0; i < a.length;) { const w = a[i], one = !!a[i + 1], n = a[i + 2], p = a.subarray(i + 3, i + 3 + 2 * n), b = [1e9, 1e9, -1e9, -1e9]; for (let k = 0; k < n; k++) { b[0] = Math.min(b[0], p[2 * k]); b[1] = Math.min(b[1], p[2 * k + 1]); b[2] = Math.max(b[2], p[2 * k]); b[3] = Math.max(b[3], p[2 * k + 1]); } out.push({ w, one, p, b }); i += 3 + 2 * n; } return out; }

// ---- what a block answers to the camera, the walker and the rider -----------------------------------------------------
class BlockGround {
  constructor(D) {
    const [i, j] = D.meta.cell; this.x = i * C; this.y = j * C; this.hg = D.g.hg; this.wl = D.w?.wl; this.solid = D.h?.solid; this.tall = D.h?.tall; this.ways = D.m ? ways(D.m.ways) : []; const own = this.own = [];
    for (const p of D.meta.piers) { let b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of p.r) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; for (let x = Math.floor(b[0]) + .5; x <= b[2] + 1; x++) for (let y = Math.floor(b[1]) + .5; y <= b[3] + 1; y++) if (inside(p.r, x, y)) decks.add(own, x, y, p.z); }
    for (const g of D.meta.bridges) for (let k = 1; k < g.p.length; k++) { const [x0, y0, z0] = g.p[k - 1], [x1, y1, z1] = g.p[k], L = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.ceil(L / .7), nx = -(y1 - y0) / L, ny = (x1 - x0) / L; for (let s = 0; s <= n; s++) for (let w = -g.w / 2; w <= g.w / 2; w += .7) { const t = s / n; decks.add(own, x0 + (x1 - x0) * t + nx * w, y0 + (y1 - y0) * t + ny * w, z0 + (z1 - z0) * t); } }
  }
  bed(x, y) { const u = Math.max(0, Math.min(G - 1.001, (x - this.x) / 2.5)), v = Math.max(0, Math.min(G - 1.001, (y - this.y) / 2.5)), c = u | 0, r = v | 0, f = u - c, g = v - r, i = r * G + c, a = this.hg; let s = 0, w = 0; for (const [z, k] of [[a[i], (1 - f) * (1 - g)], [a[i + 1], f * (1 - g)], [a[i + G], (1 - f) * g], [a[i + G + 1], f * g]]) if (z > SEA) { s += z * (k + 1e-6); w += k + 1e-6; } return w ? s / w / 32 + Z0 : null; }
  // Level of the water at a place, or null on dry land.
  water(x, y) { if (!this.wl) return null; const c = Math.floor((x - this.x) / 2), r = Math.floor((y - this.y) / 2); if (c < 0 || r < 0 || c >= W || r >= W) return null; const z = this.wl[r * W + c]; if (z === SEA) return null; const l = z / 32 + Z0, b = this.bed(x, y); return b === null || l > b + .05 ? l : null; }
  at(x, y) { return this.water(x, y) ?? this.bed(x, y) ?? 0; }
  // How much higher than that the land lies behind a raised kerb.
  lift(x, y) { return this.strips ? lift(this.strips, x - this.x - HALF, y - this.y - HALF) : 0; }
  built(x, y) { if (!this.solid) return false; const c = Math.floor(x - this.x), r = Math.floor(y - this.y); if (c < 0 || r < 0 || c >= C || r >= C) return false; const k = r * C + c; return !!(this.solid[k >> 3] >> (7 - (k & 7)) & 1); }
  roof(x, y) { let z = this.at(x, y) + 16; if (this.tall) { const c = Math.floor((x - this.x) / 8), r = Math.floor((y - this.y) / 8); for (let i = Math.max(0, r - 1); i <= Math.min(124, r + 1); i++) for (let j = Math.max(0, c - 1); j <= Math.min(124, c + 1); j++) z = Math.max(z, this.tall[i * 125 + j] / 32 + Z0); } return z; }
}

// ---- trees ----------------------------------------------------------------------------------------------------------
// Far from the camera a tree is a little dome or cone, and ever fewer and wider ones stand for all of them. Those inside uNear are drawn by Grove instead.
const PVS = /* glsl */`
in vec3 position; in vec4 tA, tB; uniform vec3 uEye, uNear; uniform float uThin; out vec3 vR; out vec3 vN; out vec4 vT; out vec2 vU;
void main(){ vec3 o = (modelMatrix * vec4(tA.xyz, 1.)).xyz; float k = floor(tB.y * 255. + .5), s = tB.z, h = tA.w / 32., r = tB.x * 12.75, f = min(1., pow(uThin / max(distance(o, uEye), 1.), 1.4));
  if (tB.w > f || distance(o.xy, uNear.xy) < uNear.z) { gl_Position = vec4(0., 0., -2., 1.); vR = vN = vec3(0.); vT = vec4(0.); vU = vec2(0.); return; }
  r *= pow(f, -.42); h *= pow(f, -.1); float l = position.z, a = position.x * 1.0472 + s * 6.283 + l * .52, j = .84 + .32 * hash(vec2(position.x + l * 7., s * 91.)); vec2 q = k > 1.5 ? (l < .5 ? vec2(.6, .5) : l < 1.5 ? vec2(.95, .72) : vec2(0., .97)) : k > .5 ? (l < .5 ? vec2(1., .07) : l < 1.5 ? vec2(.52, .5) : vec2(0., 1.)) : (l < .5 ? vec2(.72, .16) : l < 1.5 ? vec2(.98, .6) : vec2(0., 1.));
  vec2 e = vec2(cos(a), sin(a)); vec3 p = vec3(e * q.x * j * r, q.y * h); vN = l < .5 ? vec3(e, -.1) : l < 1.5 ? vec3(e * .8, .55) : vec3(0., 0., 1.); vR = p + o - cameraPosition; vU = vec2(-.7, 0.); vT = vec4(q.y, k + (h < 8.5 ? .2 : 0.), s, 0.); gl_Position = project(vR); }`;
const puff = (() => { const p = [], ix = []; for (const l of [0, 1]) for (let i = 0; i < 6; i++) p.push(i, 0, l); p.push(0, 0, 2); for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; ix.push(i, j, 6 + i, j, 6 + j, 6 + i, 6 + i, 6 + j, 12); } return { p: attr(new Float32Array(p), 3), ix: attr(new Uint16Array(ix), 1) }; })();
const tu = { uEye: { value: new T.Vector3() }, uNear: { value: new T.Vector3(0, 0, 0) }, uThin: { value: 900 } }; let pm = null, pd = null;
// Trees near the camera, copied out of the blocks into a few buffers whenever the camera has moved.
class Grove {
  constructor(small) {
    const K = this.kit = kit(); this.R = small ? 170 : 300; this.at = [1e9, 1e9]; this.sets = []; this.bare = false; for (const [k, names] of [["leafy", "blob1"], ["fir", "cone1"], ["pine", "pine1"]].entries()) names.forEach((name, lod) => { const n = lod ? small ? 1500 : 4200 : 90, g = new T.InstancedBufferGeometry(), a = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), b = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3); a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage); for (const q of ["position", "nrm", "uv"]) g.setAttribute(q, K.base[name][q]); g.setIndex(K.base[name].index); g.setAttribute("tA", a); g.setAttribute("tB", b); g.instanceCount = 0; const m = new T.Mesh(g, k ? k > 1 ? K.mn : K.m : K.m); m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m); cast(m, k > 1 ? K.dn : K.dm); this.sets.push({ k, lod, n, g, a, b, m, name, i: 0 }); });
  }
  season(s) { const w = s === "winter"; if (w === this.bare) return; this.bare = w; for (const q of this.sets) if (q.k === 0) { const o = this.kit.base[w ? q.lod ? "bare1" : "bare0" : q.name]; for (const k of ["position", "nrm", "uv"]) q.g.setAttribute(k, o[k]); q.g.setIndex(o.index); } }
  fill(cells, x, y, force, k = 1) {
    if (!force && Math.hypot(x - this.at[0], y - this.at[1]) < 7) return; this.at = [x, y]; const R = this.R, near = 32 * k, S = this.sets; for (const q of S) q.i = 0; let far = R;
    for (const c of cells) { if (!c.shown || gap(c.x0, c.y0, x, y) > R) continue; const { A, K, at } = c.D.t, u = (x - c.x0 - HALF) * 32, v = (y - c.y0 - HALF) * 32;
      for (let b = 0; b < 16; b++) { const bx = (b % 4) * 8000 - 16000, by = (b >> 2) * 8000 - 16000; if (Math.max(bx - u, 0, u - bx - 8000) > R * 32 || Math.max(by - v, 0, v - by - 8000) > R * 32) continue;
        for (let i = at[b]; i < at[b + 1]; i++) { const o = i * 4, dx = (A[o] - u) / 32, dy = (A[o + 1] - v) / 32, d = Math.hypot(dx, dy); if (d >= far) continue; let q = S[K[o + 1] * 2 + (d < near ? 0 : 1)]; if (q.i >= q.n && !q.lod) q = S[K[o + 1] * 2 + 1]; if (q.i >= q.n) { far = Math.min(far, d); continue; } q.a.array.set([c.x0 + HALF + A[o] / 32, c.y0 + HALF + A[o + 1] / 32, A[o + 2] / 32 + Z0, A[o + 3] / 32], q.i * 4); q.b.array.set([K[o] / 20, K[o + 1], K[o + 2] / 255], q.i * 3); q.i++; } } }
    for (const q of S) { q.g.instanceCount = q.i; q.m.visible = q.m.twin.visible = q.i > 0; for (const [t, w] of [[q.a, 4], [q.b, 3]]) { t.clearUpdateRanges(); t.addUpdateRange(0, q.i * w); t.needsUpdate = true; } } tu.uNear.value.set(x, y, far);
  }
}

// ---- water and paint ----------------------------------------------------------------------------------------------------
// Rivers carry silt and look brown-green; pools are blue. The fourth number of a corner tells them apart.
const waterMat = () => mat(/* glsl */`in vec4 position; out vec3 vR; flat out float vP; void main(){ vec4 w = modelMatrix * vec4(position.xyz, 1.); vR = w.xyz - cameraPosition; vP = position.w; gl_Position = project(vR); }`,
/* glsl */`in vec3 vR; flat in float vP; void main(){ vec3 w = vR + cameraPosition, V = -normalize(vR); float d = length(vR), far = smoothstep(60., 900., d); vec2 s = (texture(uNoise, w.xy / 6. + uTime * .012).ba + texture(uNoise, w.yx / 9.7 - uTime * .01).ba - 1.) * mix(.07, .015, far) + (texture(uNoise, w.xy / 47. + uTime * .003).ba - .5) * .05; vec3 N = normalize(vec3(-s, 1.)), R = reflect(-V, N); R.z = abs(R.z) + .01;
  float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.), sh = uNight < .9 ? shadow(w, vec3(0., 0., 1.)) * cloudShade(w) : 0.; vec3 body = vP > .5 ? vec3(.05, .30, .36) : mix(vec3(.036, .042, .026), vec3(.055, .052, .03), texture(uNoise, w.xy / 210.).r); if (uSnow > .5 && vP > .5) body = vec3(.5, .53, .57);
  vec3 c = mix(body * (uAmbU * 1.4 + uSunC * max(uSun.z, 0.) * sh * .8), sky(R), F * (vP > .5 ? .8 : 1.)); vec3 H = normalize(V + uSun); c += uSunC * sh * pow(max(dot(N, H), 0.), mix(260., 90., far)) * min(8., 157. * pow(.04 + .96 * pow(1. - max(dot(V, H), 0.), 5.), 2.)) * step(0., uSun.z); outC = finish(c, vR); }`, {}, { side: T.DoubleSide });
const paintMat = () => mat(/* glsl */`in vec4 position; out vec3 vR; flat out float vY; void main(){ vec4 w = modelMatrix * vec4(position.xyz, 1.); vR = w.xyz - cameraPosition; vY = position.w; gl_Position = project(vR); }`,
/* glsl */`in vec3 vR; flat in float vY; void main(){ vec3 w = vR + cameraPosition; float d = length(vR), wear = texture(uNoise, w.xy * .9).g * .5 + texture(uNoise, w.xy * .11).r * .6; vec3 a = (vY > .5 ? vec3(.62, .38, .035) : vec3(.56)) * (.75 + .3 * wear); vec4 c = finish(lit(a, vec3(0., 0., 1.), w, -normalize(vR), 1., .25 * uWet, 0.), vR); outC = vec4(c.rgb, (.62 + .3 * smoothstep(.3, .6, wear)) * (1. - smoothstep(160., 330., d)) * (uSnow > .5 ? .25 : 1.)); }`, {}, { side: T.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
let wm = null, sm = null, lampGeo = null, boxGeo = null, brickGeo = null, none = null;

// ---- a block in the scene -----------------------------------------------------------------------------------------------
// Vertex data that nothing reads again is dropped from memory as soon as the graphics card has it.
const NONE = new Uint8Array(0), once = (a, n, norm) => attr(a, n, norm).onUpload(function () { this.array = NONE; });
const pole = () => { const b = new Builder(); b.color(0x6d7478, M.gloss).tube([0, 0, 0], [0, 0, 7.2], .075, .05, 5).tube([0, 0, 7.2], [1.5, 0, 7.5], .04, .035, 4); b.color(0x3a3f42, M.gloss).box(1.65, 0, 7.46, .62, .2, .08); b.color(0xffd9a0, M.glow).box(1.65, 0, 7.41, .5, .16, .05); return b.geo(); };
const mesh = (g, m, x, y, z = Z0, s = SC) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.scale.setScalar(s); o.updateMatrixWorld(true); o.matrixAutoUpdate = false; return o; };
// Traffic lights: a mast with an arm over the lanes. x runs along the arm, and the lamps face +y, towards the traffic that stops here.
function signals(L, x, y, bed) {
  const B = [new Builder(), new Builder()]; for (let i = 0; i < L.a.length; i++) {
    const n = L.a.length, u = x + L.at[i] / 8, v = y + L.at[i + n] / 8, a = L.a[i] / 255 * 6.2832, r = L.r[i] / 16, b = B[a % Math.PI > .785 && a % Math.PI < 2.356 ? 1 : 0]; b.push(u, v, bed(u, v), a); b.color(0x8b9196, M.gloss).tube([0, 0, -.3], [0, 0, 6.6], .14, .1, 7).tube([0, 0, 6.1], [r, 0, 6.5], .09, .05, 6);
    for (const [p, z] of [[r - .3, 5.55], [Math.max(1.6, r - 3.6), 5.4], [0, 2.7]]) { b.color(0x17191b).box(p, .16, z, .36, .2, 1.05); for (const [k, q] of [[0xff2a16, .87], [0xffb000, .53], [0x18e06a, .19]]) b.color(k, M.stop + (q > .8 ? 0 : q > .4 ? 1 : 2)).quad([p + .11, .27, z + q - .11], [p - .11, .27, z + q - .11], [p - .11, .27, z + q + .11], [p + .11, .27, z + q + .11]); }
    b.pop();
  }
  B.forEach((b, i) => { if (b.p.length) bound(prop(b, [1, 1, 1], i * .5), 520); });
}
class Block {
  constructor(id) { const [i, j] = id.split("_").map(Number); Object.assign(this, { id, i, j, x0: i * C, y0: j * C, D: null, shown: false, late: null }); this.g = new T.Group(); this.s = new T.Group(); this.g.matrixAutoUpdate = this.s.matrixAutoUpdate = false; this.g.visible = this.s.visible = false; }
  // Collect what a builder adds to the scenes, so that it can be shown and dropped with the block.
  take(f) { const a = scene.children.length, b = shadowScene.children.length, r = f(); for (const [from, n, to] of [[scene, a, this.g], [shadowScene, b, this.s]]) for (const m of from.children.slice(n)) to.add(m); return r; }
  build(D, sat) {
    this.D = D; this.ground = new BlockGround(D); const x = this.x0 + HALF, y = this.y0 + HALF, g = D.g; this.tex = [];
    const T1 = (t) => { this.tex.push(t); return t; }, data = (a, n, f) => { const t = T1(new T.DataTexture(a, n, n, f, T.UnsignedByteType)); t.minFilter = t.magFilter = T.LinearFilter; t.flipY = false; t.needsUpdate = true; t.onUpdate = () => { t.image = { width: n, height: n }; }; return t; };
    const own = this.own = { uUp: { value: 0 }, uCore: { value: new T.Vector3(this.x0, this.y0 + C, C) }, uGB: { value: data(D.t.cover, 160, T.RGBAFormat) }, uLamp: { value: D.lampMap ? data(D.lampMap, 400, T.RedFormat) : none ||= Object.assign(new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat), { needsUpdate: true }) } };
    this.take(() => {
      const q = new T.BufferGeometry(); q.setAttribute("position", once(g.p, 4)); q.setAttribute("nrm", once(g.nr, 4, true)); q.setIndex(once(g.ix, 1)); q.boundingSphere = this.ball(g.p); const look = [{ ga: this.ga = T1(texture(D.ga)), mid: T1(texture(D.mid)), far: sat }, [this.x0 - 20, this.y0 - 20, this.x0 + C + 20, this.y0 + C + 20], { ...own, uPlain: { value: D.kit ? 1 : 0 } }]; this.look = look; const land = mesh(q, groundMat(look[0], 1, look[1], look[2]), x, y); land.layers.enable(TOPS); scene.add(cast(land, plainDepth));
      if (D.w) { const w = new T.BufferGeometry(); w.setAttribute("position", once(D.w.wp, 4)); w.setIndex(once(D.w.wi, 1)); w.computeBoundingSphere(); scene.add(mesh(w, wm ||= waterMat(), x, y)); }
      if (D.m) { const w = new T.BufferGeometry(); w.setAttribute("position", once(D.m.mp, 4)); w.setIndex(once(D.m.mi, 1)); w.computeBoundingSphere(); const m = mesh(w, sm ||= paintMat(), x, y); m.renderOrder = 2; scene.add(m); this.paint = m; }
      if (D.h) { const h = D.h, t = T1(new T.DataTexture(h.bt, 2048, h.rows, T.RGBAFormat, T.FloatType)); t.needsUpdate = true; const u = { ...own, uB: { value: t } }, r = new T.BufferGeometry(), w = new T.BufferGeometry(); r.setAttribute("position", once(h.rp, 4)); r.setAttribute("nrm", once(h.rn, 4, true)); r.setIndex(once(h.ri, 1)); w.setAttribute("position", once(h.wp, 4)); w.setAttribute("fac", once(h.wf, 4)); w.setAttribute("nrm", once(h.wn, 4, true)); w.setIndex(once(h.wi, 1)); for (const [k, m] of [[r, mat(RVS, RFS, u, { side: T.DoubleSide })], [w, mat(WVS.replaceAll("/ 80.", "/ 32."), WFS, u, { side: T.DoubleSide })]]) { k.computeBoundingSphere(); scene.add(cast(mesh(k, m, x, y), plainDepth)); } }
      const K = kit(); pm ||= mat(PVS, TFS, { ...tu, ...K.leaf }, { side: T.DoubleSide, alphaToCoverage: true }); pd ||= depthMat(PVS, tu); const A = D.t.A, B = D.t.K; this.trees = [];
      for (let b = 0; b < 16; b++) { const a = D.t.at[b], n = D.t.at[b + 1] - a; if (!n) continue; const f = new T.InstancedBufferGeometry(); f.setAttribute("position", puff.p); f.setIndex(puff.ix); f.setAttribute("tA", new T.InstancedBufferAttribute(A.subarray(a * 4, (a + n) * 4), 4)); f.setAttribute("tB", new T.InstancedBufferAttribute(B.subarray(a * 4, (a + n) * 4), 4, true)); f.instanceCount = n; let lo = 1e9, hi = -1e9; for (let i = a; i < a + n; i++) { lo = Math.min(lo, A[i * 4 + 2]); hi = Math.max(hi, A[i * 4 + 2] + A[i * 4 + 3]); } const cx = (b % 4) * 8000 - 12000, cy = (b >> 2) * 8000 - 12000; f.boundingSphere = new T.Sphere(new T.Vector3(cx, cy, (lo + hi) / 2), Math.hypot(4300, 4300, (hi - lo) / 2)); const m = mesh(f, pm, x, y); scene.add(cast(m, pd)); this.trees.push({ f, m, n, x: x + cx / 32, y: y + cy / 32, z: (lo + hi) / 64 + Z0 }); }
    });
    this.pic = D.pic; this.px = this.ga.image.width; this.top = D.kit ? 2048 : 1024; g.p = g.nr = g.ix = D.ga = D.mid = D.lampMap = D.t.cover = D.m = null; if (D.w) D.w = { wl: D.w.wl }; if (D.h) D.h = { n: D.h.n };
    this.late = () => { this.take(() => { const m = D.meta, bed = (u, v) => this.ground.bed(u, v) ?? 0; if (m.piers.length || m.bridges.length) structures(m); if (D.signals) signals(D.signals, x, y, bed); if (D.lamps) { const L = D.lamps, n = L.length / 3, q = instanced(lampGeo ||= pole(), n, () => [1, 1, 1, 0]); for (let i = 0; i < n; i++) { const u = x + L[i * 3], v = y + L[i * 3 + 1]; place(q, i, u, v, bed(u, v), L[i * 3 + 2]); } bound(q, 420); } if (D.kit) { const P = D.kit, unit = (hex, k) => { const b = new Builder(); b.color(hex, k).box(0, .5, 0, 1, 1, 1); return b.geo(); }, put = (g, n, a, t, reach) => { if (!n) return; const q = instanced(g, n, (i) => t.subarray(i * 4, i * 4 + 4)); q.instanceMatrix.array.set(a); q.instanceMatrix.needsUpdate = true; bound(q, reach); }; put(boxGeo ||= unit(0xffffff, M.tint), P.n, P.m, P.t, 260); put(brickGeo ||= unit(0x8d5a4a, M.brick), P.bn, P.bm, P.bt, 900); D.kit = null; } }); this.late = null; };
  }
  // The raised kerbs of the block, from the worker's arrays, and their removal once the camera is far away.
  raise(K) {
    const g = new T.BufferGeometry(); for (const [n, a, norm] of [["position", K.p], ["nrm", K.nr, true], ["up", K.up, true]]) g.setAttribute(n, attr(a, 4, norm)); g.setIndex(attr(K.ix, 1)); g.boundingSphere = new T.Sphere(new T.Vector3(), 1e6); const m = mesh(g, [stripMat(...this.look)], this.x0 + HALF, this.y0 + HALF, K.mid); m.scale.set(1 / 64, 1 / 64, 1 / 128); m.updateMatrix(); m.updateMatrixWorld(true); m.renderOrder = -1; m.visible = false; m.layers.enable(TOPS); this.g.add(m); this.strips = { K, m, at: null }; this.ground.strips = K;
  }
  lower() { const s = this.strips; if (!s) return; this.g.remove(s.m); s.m.geometry.dispose(); s.m.material[0].dispose(); this.strips = undefined; this.ground.strips = null; this.own.uUp.value = 0; }
  // Draw only the squares in sight of the camera. The strips rise once when they arrive.
  sight(p, on, dt) {
    const s = this.strips, u = this.own.uUp, x = p.x - this.x0 - HALF, y = p.y - this.y0 - HALF; s.m.visible = on; if (!on) return; if (u.value < 1) { u.value = Math.min(1, u.value + dt * 3); if (u.value === 1) this.risen?.(); } if (s.at && Math.hypot(x - s.at[0], y - s.at[1]) < 10) { s.m.visible = s.m.geometry.groups.length > 0; return; }
    const { sq, each } = s.K, G = s.m.geometry; s.at = [x, y]; G.clearGroups(); squares(x, y, riseU.uRise.value.y + 12, (a, b) => { if (sq[b + 1] > sq[a]) G.addGroup(sq[a] * each, (sq[b + 1] - sq[a]) * each, 0); }); s.m.visible = G.groups.length > 0;
  }
  ball(p) { let lo = 1e9, hi = -1e9; for (let i = 2; i < p.length; i += 4) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return new T.Sphere(new T.Vector3(0, 0, (lo + hi) / 2), Math.hypot(HALF * 32, HALF * 32, (hi - lo) / 2)); }
  // The picture of the ground in another size: a block some way off does with a quarter of the pixels.
  async sharpen(px) { if (this.busy || this.px === px) return; this.busy = true; try { const b = await bitmap(this.pic, null, px); if (this.gone) { b.close(); return; } this.ga.dispose(); this.ga.image = b; this.ga.needsUpdate = true; this.px = px; } catch { this.px = px; } finally { this.busy = false; } }
  show(v) { if (this.shown !== v) { this.shown = v; this.g.visible = this.s.visible = v; } }
  thin(eye, k) { for (const q of this.trees) { const d = Math.max(1, Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z) - 210); q.f.instanceCount = Math.ceil(q.n * Math.min(1, (900 * k / d) ** 1.4)); } }
  drop() {
    this.gone = true; if (this.ground) { decks.drop(this.ground.own); this.lower(); }
    this.show(false); scene.remove(this.g); shadowScene.remove(this.s); const mine = new Set(); this.g.traverse((o) => { if (!o.geometry) return; const g = o.geometry; mine.add(o); if (g.attributes.position === puff.p) { g.deleteAttribute("position"); g.index = null; } g.dispose(); if (![pm, wm, sm].includes(o.material) && o.material.uniforms?.uCore === this.own.uCore) o.material.dispose(); if (o.isInstancedMesh) { o.dispose(); o.twin?.dispose(); } }); for (let i = fine.length - 1; i >= 0; i--) if (mine.has(fine[i][0])) fine.splice(i, 1); for (const t of this.tex) { t.image?.close?.(); t.dispose(); } this.D = this.ground = this.late = this.paint = null;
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
    const g = new T.InstancedBufferGeometry(); g.setAttribute("position", shed.p); g.setIndex(shed.ix); g.setAttribute("hP", new T.InstancedBufferAttribute(A, 4)); g.setAttribute("hS", new T.InstancedBufferAttribute(S, 4, true)); g.setAttribute("hW", new T.InstancedBufferAttribute(W, 4, true)); g.setAttribute("hR", new T.InstancedBufferAttribute(R, 4, true)); g.instanceCount = q; g.boundingSphere = new T.Sphere(new T.Vector3(HALF, HALF, (lo + hi) / 2), Math.hypot(540, 540, (hi - lo) / 2)); const h = mesh(g, m, i * C, j * C, 0, 1); scene.add(h); out.set(i + "_" + j, h); }
  return out;
}

// ---- everything together --------------------------------------------------------------------------------------------
export class Region {
  constructor({ index, crew, sat, small, log, base }) {
    Object.assign(this, { crew, sat, small, log, base, places: index.places, index: index.cells, lines: index.edges || {}, tag: index.tag, ids: Object.keys(index.cells).map((k) => [k, ...k.split("_").map((v) => v * C)]), all: new Map(), coming: new Map(), ready: [], busy: 0, wide: new Map(), patch: new Set(), homes: null, traffic: null, R: small ? 900 : 2300, full: small ? 250 : 900, eye: tu.uEye.value, failed: new Map() }); this.grove = new Grove(small); tu.uThin.value = small ? 520 : 900; this.home = { uCore: U.uCore.value, uGB: U.uGB.value, uLamp: U.uLamp.value };
  }
  // The coarse land is drawn in squares of eight by eight blocks. Where a detailed block shows, its triangles are left out.
  setWide({ blocks, hills, box, w, h }) {
    this.hills = { a: hills, box, w, h }; const m = groundMat({ ga: this.sat, mid: this.sat, far: this.sat }, 2, [0, 0, 1, 1]), S = 8, Q = new Map(); for (const b of blocks) { const k = Math.floor(b.i / S) + "_" + Math.floor(b.j / S); (Q.get(k) || Q.set(k, []).get(k)).push(b); }
    for (const [k, B] of Q) {
      const [gi, gj] = k.split("_").map((v) => v * S), sum = (f) => B.reduce((s, b) => s + f(b), 0), nv = sum((b) => b.p.length / 4), P = new B[0].p.constructor(nv * 4), N = new B[0].nr.constructor(nv * 4), g = new T.BufferGeometry(), q = { g, parts: [], mesh: null }, lo = Math.min(...B.map((b) => b.lo)), hi = Math.max(...B.map((b) => b.hi)); let o = 0;
      for (const b of B) { P.set(b.p, o * 4); N.set(b.nr, o * 4); const n = b.p.length / 4, x = (b.i - gi) * 100, y = (b.j - gj) * 100, ix = new Uint32Array(b.ix.length); for (let v = o; v < o + n; v++) { P[v * 4] += x; P[v * 4 + 1] += y; } for (let v = 0; v < ix.length; v++) ix[v] = b.ix[v] + o; const part = { ix, on: true, q }; q.parts.push(part); this.wide.set(b.i + "_" + b.j, part); o += n; }
      g.setAttribute("position", once(P, 4)); g.setAttribute("nrm", once(N, 4, true)); const I = new (nv < 65536 ? Uint16Array : Uint32Array)(sum((b) => b.ix.length)); g.setIndex(attr(I, 1)); g.index.setUsage(T.DynamicDrawUsage); const s = S * 50; g.boundingSphere = new T.Sphere(new T.Vector3(s, s, (lo + hi) * 2), Math.hypot(s * 1.42, (hi - lo) / 20));
      const e = q.mesh = new T.Mesh(g, m); e.position.set(gi * C, gj * C, 0); e.scale.set(10, 10, .25); e.updateMatrixWorld(true); e.matrixAutoUpdate = false; scene.add(cast(e, plainDepth)); this.patch.add(q);
    }
    for (const [k, c] of this.all) if (c.shown) this.cover(k, true); this.mend();
  }
  mend() { for (const q of this.patch) { let n = 0; for (const p of q.parts) if (p.on) { q.g.index.array.set(p.ix, n); n += p.ix.length; } q.g.index.needsUpdate = true; q.g.setDrawRange(0, n); q.mesh.visible = q.mesh.twin.visible = n > 0; } this.patch.clear(); }
  setHomes(D) { this.homes = homes(D); for (const [k, c] of this.all) if (c.shown) this.cover(k, true); }
  // Cars on the main roads; where one ends they go on along the streets of loaded blocks.
  setRoads(D) { const n = this.small ? 90 : 220, r = rng(5); this.traffic = new Cars({ place, small: this.small, cars: instanced(carGeo(), n, () => [...CARS[Math.floor(r() * 10)], r()]), buses: instanced(busGeo(12.2).geo(), 8, (i) => [1, 1, 1, i / 8]), streets: (x, y, q) => this.cell(x, y) ? this.ways.near(x, y, q) : [], height: (x, y, z) => this.top(x, y, z) + .04 }); this.traffic.roads({ main: mainRoads(D) }); }
  cover(k, v) { const w = this.wide.get(k), m = this.homes?.get(k); if (w && w.on === v) { w.on = !v; this.patch.add(w.q); } if (m) m.visible = !v; }
  // ---- the ground, for whoever stands, rides or flies over it ----
  hill(x, y) { const h = this.hills; if (!h) return 0; const u = Math.max(0, Math.min(h.w - 1.001, (x - h.box[0]) / 100 - .5)), v = Math.max(0, Math.min(h.h - 1.001, (y - h.box[1]) / 100 - .5)), c = u | 0, r = v | 0, f = u - c, g = v - r, a = h.a, i = r * h.w + c; return lerp(lerp(a[i], a[i + 1], f), lerp(a[i + h.w], a[i + h.w + 1], f), g) / 4; }
  cell(x, y) { const c = this.all.get(Math.floor(x / C) + "_" + Math.floor(y / C)); return c?.ground ? c : null; }
  at(x, y) { const c = this.cell(x, y); return c ? c.ground.at(x, y) : this.hill(x, y); }
  water(x, y) { return this.cell(x, y)?.ground.water(x, y) ?? null; }
  roof(x, y) { const c = this.cell(x, y); return c ? c.ground.roof(x, y) : this.hill(x, y) + 25; }
  // What someone at height z stands on: a deck at or below them, else the ground.
  top(x, y, z) { const g = this.at(x, y), d = decks.under(x, y, z + 2); return d !== undefined && d > g - 1 ? d : g; }
  // How much higher the land lies there behind a raised kerb; nothing on a deck.
  lift(x, y, z) { const c = this.cell(x, y); if (!c?.strips) return 0; const d = decks.under(x, y, z + 2); return d !== undefined && d > c.ground.at(x, y) + .2 ? 0 : c.ground.lift(x, y); }
  // The same between the squares of a deck, for wheels.
  over(x, y, z) { return planks((u, v) => decks.near(u, v, z), x, y, z); }
  step(x, y, z) { const c = this.cell(x, y); if (!c) return null; const d = decks.near(x, y, z); if (d !== undefined && Math.abs(d - z) < 1.6) return d; const b = c.ground.built(x, y) || c.ground.water(x, y) !== null ? null : c.ground.bed(x, y); return b === null ? null : b + c.ground.lift(x, y); }
  // The road or path at a place: how far its middle line lies to the left of someone heading (hx, hy), its width, and whether it is one-way. Without a heading any road counts, and `least` leaves out the narrower ones.
  way(x, y, hx = 0, hy = 0, reach = 9, least = 0) {
    const c = this.cell(x, y); let best = null, score = 1e9; if (!c) return null; for (const r of c.ground.ways) { if (r.w < least || x < r.b[0] - reach || x > r.b[2] + reach || y < r.b[1] - reach || y > r.b[3] + reach) continue; for (let i = 2; i < r.p.length; i += 2) { const ax = r.p[i - 2], ay = r.p[i - 1], u = r.p[i] - ax, v = r.p[i + 1] - ay, l = Math.hypot(u, v) || 1, t = Math.max(0, Math.min(1, ((x - ax) * u + (y - ay) * v) / (l * l))), dx = ax + u * t - x, dy = ay + v * t - y, d = Math.hypot(dx, dy), along = hx || hy ? Math.abs(u * hx + v * hy) / l : 1; if (d > reach || along < .82) continue; const s = d - r.w * .15 + (1 - along) * 12; if (s < score) { score = s; best = { d, w: r.w, one: r.one, left: dy * hx - dx * hy, x: x + dx, y: y + dy, a: Math.atan2(v, u) }; } } } return best;
  }
  // Trees around a point, as [x, y, foot, height, radius].
  trees(x, y, r) { const o = []; for (const c of this.all.values()) { if (!c.D || gap(c.x0, c.y0, x, y) > r) continue; const u = c.x0 + HALF, v = c.y0 + HALF, { A, K } = c.D.t; for (let i = 0; i < A.length; i += 4) { const a = u + A[i] / 32, b = v + A[i + 1] / 32; if (Math.hypot(a - x, b - y) < r) o.push([a, b, A[i + 2] / 32 + Z0, A[i + 3] / 32, K[i] / 20]); } } return o; }
  // Trees and lamp posts around a point, as [x, y].
  posts(x, y, r) { const o = []; for (const c of this.all.values()) { if (!c.D || gap(c.x0, c.y0, x, y) > r) continue; const u = c.x0 + HALF, v = c.y0 + HALF, { A } = c.D.t, L = c.D.lamps || [], add = (a, b) => { if (Math.hypot(a - x, b - y) < r) o.push([a, b]); }; for (let i = 0; i < A.length; i += 4) add(u + A[i] / 32, v + A[i + 1] / 32); for (let i = 0; i < L.length; i += 3) add(u + L[i], v + L[i + 1]); } return o; }
  // ---- loading ----
  want(p, R = this.R) { const out = [], h = Math.max(0, p.z - 700) * .8; for (const [k, x, y] of this.ids) { const d = Math.hypot(gap(x, y, p.x, p.y), h); if (d < R) out.push([d, k]); } return out.sort((a, b) => a[0] - b[0]); }
  load(k) { const p = this.fetch(k).finally(() => this.coming.delete(k)); this.coming.set(k, p); return p; }
  async fetch(k) {
    const c = new Block(k); this.all.set(k, c); this.busy++; const t = performance.now();
    try { const D = await this.crew.ask("cell", { url: `${this.base}${k}-${this.index[k]}.bin.gz`, px: gap(c.x0, c.y0, this.eye.x, this.eye.y) > this.full ? 512 : 0 }); this.ready.push([c, D]); this.stat = { k, ms: Math.round(performance.now() - t), work: D.ms }; }
    catch (e) { this.all.delete(k); const n = (this.failed.get(k)?.n || 0) + 1; this.failed.set(k, { n, t: performance.now() }); this.log?.("block failed", { k, n, e: String(e?.message || e).slice(0, 200) }); } finally { this.busy--; }
  }
  attach() { const q = this.ready.shift(); if (!q) { for (const c of this.all.values()) if (c.late) { c.late(); return true; } return false; } const [c, D] = q; scene.add(c.g); shadowScene.add(c.s); c.build(D, this.sat); this.fresh = true; return true; }
  // Load everything a first view needs. Resolves when it is in the scene.
  async settle(p, R, onStep) { this.eye.set(p.x, p.y, p.z); this.goal = { ...p, until: performance.now() + 15000 }; const L = this.want(p, R).map((o) => o[1]), jobs = L.filter((k) => !this.all.get(k)?.D).map((k) => (this.coming.get(k) || this.load(k)).then(() => onStep?.(L.filter((q) => this.all.get(q)?.D || this.ready.some((r) => r[0].id === q)).length / L.length))); await Promise.all(jobs); while (this.attach()); this.reveal(); }
  reveal() { let any = false; for (const [k, c] of this.all) if (c.D && !c.shown) { c.show(true); this.cover(k, true); any = true; } if (any) { this.fresh = true; this.looks = (this.looks || 0) + 1; } if (this.patch.size) this.mend(); }
  update(cam, t, k, now) {
    this.eye.copy(cam); const p = cam;
    if (now - (this.tick || 0) > 200) { this.tick = now; const L = this.want(p); if (this.goal) { if (now > this.goal.until) this.goal = null; else L.push(...this.want(this.goal, Math.min(this.R, 1100))); } const keep = new Set(L.map((o) => o[1])); for (const [, q] of L) { if (this.busy >= (this.small ? 2 : 4)) break; const f = this.failed.get(q); if (!this.all.has(q) && !(f && now - f.t < 4000 * 2 ** f.n)) this.load(q); }
      const far = new Set(this.want(p, this.R + (this.small ? 400 : 700)).map((o) => o[1])); for (const [q, c] of this.all) if (c.D && !far.has(q) && !keep.has(q)) { this.cover(q, false); c.drop(); this.all.delete(q); this.fresh = true; } }
    this.attach(); this.reveal(); const L = [...this.all.values()]; for (const c of L) { if (!c.shown) continue; c.thin(p, k * tu.uThin.value / 900); const d = Math.hypot(gap(c.x0, c.y0, p.x, p.y), Math.max(0, p.z - 500)); if (c.paint) c.paint.visible = d < 330; if (d < this.full ? c.px < c.top : d > this.full + 200 && c.px > 512) c.sharpen(d < this.full ? c.top : 512); } const changed = this.fresh; this.grove.fill(L, p.x, p.y, this.fresh, Math.min(1, k)); this.fresh = false; this.traffic?.update(t, p, this.riders);
    // Lamplight on cars and people comes from the block the camera is in.
    const o = this.cell(p.x, p.y)?.own; for (const n of ["uCore", "uGB", "uLamp"]) U[n].value = o ? o[n].value : this.home[n]; return changed;
  }
  // Kerbs stand up around the camera. Their strips are made for the blocks within reach; `on` says whether the outlines they follow are drawn here.
  raise(p, on, dt) {
    const far = riseU.uRise.value.y; for (const [k, c] of this.all) {
      if (!c.shown) continue; const d = gap(c.x0, c.y0, p.x, p.y); if (c.strips) { if (d > far + 700) c.lower(); else c.sight(p, on && d < far + 12, dt); } else if (on && d < far + 150 && c.strips === undefined && this.lines[k]) {
        c.strips = null; this.rising = (this.rising || 0) + 1; const t = performance.now(); this.crew.ask("kerb", { url: `${this.base}${k}-${this.index[k]}.bin.gz`, edges: new URL(`${this.base}edges/${k}-${this.lines[k]}.bin.gz`, document.baseURI).href }).then((K) => { if (K && !c.gone) { c.raise(K); c.risen = () => { this.looks = (this.looks || 0) + 1; }; this.kerbStat = { k, ms: Math.round(performance.now() - t), km: +K.km.toFixed(1) }; } })
          .catch((e) => { this.log?.("kerbs failed", { k, e: String(e?.message || e).slice(0, 200) }); setTimeout(() => { if (!c.gone) c.strips = undefined; }, 15000); }).finally(() => { this.rising--; });
      } }
  }
  // The camera is on its way to p: the blocks there are fetched before it arrives.
  head(p, dur) { this.goal = { x: p[0], y: p[1], z: p[2], until: performance.now() + (dur || 0) * 1000 + 3000 }; this.tick = 0; }
  has([x, y]) { const k = Math.floor(x / C) + "_" + Math.floor(y / C); return !(k in this.index) || !!this.all.get(k)?.D; }
  // Metres from the nearest block, 0 inside the area that is built.
  outside(x, y) { let d = 1e9; for (const [, a, b] of this.ids) d = Math.min(d, gap(a, b, x, y)); return d; }
  name(x, y) { let best = [1e9, null]; for (const [n, a, b, r] of this.places) { const d = Math.hypot(a - x, b - y) * [1.4, .6, .7, 1][r]; if (d < best[0]) best = [d, n]; } return best[0] < 3500 ? best[1] : null; }
}
