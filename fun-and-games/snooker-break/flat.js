// The table from above on a 2D canvas, for browsers without WebGPU. Same interface as scene.js.
import { N, L, W, R, BAULK, D_RADIUS, SPOTS, JAWS, NOSE_C, NOSE_M, RHO_C, RHO_M } from "./engine.js";
import { BIN_X, BIN_Y } from "./gpu-engine.js";
const HUE = ["#f4ecd8", ...Array(15).fill("#c4161c"), "#e9b812", "#0f6b45", "#6d3a1c", "#1d55b8", "#e88fa2", "#17171a"], O = 0.16;
export class Flat {
  constructor(canvas) { this.canvas = canvas; this.c = canvas.getContext("2d"); this.pathTime = 1e9; this.cue = null; this.paths = new Float32Array(0); this.nRes = 0; }
  resize() { const k = Math.min(2, devicePixelRatio || 1), w = Math.round(this.canvas.clientWidth * k), h = Math.round(this.canvas.clientHeight * k); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }
  setPaths(a) { this.paths = a; } setGlow() {} setResults(d, n) { this.res = d; this.nRes = d ? n : 0; } setBins(b, k) { this.bins = b; this.binK = k; }
  // table to pixels: baulk at the left on a wide screen, at the bottom on a tall one
  get map() { const w = this.canvas.width, h = this.canvas.height - 66 * this.canvas.width / this.canvas.clientWidth, wide = w > h,   // the camera buttons take the bottom strip
    s = wide ? Math.min(w / (L + 2 * O), h / (W + 2 * O)) : Math.min(h / (L + 2 * O), w / (W + 2 * O)); return { s, wide, f: wide ? (x, y) => [w / 2 + (x - L / 2) * s, h / 2 - (y - W / 2) * s] : (x, y) => [w / 2 - (y - W / 2) * s, h / 2 - (x - L / 2) * s], g: wide ? (px, py) => [(px - w / 2) / s + L / 2, W / 2 - (py - h / 2) / s] : (px, py) => [L / 2 - (py - h / 2) / s, W / 2 - (px - w / 2) / s] }; }
  place(p) { const k = this.canvas.width / this.canvas.clientWidth, [x, y] = this.map.f(p[0], p[1]); return [x / k, y / k]; }
  pick(x, y) { const k = this.canvas.width / this.canvas.clientWidth; return this.map.g(x * k, y * k); }
  draw(cam, balls) {
    const c = this.c, { s, f } = this.map, line = (pts) => { c.beginPath(); pts.forEach((p, i) => c[i ? "lineTo" : "moveTo"](...f(...p))); }, disc = (x, y, r) => { c.beginPath(); c.arc(...f(x, y), r * s, 0, 7); };
    c.fillStyle = "#080a10"; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const box = (o) => { const a = f(-o, -o), b = f(L + o, W + o); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])]; };
    c.fillStyle = "#4a2413"; c.beginPath(); c.roundRect(...box(0.15), 0.05 * s); c.fill(); c.fillStyle = "#14713f"; c.fillRect(...box(0.05)); c.fillStyle = "#1a8a4e"; c.fillRect(...box(0));
    if (this.bins) for (let j = 0; j < BIN_Y; j++) for (let i = 0; i < BIN_X; i++) { const v = this.bins[i + BIN_X * j]; if (v) { c.fillStyle = `rgba(225,40,70,${1 - Math.exp(-v * this.binK)})`; const [x, y] = f((i + 0.5) / BIN_X * L, (j + 0.5) / BIN_Y * W), q = L / BIN_X * s + 0.6; c.fillRect(x - q / 2, y - q / 2, q, q); } }
    c.strokeStyle = "#d9dfcf"; c.lineWidth = Math.max(1, 0.003 * s); line([[BAULK, 0], [BAULK, W]]); c.stroke(); line(Array.from({ length: 41 }, (_, k) => { const a = Math.PI / 2 + k / 40 * Math.PI; return [BAULK + D_RADIUS * Math.cos(a), W / 2 + D_RADIUS * Math.sin(a)]; })); c.stroke();
    c.fillStyle = "#0c3f25"; for (const p of Object.values(SPOTS)) { disc(p[0], p[1], 0.004); c.fill(); }
    // cushions: noses and round jaws
    c.save(); c.beginPath(); c.rect(...box(0.1)); c.clip(); c.fillStyle = "#14713f"; for (const J of JAWS) { disc(J[0], J[1], J[2]); c.fill(); } c.restore(); const bar = (x0, y0, x1, y1) => { const a = f(x0, y0), b = f(x1, y1); c.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); };
    c.fillStyle = "#4a2413"; bar(-0.15, -0.15, L + 0.15, -0.05); bar(-0.15, W + 0.05, L + 0.15, W + 0.15); bar(-0.15, -0.15, -0.05, W + 0.15); bar(L + 0.05, -0.15, L + 0.15, W + 0.15);
    c.fillStyle = "#050506"; for (const x of [-0.03, L / 2, L + 0.03]) for (const y of [0, 1]) { const mid = x === L / 2; disc(x, y ? W + (mid ? 0.05 : 0.03) : mid ? -0.05 : -0.03, mid ? 0.054 : 0.062); c.fill(); }
    if (this.nRes) for (let i = 0; i < this.nRes; i++) { const o = i * 8, p = this.res[o + 2]; if (!this.res[o + 3] || this.res[o] < 0 || this.res[o + 1] < 0) continue; c.fillStyle = p > 0.5 ? "rgba(250,80,40,.8)" : p > 0.12 ? "rgba(255,170,50,.8)" : "rgba(250,243,215,.7)"; disc(this.res[o], this.res[o + 1], 0.007); c.fill(); }
    c.lineCap = "round"; const P = this.paths; for (let i = 0; i < P.length; i += 12) { if (P[i + 7] > this.pathTime) continue; c.strokeStyle = `rgba(${P[i + 8] * 255 | 0},${P[i + 9] * 255 | 0},${P[i + 10] * 255 | 0},${P[i + 11]})`; c.lineWidth = Math.max(1, 2 * P[i + 3] * s); line([[P[i], P[i + 1]], [P[i + 4], P[i + 5]]]); c.stroke(); }
    for (let i = N - 1; i >= 0; i--) { const o = i * 4; if (!balls[o + 3]) continue; const [x, y] = f(balls[o], balls[o + 1]), r = R * s; c.fillStyle = "rgba(0,0,0,.3)"; c.beginPath(); c.arc(x + r * 0.12, y + r * 0.2, r * 1.06, 0, 7); c.fill(); c.fillStyle = HUE[i]; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = "rgba(255,255,255,.65)"; c.beginPath(); c.arc(x - r * 0.3, y - r * 0.35, r * 0.2, 0, 7); c.fill(); }
  }
}
