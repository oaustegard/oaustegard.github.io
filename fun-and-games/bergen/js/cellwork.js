// Worker: fetches one 2 km cell written by pipeline/cells.py and turns it into vertex arrays, textures and lookup grids.
// Positions are in 1/32 m from the middle of the cell, heights in 1/32 m from 480 m above the sea.
import Delaunator from "../vendor/delaunator.js";
import { unpack, join16, join32, cumsum, free } from "./data.js";
import { raise } from "../../shared/raised.js";
const Q = 32, Z0 = 480, C = 2000, H = C / 2 * Q, G = 801, STEP = 80, SEA = (-3 - Z0) * Q;     // height grid: 801 x 801 points, 2.5 m apart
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
  return { X, Z, no, ni, coast: (i) => D.ok[i >> 3] >> (7 - (i & 7)) & 1 };
}
// The mouths of underpasses: the triangles inside each slot are left out, and the ground around it is kept on a half-metre grid, with the cover on the slot.
const FN = 56;
function slotted(tri, X, Z, slots) {
  if (!slots.length) return [tri, [], []]; const cut = []; const S = slots.map(({ q, z }) => { const x = (q[0] + q[4]) * 8, y = (q[1] + q[5]) * 8; return { q: q.map((v) => v * Q), z: (z - Z0) * Q, x: x * 2, y: y * 2, g: new Float32Array(FN * FN).fill(NaN) }; }), out = new Uint32Array(tri.length); let m = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const t = [tri[i], tri[i + 1], tri[i + 2]], [ax, bx, cx] = t.map((v) => X[v * 2]), [ay, by, cy] = t.map((v) => X[v * 2 + 1]); let keep = true;
    for (const s of S) {
      const R = FN * Q / 4; if (Math.max(ax, bx, cx) < s.x - R || Math.min(ax, bx, cx) > s.x + R || Math.max(ay, by, cy) < s.y - R || Math.min(ay, by, cy) > s.y + R) continue;
      const u = (ax + bx + cx) / 3, v = (ay + by + cy) / 3; let sign = 0, inn = true; for (let k = 0; k < 8 && inn; k += 2) { const e = (s.q[(k + 2) % 8] - s.q[k]) * (v - s.q[k + 1]) - (s.q[(k + 3) % 8] - s.q[k + 1]) * (u - s.q[k]); if (sign && e * sign < 0) inn = false; sign ||= Math.sign(e); } if (inn) keep = false;
      const f = (w, o) => (w - o) / 16 + FN / 2 - .5, [za, zb, zc] = inn ? [s.z, s.z, s.z] : t.map((w) => Z[w]); raster(f(ax, s.x), f(ay, s.y), f(bx, s.x), f(by, s.y), f(cx, s.x), f(cy, s.y), FN, (c, r, p, w) => { s.g[r * FN + c] = za + (zb - za) * p + (zc - za) * w; });
    } if (keep) { out.set(t, m); m += 3; } else cut.push(...t);
  } return [out.slice(0, m), S.map(({ x, y, g }) => ({ x: x / Q, y: y / Q, g })), cut];
}
function ground(D) {
  const { X, Z, no, ni, coast } = outline(D), n = no + ni, [tri, slots, cut] = slotted(onLand(new Delaunator(X).triangles, X, no, D.on), X, Z, D.meta.slots || []), nt = tri.length, extra = no * 2 * 2;
  const p = new Int16Array((n + extra) * 4), N = new Float32Array(n * 3), nr = new Int8Array((n + extra) * 4), ix = new Uint32Array(nt + no * 6), hg = new Int16Array(G * G).fill(SEA), land = new Uint8Array(C / 2 * C / 2 / 8); ix.set(tri);
  for (let i = 0; i < n; i++) { p[i * 4] = Math.max(-H, Math.min(H, X[i * 2])); p[i * 4 + 1] = Math.max(-H, Math.min(H, X[i * 2 + 1])); p[i * 4 + 2] = Z[i]; }
  const dry = (...t) => { const [a, b, c, d, e, f] = t.flatMap((q) => [(X[q * 2] + H) / 64 - .5, (X[q * 2 + 1] + H) / 64 - .5]); raster(a, b, c, d, e, f, C / 2, (c, r) => { const k = r * (C / 2) + c; land[k >> 3] |= 128 >> (k & 7); }); };
  for (let i = 0; i < cut.length; i += 3) dry(cut[i], cut[i + 1], cut[i + 2]);     // the mouth of an underpass is no sea
  for (let i = 0; i < nt; i += 3) {
    const a = tri[i], b = tri[i + 1], c = tri[i + 2], ax = X[a * 2], ay = X[a * 2 + 1], bx = X[b * 2], by = X[b * 2 + 1], cx = X[c * 2], cy = X[c * 2 + 1], za = Z[a], zb = Z[b] - za, zc = Z[c] - za, x = (by - ay) * zc - zb * (cy - ay), y = zb * (cx - ax) - (bx - ax) * zc, z = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    for (const q of [a, b, c]) { N[q * 3] += x; N[q * 3 + 1] += y; N[q * 3 + 2] += z; }
    raster((ax + H) / STEP, (ay + H) / STEP, (bx + H) / STEP, (by + H) / STEP, (cx + H) / STEP, (cy + H) / STEP, G, (c, r, u, v) => { hg[r * G + c] = za + zb * u + zc * v; });
    dry(a, b, c);
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; nr[i * 4] = N[i * 3] / l * 127; nr[i * 4 + 1] = N[i * 3 + 1] / l * 127; }
  // The shore falls away into the sea. Along the other borders a narrow strip hangs down behind the neighbour, against hairline gaps.
  let v = n, t = nt, k = 0; for (const m of D.on) { for (let i = 0; i < m; i++) { const a = k + i, b = k + (i + 1) % m, w = coast(a), dx = X[b * 2] - X[a * 2], dy = X[b * 2 + 1] - X[a * 2 + 1], L = Math.hypot(dx, dy); if (L < .5) continue; const q = v; for (const e of [a, b]) for (const low of [0, 1]) { p[v * 4] = p[e * 4]; p[v * 4 + 1] = p[e * 4 + 1]; p[v * 4 + 2] = low ? w ? (-4 - Z0) * Q : Z[e] - 2 * Q : Z[e]; if (w) { nr[v * 4] = dy / L * 126; nr[v * 4 + 1] = -dx / L * 126; } else { nr[v * 4] = nr[e * 4]; nr[v * 4 + 1] = nr[e * 4 + 1]; } v++; } ix[t++] = q; ix[t++] = q + 1; ix[t++] = q + 3; ix[t++] = q; ix[t++] = q + 3; ix[t++] = q + 2; } k += m; }
  return { slots, p: p.slice(0, v * 4), nr: nr.slice(0, v * 4), ix: v < 65536 ? new Uint16Array(ix.subarray(0, t)) : ix.slice(0, t), hg, land, tris: t / 3 };
}
// Height of the ground from its grid; beside water only the points on land count.
export function heightAt(hg, x, y) { const u = Math.max(0, Math.min(799.999, (x + H) / STEP)), v = Math.max(0, Math.min(799.999, (y + H) / STEP)), c = u | 0, r = v | 0, f = u - c, g = v - r, i = r * G + c; let s = 0, w = 0; for (const [z, k] of [[hg[i], (1 - f) * (1 - g)], [hg[i + 1], f * (1 - g)], [hg[i + G], (1 - f) * g], [hg[i + G + 1], f * g]]) if (z > SEA) { s += z * (k + 1e-6); w += k + 1e-6; } return w ? s / w : SEA; }

