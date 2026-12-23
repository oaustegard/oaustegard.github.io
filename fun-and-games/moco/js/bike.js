// A cyclist on a mountain bike or a road bike, jointed like the skier, and the helicopter that sets people down on the tops.
import * as T from "../vendor/three-lite.js";
import { M, Builder } from "./build.js";
import { prop } from "./props.js";
import { Figure, V3, pill, CREAM, RED, NAVY, SKIN } from "./figures.js";
const mix = (a, b, k) => a + (b - a) * k, HALF = Math.PI / 2, TYRE = 0x1b1c1e, ALLOY = 0xb9bdc2;
// Lengths in metres from the point on the ground midway between the wheels: x forward, z up.
export const FRAMES = {
  mtb: { r: .37, w: .029, rear: -.58, front: .6, bb: [-.15, .335], seat: [-.36, .93], low: [-.33, .8], head: [[.24, .98], [.29, .8]], grip: [.27, 1.06, .37], paint: 0x2f7d5b, crank: .17 },
  road: { r: .34, w: .014, rear: -.49, front: .5, bb: [-.085, .27], seat: [-.27, .98], low: [-.27, .98], head: [[.29, .9], [.33, .74]], grip: [.4, .98, .2], paint: 0xb0262a, crank: .17 },
};
// `look` changes the colours: paint, top (the jersey), band, legs, helmet and trim, each a number or [number, surface code]; `make` replaces what turns a part into a mesh.
export class Cyclist extends Figure {
  constructor(kind, look = {}) {
    super(); const F = this.F = FRAMES[kind], mtb = this.mtb = kind === "mtb", make = look.make || this.make, dye = (b, c, k = 0) => Array.isArray(c) ? b.color(...c) : b.color(c, k), paint = look.paint ?? F.paint, two = (f) => [0, 1].map((i) => make((b) => f(b, i))), P = this.part = {}, at = (q, y = 0) => [q[0], y, q[1]];
    P.frame = make((b) => {
      const top = F.head[0], low = F.head[1], sj = [mix(F.bb[0], F.seat[0], .72), mix(F.bb[1], F.seat[1], .72)], ax = [F.rear, F.r], t = mtb ? 1.25 : 1; dye(b, paint, M.gloss).tube(at(F.bb), at(low), .024 * t, .022 * t, 8).tube(at(F.bb), at(sj), .017 * t, .016 * t, 8).tube(at(sj), at([top[0], top[1] - .03]), .017 * t, .019 * t, 8).tube(at(low), at(top), .021 * t, .02 * t, 8, true);
      for (const s of [-1, 1]) b.tube(at(F.bb, s * .03), at(ax, s * .065), .011, .009, 6).tube(at(sj, s * .02), at(ax, s * .065), .009, .008, 6); b.color(0x16171a).tube(at(F.bb, -.06), at(F.bb, .06), .022, .022, 8, true);
    });
    // the post stands lower on a descent with the mountain bike, so post and saddle are a part of their own
    P.seat = make((b) => { const d = [F.bb[0] - F.seat[0], F.bb[1] - F.seat[1]], l = Math.hypot(...d); b.color(0x2a2c30, M.gloss).tube([0, 0, -.02], [d[0] / l * .24, 0, d[1] / l * .24], .0145, .0145, 8); b.color(0x141517).loft([[-.13, .07], [-.08, .072], [0, .035], [.09, .022], [.14, .014]].map(([x, w]) => [[x, -w, -.035], [x, -w * .7, .004], [x, w * .7, .004], [x, w, -.035]]), { close: true }); });
    // fork, stem and bar turn about the steering axis; the origin is the top of the head tube
    P.steer = make((b) => {
      const [hx, hz] = F.head[0], low = F.head[1], g = (x, y, z) => [x - hx, y, z - hz], ax = [F.front, F.r]; if (mtb) { b.color(0x202226, M.gloss).box(low[0] - hx + .02, 0, low[1] - hz - .03, .06, .17, .035); for (const s of [-1, 1]) b.color(0x202226, M.gloss).tube(g(low[0] + .03, s * .07, low[1]), g(mix(low[0], ax[0], .55) + .02, s * .07, mix(low[1], ax[1], .5)), .017, .017, 8).color(0x3a3d42, M.gloss).tube(g(mix(low[0], ax[0], .5) + .02, s * .07, mix(low[1], ax[1], .45)), g(ax[0], s * .07, ax[1]), .022, .018, 8); }
      else for (const s of [-1, 1]) dye(b, paint, M.gloss).tube(g(low[0], s * .02, low[1]), g(mix(low[0], ax[0], .4), s * .05, mix(low[1], ax[1], .45)), .014, .013, 6).tube(g(mix(low[0], ax[0], .4), s * .05, mix(low[1], ax[1], .45)), g(ax[0], s * .055, ax[1]), .013, .009, 6);
      const [x, z, w] = F.grip; b.color(0x202226, M.gloss).tube([0, 0, 0], g(mtb ? x + .02 : x - .02, 0, z - .01), .018, .016, 8); if (mtb) { b.tube(g(x + .02, -w, z), g(x + .02, w, z), .013, .013, 8); for (const s of [-1, 1]) b.color(TYRE).tube(g(x + .02, s * (w - .12), z), g(x + .02, s * (w + .01), z), .017, .017, 8, true); }
      else { b.color(0x141517).tube(g(x - .02, -w, z), g(x - .02, w, z), .016, .016, 8); for (const s of [-1, 1]) { const D = [[-.02, 0], [.06, 0], [.1, -.03], [.105, -.08], [.07, -.125], [.0, -.135]]; for (let i = 1; i < D.length; i++) b.color(0x141517).tube(g(x + D[i - 1][0], s * w, z + D[i - 1][1]), g(x + D[i][0], s * w, z + D[i][1]), .015, .015, 7); b.tube(g(x + .07, s * w, z), g(x + .13, s * w, z + .055), .017, .013, 7, true); } }
    });
    P.wheel = two((b) => { const n = 28, r = F.r, w = F.w, ring = (R, y) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 6.2832) * R, y, Math.sin(i / n * 6.2832) * R]); b.color(TYRE).loft([ring(r - 1.9 * w, -w * .75), ring(r - w, -w), ring(r - w * .2, -w * .62), ring(r, 0), ring(r - w * .2, w * .62), ring(r - w, w), ring(r - 1.9 * w, w * .75), ring(r - 1.9 * w, -w * .75)], { close: true }); const q = r - 1.9 * w; b.color(mtb ? 0x26282c : 0x1d1e21, M.gloss).loft([ring(q, -.011), ring(q - .025, -.008), ring(q - .025, .008), ring(q, .011)], { close: true }); b.color(ALLOY, M.gloss).tube([0, -.05, 0], [0, .05, 0], .02, .02, 8, true); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832; b.tube([Math.cos(a) * .018, (i % 2 ? 1 : -1) * .025, Math.sin(a) * .018], [Math.cos(a + .1) * (q - .02), 0, Math.sin(a + .1) * (q - .02)], .0022, .0022, 3); } if (mtb) b.color(0x8d9196, M.gloss).tube([0, .045, 0], [0, .049, 0], .085, .085, 16, true); });
    P.crank = make((b) => { b.color(0x2a2c30, M.gloss).tube([0, -.055, 0], [0, -.05, 0], mtb ? .07 : .1, mtb ? .07 : .1, 20, true); for (const s of [-1, 1]) b.tube([0, s * .07, 0], [s * -F.crank, s * .08, 0], .014, .011, 6, true); });
    P.pedal = two((b) => b.color(0x1b1c1e).box(0, 0, -.01, .1, .095, .02));
    const legs = look.legs ?? (mtb ? 0x39424a : 0x16181c), top = look.top ?? (mtb ? 0xd98b26 : 0x1f5f8f), band = look.band ?? CREAM, helmet = look.helmet ?? (mtb ? 0x24282e : CREAM), trim = look.trim ?? (mtb ? 0xd98b26 : RED);
    P.foot = two((b) => { b.color(mtb ? 0x2b2e32 : CREAM, M.gloss).box(-.05, 0, .012, .27, .088, .05).box(-.12, 0, .05, .13, .08, .045); });
    P.shin = two((b) => { pill(b.color(SKIN), .42, .043, .056); b.color(mtb ? 0x39424a : CREAM).tube([0, 0, -.01], [0, 0, .12], .045, .048, 10); });
    P.thigh = two((b) => { pill(b.color(legs), .43, .092, .066); if (mtb) b.color(legs).tube([0, 0, .1], [0, 0, .4], .1, .088, 12); });
    P.hips = make((b) => { b.color(legs).push(-.1, 0, 0, 0, 0, HALF); pill(b, .2, .112, .112); b.pop(); });
    P.torso = make((b) => { const A = [[-.1, .1, .09], [-.05, .165, .122], [.06, .17, .125], [.2, .176, .128], [.32, .195, .135], [.43, .19, .125], [.5, .13, .095], [.54, .075, .075], [.6, .062, .062]].map(([z, x, y]) => Array.from({ length: 18 }, (_, i) => { const a = i / 18 * 6.2832, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** .85 * x, Math.sign(s) * Math.abs(s) ** .85 * y, z]; })); for (const [i, j, c] of [[0, 3, top], [3, 4, band], [4, 7, top], [7, 8, SKIN]]) dye(b, c).loft(A.slice(i, j + 1), { close: true }); if (mtb) b.color(0x23272d).loft([[.0, .1, .05], [.06, .125, .09], [.3, .125, .095], [.42, .09, .05]].map(([z, x, y]) => Array.from({ length: 10 }, (_, i) => [Math.cos(i / 10 * 6.2832) * x, -.15 + Math.sin(i / 10 * 6.2832) * y, z])), { close: true }); });
    P.upper = two((b) => { pill(dye(b, top), .28, .06, .046); });
    P.fore = two((b) => { pill(b.color(mtb ? top : SKIN), .24, .044, .036); b.color(0x1b1c1e).push(0, 0, .26); pill(b, .07, .042, .038, .85); b.pop(); });
    const ball = (b, r, x, y, z) => b.push(x, y, z) && b.loft(Array.from({ length: 11 }, (_, i) => { const e = -1.5 + i * .3; return Array.from({ length: 16 }, (_, j) => { const a = j / 16 * 6.2832; return [Math.cos(a) * Math.cos(e) * r, Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r]; }); }), { close: true }).pop();
    P.head = make((b) => { ball(b.color(SKIN), .104, .012, 0, -.02); b.box(.115, 0, -.045, .03, .024, .03); const H = [[.01, 1.32], [.05, 1.36], [.09, 1.26], [.125, .95], [.15, .45]].map(([z, q]) => Array.from({ length: 18 }, (_, j) => { const a = j / 18 * 6.2832; return [Math.cos(a) * .104 * q - .012, Math.sin(a) * .088 * q, z + Math.cos(a) * .014]; })); dye(b, helmet, M.gloss).loft(H, { close: true }); dye(b, trim, M.gloss); for (const y of [-.05, 0, .05]) b.box(-.01, y, .1 + (y ? 0 : .035), .17, .014, .02); if (mtb) b.color(0x24282e, M.gloss).box(.155, 0, .055, .09, .15, .012); });
    P.goggles = make((b) => { const arc = (q, h, z, x0) => [-1, 1].map((k) => Array.from({ length: 9 }, (_, i) => { const a = -1.1 + i * .275; return [x0 + Math.cos(a) * q, Math.sin(a) * q, z + k * h]; })); b.color(0x101418, M.gloss).loft(arc(.118, .018, -.018, .008)); });
    this.all = Object.values(P).flat(); this.head = V3(); this.pose = { crank: 0, roll: 0, turn: 0, stand: 0, tuck: 0, crouch: 0, foot: 0 }; this.show(false);
  }
  // O: the ground between the wheels. X: the way the bike points, Z: up along its frame. turn: the bar, to the left. foot: 1 with a foot on the ground.
  draw(O, X, Z, up) {
    const { part: P, F, pose: q } = this, Y = V3().copy(Z).cross(X).normalize(), w = (p, y = 0) => V3().copy(O).addScaledVector(X, p[0]).addScaledVector(Y, y).addScaledVector(Z, p[1]), rot = (a, b, c) => V3().copy(a).multiplyScalar(Math.cos(c)).addScaledVector(b, Math.sin(c)), st = q.stand, dn = V3().copy(Z).negate();
    this.put(P.frame, O, X, Y, Z); const seat = [mix(F.seat[0], F.low[0], this.mtb ? st : 0), mix(F.seat[1], F.low[1], this.mtb ? st : 0)]; this.put(P.seat, w(seat), X, Y, Z);
    // the bar turns about the slanted steering axis, and takes the front wheel along
    const [h0, h1] = F.head, k = Math.hypot(h0[0] - h1[0], h0[1] - h1[1]), axis = V3().addScaledVector(X, (h0[0] - h1[0]) / k).addScaledVector(Z, (h0[1] - h1[1]) / k), sx = X.clone().applyAxisAngle(axis, q.turn), sy = Y.clone().applyAxisAngle(axis, q.turn), sz = V3().copy(sx).cross(sy), top = w(h0), on = (p, y) => V3().copy(top).addScaledVector(sx, p[0] - h0[0]).addScaledVector(sy, y).addScaledVector(sz, p[1] - h0[1]); this.put(P.steer, top, sx, sy, sz);
    this.put(P.wheel[0], w([F.rear, F.r]), rot(X, dn, q.roll), Y, rot(Z, X, q.roll)); this.put(P.wheel[1], on([F.front, F.r], 0), rot(sx, V3().copy(sz).negate(), q.roll), sy, rot(sz, sx, q.roll));
    const cx = rot(X, dn, q.crank), bb = w(F.bb); this.put(P.crank, bb, cx, Y, V3().copy(cx).cross(Y)); const Ru = V3().copy(X).cross(up).normalize(), side = [1, -1];
    // the rider: over the saddle, or standing on level pedals with the hips back
    const c = q.crouch, hip = w([seat[0] + .04 - .1 * st - .06 * q.tuck, seat[1] + .07 + .13 * st - .1 * c]).addScaledVector(up, .01), sp = this.mtb ? mix(.98, .62, Math.max(st * .7, c, q.tuck)) : mix(.66, .36, q.tuck), spine = V3().addScaledVector(X, Math.cos(sp)).addScaledVector(up, Math.sin(sp)).normalize();
    side.forEach((s, i) => {
      const y = -s * .1, pd = V3().copy(bb).addScaledVector(cx, s * F.crank).addScaledVector(Y, y), toe = rot(X, dn, .12), fz = V3().copy(toe).cross(Y); this.put(P.pedal[i], pd, X, Y, Z); let foot = V3().copy(pd).addScaledVector(X, -.02); if (q.foot && i) { const g = V3().copy(O).addScaledVector(X, F.bb[0] + .1).addScaledVector(Y, .32); foot.lerp(g, q.foot); }
      this.put(P.foot[i], foot, toe, Y, fz); const ankle = V3().copy(foot).addScaledVector(toe, -.1).addScaledVector(fz, .1), h = V3().copy(hip).addScaledVector(Ru, .085 * s), knee = V3(), end = this.joint(h, ankle, .44, .43, V3().copy(X).addScaledVector(up, .35).addScaledVector(Ru, (.05 + .2 * st) * s), knee); this.limb(P.thigh[i], h, knee, V3().copy(X).add(up)); this.limb(P.shin[i], end, knee, V3().copy(X).sub(up));
    });
    this.put(P.hips, hip, Ru, V3().copy(up).cross(Ru), up); const face = V3().copy(X).addScaledVector(spine, -X.dot(spine)).normalize(), tx = V3().copy(face).cross(spine); this.put(P.torso, V3().copy(hip).addScaledVector(spine, .1), tx, face, spine);
    const neck = V3().copy(hip).addScaledVector(spine, .65), gaze = V3().copy(sx).addScaledVector(up, -.05).normalize(), hu = V3().copy(up).lerp(spine, .15).normalize(), gl = V3().copy(hu).cross(gaze).normalize(); hu.copy(gaze).cross(gl); this.head.copy(neck).addScaledVector(hu, .13).addScaledVector(X, .03); for (const m of [P.head, P.goggles]) this.put(m, this.head, gaze, gl, hu);
    side.forEach((s, i) => { const [gx, gz, gw] = F.grip, S = V3().copy(hip).addScaledVector(spine, .5).addScaledVector(tx, .185 * s), hand = this.mtb ? on([gx, gz + .03], -s * (gw - .06)) : on([gx + mix(.07, .04, q.tuck), gz + mix(.03, -.11, q.tuck)], -s * gw), k = V3(), end = this.joint(S, hand, .28, .33, V3().copy(Ru).multiplyScalar(s * (this.mtb ? .9 : .35)).addScaledVector(up, -.55).addScaledVector(X, -.2), k); this.limb(P.upper[i], S, k, face); this.limb(P.fore[i], k, end, face); });
  }
}

