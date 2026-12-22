// The railway: tracks, the freight yard with its wagons and containers, stabled coaches, overhead line, and a train that comes and goes.
import * as T from "../vendor/three-lite.js";
import { scene, cast } from "./world.js";
import { mat } from "./glsl.js";
import { Builder, M, lines, lineMat, propMat, propDepth } from "./build.js";
import { Path } from "./data.js";
import { instanced, bound, fine } from "./props.js";

const VS = /* glsl */`in vec3 position, nrm; in vec3 uk; out vec3 vR, vN; out vec2 vU; flat out float vK; void main(){ vR = position - cameraPosition; vN = nrm; vU = uk.xy; vK = uk.z; gl_Position = project(vR); if (uk.z > 1.5) gl_Position.z -= .00003 * gl_Position.w; }`;
const FS = /* glsl */`in vec3 vR, vN; in vec2 vU; flat in float vK; void main(){
  vec3 w = vR + cameraPosition, V = -normalize(vR), a; float x = abs(vU.x), gl = 0., fx = fwidth(vU.x), fy = fwidth(vU.y); clipLow(w.z);
  if (vK > .5) { a = vN.z > .5 ? vec3(.36, .35, .34) : vec3(.10, .065, .045); gl = vN.z > .5 ? .55 : 0.; }
  else {
    float n = texture(uNoise, w.xy * .83).g, m = texture(uNoise, w.xy * .045).r; a = mix(vec3(.15, .135, .12), vec3(.12, .085, .062), smoothstep(1.6, .3, abs(x - .72))) * (.55 + .5 * n + .55 * m);
    float p = abs(fract(vU.y / .62) - .5), f = fy / .62, s = mix(1. - smoothstep(.2 - f * .5, .2 + f * .5, p), .4, smoothstep(.35, 1., f)) * (1. - smoothstep(1.24 - fx, 1.26 + fx, x)); a = mix(a, vec3(.25, .24, .225) * (.75 + .4 * m), s * .85);
    float r = clamp(.075 / max(fx, .075), 0., 1.) * (1. - smoothstep(.04, .05 + fx, abs(x - .7525))); a = mix(a, vec3(.27, .255, .24), r);
  }
  vec3 c = lit(a, normalize(vN), w, V, .95, gl + .1 * uWet, 0.); outC = finish(c, vR); }`;

