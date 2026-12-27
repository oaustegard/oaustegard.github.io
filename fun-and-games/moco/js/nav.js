// Walking, flying and riding. Heading is in compass radians (0 = north, clockwise); z is up.
import * as T from "../vendor/three-lite.js";
import { PLACES } from "./places.js";
export const REACH = { x: [-38000, 38000], y: [-32000, 36000], z: 9000 };     // how far the camera may go, in metres
const WALK = 3.1, EYE = 1.68, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (x) => x * x * (3 - 2 * x), rise = (k) => Math.sin(Math.PI * k) ** .8;
export class Nav {
  constructor(cam, el, ground, hooks) {
    Object.assign(this, { cam, el, ground, hooks, p: new T.Vector3(0, 0, 100), yaw: 0, pitch: 0, mode: "fly", v: new T.Vector3(), keys: new Set(), stick: [0, 0], lift: 0, speed: 1, at: null, ride: null, chase: false, tween: null, foot: 0, fov: 62 });
    const pts = new Map(); let pinch = 0, moved = 0, last = 0, down = 0;
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; down = performance.now(); el.focus({ preventScroll: true }); if (pts.size === 2) pinch = this.gap(pts); });
    el.addEventListener("pointermove", (e) => { const q = pts.get(e.pointerId); if (!q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (pts.size === 2) { const g = this.gap(pts); this.dolly((g - pinch) * .012); pinch = g; return; } const k = this.fov / 62 * (e.pointerType === "touch" ? .0052 : .0034); this.yaw -= dx * k; this.pitch = clamp(this.pitch + dy * k, -1.5, 1.45); this.tween && (this.tween.free = true); if (moved > 6) this.off("look"); this.turned = performance.now(); });
    const up = (e) => { if (!pts.delete(e.pointerId)) return; const t = performance.now(); if (e.type === "pointerup" && moved < 8 && t - down < 300) { if (t - last < 380) { this.goTo(e.clientX, e.clientY); last = 0; } else last = t; } };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { e.preventDefault(); this.dolly(-clamp(e.deltaY, -120, 120) / 120); }, { passive: false });
    addEventListener("keydown", (e) => { if (hooks.asleep?.() || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea, dialog[open], [popover]")) return; const k = e.code; if (/^(Key[WASDQE]|Arrow|Space|Shift|PageUp|PageDown)/.test(k)) { if (k === "Space" && this.ride && !e.target.closest?.("button, a")) { e.preventDefault(); if (!e.repeat) this.ride.run.cruise(); return; } if (e.target.closest?.("button, a") && k === "Space") return; this.keys.add(k); if (k !== "ShiftLeft" && k !== "ShiftRight") e.preventDefault(); } else if (k === "KeyF" && !e.repeat) this.setMode(this.mode === "walk" ? "fly" : "walk"); else if (k === "KeyG" && !e.repeat) hooks.glide(); else if (k === "KeyC" && !e.repeat && this.ride) { this.chase = !this.chase; hooks.change(); } else if (k === "Escape" && this.ride) this.leave(); });
    addEventListener("keyup", (e) => this.keys.delete(e.code)); addEventListener("blur", () => this.keys.clear());
  }
  gap(m) { const [a, b] = [...m.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  dir(o = new T.Vector3()) { const c = Math.cos(this.pitch); return o.set(Math.sin(this.yaw) * c, Math.cos(this.yaw) * c, Math.sin(this.pitch)); }
  // The view has left its named place: look = turned only, move = travelled.
  off(how) { if (this.ride) return; if (this.at && !(how === "look" && this.tween)) { this.at = null; this.hooks.change(); } this.hooks.moved?.(how); }
  dolly(k) { if (this.mode === "fly" && !this.ride) { this.off("move"); this.p.addScaledVector(this.dir(), k * clamp(this.above() * .28, 2.5, 160)); } }
  above() { return Math.max(1, this.p.z - this.ground.at(this.p.x, this.p.y)); }
  // Follow a ray from the screen to the first ground, water or building it meets.
  goTo(x, y) {
    if (this.ride) return; const r = this.el.getBoundingClientRect(), d = new T.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position, q = new T.Vector3(); let t = 1;
    for (; t < 12000; t += Math.max(.5, t * .004)) { q.copy(o).addScaledVector(d, t); const g = this.ground.at(q.x, q.y); if (q.z < g) break; } if (t >= 12000) return; this.off("move");
    if (this.mode === "walk") { const s = this.spot(q.x, q.y); if (s) this.fly({ p: [s[0], s[1], s[2] + EYE], yaw: this.yaw, pitch: this.pitch }, .9); } else this.fly({ p: o.clone().addScaledVector(d, t * .82).toArray().map((v, i) => v), yaw: this.yaw, pitch: this.pitch }, 1.4);
  }
  // Nearest place to stand around (x, y); a height puts you on top of a bridge you are above.
  spot(x, y, h) { for (let r = 0; r < 160; r += r < 12 ? 1 : 4) for (let a = 0; a < 6.283; a += r ? Math.max(.15, 1.4 / r) : 7) { const u = x + Math.cos(a) * r, v = y + Math.sin(a) * r, z = this.ground.step(u, v, h === undefined ? this.ground.at(u, v) : this.ground.top(u, v, h)); if (z !== null) return [u, v, z]; } return null; }
  setMode(m) { if (this.ride) this.leave(true); this.off("move"); if (m === "walk") { const s = this.spot(this.p.x, this.p.y, this.p.z); if (!s) { this.hooks.say("No dry land close enough to stand on."); return; } this.mode = "walk"; this.foot = s[2]; this.fly({ p: [s[0], s[1], s[2] + EYE], yaw: this.yaw, pitch: clamp(this.pitch, -.3, .3) }, clamp(Math.sqrt(this.p.z) * .16, .4, 2)); } else { this.mode = "fly"; if (this.p.z - this.foot < 6) this.fly({ p: [this.p.x, this.p.y, this.p.z + 9], yaw: this.yaw, pitch: this.pitch }, .9); } this.hooks.change(); }
  place(id, cut = false) {
    const q = PLACES.find((x) => x.id === id); if (!q) return; if (q.mode === "walk" && !this.hooks.has(q.p)) { const n = this.asked = (this.asked || 0) + 1; this.hooks.fetch(q.p).then(() => n === this.asked && this.hooks.has(q.p) && this.place(id, cut)); return; } if (this.ride) this.leave(true); this.mode = q.mode; let p = [...q.p]; if (q.mode === "walk") { const s = this.spot(...p) || [...p, this.ground.at(...p)]; p = [s[0], s[1], s[2] + EYE]; this.foot = s[2]; }
    const d = [q.look[0] - p[0], q.look[1] - p[1], q.look[2] - p[2]], h = Math.hypot(d[0], d[1]), to = { p, yaw: Math.atan2(d[0], d[1]), pitch: Math.atan2(d[2], h) }; const dur = cut || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : clamp(Math.log2(1 + this.p.distanceTo(new T.Vector3(...p)) / 40) * .75, .8, this.p.distanceTo(new T.Vector3(...p)) > 4000 ? 9 : 5); this.fly(to, dur); this.at = id; this.hooks.change();
  }
  // Go to a spot from the map. Flying looks down on it from the side you come from; walking stands you at `q.stand`, on the street beside it.
  visit(q, how) {
    const n = this.asked = (this.asked || 0) + 1, { x, y } = q, G = this.ground; if (how === "fly" && !q.view && !q.tried && !this.hooks.has([x, y])) { this.hooks.say("Fetching the streets there…"); const go = () => { if (n === this.asked) this.visit({ ...q, tried: true }, how); }; this.hooks.fetch([x, y, 0]).then(go, go); return; }
    if (how === "walk" && !this.hooks.has([x, y])) { this.hooks.say("Fetching the streets there…"); this.hooks.fetch([x, y, 0]).then(() => { if (n !== this.asked) return; if (this.hooks.has([x, y])) this.visit(q, how); else this.hooks.say("The streets there did not load. Check the connection and try again."); }); return; }
    if (!q.view && !G.cell(x, y)) q = { ...q, view: [120, 120] };     // no houses there: from higher up, to see the shape of the land
    const from = Math.hypot(x - this.p.x, y - this.p.y); let p, yaw, pitch; if (how === "walk") { const a = q.stand || q, s = this.spot(a.x, a.y); if (!s) { this.hooks.say("No dry land close enough to stand on."); return; } const d = Math.hypot(x - s[0], y - s[1]); p = [s[0], s[1], s[2] + EYE]; yaw = d > 3 ? Math.atan2(x - s[0], y - s[1]) : q.yaw ?? this.world(); pitch = .04; this.foot = s[2]; }
    else if (!q.view) {     // a house or a building: in front of it on the street side, as near as its size and its neighbours allow
      const g = G.at(x, y), tall = Math.max(0, G.roof(x, y) - g - 16), a = q.stand, far = a ? Math.hypot(x - a.x, y - a.y) : 0, h = far > 3 ? Math.atan2(x - a.x, y - a.y) : from > 40 ? Math.atan2(x - this.p.x, y - this.p.y) : this.world();
      const near = Math.max(28, tall * 1.2), W = G.trees(x, y, near * 1.6 + 20), aim = g + 3 + tall * .4; let low = 1e9;
      // Of the views from the street side and to either side of it, the one with the fewest trees and roofs in the way.
      for (const b of [near, near * 1.3, near * 1.6]) for (const up of [13, 20]) for (const o of [0, .3, -.3, .6, -.6, .9, -.9, 1.3, -1.3]) {
        const e = h + o, u = x - Math.sin(e) * b, v = y - Math.cos(e) * b, f = G.at(u, v), top = G.roof(u, v), z = Math.max(Math.max(g, f) + up, top - f > 17 ? top + 5 : 0); let s = Math.abs(o) * 1.5 + (b / near - 1) * 2 + (z - g - 13) * .06 + (top - f > 17 ? 5 : 0);
        for (const [a, c, foot, tallness, r] of W) { const t = clamp(((a - u) * (x - u) + (c - v) * (y - v)) / (b * b), 0, 1), d = Math.hypot(u + (x - u) * t - a, v + (y - v) * t - c), l = z + (aim - z) * t; if (t * b < b - 6 && d < r + 1.5 && l < foot + tallness + 1.5 && l > foot + tallness * .1) s += t < .4 ? 6 : 3; }
        for (const t of [.2, .4, .6]) { const a = u + (x - u) * t, c = v + (y - v) * t, m = G.roof(a, c); if (m - G.at(a, c) > 17 && t * b < b - 16 - tall && z + (aim - z) * t < m) s += 4; }
        if (s < low) { low = s; p = [u, v, z]; yaw = e; pitch = Math.atan2(aim - z, b); }
      } }
    else { const [b, up] = q.view, h = from > 400 ? Math.atan2(x - this.p.x, y - this.p.y) : this.world(), u = x - Math.sin(h) * b, v = y - Math.cos(h) * b, z = Math.max(G.at(x, y) + up, G.roof(u, v) + 12); p = [u, v, z]; yaw = h; pitch = Math.atan2(G.at(x, y) + 4 - z, b); }
    if (this.ride) this.leave(true); this.mode = how; const D = this.p.distanceTo(new T.Vector3(...p)); this.fly({ p, yaw, pitch }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : clamp(Math.log2(1 + D / 40) * .75, .8, D > 4000 ? 9 : 5)); this.at = null; this.hooks.change();
  }
  fly(to, dur) { this.v.set(0, 0, 0); this.hooks.going?.(to.p, dur); let dy = (to.yaw - this.yaw) % (2 * Math.PI); if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI; const b = new T.Vector3(...to.p), D = Math.hypot(b.x - this.p.x, b.y - this.p.y); if (!dur) { this.p.copy(b); this.yaw += dy; this.pitch = to.pitch; this.tween = null; return; } let arc = Math.min(260, D * .18) * (D > 120 ? 1 : 0); if (D > 30) for (let i = 2; i < 23; i++) { const k = i / 24, need = this.ground.roof(this.p.x + (b.x - this.p.x) * k, this.p.y + (b.y - this.p.y) * k) + 9 - this.p.z - (b.z - this.p.z) * k; arc = Math.max(arc, Math.min(900, need / rise(k))); }
    this.tween = { a: this.p.clone(), b, y0: this.yaw, dy, p0: this.pitch, p1: to.pitch, t: 0, dur, arc }; }
  board(v) { this.asked = (this.asked || 0) + 1; this.ride = v; this.tween = null; this.chase = true; this.at = null; this.yaw = 0; this.pitch = 0; this.hooks.change(); }
  leave(quiet) { this.at = null; const y = this.world(); this.ride?.run.stop(); this.ride = null; this.mode = "fly"; this.yaw = y; this.pitch = clamp(this.pitch - .1, -1, 1); if (!quiet) this.p.z += 3; this.hooks.change(); }
  world() { return this.ride ? this.ride.run.view + this.yaw : this.yaw; }
  update(dt) {
    if (this.ride) { this.ride.run.update(dt); return; }
    const K = this.keys, on = (...c) => c.some((x) => K.has(x)) ? 1 : 0; let f = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") + this.stick[1], s = on("KeyD") - on("KeyA") + this.stick[0], u = on("KeyE", "Space", "PageUp") - on("KeyQ", "PageDown") + this.lift; this.yaw += (on("ArrowRight") - on("ArrowLeft")) * dt * 1.5; const l = Math.hypot(f, s); if (l || u) this.off("move"); if (l > 1) { f /= l; s /= l; } const fast = on("ShiftLeft", "ShiftRight");
    if (this.tween) { const w = this.tween; w.t = Math.min(1, w.t + dt / w.dur); const k = smooth(w.t); this.p.lerpVectors(w.a, w.b, k); this.p.z += rise(k) * w.arc; this.p.z = Math.max(this.p.z, Math.min(w.b.z, this.ground.at(this.p.x, this.p.y) + 2)); if (!w.free) { this.yaw = w.y0 + w.dy * k; this.pitch = w.p0 + (w.p1 - w.p0) * k; } if (w.t >= 1) { this.tween = null; if (w.free && this.at) this.off("look"); if (w.done) { w.done(); return; } } this.view(this.yaw, this.pitch); if (l || u) { if (this.mode === "fly") this.tween = null; } return; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    if (this.mode === "walk") {
      const v = WALK * this.speed * (fast ? 2.6 : 1); this.v.x += (((sy * f + cy * s) * v) - this.v.x) * Math.min(1, dt * 10); this.v.y += (((cy * f - sy * s) * v) - this.v.y) * Math.min(1, dt * 10); let n = Math.max(1, Math.ceil(Math.hypot(this.v.x, this.v.y) * dt / .3)); const g = this.ground, R = .38;
      const ok = (x, y) => { for (const [a, b] of [[R, 0], [-R, 0], [0, R], [0, -R]]) if (g.step(x + a, y + b, this.foot) === null) return null; const z = g.step(x, y, this.foot); return z !== null && z - this.foot < 1.1 && this.foot - z < 4 ? z : null; };
      for (; n > 0; n--) { const dx = this.v.x * dt / n, dy = this.v.y * dt / n; let z; if (!dx && !dy) break; if ((z = ok(this.p.x + dx, this.p.y + dy)) !== null) { this.p.x += dx; this.p.y += dy; this.foot = z; } else if ((z = ok(this.p.x + dx, this.p.y)) !== null) { this.p.x += dx; this.foot = z; } else if ((z = ok(this.p.x, this.p.y + dy)) !== null) { this.p.y += dy; this.foot = z; } else break; }
      this.p.z += (this.foot + EYE - this.p.z) * Math.min(1, dt * 9);
    } else {
      const v = Math.min(2400, clamp(this.above() * .55, 7, 260) * this.speed * (fast ? 3 : 1)), d = this.dir(), k = Math.min(1, dt * 4.5); this.v.x += ((d.x * f + cy * s) * v - this.v.x) * k; this.v.y += ((d.y * f - sy * s) * v - this.v.y) * k; this.v.z += ((d.z * f + u * .7) * v - this.v.z) * k; this.p.addScaledVector(this.v, dt); const lo = this.ground.at(this.p.x, this.p.y) + 1.4; if (this.p.z < lo) this.p.z = lo; this.p.x = clamp(this.p.x, ...REACH.x); this.p.y = clamp(this.p.y, ...REACH.y); this.p.z = Math.min(this.p.z, REACH.z);
    }
    this.view(this.yaw, this.pitch);
  }
  view(yaw, pitch) { const c = Math.cos(pitch); this.cam.position.copy(this.p); this.cam.up.set(0, 0, 1); this.cam.lookAt(this.p.x + Math.sin(yaw) * c, this.p.y + Math.cos(yaw) * c, this.p.z + Math.sin(pitch)); this.heading = ((yaw * 180 / Math.PI) % 360 + 360) % 360; }
}
export { EYE };