// A small red and white helicopter. It has just set you down: it hovers beside you, lifts, turns away and is gone after a quarter of a minute.
export class Copter {
  constructor() {
    const el = (x, z, w, h, n = 16) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a); return [x, Math.sign(c) * Math.abs(c) ** .8 * w, z + Math.sign(s) * Math.abs(s) ** .8 * h]; }), b = new Builder();
    b.color(RED, M.gloss).loft([el(2.35, 1.0, .1, .08), el(2.1, 1.02, .5, .33), el(1.5, 1.1, .82, .5), el(.9, 1.25, .92, .68)], { close: true }).color(0x18222b, M.gloss).loft([el(1.62, 1.55, .5, .2), el(1.15, 1.68, .8, .4), el(.45, 1.78, .86, .42), el(-.1, 1.8, .84, .4)], { close: true }).color(CREAM, M.gloss).loft([el(.95, 1.24, .93, .68), el(.2, 1.35, .95, .8), el(-.8, 1.45, .9, .78), el(-1.5, 1.62, .6, .55), el(-2.1, 1.78, .26, .26)], { close: true });
    b.color(RED, M.gloss).tube([-1.9, 0, 1.78], [-6.2, 0, 2.15], .24, .1, 10, true).box(-.4, 0, 2.15, 1.7, .7, .42).box(-6.05, 0, 2.1, .5, .05, 1.1).box(-5.1, 0, 2.02, .4, 1.9, .05); b.color(0x34383d, M.gloss).tube([-.3, 0, 2.4], [-.3, 0, 3.02], .07, .06, 8);
    for (const s of [-1, 1]) { b.tube([1.7, s * .95, .06], [-1.4, s * .95, .06], .045, .045, 6, true).tube([.8, s * .55, .75], [.8, s * .95, .06], .035, .035, 6).tube([-.7, s * .55, .8], [-.7, s * .95, .06], .035, .035, 6); }
    const r = new Builder(), t = new Builder(); r.color(0x2a2d31); for (const a of [0, 2.094, 4.189]) r.push(0, 0, 0, a).box(2.7, 0, 0, 5.2, .28, .03).pop(); r.box(0, 0, -.06, .3, .3, .14); t.color(0x2a2d31).box(0, 0, -.9, .13, .03, 1.8).box(0, 0, -.065, 1.8, .03, .13); this.body = prop(b); this.rotor = prop(r); this.tail = prop(t); this.all = [this.body, this.rotor, this.tail]; for (const m of this.all) m.matrixAutoUpdate = false; this.show(false);
  }
  show(v) { this.on = v; for (const m of this.all) m.visible = m.twin.visible = v; }
  // Beside a person at p who faces a; `ground` gives the height of the land.
  drop(p, a, ground) { this.a = a + 2.5; this.at = V3(p.x - Math.cos(a) * 3 - Math.sin(a) * 12, p.y - Math.sin(a) * 3 + Math.cos(a) * 12, 0); let z = -1e9; for (const [u, v] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) z = Math.max(z, ground(this.at.x + u, this.at.y + v)); this.at.z = z + 1.2; this.t = 0; this.v = V3(); this.show(true); }
  update(dt) {
    if (!this.on) return; const t = this.t += dt; if (t > 16) { this.show(false); return; } const k = Math.max(0, Math.min(1, (t - 1.6) / 5)), up = 3.6 * k, go = 34 * Math.max(0, Math.min(1, (t - 3.4) / 8)) ** 1.5, a = this.a += dt * .12 * k; this.at.x += Math.cos(a) * go * dt; this.at.y += Math.sin(a) * go * dt; this.at.z += (up + (t < 1.6 ? .12 * Math.sin(t * 4) : 0)) * dt;
    const n = -.02 - go * .008, X = V3(Math.cos(a) * Math.cos(n), Math.sin(a) * Math.cos(n), Math.sin(n)), Y = V3(-Math.sin(a), Math.cos(a), .1 * k * Math.min(1, go / 10)).normalize(), Z = V3().copy(X).cross(Y); Y.copy(Z).cross(X); const set = (m, o, x, y, z) => { m.matrix.makeBasis(x, y, z).setPosition(o); m.matrixWorld.copy(m.matrix); }, off = (x, y, z) => V3().copy(this.at).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z), r = t * 31, c = Math.cos(r), s = Math.sin(r);
    set(this.body, this.at, X, Y, Z); set(this.rotor, off(-.3, 0, 3), V3().copy(X).multiplyScalar(c).addScaledVector(Y, s), V3().copy(Y).multiplyScalar(c).addScaledVector(X, -s), Z); const q = t * 47, cx = Math.cos(q), sx = Math.sin(q); set(this.tail, off(-6.1, .14, 2.25), V3().copy(X).multiplyScalar(cx).addScaledVector(Z, sx), Y, V3().copy(Z).multiplyScalar(cx).addScaledVector(X, -sx));
  }
}