const FLOOR = [2.75, 3.5, 3.45, 4.5, 6, 3];
function houses(D, gone, era) {
  if (!D.hv) return null;
  const V = join16(D.hv), nv = V.length / 3, nb = D.hn.length / 3, zb = join16(D.hz), rows = Math.ceil(nb / 512), bt = new Float32Array(2048 * rows * 4), P = new Int16Array(nv * 4), N = new Float32Array(nv * 3), tall = new Int16Array(250 * 250).fill(SEA), solid = new Uint8Array(C * C / 8);
  let nw = 0, nf = 0; for (let b = 0; b < nb; b++) { nw += D.hn[nb + b]; nf += D.hn[2 * nb + b]; }
  const ri = new Uint32Array(nf * 3), wp = new Int16Array(nw * 16), wf = new Int16Array(nw * 16), wn = new Int8Array(nw * 16), wi = new Uint32Array(nw * 6); let v = 0, w = 0, f = 0, m = 0, sx = 0, sy = 0, rt = 0, wt = 0;
  for (let b = 0; b < nb; b++) {
    const n = D.hn[b], k = D.hn[nb + b], t = D.hn[2 * nb + b], z0 = zb[b] / 16, st = D.hc[b]; let x = sx, y = sy, z = 0, top = 0, cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { if (i) { x += V[v + i]; y += V[v + i + nv]; } else { sx = x = (x + V[v]) << 16 >> 16; sy = y = (y + V[v + nv]) << 16 >> 16; } z += V[v + i + 2 * nv]; const o = (v + i) * 4, h = (z0 + z / 16 - Z0) * Q; P[o] = Math.max(-32700, Math.min(32700, x)); P[o + 1] = Math.max(-32700, Math.min(32700, y)); P[o + 2] = h; P[o + 3] = b; top = Math.max(top, z / 16); cx += x / n; cy += y / n; const c = Math.floor((x + H) / 256), r = Math.floor((y + H) / 256); if (c >= 0 && r >= 0 && c < 250 && r < 250) tall[r * 250 + c] = Math.max(tall[r * 250 + c], h); }
    const o = (Math.floor(b / 512) * 512 + b % 512) * 16; for (let q = 0; q < 3; q++) { bt[o + q] = sq(D.hc[(1 + q) * nb + b]); bt[o + 4 + q] = sq(D.hc[(4 + q) * nb + b]); } const low = z0 - D.hb[b] / 8; bt[o + 3] = st; bt[o + 7] = (b * .61803399) % 1; bt[o + 8] = z0; bt[o + 9] = low; bt[o + 10] = z0 + top; bt[o + 11] = FLOOR[st];
    if (!(era?.codes[b] > era?.max) && !gone.some((g) => Math.hypot(g[0] * Q - cx, g[1] * Q - cy) < g[2] * Q)) {
      for (let i = 0; i < t; i++) {
        let a = v + D.hf[f + i], e = v + D.hf[f + t + i], c = v + D.hf[f + 2 * t + i]; const [A, B, K] = [a * 4, e * 4, c * 4], x1 = P[B] - P[A], y1 = P[B + 1] - P[A + 1], z1 = P[B + 2] - P[A + 2], x2 = P[K] - P[A], y2 = P[K + 1] - P[A + 1], z2 = P[K + 2] - P[A + 2]; let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; } for (const q of [a, e, c]) { N[q * 3] += nx; N[q * 3 + 1] += ny; N[q * 3 + 2] += nz; } ri[rt++] = a; ri[rt++] = e; ri[rt++] = c;
        raster((P[A] + H) / Q - .5, (P[A + 1] + H) / Q - .5, (P[B] + H) / Q - .5, (P[B + 1] + H) / Q - .5, (P[K] + H) / Q - .5, (P[K + 1] + H) / Q - .5, C, (c, r) => { const q = r * C + c; solid[q >> 3] |= 128 >> (q & 7); });
      }
      const next = new Uint8Array(k), len = new Float32Array(k), u0 = new Float32Array(k), tot = new Float32Array(k); let ring = 0; for (let i = 0; i < k; i++) { if (D.hk[m + i] & 2) ring = i; next[i] = i + 1 < k && !(D.hk[m + i + 1] & 2) ? i + 1 : ring; len[i] = Math.hypot(P[(v + next[i]) * 4] - P[(v + i) * 4], P[(v + next[i]) * 4 + 1] - P[(v + i) * 4 + 1]); }
      for (let i = 0; i < k;) { let j = i, s = 0; do { u0[j] = s; s += len[j++]; } while (j < k && !D.hk[m + j]); for (let q = i; q < j; q++) tot[q] = s; i = j; }
      const bot = Math.max(-32700, (low - Z0) * Q); for (let i = 0; i < k; i++) { const a = (v + i) * 4, c = (v + next[i]) * 4, L = len[i] || 1, x0 = P[a], y0 = P[a + 1], t0 = P[a + 2], x1 = P[c], y1 = P[c + 1], t1 = P[c + 2], sl = Math.max(-8, Math.min(8, (t1 - t0) / L)) * 3000, nx = (y1 - y0) / L * 127, ny = -(x1 - x0) / L * 127; [[x0, y0, bot, u0[i], t0], [x1, y1, bot, u0[i] + L, t1], [x1, y1, t1, u0[i] + L, t1], [x0, y0, t0, u0[i], t0]].forEach(([X, Y, Z, u, T], j) => { const q = (w * 4 + j) * 4; wp[q] = X; wp[q + 1] = Y; wp[q + 2] = Z; wp[q + 3] = b; wf[q] = Math.min(32000, u); wf[q + 1] = Math.min(32000, tot[i]); wf[q + 2] = T; wf[q + 3] = sl; wn[q] = nx; wn[q + 1] = ny; }); const q = w * 4; wi[wt++] = q; wi[wt++] = q + 1; wi[wt++] = q + 2; wi[wt++] = q; wi[wt++] = q + 2; wi[wt++] = q + 3; w++; }
    }
    v += n; f += 3 * t; m += k;
  }
  const rn = new Int8Array(nv * 4); for (let i = 0; i < nv; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) rn[i * 4 + k] = N[i * 3 + k] / l * 127; }
  const small = (a, n, top) => top < 65536 ? new Uint16Array(a.subarray(0, n)) : a.slice(0, n);
  return { n: nb, rows, bt, rp: P, rn, ri: small(ri, rt, nv), wp: wp.slice(0, w * 16), wf: wf.slice(0, w * 16), wn: wn.slice(0, w * 16), wi: small(wi, wt, w * 4), tall, solid };
}

