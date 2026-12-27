// Sun position over Bethesda, or wherever here() puts it, an atmosphere computed on the CPU into a small lookup texture, clouds, exposure.
import * as T from "../vendor/three-lite.js";
import { U, mat } from "./glsl.js";
let LAT = 38.98 * Math.PI / 180, LON = -77.1;
export function here(lat, lon) { LAT = lat * Math.PI / 180; LON = lon; }
// Direction to the sun in scene axes (x east, y north, z up) for a UTC time.
// Norwegian flags go up at 8, from November to February at 9, and come down at sunset, at 21 at the latest. Here they also wait for sunrise.
// Returns 0 when the flag is down, 1 when it flies, and values between while it is on its way, which takes about four minutes.
const EASTERN = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", month: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
export function flagTime(date) { const p = Object.fromEntries(EASTERN.formatToParts(date).map((x) => [x.type, +x.value])), h = p.hour + p.minute / 60, from = p.month > 10 || p.month < 3 ? 9 : 8; return Math.max(0, Math.min(1, (h - from) * 15 + .25, (21 - h) * 15, (sunDir(date)[2] + .0145) / .007)) * (h >= from ? 1 : 0); }
export function sunDir(date) {
  const d = date.getTime() / 864e5 - 10957.5, r = Math.PI / 180, g = (357.529 + .98560028 * d) * r, L = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = (23.439 - 3.6e-7 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), H = ((280.46061837 + 360.98564736629 * d + LON) * r - ra);
  const el = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(LAT) - Math.sin(LAT) * Math.cos(H));
  return [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
}
const R0 = 6371e3, R1 = 6431e3, BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [.65e-6, 1.88e-6, .085e-6], BM = 6e-6, HR = 8000, HM = 1200, E0 = 20, W = 64, H = 48;
const exit = (h, mu, R) => { const r = R0 + h, b = r * mu, q = b * b - r * r + R * R; return q < 0 ? -1 : -b + Math.sqrt(q); };
function trans(h, mu, out) {   // transmittance from height h along a ray with zenith cosine mu to space, 0 when the ground is in the way
  const r = R0 + h; if (mu < 0 && r * r * (1 - mu * mu) < R0 * R0) { out[0] = out[1] = out[2] = 0; return out; }
  const L = exit(h, mu, R1), n = 10; let dr = 0, dm = 0, dz = 0; for (let i = 0; i < n; i++) { const t = L * ((i + .5) / n) ** 2, w = L * ((i + 1) ** 2 - i * i) / (n * n), z = Math.sqrt(r * r + t * t + 2 * r * mu * t) - R0; dr += w * Math.exp(-z / HR); dm += w * Math.exp(-z / HM); dz += w * Math.max(0, 1 - Math.abs(z - 25e3) / 15e3); }
  for (let k = 0; k < 3; k++) out[k] = Math.exp(-(BR[k] * dr + BM * 1.1 * dm + BO[k] * dz)); return out;
}
const lut = new Float32Array(W * H * 3), half = new Uint16Array(W * H * 4), tex = new T.DataTexture(half, W, H, T.RGBAFormat, T.HalfFloatType);
tex.minFilter = tex.magFilter = T.LinearFilter; tex.needsUpdate = true; U.uSky.value = tex;
function atmosphere(sz) {
  const n = 14, sv = Math.sqrt(1 - sz * sz), tr = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const el = (j / (H - 1)) ** 2 * Math.PI / 2, mu = Math.sin(Math.max(el, .002)), cv = Math.sqrt(1 - mu * mu), L = exit(50, mu, R1), S = [], M = [];
    // light reaching each step does not depend much on azimuth near the ground: compute it with the true position per azimuth
    for (let i = 0; i < W; i++) {
      const a = (i / (W - 1)) ** 2 * Math.PI, c = mu * sz + cv * sv * Math.cos(a), pr = 3 / (16 * Math.PI) * (1 + c * c), g = .78, pm = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + c * c)) / ((2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5);
      let o0 = 0, o1 = 0, o2 = 0, dr = 0, dm = 0;
      for (let k = 0; k < n; k++) {
        const t = L * ((k + .5) / n) ** 2, w = L * ((k + 1) ** 2 - k * k) / (n * n), x = t * cv * Math.cos(a), y = t * cv * Math.sin(a), z = R0 + 50 + t * mu, r = Math.sqrt(x * x + y * y + z * z), h = r - R0, er = Math.exp(-h / HR), em = Math.exp(-h / HM), m = (x * sv + z * sz) / r;
        dr += w * er; dm += w * em; trans(h, m, tr);
        const ms = .06 * Math.max(0, Math.min(1, m * 2.5 + .35));   // crude stand-in for light scattered more than once
        for (let q = 0; q < 3; q++) { const v = Math.exp(-(BR[q] * dr + BM * 1.1 * dm)) * w * E0 * (tr[q] * (BR[q] * er * pr + BM * em * pm) + ms * (BR[q] * er + BM * em)); q === 0 ? o0 += v : q === 1 ? o1 += v : o2 += v; }
      }
      const p = (j * W + i) * 3; lut[p] = o0; lut[p + 1] = o1; lut[p + 2] = o2;
    }
  }
}
const lum = (c) => c[0] * .2126 + c[1] * .7152 + c[2] * .0722, sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export const NIGHT = [.0035, .0055, .011];
export function setSky(dir, weather, cloud = .55, mist = 0) {   // weather: 0 fair, 1 overcast, 2 rain, 3 snow; cloud: how much of a fair sky; mist: 0 to 1
  const [sx, sy, sz] = dir; atmosphere(sz); const cov = weather === 0 ? 0 : weather === 1 ? .88 : 1, tr = trans(0, sz, [0, 0, 0]);
  let avg = [0, 0, 0], n = 0; for (let j = 0; j < H; j++) { const el = (j / (H - 1)) ** 2 * Math.PI / 2, w = Math.cos(el) * j; for (let i = 0; i < W; i++) { const p = (j * W + i) * 3, u = w * i; for (let k = 0; k < 3; k++) avg[k] += lut[p + k] * u; n += u; } } avg = avg.map((v) => v / n);
  const sunE = tr.map((v) => v * E0 / Math.PI * Math.max(sz, 0)), grey = (lum(avg) * .8 + lum(sunE) * .22);
  const up = [0, 0, 0], hz = [0, 0, 0]; let un = 0;
  for (let j = 0; j < H; j++) { const el = (j / (H - 1)) ** 2 * Math.PI / 2, w = Math.cos(el) * Math.sin(el) * Math.max(j, .5); for (let i = 0; i < W; i++) {
    const p = (j * W + i), u = w * (i + .5); for (let k = 0; k < 3; k++) { let v = lut[p * 3 + k] + NIGHT[k] * (1.2 - .5 * Math.sin(el)); const g = grey * [.93, .98, 1.05][k] * (.62 + .5 * Math.sin(el)); v = v * (1 - cov) + (g + NIGHT[k] * 1.6) * cov; half[p * 4 + k] = T.DataUtils.toHalfFloat(Math.min(v, 6e4)); up[k] += v * u; if (j < 5) hz[k] += v * (i + .5); } un += u; half[p * 4 + 3] = 15360; } }
  let hn = 0; for (let i = 0; i < W; i++) hn += 5 * (i + .5); tex.needsUpdate = true;
  const direct = weather === 0 ? 1 : weather === 1 ? .1 : .02, sc = tr.map((v) => v * E0 / Math.PI * direct * sm(-.012, .02, sz)), amb = up.map((v) => v / un);
  U.uSun.value.set(sx, sy, Math.max(sz, .0)).normalize(); U.uSunC.value.set(...sc); U.uAmbU.value.set(...amb.map((v) => v * 1.4));
  U.uAmbD.value.set(...amb.map((v, k) => v * .45 + sc[k] * Math.max(sz, 0) * .1)); U.uHaze.value.set(...hz.map((v) => v / hn));
  U.uNight.value = sm(.075, -.07, sz) * 1 + (1 - sm(.075, -.07, sz)) * (weather > 1 ? .12 : 0); U.uSnow.value = +(weather === 3); U.uWet.value = weather === 2 ? 1 : 0; U.uCloud.value = weather === 0 ? cloud : 0; U.uFog.value = [2.6e-5, 6e-5, 2.1e-4, 4.2e-4][weather] * (1 + mist * 12);
  const L = lum(sc) * Math.max(sz, .06) * .5 + lum(amb); U.uExp.value = (weather === 3 ? .56 : weather ? .39 : .47) / (L * .72 + .19);
  return { night: U.uNight.value, elevation: Math.asin(sz) * 180 / Math.PI };
}
// Tileable noise: R clouds, G fine grain, BA slopes of a rippled surface.
export function noiseTexture() {
  const N = 512, d = new Uint8Array(N * N * 4), perm = new Uint8Array(512), rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(4711); for (let i = 0; i < 256; i++) perm[i] = i; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; } for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const gx = [], gy = []; for (let i = 0; i < 256; i++) { const a = rnd() * 6.2832; gx.push(Math.cos(a)); gy.push(Math.sin(a)); }
  const ns = (x, y, p) => { const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, g = (a, b) => { const h = perm[perm[(X + a) % p] + (Y + b) % p]; return gx[h] * (u - a) + gy[h] * (v - b); }, s = u * u * u * (u * (u * 6 - 15) + 10), t = v * v * v * (v * (v * 6 - 15) + 10), a = g(0, 0), b = g(1, 0), c = g(0, 1), e = g(1, 1); return a + (b - a) * s + (c - a) * t + (a - b - c + e) * s * t; };
  const w = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x; let c = 0, a = .5; for (let o = 4; o <= 128; o *= 2) { c += a * ns(u * o, v * o, o); a *= .55; }
    let wv = 0; wv += (1 - Math.abs(ns(u * 12, v * 9, 12 * 9)) * 2) * .5 * 0 + ns(u * 10, v * 10, 10) * 1 + ns(u * 22, v * 22, 22) * .55 + ns(u * 46, v * 46, 46) * .3 + ns(u * 96, v * 96, 96) * .14; w[i] = wv;
    d[i * 4] = Math.max(0, Math.min(255, (c * .95 + .5) * 255)); d[i * 4 + 1] = Math.max(0, Math.min(255, (ns(u * 128, v * 128, 128) * .7 + ns(u * 251, v * 251, 251) * .5 + .5) * 255));
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; d[i * 4 + 2] = Math.max(0, Math.min(255, 128 + (w[y * N + (x + 1) % N] - w[y * N + (x + N - 1) % N]) * 640)); d[i * 4 + 3] = Math.max(0, Math.min(255, 128 + (w[((y + 1) % N) * N + x] - w[((y + N - 1) % N) * N + x]) * 640)); }
  const t = new T.DataTexture(d, N, N, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export function skyDome() {
  const g = new T.BufferGeometry(), p = [], ix = [], n = 24, m = 12; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const e = -.25 + 1.8208 * j / m, a = i / n * 6.283185; p.push(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)); if (j < m && i < n) { const q = j * (n + 1) + i; ix.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); } }
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  const o = new T.Mesh(g, mat(/* glsl */`in vec3 position; out vec3 vD; void main(){ vD = position; gl_Position = project(position * 100.); gl_Position.z = 0.; }`, /* glsl */`
in vec3 vD;
void main(){
  vec3 d = normalize(vD), c = sky(d); float up = smoothstep(.0, .22, d.z);
  if (uNight > .3 && d.z > 0.) { vec2 q = d.xy / (d.z + .35) * 190.; vec2 id = floor(q); float h = hash(id), r = length(fract(q) - .5 - (vec2(hash(id + 7.), hash(id + 3.)) - .5) * .6); c += step(.982, h) * smoothstep(.13, .0, r) * (uNight - .3) * .09 * up * (1. - uWet) * step(.1, uCloud); }
  float sd = dot(d, uSun);
  float cov = uCloud > .01 ? .55 : 1.; vec2 p = d.xy / (max(d.z, 0.) + .09);
  vec2 q = p * .085 + uTime * .0006; float n = texture(uNoise, q).r * .62 + texture(uNoise, q * 3.1 + .3).r * .27 + texture(uNoise, q * 9.7).r * .11;
  vec2 l = uSun.xy / (uSun.z + .35) * .012; float n2 = texture(uNoise, q + l).r * .62 + texture(uNoise, (q + l) * 3.1 + .3).r * .27 + .055;
  if (uCloud > .01) {
    float dn = smoothstep(.47, .68, n) * up; float li = clamp(.62 + (n - n2) * 5., .12, 1.25);
    vec3 cc = uAmbU * .95 + uSunC * (.2 * li + .3 * pow(max(sd, 0.), 24.) * (1. - dn * .6)); c += uSunC * step(.99996, sd) * 24. * (1. - dn); c = mix(c, cc, dn * .93);
  } else { c *= .74 + .55 * smoothstep(.3, .7, n) * up + .1; }
  if (d.z < 0.) c = mix(c, uHaze, .6);
  outC = finish(c, vec3(0.)); }`, {}, { depthWrite: false, depthTest: false, side: T.DoubleSide }));
  o.frustumCulled = false; o.renderOrder = -10; return o;
}
