// The table in WebGPU. Balls are sphere meshes, but each pixel of a ball traces one real reflection ray against
// the other balls, the cloth and the lamps, and every shadow comes from the ball and lamp positions, so the
// light is right at any moment. One Scene draws into several views: the hall and the two loupes.
// Grown from ../../fun-and-games/snooker-break/scene.js.
export const N = 22;
const f = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + ".0"; };
const v3 = (a) => `vec3f(${a.map(f).join(",")})`;
// A grid over the table that says which balls lie near each cell, one bit per ball. A pixel then looks only at the
// balls that can shade it, instead of at all of them.
const GX = 32, GY = 16, EDGE = 0.2, NEAR2 = 0.03;                     // NEAR2: the square of how far a ball's shadow reaches
const CUSH = 0.05, RAIL = 0.105, DROP_Z = -0.13, LAMP_Z = 1.35;
const LOOK = {                                                        // linear light
  snooker: { woodA: [0.046, 0.0135, 0.0060], woodB: [0.125, 0.042, 0.0165], line: 1, sights: 0, shaft: [0.60, 0.43, 0.22], butt: [0.012, 0.009, 0.008], tip: 0.0048, end: 0.0143 },
  pool: { woodA: [0.016, 0.0105, 0.0075], woodB: [0.060, 0.034, 0.020], line: 0, sights: 1, shaft: [0.70, 0.55, 0.34], butt: [0.030, 0.012, 0.010], tip: 0.0064, end: 0.0158 },
  carom: { woodA: [0.040, 0.020, 0.010], woodB: [0.120, 0.062, 0.028], line: 0, sights: 1, shaft: [0.70, 0.55, 0.34], butt: [0.010, 0.016, 0.030], tip: 0.0060, end: 0.0150 },
};
export const CLOTHS = { green: [0.013, 0.158, 0.062], blue: [0.012, 0.118, 0.270], petrol: [0.008, 0.108, 0.122], red: [0.200, 0.014, 0.022], grey: [0.070, 0.078, 0.088] };

// The round holes of the pockets, [x, y, radius]: drawn a little inside the point where the engine lets a ball fall.
export const pocketHoles = (T) => T.drops.map(([x, y, r], k) => (T.pocketStyle === "round" ? (k % 3 === 1 ? [x, y + (y < 0 ? 0.004 : -0.004), 0.056] : [x, y, 0.062]) : [x, y, r + 0.002]));

function common(T, holes) {
  const lamps = []; for (const x of [1 / 6, 3 / 6, 5 / 6]) for (const y of [-0.186, 0.186]) lamps.push([x * T.L, T.W * (0.5 + y)]);
  const arcs = T.arcs.flat(), P = T.pockets > 0;
  return /* wgsl */`
const PI = 3.14159265; const L = ${f(T.L)}; const W = ${f(T.W)}; const R = ${f(T.R)};
const LAMP_Z = ${f(LAMP_Z)}; const LAMP_H = vec2f(${f(0.46 * T.L / 3.569)}, ${f(0.2 * T.W / 1.778)});
const LAMPS = array<vec2f, 6>(${lamps.map(l => `vec2f(${f(l[0])},${f(l[1])})`).join(",")});
const ARCS = array<vec3f, 12>(${(P ? arcs : Array(12).fill([9, 9, 0.01])).map(v3).join(",")});
const HOLES = array<vec3f, 6>(${(P ? holes : Array(6).fill([9, 9, 0.01])).map(v3).join(",")});
const NOSE_C = ${f(T.noseC)}; const NOSE_M = ${f(T.noseM)};
struct Frame { vp: mat4x4f, eye: vec4f, misc: vec4f, view: vec4f, cloth: vec4f, balls: array<vec4f, ${N}>, quat: array<vec4f, ${N}>, skin: array<vec4f, ${N}>, cells: array<vec4u, ${GX * GY / 4}> };
@group(0) @binding(0) var<uniform> F: Frame;
fn count() -> i32 { return i32(F.misc.y); }
fn around(p: vec2f) -> u32 { let g = vec2u(clamp((p + ${f(EDGE)}) * vec2f(${f(GX)} / (L + ${f(2 * EDGE)}), ${f(GY)} / (W + ${f(2 * EDGE)})), vec2f(0.0), vec2f(${f(GX - 1)}, ${f(GY - 1)}))); let k = g.y * ${GX}u + g.x; return F.cells[k >> 2u][k & 3u]; }
fn rim(p: vec2f) -> f32 { return min(min(p.x, L - p.x), min(p.y, W - p.y)); }
fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn noise(p: vec2f) -> f32 { let i = floor(p); let g = fract(p); let u = g * g * (3.0 - 2.0 * g);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn film(c: vec3f) -> vec4f { let x = max(c, vec3f(0.0)) * F.misc.z; let y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); return vec4f(pow(clamp(y, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0); }
fn hide(p: vec3f, l: vec3f, aL: f32, b: vec3f) -> f32 {     // how much of a lamp's disc a ball hides, seen from p
  let q = b - p; let d = length(q); if (d <= R * 1.0005) { return 0.0; }
  let aB = asin(R / d); let g = acos(clamp(dot(q / d, l), -1.0, 1.0));
  return (1.0 - smoothstep(abs(aB - aL), aB + aL, g)) * min(1.0, (aB * aB) / (aL * aL));
}
fn light(p: vec3f, n: vec3f, own: i32) -> f32 {
  var near = 0u; var some = around(p.xy);
  while (some != 0u) { let i = firstTrailingBit(some); some &= some - 1u; let b = F.balls[i]; let d = b.xy - p.xy; let h = max(0.0, b.z - R); if (i32(i) != own && dot(d, d) < ${f(NEAR2)} + h && b.z + R > p.z) { near |= 1u << i; } }
  var e = 0.0;
  for (var k = 0; k < 6; k++) {
    let q = vec3f(LAMPS[k], LAMP_Z) - p; let d = length(q); let l = q / d; let nl = dot(n, l) * 0.94 + 0.06; if (nl <= 0.0) { continue; }
    var vis = 1.0; var m = near;
    while (m != 0u) { let i = firstTrailingBit(m); m &= m - 1u; vis *= 1.0 - hide(p, l, 0.24 / d, F.balls[i].xyz); }
    e += nl * max(0.0, l.z) / (d * d) * vis;
  }
  return e * ${f(+(0.62 * (T.L / 3.569) ** 0.8).toFixed(4))};
}
fn sky(p: vec3f, r: vec3f, soft: f32) -> vec3f {           // the lamps and the dark hall above them
  if (r.z <= 0.0) { return vec3f(0.004); }
  let q = p.xy + r.xy * (LAMP_Z - p.z) / r.z; var e = 0.0;
  for (var k = 0; k < 6; k++) { let d = abs(q - LAMPS[k]) - LAMP_H; let s = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0); e += 1.0 - smoothstep(-soft, soft, s); }
  return vec3f(1.0, 0.965, 0.90) * e * 11.0 + vec3f(0.018, 0.020, 0.026) * (0.4 + r.z);
}
fn shut(p: vec2f) -> f32 {                                   // distance from the cushions, 0 at the nose
${P ? /* wgsl */`  var d = 1.0;
  if (p.y > NOSE_C && p.y < W - NOSE_C) { d = min(d, min(p.x, L - p.x)); }
  if ((p.x > NOSE_C && p.x < 0.5 * L - NOSE_M) || (p.x > 0.5 * L + NOSE_M && p.x < L - NOSE_C)) { d = min(d, min(p.y, W - p.y)); }
  for (var k = 0; k < 12; k++) { d = min(d, length(p - ARCS[k].xy) - ARCS[k].z); }
  return d;` : "  return min(min(p.x, L - p.x), min(p.y, W - p.y));"}
}
fn hole(p: vec2f) -> f32 { var d = 9.0; for (var k = 0; k < 6; k++) { d = min(d, length(p - HOLES[k].xy) - HOLES[k].z); } return d; }
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) @interpolate(flat) id: u32 };
`;
}

