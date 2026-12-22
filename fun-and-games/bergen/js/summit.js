// The top of Håøy: flagpole, survey pillar, the stone with the name plate, and people out walking. Positions of the first three are read off the laser survey.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { scene, cast } from "./world.js";
import { Builder, M, lines, lineMat } from "./build.js";
import { Path } from "./data.js";
import { instanced, place, prop, bound, rng } from "./props.js";
import { signMesh } from "./movers.js";
const ring = (x, y, z, rx, ry, k = 8) => Array.from({ length: k }, (_, i) => [x + Math.cos(i / k * 6.2832) * rx, y + Math.sin(i / k * 6.2832) * ry, z]);

// A person in walking clothes facing +x, 1.8 m tall: "walk", "stand" (looking at a phone), "photo" (arms up) or "sit" (seat at z = 0).
function hiker(how, { hat = 0x7a2024, pack = 0x24426b, legs = 0x4a4a40 } = {}) {
  const b = new Builder(), sit = how === "sit", dz = sit ? -.86 : 0; b.push(0, 0, dz);
  if (sit) { b.color(legs); for (const s of [.1, -.1]) b.tube([0, s, .93], [.46, s * 1.3, .95], .085, .07, 6).tube([.46, s * 1.3, .95], [.52, s * 1.3, .5], .065, .05, 6, true); b.color(0x2c2620); for (const s of [.1, -.1]) b.box(.58, s * 1.3, .42, .28, .1, .1); }
  else for (const [s, k] of [[.095, M.legA], [-.095, M.legB]]) { const c = how === "walk" ? k : M.matte, f = how === "walk" ? 0 : s > 0 ? .13 : -.1; b.color(legs, c).tube([0, s, .9], [f * .55 + .03, s, .48], .095, .072, 7).tube([f * .55 + .03, s, .48], [f, s, .08], .072, .055, 7); b.color(0x2c2620, c).box(f + .05, s, 0, .29, .11, .11); }
  b.color(0xffffff, M.tint).loft([ring(0, 0, .84, .16, .21), ring(0, 0, 1.12, .165, .235), ring(0, 0, 1.4, .155, .245), ring(0, 0, 1.53, .08, .1)], { close: true });
  const arm = (s, elbow, hand) => { b.color(0xffffff, M.tint).tube([0, s * .25, 1.43], elbow, .062, .055, 6).tube(elbow, hand, .052, .045, 6); b.color(0xd2a283).tube(hand, [hand[0] + .06, hand[1], hand[2]], .04, .02, 5, true); };
  if (how === "stand") { arm(1, [.1, .3, 1.16], [.34, .1, 1.2]); arm(-1, [.1, -.3, 1.16], [.34, -.08, 1.2]); b.color(0x14161a, M.gloss).box(.43, .01, 1.19, .09, .15, .02); }
  else if (how === "photo") { arm(1, [.2, .27, 1.34], [.36, .08, 1.57]); arm(-1, [.2, -.27, 1.34], [.36, -.08, 1.57]); b.color(0x14161a, M.gloss).box(.44, 0, 1.55, .02, .16, .09); }
  else if (sit) { arm(1, [.12, .3, 1.16], [.38, .14, 1.06]); arm(-1, [.12, -.3, 1.16], [.38, -.14, 1.06]); }
  else { arm(1, [-.02, .31, 1.17], [.14, .3, .97]); arm(-1, [.03, -.31, 1.17], [.2, -.3, .99]); }
  b.color(0xd9a98a).loft([ring(.01, 0, 1.5, .06, .06, 7), ring(.02, 0, 1.58, .098, .085, 7), ring(.02, 0, 1.68, .112, .095, 7), ring(.01, 0, 1.76, .09, .08, 7)], { close: true });
  b.color(hat).loft([ring(-.005, 0, 1.68, .122, .108, 8), ring(-.01, 0, 1.76, .112, .098, 8), ring(-.01, 0, 1.82, .05, .045, 8)], { close: true }).color(hat).tube([-.01, 0, 1.815], [-.01, 0, 1.84], .05, .01, 6, true);
  b.color(pack).loft([ring(-.24, 0, 1.0, .12, .16), ring(-.27, 0, 1.18, .15, .18), ring(-.25, 0, 1.45, .12, .16), ring(-.22, 0, 1.53, .04, .08)], { close: true }); b.color(0xc8581c).box(-.4, 0, 1.2, .03, .2, .12);
  b.pop(); return b.geo();
}

// The flag, 16 by 22, flying from the halyard. uHoist: 0 at the foot of the pole, 1 at the top.
const FVS = /* glsl */`in vec3 position; out vec3 vR; out vec2 vU; uniform vec3 uTopP, uFoot; uniform vec4 uFly;
void main(){ float u = position.x, v = position.y, L = uFly.w, H = L * 16. / 22., g = uTime * 5.2; vec3 q = uTopP; q.z = mix(uFoot.z + H + .3, uTopP.z, uFly.z) - (1. - v) * H; q.xy = mix(uFoot.xy, uTopP.xy, clamp((q.z - uFoot.z) / (uTopP.z - uFoot.z), 0., 1.));
  vec2 d = uFly.xy, n = vec2(-d.y, d.x); float a = .055 + .16 * u, w = sin(u * 7.4 - g + v * .9) * a + sin(u * 13. - g * 1.7 + v * 2.) * a * .3; w *= smoothstep(0., .22, u); q.xy += d * u * L * .95 + n * w; q.z -= u * u * L * .10 + .05 * u * sin(g * .6 + u * 3.); vU = vec2(u, v); vR = q - cameraPosition; gl_Position = project(vR); }`;
