// Flatøy in earlier years. Today's area is loaded first and then changed: later buildings left out, lost ones put back, the ground under later roads and
// quays restored, and that year's roads, bridges, trees and boats used. What changes in each year is written by pipeline/past.py, and the sources are in data/LICENSE.md.
import { join16, join32, cumsum } from "./data.js";
export const YEARS = [
  { year: 1931, about: "From a map surveyed 1926 to 1931. No bridges and no car ferry: fjord steamers and rowing boats.", old: true, kb: [138, 69, 130, 174] },
  { year: 1947, about: "From a map surveyed 1926 to 1931 and revised in 1947. M/F Torefjell takes cars through Hagelsundet, past Flatøy.", old: true, kb: [146, 72, 132, 174] },
  { year: 1984, about: "Bridges lead to Meland and Knarvik. Car ferries cross to Steinestø and Salhus on the Bergen side.", kb: [130, 297, 208, 182] },
  { year: 1996, about: "Two years after Nordhordlandsbrua, the bridge towards Bergen, took over from the ferries.", kb: [93, 304, 218, 184] },
];
const on = (a, i) => a[i >> 3] >> (7 - (i & 7)) & 1;
// Heights of the ground as it was, on a 2 m grid with gaps where nothing changed: metres at a point, or null.
function relief(P) {
  const m = P.meta.relief; if (!m) return null; const a = join16(P.z), [x0, , , y1] = m.box; for (let r = 0; r < m.h; r++) cumsum(a, r * m.w, (r + 1) * m.w);
  const at = (x, y) => { const u = (x - x0) / 2 - .5, v = (y1 - y) / 2 - .5, c = Math.floor(u), r = Math.floor(v); if (c < -1 || r < -1 || c >= m.w || r >= m.h) return null; let s = 0, w = 0; for (let k = 0; k < 4; k++) { const i = c + (k & 1), j = r + (k >> 1); if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue; const z = a[j * m.w + i]; if (z === -32768) continue; const q = (k & 1 ? u - c : 1 - u + c) * (k >> 1 ? v - r : 1 - v + r); s += z * q; w += q; } return w > .55 ? s / w / m.s : null; };
  return { a, m, at };
}
// The waterline where the ground was different, as [x, y, x, y] pieces: the .4 m level of the heights, evened out over a few metres. The sea is on the left, as in today's coastline.
function waterline({ a, m, at }) {
  const { w, h, s: k } = m, [x0, , , y1] = m.box; let f = new Float32Array(w * h).fill(NaN); for (let i = 0; i < f.length; i++) if (a[i] !== -32768) f[i] = Math.max(-1.2, Math.min(2, a[i] / k - .4));
  for (let turn = 0; turn < 2; turn++) { const g = f.slice(); for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) { const i = r * w + c; if (f[i] !== f[i]) continue; let t = 0, n = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const z = f[i + v * w + u]; if (z === z) { const q = (2 - Math.abs(u)) * (2 - Math.abs(v)); t += z * q; n += q; } } g[i] = t / n; } f = g; }
  const out = [], X = (c) => x0 + (c + .5) * 2, Y = (r) => y1 - (r + .5) * 2; for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
    const q = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([u, v]) => [u, v, f[v * w + u]]); if (q.some((e) => e[2] !== e[2])) continue; const cut = []; for (let j = 0; j < 4; j++) { const A = q[j], B = q[(j + 1) % 4]; if (A[2] > 0 === B[2] > 0) continue; const [E, F] = j < 2 ? [A, B] : [B, A], t = E[2] / (E[2] - F[2]); cut.push([X(E[0] + (F[0] - E[0]) * t), Y(E[1] + (F[1] - E[1]) * t), A[2] > 0]); }
    for (let j = 0; j + 1 < cut.length; j += 2) { const [A, B] = [cut[j], cut[j + 1]], mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, nx = B[1] - A[1], ny = A[0] - B[0], up = (at(mx + nx, my + ny) ?? -3) > (at(mx - nx, my - ny) ?? -3); out.push(up ? [A[0], A[1], B[0], B[1]] : [B[0], B[1], A[0], A[1]]); } }
  return out;
}
// The ground as drawn has few corners where it is flat today. Its triangles are halved wherever the ground was different, until no side there is longer than `side`, 5 m,
// or, where the ground bends as at the edge of a road, more than 13 cm off it.
// Whether a side is halved depends on that side alone, so the triangles on both sides of it still meet.
export function reshape(G, at, side = 5) {
  const P = G.P || join16(G.p), nv = P.length / 3, I = G.I || join32(G.i), out = [], N = [], ix = [], tiles = []; let v0 = 0, i0 = 0;
  for (const [l, ox, oy, oz, s, a0, vc, b0, ic, z0, z1] of G.meta.tiles) {
    if (at.only && !at.near(ox, oy)) { const cut = (A, k) => A.subarray(a0 + k * nv, a0 + k * nv + vc); out.push([0, 1, 2].map((k) => cut(P, k))); N.push([cut(G.n, 0), cut(G.n, 1)]); ix.push(I.subarray(b0, b0 + ic)); tiles.push([l, ox, oy, oz, s, v0, vc, i0, ic, z0, z1]); v0 += vc; i0 += ic; continue; }
    const X = [], Y = [], Z = [], nx = [], ny = [], own = [], H = (i) => at(X[i] * s + ox, Y[i] * s + oy); for (let i = 0; i < vc; i++) { X.push(P[a0 + i]); Y.push(P[a0 + nv + i]); Z.push(P[a0 + 2 * nv + i]); nx.push(G.n[a0 + i]); ny.push(G.n[a0 + nv + i]); own.push(H(i)); }
    let T = Array.from(cumsum(I.slice(b0, b0 + ic))); const mids = new Map(), split = new Map();
    const cut = (a, b) => { const k = a < b ? a * 4e6 + b : b * 4e6 + a; let d = split.get(k); if (d === undefined) { const dx = (X[a] - X[b]) * s, dy = (Y[a] - Y[b]) * s, L = Math.hypot(dx, dy); d = false; if (L <= side) { if (L > 1.8 && !at.only && at.near(ox, oy)) { const za = own[a] ?? Z[a] * s + oz, zb = own[b] ?? Z[b] * s + oz; for (let t = .25; !d && t < 1; t += .25) { const h = at(X[b] * s + dx * t + ox, Y[b] * s + dy * t + oy); d = h !== null && Math.abs(h - zb - (za - zb) * t) > .13; } } } else { d = own[a] !== null || own[b] !== null; for (let t = 3; !d && t < L; t += 3) d = at((X[b] * s + dx * t / L) + ox, (Y[b] * s + dy * t / L) + oy) !== null; } split.set(k, d); } return d; };
    const mid = (a, b) => { const k = a < b ? a * 4e6 + b : b * 4e6 + a; let i = mids.get(k); if (i === undefined) { mids.set(k, i = X.length); X.push(Math.round((X[a] + X[b]) / 2)); Y.push(Math.round((Y[a] + Y[b]) / 2)); Z.push(Math.round((Z[a] + Z[b]) / 2)); nx.push(Math.round((nx[a] + nx[b]) / 2)); ny.push(Math.round((ny[a] + ny[b]) / 2)); own.push(H(i)); } return i; };
    if (own.some((q) => q !== null) || at.near(ox, oy)) for (let turn = 0, more = true; more && turn < 9; turn++) { more = false; const R = []; for (let i = 0; i < T.length; i += 3) { let [a, b, c] = [T[i], T[i + 1], T[i + 2]], n = +cut(a, b) + cut(b, c) + cut(c, a); if (!n) { R.push(a, b, c); continue; } more = true; if (n === 3) { const d = mid(a, b), e = mid(b, c), f = mid(c, a); R.push(a, d, f, d, b, e, f, e, c, d, e, f); continue; } while (!cut(a, b) || n === 2 && !cut(b, c)) [a, b, c] = [b, c, a]; const d = mid(a, b); if (n === 1) { R.push(a, d, c, d, b, c); continue; } const e = mid(b, c); R.push(d, b, e, a, d, e, a, e, c); } T = R; }
    const n = X.length; for (let i = 0; i < n; i++) if (own[i] !== null) { const x = X[i] * s + ox, y = Y[i] * s + oy, h = own[i], e = (at(x + 2, y) ?? h) - (at(x - 2, y) ?? h), f = (at(x, y + 2) ?? h) - (at(x, y - 2) ?? h), L = Math.hypot(e / 4, f / 4, 1); Z[i] = Math.max(-32700, Math.min(32700, Math.round((h - oz) / s))); nx[i] = Math.round(-e / 4 / L * 127); ny[i] = Math.round(-f / 4 / L * 127); }
    out.push([X, Y, Z]); N.push([nx, ny]); for (let i = T.length - 1; i > 0; i--) T[i] -= T[i - 1]; ix.push(T); tiles.push([l, ox, oy, oz, s, v0, n, i0, T.length, Math.min(z0, -4), z1]); v0 += n; i0 += T.length;
  }
  const flat = (K, L, k) => { const a = new K(v0 * k); for (let q = 0, o = 0; q < k; q++) for (const t of L) { a.set(t[q], o); o += t[q].length; } return a; }, i = new Int32Array(i0); let o = 0; for (const t of ix) { i.set(t, o); o += t.length; }
  G.P = flat(Int16Array, out, 3); G.n = flat(Int8Array, N, 2); G.I = i; G.meta = { ...G.meta, tiles };
}
// Change the unpacked files of today's area (B buildings, G ground as drawn, H ground to walk on, tr trees, S everything else) into those of the year in P.
export function dated({ B, G, H, tr, S }, P) {
  B.drop = new Set(); for (let b = 0; b < B.zb.length; b++) if (!on(P.stand, b)) B.drop.add(b);
  H.solid = P.solid; if (P.land) H.land = P.land; const t = join16(tr.t), n = t.length / 6, L = []; for (let i = 0; i < n; i++) if (on(P.tree, i)) L.push(i); const R = relief(P), more = P.sown ? join16(P.sown) : [], a = more.length / 6, m = L.length + a, [ox, oy] = tr.meta.origin;
  tr.T = new Int16Array(m * 6); for (let k = 0; k < 6; k++) { L.forEach((i, j) => { tr.T[k * m + j] = t[k * n + i]; }); for (let i = 0; i < a; i++) tr.T[k * m + L.length + i] = more[k * a + i]; } if (R) for (let j = 0; j < L.length; j++) { const z = R.at(ox + tr.T[j] / 10, oy + tr.T[m + j] / 10); if (z !== null) tr.T[2 * m + j] = z * 20; }
  Object.assign(S, P.meta.scene); let after = () => {};
  if (R) {
    const [x0, y0, x1, y1] = R.m.box; R.at.near = (x, y) => x > x0 - 400 && x < x1 + 400 && y > y0 - 400 && y < y1 + 400; reshape(G, R.at);
    const C = G.coast, K = [], line = P.land ? waterline(R) : [], cells = new Set(line.flatMap(([a, b]) => [-1, 0, 1].flatMap((u) => [-1, 0, 1].map((v) => (Math.floor(a / 4) + u) + "," + (Math.floor(b / 4) + v))))), by = (x, y) => cells.has(Math.floor(x / 4) + "," + Math.floor(y / 4));
    for (let i = 0; i < C.length; i += 6) { const q = C.slice(i, i + 6), a = R.at(q[0], q[1]), b = R.at(q[3], q[4]); if (a !== null && (a < .3 || P.land && a > 3) || b !== null && (b < .3 || P.land && b > 3) || by((q[0] + q[3]) / 2, (q[1] + q[4]) / 2)) continue; if (a !== null) q[2] = a; if (b !== null) q[5] = b; K.push(...q); }
    for (const [a, b, c, d] of line) K.push(a, b, .8, c, d, .8); G.coast = new Float32Array(K);
    after = (ground) => { const m = ground.m.core, c0 = Math.round((x0 - m.box[0]) / 2), r0 = Math.round((m.box[3] - y1) / 2); for (let r = 0; r < R.m.h; r++) for (let c = 0; c < R.m.w; c++) { const z = R.a[r * R.m.w + c]; if (z !== -32768) ground.core[(r0 + r) * m.w + c0 + c] = z; } ground.fine = ground.fine.filter((_, i) => P.meta.fine.includes(i)); };
  }
  const X = P.meta.extra && { meta: { tiles: P.meta.extra } }; if (X) for (const k of ["p", "i", "b", "w", "wb", "zb", "zmin", "zt", "fh", "style", "wall", "roof"]) X[k] = P["x_" + k];
  return { more: X, after };
}
