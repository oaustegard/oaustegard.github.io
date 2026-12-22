// The engine and the judge in WGSL: thousands of breaks at once, one per GPU invocation.
// Same algorithm and constants as engine.js and judge.js. Three things differ because a GPU has only
// 32-bit floats:
//  - positions are fixed-point integers (2^-29 m, about 2 nm). A 32-bit float at 3 m resolves 240 nm,
//    and a slow ball in the pack moves less than that per contact step;
//  - overlaps come from (D^2 - d^2) / (D + d), which keeps the digits that D - d would lose;
//  - a break is spread over many short dispatches, so that a phone's GPU watchdog stays quiet.
// A finished break hands its slot to the next one in the queue, so the GPU never waits for the slowest.
import { N, L, W, R, D, M, G, BAULK, SPOTS, JAWS, DROPS, NOSE_C, NOSE_M, PINK_GAP, PHYS } from "./engine.js";
import { JAW_GIVE, THROW_SD } from "./judge.js";

const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + ".0"; };
const v3 = (a) => `vec3f(${a.map(f).join(",")})`;
const COLOURS = ["yellow", "green", "brown", "blue", "pink", "black"].map(c => SPOTS[c]);
export const BIN_X = 180, BIN_Y = 90;

export const WGSL = /* wgsl */`
const N = ${N}u; const U = 536870912.0;            // fixed-point units per metre
const L = ${f(L)}; const W = ${f(W)}; const R = ${f(R)}; const D = ${f(D)}; const M = ${f(M)}; const G = ${f(G)};
const NOSE_C = ${f(NOSE_C)}; const NOSE_M = ${f(NOSE_M)};
const SHELL = 2.2e-4; const TOUCH = 5e-7; const SETTLE = 1e-7; const SOFT = 4e-3; const STILL = 1e-4; const FAR = 1e9; const PI = 3.14159265;
const REST = 0u; const SLIDE = 1u; const ROLL = 2u; const GONE = 3u;
const EMPTY = 0u; const EVENT = 1u; const CONTACT = 2u; const DONE = 3u;
const JAWS = array<vec3f, 12>(${JAWS.map(v3).join(",")});
const DROPS = array<vec3f, 6>(${DROPS.map(v3).join(",")});
const COLOURS = array<vec2f, 6>(${COLOURS.map(c => `vec2f(${f(c[0])},${f(c[1])})`).join(",")});

struct Cfg {
  count: u32, reps: u32, seed: u32, iters: u32,
  muS: f32, aRoll: f32, aSpin: f32, eBB: f32,
  muBB: f32, eC: f32, eCv: f32, muC: f32,
  kHertz: f32, dtC: f32, damp: f32, gap: f32,
  sdAim: f32, sdSpeed: f32, sdTip: f32, opp: f32,
  bins: u32, tMax: f32, p0: u32, p1: u32,
};
struct Shot { x0: f32, y0: f32, aim: f32, v: f32, side: f32, vert: f32, a: f32, b: f32 };
struct Slot {
  x: array<i32, 22>, y: array<i32, 22>, vx: array<f32, 22>, vy: array<f32, 22>,
  wx: array<f32, 22>, wy: array<f32, 22>, wz: array<f32, 22>, st: array<u32, 22>,
  job: u32, mode: u32, t: f32, first: u32, hits: u32, potted: u32, iter: u32, rails: u32,
};
struct Res { x: f32, y: f32, p: f32, t: f32, first: u32, hits: u32, potted: u32, info: u32 };

@group(0) @binding(0) var<uniform> cfg: Cfg;
@group(0) @binding(1) var<storage, read> shots: array<Shot>;
@group(0) @binding(2) var<storage, read_write> slots: array<Slot>;
@group(0) @binding(3) var<storage, read_write> results: array<Res>;
@group(0) @binding(4) var<storage, read_write> queue: array<atomic<u32>, 4>;   // next job, finished, iterations
@group(0) @binding(5) var<storage, read_write> bins: array<atomic<u32>>;

var<private> X: array<i32, 22>; var<private> Y: array<i32, 22>;
var<private> VX: array<f32, 22>; var<private> VY: array<f32, 22>;
var<private> WX: array<f32, 22>; var<private> WY: array<f32, 22>; var<private> WZ: array<f32, 22>;
var<private> ST: array<u32, 22>;
var<private> FX: array<f32, 22>; var<private> FY: array<f32, 22>;
var<private> TX: array<f32, 22>; var<private> TY: array<f32, 22>; var<private> TZ: array<f32, 22>;
var<private> job: u32; var<private> mode: u32; var<private> now: f32; var<private> first: u32;
var<private> hits: u32; var<private> potted: u32; var<private> iter: u32; var<private> rails: u32;

fn fix(v: f32) -> i32 { return i32(round(v * U)); }
fn met(v: i32) -> f32 { return f32(v) / U; }
fn gapTo(limit: i32, p: i32) -> f32 { return f32(limit - p) / U; }

fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rand(seed: u32, k: u32) -> f32 { return f32(pcg(pcg(seed) + k) >> 8u) / 16777216.0; }
fn gauss(seed: u32, k: u32) -> f32 { return sqrt(-2.0 * log(rand(seed, 2u * k) + 3e-8)) * cos(2.0 * PI * rand(seed, 2u * k + 1u)); }

fn begin(j: u32) {
  job = j; mode = EVENT; now = 0.0; first = 0u; hits = 0u; potted = 0u; iter = 0u; rails = 0u;
  let S = shots[j / cfg.reps]; let seed = cfg.seed + j % cfg.reps;
  let s = D + cfg.gap; var i = 1u;
  for (var row = 0u; row < 5u; row++) { for (var k = 0u; k <= row; k++) {
    let a = 2.0 * PI * rand(seed, 100u + 2u * i); let r = 0.5 * cfg.gap * sqrt(rand(seed, 101u + 2u * i));
    X[i] = fix(${f(SPOTS.pink[0] + D + PINK_GAP)}) + fix(f32(row) * s * ${f(Math.sqrt(3) / 2)} + r * cos(a));
    Y[i] = fix(${f(W / 2)}) + fix((f32(k) - 0.5 * f32(row)) * s + r * sin(a)); i++;
  } }
  for (var c = 0u; c < 6u; c++) { X[16u + c] = fix(COLOURS[c].x); Y[16u + c] = fix(COLOURS[c].y); }
  for (var q = 0u; q < N; q++) { VX[q] = 0.0; VY[q] = 0.0; WX[q] = 0.0; WY[q] = 0.0; WZ[q] = 0.0; ST[q] = REST; }
  let aim = S.aim + cfg.sdAim * gauss(seed, 0u); let v = S.v * (1.0 + cfg.sdSpeed * gauss(seed, 1u));
  let side = S.side + cfg.sdTip * gauss(seed, 2u); let vert = S.vert + cfg.sdTip * gauss(seed, 3u);
  X[0] = fix(S.x0); Y[0] = fix(S.y0);
  let c = cos(aim); let n = sin(aim); let wr = 2.5 * v / R;
  VX[0] = v * c; VY[0] = v * n; WX[0] = -n * wr * vert; WY[0] = c * wr * vert; WZ[0] = wr * side; ST[0] = SLIDE;
}

// ---- cushion (Mathavan, Jackson and Parkin 2010, eq. 14)
struct Vel { v: vec2f, w: vec3f };
fn deriv(q: Vel) -> Vel {
  let i = vec2f(q.v.x + q.w.y * R * 0.4 - q.w.z * R * ${f(Math.sqrt(0.84))}, -q.v.y * 0.4 + q.w.x * R); let im = length(i) + 1e-9;
  let c = vec2f(q.v.x - q.w.y * R, q.v.y + q.w.x * R); let cm = length(c) + 1e-9;
  let a = cfg.muC * min(1.0, im / 0.01) * i / im; let pc = max(0.0, 0.4 + a.y * ${f(Math.sqrt(0.84))});
  let d = cfg.muS * min(1.0, cm / 0.01) * c / cm * pc; const K = ${f(2.5 / R)};
  return Vel(vec2f(-(a.x + d.x), -(${f(Math.sqrt(0.84))} - a.y * 0.4 + d.y)), vec3f(-K * (a.y + d.y), -K * (a.x * 0.4 - d.x), K * a.x * ${f(Math.sqrt(0.84))}));
}
fn cushion(i: u32, n: vec2f) {
  let t = vec2f(n.y, -n.x); let V = vec2f(VX[i], VY[i]); let O = vec2f(WX[i], WY[i]);
  if (dot(V, n) <= 0.0) { return; }
  var q = Vel(vec2f(dot(V, t), dot(V, n)), vec3f(dot(O, t), dot(O, n), WZ[i]));
  let e = max(0.3, cfg.eC - cfg.eCv * max(0.0, q.v.y - 2.0)); let dP = 2.5 * q.v.y / 48.0;
  var work = 0.0; var back = 0.0; var goal = 0.0; var out = false;
  for (var k = 0; k < 192; k++) {
    var h = dP; let k1 = deriv(q);
    if (!out && q.v.y + h * k1.v.y <= 0.0) { h = max(1e-7, -q.v.y / k1.v.y); }
    let m = Vel(q.v + 0.5 * h * k1.v, q.w + 0.5 * h * k1.w); let k2 = deriv(m); let vm = q.v.y + 0.5 * h * k2.v.y;
    if (out) { let dW = -vm * ${f(Math.sqrt(0.84))} * h; if (back + dW >= goal) { h *= (goal - back) / dW; back = goal + 1.0; } else { back += dW; } }
    else { work += vm * ${f(Math.sqrt(0.84))} * h; }
    q.v += h * k2.v; q.w += h * k2.w;
    if (!out && q.v.y <= 1e-6) { out = true; goal = e * e * work; }
    if (out && back >= goal) { break; }
  }
  VX[i] = q.v.x * t.x + q.v.y * n.x; VY[i] = q.v.x * t.y + q.v.y * n.y;
  WX[i] = q.w.x * t.x + q.w.y * n.x; WY[i] = q.w.x * t.y + q.w.y * n.y; WZ[i] = q.w.z; ST[i] = SLIDE;
  if (i == 0u) { rails++; }
}

fn note(i: u32, j: u32) { if (i == 0u || j == 0u) { let o = max(i, j); hits |= 1u << o; if (first == 0u) { first = o; } } }
fn pair(i: u32, j: u32) {
  var n = vec2f(f32(X[j] - X[i]), f32(Y[j] - Y[i])); n /= length(n);
  let dv = vec2f(VX[i] - VX[j], VY[i] - VY[j]); let vn = dot(dv, n); if (vn <= 0.0) { return; }
  let Jn = 0.5 * (1.0 + select(0.0, cfg.eBB, vn > SOFT)) * vn;
  let ut = -dv.x * n.y + dv.y * n.x + R * (WZ[i] + WZ[j]);
  let uz = R * ((WX[i] + WX[j]) * n.y - (WY[i] + WY[j]) * n.x); let u = length(vec2f(ut, uz));
  if (u > 1e-7) {
    let Jt = min(cfg.muBB * Jn, u / 7.0); let a = Jt * ut / u; let b = Jt * uz / u; const K = ${f(2.5 / R)};
    VX[i] += a * n.y; VY[i] -= a * n.x; VX[j] -= a * n.y; VY[j] += a * n.x;
    WZ[i] -= K * a; WX[i] -= K * b * n.y; WY[i] += K * b * n.x; WZ[j] -= K * a; WX[j] -= K * b * n.y; WY[j] += K * b * n.x;
  }
  VX[i] -= Jn * n.x; VY[i] -= Jn * n.y; VX[j] += Jn * n.x; VY[j] += Jn * n.y; ST[i] = SLIDE; ST[j] = SLIDE;
}

// ---- motion on the cloth
fn slip(i: u32) -> vec2f { return vec2f(VX[i] - R * WY[i], VY[i] + R * WX[i]); }
fn glide(i: u32, h: f32) {
  let z = abs(WZ[i]) - cfg.aSpin * h; WZ[i] = select(0.0, sign(WZ[i]) * z, z > 0.0);
  if (ST[i] == SLIDE) {
    let u = slip(i); let m = length(u); let a = cfg.muS * G; var c = vec2f(0.0); if (m > 0.0) { c = u / m; }
    X[i] += fix(h * (VX[i] - 0.5 * a * c.x * h)); Y[i] += fix(h * (VY[i] - 0.5 * a * c.y * h));
    VX[i] -= a * c.x * h; VY[i] -= a * c.y * h; let k = 2.5 * a / R * h; WX[i] -= k * c.y; WY[i] += k * c.x;
  } else if (ST[i] == ROLL) {
    let v = length(vec2f(VX[i], VY[i])); var s = 1.0; if (v > 0.0) { s = min(1.0, cfg.aRoll * h / v); }
    X[i] += fix(h * VX[i] * (1.0 - 0.5 * s)); Y[i] += fix(h * VY[i] * (1.0 - 0.5 * s));
    VX[i] *= 1.0 - s; VY[i] *= 1.0 - s; WX[i] = -VY[i] / R; WY[i] = VX[i] / R;
  }
}
fn phaseEnd(i: u32) -> f32 {
  if (ST[i] == SLIDE) { return length(slip(i)) / (3.5 * cfg.muS * G); }
  if (ST[i] == ROLL) { return length(vec2f(VX[i], VY[i])) / cfg.aRoll; }
  return FAR;
}
fn settle(i: u32) {
  if (ST[i] == SLIDE && length(slip(i)) < STILL) { WX[i] = -VY[i] / R; WY[i] = VX[i] / R; ST[i] = ROLL; }
  if (ST[i] == ROLL && length(vec2f(VX[i], VY[i])) < STILL) { VX[i] = 0.0; VY[i] = 0.0; WX[i] = 0.0; WY[i] = 0.0; ST[i] = REST; }
}
fn hit(p: vec2f, v: vec2f, r: f32) -> f32 {
  let b = dot(p, v); if (b >= 0.0) { return FAR; }
  let d = length(p); let c = (d - r) * (d + r); if (c <= 0.0) { return 0.0; }
  let q = b * b - dot(v, v) * c; if (q < 0.0) { return FAR; }
  return c / (-b + sqrt(q));
}
fn wallTime(g: f32, v: f32, a: f32) -> f32 {       // gap g closing at v + a t
  if (g <= 0.0) { return select(FAR, 0.0, v > 0.0); }
  let q = v * v + 2.0 * a * g; if (q < 0.0) { return FAR; }
  let den = v + sqrt(q); if (den <= 0.0) { return FAR; }
  return 2.0 * g / den;
}
fn onNose(q: f32, alongY: bool) -> bool {
  if (alongY) { return q >= NOSE_C && q <= W - NOSE_C; }
  return (q >= NOSE_C && q <= 0.5 * L - NOSE_M) || (q >= 0.5 * L + NOSE_M && q <= L - NOSE_C);
}
fn pocketOf(x: f32, y: f32) -> u32 { return select(select(1u, 2u, x > 0.75 * L), 0u, x < 0.25 * L) + select(0u, 3u, y > 0.5 * W); }

fn edges(i: u32) {
  if (ST[i] == GONE) { return; }
  let x = met(X[i]); let y = met(Y[i]);
  if (x > 0.2 && x < L - 0.2 && y > 0.2 && y < W - 0.2) { return; }
  let b = R + TOUCH; var nrm = array<vec2f, 4>(vec2f(0.0), vec2f(0.0), vec2f(0.0), vec2f(0.0)); var c = 0u;
  if (onNose(y, true)) { if (x <= b) { nrm[c] = vec2f(-1.0, 0.0); c++; } if (x >= L - b) { nrm[c] = vec2f(1.0, 0.0); c++; } }
  if (onNose(x, false)) { if (y <= b) { nrm[c] = vec2f(0.0, -1.0); c++; } if (y >= W - b) { nrm[c] = vec2f(0.0, 1.0); c++; } }
  let k = pocketOf(x, y);
  for (var q = 0u; q < 2u; q++) {
    let J = JAWS[2u * k + q]; let d = J.xy - vec2f(x, y); let m = length(d);
    if (m <= J.z + R + TOUCH && c < 4u) { nrm[c] = d / m; c++; }
  }
  for (var q = 0u; q < c; q++) { cushion(i, nrm[q]); }
  let Q = DROPS[k];
  if (length(vec2f(x, y) - Q.xy) < Q.z || x < -0.02 || y < -0.02 || x > L + 0.02 || y > W + 0.02) {
    ST[i] = GONE; VX[i] = 0.0; VY[i] = 0.0; WX[i] = 0.0; WY[i] = 0.0; WZ[i] = 0.0; potted |= 1u << i;
  }
}

fn contactStep(moving: u32) {
  let h = cfg.dtC; var lively = false;
  for (var i = 0u; i < N; i++) { FX[i] = 0.0; FY[i] = 0.0; TX[i] = 0.0; TY[i] = 0.0; TZ[i] = 0.0; }
  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 0u) { continue; }
    for (var j = 0u; j < N; j++) {
      if (j == i || ST[j] == GONE || (((moving >> j) & 1u) == 1u && j < i)) { continue; }
      let dx = X[j] - X[i]; let dy = Y[j] - Y[i]; if (abs(dx) > ${Math.ceil(0.0526 * 536870912)} || abs(dy) > ${Math.ceil(0.0526 * 536870912)}) { continue; }
      let p = vec2f(f32(dx), f32(dy)) / U; let d2 = dot(p, p); if (d2 >= D * D) { continue; }
      let d = sqrt(d2); let n = p / d; let del = (D * D - d2) / (D + d);
      let dv = vec2f(VX[i] - VX[j], VY[i] - VY[j]); let vn = dot(dv, n); note(i, j);
      let rt = sqrt(del); let F = max(0.0, cfg.kHertz * del * rt + cfg.damp * sqrt(rt) * vn);
      if (del > 1e-6 || abs(vn) > SOFT) { lively = true; }
      if (ST[j] == REST) { ST[j] = SLIDE; }
      let ut = -dv.x * n.y + dv.y * n.x + R * (WZ[i] + WZ[j]);
      let uz = R * ((WX[i] + WX[j]) * n.y - (WY[i] + WY[j]) * n.x); let u = length(vec2f(ut, uz)) + 1e-9;
      let Ft = min(cfg.muBB * F, M * u / (7.0 * h)); let a = Ft * ut / u; let b = Ft * uz / u;
      FX[i] += -F * n.x + a * n.y; FY[i] += -F * n.y - a * n.x; FX[j] += F * n.x - a * n.y; FY[j] += F * n.y + a * n.x;
      TZ[i] -= R * a; TX[i] -= R * b * n.y; TY[i] += R * b * n.x; TZ[j] -= R * a; TX[j] -= R * b * n.y; TY[j] += R * b * n.x;
    }
  }
  if (!lively) { mode = EVENT; return; }
  const I = ${f(0.4 * M * R * R)};
  for (var i = 0u; i < N; i++) {
    if (ST[i] != SLIDE && ST[i] != ROLL) { continue; }
    if (FX[i] != 0.0 || FY[i] != 0.0) {
      VX[i] += h * FX[i] / M; VY[i] += h * FY[i] / M; ST[i] = SLIDE;
      WX[i] += h * TX[i] / I; WY[i] += h * TY[i] / I; WZ[i] += h * TZ[i] / I;
    }
    let e = phaseEnd(i);
    if (e < h) { glide(i, e); settle(i); if (ST[i] != REST) { glide(i, h - e); } } else { glide(i, h); }
    edges(i);
  }
  now += h;
}

fn eventStep(moving: u32) {
  var h = 0.04;
  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 1u) { if (ST[i] == SLIDE) { h = min(h, 0.01); } h = min(h, phaseEnd(i)); } }
  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 0u) { continue; }
    let v = vec2f(VX[i], VY[i]);
    for (var j = 0u; j < N; j++) {
      if (j == i || ST[j] == GONE || (((moving >> j) & 1u) == 1u && j < i)) { continue; }
      let p = vec2f(f32(X[i] - X[j]), f32(Y[i] - Y[j])) / U; let w = v - vec2f(VX[j], VY[j]);
      let d = length(p); var t = FAR;
      if (d < D + SHELL) {
        let part = dot(p, w) / d;
        if (part > -SOFT) { t = max(2e-3, part / (2.0 * cfg.muS * G)); }
        else { t = min(1e-3, max(SETTLE, hit(p, w, D))); }
      } else { t = max(1e-6, hit(p, w, D + SHELL)); }     // the shell is not a contact: overshoot it rather than creep up to it
      h = min(h, t);
    }
    // cushions
    let sl = ST[i] == SLIDE; var u = v; if (sl) { u = slip(i); } var um = length(u); if (um == 0.0) { um = 1.0; }
    let a = -select(cfg.aRoll, cfg.muS * G, sl) * u / um; let x = met(X[i]); let y = met(Y[i]);
    for (var k = 0u; k < 4u; k++) {
      let far = (k & 1u) == 1u; let ax = k < 2u; let s = select(-1.0, 1.0, far);
      var g = 0.0;
      if (ax) { g = select(gapTo(X[i], ${Math.round(R * 536870912)}), gapTo(${Math.round((L - R) * 536870912)}, X[i]), far); }
      else { g = select(gapTo(Y[i], ${Math.round(R * 536870912)}), gapTo(${Math.round((W - R) * 536870912)}, Y[i]), far); }
      if (g < -1e-4) { continue; }
      let t = wallTime(g, s * select(v.y, v.x, ax), s * select(a.y, a.x, ax));
      if (t < h) {
        let q = select(x + v.x * t + 0.5 * a.x * t * t, y + v.y * t + 0.5 * a.y * t * t, ax);
        if (onNose(q, ax)) { h = t; } else { h = min(h, max(t, 2e-3)); }
      }
    }
    let k = pocketOf(x, y);
    for (var q = 0u; q < 2u; q++) {
      let J = JAWS[2u * k + q]; let p = vec2f(x, y) - J.xy; var t = max(1e-6, hit(p, v, J.z + R + SHELL));
      if (t == 1e-6) { t = min(1e-3, max(SETTLE, hit(p, v, J.z + R))); }
      if (t < h) { h = t; }
    }
    let Q = DROPS[k]; let t = hit(vec2f(x, y) - Q.xy, v, Q.z); if (t < h) { h = max(t, 1e-5); }
  }
  h = max(h, SETTLE);
  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 1u) { glide(i, h); } }
  now += h;
  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 1u) { settle(i); edges(i); } }

  for (var i = 0u; i < N; i++) { if (((moving >> i) & 1u) == 0u) { continue; }
    for (var j = 0u; j < N; j++) {
      if (mode == CONTACT || j == i || ST[j] == GONE || ST[i] == GONE || (((moving >> j) & 1u) == 1u && j < i)) { continue; }
      let p = vec2f(f32(X[j] - X[i]), f32(Y[j] - Y[i])) / U; let d = length(p); if (d > D + TOUCH) { continue; }
      let n = p / d; let vn = (VX[i] - VX[j]) * n.x + (VY[i] - VY[j]) * n.y; if (vn <= 2e-5) { continue; }
      let over = D + 1e-8 - d;
      if (over > 0.0) { let qx = fix(0.5 * over * n.x); let qy = fix(0.5 * over * n.y); X[i] -= qx; Y[i] -= qy; X[j] += qx; Y[j] += qy; }
      let near = select(0.0, D + max(5e-6, 3.5e-4 * vn), vn > SOFT); var crowd = false;
      for (var k = 0u; k < N; k++) {
        if (k == i || k == j || ST[k] == GONE) { continue; }
        let a = vec2f(f32(X[k] - X[i]), f32(Y[k] - Y[i])) / U; let b = vec2f(f32(X[k] - X[j]), f32(Y[k] - Y[j])) / U;
        if (length(a) < near || length(b) < near) { crowd = true; break; }
      }
      if (crowd) {
        mode = CONTACT; let e = vec2f(f32(X[j] - X[i]), f32(Y[j] - Y[i])) / U; let q = length(e) - D + 1.2e-8;
        if (q > 0.0) { X[i] += fix(q * n.x); Y[i] += fix(q * n.y); }
      } else { note(i, j); pair(i, j); }
    }
  }
}

// ---- the opponent (judge.js)
fn erf(x: f32) -> f32 { let t = 1.0 / (1.0 + 0.47047 * x); return 1.0 - t * (0.3480242 + t * (-0.0958798 + t * 0.7478556)) * exp(-x * x); }
fn clearLine(a: vec2f, b: vec2f, sA: u32, sB: u32) -> bool {
  let u = b - a; let l2 = dot(u, u);
  for (var k = 0u; k < N; k++) {
    if (k == sA || k == sB || ST[k] == GONE) { continue; }
    let q = vec2f(met(X[k]), met(Y[k])) - a; let e = q - clamp(dot(q, u) / l2, 0.0, 1.0) * u; if (dot(e, e) < D * D) { return false; }
  }
  return true;
}
fn wrap(a: f32) -> f32 { return a - 2.0 * PI * round(a / (2.0 * PI)); }
fn judge() -> Res {
  let c = vec2f(met(X[0]), met(Y[0])); var best = 0.0; var pick = 0u; var loose = 0u;
  let foul = first < 1u || first > 15u || (potted & 0x3f0001u) != 0u;
  for (var i = 1u; i < 16u; i++) { if (ST[i] == GONE) { continue; }
    let o = vec2f(met(X[i]), met(Y[i])); var near = 1.0;
    for (var j = 1u; j < 16u; j++) { if (j != i && ST[j] != GONE) { near = min(near, length(o - vec2f(met(X[j]), met(Y[j]))) - D); } }
    if (near > D) { loose++; }
  }
  if (!foul) { for (var i = 1u; i < 16u; i++) { if (ST[i] == GONE) { continue; }
    let o = vec2f(met(X[i]), met(Y[i]));
    for (var k = 0u; k < 6u; k++) {
      let A = JAWS[2u * k]; let B = JAWS[2u * k + 1u]; let m = 0.5 * (A.xy + B.xy) - o; let base = atan2(m.y, m.x);
      let qa = A.xy - o; let qb = B.xy - o; let da = length(qa); let db = length(qb); let ra = A.z + R - ${f(JAW_GIVE)}; let rb = B.z + R - ${f(JAW_GIVE)};
      if (da <= ra || db <= rb) { continue; }
      var a = wrap(atan2(qa.y, qa.x) - base); var b = wrap(atan2(qb.y, qb.x) - base); let sa = a > 0.0; if (sa == (b > 0.0)) { continue; }
      a += select(1.0, -1.0, a > 0.0) * asin(ra / da); b += select(1.0, -1.0, b > 0.0) * asin(rb / db);
      let hi = select(b, a, sa); let lo = select(a, b, sa); let w = 0.5 * (hi - lo); if (w <= 0.0) { continue; }
      let th = base + 0.5 * (hi + lo); let u = vec2f(cos(th), sin(th)); let g = o - D * u; let e = g - c; let d = length(e); let cc = dot(e, u) / d;
      if (cc < 0.2 || g.x < R || g.x > L - R || g.y < R || g.y > W - R) { continue; }
      let bx = select((L - R - c.x) / max(1e-6, -e.x / d), (c.x - R) / max(1e-6, e.x / d), e.x > 0.0);
      let by = select((W - R - c.y) / max(1e-6, -e.y / d), (c.y - R) / max(1e-6, e.y / d), e.y > 0.0);
      let rail = 1.0 + 0.8 * max(0.0, 1.0 - min(bx, by) / 0.12);
      let sd = length(vec2f(cfg.opp * rail * d / (D * cc), ${f(THROW_SD)})); let p = erf(w / (1.41421356 * sd));
      if (p <= best) { continue; }
      if (!clearLine(c, g, 0u, i) || !clearLine(o, o + length(m) * u, 0u, i)) { continue; }
      best = p; pick = i | (k << 4u);
    }
  } }
  return Res(c.x, c.y, select(best, -1.0, foul), now, first, hits, potted, loose | (min(rails, 255u) << 8u) | (pick << 16u));
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let s = id.x; if (s >= arrayLength(&slots)) { return; }
  mode = slots[s].mode; job = slots[s].job;
  if (mode == EMPTY && job == 0xffffffffu) { return; }             // the queue ran dry earlier
  if (mode == DONE || mode == EMPTY) {
    if (mode == DONE) {
      X = slots[s].x; Y = slots[s].y; ST = slots[s].st; now = slots[s].t; first = slots[s].first; hits = slots[s].hits; potted = slots[s].potted; rails = slots[s].rails;
      let r = judge(); results[job] = r; atomicAdd(&queue[1], 1u); atomicAdd(&queue[2], slots[s].iter);
      if (cfg.bins == 1u) { for (var i = 1u; i < 16u; i++) { if (ST[i] != GONE) {
        let c = min(vec2u(vec2f(met(X[i]) / L, met(Y[i]) / W) * vec2f(${BIN_X}.0, ${BIN_Y}.0)), vec2u(${BIN_X - 1}u, ${BIN_Y - 1}u)); atomicAdd(&bins[c.x + ${BIN_X}u * c.y], 1u);
      } } }
    }
    let j = atomicAdd(&queue[0], 1u);
    if (j >= cfg.count) { slots[s].mode = EMPTY; slots[s].job = 0xffffffffu; return; }
    begin(j);
  } else {
    X = slots[s].x; Y = slots[s].y; VX = slots[s].vx; VY = slots[s].vy; WX = slots[s].wx; WY = slots[s].wy; WZ = slots[s].wz; ST = slots[s].st;
    now = slots[s].t; first = slots[s].first; hits = slots[s].hits; potted = slots[s].potted; iter = slots[s].iter; rails = slots[s].rails;
  }
  for (var k = 0u; k < cfg.iters; k++) {
    var moving = 0u; for (var i = 0u; i < N; i++) { if (ST[i] == SLIDE || ST[i] == ROLL) { moving |= 1u << i; } }
    if (moving == 0u || now > cfg.tMax || iter > 60000u) { mode = DONE; break; }
    iter++;
    if (mode == CONTACT) { contactStep(moving); } else { eventStep(moving); }
  }
  slots[s].x = X; slots[s].y = Y; slots[s].vx = VX; slots[s].vy = VY; slots[s].wx = WX; slots[s].wy = WY; slots[s].wz = WZ; slots[s].st = ST;
  slots[s].t = now; slots[s].first = first; slots[s].hits = hits; slots[s].potted = potted; slots[s].iter = iter; slots[s].rails = rails; slots[s].mode = mode; slots[s].job = job;
}`;

