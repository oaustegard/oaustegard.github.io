// Worker: fetches one 1 km block written by pipeline/cells.py and turns it into vertex arrays, textures and lookup grids.
// Positions are in 1/32 m from the middle of the cell, heights in 1/32 m from 480 m above the sea.
import Delaunator from "../vendor/delaunator.js";
import { unpack, join16, join32, cumsum } from "./data.js";
import { raise } from "../../shared/raised.js";
const Q = 32, Z0 = 480, C = 1000, H = C / 2 * Q, G = 401, STEP = 80, SEA = (-60 - Z0) * Q;     // height grid: 401 x 401 points, 2.5 m apart; SEA marks a place without a height
const sq = (v) => (v / 255) ** 2, hash = (a, b) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const image = (a, width) => createImageBitmap(a instanceof Blob ? a : new Blob([a], { type: "image/webp" }), { colorSpaceConversion: "none", premultiplyAlpha: "none", ...(width ? { resizeWidth: width, resizeHeight: width, resizeQuality: "medium" } : {}) });

// Which of the triangles lie on land: all that touch a point inside it, and those between outline points whose middle is inside the outline.
export function onLand(tri, X, no, rings) {
  const E = []; let k = 0; for (const n of rings) { for (let i = 0; i < n; i++) { const a = k + i, b = k + (i + 1) % n; if (X[a * 2 + 1] !== X[b * 2 + 1]) E.push(X[a * 2], X[a * 2 + 1], X[b * 2], X[b * 2 + 1]); } k += n; }
  const out = new Uint32Array(tri.length); let m = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i], b = tri[i + 1], c = tri[i + 2]; if (Math.abs((X[b * 2] - X[a * 2]) * (X[c * 2 + 1] - X[a * 2 + 1]) - (X[b * 2 + 1] - X[a * 2 + 1]) * (X[c * 2] - X[a * 2])) < 1) continue;
    if (a < no && b < no && c < no) { const x = (X[a * 2] + X[b * 2] + X[c * 2]) / 3, y = (X[a * 2 + 1] + X[b * 2 + 1] + X[c * 2 + 1]) / 3; let q = false; for (let e = 0; e < E.length; e += 4) if (E[e + 1] > y !== E[e + 3] > y && x < E[e] + (E[e + 2] - E[e]) * (y - E[e + 1]) / (E[e + 3] - E[e + 1])) q = !q; if (!q) continue; }
    out[m++] = a; out[m++] = c; out[m++] = b;      // anticlockwise seen from above
  }
  return out.subarray(0, m);
}
// Calls f(column, row, index, weights) for every grid point in a triangle; coordinates are already in grid units.
function raster(x0, y0, x1, y1, x2, y2, n, f) {
  const A = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0); if (Math.abs(A) < 1e-9) return; const c0 = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 1e-6)), c1 = Math.min(n - 1, Math.floor(Math.max(x0, x1, x2) + 1e-6)), r0 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 1e-6)), r1 = Math.min(n - 1, Math.floor(Math.max(y0, y1, y2) + 1e-6));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const u = ((c - x0) * (y2 - y0) - (r - y0) * (x2 - x0)) / A, v = ((x1 - x0) * (r - y0) - (y1 - y0) * (c - x0)) / A; if (u > -1e-5 && v > -1e-5 && u + v < 1.00001) f(c, r, u, v); }
}
export function outline(D) {
  const O = join32(D.o), no = O.length / 3, V = join16(D.v), ni = V.length / 3, X = new Float64Array(2 * (no + ni)), Z = new Float64Array(no + ni); let k = 0;
  for (const n of D.on) { let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++, k++) { X[2 * k] = x += O[k]; X[2 * k + 1] = y += O[k + no]; Z[k] = z += O[k + 2 * no]; } }
  let x = 0, y = 0, z = 0; for (let i = 0; i < ni; i++) { X[2 * (no + i)] = (x += V[i]) * 8; X[2 * (no + i) + 1] = (y += V[i + ni]) * 8; Z[no + i] = (z += V[i + 2 * ni]) * 2; }
  return { X, Z, no, ni };
}
// The sheet of the ground: its points, its triangles, and the direction it faces at each point.
function surface(D) {
  const { X, Z, no, ni } = outline(D), n = no + ni, all = new Delaunator(X), tri = onLand(all.triangles, X, no, D.on), N = new Float32Array(n * 3), nr = new Int8Array(n * 2);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i], b = tri[i + 1], c = tri[i + 2], ax = X[a * 2], ay = X[a * 2 + 1], bx = X[b * 2], by = X[b * 2 + 1], cx = X[c * 2], cy = X[c * 2 + 1], za = Z[a], zb = Z[b] - za, zc = Z[c] - za, x = (by - ay) * zc - zb * (cy - ay), y = zb * (cx - ax) - (bx - ax) * zc, z = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    for (const q of [a, b, c]) { N[q * 3] += x; N[q * 3 + 1] += y; N[q * 3 + 2] += z; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; nr[i * 2] = N[i * 3] / l * 127; nr[i * 2 + 1] = N[i * 3 + 1] / l * 127; } return { X, Z, no, n, all, tri, nr };
}
// Reads the sheet at any place, in metres from the middle of the block: walks from triangle to triangle, starting where the last answer was.
export function probe({ X, Z, nr, all }) {
  const T = all.triangles, E = all.halfedges, side = (a, b, x, y) => (X[b * 2] - X[a * 2]) * (y - X[a * 2 + 1]) - (X[b * 2 + 1] - X[a * 2 + 1]) * (x - X[a * 2]), way = Math.sign(side(T[0], T[1], X[T[2] * 2], X[T[2] * 2 + 1])) || 1; let t = 0;
  return (x, y, o) => {
    x = Math.max(-H + 1, Math.min(H - 1, x * Q)); y = Math.max(-H + 1, Math.min(H - 1, y * Q)); for (let k = 0; k < 5000; k++) { let go = -1; for (let e = 0; e < 3; e++) if (side(T[t + e], T[t + (e + 1) % 3], x, y) * way < 0 && E[t + e] >= 0) { go = E[t + e]; break; } if (go < 0) break; t = go - go % 3; }
    const a = T[t], b = T[t + 1], c = T[t + 2], A = side(a, b, X[c * 2], X[c * 2 + 1]) || 1, u = Math.max(0, side(b, c, x, y) / A), v = Math.max(0, side(c, a, x, y) / A), w = Math.max(0, side(a, b, x, y) / A), s = u + v + w || 1, mix = (f) => (f(a) * u + f(b) * v + f(c) * w) / s; o.z = mix((i) => Z[i]) / Q + Z0; o.x = mix((i) => nr[i * 2]) / 127; o.y = mix((i) => nr[i * 2 + 1]) / 127;
  };
}
function ground(D) {
  const { X, Z, no, n, tri, nr: flat } = surface(D), nt = tri.length, extra = no * 2 * 2;
  const p = new Int16Array((n + extra) * 4), nr = new Int8Array((n + extra) * 4), ix = new Uint32Array(nt + no * 6), hg = new Int16Array(G * G).fill(SEA); ix.set(tri);
  for (let i = 0; i < n; i++) { p[i * 4] = Math.max(-H, Math.min(H, X[i * 2])); p[i * 4 + 1] = Math.max(-H, Math.min(H, X[i * 2 + 1])); p[i * 4 + 2] = Z[i]; nr[i * 4] = flat[i * 2]; nr[i * 4 + 1] = flat[i * 2 + 1]; }
  for (let i = 0; i < nt; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], za = Z[a], zb = Z[b] - za, zc = Z[c] - za; raster((X[a * 2] + H) / STEP, (X[a * 2 + 1] + H) / STEP, (X[b * 2] + H) / STEP, (X[b * 2 + 1] + H) / STEP, (X[c * 2] + H) / STEP, (X[c * 2 + 1] + H) / STEP, G, (c, r, u, v) => { hg[r * G + c] = za + zb * u + zc * v; }); }
  // Along the borders a narrow strip hangs down behind the neighbour, against hairline gaps.
  let v = n, t = nt, k = 0; for (const m of D.on) { for (let i = 0; i < m; i++) { const a = k + i, b = k + (i + 1) % m, dx = X[b * 2] - X[a * 2], dy = X[b * 2 + 1] - X[a * 2 + 1], L = Math.hypot(dx, dy); if (L < .5) continue; const q = v; for (const e of [a, b]) for (const low of [0, 1]) { p[v * 4] = p[e * 4]; p[v * 4 + 1] = p[e * 4 + 1]; p[v * 4 + 2] = low ? Z[e] - 2 * Q : Z[e]; nr[v * 4] = nr[e * 4]; nr[v * 4 + 1] = nr[e * 4 + 1]; v++; } ix[t++] = q; ix[t++] = q + 1; ix[t++] = q + 3; ix[t++] = q; ix[t++] = q + 3; ix[t++] = q + 2; } k += m; }
  return { p: p.slice(0, v * 4), nr: nr.slice(0, v * 4), ix: v < 65536 ? new Uint16Array(ix.subarray(0, t)) : ix.slice(0, t), hg, tris: t / 3 };
}
// Height of the ground from its grid; beside water only the points on land count.
export function heightAt(hg, x, y) { const u = Math.max(0, Math.min(399.999, (x + H) / STEP)), v = Math.max(0, Math.min(399.999, (y + H) / STEP)), c = u | 0, r = v | 0, f = u - c, g = v - r, i = r * G + c; let s = 0, w = 0; for (const [z, k] of [[hg[i], (1 - f) * (1 - g)], [hg[i + 1], f * (1 - g)], [hg[i + G], (1 - f) * g], [hg[i + G + 1], f * g]]) if (z > SEA) { s += z * (k + 1e-6); w += k + 1e-6; } return w ? s / w : SEA; }

