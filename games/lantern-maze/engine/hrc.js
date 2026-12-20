// Vendored from oaustegard/experiments reciprocal-hrc-wgsl/web/hrc.js at 21677b0; edit it there, not here.
// hrc.js: Reciprocal Holographic Radiance Cascades in WGSL compute, a port of the PyTorch reference in
// ../run/reference.py (Orion Reed's posted code). One frame, for each of the two orientations (rays marching
// down the rows, then across the columns):
//
//   up    L = 1, 2, ..., N/2   build every ray of length L and rise D in [-L, L] from two children of length L/2
//                              (length-1 rays from the scene's half-pixels), keeping F (light leaving the far end),
//                              B (light leaving the near end) and T (transmittance), RGB each
//   down  C = N/2, ..., 1      the adjoint of the energy E = sum over joins of cone(L, D) p.F q.B: each child ray
//                              gathers g = dE/dF and h = dE/dB from the parents it feeds. E is quadratic in the
//                              emission, so this pass, the transpose of `up`, is its exact gradient
//   pixels                     the leaves' adjoints summed per pixel: fluence G = dE/de / 2, the same number the
//                              reference gets from torch.func.grad
//
// No float atomics are needed: every pass is a gather. Memory is the stored rays of every level, about
// 2 N (N + 1) log2(N) rays of 9 floats.

const WG = 64;

const HEADER = /* wgsl */ `
struct Params { N: i32, R: i32, L: i32, K: i32, o: i32, mode: i32, top: i32, count: u32 }
@group(0) @binding(0) var<uniform> prm: Params;
@group(0) @binding(1) var<storage, read> emis: array<vec4f>;
@group(0) @binding(2) var<storage, read> trans: array<vec4f>;

struct Ray { F: vec3f, B: vec3f, T: vec3f }
struct Adj { g: vec3f, h: vec3f }

fn tid(id: vec3u, groups: vec3u) -> u32 { return id.x + id.y * groups.x * ${WG}u; }
fn wrap(y: i32) -> i32 { return ((y % prm.R) + prm.R) % prm.R; }
fn sceneIdx(i: i32, j: i32) -> i32 { return select(j * prm.N + i, i * prm.N + j, prm.o == 0); }

// half-pixel j of column i; j == N is the dark opaque row the cross direction wraps through
fn halfCell(i: i32, j: i32) -> Ray {
  if (j >= prm.N) { return Ray(vec3f(0.0), vec3f(0.0), vec3f(0.0)); }
  let k = sceneIdx(i, j);
  let e = emis[k].xyz;
  return Ray(e, e, trans[k].xyz);
}
// the length-1/2 "rays" of the reference: rays[r][blk][y], blk = 2i + (0 | 1)
fn leaf(r: i32, blk: i32, y: i32) -> Ray {
  let i = blk >> 1u;
  if ((blk & 1) == 0) { return halfCell(i, y); }
  return halfCell(i, wrap(y + r));
}
fn over(p: Ray, q: Ray) -> Ray { return Ray(q.F + q.T * p.F, p.B + p.T * q.B, p.T * q.T); }
fn cone(L: i32, D: i32) -> f32 {
  let l = f32(L); let d = f32(D);
  return atan(min(1.0, (d + 0.5) / l)) - atan(max(-1.0, (d - 0.5) / l));
}
// weight of bend beta for a parent of rise D whose children have rises in [-K, K] (reference.py: bends)
fn wt(D: i32, beta: i32, K: i32) -> f32 {
  if ((D & 1) != 0) { return select(0.0, 0.5, beta == -1 || beta == 1); }
  if (prm.mode == 1 && abs(D) >= 2 && abs(D) + 2 <= 2 * K) {   // not at D = 0
    if (beta == 0) { return 0.75; }
    return select(0.0, 0.125, beta == -2 || beta == 2);
  }
  return select(0.0, 1.0, beta == 0);
}
`;