const BALLS = (C) => C + /* wgsl */`
@group(0) @binding(1) var atlas: texture_2d<f32>; @group(0) @binding(2) var smp: sampler;
@vertex fn vs(@location(0) v: vec3f, @builtin(instance_index) i: u32) -> V {
  let b = F.balls[i]; let p = b.xyz + v * R; var o: V; o.pos = F.vp * vec4f(p, 1.0); if (b.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); } o.p = p; o.n = v; o.id = i; return o;
}
fn local(i: u32, n: vec3f) -> vec3f { let q = F.quat[i]; let u = -q.xyz; return n + 2.0 * cross(u, cross(u, n) + q.w * n); }
// skin.w: 0 plain, 1 cue ball spots, 10 + n a solid pool ball, 30 + n a striped one
fn paint(i: u32, m: vec3f, w: f32, ink: f32) -> vec3f {
  let s = F.skin[i]; var c = s.rgb;
  if (s.w == 1.0) { let a = max(abs(m.x), max(abs(m.y), abs(m.z))); return mix(c, vec3f(0.42, 0.010, 0.015), smoothstep(0.972 - w * 0.4, 0.972 + w * 0.4, a)); }
  if (s.w < 10.0) { return c; }
  let ivory = vec3f(0.83, 0.79, 0.68);
  if (s.w >= 30.0) { c = mix(c, ivory, smoothstep(0.58 - w, 0.58 + w, abs(m.z))); }
  let disc = 1.0 - smoothstep(0.43 - w, 0.43 + w, length(m.yz)); return mix(c, mix(ivory, vec3f(0.01), ink), disc);
}
fn shade(i: u32, p: vec3f, n: vec3f) -> vec3f {
  let up = 0.5 + 0.5 * n.z; let floorAo = smoothstep(-1.0, 0.35, n.z);
  return light(p, n, i32(i)) * vec3f(1.0, 0.975, 0.93) + mix(F.cloth.rgb * 0.55 * (0.35 + 0.65 * floorAo), vec3f(0.10, 0.105, 0.115), up);
}
fn mirror(p: vec3f, r: vec3f, own: i32) -> vec3f {
  var t = 1e9; var h = -1; let c = count();
  for (var i = 0; i < c; i++) { let b = F.balls[i]; if (i == own || b.w <= 0.0) { continue; } let q = p - b.xyz; let k = dot(q, r); let e = k * k - dot(q, q) + R * R; if (e > 0.0) { let s = -k - sqrt(e); if (s > 0.0 && s < t) { t = s; h = i; } } }
  if (h >= 0) { let q = p + r * t; let n = (q - F.balls[h].xyz) / R; let c = paint(u32(h), local(u32(h), n), 0.02, 0.5); return c * (0.16 + 0.85 * max(0.0, n.z)) + sky(q, reflect(r, n), 0.05) * 0.05; }
  if (r.z < -1e-3) {
    let q = p.xy + r.xy * (-p.z / r.z); if (q.x < -0.02 || q.y < -0.02 || q.x > L + 0.02 || q.y > W + 0.02) { return vec3f(0.05, 0.022, 0.010); }
    var a = 0.95; for (var i = 0; i < c; i++) { let b = F.balls[i]; if (b.w > 0.0) { a *= 1.0 - 0.75 * exp(-dot(q - b.xy, q - b.xy) / (0.7 * R * R)); } }
    return F.cloth.rgb * a;
  }
  return sky(p, r, 0.02);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let n = normalize(v.n); let e = normalize(F.eye.xyz - v.p); let m = local(v.id, n); let w = length(fwidth(m)) * 0.7 + 1e-4;
  let side = select(-1.0, 1.0, m.x > 0.0); let num = F.skin[v.id].w; let k = select(num - 10.0, num - 30.0, num >= 30.0);
  let q = vec2f(m.y * side, -m.z) / 0.43; let cell = vec2f(k % 4.0, floor(k / 4.0)); let uv = (cell + clamp(q * 0.5 + 0.5, vec2f(0.02), vec2f(0.98))) * 0.25;
  let ink = textureSampleGrad(atlas, smp, uv, dpdx(q) * 0.125, dpdy(q) * 0.125).r;
  let c = paint(v.id, m, w, ink); let fr = 0.042 + 0.958 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
  return film(c * shade(v.id, v.p, n) * (1.0 - fr) + mirror(v.p, reflect(-e, n), i32(v.id)) * fr);
}`;

