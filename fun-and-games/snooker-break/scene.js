// The table, drawn with WebGPU. Balls are sphere meshes, but each pixel of a ball traces one real
// reflection ray against the other balls, the cloth and the lamps, and every shadow is computed from
// the ball and lamp positions, so nothing is baked and the light is right at any moment of the break.
import { N, L, W, R, BAULK, D_RADIUS, SPOTS, JAWS, DROPS, RHO_C, RHO_M, NOSE_C, NOSE_M } from "./engine.js";
import { BIN_X, BIN_Y } from "./gpu-engine.js";

const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + ".0"; };
const NOSE_Z = 1.4 * R, RAIL_Z = 0.046, CUSH = 0.05, RAIL = 0.105, DROP_Z = -0.13;
// what the eye sees as the hole: a little wider than the circle that swallows a ball's centre
const HOLES = DROPS.map(([x, y], k) => (k % 3 === 1 ? [x, y + (y < 0 ? 0.004 : -0.004), 0.056] : [x, y, 0.062]));
const LAMP_Z = 1.35, LAMPS = [];
for (const x of [1 / 6, 3 / 6, 5 / 6]) for (const y of [-0.33, 0.33]) LAMPS.push([x * L, W / 2 + y]);
const LAMP_HX = 0.46, LAMP_HY = 0.2;
export const BALL_RGB = [ // linear
  [0.84, 0.80, 0.68], ...Array(15).fill([0.50, 0.006, 0.010]), [0.86, 0.52, 0.012], [0.0, 0.135, 0.055],
  [0.17, 0.048, 0.013], [0.008, 0.075, 0.42], [0.86, 0.26, 0.34], [0.006, 0.006, 0.007]];

const COMMON = /* wgsl */`
const PI = 3.14159265; const N = ${N}; const L = ${f(L)}; const W = ${f(W)}; const R = ${f(R)};
const LAMP_Z = ${f(LAMP_Z)}; const LAMP_H = vec2f(${f(LAMP_HX)}, ${f(LAMP_HY)});
const LAMPS = array<vec2f, 6>(${LAMPS.map(l => `vec2f(${f(l[0])},${f(l[1])})`).join(",")});
const JAWS = array<vec3f, 12>(${JAWS.map(a => `vec3f(${a.map(f).join(",")})`).join(",")});
const HOLES = array<vec3f, 6>(${HOLES.map(a => `vec3f(${a.map(f).join(",")})`).join(",")});
const RGB = array<vec3f, 22>(${BALL_RGB.map(a => `vec3f(${a.map(f).join(",")})`).join(",")});
const CLOTH = vec3f(0.013, 0.158, 0.062); const NOSE_C = ${f(NOSE_C)}; const NOSE_M = ${f(NOSE_M)};
struct Frame { vp: mat4x4f, eye: vec4f, misc: vec4f, view: vec4f, rot: array<vec4f, 3>, balls: array<vec4f, 22> };
@group(0) @binding(0) var<uniform> F: Frame;

fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn noise(p: vec2f) -> f32 { let i = floor(p); let g = fract(p); let u = g * g * (3.0 - 2.0 * g);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn film(c: vec3f) -> vec4f { let x = c * F.misc.z; let y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return vec4f(pow(clamp(y, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0); }

// how much of a lamp's disc a ball hides, seen from p
fn hide(p: vec3f, l: vec3f, aL: f32, b: vec3f) -> f32 {
  let q = b - p; let d = length(q); if (d <= R * 1.0005) { return 0.0; }
  let aB = asin(R / d); let g = acos(clamp(dot(q / d, l), -1.0, 1.0));
  return (1.0 - smoothstep(abs(aB - aL), aB + aL, g)) * min(1.0, (aB * aB) / (aL * aL));
}
fn light(p: vec3f, n: vec3f, own: i32) -> f32 {
  var near = 0u;
  for (var i = 0; i < N; i++) { let b = F.balls[i]; let d = b.xy - p.xy; if (i != own && b.w > 0.0 && dot(d, d) < 0.03 && b.z + R > p.z) { near |= 1u << u32(i); } }
  var e = 0.0;
  for (var k = 0; k < 6; k++) {
    let q = vec3f(LAMPS[k], LAMP_Z) - p; let d = length(q); let l = q / d; let nl = dot(n, l) * 0.94 + 0.06; if (nl <= 0.0) { continue; }
    var vis = 1.0; var m = near;
    while (m != 0u) { let i = firstTrailingBit(m); m &= m - 1u; vis *= 1.0 - hide(p, l, 0.24 / d, F.balls[i].xyz); }
    e += nl * l.z / (d * d) * vis;
  }
  return e * 0.62;
}
fn sky(p: vec3f, r: vec3f, soft: f32) -> vec3f {          // the lamps and the dark hall above them
  if (r.z <= 0.0) { return vec3f(0.004); }
  let q = p.xy + r.xy * (LAMP_Z - p.z) / r.z; var e = 0.0;
  for (var k = 0; k < 6; k++) { let d = abs(q - LAMPS[k]) - LAMP_H; let s = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0); e += 1.0 - smoothstep(-soft, soft, s); }
  return vec3f(1.0, 0.965, 0.90) * e * 11.0 + vec3f(0.018, 0.020, 0.026) * (0.4 + r.z);
}
fn shut(p: vec2f) -> f32 {                                  // distance from the cushions, 0 at the nose
  var d = 1.0;
  if (p.y > NOSE_C && p.y < W - NOSE_C) { d = min(d, min(p.x, L - p.x)); }
  if ((p.x > NOSE_C && p.x < 0.5 * L - NOSE_M) || (p.x > 0.5 * L + NOSE_M && p.x < L - NOSE_C)) { d = min(d, min(p.y, W - p.y)); }
  for (var k = 0; k < 12; k++) { d = min(d, length(p - JAWS[k].xy) - JAWS[k].z); }
  return d;
}
fn hole(p: vec2f) -> f32 { var d = 9.0; for (var k = 0; k < 6; k++) { d = min(d, length(p - HOLES[k].xy) - HOLES[k].z); } return d; }
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) @interpolate(flat) id: u32 };
`;

