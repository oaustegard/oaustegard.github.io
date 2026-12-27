// White's Ferry, the cable ferry over the Potomac. The laser survey of 2018 caught the boat at both banks with cars on it: the two berths, the headings, the size of the deck and the places of the three portals and the wheelhouse are measured there, the rest follows photographs.
// The boat has not run since December 2020. Here it does.
import { Builder, M } from "./build.js";
import { prop, carGeo, CARS } from "./props.js";
const LEVEL = 56.3, EAST = [-22739, 11960.3, -3.2], WEST = [-22985.5, 12011.4, -21.6];      // the river, and the middle and turn of the boat at the bank of Maryland and at that of Virginia
const CROSS = 210, WAIT = 75, ROUND = 2 * (CROSS + WAIT), BLUE = 0x2563ae, WHITE = 0xe9ebe8;
// Letters as strokes on a grid 2 wide and 4 high.
const FONT = { W: [[[0, 4], [.5, 0], [1, 2.6], [1.5, 0], [2, 4]]], H: [[[0, 0], [0, 4]], [[2, 0], [2, 4]], [[0, 2], [2, 2]]], I: [[[1, 0], [1, 4]]], T: [[[1, 0], [1, 4]], [[0, 4], [2, 4]]], E: [[[2, 0], [0, 0], [0, 4], [2, 4]], [[0, 2], [1.6, 2]]], "'": [[[1, 3], [1, 4]]], S: [[[0, .3], [.5, 0], [1.6, 0], [2, .5], [2, 1.5], [1.6, 2], [.4, 2], [0, 2.5], [0, 3.5], [.4, 4], [1.5, 4], [2, 3.7]]], F: [[[0, 0], [0, 4], [2, 4]], [[0, 2], [1.6, 2]]], R: [[[0, 0], [0, 4], [1.6, 4], [2, 3.5], [2, 2.5], [1.6, 2], [0, 2]], [[1, 2], [2, 0]]], Y: [[[0, 4], [1, 2], [2, 4]], [[1, 2], [1, 0]]] };
function sign(b, x, z, s) {      // on the side of a board that looks along s
  const text = "WHITE'S FERRY", k = .13; let u = -(text.length * 3 - 1) / 2 * k;
  for (const c of text) { for (const line of FONT[c] || []) for (let i = 1; i < line.length; i++) { const [p, q] = [line[i - 1], line[i]].map(([a, h]) => [x + s * .08, s * (u + a * k), z + h * k]); b.tube(p, q, .035, .035, 4); } u += 3 * k; }
}
function boat(b) {      // x towards Maryland, y upstream, z from the water
  const D = .55, Y = 4.25, X = 21.5; b.color(0x9a3b25, M.matte).box(0, 0, -.6, 2 * X, 2 * Y + .5, 1); b.color(0xb9b7ae, M.matte).box(0, 0, .4, 2 * X, 2 * Y + .5, D - .4);
  for (const s of [1, -1]) { b.color(0xa7a59c).quad([s * X, s * -Y, D], [s * (X + 2.6), s * -Y, D + .25], [s * (X + 2.6), s * Y, D + .25], [s * X, s * Y, D]).quad([s * X, s * Y, D - .15], [s * (X + 2.6), s * Y, D + .1], [s * (X + 2.6), s * -Y, D + .1], [s * X, s * -Y, D - .15]).quad([s * (X + 2.6), s * -Y, D + .1], [s * (X + 2.6), s * Y, D + .1], [s * (X + 2.6), s * Y, D + .25], [s * (X + 2.6), s * -Y, D + .25]); }
  b.color(0xc79a2c); for (const y of [-1.35, 1.35]) b.box(0, y, D, 2 * X - 1, .11, .012);
  // the railings, with braces like a truss, and tanks outside them
  b.color(BLUE, M.gloss); for (const s of [1, -1]) { const y = s * (Y + .1); for (const [z, r] of [[1.25, .07], [.8, .045], [.35, .045]]) b.tube([-X, y, D + z], [X, y, D + z], r, r, 5); for (let i = 0; i <= 20; i++) { const x = -X + i * 2 * X / 20; b.tube([x, y, D], [x, y, D + 1.25], .05, .05, 5); if (i < 20) b.tube([x, y, D + (i % 2 ? 1.25 : 0)], [x + 2 * X / 20, y, D + (i % 2 ? 0 : 1.25)], .035, .035, 4); } }
  b.color(WHITE, M.gloss); for (const [x, y, l] of [[-10, 5, 6], [-1, 5, 3], [12, 5, 4], [-10, -5, 5], [-3, -5, 2.6]]) b.box(x, y, .1, l, .9, 1.5);
  for (const x of [-18, .9, 11.8]) {      // portals with a board across, and stays down to the deck
    b.color(BLUE, M.gloss); for (const s of [1, -1]) { b.tube([x, s * (Y + .1), D], [x, s * (Y - .15), 6.4], .09, .09, 6); for (const d of x > 10 ? [5.5] : x < 0 ? [-3.2] : [4.5, -4.5]) b.tube([x, s * (Y - .15), 6.2], [x + d, s * (Y + .1), D + 1.2], .035, .035, 4); } b.tube([x, -Y + .15, 6.4], [x, Y - .15, 6.4], .08, .08, 6);
    b.color(WHITE, M.matte).box(x, 0, 5.6, .12, 5.8, .75); b.color(0x20303f); for (const s of [1, -1]) sign(b, x, 5.72, s);
  }
  // the wheelhouse on the edge of the deck, downstream
  const w = [6.4, -5.1]; b.color(WHITE, M.gloss).box(w[0], w[1], .3, 2.8, 1.9, 2.95); b.color(0x26343c, M.glass); for (const s of [1, -1]) { b.box(w[0], w[1] + s * .96, 1.75, 2.3, .02, 1).box(w[0] + s * 1.41, w[1], 1.75, .02, 1.5, 1); } b.color(0x2f8fc4, M.gloss).box(w[0], w[1], 3.25, 3.6, 2.6, .16);
  b.color(0xd0401f, M.matte); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, c = a + Math.PI / 5, P = (t) => [w[0] - 1.5, w[1] + Math.cos(t) * .33, 1.35 + Math.sin(t) * .33]; b.tube(P(a), P(c), .07, .07, 5); }
  // the small boat that pushes, tied alongside
  b.color(BLUE, M.gloss).loft([[[7.4, -5.8, -.4], [12.2, -5.8, -.4], [13.2, -6.8, -.4], [12.2, -7.8, -.4], [7.4, -7.8, -.4]], [[7.2, -5.5, .75], [12.4, -5.5, .75], [14, -6.8, .85], [12.4, -8.1, .75], [7.2, -8.1, .75]]], { close: true, flat: true }); b.color(0x8d8f8c).prism([[7.2, -5.5], [7.2, -8.1], [12.4, -8.1], [14, -6.8], [12.4, -5.5]], .6, .72);
  b.color(0xc8652a, M.gloss).box(9.3, -6.8, .7, 2.2, 1.4, .75); b.color(0x23262a).tube([8.6, -6.4, 1.4], [8.6, -6.4, 2.3], .06, .06, 6);
  // the wheels that run on the cable, upstream
  b.color(0x3a3d40); for (const x of [-20, 20]) { b.tube([x, 4.6, 1.1], [x, 5.3, 1.1], .06, .06, 5); b.tube([x, 5.2, 1.1], [x, 5.32, 1.1], .3, .3, 10, true); }
}
function shore(b) {      // the cable from bank to bank, with a post at both ends; around the middle of the river
  const m = [(EAST[0] + WEST[0]) / 2, (EAST[1] + WEST[1]) / 2], off = (q, d) => { const a = q[2] * Math.PI / 180, e = [Math.cos(a), Math.sin(a)]; return [q[0] - m[0] + e[0] * d - e[1] * 5.3, q[1] - m[1] + e[1] * d + e[0] * 5.3]; }, A = off(EAST, 33), B = off(EAST, 20), C = off(WEST, -20), E = off(WEST, -33);
  b.color(0x55585a); const line = (p, q, h0, h1, sag) => { let o = null; for (let i = 0; i <= 12; i++) { const t = i / 12, r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, h0 + (h1 - h0) * t - sag * 4 * t * (1 - t)]; if (o) b.tube(o, r, .025, .025, 4); o = r; } }; line(A, B, 3.6, 1.1, .1); line(B, C, 1.1, 1.1, .85); line(C, E, 1.1, 3.6, .1);
  b.color(0x6b4a33, M.matte); for (const p of [A, E]) b.tube([...p, -1], [...p, 4], .2, .17, 8, true); return m;
}
const ease = (t) => { const a = .12, v = 1 / (1 - a); return t < a ? v * t * t / 2 / a : t > 1 - a ? 1 - v * (1 - t) ** 2 / 2 / a : v * (t - a / 2); };      // pulls away, keeps its pace, slows down
export class Ferry {
  constructor() {
    const b = new Builder(), c = new Builder(); boat(b); this.hull = prop(b, [1, 1, 1], 0); const m = shore(c); this.line = prop(c, [1, 1, 1], 0, false); this.set(this.line, m[0], m[1], LEVEL, 0);
    const g = { geo: carGeo }; this.loads = [[[-13.5, 2.75, 1], [-8.2, 2.75, 4], [-14, 0, 9], [-7.6, 0, 6], [5.4, 0, 3]], [[-13, -2.7, 2], [-7.4, 0, 0], [-1.6, 0, 7], [4.2, 2.7, 5]]].map((L) => L.map(([x, y, k]) => ({ x, y, m: prop(g, CARS[k], k * .13) }))); this.update({ x: 0, y: 0 }, 0);
  }
  set(m, x, y, z, a) { for (const q of [m, m.twin]) if (q) { q.position.set(x, y, z); q.rotation.z = a; q.updateMatrixWorld(true); } }
  // Where the boat is at a time in seconds: 0 at the bank of Maryland, 1 at that of Virginia. It begins in the middle of a crossing.
  at(t) { t = (t + WAIT + CROSS * .3) % ROUND; const half = t >= ROUND / 2, s = half ? t - ROUND / 2 : t, k = ease(Math.max(0, Math.min(1, (s - WAIT) / CROSS))); return { k: half ? 1 - k : k, west: s < WAIT / 2 ? half : !half }; }
  update(p, t) {
    const near = Math.hypot(p.x - EAST[0], p.y - EAST[1]) < 5000, { k, west } = this.at(t), show = (m, v) => { m.visible = v; if (m.twin) m.twin.visible = v; }; show(this.hull, near); show(this.line, near); this.loads.forEach((L, i) => L.forEach((c) => show(c.m, near && west === !i))); if (!near) return;
    const [x, y, d] = EAST.map((v, i) => v + (WEST[i] - v) * k), a = d * Math.PI / 180, z = LEVEL + Math.sin(t * .9) * .025, c = Math.cos(a), s = Math.sin(a); this.set(this.hull, x, y, z, a); this.loads.forEach((L, i) => L.forEach((q) => { this.set(q.m, x + c * q.x - s * q.y, y + s * q.x + c * q.y, z + .56, a + (i ? 0 : Math.PI)); }));
  }
}
