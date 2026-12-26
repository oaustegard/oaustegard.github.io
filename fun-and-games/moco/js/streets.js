// Middle lines and names of the streets. They tell where a ride turns and draw its two maps.
import { join32, cumsum } from "./data.js";
const CELL = 400, key = (i, j) => i * 4096 + j, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export class Streets {
  constructor(D) {
    const P = join32(D.p), m = P.length / 2; this.names = D.meta.names; this.lines = []; this.grid = new Map(); let o = 0;
    for (let q = 0; q < D.n.length; q++) {
      const n = D.n[q], X = cumsum(P.slice(o, o + n)), Y = cumsum(P.slice(m + o, m + o + n)), l = { X, Y, k: D.k[q] & 7, one: D.k[q] > 7, name: this.names[D.i[q]], q, S: new Float32Array(n) }; o += n; this.lines.push(l); const seen = new Set();
      for (let i = 1; i < n; i++) { const L = Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]), c = Math.ceil(L / 20); l.S[i] = l.S[i - 1] + L; for (let j = 0; j <= c; j++) { const g = key(Math.floor((X[i - 1] + (X[i] - X[i - 1]) * j / c) / CELL) + 2048, Math.floor((Y[i - 1] + (Y[i] - Y[i - 1]) * j / c) / CELL) + 2048); if (!seen.has(g)) { seen.add(g); let a = this.grid.get(g); if (!a) this.grid.set(g, a = []); a.push(l); } } }
    }
    // a street that is closed to cars is stored as a path, but it has the name of a street
    const named = new Set(this.lines.filter((l) => l.k && l.name).map((l) => l.name)); for (const l of this.lines) l.road = l.k > 0 || named.has(l.name);
  }
  *around(x, y, r) { const seen = new Set(); for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((y - r) / CELL); j <= Math.floor((y + r) / CELL); j++) for (const l of this.grid.get(key(i + 2048, j + 2048)) || []) if (!seen.has(l)) { seen.add(l); yield l; } }
  // The street along the direction (dx, dy) nearest to a point; `keep` is a line to prefer.
  at(x, y, dx, dy, reach = 14, keep = null, least = .8) {
    let best = null, low = 1e9; for (const l of this.around(x, y, reach)) for (let i = 1; i < l.X.length; i++) { const ax = l.X[i - 1], ay = l.Y[i - 1], u = l.X[i] - ax, v = l.Y[i] - ay, L2 = u * u + v * v, t = clamp(((x - ax) * u + (y - ay) * v) / L2, 0, 1), d = Math.hypot(ax + u * t - x, ay + v * t - y); if (d > reach || Math.abs(u * dx + v * dy) / Math.sqrt(L2) < least) continue; const s = d + (l.k ? 0 : 2) + (l.name ? 0 : 3) - (l === keep ? 4 : 0); if (s < low) { low = s; best = l; } } return best;
  }
  // The road along (dx, dy) nearest to a point, never a path, and against one-way traffic only where no other is near: { d, x, y } on its middle line.
  road(x, y, dx, dy, reach, keep) { let best = null, low = 1e9; for (const l of this.around(x, y, reach)) if (l.k) for (let i = 1; i < l.X.length; i++) { const ax = l.X[i - 1], ay = l.Y[i - 1], u = l.X[i] - ax, v = l.Y[i] - ay, L2 = u * u + v * v, t = clamp(((x - ax) * u + (y - ay) * v) / L2, 0, 1), px = ax + u * t, py = ay + v * t, d = Math.hypot(px - x, py - y); if (d > reach || Math.abs(u * dx + v * dy) / Math.sqrt(L2) < .8) continue; const s = d - (l === keep ? 6 : 0) + (l.one && u * dx + v * dy < 0 ? 14 : 0); if (s < low) { low = s; best = { l, d, x: px, y: py }; } } return best; }
  // Routes from a planner often follow the sidewalk that is mapped beside a road. Such stretches are moved to the road itself.
  fit(r) {
    if (r.fitted) return; r.fitted = true; const n = r.n, U = new Float64Array(n), V = new Float64Array(n), off = new Uint8Array(n); let keep = null; for (let i = 0; i < n; i++) { const [x, y, dx, dy] = r.pose(i * r.step), q = this.road(x, y, dx, dy, 32, keep); keep = q?.l; if (q && q.d > 2) { off[i] = 1; U[i] = q.x - x; V[i] = q.y - y; } }
    let any = false; for (let i = 0; i < n;) { if (!off[i]) { i++; continue; } let j = i; while (j < n && off[j]) j++; if ((j - i) * r.step < 24) for (let k = i; k < j; k++) off[k] = U[k] = V[k] = 0; else any = true; i = j; }
    // a stretch is reached and left over a few metres
    const soft = (A) => { let a = A; for (let t = 0; t < 2; t++) { const b = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = -2; k <= 2; k++) if (i + k >= 0 && i + k < n) { s += a[i + k]; c++; } b[i] = s / c; } a = b; } return a; }, A = soft(U), B = soft(V), Q = []; for (let i = 0; i < n; i++) { const p = [r.X[i] + A[i], r.Y[i] + B[i], r.hasZ ? r.Z[i] : null], l = Q.at(-1); if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > .8) Q.push(p); }
    const M = this.mend(Q); if (any || M) r.lay(M || Q);
  }
  // Where the line P of a ride leaves the roads for less than 150 m, across a creek or along a path, it goes round by road if that is short enough. Null if nothing changes. A way out and back stays.
  mend(P) {
    const n = P.length, on = P.map(([x, y]) => !!this.near(x, y, 5)), S = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const Q = []; let any = false, i = 0; while (i < n) {
      if (on[i]) { Q.push(P[i++]); continue; } let j = i; while (j < n) { if (!on[j]) { j++; continue; } let k = j; while (k < n && on[k] && S[k] - S[j] < 45) k++; if (k < n && !on[k]) j = k; else break; }     // a road touched for less than 45 m does not end the gap
      const a = i - 1, b = j, gap = b < n ? S[b] - S[Math.max(a, 0)] : 0, w = i && gap > 12 && gap < 150 && Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]) > gap * .4 ? this.link(P[a], P[b], 2 * gap + 60) : null;
      if (w) { any = true; const h = P[a][2], f = (P[b][2] - h) / (w.length - 1); w.forEach(([x, y], k) => Q.push([x, y, h === null ? null : h + f * k])); } else for (; i < j; i++) Q.push(P[i]); i = j;
    }
    return any ? Q : null;
  }
  // The nearest place on a road, whatever its direction: { l, i, d, x, y }, between the points i - 1 and i of the line l.
  near(x, y, reach) { let best = null; for (const l of this.around(x, y, reach)) if (l.road) for (let i = 1; i < l.X.length; i++) { const ax = l.X[i - 1], ay = l.Y[i - 1], u = l.X[i] - ax, v = l.Y[i] - ay, t = clamp(((x - ax) * u + (y - ay) * v) / (u * u + v * v), 0, 1), px = ax + u * t, py = ay + v * t, d = Math.hypot(px - x, py - y); if (d < (best ? best.d : reach)) best = { l, i, d, x: px, y: py }; } return best; }
  // The shortest way by road from a to b, as points, or null if it is longer than `most`.
  link(a, b, most) {
    const A = this.near(a[0], a[1], 9), B = this.near(b[0], b[1], 9); if (!A || !B) return null; const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, N = [], E = [], of = new Map(), node = (x, y) => (N.push([x, y]), E.push([]), N.length - 1), tie = (p, q) => { const d = Math.hypot(N[p][0] - N[q][0], N[p][1] - N[q][1]); E[p].push([q, d]); E[q].push([p, d]); };
    const L = [...this.around(cx, cy, most)].filter((l) => l.road); for (const l of L) { const v = []; for (let i = 0; i < l.X.length; i++) { v.push(node(l.X[i], l.Y[i])); if (i) tie(v[i - 1], v[i]); } of.set(l, v); }
    const hook = (p, q) => { const v = of.get(q.l); if (!v) return; const m = node(q.x, q.y); tie(m, v[q.i - 1]); tie(m, v[q.i]); tie(m, p); }, end = (p) => { const q = node(p.x, p.y); hook(q, p); return q; };
    // a road that ends on another one joins it there; one that crosses it without an end, such as a bridge over it, does not
    for (const l of L) for (const i of [0, l.X.length - 1]) for (const o of L) { if (o === l || Math.hypot(l.X[i] - cx, l.Y[i] - cy) > most) continue; let best = null; for (let j = 1; j < o.X.length; j++) { const ax = o.X[j - 1], ay = o.Y[j - 1], u = o.X[j] - ax, v = o.Y[j] - ay, t = clamp(((l.X[i] - ax) * u + (l.Y[i] - ay) * v) / (u * u + v * v), 0, 1), x = ax + u * t, y = ay + v * t, d = Math.hypot(x - l.X[i], y - l.Y[i]); if (d < (best ? best.d : 2.5)) best = { l: o, i: j, d, x, y }; } if (best) hook(of.get(l)[i], best); }
    const s = end(A), t = end(B); if (A.l === B.l && A.i === B.i) tie(s, t); const D = new Float64Array(N.length).fill(1e9), P = new Int32Array(N.length).fill(-1), done = new Uint8Array(N.length); D[s] = 0;
    for (;;) { let q = -1; for (let i = 0; i < D.length; i++) if (!done[i] && D[i] <= most && (q < 0 || D[i] < D[q])) q = i; if (q < 0) return null; if (q === t) break; done[q] = 1; for (const [o, d] of E[q]) if (D[q] + d < D[o]) { D[o] = D[q] + d; P[o] = q; } }
    const W = []; for (let q = t; q >= 0; q = P[q]) W.push(N[q]); return W.reverse();
  }
  // Every place where a rider has to choose: { s, a: the angle (left is positive), name, way: "left" and so on, text }.
  turns(r) {
    const W = 6, n = Math.floor(r.L / W), on = []; let last = null; for (let i = 0; i <= n; i++) { const [x, y, dx, dy] = r.pose(i * W); on.push(last = this.at(x, y, dx, dy, 14, last)); }
    const dir = (s) => { const [, , dx, dy] = r.pose(clamp(s, 2, r.L - 2)); return Math.atan2(dy, dx); }, A = Float32Array.from({ length: n + 1 }, (_, i) => wrap(dir(i * W + 22) - dir(i * W - 22))), out = [];
    // the name most of the stretch from a to b has
    const most = (a, b) => { const c = new Map(); let top = null, k = 0; for (let i = clamp(Math.round(a / W), 0, n); i <= clamp(Math.round(b / W), 0, n); i++) { const l = on[i], q = l ? l.name || (l.k ? "" : "path") : "?", v = (c.get(q) || 0) + 1; c.set(q, v); if (v > k) { k = v; top = q; } } return top; };
    for (let i = 4; i < n - 3; i++) {
      const a = A[i], m = Math.abs(a); if (m < .42) continue; let peak = true; for (let j = -5; j <= 5; j++) if (j && (Math.abs(A[i + j] || 0) > m || Math.abs(A[i + j] || 0) === m && j < 0)) peak = false; if (!peak) continue;
      const s = i * W, [x, y] = r.pose(s), h0 = dir(s - 24), h1 = dir(s + 24), arm = (h) => [18, 30].every((d) => this.at(x + Math.cos(h) * d, y + Math.sin(h) * d, Math.cos(h), Math.sin(h), 8, null, .85)), from = most(s - 70, s - 18), to = most(s + 18, s + 90), other = from !== to && to !== "?", junction = arm(h0) || arm(h1 + Math.PI);
      if (!(junction && (other || m > .7) || other && m > .7)) continue; if (out.length && s - out.at(-1).s < 28 && Math.sign(a) === Math.sign(out.at(-1).a) && out.at(-1).name === to) continue;
      const side = a > 0 ? "left" : "right"; out.push({ s, a, way: m > 2.7 ? "back" : m > 2.1 ? "sharp " + side : m < .8 ? "bear " + side : side, to, from });
    }
    // where the next turn follows at once, the street between the two is named, and the second turn is told along with the first
    const verb = (t) => t.way === "back" ? "turn around" : t.way; out.forEach((t, i) => { const next = out[i + 1], soon = next && next.s - t.s < 90, to = soon ? most(t.s + 12, next.s - 12) : t.to; t.name = /^[?]?$/.test(to) ? "" : to === "path" ? "the path" : to; const v = verb(t); t.text = v[0].toUpperCase() + v.slice(1) + (t.name ? to !== t.from ? ` onto ${t.name}` : `, stay on ${t.name}` : "") + (soon ? `, then ${verb(next)}` : ""); });
    return out;
  }
}
// The shape of an arrow for a turn through the angle a, in a square from -1 to 1 with y down.
export function arrow(c, a, R, w) { const t = clamp(a, -2.9, 2.9), ex = -Math.sin(t), ey = -Math.cos(t), cy = .18, L = .82; c.save(); c.scale(R, R); c.lineWidth = w; c.lineCap = "butt"; c.lineJoin = "round"; c.beginPath(); c.moveTo(0, .95); c.lineTo(0, cy); const tx = ex * (L - .34), ty = cy + ey * (L - .34); c.lineTo(tx, ty); c.stroke(); c.beginPath(); c.moveTo(ex * L, cy + ey * L); c.lineTo(tx - ey * .4, ty + ex * .4); c.lineTo(tx + ey * .4, ty - ex * .4); c.closePath(); c.fill(); c.restore(); }