const TABLE = (C, T, look, marks) => C + /* wgsl */`
// id 0 cloth bed, 1 cushion, 2 rail top, 3 skirt, 4 pocket wall, 5 floor, 6 pocket lip, 7 lamp, 8 its shade
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) id: f32) -> V { var o: V; o.pos = F.vp * vec4f(p, 1.0); o.p = p; o.n = n; o.id = u32(id); return o; }
fn grain(p: vec3f, along: f32, across: f32) -> vec3f {
  let w = noise(vec2f(along * 3.0, across * 40.0)); let g = noise(vec2f(along * 14.0 + w * 2.0, across * 420.0 + w * 9.0));
  return mix(${v3(look.woodA)}, ${v3(look.woodB)}, 0.35 * g + 0.65 * w * w);
}
fn mark(d: f32, half: f32, w: f32) -> f32 { return clamp((half - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * half / w); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let p = v.p; let e = normalize(F.eye.xyz - p); let n = normalize(v.n); let w = max(1e-5, length(fwidth(p.xy)) * 0.75); var c = vec3f(0.0); let cloth = F.cloth.rgb;
  if (v.id == 0u) {
    let inside = rim(p.xy) > 0.12; var h = 1.0; var s = 1.0; if (!inside) { h = hole(p.xy); s = shut(p.xy); }   // pockets and cushions matter only near the edge
    let edge = clamp(h / w + 0.5, 0.0, 1.0); if (edge <= 0.0) { discard; }
    let fine = 1.0 / (1.0 + w * 900.0); let nap = noise(p.xy * vec2f(700.0, 1100.0)) - 0.5; let wash = noise(p.xy * 7.0) - 0.5;
    c = cloth * (1.0 + 0.42 * nap * fine + 0.07 * wash); var line = 0.0;
    ${marks}
    c = mix(c, vec3f(0.62, 0.66, 0.60), 0.85 * line);
    let under = mix(0.30, 1.0, smoothstep(-0.004, 0.050, s)); let sheen = pow(1.0 - max(0.0, e.z), 4.0) * 0.55;
    var ao = 1.0; var m = around(p.xy); while (m != 0u) { let b = F.balls[firstTrailingBit(m)]; m &= m - 1u; if (b.z > 0.0) { ao *= 1.0 - 0.62 * exp(-dot(p.xy - b.xy, p.xy - b.xy) / (0.32 * R * R)) * exp(-max(0.0, b.z - R) * 40.0); } }
    c = c * (light(p, vec3f(0.0, 0.0, 1.0), -1) * (1.0 + sheen) * under + 0.10 * under * ao) * vec3f(1.0, 0.985, 0.95) * mix(0.55, 1.0, ao);
    c *= mix(0.25, 1.0, smoothstep(0.0, 0.012, h));
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 1u) {
    let h = hole(p.xy); let edge = clamp((h + 0.004) / w + 0.5, 0.0, 1.0); if (edge <= 0.0) { discard; }
    let nap = noise(p.xy * 900.0 + p.z * 500.0) - 0.5; c = cloth * 1.06 * (1.0 + 0.30 * nap / (1.0 + w * 900.0));
    c *= light(p + n * 0.002, n, -1) * 1.02 + 0.10 * mix(0.25, 1.0, smoothstep(0.0, 0.036, p.z)); c *= mix(0.35, 1.0, smoothstep(0.004, 0.034, p.z));
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 2u || v.id == 3u) {
    var edge = 1.0; let mid = vec2f(0.5 * L, 0.5 * W); let q = abs(p.xy - mid) - mid;
    if (v.id == 2u) { let inner = max(q.x, q.y) - ${f(CUSH - 0.002)}; edge = min(clamp(inner / w + 0.5, 0.0, 1.0), clamp((hole(p.xy) - 0.006) / w + 0.5, 0.0, 1.0)); if (edge <= 0.0) { discard; } }
    let side = q.x > q.y; let a = select(p.x, p.y, side); let b = select(p.y, p.x, side) + p.z;
    c = grain(p, a, b);
    if (v.id == 2u) {
      ${look.line ? `let inlay = max(q.x, q.y) - ${f(CUSH + 0.008)}; c = mix(c, vec3f(0.42, 0.27, 0.10), 0.8 * mark(inlay, 0.0012, w));` : ""}
      ${look.sights ? `let step = select(L / 8.0, W / 4.0, side); let at = a / step; let u = (fract(at + 0.5) - 0.5) * step; let t = max(q.x, q.y) - ${f(CUSH + RAIL * 0.5)}; let d = abs(u) * 1.0 + abs(t) * 0.55 - 0.0062;
      let skip = at < 0.5 || at > select(7.5, 3.5, side)${T.pockets ? " || (!side && abs(at - 4.0) < 0.5)" : ""}; if (!skip) { c = mix(c, vec3f(0.72, 0.70, 0.62), clamp(0.5 - d / w, 0.0, 1.0)); }` : ""}
    }
    let r = reflect(-e, n); let fr = 0.045 + 0.6 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
    c = c * (light(p, n, -1) + 0.09) + sky(p, r, 0.32) * fr * 0.30;
    if (v.id == 3u) { c *= mix(0.15, 1.0, smoothstep(-0.24, 0.04, p.z)); }
    return vec4f(film(c).rgb, edge);
  }
  if (v.id == 4u) { c = vec3f(0.028, 0.017, 0.012) * (light(p, -n, -1) * 0.8 + 0.25) * smoothstep(${f(DROP_Z)}, 0.045, p.z) * 1.5; return film(c); }
  if (v.id == 6u) { let r = reflect(-e, n); c = vec3f(0.050, 0.030, 0.020) * (light(p, n, -1) + 0.2) + sky(p, r, 0.30) * 0.012; return film(c); }
  if (v.id == 7u) { return film(vec3f(1.0, 0.93, 0.80) * 2.6); }
  if (v.id == 8u) { let low = (1.0 - smoothstep(LAMP_Z - 0.03, LAMP_Z + 0.06, p.z)); return film(vec3f(0.016, 0.040, 0.030) * (0.35 + 0.65 * abs(n.y)) + vec3f(0.10, 0.07, 0.035) * low * low); }
  let q = abs(p.xy - vec2f(0.5 * L, 0.5 * W)) - vec2f(0.5 * L + 0.15, 0.5 * W + 0.15); let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  let pool = exp(-max(d, 0.0) * 1.15) * smoothstep(-0.10, 0.75, d); let nap = 0.8 + 0.4 * noise(p.xy * 160.0) / (1.0 + w * 100.0);
  c = vec3f(0.020, 0.028, 0.052) * nap * (pool * 1.7 + 0.03 * exp(-max(d, 0.0) * 0.5)) + vec3f(0.0016, 0.0020, 0.0032);
  let o = film(c); return vec4f(o.rgb + (hash(p.xy * 731.0) - 0.5) / 255.0, 1.0);
}`;

