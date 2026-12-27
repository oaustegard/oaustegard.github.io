// Sotra Bridge and Askøy Bridge, the two suspension bridges in the west. Their far ends stand on the coarse land outside the squares, so they belong to no square and are drawn from anywhere.
// pipeline/crossings.py measured decks, towers and cables on the survey; the shapes of the towers and the truss of Sotra Bridge follow photographs.
import { Builder, M, lines, lineMat } from "./build.js";
import { prop } from "./props.js";
import { scene } from "./world.js";
import { gather } from "./areas.js";
import { planks } from "./data.js";
import { Line, sweep, leg, finish, along, offset } from "./bridges.js";
const CONC = 0xb4b0a6, OLD = 0xa39d90, mix = (a, b, k) => a + (b - a) * k, sum = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, wire = lineMat([.045, .047, .05], .85, 520);
const key = (x, y) => Math.floor(x) * 1e6 + Math.floor(y);

// The deck of one bridge as ground to stand on, for Lands.all. It lies outside every box, so it is only ever asked through beyond().
class Deck {
  constructor() { this.out = new Map(); this.foot = new Set(); this.m = { mid: { box: [1, 1, 0, 0] } }; }
  footway(x, y) { return this.foot.has(key(x, y)); }
  tube() { return null; }
  outer(x, y) { return this.out.get(key(x, y)); }
  beyond(x, y, z) { return planks((u, v) => this.out.get(key(u, v)), x, y, z); }
}

// A leg from its foot to its head, leaning if they are not above each other: `a` metres along the road and `c` across it.
function post(b, foot, head, yaw, a0, c0, a1, c1) { const C = Math.cos(yaw), S = Math.sin(yaw), sec = (p, a, c) => [[a, -c], [a, c], [-a, c], [-a, -c]].map(([u, v]) => [p[0] + (u * C - v * S) / 2, p[1] + (u * S + v * C) / 2, p[2]]); const r = [sec(foot, a0, c0), sec(head, a1, c1)]; b.loft(r, { close: true, flat: true }).quad(...r[1]); }