const FFS = /* glsl */`in vec3 vR; in vec2 vU;
void main(){ vec3 N = normalize(cross(dFdx(vR), dFdy(vR))), V = -normalize(vR); if (dot(N, V) < 0.) N = -N; vec2 p = vU * vec2(22., 16.), f = max(fwidth(p), 1e-3); vec2 c = abs(p - vec2(8., 8.)); float wh = max(clamp((2. - c.x) / f.x + .5, 0., 1.), clamp((2. - c.y) / f.y + .5, 0., 1.)), bl = max(clamp((1. - c.x) / f.x + .5, 0., 1.), clamp((1. - c.y) / f.y + .5, 0., 1.));
  vec3 a = mix(mix(vec3(.49, .008, .027), vec3(.82), wh), vec3(.004, .015, .105), bl), w = vR + cameraPosition; outC = finish(lit(a, N, w, V, .95, 0., 5.) + a * uSunC * max(dot(-N, uSun), 0.) * .3 * cloudShade(w), vR); }`;
function flag(P) {
  const nx = 26, ny = 8, p = [], ix = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { p.push(i / nx, j / ny, 0); if (i && j) { const o = j * (nx + 1) + i; ix.push(o - nx - 2, o - nx - 1, o, o - nx - 2, o, o - 1); } }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); const u = { uTopP: { value: new T.Vector3(...P.top) }, uFoot: { value: new T.Vector3(...P.foot) }, uFly: { value: new T.Vector4(.86, .51, 1, P.long) } };
  const m = new T.Mesh(g, mat(FVS, FFS, u, { side: T.DoubleSide })); m.frustumCulled = false; m.layers.set(1); scene.add(m); cast(m, depthMat(FVS, u, "in vec3 vR; in vec2 vU; void main(){}")); return { set(h) { m.visible = h > 0; if (m.twin) m.twin.visible = h > 0; u.uFly.value.z = h; } };
}