// Lines drawn on top: paths on the cloth, rings round pockets and the ghost ball.
const LINES = (C) => C + /* wgsl */`
struct O { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) rgba: vec4f };
@vertex fn vs(@builtin(vertex_index) k: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f) -> O {
  let q = vec2f(f32(k & 1u), f32((k >> 1u) & 1u) * 2.0 - 1.0); let d = b.xyz - a.xyz; let len = length(d); let u = d / max(len, 1e-6);
  let m = mix(a.xyz, b.xyz, q.x); let eye = normalize(F.eye.xyz - m); let flat = abs(u.z) < 0.5 && a.z < 0.01;
  let s = select(normalize(cross(u, eye)), normalize(vec3f(-u.y, u.x, 0.0) + vec3f(0.0, 0.0, 1e-9)), flat); let px = length(F.eye.xyz - m) * F.view.w; let hw = max(a.w, px * (0.75 + F.misc.w));
  var o: O; o.pos = F.vp * vec4f(m + u * hw * (q.x * 2.0 - 1.0) + s * q.y * hw, 1.0); o.uv = vec2f(q.x, q.y); o.rgba = c * vec4f(1.0, 1.0, 1.0, min(1.0, a.w / hw + 0.25)); return o;
}
@fragment fn fs(o: O) -> @location(0) vec4f { let a = 1.0 - smoothstep(0.55, 1.0, abs(o.uv.y)); return vec4f(o.rgba.rgb * o.rgba.a * a, o.rgba.a * a); }`;

const CUE = (C, look) => C + /* wgsl */`
struct Cue { tip: vec4f, dir: vec4f }; @group(0) @binding(3) var<uniform> Q: Cue;
struct O { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) s: f32, @location(3) a: f32 };
@vertex fn vs(@location(0) v: vec3f) -> O {   // v: along (0 tip - 1 butt), angle, cap
  let len = 1.46; let r = mix(${f(look.tip)}, ${f(look.end)}, v.x); let u = Q.dir.xyz; let s = normalize(cross(u, vec3f(0.0, 0.0, 1.0))); let t = cross(s, u); let n = s * cos(v.y) + t * sin(v.y);
  var o: O; o.p = Q.tip.xyz - u * v.x * len + n * r * v.z; o.pos = F.vp * vec4f(o.p, 1.0); o.n = n; o.s = v.x * len; o.a = v.y; return o;
}
@fragment fn fs(o: O) -> @location(0) vec4f {
  let n = normalize(o.n); let e = normalize(F.eye.xyz - o.p); let w = noise(vec2f(o.s * 9.0, o.a * 3.0)); var c = mix(${v3(look.shaft.map(x => +(x * 0.7).toFixed(4)))}, ${v3(look.shaft)}, w);
  let v = 1.02 + 0.10 * abs(fract(o.a * 4.0 / (2.0 * PI)) - 0.5) * 4.0; if (o.s > v) { c = ${v3(look.butt)}; }
  if (o.s < 0.020) { c = ${look.line ? "vec3f(0.55, 0.36, 0.11)" : "vec3f(0.80, 0.78, 0.70)"}; } if (o.s < 0.008) { c = vec3f(0.02, 0.07, 0.13); }
  let r = reflect(-e, n); let fr = 0.05 + 0.6 * pow(1.0 - max(0.0, dot(n, e)), 5.0);
  return film(c * (light(o.p, n, -1) + 0.12) + sky(o.p, r, 0.30) * fr * 0.4);
}`;

