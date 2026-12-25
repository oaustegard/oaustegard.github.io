// Topics: clusters of posts by their SparseUp vectors, and how their share of the posts moves over time.
//
// The nightly build reduces each post's SparseUp vector (IDF-weighted) to 100 numbers by truncated SVD (latent
// semantic analysis); clustering the raw sparse vectors fails on short posts, which share few terms, and lumps
// most of them together. In the page, spherical k-means groups those rows, on WebGPU when the browser has it:
// every round assigns each post to its nearest centre (one GPU thread per post) and recomputes the centres
// (one thread per centre coordinate), with several seeded restarts and the best kept. Without WebGPU the same
// algorithm runs in JS with fewer rounds. Topics are labelled by the caller (post-search uses the words their
// posts use most, relative to all posts). The streamgraph shows each topic's share of the posts per month (smoothed over five months),
// drawn with WebGPU or Canvas 2D; a list beside it ranks the topics inside the timeline's date window and marks
// the ones that are rising or falling there against the whole span.
//
//   const tp = new Topics(root, { onPick });
//   await tp.cluster(denseRows(int8, n, 100), k, { labeler });   // -> { k, ms, backend }
//   tp.assign[d]                      // topic of post d, -1 for none
//   tp.update(docs, monthOf, M, range)  // redraw for these posts, months 0..M-1, timeline window [lo, hi]

const D = 128;          // vector length on the GPU (the snapshot's 100 LSA dimensions, zero-padded)
const ROUNDS = 25, RESTARTS = 4, SAMPLE = 3000;
// Topic names come from words and names in posts, some of them written by strangers.
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- numbers ----------

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// int8 LSA rows (dims per post) -> unit-length Float32 rows of length D.
export function denseRows(q, n, dims) {
  const X = new Float32Array(n * D), ok = new Uint8Array(n);
  for (let d = 0; d < n; d++) {
    let nn = 0;
    for (let j = 0; j < dims; j++) { const x = q[d * dims + j]; X[d * D + j] = x; nn += x * x; }
    if (nn > 0) { const inv = 1 / Math.sqrt(nn); for (let j = 0; j < dims; j++) X[d * D + j] *= inv; ok[d] = 1; }
  }
  return { X, ok };
}

// k-means++ seeds from an evenly spaced sample of the posts that have a vector.
function seeds(X, ok, n, k, rng) {
  const pool = [];
  for (let d = 0; d < n; d++) if (ok[d]) pool.push(d);
  const step = Math.max(1, Math.floor(pool.length / SAMPLE)), S = [];
  for (let i = 0; i < pool.length; i += step) S.push(pool[i]);
  const C = new Float32Array(k * D), best = new Float32Array(S.length).fill(-2);
  let pick = S[Math.floor(rng() * S.length)];
  for (let c = 0; c < k; c++) {
    C.set(X.subarray(pick * D, pick * D + D), c * D);
    let total = 0;
    for (let i = 0; i < S.length; i++) {
      let s = 0; const b = S[i] * D;
      for (let j = 0; j < D; j++) s += X[b + j] * C[c * D + j];
      if (s > best[i]) best[i] = s;
      total += Math.max(0, 1 - best[i]) ** 2;
    }
    let r = rng() * total;
    for (let i = 0; i < S.length; i++) { r -= Math.max(0, 1 - best[i]) ** 2; if (r <= 0) { pick = S[i]; break; } }
  }
  return C;
}

// ---------- k-means on WebGPU ----------

