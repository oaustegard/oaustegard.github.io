// Skøytedammen, the skating pond in the hills of Flatøy. Its outline and the ground around it come from the laser survey (pipeline/pond.py); the depth and the look of the dam are made up.
// It has been dammed since the 1960s at the latest, by local account, and froze over often until the 1990s. So skaters are out in winter up to 1984. In 1996 and today the water stays open all winter, and nobody skates.
import * as T from "../vendor/three-lite.js";
import { mat } from "./glsl.js";
import { scene } from "./world.js";
import { Builder, M } from "./build.js";
import { join16, inside, Path } from "./data.js";
import { reshape } from "./past.js";
import { crowd } from "./folk.js";
import { place, prop, bound, fine, rng } from "./props.js";
const FS = /* glsl */`in vec3 vR; uniform float uIce;
float h1(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
// long curved marks: in every square of the ice, arcs of circles with their centres outside it
float cut(vec2 p, float size, float px){ float s = 0.; vec2 c = floor(p / size); for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 o = c + vec2(i, j), m = (o + .5) * size; float a = h1(o) * 6.283, R = size * (1.2 + 3. * h1(o + 3.1)); vec2 e = p - m, q = e + R * vec2(cos(a), sin(a)); float k = 1. - smoothstep(.3, .95, length(e) / size); s = max(s, k * (1. - smoothstep(.012, .012 + px, abs(length(q) - R))) * min(1., .03 / px)); } return s; }
void main(){ vec3 w = vR + cameraPosition, V = -normalize(vR); float d = length(vR);
  if (uIce > .5) {
    float n = texture(uNoise, w.xy * .021).r, g = texture(uNoise, w.xy * .13).g, h = texture(uNoise, w.xy * 1.3).g, far = 1. - smoothstep(25., 110., d); vec3 a = mix(vec3(.13, .19, .21), vec3(.34, .41, .43), smoothstep(.3, .7, n * .6 + g * .4));
    // what the skates have cut: long curved lines, white against the ice, and the snow they have scraped together
    float px = max(fwidth(w.x) + fwidth(w.y), .008); vec2 p = w.xy, q = mat2(.6, .8, -.8, .6) * p; float s = max(max(cut(p, 3.1, px), cut(q + 7., 4.3, px)), max(cut(q.yx, 2.3, px), cut(p.yx + 3., 5.7, px))); a = mix(a, vec3(.60, .64, .67), s * .6 + .22 * smoothstep(.35, .75, h * .5 + g * .5) * far);
    float drift = smoothstep(.56, .68, texture(uNoise, w.xy * .037 + .6).r + (h - .5) * .08); a = mix(a, vec3(.60, .63, .67), drift * .85); noSnow = .9 - drift * .7; vec3 N = normalize(vec3((texture(uNoise, w.xy * .4).ba - .5) * .05, 1.)); outC = finish(lit(a, N, w, V, 1., .55 * (1. - drift), 0.), vR); return;
  }
  vec2 s = (texture(uNoise, w.xy / 6. + uTime * .012).ba + texture(uNoise, w.yx / 9.7 - uTime * .01).ba - 1.) * .05; vec3 N = normalize(vec3(-s, 1.)), R = reflect(-V, N); R.z = abs(R.z); float F = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.), sh = shadow(w, vec3(0, 0, 1));
  vec3 c = mix(vec3(.030, .029, .017) * (uAmbU * 1.6 + uSunC * uSun.z * sh * .8), sky(R), F); vec3 H = normalize(V + uSun); c += uSunC * sh * pow(max(dot(N, H), 0.), 260.) * min(8., 157. * pow(.04 + .96 * pow(1. - max(dot(V, H), 0.), 5.), 2.)); outC = finish(c, vR); }`;