// ---- geometry ----------------------------------------------------------------------------------------
function sphere(nu = 48, nv = 28) {
  const v = [], ix = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = 2 * Math.PI * i / nu, b = Math.PI * j / nv; v.push(Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  return { v: new Float32Array(v), ix: new Uint16Array(ix) };
}
function cueMesh() {
  const out = [], seg = 20, st = [0, 0.004, 0.012, 0.3, 0.6, 1];
  for (let k = 0; k + 1 < st.length; k++) for (let i = 0; i < seg; i++) { const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg; out.push(st[k], a, 1, st[k], b, 1, st[k + 1], b, 1, st[k], a, 1, st[k + 1], b, 1, st[k + 1], a, 1); }
  for (let i = 0; i < seg; i++) { const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg; out.push(0, a, 0, 0, a, 1, 0, b, 1); }
  return new Float32Array(out);
}
function tableMesh(T, HOLES) {
  const { L, W, noseZ, railZ } = T, out = [];                          // x y z nx ny nz id
  const tri = (...p) => { for (const q of p) out.push(...q); }, quad = (a, b, c, d) => tri(a, b, c, a, c, d);
  const plate = (x0, y0, x1, y1, z, id) => quad([x0, y0, z, 0, 0, 1, id], [x1, y0, z, 0, 0, 1, id], [x1, y1, z, 0, 0, 1, id], [x0, y1, z, 0, 0, 1, id]);
  // cushions: a profile (distance behind the nose, height) swept along the nose and round into the pockets. Each
  // point of the path may stop at depth hi, so that the two sides of a pocket jaw meet in a mitre.
  const prof = [[0.016, 0], [0.004, 0.73 * noseZ], [0, 0.91 * noseZ], [0.0006, noseZ + 0.0015], [0.006, noseZ + 0.0032], [CUSH, railZ - 0.0004]];
  const height = (d) => { for (let k = 2; k + 1 < prof.length; k++) if (d <= prof[k + 1][0]) { const [a, za] = prof[k], [b, zb] = prof[k + 1]; return za + (zb - za) * (d - a) / (b - a); } return railZ - 0.0004; };
  const sweep = (path) => {
    for (let i = 0; i + 1 < path.length; i++) for (let k = 0; k + 1 < prof.length; k++) {
      const P = (q, m) => { let [d, z] = prof[m]; if (m > 2 && d > q.hi) { d = q.hi; z = height(d); } return [q.x + q.bx * d, q.y + q.by * d, z]; };
      const nr = (q) => { const dd = prof[k + 1][0] - prof[k][0], dz = prof[k + 1][1] - prof[k][1], l = Math.hypot(dd, dz); return [-(q.nx ?? q.bx) * dz / l, -(q.ny ?? q.by) * dz / l, dd / l]; };
      const a = path[i], b = path[i + 1], na = nr(a), nb = nr(b); quad([...P(a, k), ...na, 1], [...P(b, k), ...nb, 1], [...P(b, k + 1), ...nb, 1], [...P(a, k + 1), ...na, 1]);
    }
  };
  // one side in its own frame: s along the nose, t into the table; map takes it to the table
  const side = (runs, map) => {
    const [ox, oy] = map(0, 0);
    for (const [s0, e0, s1, e1] of runs) {
      const path = [], [nx, ny] = [map(0, -1)[0] - ox, map(0, -1)[1] - oy], push = (s, t, bs, bt, hi) => { const [x, y] = map(s, t), [ex, ey] = map(bs, bt); path.push({ x, y, bx: ex - ox, by: ey - oy, hi, ...(bs && bt === -1 ? { nx, ny } : {}) }); };
      const end = (s, q, e) => {                                       // q -1: the run starts here, +1: it ends here
        const pts = [];
        if (!e) pts.push([s, 0, q, -1], [s - q * 1e-4, 0, 0, -1]);         // a square corner: mitred at 45 degrees
        else if (e.arc) { for (let k = 14; k >= 0; k--) { const a = k / 14 * 1.38; pts.push([s + q * e.arc * Math.sin(a), -e.arc + e.arc * Math.cos(a), -q * Math.sin(a), -Math.cos(a)]); } }
        else {                                                         // a rounded point and a straight facing, cut at e.cut degrees
          const c = e.cut * Math.PI / 180, half = (Math.PI - c) / 2, tan = Math.tan(half), fs = q * Math.cos(c), ft = -Math.sin(c), bs = -q * Math.sin(c), bt = -Math.cos(c), t0 = e.rho / tan, cs = s, ct = -e.rho, full = CUSH / tan - t0;   // full: how far from the point the cushion has its whole depth
          for (const a of [e.len, full, full * 0.4, 0.0]) pts.push([cs - bs * e.rho + fs * a, ct - bt * e.rho + ft * a, bs, bt, Math.min(CUSH, (a + t0) * tan)]);
          for (let k = 5; k >= 0; k--) { const a = k / 6 * c; pts.push([cs + q * e.rho * Math.sin(a), ct + e.rho * Math.cos(a), -q * Math.sin(a), -Math.cos(a), e.rho]); }
          for (const a of [full * 0.25, full * 0.6, full]) pts.push([s - q * a, 0, 0, -1, Math.min(CUSH, (a + t0) * tan)]);
        }
        return pts;
      };
      for (const p of end(s0, -1, e0)) push(...p); const n = Math.ceil((s1 - s0) / 0.2); for (let k = 1; k < n; k++) push(s0 + (s1 - s0) * k / n, 0, 0, -1); for (const p of end(s1, 1, e1).reverse()) push(...p);
      sweep(path);
    }
  };
  const C = T.noseC, M = T.noseM, round = T.pocketStyle === "round", eC = round ? { arc: T.rhoC } : { rho: T.rho, cut: T.cutC, len: 0.07 }, eM = round ? { arc: T.rhoM } : { rho: T.rho, cut: T.cutM, len: 0.05 };
  const long = T.pockets ? [[C, eC, L / 2 - M, eM], [L / 2 + M, eM, L - C, eC]] : [[0, null, L, null]], short = T.pockets ? [[C, eC, W - C, eC]] : [[0, null, W, null]];
  side(long, (s, t) => [s, t]); side(long, (s, t) => [s, W - t]); side(short, (s, t) => [t, s]); side(short, (s, t) => [L - t, s]);
  // rails and skirt
  const o = CUSH + RAIL; plate(-o + 0.012, -o + 0.012, L + o - 0.012, W + o - 0.012, railZ, 2);
  const ring = [], rr = 0.05; for (const [cx, cy, a0] of [[L + o - rr, W + o - rr, 0], [-o + rr, W + o - rr, 1], [-o + rr, -o + rr, 2], [L + o - rr, -o + rr, 3]]) for (let k = 0; k <= 8; k++) { const a = (a0 + k / 8) * Math.PI / 2; ring.push([cx, cy, Math.cos(a), Math.sin(a)]); }
  const sk = [[-0.0125, railZ], [-0.004, railZ - 0.0025], [0, railZ - 0.010], [0, -0.23]];
  for (let i = 0; i < ring.length; i++) for (let k = 0; k < 3; k++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], P = (q, [d, z]) => [q[0] + q[2] * (rr + d), q[1] + q[3] * (rr + d), z], nr = (q) => { const dd = sk[k + 1][0] - sk[k][0], dz = sk[k][1] - sk[k + 1][1], l = Math.hypot(dd, dz); return [q[2] * dz / l, q[3] * dz / l, dd / l]; };
    quad([...P(a, sk[k]), ...nr(a), 3], [...P(a, sk[k + 1]), ...nr(a), 3], [...P(b, sk[k + 1]), ...nr(b), 3], [...P(b, sk[k]), ...nr(b), 3]);
  }
  // pockets: a dark leather well below the bed, open to the table above it, and a lip on the rail
  HOLES.forEach(([hx, hy, r], k) => {
    const mid = k % 3 === 1, out0 = mid ? Math.atan2(hy < W / 2 ? -1 : 1, 0) : Math.atan2(hy < W / 2 ? -1 : 1, hx < L / 2 ? -1 : 1), open = mid ? 1.75 : 2.05, seg = 40;
    for (let i = 0; i < seg; i++) {
      const a = 2 * Math.PI * i / seg, b = 2 * Math.PI * (i + 1) / seg, rim = (q) => { let d = q - out0; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); return Math.abs(d) < open ? railZ : 0; };
      const za = rim(a), zb = rim(b), rr = r + 0.0045, A = [hx + rr * Math.cos(a), hy + rr * Math.sin(a)], B = [hx + rr * Math.cos(b), hy + rr * Math.sin(b)];
      quad([...A, za, Math.cos(a), Math.sin(a), 0, 4], [...B, zb, Math.cos(b), Math.sin(b), 0, 4], [hx + 0.8 * r * Math.cos(b), hy + 0.8 * r * Math.sin(b), DROP_Z, Math.cos(b), Math.sin(b), 0, 4], [hx + 0.8 * r * Math.cos(a), hy + 0.8 * r * Math.sin(a), DROP_Z, Math.cos(a), Math.sin(a), 0, 4]);
      tri([hx, hy, DROP_Z, 0, 0, 1, 4], [hx + r * Math.cos(a), hy + r * Math.sin(a), DROP_Z, 0, 0, 1, 4], [hx + r * Math.cos(b), hy + r * Math.sin(b), DROP_Z, 0, 0, 1, 4]);
      if (za && zb) for (let j = 0; j < 8; j++) {
        const q = (u, j) => { const t = j / 8 * Math.PI, cu = Math.cos(u), su = Math.sin(u), ro = r + 0.011 - 0.0085 * Math.cos(t), z = railZ - 0.001 + 0.0055 * Math.sin(t); return [hx + ro * cu, hy + ro * su, z, -Math.cos(t) * cu, -Math.cos(t) * su, Math.sin(t), 6]; };
        quad(q(a, j), q(b, j), q(b, j + 1), q(a, j + 1));
      }
    }
  });
  plate(-0.09, -0.09, L + 0.09, W + 0.09, 0, 0); plate(-30, -30, L + 30, W + 30, -0.85, 5);   // the bed and the floor last: what the rails and the bed hide is then not shaded at all
  const table = out.length / 7;
  // the lamps: a bright panel under a dark shade. Left out when the eye is above them.
  const hx = 0.46 * L / 3.569, hy = 0.2 * W / 1.778; for (const cx of [L / 6, L / 2, 5 * L / 6]) for (const q of [-0.186, 0.186]) {
    const cy = W * (0.5 + q), P = (x, y, k, z) => [cx + x * hx * k, cy + y * hy * k, z]; quad([...P(-1, -1, 1, LAMP_Z), 0, 0, -1, 7], [...P(1, -1, 1, LAMP_Z), 0, 0, -1, 7], [...P(1, 1, 1, LAMP_Z), 0, 0, -1, 7], [...P(-1, 1, 1, LAMP_Z), 0, 0, -1, 7]);
    for (const [ax, ay, bx, by, nx, ny] of [[-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0], [1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0]]) quad([...P(ax, ay, 1.04, LAMP_Z - 0.03), nx, ny, 0, 8], [...P(bx, by, 1.04, LAMP_Z - 0.03), nx, ny, 0, 8], [...P(bx, by, 0.72, LAMP_Z + 0.11), nx, ny, 0, 8], [...P(ax, ay, 0.72, LAMP_Z + 0.11), nx, ny, 0, 8]);
  }
  return { v: new Float32Array(out), table };
}

