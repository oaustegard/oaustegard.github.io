// Eruption: the simulations, as hand-written WGSL compute kernels on the three.js renderer's GPU device.
//
// Three grids are stepped here every frame:
//   plume  a 3D grid of air above the island (velocity, ash, heat, steam). Semi-Lagrangian advection,
//          buoyancy in a stratified atmosphere, vorticity confinement and a Jacobi pressure projection.
//   light  a half-resolution 3D grid holding how much of each light reaches each cell through the ash:
//          the moon, the glow of the vent, the current lightning bolt and the open sky above.
//   lava   a 2D grid over the terrain: molten thickness, temperature and the rock it has frozen into.
// The terrain itself is generated once by a kernel. Textures that three.js materials read are created
// as three.js storage textures and their GPUTexture handles are used directly in the bind groups.
import * as THREE from 'three/webgpu';

export const WORLD = {
  terrHalf: 3.0,                       // the terrain covers x,z in [-3, 3] (1 unit is about 1 km)
  boxMin: [-2.4, 0.0, -2.4],           // the simulated air: 4.8 x 7.2 x 4.8
  boxSize: [4.8, 7.2, 4.8],
  vent: [0.0, 0.905, 0.0],
  moonDir: new THREE.Vector3(-0.62, 0.34, -0.71).normalize(),
};

const PARAM_FLOATS = 18 * 4;
const PRELUDE = /* wgsl */`
struct Params {
  grid: vec4f,   // NX, NY, NZ, dt
  box0: vec4f,   // box min xyz, cell size
  box1: vec4f,   // box size xyz, time
  vent: vec4f,   // vent xyz, radius
  src: vec4f,    // jet speed, heat, ash, intensity
  phys: vec4f,   // buoyancy per heat, weight per ash, vorticity confinement, tropopause height
  phys2: vec4f,  // stratification below, stratification above, heat decay, ash decay
  phys3: vec4f,  // ash settling speed, glow decay, steam decay, drag
  wind: vec4f,   // wind x, wind z, turbulence, frame
  moon: vec4f,   // direction to the moon, extinction
  bolt: vec4f,   // lightning light position, on
  ventL: vec4f,  // vent light position, lava steam rate
  terr: vec4f,   // terrain half size, lava grid size, ground grid size, sea level
  lava: vec4f,   // mobility, yield thickness, yield growth on cooling, effusion rate
  lava2: vec4f,  // radiative cooling, conductive cooling, solidus, freezing rate
  lava3: vec4f,  // lava dt, mass per deposited bomb, lava vent radius, visible thickness
  fiss: vec4f,   // x,z of the two fissures on the flank where lava comes out
  phys4: vec4f,  // over-relaxation factor, size of the light grid
};
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rnd3(p: vec3u) -> f32 { return f32(pcg(p.x + pcg(p.y + pcg(p.z)))) * (1.0 / 4294967295.0); }
`;

const NOISE2D = /* wgsl */`
fn h21(i: vec2f) -> f32 { let q = vec2u(vec2i(i) + vec2i(32768)); return f32(pcg(q.x + pcg(q.y))) * (1.0 / 4294967295.0); }
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), u.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p0: vec2f, oct: i32) -> f32 {
  var a = 0.5; var s = 0.0; var p = p0;
  for (var i = 0; i < oct; i++) { s += a * vnoise(p); p = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + vec2f(17.7, 9.2); a *= 0.5; }
  return s;
}
fn ridged(p0: vec2f, oct: i32) -> f32 {
  var a = 0.5; var s = 0.0; var p = p0; var w = 1.0;
  for (var i = 0; i < oct; i++) {
    var n = 1.0 - abs(2.0 * vnoise(p) - 1.0); n = n * n;
    s += a * n * w; w = clamp(n * 1.6, 0.0, 1.0);
    p = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.07 + vec2f(5.3, 31.1); a *= 0.5;
  }
  return s;
}
`;

// ---------------------------------------------------------------- terrain

const K_TERRAIN = PRELUDE + NOISE2D + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var dst: texture_storage_2d<r32float, write>;
const RC = 0.165;          // crater rim radius
const BREACH = 1.93;      // azimuth of the gap in the rim, where lava leaves the crater
fn terrainH(p: vec2f) -> f32 {
  let warp = vec2f(fbm(p * 0.9 + vec2f(3.1, 7.7), 4), fbm(p * 0.9 + vec2f(13.5, 1.3), 4)) - 0.5;
  let q = p + warp * 0.34 * smoothstep(0.15, 0.9, length(p));   // the summit stays over the origin
  let r = length(q);
  let dir = q / max(r, 1e-4);
  let x = max(r - RC, 0.0);
  // a steep cone on a broad base
  var h = 0.50 * exp(-x / 0.52) + 0.66 * exp(-x / 1.18);
  // gullies that run downhill: noise sampled around a circle, so there is no seam in azimuth
  let gm = smoothstep(0.02, 0.35, x) * (1.0 - smoothstep(0.8, 2.3, r));
  let g = ridged(dir * 2.6 + vec2f(r * 0.55, -r * 0.35) + warp * 1.5, 5);
  h += gm * (g - 0.42) * 0.20 * (0.35 + h);
  h += (fbm(p * 5.0 + 40.0, 5) - 0.5) * 0.05 * smoothstep(0.0, 0.4, x);
  h += (fbm(p * 23.0, 4) - 0.5) * 0.010;
  // the gap in the rim and the chute below it
  let da = atan2(sin(atan2(q.y, q.x) - BREACH), cos(atan2(q.y, q.x) - BREACH));
  let br = exp(-(da * da) / 0.16);
  h -= br * 0.085 * smoothstep(RC * 0.55, RC * 1.05, r) * (1.0 - smoothstep(0.25, 1.5, r));
  // crater bowl
  let fl = 1.16 - 0.135 + 0.012 * fbm(p * 30.0, 3);
  let bowl = 1.0 - smoothstep(RC * 0.50, RC * 1.04, r);
  h = mix(h, fl, bowl * bowl * (3.0 - 2.0 * bowl));
  // sea
  h -= 0.165 + (fbm(p * 1.3 + 70.0, 4) - 0.5) * 0.10;
  // sea floor falls away gently
  if (h < 0.0) { h *= 0.5; }
  return h;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = u32(U.terr.y);
  if (id.x >= n || id.y >= n) { return; }
  let p = ((vec2f(id.xy) + 0.5) / f32(n) * 2.0 - 1.0) * U.terr.x;
  textureStore(dst, vec2i(id.xy), vec4f(terrainH(p), 0.0, 0.0, 0.0));
}`;

// height, slope and a baked moon shadow, for the terrain material
const K_TERRAIN_DERIVE = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var hb: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
fn H(c: vec2i, n: i32) -> f32 { return textureLoad(hb, clamp(c, vec2i(0), vec2i(n - 1)), 0).x; }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(U.terr.y);
  let c = vec2i(id.xy);
  if (c.x >= n || c.y >= n) { return; }
  let dx = 2.0 * U.terr.x / f32(n);
  let h = H(c, n);
  let gx = (H(c + vec2i(1, 0), n) - H(c - vec2i(1, 0), n)) / (2.0 * dx);
  let gz = (H(c + vec2i(0, 1), n) - H(c - vec2i(0, 1), n)) / (2.0 * dx);
  // soft shadow of the moon across the height field
  let m = U.moon.xyz;
  var sh = 1.0;
  var t = dx * 1.5;
  let p0 = vec3f((f32(c.x) + 0.5) * dx - U.terr.x, max(h, 0.0) + 0.004, (f32(c.y) + 0.5) * dx - U.terr.x);
  for (var i = 0; i < 80; i++) {
    let q = p0 + m * t;
    let qc = vec2i(floor((q.xz + U.terr.x) / dx));
    if (qc.x < 0 || qc.y < 0 || qc.x >= n || qc.y >= n) { break; }
    let d = q.y - max(H(qc, n), 0.0);
    sh = min(sh, 10.0 * d / t + 0.5);
    if (sh <= 0.0) { break; }
    t *= 1.06; t += dx * 0.5;
  }
  textureStore(dst, c, vec4f(h, gx, gz, clamp(sh, 0.0, 1.0)));
}`;

