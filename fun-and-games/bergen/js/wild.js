// Free runs over the land as it is: what lies under the skis or the wheels, and the way down Håøy, whose markers stand only where a turn is needed.
import * as T from "../vendor/three-lite.js";
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), HALF = Math.PI / 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Open country has no edge and no end. It answers the same questions as a groomed run does.
const NOWHERE = { i: 0, f: 0, s: 0, o: 0, out: false };
export class Open { constructor() { this.wild = true; this.n = 0; this.end = 1e9; this.W = [0]; } find() { return NOWHERE; } height() { return null; } edge() { return 1e3; } show() { } }

// The footpath down Håøy, followed on the bare ground.
const DS = 2, NEAR = 7;
export class Way {
  constructor(run, H, ground) {
    const p = run.p, n = this.n = p.length; this.wild = true; this.H = H; this.X = p.map((q) => q[0]); this.Y = p.map((q) => q[1]); this.W = new Float32Array(n).fill(2.5); this.zc = p.map(([x, y]) => H(x, y)); this.end = n - 5; this.hit = { i: 0, f: 0, s: 0, o: 0 };
    this.tx = new Float32Array(n); this.ty = new Float32Array(n); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), l = Math.hypot(this.X[b] - this.X[a], this.Y[b] - this.Y[a]) || 1; this.tx[i] = (this.X[b] - this.X[a]) / l; this.ty[i] = (this.Y[b] - this.Y[a]) / l; }
    this.turns = this.needed(ground); this.parts = this.turns.length ? [this.markers()] : []; this.show(false);
  }
  // The nearest place on the path, looked for along the next 60 m of it first, because the path runs back beside itself.
  find(x, y, near) {
    const { X, Y, tx, ty, n, hit } = this; let b = 1e18, k = 0; const go = (a, c) => { for (let i = Math.max(0, a); i <= Math.min(n - 1, c); i++) { const q = (X[i] - x) ** 2 + (Y[i] - y) ** 2; if (q < b) { b = q; k = i; } } }; if (near) go(hit.i - 10, hit.i + 30); if (!near || b > 1600) { b = 1e18; go(0, n - 1); }
    hit.i = Math.min(n - 2, k); hit.f = 0; hit.s = k * DS; hit.o = (y - Y[k]) * tx[k] - (x - X[k]) * ty[k]; hit.d = Math.sqrt(b); hit.out = false; return hit;
  }
  height() { return null; }
  edge(x, y) { return this.find(x, y, true).d - 2.5; }
  show(v) { for (const m of this.parts) m.visible = m.twin.visible = v; }
  // A turn is needed where the path bends by more than 50 degrees within 24 m, or by more than 28 where straight on leads over a drop, into a house or into the sea.
  needed(ground) {
    const { n, X, Y, H } = this, dir = (a, b) => Math.atan2(Y[b] - Y[a], X[b] - X[a]), C = [];
    for (let i = NEAR; i < n - NEAR; i++) {
      const a = dir(i - NEAR, i - 1), b = dir(i + 1, i + NEAR), t = wrap(b - a); if (Math.abs(t) < .49) continue; let bad = Math.abs(t) > .87; const z = H(X[i], Y[i]); let last = z;
      for (let s = 3; s <= 27 && !bad; s += 3) { const x = X[i] + Math.cos(a) * s, y = Y[i] + Math.sin(a) * s, h = H(x, y); if (last - h > 3 || ground.step(x, y, h) === null) bad = true; last = h; }
      if (bad) C.push([Math.abs(t), i, t, a]);
    }
    C.sort((a, b) => b[0] - a[0]); const out = []; for (const [, i, t, a] of C) if (!out.some((q) => Math.abs(q.i - i) < 9)) out.push({ i, t, a }); return out.sort((a, b) => a.i - b.i);
  }
  // An orange board on a pole at the outside of the turn, facing those who come down, with an arrow for the way on.
  markers() {
    const b = new Builder(); for (const { i, t, a } of this.turns) {
      const s = Math.sign(t), x = this.X[i] + Math.cos(a) * 2.6 + Math.sin(a) * s * 1.2, y = this.Y[i] + Math.sin(a) * 2.6 - Math.cos(a) * s * 1.2, z = this.H(x, y); b.push(x, y, z, a + Math.PI); b.color(0x8a6a46).tube([-.03, 0, -.5], [-.03, 0, 1.95], .035, .03, 7, true).color(0xe8641b, M.gloss).box(0, 0, 1.35, .025, .95, .46);
      const k = -s, f = (u, v) => [.016, u * k, 1.58 + v]; b.color(0xfaf6ea, M.gloss); for (const v of [1, -1]) { const q = [f(-.02, .17 * v), f(.12, .17 * v), f(.34, 0), f(.2, 0)]; (k * v > 0 ? q.reverse() : q); b.quad(...q); const r = [f(-.34, .17 * v), f(-.2, .17 * v), f(.02, 0), f(-.12, 0)]; (k * v > 0 ? r.reverse() : r); b.quad(...r); } b.pop();
    } return prop(b);
  }
}