// The lines and spots printed on each game's cloth, as WGSL.
export function marksFor(game, T) {
  const spot = (x, y, r = 0.0045) => `c = mix(c, vec3f(0.006), 0.85 * clamp((${f(r)} - length(p.xy - vec2f(${f(x)}, ${f(y)}))) / w + 0.5, 0.0, 1.0));`, { L, W } = T;
  if (T.id === "snooker") return `line = mark(p.x - 0.737, 0.0013, w); if (p.x < 0.737) { line = max(line, mark(length(p.xy - vec2f(0.737, 0.5 * W)) - 0.292, 0.0013, w)); }` + [[0.737, W / 2], [0.737, W / 2 - 0.292], [0.737, W / 2 + 0.292], [L / 2, W / 2], [0.75 * L, W / 2], [L - 0.324, W / 2]].map(q => spot(...q)).join("");
  if (T.id === "carom") return [[L / 4, W / 2], [L / 2, W / 2], [0.75 * L, W / 2], [L / 4, W / 2 - 0.1825], [L / 4, W / 2 + 0.1825]].map(q => spot(...q, 0.004)).join("");
  return spot(0.75 * L, W / 2, 0.006);
}

// ---- matrices ----------------------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
// cam: { eye, at, fov (vertical), up, shift (of the picture, in half screens), near }
export function viewProj(cam, aspect) {
  const up = cam.up ?? [0, 0, 1], shift = cam.shift ?? [0, 0], z = unit(sub(cam.eye, cam.at)), x = unit(cross(up, z)), y = cross(z, x), g = 1 / Math.tan(cam.fov / 2), n = cam.near ?? 0.03, fr = 40;
  const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, cam.eye), -dot(y, cam.eye), -dot(z, cam.eye), 1];
  const P = [g / aspect, 0, 0, 0, 0, g, 0, 0, -shift[0], -shift[1], fr / (n - fr), -1, 0, 0, n * fr / (n - fr), 0], M = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) M[c * 4 + r] += P[k * 4 + r] * V[c * 4 + k];
  return { M, x, y, z, shift };
}
// Where a point of the hall lands on a canvas, in CSS pixels, and the reverse: the point at height h under a pixel.
export function project({ M }, p, w, h) { const q = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; if (q <= 0) return null; return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / q + 1) / 2 * w, (1 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / q) / 2 * h]; }
export function unproject(vp, cam, sx, sy, w, h, height) {
  const t = Math.tan(cam.fov / 2), u = (2 * sx / w - 1 - vp.shift[0]) * t * w / h, v = (1 - 2 * sy / h - vp.shift[1]) * t, d = [0, 1, 2].map(k => vp.x[k] * u + vp.y[k] * v - vp.z[k]);
  if (d[2] >= -1e-4) return null; const s = (height - cam.eye[2]) / d[2]; return [cam.eye[0] + d[0] * s, cam.eye[1] + d[1] * s];
}