// ground height per column of the air grid
const K_GROUND = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var hb: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<r32float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let G = vec2u(u32(U.grid.x), u32(U.grid.z));
  if (id.x >= G.x || id.y >= G.y) { return; }
  let n = i32(U.terr.y);
  var g = -1.0;
  for (var j = 0; j < 3; j++) { for (var i = 0; i < 3; i++) {
    let w = U.box0.xz + (vec2f(id.xy) + (vec2f(f32(i), f32(j)) + 0.5) / 3.0) * U.box0.w;
    let c = vec2i(floor((w + U.terr.x) / (2.0 * U.terr.x) * f32(n)));
    g = max(g, textureLoad(hb, clamp(c, vec2i(0), vec2i(n - 1)), 0).x);
  } }
  textureStore(dst, vec2i(id.xy), vec4f(g, 0.0, 0.0, 0.0));
}`;

// tiling 3D noise that erodes the edge of the ash into billows
const K_NOISE = /* wgsl */`
@group(0) @binding(0) var dst: texture_storage_3d<rgba8unorm, write>;
const N = 64u;
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn h3(c: vec3u, salt: u32) -> vec3f {
  let a = pcg(c.x + pcg(c.y + pcg(c.z + salt)));
  let b = pcg(a); let d = pcg(b);
  return vec3f(f32(a), f32(b), f32(d)) * (1.0 / 4294967295.0);
}
fn wrap(c: vec3i, per: i32) -> vec3u { return vec3u(((c % per) + per) % per); }
fn worley(p: vec3f, per: i32, salt: u32) -> f32 {
  let ip = vec3i(floor(p)); let fp = fract(p);
  var d = 9.0;
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec3i(x, y, z);
    let v = vec3f(o) + h3(wrap(ip + o, per), salt) - fp;
    d = min(d, dot(v, v));
  } } }
  return 1.0 - clamp(sqrt(d), 0.0, 1.0);
}
fn vnoise(p: vec3f, per: i32, salt: u32) -> f32 {
  let ip = vec3i(floor(p)); let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  var acc = 0.0;
  for (var z = 0; z <= 1; z++) { for (var y = 0; y <= 1; y++) { for (var x = 0; x <= 1; x++) {
    let o = vec3i(x, y, z);
    let w = mix(1.0 - u.x, u.x, f32(x)) * mix(1.0 - u.y, u.y, f32(y)) * mix(1.0 - u.z, u.z, f32(z));
    acc += w * h3(wrap(ip + o, per), salt).x;
  } } }
  return acc;
}
fn smooth3(p: vec3f, salt: u32) -> f32 {
  return vnoise(p * 4.0, 4, salt) * 0.55 + vnoise(p * 8.0, 8, salt + 20u) * 0.30 + vnoise(p * 16.0, 16, salt + 40u) * 0.15;
}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let p = (vec3f(id) + 0.5) / f32(N);
  // rgb: three smooth fields, read as a vector that pushes the ash surface about. a: round billows.
  let billow = worley(p * 4.0, 4, 1u) * 0.55 + worley(p * 8.0, 8, 2u) * 0.28 + worley(p * 16.0, 16, 3u) * 0.17;
  textureStore(dst, id, vec4f(smooth3(p, 9u), smooth3(p, 109u), smooth3(p, 209u), billow));
}`;

// ---------------------------------------------------------------- lava

const K_LAVA_FLUX = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var hb: texture_2d<f32>;
@group(0) @binding(2) var L: texture_2d<f32>;     // thickness, temperature, frozen rock, unused
@group(0) @binding(3) var F: texture_storage_2d<rgba32float, write>;   // outflow to +x, -x, +z, -z
// how much a cell with surface Hc and mobile thickness he gives the neighbour at nc: at most half the drop between them
fn give(nc: vec2i, n: i32, Hc: f32, he: f32) -> f32 {
  if (nc.x < 0 || nc.y < 0 || nc.x >= n || nc.y >= n) { return 0.0; }
  let sn = textureLoad(L, nc, 0);
  return max(0.0, min(he, (Hc - (textureLoad(hb, nc, 0).x + sn.z + sn.x)) * 0.5));
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(U.terr.y);
  let c = vec2i(id.xy);
  if (c.x >= n || c.y >= n) { return; }
  let s = textureLoad(L, c, 0);
  let cool = 1.0 - s.y;
  // lava moves only where it is thicker than its yield thickness, which grows as it cools
  let he = max(0.0, s.x - U.lava.y * (1.0 + U.lava.z * cool * cool));
  var q = vec4f(0.0);
  if (he > 0.0) {
    let Hc = textureLoad(hb, c, 0).x + s.z + s.x;
    q = vec4f(give(c + vec2i(1, 0), n, Hc, he), give(c - vec2i(1, 0), n, Hc, he), give(c + vec2i(0, 1), n, Hc, he), give(c - vec2i(0, 1), n, Hc, he));
    q *= U.lava.x * (0.12 + 0.88 * s.y * s.y);
    let tot = q.x + q.y + q.z + q.w;
    if (tot > he) { q *= he / tot; }
  }
  textureStore(F, c, q);
}`;

