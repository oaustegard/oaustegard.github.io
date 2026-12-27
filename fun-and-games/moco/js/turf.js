// Blades of grass around the camera. The ground is drawn once from straight above into a small map: its colour, where grass grows, and its height. The blades read
// from that where they stand, how high the land is there and what colour they have. They come in square tiles, in three sizes: many fine blades close by, fewer and wider ones further off.
import * as T from "../vendor/three-lite.js";
import { U, mat } from "./glsl.js";
import { scene, turfU, TOPS } from "./world.js";
import { rng } from "./props.js";
const DEEP = 500, VS = /* glsl */`
in vec4 blade; in float edge; in vec4 cell; uniform sampler2D uTop, uDeep; uniform vec4 uTopB; uniform vec3 uLod; uniform float uPix, uMow; uniform sampler2D uNoise; out vec3 vR; out vec3 vN; out vec4 vC;
void main(){
  // cell: the tile's number, and its corner as seen from the camera (worked out in doubles: a float is 2 mm coarse out here). blade: its place in the tile, a random number, and how far up this corner is; edge: -1 left, 1 right, 0 at the tip. The same tile lies turned in four ways.
  float k = hash(cell.xy + .5), t = blade.w, q = floor(k * 4.); vec2 b = q > 1.5 ? blade.yx : blade.xy; if (mod(q, 2.) > .5) b.x = 1. - b.x; vec2 w = (cell.xy + b) * uLod.x, u = (w - uTopB.xy) * uTopB.z + .5; float r = fract(blade.z + k * 7.13), r2 = fract(r * 17.3 + blade.z * 5.1), r3 = fract(r * 43.7 + .31);
  gl_Position = vec4(0., 0., -2., 1.); vR = vN = vec3(0.); vC = vec4(0.); if (max(abs(u.x - .5), abs(u.y - .5)) > .495) return; vec4 c = textureLod(uTop, u, 0.); if (c.a < .15 + .75 * r2) return;
  vec3 o = vec3(cell.zw + b * uLod.x, uTopB.w - 1. - textureLod(uDeep, u, 0.).r * ${DEEP - 1}. - cameraPosition.z); float d = length(o), lo = uLod.y * (.9 + .2 * r3), hi = uLod.z * (.9 + .2 * r3), grow = smoothstep(lo, lo * 1.15 + .01, d) * (1. - smoothstep(hi * .85, hi, d)); if (grow <= 0.) return;
  float n = textureLod(uNoise, w * .19, 0.).r, m = textureLod(uNoise, w * .023, 0.).r, h = (.026 + .062 * n + .03 * m) * (.6 + .8 * r) * uMow * grow, a = r3 * 6.2832; vec2 dir = vec2(cos(a), sin(a)), across = normalize(vec2(-o.y, o.x)); if (dot(across, dir) < 0.) dir = -dir;
  float gust = textureLod(uNoise, w * .012 - uTime * vec2(.021, .013), 0.).r, sway = (sin(uTime * 2.3 + r * 6.3 + dot(w, vec2(.8, .5))) * .10 + (gust - .45) * 1.3) * h; vec2 bend = (dir * (.25 + .5 * r2) * h + vec2(.83, .55) * sway) * t * t;
  float wide = max(.0032 + .0028 * r2, uPix * d * .62) * (1. - .45 * t); vec3 p = o + vec3(bend + normalize(dir * .5 + across) * edge * wide, h * t * (1. - .12 * t)); vR = p; vN = vec3((dir * (r - .5) * .9 + normalize(o.xy) * -.12) * t, 1.);
  // darker at the root, lighter and yellower at the tip; some blades are dry
  vec3 g = c.rgb * c.rgb; g = mix(g, dot(g, vec3(.4, .5, .1)) * vec3(1.75, 1.5, .72), step(.88, r3) * .65) * mix(vec3(.62, .66, .6), vec3(1.42, 1.36, 1.12), t * (.55 + .45 * r2)) * (.82 + .36 * r); vC = vec4(g, t); gl_Position = project(p);
}`, FS = /* glsl */`in vec3 vR; in vec3 vN; in vec4 vC; void main(){ vec3 w = vR + cameraPosition, v = normalize(vR); vec3 c = lit(vC.rgb, normalize(vN), w, -v, mix(.6, 1., vC.a), 0., 0.); outC = finish(c * (1. + .7 * vC.a * uShadowOn * pow(max(dot(v, uSun), 0.), 5.)), vR); }`;
// size of a tile, blades in it, nearest and farthest distance, corners of a blade
const NEAR = [[1, 420, 0, 7, 5], [2, 460, 7, 18, 3], [4, 620, 18, 40, 3]], SMALL = [[1, 260, 0, 4.5, 5], [2, 300, 4.5, 11, 3], [4, 380, 11, 24, 3]];

