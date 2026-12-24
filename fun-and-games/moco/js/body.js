// A whole body for the jointed figures: one mesh of a person that bends at the joints, in place of the pills. The figures still decide where everything goes;
// each frame their parts are read as the bones of the body. The mesh comes from Google's GNM Body model (Apache 2.0), see ../data/NOTICE.
import * as T from "../vendor/three-lite.js";
import { U, mat, depthMat } from "./glsl.js";
import { scene, cast } from "./world.js";
const V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), mix = (a, b, k) => a + (b - a) * k;
export const BONES = ["pelvis", "torso", "head", "upper0", "upper1", "fore0", "fore1", "hand0", "hand1", "thigh0", "thigh1", "shin0", "shin1", "foot0", "foot1"], N = BONES.length;
const UPPER = .28, FORE = .25, PALM = .085, REACH = { road: .33, mtb: .33, ski: .32, board: .33 };       // shoulder to elbow, elbow to wrist, wrist to the middle of the fist; from the elbow of the figure to what it holds
const THIGH = { road: .44, mtb: .44, ski: .43, board: .43 }, NECK = { road: .035, mtb: .045, ski: .05, board: .05 };       // how much closer to the shoulders the head sits than on the pills
const col = (m, i) => V3().setFromMatrixColumn(m, i), square = (o, d, n) => { const x = d.clone().normalize(), y = n.clone().addScaledVector(x, -n.dot(x)).normalize(); return new T.Matrix4().makeBasis(x, y, V3().copy(x).cross(y)).setPosition(o); };
// The bones as matrices, from the parts of a figure that has just been drawn. `toe` is the side a snowboarder faces: for -1 everything is worked out in a mirror.
export function bones(f, kind, toe = 1) {
  const P = f.part, flip = toe < 0 ? f.mirror : null, pos = (m, i = 3) => { const v = col(m, i); return flip ? v.applyMatrix4(flip) : v; }, dir = (m, i) => { const v = col(m, i); return flip ? v.transformDirection(flip) : v; }, M = [];
  const xz = (m) => { const x = dir(m, 0), z = dir(m, 2); return new T.Matrix4().makeBasis(x, V3().copy(z).cross(x), z).setPosition(pos(m)); }, limb = (o, end, front) => { const z = V3().copy(end).sub(o).normalize(), y = front.clone().addScaledVector(z, -front.dot(z)).normalize(); return new T.Matrix4().makeBasis(V3().copy(y).cross(z), y, z).setPosition(o); };
  const hips = P.hips.matrix, tor = P.torso.matrix, hx = dir(hips, 0), pz = dir(hips, 2).multiplyScalar(.35).addScaledVector(dir(tor, 2), .65), px = hx.addScaledVector(pz.normalize(), -hx.dot(pz)).normalize();
  M[0] = new T.Matrix4().makeBasis(px, V3().copy(pz).cross(px), pz).setPosition(pos(hips)); M[1] = xz(tor);
  { const h = P.head.matrix, x = dir(h, 0), z = dir(h, 2); M[2] = new T.Matrix4().makeBasis(x, V3().copy(z).cross(x), z).setPosition(pos(h)); }
  for (const i of [0, 1]) {
    const S = pos(P.upper[i].matrix), F = P.fore[i].matrix, fz = dir(F, 2), grip = pos(F).addScaledVector(fz, REACH[kind]), s = i ? 1 : -1; let hd, th;
    if (kind === "ski") { const p = dir(P.pole[i].matrix, 2); hd = fz.clone().addScaledVector(p, -p.dot(fz)); th = p.negate(); }
    else if (kind === "board") { hd = fz.clone(); hd.z += .1; th = V3(.2, 0, .8); }
    else { const b = P.steer.matrix, at = (x, y, z) => dir(b, 0).multiplyScalar(x).addScaledVector(dir(b, 1), y).addScaledVector(dir(b, 2), z), k = f.pose.tuck; [hd, th] = kind === "road" ? [at(.9, -.1 * s, -.42), at(.34, -.42 * s, .84)] : [at(.86, 0, -.5), at(0, -s, 0)]; }
    const H = square(grip, hd, th), wrist = grip.clone().addScaledVector(col(H, 0), -PALM), d = wrist.clone().sub(S), D = Math.min(d.length(), (UPPER + FORE) * .995); d.normalize(); wrist.copy(S).addScaledVector(d, D);
    const c = (UPPER ** 2 + D * D - FORE ** 2) / (2 * UPPER * D), q = pos(F).sub(S); q.addScaledVector(d, -q.dot(d)).normalize(); const elbow = S.clone().addScaledVector(d, UPPER * c).addScaledVector(q, UPPER * Math.sqrt(Math.max(0, 1 - c * c))), front = V3().copy(wrist).sub(elbow);
    // the elbow is a hinge: both halves of the arm take their front from the plane they bend in
    M[3 + i] = limb(S, elbow, front); M[5 + i] = limb(elbow, wrist, V3().copy(S).sub(elbow)); M[7 + i] = H;
    const A = P.thigh[i].matrix, B = P.shin[i].matrix, hip = pos(A), foot = pos(B), az = dir(A, 2), ay = dir(A, 1), by = dir(B, 1), knee = hip.clone().addScaledVector(az, THIGH[kind]); M[9 + i] = limb(hip, knee, ay); M[11 + i] = limb(knee, foot, by); M[13 + i] = kind === "board" ? xz(P.board.matrix).setPosition(foot) : xz(P.foot[i].matrix);
  }
  return M;
}
// The head sits lower than on the pills, and takes the helmet, the glasses and the hair along. A real face has a nose, so what covers the eyes stands further out.
export function settle(f, kind) {
  const P = f.part, h = P.head.matrix, x = col(h, 0), y = col(h, 1), z = col(h, 2), t = col(P.torso.matrix, 2).multiplyScalar(-NECK[kind]), o = col(h, 3).add(t); f.put(P.head, o, x, y, z); f.put(P.goggles, V3().copy(o).addScaledVector(x, kind === "ski" || kind === "board" ? .013 : .006), x, y, z); f.head.add(t);
}