const K_LAVA_UPDATE = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var hb: texture_2d<f32>;
@group(0) @binding(2) var L: texture_2d<f32>;
@group(0) @binding(3) var F: texture_2d<f32>;
@group(0) @binding(4) var dst: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var<storage, read_write> dep: array<atomic<i32>>;   // lava bombs that landed in each cell
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(U.terr.y);
  let c = vec2i(id.xy);
  if (c.x >= n || c.y >= n) { return; }
  let s = textureLoad(L, c, 0);
  let f = textureLoad(F, c, 0);
  var h = s.x - (f.x + f.y + f.z + f.w);
  var heat = h * s.y;
  // what the four neighbours sent this way
  if (c.x + 1 < n) { let q = textureLoad(F, c + vec2i(1, 0), 0).y; h += q; heat += q * textureLoad(L, c + vec2i(1, 0), 0).y; }
  if (c.x > 0)     { let q = textureLoad(F, c - vec2i(1, 0), 0).x; h += q; heat += q * textureLoad(L, c - vec2i(1, 0), 0).y; }
  if (c.y + 1 < n) { let q = textureLoad(F, c + vec2i(0, 1), 0).w; h += q; heat += q * textureLoad(L, c + vec2i(0, 1), 0).y; }
  if (c.y > 0)     { let q = textureLoad(F, c - vec2i(0, 1), 0).z; h += q; heat += q * textureLoad(L, c - vec2i(0, 1), 0).y; }
  let dt = U.lava3.x;
  let dx = 2.0 * U.terr.x / f32(n);
  let w = (vec2f(c) + 0.5) * dx - U.terr.x;
  // a lake in the crater, and two fissures on the flank that feed the flows
  let rv = length(w - U.vent.xz) / (U.lava3.z * 1.6);
  if (rv < 1.0 && h < 0.006) { let add = 0.35 * U.lava.w * dt * (1.0 - rv * rv); h += add; heat += add; }   // the lake only tops itself up
  let r1 = length(w - U.fiss.xy) / U.lava3.z;
  if (r1 < 1.0 && h < 0.02) { let add = U.lava.w * dt * (1.0 - r1 * r1); h += add; heat += add; }
  let r2 = length(w - U.fiss.zw) / U.lava3.z;
  if (r2 < 1.0 && h < 0.02) { let add = 0.55 * U.lava.w * dt * (1.0 - r2 * r2); h += add; heat += add; }
  // spatter from the fountain
  let m = f32(atomicExchange(&dep[c.y * n + c.x], 0)) * U.lava3.y;
  if (m > 0.0) { h += m; heat += m * 0.92; }
  var T = clamp(heat / max(h, 1e-9), 0.0, 1.0);
  // cooling: radiation from the surface, and conduction that takes thin lava fastest
  let base = textureLoad(hb, c, 0).x + s.z;
  var cool = U.lava2.x * T * T * T * T + U.lava2.y * T / (h / U.lava3.w + 0.2);
  if (base < U.terr.w) { cool = cool * 6.0 + 0.3; }   // the sea quenches it
  T = max(0.0, T - cool * dt);
  var rock = s.z;
  if (T < U.lava2.z) {
    let fr = min(1.0, U.lava2.w * dt * (1.0 - T / U.lava2.z) + 0.002);
    // frozen lava raises the ground only a little, and only so far: most of a flow's volume is lost to this model
    rock = min(rock + h * fr * 0.25, 0.012); h -= h * fr;
  }
  if (h < 2e-6) { h = 0.0; T = 0.0; }
  textureStore(dst, c, vec4f(h, T, rock, 0.0));
}`;

// what the materials read: added height, heat, and the slope of the added height
const K_LAVA_SHOW = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var L: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
fn A(c: vec2i, n: i32) -> f32 { let s = textureLoad(L, clamp(c, vec2i(0), vec2i(n - 1)), 0); return s.x + s.z; }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(U.terr.y);
  let c = vec2i(id.xy);
  if (c.x >= n || c.y >= n) { return; }
  let s = textureLoad(L, c, 0);
  let dx = 2.0 * U.terr.x / f32(n);
  let gx = (A(c + vec2i(1, 0), n) - A(c - vec2i(1, 0), n)) / (2.0 * dx);
  let gz = (A(c + vec2i(0, 1), n) - A(c - vec2i(0, 1), n)) / (2.0 * dx);
  let e = s.y * clamp(s.x / U.lava3.w, 0.0, 1.0);
  textureStore(dst, c, vec4f(s.x + s.z, e, gx, gz));
}`;