// Track n runs through points p[from .. from + n]; bits of f: railway, overhead line, bridge, rails flush with a street or lawn.
function tracks(D) {
  const G = new Map(), wires = [], m = mat(VS, FS, {}, { side: T.DoubleSide }); let o = 0;
  const bed = [[-2.7, -.45], [-1.55, .32], [1.55, .32], [2.7, -.45]], rail = (s, z) => [[s * .7175 - .036, z - .15], [s * .7175 - .036, z], [s * .7175 + .036, z], [s * .7175 + .036, z - .15]];
  for (let k = 0; k < D.n.length; k++) {
    const n = D.n[k], f = D.f[k], P = Array.from({ length: n }, (_, i) => D.p.subarray((o + i) * 3, (o + i) * 3 + 3)), S = [0]; o += n; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const c = P[n >> 1], key = Math.floor(c[0] / 700) + "," + Math.floor(c[1] / 700), q = G.get(key) || G.set(key, { bed: { p: [], n: [], u: [], i: [] }, rail: { p: [], n: [], u: [], i: [] } }).get(key), up = k % 7 * .012, flush = f & 8;
    // Sweep a cross-section along the track; faces keep their own corners so that edges stay sharp.
    const sweep = (to, prof, kind) => { for (let e = 0; e < 3; e++) { const [a, b] = [prof[e], prof[e + 1]], ny = -(b[1] - a[1]), nz = b[0] - a[0], nl = Math.hypot(ny, nz) || 1, s = to.p.length / 3; for (let i = 0; i < n; i++) { const u = P[Math.max(0, i - 1)], v = P[Math.min(n - 1, i + 1)], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, dx = (v[0] - u[0]) / l, dy = (v[1] - u[1]) / l; for (const g of [a, b]) { to.p.push(P[i][0] - dy * g[0], P[i][1] + dx * g[0], P[i][2] + g[1] + up); to.n.push(-dy * ny / nl, dx * ny / nl, nz / nl); to.u.push(g[0], S[i], kind); } if (i) { const j = s + i * 2; to.i.push(j - 2, j - 1, j + 1, j - 2, j + 1, j); } } } };
    if (!flush) sweep(q.bed, bed, 0); for (const s of [-1, 1]) sweep(q.rail, rail(s, flush ? .06 : .47), flush ? 2 : 1);
    if ((f & 3) === 3) for (let i = 1; i < n; i++) for (const h of [5.9, 7]) wires.push([[P[i - 1][0], P[i - 1][1], P[i - 1][2] + h], [P[i][0], P[i][1], P[i][2] + h]]);
  }
  for (const q of G.values()) for (const [k, reach] of [["bed", 6000], ["rail", 420]]) { const g = new T.BufferGeometry(), a = q[k]; if (!a.i.length) continue; g.setAttribute("position", new T.Float32BufferAttribute(a.p, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(a.n, 3)); g.setAttribute("uk", new T.Float32BufferAttribute(a.u, 3)); g.setIndex(a.i); g.computeBoundingSphere(); const e = new T.Mesh(g, m); e.layers.set(1); e.boundingSphere = g.boundingSphere; fine.push([e, reach]); scene.add(e); }
  scene.add(lines(wires, lineMat([.05, .05, .05], .7, 110)));
}

const HUES = [[.5, .5, .48], [.5, .5, .48], [.44, .44, .43], [.36, .35, .32], [.3, .28, .23], [.27, .27, .27], [.045, .085, .17], [.05, .13, .19], [.32, .12, .045], [.2, .05, .04], [.05, .13, .08], [.34, .25, .07], [.12, .12, .13]], TRAINS = [[.022, .075, .062], [.022, .075, .062], [.27, .285, .285], [.19, .03, .028]];
function container() {   // one metre long and stretched to size; the ribs of the steel walls are drawn
  const b = new Builder(), N = 44; b.color(0xe6e6e6, M.tint).box(0, 0, .02, 1, .98, .97); b.color(0xb4b4b4, M.tint); for (const s of [-1, 1]) { for (let i = 1; i < N; i += 1) { const x = -.5 + i / N; b.quad([x - .0045, s * .491, .06], [x + .0045, s * .491, .06], [x + .0045, s * .491, .94], [x - .0045, s * .491, .94]); } b.box(0, s * .49, 0, 1, .025, .05).box(0, s * .49, .955, 1, .025, .05); for (const e of [-1, 1]) b.box(e * .495, s * .485, 0, .012, .04, 1); }
  b.color(0x707070, M.tint); for (const y of [-.24, 0, .24]) b.quad([.501, y - .008, .06], [.501, y + .008, .06], [.501, y + .008, .94], [.501, y - .008, .94]); return b.geo();
}
const bogie = () => { const b = new Builder(); b.color(0x242322).box(0, 0, .2, 2.4, 1.9, .4); b.color(0x3a2c24); for (const x of [-.9, .9]) for (const s of [-1, 1]) b.push(x, s * .75, .33, 0, Math.PI / 2).tube([0, 0, -.06], [0, 0, .06], .44, .44, 12, true).pop(); return b.geo(); };
const deck = () => { const b = new Builder(); b.color(0x3b332d).box(0, 0, .72, 1, .96, .26); b.color(0x2a2826).box(0, 0, .45, .55, .25, .3); return b.geo(); };
// Twenty-five metres of railway carriage; the end car has a sloping nose at +x.
function coach(end, both = false) {
  const b = new Builder(), l = 25, w = 1.42, q = (x, k = 1, h = 3.95) => [[x, -w * k, .55], [x, -w * k, h - .75], [x, -w * k * .82, h - .12], [x, 0, h], [x, w * k * .82, h - .12], [x, w * k, h - .75], [x, w * k, .55]], tip = l / 2 + .3, nose = [q(l / 2 - 2.6), q(l / 2 - 1, .95, 3.5), q(tip, .74, 2)], tail = both ? nose.map((r) => r.map(([x, y, z]) => [-x, y, z])).reverse() : [q(-l / 2)];
  b.color(0xffffff, M.tintgloss).loft([...tail, ...(end ? nose : [q(l / 2)])], { flat: true }); b.color(0x8f9496).box(0, 0, 3.9, l * .7, 1.7, .22);
  const x0 = -l / 2 + (both ? 2.8 : .5), x1 = l / 2 - (end ? 2.8 : .5); b.color(0x0f1418, M.glass); for (const s of [1, -1]) b.quad([x0, s * (w + .012), 1.7], [x1, s * (w + .012), 1.7], [x1, s * (w + .012), 2.75], [x0, s * (w + .012), 2.75]); b.color(0xb9bdbd, M.gloss); for (const s of [1, -1]) for (const x of [-7.2, 7.2]) b.quad([x - .75, s * (w + .02), .7], [x + .75, s * (w + .02), .7], [x + .75, s * (w + .02), 2.95], [x - .75, s * (w + .02), 2.95]);
  if (end) for (const s of both ? [1, -1] : [1]) { b.color(0x0f1418, M.glass).quad([s * (l / 2 + .2), -1, 2.15], [s * (l / 2 + .2), 1, 2.15], [s * (l / 2 - .95), 1.2, 3.4], [s * (l / 2 - .95), -1.2, 3.4]); b.color(0xfff4dc, M.head).box(s * (tip + .02), .7, 1.35, .08, .28, .14).box(s * (tip + .02), -.7, 1.35, .08, .28, .14); }
  return b.geo();
}
const put = (m, i, o, z, sx, sy = 1, sz = 1) => { const c = Math.cos(o[3]), s = Math.sin(o[3]); m.setMatrixAt(i, X.set(c * sx, -s * sy, 0, o[0], s * sx, c * sy, 0, o[1], 0, 0, sz, z, 0, 0, 0, 1)); }, X = new T.Matrix4();
// Boxes read from the survey: x, y, z, heading, length, width, height, kind, shade.
function stock(D, city) {
  const B = Array.from({ length: D.box.length / 9 }, (_, i) => D.box.subarray(i * 9, i * 9 + 9)), of = (...k) => B.filter((o) => k.includes(o[7])), set = (g, L, tint, f, reach) => { const G = new Map(); for (const o of L) { const k = Math.floor(o[0] / 900) + "," + Math.floor(o[1] / 900); (G.get(k) || G.set(k, []).get(k)).push(o); } for (const q of G.values()) { const m = instanced(g, q.length, (i) => tint(q[i])); q.forEach((o, i) => f(m, i, o)); bound(m, reach); } };
  const hue = (o) => [...HUES[o[8] % HUES.length], o[8] / 256], livery = (o) => [...TRAINS[o[8] % TRAINS.length], .3], plain = () => [1, 1, 1, .5];
  set(container(), of(0), hue, (m, i, o) => put(m, i, o, o[2], o[4], o[5], o[6]), 3500); set(deck(), of(1), plain, (m, i, o) => put(m, i, o, o[2], o[4], o[5]), 2500);
  for (const [k, g] of [[2, coach(true, true)], [3, coach(true)], [4, coach(false)]]) set(g, of(k), livery, (m, i, o) => put(m, i, o, o[2], o[4] / 25), 3500);
  const under = of(1, 2, 3, 4).flatMap((o) => [-1, 1].map((s) => { const q = Array.from(o), d = s * (o[4] / 2 - Math.min(3.4, o[4] * .2)); q[0] += Math.cos(o[3]) * d; q[1] += Math.sin(o[3]) * d; return q; })); set(bogie(), under, plain, (m, i, o) => put(m, i, o, o[2], 1), 500);
  for (const o of B) if (o[7] !== 5 && o[2] - city.at(o[0], o[1]) < 1.2) for (let d = -o[4] / 2 + 1; d < o[4] / 2; d += 1.2) city.block(o[0] + Math.cos(o[3]) * d, o[1] + Math.sin(o[3]) * d, 1.1);
  // platforms with a canopy on a row of posts
  const b = new Builder(); for (const o of of(5)) { const [, , , , l, w, h] = o; b.push(o[0], o[1], o[2], o[3]); b.color(0x8d8a84, M.stone).box(0, 0, -.5, l, w, 1.6); b.color(0xd9d6cc); for (const s of [-1, 1]) b.box(0, s * (w / 2 - .6), 1.1, l, .12, .012); b.color(0x4a4f52); for (let x = -l / 2 + 5; x < l / 2; x += 9) b.box(x, 0, 1.1, .22, .22, h - .5); b.color(0x5d6264); for (const s of [-1, 1]) b.quad([-l / 2, 0, h + .55], [l / 2, 0, h + .55], [l / 2, s * (w / 2 - .4), h + .95], [-l / 2, s * (w / 2 - .4), h + .95]); b.pop(); }
  return b;
}
export function railway(D, city) {
  tracks(D); const b = stock(D, city), R = new Path(Array.from({ length: D.route.length / 3 }, (_, i) => Array.from(D.route.subarray(i * 3, i * 3 + 3)))), end = R.at(R.L), e = [end.x, end.y, end.z], a = R.at(R.L - 12), turn = Math.atan2(e[1] - a.y, e[0] - a.x);
  // overhead line: two posts and a lattice beam across the tracks
  for (let i = 0; i < D.mast.length; i += 6) { const [x0, y0, x1, y1, z0, z1] = D.mast.subarray(i, i + 6), top = Math.max(z0, z1) + 8.1, l = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(l / 1.6)), at = (t, z) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z]; b.color(0x6e7472); b.tube([x0, y0, z0 - .5], [x0, y0, top + .5], .15).tube([x1, y1, z1 - .5], [x1, y1, top + .5], .15).tube(at(0, top), at(1, top), .06, .06, 4).tube(at(0, top - .7), at(1, top - .7), .06, .06, 4); for (let k = 0; k < n; k++) b.tube(at(k / n, top - .7 * (k % 2)), at((k + 1) / n, top - .7 * ((k + 1) % 2)), .035, .035, 3); }
  // the mouth of the Ulriken tunnel
  b.push(e[0], e[1], e[2], turn); b.color(0x8b8880, M.stone).box(.6, 0, 7, 1.4, 13, 1.6).box(.6, -5, -1, 1.4, 3, 8).box(.6, 5, -1, 1.4, 3, 8); b.color(0x050505).quad([.9, -4, -1], [.9, 4, -1], [.9, 4, 7.2], [.9, -4, 7.2]); b.pop();
  const g = new T.Mesh(b.geo(), propMat()); scene.add(cast(g, propDepth)); bound(g, 4000);
  // A five-car train: it stands at the platform, leaves for the tunnel, and comes back a few minutes later.
  const l = 21.4, heads = instanced(coach(true), 2, () => [...TRAINS[0], .3]), mids = instanced(coach(false), 3, () => [...TRAINS[0], .3]), feet = instanced(bogie(), 10), rest = 5 * l + 14, go = R.L + 5 * l - rest, v = 17, ta = 38, run = ta / 2 + go / v, REST = 100, AWAY = 75, ALL = REST + AWAY + 2 * run, p = {}, q = {};
  const gone = (t) => t < ta ? v * t * t / ta / 2 : v * (t - ta / 2), where = (t) => { t = ((t % ALL) + ALL) % ALL; return t < REST ? 0 : t < REST + run ? gone(t - REST) : t < REST + run + AWAY ? go : gone(ALL - t); };
  return { path: R, where, update(t) { const s = rest + where(t); let h = 0, m = 0, f = 0; for (let k = 0; k < 5; k++) { const u = s - l * (k + .5); R.at(u + l * .36, p); R.at(u - l * .36, q); const c = [(p.x + q.x) / 2, (p.y + q.y) / 2, 0, Math.atan2(p.y - q.y, p.x - q.x) + (k === 4 ? Math.PI : 0)], z = (p.z + q.z) / 2 + .36, on = u + l / 2 < R.L + 2 ? 1 : 1e-4; put(k % 4 ? mids : heads, k % 4 ? m++ : h++, c, z, on * (l - .5) / 25, on, on); for (const w of [p, q]) put(feet, f++, [w.x, w.y, 0, c[3]], w.z + .36, on, on, on); } for (const i of [heads, mids, feet]) i.instanceMatrix.needsUpdate = true; } };
}