const KMEANS = /* wgsl */ `
struct P { n: u32, k: u32, a: u32, b: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> X: array<f32>;
@group(0) @binding(2) var<storage, read_write> cent: array<f32>;
@group(0) @binding(3) var<storage, read_write> sums: array<f32>;
@group(0) @binding(4) var<storage, read_write> assign: array<u32>;
@group(0) @binding(5) var<storage, read_write> best: array<f32>;
const D = ${D}u;

// One thread per post: nearest centre by cosine (rows and centres are unit length).
@compute @workgroup_size(64) fn assignStep(@builtin(global_invocation_id) g: vec3u) {
  let d = g.x;
  if (d >= p.n) { return; }
  var bi = 0u; var bs = -2.0;
  for (var c = 0u; c < p.k; c++) {
    var s = 0.0;
    for (var j = 0u; j < D; j++) { s += X[d * D + j] * cent[c * D + j]; }
    if (s > bs) { bs = s; bi = c; }
  }
  assign[d] = bi; best[d] = bs;
}

// One thread per centre coordinate: sum that coordinate over the centre's posts.
@compute @workgroup_size(64) fn sumStep(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if (i >= p.k * D) { return; }
  let c = i / D; let j = i % D;
  var s = 0.0;
  for (var d = 0u; d < p.n; d++) { if (assign[d] == c) { s += X[d * D + j]; } }
  sums[i] = s;
}

// One thread per centre: normalise the sum; a centre that lost all its posts stays where it was.
@compute @workgroup_size(64) fn normStep(@builtin(global_invocation_id) g: vec3u) {
  let c = g.x;
  if (c >= p.k) { return; }
  var nn = 0.0;
  for (var j = 0u; j < D; j++) { nn += sums[c * D + j] * sums[c * D + j]; }
  if (nn > 0.0) {
    let inv = 1.0 / sqrt(nn);
    for (var j = 0u; j < D; j++) { cent[c * D + j] = sums[c * D + j] * inv; }
  }
}`;