// a blurred, low-resolution copy of the lava's light, for the glow it throws on rock and fume
const K_LAVA_GLOW = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let m = vec2u(128u, 128u);
  if (id.x >= m.x || id.y >= m.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(m);
  let n = U.terr.y;
  let r = 1.6 / f32(m.x);
  var acc = 0.0; var wsum = 0.0;
  for (var j = -4; j <= 4; j++) { for (var i = -4; i <= 4; i++) {
    let o = vec2f(f32(i), f32(j)) / 4.0;
    let w = exp(-2.2 * dot(o, o));
    let e = textureSampleLevel(src, smp, uv + o * r + 0.5 / n, 0.0).y;
    acc += w * e * e; wsum += w;
  } }
  textureStore(dst, vec2i(id.xy), vec4f(acc / wsum, 0.0, 0.0, 0.0));
}`;

// ---------------------------------------------------------------- plume

const GRID = /* wgsl */`
fn solid(c: vec3i) -> bool {
  if (c.y < 0) { return true; }
  let G = vec2i(i32(U.grid.x), i32(U.grid.z));
  let g = textureLoad(ground, clamp(c.xz, vec2i(0), G - 1), 0).x;
  return U.box0.y + (f32(c.y) + 0.5) * U.box0.w < g;
}
fn windAt(y: f32) -> vec3f { let k = 0.25 + 0.75 * smoothstep(0.8, 4.5, y); return vec3f(U.wind.x, 0.0, U.wind.y) * k; }
`;

const K_CURL = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var vel: texture_3d<f32>;
@group(0) @binding(2) var dst: texture_storage_3d<rgba16float, write>;
fn V(c: vec3i, G: vec3i) -> vec3f { return textureLoad(vel, clamp(c, vec3i(0), G - 1), 0).xyz; }
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  let xp = V(c + vec3i(1, 0, 0), G); let xm = V(c - vec3i(1, 0, 0), G);
  let yp = V(c + vec3i(0, 1, 0), G); let ym = V(c - vec3i(0, 1, 0), G);
  let zp = V(c + vec3i(0, 0, 1), G); let zm = V(c - vec3i(0, 0, 1), G);
  let w = vec3f((yp.z - ym.z) - (zp.y - zm.y), (zp.x - zm.x) - (xp.z - xm.z), (xp.y - xm.y) - (yp.x - ym.x)) / (2.0 * U.box0.w);
  textureStore(dst, c, vec4f(w, length(w)));
}`;

const K_ADV_VEL = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var vel: texture_3d<f32>;
@group(0) @binding(2) var sca: texture_3d<f32>;
@group(0) @binding(3) var curl: texture_3d<f32>;
@group(0) @binding(4) var ground: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var dst: texture_storage_3d<rgba16float, write>;
${GRID}
fn CW(c: vec3i, G: vec3i) -> f32 { return textureLoad(curl, clamp(c, vec3i(0), G - 1), 0).w; }
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  if (solid(c)) { textureStore(dst, c, vec4f(0.0)); return; }
  let dt = U.grid.w; let h = U.box0.w;
  let pos = vec3f(c) + 0.5;
  let wp = U.box0.xyz + pos * h;
  let v0 = textureLoad(vel, c, 0).xyz;
  let back = pos - (v0 + windAt(wp.y)) * (dt / h);
  var v = textureSampleLevel(vel, smp, back / vec3f(G), 0.0).xyz;
  let s = textureLoad(sca, c, 0);
  // hot gas rises, ash weighs it down, steam is a little lighter than air
  v.y += dt * (U.phys.x * s.y - U.phys.y * s.x + 0.25 * U.phys.x * s.z);
  // vorticity confinement puts back the small eddies that the coarse grid smears out
  let wc = textureLoad(curl, c, 0).xyz;
  let grad = vec3f(CW(c + vec3i(1, 0, 0), G) - CW(c - vec3i(1, 0, 0), G), CW(c + vec3i(0, 1, 0), G) - CW(c - vec3i(0, 1, 0), G), CW(c + vec3i(0, 0, 1), G) - CW(c - vec3i(0, 0, 1), G));
  let gl = length(grad);
  if (gl > 1e-5) {
    // only where there is ash or steam to stir, and never more than a bounded push: unbounded, it feeds on itself
    var f = U.phys.z * h * cross(grad / gl, wc) * smoothstep(0.01, 0.12, s.x + s.z);
    let fl = length(f);
    if (fl > 5.0) { f *= 5.0 / fl; }
    v += dt * f;
  }
  v *= 1.0 - dt * U.phys3.w;
  let sp = length(v);
  if (sp > 5.0) { v *= 5.0 / sp; }
  // the jet at the vent, shaken so the column is never symmetric
  let d = wp - U.vent.xyz;
  let rr = length(d.xz) / U.vent.w;
  if (rr < 1.0 && d.y > -h && d.y < 3.0 * h) {
    let fr = u32(U.wind.w);
    let j = vec3f(rnd3(vec3u(c) + vec3u(fr, 0u, 0u)), rnd3(vec3u(c) + vec3u(0u, fr, 7u)), rnd3(vec3u(c) + vec3u(3u, 0u, fr))) - 0.5;
    let k = (1.0 - rr * rr) * U.src.w;
    let jet = vec3f(j.x * U.wind.z, 1.0 + j.y * 0.5 * U.wind.z, j.z * U.wind.z) * U.src.x;
    v = mix(v, jet, clamp(k * 1.5, 0.0, 1.0));
  }
  textureStore(dst, c, vec4f(v, 0.0));
}`;

const K_ADV_SCA = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var vel: texture_3d<f32>;
@group(0) @binding(2) var sca: texture_3d<f32>;      // ash, heat, steam, glow
@group(0) @binding(3) var ground: texture_2d<f32>;
@group(0) @binding(4) var lava: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var dst: texture_storage_3d<rgba16float, write>;
${GRID}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  // whatever reaches the edge of the box has left
  if (solid(c) || c.x == 0 || c.z == 0 || c.x == G.x - 1 || c.z == G.z - 1 || c.y == G.y - 1) { textureStore(dst, c, vec4f(0.0)); return; }
  let dt = U.grid.w; let h = U.box0.w;
  let pos = vec3f(c) + 0.5;
  let wp = U.box0.xyz + pos * h;
  let v = textureLoad(vel, c, 0).xyz;
  let back = pos - (v + windAt(wp.y)) * (dt / h);
  var s = textureSampleLevel(sca, smp, back / vec3f(G), 0.0);
  // ash falls through the gas
  s.x = textureSampleLevel(sca, smp, (back + vec3f(0.0, U.phys3.x * dt / h, 0.0)) / vec3f(G), 0.0).x;
  // rising air cools against the stratified atmosphere, which is what stops the column and spreads it
  let strat = mix(U.phys2.x, U.phys2.y, smoothstep(U.phys.w - 0.6, U.phys.w + 0.6, wp.y));
  s.y -= strat * v.y * dt;
  s.y *= exp(-U.phys2.z * dt);
  s.x *= exp(-U.phys2.w * dt);
  // toward the walls of the box the ash thins out, so the umbrella fades before it reaches them
  let wall = max(abs(pos.x / f32(G.x) - 0.5), abs(pos.z / f32(G.z) - 0.5)) * 2.0;
  s.x *= exp(-dt * 0.9 * smoothstep(0.62, 1.0, wall));
  s.z *= exp(-U.phys3.z * dt);
  s.w *= exp(-U.phys3.y * dt);
  // the vent
  let d = wp - U.vent.xyz;
  let rr = length(d.xz) / U.vent.w;
  if (rr < 1.0 && d.y > -h && d.y < 3.0 * h) {
    let k = clamp((1.0 - rr * rr) * 1.5, 0.0, 1.0) * clamp(U.src.w * 4.0, 0.0, 1.0);
    s = mix(s, vec4f(U.src.z, U.src.y, 0.0, 1.0), k);
  }
  // lava heats the air just above it, and boils the sea where it enters
  if (!solid(c) && solid(c - vec3i(0, 1, 0))) {
    let uv = (wp.xz + U.terr.x) / (2.0 * U.terr.x);
    let e = textureSampleLevel(lava, smp, uv, 0.0).y;
    let g = textureLoad(ground, c.xz, 0).x;
    if (e > 0.05) {
      let coast = (1.0 - smoothstep(0.0, 0.04, g)) * (1.0 - smoothstep(1.9, 2.15, length(wp.xz)));
      s.z += dt * U.ventL.w * e * coast;
      s.y += dt * e * (0.3 + 0.5 * coast);
    }
  }
  textureStore(dst, c, clamp(s, vec4f(0.0, -1.0, 0.0, 0.0), vec4f(4.0, 3.0, 4.0, 2.0)));
}`;

