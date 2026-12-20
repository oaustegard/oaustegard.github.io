// Vendored from oaustegard/experiments reciprocal-hrc-wgsl/web/raster.js at 21677b0; edit it there, not here.
// raster.js: draws a list of signed-distance shapes (scenes.js) plus an optional paint layer into the HRC engine's
// emission and transmittance buffers. Shared by the 2D page (app.js) and the moon base (../moon).
export const MATERIAL = /* wgsl */ `
const PI = 3.14159265;
struct U { N: f32, res: f32, nShapes: f32, exposure: f32, bgE: vec4f, bgS: vec4f, albedo: f32, PN: f32, t: f32, pad: f32 }
struct Shape { a: vec4f, b: vec4f, c: vec4f, d: vec4f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> shapes: array<Shape>;
@group(0) @binding(2) var<storage, read> paintE: array<vec4f>;
@group(0) @binding(3) var<storage, read> paintS: array<vec4f>;

fn rot2(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * p.x + s * p.y, -s * p.x + c * p.y); }
fn sdBox(p: vec2f, b: vec2f, r: f32) -> f32 { let q = abs(p) - b + vec2f(r); return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 { let pa = p - a; let ba = b - a; let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0); return length(pa - ba * h); }
fn rayDist(p: vec2f, a: f32) -> f32 { let d = vec2f(cos(a), sin(a)); return length(p - d * max(dot(p, d), 0.0)); }
fn inArc(p: vec2f, a0: f32, span: f32) -> bool { let x = atan2(p.y, p.x) - a0; return x - 2.0 * PI * floor(x / (2.0 * PI)) <= span; }
fn sdStar(p0: vec2f, r: f32, n: f32, m: f32) -> f32 {
  let an = PI / n; let en = PI / m;
  let acs = vec2f(cos(an), sin(an)); let ecs = vec2f(cos(en), sin(en));
  let a = atan2(p0.x, p0.y); let bn = a - 2.0 * an * floor(a / (2.0 * an)) - an;
  var p = length(p0) * vec2f(cos(bn), abs(sin(bn)));
  p -= r * acs;
  p += ecs * clamp(-dot(p, ecs), 0.0, r * acs.y / ecs.y);
  return length(p) * sign(p.x);
}
fn sdShape(s: Shape, pw: vec2f) -> f32 {
  let p = rot2(pw - s.b.xy, s.a.z);
  switch (i32(s.a.x)) {
    case 0: { return length(p) - s.b.z; }
    case 1: { return sdBox(p, s.b.zw, s.c.w); }
    case 2: {
      if (s.d.w <= 0.0 || inArc(p, s.c.w, s.d.w)) { return abs(length(p) - s.b.z) - s.b.w; }
      let e0 = s.b.z * vec2f(cos(s.c.w), sin(s.c.w)); let e1 = s.b.z * vec2f(cos(s.c.w + s.d.w), sin(s.c.w + s.d.w));
      return min(length(p - e0), length(p - e1)) - s.b.w;
    }
    case 3: { return sdSeg(pw, s.b.xy, s.b.zw) - s.c.w; }
    case 4: {
      let ringd = abs(length(p) - 0.5 * (s.b.z + s.b.w)) - 0.5 * (s.b.w - s.b.z);
      let ed = min(rayDist(p, s.c.w), rayDist(p, s.c.w + s.d.w));
      return max(ringd, select(ed, -ed, inArc(p, s.c.w, s.d.w)));
    }
    case 5: { return sdStar(p, s.b.z, s.c.w, s.d.w); }
    default: { return 1e9; }
  }
}
struct Mat { e: vec3f, T: vec3f, edge: f32 }
fn toT(sig: vec3f) -> vec3f { return exp(-sig * (0.5 / u.N)); }   // one half-pixel of the HRC grid
fn material(p: vec2f, aa: f32) -> Mat {
  var e = u.bgE.xyz; var T = toT(u.bgS.xyz); var edge = 1e9;
  for (var i = 0; i < i32(u.nShapes); i++) {
    let s = shapes[i];
    let d = sdShape(s, p);
    let bl = i32(s.a.y);
    let glass = s.d.x + s.d.y + s.d.z > 0.0 && min(s.d.x, min(s.d.y, s.d.z)) < 1e8;
    if (glass) { edge = min(edge, abs(d)); }
    let cov = clamp(0.5 - d / aa, 0.0, 1.0);
    if (cov <= 0.0) { continue; }
    if (bl == 0) { e = mix(e, s.c.xyz, cov); T = mix(T, toT(s.d.xyz), cov); }
    else if (bl == 1) { e += cov * s.c.xyz * (256.0 / u.N); }
    else if (bl == 2) { e += cov * s.c.xyz; T *= mix(vec3f(1.0), toT(s.d.xyz), cov); }
    else if (bl == 4) { e += cov * s.c.xyz * (0.5 / u.N); }   // glow: emission per half-cell, transparent
    else { e = mix(e, u.bgE.xyz, cov); T = mix(T, toT(u.bgS.xyz), cov); }
  }
  let q = clamp(vec2i(floor(p * u.PN)), vec2i(0), vec2i(i32(u.PN) - 1));
  let k = q.y * i32(u.PN) + q.x;
  let pe = paintE[k];
  if (pe.w > 0.0) { e = mix(e, pe.xyz, pe.w); T = mix(T, toT(paintS[k].xyz), pe.w); }
  return Mat(e, T, edge / aa);
}
`;

export const SCENE = MATERIAL + /* wgsl */ `
@group(0) @binding(4) var<storage, read_write> emis: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> trans: array<vec4f>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = u32(u.N);
  if (id.x >= N || id.y >= N) { return; }
  let m = material((vec2f(id.xy) + 0.5) / u.N, 1.0 / u.N);
  let k = id.y * N + id.x;
  emis[k] = vec4f(m.e, 0.0);
  trans[k] = vec4f(m.T, 0.0);
}
`;


// bind group layout for SCENE: uniform, shapes, paintE, paintS, then emis and trans (read-write)
export function sceneLayout(device) {
  const V = GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT;
  const e = [{ binding: 0, visibility: V, buffer: { type: "uniform" } }];
  for (let b = 1; b <= 3; b++) e.push({ binding: b, visibility: V, buffer: { type: "read-only-storage" } });
  for (let b = 4; b <= 5; b++) e.push({ binding: b, visibility: V, buffer: { type: "storage" } });
  return device.createBindGroupLayout({ entries: e });
}