const BALLS = COMMON + /* wgsl */`
@vertex fn vs(@location(0) v: vec3f, @builtin(instance_index) i: u32) -> V {
  let b = F.balls[i]; let p = b.xyz + v * R; var o: V; o.pos = F.vp * vec4f(p, 1.0); if (b.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); } o.p = p; o.n = v; o.id = i; return o;
}
fn skin(i: u32, n: vec3f) -> vec3f {
  var c = RGB[i];
  let m = vec3f(dot(F.rot[0].xyz, n), dot(F.rot[1].xyz, n), dot(F.rot[2].xyz, n)); let a = max(abs(m.x), max(abs(m.y), abs(m.z)));
  let w = fwidth(a) + 1e-4;
  if (i == 0u) {                                            // practice-ball spots, so that spin can be seen
    c = mix(c, vec3f(0.42, 0.010, 0.015), smoothstep(0.972 - w, 0.972 + w, a));
  }
  return c;
}
fn shade(i: u32, p: vec3f, n: vec3f) -> vec3f {
  let up = 0.5 + 0.5 * n.z; let floorAo = smoothstep(-1.0, 0.35, n.z);
  return light(p, n, i32(i)) * vec3f(1.0, 0.975, 0.93) + mix(CLOTH * 0.55 * (0.35 + 0.65 * floorAo), vec3f(0.10, 0.105, 0.115), up);
}
fn mirror(p: vec3f, r: vec3f, own: i32) -> vec3f {
  var t = 1e9; var h = -1;
  for (var i = 0; i < N; i++) { let b = F.balls[i]; if (i == own || b.w <= 0.0) { continue; } let q = p - b.xyz; let k = dot(q, r); let e = k * k - dot(q, q) + R * R; if (e > 0.0) { let s = -k - sqrt(e); if (s > 0.0 && s < t) { t = s; h = i; } } }
  if (h >= 0) { let q = p + r * t; let n = (q - F.balls[h].xyz) / R; let c = RGB[h]; return c * (0.16 + 0.85 * max(0.0, n.z)) + sky(q, reflect(r, n), 0.05) * 0.05; }
  if (r.z < -1e-3) {
    let q = p.xy + r.xy * (-p.z / r.z); if (q.x < -0.02 || q.y < -0.02 || q.x > L + 0.02 || q.y > W + 0.02) { return vec3f(0.05, 0.022, 0.010); }
    var a = 0.95; for (var i = 0; i < N; i++) { let b = F.balls[i]; if (b.w > 0.0) { a *= 1.0 - 0.75 * exp(-dot(q - b.xy, q - b.xy) / (0.7 * R * R)); } }
    return CLOTH * a;
  }
  return sky(p, r, 0.02);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let n = normalize(v.n); let e = normalize(F.eye.xyz - v.p); let c = skin(v.id, n);
  let fr = 0.042 + 0.958 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
  return film(c * shade(v.id, v.p, n) * (1.0 - fr) + mirror(v.p, reflect(-e, n), i32(v.id)) * fr);
}`;