// What lies at a place: a street, a pavement, or neither, read from the picture of the ground that the page draws. Fetched 48 m square at a time.
export class Under {
  constructor(find) { this.find = find; this.x = this.y = 1e9; this.c = new OffscreenCanvas(96, 96).getContext("2d", { willReadFrequently: true }); this.d = null; this.busy = false; }
  at(x, y) {
    if (!this.busy && (Math.abs(x - this.x) > 22 || Math.abs(y - this.y) > 22)) this.read(Math.round(x), Math.round(y)); const u = Math.floor(x - this.x + 48), v = Math.floor(this.y + 48 - y); if (!this.d || u < 0 || v < 0 || u > 95 || v > 95) return "wild";
    const i = (v * 96 + u) * 4, m = (v) => (v / 255 - .50196) * 10.625; return m(this.d[i]) > -.1 ? "road" : m(this.d[i + 1]) > 0 ? "paved" : "wild";
  }
  // The 96 m around a place, decoded from the picture's file: the graphics card has the only unpacked copy.
  async read(x, y) {
    this.busy = true; try {
      const q = this.find(x, y); let d = null; if (q?.pic) { const f = q.pic instanceof Blob ? q.pic : await (await fetch(q.pic)).blob(), k = q.n / q.size, b = await createImageBitmap(f, Math.round((x - 48 - q.x) * k), Math.round((q.y - y - 48) * k), Math.round(96 * k), Math.round(96 * k), { colorSpaceConversion: "none", premultiplyAlpha: "none" }); this.c.fillStyle = "#000"; this.c.fillRect(0, 0, 96, 96); this.c.drawImage(b, 0, 0, 96, 96); b.close(); d = this.c.getImageData(0, 0, 96, 96).data; }
      this.d = d; } catch { this.d = null; } this.x = x; this.y = y; this.busy = false;
  }
}

