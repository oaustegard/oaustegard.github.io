// The top of Håøy: flagpole, survey pillar, the stone with the name plate, and people out walking. Positions of the first three are read off the laser survey.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { scene, cast } from "./world.js";
import { Builder, M, lines, lineMat } from "./build.js";
import { Path } from "./data.js";
import { crowd, trio } from "./folk.js";
import { place, prop, bound, rng } from "./props.js";
import { signMesh } from "./movers.js";
const ring = (x, y, z, rx, ry, k = 8) => Array.from({ length: k }, (_, i) => [x + Math.cos(i / k * 6.2832) * rx, y + Math.sin(i / k * 6.2832) * ry, z]);

// The pennant (vimpel): red, white, blue, white and red along its length, narrower towards the end. Unlike the flag it may fly day and night, so mountain tops and cabins use it. uFly.z: 0 at the foot of the pole, 1 at the top.
const FVS = /* glsl */`in vec3 position; out vec3 vR; out vec2 vU; uniform vec3 uTopP, uFoot; uniform vec4 uFly;
void main(){ float u = position.x, v = position.y, L = uFly.w, H = L * .19, g = uTime * 5.2; vec3 q = uTopP; q.z = mix(uFoot.z + H + .3, uTopP.z, uFly.z) - H * .5; q.xy = mix(uFoot.xy, uTopP.xy, clamp((q.z - uFoot.z) / (uTopP.z - uFoot.z), 0., 1.));
  vec2 d = uFly.xy, n = vec2(-d.y, d.x); q.z += (v - .5) * H * mix(1., .42, u); float a = .05 + .15 * u, w = sin(u * 9.4 - g + v * .5) * a + sin(u * 17. - g * 1.7 + v) * a * .3; w *= smoothstep(0., .22, u); q.xy += d * u * L * .95 + n * w; q.z -= u * u * L * .17 + .05 * u * sin(g * .6 + u * 3.); vU = vec2(u, v); vR = q - cameraPosition; gl_Position = project(vR); }`;
const FFS = /* glsl */`in vec3 vR; in vec2 vU;
void main(){ vec3 N = normalize(cross(dFdx(vR), dFdy(vR))), V = -normalize(vR); if (dot(N, V) < 0.) N = -N; float c = abs(vU.y - .5), f = max(fwidth(vU.y), 1e-3), wh = clamp((.2 - c) / f + .5, 0., 1.), bl = clamp((.1 - c) / f + .5, 0., 1.);
  vec3 a = mix(mix(vec3(.49, .008, .027), vec3(.82), wh), vec3(.004, .015, .105), bl), w = vR + cameraPosition; outC = finish(lit(a, N, w, V, .95, 0., 5.) + a * uSunC * max(dot(-N, uSun), 0.) * .3 * cloudShade(w), vR); }`;
function flag(P) {
  const nx = 26, ny = 8, p = [], ix = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { p.push(i / nx, j / ny, 0); if (i && j) { const o = j * (nx + 1) + i; ix.push(o - nx - 2, o - nx - 1, o, o - nx - 2, o, o - 1); } }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); const u = { uTopP: { value: new T.Vector3(...P.top) }, uFoot: { value: new T.Vector3(...P.foot) }, uFly: { value: new T.Vector4(.86, .51, 1, P.long) } };
  const m = new T.Mesh(g, mat(FVS, FFS, u, { side: T.DoubleSide })); m.frustumCulled = false; m.layers.set(1); scene.add(m); cast(m, depthMat(FVS, u, "in vec3 vR; in vec2 vU; void main(){}")); return { set(h) { m.visible = h > 0; if (m.twin) m.twin.visible = h > 0; u.uFly.value.z = h; } };
}