const TABLE = COMMON + /* wgsl */`
@group(0) @binding(1) var<storage, read> reds: array<u32>;
// id 0 cloth bed, 1 cushion, 2 rail top, 3 skirt, 4 pocket wall, 5 floor, 6 pocket lip
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) id: f32) -> V { var o: V; o.pos = F.vp * vec4f(p, 1.0); o.p = p; o.n = n; o.id = u32(id); return o; }
fn grain(p: vec3f, along: f32, across: f32) -> vec3f {
  let w = noise(vec2f(along * 3.0, across * 40.0)); let g = noise(vec2f(along * 14.0 + w * 2.0, across * 420.0 + w * 9.0));
  return mix(vec3f(0.046, 0.0135, 0.0060), vec3f(0.125, 0.042, 0.0165), 0.35 * g + 0.65 * w * w);
}
fn redsAt(p: vec2f) -> f32 {
  let g = vec2f(p.x / L * ${BIN_X}.0, p.y / W * ${BIN_Y}.0) - 0.5; let i = floor(g); let u = g - i; var s = 0.0;
  for (var k = 0; k < 4; k++) { let o = vec2f(f32(k & 1), f32(k >> 1)); let q = clamp(vec2i(i + o), vec2i(0), vec2i(${BIN_X - 1}, ${BIN_Y - 1}));
    s += f32(reds[q.x + ${BIN_X} * q.y]) * mix(1.0 - u.x, u.x, o.x) * mix(1.0 - u.y, u.y, o.y); }
  return s;
}
fn mark(d: f32, half: f32, w: f32) -> f32 { return clamp((half - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * half / w); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let p = v.p; let e = normalize(F.eye.xyz - p); let n = normalize(v.n); let w = max(1e-5, length(fwidth(p.xy)) * 0.75); var c = vec3f(0.0);
  if (v.id == 0u) {
    let h = hole(p.xy); let edge = clamp(h / w + 0.5, 0.0, 1.0); if (edge <= 0.0) { discard; }
    let fine = 1.0 / (1.0 + w * 900.0); let nap = noise(p.xy * vec2f(700.0, 1100.0)) - 0.5; let wash = noise(p.xy * 7.0) - 0.5;
    c = CLOTH * (1.0 + 0.42 * nap * fine + 0.07 * wash);
    var line = mark(p.x - ${f(BAULK)}, 0.0014, w) * step(0.0, p.y) * step(p.y, W);
    if (p.x < ${f(BAULK)}) { line = max(line, mark(length(p.xy - vec2f(${f(BAULK)}, 0.5 * W)) - ${f(D_RADIUS)}, 0.0014, w)); }
    c = mix(c, vec3f(0.62, 0.66, 0.60), 0.85 * line);
    ${Object.values(SPOTS).map(s => `c = mix(c, vec3f(0.01), 0.8 * clamp((0.0035 - length(p.xy - vec2f(${f(s[0])}, ${f(s[1])}))) / w + 0.5, 0.0, 1.0));`).join("\n    ")}
    if (F.misc.y > 0.0) { let d = redsAt(p.xy) * F.misc.y; c = mix(c, vec3f(0.80, 0.045, 0.10), 0.92 * (1.0 - exp(-d))); }
    let s = shut(p.xy); let under = mix(0.30, 1.0, smoothstep(-0.004, 0.050, s));
    let sheen = pow(1.0 - max(0.0, e.z), 4.0) * 0.55;
    var ao = 1.0; for (var i = 0; i < N; i++) { let b = F.balls[i]; if (b.w > 0.0 && b.z > 0.0) { ao *= 1.0 - 0.62 * exp(-dot(p.xy - b.xy, p.xy - b.xy) / (0.32 * R * R)); } }
    c = c * (light(p, vec3f(0.0, 0.0, 1.0), -1) * (1.0 + sheen) * under + 0.10 * under * ao) * vec3f(1.0, 0.985, 0.95) * mix(0.55, 1.0, ao);
    c *= mix(0.25, 1.0, smoothstep(0.0, 0.012, h));
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 1u) {
    let h = hole(p.xy); let edge = clamp((h + 0.004) / w + 0.5, 0.0, 1.0); if (edge <= 0.0) { discard; }
    let nap = noise(p.xy * 900.0 + p.z * 500.0) - 0.5; c = CLOTH * 1.06 * (1.0 + 0.30 * nap / (1.0 + w * 900.0));
    c *= light(p + n * 0.002, n, -1) * 1.02 + 0.10 * mix(0.25, 1.0, smoothstep(0.0, 0.036, p.z)); c *= mix(0.35, 1.0, smoothstep(0.004, 0.034, p.z));
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 2u || v.id == 3u) {
    var edge = 1.0; let mid = vec2f(0.5 * L, 0.5 * W); let q = abs(p.xy - mid) - mid;
    if (v.id == 2u) {
      let inner = max(q.x, q.y) - ${f(CUSH - 0.002)}; edge = min(clamp(inner / w + 0.5, 0.0, 1.0), clamp((hole(p.xy) - 0.006) / w + 0.5, 0.0, 1.0)); if (edge <= 0.0) { discard; }
    }
    let side = q.x > q.y; let a = select(p.x, p.y, side); let b = select(p.y, p.x, side) + p.z;
    c = grain(p, a, b);
    if (v.id == 2u) {                                       // sighting diamonds are for pool; snooker rails carry a thin boxwood line
      let inlay = max(q.x, q.y) - ${f(CUSH + 0.008)}; c = mix(c, vec3f(0.42, 0.27, 0.10), 0.8 * mark(inlay, 0.0012, w)); }
    let r = reflect(-e, n); let fr = 0.045 + 0.6 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
    c = c * (light(p, n, -1) + 0.09) + sky(p, r, 0.32) * fr * 0.30;
    if (v.id == 3u) { c *= mix(0.15, 1.0, smoothstep(-0.24, 0.04, p.z)); }
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 4u) { c = vec3f(0.028, 0.017, 0.012) * (light(p, -n, -1) * 0.8 + 0.25) * smoothstep(${f(DROP_Z)}, 0.045, p.z) * 1.5; return film(c); }
  if (v.id == 6u) { let r = reflect(-e, n); c = vec3f(0.050, 0.030, 0.020) * (light(p, n, -1) + 0.2) + sky(p, r, 0.30) * 0.012; return film(c); }
  // the floor: dark carpet, lit in a pool around the table
  let q = abs(p.xy - vec2f(0.5 * L, 0.5 * W)) - vec2f(0.5 * L + 0.15, 0.5 * W + 0.15); let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  let pool = exp(-max(d, 0.0) * 1.15) * smoothstep(-0.10, 0.75, d); let nap = 0.8 + 0.4 * noise(p.xy * 160.0) / (1.0 + w * 100.0);
  c = vec3f(0.020, 0.028, 0.052) * nap * (pool * 1.7 + 0.03 * exp(-max(d, 0.0) * 0.5)) + vec3f(0.0016, 0.0020, 0.0032);
  let o = film(c); return vec4f(o.rgb + (hash(p.xy * 731.0) - 0.5) / 255.0, 1.0);
}`;

