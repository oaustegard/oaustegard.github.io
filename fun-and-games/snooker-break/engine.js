// Snooker table physics, double precision. The page plays single breaks with this file, and
// engine.wgsl is the same algorithm for thousands of breaks at once on the GPU.
//
// Units are SI. x runs from the baulk cushion (0) to the top cushion (L), y from the right-hand
// side cushion (0, the yellow side seen from baulk) to the left (W), z up.
//
// Ball 0 is the cue ball, 1-15 the reds, 16-21 yellow, green, brown, blue, pink, black.
// Between contacts every ball moves on an exact parabola (sliding) or a straight decelerating line
// (rolling), so the clock jumps from event to event. Balls that touch while other balls are close by,
// as in the pack, are integrated in small steps with an elastic (Hertz) contact force instead,
// because there the contacts overlap in time and no order of two-ball collisions is right.

export const N = 22;
export const L = 3.569, W = 1.778, R = 0.02625, D = 2 * R;
export const M = 0.142, G = 9.81;
export const REST = 0, SLIDE = 1, ROLL = 2, GONE = 3;

export const BAULK = 0.737, D_RADIUS = 0.292;
export const SPOTS = {
  yellow: [BAULK, W / 2 - D_RADIUS], green: [BAULK, W / 2 + D_RADIUS], brown: [BAULK, W / 2],
  blue: [L / 2, W / 2], pink: [0.75 * L, W / 2], black: [L - 0.324, W / 2],
};
export const NAMES = ["white", ...Array.from({ length: 15 }, (_, i) => `red ${i + 1}`),
  "yellow", "green", "brown", "blue", "pink", "black"];

// Measured on snooker equipment by Mathavan, Jackson and Parkin (2009, 2010, 2014).
export const PHYS = {
  muS: 0.212,      // ball sliding on cloth (0.178-0.245 measured)
  aRoll: 0.125,    // rolling deceleration, m/s^2 (0.124-0.126 measured)
  aSpin: 22,       // sidespin decay, rad/s^2
  eBB: 0.89,       // ball-ball restitution
  muBB: 0.05,      // ball-ball friction
  eC: 0.98,        // cushion restitution (energy, at the nose)
  eCv: 0.08,       // lost per m/s above 2 m/s, fitted to the measured rebound curve (2009, fig. 9)
  muC: 0.14,       // cushion friction
  kHertz: 9.5e8,   // contact stiffness, N/m^1.5
  dtC: 1.25e-5,    // contact time step, s
};

// ---- pockets -------------------------------------------------------------------------------
// The cushion noses end in round jaws: arcs of radius rho whose centres sit rho behind the nose
// line. Corner throat 86 mm, middle throat 96 mm.
export const RHO_C = 0.09, RHO_M = 0.06, MOUTH_C = 0.086, MOUTH_M = 0.096;
const sC = (MOUTH_C + 2 * RHO_C) / Math.SQRT2 - RHO_C;     // where the straight nose ends, from the corner
const hM = MOUTH_M / 2 + RHO_M;                            // and from the middle of the table
export const NOSE_C = sC, NOSE_M = hM;
export const JAWS = [];      // [cx, cy, rho], two per pocket
export const DROPS = [];     // [cx, cy, r]: a ball whose centre enters the circle is gone
for (const [px, py] of [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]) {
  const sy = py ? -1 : 1, y0 = py ? W : 0;
  if (px === 1) {
    JAWS.push([L / 2 - hM, y0 - sy * RHO_M, RHO_M], [L / 2 + hM, y0 - sy * RHO_M, RHO_M]);
    DROPS.push([L / 2, y0 - sy * 0.052, 0.055]);
  } else {
    const sx = px ? -1 : 1, x0 = px ? L : 0;
    JAWS.push([x0 + sx * sC, y0 - sy * RHO_C, RHO_C], [x0 - sx * RHO_C, y0 + sy * sC, RHO_C]);
    DROPS.push([x0 - sx * 0.030, y0 - sy * 0.030, 0.055]);
  }
}
export const pocketOf = (x, y) => (x < L / 4 ? 0 : x > 0.75 * L ? 2 : 1) + (y > W / 2 ? 3 : 0);