// readers for a named buffer (storage pointers as function parameters need an optional WGSL extension)
const rayFn = (fn, buf) => /* wgsl */ `
fn ${fn}(C: i32, D: i32, b: i32, y: i32) -> Ray {
  let k = u32((((b * (2 * C + 1)) + D + C) * prm.R + y) * 9);
  return Ray(vec3f(${buf}[k], ${buf}[k + 1u], ${buf}[k + 2u]), vec3f(${buf}[k + 3u], ${buf}[k + 4u], ${buf}[k + 5u]),
             vec3f(${buf}[k + 6u], ${buf}[k + 7u], ${buf}[k + 8u]));
}`;
const adjFn = (fn, buf) => /* wgsl */ `
fn ${fn}(C: i32, D: i32, b: i32, y: i32) -> Adj {
  let k = u32((((b * (2 * C + 1)) + D + C) * prm.R + y) * 6);
  return Adj(vec3f(${buf}[k], ${buf}[k + 1u], ${buf}[k + 2u]), vec3f(${buf}[k + 3u], ${buf}[k + 4u], ${buf}[k + 5u]));
}`;

const UP = HEADER + rayFn("childAt", "child") + /* wgsl */ `
@group(0) @binding(3) var<storage, read> child: array<f32>;
@group(0) @binding(4) var<storage, read_write> outRays: array<f32>;

fn childRay(a: i32, blk: i32, y: i32) -> Ray {
  if (prm.L == 1) { return leaf(a, blk, y); }
  return childAt(prm.L / 2, a, blk, y);
}

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let t = tid(id, groups);
  if (t >= prm.count) { return; }
  let L = prm.L; let R = prm.R;
  let y = i32(t) % R; let rest = i32(t) / R;
  let D = rest % (2 * L + 1) - L; let b = rest / (2 * L + 1);
  var acc = Ray(vec3f(0.0), vec3f(0.0), vec3f(0.0));
  for (var beta = -2; beta <= 2; beta++) {
    let w = wt(D, beta, prm.K);
    if (w == 0.0) { continue; }
    let a = (D - beta) / 2;
    let r = over(childRay(a, 2 * b, y), childRay(D - a, 2 * b + 1, wrap(y + a)));
    acc = Ray(acc.F + w * r.F, acc.B + w * r.B, acc.T + w * r.T);
  }
  let k = t * 9u;
  outRays[k] = acc.F.x; outRays[k + 1u] = acc.F.y; outRays[k + 2u] = acc.F.z;
  outRays[k + 3u] = acc.B.x; outRays[k + 4u] = acc.B.y; outRays[k + 5u] = acc.B.z;
  outRays[k + 6u] = acc.T.x; outRays[k + 7u] = acc.T.y; outRays[k + 8u] = acc.T.z;
}
`;

// adjoint of a child ray at level C = K, from its parents at level L = 2C
const DOWN = HEADER + rayFn("sibAt", "sib") + adjFn("parAt", "parentAdj") + /* wgsl */ `
@group(0) @binding(3) var<storage, read> sib: array<f32>;
@group(0) @binding(4) var<storage, read> parentAdj: array<f32>;
@group(0) @binding(5) var<storage, read_write> outAdj: array<f32>;

fn par(D: i32, b: i32, y: i32) -> Adj {
  if (prm.top == 1) { return Adj(vec3f(0.0), vec3f(0.0)); }
  return parAt(prm.L, D, b, y);
}

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let t = tid(id, groups);
  if (t >= prm.count) { return; }
  let L = prm.L; let C = prm.K; let R = prm.R;
  let y = i32(t) % R; let rest = i32(t) / R;
  let a = rest % (2 * C + 1) - C; let bc = rest / (2 * C + 1);
  let b = bc >> 1u;
  var g = vec3f(0.0); var h = vec3f(0.0);
  if ((bc & 1) == 0) {
    for (var D = 2 * a - 2; D <= 2 * a + 2; D++) {
      if (abs(D) > L) { continue; }
      let w = wt(D, D - 2 * a, C);
      if (w == 0.0) { continue; }
      let q = sibAt(C, D - a, bc + 1, wrap(y + a));
      let m = par(D, b, y);
      g += w * (cone(L, D) * q.B + q.T * m.g);
      h += w * m.h;
    }
  } else {
    for (var D = 2 * a - 2; D <= 2 * a + 2; D++) {
      if (abs(D) > L) { continue; }
      let w = wt(D, 2 * a - D, C);
      if (w == 0.0) { continue; }
      let aa = D - a; let ys = wrap(y - aa);
      let p = sibAt(C, aa, bc - 1, ys);
      let m = par(D, b, ys);
      g += w * m.g;
      h += w * (cone(L, D) * p.F + p.T * m.h);
    }
  }
  let k = t * 6u;
  outAdj[k] = g.x; outAdj[k + 1u] = g.y; outAdj[k + 2u] = g.z;
  outAdj[k + 3u] = h.x; outAdj[k + 4u] = h.y; outAdj[k + 5u] = h.z;
}
`;

