// Game day in Michigan Stadium: a person at every seat, two teams playing one drive over and over, and the score on the screens.
// Metres from the middle of the field, y to the north, heights above the field. Michigan attacks to the north.
import * as T from "../../fun-and-games/moco/vendor/three-lite.js";
import { Builder, M } from "../../fun-and-games/moco/js/build.js";
import { instanced, place, rng } from "../../fun-and-games/moco/js/props.js";
import { bowl, steps } from "./landmarks.js";

const YD = .9144, SEAT = .5, ROW = .66, lerp = (a, b, t) => a + (b - a) * t, ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }, linear = (c) => c.map((v) => (v / 255) ** 2.2);
const CLOTHES = { maize: [255, 203, 5], blue: [0, 39, 76], white: [232, 232, 228], grey: [120, 124, 130], scarlet: [178, 24, 32], black: [28, 28, 32] };

// ---- the people ----  every figure looks along +x
const oval = (x, y, z, a, c, k) => Array.from({ length: k }, (_, i) => { const t = i / k * 2 * Math.PI; return [x + a * Math.cos(t), y + c * Math.sin(t), z]; });
function body(b, { legs, top, skin, head = skin, k = M.matte, lean = 0, arms = 0, run = false, crouch = 0, wide = 1, n = 6 }) {
  const hip = .88 - crouch, knee = hip * .5; for (const s of [1, -1]) { const y = .1 * s * wide; b.color(legs, run ? (s > 0 ? M.legA : M.legB) : M.matte).tube([0, y, hip], [crouch * .7, y, knee], .1 * wide, .075, n - 1).tube([crouch * .7, y, knee], [0, y, .05], .075, .05, n - 1).box(.05, y, 0, .26, .1, .08, "b"); }
  b.push(0, 0, hip, 0, 0, lean); b.color(top, k).loft([oval(0, 0, -.06, .13, .17 * wide, n + 2), oval(0, 0, .2, .13, .17 * wide, n + 2), oval(0, 0, .44, .15, .23 * wide, n + 2), oval(0, 0, .56, .05, .08, n + 2)], { close: true });
  for (const s of [1, -1]) { const y = .24 * s * wide, z = arms ? .74 : .22, x = arms ? .02 : .06; b.color(top, k).tube([0, y * .85, .48], [x, y * 1.12, z], .07 * wide, .055, n - 1); b.color(skin).tube([x, y * 1.12, z], arms ? [.06, y * 1.05, 1] : [.24, y * .9, .12], .045, .035, n - 1, true); }
  const R = head === skin ? .1 : .14; b.color(skin).tube([0, 0, .5], [.01, 0, .62], .05, .05, n - 1); b.color(head, head === skin ? M.matte : M.gloss).loft([-1, -.7, 0, .7, 1].map((h) => oval(.02, 0, .56 + R * (1 + h) * 1.12, R * Math.sqrt(1.001 - h * h), R * .9 * Math.sqrt(1.001 - h * h), n + 1)), { close: true }); return b;
}
const fan = (skin, hair, arms) => { const b = body(new Builder(), { legs: 0x2b3346, top: 0xffffff, skin, k: M.tint, arms, n: 4 }); b.color(hair).loft([oval(-.02, 0, .68, .11, .1, 6), oval(-.01, 0, .76, .09, .08, 6), oval(0, 0, .8, .01, .01, 6)], { close: true }); b.pop(); return b.geo(); };
const HOME = { legs: 0xf2c21a, top: 0x0a2550, skin: 0x8a5a40, head: 0x0a2550 }, AWAY = { legs: 0x9a9ea4, top: 0xeceae4, skin: 0x7a4e38, head: 0xa9adb3 };
const player = (kit, o) => { const b = body(new Builder(), { ...kit, wide: 1.2, n: 7, ...o }); if (kit === HOME) b.color(0xf2c21a, M.gloss).box(.07, 0, .7, .2, .06, .175); b.pop(); return b.geo(); };