const FLOOR = [2.75, 3.5, 3.45, 4.5, 6, 3];
function houses(D) {
  if (!D.hv) return null; const gone = new Set(D.meta.gone || []);      // landmarks.js draws these; they still stand in the way
  const V = join16(D.hv), nv = V.length / 3, nb = D.hn.length / 3, zb = join16(D.hz), rows = Math.ceil(nb / 512), bt = new Float32Array(2048 * rows * 4), P = new Int16Array(nv * 4), N = new Float32Array(nv * 3), tall = new Int16Array(125 * 125).fill(SEA), solid = new Uint8Array(C * C / 8);
  let nw = 0, nf = 0; for (let b = 0; b < nb; b++) { nw += D.hn[nb + b]; nf += D.hn[2 * nb + b]; }
  const ri = new Uint32Array(nf * 3), wp = new Int16Array(nw * 16), wf = new Int16Array(nw * 16), wn = new Int8Array(nw * 16), wi = new Uint32Array(nw * 6); let v = 0, w = 0, f = 0, m = 0, sx = 0, sy = 0, rt = 0, wt = 0;
  for (let b = 0; b < nb; b++) {
    const n = D.hn[b], k = D.hn[nb + b], t = D.hn[2 * nb + b], z0 = zb[b] / 16, st = D.hc[b]; let x = sx, y = sy, z = 0, top = 0;
    for (let i = 0; i < n; i++) { if (i) { x += V[v + i]; y += V[v + i + nv]; } else { sx = x = (x + V[v]) << 16 >> 16; sy = y = (y + V[v + nv]) << 16 >> 16; } z += V[v + i + 2 * nv]; const o = (v + i) * 4, h = (z0 + z / 16 - Z0) * Q; P[o] = Math.max(-32700, Math.min(32700, x)); P[o + 1] = Math.max(-32700, Math.min(32700, y)); P[o + 2] = h; P[o + 3] = b; top = Math.max(top, z / 16); const c = Math.floor((x + H) / 256), r = Math.floor((y + H) / 256); if (c >= 0 && r >= 0 && c < 125 && r < 125) tall[r * 125 + c] = Math.max(tall[r * 125 + c], h); }
    const o = (Math.floor(b / 512) * 512 + b % 512) * 16; for (let q = 0; q < 3; q++) { bt[o + q] = sq(D.hc[(1 + q) * nb + b]); bt[o + 4 + q] = sq(D.hc[(4 + q) * nb + b]); } const low = z0 - D.hb[b] / 8; bt[o + 3] = st; bt[o + 7] = (b * .61803399) % 1; bt[o + 8] = z0; bt[o + 9] = low; bt[o + 10] = z0 + top; bt[o + 11] = FLOOR[st]; if (D.hx) { const e = (q) => D.hx[q * nb + b]; bt[o + 12] = e(0); bt[o + 13] = e(2) * 65536 + e(3) * 256 + e(4); bt[o + 14] = e(5) / 255 * 6.28319; bt[o + 15] = e(6) * 256 + e(7); if (e(1)) bt[o + 11] = e(1) / 50; }
    {
      for (let i = 0; i < t; i++) {
        let a = v + D.hf[f + i], e = v + D.hf[f + t + i], c = v + D.hf[f + 2 * t + i]; const [A, B, K] = [a * 4, e * 4, c * 4], x1 = P[B] - P[A], y1 = P[B + 1] - P[A + 1], z1 = P[B + 2] - P[A + 2], x2 = P[K] - P[A], y2 = P[K + 1] - P[A + 1], z2 = P[K + 2] - P[A + 2]; let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; } for (const q of [a, e, c]) { N[q * 3] += nx; N[q * 3 + 1] += ny; N[q * 3 + 2] += nz; } if (!gone.has(b)) { ri[rt++] = a; ri[rt++] = e; ri[rt++] = c; }
        raster((P[A] + H) / Q - .5, (P[A + 1] + H) / Q - .5, (P[B] + H) / Q - .5, (P[B + 1] + H) / Q - .5, (P[K] + H) / Q - .5, (P[K + 1] + H) / Q - .5, C, (c, r) => { const q = r * C + c; solid[q >> 3] |= 128 >> (q & 7); });
      }
      if (!gone.has(b)) { const next = new Uint16Array(k), len = new Float32Array(k), u0 = new Float32Array(k), tot = new Float32Array(k); let ring = 0; for (let i = 0; i < k; i++) { if (D.hk[m + i] & 2) ring = i; next[i] = i + 1 < k && !(D.hk[m + i + 1] & 2) ? i + 1 : ring; len[i] = Math.hypot(P[(v + next[i]) * 4] - P[(v + i) * 4], P[(v + next[i]) * 4 + 1] - P[(v + i) * 4 + 1]); }
      for (let i = 0; i < k;) { let j = i, s = 0; do { u0[j] = s; s += len[j++]; } while (j < k && !D.hk[m + j]); for (let q = i; q < j; q++) tot[q] = s; i = j; }
      const bot = Math.max(-32700, (low - Z0) * Q); for (let i = 0; i < k; i++) { const a = (v + i) * 4, c = (v + next[i]) * 4, L = len[i] || 1, x0 = P[a], y0 = P[a + 1], t0 = P[a + 2], x1 = P[c], y1 = P[c + 1], t1 = P[c + 2], sl = Math.max(-8, Math.min(8, (t1 - t0) / L)) * 3000, nx = (y1 - y0) / L * 127, ny = -(x1 - x0) / L * 127; [[x0, y0, bot, u0[i], t0], [x1, y1, bot, u0[i] + L, t1], [x1, y1, t1, u0[i] + L, t1], [x0, y0, t0, u0[i], t0]].forEach(([X, Y, Z, u, T], j) => { const q = (w * 4 + j) * 4; wp[q] = X; wp[q + 1] = Y; wp[q + 2] = Z; wp[q + 3] = b; wf[q] = Math.min(32000, u); wf[q + 1] = Math.min(32000, tot[i]); wf[q + 2] = T; wf[q + 3] = sl; wn[q] = nx; wn[q + 1] = ny; }); const q = w * 4; wi[wt++] = q; wi[wt++] = q + 1; wi[wt++] = q + 2; wi[wt++] = q; wi[wt++] = q + 2; wi[wt++] = q + 3; w++; } }
    }
    v += n; f += 3 * t; m += k;
  }
  const rn = new Int8Array(nv * 4); for (let i = 0; i < nv; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) rn[i * 4 + k] = N[i * 3 + k] / l * 127; }
  const small = (a, n, top) => top < 65536 ? new Uint16Array(a.subarray(0, n)) : a.slice(0, n);
  return { n: nb, rows, bt, rp: P, rn, ri: small(ri, rt, nv), wp: wp.slice(0, w * 16), wf: wf.slice(0, w * 16), wn: wn.slice(0, w * 16), wi: small(wi, wt, w * 4), tall, solid };
}