// ---- random numbers: PCG hash, the same integers here and in WGSL ----------------------------
export const pcg = (v) => {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
};
export const rand01 = (seed, k) => (pcg((pcg(seed) + k) >>> 0) >>> 8) / 16777216;
export const gauss = (seed, k) => Math.sqrt(-2 * Math.log(rand01(seed, 2 * k) + 3e-8)) * Math.cos(2 * Math.PI * rand01(seed, 2 * k + 1));

// ---- set-up ----------------------------------------------------------------------------------
export const PINK_GAP = 0.0015;
export function rackHome(i, gap = 6e-5) {           // red i (1-15) on a lattice with `gap` between balls
  let row = 0, k = i - 1;
  while (k > row) { k -= row + 1; row++; }
  const s = D + gap;
  return [SPOTS.pink[0] + D + PINK_GAP + row * s * Math.sqrt(3) / 2, W / 2 + (k - row / 2) * s];
}
export function newTable() {
  const f = () => new Float64Array(N);
  return { x: f(), y: f(), vx: f(), vy: f(), wx: f(), wy: f(), wz: f(), st: new Uint8Array(N), t: 0 };
}
// shot: { y0, x0, aim (radians from +x), v (m/s), side, vert (tip offset / R; right and up positive) }
// The white goes on the baulk line inside the D, with a few millimetres of air to the yellow, the brown or the
// green. Takes and returns the distance from the middle of the table.
export const PLACE = [D + 0.0035, D_RADIUS - D - 0.0045];
export const placeWhite = (dy) => (dy < 0 ? -1 : 1) * Math.min(PLACE[1], Math.max(PLACE[0], Math.abs(dy)));

export function setup(shot, opt = {}) {
  const s = newTable(), gap = opt.gap ?? 6e-5, seed = (opt.seed ?? 1) >>> 0;
  for (let i = 1; i <= 15; i++) {
    const [hx, hy] = rackHome(i, gap);
    // each ball sits within half a gap of its lattice point, so no two overlap
    const a = 2 * Math.PI * rand01(seed, 100 + 2 * i), r = 0.5 * gap * Math.sqrt(rand01(seed, 101 + 2 * i));
    s.x[i] = hx + r * Math.cos(a); s.y[i] = hy + r * Math.sin(a);
  }
  ["yellow", "green", "brown", "blue", "pink", "black"].forEach((c, k) => { s.x[16 + k] = SPOTS[c][0]; s.y[16 + k] = SPOTS[c][1]; });
  strike(s, shot);
  return s;
}
export function strike(s, shot) {
  s.x[0] = shot.x0 ?? BAULK; s.y[0] = shot.y0;
  const c = Math.cos(shot.aim), n = Math.sin(shot.aim), v = shot.v;
  s.vx[0] = v * c; s.vy[0] = v * n;
  const wr = 2.5 * v / R;                 // spin per unit tip offset for a level cue
  const top = wr * shot.vert;             // + rolls forward
  s.wx[0] = -n * top; s.wy[0] = c * top;
  s.wz[0] = wr * shot.side;               // tip right of centre: anticlockwise seen from above
  s.st[0] = SLIDE;
}
// Aim and tip errors of a player: skill = { aim (rad), speed (fraction), tip (fraction of R) }
export function perturb(shot, skill, seed) {
  if (!skill) return shot;
  return { ...shot, aim: shot.aim + skill.aim * gauss(seed, 0), v: shot.v * (1 + skill.speed * gauss(seed, 1)),
    side: shot.side + skill.tip * gauss(seed, 2), vert: shot.vert + skill.tip * gauss(seed, 3) };
}

