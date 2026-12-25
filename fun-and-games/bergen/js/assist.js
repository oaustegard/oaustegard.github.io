// Help with steering a bike through town. It looks ahead along the curves that the bike can ride. While the rider's own curve is clear it does nothing. When that curve ends at a wall, a tree,
// a railing, the edge of a quay or, on the road bike, the kerb, the handlebar is drawn towards the nearest curve that is clear, harder the closer the obstacle is. Where none is clear, the mountain bike slows down; the road bike is held on the road by its edges anyway.
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const DS = .5, EVERY = 5, SIDE = .45, CURVES = Array.from({ length: 13 }, (_, i) => i / 6 - 1);
export class Assist {
  constructor(hill) { this.hill = hill; this.reset(); }
  reset() { this.n = 0; this.k = 0; this.to = 0; this.slow = 0; this.will = 1; this.held = this.give = this.pull = 0; this.near = []; }
  // The height of the ground at (x, y) for a wheel that comes from a place of height z; null where it cannot go.
  way(x, y, z, on) {
    const H = this.hill, g = H.ground; if (H.run.road) return H.kerb(x, y) < -.45 ? null : z; for (const [u, v, r] of this.near) if ((u - x) ** 2 + (v - y) ** 2 < r) return null;
    if (H.sunk(x, y, z)) return null; const to = g.step(x, y, z); if (to === null) return null; if (on && z - to > 1.2 && g.over(x, y, z) === null) return null; return to;
  }
  // Metres that the bike can ride with the bar held at `s`, up to `far`, and how many of the places on the way are tight.
  ride(s, v, far) {
    const H = this.hill, most = H.lock(v), dt = DS / Math.max(v, 1.6), e = 1 - Math.exp(-4.5 * dt), on = !H.run.road && H.ground.over(H.x, H.y, H.z) !== null; let { x, y, z, h, w } = H, d = 0, tight = 0; 
    for (let i = 0; d < far; i++) {
      w += (s * most - w) * e; h += w * dt; const c = Math.cos(h), n = Math.sin(h); x += c * DS; y += n * DS; const to = this.way(x, y, z, on); if (to === null) break; z = to; d += DS;
      if (i & 1) for (const q of [-SIDE, SIDE]) if (this.way(x - n * q, y + c * q, z, on) === null) tight++;
    } this.tight = tight; return Math.min(d, far);
  }
  // What the rider asks for, c, with the help mixed in.
  mix(c) {
    if (this.n-- <= 0) { this.n = EVERY - 1; this.look(c); } if (!this.k && !this.slow) return c;
    return { ...c, steer: clamp(c.steer + (this.to - c.steer) * this.k, -1, 1), slow: this.slow };
  }
  look(c) {
    const H = this.hill, v = Math.hypot(H.vx, H.vy), road = H.run.road; this.slow = 0; if (H.air || H.fall || road && Math.abs(c.steer) < .12) { this.k = this.held = 0; return; }
    // Someone who brakes is looked after only as far as they need to stop, and someone who rolls slowly without pedalling may roll up to a wall.
    const will = this.will = c.tuck && !c.brake ? 1 : sm(2, 4, v); let far = Math.min(32, v / H.lock(v) + .35 * v + .8); if (c.brake) far = Math.min(far, v * v / (1.7 * H.bike.brake[+!!H.off]) + .5); if (will < .01) { this.k = 0; return; }
    if (!road) { this.near = []; for (const [x, y, r, top] of H.trees()) if (H.z < top && Math.hypot(x - H.x, y - H.y) < far + 1.5) this.near.push([x, y, (r + .12) ** 2]); }
    const hard = Math.abs(c.steer) > (road ? .85 : .6) && c.steer * this.pull > 0, own = this.ride(c.steer, v, far); this.k = 0;
    if (own >= far) this.last = undefined; else {
      let best = c.steer, low = 1e9, most = own; for (const s of CURVES) { const d = this.ride(s, v, far), q = 6 * (1 - d / far) + Math.abs(s - c.steer) + .06 * this.tight + (this.last === undefined ? 0 : .5 * Math.abs(s - this.last)); if (d > most) most = d; if (q < low) { low = q; best = s; } }
      this.last = this.to = best; this.k = will * Math.max(1 - sm(.35, .95, own / far), sm(.5, .9, Math.abs(best))); if (most < far && !road) this.slow = will * clamp((v - Math.max(1.8, v * most / far * 1.15)) * 3, 0, 6);
    }
    // Someone who goes on pulling hard to one side means it. On the mountain bike, once this has worked against them for a moment, it slows down until the turn they want fits, and the bar is theirs until they let go.
    // On the road bike a short pull is helped, and a bar held right over is theirs after a third of a second, as for turning round in the street.
    this.pull = c.steer; this.held = hard ? Math.min(1, this.held + (road || this.k * Math.abs(c.steer - this.to) > .4 ? EVERY / 120 : 0)) : 0; const give = this.give = road ? sm(.2, .45, this.held) : sm(.35, .9, this.held); if (!give) return;
    if (road) this.k *= 1 - give; else { this.slow = Math.max(this.slow, give * clamp((v - 2.2) * 3, 0, 6)); this.k *= 1 - give * (1 - sm(3, 4.5, v)); }
  }
  // Against a wall: along it at the speed that is left, and round to face along it. False for a bike that is already where it cannot be.
  slide(was, dt) {
    const H = this.hill, on = H.ground.over(was[0], was[1], H.z) !== null; let nx = 0, ny = 0; if (H.dryland(was[0], was[1], H.z) === null) { let q = null; for (const d of [.3, .6, 1]) for (let i = 0; i < 16 && !q; i++) { const p = [was[0] + Math.cos(i * Math.PI / 8) * d, was[1] + Math.sin(i * Math.PI / 8) * d]; if (H.dryland(...p, H.z) !== null) q = p; } if (!q) return false; was = q; } if (this.will < .3) { H.back(was, ""); return true; } for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, c = Math.cos(a), s = Math.sin(a); for (const r of [.5, 1]) if (this.way(was[0] + c * r, was[1] + s * r, H.z, on) === null) { nx -= c / r; ny -= s / r; } }
    const l = Math.hypot(nx, ny); [H.x, H.y] = was; if (l < .2) { H.vx *= -.15; H.vy *= -.15; return true; } nx /= l; ny /= l; const v = H.vx * nx + H.vy * ny; if (v < 0) { H.vx -= v * nx; H.vy -= v * ny; }
    const x = H.x + H.vx * dt + nx * .004, y = H.y + H.vy * dt + ny * .004; if (this.way(x, y, H.z, on) !== null) { H.x = x; H.y = y; } const c = Math.cos(H.h), s = Math.sin(H.h); if (c * nx + s * ny < 0) { const k = c * -ny + s * nx < 0 ? -1 : 1; H.h += wrap(Math.atan2(nx * k, -ny * k) - H.h) * (1 - Math.exp(-6 * dt)) * (1 - this.give); } return true;
  }
}
