// The natural shore of Flatøy: bare gneiss that drops into the sea, and a few coves with loose stones (fjære). Heights come from the laser survey, the look from aerial photographs of 21 June
// 1996 and a photograph taken at the Aust quay; the crags and cracks themselves are made up. Quays and paved edges keep their walls.
import * as T from "../vendor/three-lite.js";
import { inside } from "./data.js";
import { scene, groundMat, plainDepth, cast } from "./world.js";
const REACH = 40;                                   // metres from the sea that the map of the shore covers
const COVES = [[-1845, 15709, 11]];                 // loose stones below the boathouses at the Aust quay
const hash = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t; };
// Slabs along the layers of the rock, which run north-west, broken by smaller blocks.
const crag = (x, y) => { const u = (x + y) * .707, v = (y - x) * .707, a = noise(u / 3.1, v / 8), b = noise(u / 1.3 + 40, v / 2.6), c = noise(x / .8, y / .8); return Math.abs(a * 2 - 1) * .62 + Math.floor(b * 4) / 4 * .5 + c * .22 - .34; };
// The shoreline as chains of points. Pieces that nearly meet, where the shore of another year joins today's, are put together.
function chains(C) {
  const key = (x, y) => Math.round(x * 20) + "," + Math.round(y * 20), at = new Map(), n = C.length / 6, used = new Uint8Array(n), out = [], ends = new Set(); for (let i = 0; i < n; i++) { at.set(key(C[i * 6], C[i * 6 + 1]), i); ends.add(key(C[i * 6 + 3], C[i * 6 + 4])); }
  const near = (x, y) => { for (const u of [0, .05, -.05]) for (const v of [0, .05, -.05]) { const i = at.get(key(x + u, y + v)); if (i !== undefined && !used[i]) return i; } }, first = (x, y) => ![0, .05, -.05].some((u) => [0, .05, -.05].some((v) => ends.has(key(x + u, y + v))));
  const walk = (i) => { const c = [[C[i * 6], C[i * 6 + 1], C[i * 6 + 2]]]; while (i !== undefined) { used[i] = 1; c.push([C[i * 6 + 3], C[i * 6 + 4], C[i * 6 + 5]]); i = near(C[i * 6 + 3], C[i * 6 + 4]); } out.push(c); };
  for (let i = 0; i < n; i++) if (!used[i] && first(C[i * 6], C[i * 6 + 1])) walk(i); for (let i = 0; i < n; i++) if (!used[i]) walk(i);
  const gap = (a, b) => Math.hypot(a.at(-1)[0] - b[0][0], a.at(-1)[1] - b[0][1]); for (let i = 0; i < out.length; i++) for (;;) { const a = out[i]; if (gap(a, a) < .1) break; let best = 8, k = -1; for (let j = 0; j < out.length; j++) { const d = gap(a, out[j]); if (j !== i && d < best && gap(out[j], out[j]) > .1) { best = d; k = j; } } if (k < 0) break; a.push(...out[k]); out.splice(k, 1); if (k < i) i--; }
  return out;
}
// Points every `step` metres; the way out is averaged over a few metres, so that the rock does not fold at each corner.
function even(c, step) {
  const S = [0]; for (let i = 1; i < c.length; i++) S.push(S[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); const L = S.at(-1), n = Math.max(1, Math.round(L / step)), P = []; let i = 1;
  for (let k = 0; k <= n; k++) { const s = L * k / n; while (i < c.length - 1 && S[i] < s) i++; const t = (s - S[i - 1]) / (S[i] - S[i - 1] || 1), a = c[i - 1], b = c[i]; P.push([0, 1, 2].map((q) => a[q] + (b[q] - a[q]) * t)); }
  const ring = Math.hypot(P[0][0] - P[n][0], P[0][1] - P[n][1]) < .1, g = (k) => P[ring ? (k + 2 * n) % n : Math.max(0, Math.min(n, k))]; return P.map((p, k) => { const a = g(k - 2), b = g(k + 2), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [...p, (b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
}
// How far from a road (first number) and a paved place (second) a point is, below 0 beside them; from the map of the ground.
function hard(img, core) { const w = 1600, x = new OffscreenCanvas(w, w).getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, w, w); const q = x.getImageData(0, 0, w, w).data, d = new Uint8Array(w * w), k = w / (core[2] - core[0]); for (let i = 0; i < d.length; i++) d[i] = Math.max(q[i * 4], q[i * 4 + 1]); x.canvas.width = x.canvas.height = 1; return (X, Y) => { const c = Math.floor((X - core[0]) * k), r = Math.floor((core[3] - Y) * k); return c < 0 || r < 0 || c >= w || r >= w ? -9 : (d[r * w + c] / 255 - .50196) * 10.625; }; }
const IN = [11, 8.2, 6, 4.3, 2.9, 1.7, .7], OUT = [[0, 1], [.55, .72], [1.1, .34], [1.7, -.12], [2.5, -.9]];
// Builds the rock and fills in the map that tells the ground shader where the shore is. `own` holds the uniforms of this area.
export function rocks(coast, S, ground, ga, tex, box, own, small) {
  const core = S.core, W = 800, res = (core[2] - core[0]) / W, near = new Uint8Array(W * W * 4).fill(255), K = chains(coast), step = small ? 2.4 : 1.5, wall = hard(ga, core), piers = S.piers.map((p) => { const x = p.r.map((q) => q[0]), y = p.r.map((q) => q[1]); return [p.r, Math.min(...x) - 1, Math.min(...y) - 1, Math.max(...x) + 1, Math.max(...y) + 1]; });
  for (let i = 1; i < near.length; i += 4) near[i] = 0;
  const pier = (x, y) => piers.some(([r, a, b, c, d]) => x > a && x < c && y > b && y < d && (inside(r, x, y) || [[.8, 0], [-.8, 0], [0, .8], [0, -.8]].some(([u, v]) => inside(r, x + u, y + v)))), solid = (x, y) => { const i = ground.idx(x, y); return i >= 0 && ground.solid[i >> 3] >> (7 - (i & 7)) & 1; };
  const m = groundMat(tex, 0, box, { ...own, uWild: { value: 0 }, uCrag: { value: 1 } }); m.side = T.DoubleSide; const stat = { metres: 0, rock: 0, cove: 0, tris: 0 };
  for (const c of K) {
    let P = even(c, step), side = 0; for (const [x, y, , nx, ny] of P) side += +ground.isLand(x - nx * 2.5, y - ny * 2.5) - +ground.isLand(x + nx * 2.5, y + ny * 2.5); if (side < 0) P = P.map(([x, y, z, nx, ny]) => [x, y, z, -nx, -ny]);
    const R = P.map(([x, y, z, nx, ny]) => {
      const h = (d) => ground.shore(x - nx * d, y - ny * d), cove = COVES.some((q) => Math.hypot(x - q[0], y - q[1]) < q[2]) || h(5) < 1.35 && h(9) < 2.1, built = wall(x - nx * 1.2, y - ny * 1.2) > -.3 || pier(x + nx * .4, y + ny * .4); stat.metres += step; stat[built ? "built" : cove ? "cove" : "rock"] = (stat[built ? "built" : cove ? "cove" : "rock"] || 0) + step;
      const c0 = Math.floor((x - core[0]) / res), r0 = Math.floor((core[3] - y) / res), n = Math.ceil(REACH / res); for (let r = Math.max(0, r0 - n); r <= Math.min(W - 1, r0 + n); r++) for (let k = Math.max(0, c0 - n); k <= Math.min(W - 1, c0 + n); k++) { const i = (r * W + k) * 4, d = Math.hypot((k + .5) * res + core[0] - x, core[3] - (r + .5) * res - y) / REACH * 255; if (d < near[i]) { near[i] = d; near[i + 1] = cove ? 255 : 0; } }
      const row = []; for (const d of IN) { const u = x - nx * d, v = y - ny * d, g = ground.shore(u, v), free = !(solid(u, v) || solid(u + nx * 1.5, v + ny * 1.5) || solid(u - nx * 1.5, v - ny * 1.5) || wall(u, v) > -1); row.push([u, v, g + (free && ground.isLand(u, v) ? d > 10 ? -.35 : (cove ? .22 : Math.min(1, (11 - d) / 6)) * crag(u, v) + (cove ? -.02 : .06) : -.3)]); }
      const top = Math.max(.5, Math.min(z, ground.shore(x - nx, y - ny))); for (const [d, k] of OUT) { const e = d && !cove ? (noise(x / 1.7, y / 1.7) - .4) * 1.1 : 0, u = x + nx * (d + e * d / 2), v = y + ny * (d + e * d / 2); row.push([u, v, (k > 0 ? top * k * (cove ? .8 : 1) + (k < 1 || !cove ? crag(u, v) * (cove ? .15 : .7) * k : 0) : k)]); }
      return { row, built };
    });
    for (let s = 0; s < R.length - 1; s += 160) {
      const part = R.slice(s, s + 161), [ox, oy] = part[0].row[0], k = part[0].row.length, p = new Float32Array(part.length * k * 3), n = new Int8Array(part.length * k * 4), ix = []; part.forEach((q, i) => q.row.forEach(([x, y, z], j) => { const o = (i * k + j) * 3; p[o] = x - ox; p[o + 1] = y - oy; p[o + 2] = z; }));
      for (let i = 1; i < part.length; i++) if (!part[i].built && !part[i - 1].built) for (let j = 1; j < k; j++) { const a = (i - 1) * k + j - 1, b = a + 1, d = a + k, e = d + 1; if ((i + j) % 2) ix.push(a, b, e, a, e, d); else ix.push(a, b, d, b, e, d); } if (!ix.length) continue; stat.tris += ix.length / 3;
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(p, 3)); g.setAttribute("nrm", new T.BufferAttribute(n, 4, true)); g.setIndex(ix); g.computeBoundingSphere(); const q = new T.Mesh(g, m); q.position.set(ox, oy, 0); q.updateMatrixWorld(true); q.matrixAutoUpdate = false; scene.add(cast(q, plainDepth));
    }
  }
  const t = new T.DataTexture(near, W, W, T.RGBAFormat); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; own.uShore.value = t; own.uShoreOn.value = 1; return stat;
}
