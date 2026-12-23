// Rides: read from a file, a pasted track or a private link, and kept in this browser only. Nothing here is sent anywhere.
// Reads GPX, TCX, GeoJSON, JSON ({name, points: [[lat, lon, metres], …]}, or a route or streams as the Strava API gives them) and Google's encoded polyline.
const KEY = "moco:rides", ORIGIN = [305000, 4325000], RAD = Math.PI / 180;
// Latitude and longitude to the metres of the scene: UTM zone 18 north on the GRS80 ellipsoid (Krüger's series), less the origin.
const { A, AL, E1 } = (() => { const f = 1 / 298.257222101, n = f / (2 - f); return { A: .9996 * 6378137 / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), AL: [n / 2 - 2 / 3 * n * n + 5 / 16 * n ** 3, 13 / 48 * n * n - 3 / 5 * n ** 3, 61 / 240 * n ** 3], E1: 2 * Math.sqrt(n) / (1 + n) }; })();
export function project(lat, lon) { const s = Math.sin(lat * RAD), l = (lon + 75) * RAD, t = Math.sinh(Math.atanh(s) - E1 * Math.atanh(E1 * s)), xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.hypot(1, t)); let x = eta, y = xi; AL.forEach((a, i) => { const k = 2 * (i + 1); x += a * Math.cos(k * xi) * Math.sinh(k * eta); y += a * Math.sin(k * xi) * Math.cosh(k * eta); }); return [500000 + A * x - ORIGIN[0], A * y - ORIGIN[1]]; }
export function decode(s, dims, unit) { const out = [], p = new Array(dims).fill(0); let i = 0; while (i < s.length) { for (let d = 0; d < dims; d++) { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; if (!(b >= 0 && b < 64)) throw new Error("This is not an encoded track."); r |= (b & 31) << sh; sh += 5; } while (b >= 32); p[d] += r & 1 ? ~(r >> 1) : r >> 1; } out.push(p.map((v) => v / unit)); } return out; }
export function encode(P, dims, unit) { const q = new Array(dims).fill(0); let o = ""; for (const p of P) for (let d = 0; d < dims; d++) { const v = Math.round(p[d] * unit); let e = v - q[d]; q[d] = v; e = e < 0 ? ~(e << 1) : e << 1; while (e >= 32) { o += String.fromCharCode((32 | e & 31) + 63); e >>>= 5; } o += String.fromCharCode(e + 63); } return o; }
const good = (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180, tidy = (P) => P.filter(good).map(([a, b, z]) => [a, b, Number.isFinite(z) ? z : null]);
// One ride as { name, points: [[lat, lon, metres or null], …] }. Throws with a message for the reader when the text holds none.
export function parse(text, name) {
  const t = text.trim(); let P = [], n = "";
  if (t.startsWith("<")) {
    const d = new DOMParser().parseFromString(t, "text/xml"); if (d.getElementsByTagName("parsererror").length) throw new Error("This file is damaged: it is not valid XML."); const all = (e, k) => [...e.getElementsByTagNameNS("*", k)], num = (e, k) => { const q = all(e, k)[0]; return q ? parseFloat(q.textContent) : NaN; }, T = all(d, "trkpt"), R = T.length ? T : all(d, "rtept");
    P = R.length ? R.map((e) => [+e.getAttribute("lat"), +e.getAttribute("lon"), num(e, "ele")]) : all(d, "Trackpoint").map((e) => [num(e, "LatitudeDegrees"), num(e, "LongitudeDegrees"), num(e, "AltitudeMeters")]); n = (all(d, "trk")[0] && all(all(d, "trk")[0], "name")[0] || all(d, "name")[0] || all(d, "Name")[0])?.textContent || "";
  } else if (/^[[{]/.test(t)) {
    let j; try { j = JSON.parse(t); } catch { throw new Error("This file is damaged: it is not valid JSON."); } n = j.name || j.properties?.name || j.features?.[0]?.properties?.name || ""; const g = j.geometry || j.features?.find((f) => /LineString/.test(f.geometry?.type))?.geometry || (j.coordinates ? j : null), s = Array.isArray(j) && j[0]?.type ? Object.fromEntries(j.map((q) => [q.type, q])) : j, line = j.map?.polyline || j.polyline || j.map?.summary_polyline || j.summary_polyline;
    if (g) P = (g.type === "MultiLineString" ? g.coordinates.flat() : g.coordinates).map(([x, y, z]) => [y, x, z]); else if (s.latlng?.data) P = s.latlng.data.map((q, i) => [q[0], q[1], s.altitude?.data?.[i]]); else if (line) P = decode(line, 2, 1e5); else P = (j.points || j).map?.((q) => Array.isArray(q) ? q : [q.lat, q.lon ?? q.lng, q.ele]) || [];
  } else if (/^https?:/.test(t)) throw new Error("This page cannot open links. Export the route as GPX and add the file."); else P = decode(t.replace(/\s+/g, "").replace(/\\\\/g, "\\"), 2, 1e5);
  P = tidy(P); if (P.length < 2) throw new Error("No track was found in it."); return { name: (name || n || "Ride").trim().slice(0, 80), points: P };
}
// ---- what is kept ----
const read = () => { try { const a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a : []; } catch { return []; } }, write = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a)); return true; } catch { return false; } };
const pack = (r) => ({ name: r.name, line: encode(r.points, 2, 1e5), ele: r.points.every((p) => p[2] !== null) ? encode(r.points.map((p) => [p[2]]), 1, 10) : "" });
export const unpack = (r) => { const P = decode(r.line, 2, 1e5), Z = r.ele ? decode(r.ele, 1, 10) : []; return { name: r.name, points: P.map((p, i) => [p[0], p[1], Z[i]?.[0] ?? null]) }; };
export const saved = () => read();
// A ride of the same name is replaced. Returns whether the browser kept it.
export function keep(r) { const q = pack(r), a = read().filter((x) => x.name !== q.name); a.push(q); return write(a); }
export function forget(name) { write(read().filter((x) => x.name !== name)); }
// The part of a private link after "#ride=": name, line and heights, compressed. A browser never sends it to a server.
export async function fromLink(h) { const m = /^#ride=([\w-]+)$/.exec(h || ""); if (!m) return null; const b = Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)), [name, line, ele] = (await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text()).split("\n"); return unpack({ name, line, ele }); }

// ---- a ride as a line through the scene -----------------------------------------------------------------------------
export const STEP = 3;
const blur = (a, r) => { const n = a.length, o = new Float64Array(n), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) / r * 2) ** 2) / 2)), s = w.reduce((x, y) => x + y); for (let i = 0; i < n; i++) { const m = Math.min(r, i, n - 1 - i); if (m === r) { let v = 0; for (let k = -r; k <= r; k++) v += a[i + k] * w[k + r]; o[i] = v / s; } else { let v = 0, q = 0; for (let k = -m; k <= m; k++) { v += a[i + k] * w[k + r]; q += w[k + r]; } o[i] = v / q; } } return o; };
export class Route {
  constructor({ name, points }) {
    this.name = name; this.fitted = false; const Q = []; for (const [a, b, z] of points) { const [x, y] = project(a, b), l = Q.at(-1); if (!l || Math.hypot(x - l[0], y - l[1]) > .5) Q.push([x, y, z]); } this.lay(Q);
  }
  // Q: the line as [x, y, height or null].
  lay(Q) {
    const D = [0]; for (let i = 1; i < Q.length; i++) D.push(D[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
    const L = D.at(-1), n = this.n = Math.max(4, Math.round(L / STEP) + 1), X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n); this.hasZ = Q.every((q) => q[2] !== null); for (let i = 0, k = 1; i < n; i++) { const s = Math.min(L, i * L / (n - 1)); while (k < Q.length - 1 && D[k] < s) k++; const f = (s - D[k - 1]) / (D[k] - D[k - 1] || 1), a = Q[k - 1], b = Q[k]; X[i] = a[0] + (b[0] - a[0]) * f; Y[i] = a[1] + (b[1] - a[1]) * f; Z[i] = this.hasZ ? a[2] + (b[2] - a[2]) * f : 0; }
    // corners of a drawn route become curves of a few metres, and its heights are evened out over 40 m
    this.L = L; this.step = L / (n - 1); this.X = blur(X, 3); this.Y = blur(Y, 3); this.Z = blur(Z, 14); let up = 0, lo = this.Z[0]; for (const z of this.Z) { if (z > lo + 2) { up += z - lo; lo = z; } else if (z < lo) lo = z; } this.up = up;
    // the speed each bend allows, looking ahead far enough to brake for it
    const V = this.V = new Float32Array(n).fill(99), h = (i) => Math.atan2(this.Y[Math.min(n - 1, i + 1)] - this.Y[Math.max(0, i - 1)], this.X[Math.min(n - 1, i + 1)] - this.X[Math.max(0, i - 1)]); for (let i = 1; i < n - 1; i++) { let d = h(Math.min(n - 1, i + 1)) - h(i - 1); d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / (2 * this.step); V[i] = Math.max(2.2, Math.sqrt(3.6 / Math.max(d, 1e-4))); } for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * 2.6 * this.step));
  }
  at(a, s) { const u = Math.max(0, Math.min(this.n - 1.001, s / this.step)), i = u | 0, f = u - i; return a[i] + (a[i + 1] - a[i]) * f; }
  // Place and direction s metres along.
  pose(s) { const x = this.at(this.X, s), y = this.at(this.Y, s), dx = this.at(this.X, s + 2) - this.at(this.X, s - 2), dy = this.at(this.Y, s + 2) - this.at(this.Y, s - 2), l = Math.hypot(dx, dy) || 1; return [x, y, dx / l, dy / l]; }
  // Heights for a small drawing of the ride, n numbers.
  profile(n) { return Array.from({ length: n }, (_, i) => this.at(this.Z, i / (n - 1) * this.L)); }
  // The share of the ride that lies in blocks for which `has` says yes.
  inside(has) { let k = 0; for (let i = 0; i < this.n; i += 7) k += has([this.X[i], this.Y[i]]) ? 1 : 0; return k / Math.ceil(this.n / 7); }
}