export function summit(H, ground) {
  const [px, py, z0, z1] = H.pole, [ax, ay, bx, by] = H.yard, zy = z1 - .08, b = new Builder(), right = [.94, -.335], on = (s, t = 0) => [px + right[0] * s - right[1] * t, py + right[1] * s + right[0] * t];
  // the pole stands in two rusty steel posts bolted to a ledge, with a brace to the rock behind
  b.color(0xe2e5e1, M.gloss).tube([px, py, z0 - .5], [px, py, z0 + 4.7], .078, .074, 12).tube([px, py, z0 + 4.7], [px, py, z1], .062, .058, 12, true); b.color(0xc6ccca, M.matte).tube([ax, ay, zy], [bx, by, zy], .042, .042, 10, true).tube([bx, by, zy], [ax, ay, zy], .042, .042, 10, true);
  for (const s of [.12, .5, .88]) { const x = ax + (bx - ax) * s, y = ay + (by - ay) * s; b.tube([x, y, zy], [x, y, zy - .1], .012, .012, 5); } b.color(0x9aa0a4).tube([bx, by, zy], [bx, by, zy - .16], .02, .02, 5);
  b.color(0x5e2a20); for (const s of [-.17, .17]) { const q = on(s); b.push(q[0], q[1], z0 - .5, Math.atan2(right[1], right[0])).box(0, 0, 0, .07, .16, 1.62).pop(); } { const p = on(.2, .02), q = on(1.35, .3); b.tube([...p, z0 + 1.02], [...q, z0 + .28], .04, .04, 4).tube([...on(-.4, .1), z0 + .02], [...on(.8, .1), z0 + .04], .05, .05, 4); } b.color(0xc9ccca, M.gloss); for (const z of [.25, .85]) b.tube([...on(-.22), z0 + z], [...on(.22), z0 + z], .018, .018, 5, true);
  // concrete survey pillar, tapering
  const [qx, qy, qz, qh] = H.pillar; b.color(0x857f70, M.plaster).tube([qx, qy, qz - .5], [qx, qy, qz + qh - .02], .2, .15, 14).color(0x958f80, M.plaster).tube([qx, qy, qz + qh - .02], [qx, qy, qz + qh], .15, .135, 14, true);
  // mortared stone with a plate that gives the name and height
  const [sx, sy, sz, sh] = H.stone, r = rng(8), face = Math.atan2(-right[0], right[1]), F = [Math.cos(face), Math.sin(face)], G = [-F[1], F[0]], lay = (z, w, d, j) => Array.from({ length: 12 }, (_, i) => { const t = i / 12 * 6.2832, c = Math.cos(t), s = Math.sin(t), k = 1 / Math.max(Math.abs(c), Math.abs(s)) ** .8, u = c * k * d + (r() - .5) * j, v = s * k * w + (r() - .5) * j; return [sx + F[0] * u + G[0] * v, sy + F[1] * u + G[1] * v, z]; });
  b.color(0x8b867b, M.stone); const L = [[-.45, .46, .4, .1], [.05, .42, .36, .08], [.3, .37, .32, .06], [.36, .4, .34, .05], [sh - .04, .39, .33, .04], [sh, .33, .28, .06]].map(([z, w, d, j]) => lay(sz + z, w, d, j)); b.loft(L, { close: true, flat: true }); { const c = L.at(-1); for (let i = 1; i < 11; i++) b.tri(c[0], c[i], c[i + 1]); }
  const m = prop(b); bound(m, 1500); const pl = Object.assign(document.createElement("canvas"), { width: 256, height: 112 }), x = pl.getContext("2d"); x.fillStyle = "#1d3a31"; x.fillRect(0, 0, 256, 112); x.fillStyle = "#e9ece6"; x.textAlign = "center"; x.font = "600 40px ui-sans-serif, system-ui, sans-serif"; x.fillText("Håøytoppen", 128, 49, 236); x.fillText("171 moh.", 128, 95, 200); const tx = new T.CanvasTexture(pl); tx.colorSpace = T.NoColorSpace; tx.generateMipmaps = true; tx.minFilter = T.LinearMipmapLinearFilter;
  signMesh(scene, tx, sx + F[0] * .375 + G[0] * .2, sy + F[1] * .375 + G[1] * .2, sz + sh - .17, .34, .15, face, 0);
  const foot = [px + right[0] * .1, py + right[1] * .1, z0 + 1.25]; scene.add(lines([[[bx, by, zy - .16], foot]], lineMat([.55, .55, .52], .8, 60)));
  const fl = flag({ top: [bx, by, zy - .22], foot, long: 2.2 });
  // people at the top, and others on the path from the car park
  const still = [["stand", -3610.05, 17111.5, 2.8, [.03, .16, .46], { legs: 0x3d3b33 }], ["sit", -3606.3, 17108.9, -.75, [.5, .10, .05], { hat: 0xd8d2c4, pack: 0x3c4a32 }], ["sit", -3605.75, 17109.55, -.6, [.62, .42, .05], { hat: 0x274a3a, pack: 0x6b2f2a }], ["photo", -3605.4, 17112.6, 1.35, [.05, .24, .16], { hat: 0x2a2f3a, pack: 0x8a4a1e }], ["stand", -3602.9, 17106.4, 2.5, [.33, .06, .22], { hat: 0xe0dccf, pack: 0x20262e }]];
  const all = still.map(([how, X, Y, a, c, o], i) => { const q = instanced(hiker(how, o), 1, () => [...c, i * .3]); place(q, 0, X, Y, ground.at(X, Y) + (how === "sit" ? .04 : -.02), a, .96 + (i % 3) * .03); q.instanceMatrix.needsUpdate = true; bound(q, 700); return q; });
  const path = new Path(H.trail.map(([X, Y]) => [X, Y, ground.at(X, Y)])), N = 14, J = [[.03, .2, .5], [.55, .06, .05], [.6, .4, .04], [.05, .22, .12], [.03, .03, .035], [.4, .12, .35], [.1, .3, .4]], go = [hiker("walk", { hat: 0x23303c, pack: 0x7a2f22 }), hiker("walk", { hat: 0xc9b48a, pack: 0x2c4a3a, legs: 0x23262b })].map((g, k) => instanced(g, N / 2, (i) => [...J[(i * 2 + k * 3) % 7], (i * .37 + k * .19) % 1])), A = {}, B = {}, R = rng(12), W = Array.from({ length: N }, (_, i) => ({ s: (i + R() * .7) / N * 2 * path.L, v: .95 + R() * .35, o: (R() - .5) * .6 })); let out = null;
  return { trail: path, set(day, hoist) { fl.set(hoist); if (day !== out) { out = day; for (const q of [...all, ...go]) { q.layers.set(day ? 1 : 5); if (q.twin) q.twin.layers.set(day ? 0 : 5); } } },
    update(t) { if (!out) return; const T2 = 2 * path.L; W.forEach((q, i) => { const u = (((q.s + q.v * t) % T2) + T2) % T2, back = u > path.L, s = back ? T2 - u : u; path.at(Math.min(path.L, s + .4), A); path.at(Math.max(0, s - .4), B); const a = Math.atan2(A.y - B.y, A.x - B.x), X = (A.x + B.x) / 2 + Math.sin(a) * q.o, Y = (A.y + B.y) / 2 - Math.cos(a) * q.o; place(go[i % 2], i >> 1, X, Y, ground.at(X, Y), a + (back ? Math.PI : 0), .94 + (i % 5) * .025); }); for (const m of go) m.instanceMatrix.needsUpdate = true; } };
}
