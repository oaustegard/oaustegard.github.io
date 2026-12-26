// Crisp road edges for the ground of the 3D maps of Bergen and of Montgomery County. The ground pictures hold the edges at 1 m a pixel and squeezed by WebP, so a straight
// kerb wavers by a hand's breadth or two. This draws the same edges once more from the middle lines and widths of the roads into one small map around the camera: metres
// inside the edge in the first channel, the rounded corners where streets meet in the second, metres inside a footpath in the third, and streets with a kerb in the fourth.
// The picture stays in charge of everything else: an edge moves by SLACK metres at most.
const SLACK = 1.1, SPAN = 8;
// GLSL for the ground material: `roadEdge` puts metres inside the road into r and metres inside the pavement into p, and returns whether there is a kerb.
export const KERBS = /* glsl */`
uniform sampler2D uKerb; uniform vec4 uKerbB;
float kerbNear(vec2 p){ if (uKerbB.w <= 0.) return 0.; vec2 d = abs(p - uKerbB.xy) * uKerbB.z; return 1. - smoothstep(.40, .47, max(d.x, d.y)); }
vec2 kerbUV(vec2 p){ return (p - uKerbB.xy) * uKerbB.z + .5; }
// r, p, g: metres inside the road, the paving and the grass. Where the road or a footpath draws back from grass, the ground it leaves becomes grass.
float roadEdge(vec2 w, inout float r, inout float p, inout float g){
  float k = kerbNear(w); if (k <= 0.) return 0.; vec4 t = texture(uKerb, kerbUV(w)); vec3 q = (t.rgb - .50196) * ${SPAN.toFixed(1)};
  float v = mix(r, clamp(q.x, r - ${SLACK.toFixed(2)}, r + ${SLACK.toFixed(2)}), smoothstep(-3.6, -2.6, q.x)); if (r > -3.) v = max(v, q.y); float lawn = smoothstep(-2.6, -1.4, g), p0 = p, by = -r - 1., left = r > 0. && v < 0. ? min(r + .2, -v) * k : -9.; r = mix(r, v, k);
  p = mix(p, clamp(q.z, p - 1.6 * lawn, p + 2.), k * smoothstep(-3.4, -2.4, q.z)); if (p0 > 0. && p < 0.) g = max(g, min(p0 + .2, -p)); if (g > max(p0, by)) g = max(g, left); return k * t.a;
}
`;
const turnOf = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
// Points between the mapped ones, so that a bend is a curve. A corner stays a corner, and the curve stays within `tol` metres of the mapped line.
export function curve(p, tol = .3) {
  const n = p.length / 2; if (n < 3) return p; const h = []; for (let i = 1; i < n; i++) h.push(Math.atan2(p[i * 2 + 1] - p[i * 2 - 1], p[i * 2] - p[i * 2 - 2])); const out = [p[0], p[1]];
  for (let i = 1; i < n; i++) {
    const a = i > 1 ? turnOf(h[i - 2], h[i - 1]) : 0, b = i < n - 1 ? turnOf(h[i - 1], h[i]) : 0, x0 = p[i * 2 - 2], y0 = p[i * 2 - 1], x1 = p[i * 2], y1 = p[i * 2 + 1], d = Math.hypot(x1 - x0, y1 - y0), m0 = i > 1 ? Math.hypot(x0 - p[i * 2 - 4], y0 - p[i * 2 - 3]) : 0, m2 = i < n - 1 ? Math.hypot(p[i * 2 + 2] - x1, p[i * 2 + 3] - y1) : 0, top = 5 * tol / d, lim = (v) => Math.max(-top, Math.min(top, v)), ta = Math.abs(a) < .75 ? lim(-a * d / (d + m0)) : 0, tb = Math.abs(b) < .75 ? lim(b * d / (d + m2)) : 0;
    if (d > 3 && (Math.abs(ta) > .02 || Math.abs(tb) > .02)) { const u = h[i - 1] + ta, v = h[i - 1] + tb, m = Math.min(24, Math.ceil(d / 3)); for (let k = 1; k < m; k++) { const t = k / m, q = t * t * (3 - 2 * t), g = t * (1 - t) ** 2 * d, l = t * t * (t - 1) * d; out.push(x0 + (x1 - x0) * q + Math.cos(u) * g + Math.cos(v) * l, y0 + (y1 - y0) * q + Math.sin(u) * g + Math.sin(v) * l); } } out.push(x1, y1);
  } return out;
}
const lengths = (p) => { const s = [0]; for (let i = 2; i < p.length; i += 2) s.push(s.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); return s; };
const along = (l, v) => { const { q, s } = l; let i = 1; while (i < s.length - 1 && s[i] < v) i++; const t = Math.max(0, Math.min(1, (v - s[i - 1]) / (s[i] - s[i - 1] || 1))); return [q[i * 2 - 2] + (q[i * 2] - q[i * 2 - 2]) * t, q[i * 2 - 1] + (q[i * 2 + 1] - q[i * 2 - 1]) * t]; };
// Where lines meet or cross: [{ x, y, on: [[line, metres along it]] }]
export function meetings(L) {
  const G = new Map(), S = [], N = [], at = (x, y, l, s) => { let m = N.find((q) => Math.abs(q.x - x) < 1.5 && Math.abs(q.y - y) < 1.5); if (!m) N.push(m = { x, y, on: [] }); if (!m.on.some(([o, v]) => o === l && Math.abs(v - s) < 3)) m.on.push([l, s]); };
  L.forEach((l) => { for (let i = 1; i < l.s.length; i++) { const a = [l, i, l.q[i * 2 - 2], l.q[i * 2 - 1], l.q[i * 2], l.q[i * 2 + 1]], id = S.push(a) - 1; for (let u = Math.floor((Math.min(a[2], a[4]) - 1) / 20); u <= Math.floor((Math.max(a[2], a[4]) + 1) / 20); u++) for (let v = Math.floor((Math.min(a[3], a[5]) - 1) / 20); v <= Math.floor((Math.max(a[3], a[5]) + 1) / 20); v++) { const k = u * 65536 + v; let g = G.get(k); if (!g) G.set(k, g = []); g.push(id); } } });
  for (const g of G.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const a = S[g[i]], b = S[g[j]]; if (a[0] === b[0]) continue; const ux = a[4] - a[2], uy = a[5] - a[3], vx = b[4] - b[2], vy = b[5] - b[3], D = ux * vy - uy * vx, wx = b[2] - a[2], wy = b[3] - a[3], la = Math.hypot(ux, uy), lb = Math.hypot(vx, vy); if (!la || !lb) continue;
    if (Math.abs(D) > .05 * la * lb) { const t = (wx * vy - wy * vx) / D, u = (wx * uy - wy * ux) / D, ea = .7 / la, eb = .7 / lb; if (t > -ea && t < 1 + ea && u > -eb && u < 1 + eb) { const x = a[2] + ux * t, y = a[3] + uy * t; at(x, y, a[0], a[0].s[a[1] - 1] + la * t); at(x, y, b[0], b[0].s[b[1] - 1] + lb * u); } }
    else for (const [p, pi] of [[a, 2], [a, 4]]) for (const qi of [2, 4]) if (Math.hypot(p[pi] - b[qi], p[pi + 1] - b[qi + 1]) < .7) { at(p[pi], p[pi + 1], a[0], a[0].s[a[1] - (pi === 2 ? 1 : 0)]); at(p[pi], p[pi + 1], b[0], b[0].s[b[1] - (qi === 2 ? 1 : 0)]); }
  } return N;
}
// The rounded corners at those places, each as [centre x, y, radius, and the four corners of the patch it fills].
export function corners(N) {
  const out = []; for (const { x, y, on } of N) {
    const A = []; for (const [l, s] of on) for (const d of [1, -1]) { const room = d > 0 ? l.s.at(-1) - s : s; if (room < 4) continue; const [u, v] = along(l, s + d * Math.min(room, 9)); A.push({ a: Math.atan2(v - y, u - x), h: l.w / 2, room }); } A.sort((p, q) => p.a - q.a); if (A.length < 3) continue;
    A.forEach((p, i) => { const q = A[(i + 1) % A.length], th = (q.a - p.a + 2 * Math.PI) % (2 * Math.PI); if (th < .6 || th > 2.5) return; const c1 = Math.cos(p.a), s1 = Math.sin(p.a), c2 = Math.cos(q.a), s2 = Math.sin(q.a), D = c1 * s2 - s1 * c2, ax = x - s1 * p.h, ay = y + c1 * p.h, bx = x + s2 * q.h, by = y - c2 * q.h, t = ((bx - ax) * s2 - (by - ay) * c2) / D, X = ax + c1 * t, Y = ay + s1 * t, narrow = Math.min(p.h, q.h) < 2.5, r = narrow ? 1.8 : 3.6, e = r / Math.tan(th / 2); if (t < 0 || t + e > p.room + 3 || Math.hypot(X - x, Y - y) > 25) return;
      const m = p.a + th / 2, f = r / Math.sin(th / 2); out.push([X + Math.cos(m) * f, Y + Math.sin(m) * f, r, X + c1 * e, Y + s1 * e, X - Math.cos(m) * .3, Y - Math.sin(m) * .3, X + c2 * e, Y + s2 * e]); });
  } return out;
}
export class Kerbs {
  // T: three.js; half: how far from the camera the map reaches, in metres; size: its pixels
  constructor(T, { half, size }) {
    Object.assign(this, { T, half, size, sets: new Map(), dirty: true, x: 1e9, y: 1e9, n: 0 }); this.rt = new T.WebGLRenderTarget(size, size, { format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: false }); this.rt.texture.colorSpace = T.NoColorSpace;
    this.uniforms = { uKerb: { value: this.rt.texture }, uKerbB: { value: new T.Vector4(0, 0, 1 / (2 * half), 0) } }; const eye = this.eye = { uB: { value: new T.Vector3() } };
    const place = `uniform vec3 uB; vec4 put(vec2 p){ return vec4((p - uB.xy) / uB.z, 0., 1.); }`, own = (vs, fs, o) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: "precision highp float; " + place + vs, fragmentShader: "precision highp float; out vec4 o; " + fs, uniforms: eye, side: T.DoubleSide, depthTest: false, depthWrite: false, ...o }), most = { blending: 5, blendEquation: 104, blendSrc: 201, blendDst: 201, transparent: true };
    const strip = /* glsl */`in vec2 corner; in vec4 seg; in vec4 more; out vec2 vP; out float vL, vH; out vec3 vM; void main(){ vec2 d = seg.zw - seg.xy; float l = max(length(d), .001); d /= l; float r = more.x + 4.2; vP = vec2(mix(-r, l + r, corner.x), corner.y * r); vL = l; vH = more.x; vM = more.yzw; vec2 p = seg.xy + d * vP.x + vec2(d.y, -d.x) * vP.y; gl_Position = put(p); }`;
    this.edge = own(strip, `in vec2 vP; in float vL, vH; in vec3 vM; void main(){ float d = vH - length(vec2(vP.x - clamp(vP.x, 0., vL), vP.y)), v = d / ${SPAN.toFixed(1)} + .50196; o = vM.x > .5 ? vec4(0., 0., v, 0.) : vec4(v, 0., 0., vM.y * step(-2., d)); }`, most);
    this.round = own(`in vec2 at; in vec3 c; out vec2 vP; out float vR; void main(){ vP = at - c.xy; vR = c.z; gl_Position = put(at); }`, `in vec2 vP; in float vR; void main(){ o = vec4(0., (length(vP) - vR) / ${SPAN.toFixed(1)} + .50196, 0., 0.); }`, most);
    const mesh = (m) => { const q = new T.Mesh(new T.InstancedBufferGeometry(), m), s = new T.Scene(); q.frustumCulled = false; s.matrixAutoUpdate = false; s.add(q); return [q, s]; }; [this.strips, this.sA] = mesh(this.edge); const g = this.round && new T.Mesh(new T.BufferGeometry(), this.round); g.frustumCulled = false; this.rounds = g; this.sA.add(g); this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  // lines: [{ w: width in metres, p: x, y after each other, b: bounds, foot: a path, kerb, yard: a drive }]
  set(key, lines) { this.sets.set(key, lines); this.dirty = true; }
  drop(key) { if (this.sets.delete(key)) this.dirty = true; }
  near(x, y, r) { const out = []; for (const L of this.sets.values()) for (const l of L) if (l.b[0] < x + r && l.b[2] > x - r && l.b[1] < y + r && l.b[3] > y - r) { if (!l.q) { l.q = curve(l.p); l.s = lengths(l.q); } out.push(l); } return out; }
  update(R, x, y, on = true) {
    const u = this.uniforms.uKerbB.value; u.w = on ? 1 : 0; if (!on || !this.dirty && Math.hypot(x - this.x, y - this.y) < this.half * .12) return false; const T = this.T, H = this.half; this.dirty = false; this.x = x; this.y = y; u.set(x, y, 1 / (2 * H), 1); this.eye.uB.value.set(x, y, H); this.n++;
    const L = this.near(x, y, H + 8), N = meetings(L.filter((l) => !l.foot)), C = corners(N), S = [], M = [], reach = H + 8, inside = (a, b, c, d) => Math.min(a, c) < x + reach && Math.max(a, c) > x - reach && Math.min(b, d) < y + reach && Math.max(b, d) > y - reach;
    for (const l of L) { for (let i = 1; i < l.s.length; i++) { const a = l.q[i * 2 - 2], b = l.q[i * 2 - 1], c = l.q[i * 2], d = l.q[i * 2 + 1]; if (!inside(a, b, c, d)) continue; S.push(a, b, c, d); M.push(l.w / 2, +!!l.foot, +!!l.kerb, 0); } }
    const fill = (q, s, m) => { const g = q.geometry; g.dispose(); const n = new T.InstancedBufferGeometry(); n.setAttribute("corner", new T.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2)); n.setIndex([0, 1, 2, 0, 2, 3]); n.setAttribute("seg", new T.InstancedBufferAttribute(new Float32Array(s.length ? s : 4), 4)); n.setAttribute("more", new T.InstancedBufferAttribute(new Float32Array(m.length ? m : 4), 4)); n.instanceCount = s.length / 4; q.geometry = n; q.visible = s.length > 0; }; fill(this.strips, S, M);
    { const at = [], c = []; for (const [cx, cy, r, ax, ay, bx, by, dx, dy] of C) { at.push(cx, cy, ax, ay, bx, by, cx, cy, bx, by, dx, dy); for (let k = 0; k < 6; k++) c.push(cx, cy, r); } this.rounds.geometry.dispose(); const g = this.rounds.geometry = new T.BufferGeometry(); g.setAttribute("at", new T.Float32BufferAttribute(at, 2)); g.setAttribute("c", new T.Float32BufferAttribute(c, 3)); g.setDrawRange(0, at.length / 2); this.rounds.visible = at.length > 0; }
    const was = R.getRenderTarget(), col = R.getClearColor(this.col ||= new T.Color()).clone(), al = R.getClearAlpha(); R.setRenderTarget(this.rt); R.setClearColor(0, 0); R.clear(); R.render(this.sA, this.cam); R.setRenderTarget(was); R.setClearColor(col, al); this.stat = { lines: L.length, pieces: S.length / 4, corners: C.length }; return true;
  }
}