const SLOT_BYTES = 22 * 8 * 4 + 32;
export const damping = (P) => Math.sqrt(5) * -Math.log(P.eBB) / Math.hypot(Math.log(P.eBB), Math.PI) * Math.sqrt(P.kHertz * M / 2);

export class GpuEngine {
  static async create(device, slots = 4096) {
    const e = new GpuEngine(); e.device = device; e.slots = slots; e.iters = 8; e.busy = Promise.resolve();
    const module = device.createShaderModule({ code: WGSL });
    const info = await module.getCompilationInfo(); const bad = info.messages.filter(m => m.type === "error");
    if (bad.length) throw new Error("engine WGSL: " + bad.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join("; "));
    e.pipe = await device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "main" } });
    const B = GPUBufferUsage, buf = (size, usage) => device.createBuffer({ size, usage });
    e.uSlots = buf(slots * SLOT_BYTES, B.STORAGE | B.COPY_DST);
    e.uCfg = buf(96, B.UNIFORM | B.COPY_DST);
    e.uQueue = buf(16, B.STORAGE | B.COPY_DST | B.COPY_SRC);
    e.uBins = buf(BIN_X * BIN_Y * 4, B.STORAGE | B.COPY_DST | B.COPY_SRC);
    return e;
  }
  // shots: list of { x0?, y0, aim, v, side, vert }; each is played `reps` times with seeds seed..seed+reps-1.
  // Resolves to { data: Float32Array (8 per break), u32: the same bytes, bins?, seconds, iterations }.
  run(opts) { const p = this.busy.then(() => this.#run(opts)); this.busy = p.catch(() => {}); return p; }
  async #run({ shots, reps = 1, seed = 1, phys = PHYS, skill, opp = 0.0005, gap = 6e-5, bins = false, onProgress, onBuffer, signal, budget = 36 }) {
    const { device } = this, count = shots.length * reps, B = GPUBufferUsage;
    const uShots = device.createBuffer({ size: Math.max(32, shots.length * 32), usage: B.STORAGE | B.COPY_DST });
    const uRes = device.createBuffer({ size: count * 32, usage: B.STORAGE | B.COPY_SRC }); onBuffer?.(uRes, count);      // zeros until each break ends
    const back = device.createBuffer({ size: count * 32, usage: B.MAP_READ | B.COPY_DST });
    const tail = device.createBuffer({ size: 16, usage: B.MAP_READ | B.COPY_DST });
    const sd = new Float32Array(shots.length * 8);
    shots.forEach((s, i) => sd.set([s.x0 ?? BAULK, s.y0, s.aim, s.v, s.side, s.vert, 0, 0], i * 8));
    device.queue.writeBuffer(uShots, 0, sd);
    device.queue.writeBuffer(this.uQueue, 0, new Uint32Array(4));
    const cfg = new ArrayBuffer(96), cu = new Uint32Array(cfg), cf = new Float32Array(cfg);
    cu.set([count, reps, seed, this.iters]);
    cf.set([phys.muS, phys.aRoll, phys.aSpin, phys.eBB, phys.muBB, phys.eC, phys.eCv, phys.muC, phys.kHertz, phys.dtC, damping(phys), gap,
      skill?.aim ?? 0, skill?.speed ?? 0, skill?.tip ?? 0, opp], 4);
    cu[20] = bins ? 1 : 0; cf[21] = 30; device.queue.writeBuffer(this.uCfg, 0, cfg);
    const bind = device.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [this.uCfg, uShots, this.uSlots, uRes, this.uQueue, this.uBins].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const live = Math.min(this.slots, count), t0 = performance.now(); let finished = 0, iterations = 0, passes = 1, costs = [], clear = true, out = null, lastT = t0;
    try {
      while (finished < count) {
        if (signal?.aborted) throw new DOMException("stopped", "AbortError");
        const enc = device.createCommandEncoder();
        if (clear) { enc.clearBuffer(this.uSlots); if (bins) enc.clearBuffer(this.uBins); clear = false; }
        for (let k = 0; k < passes; k++) { const p = enc.beginComputePass(); p.setPipeline(this.pipe); p.setBindGroup(0, bind); p.dispatchWorkgroups(Math.ceil(live / 64)); p.end(); }
        enc.copyBufferToBuffer(this.uQueue, 0, tail, 0, 16);
        const ts = performance.now(); device.queue.submit([enc.finish()]);
        await tail.mapAsync(GPUMapMode.READ); const q = new Uint32Array(tail.getMappedRange()); finished = q[1]; iterations = q[2]; tail.unmap();
        const now = performance.now(), ms = now - ts;
        // A frame drawn in between makes the wait longer, never shorter, so the quickest of the last few waits is the
        // best measure of the work itself. A wait near a watchdog's limit halves the work at once, whatever the cause.
        costs.push(ms / passes); if (costs.length > 8) costs.shift();
        passes = Math.max(1, Math.min(128, passes * 2, Math.floor(budget / Math.min(...costs)))); if (ms > 900) passes = Math.max(1, passes >> 1);
        if (onProgress && (now - lastT > 60 || finished >= count)) { lastT = now; onProgress({ finished, count, seconds: (now - t0) / 1000 }); }
      }
      const enc = device.createCommandEncoder(); enc.copyBufferToBuffer(uRes, 0, back, 0, count * 32); device.queue.submit([enc.finish()]);
      await back.mapAsync(GPUMapMode.READ); const bytes = back.getMappedRange().slice(0); back.unmap();
      out = { data: new Float32Array(bytes), u32: new Uint32Array(bytes), count, reps, seconds: (performance.now() - t0) / 1000, iterations };
      if (bins) out.bins = await this.#readBins();
    } finally { for (const b of onBuffer ? [uShots, back, tail] : [uShots, uRes, back, tail]) b.destroy(); }
    return out;
  }
  async #readBins() {
    const size = BIN_X * BIN_Y * 4, b = this.device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const enc = this.device.createCommandEncoder(); enc.copyBufferToBuffer(this.uBins, 0, b, 0, size); this.device.queue.submit([enc.finish()]);
    await b.mapAsync(GPUMapMode.READ); const a = new Uint32Array(b.getMappedRange().slice(0)); b.destroy(); return a;
  }
}