// ---- contacts --------------------------------------------------------------------------------
// Cushion: the impulse equations of Mathavan, Jackson and Parkin (2010), eq. 14, integrated over the
// normal impulse. The nose touches the ball at 7/5 R above the cloth, so it also presses the ball
// into the table. (nx, ny) points from the ball into the cushion.
const SIN = 0.4, COS = Math.sqrt(1 - 0.16);
export function cushion(s, i, nx, ny, P, steps = 48) {
  const tx = ny, ty = -nx;
  let vx = s.vx[i] * tx + s.vy[i] * ty, vy = s.vx[i] * nx + s.vy[i] * ny;
  let wx = s.wx[i] * tx + s.wy[i] * ty, wy = s.wx[i] * nx + s.wy[i] * ny, wz = s.wz[i];
  const vin = vy;
  if (vy <= 0) return 0;
  const e = Math.max(0.3, P.eC - P.eCv * Math.max(0, vy - 2)), k = 5 / (2 * R);
  const f = (vx, vy, wx, wy, wz) => {
    const ix = vx + wy * R * SIN - wz * R * COS, iy = -vy * SIN + wx * R, im = Math.hypot(ix, iy) + 1e-9;
    const cx = vx - wy * R, cy = vy + wx * R, cm = Math.hypot(cx, cy) + 1e-9;
    // friction fades out over the last few mm/s of slip instead of flipping sign
    const mi = P.muC * Math.min(1, im / 0.01), mc = P.muS * Math.min(1, cm / 0.01);
    const a = mi * ix / im, b = mi * iy / im, pc = Math.max(0, SIN + b * COS), c = mc * cx / cm * pc, d = mc * cy / cm * pc;
    return [-(a + c), -(COS - b * SIN + d), -k * (b + d), -k * (a * SIN - c), k * a * COS];
  };
  const dP = 1.25 * vy / steps * 2;        // impulse per unit mass
  let work = 0, back = 0, target = Infinity;
  for (let n = 0; n < 4 * steps; n++) {
    let h = dP, k1 = f(vx, vy, wx, wy, wz);
    if (target === Infinity && vy + h * k1[1] <= 0) h = Math.max(1e-7, -vy / k1[1]);
    const k2 = f(vx + .5 * h * k1[0], vy + .5 * h * k1[1], wx + .5 * h * k1[2], wy + .5 * h * k1[3], wz + .5 * h * k1[4]);
    const vm = vy + .5 * h * k2[1];
    if (target !== Infinity) {             // expansion: stop when e^2 of the compression work is returned
      const dW = -vm * COS * h;
      if (back + dW >= target) h *= (target - back) / dW;
      back += dW;
    } else work += vm * COS * h;
    vx += h * k2[0]; vy += h * k2[1]; wx += h * k2[2]; wy += h * k2[3]; wz += h * k2[4];
    if (target === Infinity && vy <= 1e-6) target = e * e * work;
    if (back >= target) break;
  }
  s.vx[i] = vx * tx + vy * nx; s.vy[i] = vx * ty + vy * ny;
  s.wx[i] = wx * tx + wy * nx; s.wy[i] = wx * ty + wy * ny; s.wz[i] = wz;
  s.st[i] = SLIDE;
  return vin;
}

const SOFT = 4e-3;        // m/s: slower contacts do not bounce, or balls rolling together would never settle
// Two balls and nothing else near them: normal impulse from restitution, friction impulse up to the
// amount that stops the surfaces slipping.
export function pair(s, i, j, P) {
  let nx = s.x[j] - s.x[i], ny = s.y[j] - s.y[i]; const d = Math.hypot(nx, ny); nx /= d; ny /= d;
  const dvx = s.vx[i] - s.vx[j], dvy = s.vy[i] - s.vy[j], vn = dvx * nx + dvy * ny;
  if (vn <= 0) return 0;
  const Jn = 0.5 * (1 + (vn > SOFT ? P.eBB : 0)) * vn;       // per unit mass
  const ut = -dvx * ny + dvy * nx + R * (s.wz[i] + s.wz[j]);
  const uz = R * ((s.wx[i] + s.wx[j]) * ny - (s.wy[i] + s.wy[j]) * nx);
  const u = Math.hypot(ut, uz);
  if (u > 1e-9) {
    const Jt = Math.min(P.muBB * Jn, u / 7), a = Jt * ut / u, b = Jt * uz / u, k = 2.5 / R;
    s.vx[i] += a * ny; s.vy[i] -= a * nx; s.vx[j] -= a * ny; s.vy[j] += a * nx;
    for (const q of [i, j]) { s.wz[q] -= k * a; s.wx[q] -= k * b * ny; s.wy[q] += k * b * nx; }
  }
  s.vx[i] -= Jn * nx; s.vy[i] -= Jn * ny; s.vx[j] += Jn * nx; s.vy[j] += Jn * ny;
  s.st[i] = s.st[j] = SLIDE;
  return vn;
}

