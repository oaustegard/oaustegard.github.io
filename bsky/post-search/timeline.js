// Timeline: a month-by-month histogram of the current results, stacked by source, with a date range that
// filters them. Drag across the bars (or move either slider) to pick a range; "clear dates" or a double-click clears it.
// Bars are drawn with WebGPU when the browser has it (one instanced quad per bar segment, heights easing
// between result sets), else with Canvas 2D. Same picture either way.
//
//   const tl = new Timeline(container, { months: ["2009-04", ...], colors: ["#1da1f2", ...], onRange });
//   tl.setCounts(counts);          // Float32Array[months * sources], the current results per month and source
//   tl.setRange(lo, hi);           // month indexes, inclusive
//   tl.range                       // [lo, hi]

const SHADER = /* wgsl */ `
struct Bar { rect: vec4f, color: vec4f };
@group(0) @binding(0) var<storage, read> bars: array<Bar>;
struct Out { @builtin(position) pos: vec4f, @location(0) color: vec4f };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let b = bars[i];
  let c = vec2f(f32(v & 1u), f32((v >> 1u) & 1u));
  let xy = b.rect.xy + c * b.rect.zw;              // rect in 0..1, y up
  var o: Out;
  o.pos = vec4f(xy.x * 2.0 - 1.0, xy.y * 2.0 - 1.0, 0.0, 1.0);
  o.color = b.color;
  return o;
}
@fragment fn fs(o: Out) -> @location(0) vec4f { return vec4f(o.color.rgb * o.color.a, o.color.a); }`;

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

export class Timeline {
  constructor(root, { months, colors, onRange, onBackend }) {
    this.months = months; this.colors = colors.map(hex); this.onRange = onRange; this.onBackend = onBackend;
    this.S = colors.length; this.M = months.length;
    this.target = new Float32Array(this.M * this.S); this.shown = new Float32Array(this.M * this.S);
    this.range = [0, this.M - 1];
    root.innerHTML = `<div class="tl-plot"><canvas></canvas><div class="tl-sel"></div><div class="tl-tip" hidden></div></div>
      <div class="tl-sliders"><input type="range" class="tl-lo" min="0" max="${this.M - 1}" value="0" aria-label="from">
      <input type="range" class="tl-hi" min="0" max="${this.M - 1}" value="${this.M - 1}" aria-label="to"></div>
      <div class="tl-labels"><span class="tl-from"></span><span class="tl-mid"></span><button type="button" class="tl-play" hidden>▶ play</button><button type="button" class="tl-clear" hidden>clear dates</button><span class="tl-to"></span></div>`;
    this.root = root;
    this.canvas = root.querySelector("canvas");
    this.lo = root.querySelector(".tl-lo"); this.hi = root.querySelector(".tl-hi");
    this.tip = root.querySelector(".tl-tip"); this.sel = root.querySelector(".tl-sel");
    const fromSliders = () => {
      let a = +this.lo.value, b = +this.hi.value;
      if (a > b) [a, b] = [b, a];
      this.setRange(a, b, true);
    };
    this.lo.addEventListener("input", fromSliders); this.hi.addEventListener("input", fromSliders);
    root.querySelector(".tl-clear").addEventListener("click", () => { this.stop(); this.setRange(0, this.M - 1, true); });
    this._pointer();
    new ResizeObserver(() => this._size()).observe(this.canvas);
    this.ready = this._initGpu().catch((e) => { console.warn("timeline: WebGPU unavailable, using Canvas 2D", e); return null; }).then((ok) => { this.backend = ok ? "webgpu" : "canvas2d"; this.onBackend?.(this.backend); this._size(); this._kick(); return this.backend; });
  }

  setCounts(counts) { this.target.set(counts); this._kick(); }