// Where a road bike can go: the roads, streets, yards and car parks in the same picture, as metres from the kerb, from 5.3 inside to -5.3 outside.
// Null where no picture has been fetched. Bridges are not in the picture; `ground.lane` knows them.
const REACH = 128, SAMPLE = 2 * REACH;
export class Streets {
  // `lines(x, y)` says the same from the outlines of the roads, which are more exact, and null where they do not.
  constructor(find, lines) { this.find = find; this.lines = lines; this.w = null; this.busy = false; }
  // The square of R metres around a place, n pixels wide, put together from every picture that it touches: the detailed ones lie over the others.
  async read(x, y, R = REACH, n = SAMPLE) {
    const L = new Map(), k = Math.ceil(R / 400) * 2; for (let i = 0; i <= k; i++) for (let j = 0; j <= k; j++) { const q = this.find(x - R + 2 * R * i / k, y - R + 2 * R * j / k); if (q?.pic) L.set(q.pic, q); }
    const c = new OffscreenCanvas(n, n).getContext("2d", { willReadFrequently: true }), s = n / (2 * R); for (const q of [...L.values()].sort((a, b) => a.n - b.n)) {
      const f = q.pic instanceof Blob ? q.pic : await (await fetch(q.pic)).blob(), m = q.n / q.size, u0 = Math.max(0, Math.floor((x - R - q.x) * m)), v0 = Math.max(0, Math.floor((q.y - y - R) * m)), u1 = Math.min(q.n, Math.ceil((x + R - q.x) * m)), v1 = Math.min(q.n, Math.ceil((q.y - y + R) * m)); if (u1 <= u0 || v1 <= v0) continue;
      const b = await createImageBitmap(f, u0, v0, u1 - u0, v1 - v0, { colorSpaceConversion: "none", premultiplyAlpha: "none" }); c.drawImage(b, (q.x + u0 / m - x + R) * s, (y + R - q.y + v0 / m) * s, (u1 - u0) / m * s, (v1 - v0) / m * s); b.close();
    }
    return { x, y, R, n, s, d: c.getImageData(0, 0, n, n).data };
  }
  // Metres from here to the edge of the picture that has been read.
  room(x, y) { const w = this.w; return w ? w.R - Math.max(Math.abs(x - w.x), Math.abs(y - w.y)) : 0; }
  async load(x, y) { this.busy = true; try { this.w = await this.read(Math.round(x), Math.round(y)); } finally { this.busy = false; } }
  at(x, y) {
    const w = this.w; if (!this.busy && (!w || Math.abs(x - w.x) > REACH * .5 || Math.abs(y - w.y) > REACH * .5)) this.load(x, y).catch(() => { this.w = null; }); const e = this.lines?.(x, y) ?? null; if (e !== null) return e; if (!w) return null;
    const u = (x - w.x + w.R) * w.s - .5, v = (w.y + w.R - y) * w.s - .5, c = Math.floor(u), r = Math.floor(v), f = u - c, g = v - r; if (c < 0 || r < 0 || c > w.n - 2 || r > w.n - 2) return null; const i = (r * w.n + c) * 4, j = i + w.n * 4, d = w.d; if (!d[i + 3] || !d[i + 7] || !d[j + 3] || !d[j + 7]) return null;
    return (((d[i] * (1 - f) + d[i + 4] * f) * (1 - g) + (d[j] * (1 - f) + d[j + 4] * f) * g) / 255 - .50196) * 10.625;
  }
  // The nearest road to a place, looked for ever farther out. A yard or a stub that leads nowhere does not count.
  async nearest(x, y, fit) {
    for (const [R, n] of [[REACH, SAMPLE], [500, 500], [1500, 1000]]) {
      const w = await this.read(Math.round(x), Math.round(y), R, n), { d, s } = w, N = n * n, seen = new Uint8Array(N), stack = new Int32Array(N), road = (i) => d[i * 4 + 3] && d[i * 4] > 134; let best = null;
      for (let i = 0; i < N; i++) {
        if (seen[i] || !road(i)) continue; let top = 0, size = 0, edge = false, near = null; stack[top++] = i; seen[i] = 1;
        while (top) { const k = stack[--top], c = k % n, r = (k - c) / n, X = w.x - R + (c + .5) / s, Y = w.y + R - (r + .5) / s, D = Math.hypot(X - x, Y - y); size++; if (!c || !r || c === n - 1 || r === n - 1) edge = true; if (D < R && (!near || D < near[2]) && (!best || D < best[2]) && fit(X, Y)) near = [X, Y, D]; for (const q of [c ? k - 1 : -1, c < n - 1 ? k + 1 : -1, r ? k - n : -1, r < n - 1 ? k + n : -1]) if (q >= 0 && !seen[q] && road(q)) { seen[q] = 1; stack[top++] = q; } }
        if (near && (edge || size / s / s > 3000)) best = near;
      }
      if (best) return best;
    }
    return null;
  }
}
