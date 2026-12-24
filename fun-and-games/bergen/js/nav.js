// Walking, flying and riding. Heading is in compass radians (0 = north, clockwise); z is up.
import * as T from "../vendor/three-lite.js";
export const PLACES = [
  { id: "vagen", name: "Vågen from above", mode: "fly", p: [-262, -28, 96], look: [150, 235, 8] },
  { id: "bryggen", name: "Bryggen", mode: "walk", p: [118.5, 171.5], look: [141, 200, 6.5] },
  { id: "torget", name: "Fish market, Torget", mode: "walk", p: [262, -6], look: [120, 160, 8] },
  { id: "tallship", name: "Statsraad Lehmkuhl", mode: "fly", p: [-104, 232, 7], look: [-44, 293, 18] },
  { id: "skolten", name: "Cruise ships, Skolten", mode: "fly", p: [-250, 470, 58], look: [-470, 675, 14] },
  { id: "floibanen", name: "Fløibanen, half way", mode: "fly", p: [797, -27, 135.5], look: [868, -41, 156] },
  { id: "floyen", name: "Fløyen viewpoint", mode: "walk", p: [1207, -158], look: [0, 90, 0] },
  { id: "ulriken", name: "Ulriken summit", mode: "walk", p: [3180, -2166], look: [600, 0, 0] },
  { id: "ulriksbanen", name: "Ulriksbanen", mode: "fly", p: [2790, -2300, 389], look: [2722, -2349, 360] },
  { id: "nordnes", name: "Nordnes", mode: "fly", p: [-1090, 620, 62], look: [-560, 330, 10] },
  { id: "lungegard", name: "Lille Lungegårdsvann", mode: "fly", p: [300, -612, 9], look: [452, -520, 13] },
  { id: "skansen", name: "Skansen", mode: "fly", p: [616, 216, 99], look: [440, 168, 56] },
  { id: "sandviken", head: "North through Bergen", name: "Sandviken", mode: "fly", p: [-420, 1560, 60], look: [260, 1150, 20] },
  { id: "asane", name: "Åsane", mode: "fly", p: [250, 7450, 190], look: [600, 8500, 40] },
  { id: "asanekirke", name: "Old Åsane church", mode: "fly", p: [745, 8835, 128], look: [812, 8882, 118] },
  { id: "salhus", name: "Salhus", mode: "fly", p: [-2330, 12830, 42], look: [-2010, 12600, 8] },
  { id: "nordhordlandsbrua", head: "Flatøy and its bridges", name: "Nordhordlandsbrua", since: 1994, area: "flatoy", mode: "fly", p: [-2030, 13880, 64], look: [-1990, 14230, 34] },
  { id: "nhb-walk", name: "Walking the floating bridge", since: 1994, area: "flatoy", mode: "walk", p: [-2352, 14564, 11], look: [-2470, 14830, 12] },
  { id: "flatoy", name: "Flatøy from above", area: "flatoy", mode: "fly", p: [-2150, 14900, 260], look: [-2250, 16000, 10] },
  { id: "haoytoppen", name: "The top of Håøy", area: "flatoy", mode: "walk", p: [-3602.6, 17103.6, 172], look: [-3610.5, 17111, 172.6] },
  { id: "hagelsund", name: "Hagelsundbrua", since: 1982, area: "flatoy", mode: "fly", p: [-1560, 16430, 40], look: [-1700, 16605, 55] },
  { id: "krossnessund", name: "Krossnessundbrua", since: 1978, area: "flatoy", mode: "fly", p: [-2830, 15020, 16], look: [-2965, 15190, 16] },
  { id: "knarvik", head: "Alver", name: "Knarvik", mode: "fly", p: [-1180, 16960, 130], look: [-700, 17400, 45] },
  { id: "frekhaug", name: "Frekhaug, on Holsnøy", mode: "fly", p: [-3130, 13560, 60], look: [-3700, 13900, 15] },
  { id: "eldsfjellet", name: "Eldsfjellet, the top of Holsnøy", mode: "walk", p: [-13495, 21912], look: [-6000, 17000, 60] },
  { id: "alversund", name: "Alversundbrua", mode: "fly", p: [-3905, 19735, 17], look: [-3932, 19840, 28] },
  { id: "seim", name: "Seim", mode: "fly", p: [-820, 24560, 165], look: [-1500, 25100, 20] },
  { id: "manger", name: "Manger, on Radøy", mode: "fly", p: [-13800, 28110, 75], look: [-13640, 28280, 38] },
  { id: "lygra", name: "The heaths on Lygra", mode: "fly", p: [-9960, 33660, 80], look: [-10420, 34350, 15] },
  { id: "mongstad", name: "Mongstad", mode: "fly", p: [-13900, 46900, 190], look: [-13050, 47600, 15] },
];
export const REACH = { x: [-30000, 26000], y: [-14000, 53000], z: 9000 };     // how far the camera may go, in metres
const WALK = 3.1, EYE = 1.68, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (x) => x * x * (3 - 2 * x), rise = (k) => Math.sin(Math.PI * k) ** .8;
export class Nav {
  constructor(cam, el, ground, hooks) {
    Object.assign(this, { cam, el, ground, hooks, p: new T.Vector3(0, 0, 100), yaw: 0, pitch: 0, mode: "fly", v: new T.Vector3(), keys: new Set(), stick: [0, 0], lift: 0, speed: 1, at: null, ride: null, chase: false, tween: null, foot: 0, fov: 62 });
    const pts = new Map(); let pinch = 0, moved = 0, last = 0, down = 0;
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; down = performance.now(); el.focus({ preventScroll: true }); if (pts.size === 2) pinch = this.gap(pts); });
    el.addEventListener("pointermove", (e) => { const q = pts.get(e.pointerId); if (!q) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; q[0] = e.clientX; q[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (pts.size === 2) { const g = this.gap(pts); this.dolly((g - pinch) * .012); pinch = g; return; } const k = this.fov / 62 * (e.pointerType === "touch" ? .0052 : .0034); this.yaw -= dx * k; this.pitch = clamp(this.pitch + dy * k, -1.5, 1.45); this.tween && (this.tween.free = true); if (moved > 6) this.off("look"); });
    const up = (e) => { if (!pts.delete(e.pointerId)) return; const t = performance.now(); if (e.type === "pointerup" && moved < 8 && t - down < 300) { if (t - last < 380) { this.goTo(e.clientX, e.clientY); last = 0; } else last = t; } };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { e.preventDefault(); this.dolly(-clamp(e.deltaY, -120, 120) / 120); }, { passive: false });
    addEventListener("keydown", (e) => { if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea, dialog[open], [popover]")) return; const k = e.code; if (/^(Key[WASDQE]|Arrow|Space|Shift|PageUp|PageDown)/.test(k)) { if (e.target.closest?.("button, a") && k === "Space") return; this.keys.add(k); if (k !== "ShiftLeft" && k !== "ShiftRight") e.preventDefault(); } else if (k === "KeyF" && !e.repeat) this.setMode(this.mode === "walk" ? "fly" : "walk"); else if (k === "KeyG" && !e.repeat) hooks.glide(); else if (k === "KeyC" && !e.repeat && this.ride) { this.chase = !this.chase; hooks.change(); } else if (k === "KeyR" && !e.repeat && this.ride?.run) this.ride.run.again(); else if (k === "Escape" && this.ride) this.leave(); });
    addEventListener("keyup", (e) => this.keys.delete(e.code)); addEventListener("blur", () => this.keys.clear());
  }
  gap(m) { const [a, b] = [...m.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  dir(o = new T.Vector3()) { const c = Math.cos(this.pitch); return o.set(Math.sin(this.yaw) * c, Math.cos(this.yaw) * c, Math.sin(this.pitch)); }
  // The view has left its named place: look = turned only, move = travelled.
  off(how) { if (this.ride) return; if (this.at && !(how === "look" && this.tween)) { this.at = null; this.hooks.change(); } this.hooks.moved?.(how); }
  dolly(k) { if (this.mode === "fly" && !this.ride) { this.off("move"); this.p.addScaledVector(this.dir(), k * clamp(this.above() * .28, 2.5, 160)); } }
  above() { return Math.max(1, this.p.z - Math.max(0, this.ground.at(this.p.x, this.p.y))); }
  // Follow a ray from the screen to the first ground, water or building it meets.
  goTo(x, y) {
    const road = !!this.ride?.run?.run?.road; if (this.ride && !road) return; const r = this.el.getBoundingClientRect(), d = new T.Vector3((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(), o = this.cam.position, q = new T.Vector3(); let t = 1;
    for (; t < 12000; t += Math.max(.5, t * .004)) { q.copy(o).addScaledVector(d, t); const g = this.ground.at(q.x, q.y); if (q.z < Math.max(0, g)) break; } if (t >= 12000) return; if (road) { this.hooks.glide({ x: q.x, y: q.y, z: this.ground.top(q.x, q.y, q.z + 3), yaw: this.world(), fly: true }); return; } this.off("move");
    if (this.mode === "walk") { const s = this.spot(q.x, q.y); if (s) this.fly({ p: [s[0], s[1], s[2] + EYE], yaw: this.yaw, pitch: this.pitch }, .9); } else this.fly({ p: o.clone().addScaledVector(d, t * .82).toArray().map((v, i) => i === 2 ? Math.max(v, 3) : v), yaw: this.yaw, pitch: this.pitch }, 1.4);
  }
  // Nearest place to stand around (x, y); a height puts you on top of a bridge you are above.
  // The place to stand on that is nearest to (x, y); `dry` may turn a place down.
  spot(x, y, h, dry) { for (let r = 0; r < 160; r += r < 12 ? 1 : 4) for (let a = 0; a < 6.283; a += r ? Math.max(.15, 1.4 / r) : 7) { const u = x + Math.cos(a) * r, v = y + Math.sin(a) * r, z = this.ground.step(u, v, h === undefined ? this.ground.at(u, v) : this.ground.top(u, v, h)); if (z !== null && z > .2 && (!dry || dry(u, v, z))) return [u, v, z]; } return null; }
  // Someone who leaves a boat steps off at the boat, wherever the camera is.
  aboard() { const q = this.ride?.sail && this.ride.get(); return q ? { x: q.x, y: q.y, z: 3 } : null; }
  setMode(m) { const o = this.aboard() || this.p; if (this.ride) this.leave(true); this.off("move"); if (m === "walk") { const s = this.spot(o.x, o.y, o.z); if (!s) { this.hooks.say("No dry land close enough to stand on."); return; } this.mode = "walk"; this.foot = s[2]; this.fly({ p: [s[0], s[1], s[2] + EYE], yaw: this.yaw, pitch: clamp(this.pitch, -.3, .3) }, clamp(Math.sqrt(this.p.z) * .16, .4, 2)); } else { this.mode = "fly"; if (this.p.z - this.foot < 6) this.fly({ p: [this.p.x, this.p.y, this.p.z + 9], yaw: this.yaw, pitch: this.pitch }, .9); } this.hooks.change(); }
  place(id, cut = false) {
    const q = PLACES.find((x) => x.id === id); if (!q) return; if (q.since) this.hooks.visit?.(q); if (q.area && !this.hooks.ready(q.area)) { this.hooks.area(q.area).then((ok) => ok && this.place(id, cut)); return; } if (q.mode === "walk" && !q.area && !this.hooks.has(q.p)) { const n = this.asked = (this.asked || 0) + 1; this.hooks.fetch(q.p).then(() => n === this.asked && this.hooks.has(q.p) && this.place(id, cut)); return; } if (this.ride) this.leave(true); this.mode = q.mode; let p = [...q.p]; if (q.mode === "walk") { const s = this.spot(...p) || [...p, this.ground.at(...p)]; p = [s[0], s[1], s[2] + EYE]; this.foot = s[2]; }
    const d = [q.look[0] - p[0], q.look[1] - p[1], q.look[2] - p[2]], h = Math.hypot(d[0], d[1]), to = { p, yaw: Math.atan2(d[0], d[1]), pitch: Math.atan2(d[2], h) }; const dur = cut || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : clamp(Math.log2(1 + this.p.distanceTo(new T.Vector3(...p)) / 40) * .75, .8, this.p.distanceTo(new T.Vector3(...p)) > 4000 ? 9 : 5); this.fly(to, dur); this.hooks.arrive?.(id, dur); this.at = id; this.hooks.change();
  }
  fly(to, dur) { this.v.set(0, 0, 0); this.hooks.going?.(to.p, dur); let dy = (to.yaw - this.yaw) % (2 * Math.PI); if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI; const b = new T.Vector3(...to.p), D = Math.hypot(b.x - this.p.x, b.y - this.p.y); if (!dur) { this.p.copy(b); this.yaw += dy; this.pitch = to.pitch; this.tween = null; return; } let arc = Math.min(260, D * .18) * (D > 120 ? 1 : 0); if (D > 30) for (let i = 2; i < 23; i++) { const k = i / 24, need = this.ground.roof(this.p.x + (b.x - this.p.x) * k, this.p.y + (b.y - this.p.y) * k) + 9 - this.p.z - (b.z - this.p.z) * k; arc = Math.max(arc, Math.min(900, need / rise(k))); }
    this.tween = { a: this.p.clone(), b, y0: this.yaw, dy, p0: this.pitch, p1: to.pitch, t: 0, dur, arc }; }
  // A ski run (one with `run`) lays its snow before anyone stands on it.
  board(v, laid) { this.hooks.before?.(v); if (v.area && !this.hooks.ready(v.area)) { this.hooks.area(v.area).then((ok) => ok && this.board(v)); return; } if (v.run && !laid) { const n = this.asked = (this.asked || 0) + 1; this.hooks.lay(v).then((ok) => { if (ok && n === this.asked) this.board(v, true); else this.hooks.change(); }); return; } this.asked = (this.asked || 0) + 1; this.hooks.aboard?.(v); this.ride = v; this.tween = null; this.chase = !!v.run; this.at = null; this.yaw = 0; this.pitch = -.06; this.hooks.change(); }
  leave(quiet) { this.at = null; const y = this.world(); this.ride = null; this.mode = "fly"; this.yaw = y; if (!quiet) this.p.z += 3; this.hooks.change(); }
  world() { if (!this.ride) return this.yaw; const q = this.ride.get(); return Math.PI / 2 - (q.a + (this.ride.back ? Math.PI : 0)) + this.yaw; }
  update(dt) {
    if (this.ride?.run) { this.ride.run.update(dt); return; }
    const K = this.keys, on = (...c) => c.some((x) => K.has(x)) ? 1 : 0; let f = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") + this.stick[1], s = on("KeyD") - on("KeyA") + this.stick[0], u = on("KeyE", "Space", "PageUp") - on("KeyQ", "PageDown") + this.lift; this.yaw += (on("ArrowRight") - on("ArrowLeft")) * dt * 1.5; const l = Math.hypot(f, s); if (l || u) this.off("move"); if (l > 1) { f /= l; s /= l; } const fast = on("ShiftLeft", "ShiftRight");
    if (this.ride) { const q = this.ride.get(), a = q.a + (this.ride.back ? Math.PI : 0), e = this.chase ? this.ride.chase : this.ride.eye, c = Math.cos(a), n = Math.sin(a), pitch = q.p * (this.ride.back ? -1 : 1), h = this.chase ? this.world() : a, cp = Math.cos(pitch), sp = Math.sin(pitch), f = e[0] * cp - e[2] * sp, r = this.chase ? [e[0] * Math.sin(this.world()), e[0] * Math.cos(this.world())] : [f * c - e[1] * n, f * n + e[1] * c]; this.p.set(q.x + r[0], q.y + r[1], q.z + (this.chase ? e[2] : e[0] * sp + e[2] * cp)); if (this.chase && !(q.tuck > 0)) this.p.z = Math.max(this.p.z, this.ground.at(this.p.x, this.p.y) + 1.5); this.view(this.world(), this.pitch + (this.chase ? 0 : pitch * .8 * Math.cos(this.yaw))); return; }
    if (this.tween) { const w = this.tween; w.t = Math.min(1, w.t + dt / w.dur); const k = smooth(w.t); this.p.lerpVectors(w.a, w.b, k); this.p.z += rise(k) * w.arc; this.p.z = Math.max(this.p.z, w.b.z < 0 ? -9 : Math.min(w.b.z, this.ground.at(this.p.x, this.p.y) + 2)); if (!w.free) { this.yaw = w.y0 + w.dy * k; this.pitch = w.p0 + (w.p1 - w.p0) * k; } if (w.t >= 1) { this.tween = null; if (w.free && this.at) this.off("look"); if (w.done) { w.done(); return; } } this.view(this.yaw, this.pitch); if (l || u) { if (this.mode === "fly") this.tween = null; } return; }
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    if (this.mode === "walk") {
      const v = WALK * this.speed * (fast ? 2.6 : 1); this.v.x += (((sy * f + cy * s) * v) - this.v.x) * Math.min(1, dt * 10); this.v.y += (((cy * f - sy * s) * v) - this.v.y) * Math.min(1, dt * 10); let n = Math.max(1, Math.ceil(Math.hypot(this.v.x, this.v.y) * dt / .3)); const g = this.ground, R = .38;
      const ok = (x, y) => { for (const [a, b] of [[R, 0], [-R, 0], [0, R], [0, -R]]) if (g.step(x + a, y + b, this.foot) === null) return null; const z = g.step(x, y, this.foot); return z !== null && z - this.foot < 1.1 && this.foot - z < 4 ? z : null; };
      for (; n > 0; n--) { const dx = this.v.x * dt / n, dy = this.v.y * dt / n; let z; if (!dx && !dy) break; if ((z = ok(this.p.x + dx, this.p.y + dy)) !== null) { this.p.x += dx; this.p.y += dy; this.foot = z; } else if ((z = ok(this.p.x + dx, this.p.y)) !== null) { this.p.x += dx; this.foot = z; } else if ((z = ok(this.p.x, this.p.y + dy)) !== null) { this.p.y += dy; this.foot = z; } else break; }
      this.p.z += (this.foot + EYE - this.p.z) * Math.min(1, dt * 9);
    } else {
      const v = Math.min(2400, clamp(this.above() * .55, 7, 260) * this.speed * (fast ? 3 : 1)), d = this.dir(), k = Math.min(1, dt * 4.5); this.v.x += ((d.x * f + cy * s) * v - this.v.x) * k; this.v.y += ((d.y * f - sy * s) * v - this.v.y) * k; this.v.z += ((d.z * f + u * .7) * v - this.v.z) * k; this.p.addScaledVector(this.v, dt); const lo = Math.max(0, this.ground.at(this.p.x, this.p.y)) + 1.4; if (this.p.z < lo) this.p.z = lo; this.p.x = clamp(this.p.x, ...REACH.x); this.p.y = clamp(this.p.y, ...REACH.y); this.p.z = Math.min(this.p.z, REACH.z);
    }
    this.view(this.yaw, this.pitch);
  }
  view(yaw, pitch) { const c = Math.cos(pitch); this.cam.position.copy(this.p); this.cam.up.set(0, 0, 1); this.cam.lookAt(this.p.x + Math.sin(yaw) * c, this.p.y + Math.cos(yaw) * c, this.p.z + Math.sin(pitch)); this.heading = ((yaw * 180 / Math.PI) % 360 + 360) % 360; }
}