const K_DIV = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var vel: texture_3d<f32>;
@group(0) @binding(2) var dst: texture_storage_3d<r32float, write>;
fn V(c: vec3i, G: vec3i) -> vec3f { if (c.y < 0) { return vec3f(0.0); } return textureLoad(vel, clamp(c, vec3i(0), G - 1), 0).xyz; }
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  let d = V(c + vec3i(1, 0, 0), G).x - V(c - vec3i(1, 0, 0), G).x + V(c + vec3i(0, 1, 0), G).y - V(c - vec3i(0, 1, 0), G).y + V(c + vec3i(0, 0, 1), G).z - V(c - vec3i(0, 0, 1), G).z;
  textureStore(dst, c, vec4f(0.5 * d, 0.0, 0.0, 0.0));
}`;

// pressure, in a storage buffer so it can be relaxed in place: red cells, then black cells, each reading
// only the other colour (successive over-relaxation). It converges several times faster than Jacobi
// iteration between two textures. Cells inside the mountain hold a sentinel so a neighbour knows them
// without another lookup.
const PRESSURE = /* wgsl */`
const WALL = 1.0e30;
fn P(c: vec3i, G: vec3i, pc: f32) -> f32 {
  if (c.y < 0) { return pc; }                                             // the sea is a floor
  if (c.x < 0 || c.z < 0 || c.x >= G.x || c.z >= G.z || c.y >= G.y) { return 0.0; }   // the sides and top are open
  let p = prs[c.x + G.x * (c.y + G.y * c.z)];
  if (p > 1.0e29) { return pc; }
  return p;
}
`;
const K_PINIT = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var ground: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> prs: array<f32>;
${GRID}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  prs[c.x + G.x * (c.y + G.y * c.z)] = select(0.0, 1.0e30, solid(c));
}`;
const K_SOR = color => PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var dvg: texture_3d<f32>;
@group(0) @binding(2) var<storage, read_write> prs: array<f32>;
${PRESSURE}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz);
  let c = vec3i(2 * i32(gid.x) + ((i32(gid.y) + i32(gid.z) + ${color}) & 1), i32(gid.y), i32(gid.z));
  if (any(c >= G)) { return; }
  let i = c.x + G.x * (c.y + G.y * c.z);
  let pc = prs[i];
  if (pc > 1.0e29) { return; }
  let sum = P(c + vec3i(1, 0, 0), G, pc) + P(c - vec3i(1, 0, 0), G, pc) + P(c + vec3i(0, 1, 0), G, pc) + P(c - vec3i(0, 1, 0), G, pc) + P(c + vec3i(0, 0, 1), G, pc) + P(c - vec3i(0, 0, 1), G, pc);
  prs[i] = mix(pc, (sum - textureLoad(dvg, c, 0).x) / 6.0, U.phys4.x);
}`;
const K_PROJECT = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var<storage, read_write> prs: array<f32>;
@group(0) @binding(2) var vel: texture_3d<f32>;
@group(0) @binding(3) var dst: texture_storage_3d<rgba16float, write>;
${PRESSURE}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let G = vec3i(U.grid.xyz); let c = vec3i(gid);
  if (any(c >= G)) { return; }
  let pc = prs[c.x + G.x * (c.y + G.y * c.z)];
  if (pc > 1.0e29) { textureStore(dst, c, vec4f(0.0)); return; }
  let g = vec3f(P(c + vec3i(1, 0, 0), G, pc) - P(c - vec3i(1, 0, 0), G, pc), P(c + vec3i(0, 1, 0), G, pc) - P(c - vec3i(0, 1, 0), G, pc), P(c + vec3i(0, 0, 1), G, pc) - P(c - vec3i(0, 0, 1), G, pc));
  textureStore(dst, c, vec4f(textureLoad(vel, c, 0).xyz - 0.5 * g, 0.0));
}`;

