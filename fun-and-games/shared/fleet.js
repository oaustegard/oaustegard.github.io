// Cars on a network of roads, for the 3D maps of Bergen and of Montgomery County. Every car is simulated: it follows its lane, keeps its distance, drives on into the
// road that meets the end of its own, passes cyclists when the other lane is free, and parks where the road goes nowhere. A car appears or disappears only where the
// camera does not see it, or so far away that it is about a pixel high. No imports: experiments/bergen/pipeline/check_fleet.mjs runs this file in Node.

// ---- what the camera sees ---------------------------------------------------------------------------------------------
// The four sides of the view, from a three.js camera. Things behind a hill or a house count as seen.
export const sight = {
  f: null,
  look(cam) {
    const p = cam.projectionMatrix.elements, v = cam.matrixWorldInverse.elements, m = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += p[k * 4 + r] * v[c * 4 + k];
    this.f = [[0, 1], [0, -1], [1, 1], [1, -1]].map(([r, s]) => { const q = [0, 1, 2, 3].map((c) => m[c * 4 + 3] + s * m[c * 4 + r]), l = Math.hypot(q[0], q[1], q[2]) || 1; return q.map((x) => x / l); }).concat([[0, 1, 2, 3].map((c) => m[c * 4 + 3])]);
  },
  sees(x, y, z, r = 8) { if (!this.f) return true; for (const q of this.f) if (q[0] * x + q[1] * y + q[2] * z + q[3] < -r) return false; return true; },
};
// Whether a thing with a timetable is shown: it changes only while nobody looks. `at` is where it is or was last.
export class Gate {
  constructor() { this.on = new Map(); this.t = null; }
  // A jump in time, or the first picture, is a cut: everything takes its place at once.
  tick(t) { this.cut = this.t === null || t < this.t || t - this.t > 3; this.t = t; if (this.cut) this.on.clear(); this.old = this.on; this.on = new Map(); }
  ask(key, want, x, y, z) { let v = this.old.get(key) || false; if (v !== want && (this.cut || !sight.sees(x, y, z, 9))) v = want; if (v) this.on.set(key, true); return v; }
}