function build(S, hills) {
  const l = new Line(S.p), E = S.edge, truss = !!S.side, H = truss ? 5 : 3, col = truss ? OLD : CONC, b = new Builder(), mid = S.towers.map((t) => [0, 1].map((i) => (t[0][i] + t[1][i]) / 2)), s = mid.map((m) => along(l, ...m)), W = E[1] - E[0], cx = (E[0] + E[1]) / 2;
  const bed = (x, y, d) => Math.min(hills(x, y), S.ground[Math.min(S.ground.length - 1, Math.round(d / 8))]);
  // the towers: two legs of concrete, joined by a beam at the top and one under the deck
  const heads = S.towers.map((t, k) => { const yaw = l.yaw(s[k]), D = Math.sqrt(sum(...t)), deck = l.raw(s[k])[2]; b.color(col, M.plaster);
    const legs = t.map((p, i) => { const q = t[1 - i], u = [(p[0] - q[0]) / D, (p[1] - q[1]) / D], z = Math.min(p[2], hills(p[0], p[1])) - 4, at = (h) => { const f = S.spread * (S.top - h) / (S.top - z); return [p[0] + u[0] * f, p[1] + u[1] * f, h]; }; post(b, at(z), at(S.top), yaw, truss ? 4.6 : 6.4, truss ? 3 : 4, truss ? 3.8 : 4.4, 2.7); const g = at(z); b.push(g[0], g[1], 0, yaw).box(0, 0, z, truss ? 7 : 11, truss ? 5 : 8, Math.max(5, Math.max(0, p[2]) - z + 1.5)).pop(); return at; });
    const beam = (z, h, a) => { const [p, q] = legs.map((f) => f(z + h / 2)); b.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 0, yaw).box(0, 0, z, a, Math.sqrt(sum(p, q)) - 1.5, h).pop(); };
    if (truss) { beam(S.top - 8, 7.8, 3); beam(deck - H - 8.6, 8, 3); beam(deck - H - 31, 8, 1.6); } else { beam(S.top - 10, 7, 3.4); beam(deck - H - 7, 6, 4); }
    b.color(0xff3020, M.red); for (const f of legs) { const p = f(S.top); b.tube(p, [p[0], p[1], p[2] + .8], .22, .22, 6, true); } b.color(col, M.plaster); return t; });
  // the approaches: concrete beams on columns, with a heavier pier where the suspended deck ends
  const [a, c] = S.side || s, ring = truss ? [[E[0], .08], [E[0], -.4], [E[0] + 1.6, -.6], [E[0] + 1.9, -2.1], [E[1] - 1.9, -2.1], [E[1] - 1.6, -.6], [E[1], -.4], [E[1], .08]] : null, under = truss ? 2.1 : H, step = truss ? 30 : 36;
  if (truss) for (const [p, q] of [[0, a], [c, l.L]]) sweep(b, l, p, q, 8, () => ring);
  const pier = (d, u, w) => { const q = l.at(d, cx), z = bed(q[0], q[1], d), t = q[2] - under; if (t - z > 1.5) leg(b, q[0], q[1], l.yaw(d), z - 3, t + .1, u, w); };
  for (const [p, q] of [[0, a], [c, l.L]]) { const n = Math.floor((q - p) / step); for (let i = 1; i < n; i++) pier(mix(p, q, i / n), 1.3, W * .55); }
  { const q = l.at(6, cx), z = bed(q[0], q[1], 12); b.push(q[0], q[1], 0, l.yaw(6)).box(0, 0, z - 6, 12, W - .3, Math.max(1, q[2] - .5 - z + 6)).pop(); }
  if (truss) for (const d of S.side) { const q = l.at(d, cx), z = bed(q[0], q[1], d); b.push(q[0], q[1], 0, l.yaw(d)).box(0, 0, z - 3, 7, W + 2.4, Math.max(4, q[2] - 2.2 - z + 3)).pop(); for (const o of [-1, 1]) { const e = l.at(d, o * (W / 2 + .75)); b.push(e[0], e[1], 0, l.yaw(d)).box(0, 0, e[2] - 3, 5, 1, 3.6).pop(); } }
  else sweep(b, l, 0, l.L, 8, () => [[E[0], .08], [E[0], -.5], [E[0] + 3.4, -H], [E[1] - 3.4, -H], [E[1], -.5], [E[1], .08]]);
  for (const t of S.anchors || []) for (const p of t) { const z = Math.min(p[2] - 2, hills(p[0], p[1])); b.push(p[0], p[1], 0, l.yaw(p[1] < mid[0][1] ? s[0] : s[1])).box(0, 0, z - 3, 9, 4.4, p[2] + 1 - z + 3).pop(); }
  prop(b);
  if (truss) {      // the suspended deck: a plate on two steel trusses
    const t = new Builder(), n = Math.round((c - a) / 7), o = [E[0] + .3, E[1] - .3]; t.color(0x4d5150); sweep(t, l, a, c, 8, () => [[E[0], .08], [E[0], -.45], [E[1], -.45], [E[1], .08]]); t.color(0x454a49);
    for (let i = 0; i < n; i++) { const p = mix(a, c, i / n), q = mix(a, c, (i + 1) / n), m = (p + q) / 2; for (const e of o) t.tube(l.at(p, e, -.6), l.at(q, e, -.6), .2, .2, 4).tube(l.at(p, e, -H), l.at(q, e, -H), .2, .2, 4).tube(l.at(p, e, -.6), l.at(m, e, -H), .13, .13, 4).tube(l.at(m, e, -H), l.at(q, e, -.6), .13, .13, 4).tube(l.at(p, e, -.6), l.at(p, e, -H), .1, .1, 4); t.tube(l.at(p, o[0], -H), l.at(p, o[1], -H), .13, .13, 4).tube(l.at(p, o[i & 1], -H), l.at(q, o[1 - (i & 1)], -H), .1, .1, 4); } prop(t);
  }
  // main cables and hangers
  const w = new Builder(), seg = [], r = truss ? .2 : .25; w.color(0x6d7376, M.gloss); const len = s[1] - s[0], sag = S.top - S.low;
  for (const i of [0, 1]) {
    const [p, q] = [0, 1].map((k) => { const h = heads[k][i], m = mid[k], f = 1 - 1 / Math.sqrt(sum(h, m)); return [mix(m[0], h[0], f), mix(m[1], h[1], f), S.top + .3]; });
    const run = (P, Q, dip, da, db, hang) => { const n = Math.max(4, Math.round(Math.abs(db - da) / 12)), at = (t) => [mix(P[0], Q[0], t), mix(P[1], Q[1], t), mix(P[2], Q[2], t) - 4 * dip * t * (1 - t)]; for (let k = 0; k < n; k++) w.tube(at(k / n), at((k + 1) / n), r, r, 7); if (hang) for (let k = 1; k < n; k++) { const u = at(k / n), z = l.raw(mix(da, db, k / n))[2] - .3; if (u[2] - z < .4) continue; w.tube([u[0], u[1], z], u, .05, .05, 4); seg.push([[u[0], u[1], z], u]); } };
    run(p, q, sag, s[0], s[1], true);
    for (const [k, h] of [[0, p], [1, q]]) { if (truss) { const d = S.side[k], o = Math.sign(offset(l, s[k], h[0], h[1])) * (W / 2 + .75), e = l.at(d, o, .8); run(h, e, sag * ((d - s[k]) / len) ** 2, s[k], d, true); } else run(h, S.anchors[k][i], 0, 0, 60, false); }
  }
  prop(w); scene.add(lines(seg, wire));
  const lamps = []; for (let d = 20; d < l.L - 10; d += 40) if (s.every((v) => Math.abs(v - d) > 6)) lamps.push([0, 0, 0, d]); finish(l, E, S.path || 0, lamps, 9, 0, l.L, 1); return l;
}

export class Crossings {
  constructor(list, ground, region) {
    this.ground = ground; this.region = region; this.all = list.map((S) => {
      const q = gather(() => build(S, (x, y) => ground.hills(x, y))), l = q.out, deck = new Deck(), [R, L] = S.edge; for (let s = 0; s <= l.L; s += .5) for (let o = R + .5; o < L - .3; o += .5) { const v = l.at(s, o), k = key(v[0], v[1]); deck.out.set(k, v[2] + .03); if (S.path && o < S.path + 1.75) deck.foot.add(k); }
      return { S, q, deck, on: false, roads: region.across(...l.at(l.L / 2, (R + L) / 2).slice(0, 2), (L - R) / 2) };
    }); this.dated(0);
  }
  // Only those that stood in the year shown; 0 is today. No cars drive where one is missing.
  dated(year) { for (const c of this.all) { const on = !year || c.S.since <= year; c.q.show(on); for (const p of c.roads) on ? this.region.shut.delete(p) : this.region.shut.add(p); if (on !== c.on) { c.on = on; on ? this.ground.add(c.deck, []) : this.ground.remove(c.deck); } } this.region.cut = null; }
}