// ---- motion on the cloth -----------------------------------------------------------------------
const slip = (s, i) => [s.vx[i] - R * s.wy[i], s.vy[i] + R * s.wx[i]];
// Move ball i for time h with its current phase. h never crosses the end of the phase.
function glide(s, i, h, P) {
  const st = s.st[i];
  if (s.wz[i]) { const z = Math.abs(s.wz[i]) - P.aSpin * h; s.wz[i] = z > 0 ? Math.sign(s.wz[i]) * z : 0; }
  if (st === SLIDE) {
    const [ux, uy] = slip(s, i), u = Math.hypot(ux, uy), a = P.muS * G, cx = u > 0 ? ux / u : 0, cy = u > 0 ? uy / u : 0;
    s.x[i] += h * (s.vx[i] - 0.5 * a * cx * h); s.y[i] += h * (s.vy[i] - 0.5 * a * cy * h);
    s.vx[i] -= a * cx * h; s.vy[i] -= a * cy * h;
    const k = 2.5 * a / R * h; s.wx[i] -= k * cy; s.wy[i] += k * cx;
  } else if (st === ROLL) {
    const v = Math.hypot(s.vx[i], s.vy[i]), f = v > 0 ? P.aRoll * h / v : 1;
    s.x[i] += h * s.vx[i] * (1 - 0.5 * f); s.y[i] += h * s.vy[i] * (1 - 0.5 * f);
    s.vx[i] *= 1 - f; s.vy[i] *= 1 - f;
    s.wx[i] = -s.vy[i] / R; s.wy[i] = s.vx[i] / R;
  }
}
// Time left in the current phase, and the change at its end.
const phaseEnd = (s, i, P) => s.st[i] === SLIDE ? Math.hypot(...slip(s, i)) / (3.5 * P.muS * G)
  : s.st[i] === ROLL ? Math.hypot(s.vx[i], s.vy[i]) / P.aRoll : Infinity;
function settle(s, i) {
  if (s.st[i] === SLIDE && Math.hypot(...slip(s, i)) < STILL) {
    s.wx[i] = -s.vy[i] / R; s.wy[i] = s.vx[i] / R; s.st[i] = ROLL;
  }
  if (s.st[i] === ROLL && Math.hypot(s.vx[i], s.vy[i]) < STILL) {
    s.vx[i] = s.vy[i] = s.wx[i] = s.wy[i] = 0; s.st[i] = REST;
  }
}
// First time |p + v t| = r for a point approaching the origin, or Infinity.
function hit(px, py, vx, vy, r) {
  const b = px * vx + py * vy;
  if (b >= 0) return Infinity;
  const c = px * px + py * py - r * r;
  if (c <= 0) return 0;
  const a = vx * vx + vy * vy, q = b * b - a * c;
  return q < 0 ? Infinity : c / (-b + Math.sqrt(q));
}
// Time for ball i to reach a straight cushion: exact along the normal. sgn +1 for the far wall.
function wallTime(p, v, a, limit, sgn) {
  const g = sgn * (limit - p), vv = sgn * v, aa = sgn * a;      // gap closing at vv + aa t
  if (g <= 0) return vv > 0 ? 0 : Infinity;
  const q = vv * vv + 2 * aa * g;
  if (q < 0) return Infinity;
  const t = 2 * g / (vv + Math.sqrt(q));
  return t > 0 ? t : Infinity;
}

const SHELL = 2.2e-4;     // how far constant velocity can be off within one capped step
const TOUCH = 5e-7;       // closer than this is contact
const SETTLE = 1e-7;      // shortest step
const STILL = 1e-4;       // m/s: slip or speed below this counts as none

