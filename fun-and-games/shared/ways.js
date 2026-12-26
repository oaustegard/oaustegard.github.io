// The lines of roads, drives and paved paths around the camera, in tiles of 4 km (experiments/_lib/waytiles.py), for the edges of the roads (kerbs.js) and for cars that
// turn off the main road (fleet.js).
export const ONE = 1, KERB = 2, TUNNEL = 4, BRIDGE = 8, MAIN = 16, SERVICE = 32, FOOT = 64;
// One tile as data.js unpacks it, as lines: { p: x, y after each other, w: width, b: bounds, … }
export function lines(D, [i, j], size) {
  const s = D.p, N = s.length / 4, n = N / 2, P = new Int32Array(N), out = []; for (let q = 0; q < N; q++) P[q] = s[q] | s[q + N] << 8 | s[q + 2 * N] << 16 | s[q + 3 * N] << 24; let o = 0;
  for (let k = 0; k < D.n.length; k++) { const m = D.n[k], p = new Float32Array(m * 2), f = D.k[k], w = D.w[k] / 10, b = [1e9, 1e9, -1e9, -1e9]; let x = 0, y = 0; for (let q = 0; q < m; q++, o++) { const u = p[q * 2] = i * size + (x += P[o]) / 10, v = p[q * 2 + 1] = j * size + (y += P[o + n]) / 10; b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v); }
    const yard = !!(f & SERVICE), foot = !!(f & FOOT); out.push({ p, w, b, foot, yard, kerb: !!(f & KERB), one: !!(f & ONE), low: !!(f & TUNNEL) }); } return out;
}
export class Ways {
  // load: address → the unpacked arrays; reach: how far from the camera tiles are fetched
  constructor({ base, load, kerbs, reach, log }) { Object.assign(this, { base, load, kerbs, reach, log, tiles: new Map(), index: null }); this.ready = fetch(base + "index.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then((d) => { this.index = d; }).catch((e) => log?.("ways failed", { e: String(e).slice(0, 200) })); }
  gap(k, x, y) { const [i, j] = k.split("_"), S = this.index.size, u = i * S, v = j * S; return Math.hypot(Math.max(u - x, x - u - S, 0), Math.max(v - y, y - v - S, 0)); }
  // Fetch what comes near and let go of what is far behind. Returns the tiles that are on their way.
  update(x, y) {
    if (!this.index || Math.hypot(x - this.x, y - this.y) < 100) return []; this.x = x; this.y = y; const S = this.index.size, r = this.reach, jobs = []; for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) for (let j = Math.floor((y - r) / S); j <= Math.floor((y + r) / S); j++) { const k = i + "_" + j; if (!(k in this.index.tiles) || this.tiles.has(k)) continue; this.tiles.set(k, null);
      jobs.push(this.load(`${this.base}${k}.bin.gz?${this.index.tiles[k]}`).then((D) => { const L = lines(D, [i, j], S); this.tiles.set(k, L); this.kerbs?.set(k, L.filter((l) => !l.low)); }).catch((e) => { this.tiles.delete(k); this.x = NaN; this.log?.("ways failed", { k, e: String(e).slice(0, 200) }); })); }
    for (const k of this.tiles.keys()) if (this.tiles.get(k) && this.gap(k, x, y) > r + 1500) { this.tiles.delete(k); this.kerbs?.drop(k); } return jobs;
  }
  // Roads near a place.
  near(x, y, r) { const o = []; for (const L of this.tiles.values()) if (L) for (const l of L) if (!l.foot && l.b[0] < x + r && l.b[2] > x - r && l.b[1] < y + r && l.b[3] > y - r) o.push(l); return o; }
}