// ---- the drive ----  yards; the line of scrimmage starts at Michigan's own 25 (y = -25) and ends in the north end zone
const PLAYS = [["run", 6, 5], ["pass", 11, -17, 8], ["run", 3, -4], ["pass", 17, 15, 9], ["run", -4, 7], ["pass", 14, -9, 10], ["run", 32, 13]], SET = 5, GO = 5.5, WALK = 7, BACK = 17;
const OFF = [[-4, -1], [-2, -1], [0, -.9], [2, -1], [4, -1], [6, -1.1], [0, -5], [2, -5.6], [-20, -1], [19, -1.2], [-11, -1.8]], DEF = [[-5, 1], [-1.6, 1], [1.6, 1], [5, 1], [-4, 5], [0, 5], [4.5, 5], [-19.5, 6], [18.5, 6], [-8, 12], [7, 13]], REF = [[0, -14], [-5, -13], [0, 8], [-27.4, 0], [27.4, 0], [-25, 20], [25, 20]];
const QB = 6, RB = 7, starts = PLAYS.reduce((a, p) => [...a, a.at(-1) + p[1]], [-25]), length = PLAYS.length * (SET + GO + WALK) - WALK + BACK;
// Where all 22 stand when play n is over.
const ENDS = PLAYS.map(([kind, gain, x, who], n) => { const r = rng(91 + n * 37), run = kind === "run", car = run ? RB : who, far = gain > 25, off = OFF.map(([px, py], i) => i === car ? [x, gain] : i === QB ? [px + (run ? -2 : 0), run ? -5 : -7.5] : i < 6 ? [px + (r() - .5) * 2, Math.min(gain, 3) * .7 + r()] : [px * .9 + (r() - .5) * 4, Math.max(gain * .7, 3) + r() * 6]);
  const near = DEF.map((p, i) => [Math.hypot(p[0] - x, p[1] - gain), i]).sort((a, b) => a[0] - b[0]).map((q) => q[1]), def = []; near.forEach((i, k) => { const a = r() * 6.28, d = far ? 3 + k * 1.6 : k < 3 ? .9 : 1.5 + k * .7; def[i] = i < 4 && !run ? [lerp(DEF[i][0], 0, .5), -4.5 + r()] : [x + Math.cos(a) * d, gain + (far ? -d : Math.sin(a) * d)]; }); return { off, def, car }; });
// Everyone's place at a moment of the drive, in yards, and what they do.
function moment(t) {
  t %= length; const one = SET + GO + WALK, n = Math.min(PLAYS.length - 1, Math.floor(t / one)), s = t - n * one, last = n === PLAYS.length - 1, L = starts[n], N = last ? starts[0] : starts[n + 1], E = ENDS[n], [kind, , , who] = PLAYS[n], after = s - SET - GO;
  const at = (P, Q, i, side) => { const a = [P[i][0], P[i][1] + L], b = [Q[i][0], Q[i][1] + L]; if (after > 0) { const k = ease((after - .8 - (i % 5) * .15) / ((last ? BACK : WALK) - 2)); return [lerp(b[0], P[i][0], k), lerp(b[1], P[i][1] + N, k)]; } const u = Math.max(0, s - SET) / GO, k = ease(u); if (side && i === RB && kind === "run") { const m = [PLAYS[n][2] * .35, L - 1], j = ease(u * 3), h = ease((u - .22) / .78); return [lerp(lerp(a[0], m[0], j), b[0], h), lerp(lerp(a[1], m[1], j), b[1], h)]; } return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)]; };
  const off = OFF.map((_, i) => at(OFF, E.off, i, true)), def = DEF.map((_, i) => at(DEF, E.def, i)), v = s - SET; let ball;
  const hand = (p) => [p[0] + .3, p[1], 1.1]; if (v < 0) ball = [0, L - .3, .15]; else if (after > 1) { const k = ease((after - 1) / 4); ball = [lerp(off[E.car][0], 0, k), lerp(off[E.car][1], N - .3, k), lerp(1.1, .15, k)]; } else if (v < .5) { const q = hand(off[QB]); ball = [q[0] * v * 2, lerp(L - .3, q[1], v * 2), .6]; } else if (kind === "run") { const a = hand(off[QB]), b = hand(off[RB]), k = ease((v - .7) / .5); ball = [lerp(a[0], b[0], k), lerp(a[1], b[1], k), 1.1]; } else if (v < 2.4) ball = hand(off[QB]); else if (v < 3.8) { const k = (v - 2.4) / 1.4, a = hand(off[QB]), b = hand(off[who]); ball = [lerp(a[0], b[0], k), lerp(a[1], b[1], k), 1.6 + 16 * k * (1 - k)]; } else ball = hand(off[who]);
  return { off, def, ball, line: after > 0 ? lerp(L, N, ease(after / (last ? BACK : WALK))) : L, set: v < 0 && (n > 0 || s > .5) };
}