// `wild`: the planted spruces of today are drawn as pines, as in 1931 and 1947.
// Trees in 16 blocks of 500 m, each in random order, so that a block can be thinned out by drawing only its first part.
const T = 320, CELL = 200;   // squares along a side, and their size in 1/32 m
// `aside`: trees that stand in a corrected road, as number, x and y (see kerbs.py); they are counted in the order in which they are read here.
function trees(D, hg, i0, j0, wild, aside = []) {
  const go = new Map(); for (let q = 0; q < aside.length; q += 3) go.set(aside[q], [aside[q + 1] * 4, aside[q + 2] * 4]); let no = 0;
  const t = D.t, n = T * T, B = Array.from({ length: 16 }, () => []), cover = new Uint8Array(n * 4); let s = 0;
  for (let r = 0; r < T; r++) for (let c = 0; c < T; c++) {
    const i = r * T + c; let k = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (t[Math.max(0, Math.min(T - 1, r + a)) * T + Math.max(0, Math.min(T - 1, c + b))]) k++; const dense = k > 4; cover[i * 4 + 1] = dense ? 255 : 0; cover[i * 4 + 2] = k > 6 ? 205 : dense ? 228 : 250; cover[i * 4 + 3] = 255;
    if (!t[i]) continue; const a = hash(i0 * 8191 + c, j0 * 131071 + r), b = hash(r + 77, c + i0), q = dense ? -1 : D.ts[s++], fx = dense ? a : ((q & 7) + .5) / 8, fy = dense ? b : ((q >> 3) + .5) / 8, to = go.get(no++), x = to ? to[0] : (c + fx) * CELL - H, y = to ? to[1] : H - (r + fy) * CELL, h = t[i] & 63, k0 = t[i] >> 6, kind = wild && k0 === 1 ? 2 : k0; B[(y + H >= 32000 ? 2 : 0) * 4 + ((y + H) % 32000 >= 16000 ? 4 : 0) + Math.min(3, (x + H) / 16000 | 0)].push([x, y, heightAt(hg, x, y), h * (.94 + .12 * b) * Q, kind, (a * 7.13 + b) % 1]);
  }
  const N = B.reduce((m, b) => m + b.length, 0), A = new Int16Array(N * 4), K = new Uint8Array(N * 4), at = [0]; let o = 0;
  for (const b of B) { b.sort((p, q) => hash(p[0], p[1]) - hash(q[0], q[1])); b.forEach((q, k) => { A.set(q.slice(0, 4), o * 4); const h = q[3] / Q; K[o * 4] = Math.min(255, (q[4] === 1 ? 1.1 + h * .15 : 1.3 + h * .19) * 20); K[o * 4 + 1] = q[4]; K[o * 4 + 2] = q[5] * 255; K[o * 4 + 3] = k / b.length * 255; o++; }); at.push(o); }
  return { A, K, at, cover, n: N };
}
// Light on the ground under the street lamps, 2.5 m to a pixel.
function glow(D, aside = []) {
  const n = 800, o = new Uint8Array(n * n); if (!D.l) return { lampMap: null, lamps: null }; const L = join16(D.l), k = L.length / 2; for (let q = 0; q < aside.length; q += 3) { L[aside[q]] = aside[q + 1]; L[aside[q] + k] = aside[q + 2]; } const lamps = new Float32Array(k * 3), f = (r) => r > 1 ? 0 : r < .25 ? 158 - 284 * r : r < .6 ? 87 - 190 * (r - .25) : 20.4 * (1 - (r - .6) / .4);
  for (let i = 0; i < k; i++) { const x = L[i] / 8, y = L[i + k] / 8, a = D.la[i] / 255 * 6.2832 + Math.PI; lamps.set([x, y, a], i * 3); const u = (x + 1000 + Math.cos(a) * 1.4) / 2.5 - .5, v = (1000 - y - Math.sin(a) * 1.4) / 2.5 - .5, R = 10.4; for (let r = Math.max(0, Math.ceil(v - R)); r <= Math.min(n - 1, v + R); r++) for (let c = Math.max(0, Math.ceil(u - R)); c <= Math.min(n - 1, u + R); c++) { const q = r * n + c; o[q] = Math.min(255, o[q] + f(Math.hypot(c - u, r - v) / R)); } }
  return { lampMap: o, lamps };
}
async function cell({ url, gone, px, era, aside }) {
  const D = await unpack(url), t0 = performance.now(), pic = new Blob([D.g], { type: "image/webp" }), [ga, mid] = await Promise.all([image(pic, px), image(D.c)]), [i, j] = D.meta.cell, g = ground(D), t = trees(D, g.hg, i, j, era?.old && era.codes, era ? [] : aside?.t), h = houses(D, gone || [], era), l = glow(era?.old ? {} : D, era ? [] : aside?.l); if (era?.old) D.meta.boats = [];
  const pairs = (q) => { const o = []; for (let k = 0; k < q.length; k += 2) o.push([q[k] + i * C + C / 2, q[k + 1] + j * C + C / 2]); return o; }; for (const l of D.meta.lakes) { l.r = pairs(l.r); l.h = l.h.map(pairs); }
  const out = { meta: D.meta, pic, ga, mid, g, t, h, ...l, ms: Math.round(performance.now() - t0) }, tr = [ga, mid]; for (const o of [g, t, h || {}, l]) for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) tr.push(v.buffer); const keep = new Set(tr); free(...Object.values(D).filter((v) => ArrayBuffer.isView(v) && !keep.has(v.buffer))); return [out, [...keep]];
}