// Everything drawn on top: paths and finishing places on the cloth, contact forces, the cue.
const LINES = COMMON + /* wgsl */`
struct O { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) rgba: vec4f, @location(2) t: f32 };
// a: start xyz, half width; b: end xyz, time; c: colour
@vertex fn vs(@builtin(vertex_index) k: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f) -> O {
  let q = vec2f(f32(k & 1u), f32((k >> 1u) & 1u) * 2.0 - 1.0); let d = b.xyz - a.xyz; let len = length(d); let u = d / max(len, 1e-6);
  let m = mix(a.xyz, b.xyz, q.x); let eye = normalize(F.eye.xyz - m); let flat = abs(u.z) < 0.5 && a.z < 0.01;
  let s = select(normalize(cross(u, eye)), normalize(vec3f(-u.y, u.x, 0.0)), flat); let px = length(F.eye.xyz - m) * F.view.w; let hw = max(a.w, px * 0.75);
  var o: O; o.pos = F.vp * vec4f(m + u * hw * (q.x * 2.0 - 1.0) + s * q.y * hw, 1.0); o.uv = vec2f((q.x * (len + 2.0 * hw) - hw) / hw, q.y); o.rgba = c * vec4f(1.0, 1.0, 1.0, min(1.0, a.w / hw + 0.25)); o.t = b.w;
  if (b.w > F.view.x) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); } return o;
}
@fragment fn fs(o: O) -> @location(0) vec4f { let a = 1.0 - smoothstep(0.55, 1.0, abs(o.uv.y)); return vec4f(o.rgba.rgb * o.rgba.a * a, o.rgba.a * a); }
@fragment fn glow(o: O) -> @location(0) vec4f { let y = abs(o.uv.y); let core = exp(-y * y * 34.0); let a = 0.55 * exp(-y * y * 4.5) * (1.0 - smoothstep(0.7, 1.0, y)); let k = o.rgba.a; return vec4f(mix(vec3f(1.0, 0.42, 0.05) * a, mix(o.rgba.rgb, vec3f(1.0), 0.35), core) * k, max(core, a * 0.55) * k); }
`;
const DOTS = COMMON + /* wgsl */`
struct Res { x: f32, y: f32, p: f32, t: f32, first: u32, hits: u32, potted: u32, info: u32 };
@group(0) @binding(2) var<storage, read> res: array<Res>;
struct O { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) c: vec4f };
@vertex fn vs(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> O {
  let q = vec2f(f32(k & 1u), f32(k >> 1u)) * 2.0 - 1.0; let r = res[i]; var o: O; o.uv = q; let m = vec3f(r.x, r.y, 0.0016);
  let px = length(F.eye.xyz - m) * F.view.w; let s = max(0.0062, px * 1.3);
  o.pos = F.vp * vec4f(m + vec3f(q * s, 0.0), 1.0);
  // cream when the opponent has nothing, through amber to vermilion when the pot is easy
  let p = clamp(r.p, 0.0, 1.0); let c = mix(vec3f(0.98, 0.95, 0.84), vec3f(1.0, 0.62, 0.10), smoothstep(0.02, 0.35, p));
  o.c = vec4f(mix(c, vec3f(0.98, 0.22, 0.10), smoothstep(0.35, 0.85, p)), F.view.y);
  if (r.t <= 0.0 || (r.potted & 1u) == 1u) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); } return o;
}
@fragment fn fs(o: O) -> @location(0) vec4f { let d = length(o.uv); let a = (1.0 - smoothstep(0.62, 1.0, d)) * o.c.a; return vec4f(o.c.rgb * a, a); }`;
const CUE = COMMON + /* wgsl */`
struct Cue { tip: vec4f, dir: vec4f }; @group(0) @binding(3) var<uniform> Q: Cue;
struct O { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) s: f32, @location(3) a: f32 };
@vertex fn vs(@location(0) v: vec3f) -> O {   // v: along (0 tip - 1 butt), angle
  let len = 1.46; let r = mix(0.0048, 0.0143, v.x); let u = Q.dir.xyz; let s = normalize(cross(u, vec3f(0.0, 0.0, 1.0))); let t = cross(s, u); let n = s * cos(v.y) + t * sin(v.y);
  var o: O; o.p = Q.tip.xyz - u * v.x * len + n * r * v.z; o.pos = F.vp * vec4f(o.p, 1.0); o.n = n; o.s = v.x * len; o.a = v.y; return o;
}
@fragment fn fs(o: O) -> @location(0) vec4f {
  let n = normalize(o.n); let e = normalize(F.eye.xyz - o.p); let w = noise(vec2f(o.s * 9.0, o.a * 3.0)); var c = mix(vec3f(0.42, 0.27, 0.12), vec3f(0.60, 0.43, 0.22), w);
  let v = 1.02 + 0.10 * abs(fract(o.a * 4.0 / (2.0 * PI)) - 0.5) * 4.0; if (o.s > v) { c = vec3f(0.012, 0.009, 0.008); }
  if (o.s < 0.018) { c = vec3f(0.55, 0.36, 0.11); } if (o.s < 0.008) { c = vec3f(0.02, 0.07, 0.13); }
  let r = reflect(-e, n); let fr = 0.05 + 0.6 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
  return film(c * (light(o.p, n, -1) + 0.12) + sky(o.p, r, 0.30) * fr * 0.4) * Q.dir.w;
}`;

