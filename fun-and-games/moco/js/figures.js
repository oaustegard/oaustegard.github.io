// The people who go down the mountains, part by part: a Telemark skier and a snowboarder. The cyclist is in bike.js.
import * as T from "../vendor/three-lite.js";
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, HALF = Math.PI / 2;
export const V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), UP = V3(0, 0, 1), m4 = new T.Matrix4(), ax = V3(), ay = V3(), az = V3();
export const pill = (b, L, r0, r1, wide = 1) => { const S = [], ring = (z, r) => S.push(Array.from({ length: 12 }, (_, i) => [Math.cos(i / 12 * 6.2832) * r * wide, Math.sin(i / 12 * 6.2832) * r, z])); for (const a of [-1.45, -.9, -.4]) ring(Math.sin(a) * r0, Math.cos(a) * r0); for (const t of [0, .33, .66, 1]) ring(L * t, mix(r0, r1, t) * (1 + .06 * Math.sin(t * 3.14))); for (const a of [.4, .9, 1.45]) ring(L + Math.sin(a) * r1, Math.cos(a) * r1); return b.loft(S, { close: true }); };
const BARE = 99;     // props with this number carry no snow
export const NAVY = 0x22324f, CREAM = 0xece3cf, RED = 0xb0262a, TROUSERS = 0x3b4046, BOOT = 0x17191c, SKIN = 0xd8a688, STEEL = 0x9aa0a4;
// The bodies are jointed: each limb is a mesh along its own z axis, placed afresh every frame.
export class Figure {
  make(f) { const b = new Builder(); f(b); const m = prop(b, [1, 1, 1], BARE); m.matrixAutoUpdate = false; m.frustumCulled = m.twin.frustumCulled = false; return m; }
  show(v) { for (const m of this.all) m.visible = m.twin.visible = v; }
  put(m, o, x, y, z) { m.matrix.makeBasis(x, y, z).setPosition(o); m.matrixWorld.copy(m.matrix); }
  // A limb from a to b; `h` is the way its front faces.
  limb(m, a, b, h) { az.copy(b).sub(a).normalize(); ay.copy(h).addScaledVector(az, -h.dot(az)).normalize(); ax.copy(ay).cross(az); this.put(m, a, ax, ay, az); }
  // The joint between two bones of lengths l and k from a towards b, bent to the side h. Returns where the second bone ends.
  joint(a, b, l, k, h, o) { const d = V3().copy(b).sub(a), D = Math.min(d.length(), (l + k) * .999); d.normalize(); const c = (l * l + D * D - k * k) / (2 * l * D), s = Math.sqrt(Math.max(0, 1 - c * c)), p = V3().copy(h).addScaledVector(d, -h.dot(d)).normalize(); o.copy(a).addScaledVector(d, l * c).addScaledVector(p, l * s); return V3().copy(a).addScaledVector(d, D); }
}
// A Telemark skier. The heels are free: in a turn the outer ski slides forward, the inner one back, and the inner knee drops towards its ski.
export class Skier extends Figure {
  constructor() {
    super(); const { make } = this, two = (f) => [0, 1].map((i) => make((b) => f(b, i))), P = this.part = {};
    // Skis lie along x with the ball of the foot at 0. The toe of the boot stays in the binding; the rest of the boot turns about the ball.
    P.ski = two((b) => { const S = [], n = 30; for (let i = 0; i <= n; i++) { const x = mix(-.86, .94, i / n), e = Math.max(0, (x - .76) / .18), t = Math.max(0, (-.82 - x) / .04), w = (.035 + .017 * ((x + .05) / .85) ** 2) * Math.sqrt(Math.max(.03, 1 - e * e)) * (1 - .3 * t), z = .004 + (x > .62 ? ((x - .62) / .32) ** 2 * .1 : 0) + (x < -.7 ? ((x + .7) / .16) ** 2 * .012 : 0); S.push([[x, -w, z], [x, w, z], [x, w, z + .014], [x, -w, z + .014]]); } b.color(RED, M.gloss).loft(S, { close: true, flat: true }); b.color(CREAM, M.gloss); for (const [x, l] of [[.42, .16], [.56, .05], [-.52, .14]]) b.box(x, 0, .0183, l, .058, .0012); b.color(0x26282b).box(-.06, 0, .018, .34, .062, .012); b.color(STEEL).box(.04, 0, .028, .09, .1, .012).box(-.25, 0, .028, .05, .06, .03); for (const y of [-.05, .05]) b.box(-.09, y, .034, .24, .006, .006); b.color(BOOT, M.gloss).box(.045, 0, .032, .09, .09, .05); });
    P.foot = two((b) => { b.color(BOOT, M.gloss).box(-.12, 0, 0, .25, .092, .055).box(-.15, 0, .05, .17, .088, .06); b.color(0x2b2e32).box(-.12, 0, -.006, .25, .096, .014); });
    P.shin = two((b) => { pill(b.color(TROUSERS), .4, .058, .076); b.color(BOOT, M.gloss); pill(b, .21, .07, .074); b.color(STEEL); for (const z of [.05, .13]) b.box(0, .062, z, .1, .03, .014); });
    P.thigh = two((b) => pill(b.color(TROUSERS), .43, .1, .077));
    P.hips = make((b) => { b.color(TROUSERS).push(-.1, 0, 0, 0, 0, HALF); pill(b, .2, .115, .115); b.pop(); });
    // a knitted jersey with bands across the chest and upper arms
    P.torso = make((b) => { const A = [[-.1, .1, .09], [-.06, .172, .128], [.04, .182, .138], [.18, .183, .137], [.29, .199, .141], [.32, .203, .142], [.36, .204, .14], [.4, .203, .136], [.43, .198, .13], [.5, .13, .1], [.54, .078, .078], [.6, .07, .07]].map(([z, x, y]) => Array.from({ length: 20 }, (_, i) => { const a = i / 20 * 6.2832, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** .8 * x, Math.sign(s) * Math.abs(s) ** .8 * y, z]; })); for (const [i, j, c] of [[0, 4, NAVY], [4, 5, RED], [5, 7, CREAM], [7, 8, RED], [8, 11, NAVY]]) b.color(c).loft(A.slice(i, j + 1), { close: true }); });
    P.upper = two((b) => { pill(b.color(NAVY), .28, .066, .054); b.color(CREAM).tube([0, 0, .1], [0, 0, .15], .0675, .0655, 12); b.color(RED).tube([0, 0, .085], [0, 0, .1], .068, .0678, 12).tube([0, 0, .15], [0, 0, .165], .0655, .065, 12); });
    P.fore = two((b) => { pill(b.color(NAVY), .22, .055, .045); b.color(0x3a2a20).push(0, 0, .25); pill(b, .08, .05, .044, .85); b.pop(); });
    const ball = (b, r, x, y, z, k = 1) => b.push(x, y, z) && b.loft(Array.from({ length: 11 }, (_, i) => { const e = -1.5 + i * .3; return Array.from({ length: 16 }, (_, j) => { const a = j / 16 * 6.2832; return [Math.cos(a) * Math.cos(e) * r * k, Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r]; }); }), { close: true }).pop();
    P.head = make((b) => { ball(b.color(SKIN), .104, .012, 0, -.02); b.box(.115, 0, -.045, .03, .024, .03); const H = [[.02, .116], [.055, .119], [.09, .108], [.13, .08], [.155, .035]].map(([z, q]) => Array.from({ length: 16 }, (_, j) => [Math.cos(j / 16 * 6.2832) * q * 1.03 - .004, Math.sin(j / 16 * 6.2832) * q, z])); b.color(CREAM).loft(H.slice(0, 2), { close: true }); b.color(RED).loft(H.slice(1), { close: true }); ball(b.color(CREAM), .036, -.004, 0, .175); });
    P.goggles = make((b) => { const arc = (q, h, z, x0) => [-1, 1].map((k) => Array.from({ length: 9 }, (_, i) => { const a = -1.2 + i * .3; return [x0 + Math.cos(a) * q, Math.sin(a) * q, z + k * h]; })); b.color(0x0f1a24, M.gloss).loft(arc(.122, .026, -.021, .008)); b.color(0x16181b).loft(arc(.112, .035, -.021, .004)); });
    // poles run along z from the hand to the tip
    P.pole = two((b) => { b.color(0xc9ccd0, M.gloss).tube([0, 0, -.02], [0, 0, 1.12], .009, .006, 6, true); b.color(0x1c1e21).tube([0, 0, -.07], [0, 0, .07], .016, .015, 8, true).tube([0, 0, 1.04], [0, 0, 1.048], .046, .046, 12, true); });
    this.all = Object.values(P).flat(); this.pose = { crouch: .3, tele: 0, tuck: 0, arms: 0, daffy: 0, plant: [0, 0] }; this.head = V3(); this.show(false);
  }
  // O: the middle of the skis on the snow. F: the way they point. N: away from the snow, tilted when they are edged. up: the way the body stands. travel: the way it moves.
  // Everything in pairs is right, then left. pose.tele runs from -1, the right ski back and its knee down, to 1, the left one.
  draw(O, F, N, up, travel) {
    const { part: P, pose: q } = this, L = V3().copy(N).cross(F).normalize(), add = (o, ...k) => { const v = V3().copy(o); for (let i = 0; i < k.length; i += 2) v.addScaledVector(k[i], k[i + 1]); return v; }, t = q.tele, T1 = Math.abs(t), d = q.daffy, side = [1, -1];
    const Ru = add(F).cross(up).normalize(), hip = add(O, N, .02 + d * .1, up, .91 - q.crouch * .43, F, -.03 - .13 * q.crouch * (1 - T1) - .08 * q.tuck);
    side.forEach((s, i) => {
      const lead = s * t, pitch = d * (lead >= 0 ? .75 : -.95), lift = Math.max(0, -lead) * .95 * (1 - .5 * d), c = Math.cos(pitch), n = Math.sin(pitch), X = add(F).multiplyScalar(c).addScaledVector(N, n), Z = add(N).multiplyScalar(c).addScaledVector(F, -n), ball = add(O, F, .15 + (lead > 0 ? .34 : .3) * lead + d * lead * .1, L, -s * (.115 - .02 * T1), N, .3 * d), top = add(ball, Z, .034); this.put(P.ski[i], ball, X, L, Z);
      const fx = add(X).multiplyScalar(Math.cos(lift)).addScaledVector(Z, -Math.sin(lift)), fz = add(Z).multiplyScalar(Math.cos(lift)).addScaledVector(X, Math.sin(lift)); this.put(P.foot[i], top, fx, L, fz); const ankle = add(top, fx, -.16, fz, .1), h = add(hip, Ru, .085 * s), knee = V3(), end = this.joint(h, ankle, .43, .4, add(F, up, -.25, Ru, .1 * s), knee); this.limb(P.thigh[i], h, knee, add(F, up, 1)); this.limb(P.shin[i], end, knee, add(F, up, -1));
    });
    this.put(P.hips, hip, Ru, add(up).cross(Ru), up);
    // The upper body faces the way it is moving, whatever the skis do.
    const back = F.dot(travel) < -.2, face = back ? add(F, L, .5) : add(F, travel, 1.3), spine = add(up, F, .1 + q.crouch * .42 * (1 - .55 * T1) + q.tuck * 1.15).normalize(), sy = add(face, spine, -face.dot(spine)).normalize(), sx = add(sy).cross(spine); this.put(P.torso, add(hip, spine, .12), sx, sy, spine);
    const neck = add(hip, spine, .67), gaze = (back ? add(L, F, -.7) : add(travel, up, -.06)).normalize(), hu = add(up).lerp(spine, .3).normalize(), gl = add(hu).cross(gaze).normalize(); hu.copy(gaze).cross(gl); this.head.copy(neck).addScaledVector(hu, .13); for (const m of [P.head, P.goggles]) this.put(m, this.head, gaze, gl, hu);
    side.forEach((s, i) => {
      const S = add(hip, spine, .53, sx, .195 * s), pl = q.plant[i], hand = add(S, sy, .34 - .1 * q.arms + .12 * pl, sx, s * (.13 + .3 * q.arms), up, -.27 + .34 * q.arms - .05 * pl); if (q.tuck > .01) hand.lerp(add(hip, spine, .5, F, .46, up, -.1, Ru, .07 * s), q.tuck); const k = V3(), end = this.joint(S, hand, .28, .32, add(sx).multiplyScalar(.55 * s).addScaledVector(up, -.8).addScaledVector(sy, -.45), k); this.limb(P.upper[i], S, k, sy); this.limb(P.fore[i], k, end, sy);
      const D = add(up).multiplyScalar(-.72 + .5 * q.tuck - .25 * pl).addScaledVector(F, -.62 - .4 * q.tuck + .85 * pl).addScaledVector(Ru, s * (.1 + .4 * q.arms * (1 - pl))).normalize(), low = add(end, D, 1.12).sub(O).dot(N); if (low < .03) D.addScaledVector(N, (.03 - low) / 1.12).normalize(); this.limb(P.pole[i], end, add(end, D, 1), Ru);
    });
  }
}