// Trees in 16 squares of 250 m, each in random order, so that a square can be thinned out by drawing only its first part.
const T = 160, CELL = 200;   // squares along a side, and their size in 1/32 m
function trees(D, hg, i0, j0) {
  const t = D.t, n = T * T, B = Array.from({ length: 16 }, () => []), cover = new Uint8Array(n * 4); let s = 0;
  for (let r = 0; r < T; r++) for (let c = 0; c < T; c++) {
    const i = r * T + c; let k = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (t[Math.max(0, Math.min(T - 1, r + a)) * T + Math.max(0, Math.min(T - 1, c + b))]) k++; const dense = k > 4; cover[i * 4 + 1] = dense ? 255 : 0; cover[i * 4 + 2] = k > 6 ? 205 : dense ? 228 : 250; cover[i * 4 + 3] = 255;
    if (!t[i]) continue; const a = hash(i0 * 8191 + c, j0 * 131071 + r), b = hash(r + 77, c + i0), q = dense ? -1 : D.ts[s++], fx = dense ? a : ((q & 7) + .5) / 8, fy = dense ? b : ((q >> 3) + .5) / 8, x = (c + fx) * CELL - H, y = H - (r + fy) * CELL, h = t[i] & 63, kind = t[i] >> 6; B[Math.min(3, (y + H) / 8000 | 0) * 4 + Math.min(3, (x + H) / 8000 | 0)].push([x, y, heightAt(hg, x, y), h * (.94 + .12 * b) * Q, kind, (a * 7.13 + b) % 1]);
  }
  const N = B.reduce((m, b) => m + b.length, 0), A = new Int16Array(N * 4), K = new Uint8Array(N * 4), at = [0]; let o = 0;
  for (const b of B) { b.sort((p, q) => hash(p[0], p[1]) - hash(q[0], q[1])); b.forEach((q, k) => { A.set(q.slice(0, 4), o * 4); const h = q[3] / Q; K[o * 4] = Math.min(255, (q[4] === 1 ? 1.1 + h * .15 : 1.3 + h * .19) * 20); K[o * 4 + 1] = q[4]; K[o * 4 + 2] = q[5] * 255; K[o * 4 + 3] = k / b.length * 255; o++; }); at.push(o); }
  return { A, K, at, cover, n: N };
}
// Doors with their steps, porches, garage doors and chimneys of the houses whose records are known: boxes, each a matrix and a colour. Brick chimneys go into a list of their own.
const DOORS = [[.2, .025, .02], [.02, .02, .022], [.03, .07, .045], [.03, .055, .12], [.7, .69, .65], [.17, .085, .04]], WHITE = [.72, .71, .68], STONE = [.36, .35, .32], GARAGE = [[.7, .69, .65], [.48, .42, .33], [.3, .31, .31]];
function kit(D, hg) {
  if (!D.hq) return null; const V = join16(D.hq), n = V.length / 8, ox = D.meta.cell[0] * C + C / 2, oy = D.meta.cell[1] * C + C / 2, box = [], brick = [];
  for (let i = 0; i < n; i++) {
    const [k, X, Y, Zb, A, a, b, c] = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => V[q * n + i]), x = X / Q, y = Y / Q, z = Zb / 16, t = (A + 16000) / 5000, u = [Math.cos(t), Math.sin(t)], v = [-u[1], u[0]], next = i + 1 < n && V[i + 1] === 1 ? [5, 6, 7].map((q) => V[q * n + i + 1] / 100) : null;
    // a box: middle along the wall, distance from the wall, foot; then width, depth and height
    const put = (l, d, h, sx, sy, sz, col, to = box) => { if (sz > .01) to.push([u[0] * sx, u[1] * sx, 0, 0, v[0] * sy, v[1] * sy, 0, 0, 0, 0, sz, 0, ox + x + u[0] * l + v[0] * d, oy + y + u[1] * l + v[1] * d, h, 1, ...col, 0]); };
    const land = (l, d) => { const h = heightAt(hg, (x + u[0] * l + v[0] * d) * Q, (y + u[1] * l + v[1] * d) * Q); return h > SEA + 1 ? h / Q + Z0 : z; };
    if (k === 0) {
      const g = land(0, 1.2), s = Math.max(z + .4, g + .12), deep = next ? next[1] : 1.15; put(0, 0, s - .06, 1.32, .06, 2.4, WHITE); put(0, 0, s, .96, .1, 2.08, DOORS[a / 100 % 6 | 0]); put(.36, .1, s + 1, .06, .04, .06, [.5, .4, .15]);
      if (!next) put(0, 0, g - .5, 1.6, deep, s - g + .5, STONE); for (let q = 1, h = s - .18; q < 7 && h > land(0, deep + q * .3) + .04; q++, h -= .18) put(0, deep, h - 1, 1.35, q * .3, 1, STONE);
    } else if (k === 1) {
      const w = a / 100, d = b / 100, s = Math.max(z + .4, land(0, 1.2) + .12), top = Math.max(z + c / 100, s + 2.25), m = w > 3.8 ? 4 : 2; put(0, 0, s - 1.4, w, d, 1.4, STONE); put(0, 0, top, w + .3, d + .2, .2, WHITE); put(0, 0, top + .2, w + .4, d + .25, .06, [.09, .09, .095]); for (let q = 0; q < m; q++) put((q / (m - 1) - .5) * (w - .22), d - .2, s, .14, .14, top - s, WHITE);
    } else if (k === 2) {
      const w = a / 100, h = b / 100, g = Math.max(land(0, .5), land(0, 1.6)), col = GARAGE[c / 100 | 0]; put(0, 0, g - .3, w + .26, .05, h + .43, WHITE); put(0, 0, g - .3, w, .08, h + .3, col); for (let q = 1; q < 4; q++) put(0, 0, g + h * q / 4, w, .085, .03, col.map((e) => e * .45));
    } else { const h = a / 100; put(0, -.3, z, .95, .6, h, [1, 1, 1], brick); put(0, -.35, z + h, 1.05, .7, .1, STONE); put(0, -.12, z + h, .26, .26, .4, [.2, .08, .05]); }
  }
  const cut = (L, a, b) => Float32Array.from(L.flatMap((q) => q.slice(a, b))); return { n: box.length, m: cut(box, 0, 16), t: cut(box, 16, 20), bn: brick.length, bm: cut(brick, 0, 16), bt: cut(brick, 16, 20) };
}
// Light on the ground under the street lamps, 2.5 m to a pixel.
function glow(D) {
  const n = 400, o = new Uint8Array(n * n); if (!D.l) return { lampMap: null, lamps: null }; const L = join16(D.l), k = L.length / 2, lamps = new Float32Array(k * 3), f = (r) => r > 1 ? 0 : r < .25 ? 158 - 284 * r : r < .6 ? 87 - 190 * (r - .25) : 20.4 * (1 - (r - .6) / .4);
  for (let i = 0; i < k; i++) { const x = L[i] / 8, y = L[i + k] / 8, a = D.la[i] / 255 * 6.2832 + Math.PI; lamps.set([x, y, a], i * 3); const u = (x + 500 + Math.cos(a) * 1.4) / 2.5 - .5, v = (500 - y - Math.sin(a) * 1.4) / 2.5 - .5, R = 10.4; for (let r = Math.max(0, Math.ceil(v - R)); r <= Math.min(n - 1, v + R); r++) for (let c = Math.max(0, Math.ceil(u - R)); c <= Math.min(n - 1, u + R); c++) { const q = r * n + c; o[q] = Math.min(255, o[q] + f(Math.hypot(c - u, r - v) / R)); } }
  return { lampMap: o, lamps };
}
// Rivers, ponds and pools: their surface as triangles, and a grid of 2 m squares with its level for whoever walks, flies or rides there.
function water(D) {
  if (!D.wv) return null; const V = join32(D.wv), n = V.length / 3, f = cumsum(join32(D.wf)), p = new Float32Array(n * 4), wl = new Int16Array(500 * 500).fill(SEA); for (let k = 0; k < 3; k++) { let s = 0; for (let i = 0; i < n; i++) p[i * 4 + k] = s += V[i + k * n]; } for (let i = 0; i < n; i++) p[i * 4 + 3] = D.wk ? D.wk[i] : 0;
  const u = (i, k) => (p[i * 4 + k] + H) / 64 - .5; for (let i = 0; i < f.length; i += 3) { const a = f[i], b = f[i + 1], c = f[i + 2], z = p[a * 4 + 2], zb = p[b * 4 + 2] - z, zc = p[c * 4 + 2] - z; raster(u(a, 0), u(a, 1), u(b, 0), u(b, 1), u(c, 0), u(c, 1), 500, (c, r, s, t) => { wl[r * 500 + c] = z + zb * s + zc * t; }); }
  return { wp: p, wi: n < 65536 ? new Uint16Array(f) : new Uint32Array(f), wl };
}
// Paint on the roads: yellow between the two directions, white between lanes and along the edges, and ladders where people cross. Points are x, y, z in 1/32 m; the fourth number is 1 for yellow.
const ONE = 1, BRIDGE = 2, MIDDLE = 4, EDGE = 8, CROSS = 16, WAY = 32;     // WAY: not paint but the middle line of a road or path, for riders
function stripes(D, hg) {
  if (!D.mp) return null; const P = join16(D.mp), n = P.length / 2, L = D.mn.length, p = [], ix = [], ways = [], [bi, bj] = D.meta.cell, ox = bi * C + C / 2, oy = bj * C + C / 2; let o = 0;
  const decks = D.meta.bridges.map((g) => g.p.map(([x, y, z]) => [x - ox, y - oy, z])), deck = (x, y) => { let best = 6, h = null; for (const q of decks) for (let i = 1; i < q.length; i++) { const [a, b, c] = q[i - 1], [d, e, f] = q[i], u = d - a, v = e - b, t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1))), r = Math.hypot(a + u * t - x, b + v * t - y); if (r < best) { best = r; h = c + (f - c) * t; } } return h; };
  const put = (x, y, z, k) => { p.push(x * Q, y * Q, z, k); return p.length / 4 - 1; };
  for (let l = 0; l < L; l++) {
    const m = D.mn[l], k = D.mk[l], lanes = D.mk[L + l], w = D.mk[2 * L + l] / 8, c = []; let x = 0, y = 0; if (k & WAY) { const q = []; for (let i = 0; i < m; i++, o++) q.push((x += P[o] / 16) + ox, (y += P[o + n] / 16) + oy); ways.push(w, k & ONE, m, ...q); continue; } for (let i = 0; i < m; i++, o++) { x += P[o] / 16; y += P[o + n] / 16; if (i) { const [a, b] = c.at(-1), d = Math.hypot(x - a, y - b), s = k & CROSS ? 1 : Math.max(1, Math.ceil(d / 4)); for (let q = 1; q <= s; q++) c.push([a + (x - a) * q / s, b + (y - b) * q / s]); } else c.push([x, y]); }
    const level = (x, y) => (k & BRIDGE ? ((h) => h === null ? null : (h + .05 - Z0) * Q)(deck(x, y)) : null) ?? heightAt(hg, x * Q, y * Q) + .8;
    if (k & CROSS) { const [a, b] = c, d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (b[0] - a[0]) / d, v = (b[1] - a[1]) / d; for (let s = .5; s < d - .2; s += 1.15) { const q = []; for (const [e, f] of [[-.24, -1], [.24, -1], [.24, 1], [-.24, 1]]) { const X = a[0] + u * (s + e) - v * f * w / 2, Y = a[1] + v * (s + e) + u * f * w / 2; q.push(put(X, Y, level(X, Y), 0)); } ix.push(q[0], q[1], q[2], q[0], q[2], q[3]); } continue; }
    const N = c.map((_, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; }), len = [0]; for (let i = 1; i < c.length; i++) len.push(len[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const point = (s, off) => { let i = 1; while (i < c.length - 1 && len[i] < s) i++; const t = (s - len[i - 1]) / (len[i] - len[i - 1] || 1), a = c[i - 1], b = c[i], e = N[i - 1], f = N[i]; return [a[0] + (b[0] - a[0]) * t + (e[0] + (f[0] - e[0]) * t) * off, a[1] + (b[1] - a[1]) * t + (e[1] + (f[1] - e[1]) * t) * off]; };
    const solid = (off, wd, col) => { let r = -1; for (let i = 0; i < c.length; i++) { const e = [off - wd / 2, off + wd / 2].map((f) => { const X = c[i][0] + N[i][0] * f, Y = c[i][1] + N[i][1] * f; return put(X, Y, level(X, Y), col); }); if (r >= 0) ix.push(r, r + 1, e[1], r, e[1], e[0]); r = e[0]; } }, dash = (off) => { for (let s = 3; s + 3 < len.at(-1); s += 12) { const q = []; for (const [t, f] of [[s, -.06], [s, .06], [s + 3, .06], [s + 3, -.06]]) { const [X, Y] = point(t, off + f); q.push(put(X, Y, level(X, Y), 0)); } ix.push(q[0], q[1], q[2], q[0], q[2], q[3]); } };
    const lw = (w - .4) / lanes; if (k & MIDDLE) { const g = lanes > 2 && lanes % 2 ? lw / 2 : .14; solid(g, .11, 1); solid(-g, .11, 1); for (let i = 1; i < Math.floor(lanes / 2); i++) for (const s of [1, -1]) dash(s * (lanes % 2 ? lw / 2 + i * lw : i * lw)); } else for (let i = 1; i < lanes; i++) dash((i - lanes / 2) * lw);
    if (k & EDGE) { solid(-w / 2 + .32, .11, 0); solid(w / 2 - .32, .11, k & ONE ? 1 : 0); }
  }
  return { mp: new Float32Array(p), mi: p.length / 4 < 65536 ? new Uint16Array(ix) : new Uint32Array(ix), ways: new Float32Array(ways) };
}
// The paths and crosswalks of a block as [x, y, x, y, half the width], in metres from its middle. A crosswalk is only painted on the road, so it is made longer to reach the kerbs.
function paths(D) {
  const out = []; if (!D.mp) return out; const P = join16(D.mp), n = P.length / 2, L = D.mn.length; let o = 0;
  for (let l = 0; l < L; l++) { const k = D.mk[l], w = D.mk[2 * L + l] / 8; let x = 0, y = 0; for (let i = 0; i < D.mn[l]; i++, o++) { const a = x, b = y; x += P[o] / 16; y += P[o + n] / 16; if (!i || !(k & (CROSS | WAY))) continue; const d = Math.hypot(x - a, y - b) || 1, u = k & CROSS ? (x - a) / d * 4 : 0, v = k & CROSS ? (y - b) / d * 4 : 0; out.push([a - u, b - v, x + u, y + v, k & CROSS ? .75 : Math.min(3, w / 2)]); } }
  return out;
}
// The raised kerbs of a block, asked for once the camera is near.
async function kerb({ url, edges }) { const [D, E] = await Promise.all([unpack(url), unpack(edges)]), K = raise(E, paths(D), probe(surface(D))); return [K, K ? [K.p, K.nr, K.up, K.ix, K.sq].map((a) => a.buffer) : []]; }
async function cell({ url, px }) {
  const D = await unpack(url), t0 = performance.now(), pic = new Blob([D.g], { type: "image/webp" }), [ga, mid] = await Promise.all([image(pic, px), image(D.c)]), [i, j] = D.meta.cell, g = ground(D), t = trees(D, g.hg, i, j), h = houses(D), l = glow(D), kt = kit(D, g.hg);
  const w = water(D), m = stripes(D, g.hg);
  const out = { meta: D.meta, pic, ga, mid, g, t, h, w, m, signals: D.s ? { at: join16(D.s), a: D.sa, r: D.sr } : null, ...l, kit: kt, ms: Math.round(performance.now() - t0) }, tr = [ga, mid]; for (const o of [g, t, h || {}, w || {}, m || {}, l, kt || {}]) for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) tr.push(v.buffer); return [out, [...new Set(tr)]];
}