// ---- the two maps -----------------------------------------------------------------------------------------------------
const INK = "#efe9dd", OCHRE = "#dda038", DARK = "#0e171c", FAR = [-40000, 38000, 80000, 72000];     // where the satellite picture lies: west, north, width, height
const path = (c, r, a, b, f) => { const i0 = clamp(Math.floor(a / r.step), 0, r.n - 1), i1 = clamp(Math.ceil(b / r.step), 0, r.n - 1), k = f || 1; c.beginPath(); for (let i = i0; i < i1; i += k) i === i0 ? c.moveTo(r.X[i], r.Y[i]) : c.lineTo(r.X[i], r.Y[i]); c.lineTo(r.X[i1], r.Y[i1]); };
const dot = (c, x, y, r, fill, edge = DARK) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); c.lineWidth = r * .4; c.strokeStyle = edge; c.stroke(); };
// The surroundings of the bike, with the way it is going at the top. `others` are [x, y, colour].
export function mini(cv, { streets, route, s, x, y, h, others = [], turn }) {
  const w = cv.clientWidth, d = Math.min(3, devicePixelRatio || 1), c = cv.getContext("2d"); if (!w) return; if (cv.width !== Math.round(w * d)) cv.width = cv.height = Math.round(w * d); const R = w / 2, k = R / 230, view = 1.25 * 230 * 1.42;     // pixels to the metre
  c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = "#18242b"; c.fillRect(0, 0, w, w); c.translate(R, R * 1.3); c.scale(k, -k); c.rotate(Math.PI / 2 - h); c.translate(-x, -y); c.lineCap = c.lineJoin = "round";
  if (streets) for (const lit of [0, 1]) for (const l of streets.around(x, y, view)) { if (!l.k && !lit) continue; c.beginPath(); for (let i = 0; i < l.X.length; i++) i ? c.lineTo(l.X[i], l.Y[i]) : c.moveTo(l.X[i], l.Y[i]); const q = [3, 7, 9, 12, 15, 19][l.k]; c.lineWidth = lit ? q : q + 5; c.strokeStyle = lit ? l.k ? ["", "#4a5b62", "#5a6b71", "#6b7a7e", "#7d898b", "#8b9594"][l.k] : "#5d7a5f" : "#0e171c"; c.stroke(); }
  if (route) { path(c, route, Math.max(0, s - 700), s); c.lineWidth = 9; c.strokeStyle = "#8a6a34"; c.stroke(); path(c, route, s, Math.min(route.L, s + 1200)); c.lineWidth = 16; c.strokeStyle = DARK; c.stroke(); c.lineWidth = 11; c.strokeStyle = OCHRE; c.stroke(); if (turn) { const [a, b] = route.pose(turn.s); dot(c, a, b, 10, INK); } const [ex, ey] = route.pose(route.L); if (route.L - s < 1200) dot(c, ex, ey, 13, "#e9604b"); }
  for (const [a, b, col] of others) dot(c, a, b, 7.5, col); c.translate(x, y); c.rotate(h); c.beginPath(); c.moveTo(19, 0); c.lineTo(-12, 12); c.lineTo(-6, 0); c.lineTo(-12, -12); c.closePath(); c.fillStyle = INK; c.strokeStyle = DARK; c.lineWidth = 5; c.stroke(); c.fill();
  c.setTransform(d, 0, 0, d, 0, 0); const n = h - Math.PI / 2, q = R - 13; c.translate(R + Math.sin(n) * q, R - Math.cos(n) * q); c.fillStyle = DARK; c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fill(); c.fillStyle = INK; c.font = "600 11px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("N", 0, .5);
}
// The whole ride on the satellite picture.
export function overview(cv, { streets, route: r, s, places = [], sat, unit = 1609.344, sign = "mi" }) {
  const w = cv.clientWidth, H = cv.clientHeight, d = Math.min(3, devicePixelRatio || 1), c = cv.getContext("2d"); if (!w || !H) return; cv.width = Math.round(w * d); cv.height = Math.round(H * d); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < r.n; i++) { x0 = Math.min(x0, r.X[i]); x1 = Math.max(x1, r.X[i]); y0 = Math.min(y0, r.Y[i]); y1 = Math.max(y1, r.Y[i]); }
  const pad = 26, k = Math.min((w - 2 * pad) / Math.max(x1 - x0, 400), (H - 2 * pad) / Math.max(y1 - y0, 400)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, P = (x, y) => [w / 2 + (x - cx) * k, H / 2 - (y - cy) * k], m = Math.max(w, H) / k * .6;
  c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = "#16303c"; c.fillRect(0, 0, w, H); if (sat) { const [a, b] = P(FAR[0], FAR[1]); c.imageSmoothingQuality = "high"; c.drawImage(sat, a, b, FAR[2] * k, FAR[3] * k); c.fillStyle = "rgb(14 23 28 / .34)"; c.fillRect(0, 0, w, H); }
  c.lineCap = c.lineJoin = "round"; if (streets) { c.save(); c.translate(w / 2, H / 2); c.scale(k, -k); c.translate(-cx, -cy); for (const l of streets.lines) { if (l.k < (k > .06 ? 1 : k > .03 ? 2 : 3) || Math.abs(l.X[0] - cx) > m + l.S.at(-1) || Math.abs(l.Y[0] - cy) > m + l.S.at(-1)) continue; c.beginPath(); for (let i = 0; i < l.X.length; i++) i ? c.lineTo(l.X[i], l.Y[i]) : c.moveTo(l.X[i], l.Y[i]); c.lineWidth = [0, .6, .8, 1, 1.5, 2][l.k] / k; c.strokeStyle = `rgb(239 233 221 / ${[0, .2, .26, .32, .42, .5][l.k]})`; c.stroke(); } c.restore(); }
  c.save(); c.translate(w / 2, H / 2); c.scale(k, -k); c.translate(-cx, -cy); const f = Math.max(1, Math.floor(1 / k / r.step)); path(c, r, 0, r.L, f); c.lineWidth = 7 / k; c.strokeStyle = "rgb(14 23 28 / .85)"; c.stroke(); c.lineWidth = 3.6 / k; c.strokeStyle = OCHRE; c.stroke(); c.restore();
  // arrowheads along the way, then the distance marks, the start and the finish
  const step = Math.max(r.L / 24, 90 / k); for (let q = step / 2; q < r.L; q += step) { const [x, y, dx, dy] = r.pose(q), [a, b] = P(x, y); c.save(); c.translate(a, b); c.rotate(Math.atan2(-dy, dx)); c.beginPath(); c.moveTo(6, 0); c.lineTo(-4, 5); c.lineTo(-4, -5); c.closePath(); c.fillStyle = INK; c.strokeStyle = DARK; c.lineWidth = 2; c.stroke(); c.fill(); c.restore(); }
  c.textBaseline = "middle"; const used = [], free = (b) => b[0] > 2 && b[1] > 2 && b[2] < w - 2 && b[3] < H - 2 && !used.some((u) => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]), word = (t, x, y, font, col, spots) => { c.font = font; const tw = c.measureText(t).width; for (const [ox, oy] of spots) { const a = x + ox + (ox < 0 ? -tw : ox ? 0 : -tw / 2), b = y + oy, box = [a - 3, b - 8, a + tw + 3, b + 8]; if (!free(box)) continue; used.push(box); c.textAlign = "left"; c.lineWidth = 4; c.strokeStyle = "rgb(14 23 28 / .85)"; c.strokeText(t, a, b); c.fillStyle = col; c.fillText(t, a, b); return true; } return false; }, by = [[12, 0], [-12, 0], [0, 15], [0, -15], [12, 13], [-12, -13]];
  const [ax, ay] = P(...r.pose(0)), [bx, by2] = P(...r.pose(r.L)), loop = Math.hypot(ax - bx, ay - by2) < 14; for (const [x, y] of [[ax, ay], [bx, by2]]) used.push([x - 8, y - 8, x + 8, y + 8]); if (!loop) dot(c, bx, by2, 7, "#e9604b", INK); dot(c, ax, ay, 7, "#4fb873", INK); word(loop ? "Start and finish" : "Start", ax, ay, "600 13px system-ui, sans-serif", INK, by); if (!loop) word("Finish", bx, by2, "600 13px system-ui, sans-serif", INK, by);
  const each = [1, 2, 5, 10, 20].find((e) => r.L / unit / e < 9) || 50; for (let q = each; q * unit < r.L; q += each) { const [a, b] = P(...r.pose(q * unit)), box = [a - 9, b - 9, a + 9, b + 9]; if (!free(box)) continue; used.push(box); dot(c, a, b, 9, DARK, OCHRE); c.font = "600 11px system-ui, sans-serif"; c.textAlign = "center"; c.fillStyle = INK; c.fillText(q, a, b + .5); }
  for (const [name, x, y, kind] of [...places].sort((a, b) => a[3] - b[3])) { if (kind > (k > .05 ? 2 : 1)) continue; const [a, b] = P(x, y); if (a > 0 && b > 0 && a < w && b < H) word(name, a, b, `${kind < 2 ? "600 12.5px" : "11.5px"} system-ui, sans-serif`, kind < 2 ? INK : "#c9ccc4", [[0, 0], [0, 14], [0, -14]]); }
  if (s > 5) { const [a, b] = P(...r.pose(s)); dot(c, a, b, 7, INK, DARK); }
}