export class Turf {
  constructor(small) {
    const L = small ? SMALL : NEAR, size = small ? 384 : 640; this.far = L.at(-1)[3] * 1.1; this.half = this.far + (small ? 5 : 7); this.at = [1e9, 1e9]; this.sig = ""; this.bakes = 0;
    const dt = new T.DepthTexture(size, size, T.FloatType); dt.format = T.DepthFormat; dt.minFilter = dt.magFilter = T.NearestFilter; this.rt = new T.WebGLRenderTarget(size, size, { depthTexture: dt, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false }); this.rt.texture.colorSpace = T.NoColorSpace;
    this.cam = new T.OrthographicCamera(-this.half, this.half, this.half, -this.half, 1, DEEP); this.cam.layers.set(TOPS); const own = this.own = { uTop: { value: this.rt.texture }, uDeep: { value: dt }, uTopB: { value: new T.Vector4() }, uPix: { value: .001 }, uMow: { value: 1 } }, r = rng(91);
    this.lods = L.map(([tile, n, from, to, m]) => {
      const B = [], E = [], ix = []; for (let i = 0; i < n; i++) { const a = [r(), r(), r()], o = i * m; if (m === 5) { for (const [e, t] of [[-1, 0], [1, 0], [-.8, .5], [.8, .5], [0, 1]]) { B.push(...a, t); E.push(e); } ix.push(o, o + 1, o + 3, o, o + 3, o + 2, o + 2, o + 3, o + 4); } else { for (const [e, t] of [[-1, 0], [1, 0], [0, 1]]) { B.push(...a, t); E.push(e); } ix.push(o, o + 1, o + 2); } }
      const most = Math.ceil((2 * (to * 1.1 / tile + 1)) ** 2), g = new T.InstancedBufferGeometry(), cell = new T.InstancedBufferAttribute(new Float32Array(most * 4), 4); cell.setUsage(T.DynamicDrawUsage); g.setAttribute("position", new T.Float32BufferAttribute([0, 0, 0], 3)); g.setAttribute("blade", new T.Float32BufferAttribute(B, 4)); g.setAttribute("edge", new T.Float32BufferAttribute(E, 1)); g.setAttribute("cell", cell); g.setIndex(ix); g.instanceCount = 0;
      const q = new T.Mesh(g, mat(VS, FS, { ...own, uLod: { value: new T.Vector3(tile, from, to) } }, { side: T.DoubleSide })); q.frustumCulled = false; q.matrixAutoUpdate = false; q.visible = false; scene.add(q); return { tile, n, each: ix.length / n, from: from * .9, to: to * 1.1, g, cell, q };
    });
  }
  // p: the camera, clr: how high it is above the ground, z: the ground below it, k: how many of the blades to draw (0 to 1); `sig` changes with whatever changes the look of the ground.
  update(R, p, cam, clr, z, k, sig) {
    const on = k > 0 && clr < this.far * .8 && U.uSnow.value < .5; turfU.uTurf.value.set(this.far, on ? 1 : 0); this.shown = 0; if (!on) { for (const l of this.lods) l.q.visible = false; return; }
    if (sig !== this.sig || Math.hypot(p.x - this.at[0], p.y - this.at[1]) > (this.half - this.far) * .8) { this.sig = sig; this.at = [p.x, p.y]; this.bake(R, p.x, p.y, z + 200); }
    const e = cam.matrixWorld.elements, th = Math.tan(cam.fov * Math.PI / 360), tw = th * cam.aspect, slack = Math.hypot(1, tw); this.own.uPix.value = 2 * th / R.domElement.height; this.own.uMow.value = U.uWinter.value > .5 ? .7 : 1;
    for (const l of this.lods) {
      const s = l.tile, a = l.cell.array, i0 = Math.floor((p.x - l.to) / s), i1 = Math.floor((p.x + l.to) / s), j1 = Math.floor((p.y + l.to) / s); let n = 0;
      for (let j = Math.floor((p.y - l.to) / s); j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = (i + .5) * s - p.x, y = (j + .5) * s - p.y, d = Math.hypot(x, y); if (d - s * .71 > l.to || Math.hypot(d + s * .71, clr + 2) < l.from) continue; const pad = s * .71 + .3 + d * .12, f = -(x * e[8] + y * e[9] - clr * e[10]), g = x * e[0] + y * e[1] - clr * e[2]; if (f < -pad || Math.abs(g) > f * tw + pad * slack) continue; a[4 * n] = i; a[4 * n + 1] = j; a[4 * n + 2] = x - s / 2; a[4 * n + 3] = y - s / 2; n++; }
      l.g.instanceCount = n; l.q.visible = n > 0; l.g.setDrawRange(0, Math.ceil(l.n * k) * l.each); l.cell.clearUpdateRanges(); l.cell.addUpdateRange(0, n * 4); l.cell.needsUpdate = true; this.shown += n * Math.ceil(l.n * k);
    }
  }
  // The map always lies on the same grid of texels, so a blade finds the same ground after the map has moved.
  bake(R, x, y, top) {
    const s = 2 * this.half / this.rt.width; x = Math.round(x / s) * s; y = Math.round(y / s) * s;
    const c = this.cam, was = R.getRenderTarget(), col = R.getClearColor(this.col ||= new T.Color()).clone(), al = R.getClearAlpha(); c.position.set(x, y, top); c.updateMatrixWorld(true); this.own.uTopB.value.set(x, y, 1 / (2 * this.half), top); turfU.uBake.value = 1;
    R.setClearColor(0, 0); R.setRenderTarget(this.rt); R.clear(); R.render(scene, c); turfU.uBake.value = 0; R.setRenderTarget(was); R.setClearColor(col, al); this.bakes++;
  }
}