// The coarse hills: one small mesh for each 1 km square, its surface at the treetops, with an apron so that no gap shows at its edges.
async function wide({ url }) {
  const D = await unpack(url), Zs = join16(D.z), nz = Zs.length, [bx0, by0, bx1, by1] = D.meta.box, w = (bx1 - bx0) / 100, h = (by1 - by0) / 100, hills = new Int16Array(w * h).fill(-32), B = [], tr = [hills.buffer]; let o = 0;
  for (let b = 0; b < D.n.length; b++) {
    const n = D.n[b], X = new Float64Array(n * 2), Z = new Float32Array(n), edge = []; let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { X[i * 2] = x = x + D.xy[o + i] & 255; X[i * 2 + 1] = y = y + D.xy[o + i + nz] & 255; Z[i] = z += Zs[o + i]; if (x === 0 || y === 0 || x === 100 || y === 100) edge.push(i); } o += n;
    const all = new Delaunator(X).triangles, m = all.length, N = new Float32Array(n * 3), p = new Int16Array((n + edge.length) * 4), nr = new Int8Array((n + edge.length) * 4), ix = []; let lo = 1e9, hi = -1e9;
    for (let i = 0; i < m; i += 3) { const a = all[i], b2 = all[i + 2], c = all[i + 1], za = Z[a] / 40, zb = Z[b2] / 40 - za, zc = Z[c] / 40 - za, ax = X[a * 2], ay = X[a * 2 + 1], ux = X[b2 * 2] - ax, uy = X[b2 * 2 + 1] - ay, vx = X[c * 2] - ax, vy = X[c * 2 + 1] - ay, q = [uy * zc - zb * vy, zb * vx - ux * zc, ux * vy - uy * vx]; for (const e of [a, b2, c]) for (let k = 0; k < 3; k++) N[e * 3 + k] += q[k]; ix.push(a, b2, c);
      const gx = D.i[b] * 10, gy = D.j[b] * 10; raster(ax / 10 - .5, ay / 10 - .5, (ax + ux) / 10 - .5, (ay + uy) / 10 - .5, (ax + vx) / 10 - .5, (ay + vy) / 10 - .5, 10, (c, r, u, v) => { hills[(gy + r) * w + gx + c] = (za + zb * u + zc * v) * 40; }); }
    for (let i = 0; i < n; i++) { p[i * 4] = X[i * 2]; p[i * 4 + 1] = X[i * 2 + 1]; p[i * 4 + 2] = Z[i]; const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; nr[i * 4] = N[i * 3] / l * 127; nr[i * 4 + 1] = N[i * 3 + 1] / l * 127; lo = Math.min(lo, Z[i]); hi = Math.max(hi, Z[i]); }
    const low = new Map(); edge.forEach((e, k) => { const q = n + k; low.set(e, q); p.copyWithin(q * 4, e * 4, e * 4 + 4); p[q * 4 + 2] -= 60; nr.copyWithin(q * 4, e * 4, e * 4 + 4); });
    for (const [ax, c] of [[0, 0], [0, 100], [1, 0], [1, 100]]) { const e = edge.filter((i) => X[i * 2 + ax] === c).sort((a, b) => X[a * 2 + 1 - ax] - X[b * 2 + 1 - ax]); for (let k = 1; k < e.length; k++) { const a = e[k - 1], b = e[k]; ix.push(a, b, low.get(b), a, low.get(b), low.get(a)); } }
    const q = { i: D.i[b] + bx0 / C, j: D.j[b] + by0 / C, p, nr, ix: new Uint16Array(ix), lo: lo / 4 - 15, hi: hi / 4 }; B.push(q); tr.push(p.buffer, nr.buffer, q.ix.buffer);
  }
  return [{ blocks: B, hills, box: D.meta.box, w, h }, tr];
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = async ({ data }) => { try { const [out, tr] = await { cell, wide, kerb }[data.kind](data); self.postMessage({ id: data.id, out }, tr); } catch (e) { self.postMessage({ id: data.id, error: String(e?.stack || e).slice(0, 500) }); } };
export { ground, houses, trees, glow, wide, surface, paths };