// ---- geometry --------------------------------------------------------------------------------------
function sphere(nu = 48, nv = 28) {
  const v = [], ix = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = 2 * Math.PI * i / nu, b = Math.PI * j / nv; v.push(Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  return { v: new Float32Array(v), ix: new Uint16Array(ix) };
}
function tableMesh() {
  const out = []; // x y z nx ny nz id
  const tri = (...p) => { for (const q of p) out.push(...q); };
  const quad = (a, b, c, d) => tri(a, b, c, a, c, d);
  const plate = (x0, y0, x1, y1, z, id) => quad([x0, y0, z, 0, 0, 1, id], [x1, y0, z, 0, 0, 1, id], [x1, y1, z, 0, 0, 1, id], [x0, y1, z, 0, 0, 1, id]);
  plate(-0.09, -0.09, L + 0.09, W + 0.09, 0, 0);
  plate(-30, -30, L + 30, W + 30, -0.85, 5);
  // cushions: profile (distance behind the nose, height) swept along the nose line and round the jaws
  const prof = [[0.016, 0], [0.004, 0.027], [0, 0.0335], [0.0006, NOSE_Z + 0.0015], [0.006, NOSE_Z + 0.0032], [CUSH, RAIL_Z - 0.0004]];
  const sweep = (path) => {
    for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k + 1 < prof.length; k++) {
      const P = (q, [d, z]) => [q.x + q.bx * d, q.y + q.by * d, z];
      const nr = (q) => { const dd = prof[k + 1][0] - prof[k][0], dz = prof[k + 1][1] - prof[k][1], l = Math.hypot(dd, dz); return [-q.bx * dz / l, -q.by * dz / l, dd / l]; };
      const a = path[i], b = path[i + 1], na = nr(a), nb = nr(b);
      quad([...P(a, prof[k]), ...na, 1], [...P(b, prof[k]), ...nb, 1], [...P(b, prof[k + 1]), ...nb, 1], [...P(a, prof[k + 1]), ...na, 1]);
    }
  };
  // one side in its own frame: s along the nose, the cushion lies towards -t
  const side = (len, breaks, map) => {
    for (const [s0, r0, s1, r1] of breaks) {
      const path = [], push = (s, t, bs, bt) => { const [x, y] = map(s, t), [x0, y0] = map(0, 0), [ex, ey] = map(bs, bt); path.push({ x, y, bx: ex - x0, by: ey - y0 }); };
      for (let k = 14; k >= 0; k--) { const a = k / 14 * 1.38; push(s0 - r0 * Math.sin(a), -r0 + r0 * Math.cos(a), Math.sin(a), -Math.cos(a)); }
      const n = Math.ceil((s1 - s0) / 0.2); for (let k = 1; k < n; k++) push(s0 + (s1 - s0) * k / n, 0, 0, -1);
      for (let k = 0; k <= 14; k++) { const a = k / 14 * 1.38; push(s1 + r1 * Math.sin(a), -r1 + r1 * Math.cos(a), -Math.sin(a), -Math.cos(a)); }
      sweep(path);
    }
  };
  const long = [[NOSE_C, RHO_C, L / 2 - NOSE_M, RHO_M], [L / 2 + NOSE_M, RHO_M, L - NOSE_C, RHO_C]], short = [[NOSE_C, RHO_C, W - NOSE_C, RHO_C]];
  side(L, long, (s, t) => [s, t]); side(L, long, (s, t) => [s, W - t]); side(W, short, (s, t) => [t, s]); side(W, short, (s, t) => [L - t, s]);
  // rails and skirt
  const o = CUSH + RAIL; plate(-o + 0.012, -o + 0.012, L + o - 0.012, W + o - 0.012, RAIL_Z, 2);
  const ring = [], rr = 0.05; for (const [cx, cy, a0] of [[L + o - rr, W + o - rr, 0], [-o + rr, W + o - rr, 1], [-o + rr, -o + rr, 2], [L + o - rr, -o + rr, 3]]) for (let k = 0; k <= 8; k++) { const a = (a0 + k / 8) * Math.PI / 2; ring.push([cx, cy, Math.cos(a), Math.sin(a)]); }
  const sk = [[-0.0125, RAIL_Z], [-0.004, RAIL_Z - 0.0025], [0, RAIL_Z - 0.010], [0, -0.23]];
  for (let i = 0; i < ring.length; i++) for (let k = 0; k < 3; k++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], P = (q, [d, z]) => [q[0] + q[2] * (rr + d), q[1] + q[3] * (rr + d), z];
    const nr = (q) => { const dd = sk[k + 1][0] - sk[k][0], dz = sk[k][1] - sk[k + 1][1], l = Math.hypot(dd, dz); return [q[2] * dz / l, q[3] * dz / l, dd / l]; };
    quad([...P(a, sk[k]), ...nr(a), 3], [...P(a, sk[k + 1]), ...nr(a), 3], [...P(b, sk[k + 1]), ...nr(b), 3], [...P(b, sk[k]), ...nr(b), 3]);
  }
  // pockets: a dark leather well below the bed, open to the table above it, and a lip on the rail
  HOLES.forEach(([hx, hy, r], k) => {
    const mid = k % 3 === 1, out0 = mid ? Math.atan2(hy < 0 ? -1 : 1, 0) : Math.atan2(hy < 0 ? -1 : 1, hx < 0 ? -1 : 1), open = mid ? 1.75 : 2.05, seg = 40;
    for (let i = 0; i < seg; i++) {
      const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg, rim = (q) => { let d = q - out0; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); return Math.abs(d) < open ? RAIL_Z : 0; };
      const za = rim(a), zb = rim(b), rr = r + 0.0045, A = [hx + rr * Math.cos(a), hy + rr * Math.sin(a)], B = [hx + rr * Math.cos(b), hy + rr * Math.sin(b)];
      quad([...A, za, Math.cos(a), Math.sin(a), 0, 4], [...B, zb, Math.cos(b), Math.sin(b), 0, 4], [hx + 0.8 * r * Math.cos(b), hy + 0.8 * r * Math.sin(b), DROP_Z, Math.cos(b), Math.sin(b), 0, 4], [hx + 0.8 * r * Math.cos(a), hy + 0.8 * r * Math.sin(a), DROP_Z, Math.cos(a), Math.sin(a), 0, 4]);
      tri([hx, hy, DROP_Z, 0, 0, 1, 4], [hx + r * Math.cos(a), hy + r * Math.sin(a), DROP_Z, 0, 0, 1, 4], [hx + r * Math.cos(b), hy + r * Math.sin(b), DROP_Z, 0, 0, 1, 4]);
      if (za && zb) for (let j = 0; j < 8; j++) {
        const q = (u, j) => { const t = j / 8 * Math.PI, cu = Math.cos(u), su = Math.sin(u), ro = r + 0.011 - 0.0085 * Math.cos(t), z = RAIL_Z - 0.001 + 0.0055 * Math.sin(t); return [hx + ro * cu, hy + ro * su, z, -Math.cos(t) * cu, -Math.cos(t) * su, Math.sin(t), 6]; };
        quad(q(a, j), q(b, j), q(b, j + 1), q(a, j + 1));
      }
    }
  });
  return new Float32Array(out);
}
function cueMesh() {
  const out = [], seg = 20, st = [0, 0.004, 0.012, 0.3, 0.6, 1];
  for (let k = 0; k + 1 < st.length; k++) for (let i = 0; i < seg; i++) { const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg; out.push(st[k], a, 1, st[k], b, 1, st[k + 1], b, 1, st[k], a, 1, st[k + 1], b, 1, st[k + 1], a, 1); }
  for (let i = 0; i < seg; i++) { const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg; out.push(0, a, 0, 0, a, 1, 0, b, 1); }
  return new Float32Array(out);
}

