// Surveyed outlines of roads and paving for the ground of a 3D map, drawn into one small map around the camera. The outlines come in tiles of 1 km
// (experiments/moco/pipeline/edges.py) as lines with the inside on their left. The map holds, in four channels: metres inside the road, whether that is known and whether
// the edge has a kerb, metres inside the paving, and whether that is known. Where nothing is known, more than four metres from every edge, the ground picture decides.
const REACH = 4, SPAN = 8.2;
// GLSL for the ground material: `surveyed` puts metres inside the road into r, inside the paving into p and inside the grass into g. It returns how far the map holds here, and sets `kerb`.
export const EDGES = /* glsl */`
uniform sampler2D uEdge; uniform vec4 uEdgeB;
float surveyed(vec2 w, inout float r, inout float p, inout float g, out float kerb){
  kerb = 0.; if (uEdgeB.w <= 0.) return 0.; vec2 u = (w - uEdgeB.xy) * uEdgeB.z, d = abs(u); float k = 1. - smoothstep(.42, .48, max(d.x, d.y)); if (k <= 0.) return 0.;
  vec4 t = texture(uEdge, u + .5); vec2 s = (t.rb - .50196) * ${SPAN.toFixed(1)}; float r0 = r, p0 = p; if (t.g > .59) { r = mix(r, s.x, k); kerb = clamp((t.g - .62) / .3, 0., 1.) * k; } if (t.a > .98) p = mix(p, s.y, k);
  float hard = max(r, p); if (hard < 0. && (max(r0, p0) > -.6 || g > -1.2) && g > -4.5) g = mix(g, max(g, -hard + .3), k); return k;
}
`;
const V = "precision highp float; uniform vec3 uB; vec4 put(vec2 p){ return vec4((p - uB.xy) / uB.z, 0., 1.); } ";
// One quad for each piece of outline, wide enough for everything closer than REACH. At a corner the two pieces that meet agree about the side by the mean of their directions.
const strip = V + /* glsl */`in vec2 corner; in vec4 seg; in vec4 turn; in vec2 what; uniform float uWide; out vec2 vP; flat out vec4 vS, vT; flat out vec2 vW; void main(){ vec2 d = seg.zw - seg.xy; float l = max(length(d), .001); d /= l; vec2 p = seg.xy + d * mix(-uWide, l + uWide, corner.x) + vec2(-d.y, d.x) * corner.y * uWide; vP = p; vS = seg; vT = turn; vW = what; gl_Position = put(p); }`;
const side = /* glsl */`in vec2 vP; flat in vec4 vS, vT; flat in vec2 vW; out vec4 o; float along; float dist(){ vec2 e = vS.zw - vS.xy, q = vP - vS.xy; along = dot(q, e) / max(dot(e, e), 1e-6); float t = clamp(along, 0., 1.); vec2 v = q - e * t; float s = along < 0. ? dot(v, vT.xy) : along > 1. ? dot(v, vT.zw) : dot(q, vec2(-e.y, e.x)); return s < 0. ? -length(v) : length(v); } `;
export class Edges {
  // T: three.js; half: how far from the camera the map reaches, in metres; size: its pixels; load: address → the unpacked arrays; full: every tile that has a road is in `cells`,
  // so that a tile which is not has nothing to show
  constructor(T, { half, size, base, cells, load, log, block = 1000, full = false }) {
    Object.assign(this, { T, half, size, base, cells, load, log, full, C: block, tiles: new Map(), dirty: true, x: 1e9, y: 1e9, n: 0 });
    const target = () => { const t = new T.WebGLRenderTarget(size, size, { format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: false }); t.texture.colorSpace = T.NoColorSpace; return t; }; this.a = target(); this.rt = target();
    this.uniforms = { uEdge: { value: this.rt.texture }, uEdgeB: { value: new T.Vector4(0, 0, 1 / (2 * half), 0) } }; this.eye = new T.Vector3(); const most = { blending: 5, blendEquation: 104, blendSrc: 201, blendDst: 201, transparent: true }, own = (vs, fs, u, o) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: vs, fragmentShader: "precision highp float; " + fs, uniforms: { uB: { value: this.eye }, ...u }, side: T.DoubleSide, depthTest: false, depthWrite: false, ...o });
    // first how near the closest edge is, apart for points inside and outside; the nearer of the two tells the side
    this.near = own(strip, side + `void main(){ float d = dist(), c = 1. - abs(d) / ${REACH.toFixed(1)}; if (c <= 0.) discard; vec2 q = d > 0. ? vec2(c, 0.) : vec2(0., c); o = vW.x > .5 ? vec4(0., 0., q) : vec4(q, 0., 0.); }`, { uWide: { value: REACH } }, most);
    this.kerb = own(strip, side + `void main(){ float d = dist(); if (vW.y < .5 || abs(d) > 1.3 || along < 0. || along > 1.) discard; o = vec4(0., 1., 0., 0.); }`, { uWide: { value: 1.3 } }, most);
    this.solve = own(`in vec3 position; void main(){ gl_Position = vec4(position.xy, 0., 1.); }`, `uniform sampler2D uA; out vec4 o; void main(){ vec4 t = texelFetch(uA, ivec2(gl_FragCoord.xy), 0); vec2 i = t.xz, e = t.yw, m = max(i, e), d = (1. - m) * ${REACH.toFixed(1)} * mix(vec2(-1.), vec2(1.), step(e, i)); vec2 k = step(vec2(.02), m); d *= k; o = vec4(d.x / ${SPAN.toFixed(1)} + .50196, k.x * .6, d.y / ${SPAN.toFixed(1)} + .50196, k.y); }`, { uA: { value: this.a.texture } }, { blending: 0 });
    const scene = (m) => { const s = new T.Scene(); s.matrixAutoUpdate = false; if (m) s.add(m); return s; }, tri = new T.BufferGeometry(); tri.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); const q = new T.Mesh(tri, this.solve); q.frustumCulled = false; this.sA = scene(); this.sB = scene(q); this.sK = scene(); this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  // The pieces of one tile as instances: two ends, the direction of the inside at each, and which outline it is and whether it has a kerb
  mesh(D, i, j) {
    const T = this.T, C = this.C, s = D.p, N = s.length / 4, P = new Int16Array(N * 2), L = D.n.length; for (let q = 0; q < N * 2; q++) P[q] = s[q] | s[q + 2 * N] << 8; const m = N - L; if (m < 1) return null; const seg = new Float32Array(m * 4), turn = new Float32Array(m * 4), what = new Uint8Array(m * 2), ox = i * C + C / 2, oy = j * C + C / 2; let o = 0, g = 0, x = 0, y = 0;
    for (let l = 0; l < L; l++) {
      const n = D.n[l], X = new Float64Array(n), Y = new Float64Array(n); for (let q = 0; q < n; q++) { X[q] = x += P[o + q]; Y[q] = y += P[o + q + N]; } const round = X[0] === X[n - 1] && Y[0] === Y[n - 1], dir = (q) => { const u = X[q + 1] - X[q], v = Y[q + 1] - Y[q], r = Math.hypot(u, v) || 1; return [-v / r, u / r]; };
      for (let q = 0; q < n - 1; q++, g++) {
        const d = dir(q), a = q ? dir(q - 1) : round ? dir(n - 2) : d, b = q < n - 2 ? dir(q + 1) : round ? dir(0) : d; seg.set([X[q] / 32 + ox, Y[q] / 32 + oy, X[q + 1] / 32 + ox, Y[q + 1] / 32 + oy], g * 4); turn.set([d[0] + a[0], d[1] + a[1], d[0] + b[0], d[1] + b[1]], g * 4); const e = o + q; what[g * 2] = D.k[l]; what[g * 2 + 1] = D.e[e >> 3] >> 7 - (e & 7) & 1; }
      o += n;
    }
    const G = new T.InstancedBufferGeometry(); G.setAttribute("corner", new T.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2)); G.setIndex([0, 1, 2, 0, 2, 3]); G.setAttribute("seg", new T.InstancedBufferAttribute(seg, 4)); G.setAttribute("turn", new T.InstancedBufferAttribute(turn, 4)); G.setAttribute("what", new T.InstancedBufferAttribute(what, 2)); G.instanceCount = m; const add = (mat, sc) => { const q = new T.Mesh(G, mat); q.frustumCulled = false; sc.add(q); return q; }; return { G, n: m, a: add(this.near, this.sA), k: add(this.kerb, this.sK) };
  }
  // Metres inside the road at a place, below 0 beside it. Null farther than REACH from every edge, and where the outlines are not there yet. With `o` it also says where the nearest edge is.
  inside(x, y, o) {
    const C = this.C, S = 16; let best = REACH, out = null; for (let i = Math.floor((x - REACH) / C); i <= Math.floor((x + REACH) / C); i++) for (let j = Math.floor((y - REACH) / C); j <= Math.floor((y + REACH) / C); j++) {
      const m = this.tiles.get(i + "_" + j)?.m; if (!m) continue; const s = m.G.attributes.seg.array, t = m.G.attributes.turn.array, w = m.G.attributes.what.array;
      if (!m.near) { m.near = new Map(); for (let q = 0; q < m.n; q++) { if (w[q * 2]) continue; const a = q * 4, f = (v) => Math.floor(v / S); for (let c = f(Math.min(s[a], s[a + 2]) - REACH); c <= f(Math.max(s[a], s[a + 2]) + REACH); c++) for (let r = f(Math.min(s[a + 1], s[a + 3]) - REACH); r <= f(Math.max(s[a + 1], s[a + 3]) + REACH); r++) { const k = c * 65536 + r, l = m.near.get(k); l ? l.push(q) : m.near.set(k, [q]); } } }
      for (const q of m.near.get(Math.floor(x / S) * 65536 + Math.floor(y / S)) || []) { const a = q * 4, ex = s[a + 2] - s[a], ey = s[a + 3] - s[a + 1], px = x - s[a], py = y - s[a + 1], f = (px * ex + py * ey) / (ex * ex + ey * ey || 1), g = Math.max(0, Math.min(1, f)), vx = px - ex * g, vy = py - ey * g, d = Math.hypot(vx, vy); if (d >= best) continue; best = d; const n = f < 0 ? vx * t[a] + vy * t[a + 1] : f > 1 ? vx * t[a + 2] + vy * t[a + 3] : ex * py - ey * px; out = n < 0 ? -d : d; if (o) { o.x = x - vx; o.y = y - vy; } }
    } return out;
  }
  gap(k, x, y) { const [i, j] = k.split("_"), C = this.C, u = i * C, v = j * C; return Math.hypot(Math.max(u - x, x - u - C, 0), Math.max(v - y, y - v - C, 0)); }
  // Fetch the tiles around a place and let go of those far behind. Returns the ones on their way.
  fetch(x, y) {
    const jobs = [], r = this.half * 1.42 + 60; if (!this.cells) return jobs; for (let i = Math.floor((x - r) / this.C); i <= Math.floor((x + r) / this.C); i++) for (let j = Math.floor((y - r) / this.C); j <= Math.floor((y + r) / this.C); j++) { const k = i + "_" + j; if (!(k in this.cells) || this.tiles.has(k) || this.gap(k, x, y) > r) continue; const t = { state: 0 }; this.tiles.set(k, t);
      jobs.push(this.load(`${this.base}${k}-${this.cells[k]}.bin.gz`).then((D) => { if (this.tiles.get(k) !== t) return; t.m = this.mesh(D, i, j); t.state = 1; this.dirty = true; }).catch((e) => { t.state = 2; setTimeout(() => { if (this.tiles.get(k) === t) this.tiles.delete(k); }, 15000); this.log?.("edges failed", { k, e: String(e).slice(0, 200) }); })); }
    for (const [k, t] of this.tiles) if (t.state && this.gap(k, x, y) > r + 700) { this.tiles.delete(k); if (t.m) { this.sA.remove(t.m.a); this.sK.remove(t.m.k); t.m.G.dispose(); } } return jobs;
  }
  // Draws the map again when the camera has moved on. Returns whether the place has surveyed edges.
  update(R, x, y, on = true) {
    const u = this.uniforms.uEdgeB.value; this.fetch(x, y); const key = Math.floor(x / this.C) + "_" + Math.floor(y / this.C), here = this.tiles.get(key); on = on && (here?.state === 1 || this.full && !(key in this.cells) && [...this.tiles.values()].some((t) => t.state === 1)); u.w = on ? 1 : 0; if (!on || !this.dirty && Math.hypot(x - this.x, y - this.y) < this.half * .12) return on; const H = this.half; this.dirty = false; this.x = x; this.y = y; u.set(x, y, 1 / (2 * H), 1); this.eye.set(x, y, H); this.n++;
    for (const [k, t] of this.tiles) if (t.m) t.m.a.visible = t.m.k.visible = this.gap(k, x, y) < H * 1.42 + 5; const was = R.getRenderTarget(), col = R.getClearColor(this.col ||= new this.T.Color()).clone(), al = R.getClearAlpha(), auto = R.autoClear; R.autoClear = false; R.setClearColor(0, 0); R.setRenderTarget(this.a); R.clear(); R.render(this.sA, this.cam); R.setRenderTarget(this.rt); R.clear(); R.render(this.sB, this.cam); R.render(this.sK, this.cam); R.autoClear = auto; R.setRenderTarget(was); R.setClearColor(col, al); this.stat = { tiles: this.tiles.size, pieces: [...this.tiles.values()].reduce((s, t) => s + (t.m?.n || 0), 0), drawn: this.n }; return true;
  }
}
