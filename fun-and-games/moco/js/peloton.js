// The riders who come along on a ride: five drawn as one, each with their own colours, and the Hulk.
import * as T from "../vendor/three-lite.js";
import { Builder, M, printMat, propDepth } from "./build.js";
import { scene, cast } from "./world.js";
import { instanced } from "./props.js";
import { V3, UP, pill, SKIN } from "./figures.js";
import { Cyclist, FRAMES } from "./bike.js";
import { embody } from "./body.js";
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = (k, dt) => 1 - Math.exp(-k * dt), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), G = 9.81, m4 = new T.Matrix4(), WHITE = 0xffffff;
const lin = (h) => [h >> 16, h >> 8 & 255, h & 255].map((v) => (v / 255) ** 2.2);
// jersey, bike, helmet
const COLOURS = [[0xd8402f, 0x20262c, 0xf0efe9], [0xf2b632, 0x2d5fa8, 0x23272b], [0x2b8c86, 0xe8e6df, 0x2b8c86], [0xe9e6de, 0xc23b2e, 0xc23b2e], [0x6b4a9c, 0x3b3f45, 0xf0efe9]];
// who they are: 0 a man, 1 a woman, or in between
const FOLK = [{ shape: 0, skin: 0xd8a688 }, { shape: 1, skin: 0xe2b598, hair: 0x6b4423 }, { shape: .1, skin: 0x8a5a3c, hair: 0x14100e }, { shape: .9, skin: 0xc8946f }, { shape: 0, skin: 0xe0b091, hair: 0x8a8580 }];
// Several cyclists in the draw calls of one: each part is a set of copies, tinted for the rider it belongs to.
class Bunch extends Cyclist {
  constructor(L) {
    const which = { frame: 1, steer: 1, torso: 0, upper: 0, head: 2 }; let part = 0; const order = ["frame", "seat", "steer", "wheel", "wheel", "crank", "pedal", "pedal", "foot", "foot", "shin", "shin", "thigh", "thigh", "hips", "torso", "upper", "upper", "fore", "fore", "head", "goggles"];
    super("road", { paint: [WHITE, M.tintgloss], top: [WHITE, M.tint], helmet: [WHITE, M.tintgloss], band: 0x23272b, trim: 0x23272b, make: (f) => { const b = new Builder(), c = which[order[part++]]; f(b); return instanced(b.geo(), L.length, (i) => [...(c === undefined ? [1, 1, 1] : lin(L[i][c])), 99]); } }); this.n = L.length; this.k = 0;
  }
  put(m, o, x, y, z) { m.matrix.makeBasis(x, y, z).setPosition(o); m.setMatrixAt(this.k, m.matrix); }
  sent() { for (const m of this.all) m.instanceMatrix.needsUpdate = true; }
}
// ---- the Hulk ---------------------------------------------------------------------------------------------------------
const LIME = "#b9d62c", PURPLE = "#5b2d91", ORANGE = "#ee7a24", INK = "#15171a", GREEN = 0x35c840;
// An angry face in black lines, in a box 2 wide and 2.3 high about the middle.
function angry(c, x, y, k) {
  c.save(); c.translate(x, y); c.scale(k, k); c.lineCap = c.lineJoin = "round"; c.strokeStyle = c.fillStyle = INK; const line = (w, ...P) => { c.lineWidth = w; c.beginPath(); c.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 4) c.quadraticCurveTo(P[i], P[i + 1], P[i + 2], P[i + 3]); c.stroke(); };
  c.beginPath(); c.moveTo(-.92, -.1); for (const [a, b] of [[-1.02, -.62], [-.86, -1.0], [-.55, -1.12], [-.2, -1.2], [.1, -1.14], [.5, -1.18], [.84, -1.0], [1.02, -.62], [.92, -.1], [.78, -.42], [.62, -.66], [.46, -.5], [.3, -.72], [.1, -.52], [-.08, -.74], [-.26, -.52], [-.44, -.7], [-.62, -.48], [-.78, -.46]]) c.lineTo(a, b); c.closePath(); c.fill();
  line(.07, -.9, -.1, -.95, .5, -.6, .9, -.3, 1.12, 0, 1.12, .3, 1.12, .6, .9, .95, .5, .9, -.1); for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(s * .1, .0); c.lineTo(s * .74, -.38); c.lineTo(s * .78, -.2); c.lineTo(s * .14, .16); c.closePath(); c.fill(); c.beginPath(); c.moveTo(s * .2, .15); c.lineTo(s * .64, -.08); c.quadraticCurveTo(s * .6, .22, s * .24, .22); c.closePath(); c.fillStyle = "#fff"; c.fill(); c.lineWidth = .045; c.stroke(); c.fillStyle = INK; c.beginPath(); c.arc(s * .38, .1, .06, 0, 7); c.fill(); line(.04, s * .72, .1, s * .6, .3, s * .4, .32); line(.05, s * .2, .42, s * .5, .38, s * .72, .72); }
  line(.05, -.08, .1, -.12, .3, -.18, .4, -.1, .5, 0, .44, .1, .5, .18, .4, .12, .3, .08, .1); line(.04, -.05, -.12, -.02, -.2, -.05, -.3); line(.04, .05, -.12, .02, -.2, .05, -.3);
  c.beginPath(); c.moveTo(-.52, .66); c.quadraticCurveTo(0, .46, .52, .66); c.quadraticCurveTo(.5, .96, .36, .98); c.quadraticCurveTo(0, .84, -.36, .98); c.quadraticCurveTo(-.5, .96, -.52, .66); c.closePath(); c.fillStyle = "#fff"; c.fill(); c.lineWidth = .07; c.stroke(); line(.035, -.5, .8, 0, .66, .5, .8); for (const t of [-.36, -.2, -.05, .1, .25, .39]) line(.03, t, .58, t, .75, t * .96, .92); c.restore();
}
// The jersey laid out flat: across is once around the body from his left side over the chest, down is from the collar to the hips.
function jersey() {
  const w = 1024, h = 512, cv = Object.assign(document.createElement("canvas"), { width: w, height: h }), c = cv.getContext("2d"); c.fillStyle = LIME; c.fillRect(0, 0, w, h); const at = (a) => ((a / 360) % 1 + 1) % 1 * w;     // 0 is his right side, 90 the chest, 180 his left side, 270 the back
  c.fillStyle = ORANGE; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, 118); for (const m of [270, 90]) { c.lineTo(at(m) + 200, 128); c.quadraticCurveTo(at(m), 74, at(m) - 200, 128); } c.lineTo(0, 118); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 4; c.stroke();
  c.fillStyle = PURPLE; for (const m of [0, 180, 360]) { const x = m / 360 * w; c.beginPath(); c.moveTo(x - 52, 150); c.quadraticCurveTo(x - 20, 300, x - 62, h); c.lineTo(x + 62, h); c.quadraticCurveTo(x + 20, 300, x + 52, 150); c.closePath(); c.fill(); } c.fillRect(0, 0, w, 44); c.fillStyle = ORANGE; c.font = "italic 900 54px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; for (const m of [0, 180, 360]) { c.save(); c.translate(m / 360 * w, 330); c.rotate(-Math.PI / 2); c.fillText("HULK", 0, 0); c.restore(); }
  for (const m of [90, 270]) angry(c, at(m), 292, 142); const t = new T.Texture(cv); return Object.assign(t, { colorSpace: T.NoColorSpace, flipY: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, anisotropy: 8, wrapS: T.RepeatWrapping, needsUpdate: true });
}
const LETTERS = { T: [[0, 1, 1, 1], [.5, 1, .5, 0]], R: [[0, 0, 0, 1], [0, 1, .85, 1], [.85, 1, .85, .5], [.85, .5, 0, .5], [.35, .5, .95, 0]], E: [[0, 0, 0, 1], [0, 1, .9, 1], [0, .5, .75, .5], [0, 0, .9, 0]], K: [[0, 0, 0, 1], [0, .4, .9, 1], [.3, .6, .95, 0]] };
export class Hulk extends Cyclist {
  constructor() {
    super("road", { paint: GREEN, helmet: 0x24272b, trim: 0x101214, top: 0x5b2d91, legs: 0x121316 }); const P = this.part, F = FRAMES.road, swap = (k, i, f) => { const old = i === null ? P[k] : P[k][i], b = new Builder(); f(b, i); old.geometry.dispose(); old.geometry = old.twin.geometry = b.geo(); };
    // An aero frame: deep flat tubes, the top one fading from orange to yellow, and the name on the lower one.
    swap("frame", null, (b) => {
      const top = F.head[0], low = F.head[1], sj = [F.bb[0] + (F.seat[0] - F.bb[0]) * .78, F.bb[1] + (F.seat[1] - F.bb[1]) * .78], ax = [F.rear, F.r], fin = (p, q, d0, d1, w) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], ring = ([x, z], d) => Array.from({ length: 12 }, (_, i) => { const a = i / 12 * 6.2832, u = Math.cos(a) * d; return [x + n[0] * u, Math.sin(a) * w, z + n[1] * u]; }); b.loft([ring(p, d0), ring(q, d1)], { close: true }); }; b.color(GREEN, M.gloss); fin(F.bb, low, .042, .046, .023); fin(F.bb, sj, .036, .03, .015); fin(low, [top[0], top[1] + .01], .036, .032, .022);
      const mid = (t) => [sj[0] + (top[0] - sj[0]) * t, sj[1] + (top[1] - .035 - sj[1]) * t]; [0xf4d030, 0xf6b62c, 0xf39527, 0xee7a24].forEach((c, i) => { b.color(c, M.gloss); fin(mid(i / 4), mid((i + 1) / 4), .021, .021, .018); });
      b.color(GREEN, M.gloss); for (const s of [-1, 1]) b.tube([F.bb[0], s * .03, F.bb[1]], [ax[0], s * .065, ax[1]], .013, .01, 6).tube([sj[0], s * .02, sj[1] - .12], [ax[0], s * .065, ax[1]], .01, .009, 6); b.color(0x16171a).tube([F.bb[0], -.06, F.bb[1]], [F.bb[0], .06, F.bb[1]], .022, .022, 8, true);
      // letters read from left to right on both sides
      const dx = low[0] - F.bb[0], dz = low[1] - F.bb[1], l = Math.hypot(dx, dz), u = [dx / l, dz / l], v = [-u[1], u[0]], hh = .052; for (const s of [-1, 1]) [..."TREK"].forEach((ch, i) => { for (const [x0, y0, x1, y1] of LETTERS[ch]) { const at = (x, y) => { const q = s < 0 ? .13 + i * .075 + x * .05 : .13 + (3 - i) * .075 + (1 - x) * .05, o = (y - .5) * hh; return [F.bb[0] + u[0] * q + v[0] * o, s * .0235, F.bb[1] + u[1] * q + v[1] * o]; }; b.color(0x5b2d91, M.gloss).tube(at(x0, y0), at(x1, y1), .0062, .0062, 5, true); } });
      // two clear bottles
      for (const [p, q, t] of [[F.bb, low, .34], [F.bb, sj, .34]]) { const e = [q[0] - p[0], q[1] - p[1]], k = Math.hypot(...e), g = [e[0] / k, e[1] / k], n = q === low ? [-g[1], g[0]] : [g[1], -g[0]], c = [p[0] + e[0] * t + n[0] * .078, p[1] + e[1] * t + n[1] * .078], o = (d) => [c[0] + g[0] * d, 0, c[1] + g[1] * d]; b.color(0xc4d3da, M.gloss).tube(o(-.02), o(.13), .036, .036, 12, true).tube(o(.13), o(.15), .036, .022, 12, true).color(0x1b1d20).tube(o(.15), o(.175), .02, .014, 8, true); }
    });
    // deep black rims
    for (const i of [0, 1]) { swap("wheel", i, (b) => { const n = 28, r = F.r, w = F.w, ring = (R, y) => Array.from({ length: n }, (_, j) => [Math.cos(j / n * 6.2832) * R, y, Math.sin(j / n * 6.2832) * R]), q = r - 1.9 * w; b.color(0x1b1c1e).loft([ring(q, -w * .75), ring(r - w, -w), ring(r - w * .2, -w * .62), ring(r, 0), ring(r - w * .2, w * .62), ring(r - w, w), ring(q, w * .75), ring(q, -w * .75)], { close: true }); b.color(0x0f1012, M.gloss).loft([ring(q, -.012), ring(q - .03, -.0135), ring(q - .065, -.004), ring(q - .065, .004), ring(q - .03, .0135), ring(q, .012)], { close: true }); b.color(0xb9bdc2, M.gloss).tube([0, -.05, 0], [0, .05, 0], .02, .02, 8, true); for (let j = 0; j < 12; j++) { const a = j / 12 * 6.2832; b.tube([Math.cos(a) * .018, (j % 2 ? 1 : -1) * .025, Math.sin(a) * .018], [Math.cos(a) * (q - .06), 0, Math.sin(a) * (q - .06)], .0024, .0024, 3); } }); }
    // purple sleeves with a yellow stripe, fingerless gloves in black, white and blue
    for (const i of [0, 1]) { swap("upper", i, (b) => { pill(b.color(0x5b2d91), .28, .074, .056); b.color(0xf4d030).tube([0, 0, .1], [0, 0, .125], .0735, .072, 12).tube([0, 0, .225], [0, 0, .24], .064, .063, 12); }); swap("fore", i, (b) => { pill(b.color(SKIN), .24, .049, .039); b.color(0x15171a).push(0, 0, .25); pill(b, .05, .043, .042, .85); b.color(0xe9ebec).tube([0, 0, .01], [0, 0, .025], .0445, .0445, 10).color(0x2f6fd0).tube([0, 0, .035], [0, 0, .05], .0445, .044, 10).color(SKIN); b.push(0, 0, .055); pill(b, .035, .034, .03, .9); b.pop().pop(); }); }
    // wavy blond hair to the shoulders, out from under the helmet, and a wide smile
    swap("goggles", null, (b) => { const arc = (q, h, z, x0) => [-1, 1].map((k) => Array.from({ length: 11 }, (_, i) => { const a = -1.2 + i * .24; return [x0 + Math.cos(a) * q, Math.sin(a) * q, z + k * h * (1 - .25 * Math.abs(a))]; })); b.color(0x14161a, M.gloss).loft(arc(.1165, .031, -.012, .008)).color(0x3d8be8, M.gloss).loft(arc(.1195, .023, -.014, .008)); });
    const hair = this.make((b) => { for (let i = 0; i < 23; i++) {
        const a = 1.02 + i / 22 * (6.2832 - 2.04), c = Math.cos(a), s = Math.sin(a), back = Math.max(0, -c), L = .19 + .05 * back + (i % 3) * .014, n = 14, S = []; for (let j = 0; j <= n; j++) { const t = j / n, r = .1 + .03 * Math.sin(t * 2.4) + .009 * Math.sin(t * 8 + i * 1.9), w = .021 * Math.sqrt(Math.max(.02, 1 - t ** 5)) * (1 + .1 * Math.sin(t * 8 + i)), x = c * r - .035 * t * t - .008, y = s * r + .009 * Math.sin(t * 7.5 + i * 2.3), z = .03 - L * t; S.push(Array.from({ length: 8 }, (_, k) => { const e = -k / 8 * 6.2832; return [x + c * Math.cos(e) * w * .75 - s * Math.sin(e) * w * 1.25, y + s * Math.cos(e) * w * .75 + c * Math.sin(e) * w * 1.25, z]; })); }
        b.color([0xe2bd6b, 0xd6ad57, 0xe9cb83][i % 3]).loft(S, { close: true });
      }
      b.color(0xfdfcf8).loft([-1, 1].map((k) => Array.from({ length: 9 }, (_, i) => { const a = -.46 + i * .115; return [.014 + Math.cos(a) * .1, Math.sin(a) * .1, -.066 + 1.1 * a * a * .05 + k * .0115 * (1 - (a / .5) ** 2)]; }))); b.color(0xa8564a); for (const k of [-1, 1]) for (let i = 0; i < 8; i++) { const q = (j) => { const a = -.46 + j * .115; return [.013 + Math.cos(a) * .1, Math.sin(a) * .1, -.066 + .055 * a * a + k * .0125 * (1 - (a / .5) ** 2)]; }; b.tube(q(i), q(i + 1), .0035, .0035, 5); } }); P.hair = hair;
    // the torso carries the printed jersey
    const A = [[-.1, .1, .09], [-.05, .172, .126], [.06, .178, .132], [.2, .19, .138], [.32, .212, .145], [.43, .206, .133], [.5, .138, .1], [.535, .082, .08]], n = 40, p = [], q = [], uv = [], ix = []; A.forEach(([z, x, y], j) => { for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a); p.push(Math.sign(c) * Math.abs(c) ** .85 * x, Math.sign(s) * Math.abs(s) ** .85 * y, z); const nx = c / x, ny = s / y, l = Math.hypot(nx, ny); q.push(nx / l, ny / l, j > 5 ? .8 : 0); uv.push(i / n, 1 - (z + .1) / .635); if (i && j) { const e = j * (n + 1) + i; ix.push(e - n - 2, e - n - 1, e, e - n - 2, e, e - 1); } } });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("nrm", new T.Float32BufferAttribute(q, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const old = P.torso; scene.remove(old); old.twin.parent?.remove(old.twin); P.torso = cast(new T.Mesh(g, printMat(jersey())), propDepth); P.torso.matrixAutoUpdate = false; P.torso.frustumCulled = P.torso.twin.frustumCulled = false; scene.add(P.torso); P.neck = this.make((b) => { pill(b.color(SKIN), .1, .062, .06); });
    this.all = Object.values(P).flat(); this.show(false);
  }
  put(m, o, x, y, z) { super.put(m, o, x, y, z); const P = this.part; if (m === P.head && P.hair) super.put(P.hair, o, x, y, z); else if (m === P.torso && P.neck) super.put(P.neck, V3().copy(o).addScaledVector(z, .5), x, y, z); }
}
// ---- riding together ----------------------------------------------------------------------------------------------------
// Each rider has a place in the line, in metres ahead of you, and keeps it at your pace: they wait when you stop. Now and then two of them change places.
const PLACES = [10.2, 6.6, 13.8, 17.4, 21, -9];
export class Peloton {
  constructor(bike) { this.bike = bike; const fail = (e) => bike.log?.("body failed", { e: String(e).slice(0, 200) }); this.bunch = embody(new Bunch(COLOURS), "road", COLOURS.map(([top], i) => ({ ...FOLK[i], top })), { base: "data/bodies/", fail }); this.hulk = embody(new Hulk(), "road", { print: jersey(), top: 0x5b2d91, trim: 0x121316, glove: SKIN, sleeve: .25, rings: [[.1, .125, 0xf4d030], [.2, .215, 0xf4d030], [.495, .6, 0x15171a], [.505, .52, 0xe9ebec], [.53, .545, 0x2f6fd0]], legs: 0x121316, hair: 0xe2bd6b }, { base: "data/bodies/", fail }); this.list = PLACES.map((slot, i) => ({ slot, i, hulk: i === 1, pose: { crank: i * 1.3, roll: 0, turn: 0, tuck: .25, stand: 0, crouch: 0, foot: 1 }, beat: .93 + i * .029 })); this.show(false); }
  show(v) { this.on = v; this.bunch.show(v); this.hulk.show(v); }
  start() { const b = this.bike; this.swap = 24; this.t = 0; for (const [i, q] of this.list.entries()) { Object.assign(q, { slot: PLACES[i], s: b.s + PLACES[i], v: b.v, off: b.off - (i % 2 && b.wide > 5.4 ? .95 : 0), edge: b.edge, wide: b.wide, mid: b.mid, looked: i * .08, lean: 0, turn: 0, pitch: 0, out: 0, z: null, h: b.h }); b.lane(this.pose(q.s), q); this.stand(q, 0); } this.show(true); }
  stop() { this.show(false); }
  // Beyond the ends of the ride the road is taken to go straight on.
  pose(s) { const r = this.bike.route, e = s < 0 ? s : s > r.L ? s - r.L : 0, [x, y, dx, dy] = r.pose(clamp(s, 0, r.L)); return [x + dx * e, y + dy * e, dx, dy]; }
  // How much of the air the riders ahead take off you, 0 to 1.
  get shelter() { const b = this.bike; let k = 0; for (const q of this.list) { const d = q.s - b.s; if (d > 1.2 && d < 9) k = Math.max(k, Math.min(1, (9 - d) / 5) * clamp(1.4 - Math.abs(q.off - b.off), 0, 1)); } return k; }
  update(dt) {
    const b = this.bike, r = b.route; if (!this.on || !r) return; this.t += dt; if (dt > 0 && b.v > 4 && (this.swap -= dt) < 0) { this.swap = 18 + Math.random() * 16; const L = [...this.list].sort((x, y) => x.slot - y.slot), i = Math.floor(Math.random() * (L.length - 1)), [p, q] = [L[i], L[i + 1]]; [p.slot, q.slot] = [q.slot, p.slot]; p.out = 1; }
    for (const q of this.list) {
      if (dt > 0) {
        const want = b.s + q.slot + 1.1 * Math.sin(this.t * .11 * q.beat + q.i * 2.1), gap = want - q.s, lim = r.at(r.V, clamp(q.s, 0, r.L)); let v = Math.max(0, b.v + clamp(gap * .35, -3, 3.2)); if (b.v < .4 && gap < 3) v = 0; if (q.s > r.L + 24) v = 0; v = Math.min(v, Math.max(lim, b.v) + 1); q.v += clamp(v - q.v, -4.5 * dt, 2.2 * dt); if (v < .05 && q.v < .05) q.v = 0; /* only when stopping: one frame of pulling away adds less than this at 60 fps */ q.s += q.v * dt; if (q.out && Math.abs(gap) < 1.5) q.out = 0;
        if ((q.looked -= dt) < 0) { q.looked = .5; b.lane(this.pose(q.s + 5), q); }
        // two abreast where the road has room, in one line on a path; whoever is close moves aside
        let to = q.edge - (q.wide > 5.4 ? (q.i % 2) * .95 + q.out * .9 : 0); for (const o of [b, ...this.list]) { if (o === q) continue; const d = Math.abs(o.s - q.s); if (d < 2.6 && Math.abs(o.off - to) < .85) to = q.wide > 3 && q.off <= o.off + .05 ? o.off - .9 : o.off + .9; } const half = q.wide / 2 - .4; to = clamp(to, q.mid - half, q.mid + half); q.off += clamp((to - q.off) * 1.3, -1.1, 1.1) * clamp(q.v / 3, 0, 1) * dt;
      }
      this.stand(q, dt);
    }
    this.bunch.sent();
  }
  stand(q, dt) {
    const b = this.bike, [x, y, dx, dy] = this.pose(q.s), h = Math.atan2(dy, dx), px = x + dy * q.off, py = y - dx * q.off, k = (r) => dt ? ease(r, dt) : 1, turn = dt ? wrap(h - q.h) / dt : 0; q.h = h; q.x = px; q.y = py; const z = b.level(px, py, (q.z ?? b.z) + .6, q.s); q.z = q.z === null ? z : q.z + (z - q.z) * k(14); const zf = b.level(px + dx * .5, py + dy * .5, q.z + .5, q.s + .5), zb = b.level(px - dx * .49, py - dy * .49, q.z + .5, q.s - .5); if (Math.abs(zf - zb) < .6) q.pitch += (Math.atan(zf - zb) - q.pitch) * k(9);
    q.lean += (clamp(Math.atan(q.v * turn / G), -.6, .6) - q.lean) * k(5); q.turn += (clamp(turn * 1.05 / Math.max(q.v, 1.2), -.6, .6) - q.turn) * k(7); const p = q.pose; p.turn = q.turn; p.roll += q.v * dt / .34; p.tuck += ((q.v > 11 && b.w < 30 ? 1 : .25) - p.tuck) * k(2); p.foot += ((q.v < .3 ? 1 : 0) - p.foot) * k(6); if (q.v > .3 && (b.w > 8 || q.v < 5)) p.crank += clamp(q.v / 4.4, 5.6, 9.6) * q.beat * dt;
    const X = V3(dx * Math.cos(q.pitch), dy * Math.cos(q.pitch), Math.sin(q.pitch)), S = V3(-dy, dx, 0), N = V3().copy(X).cross(S), Z = N.multiplyScalar(Math.cos(q.lean)).addScaledVector(S, Math.sin(q.lean)), f = q.hulk ? this.hulk : this.bunch; if (!q.hulk) f.k = q.i ? q.i - 1 : 0; f.pose = p; f.draw(V3(px, py, q.z + .015), X, Z, UP);
  }
  // Places and colours for the small map.
  dots() { return this.list.map((q) => [q.x, q.y, q.hulk ? "#6fe05a" : "#c9d2d3"]); }
}