// how much of each light reaches each cell: moon, vent glow, lightning, open sky
const K_LIGHT = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var sca: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var dst: texture_storage_3d<rgba16float, write>;
fn dens(p: vec3f) -> f32 {
  let u = (p - U.box0.xyz) / U.box1.xyz;
  if (any(u < vec3f(0.0)) || any(u > vec3f(1.0))) { return 0.0; }
  let s = textureSampleLevel(sca, smp, u, 0.0);
  return smoothstep(0.035, 0.16, s.x) * 1.6 + min(s.z * 0.5, 0.5);
}
fn through(p: vec3f, dir: vec3f, dist: f32, steps: i32) -> f32 {
  let ds = dist / f32(steps);
  var tau = 0.0;
  for (var i = 0; i < steps; i++) { tau += dens(p + dir * ((f32(i) + 0.5) * ds)); }
  return exp(-U.moon.w * tau * ds);
}
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let m = vec3u(U.phys4.yzw);
  if (any(gid >= m)) { return; }
  let p = U.box0.xyz + (vec3f(gid) + 0.5) / vec3f(m) * U.box1.xyz;
  let tm = through(p, U.moon.xyz, 2.6, 16);
  // the glow of the summit comes from a disc, crater and fountain and fresh lava together: light from its nearest point
  let rx = p.xz - U.ventL.xz; let rl = length(rx);
  let disc = U.ventL.xz + rx / max(rl, 1e-4) * min(rl, 0.42);
  let dv = vec3f(disc.x, U.ventL.y, disc.y) - p; let lv = length(dv);
  let tv = through(p, dv / max(lv, 1e-4), lv, 14);
  var tb = 0.0;
  if (U.bolt.w > 0.5) { let db = U.bolt.xyz - p; let lb = length(db); tb = through(p, db / max(lb, 1e-4), lb, 14); }
  let tu = through(p, vec3f(0.0, 1.0, 0.0), 1.4, 7);
  textureStore(dst, vec3i(gid), vec4f(tm, tv, tb, tu));
}`;

// a coarse copy of the ash that the page reads back, to know where the column is
const PROBE = [8, 12, 8];
const K_PROBE = PRELUDE + /* wgsl */`
@group(0) @binding(0) var<uniform> U: Params;
@group(0) @binding(1) var sca: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<storage, read_write> outp: array<f32>;
@group(0) @binding(4) var vel: texture_3d<f32>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let m = vec3u(${PROBE[0]}u, ${PROBE[1]}u, ${PROBE[2]}u);
  if (any(gid >= m)) { return; }
  var a = 0.0; var sp = 0.0;
  for (var k = 0; k < 2; k++) { for (var j = 0; j < 2; j++) { for (var i = 0; i < 2; i++) {
    let u = (vec3f(gid) + (vec3f(f32(i), f32(j), f32(k)) + 0.5) * 0.5) / vec3f(m);
    a = max(a, textureSampleLevel(sca, smp, u, 0.0).x);
    sp = max(sp, length(textureSampleLevel(vel, smp, u, 0.0).xyz));
  } } }
  let i = gid.x + m.x * (gid.y + m.y * gid.z);
  outp[2u * i] = a + U.grid.w * 0.0;
  outp[2u * i + 1u] = sp;
}`;

// ---------------------------------------------------------------- the stepper

const TU = GPUTextureUsage;

export class Sim {
  constructor(renderer, cfg, log = () => {}) {
    this.renderer = renderer;
    this.device = renderer.backend.device;
    this.cfg = cfg;                 // { n, lavaN, jacobi, lavaSteps }
    this.log = log;
    this.frame = 0;
    this.time = 0;
    this.params = new Float32Array(PARAM_FLOATS);
    this.probe = null;              // last coarse ash grid read back
    this._probeBusy = false;
    this.grid = [cfg.n, Math.round(cfg.n * 1.5 / 4) * 4, cfg.n];
    this.lgrid = this.grid.map(v => Math.max(4, Math.round(v / 2 / 4) * 4));
    this.cell = WORLD.boxSize[0] / cfg.n;
    // values a caller may change between steps
    this.p = {
      dt: 1 / 60, intensity: 1, jet: 1.5, heat: 1.0, ash: 1.6, ventR: 0.22,
      buoy: 7.0, weight: 2.4, vort: 4.0, tropo: 4.4, stratLo: 0.03, stratHi: 0.5,
      heatDecay: 0.05, ashDecay: 0.022, settle: 0.03, glowDecay: 2.0, steamDecay: 0.2, drag: 0.02,
      windX: 0.42, windZ: 0.14, turb: 0.9, sigma: 14,
      bolt: [0, 3, 0], boltOn: 0, ventLight: [0, WORLD.vent[1] + 0.16, 0], steam: 2.0,
      mob: 0.235, yield: 0.0016, yieldCool: 9, rate: 0.011, coolRad: 0.045, coolCond: 0.0016, solidus: 0.22, freeze: 0.5,
      lavaDt: 1 / 60, bombMass: 0.00003, lavaVentR: 0.05, hVis: 0.0035,
      fiss: [-0.095, 0.245, 0.27, 0.11], omega: 1.8,
    };
  }

  _tex3(format, [w, h, d]) {
    return this.device.createTexture({ size: [w, h, d], dimension: '3d', format, usage: TU.STORAGE_BINDING | TU.TEXTURE_BINDING | TU.COPY_SRC | TU.COPY_DST });
  }
  _tex2(format, w, h = w) {
    return this.device.createTexture({ size: [w, h], format, usage: TU.STORAGE_BINDING | TU.TEXTURE_BINDING | TU.COPY_SRC | TU.COPY_DST });
  }
  // a three.js storage texture that materials can sample, plus its GPU handle
  _three3([w, h, d], type = THREE.HalfFloatType, repeat = false) {
    const t = new THREE.Storage3DTexture(w, h, d);
    t.type = type; t.format = THREE.RGBAFormat; t.generateMipmaps = false;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    if (repeat) t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
    this.renderer.initTexture(t);
    return t;
  }
  _three2(w, h = w) {
    const t = new THREE.StorageTexture(w, h);
    t.type = THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.generateMipmaps = false;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    this.renderer.initTexture(t);
    return t;
  }
  gpu(t) { return this.renderer.backend.get(t).texture; }
  _view(t) { return (t.isTexture ? this.gpu(t) : t).createView({ baseMipLevel: 0, mipLevelCount: 1 }); }

  async _kernel(name, code) {
    const module = this.device.createShaderModule({ label: name, code });
    const info = await module.getCompilationInfo();
    for (const m of info.messages) {
      if (m.type === 'error') this.log('error', `shader ${name}: ${m.message} (line ${m.lineNum}:${m.linePos})`);
    }
    const pipeline = await this.device.createComputePipelineAsync({ label: name, layout: 'auto', compute: { module, entryPoint: 'main' } });
    return pipeline;
  }
  _bind(pipeline, resources) {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((r, i) => ({ binding: i, resource: r })).filter(e => e.resource !== null),
    });
  }

  async init() {
    const d = this.device, c = this.cfg, G = this.grid;
    this.ubo = d.createBuffer({ size: PARAM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.uboRes = { buffer: this.ubo };
    this.linear = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });

    // textures three.js reads
    this.tex = {
      sca: this._three3(G), vel: this._three3(G), light: this._three3(this.lgrid),
      noise: this._three3([64, 64, 64], THREE.UnsignedByteType, true),
      terr: this._three2(c.lavaN), lava: this._three2(c.lavaN), glow: this._three2(128),
    };
    // internal
    this.scaB = this._tex3('rgba16float', G); this.velB = this._tex3('rgba16float', G); this.curl = this._tex3('rgba16float', G);
    this.dvg = this._tex3('r32float', G);
    this.prs = d.createBuffer({ size: G[0] * G[1] * G[2] * 4, usage: GPUBufferUsage.STORAGE });
    this.hBase = this._tex2('r32float', c.lavaN); this.ground = this._tex2('r32float', G[0], G[2]);
    this.LA = this._tex2('rgba32float', c.lavaN); this.LB = this._tex2('rgba32float', c.lavaN); this.F = this._tex2('rgba32float', c.lavaN);
    this.probeBuf = d.createBuffer({ size: PROBE[0] * PROBE[1] * PROBE[2] * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.probeRead = d.createBuffer({ size: PROBE[0] * PROBE[1] * PROBE[2] * 8, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

    const t0 = performance.now();
    const names = { terrain: K_TERRAIN, derive: K_TERRAIN_DERIVE, ground: K_GROUND, noise: K_NOISE, lavaFlux: K_LAVA_FLUX, lavaUpdate: K_LAVA_UPDATE, lavaShow: K_LAVA_SHOW, lavaGlow: K_LAVA_GLOW,
      curl: K_CURL, advVel: K_ADV_VEL, advSca: K_ADV_SCA, div: K_DIV, pinit: K_PINIT, sor0: K_SOR(0), sor1: K_SOR(1), project: K_PROJECT, light: K_LIGHT, probe: K_PROBE };
    const built = await Promise.all(Object.entries(names).map(([k, code]) => this._kernel(k, code).then(p => [k, p])));
    this.k = Object.fromEntries(built);
    this.compileMs = Math.round(performance.now() - t0);

    const u = this.uboRes, v = t => this._view(t), k = this.k, s = this.linear, T = this.tex;
    this.bg = {
      terrain: this._bind(k.terrain, [u, v(this.hBase)]),
      derive: this._bind(k.derive, [u, v(this.hBase), v(T.terr)]),
      ground: this._bind(k.ground, [u, v(this.hBase), v(this.ground)]),
      noise: this._bind(k.noise, [v(T.noise)]),
      lavaFlux: [this._bind(k.lavaFlux, [u, v(this.hBase), v(this.LA), v(this.F)]), this._bind(k.lavaFlux, [u, v(this.hBase), v(this.LB), v(this.F)])],
      lavaShow: [this._bind(k.lavaShow, [u, v(this.LA), v(T.lava)]), this._bind(k.lavaShow, [u, v(this.LB), v(T.lava)])],
      lavaGlow: this._bind(k.lavaGlow, [u, v(T.lava), s, v(T.glow)]),
      curl: this._bind(k.curl, [u, v(T.vel), v(this.curl)]),
      advVel: this._bind(k.advVel, [u, v(T.vel), v(T.sca), v(this.curl), v(this.ground), s, v(this.velB)]),
      advSca: this._bind(k.advSca, [u, v(T.vel), v(T.sca), v(this.ground), v(T.lava), s, v(this.scaB)]),
      div: this._bind(k.div, [u, v(this.velB), v(this.dvg)]),
      pinit: this._bind(k.pinit, [u, v(this.ground), { buffer: this.prs }]),
      sor: [this._bind(k.sor0, [u, v(this.dvg), { buffer: this.prs }]), this._bind(k.sor1, [u, v(this.dvg), { buffer: this.prs }])],
      project: this._bind(k.project, [u, { buffer: this.prs }, v(this.velB), v(T.vel)]),
      light: this._bind(k.light, [u, v(T.sca), s, v(T.light)]),
      probe: this._bind(k.probe, [u, v(T.sca), s, { buffer: this.probeBuf }, v(T.vel)]),
    };
    this.lavaCur = 0;   // which of LA, LB holds the current lava state
    this.setDepositBuffer(d.createBuffer({ size: c.lavaN * c.lavaN * 4, usage: GPUBufferUsage.STORAGE }));

    // one-time work: terrain, its derived maps, the ground under the air grid, noise, pressure walls
    this._upload();
    const e = d.createCommandEncoder();
    this._run(e, k.terrain, this.bg.terrain, [c.lavaN, c.lavaN], 8);
    this._run(e, k.derive, this.bg.derive, [c.lavaN, c.lavaN], 8);
    this._run(e, k.ground, this.bg.ground, [G[0], G[2]], 8);
    this._run(e, k.noise, this.bg.noise, [64, 64, 64], 4);
    this._run(e, k.pinit, this.bg.pinit, G, 4);
    d.queue.submit([e.finish()]);
  }

  // the lava kernel reads and clears the buffer in which the particle kernel counts landed bombs
  setDepositBuffer(gpuBuffer) {
    const u = this.uboRes, v = t => this._view(t), k = this.k;
    this.bg.lavaUpdate = [
      this._bind(k.lavaUpdate, [u, v(this.hBase), v(this.LA), v(this.F), v(this.LB), { buffer: gpuBuffer }]),
      this._bind(k.lavaUpdate, [u, v(this.hBase), v(this.LB), v(this.F), v(this.LA), { buffer: gpuBuffer }]),
    ];
  }

  _run(encoder, pipeline, bindGroup, size, wg) {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(size[0] / wg), Math.ceil(size[1] / wg), size.length > 2 ? Math.ceil(size[2] / wg) : 1);
    pass.end();
  }

  _upload() {
    const f = this.params, p = this.p, G = this.grid, W = WORLD;
    const I = p.intensity;
    f.set([G[0], G[1], G[2], p.dt], 0);
    f.set([W.boxMin[0], W.boxMin[1], W.boxMin[2], this.cell], 4);
    f.set([W.boxSize[0], W.boxSize[1], W.boxSize[2], this.time], 8);
    f.set([W.vent[0], W.vent[1], W.vent[2], Math.max(p.ventR, this.cell * 2.2)], 12);
    f.set([p.jet * (0.35 + 0.65 * I), p.heat * (0.55 + 0.45 * I), p.ash * (0.45 + 0.55 * I), Math.min(1, I)], 16);
    f.set([p.buoy, p.weight, p.vort, p.tropo], 20);
    f.set([p.stratLo, p.stratHi, p.heatDecay, p.ashDecay], 24);
    f.set([p.settle, p.glowDecay, p.steamDecay, p.drag], 28);
    f.set([p.windX, p.windZ, p.turb, this.frame], 32);
    f.set([W.moonDir.x, W.moonDir.y, W.moonDir.z, p.sigma], 36);
    f.set([p.bolt[0], p.bolt[1], p.bolt[2], p.boltOn], 40);
    f.set([p.ventLight[0], p.ventLight[1], p.ventLight[2], p.steam], 44);
    f.set([W.terrHalf, this.cfg.lavaN, G[0], 0.0], 48);
    f.set([p.mob, p.yield, p.yieldCool, p.rate], 52);
    f.set([p.coolRad, p.coolCond, p.solidus, p.freeze], 56);
    f.set([p.lavaDt, p.bombMass, p.lavaVentR, p.hVis], 60);
    f.set([p.fiss[0], p.fiss[1], p.fiss[2], p.fiss[3]], 64);
    f.set([p.omega, this.lgrid[0], this.lgrid[1], this.lgrid[2]], 68);
    this.device.queue.writeBuffer(this.ubo, 0, f);
  }

  // advance the lava alone: used to let the flows develop before the first frame
  lavaOnly(steps) {
    this._upload();
    const e = this.device.createCommandEncoder();
    this._lava(e, steps);
    this.device.queue.submit([e.finish()]);
  }
  _lava(e, steps) {
    const n = [this.cfg.lavaN, this.cfg.lavaN], k = this.k;
    if (!this.bg.lavaUpdate) return;
    for (let i = 0; i < steps; i++) {
      this._run(e, k.lavaFlux, this.bg.lavaFlux[this.lavaCur], n, 8);
      this._run(e, k.lavaUpdate, this.bg.lavaUpdate[this.lavaCur], n, 8);
      this.lavaCur ^= 1;
    }
    this._run(e, k.lavaShow, this.bg.lavaShow[this.lavaCur], n, 8);
    this._run(e, k.lavaGlow, this.bg.lavaGlow, [128, 128], 8);
  }

  step({ air = true, lava = true, light = true } = {}) {
    const d = this.device, k = this.k, bg = this.bg, G = this.grid;
    this.frame++; this.time += this.p.dt;
    this._upload();
    const e = d.createCommandEncoder();
    if (lava) this._lava(e, this.cfg.lavaSteps);
    if (air) {
      this._run(e, k.curl, bg.curl, G, 4);
      this._run(e, k.advVel, bg.advVel, G, 4);
      this._run(e, k.advSca, bg.advSca, G, 4);
      this._run(e, k.div, bg.div, G, 4);
      const half = [G[0] / 2, G[1], G[2]];
      for (let i = 0; i < this.cfg.jacobi; i++) { this._run(e, k.sor0, bg.sor[0], half, 4); this._run(e, k.sor1, bg.sor[1], half, 4); }
      this._run(e, k.project, bg.project, G, 4);
      e.copyTextureToTexture({ texture: this.scaB }, { texture: this.gpu(this.tex.sca) }, G);
    }
    if (light) this._run(e, k.light, bg.light, this.lgrid, 4);
    const wantProbe = !this._probeBusy && this.frame % 12 === 0;
    if (wantProbe) {
      this._run(e, k.probe, bg.probe, PROBE, 4);
      e.copyBufferToBuffer(this.probeBuf, 0, this.probeRead, 0, this.probeBuf.size);
    }
    d.queue.submit([e.finish()]);
    if (wantProbe) {
      this._probeBusy = true;
      this.probeRead.mapAsync(GPUMapMode.READ).then(() => {
        this.probe = new Float32Array(this.probeRead.getMappedRange().slice(0));
        this.probeRead.unmap(); this._probeBusy = false;
      }).catch(() => { this._probeBusy = false; });
    }
  }

  // free the GPU memory of a simulation that is being replaced by one at another size
  destroy() {
    for (const t of [this.scaB, this.velB, this.curl, this.dvg, this.hBase, this.ground, this.LA, this.LB, this.F, this.prs, this.probeBuf, this.probeRead, this.ubo]) if (t) t.destroy();
    for (const t of Object.values(this.tex)) t.dispose();
  }

  // where the ash is, from the last readback: column top and a random dense point at a height
  column() {
    const a = this.probe; if (!a) return null;
    const [px, py, pz] = PROBE, W = WORLD;
    let top = 0, speed = 0, peak = 0; const cells = [];
    for (let z = 0; z < pz; z++) for (let y = 0; y < py; y++) for (let x = 0; x < px; x++) {
      const v = a[2 * (x + px * (y + py * z))];
      speed = Math.max(speed, a[2 * (x + px * (y + py * z)) + 1]); peak = Math.max(peak, v);
      if (v > 0.06) {
        const wy = W.boxMin[1] + (y + 0.5) / py * W.boxSize[1];
        top = Math.max(top, wy);
        cells.push([W.boxMin[0] + (x + 0.5) / px * W.boxSize[0], wy, W.boxMin[2] + (z + 0.5) / pz * W.boxSize[2], v]);
      }
    }
    return { top, speed, peak, cells };
  }
}

export const PROBE_DIMS = PROBE;