// ---- the mesh and how it is dressed -------------------------------------------------------------------------------------
const SKIN = /* glsl */`in vec3 position; in vec4 bone, share; uniform mat4 uB[${N}]; uniform float uShape; in vec3 other;
mat4 bend(){ ivec4 b = ivec4(bone + .5); vec4 s = share / (share.x + share.y + share.z + share.w); return uB[b.x] * s.x + uB[b.y] * s.y + uB[b.z] * s.z + uB[b.w] * s.w; }`;
const VS = /* glsl */`${SKIN} in vec4 nrm, kit, tone; in vec2 rest; out vec3 vR, vN; out vec4 vK, vT; out vec2 vP;
void main(){ mat4 m = bend(); vec4 w = modelMatrix * (m * vec4(position + other * uShape, 1.)); vR = w.xyz - cameraPosition; vN = mat3(modelMatrix) * mat3(m) * nrm.xyz; vK = kit; vT = tone; vP = rest; gl_Position = project(vR); }`;
const DVS = /* glsl */`${SKIN} void main(){ vec4 w = modelMatrix * (bend() * vec4(position + other * uShape, 1.)); gl_Position = project(w.xyz - cameraPosition); }`;
// vK: metres down the arm from the shoulder, metres down the leg from the hip, metres above the hip, and inside the hairline. vT: shade of the skin (r), lips (g), brows (b), and what is footwear (a).
const FS = (print) => /* glsl */`in vec3 vR, vN; in vec4 vK, vT; in vec2 vP; uniform vec3 uTop, uTrim, uBand, uLeg, uSkin, uHair, uGlove, uShoe, uSock, uLine; uniform vec4 uCut, uCut2; uniform vec2 uStripe; uniform float uFirst; uniform vec2 uRing[5]; uniform vec3 uRingC[5]; ${print ? "uniform sampler2D uPrint;" : ""}
float edge(float d){ float w = max(fwidth(d), 1e-5); return clamp(d / w + .5, 0., 1.); }
void main(){
  vec3 N = normalize(vN), V = -normalize(vR); if (dot(N, V) < -.05) N = -N; float arm = vK.x, leg = vK.y, up = vK.z, a0 = atan(vP.x, -vP.y); if (uFirst > .5 && up > .3 && arm < .12) discard;
  vec3 a = uSkin * mix(vec3(.62, .5, .46), vec3(1.), vT.r); a = mix(a, uSkin * vec3(.78, .42, .4), vT.g * .7); a = mix(a, uHair, max(edge(vK.w) , vT.b * .75)); float gl = .06, cloth = 0.;
  float side = 1. - smoothstep(.0, .35, abs(abs(a0) - 1.5708) - .32), neck = up + .45 * vP.x - .55 * max(abs(vP.y) - .055, 0.), top = edge(up - uCut2.x) * edge(uCut.w - neck) * edge(uCut.x - arm) * (1. - edge(leg - uCut2.y)), legs = (1. - edge(up - uCut2.x - .02)) * edge(uCut.y - leg) * edge(.1 - arm);
  // the jersey: its main colour, a band across the chest and the arms, sides and cuffs in the trim, the zip and the pockets behind
  vec3 j = uTop; float band = edge(uStripe.y - abs(up - uStripe.x)) * (1. - edge(arm - .03)), cuff = edge(arm - uCut.x + .028) ; { float s = arm > .03 ? abs(arm - .125) - .025 : abs(up - uStripe.x) - uStripe.y; band = arm > .03 && uCut2.w > -.5 ? 0. : edge(-s) * step(.001, uStripe.y); j = mix(j, uLine, edge(.018 - s) * step(.001, uStripe.y) * step(uCut2.w, -.5) * (arm > .03 ? 1. : edge(.0 - arm + .03))); } j = mix(j, uBand, band); ${print ? "{ float q = a0 / 6.2831853; vec2 u = vec2(q - floor(q), 1. - clamp((up - uCut2.x) / (uCut.w - uCut2.x), 0., 1.)); vec2 dx = dFdx(u), dy = dFdy(u); dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5); if (arm < .03) j = lin(textureGrad(uPrint, u, dx, dy).rgb); }" : ""}
  j = mix(j, uTrim, max(cuff, edge(neck - uCut.w + .022) * edge(.05 - arm))); float zip = edge(.0035 - abs(vP.y)) * step(0., vP.x); j = mix(j, vec3(.03), zip * uCut2.z); float pocket = edge(.0025 - abs(up - uCut2.x - .13)) * step(vP.x, -.02) * edge(.13 - abs(vP.y)) + edge(.0022 - abs(abs(vP.y) - .045)) * step(vP.x, -.02) * edge(uCut2.x + .13 - up); j *= 1. - .35 * min(pocket, 1.) * uCut2.z;
  a = mix(a, uLeg, legs); a = mix(a, uTrim, legs * edge(leg - uCut.y + .02) * max(uCut2.w, 0.)); a = mix(a, j, top); cloth = max(top, legs);
  a = mix(a, uSock, edge(leg - uCut.z)); cloth = max(cloth, edge(leg - uCut.z)); float glove = edge(arm - .515); a = mix(a, uGlove, glove); cloth = max(cloth, glove);
  for (int i = 0; i < 5; i++) { float q = edge(arm - uRing[i].x) * edge(uRing[i].y - arm); a = mix(a, uRingC[i], q); cloth = max(cloth, q); }
  float shoe = edge(vT.a - .5); a = mix(a, uShoe, shoe); gl = mix(mix(gl, .0, cloth), .5, shoe);
  float g = texture(uNoise, vP * 1.7 + vK.xz * .9).r; a *= mix(1., .86 + .28 * g, cloth); 
  // skin and thin cloth pick up a soft rim where the surface turns away
  float rim = pow(1. - max(dot(N, V), 0.), 3.); a *= 1. + .25 * rim * (1. - shoe); noSnow = 1.; outC = finish(lit(a, N, vR + cameraPosition, V, .82 + .18 * N.z, gl, 1.), vR); }`;