const JACKET = 0xd9552a, PANTS = 0x2c3a49, HELMET = 0xefe9dd, BOARD = 0x1f5f8f;
// A snowboarder, left foot forward.
export class Rider extends Figure {
  constructor() {
    super(); const { make } = this, P = this.part = {};
    P.board = make((b) => { const S = [], n = 26; for (let i = 0; i <= n; i++) { const x = (i / n * 2 - 1) * .78, t = Math.abs(x) / .78, w = t > .8 ? .148 * Math.sqrt(Math.max(.02, 1 - ((t - .8) / .2) ** 2)) : .126 + .022 * (t / .8) ** 2, z = .012 + (t > .74 ? ((t - .74) / .26) ** 2 * .085 : 0); S.push([[x, -w, z], [x, w, z], [x, w, z + .013], [x, -w, z + .013]]); } b.color(BOARD, M.gloss).loft(S, { close: true, flat: true }); for (const [x, l] of [[.02, .2], [-.52, .1], [.5, .1]]) b.color(0xf0b43a, M.gloss).box(x, 0, .0262, l, .2, .001); for (const x of [-.26, .26]) { b.color(0x15171a).box(x, 0, .026, .13, .25, .02).box(x, .125, .03, .12, .03, .17); } });
    P.shin = [0, 1].map(() => make((b) => { pill(b.color(PANTS), .4, .072, .078); b.color(BOOT); b.box(0, .045, -.115, .115, .29, .12); pill(b, .14, .082, .078); b.color(0x9aa0a4).box(0, .07, -.02, .13, .13, .025); }));
    P.thigh = [0, 1].map(() => make((b) => pill(b.color(PANTS), .43, .1, .078)));
    P.hips = make((b) => { b.color(PANTS).push(-.1, 0, 0, 0, 0, HALF); pill(b, .2, .115, .115); b.pop(); });
    P.torso = make((b) => { const S = [[-.1, .1, .09], [-.06, .175, .13], [.04, .185, .14], [.18, .185, .138], [.32, .205, .142], [.43, .2, .13], [.5, .13, .1], [.54, .075, .075], [.6, .07, .07]].map(([z, x, y]) => Array.from({ length: 16 }, (_, i) => { const a = i / 16 * 6.2832, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** .8 * x, Math.sign(s) * Math.abs(s) ** .8 * y, z]; })); b.color(JACKET).loft(S, { close: true }); b.color(0x24303a).box(0, .139, .02, .012, .012, .46); b.box(0, 0, -.075, .36, .27, .035); });
    P.upper = [0, 1].map(() => make((b) => pill(b.color(JACKET), .28, .068, .056))); P.fore = [0, 1].map(() => make((b) => { pill(b.color(JACKET), .22, .057, .048); b.color(0x16181b).push(0, 0, .25); pill(b, .1, .05, .042, .8); b.pop(); }));
    P.head = make((b) => { const ball = (r, x, y, z, k = 1) => b.push(x, y, z) && b.loft(Array.from({ length: 11 }, (_, i) => { const e = -1.5 + i * .3; return Array.from({ length: 16 }, (_, j) => { const a = j / 16 * 6.2832; return [Math.cos(a) * Math.cos(e) * r * k, Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r]; }); }), { close: true }).pop(); ball(.104, .012, 0, -.02); b.color(HELMET, M.gloss); ball(.138, -.01, 0, .035, 1.06); });
    P.goggles = make((b) => { const arc = (r, h, z, x0) => [-1, 1].map((q) => Array.from({ length: 9 }, (_, i) => { const a = -1.15 + i * .2875; return [x0 + Math.cos(a) * r, Math.sin(a) * r, z + q * h]; })); b.color(0x0f1a24, M.gloss).loft(arc(.137, .038, -.01, .006)); b.color(0x16181b).loft(arc(.126, .052, -.01, .002)); b.color(SKIN).box(.1, 0, -.095, .03, .07, .05); });
    this.all = Object.values(P).flat(); this.pose = { crouch: .3, tuck: 0, arms: 0, grab: 0, twist: 0 }; this.head = V3(); this.show(false);
  }
  // O the middle of the board on the snow; X towards its leading end, N away from the snow, both unit; up the way the body stands; toe the side the toes point to: 1 left, -1 right.
  draw(O, X, N, up, toe, travel) {
    const { part: P, pose: q } = this, Y = V3().copy(N).cross(X).normalize(), E = V3().copy(Y).multiplyScalar(toe), at = (x, y, z) => V3().copy(O).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(N, z); this.put(P.board, O, X, Y, N);
    const hp = .9 - q.crouch * .46, hip = at(0, 0, .02).addScaledVector(up, hp).addScaledVector(E, -.05 - q.crouch * .16).addScaledVector(X, .02 + q.tuck * .06), hx = V3().copy(X).addScaledVector(up, -X.dot(up)).normalize(), feet = [at(.26, 0, .16), at(-.26, 0, .16)], hips = [1, -1].map((s) => V3().copy(hip).addScaledVector(hx, .085 * s));
    feet.forEach((f, i) => { const k = V3(), h = V3().copy(E).addScaledVector(X, i ? -.3 : .3), end = this.joint(hips[i], f, .43, .4, h, k); this.limb(P.thigh[i], hips[i], k, E); this.limb(P.shin[i], end, k, E); });
    { const y = V3().copy(up).cross(hx); this.put(P.hips, hip, hx, y, V3().copy(hx).cross(y)); }
    // the back bends forward over the toes and, in a tuck, towards the front of the board; the shoulders open a little towards the way ahead
    const spine = V3().copy(up).addScaledVector(E, .22 + q.crouch * .75).addScaledVector(X, q.tuck * .55 + .06).normalize(), sx = V3().copy(hx).addScaledVector(E, -.35 - q.twist).normalize(); sx.addScaledVector(spine, -sx.dot(spine)).normalize(); const sy = V3().copy(spine).cross(sx); this.put(P.torso, V3().copy(hip).addScaledVector(spine, .12), sx, sy, spine);
    const neck = V3().copy(hip).addScaledVector(spine, .68), gaze = V3().copy(travel).addScaledVector(E, .18).addScaledVector(up, -.05).normalize(), hu = V3().copy(up).lerp(spine, .35).normalize(), gl = V3().copy(hu).cross(gaze).normalize(); this.head.copy(neck).addScaledVector(hu, .13); hu.copy(gaze).cross(gl); for (const m of [P.head, P.goggles]) this.put(m, this.head, gaze, gl, hu);
    const front = V3().copy(sy).multiplyScalar(toe); [1, -1].forEach((s, i) => { const S = V3().copy(hip).addScaledVector(spine, .55).addScaledVector(sx, .2 * s), hand = V3().copy(S).addScaledVector(sx, s * (.26 + q.arms * .2)).addScaledVector(front, .24 - q.arms * .1 + (i ? 0 : .06)).addScaledVector(up, -.3 + q.arms * .42 - q.tuck * .06 + (s > 0 ? .04 : -.02)), k = V3(); if (q.tuck > .01) hand.lerp(V3().copy(hip).addScaledVector(E, .32).addScaledVector(X, i ? .1 : .34).addScaledVector(up, .12), q.tuck * .8); if (!i && q.grab > .01) hand.lerp(at(.04, .15 * toe, .05), q.grab); const h = V3().copy(up).multiplyScalar(-.8).addScaledVector(front, -.6).addScaledVector(sx, s * .5), end = this.joint(S, hand, .28, .33, h, k); this.limb(P.upper[i], S, k, front); this.limb(P.fore[i], k, end, front); });
  }
}