// ---- the simulation ----------------------------------------------------------------------------
// opt.record collects frames for playback; opt.tMax stops early. Returns a summary.
export function simulate(s, P = PHYS, opt = {}) {
  const rec = opt.record, tMax = opt.tMax ?? 30, moving = [];
  const out = { first: -1, firstThick: 0, pairs: 0, cushions: 0, contactSteps: 0, iterations: 0, whiteHits: 0, potted: [], whiteCushions: 0, done: false };
  const damp = Math.sqrt(5) * -Math.log(P.eBB) / Math.hypot(Math.log(P.eBB), Math.PI) * Math.sqrt(P.kHertz * M / 2);
  const fx = new Float64Array(N), fy = new Float64Array(N), tx = new Float64Array(N), ty = new Float64Array(N), tz = new Float64Array(N);
  const noteHit = (i, j, vn) => {
    if (vn > SOFT) out.pairs++;
    if (i === 0 || j === 0) {
      const o = i || j; out.whiteHits |= 1 << o;
      if (out.first < 0) { out.first = o; }
    }
    if (rec?.hit) rec.hit(s.t, i, j, vn, s);
  };
  const touching = new Set();
  let inContact = false;
  if (rec?.start) rec.start(s);
  while (s.t < tMax && out.iterations < 200000) {
    out.iterations++;
    moving.length = 0;
    for (let i = 0; i < N; i++) if (s.st[i] === SLIDE || s.st[i] === ROLL) moving.push(i);
    if (!moving.length) { out.done = true; break; }

    if (inContact) {
      // ---- small step with contact forces
      out.contactSteps++;
      const h = P.dtC; let any = false;
      for (const i of moving) { fx[i] = fy[i] = tx[i] = ty[i] = tz[i] = 0; }
      const list = rec?.force ? [] : null;
      let was = 0; for (const i of moving) was |= 1 << i;       // balls woken in this step still meet every mover
      for (const i of moving) for (let j = 0; j < N; j++) {
        if (j === i || s.st[j] === GONE || (was >> j & 1 && j < i)) continue;
        const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], d2 = dx * dx + dy * dy;
        if (d2 >= D * D) { touching.delete(i * 32 + j); continue; }
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, del = D - d;
        const dvx = s.vx[i] - s.vx[j], dvy = s.vy[i] - s.vy[j], vn = dvx * nx + dvy * ny;
        if (!touching.has(i * 32 + j)) { touching.add(i * 32 + j); noteHit(i, j, vn); }
        const rt = Math.sqrt(del), F = Math.max(0, P.kHertz * del * rt + damp * Math.sqrt(rt) * vn);
        if (del > 1e-6 || Math.abs(vn) > SOFT) any = true;
        if (s.st[j] === REST) { s.st[j] = SLIDE; fx[j] = fy[j] = tx[j] = ty[j] = tz[j] = 0; }
        const ut = -dvx * ny + dvy * nx + R * (s.wz[i] + s.wz[j]);
        const uz = R * ((s.wx[i] + s.wx[j]) * ny - (s.wy[i] + s.wy[j]) * nx), u = Math.hypot(ut, uz) + 1e-12;
        const Ft = Math.min(P.muBB * F, M * u / (7 * h)), a = Ft * ut / u, b = Ft * uz / u;
        fx[i] += -F * nx + a * ny; fy[i] += -F * ny - a * nx; fx[j] += F * nx - a * ny; fy[j] += F * ny + a * nx;
        for (const q of [i, j]) { tz[q] -= R * a; tx[q] -= R * b * ny; ty[q] += R * b * nx; }
        if (list) list.push(i, j, F);
      }
      if (rec?.force) rec.force(s, list);
      if (!any) { inContact = false; touching.clear(); continue; }
      const I = 0.4 * M * R * R;
      for (let i = 0; i < N; i++) {
        if (s.st[i] !== SLIDE && s.st[i] !== ROLL) continue;
        if (fx[i] || fy[i]) {
          s.vx[i] += h * fx[i] / M; s.vy[i] += h * fy[i] / M; s.st[i] = SLIDE;
          s.wx[i] += h * tx[i] / I; s.wy[i] += h * ty[i] / I; s.wz[i] += h * tz[i] / I;
        }
        fx[i] = fy[i] = tx[i] = ty[i] = tz[i] = 0;
        glideShort(s, i, h, P);
        edges(s, i, P, out, rec);
      }
      s.t += h;
      if (rec?.frame) rec.frame(s, true);
      continue;
    }

    // ---- next event
    let h = 0.04, sliding = false;
    for (const i of moving) if (s.st[i] === SLIDE) sliding = true;
    if (sliding) h = 0.01;
    for (const i of moving) h = Math.min(h, phaseEnd(s, i, P));
    for (const i of moving) {
      for (let j = 0; j < N; j++) {
        if (j === i || s.st[j] === GONE || (s.st[j] !== REST && j < i)) continue;
        const px = s.x[i] - s.x[j], py = s.y[i] - s.y[j], vx = s.vx[i] - s.vx[j], vy = s.vy[i] - s.vy[j];
        let t = Math.max(1e-6, hit(px, py, vx, vy, D + SHELL));   // the shell is not a contact: overshoot it rather than creep up to it
        const d2 = px * px + py * py;
        if (d2 < (D + SHELL) * (D + SHELL)) {
          const w = (px * vx + py * vy) / Math.sqrt(d2);         // parting speed
          if (w > -SOFT) t = Math.max(2e-3, w / (2 * P.muS * G)); // friction may bring a parting pair back
          else t = Math.min(1e-3, Math.max(SETTLE, hit(px, py, vx, vy, D)));
        }
        if (t < h) h = t;
      }
      // cushions
      const sl = s.st[i] === SLIDE, a = sl ? P.muS * G : P.aRoll;
      let ux, uy; if (sl) [ux, uy] = slip(s, i); else { ux = s.vx[i]; uy = s.vy[i]; }
      const um = Math.hypot(ux, uy) || 1, ax = -a * ux / um, ay = -a * uy / um;
      for (const [p, v, acc, lim, sg, other] of [[s.x[i], s.vx[i], ax, R, -1, 1], [s.x[i], s.vx[i], ax, L - R, 1, 1], [s.y[i], s.vy[i], ay, R, -1, 0], [s.y[i], s.vy[i], ay, W - R, 1, 0]]) {
        if ((lim - p) * sg < -1e-4) continue;             // already past the nose, in a pocket mouth
        const t = wallTime(p, v, acc, lim, sg);
        if (t < h) {
          const q = other ? s.y[i] + s.vy[i] * t + 0.5 * ay * t * t : s.x[i] + s.vx[i] * t + 0.5 * ax * t * t;
          if (onNose(q, other)) h = t; else h = Math.min(h, Math.max(t, 2e-3));
        }
      }
      const k = pocketOf(s.x[i], s.y[i]);
      for (const J of [JAWS[2 * k], JAWS[2 * k + 1]]) {
        const px = s.x[i] - J[0], py = s.y[i] - J[1];
        let t = Math.max(1e-6, hit(px, py, s.vx[i], s.vy[i], J[2] + R + SHELL));
        if (t === 1e-6) t = Math.min(1e-3, Math.max(SETTLE, hit(px, py, s.vx[i], s.vy[i], J[2] + R)));
        if (t < h) h = t;
      }
      const Q = DROPS[k], t = hit(s.x[i] - Q[0], s.y[i] - Q[1], s.vx[i], s.vy[i], Q[2]);
      if (t < h) h = Math.max(t, 1e-5);
    }
    h = Math.max(h, SETTLE);
    if (rec?.span) rec.span(s, h, P);
    for (const i of moving) glide(s, i, h, P);
    s.t += h;
    for (const i of moving) { settle(s, i); edges(s, i, P, out, rec); }

    // ---- contacts at the new time
    for (const i of moving) for (let j = 0; j < N; j++) {
      if (inContact || j === i || s.st[j] === GONE || s.st[i] === GONE || (moving.includes(j) && j < i)) continue;
      const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], d2 = dx * dx + dy * dy;
      if (d2 > (D + TOUCH) * (D + TOUCH)) continue;
      const vn = ((s.vx[i] - s.vx[j]) * dx + (s.vy[i] - s.vy[j]) * dy) / Math.sqrt(d2);
      if (vn <= 2e-5) continue;
      const g0 = D + 1e-8 - Math.sqrt(d2);
      if (g0 > 0) {                         // undo the overlap that rounding and capped steps leave
        const q = 0.5 * g0 / Math.sqrt(d2); s.x[i] -= q * dx; s.y[i] -= q * dy; s.x[j] += q * dx; s.y[j] += q * dy;
      }
      const near = vn > SOFT ? D + Math.max(5e-6, 3.5e-4 * vn) : 0;     // reach of the contact time
      let crowd = false;
      for (let k = 0; k < N && !crowd; k++) {
        if (k === i || k === j || s.st[k] === GONE) continue;
        crowd = Math.hypot(s.x[k] - s.x[i], s.y[k] - s.y[i]) < near || Math.hypot(s.x[k] - s.x[j], s.y[k] - s.y[j]) < near;
      }
      if (crowd) {
        // close the last fraction of a micrometre so that the contact step sees an overlap
        inContact = true; const ex = s.x[j] - s.x[i], ey = s.y[j] - s.y[i], d = Math.hypot(ex, ey), q = (d - D + 1e-9) / d;
        if (q > 0) { s.x[i] += q * ex; s.y[i] += q * ey; }
      } else { noteHit(i, j, vn); pair(s, i, j, P); }
    }
    if (rec?.frame) rec.frame(s, false);
  }
  out.t = s.t; out.done ||= s.t >= tMax;
  return out;
}
const onNose = (q, alongY) => alongY ? q >= NOSE_C && q <= W - NOSE_C
  : (q >= NOSE_C && q <= L / 2 - NOSE_M) || (q >= L / 2 + NOSE_M && q <= L - NOSE_C);