// leaves: the same gather with the children computed from the scene, summed per pixel (F = B = e, so dE/de = g + h)
const PIXELS = HEADER + adjFn("adj1At", "adj1") + /* wgsl */ `
@group(0) @binding(3) var<storage, read> adj1: array<f32>;
@group(0) @binding(4) var<storage, read_write> grad: array<vec4f>;

fn par(D: i32, b: i32, y: i32) -> Adj {
  if (prm.top == 1) { return Adj(vec3f(0.0), vec3f(0.0)); }
  return adj1At(1, D, b, y);
}
fn leafP(a: i32, b: i32, y: i32) -> vec3f {
  var s = vec3f(0.0);
  for (var D = 2 * a - 2; D <= 2 * a + 2; D++) {
    if (abs(D) > 1) { continue; }
    let w = wt(D, D - 2 * a, 1);
    if (w == 0.0) { continue; }
    let q = leaf(D - a, 2 * b + 1, wrap(y + a));
    let m = par(D, b, y);
    s += w * (cone(1, D) * q.B + q.T * m.g + m.h);
  }
  return s;
}
fn leafQ(a: i32, b: i32, y: i32) -> vec3f {
  var s = vec3f(0.0);
  for (var D = 2 * a - 2; D <= 2 * a + 2; D++) {
    if (abs(D) > 1) { continue; }
    let w = wt(D, 2 * a - D, 1);
    if (w == 0.0) { continue; }
    let aa = D - a; let ys = wrap(y - aa);
    let p = leaf(aa, 2 * b, ys);
    let m = par(D, b, ys);
    s += w * (m.g + cone(1, D) * p.F + p.T * m.h);
  }
  return s;
}

@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let t = tid(id, groups);
  if (t >= prm.count) { return; }
  let i = i32(t) / prm.N; let j = i32(t) % prm.N;
  var s = vec3f(0.0);
  for (var r = -1; r <= 1; r++) {
    s += leafP(r, i, j) + leafQ(r, i, wrap(j - r));
  }
  let k = sceneIdx(i, j);
  var prev = vec3f(0.0);
  if (prm.o == 1) { prev = grad[k].xyz; }
  grad[k] = vec4f(prev + 0.5 * s, 0.0);
}
`;

function grid(count) {
  const groups = Math.ceil(count / WG);
  if (groups <= 65535) return [groups, 1];
  const x = 65535, y = Math.ceil(groups / x);
  return [x, y];
}

