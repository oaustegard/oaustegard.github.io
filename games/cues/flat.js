// The same table drawn with Canvas 2D, for browsers without WebGPU. It takes the same cameras and poses as
// scene.js, so the rest of the page does not know the difference; it only lacks the shadows and reflections.
import { viewProj, project, unproject, pocketHoles } from "./scene.js";
const css = ([r, g, b], k = 1) => { const f = (v) => { v = Math.max(0, v * k); return Math.round(255 * Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); }; return `rgb(${f(r)} ${f(g)} ${f(b)})`; };
const CUSH = 0.05, OUT = 0.155, TAU = 2 * Math.PI;

export class FlatScene {
  constructor(T, game) { this.T = T; this.game = game; this.holes = pocketHoles(T); this.balls = []; this.lines = []; this.cloth = [0.01, 0.15, 0.06]; }
  setBalls(list) { this.balls = list; this.n = list.length; }
  setCloth(rgb) { this.cloth = rgb; }
  setLines(arr) { this.lines = arr; }
  view(canvas) { return new FlatView(this, canvas); }
  destroy() {}
}

class FlatView {
  constructor(scene, canvas) { this.scene = scene; this.canvas = canvas; this.g = canvas.getContext("2d"); }
  resize(scale) { const w = Math.max(1, Math.round(this.canvas.clientWidth * scale)), h = Math.max(1, Math.round(this.canvas.clientHeight * scale)); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }
  place(p) { return project(this.vp, p, this.canvas.clientWidth, this.canvas.clientHeight); }
  pick(sx, sy, height) { return unproject(this.vp, this.cam, sx, sy, this.canvas.clientWidth, this.canvas.clientHeight, height); }
  destroy() {}
  draw(cam, pose, opt = {}) {
    const { scene: s, g, canvas } = this, { T, cloth, holes } = s, w = canvas.width, h = canvas.height, vp = viewProj(cam, w / h), { M } = vp, near = cam.near ?? 0.03; this.vp = vp; this.cam = cam;
    const clip = (p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]], sx = (q) => (q[0] / q[2] + 1) / 2 * w, sy = (q) => (1 - q[1] / q[2]) / 2 * h;
    const shape = (pts) => {                                              // a polygon cut at the near plane
      const c = pts.map(clip), out = []; c.forEach((a, k) => { const b = c[(k + 1) % c.length]; if (a[2] >= near) out.push(a); if ((a[2] >= near) !== (b[2] >= near)) { const u = (near - a[2]) / (b[2] - a[2]); out.push(a.map((v, i) => v + (b[i] - v) * u)); } });
      g.beginPath(); out.forEach((q, k) => (k ? g.lineTo(sx(q), sy(q)) : g.moveTo(sx(q), sy(q)))); g.closePath();
    };
    const fill = (pts, c) => { shape(pts); g.fillStyle = c; g.fill(); }, { L, W, R, railZ, noseZ } = T, ring = (x, y, r, z, n = 28) => Array.from({ length: n }, (_, k) => [x + r * Math.cos(TAU * k / n), y + r * Math.sin(TAU * k / n), z]);
    const line = (a, b, c, width) => { let p = clip(a), q = clip(b); if (p[2] < near && q[2] < near) return; if (p[2] < near) { const u = (near - p[2]) / (q[2] - p[2]); p = p.map((v, i) => v + (q[i] - v) * u); } if (q[2] < near) { const u = (near - q[2]) / (p[2] - q[2]); q = q.map((v, i) => v + (p[i] - v) * u); }
      g.lineWidth = Math.max(1, width * h / Math.tan(cam.fov / 2) / Math.max(near, (p[2] + q[2]) / 2)); g.strokeStyle = c; g.beginPath(); g.moveTo(sx(p), sy(p)); g.lineTo(sx(q), sy(q)); g.stroke(); };
    g.fillStyle = opt.clear ? css(cloth, 0.5) : "#0d1016"; g.fillRect(0, 0, w, h); g.lineCap = "round";
    const rect = (d, z) => [[-d, -d, z], [L + d, -d, z], [L + d, W + d, z], [-d, W + d, z]], wood = T.id === "snooker" ? "#5b3019" : "#3b2a20";
    fill(rect(OUT, railZ), wood); fill(rect(CUSH, 0), css(cloth));
    if (T.id === "snooker") { const c = "rgb(220 228 214 / 0.8)"; line([0.737, 0, 0], [0.737, W, 0], c, 0.0013); const a = ring(0.737, W / 2, 0.292, 0, 60).filter(p => p[0] <= 0.7371).sort((p, q) => p[1] - q[1]); for (let k = 1; k < a.length; k++) line(a[k - 1], a[k], c, 0.0013); }
    for (const [x, y, r] of holes) fill(ring(x, y, r, 0), "#07080a");
    // cushions: the strip from the nose back to the rail, cut short at the pockets
    const C = T.noseC, H = T.noseM, runs = T.pockets ? [[C, L / 2 - H], [L / 2 + H, L - C]] : [[0, L]], ends = T.pockets ? [[C, W - C]] : [[0, W]], top = css(cloth, 1.12), e = T.pockets ? -0.02 : CUSH;
    for (const [a, b] of runs) for (const [y, q] of [[0, -1], [W, 1]]) { fill([[a, y, 0], [b, y, 0], [b, y, noseZ], [a, y, noseZ]], css(cloth, 0.45)); fill([[a, y, noseZ], [b, y, noseZ], [b + e, y + q * CUSH, railZ], [a - e, y + q * CUSH, railZ]], top); }
    for (const [a, b] of ends) for (const [x, q] of [[0, -1], [L, 1]]) { fill([[x, a, 0], [x, b, 0], [x, b, noseZ], [x, a, noseZ]], css(cloth, 0.45)); fill([[x, a, noseZ], [x, b, noseZ], [x + q * CUSH, b + e, railZ], [x + q * CUSH, a - e, railZ]], top); }
    const most = opt.lines === true ? Infinity : opt.lines || 0; for (let k = 0; k + 11 < s.lines.length && k / 12 < most; k += 12) { const q = s.lines; line([q[k], q[k + 1], q[k + 2]], [q[k + 4], q[k + 5], q[k + 6]], `rgb(${[8, 9, 10].map(i => Math.round(255 * Math.min(1, q[k + i]))).join(" ")} / ${Math.min(1, q[k + 11])})`, q[k + 3]); }
    const list = []; for (let i = 0; i < pose.n; i++) if (pose.pos[i * 4 + 3] && !opt.hide?.includes(i)) { const p = Array.from(pose.pos.subarray(i * 4, i * 4 + 3)), c = clip(p); if (c[2] > near) list.push([c[2], i, p, c]); } list.sort((a, b) => b[0] - a[0]);
    for (const [d, i, p, c] of list) this.#ball(i, p, sx(c), sy(c), R / d / Math.tan(cam.fov / 2) * h / 2, pose.quat.subarray(i * 4, i * 4 + 4), cam, vp);
    if (opt.cue) { const { tip, dir } = opt.cue, at = (k) => tip.map((v, i) => v - dir[i] * k); line(at(0.02), at(1.4), "#c9a66a", 0.008); line(at(0), at(0.012), "#26506e", 0.0055); }
  }
  #ball(i, p, x, y, r, q, cam, vp) {
    const { g, scene } = this, b = scene.balls[i]; if (!b) return; g.beginPath(); g.ellipse(x + r * 0.14, y + r * 0.55, r * 1.05, r * 0.72, 0, 0, TAU); g.fillStyle = "rgb(0 0 0 / 0.28)"; g.fill();
    g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip(); g.fillStyle = b.stripe ? "#efe6cf" : b.css; g.fill();
    const e = [0, 1, 2].map(k => cam.eye[k] - p[k]), l = Math.hypot(...e), turn = (v) => { const [a, c, d, w] = q, t = [c * v[2] - d * v[1] + w * v[0], d * v[0] - a * v[2] + w * v[1], a * v[1] - c * v[0] + w * v[2]]; return [v[0] + 2 * (c * t[2] - d * t[1]), v[1] + 2 * (d * t[0] - a * t[2]), v[2] + 2 * (a * t[1] - c * t[0])]; };
    const see = (v) => { const u = turn(v); return [u[0] * vp.x[0] + u[1] * vp.x[1] + u[2] * vp.x[2], -(u[0] * vp.y[0] + u[1] * vp.y[1] + u[2] * vp.y[2]), (u[0] * e[0] + u[1] * e[1] + u[2] * e[2]) / l]; };
    const disc = (v, size, c) => { const a = see(v); if (a[2] < 0.05) return false; g.beginPath(); g.ellipse(x + a[0] * r, y + a[1] * r, size * r * a[2], size * r, Math.atan2(a[1], a[0]), 0, TAU); g.fillStyle = c; g.fill(); return a; };
    if (b.stripe) { const a = see([0, 0, 1]); g.beginPath(); g.fillStyle = b.css; const t = Math.atan2(a[1], a[0]), m = Math.hypot(a[0], a[1]); g.translate(x, y); g.rotate(t); const k = Math.max(0.2, Math.abs(m)); g.fillRect(-0.58 * r * k - r * 0.1, -r, 1.16 * r * k + r * 0.2, 2 * r); g.rotate(-t); g.translate(-x, -y); }
    if (b.num) for (const v of [[1, 0, 0], [-1, 0, 0]]) { const a = disc(v, 0.44, "#efe6cf"); if (a && r > 7) { g.fillStyle = "#111"; g.font = `700 ${r * 0.5 * Math.max(0.5, a[2])}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(b.num, x + a[0] * r, y + a[1] * r); } }
    if (b.dots) for (const v of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) disc(v, 0.2, "#b3131b");
    const shade = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r); shade.addColorStop(0, "rgb(255 255 255 / 0.42)"); shade.addColorStop(0.35, "rgb(255 255 255 / 0.04)"); shade.addColorStop(1, "rgb(0 0 0 / 0.42)"); g.fillStyle = shade; g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore();
  }
}