// ---- cars -------------------------------------------------------------------------------------------------------------
const CELL = 24, MEET = 9, GAP = 7.5, LOOK = 70, EDGE = 1.08, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const random = (n) => () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// roads: [{ p: x, y, z after each other, one, v: metres per second, gap: metres between cars, lanes: distances from the line to the right, w: width }]
export class Fleet {
  constructor(roads, { reach, max, big = 0, buses = 0, seed = 5 }) {
    const pool = (n) => Array.from({ length: n }, (_, i) => n - 1 - i); Object.assign(this, { reach, max, big, made: 0, u: random(seed), cars: [], near: [], t: null, ids: pool(max), bids: pool(buses), was: [] }); this.grid = new Map(); this.roads = []; this.keys = 0; if (roads) this.join("", roads);
  }
  // Networks come and go under a name; a car drives on from one into the next where their roads meet. Cars on roads that are gone leave when nobody looks.
  join(name, roads) {
    this.leave(name); for (const q of roads) {
      const p = q.p, n = p.length / 3, s = new Float32Array(n), b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) { const x = p[i * 3], y = p[i * 3 + 1]; if (i) s[i] = s[i - 1] + Math.hypot(x - p[i * 3 - 3], y - p[i * 3 - 2]); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
      this.roads.push({ ...q, name, k: this.keys++, s, b, n, L: s[n - 1] });
    } this.index();
  }
  leave(name) { const old = this.roads.filter((r) => r.name === name); if (!old.length) return; for (const r of old) r.off = true; this.roads = this.roads.filter((r) => r.name !== name); this.index(); }
  // the ends of a car's road are looked up here: which other roads pass
  index() {
    this.grid.clear(); this.stale = true; for (const c of this.cars) c.next = undefined;
    for (const r of this.roads) { r.from = r.to = null; for (let i = 1; i < r.n; i++) { const p = r.p, a = i * 3 - 3, l = Math.ceil((r.s[i] - r.s[i - 1]) / (CELL / 2)) || 1; let was; for (let k = 0; k <= l; k++) { const c = Math.floor((p[a] + (p[a + 3] - p[a]) * k / l) / CELL) * 65536 + Math.floor((p[a + 1] + (p[a + 4] - p[a + 1]) * k / l) / CELL); if (c === was) continue; was = c; let g = this.grid.get(c); if (!g) this.grid.set(c, g = []); g.push(r, i); } } }
  }
  // Take over a vehicle that something else has driven so far, if a road here goes on where it is.
  adopt({ x, y, z, a, v }) {
    if (!this.bids.length) return false; let best = 5, q = null; const g = this.grid.get(Math.floor(x / CELL) * 65536 + Math.floor(y / CELL)) || []; for (let k = 0; k < g.length; k += 2) { const r = g[k], i = g[k + 1], p = r.p, j = i * 3 - 3, ux = p[j + 3] - p[j], uy = p[j + 4] - p[j + 1], f = Math.max(0, Math.min(1, ((x - p[j]) * ux + (y - p[j + 1]) * uy) / (ux * ux + uy * uy || 1))), d = Math.hypot(p[j] + ux * f - x, p[j + 1] + uy * f - y); if (r.off || d > best || Math.abs(p[j + 2] - z) > 3) continue; const s = r.s[i - 1] + (r.s[i] - r.s[i - 1]) * f; for (const back of r.one ? [false] : [false, true]) { const e = back ? r.L - s : s; if (r.L - e < 40 || Math.abs(wrap(this.pose(r, back, e, 0).a - a)) > .4) continue; best = d; q = { r, back, lane: r.lanes[r.lanes.length - 1], s: e }; } }
    if (!q) return false; const c = this.add(q, q.s, true); c.v = v; const o = this.pose(q.r, q.back, q.s, 0); c.off = (x - o.x) * Math.sin(o.a) - (y - o.y) * Math.cos(o.a); Object.assign(c, this.pose(q.r, q.back, q.s, c.off)); return true;
  }
  // Place and direction on a road, `off` metres to the right of its line, seen in the direction of travel.
  pose(r, back, s, off) {
    const e = Math.max(0, Math.min(r.L, back ? r.L - s : s)), S = r.s, p = r.p; let lo = 0, hi = r.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; S[m] <= e ? lo = m : hi = m; } const d = back ? -1 : 1, f = (e - S[lo]) / (S[hi] - S[lo] || 1), dir = (i) => { const a = Math.max(0, i - 1) * 3, b = Math.min(r.n - 1, i + 1) * 3; return Math.atan2((p[b + 1] - p[a + 1]) * d, (p[b] - p[a]) * d); };
    // the direction turns evenly from one point to the next
    const a0 = dir(lo), a = a0 + wrap(dir(hi) - a0) * f, i = lo * 3, j = hi * 3, l = S[hi] - S[lo] || 1; return { x: p[i] + (p[j] - p[i]) * f + Math.sin(a) * off, y: p[i + 1] + (p[j + 1] - p[i + 1]) * f - Math.cos(a) * off, z: p[i + 2] + (p[j + 2] - p[i + 2]) * f, a, p: Math.atan2((p[j + 2] - p[i + 2]) * d, l) };
  }
  // Where a car can go at the end of its road: along any road that passes there, but not back the way it came.
  onward(r, back) {
    const key = back ? "from" : "to"; if (r[key]) return r[key]; const e = this.pose(r, back, r.L, 0), best = new Map(), cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
    for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) { const g = this.grid.get((cx + u) * 65536 + cy + v); if (g) for (let q = 0; q < g.length; q += 2) { const o = g[q], i = g[q + 1], p = o.p, j = i * 3 - 3, ux = p[j + 3] - p[j], uy = p[j + 4] - p[j + 1], f = Math.max(0, Math.min(1, ((e.x - p[j]) * ux + (e.y - p[j + 1]) * uy) / (ux * ux + uy * uy || 1))), d = Math.hypot(p[j] + ux * f - e.x, p[j + 1] + uy * f - e.y); if (o === r || d > MEET || Math.abs(p[j + 2] + (p[j + 5] - p[j + 2]) * f - e.z) > 2.5) continue; const h = best.get(o); if (!h || d < h.d) best.set(o, { d, s: o.s[i - 1] + (o.s[i] - o.s[i - 1]) * f }); } }
    const out = []; for (const [o, h] of best) for (const b of o.one ? [false] : [false, true]) { const s = b ? o.L - h.s : h.s; if (o.L - s < 30) continue; const turn = wrap(this.pose(o, b, s + 6, 0).a - e.a); if (Math.abs(turn) < 1.95) out.push({ r: o, back: b, s, turn }); } return r[key] = out;
  }
  // The roads around the camera, and how much of each lies within reach.
  around(eye) {
    this.x = eye.x; this.y = eye.y; this.near = []; const R = this.reach * 1.15; for (const r of this.roads) { if (r.off || Math.max(r.b[0] - eye.x, eye.x - r.b[2], r.b[1] - eye.y, eye.y - r.b[3]) > R) continue; let a = null, z = 0; for (let i = 1; i < r.n; i++) { const p = r.p, j = i * 3 - 3, ux = p[j + 3] - p[j], uy = p[j + 4] - p[j + 1], f = Math.max(0, Math.min(1, ((eye.x - p[j]) * ux + (eye.y - p[j + 1]) * uy) / (ux * ux + uy * uy || 1))); if (Math.hypot(p[j] + ux * f - eye.x, p[j + 1] + uy * f - eye.y) < R) { a ??= r.s[i - 1]; z = r.s[i]; } } if (a === null || z - a < 12) continue; for (const back of r.one ? [false] : [false, true]) for (const lane of r.lanes) this.near.push({ r, back, lane, a: back ? r.L - z : a, z: back ? r.L - a : z, want: (z - a) / r.gap / r.lanes.length }); }
    this.total = this.closed ? 0 : this.near.reduce((s, q) => s + q.want, 0);
  }
  add(q, s, big = this.u() < (q.r.big ?? (q.r.fast ? this.big : 0)) && this.bids.length > 0) { const c = { r: q.r, back: q.back, lane: q.lane, s, pace: .88 + .24 * this.u(), v: 0, off: q.lane, id: (big ? this.bids : this.ids).pop(), n: this.made++, big, turn: null, next: undefined }; c.v = q.r.v * c.pace; Object.assign(c, this.pose(q.r, q.back, s, q.lane)); this.cars.push(c); return c; }
  free(c) { (c.big ? this.bids : this.ids).push(c.id); }
  // How large a car is drawn: beyond nine tenths of the reach, where it is a few pixels long, it shrinks to nothing, and only past that point do cars come and go in view.
  size(c, eye) { return Math.max(0, Math.min(1, (EDGE - Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) / this.reach) / .16)); }
  // Let cars go where nobody looks, and let new ones in there.
  trade(eye, cut) {
    const R = this.reach, seen = (c) => { const d = Math.hypot(c.x - eye.x, c.y - eye.y); return d < 35 || d < R * EDGE && sight.sees(c.x, c.y, c.z); }, want = Math.min(this.max, Math.round(this.total)); let spare = this.cars.length - want;
    this.cars = this.cars.filter((c) => { const d = Math.hypot(c.x - eye.x, c.y - eye.y), go = d > R * 1.2 || c.r.low && c.s > 14 && (!seen(c) || this.height(c.x, c.y, c.z + 30) > c.z + 2.6) || !seen(c) && (c.r.off || c.wait > 4 || spare > 0 || this.closed); if (go) { spare--; this.free(c); } return !go; });
    if (!this.total) return; const have = new Map(), key = (r, back, lane) => r.k * 64 + back * 32 + r.lanes.indexOf(lane); for (const c of this.cars) { const k = key(c.r, c.back, c.lane); have.set(k, (have.get(k) || 0) + 1); }
    for (let k = cut ? want * 5 : 6; k-- && this.cars.length < want;) {
      let g = this.u() * this.total, i = 0; while (i < this.near.length - 1 && (g -= this.near[i].want) > 0) i++; const q = this.near[i], id = key(q.r, q.back, q.lane), n = have.get(id) || 0; if (n > q.want) continue;
      const s = q.a + this.u() * (q.z - q.a); if (q.r.L - s < 25 || s < 5) continue; const at = this.pose(q.r, q.back, s, q.lane); if (Math.hypot(at.x - eye.x, at.y - eye.y) > R * 1.15 || !cut && seen(at) || this.riders?.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 25) || this.blocks?.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 25) || this.cars.some((c) => Math.abs(c.x - at.x) < 16 && Math.abs(c.y - at.y) < 16)) continue; this.add(q, s); have.set(id, n + 1);
    }
  }
  // Where the main road ends, a car goes on along the side streets. `streets(x, y, reach)` gives the lines near a place, `height(x, y)` the ground.
  aside(c) {
    if (!this.streets) return null; const e = this.pose(c.r, c.back, c.r.L, 0), P = [], used = new Set(); let { x, y, a } = e, w = 9, L = 0, low = false; const far = 150 + 250 * this.u();
    while (L < far) {
      const o = []; for (const l of this.streets(x, y, 12)) {
        if (l.yard || used.has(l)) continue; const p = l.p; let d = MEET, i = 0, f = 0; for (let k = 2; k < p.length; k += 2) { const ux = p[k] - p[k - 2], uy = p[k + 1] - p[k - 1], t = Math.max(0, Math.min(1, ((x - p[k - 2]) * ux + (y - p[k - 1]) * uy) / (ux * ux + uy * uy || 1))), q = Math.hypot(p[k - 2] + ux * t - x, p[k - 1] + uy * t - y); if (q < d) { d = q; i = k; f = t; } } if (!i || d > (P.length ? 2.5 : MEET)) continue;
        for (const b of l.one ? [false] : [false, true]) { const q = []; if (b) for (let k = i - 2; k >= 0; k -= 2) q.push(p[k], p[k + 1]); else for (let k = i; k < p.length; k += 2) q.push(p[k], p[k + 1]); q.unshift(p[i - 2] + (p[i] - p[i - 2]) * f, p[i - 1] + (p[i + 1] - p[i - 1]) * f); let n = 0, k = 2; for (; k < q.length; k += 2) { n += Math.hypot(q[k] - q[k - 2], q[k + 1] - q[k - 1]); if (n > 5) break; } if (n < 5) continue; const turn = Math.abs(wrap(Math.atan2(q[k + 1] - q[1], q[k] - q[0]) - a)); if (turn < 1.95) o.push({ l, q, g: turn < .5 ? 4 : 1 }); }
      }
      if (!o.length) break; let g = this.u() * o.reduce((s, q) => s + q.g, 0), i = 0; while (i < o.length - 1 && (g -= o[i].g) > 0) i++; const { l, q } = o[i]; used.add(l); w = Math.min(w, l.w); low ||= l.low;
      for (let k = P.length ? 2 : 0; k < q.length; k += 2) { if (k) L += Math.hypot(q[k] - q[k - 2], q[k + 1] - q[k - 1]); P.push([q[k], q[k + 1]]); } const n = P.length; if (n > 1) a = Math.atan2(P[n - 1][1] - P[n - 2][1], P[n - 1][0] - P[n - 2][0]); [x, y] = P[n - 1]; if (low) break;
    }
    if (L < 20) return null; const p = [], push = (u, v) => { const n = p.length, z = low ? e.z : this.height(u, v, n ? p[n - 1] : e.z); p.push(u, v, z); }; push(...P[0]); for (let k = 1; k < P.length; k++) { const [u, v] = P[k - 1], [f, g] = P[k], m = Math.ceil(Math.hypot(f - u, g - v) / 6) || 1; for (let i = 1; i <= m; i++) push(u + (f - u) * i / m, v + (g - v) * i / m); }
    const n = p.length / 3, s = new Float32Array(n), lane = Math.max(1.3, w / 4); for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]); const r = { p, s, n, L: s[n - 1], k: this.keys++, one: true, v: 9, w, lanes: [lane], low, side: true }; return { r, back: false, s: 0, lane, turn: wrap(this.pose(r, false, 5, 0).a - e.a) };
  }
  // The next road, chosen on the way to the end of this one: straight on more often than not.
  choose(c) { const o = this.onward(c.r, c.back).filter((q) => !q.r.off); if (!o.length) return this.aside(c); const w = o.map((q) => (q.r.fast === c.r.fast ? 2 : 1) * (Math.abs(q.turn) < .5 ? 4 : 1)); let g = this.u() * w.reduce((a, b) => a + b, 0), i = 0; while (i < o.length - 1 && (g -= w[i]) > 0) i++; const q = o[i]; return { ...q, lane: q.r.lanes[Math.min(q.r.lanes.length - 1, Math.max(0, c.r.lanes.indexOf(c.lane)))] }; }
  // From the end of one road into the next on a curve that leaves and arrives in the direction of travel.
  steer(c, q) { const reach = Math.min(q.r.L - q.s - 1, 9 + 9 * Math.abs(q.turn)), e = this.pose(q.r, q.back, q.s + reach, q.lane), d = Math.hypot(e.x - c.x, e.y - c.y), h = d * .38; return { q, s: q.s + reach, e, P: [c.x, c.y, c.x + Math.cos(c.a) * h, c.y + Math.sin(c.a) * h, e.x - Math.cos(e.a) * h, e.y - Math.sin(e.a) * h, e.x, e.y], z: c.z, pit: c.p, u: 0, L: Math.max(1, d * (1 + .08 * q.turn * q.turn)) }; }
  move(c, dt, ahead) {
    const left = c.turn ? 1e9 : c.r.L - c.s; if (left < LOOK && c.next === undefined) c.next = this.choose(c);
    let v = c.r.v * c.pace, free = ahead; if (left < LOOK && c.next === null) free = Math.min(free, left + 3); const bend = c.turn ? c.turn.q.turn : c.next ? c.next.turn : 0, slow = Math.max(4.5, 13 - 9 * Math.abs(bend)); if (Math.abs(bend) > .35) v = Math.min(v, Math.sqrt(slow * slow + 2 * 1.8 * (c.turn ? 0 : left)));
    // cyclists: follow, or pass when the other lane is free
    let aside = 0, passing = false; if (this.riders?.length) { const free95 = this.clear(c, c.passing ? 45 : 95), cs = Math.cos(c.a), sn = Math.sin(c.a); for (const o of this.riders) { const dx = o.x - c.x, dy = o.y - c.y, u = dx * cs + dy * sn; if (u < -9 || u > 34) continue; const side = dx * sn - dy * cs, room = side + (c.off - c.lane) * -1, need = 2.1 - (side + c.off - c.lane); if (Math.abs(side) > 3 + Math.abs(c.off - c.lane)) continue; if (free95 && need > 0) { passing = true; aside = Math.max(aside, Math.min(3.2, need)); } else if (u > 0 && Math.abs(side) < 1.7) free = Math.min(free, u - 1); if (u > 0 && Math.abs(side) < 1.5) free = Math.min(free, u + 3); } } c.passing = passing;
    let hard = 7; this.riders?.forEach((o, i) => { const w = this.was[i]; if (!w) return; if (Math.abs(w.vx * Math.sin(c.a) - w.vy * Math.cos(c.a)) > 1.2) free = Math.min(free, this.yields(c, o, w.vx, w.vy, 2) + 4); const u = (o.x - c.x) * Math.cos(c.a) + (o.y - c.y) * Math.sin(c.a), q = (o.x - c.x) * Math.sin(c.a) - (o.y - c.y) * Math.cos(c.a); if (u > 0 && u < 9 && Math.abs(q) < 1.7) { hard = 14; if (u < 5.5) v = 0; } });
    // buses with a timetable do not wait for anybody: follow them, keep ahead of them, and let them cross
    if (this.blocks) for (const o of this.blocks) { const dx = o.x - c.x, dy = o.y - c.y; if (dx > 60 || dx < -60 || dy > 60 || dy < -60 || Math.abs(o.z - c.z) > 3) continue; const cs = Math.cos(c.a), sn = Math.sin(c.a), u = dx * cs + dy * sn, q = dx * sn - dy * cs; if (Math.cos(o.a - c.a) > .7) { if (Math.abs(q) < 2.4) { if (u > 0) free = Math.min(free, u - 3); else if (u > -32 && o.v > 1) v = Math.max(v, o.v * 1.1); } } else if (Math.abs(Math.sin(o.a - c.a)) > .45) free = Math.min(free, this.yields(c, o, Math.cos(o.a) * o.v, Math.sin(o.a) * o.v, 3.6) + 3); }
    // every car on side streets has a road of its own there, so it looks for the others by where they are
    const side = c.r.side || c.turn?.q.r.side; if (side) for (const o of this.cars) { const dx = o.x - c.x, dy = o.y - c.y; if (o === c || o.r === c.r || dx > 30 || dx < -30 || dy > 30 || dy < -30 || Math.abs(o.z - c.z) > 3 || Math.cos(o.a - c.a) < .5) continue; const cs = Math.cos(c.a), sn = Math.sin(c.a), u = dx * cs + dy * sn; if (Math.abs(dx * sn - dy * cs) < 2 && (u > 1 || u > -1 && o.n < c.n)) free = Math.min(free, u - (o.big ? 4 : 0)); }
    // at a crossing the car on the main road goes first, else the one that has been around longer
    if (c.turn || left < 40 || c.r.cross || side) for (const o of this.cars) { const dx = o.x - c.x, dy = o.y - c.y; if (o === c || dx > 45 || dx < -45 || dy > 45 || dy < -45 || Math.abs(o.z - c.z) > 3 || Math.abs(Math.sin(o.a - c.a)) < .45) continue; const first = !!o.r.fast === !!c.r.fast ? o.n < c.n : !!o.r.fast; if (first && c.wait < 4 && o.v > .5) free = Math.min(free, this.yields(c, o, Math.cos(o.a) * o.v, Math.sin(o.a) * o.v, 3.2) + 5); }
    v = Math.min(v, Math.max(0, (free - GAP - (c.big ? 4 : 0)) / 1.4)); c.v += Math.max(-hard * dt, Math.min(2.2 * dt, v - c.v)); c.wait = c.v < .3 ? (c.wait || 0) + dt : 0; const d = c.v * dt;
    if (c.turn) {
      const q = c.turn; q.u = Math.min(1, q.u + d / q.L); const t = q.u, m = 1 - t, P = q.P, B = (i) => m * m * m * P[i] + 3 * m * m * t * P[i + 2] + 3 * m * t * t * P[i + 4] + t * t * t * P[i + 6], D = (i) => m * m * (P[i + 2] - P[i]) + 2 * m * t * (P[i + 4] - P[i + 2]) + t * t * (P[i + 6] - P[i + 4]); c.x = B(0); c.y = B(1); c.z = q.z + (q.e.z - q.z) * t; c.p = q.pit + (q.e.p - q.pit) * t; c.a = Math.atan2(D(1), D(0)); if (t < 1) return; Object.assign(c, { r: q.q.r, back: q.q.back, lane: q.q.lane, off: q.q.lane, s: q.s, w: 0, turn: null, next: undefined }); return;
    }
    c.s = Math.min(c.r.L, c.s + d); if (c.next && c.s > c.r.L - .5) { c.turn = this.steer(c, c.next); return; }
    // a road that goes nowhere: pull over and stop
    const edge = c.next === null && left < 30 && c.r.w > 5 && !this.riders ? Math.max(c.lane, c.r.w / 2 - 1.05) : c.lane - aside, k = Math.min(1.5, .22 * c.v), w = Math.max(-k, Math.min(k, (edge - c.off) * 1.3)); c.w = Math.max(-k, Math.min(k, (c.w || 0) + Math.max(-2.5 * dt, Math.min(2.5 * dt, w - (c.w || 0))))); c.off += c.w * dt; const q = this.pose(c.r, c.back, c.s, c.off); q.a -= Math.atan2(c.w, Math.max(4, c.v)); Object.assign(c, q);
  }
  // Metres a car can go before it would meet something that crosses its way at that speed.
  yields(c, o, vx, vy, wide) {
    const cs = Math.cos(c.a), sn = Math.sin(c.a), dx = o.x - c.x, dy = o.y - c.y, v = Math.max(c.v, 1.5); for (let t = 0; t < 4.2; t += .35) { const px = dx + vx * t, py = dy + vy * t, u = px * cs + py * sn; if (u < 1.5 || u > 45 || Math.abs(px * sn - py * cs) > wide) continue; if ((u + 5) / v < t - .3 || (u - 5) / v > t + .8) continue; return u - 2; } return 1e9;
  }
  // Nobody comes the other way.
  clear(c, far) { if (this.blocks?.some((o) => { const dx = o.x - c.x, dy = o.y - c.y, u = dx * Math.cos(c.a) + dy * Math.sin(c.a); return Math.cos(o.a - c.a) < 0 && u > -8 && u < far && Math.abs(dx * Math.sin(c.a) - dy * Math.cos(c.a)) < 9; })) return false; if (c.r.one) return c.r.lanes.length < 2 ? !this.cars.some((o) => { const dx = o.x - c.x, dy = o.y - c.y, u = dx * Math.cos(c.a) + dy * Math.sin(c.a); return Math.cos(o.a - c.a) < -.3 && u > -8 && u < far && Math.abs(dx * Math.sin(c.a) - dy * Math.cos(c.a)) < 6; }) : !this.cars.some((o) => o !== c && o.r === c.r && o.lane !== c.lane && o.s > c.s - 25 && o.s < c.s + 25); const at = c.r.L - c.s; return !this.cars.some((o) => o.r === c.r && o.back !== c.back && !o.turn && o.s < at + 8 && o.s > at - far) && !this.cars.some((o) => o !== c && Math.abs(o.x - c.x - Math.cos(c.a) * 25) < 28 && Math.abs(o.y - c.y - Math.sin(c.a) * 25) < 28 && Math.cos(o.a - c.a) < -.3); }
  // riders: whom the cars must not touch, as { x, y }; blocks: other vehicles, as { x, y, z, a, v }
  update(t, eye, riders, blocks) {
    this.blocks = blocks?.length ? blocks : null;
    const cut = this.t === null || t < this.t || t - this.t > 3 || Math.hypot(eye.x - this.x, eye.y - this.y) > 400, dt = cut ? 0 : t - this.t; this.t = t; this.riders = riders; if (riders && dt > 0) this.was = riders.map((o, i) => { const w = this.was[i]; if (!w) return { x: o.x, y: o.y, vx: 0, vy: 0 }; const k = Math.min(1, dt * 6), f = Math.hypot(o.x - w.x, o.y - w.y) > 25 ? 0 : 1 / dt; return { x: o.x, y: o.y, vx: w.vx + ((o.x - w.x) * f - w.vx) * k, vy: w.vy + ((o.y - w.y) * f - w.vy) * k }; }); else if (!riders) this.was = []; if (cut) { for (const c of this.cars) this.free(c); this.cars = []; } if (cut || Math.hypot(eye.x - this.x, eye.y - this.y) > 40 || this.stale) { this.around(eye); this.stale = false; }
    for (let left = dt; left > 1e-6; left -= .05) this.step(Math.min(.05, left)); this.trade(eye, cut); return this.cars;
  }
  step(dt) {
    const L = new Map(); for (const c of this.cars) { const r = c.turn ? c.turn.q : c, k = r.r.k * 64 + r.back * 32 + r.r.lanes.indexOf(r.lane); let g = L.get(k); if (!g) L.set(k, g = []); g.push([c.turn ? c.turn.s - (1 - c.turn.u) * c.turn.L : c.s, c]); }
    for (const g of L.values()) g.sort((a, b) => a[0] - b[0]);
    const go = []; for (const g of L.values()) g.forEach(([s, c], i) => { let a = i + 1 < g.length ? g[i + 1][0] - s - (g[i + 1][1].big ? 4 : 0) : 1e9; if (c.next && !c.turn && c.r.L - c.s < LOOK) { const q = c.next, h = L.get(q.r.k * 64 + q.back * 32 + q.r.lanes.indexOf(q.lane)), f = h?.find(([z]) => z > q.s - 4); if (f) a = Math.min(a, c.r.L - c.s + f[0] - q.s); } go.push(c, a); });
    for (let i = 0; i < go.length; i += 2) this.move(go[i], dt, go[i + 1]);
  }
}