// In a contact step a phase can end inside the step; friction then stops at zero slip.
function glideShort(s, i, h, P) {
  const e = phaseEnd(s, i, P);
  if (e < h) { glide(s, i, e, P); settle(s, i); if (s.st[i] !== REST) glide(s, i, h - e, P); } else glide(s, i, h, P);
}
// Cushions, jaws and pockets at the current position.
function edges(s, i, P, out, rec) {
  if (s.st[i] === GONE) return;
  const x = s.x[i], y = s.y[i], b = R + TOUCH;
  if (x > 0.2 && x < L - 0.2 && y > 0.2 && y < W - 0.2) return;
  const bounce = (nx, ny) => {
    if (s.vx[i] * nx + s.vy[i] * ny <= 0) return;
    const v = cushion(s, i, nx, ny, P); out.cushions++; if (i === 0) out.whiteCushions++;
    if (rec?.wall) rec.wall(s.t, i, v, s);
  };
  if (onNose(y, 1)) { if (x <= b) bounce(-1, 0); if (x >= L - b) bounce(1, 0); }
  if (onNose(x, 0)) { if (y <= b) bounce(0, -1); if (y >= W - b) bounce(0, 1); }
  const k = pocketOf(x, y);
  for (const J of [JAWS[2 * k], JAWS[2 * k + 1]]) {
    const dx = J[0] - s.x[i], dy = J[1] - s.y[i], d = Math.hypot(dx, dy);
    if (d <= J[2] + R + TOUCH) bounce(dx / d, dy / d);
  }
  const Q = DROPS[k];
  if (Math.hypot(s.x[i] - Q[0], s.y[i] - Q[1]) < Q[2] || x < -0.02 || y < -0.02 || x > L + 0.02 || y > W + 0.02) {
    s.st[i] = GONE; s.vx[i] = s.vy[i] = s.wx[i] = s.wy[i] = s.wz[i] = 0; out.potted.push(i);
    if (rec?.drop) rec.drop(s.t, i, k);
  }
}
