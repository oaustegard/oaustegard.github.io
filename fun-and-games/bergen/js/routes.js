// Lanes for the cars, at Flatøy when the page loads and in the wider region when its data is made (pipeline/lanes.mjs). The map's lines (scene.json) stop where a two-way road becomes a dual carriageway, and the line of the two carriageways turns back on itself there.
// `routes` cuts those turns and joins the pieces, so that a car drives from the bridge onto the right-hand carriageway and on. No imports: pipeline/check_routes.mjs runs it in Node.
// A road may carry `side`, the metres from its middle to the middle of a lane, and `w`, its width. `mid` of a joined route says for each point how far the car has moved to the middle of a carriageway: 0 on a two-way road, 1 on a carriageway. Roads with `mixed` may also join main and side roads, and turn a corner where nothing leads straight on.
const TURN = 100 * Math.PI / 180, NEAR = 13, FAR = 120, ARM = 14, EASE = 40, BLEND = 20;     // a turn sharper than this is no road; metres between ends that belong together, and between those of a carriageway that lacks a short piece; metres from the end of a line to its roundabout; metres over which a car moves from its half of the road to the middle of a carriageway; metres on either side of a joint where the height is evened out
const flat = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), wrap = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), along = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), miles = (p) => { const s = [0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + flat(p[i - 1], p[i])); return s; };
// Where a one-way line turns back on itself.
function cusps(p) {
  const t = p.map((q, i) => i < 2 || i > p.length - 3 ? 0 : wrap(along(q, p[i + 2]) - along(p[i - 2], q))), out = [];
  for (let i = 0; i < t.length; i++) if (t[i] > TURN) { let k = i; while (i < t.length && t[i] > TURN * .6) { if (t[i] > t[k]) k = i; i++; } out.push(k); }
  return out;
}
const heading = (p, end) => { const n = p.length, k = Math.min(3, n - 1); return end ? along(p[n - 1 - k], p[n - 1]) : along(p[0], p[k]); };
export function routes(roads, side = 1.85) {
  const lanes = [], rings = []; roads.forEach((r, road) => {
    if (!r.one && flat(r.p[0], r.p.at(-1)) < 4) { rings.push(r.p.reduce((s, q, i) => { const o = r.p[i - 1] || r.p.at(-1); return s + o[0] * q[1] - q[0] * o[1]; }, 0) > 0 ? r.p : [...r.p].reverse()); return; }     // a roundabout, which the map does not mark as one-way: it is driven anticlockwise, from one road to the next
    if (!r.one) { const k = cusps(r.p)[0], p = k === undefined ? r.p : k > r.p.length / 2 ? r.p.slice(0, k) : r.p.slice(k + 1); lanes.push({ r, road, p, two: true }, { r, road, p: [...p].reverse(), two: true }); return; }
    let a = 0; for (const k of [...cusps(r.p), r.p.length - 1]) { if (k - a > 1) lanes.push({ r, road, p: r.p.slice(a, k + 1), two: false }); a = k; }
  });
  // the straightest way on, each lane once; two halves of the same dual carriageway never follow each other
  const ringed = (a, b) => rings.find((q) => q.some((v) => flat(v, a) < ARM) && q.some((v) => flat(v, b) < ARM)), pairs = []; for (const a of lanes) for (const b of lanes) { if (a === b || a.r.fast !== b.r.fast && !(a.r.mixed && b.r.mixed) || a.road === b.road && a.two) continue; const e = a.p.at(-1), d = flat(e, b.p[0]), u = heading(a.p, true), v = heading(b.p, false), w = along(e, b.p[0]); const corner = d < 3 && a.r.mixed && b.r.mixed && wrap(v - u) < 1.5; if (d < NEAR ? wrap(v - u) < .9 || corner : ringed(e, b.p[0]) ? wrap(v - u) < 1.2 : d < FAR && !a.two && !b.two && wrap(w - u) < .3 && wrap(v - w) < .3) pairs.push([wrap(v - u) + d * .05 + (a.r.fast !== b.r.fast) + (d < NEAR && wrap(v - u) >= .9 ? 2 : 0), a, b]); }
  for (const [, a, b] of pairs.sort((q, w) => q[0] - w[0])) if (!a.next && !b.prev) { a.next = b; b.prev = a; }
  const out = [], used = new Set(); for (const l of [...lanes.filter((q) => !q.prev), ...lanes]) {
    if (used.has(l)) continue; if (l.two && !l.next && !l.prev) { const m = lanes.find((q) => q !== l && q.road === l.road); if (!m.next && !m.prev) { used.add(l).add(m); out.push({ ...l.r, p: l.p }); continue; } }
    const C = []; for (let q = l; q && !used.has(q); q = q.next) { used.add(q); C.push(q); } const way = C.filter((q) => !q.two), long = C.reduce((m, q) => q.p.length > m.p.length ? q : m); out.push({ fast: long.r.fast, one: true, ...(way.length ? { w: Math.min(...way.map((q) => q.r.w ?? 0)) } : {}), ...weave(C, side, ringed) });
  }
  // slip roads that begin or end in the middle of another line stay empty: cars would come out of nowhere there
  return out.filter((r) => !(r.one && miles(r.p).at(-1) < 200 && [r.p[0], r.p.at(-1)].some((e) => out.some((q) => q !== r && q.p.some((v, i) => i > 3 && i < q.p.length - 4 && flat(v, e) < 4)))));
}
// The piece that is missing between two ends: round the roundabout, or an even curve with a point every 5 m.
function bend(a, b, ring) {
  const e = a.at(-1), f = b[0], d = flat(e, f), n = Math.round(d / 5), u = heading(a, true), v = heading(b, false), out = []; if (d < NEAR) return out;
  if (ring) { const at = (v) => ring.reduce((m, q, i) => flat(q, v) < flat(ring[m], v) ? i : m, 0), z = at(f), N = ring.length; for (let i = at(e); i !== z; i = (i + 1) % N) out.push(ring[i]); return out.slice(1); }
  for (let i = 1; i < n; i++) { const t = i / n, h = t * t * (3 - 2 * t), g = t * (1 - t) ** 2 * d, k = t * t * (t - 1) * d; out.push([e[0] + (f[0] - e[0]) * h + Math.cos(u) * g + Math.cos(v) * k, e[1] + (f[1] - e[1]) * h + Math.sin(u) * g + Math.sin(v) * k, e[2] + (f[2] - e[2]) * t]); } return out;
}
// One line for a chain of lanes: on the right half of a two-way road, in the middle of a one-way carriageway.
function weave(C, side, ringed) {
  const P = [], two = [], ends = [], half = []; for (const c of C) { let q = c.p; if (P.length) { if (flat(P.at(-1), q[0]) < .5) q = q.slice(1); q = [...bend(P, q, ringed(P.at(-1), q[0])), ...q]; ends.push(P.length - .5); } for (const v of q) { P.push([...v]); two.push(c.two); half.push(c.r.side ?? side); } }
  const s = miles(P), at = ends.map((k) => (s[k - .5] + s[k + .5]) / 2), J = at.flatMap((v, i) => { const a = ends[i] - .5, b = a + 1; return two[a] === two[b] ? [] : [[v, half[two[a] ? a : b]]]; });
  // the surveyed heights sag by a hand's breadth at the ends of a line
  for (const j of at) { const near = (v) => { let k = 0; for (let i = 0; i < s.length; i++) if (Math.abs(s[i] - v) < Math.abs(s[k] - v)) k = i; return k; }, a = near(j - BLEND), b = near(j + BLEND); for (let i = a + 1; i < b; i++) P[i][2] = P[a][2] + (P[b][2] - P[a][2]) * (s[i] - s[a]) / (s[b] - s[a]); }
  const off = s.map((v, i) => two[i] ? half[i] : J.reduce((m, [j, h]) => Math.max(m, h * (1 - Math.abs(v - j) / EASE)), 0)), mid = s.map((v, i) => two[i] ? 0 : J.reduce((m, [j]) => Math.min(m, Math.abs(v - j) / EASE), 1)), n = P.length, O = P.map((q, i) => { const a = P[Math.max(0, i - 2)], b = P[Math.min(n - 1, i + 2)], l = flat(a, b) || 1; return [q[0] + (b[1] - a[1]) / l * off[i], q[1] - (b[0] - a[0]) / l * off[i], q[2]]; });
  for (let turn = 0; turn < 3; turn++) { const w = O.map((q) => [...q]); for (let i = 1; i < n - 1; i++) if (at.some((j) => Math.abs(s[i] - j) < 18)) for (let k = 0; k < 2; k++) O[i][k] = (w[i - 1][k] + 2 * w[i][k] + w[i + 1][k]) / 4; }
  return { p: O.map((q) => q.map((v) => Math.round(v * 100) / 100)), mid };
}