// ---- matrices ----------------------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
export function viewProj(eye, at, fovY, aspect, up = [0, 0, 1], shift = [0, 0]) {
  const z = unit(sub(eye, at)), x = unit(cross(up, z)), y = cross(z, x), g = 1 / Math.tan(fovY / 2), n = 0.03, fr = 40;
  const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const P = [g / aspect, 0, 0, 0, 0, g, 0, 0, -shift[0], -shift[1], fr / (n - fr), -1, 0, 0, n * fr / (n - fr), 0], M = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) M[c * 4 + r] += P[k * 4 + r] * V[c * 4 + k];
  return { M, x, y, z };
}
export const project = (M, p) => { const w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; return [(M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / w, (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / w, w]; };

export class Scene {
  static async create(device, canvas) {
    const s = new Scene(), B = GPUBufferUsage; s.device = device; s.canvas = canvas; s.ctx = canvas.getContext("webgpu");
    s.format = navigator.gpu.getPreferredCanvasFormat(); s.ctx.configure({ device, format: s.format, alphaMode: "opaque" });
    const buf = (data, usage) => { const b = device.createBuffer({ size: (data.byteLength ?? data) + 3 & ~3, usage: usage | B.COPY_DST }); if (data.byteLength) device.queue.writeBuffer(b, 0, data); return b; };
    const sp = sphere(), tm = tableMesh(), cm = cueMesh(); s.nIx = sp.ix.length; s.nTable = tm.length / 7; s.nCue = cm.length / 3;
    s.bSphere = buf(sp.v, B.VERTEX); s.bIx = buf(sp.ix, B.INDEX); s.bTable = buf(tm, B.VERTEX); s.bCue = buf(cm, B.VERTEX);
    s.frame = new Float32Array(16 + 4 * 3 + 12 + 88); s.uFrame = buf(s.frame.byteLength, B.UNIFORM); s.uCue = buf(32, B.UNIFORM);
    s.bBins = buf(BIN_X * BIN_Y * 4, B.STORAGE); s.bRes = buf(32, B.STORAGE); s.nRes = 0;
    s.maxLines = 30000; s.bPaths = buf(s.maxLines * 48, B.VERTEX); s.bGlow = buf(4000 * 48, B.VERTEX); s.nPaths = s.nGlow = 0;
    const ds = (write, cmp = "less") => ({ format: "depth24plus", depthWriteEnabled: write, depthCompare: cmp });
    const over = { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } };
    const VS = GPUShaderStage.VERTEX, FS = GPUShaderStage.FRAGMENT;
    s.layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VS | FS, buffer: {} }, { binding: 1, visibility: FS, buffer: { type: "read-only-storage" } }, { binding: 2, visibility: VS, buffer: { type: "read-only-storage" } }, { binding: 3, visibility: VS | FS, buffer: {} }] });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [s.layout] });
    const mod = async (code, name) => { const m = device.createShaderModule({ code }), i = await m.getCompilationInfo(), e = i.messages.filter(x => x.type === "error"); if (e.length) throw new Error(`${name} WGSL: ` + e.map(x => `${x.lineNum}:${x.linePos} ${x.message}`).join("; ")); return m; };
    const [mB, mT, mL, mD, mC] = await Promise.all([[BALLS, "balls"], [TABLE, "table"], [LINES, "lines"], [DOTS, "dots"], [CUE, "cue"]].map(a => mod(...a)));
    const F4 = (o, n, l) => ({ shaderLocation: l, offset: o, format: `float32x${n}` }), pipe = (m, buffers, opt = {}) => device.createRenderPipelineAsync({
      layout, vertex: { module: m, entryPoint: "vs", buffers }, fragment: { module: m, entryPoint: opt.fs ?? "fs", targets: [{ format: s.format, blend: opt.blend }] },
      primitive: { topology: opt.strip ? "triangle-strip" : "triangle-list" }, multisample: { count: 4, alphaToCoverageEnabled: !!opt.a2c }, depthStencil: opt.depth ?? ds(true) });
    const lineBuf = [{ arrayStride: 48, stepMode: "instance", attributes: [F4(0, 4, 0), F4(16, 4, 1), F4(32, 4, 2)] }], tb = [{ arrayStride: 28, attributes: [F4(0, 3, 0), F4(12, 3, 1), { shaderLocation: 2, offset: 24, format: "float32" }] }];
    [s.pBalls, s.pTable, s.pLines, s.pGlow, s.pDots, s.pCue] = await Promise.all([pipe(mB, [{ arrayStride: 12, attributes: [F4(0, 3, 0)] }]), pipe(mT, tb, { a2c: true }),
      pipe(mL, lineBuf, { strip: true, blend: over, depth: ds(false, "less-equal") }), pipe(mL, lineBuf, { strip: true, blend: over, fs: "glow", depth: ds(false, "always") }),
      pipe(mD, [], { strip: true, blend: over, depth: ds(false, "less-equal") }), pipe(mC, [{ arrayStride: 12, attributes: [F4(0, 3, 0)] }])]);
    s.exposure = 1.18; const film = (c) => { const x = c * s.exposure; return Math.pow(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 1 / 2.2); }; s.dark = { r: film(0.0016), g: film(0.0020), b: film(0.0032), a: 1 }; s.reds = 0; s.dotAlpha = 0.75; s.cue = null; s.pathTime = 1e9; s.bindAll(); return s;
  }
  bindAll() { this.bind = this.device.createBindGroup({ layout: this.layout, entries: [this.uFrame, this.bBins, this.bRes, this.uCue].map((buffer, binding) => ({ binding, resource: { buffer } })) }); }
  // finishing places: a results buffer (8 words per break) from the GPU engine, or a Float32Array from the CPU workers
  setResults(src, n) {
    if (src instanceof Float32Array) { this.ownRes?.destroy(); this.ownRes = this.device.createBuffer({ size: Math.max(32, src.byteLength), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); this.device.queue.writeBuffer(this.ownRes, 0, src); src = this.ownRes; }
    this.bRes = src ?? (this.noRes ??= this.device.createBuffer({ size: 32, usage: GPUBufferUsage.STORAGE })); this.nRes = src ? n : 0; this.bindAll();
  }
  setBins(bins, scale) { if (bins) this.device.queue.writeBuffer(this.bBins, 0, bins); this.reds = bins ? scale : 0; }
  setPaths(arr) { this.nPaths = Math.min(this.maxLines, arr.length / 12); if (this.nPaths) this.device.queue.writeBuffer(this.bPaths, 0, arr, 0, this.nPaths * 12); }
  setGlow(arr) { this.nGlow = Math.min(4000, arr.length / 12); if (this.nGlow) this.device.queue.writeBuffer(this.bGlow, 0, arr, 0, this.nGlow * 12); }
  resize(scale) {
    const w = Math.max(1, Math.round(this.canvas.clientWidth * scale)), h = Math.max(1, Math.round(this.canvas.clientHeight * scale)); if (this.canvas.width === w && this.canvas.height === h && this.msaa) return;
    this.canvas.width = w; this.canvas.height = h; this.msaa?.destroy(); this.depth?.destroy(); const t = (format) => this.device.createTexture({ size: [w, h], sampleCount: 4, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.msaa = t(this.format); this.depth = t("depth24plus");
  }
  // screen place (CSS pixels) of a point in the hall, and the point of the cloth under a screen place
  place(p) { const [x, y, w] = project(this.M, p); return w <= 0 ? null : [(x + 1) / 2 * this.canvas.clientWidth, (1 - y) / 2 * this.canvas.clientHeight]; }
  pick(sx, sy, eye) {
    const { x, y, z } = this.axes, a = this.canvas.clientWidth / this.canvas.clientHeight, t = Math.tan(this.fov / 2), u = (2 * sx / this.canvas.clientWidth - 1) * t * a, v = (1 - 2 * sy / this.canvas.clientHeight) * t;
    const d = [0, 1, 2].map(k => x[k] * u + y[k] * v - z[k]); if (d[2] >= -1e-4) return null; const s = (R - eye[2]) / d[2]; return [eye[0] + d[0] * s, eye[1] + d[1] * s];
  }
  // cam: { eye, at, fov, up?, shift? }   balls: Float32Array 22*4 (x, y, z, visible)   rot: 9 numbers, rows of the white's rotation
  draw(cam, balls, rot, time = 0) {
    const { device, frame } = this, aspect = this.canvas.width / this.canvas.height, { M, x, y, z } = viewProj(cam.eye, cam.at, cam.fov, aspect, cam.up, cam.shift); this.M = M; this.axes = { x, y, z }; this.fov = cam.fov;
    frame.set(M, 0); frame.set([...cam.eye, 1], 16); frame.set([time, this.reds, this.exposure, 0], 20);
    frame.set([this.pathTime, this.dotAlpha, aspect, 2 * Math.tan(cam.fov / 2) / this.canvas.height], 24);
    for (let k = 0; k < 3; k++) frame.set(rot.slice(k * 3, k * 3 + 3), 28 + k * 4); frame.set(balls, 40); device.queue.writeBuffer(this.uFrame, 0, frame);
    if (this.cue) device.queue.writeBuffer(this.uCue, 0, new Float32Array([...this.cue.tip, 1, ...this.cue.dir, 1]));
    const enc = device.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: this.msaa.createView(), resolveTarget: this.ctx.getCurrentTexture().createView(), clearValue: this.dark, loadOp: "clear", storeOp: "discard" }],
      depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard" } });
    p.setBindGroup(0, this.bind);
    p.setPipeline(this.pBalls); p.setVertexBuffer(0, this.bSphere); p.setIndexBuffer(this.bIx, "uint16"); p.drawIndexed(this.nIx, N);
    if (this.cue) { p.setPipeline(this.pCue); p.setVertexBuffer(0, this.bCue); p.draw(this.nCue); }
    p.setPipeline(this.pTable); p.setVertexBuffer(0, this.bTable); p.draw(this.nTable);
    if (this.nRes) { p.setPipeline(this.pDots); p.draw(4, this.nRes); }
    if (this.nPaths) { p.setPipeline(this.pLines); p.setVertexBuffer(0, this.bPaths); p.draw(4, this.nPaths); }
    if (this.nGlow) { p.setPipeline(this.pGlow); p.setVertexBuffer(0, this.bGlow); p.draw(4, this.nGlow); }
    p.end(); device.queue.submit([enc.finish()]);
  }
}