  setRange(lo, hi, user = false) {
    lo = Math.max(0, Math.min(this.M - 1, lo)); hi = Math.max(lo, Math.min(this.M - 1, hi));
    this.range = [lo, hi];
    this.lo.value = lo; this.hi.value = hi;
    const full = lo === 0 && hi === this.M - 1;
    this.root.querySelector(".tl-from").textContent = this.months[lo];
    this.root.querySelector(".tl-to").textContent = this.months[hi];
    this.root.querySelector(".tl-mid").textContent = full ? "drag across the bars to pick dates" : "drag the window to slide it";
    this.root.querySelector(".tl-clear").hidden = full;
    this.root.querySelector(".tl-play").hidden = full;
    this.root.classList.toggle("narrowed", !full);
    this._kick();
    if (user) this.onRange?.(lo, hi);
  }

  async _initGpu() {
    if (!navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    this.device = await adapter.requestDevice();
    this.ctx = this.canvas.getContext("webgpu");
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: "premultiplied" });
    const mod = this.device.createShaderModule({ code: SHADER });
    this.pipe = this.device.createRenderPipeline({
      layout: "auto",
      vertex: { module: mod, entryPoint: "vs" },
      fragment: { module: mod, entryPoint: "fs", targets: [{ format: this.format,
        blend: { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } } }] },
      primitive: { topology: "triangle-strip" },
    });
    this.cap = this.M * this.S + 2;
    this.buf = this.device.createBuffer({ size: this.cap * 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.bg = this.device.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.buf } }] });
    this.device.lost.then(() => { this.device = null; this.backend = "canvas2d"; this.ctx = null; this.onBackend?.("canvas2d"); this._fallback(); });
    return true;
  }

  _fallback() {   // a lost device leaves the canvas bound to WebGPU, so swap in a fresh one for Canvas 2D
    const c = document.createElement("canvas");
    this.canvas.replaceWith(c); this.canvas = c; this._size(); this._kick();
  }

  _size() {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr)); this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this._kick();
  }

  _kick() { if (!this.raf) this.raf = requestAnimationFrame(() => this._frame()); }

  _frame() {
    this.raf = 0;
    let moving = false;
    for (let i = 0; i < this.shown.length; i++) {   // ease toward the new counts
      const d = this.target[i] - this.shown[i];
      if (Math.abs(d) > 0.01) { this.shown[i] += d * 0.25; moving = true; } else this.shown[i] = this.target[i];
    }
    this._draw();
    if (moving) this._kick();
  }

  _rects() {
    // Bars as [x, y, w, h] in 0..1 (y up) with RGBA; the max stacked height fills the plot.
    const { M, S } = this, out = [];
    let max = 1;
    for (let m = 0; m < M; m++) { let t = 0; for (let s = 0; s < S; s++) t += this.shown[m * S + s]; max = Math.max(max, t); }
    const bw = 1 / M, gap = M > 120 ? 0 : bw * 0.15, [lo, hi] = this.range;
    for (let m = 0; m < M; m++) {
      let y = 0;
      const on = m >= lo && m <= hi;
      for (let s = 0; s < S; s++) {
        const h = this.shown[m * S + s] / max * 0.96;
        if (h > 0.0005) { const [r, g, b] = this.colors[s]; out.push([m * bw + gap / 2, y, bw - gap, Math.max(h, 0.012), r, g, b, on ? 0.95 : 0.22]); }
        y += h;
      }
    }
    return out;
  }

  _draw() {
    if (!this.backend) return;   // not before the backend is chosen: a 2D context would claim the canvas
    const rects = this._rects(), [lo, hi] = this.range;
    this.sel.style.left = `${lo / this.M * 100}%`; this.sel.style.width = `${(hi - lo + 1) / this.M * 100}%`;
    if (this.backend === "webgpu" && this.device) {
      const data = new Float32Array(this.cap * 8), n = Math.min(rects.length, this.cap);
      for (let i = 0; i < n; i++) data.set(rects[i], i * 8);
      this.device.queue.writeBuffer(this.buf, 0, data, 0, n * 8);
      const enc = this.device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      pass.setPipeline(this.pipe); pass.setBindGroup(0, this.bg);
      if (n) pass.draw(4, n);
      pass.end();
      this.device.queue.submit([enc.finish()]);
      return;
    }
    const c = this.canvas.getContext("2d");
    if (!c) return;
    const W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    for (const [x, y, w, h, r, g, b, a] of rects) {
      c.fillStyle = `rgba(${r * 255 | 0},${g * 255 | 0},${b * 255 | 0},${a})`;
      c.fillRect(x * W, H - (y + h) * H, Math.max(1, w * W), h * H);
    }
  }

  _pointer() {
    // Drag across the bars to select a range. Inside a selected range, drag to slide it; results follow live
    // (at most one update per frame). Arrow keys slide it a month (Shift: a year); "play" sweeps it to the end.
    const plot = this.root.querySelector(".tl-plot");
    plot.tabIndex = 0;
    const at = (e) => { const r = plot.getBoundingClientRect(); return Math.max(0, Math.min(this.M - 1, Math.floor((e.clientX - r.left) / r.width * this.M))); };
    const narrowed = () => this.range[0] > 0 || this.range[1] < this.M - 1;
    const inside = (m) => narrowed() && m >= this.range[0] && m <= this.range[1];
    let drag = null, frame = 0;
    const live = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; this.onRange?.(...this.range); }); };
    this.slide = (lo) => {   // keep the width, move the start
      const w = this.range[1] - this.range[0];
      lo = Math.max(0, Math.min(this.M - 1 - w, lo));
      if (lo !== this.range[0]) { this.setRange(lo, lo + w, false); live(); }
      return lo;
    };
    plot.addEventListener("pointerdown", (e) => {
      const m = at(e);
      this.stop();
      drag = inside(m) ? { mode: "move", from: m, lo: this.range[0] } : { mode: "select", from: m };
      plot.setPointerCapture(e.pointerId);
      plot.classList.toggle("moving", drag.mode === "move");
    });
    plot.addEventListener("pointermove", (e) => {
      const m = at(e);
      if (drag?.mode === "move") this.slide(drag.lo + m - drag.from);
      else if (drag?.mode === "select" && m !== drag.from) { this.setRange(Math.min(drag.from, m), Math.max(drag.from, m), false); live(); }
      plot.style.cursor = drag?.mode === "move" ? "grabbing" : inside(m) ? "grab" : "crosshair";
      let n = 0; for (let s = 0; s < this.S; s++) n += this.target[m * this.S + s];
      this.tip.hidden = false;
      this.tip.textContent = `${this.months[m]} · ${n | 0} post${n === 1 ? "" : "s"}`;
      const r = plot.getBoundingClientRect();
      this.tip.style.left = `${Math.min(r.width - 120, Math.max(0, e.clientX - r.left - 40))}px`;
    });
    plot.addEventListener("pointerleave", () => { this.tip.hidden = true; });
    const end = () => {
      if (!drag) return;
      drag = null;
      plot.classList.remove("moving");
      this.onRange?.(...this.range);
    };
    plot.addEventListener("pointerup", end);
    plot.addEventListener("pointercancel", end);
    plot.addEventListener("dblclick", () => { this.stop(); this.setRange(0, this.M - 1, true); });
    plot.addEventListener("keydown", (e) => {
      if (!narrowed() || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      this.stop();
      this.slide(this.range[0] + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 12 : 1));
    });
    const play = this.root.querySelector(".tl-play");
    this.stop = () => { clearInterval(this.timer); this.timer = 0; play.textContent = "▶ play"; };
    play.addEventListener("click", () => {
      if (this.timer) return this.stop();
      if (this.range[1] >= this.M - 1) this.slide(0);   // at the end: start over
      play.textContent = "❚❚ pause";
      this.timer = setInterval(() => { const lo = this.range[0]; if (this.slide(lo + 1) === lo) this.stop(); }, 140);
    });
  }
}