// The coarse hills: one small mesh for each 2 km square, its surface at the treetops, with an apron so that no gap shows at its edges.
async function wide({ url }) {
  const D = await unpack(url), Zs = join16(D.z), nz = Zs.length, [bx0, by0, bx1, by1] = D.meta.box, w = (bx1 - bx0) / 100, h = (by1 - by0) / 100, hills = new Int16Array(w * h).fill(-32), B = [], tr = [hills.buffer]; let o = 0;
  for (let b = 0; b < D.n.length; b++) {
    const n = D.n[b], X = new Float64Array(n * 2), Z = new Float32Array(n), edge = []; let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { X[i * 2] = x = x + D.xy[o + i] & 255; X[i * 2 + 1] = y = y + D.xy[o + i + nz] & 255; Z[i] = z += Zs[o + i]; if (x === 0 || y === 0 || x === 200 || y === 200) edge.push(i); } o += n;
    const all = new Delaunator(X).triangles, m = all.length, N = new Float32Array(n * 3), p = new Int16Array((n + edge.length) * 4), nr = new Int8Array((n + edge.length) * 4), ix = []; let lo = 1e9, hi = -1e9;
    for (let i = 0; i < m; i += 3) { const a = all[i], b2 = all[i + 2], c = all[i + 1], za = Z[a] / 40, zb = Z[b2] / 40 - za, zc = Z[c] / 40 - za, ax = X[a * 2], ay = X[a * 2 + 1], ux = X[b2 * 2] - ax, uy = X[b2 * 2 + 1] - ay, vx = X[c * 2] - ax, vy = X[c * 2 + 1] - ay, q = [uy * zc - zb * vy, zb * vx - ux * zc, ux * vy - uy * vx]; for (const e of [a, b2, c]) for (let k = 0; k < 3; k++) N[e * 3 + k] += q[k]; if (Math.max(Z[a], Z[b2], Z[c]) > -20) ix.push(a, b2, c);
      const gx = (D.i[b] * 20), gy = (D.j[b] * 20); raster(ax / 10 - .5, ay / 10 - .5, (ax + ux) / 10 - .5, (ay + uy) / 10 - .5, (ax + vx) / 10 - .5, (ay + vy) / 10 - .5, 20, (c, r, u, v) => { hills[(gy + r) * w + gx + c] = (za + zb * u + zc * v) * 40; }); }
    for (let i = 0; i < n; i++) { p[i * 4] = X[i * 2]; p[i * 4 + 1] = X[i * 2 + 1]; p[i * 4 + 2] = Z[i]; const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; nr[i * 4] = N[i * 3] / l * 127; nr[i * 4 + 1] = N[i * 3 + 1] / l * 127; lo = Math.min(lo, Z[i]); hi = Math.max(hi, Z[i]); }
    const low = new Map(); edge.forEach((e, k) => { const q = n + k; low.set(e, q); p.copyWithin(q * 4, e * 4, e * 4 + 4); p[q * 4 + 2] -= 60; nr.copyWithin(q * 4, e * 4, e * 4 + 4); });
    for (const [ax, c] of [[0, 0], [0, 200], [1, 0], [1, 200]]) { const e = edge.filter((i) => X[i * 2 + ax] === c).sort((a, b) => X[a * 2 + 1 - ax] - X[b * 2 + 1 - ax]); for (let k = 1; k < e.length; k++) { const a = e[k - 1], b = e[k]; if (Math.max(Z[a], Z[b]) > -20) ix.push(a, b, low.get(b), a, low.get(b), low.get(a)); } }
    const q = { i: D.i[b] + bx0 / 2000, j: D.j[b] + by0 / 2000, p, nr, ix: new Uint16Array(ix), lo: lo / 4 - 15, hi: hi / 4 }; B.push(q); tr.push(p.buffer, nr.buffer, q.ix.buffer);
  }
  return [{ blocks: B, hills, box: D.meta.box, w, h }, tr];
}
// The ground as it is drawn, for a block of 1 km: its height and slope at any place, in metres from the middle of the block. The triangles are sorted into squares of 10 m.
// Where there is no ground, the height is NaN.
function sheet(S) {
  const W = 104, B = W * 5, V = [], F = [], bin = new Int32Array(W * W + 1); let nv = 0;
  for (const { p, ix, n, x, y, z, s } of S) {
    const N = n ? null : new Float32Array(p.length / 4 * 3), of = new Map(), put = (a) => { let k = of.get(a); if (k === undefined) { of.set(a, k = nv++); const q = N ? Math.hypot(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]) || 1 : 127; V.push(p[a * 4] * s + x, p[a * 4 + 1] * s + y, p[a * 4 + 2] * s + z, N ? N[a * 3] / q : n[a * 4] / q, N ? N[a * 3 + 1] / q : n[a * 4 + 1] / q); } return k; }, keep = [];
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i], b = ix[i + 1], c = ix[i + 2], ax = p[a * 4], ay = p[a * 4 + 1], ux = p[b * 4] - ax, uy = p[b * 4 + 1] - ay, vx = p[c * 4] - ax, vy = p[c * 4 + 1] - ay, up = ux * vy - uy * vx; if (up < 1) continue;     // the strips that hang down at a border stand upright
      if (N) { const uz = p[b * 4 + 2] - p[a * 4 + 2], vz = p[c * 4 + 2] - p[a * 4 + 2], e = uy * vz - uz * vy, f = uz * vx - ux * vz; for (const q of [a, b, c]) { N[q * 3] += e; N[q * 3 + 1] += f; N[q * 3 + 2] += up; } }
      const x0 = (ax + Math.min(0, ux, vx)) * s + x, x1 = (ax + Math.max(0, ux, vx)) * s + x, y0 = (ay + Math.min(0, uy, vy)) * s + y, y1 = (ay + Math.max(0, uy, vy)) * s + y; if (x0 < B && x1 > -B && y0 < B && y1 > -B) keep.push(a, b, c);
    }
    for (const a of keep) F.push(put(a));
  }
  const q = (v) => Math.max(0, Math.min(W - 1, Math.floor((v + B) / 10))), each = (f) => { for (let i = 0; i < F.length; i += 3) { const a = F[i] * 5, b = F[i + 1] * 5, c = F[i + 2] * 5; for (let r = q(Math.min(V[a + 1], V[b + 1], V[c + 1])); r <= q(Math.max(V[a + 1], V[b + 1], V[c + 1])); r++) for (let k = q(Math.min(V[a], V[b], V[c])); k <= q(Math.max(V[a], V[b], V[c])); k++) f(r * W + k, i); } };
  each((k) => { bin[k + 1]++; }); for (let k = 0; k < W * W; k++) bin[k + 1] += bin[k]; const at = bin.slice(), item = new Uint32Array(bin[W * W]); each((k, i) => { item[at[k]++] = i; });
  return (x, y, o) => {
    const k = q(y) * W + q(x); let best = -.02, a, b, c, u, v; for (let i = bin[k]; i < bin[k + 1]; i++) { const f = item[i], A = F[f] * 5, B = F[f + 1] * 5, C = F[f + 2] * 5, ux = V[B] - V[A], uy = V[B + 1] - V[A + 1], vx = V[C] - V[A], vy = V[C + 1] - V[A + 1], d = ux * vy - uy * vx, px = x - V[A], py = y - V[A + 1], s = (px * vy - py * vx) / d, t = (ux * py - uy * px) / d, m = Math.min(s, t, 1 - s - t); if (m > best) { best = m; a = A; b = B; c = C; u = s; v = t; if (m >= 0) break; } }
    if (a === undefined) { o.z = NaN; o.x = o.y = 0; return; } const mix = (i) => V[a + i] * (1 - u - v) + V[b + i] * u + V[c + i] * v; o.z = mix(2); o.x = mix(3); o.y = mix(4);
  };
}
// The places where a kerb is level with the road, as [x, y, x, y, half the width] in metres from the middle of the block: crosswalks, paths, and kerbs that the survey calls lowered.
const dips = (E) => { if (!E.xw) return []; const P = join16(E.x), n = E.xw.length; return Array.from({ length: n }, (_, i) => [P[i] / 16, P[i + n] / 16, P[i + 2 * n] / 16, P[i + 3 * n] / 16, E.xw[i] / 10]); };
async function kerb({ url, sheets }) { const E = await unpack(url), t = performance.now(), K = raise(E, dips(E), sheet(sheets)); if (K) K.ms = Math.round(performance.now() - t); return [K, K ? [K.p, K.nr, K.up, K.ix, K.sq].map((a) => a.buffer) : []]; }

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = async ({ data }) => { try { const [out, tr] = await { cell, wide, kerb }[data.kind](data); self.postMessage({ id: data.id, out }, tr); } catch (e) { self.postMessage({ id: data.id, error: String(e?.stack || e).slice(0, 500) }); } };
export { ground, houses, trees, glow, wide, sheet, dips };