const lin = (h) => new T.Vector3(...[h >> 16, h >> 8 & 255, h & 255].map((v) => (v / 255) ** 2.2)), made = {};
// The mesh of a kind of figure, fetched once.
export function load(kind, base = "data/") {
  return made[kind] ||= Promise.all([fetch(`${base}${kind}.json`).then((r) => { if (!r.ok) throw new Error(`${kind}.json: HTTP ${r.status}`); return r.json(); }), fetch(`${base}${kind}.bin`).then((r) => { if (!r.ok) throw new Error(`${kind}.bin: HTTP ${r.status}`); return r.arrayBuffer(); })]).then(([meta, buf]) => {
    const g = new T.BufferGeometry(), A = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, f32: Float32Array }; for (const [name, type, size, at, count, norm, scale] of meta.arrays) { let a = new A[type](buf, at, count * size); if (scale) { const f = new Float32Array(a.length); for (let i = 0; i < f.length; i++) f[i] = a[i] * scale; a = f; } if (name === "index") g.setIndex(new T.BufferAttribute(a, 1)); else g.setAttribute(name, new T.BufferAttribute(a, size, norm)); }
    g.boundingSphere = new T.Sphere(V3(), 3); return { geo: g, bind: meta.bind.map((e) => new T.Matrix4().fromArray(e).invert()), kind, tris: meta.tris };
  });
}
// How far each garment reaches: end of the sleeve, end of the shorts, top of the socks, collar | waist, how far the top hangs over the legs, zip and pockets, a trimmed hem.
const CUT = { road: [.2, .3, .72, .575, .06, 9, 1, 1], mtb: [.44, .43, .72, .575, .02, 9, 0, 0], ski: [.52, .8, .8, .62, -.02, 9, 0, -1], board: [.52, .8, .8, .62, -.06, 9, 1, 0] };
export class Body {
  constructor(data, look = {}) {
    const k = data.kind, c = CUT[k], L = { top: 0x1f5f8f, trim: 0x16181c, band: 0xece3cf, legs: 0x16181c, skin: 0xd8a688, hair: 0x2a1c12, glove: 0x17191c, shoe: 0x24272c, sock: 0xf2f0ea, line: 0xb0262a, stripe: [.34, .045], shape: 0, rings: [], sleeve: c[0], ...look }, uni = { uB: { value: Array.from({ length: N }, () => new T.Matrix4()) }, uShape: { value: L.shape }, uFirst: { value: 0 }, uCut: { value: new T.Vector4(L.sleeve, ...c.slice(1, 4)) }, uCut2: { value: new T.Vector4(...c.slice(4)) }, uStripe: { value: new T.Vector2(...L.stripe) } }, R = Array.from({ length: 5 }, (_, i) => L.rings[i] || [9, 9, 0]);
    // rings: up to five bands around the arms, each [from, to, colour] in metres from the shoulder; sleeve: where the sleeves end
    uni.uRing = { value: R.map(([a, b]) => new T.Vector2(a, b)) }; uni.uRingC = { value: R.map((q) => lin(q[2])) };
    for (const [u, n] of [["uTop", "top"], ["uTrim", "trim"], ["uBand", "band"], ["uLeg", "legs"], ["uSkin", "skin"], ["uHair", "hair"], ["uGlove", "glove"], ["uShoe", "shoe"], ["uSock", "sock"], ["uLine", "line"]]) uni[u] = { value: lin(L[n]) }; if (L.print) uni.uPrint = { value: L.print };
    this.uni = uni; this.data = data; this.kind = k; this.B = uni.uB.value; this.mesh = new T.Mesh(data.geo, mat(VS, FS(!!L.print), uni, { side: T.DoubleSide })); this.mesh.matrixAutoUpdate = false; this.mesh.frustumCulled = false; scene.add(cast(this.mesh, depthMat(DVS, uni))); this.mesh.twin.frustumCulled = false; this.show(false);
  }
  show(v) { this.mesh.visible = this.mesh.twin.visible = v; }
  // After the figure has been drawn. The bones are kept relative to the hips, so that they stay exact far from the origin of the map.
  update(f, toe = 1) {
    if (toe < 0) { const n = col(f.part.board.matrix, 1), d = 2 * n.dot(col(f.part.board.matrix, 3)); f.mirror = new T.Matrix4().set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, d * n.x, -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, d * n.y, -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, d * n.z, 0, 0, 0, 1); }
    this.uni.uFirst.value = f.part.head.visible ? 0 : 1; settle(f, this.kind); const O = col(f.part.hips.matrix, 3), M = bones(f, this.kind, toe), back = toe < 0 ? f.mirror : null; for (let i = 0; i < N; i++) { const m = this.B[i].multiplyMatrices(M[i], this.data.bind[i]); if (back) m.premultiply(back); m.elements[12] -= O.x; m.elements[13] -= O.y; m.elements[14] -= O.z; }
    this.mesh.matrix.makeTranslation(O.x, O.y, O.z); this.mesh.matrixWorld.copy(this.mesh.matrix);
  }
}
// The parts of a figure that the body stands in for.
const COVERED = { road: ["foot", "shin", "thigh", "hips", "torso", "upper", "fore", "neck"], mtb: ["foot", "shin", "thigh", "hips", "torso", "upper", "fore"], ski: ["foot", "shin", "thigh", "hips", "torso", "upper", "fore"], board: ["shin", "thigh", "hips", "torso", "upper", "fore"] };
// Gives a figure a body, or one to each of the riders that share its parts: `looks` is how each is dressed. Until the mesh is there, and if it cannot be fetched, the pills are drawn.
export function embody(f, kind, looks = {}, { base, fail } = {}) {
  const draw = f.draw, show = f.show, list = [looks].flat(); let on = false, bodies = null, seen = list.map(() => false);
  f.show = (v) => { on = v; show.call(f, v); if (bodies) { hide(); bodies.forEach((b, i) => b.show(v && seen[i])); } };
  const hide = () => { for (const n of COVERED[kind]) for (const m of [f.part[n] || []].flat()) for (const q of [m, m.twin]) Object.defineProperty(q, "visible", { get: () => false, set() {}, configurable: true }); if (f.pack) f.pack.visible = f.pack.twin.visible = on; };
  f.draw = (...a) => { draw.apply(f, a); if (!bodies) return; const i = f.k || 0, b = bodies[i]; b.update(f, a[4] < 0 && kind === "board" ? -1 : 1); if (!seen[i]) { seen[i] = true; b.show(on); } if (f.pack) { f.pack.matrix.copy(f.part.torso.matrix); f.pack.matrixWorld.copy(f.pack.matrix); } };
  f.none = (i) => { if (bodies) { seen[i] = false; bodies[i].show(false); } }; on = [f.part.head].flat()[0].visible;
  f.ready = load(kind, base).then((d) => { bodies = f.bodies = list.map((l) => new Body(d, l)); if (kind === "mtb" && f.make) f.pack = pack(f); hide(); return f; }, (e) => { fail?.(e); return f; }); return f;
}
const pack = (f) => f.make((b) => b.color(0x23272d).loft([[.0, .09, .045], [.05, .125, .085], [.3, .125, .09], [.42, .09, .05]].map(([z, x, y]) => Array.from({ length: 14 }, (_, i) => [Math.cos(i / 14 * 6.2832) * x, -.17 - .03 * z + Math.sin(i / 14 * 6.2832) * y, z + .02])), { close: true }));