export class Game {
  constructor(small) {
    const { S, V, arc, J } = bowl, rows = Math.floor(Math.max(...S.rays.map((r) => r[4])) / ROW), wide = Math.ceil(Math.max(...arc.at(-1)) / SEAT) + 1, px = new Uint8Array(rows * wide * 4), r = rng(4711), seats = [], Q = steps(S.rays), n = V.length, whole = arc.at(-1);
    [this.cx, this.cy] = S.centre; this.z = S.field; this.on = false;
    // a seat at every half metre of every bench, but not on the steps and the walkway
    for (let row = 0; row < rows; row++) { const s = (row + .5) * ROW; if (s > 45.8 && s < 48.6) continue;
      const pts = S.rays.map((q, i) => { const j = s / q[4] * J; if (j > J - .1) return null; const k = Math.floor(j), f = j - k; return { x: q[0] + q[2] * s, y: q[1] + q[3] * s, z: lerp(V[i][k][2], V[i][k + 1][2], f), a: lerp(arc[i][k] / whole[k], arc[i][k + 1] / whole[k + 1], f), b: lerp(arc[i + 1][k] / whole[k], arc[i + 1][k + 1] / whole[k + 1], f), q }; });
      const N = Math.floor(S.rays.reduce((a, q, i) => { const o = S.rays[(i + 1) % n]; return a + Math.hypot(o[0] + o[2] * s - q[0] - q[2] * s, o[1] + o[3] * s - q[1] - q[3] * s); }, 0) / SEAT); bowl.u.uRow.value[row] = N;
      const cut = Q.map((q, i) => (s < 46 ? i % 2 && s < 20 : !(i % 2)) ? null : [q[0] + q[2] * s, q[1] + q[3] * s]).filter(Boolean);
      pts.forEach((p, i) => { const o = pts[(i + 1) % n]; if (!p || !o || p.b <= p.a) return;
        for (let c = Math.ceil(p.a * N - .5); (c + .5) / N < p.b; c++) { const f = ((c + .5) / N - p.a) / (p.b - p.a), x = lerp(p.x, o.x, f), y = lerp(p.y, o.y, f); if (r() < .012 || cut.some((q) => Math.abs(q[0] - x) < .62 && Math.abs(q[1] - y) < .62)) continue;
          const u = r(), students = y > 50 && x < 34, band = y > 44 && x > 36 && s < 17, away = y < -50 && x > 32 && s < 34, k = band ? (u < .8 ? "blue" : "maize") : away ? (u < .72 ? "scarlet" : u < .88 ? "grey" : "white") : students ? (u < .93 ? "maize" : "blue") : u < .5 ? "maize" : u < .76 ? "blue" : u < .92 ? "white" : u < .97 ? "grey" : "black", w = .85 + .15 * r(), col = CLOTHES[k].map((v) => v * w), to = Math.min(wide, Math.ceil((c + 1) / N * wide)); for (let h = Math.floor(c / N * wide); h < to; h++) px.set([...col, 255], (row * wide + h) * 4);
          seats.push(x, y, lerp(p.z, o.z, f), Math.atan2(-p.q[3], -p.q[2]), ...linear(col)); } }); }
    this.seats = new Float32Array(seats); this.fans = seats.length / 7;
    const t = new T.DataTexture(px, wide, rows, T.RGBAFormat); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.NearestFilter; t.anisotropy = 8; t.needsUpdate = true; bowl.u.uFans.value = t; bowl.u.uSeats.value.set(wide, rows);
    // solid people for the seats around the camera
    this.reach = small ? 15 : 24; this.most = Math.ceil(this.reach ** 2 * Math.PI / SEAT / ROW / 3 * 1.25); this.crowd = [[0xc98f6e, 0x3a2618, 0], [0x7a4c33, 0x17110e, 1], [0xe0b192, 0x8d6a3c, 0]].map((q) => instanced(fan(...q), this.most)); this.last = null;
    const team = (kit) => ({ run: instanced(player(kit, { run: true, lean: .22 }), 11), set: instanced(player(kit, { crouch: .3, lean: .8 }), 11), stand: instanced(player(kit, {}), 70) });
    this.home = team(HOME); this.away = team(AWAY); const refs = body(new Builder(), { legs: 0x17171a, top: 0xf0f0ee, skin: 0x9a6a4e, head: 0x17171a }); for (const x of [-.14, 0, .14]) refs.color(0x17171a).box(0, x, .02, .27, .06, .53); refs.pop(); this.refs = instanced(refs.geo(), REF.length);
    const cheer = body(new Builder(), { legs: 0xc98f6e, top: 0x0a2550, skin: 0xc98f6e, arms: 1 }); for (const s of [1, -1]) cheer.color(0xffcb05).box(0, .29 * s, .95, .26, .26, .26); cheer.pop(); this.cheer = instanced(cheer.geo(), 16);
    const b = new Builder(); b.color(0x6b3a1f).tube([-.15, 0, 0], [0, 0, 0], .02, .09, 8).tube([0, 0, 0], [.15, 0, 0], .09, .02, 8); this.ball = instanced(b.geo(), 1);
    // the rest of both teams along the sidelines, and the cheerleaders
    const q = rng(77); this.bench = 0; for (const [T_, s] of [[this.home, -1], [this.away, 1]]) for (let i = 0; i < 58; i++) this.stand(T_.stand, i + 11, s * (q() < .6 ? 25.9 + q() * 1.5 : 29.2 + q()), (i / 57 - .5) * 46 + q() - .5, s > 0 ? Math.PI : 0); for (let i = 0; i < 16; i++) this.stand(this.cheer, i, i < 8 ? -28 : -29.6, 28 + i % 8 * 1.7, 0);
    this.all = [...this.crowd, this.refs, this.cheer, this.ball, ...Object.values(this.home), ...Object.values(this.away)]; this.was = new Map(); this.set(false);
  }
  stand(m, i, x, y, a, z = .04) { place(m, i, this.cx + x, this.cy + y, this.z + z, a); }
  set(on, t = 0) { this.on = on; bowl.u.uGame.value = on ? 1 : 0; bowl.u.uEye.value.z = 0; this.last = null; this.t0 = t; this.was.clear(); bowl.screen(on ? ["24", "21"] : null); for (const m of this.all) this.count(m, 0); }
  // the shadows are drawn by a twin
  count(m, n) { for (const q of [m, m.twin]) if (q) { q.count = n; q.visible = n > 0; } if (n) { m.instanceMatrix.needsUpdate = true; if (m.twin) m.twin.instanceMatrix.needsUpdate = true; } }
  update(t, eye) {
    if (!this.on) return; const x = eye.x - this.cx, y = eye.y - this.cy, d = Math.hypot(x, y), z = eye.z - this.z;
    if (d > 900) { if (this.shown) { for (const m of this.all) this.count(m, 0); this.shown = false; this.last = null; } return; } this.shown = true; this.people(x, y, z);
    const m = moment(t - this.t0); for (const [name, P, face] of [["home", m.off, Math.PI / 2], ["away", m.def, -Math.PI / 2]]) { const K = this[name], n = { run: 0, set: 0, stand: 11 }; P.forEach((p, i) => {
      const id = name + i, w = this.was.get(id) || { p, a: face, v: 0 }, dt = Math.max(1e-3, t - (w.t ?? t - .016)), dx = p[0] - w.p[0], dy = p[1] - w.p[1], v = lerp(w.v, Math.hypot(dx, dy) / dt, Math.min(1, dt * 8)); let to = v > .5 && Math.hypot(dx, dy) > 1e-4 ? Math.atan2(dy, dx) : face, a = w.a + Math.atan2(Math.sin(to - w.a), Math.cos(to - w.a)) * Math.min(1, dt * 8); this.was.set(id, { p, a, v, t });
      const crouch = m.set && (name === "home" ? i < 6 : i < 4), k = crouch ? "set" : v > .5 ? "run" : "stand", at = k === "stand" ? n.stand-- - 1 : n[k]++; this.stand(K[k], at, p[0] * YD, p[1] * YD, a); });
      // whoever is not standing leaves a gap at the front of that list: park it under the turf
      for (let i = 0; i < n.stand; i++) this.stand(K.stand, i, 0, 0, 0, -3); this.count(K.run, n.run); this.count(K.set, n.set); this.count(K.stand, 69); }
    REF.forEach(([u, v], i) => this.stand(this.refs, i, u * YD, Math.min(58, v + m.line) * YD, v > 0 ? -Math.PI / 2 : Math.PI / 2)); this.count(this.refs, REF.length); this.count(this.cheer, 16); this.stand(this.ball, 0, m.ball[0] * YD, m.ball[1] * YD, Math.PI / 2, m.ball[2]); this.count(this.ball, 1);
  }
  people(x, y, z) {
    const E = bowl.u.uEye.value; if (z > 70) { if (E.z) { E.z = 0; this.last = null; this.crowd.forEach((m) => this.count(m, 0)); } return; } if (this.last && Math.hypot(x - this.last[0], y - this.last[1]) < 2.5) return; this.last = [x, y];
    const A = this.seats, R2 = this.reach ** 2, n = [0, 0, 0]; for (let i = 0; i < A.length; i += 7) { const dx = A[i] - x, dy = A[i + 1] - y, d = dx * dx + dy * dy; if (d > R2 || d < .8) continue; const k = (i / 7 * 7 + (i / 7 >> 3)) % 3, m = this.crowd[k]; if (n[k] >= this.most) continue; const j = n[k]++; this.stand(m, j, A[i], A[i + 1], A[i + 3] + ((i * .37) % 1 - .5) * .5, A[i + 2]); m.geometry.attributes.tint.setXYZW(j, A[i + 4], A[i + 5], A[i + 6], i * .37 % 1); }
    this.crowd.forEach((m, k) => { m.geometry.attributes.tint.needsUpdate = true; this.count(m, n[k]); }); E.set(x + this.cx, y + this.cy, this.reach);
  }
}
