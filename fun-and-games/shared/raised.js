// Raised kerbs. The ground of a block is one coarse sheet, so a step at the edge of the road needs a shape of its own: a strip along every kerb with a
// face, a top, and land that falls from the top back to the sheet. A worker makes the strips of a block of 1 km from its outlines (pipeline/edges.py of moco, pipeline/kerbs.py of bergen).
const join16 = (s) => { const n = s.length / 2, o = new Int16Array(n); for (let i = 0; i < n; i++) o[i] = s[i] | s[i + n] << 8; return o; };
// In metres: how high a kerb is and how wide its top, how far behind it the raised land ends, how wide an island can be to stay level from kerb to kerb,
// and over what length a kerb comes down beside a drive or a ramp.
export const RISE = .15; const TOP = .15, BACK = 5, FLAT = 10, FLARE = .9, STEP = 4, HALF = 500, CELL = 8, W = 130, SQ = 8, ROWS = 6, SUNK = .05;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// `E`: the outlines, with the road on their left. `ways`: [x, y, x, y, half the width] of every path and crossing; a kerb is level with the road where one crosses it.
// `at(x, y, o)` puts the height of the sheet and its slope into o; a height of NaN means that there is no sheet. A kerb without ground under it is left out, and land behind
// a kerb ends where the sheet does. Everything is in metres from the middle of the block.
export function raise(E, ways, at) {
  const P = join16(E.p), N = P.length / 2, X = new Float64Array(N), Y = new Float64Array(N), len = new Float32Array(N), rings = [], kerb = (i) => E.e[i >> 3] >> 7 - (i & 7) & 1; let x = 0, y = 0, o = 0;
  for (let i = 0; i < N; i++) { X[i] = (x += P[i]) / 32; Y[i] = (y += P[i + N]) / 32; }
  // ---- which pieces of outline are near a place ----
  const head = new Int32Array(W * W).fill(-1), next = [], item = [], seen = new Int32Array(N).fill(-1); let stamp = 0;
  const cells = (ax, ay, bx, by, f) => { const q = (v) => clamp(Math.floor((v + W * CELL / 2) / CELL), 0, W - 1), u = bx - ax, v = by - ay, l = u * u + v * v || 1; for (let r = q(Math.min(ay, by)); r <= q(Math.max(ay, by)); r++) for (let c = q(Math.min(ax, bx)); c <= q(Math.max(ax, bx)); c++) { const mx = (c + .5 - W / 2) * CELL - ax, my = (r + .5 - W / 2) * CELL - ay, t = clamp((mx * u + my * v) / l); if (Math.hypot(mx - u * t, my - v * t) < CELL * .71 + .1) f(r * W + c); } };
  for (let l = 0; l < E.n.length; l++) { const n = E.n[l]; if (!E.k[l]) { rings.push([o, n - 1]); for (let i = o; i < o + n - 1; i++) { len[i] = Math.hypot(X[i + 1] - X[i], Y[i + 1] - Y[i]); cells(X[i], Y[i], X[i + 1], Y[i + 1], (c) => { item.push(i); next.push(head[c]); head[c] = item.length - 1; }); } } o += n; }
  // Calls f(piece, how far along a-b, how far along the piece) for all pieces that a line from a to b crosses.
  const cross = (ax, ay, bx, by, f) => { stamp++; const u = bx - ax, v = by - ay; cells(ax, ay, bx, by, (c) => { for (let k = head[c]; k >= 0; k = next[k]) { const i = item[k]; if (seen[i] === stamp) continue; seen[i] = stamp; const p = X[i + 1] - X[i], q = Y[i + 1] - Y[i], d = u * q - v * p; if (!d) continue; const dx = X[i] - ax, dy = Y[i] - ay, t = (dx * q - dy * p) / d, s = (dx * v - dy * u) / d; if (t >= 0 && t <= 1 && s >= 0 && s <= 1) f(i, t, s, Math.abs(d) / (Math.hypot(u, v) * len[i] || 1)); } }); };

  // ---- the kerbs: runs of pieces, and where each comes down ----
  const runs = [], run = new Array(N), from = new Float32Array(N), edge = (i) => Math.max(Math.abs(X[i]), Math.abs(Y[i])) > HALF - .07;     // at the edge of a block a kerb goes on in the next one
  for (const [o, m] of rings) {
    const round = m > 2 && X[o] === X[o + m] && Y[o] === Y[o + m]; let a = 0; if (round) while (a < m && kerb(o + a)) a++; const whole = round && a === m; if (whole) a = 0;
    for (let q = 0; q < m;) { if (!kerb(o + (a + q) % m)) { q++; continue; } const r = { p: [], s: [0], dips: [], whole }; for (; q < m && kerb(o + (a + q) % m); q++) { const i = o + (a + q) % m; if (!len[i]) continue; run[i] = r; from[i] = r.s.at(-1); r.p.push(i); r.s.push(from[i] + len[i]); } r.L = r.s.at(-1); if (r.p.length && r.L > .5) { r.a = !whole && !edge(r.p[0]); r.b = !whole && !edge(r.p.at(-1) + 1); runs.push(r); } else for (const i of r.p) run[i] = undefined; }
  }
  for (const [ax, ay, bx, by, w] of ways) cross(ax, ay, bx, by, (i, t, s, sin) => { if (run[i] && sin > .35) run[i].dips.push([from[i] + s * len[i], w]); });
  const up = (r, s) => { let h = 1; if (r.a) h = Math.min(h, s / FLARE); if (r.b) h = Math.min(h, (r.L - s) / FLARE); for (const [c, w] of r.dips) { let d = Math.abs(s - c); if (r.whole) d = Math.min(d, r.L - d); h = Math.min(h, (d - w) / FLARE); } return clamp(h) * RISE; };

  // ---- the strips: six points across at every step along a kerb ----
  const V = [], S = [], g = { z: 0, x: 0, y: 0 }; let lo = 1e9, hi = -1e9;
  for (const r of runs) {
    const m = r.p.length, dir = (k) => { const i = r.p[k], l = len[i]; return [(Y[i + 1] - Y[i]) / l, -(X[i + 1] - X[i]) / l]; }, at0 = r.s.slice(); for (const s of [r.a && FLARE, r.b && r.L - FLARE, ...r.dips.flatMap(([c, w]) => [c - w - FLARE, c - w, c + w, c + w + FLARE])]) if (s > .05 && s < r.L - .05) at0.push(s); at0.sort((a, b) => a - b);
    const stops = []; for (const s of at0) { const e = stops.at(-1); if (e !== undefined) { if (s - e < .04 && s < r.L) continue; const n = Math.ceil((s - e) / STEP); for (let k = 1; k < n; k++) stops.push(e + (s - e) * k / n); } stops.push(s); }
    let k = 0, prev = -1, first = -1; for (const s of stops) {
      while (k < m - 1 && s >= r.s[k + 1] - 1e-4) k++; const i = r.p[k], t = clamp((s - r.s[k]) / len[i]), px = X[i] + (X[i + 1] - X[i]) * t, py = Y[i] + (Y[i + 1] - Y[i]) * t; let [u, v] = dir(k), wide = 1; const j = s - r.s[k] < .04 ? k ? k - 1 : r.whole ? m - 1 : -1 : r.s[k + 1] - s < .04 ? k < m - 1 ? k + 1 : r.whole ? 0 : -1 : -1;
      if (j >= 0) { const [a, b] = dir(j), p = u + a, q = v + b, l = Math.hypot(p, q); if (l > .2) { u = p / l; v = q / l; wide = Math.min(1.5, 2 / l); } }
      // how much land lies behind this place before the next road, drive or car park, and whether that begins with a kerb as well
      const h = up(r, s); let end = 1e9, there = 0; cross(px + u * .06, py + v * .06, px + u * FLAT, py + v * FLAT, (q, t, w) => { const d = .06 + t * (FLAT - .06); if (d < end) { end = d; there = run[q] ? up(run[q], from[q] + w * len[q]) : 0; } });
      const level = end < 1e9 && there > 0, rim = Math.min(u ? ((u > 0 ? HALF : -HALF) - px) / u : 1e9, v ? ((v > 0 ? HALF : -HALF) - py) / v : 1e9), back = Math.max(.02, Math.min(level ? end : Math.min(BACK, end), rim)), top = Math.min(TOP, back / 2), last = level && rim > end ? Math.max(0, there - .012) : -.03, n = V.length / 9;
      for (let q = 0; q < ROWS; q++) {
        const f = q < 3 ? 0 : [.3, .65, 1][q - 3], w = q < 3 ? wide : 1; let e = q < 2 ? 0 : top + (back - top) * f, a = px + u * e * w, b = py + v * e * w, up = q ? h + (last - h) * f : -SUNK; if (q !== 1) at(a, b, g);
        if (g.z !== g.z) { if (!q) break; const o = V.length - 9; [a, b, g.z, e, g.x, g.y] = V.slice(o, o + 6); up = q < ROWS - 1 ? V[o + 8] : -.03; } V.push(a, b, g.z, e, g.x, g.y, u, v, up); lo = Math.min(lo, g.z); hi = Math.max(hi, g.z);
      }
      if (V.length / 9 === n) { prev = -1; continue; } if (prev >= 0) S.push(prev, n); prev = n; if (s === stops[0]) first = n;
    }
    if (r.whole && prev >= 0 && first >= 0) S.push(prev, first);
  }
  if (!S.length) return null; const n = V.length / 9, mid = Math.round((lo + hi) / 2), p = new Int16Array(n * 4), nr = new Int16Array(n * 4), up8 = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const [x, y, z, e, a, b, u, v, h] = V.slice(i * 9, i * 9 + 9); p.set([x * 64, y * 64, (z - mid) * 128, e * 1000].map(Math.round), i * 4); nr.set([a, b, u, v].map((q) => Math.round(clamp(q, -1, 1) * 32767)), i * 4); up8[i * 4] = Math.round((h + SUNK) * 1000); up8[i * 4 + 1] = i % ROWS ? 255 : 0; }
  // Steps are sorted by squares of 125 m, so that only those near the camera are drawn.
  const steps = S.length / 2, of = new Uint8Array(steps), sq = new Uint32Array(SQ * SQ + 1); for (let i = 0; i < steps; i++) { const a = S[2 * i] * 9, b = S[2 * i + 1] * 9, c = (d) => clamp(Math.floor(((V[a + d] + V[b + d]) / 2 + HALF) / (2 * HALF / SQ)), 0, SQ - 1); of[i] = c(1) * SQ + c(0); sq[of[i] + 1]++; }
  for (let i = 0; i < SQ * SQ; i++) sq[i + 1] += sq[i]; const put = sq.slice(), each = (ROWS - 1) * 6, ix = new (n < 65536 ? Uint16Array : Uint32Array)(steps * each);
  for (let i = 0; i < steps; i++) { let k = put[of[i]]++ * each; const a = S[2 * i], b = S[2 * i + 1]; for (let q = 0; q < ROWS - 1; q++) { ix[k++] = a + q; ix[k++] = a + q + 1; ix[k++] = b + q; ix[k++] = b + q; ix[k++] = a + q + 1; ix[k++] = b + q + 1; } }
  return { p, nr, up: up8, ix, sq, mid, each, km: runs.reduce((s, r) => s + r.L, 0) / 1000 };
}
// Calls f(first square, last square) for each row of squares within r metres of a place.
export function squares(x, y, r, f) { const q = (v) => Math.floor((v + HALF) / (2 * HALF / SQ)), a = Math.max(0, q(x - r)), b = Math.min(SQ - 1, q(x + r)); if (a <= b) for (let c = Math.max(0, q(y - r)); c <= Math.min(SQ - 1, q(y + r)); c++) f(c * SQ + a, c * SQ + b); }
// How far the strips lift someone at a place above the sheet: nothing on the road, a kerb's height just behind the kerb.
export function lift(K, x, y) {
  const { p, up, ix, sq, each } = K, u = x * 64, v = y * 64; let best = (FLAT * 64) ** 2, a = -1, b, t, side = 0;
  squares(x, y, FLAT, (s0, s1) => { for (let i = sq[s0] * each; i < sq[s1 + 1] * each; i += each) { const c = ix[i] * 4, d = ix[i + 2] * 4, dx = p[d] - p[c], dy = p[d + 1] - p[c + 1], ex = u - p[c], ey = v - p[c + 1], q = clamp((ex * dx + ey * dy) / (dx * dx + dy * dy || 1)), fx = ex - dx * q, fy = ey - dy * q, l = fx * fx + fy * fy; if (l < best) { best = l; a = c / 4; b = d / 4; t = q; side = q > 0 && q < 1 ? dy * fx - dx * fy : fx * K.nr[(q ? d : c) + 2] + fy * K.nr[(q ? d : c) + 3]; } } });
  if (a < 0 || side <= 0) return 0; const e = Math.sqrt(best) / 64 * 1000, h = (i) => { for (let q = 2; q < ROWS; q++) { const e1 = p[(i + q) * 4 + 3], e0 = p[(i + q - 1) * 4 + 3]; if (e <= e1) return up[(i + q - 1) * 4] + (up[(i + q) * 4] - up[(i + q - 1) * 4]) * (e - e0) / (e1 - e0 || 1); } return 0; };
  return Math.max(0, (h(a) + (h(b) - h(a)) * t) / 1000 - SUNK);
}
