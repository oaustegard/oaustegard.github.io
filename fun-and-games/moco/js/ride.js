// A road bike, on a saved ride or anywhere: pedalled with so many watts, slowed by air, tyres and hills, and seen from behind or from the saddle.
// `input` is where a trainer and handlebars plug in: it returns { watts, steer: -1..1 (right is positive), brake: 0..1 }.
import * as T from "../vendor/three-lite.js";
import { U } from "./glsl.js";
import { Cyclist } from "./bike.js";
import { embody } from "./body.js";
import { Peloton } from "./peloton.js";
import { Signs } from "./signs.js";
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = (k, dt) => 1 - Math.exp(-k * dt), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), V3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), UP = V3(0, 0, 1);
const MASS = 86, GRAV = 9.81, CDA = .33, AIR = 1.2, ROLL = .0045, SOFT = .035, LOSS = .97, TOP = 17;     // kg with rider, m/s², m², kg/m³, tyres on tarmac and on grass, drivetrain, the speed at which legs cannot keep up
export class Rider {
  constructor({ ground, nav, state, say, log }) { Object.assign(this, { ground, nav, state, say, log, route: null, on: false, input: () => this.keys() }); }
  keys() { const K = this.nav.keys, h = (...c) => c.some((k) => K.has(k)) ? 1 : 0, [sx, sy] = this.nav.stick, push = h("KeyW", "ArrowUp") || sy > .25; return { watts: push || this.auto ? this.state.watts.value : 0, steer: clamp(h("KeyD", "ArrowRight") - h("KeyA", "ArrowLeft") + sx, -1, 1), brake: h("KeyS", "ArrowDown") || (sy < -.35 ? 1 : 0) }; }
  // Pedal without holding a key. Braking ends it.
  cruise(v = !this.auto) { this.auto = v; this.tell(true); }
  start({ route = null, s = 0, from = null }) {
    this.figure ||= embody(new Cyclist("road"), "road", {}, { base: "data/bodies/", fail: (e) => this.log?.("body failed", { e: String(e).slice(0, 200) }) }); this.figure.show(true); Object.assign(this, { on: true, route, s, v: 0, w: 0, off: 0, shift: 0, edge: 1.2, wide: 3, lean: 0, turn: 0, crank: 0, roll: 0, grade: 0, time: 0, gone: 0, climbed: 0, base: null, tuck: 0, auto: false, cam: null, z: null, slow: 0, looked: 0, done: false });
    if (route) { const p = route.pose(s), [x, y, dx, dy] = p; this.edge = 1.4; this.mid = 0; this.lane(p, this); this.off = this.edge; Object.assign(this, { x: x + dy * this.off, y: y - dx * this.off, h: Math.atan2(dy, dx) }); } else Object.assign(this, { x: from[0], y: from[1], h: from[2] }); this.z = this.level(this.x, this.y, from?.[3] ?? this.ground.at(this.x, this.y) + 1); this.view = Math.PI / 2 - this.h; this.nav.yaw = this.nav.pitch = 0; this.nav.turned = 0; if (route) { (this.pack ||= new Peloton(this)).start(); this.signs ||= new Signs(this.ground); } else this.pack?.stop(); this.signs?.hide(); this.learn(); this.tell(true);
  }
  // The turns of the ride, once the map of the streets is there.
  learn() { const r = this.route, m = this.state.streets.value; if (r && m && r.fitted) r.turns ||= m.turns(r); }
  // Everyone on the road here, for the traffic to keep clear of.
  get riders() { return this.route ? [this, ...this.pack.list] : [this]; }
  stop() { this.on = false; this.figure?.show(false); this.pack?.stop(); this.signs?.hide(); this.state.run.value = null; this.state.plan.value = null; U.uBare.value = 0; }
  jump(s) { const r = this.route; if (r) { const a = this.auto; this.start({ route: r, s: clamp(s, 0, r.L - 5) }); this.auto = a; } }
  // Height of the road under a wheel. Where the ground is not loaded, the ride's own heights serve.
  level(x, y, z, s = this.s) { const g = this.ground; if (!g.cell(x, y) && this.route?.hasZ) return this.route.at(this.route.Z, s); const t = g.top(x, y, z); return t > g.at(x, y) + .2 ? g.over(x, y, t) ?? t : t + (g.lift?.(x, y, z) ?? 0); }
  update(dt) {
    const still = this.state.paused.value || this.state.plan.value?.fresh, n = still ? 0 : Math.max(1, Math.ceil(dt / .02)); for (let i = 0; i < n; i++) this.step(dt / n); if (this.route) { this.pack.update(still ? 0 : dt); if (this.route.turns && (this.posted = (this.posted || 0) - dt) < 0) { this.posted = .5; this.signs.update(this.route, this.route.turns, this.s, this.state.miles.value); } } this.draw(dt); if (performance.now() - (this.told || 0) > 200) this.tell();
  }
  step(dt) {
    const c = this.input(), g = this.ground, r = this.route; if (c.brake > .3 && this.auto) this.auto = false; if (r) this.lee = this.pack.shelter; else this.lee = 0; this.w += ((this.v < TOP ? c.watts : 0) - this.w) * ease(5, dt); this.brake = c.brake;
    // the balance of forces
    const th = Math.atan(this.grade), soft = !r && !this.paved, acc = (this.w * LOSS / Math.max(this.v, 2.2) - MASS * GRAV * ((soft ? SOFT : ROLL) * (this.v > .05 ? 1 : 0) * Math.cos(th) + Math.sin(th)) - .5 * AIR * CDA * (1 - .22 * this.tuck) * (1 - .28 * (this.lee || 0)) * this.v * this.v) / MASS; this.v = Math.max(0, this.v + (acc - c.brake * 5.5) * dt); if (this.w < 5 && this.v < .3 && this.grade > -.02) this.v = 0;      // a foot goes down before the bike rolls back
    if (this.w > 20 && this.grade > .02) this.v = Math.max(this.v, Math.min(1.1, this.v + 2 * dt));
    this.tuck += ((this.v > 11 && this.w < 30 ? 1 : 0) - this.tuck) * ease(2, dt); let turn;
    if (r) {
      const lim = r.at(r.V, this.s); if (this.v > lim) this.v = Math.max(lim, this.v - 6 * dt); if (this.s > r.L - 1.5) { this.v = 0; if (!this.done) { this.done = true; this.auto = false; this.tell(true); } }
      this.s = Math.min(r.L, this.s + this.v * dt); this.steer(c.steer, dt); const [x, y, dx, dy] = r.pose(this.s), px = this.x, py = this.y; this.x = x + dy * this.off; this.y = y - dx * this.off; const h = Math.atan2(dy, dx); turn = wrap(h - this.h) / Math.max(dt, 1e-3); this.h = h; this.gone += Math.hypot(this.x - px, this.y - py);
    } else {
      const rate = c.steer * Math.min(1.5, 3.4 / Math.max(this.v, 1)); this.rate = (this.rate || 0) + (rate - (this.rate || 0)) * ease(6, dt); turn = -this.rate * (this.v > .2 ? 1 : .6); this.h += turn * dt; const dx = Math.cos(this.h), dy = Math.sin(this.h), nx = this.x + dx * this.v * dt, ny = this.y + dy * this.v * dt;
      const shut = (d) => g.cell(nx, ny) && g.step(nx + dx * d, ny + dy * d, this.z) === null; if (this.v > .05 && shut(.8) && !shut(-.2)) { if (this.v > 1.5) this.say(g.water(nx + dx * .8, ny + dy * .8) !== null ? "Water ahead" : "Something is in the way"); this.v = 0; this.auto = false; } else { this.gone += this.v * dt; this.x = nx; this.y = ny; }
      if ((this.looked -= dt) < 0) { this.looked = .25; const w = g.way(this.x, this.y); this.paved = !w || w.d < w.w / 2 + .8; }
    }
    // the slope over the bike's own length for how it sits, and over 16 m for how hard it is
    const X = Math.cos(this.h), Y = Math.sin(this.h), z = this.level(this.x, this.y, this.z + .6), jump = Math.abs(z - this.z) > 1.6; this.z += (z - this.z) * (jump ? ease(4, dt) : ease(14, dt)); /* rises of less than a metre do not count */ if (jump || this.base === null) this.base = this.z; else if (Math.abs(this.z - this.base) > 1) { this.climbed += Math.max(0, this.z - this.base); this.base = this.z; } const q = 8, a = r ? this.along(this.s + q) : [this.x + X * q, this.y + Y * q], b = r ? this.along(this.s - q) : [this.x - X * q, this.y - Y * q], up = this.level(a[0], a[1], this.z + 1.2, this.s + q), dn = this.level(b[0], b[1], this.z + 1.2, this.s - q); this.grade += (clamp((up - dn) / (2 * q), -.3, .3) - this.grade) * ease(2.5, dt);
    this.lean += (clamp(Math.atan(this.v * turn / GRAV), -.6, .6) - this.lean) * ease(5, dt); this.turn += (clamp(turn * 1.05 / Math.max(this.v, 1.2), -.6, .6) - this.turn) * ease(7, dt); this.roll += this.v * dt / .34; this.crank += (this.w > 8 ? clamp(this.v / 4.4, 5.6, 9.6) : 0) * dt; if (this.v > .1) this.time += dt;
  }
  along(s) { const [x, y, dx, dy] = this.route.pose(clamp(s, 0, this.route.L)); return [x + dy * this.off, y - dx * this.off]; }
  // Where to ride at a place on the route, for the bike or a companion `q`: on a road wherever there is one.
  lane(p, q) { const g = this.ground, w = g.way(...p, 5, 4.7) || g.way(...p) || g.way(...p, 16, 4.7); if (w) { q.edge = (w.w > 4.6 ? w.w / 2 - 1.05 : w.w / 4) - w.left; q.wide = w.w; q.mid = -w.left; } }
  // On a saved ride the bike keeps to the right side of the road it is on, and steering moves it across.
  steer(k, dt) {
    if ((this.looked -= dt) < 0) { this.looked = .3; this.lane(this.route.pose(Math.min(this.route.L, this.s + 6)), this); }
    if (Math.abs(k) > .1) { this.shift += k * 1.7 * dt * clamp(this.v / 3, 0, 1); this.held = 0; } else if ((this.held = (this.held || 0) + dt) > 9) this.shift *= 1 - ease(.5, dt); const mid = this.mid || 0, half = this.wide / 2 - .5; this.shift = clamp(this.shift, mid - half - this.edge, mid + half - this.edge); const to = this.edge + this.shift, d = clamp((to - this.off) * 1.2, -1.4, 1.4) * clamp(this.v / 3, 0, 1); this.off += d * dt;
  }
  draw(dt) {
    const X0 = V3(Math.cos(this.h), Math.sin(this.h), 0), zf = this.level(this.x + X0.x * .5, this.y + X0.y * .5, this.z + .5, this.s + .5), zb = this.level(this.x - X0.x * .49, this.y - X0.y * .49, this.z + .5, this.s - .5), sl = Math.abs(zf - zb) < .6 ? zf - zb : this.grade; this.pitch = (this.pitch || 0) + (Math.atan(sl) - (this.pitch || 0)) * ease(9, dt);
    const X = V3(X0.x * Math.cos(this.pitch), X0.y * Math.cos(this.pitch), Math.sin(this.pitch)), S = V3(-X0.y, X0.x, 0), N = V3().copy(X).cross(S), Z = V3().copy(N).multiplyScalar(Math.cos(this.lean)).addScaledVector(S, Math.sin(this.lean)), O = V3(this.x, this.y, this.z + .015), f = this.figure, p = f.pose; Object.assign(p, { crank: this.crank, roll: this.roll, turn: this.turn, tuck: .25 + .75 * this.tuck, stand: 0, crouch: 0 }); p.foot += ((this.v < .3 ? 1 : 0) - p.foot) * ease(6, dt); f.draw(O, X, Z, UP);
    // the view: mouse or finger turns it, and it comes back by itself once the bike moves
    const nav = this.nav, chase = nav.chase; if (this.v > 1 && performance.now() - (nav.turned || 0) > 2600) { const k = 1 - ease(1.6, dt); nav.yaw = wrap(nav.yaw) * k; nav.pitch *= k; } this.view = Math.PI / 2 - this.h; for (const m of [f.part.head, f.part.goggles]) m.visible = chase; f.part.torso.visible = chase;
    if (!chase) { nav.p.copy(f.head).addScaledVector(X, .1).addScaledVector(UP, .06); U.uBare.value = .6; this.lagged = this.view; nav.view(this.view + nav.yaw, clamp(nav.pitch - .1 + this.pitch * .8, -1.5, 1.4)); return; }
    this.lagged = this.lagged === undefined || !this.cam ? this.view : this.lagged + wrap(this.view - this.lagged) * ease(3.2, dt); const a = this.lagged + nav.yaw, up = clamp(.24 - nav.pitch, -.05, 1.45), D = 5.4 + this.v * .06, px = this.x - Math.sin(a) * Math.cos(up) * D, py = this.y - Math.cos(a) * Math.cos(up) * D, want = this.z + 1.15 + Math.sin(up) * D, floor = this.ground.at(px, py) + .5; this.rise = this.cam ? this.rise + (Math.max(want, floor) - this.rise) * ease(6, dt) : Math.max(want, floor); this.cam = true; nav.p.set(px, py, Math.max(this.rise, floor)); U.uBare.value = D - .8; const tx = this.x + Math.sin(a) * 2, ty = this.y + Math.cos(a) * 2; nav.view(Math.atan2(tx - px, ty - py), Math.atan2(this.z + 1.25 - nav.p.z, Math.hypot(tx - px, ty - py)));
  }
  tell(now) { this.told = performance.now(); if (!this.on) return; const r = this.route; this.state.run.value = { v: this.v, watts: this.w, grade: this.grade, s: r ? this.s : this.gone, L: r?.L, z: this.z, time: this.time, up: this.climbed, auto: this.auto, done: this.done, still: this.v < .2, name: r?.name, next: r?.turns?.find((t) => t.s > this.s - 4) }; }
}