export class HRC {
  // N: grid size, a power of two. mode: 0 = the posted reference (two bent paths at odd slopes), 1 = tent.
  // gradBuffer: an existing STORAGE buffer of N*N vec4f to write the fluence into (another renderer's), else one is made
  constructor(device, N, { mode = 1, gradBuffer = null } = {}) {
    if (N & (N - 1)) throw new Error("N must be a power of two");
    this.device = device; this.N = N; this.R = N + 1; this.mode = mode;
    const S = GPUBufferUsage.STORAGE, CD = GPUBufferUsage.COPY_DST, CS = GPUBufferUsage.COPY_SRC;
    const buf = (bytes, usage = S) => device.createBuffer({ size: Math.max(16, bytes), usage });
    this.emis = buf(N * N * 16, S | CD | CS);
    this.trans = buf(N * N * 16, S | CD | CS);
    this.ownGrad = !gradBuffer;
    this.grad = gradBuffer || buf(N * N * 16, S | CS | CD);
    this.levels = [];                 // C = 1, 2, ..., N/2 : stored rays
    for (let C = 1; C <= N / 2; C *= 2) {
      const rays = (2 * C + 1) * (N / C) * this.R;
      this.levels.push({ C, rays, buf: buf(rays * 9 * 4) });
    }
    const maxRays = Math.max(...this.levels.map((l) => l.rays), 1);
    this.adj = [buf(maxRays * 6 * 4), buf(maxRays * 6 * 4)];
    this.dummy = buf(16);
    this.bytes = this.levels.reduce((s, l) => s + l.rays * 36, 0) + 2 * maxRays * 24 + 3 * N * N * 16;
    // explicit layouts: "auto" drops bindings a shader never reads (DOWN reads no scene), and one bind() serves all
    const mk = (code, nRead) => {
      const entries = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "uniform" } }];
      for (let b = 1; b <= nRead; b++) entries.push({ binding: b, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage" } });
      entries.push({ binding: nRead + 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ entries })] });
      return device.createComputePipeline({ layout, compute: { module: device.createShaderModule({ code }), entryPoint: "main" } });
    };
    this.pUp = mk(UP, 3); this.pDown = mk(DOWN, 4); this.pPix = mk(PIXELS, 3);
    this._record();
  }

  _params(o) {
    const u = this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(u, 0, new Int32Array(o));
    return u;
  }

  // every dispatch's uniform and bind group, made once
  _record() {
    const { device, N, R, mode } = this;
    const steps = [];
    const bind = (pipe, uni, extra) => device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: this.emis } },
        { binding: 2, resource: { buffer: this.trans } },
        ...extra.map((b, i) => ({ binding: 3 + i, resource: { buffer: b } }))],
    });
    for (let o = 0; o < 2; o++) {
      // up: level C from level C/2 (leaves when C = 1)
      this.levels.forEach((lv, li) => {
        const C = lv.C, K = C === 1 ? 1 : C / 2;
        const count = lv.rays;
        const uni = this._params([N, R, C, K, o, mode, 0, count]);
        const child = li === 0 ? this.dummy : this.levels[li - 1].buf;
        steps.push({ pipe: this.pUp, bg: bind(this.pUp, uni, [child, lv.buf]), count });
      });
      // down: level C from parents at 2C; the top parents (2C = N) have no adjoint of their own
      let src = 0;
      for (let li = this.levels.length - 1; li >= 0; li--) {
        const lv = this.levels[li], C = lv.C, top = 2 * C === N ? 1 : 0;
        const uni = this._params([N, R, 2 * C, C, o, mode, top, lv.rays]);
        const dst = 1 - src;
        steps.push({ pipe: this.pDown, bg: bind(this.pDown, uni, [lv.buf, this.adj[src], this.adj[dst]]), count: lv.rays });
        src = dst;
      }
      const top = N === 1 ? 1 : 0;
      const uni = this._params([N, R, 1, 1, o, mode, top, N * N]);
      steps.push({ pipe: this.pPix, bg: bind(this.pPix, uni, [this.levels.length ? this.adj[src] : this.dummy, this.grad]), count: N * N });
    }
    this.steps = steps;
  }

  // emission and transmittance as Float32Array [N*N*4] (rgb + unused), row-major [y][x]
  setScene(e4, t4) {
    this.device.queue.writeBuffer(this.emis, 0, e4);
    this.device.queue.writeBuffer(this.trans, 0, t4);
  }

  encode(enc) {
    const pass = enc.beginComputePass();
    for (const s of this.steps) {
      pass.setPipeline(s.pipe);
      pass.setBindGroup(0, s.bg);
      const [x, y] = grid(s.count);
      pass.dispatchWorkgroups(x, y);
    }
    pass.end();
  }

  run() {
    const enc = this.device.createCommandEncoder();
    this.encode(enc);
    this.device.queue.submit([enc.finish()]);
  }

  async readGrad() {
    const n = this.N * this.N * 16;
    const rb = this.device.createBuffer({ size: n, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.grad, 0, rb, 0, n);
    this.device.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(rb.getMappedRange().slice(0));
    rb.unmap(); rb.destroy();
    return out;
  }

  destroy() {
    for (const b of [this.emis, this.trans, ...(this.ownGrad ? [this.grad] : []), this.dummy, ...this.adj, ...this.levels.map((l) => l.buf)]) b.destroy();
  }
}