async function gpuKmeans(device, X, ok, n, k, seedOf) {
  const U = GPUBufferUsage;
  const buf = (size, usage) => device.createBuffer({ size: Math.max(16, size), usage });
  const bX = buf(X.byteLength, U.STORAGE | U.COPY_DST), bC = buf(k * D * 4, U.STORAGE | U.COPY_DST),
    bS = buf(k * D * 4, U.STORAGE), bA = buf(n * 4, U.STORAGE | U.COPY_SRC), bB = buf(n * 4, U.STORAGE | U.COPY_SRC),
    bP = buf(16, U.UNIFORM | U.COPY_DST), rA = buf(n * 4, U.MAP_READ | U.COPY_DST), rB = buf(n * 4, U.MAP_READ | U.COPY_DST);
  device.queue.writeBuffer(bX, 0, X);
  device.queue.writeBuffer(bP, 0, new Uint32Array([n, k, 0, 0]));
  const entries = [0, 1, 2, 3, 4, 5].map((binding) => ({ binding, visibility: GPUShaderStage.COMPUTE,
    buffer: { type: binding === 0 ? "uniform" : binding === 1 ? "read-only-storage" : "storage" } }));
  const layout = device.createBindGroupLayout({ entries });
  const plLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const module = device.createShaderModule({ code: KMEANS });
  const pipe = (entryPoint) => device.createComputePipeline({ layout: plLayout, compute: { module, entryPoint } });
  const [pa, ps, pn] = ["assignStep", "sumStep", "normStep"].map(pipe);
  const bg = device.createBindGroup({ layout, entries: [bP, bX, bC, bS, bA, bB].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  const groups = (x) => Math.ceil(x / 64);
  let bestRun = null;
  try {
    for (let r = 0; r < RESTARTS; r++) {
      device.queue.writeBuffer(bC, 0, seedOf(r));
      const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
      pass.setBindGroup(0, bg);
      for (let it = 0; it < ROUNDS; it++) {
        pass.setPipeline(pa); pass.dispatchWorkgroups(groups(n));
        pass.setPipeline(ps); pass.dispatchWorkgroups(groups(k * D));
        pass.setPipeline(pn); pass.dispatchWorkgroups(groups(k));
      }
      pass.setPipeline(pa); pass.dispatchWorkgroups(groups(n));
      pass.end();
      enc.copyBufferToBuffer(bA, 0, rA, 0, n * 4);
      enc.copyBufferToBuffer(bB, 0, rB, 0, n * 4);
      device.queue.submit([enc.finish()]);
      await Promise.all([rA.mapAsync(GPUMapMode.READ), rB.mapAsync(GPUMapMode.READ)]);
      const assign = new Int32Array(rA.getMappedRange().slice(0)), best = new Float32Array(rB.getMappedRange().slice(0));
      rA.unmap(); rB.unmap();
      let score = 0;
      for (let d = 0; d < n; d++) if (ok[d]) score += best[d];
      if (!bestRun || score > bestRun.score) bestRun = { assign, score };
    }
  } finally {
    for (const b of [bX, bC, bS, bA, bB, bP, rA, rB]) b.destroy();
  }
  return bestRun.assign;
}

function cpuKmeans(X, ok, n, k, C, rounds) {
  const assign = new Int32Array(n), sums = new Float32Array(k * D);
  for (let it = 0; it <= rounds; it++) {
    for (let d = 0; d < n; d++) {
      let bi = 0, bs = -2; const b = d * D;
      for (let c = 0; c < k; c++) { let s = 0; const cb = c * D; for (let j = 0; j < D; j++) s += X[b + j] * C[cb + j]; if (s > bs) { bs = s; bi = c; } }
      assign[d] = bi;
    }
    if (it === rounds) break;
    sums.fill(0);
    for (let d = 0; d < n; d++) { const b = d * D, cb = assign[d] * D; for (let j = 0; j < D; j++) sums[cb + j] += X[b + j]; }
    for (let c = 0; c < k; c++) {
      let nn = 0; const cb = c * D;
      for (let j = 0; j < D; j++) nn += sums[cb + j] ** 2;
      if (nn > 0) { const inv = 1 / Math.sqrt(nn); for (let j = 0; j < D; j++) C[cb + j] = sums[cb + j] * inv; }
    }
  }
  return assign;
}

// ---------- colours ----------

function hsl(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
export const topicColor = (c) => hsl((c * 137.508 + 200) % 360, dark() ? 0.6 : 0.55, dark() ? 0.62 : 0.52);
const GREY = [0.55, 0.55, 0.55];
const css = ([r, g, b], a = 1) => `rgba(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0},${a})`;

// ---------- streamgraph rendering ----------

const AREA = /* wgsl */ `
struct V { @location(0) xy: vec2f, @location(1) rgba: vec4f };
struct O { @builtin(position) pos: vec4f, @location(0) rgba: vec4f };
@vertex fn vs(v: V) -> O { var o: O; o.pos = vec4f(v.xy * 2.0 - 1.0, 0.0, 1.0); o.rgba = v.rgba; return o; }
@fragment fn fs(o: O) -> @location(0) vec4f { return vec4f(o.rgba.rgb * o.rgba.a, o.rgba.a); }`;

export class Topics {
  constructor(root, { onPick }) {
    this.root = root; this.onPick = onPick;
    this.assign = null; this.k = 0; this.labels = []; this.picked = -1;
    root.innerHTML = `<div class="tp-head"><label>Topics <input type="range" class="tp-k" min="6" max="40" step="1" value="16"></label>
      <span class="tp-kv">16</span><span class="tp-note"></span></div>
      <div class="tp-plot"><canvas></canvas><div class="tp-sel"></div><div class="tp-tip" hidden></div></div>
      <ol class="tp-list"></ol>`;
    this.canvas = root.querySelector("canvas"); this.tip = root.querySelector(".tp-tip"); this.sel = root.querySelector(".tp-sel");
    this.kInput = root.querySelector(".tp-k");
    this.ready = this._initGpu().catch((e) => { console.warn("topics: WebGPU unavailable", e); return false; })
      .then((ok) => { this.backend = ok ? "webgpu" : "canvas2d"; this._size(); return this.backend; });
    new ResizeObserver(() => this._size()).observe(this.canvas);
    this._pointer();
  }

  async _initGpu() {
    if (!navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    this.device = await adapter.requestDevice();
    this.device.lost.then(() => { this.device = null; this.ctx = null; this.backend = "canvas2d"; const c = document.createElement("canvas"); this.canvas.replaceWith(c); this.canvas = c; this._size(); });
    this.ctx = this.canvas.getContext("webgpu");
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: "premultiplied" });
    const module = this.device.createShaderModule({ code: AREA });
    this.pipe = this.device.createRenderPipeline({
      layout: "auto",
      vertex: { module, entryPoint: "vs", buffers: [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float32x4" }] }] },
      fragment: { module, entryPoint: "fs", targets: [{ format: this.format, blend: { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } } }] },
      primitive: { topology: "triangle-list" },
    });
    return true;
  }

  // Cluster the posts' rows ({ X, ok, n } from denseRows); labeler(assign, k, size) names the topics.
  async cluster({ X, ok, n }, k, { labeler }) {
    await this.ready;
    const t0 = performance.now();
    const seedOf = (r) => seeds(X, ok, n, k, mulberry32(1000 * k + r + 1));
    let assign, backend = "cpu";
    // Compute gets its own device: a device that also draws to a canvas can be lost with it.
    if (navigator.gpu) {
      try {
        this.cdev ??= await (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }))?.requestDevice();
        if (this.cdev) { assign = await gpuKmeans(this.cdev, X, ok, n, k, seedOf); backend = "webgpu"; }
      } catch (e) { console.warn("topics: GPU k-means failed, using the CPU", e); this.cdev = null; }
    }
    if (!assign) assign = cpuKmeans(X, ok, n, k, seedOf(0), 12);
    for (let d = 0; d < n; d++) if (!ok[d]) assign[d] = -1;
    // Number topics by size, largest first, so colours and URLs stay put for a given k.
    const size = new Array(k).fill(0);
    for (let d = 0; d < n; d++) if (assign[d] >= 0) size[assign[d]]++;
    const order = [...size.keys()].sort((a, b) => size[b] - size[a]), rank = new Int32Array(k);
    order.forEach((c, i) => { rank[c] = i; });
    for (let d = 0; d < n; d++) if (assign[d] >= 0) assign[d] = rank[assign[d]];
    this.assign = assign; this.k = k; this.n = n;
    this.size = order.map((c) => size[c]);
    const named = labeler(assign, k, this.size);   // { labels: [[word]], generic: [bool] }
    this.labels = named.labels; this.generic = named.generic;
    this.ms = performance.now() - t0; this.backend = backend;
    this.root.querySelector(".tp-note").textContent =
      `${ok.reduce((a, b) => a + b, 0).toLocaleString()} posts in ${k} topics, clustered ${backend === "webgpu" ? `on WebGPU (${RESTARTS} restarts × ${ROUNDS} rounds)` : "on the CPU"} in ${this.ms.toFixed(0)} ms`;
    return { k, ms: this.ms, backend };
  }

  // A topic held together only by everyday words (see the labeler) is named for what it is.
  label(c) {
    const w = this.labels[c]?.join(" · ") ?? "";
    return this.generic?.[c] ? `no single subject${w ? ` (${w})` : ""}` : w;
  }

  colorOf(c) { return this.generic?.[c] ? GREY : topicColor(c); }

  // Redraw for a set of posts: monthOf(d) in 0..M-1, range = the timeline window [lo, hi].
  update(docs, monthOf, M, range) {
    if (!this.assign) return;
    this.M = M; this.range = range;
    const k = this.k, raw = new Float32Array(M * k);
    for (const d of docs) {
      const c = d < this.n ? this.assign[d] : -1, m = monthOf(d);
      if (c >= 0 && m >= 0 && m < M) raw[m * k + c]++;
    }
    // Smooth over five months (weights 1-2-3-2-1) and turn counts into shares.
    const sm = new Float32Array(M * k), share = new Float32Array(M * k), total = new Float32Array(M);
    for (let m = 0; m < M; m++) for (let o = -2; o <= 2; o++) {
      const mm = m + o; if (mm < 0 || mm >= M) continue;
      const w = 3 - Math.abs(o);
      for (let c = 0; c < k; c++) sm[m * k + c] += w * raw[mm * k + c];
    }
    for (let m = 0; m < M; m++) { let t = 0; for (let c = 0; c < k; c++) t += sm[m * k + c]; total[m] = t; if (t > 0) for (let c = 0; c < k; c++) share[m * k + c] = sm[m * k + c] / t; }
    this.raw = raw; this.total = total;
    if (!this.shown || this.shown.length !== share.length) this.shown = new Float32Array(share);
    this.target = share;
    this._list(docs, monthOf);
    this._kick();
  }

  // Topics in the window, by share, against their share over the whole span.
  _list(docs, monthOf) {
    const k = this.k, [lo, hi] = this.range, inW = new Float32Array(k), allC = new Float32Array(k);
    let nW = 0, nA = 0;
    for (const d of docs) {
      const c = d < this.n ? this.assign[d] : -1; if (c < 0) continue;
      allC[c]++; nA++;
      const m = monthOf(d); if (m >= lo && m <= hi) { inW[c]++; nW++; }
    }
    const narrowed = lo > 0 || hi < this.M - 1;
    const rows = [...Array(k).keys()].filter((c) => (narrowed ? inW[c] : allC[c]) > 0)
      .sort((a, b) => (narrowed ? inW[b] - inW[a] : allC[b] - allC[a])).slice(0, 12);
    const head = narrowed ? `<li class="tp-cap">Topics in the window (${nW.toLocaleString()} posts), against the whole span</li>` : `<li class="tp-cap">Largest topics (${nA.toLocaleString()} posts)</li>`;
    this.root.querySelector(".tp-list").innerHTML = head + rows.map((c) => {
      const sw = narrowed ? inW[c] / Math.max(1, nW) : allC[c] / Math.max(1, nA), sa = allC[c] / Math.max(1, nA);
      const lift = narrowed && sa > 0 ? sw / sa : 1;
      const mark = lift >= 1.5 ? `<span class="up" title="${lift.toFixed(1)}× its usual share">▲ ${lift.toFixed(1)}×</span>`
        : lift <= 0.67 ? `<span class="down" title="${lift.toFixed(1)}× its usual share">▼ ${lift.toFixed(1)}×</span>` : "";
      return `<li data-topic="${c}" class="${c === this.picked ? "on" : ""}"><i style="background:${css(this.colorOf(c))}"></i>
        <span class="tp-name">${esc(this.label(c))}</span><span class="tp-bar"><b style="width:${(sw * 100).toFixed(1)}%;background:${css(this.colorOf(c), 0.8)}"></b></span>
        <span class="tp-pct">${(sw * 100).toFixed(1)}%</span>${mark}</li>`;
    }).join("");
  }

  _size() {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr)); this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this._kick();
  }

  _kick() { if (!this.raf) this.raf = requestAnimationFrame(() => this._frame()); }

  _frame() {
    this.raf = 0;
    if (!this.target || !this.backend) return;
    let moving = false;
    for (let i = 0; i < this.shown.length; i++) {
      const d = this.target[i] - this.shown[i];
      if (Math.abs(d) > 0.001) { this.shown[i] += d * 0.25; moving = true; } else this.shown[i] = this.target[i];
    }
    this._draw();
    if (moving) this._kick();
  }

  _draw() {
    const { M, k } = this, [lo, hi] = this.range, sh = this.shown;
    this.sel.style.left = `${lo / M * 100}%`; this.sel.style.width = `${(hi - lo + 1) / M * 100}%`;
    this.sel.style.display = lo > 0 || hi < M - 1 ? "block" : "none";
    const xs = (m) => (m + 0.5) / M;
    if (this.backend === "webgpu" && this.device) {
      const v = new Float32Array(k * (M - 1) * 6 * 6);
      let o = 0;
      const push = (x, y, c, a) => { v[o++] = x; v[o++] = y; v[o++] = c[0]; v[o++] = c[1]; v[o++] = c[2]; v[o++] = a; };
      const cum = new Float32Array(M);
      for (let c = 0; c < k; c++) {
        const col = this.colorOf(c), dim = this.picked >= 0 && this.picked !== c;
        for (let m = 0; m < M - 1; m++) {
          const y0a = cum[m], y1a = y0a + sh[m * k + c], y0b = cum[m + 1], y1b = y0b + sh[(m + 1) * k + c];
          if (y1a - y0a + y1b - y0b <= 0) continue;
          const a = dim ? 0.15 : m <= hi && m + 1 >= lo ? 0.95 : 0.6;
          const xa = xs(m), xb = xs(m + 1);
          push(xa, y0a, col, a); push(xb, y0b, col, a); push(xa, y1a, col, a);
          push(xa, y1a, col, a); push(xb, y0b, col, a); push(xb, y1b, col, a);
        }
        for (let m = 0; m < M; m++) cum[m] += sh[m * k + c];
      }
      const bytes = o * 4;
      if (!this.vbuf || this.vbuf.size < bytes) { this.vbuf?.destroy(); this.vbuf = this.device.createBuffer({ size: Math.max(64, bytes), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
      if (bytes) this.device.queue.writeBuffer(this.vbuf, 0, v, 0, o);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      if (bytes) { pass.setPipeline(this.pipe); pass.setVertexBuffer(0, this.vbuf); pass.draw(o / 6); }
      pass.end();
      this.device.queue.submit([enc.finish()]);
      return;
    }
    const g = this.canvas.getContext("2d"); if (!g) return;
    const W = this.canvas.width, H = this.canvas.height, cum = new Float32Array(M);
    g.clearRect(0, 0, W, H);
    for (let c = 0; c < k; c++) {
      const dim = this.picked >= 0 && this.picked !== c;
      g.fillStyle = css(this.colorOf(c), dim ? 0.15 : 0.85);
      g.beginPath();
      for (let m = 0; m < M; m++) g.lineTo(xs(m) * W, H - (cum[m] + sh[m * k + c]) * H);
      for (let m = M - 1; m >= 0; m--) g.lineTo(xs(m) * W, H - cum[m] * H);
      g.closePath(); g.fill();
      for (let m = 0; m < M; m++) cum[m] += sh[m * k + c];
    }
  }

  _pointer() {
    const plot = this.root.querySelector(".tp-plot");
    const hit = (e) => {
      if (!this.shown || !this.M) return null;
      const r = plot.getBoundingClientRect(), M = this.M, k = this.k;
      const m = Math.max(0, Math.min(M - 1, Math.floor((e.clientX - r.left) / r.width * M))), y = 1 - (e.clientY - r.top) / r.height;
      let cum = 0;
      for (let c = 0; c < k; c++) { cum += this.shown[m * k + c]; if (y <= cum) return { m, c }; }
      return { m, c: -1 };
    };
    plot.addEventListener("pointermove", (e) => {
      const h = hit(e);
      if (!h || h.c < 0) { this.tip.hidden = true; return; }
      this.tip.hidden = false;
      this.tip.textContent = `${this.label(h.c)} · ${(this.target[h.m * this.k + h.c] * 100).toFixed(0)}% around ${this.monthName?.(h.m) ?? ""}`;
      const r = plot.getBoundingClientRect();
      this.tip.style.left = `${Math.min(r.width - 260, Math.max(0, e.clientX - r.left - 60))}px`;
    });
    plot.addEventListener("pointerleave", () => { this.tip.hidden = true; });
    plot.addEventListener("click", (e) => { const h = hit(e); if (h && h.c >= 0) this.onPick?.(h.c); });
    this.root.querySelector(".tp-list").addEventListener("click", (e) => {
      const li = e.target.closest("[data-topic]"); if (li) this.onPick?.(+li.dataset.topic);
    });
  }

  setPicked(c) { this.picked = c; this._kick(); }
}

// For tests: the two k-means implementations and the seeding, to compare GPU and CPU on the same input.
export const _kmeans = { gpuKmeans, cpuKmeans, seeds, mulberry32, D };