// The numbers of the pool balls: a 4 x 4 sheet drawn with Canvas 2D, one picture per mip level.
function atlas(device) {
  const size = 512, levels = 7, tex = device.createTexture({ size: [size, size], format: "rgba8unorm", mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
  for (let l = 0; l < levels; l++) {
    const s = size >> l, c = document.createElement("canvas"); c.width = c.height = s; const g = c.getContext("2d"), q = s / 4; g.fillStyle = "#000"; g.fillRect(0, 0, s, s); g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "alphabetic";
    for (let n = 1; n < 16; n++) { const x = (n % 4 + 0.5) * q, y = (Math.floor(n / 4) + 0.5) * q; g.font = `700 ${q * (n > 9 ? 0.62 : 0.74)}px "Helvetica Neue", Arial, sans-serif`; g.fillText(n, x, y + q * (n > 9 ? 0.22 : 0.26), q * 0.84); if (n === 6 || n === 9) g.fillRect(x - q * 0.19, y + q * 0.33, q * 0.38, q * 0.055); }
    device.queue.copyExternalImageToTexture({ source: c }, { texture: tex, mipLevel: l }, [s, s]);
  }
  return tex;
}
export const linear = (css) => [1, 3, 5].map(k => { const v = parseInt(css.slice(k, k + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

export class Scene {
  // marks: WGSL that adds the table's lines and spots to `line` and `c`
  static async create(device, T, marks) {
    const s = new Scene(), B = GPUBufferUsage, look = LOOK[T.id], holes = pocketHoles(T), C = common(T, holes); s.device = device; s.T = T; s.format = navigator.gpu.getPreferredCanvasFormat();
    const buf = (data, usage) => { const b = device.createBuffer({ size: (data.byteLength ?? data) + 3 & ~3, usage: usage | B.COPY_DST }); if (data.byteLength) device.queue.writeBuffer(b, 0, data); return b; }; s.buf = buf;
    const sp = sphere(), few = sphere(30, 18), tm = tableMesh(T, holes), cm = cueMesh(); s.nIx = sp.ix.length; s.nTable = tm.table; s.nAll = tm.v.length / 7; s.nCue = cm.length / 3;
    s.bSphere = buf(sp.v, B.VERTEX); s.bIx = buf(sp.ix, B.INDEX); s.bFew = buf(few.v, B.VERTEX); s.iFew = buf(few.ix, B.INDEX); s.nFew = few.ix.length;   // few: a lighter ball for views where balls are small
    s.bTable = buf(tm.v, B.VERTEX); s.bCue = buf(cm, B.VERTEX); s.maxLines = 6000; s.bLines = buf(s.maxLines * 48, B.VERTEX); s.uCue = buf(32, B.UNIFORM);
    s.atlas = atlas(device); s.sampler = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear" });
    const VS = GPUShaderStage.VERTEX, FS = GPUShaderStage.FRAGMENT; s.layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VS | FS, buffer: {} }, { binding: 1, visibility: FS, texture: {} }, { binding: 2, visibility: FS, sampler: {} }, { binding: 3, visibility: VS | FS, buffer: {} }] });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [s.layout] }), ds = (write, cmp = "less") => ({ format: "depth24plus", depthWriteEnabled: write, depthCompare: cmp }), over = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
    const mod = async (code, name) => { const m = device.createShaderModule({ code, label: name }), i = await m.getCompilationInfo(), e = i.messages.filter(x => x.type === "error"); if (e.length) throw new Error(`${name} WGSL: ` + e.map(x => `${x.lineNum}:${x.linePos} ${x.message}`).join("; ")); return m; };
    const [mB, mT, mL, mC] = await Promise.all([mod(BALLS(C), "balls"), mod(TABLE(C, T, look, marks), "table"), mod(LINES(C), "lines"), mod(CUE(C, look), "cue")]);
    const F4 = (o, n, l) => ({ shaderLocation: l, offset: o, format: n === 1 ? "float32" : `float32x${n}` }), pipe = (m, buffers, opt = {}) => device.createRenderPipelineAsync({ layout, vertex: { module: m, entryPoint: "vs", buffers }, fragment: { module: m, entryPoint: "fs", targets: [{ format: s.format, blend: opt.blend }] },
      primitive: { topology: opt.strip ? "triangle-strip" : "triangle-list" }, multisample: { count: 4, alphaToCoverageEnabled: !!opt.a2c }, depthStencil: opt.depth ?? ds(true) });
    [s.pBalls, s.pTable, s.pLines, s.pCue] = await Promise.all([pipe(mB, [{ arrayStride: 12, attributes: [F4(0, 3, 0)] }]), pipe(mT, [{ arrayStride: 28, attributes: [F4(0, 3, 0), F4(12, 3, 1), F4(24, 1, 2)] }], { a2c: true }),
      pipe(mL, [{ arrayStride: 48, stepMode: "instance", attributes: [F4(0, 4, 0), F4(16, 4, 1), F4(32, 4, 2)] }], { strip: true, blend: { color: over, alpha: over }, depth: ds(false, "less-equal") }), pipe(mC, [{ arrayStride: 12, attributes: [F4(0, 3, 0)] }])]);
    s.exposure = 1.18; const film = (c) => { const x = c * s.exposure; return Math.pow(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 1 / 2.2); }; s.dark = { r: film(0.0016), g: film(0.0020), b: film(0.0032), a: 1 };
    s.skin = new Float32Array(N * 4); s.n = 0; s.setCloth(CLOTHS.green); s.nLines = 0; return s;
  }
  // list: the game's balls, { css, dots, num, stripe }
  setBalls(list) { this.n = list.length; list.forEach((b, i) => this.skin.set([...linear(b.css), b.num ? (b.stripe ? 30 : 10) + b.num : b.dots ? 1 : 0], i * 4)); }
  setCloth(rgb) { this.cloth = rgb; const film = (c) => { const x = c * 0.5 * this.exposure; return Math.pow(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 1 / 2.2); }; this.tint = { r: film(rgb[0]), g: film(rgb[1]), b: film(rgb[2]), a: 1 }; }
  setLines(arr) { this.nLines = Math.min(this.maxLines, arr.length / 12); if (this.nLines) this.device.queue.writeBuffer(this.bLines, 0, arr instanceof Float32Array ? arr : new Float32Array(arr), 0, this.nLines * 12); }
  view(canvas) { return new View(this, canvas); }
  destroy() { for (const b of [this.bSphere, this.bIx, this.bFew, this.iFew, this.bTable, this.bCue, this.bLines, this.uCue, this.atlas]) b.destroy(); }
}

