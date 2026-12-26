// Looks up addresses, streets, crossings and named places. The whole list is in the browser, so nothing that is typed here is sent anywhere.
import { join16, cumsum } from "./data.js";
import { project } from "./rides.js";
import { PLACES } from "./places.js";
// Words that maps and people shorten. Names are kept in the short form, and a typed word matches in either.
const SHORT = { street: "st", saint: "st", avenue: "ave", av: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct", place: "pl", boulevard: "blvd", parkway: "pkwy", terrace: "ter", terr: "ter", circle: "cir", highway: "hwy", square: "sq", trail: "trl", turnpike: "tpke", alley: "aly", mount: "mt", heights: "hts", center: "ctr", centre: "ctr", north: "n", south: "s", east: "e", west: "w", northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se" }, LONG = Object.keys(SHORT);
// The address list writes "Mc Auliffe", "Mac Arthur" and "De Russey" where people write one word, so such a beginning is joined to the word after it. "O Street" is left alone.
const words = (s) => s.normalize("NFD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/^(\d+[a-z]? )?(mc|mac|de|o(?! s| n[ew]\b)) (?=[a-z])/, "$1$2").split(" ").filter(Boolean), key = (s) => ` ${words(s).map((w) => SHORT[w] || w).join(" ")} `;
// What a typed word may look like in a key: the start of a word, or the short form of a word it begins.
const forms = (w) => SHORT[w] ? [` ${SHORT[w]} `] : [" " + w, ...(w.length > 2 ? [...new Set(LONG.filter((l) => l.startsWith(w)).map((l) => ` ${SHORT[l]} `))] : [])];
const hit = (k, F) => F.every((f) => f.some((v) => k.includes(v))), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), TAIL = new Set(["md", "maryland", "dc", "usa", "us"]);
const HALF = [1.5, 3, 4, 5.5, 7, 9];     // half the width of a road by its class
const near = (l, x, y) => { let best = { d: 1e9 }; for (let i = 1; i < l.X.length; i++) { const ax = l.X[i - 1], ay = l.Y[i - 1], u = l.X[i] - ax, v = l.Y[i] - ay, t = clamp(((x - ax) * u + (y - ay) * v) / (u * u + v * v || 1), 0, 1), px = ax + u * t, py = ay + v * t, d = Math.hypot(px - x, py - y); if (d < best.d) best = { d, x: px, y: py, a: Math.atan2(u, v) }; } return best; };
const box = (l) => l.box ||= [Math.min(...l.X), Math.min(...l.Y), Math.max(...l.X), Math.max(...l.Y)], touch = (a, b, m) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
export class Lookup {
  // D: find.bin.gz; streets: the Streets of streets.js; towns: [name, x, y, kind] from index.json; area(x, y) names the surroundings.
  constructor(D, streets, towns, area) {
    const M = D.meta; Object.assign(this, { streets, area, kinds: M.kinds, towns: M.towns }); this.num = new Uint16Array(join16(D.a).buffer); cumsum(this.num); const q = join16(D.q), n = this.num.length; this.X = cumsum(q.slice(0, n)); this.Y = cumsum(q.slice(n)); const p = join16(D.pq), m = M.places.length;
    // The numbers of one street in one town follow each other, lowest first.
    let o = 0; this.groups = Array.from(D.c, (c, i) => { const s = M.streets[D.s[i]], t = M.towns[D.t[i]], g = { s, t, k: key(s), a: o, b: o += c }; g.kt = g.k + key(t).slice(1); return g; }); this.starts = this.groups.map((g) => g.a);
    this.known = M.places.map((name, i) => ({ name, x: p[i], y: p[i + m], kind: this.kinds[D.pk[i]], k: key(name) })); this.spots = PLACES.map((q) => ({ name: q.name, id: q.id, x: q.look[0], y: q.look[1], kind: "Landmark", k: key(q.name) + key(q.id).slice(1) })); this.land = towns.map(([name, x, y, r]) => ({ name, x, y, r, kind: r < 2 ? "Town" : "Neighborhood", k: key(name) }));
    const by = new Map(); for (const l of streets.lines) if (l.name) (by.get(l.name) || by.set(l.name, []).get(l.name)).push(l); this.roads = [...by].map(([name, lines]) => ({ name, lines, k: key(name) }));
  }
  // Up to `most` answers, best first; `from` is where the reader is.
  search(text, from = [0, 0], most = 8) {
    const c = /(-?\d{1,2}\.\d{3,})\s*[,;/ ]\s*(-?\d{1,3}\.\d{3,})/.exec(text); if (c) { const [x, y] = project(+c[1], +c[2]); return Number.isFinite(x + y) && Math.abs(x) < 4e4 && Math.abs(y) < 4e4 ? [{ name: `${c[1]}, ${c[2]}`, sub: this.area(x, y) || "Coordinates", x, y }] : []; }
    const W = words(text); if (!W.length || W.join("").length < 2) return []; const F = W.map(forms), whole = key(text).trimEnd(), out = [];
    const rate = (e, bonus) => { const d = Math.hypot(e.x - from[0], e.y - from[1]) / 1000; return bonus + (e.k === whole + " " || e.id === W.join("") ? 90 : e.k.startsWith(whole) ? 30 : F[0].some((v) => e.k.startsWith(v)) ? 14 : 0) - e.k.length * .25 - Math.min(14, d * .7); }, add = (e, s) => out.push({ e, s });
    for (const e of this.spots) if (hit(e.k, F)) add(e, rate(e, 24)); for (const e of this.land) if (hit(e.k, F)) add(e, rate(e, e.r < 2 ? 26 : 12)); for (const e of this.known) if (hit(e.k, F)) add(e, rate(e, { Station: 9, Park: 5, School: 5, Library: 5, Hospital: 5, Museum: 5, Theater: 5 }[e.kind] || 0));
    // the best few streets by name, then each place in the area where such a street lies
    for (const r of this.named(F, whole)) for (const e of this.parts(r)) add(e, rate({ ...e, k: r.k }, 16) + Math.min(6, e.len / 500));
    for (const e of this.crossing(text)) add(e, 90 - Math.hypot(e.x - from[0], e.y - from[1]) / 2000); for (const [e, s] of this.address(W, from)) add(e, s);
    if (!out.length && /^\d+[a-z]?$/.test(W[0]) && W.length > 1) return this.search(W.slice(1).filter((w) => !TAIL.has(w) && !/^\d{5}$/.test(w)).join(" "), from, most).filter((e) => e.kind === "Street").map((e) => ({ ...e, sub: `${e.sub}. ${W[0]} is not on the map; this is the whole street` }));
    out.sort((a, b) => b.s - a.s); const got = []; for (const { e } of out) { if (got.length === most) break; if (got.some((g) => g.k === e.k && e.k && Math.hypot(g.x - e.x, g.y - e.y) < 500)) continue; got.push(e); }
    return got.map((e) => ({ ...e, sub: e.sub || [e.kind, this.area(e.x, e.y)].filter((v, i, a) => v && v !== e.name && a.indexOf(v) === i).join(", ") }));
  }
  named(F, whole, most = 12) { return this.roads.filter((r) => hit(r.k, F)).map((r) => [r, (r.k.startsWith(whole) ? 0 : 50) + r.k.length]).sort((a, b) => a[1] - b[1]).slice(0, most).map((q) => q[0]); }
  // Streets of one name in different towns are different streets: lines that lie within 250 m of each other belong together.
  parts(r) {
    if (r.parts) return r.parts; const S = []; for (const l of r.lines) { const b = box(l), T = S.filter((s) => s.some((o) => touch(box(o), b, 250))); const all = [l, ...T.flat()]; for (const t of T) S.splice(S.indexOf(t), 1); S.push(all); }
    r.parts = S.map((L) => { const len = L.reduce((s, l) => s + l.S.at(-1), 0), b = [Math.min(...L.map((l) => box(l)[0])), Math.min(...L.map((l) => box(l)[1])), Math.max(...L.map((l) => box(l)[2])), Math.max(...L.map((l) => box(l)[3]))], c = L.map((l) => near(l, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2)).sort((p, q) => p.d - q.d)[0]; return { name: r.name, kind: L.some((l) => l.k) ? "Street" : "Path", k: r.k + Math.round(c.x) + "," + Math.round(c.y), x: c.x, y: c.y, yaw: c.a, len, lines: L, box: b }; }).sort((a, b) => b.len - a.len); r.parts = r.parts.filter((p, i) => !i || p.len > 80).slice(0, 5); return r.parts;
  }
  // "Connecticut & Knowles": where two streets meet.
  crossing(text) {
    const m = text.split(/\s*[&/+@]\s*|\s+(?:and|at)\s+/i).filter((s) => s.trim()); if (m.length !== 2) return []; const [A, B] = m.map((s) => { const W = words(s); return W.length ? this.named(W.map(forms), key(s).trimEnd(), 10) : []; }), out = [];
    for (const a of A) for (const b of B) { if (a === b) continue; const P = []; for (const l of a.lines) for (const o of b.lines) { if (!touch(box(l), box(o), 12)) continue; for (const [p, q] of [[l, o], [o, l]]) for (let i = 0; i < p.X.length; i++) { const e = near(q, p.X[i], p.Y[i]); if (e.d < 12 && !P.some((v) => Math.hypot(v.x - e.x, v.y - e.y) < 120)) P.push(e); } for (const e of cross(l, o)) if (!P.some((v) => Math.hypot(v.x - e.x, v.y - e.y) < 120)) P.push(e); } for (const e of P) out.push({ name: `${a.name} & ${b.name}`, kind: "Crossing", x: e.x, y: e.y, yaw: e.a, k: a.k + b.k }); if (out.length > 24) return out; }
    return out;
  }
  // [answer, score] for a house number and a street, with or without the town. Where the number is not on the map, the closest ones on that street.
  address(W, from) {
    if (!/^\d+[a-z]?$/.test(W[0]) || W.length < 2) return []; const n = parseInt(W[0]), R = W.slice(1); if (R[0] === "rear") R.shift(); if (R[0] === "1" && R[1] === "2" && R[2] && !/^st/.test(R[2])) R.splice(0, 2);     // "1744 1/2 Swann Street" is at 1744; 9 1/2 Street is a street
    while (R.length > 1 && (TAIL.has(R.at(-1)) || /^\d{5}$/.test(R.at(-1)))) R.pop();
    let G = []; for (let c = R.length; c && !G.length; c--) { const F = R.slice(0, c).map(forms), k = ` ${R.slice(0, c).map((w) => SHORT[w] || w).join(" ")}`; G = this.groups.filter((g) => hit(g.kt, F) && F[0].some((v) => g.k.includes(v))).map((g) => [g, k]); }
    const at = (i, g) => ({ name: `${this.num[i]} ${g.s}`, sub: g.t, kind: "Address", street: g.k, x: this.X[i], y: this.Y[i], k: `${this.num[i]}${g.kt}` }), far = (i) => Math.hypot(this.X[i] - from[0], this.Y[i] - from[1]) / 1000, exact = [], close = [];
    for (const [g, k] of G) { let a = g.a, b = g.b; while (a < b) { const m = a + b >> 1; this.num[m] < n ? a = m + 1 : b = m; } const s = (g.kt.startsWith(k) ? 20 : 0) - g.kt.length * .2; if (a < g.b && this.num[a] === n) exact.push([at(a, g), 100 + s - Math.min(14, far(a) * .7)]); else for (const i of [a - 1, a]) if (i >= g.a && i < g.b && Math.abs(this.num[i] - n) <= 60) close.push([{ ...at(i, g), sub: `${g.t}. ${n} is not on the map; this is close to it` }, 60 + s - Math.abs(this.num[i] - n) * .3]); }
    return exact.length ? exact : close.sort((a, b) => b[1] - a[1]).slice(0, 3);
  }
  // A name for a spot that was tapped on the map.
  what(x, y) {
    let i = -1, low = 35; for (let j = 0; j < this.X.length; j++) { const dx = this.X[j] - x, dy = this.Y[j] - y; if (dx < low && dx > -low && dy < low && dy > -low) { const d = Math.hypot(dx, dy); if (d < low) { low = d; i = j; } } }
    let p = null, d1 = 18; for (const q of this.known) { const d = Math.hypot(q.x - x, q.y - y); if (d < d1) { d1 = d; p = q; } } const area = this.area(x, y) || ""; if (p && d1 < low + 4) return { name: p.name, sub: [p.kind, area].filter(Boolean).join(", "), x, y };
    let s = null, d2 = 14; for (const l of this.streets.around(x, y, 60)) { if (!l.name) continue; const e = near(l, x, y); if (e.d < d2) { d2 = e.d; s = { ...e, l }; } } if (s && d2 < low) return { name: s.l.name, sub: area, x, y, yaw: s.a };
    if (i >= 0) { let a = 0, b = this.starts.length; while (b - a > 1) { const m = a + b >> 1; this.starts[m] <= i ? a = m : b = m; } return { name: `${this.num[i]} ${this.groups[a].s}`, sub: this.groups[a].t, x, y }; } return { name: area ? `Near ${area}` : "This spot", sub: "", x, y };
  }
  // Where to stand to look at (x, y): at the side of the nearest road, on the side of (x, y); a house is seen from the street of its address if that is near. For a spot on the road itself, beside it and a little way back. Also the road's own nearest point, for a bike.
  kerb(x, y, street) {
    let best = null, low = 200; for (const l of this.streets.around(x, y, 200)) { if (!l.k) continue; const e = near(l, x, y); const s = e.d - (street && key(l.name || "") === street ? 60 : 0); if (e.d < 200 && s < low) { low = s; best = { ...e, half: HALF[l.k] }; } } if (!best) return null; const road = { x: best.x, y: best.y, yaw: best.a }, on = best.d < best.half + 2, u = Math.sin(best.a), v = Math.cos(best.a);
    if (on) return { x: best.x + v * (best.half + 3) - u * 14, y: best.y - u * (best.half + 3) - v * 14, road }; const t = Math.min(.5, (best.half + 1) / best.d); return { x: best.x + (x - best.x) * t, y: best.y + (y - best.y) * t, road };
  }
}
// The points where two lines cross.
function* cross(l, o) { for (let i = 1; i < l.X.length; i++) { const ax = l.X[i - 1], ay = l.Y[i - 1], ux = l.X[i] - ax, uy = l.Y[i] - ay; for (let j = 1; j < o.X.length; j++) { const bx = o.X[j - 1], by = o.Y[j - 1], vx = o.X[j] - bx, vy = o.Y[j] - by, d = ux * vy - uy * vx; if (!d) continue; const t = ((bx - ax) * vy - (by - ay) * vx) / d, s = ((bx - ax) * uy - (by - ay) * ux) / d; if (t >= 0 && t <= 1 && s >= 0 && s <= 1) yield { x: ax + ux * t, y: ay + uy * t, a: Math.atan2(ux, uy) }; } } }