export function summit(H, ground, F0, year) {
  const [px, py, z0, z1] = H.pole, [ax, ay, bx, by] = H.yard, zy = z1 - .08, b = new Builder(), right = [.94, -.335], on = (s, t = 0) => [px + right[0] * s - right[1] * t, py + right[1] * s + right[0] * t];
  // the pole stands in two rusty steel posts bolted to a ledge, with a brace to the rock behind
  b.color(0xe2e5e1, M.gloss).tube([px, py, z0 - .5], [px, py, z0 + 4.7], .078, .074, 12).tube([px, py, z0 + 4.7], [px, py, z1], .062, .058, 12, true); b.color(0xc6ccca, M.matte).tube([ax, ay, zy], [bx, by, zy], .042, .042, 10, true).tube([bx, by, zy], [ax, ay, zy], .042, .042, 10, true);
  for (const s of [.12, .5, .88]) { const x = ax + (bx - ax) * s, y = ay + (by - ay) * s; b.tube([x, y, zy], [x, y, zy - .1], .012, .012, 5); } b.color(0x9aa0a4).tube([bx, by, zy], [bx, by, zy - .16], .02, .02, 5);
  b.color(0x5e2a20); for (const s of [-.17, .17]) { const q = on(s); b.push(q[0], q[1], z0 - .5, Math.atan2(right[1], right[0])).box(0, 0, 0, .07, .16, 1.62).pop(); } { const p = on(.2, .02), q = on(1.35, .3); b.tube([...p, z0 + 1.02], [...q, z0 + .28], .04, .04, 4).tube([...on(-.4, .1), z0 + .02], [...on(.8, .1), z0 + .04], .05, .05, 4); } b.color(0xc9ccca, M.gloss); for (const z of [.25, .85]) b.tube([...on(-.22), z0 + z], [...on(.22), z0 + z], .018, .018, 5, true);
  // concrete survey pillar, tapering, painted in bands
  const [qx, qy, qz, qh] = H.pillar; { const w = (z) => .2 - .05 * (z + .5) / (qh + .48); for (const [u, v, c] of [[-.5, .4, 0xaba99f], [.4, .68, 0x5d4d45], [.68, .95, 0xb9b8ae], [.95, qh - .02, 0x575047]]) b.color(c, M.plaster).tube([qx, qy, qz + u], [qx, qy, qz + v], w(u), w(v), 18); } b.color(0x6a6458, M.plaster).tube([qx, qy, qz + qh - .02], [qx, qy, qz + qh], .15, .135, 14, true);
  // mortared stone with a plate that gives the name and height
  const [sx, sy, sz, sh] = H.stone, r = rng(8), face = Math.atan2(-right[0], right[1]), F = [Math.cos(face), Math.sin(face)], G = [-F[1], F[0]], lay = (z, w, d, j) => Array.from({ length: 12 }, (_, i) => { const t = i / 12 * 6.2832, c = Math.cos(t), s = Math.sin(t), k = 1 / Math.max(Math.abs(c), Math.abs(s)) ** .8, u = c * k * d + (r() - .5) * j, v = s * k * w + (r() - .5) * j; return [sx + F[0] * u + G[0] * v, sy + F[1] * u + G[1] * v, z]; });
  b.color(0x8b867b, M.stone); const L = [[-.45, .46, .4, .1], [.05, .42, .36, .08], [.3, .37, .32, .06], [.36, .4, .34, .05], [sh - .04, .39, .33, .04], [sh, .33, .28, .06]].map(([z, w, d, j]) => lay(sz + z, w, d, j)); b.loft(L, { close: true, flat: true }); { const c = L.at(-1); for (let i = 1; i < 11; i++) b.tri(c[0], c[i], c[i + 1]); }
  const m = prop(b); bound(m, 1500); const pl = Object.assign(document.createElement("canvas"), { width: 256, height: 112 }), x = pl.getContext("2d"); x.fillStyle = "#1d3a31"; x.fillRect(0, 0, 256, 112); x.fillStyle = "#e9ece6"; x.textAlign = "center"; x.font = "600 40px ui-sans-serif, system-ui, sans-serif"; x.fillText("Håøytoppen", 128, 49, 236); x.fillText("171 moh.", 128, 95, 200); const tx = new T.CanvasTexture(pl); tx.colorSpace = T.NoColorSpace; tx.generateMipmaps = true; tx.minFilter = T.LinearMipmapLinearFilter;
  signMesh(scene, tx, sx + F[0] * .375 + G[0] * .2, sy + F[1] * .375 + G[1] * .2, sz + sh - .17, .34, .15, face, 0);
  const foot = [px + right[0] * .1, py + right[1] * .1, z0 + 1.25]; scene.add(lines([[[bx, by, zy - .16], foot]], lineMat([.55, .55, .52], .8, 60)));
  const fl = flag({ top: [bx, by, zy - .22], foot, long: 3 });
  // people at the top, and others on the path from the car park
  const J = [[.03, .2, .5], [.55, .06, .05], [.6, .4, .04], [.05, .22, .12], [.03, .03, .035], [.4, .12, .35], [.1, .3, .4]], N = 14, R = rng(12), path = new Path(H.trail.map(([X, Y]) => [X, Y, ground.at(X, Y)])), W = Array.from({ length: N }, (_, i) => ({ s: (i + R() * .7) / N * 2 * path.L, v: .95 + R() * .35, o: (R() - .5) * .6, k: .94 + (i % 5) * .025 }));
  const still = [["him", "phone", -3610.05, 17111.5, 2.8, [.03, .16, .46]], ["her", "stand", -3606.3, 17108.9, -.75, [.5, .10, .05]], ["him", "stand", -3605.75, 17109.55, -.6, [.62, .42, .05]], ["her", "photo", -3605.4, 17112.6, 1.35, [.05, .24, .16]], ["her", "phone", -3602.9, 17106.4, 2.5, [.33, .06, .22]]];
  const all = still.map(([who, clip, X, Y, a, c], i) => { const q = crowd(F0, who, [[...c, clip, .06, i * .3]]); place(q, 0, X, Y, ground.at(X, Y) - .01, a, .97 + (i % 3) * .03); q.instanceMatrix.needsUpdate = true; bound(q, 700); return q; });
  const go = ["him", "her"].map((who, k) => crowd(F0, who, W.filter((_, i) => i % 2 === k).map((q, i) => [...J[(i * 2 + k * 3) % 7], "walk", q.v / q.k, i * .37 % 1]))), A = {}, B = {}; let out = null, warm = null, three = null, asked = false;
  // In summer three people rest here, after a photograph from August 2019: a man on the stone and two young people in front of him. The others make room.
  const north = [Math.cos(1.86), Math.sin(1.86)], place3 = () => { const o = [[-3609.83, 17113.7, 1.86, 1], [-3608.89, 17114.12, 2.02, .905], [sx + north[0] * .02, sy + north[1] * .02, 1.95, .99]]; three.forEach((q, i) => { const [X, Y, a, k] = o[i]; place(q, 0, X, Y, i < 2 ? ground.at(X, Y) - .015 : sz + sh - .62 * k, a, k); q.instanceMatrix.needsUpdate = true; bound(q, 700); }); };
  const seen = (q, v) => { q.layers.set(v ? 1 : 5); if (q.twin) q.twin.layers.set(v ? 0 : 5); }, show = () => { const v = !!(out && warm && three); all.forEach((q, i) => seen(q, out && !(v && i !== 3))); for (const q of go) seen(q, out); for (const q of three || []) seen(q, v); };
  fl.set(1); return { trail: path, set(day, summer) { day = !!day; summer = !!summer && !year; if (day === out && summer === warm) return; out = day; warm = summer; show(); if (warm && !asked) { asked = true; trio().then((L) => { three = L; place3(); for (const q of L) { m.parent.add(q); m.twin.parent.add(q.twin); } show(); }, () => { asked = false; }); } },
    update(t) { if (!out) return; const T2 = 2 * path.L; W.forEach((q, i) => { const u = (((q.s + q.v * t) % T2) + T2) % T2, back = u > path.L, s = back ? T2 - u : u; path.at(Math.min(path.L, s + .4), A); path.at(Math.max(0, s - .4), B); const a = Math.atan2(A.y - B.y, A.x - B.x), X = (A.x + B.x) / 2 + Math.sin(a) * q.o, Y = (A.y + B.y) / 2 - Math.cos(a) * q.o; place(go[i % 2], i >> 1, X, Y, ground.at(X, Y), a + (back ? Math.PI : 0), q.k); }); for (const m of go) m.instanceMatrix.needsUpdate = true; } };
}