export class View {
  constructor(scene, canvas) {
    this.scene = scene; this.canvas = canvas; this.ctx = canvas.getContext("webgpu"); this.ctx.configure({ device: scene.device, format: scene.format, alphaMode: "opaque" });
    this.frame = new Float32Array(16 + 16 + 3 * N * 4 + GX * GY); this.cells = new Uint32Array(this.frame.buffer, (32 + N * 12) * 4); this.u = scene.buf(this.frame.byteLength, GPUBufferUsage.UNIFORM);
    this.bind = scene.device.createBindGroup({ layout: scene.layout, entries: [{ binding: 0, resource: { buffer: this.u } }, { binding: 1, resource: scene.atlas.createView() }, { binding: 2, resource: scene.sampler }, { binding: 3, resource: { buffer: scene.uCue } }] });
  }
  resize(scale) {
    const w = Math.max(1, Math.round(this.canvas.clientWidth * scale)), h = Math.max(1, Math.round(this.canvas.clientHeight * scale)); if (this.canvas.width === w && this.canvas.height === h && this.msaa) return;
    this.canvas.width = w; this.canvas.height = h; this.msaa?.destroy(); this.depth?.destroy(); const t = (format) => this.scene.device.createTexture({ size: [w, h], sampleCount: 4, format, usage: GPUTextureUsage.RENDER_ATTACHMENT }); this.msaa = t(this.scene.format); this.depth = t("depth24plus");
  }
  #sort() {                                                             // which balls are near each cell of the grid
    const { frame: q, cells } = this, { L, W, R } = this.scene.T, cx = (L + 2 * EDGE) / GX, cy = (W + 2 * EDGE) / GY, lim = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v))); cells.fill(0);
    for (let i = 0; i < this.scene.n; i++) {
      const a = 32 + i * 4; if (!(q[a + 3] > 0)) continue; const x = q[a] + EDGE, y = q[a + 1] + EDGE, r = Math.sqrt(NEAR2 + Math.max(0, q[a + 2] - R)), y1 = lim((y + r) / cy, GY), x1 = lim((x + r) / cx, GX);
      for (let j = lim((y - r) / cy, GY); j <= y1; j++) for (let k = lim((x - r) / cx, GX); k <= x1; k++) { const dx = Math.max(0, k * cx - x, x - (k + 1) * cx), dy = Math.max(0, j * cy - y, y - (j + 1) * cy); if (dx * dx + dy * dy <= r * r * 1.0001) cells[j * GX + k] |= 1 << i; }
    }
  }
  // pose: { pos: x y z visible, quat } per ball; opt: { lines: true or how many, cue: { tip, dir }, hide: balls left out, clear: a cloth-coloured background, near: balls fill the view, bold: pixels added to every line }
  draw(cam, pose, opt = {}) {
    const s = this.scene, { frame, canvas } = this, aspect = canvas.width / canvas.height, vp = viewProj(cam, aspect); this.vp = vp; this.cam = cam;
    frame.set(vp.M, 0); frame.set([...cam.eye, 1, 0, s.n, s.exposure, opt.bold ?? 0, 0, 0, aspect, 2 * Math.tan(cam.fov / 2) / canvas.height, ...s.cloth, 0], 16); frame.set(pose.pos, 32); frame.set(pose.quat, 32 + N * 4); frame.set(s.skin, 32 + N * 8);
    for (const i of opt.hide ?? []) frame[32 + i * 4 + 3] = 0; this.#sort(); s.device.queue.writeBuffer(this.u, 0, frame);
    if (opt.cue) s.device.queue.writeBuffer(s.uCue, 0, new Float32Array([...opt.cue.tip, 1, ...opt.cue.dir, 1]));
    const enc = s.device.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: this.msaa.createView(), resolveTarget: this.ctx.getCurrentTexture().createView(), clearValue: opt.clear ? s.tint : s.dark, loadOp: "clear", storeOp: "discard" }], depthStencilAttachment: { view: this.depth.createView(), depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard" } });
    p.setBindGroup(0, this.bind); p.setPipeline(s.pBalls); p.setVertexBuffer(0, opt.near ? s.bSphere : s.bFew); p.setIndexBuffer(opt.near ? s.bIx : s.iFew, "uint16"); p.drawIndexed(opt.near ? s.nIx : s.nFew, s.n);
    if (opt.cue) { p.setPipeline(s.pCue); p.setVertexBuffer(0, s.bCue); p.draw(s.nCue); }
    p.setPipeline(s.pTable); p.setVertexBuffer(0, s.bTable); p.draw(cam.eye[2] < LAMP_Z - 0.05 && !opt.clear ? s.nAll : s.nTable);
    const lines = opt.lines === true ? s.nLines : Math.min(s.nLines, opt.lines || 0); if (lines) { p.setPipeline(s.pLines); p.setVertexBuffer(0, s.bLines); p.draw(4, lines); }
    p.end(); s.device.queue.submit([enc.finish()]);
  }
  place(p) { return project(this.vp, p, this.canvas.clientWidth, this.canvas.clientHeight); }
  pick(sx, sy, height) { return unproject(this.vp, this.cam, sx, sy, this.canvas.clientWidth, this.canvas.clientHeight, height); }
  destroy() { this.msaa?.destroy(); this.depth?.destroy(); this.u.destroy(); }
}
