// Reads the packed files written by pipeline/export.py: gzip → JSON header + typed arrays, some split into byte planes and stored as differences.
const T = { uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array, int32: Int32Array, float32: Float32Array };
export async function bytes(url, onBytes) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes?.(value.length); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
export async function unpack(url, onBytes) {
  let b = await bytes(url, onBytes);
  // a host may already have undone the gzip in transit
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const n = new DataView(b.buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), a = {};
  // Every array gets memory of its own, so that a small one kept for later does not hold on to the whole file.
  for (const [k, [t, shape, off]] of Object.entries(head.arrays)) { const o = b.byteOffset + 4 + n + off; a[k] = Object.assign(new T[t](b.buffer.slice(o, o + shape.reduce((x, y) => x * y, 1) * T[t].BYTES_PER_ELEMENT)), { shape }); }
  free(b); return { ...a, meta: head.meta };
}
export function join16(s) { const n = s.length / 2, o = new Int16Array(n); for (let i = 0; i < n; i++) o[i] = s[i] | s[i + n] << 8; return o; }
export function join32(s) { const n = s.length / 4, o = new Int32Array(n), a = n, b = 2 * n, c = 3 * n; for (let i = 0; i < n; i++) o[i] = s[i] | s[i + a] << 8 | s[i + b] << 16 | s[i + c] << 24; return o; }
export function cumsum(a, from = 0, to = a.length) { let s = 0; for (let i = from; i < to; i++) a[i] = s += a[i]; return a; }
// `width` asks for a smaller copy; a browser that cannot scale gives the full picture.
// Pictures to be scaled are unpacked one after the other, as each takes 40 MB at its full size.
let turn = Promise.resolve();
export async function bitmap(url, onBytes, width) { const b = url instanceof Blob ? url : new Blob([await bytes(url, onBytes)]), f = () => createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none", ...(width ? { resizeWidth: width, resizeQuality: "high" } : {}) }); if (!width) return f(); const p = turn.then(f); turn = p.catch(() => {}); return p; }
// Moving an array's memory to nowhere gives it back at once. Otherwise it waits for the garbage collector, which runs far behind on a fast ride.
export const free = (...L) => { for (const a of L) if (a?.buffer?.byteLength) a.buffer.transfer?.(0); };

// Decks are kept as one height per square metre. This reads them as one smooth surface.
export function planks(at, x, y, z) { const u = Math.floor(x - .5) + .5, v = Math.floor(y - .5) + .5; let s = 0, w = 0; for (let k = 0; k < 4; k++) { const a = u + (k & 1), b = v + (k >> 1), d = at(a, b); if (d === undefined || Math.abs(d - z) > 1.6) continue; const q = (1 - Math.abs(x - a)) * (1 - Math.abs(y - b)); s += d * q; w += q; } return w > .5 ? s / w : null; }

// Height of the ground, and what blocks a walker, on 1 m and 2 m grids.
const SPIRES = [[-105, 420, 42], [-150, 495, 34], [161, 394, 46], [530, -185, 59], [370, -71, 49], [-398, 210, 59], [-101, -730, 89], [388, -71, 26], [-391, 219, 30], [553, -195, 29], [174, 389, 29], [-115, -749, 50], [-1825, 14037, 101], [-1569, 16654, 82], [-1803, 16566, 82]];
// Bridges that carry a road; piers and the bridges of footpaths and railways do not.
export const CARRIES = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road|busway)/;
export class Ground {
  // `tall` is the grid of roof heights that buildings() fills in, centred on `mid`.
  constructor(H, S, mid = [0, 0]) {
    this.c = mid;
    const rows = (s, m) => { const a = join16(s); for (let r = 0; r < m.h; r++) cumsum(a, r * m.w, (r + 1) * m.w); return a; };
    const m = this.m = H.meta; this.core = rows(H.core, m.core); this.mid = rows(H.mid, m.mid); this.patches = (m.patches || []).map((q, i) => [rows(H["p" + i], q), q]); this.fine = (m.fine || []).map((q, i) => [rows(H["f" + i], q), q]); this.solid = H.solid; this.land = H.land; this.tubes = S.bridges.filter((g) => g.walls).map((g) => { const [[a, b], [c, d]] = g.walls, m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], p = m(a, d), q = m(b, c), L = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; return { p, u, L, h: Math.abs((a[0] - p[0]) * u[1] - (a[1] - p[1]) * u[0]), z: Math.min(a[3], b[3], c[3], d[3]) }; }); this.deck = new Map(); this.out = new Map(); this.foot = new Set();     // decks inside the square, and where they reach beyond it
    const b = m.core.box; this.W = b[2] - b[0]; this.H = b[3] - b[1]; this.b = b;
    for (const p of S.piers) this.stamp(p.r, p.z);
    for (const f of S.facades) { const dx = f.b[0] - f.a[0], dy = f.b[1] - f.a[1], L = Math.hypot(dx, dy); for (let t = 0; t <= L; t += .5) for (const o of [0, .5]) { const i = this.idx(f.a[0] + dx * t / L + dy / L * o, f.a[1] + dy * t / L - dx / L * o); if (i >= 0) this.solid[i >> 3] |= 128 >> (i & 7); } }
    for (const g of S.bridges) for (let i = 1; i < g.p.length; i++) {
      const [x0, y0, z0] = g.p[i - 1], [x1, y1, z1] = g.p[i], L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / .7) || 1, nx = -(y1 - y0) / (L || 1), ny = (x1 - x0) / (L || 1), foot = !CARRIES.test(g.k), c = g.c || 0;
      for (let k = 0; k <= n; k++) for (let w = -g.w / 2; w <= g.w / 2; w += .7) { const t = k / n; this.set(x0 + (x1 - x0) * t + nx * w, y0 + (y1 - y0) * t + ny * w, z0 + (z1 - z0) * t + c * w, foot); }
    }
  }
  idx(x, y) { const c = Math.floor(x - this.b[0]), r = Math.floor(this.b[3] - y); return c < 0 || r < 0 || c >= this.W || r >= this.H ? -1 : r * this.W + c; }
  set(x, y, z, foot) { const i = this.idx(x, y), k = Math.floor(x) * 1e6 + Math.floor(y); if (!foot) this.foot.delete(k); else if (i >= 0 ? this.deck.has(i) : this.out.has(k)) { if (!this.foot.has(k)) return; } else this.foot.add(k); if (i >= 0) this.deck.set(i, z); else this.out.set(k, z); }
  // A quay with straight sides, from `a` to `b` metres out along the direction n, `half` to each side; its height goes from z0 to z1.
  quay([x, y, n], a, b, half, z0, z1 = z0) { const c = Math.cos(n), s = Math.sin(n), k = Math.ceil((b - a) * 2), m = Math.ceil(half * 4); for (let i = 0; i <= k; i++) for (let j = 0; j <= m; j++) { const t = i / k, u = a + (b - a) * t, v = (j / m * 2 - 1) * half; this.set(x + c * u - s * v, y + s * u + c * v, z0 + (z1 - z0) * t, true); } }
  stamp(ring, z) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let x = Math.floor(x0) + .5; x <= x1 + 1; x++) for (let y = Math.floor(y0) + .5; y <= y1 + 1; y++) if (inside(ring, x, y)) this.set(x, y, z, true);
  }
  grid(a, m, x, y) {
    const u = (x - m.box[0]) / m.res - .5, v = (m.box[3] - y) / m.res - .5, c = Math.max(0, Math.min(m.w - 2, Math.floor(u))), r = Math.max(0, Math.min(m.h - 2, Math.floor(v))), f = Math.max(0, Math.min(1, u - c)), g = Math.max(0, Math.min(1, v - r)), i = r * m.w + c;
    return ((a[i] * (1 - f) + a[i + 1] * f) * (1 - g) + (a[i + m.w] * (1 - f) + a[i + m.w + 1] * f) * g) / m.s;
  }
  // The ground in and around an underpass is kept on a finer grid.
  at(x, y) { const b = this.b, m = this.m.mid.box; for (const [a, q] of this.fine) if (x > q.box[0] && x < q.box[2] && y > q.box[1] && y < q.box[3]) return this.grid(a, q, x, y); if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return this.grid(this.core, this.m.core, x, y); for (const [a, q] of this.patches) if (x > q.box[0] && x < q.box[2] && y > q.box[1] && y < q.box[3]) return this.grid(a, q, x, y); return x > m[0] && x < m[2] && y > m[1] && y < m[3] ? this.grid(this.mid, this.m.mid, x, y) : 0; }
  // Ground height on land beside the water: the 2 m samples that include sea floor are left out.
  shore(x, y) {
    const h = this.at(x, y), b = this.b, m = this.m.core; if (h > 3 || x <= b[0] || x >= b[2] || y <= b[1] || y >= b[3]) return h;
    const u = (x - b[0]) / m.res - .5, v = (b[3] - y) / m.res - .5, c = Math.floor(u), r = Math.floor(v), f = u - c, g = v - r; let s = 0, w = 0;
    for (const [i, j, k] of [[0, 0, (1 - f) * (1 - g)], [1, 0, f * (1 - g)], [0, 1, (1 - f) * g], [1, 1, f * g]]) { const q = this.core[(r + j) * m.w + c + i] / m.s; if (q >= .69) { s += q * (k + 1e-4); w += k + 1e-4; } } return w ? s / w : Math.max(h, .7);
  }
  // Highest roof within a few metres, on the 8 m grid that the buildings filled in; the ground itself where there are none.
  roof(x, y) { let z = Math.max(0, this.at(x, y)) + 14; const c = Math.floor((x - this.c[0]) / 8) + 500, r = Math.floor((y - this.c[1]) / 8) + 500; if (this.tall && c > 0 && r > 0 && c < 999 && r < 999) for (let i = r - 1; i <= r + 1; i++) for (let j = c - 1; j <= c + 1; j++) z = Math.max(z, this.tall[i * 1000 + j]); for (const [u, v, h] of SPIRES) if (Math.abs(x - u) < 14 && Math.abs(y - v) < 14) z = Math.max(z, h); return z; }
  // Under a road, for someone at height z: metres to the nearest wall of the underpass, below 0 behind it. Null anywhere else.
  tube(x, y, z) { for (const { p, u, L, h, z: top } of this.tubes) { if (z > top - 1) continue; const a = x - p[0], b = y - p[1], t = a * u[0] + b * u[1], o = h - Math.abs(a * u[1] - b * u[0]); if (t > -.5 && t < L + .5 && o > -5.3) return o; } return null; }
  // Whether a deck here is for people on foot only.
  footway(x, y) { return this.foot.has(Math.floor(x) * 1e6 + Math.floor(y)); }
  // Mark something tall here, and the surface to stand on when coming from above: a bridge deck, or the ground.
  lift(x, y, z) { const i = (Math.floor((y - this.c[1]) / 8) + 500) * 1000 + Math.floor((x - this.c[0]) / 8) + 500; if (this.tall && this.tall[i] < z) this.tall[i] = z; }
  top(x, y, z) { const i = this.idx(x, y), d = i >= 0 ? this.deck.get(i) : undefined; return d !== undefined && d < z + 2 ? d : this.at(x, y); }
  // The deck of a bridge or pier within 1.6 m of height z; null where there is none.
  over(x, y, z) { return this.deck.size ? planks((u, v) => { const i = this.idx(u, v); return i < 0 ? undefined : this.deck.get(i); }, x, y, z) : null; }
  outer(x, y) { return this.out.get(Math.floor(x) * 1e6 + Math.floor(y)); }
  beyond(x, y, z) { return this.out.size ? planks((u, v) => this.out.get(Math.floor(u) * 1e6 + Math.floor(v)), x, y, z) : null; }
  // Keep walkers out of a circle: statues, counters, the trunk of a tree.
  block(x, y, r) { for (let i = Math.floor(x - r); i <= x + r; i++) for (let j = Math.floor(y - r); j <= y + r; j++) { if (Math.hypot(i + .5 - x, j + .5 - y) > r + .3) continue; const k = this.idx(i + .5, j + .5); if (k >= 0) this.solid[k >> 3] |= 128 >> (k & 7); } }
  bit(a, x, y) { const i = this.idx(x, y); return i < 0 ? 0 : a[i >> 3] >> (7 - (i & 7)) & 1; }
  isLand(x, y) { return this.idx(x, y) < 0 ? this.at(x, y) > .3 : !!this.bit(this.land, x, y); }
  // Where a walker standing at height z would put a foot at (x, y); null when a wall or the sea is in the way.
  step(x, y, z) {
    const i = this.idx(x, y), d = i >= 0 ? this.deck.get(i) : undefined; if (d !== undefined && Math.abs(d - z) < 1.6) return d;
    if (!this.isLand(x, y)) return null; if (this.bit(this.solid, x, y) || this.lake(x, y)) return null; return this.shore(x, y);
  }
  // The skating pond, unless it is frozen.
  lake(x, y) { const p = this.pond; return p && !p.frozen && p.has(x, y) ? p : null; }
}
export function inside(ring, x, y) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }

// A path with constant-speed lookup.
export class Path {
  constructor(pts, closed = false) { this.p = closed ? [...pts, pts[0]] : pts; this.s = [0]; for (let i = 1; i < this.p.length; i++) { const a = this.p[i - 1], b = this.p[i]; this.s.push(this.s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] || 0) - (a[2] || 0))); } this.L = this.s.at(-1); this.closed = closed; }
  at(d, out = {}) {
    d = this.closed ? ((d % this.L) + this.L) % this.L : Math.max(0, Math.min(this.L, d));
    let lo = 0, hi = this.s.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; this.s[m] <= d ? lo = m : hi = m; }
    const a = this.p[lo], b = this.p[hi], t = (d - this.s[lo]) / (this.s[hi] - this.s[lo] || 1);
    out.x = a[0] + (b[0] - a[0]) * t; out.y = a[1] + (b[1] - a[1]) * t; out.z = (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t; out.i = lo; return out;
  }
  near(x, y) { let best = 1e9, s = 0; for (let i = 0; i < this.p.length; i++) { const d = Math.hypot(this.p[i][0] - x, this.p[i][1] - y); if (d < best) { best = d; s = this.s[i]; } } return { s, d: best }; }
}
// The nearest point on the open track of the funicular, and how far away it is.
export function track(S) { const T = (S.funicular || []).flatMap((p) => p.slice(1).map((b, i) => [p[i], b]).filter(([a, b]) => a[3] < .5 && b[3] < .5)); return (x, y) => { let best = { d: 1e9 }; for (const [a, b] of T) { if (Math.abs(a[0] - x) > 20 || Math.abs(a[1] - y) > 20) continue; const vx = b[0] - a[0], vy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1))), u = a[0] + vx * t, v = a[1] + vy * t, d = Math.hypot(u - x, v - y); if (d < best.d) best = { d, x: u, y: v }; } return best; }; }
// The map's funicular, made ready for the page: its tunnel reaches down to the lower station, which lies below the street,
// and the footpath that is drawn along the rails keeps clear of the cars.
export function railway(S) { for (const q of S.funicular) for (let i = 0; i < 4; i++) q[i][3] = 1; const near = track(S), ROOM = 3.7; for (const w of S.walk) for (const p of w) { const q = near(p[0], p[1]); if (q.d < ROOM && q.d > .5) { p[0] = q.x + (p[0] - q.x) / q.d * ROOM; p[1] = q.y + (p[1] - q.y) / q.d * ROOM; } } }