export class Pond {
  constructor(D, year) {
    const m = D.meta; this.year = year; this.dammed = !year || year > 1960; this.z = m.level - (this.dammed ? 0 : .25); this.ring = m.ring; this.m = m; this.a = join16(D.z); this.frozen = false; const X = m.ring.map((q) => q[0]), Y = m.ring.map((q) => q[1]); this.b = [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)];
    this.at = (x, y) => { const [x0, y0, x1, y1] = m.box; if (x < x0 || x > x1 || y < y0 || y > y1) return null; const u = x - x0 - .5, v = y1 - y - .5, c = Math.floor(u), r = Math.floor(v); let s = 0, w = 0; for (let k = 0; k < 4; k++) { const i = c + (k & 1), j = r + (k >> 1); if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue; const z = this.a[j * m.w + i]; if (z === -32768) continue; const q = (k & 1 ? u - c : 1 - u + c) * (k >> 1 ? v - r : 1 - v + r); s += z * q; w += q; } return w > .55 ? s / w / 100 : null; };
    this.at.near = (x, y) => x > m.box[0] - 500 && x < m.box[2] + 500 && y > m.box[1] - 500 && y < m.box[3] + 500; this.at.only = true;
  }
  has(x, y) { const b = this.b; return x > b[0] && x < b[2] && y > b[1] && y < b[3] && inside(this.ring, x, y); }
  // The ground as drawn gets the banks and the bed; the pond of the coarse map goes.
  shape(G, S) { reshape(G, this.at, 2); S.lakes = S.lakes.filter((l) => !l.r.some((q) => this.has(q[0], q[1]))); }
  // The ground to walk on is level with the water. It counts as land, for the days it is frozen; Ground.lake() keeps people off open water.
  after(ground) { const q = ground.m.core, b = this.m.box; ground.pond = this; for (let r = Math.ceil((q.box[3] - b[3]) / q.res); r < (q.box[3] - b[1]) / q.res; r++) for (let c = Math.ceil((b[0] - q.box[0]) / q.res); c < (b[2] - q.box[0]) / q.res; c++) { const z = this.at(q.box[0] + (c + .5) * q.res, q.box[3] - (r + .5) * q.res); if (z !== null) ground.core[r * q.w + c] = Math.round(Math.max(z, this.z) * q.s); } const B = this.b; for (let x = Math.floor(B[0]) + .5; x < B[2]; x++) for (let y = Math.floor(B[1]) + .5; y < B[3]; y++) if (this.has(x, y)) { const k = ground.idx(x, y); if (k >= 0) { ground.land[k >> 3] |= 128 >> (k & 7); ground.solid[k >> 3] &= ~(128 >> (k & 7)); } } }
  build(ground, F) {
    const z = this.z, V = this.ring.map((q) => new T.Vector2(...q)); if (T.ShapeUtils.isClockWise(V)) V.reverse(); const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(V.flatMap((q) => [q.x, q.y, z]), 3)); g.setIndex(T.ShapeUtils.triangulateShape(V, []).flat()); g.computeBoundingSphere(); this.u = { uIce: { value: 0 } };
    scene.add(new T.Mesh(g, mat(/* glsl */`in vec3 position; out vec3 vR; void main(){ vR = position - cameraPosition; gl_Position = project(vR); }`, FS, this.u, { side: T.DoubleSide })));
    if (this.dammed) {
      // a low wall of field stones across the lower end, with a gap that the water runs through
      const P = new Path(this.m.dam), b = new Builder(), r = rng(61), A = {}, top = z + .30; for (let row = 0; row < 5; row++) for (let s = (row % 2) * .3; s < P.L;) { const l = .45 + r() * .55, k = .24 + r() * .06, h = top - 1.36 + row * .28; P.at(Math.min(P.L, s + l / 2), A); const N = P.at(Math.min(P.L, s + l), {}), O = P.at(s, {}), a = Math.atan2(N.y - O.y, N.x - O.x), gap = row === 4 && Math.abs(s + l / 2 - P.L * .55) < .5; if (!gap) { const c = Math.floor(96 + r() * 46); b.color(c << 16 | c - 3 << 8 | c - 12, M.matte).push(A.x, A.y, h, a, (r() - .5) * .07, (r() - .5) * .07).box(0, (r() - .5) * .08, 0, l * .97, .74 - row * .04 + r() * .1, k + .04).pop(); } s += l; }
      bound(prop(b), 700); for (let s = 0; s <= P.L; s += .4) { P.at(s, A); const N = P.at(Math.min(P.L, s + .2), {}), O = P.at(Math.max(0, s - .2), {}), a = Math.atan2(N.y - O.y, N.x - O.x); for (const o of [-.35, 0, .35]) ground.set(A.x - Math.sin(a) * o, A.y + Math.cos(a) * o, top - .02, true); }
    }
    if (!this.year || this.year > 1990) return; const r = rng(1984), old = this.year < 1960, n = this.year === 1984 ? 13 : old ? 8 : 0, C = old ? [[.05, .05, .06], [.12, .07, .04], [.06, .09, .07], [.16, .13, .10], [.10, .03, .03]] : [[.03, .14, .42], [.55, .05, .05], [.62, .38, .03], [.04, .25, .14], [.42, .10, .30], [.55, .55, .52], [.05, .05, .08]], loops = this.m.loops.map((q) => new Path(q, true));
    this.out = Array.from({ length: n }, (_, i) => { const kid = i % 3 === 1, p = loops[i % loops.length], v = kid ? 1.7 + r() * .9 : 2.4 + r() * 1.9; return { p, s: r() * p.L, v, k: kid ? .66 + r() * .16 : .97 + r() * .07, o: (r() - .5) * 1.1, who: +(r() < .5), pace: (.27 + v * .045) * (kid ? 1.25 : 1), at: r(), c: C[Math.floor(r() * C.length)], arms: kid || r() < .4 }; });
    this.sets = ["skater", "skateress"].map((who, k) => { const L = this.out.filter((q) => q.who === k), m = crowd(F, who, L.map((q) => [...q.c, q.arms ? "swing" : "skate", q.pace, q.at])); return { L, m }; });
    // two who watch from the bank
    const W = [[40, .5], [44, .9]].map(([i, t]) => { const q = this.ring[i % this.ring.length]; for (let a = 0; a < 6.3; a += .2) { const x = q[0] + Math.cos(a) * (1.4 + t), y = q[1] + Math.sin(a) * (1.4 + t); if (!this.has(x, y)) return [x, y, a + Math.PI]; } return [q[0], q[1], 0]; }), w = crowd(F, "her", W.map((_, i) => [...C[(i * 3 + 1) % C.length], "stand", .05, i * .4])); W.forEach(([x, y, a], i) => place(w, i, x, y, ground.at(x, y) - .01, a, 1 - i * .06)); w.instanceMatrix.needsUpdate = true; this.sets.push({ L: [], m: w });
    const [x0, y0, x1, y1] = this.b; for (const { m } of this.sets) { m.boundingSphere = new T.Sphere(new T.Vector3((x0 + x1) / 2, (y0 + y1) / 2, z), 95); m.twin.boundingSphere = m.boundingSphere; fine.push([m, 800]); } this.set(false, false, true);
  }
  // `day` and `winter`: whether it is light, and whether it is that season.
  set(day, winter, force) { const ice = !!winter && this.year > 0 && this.year < 1990, on = ice && !!day; this.u.uIce.value = +ice; this.frozen = ice; if (on === this.on && !force) return; this.on = on; for (const { m } of this.sets || []) { m.layers.set(on ? 1 : 5); m.twin.layers.set(on ? 0 : 5); } }
  update(t) {
    if (!this.on) return; const A = {}, B = {}; for (const { L, m } of this.sets) { if (!L.length) continue; L.forEach((q, i) => { const s = q.s + q.v * t; q.p.at(s + 1.6, A); q.p.at(s - 1.6, B); const a = Math.atan2(A.y - B.y, A.x - B.x), o = q.o + .16 * Math.sin((t * q.pace + q.at) * 6.283); place(m, i, (A.x + B.x) / 2 - Math.sin(a) * o, (A.y + B.y) / 2 + Math.cos(a) * o, this.z + .005, a + .1 * Math.cos((t * q.pace + q.at) * 6.283), q.k); }); m.instanceMatrix.needsUpdate = true; }
  }
}
