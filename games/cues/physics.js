// Table physics for every game in Cues, in double precision and SI units.
//
// x runs along the table (0 to L) and y across it (0 to W), z up from the cloth. Between contacts a ball
// moves on an exact parabola (sliding or flying) or a straight decelerating line (rolling), so the clock
// jumps from event to event. Balls that meet while others are close by, as in a rack, are followed through
// the contact in small steps with an elastic (Hertz) force, because those contacts overlap in time.
//
// Grown from ../../fun-and-games/snooker-break/engine.js, which is checked against a published study of
// snooker breaks. New here: tables of any size, straight pocket facings, throw that depends on speed, and a
// cue that can be raised, which brings squirt, swerve, massé and jump shots.

export const G = 9.81;
export const REST = 0, SLIDE = 1, ROLL = 2, GONE = 3, AIR = 4;

// ---- tables ----------------------------------------------------------------------------------------
// Measured values are marked with their source:
//   M  Mathavan, Jackson and Parkin 2009, 2010, 2014 (snooker)      A  Alciatore, billiards.colostate.edu (pool)
const SPECS = {
  snooker: {
    L: 3.569, W: 1.778, R: 0.02625, M: 0.142, pocketStyle: "round", mouthC: 0.086, mouthM: 0.096, rhoC: 0.09, rhoM: 0.06,
    nose: 1.4,            // height of the cushion's nose in ball radii (M)
    P: { muS: 0.212,      // ball sliding on cloth (M)
      aRoll: 0.125,       // rolling deceleration, m/s² (M)
      aSpin: 22,          // sidespin decay, rad/s²
      eBB: 0.89,          // ball on ball restitution (M)
      eC: 0.98, eCv: 0.08, eMin: 0.74, muC: 0.14 }, // cushion: restitution, its loss per m/s above 2 m/s and floor, friction (M)
    cue: { mass: 0.51, tip: 0.0048, dome: 0.0055, end: 34, vMax: 5.2 },
  },
  pool: {
    L: 2.54, W: 1.27, R: 0.028575, M: 0.170, pocketStyle: "cut", mouthC: 0.121, mouthM: 0.131, cutC: 38, cutM: 76, rho: 0.006, shelfC: 0.040, shelfM: 0.006,
    nose: 1.27,
    P: { muS: 0.20, aRoll: 0.098, aSpin: 10.9, eBB: 0.94, eC: 0.76, eCv: 0, eMin: 0.76, muC: 0.16 },                 // A; cushion fitted to the table lengths of his TP B.6
    cue: { mass: 0.54, tip: 0.0064, dome: 0.0098, end: 30, vMax: 6.6 },
  },
  carom: {
    L: 2.84, W: 1.42, R: 0.03075, M: 0.210, pocketStyle: "none", nose: 1.20,
    P: { muS: 0.19, aRoll: 0.075, aSpin: 10, eBB: 0.94, eC: 0.97, eCv: 0.035, eMin: 0.76, muC: 0.16 },               // heated cloth is fast
    cue: { mass: 0.52, tip: 0.0060, dome: 0.0090, end: 28, vMax: 6.0 },
  },
};
const COMMON = {
  thA: 0.00995, thB: 0.108, thC: 1.088,   // ball on ball friction a + b exp(-c slip): slow contacts throw more (A, TP A.14)
  eSlate: 0.5,                            // bounce of a ball dropped on the cloth
  kHertz: 9.5e8, dtC: 1.25e-5,            // contact stiffness, N/m^1.5, and time step, s
};
const RAIL = { cushion: 0.05, wood: 0.105, over: 0.010 };   // the cushion's width, the rail behind it, and the rail's height over the nose

export function makeTable(id) {
  const q = SPECS[id], { L, W, R } = q, T = { id, ...q, D: 2 * R, P: { ...COMMON, ...q.P }, pockets: q.pocketStyle === "none" ? 0 : 6, arcs: [], segs: [], drops: [], noseC: 0, noseM: -1 };
  T.noseZ = q.nose * R; T.railZ = T.noseZ + RAIL.over; T.rail = RAIL;
  // corner pockets 0 2 3 5, middle pockets 1 4; each has two jaws, one on each side of its mouth
  for (let k = 0; k < T.pockets; k++) {
    const px = k % 3, sy = k > 2 ? -1 : 1, y0 = k > 2 ? W : 0;
    if (q.pocketStyle === "round") {       // snooker: the noses curl away in arcs
      const c = (q.mouthC + 2 * q.rhoC) / Math.SQRT2 - q.rhoC, h = q.mouthM / 2 + q.rhoM; T.noseC = c; T.noseM = h;
      if (px === 1) { T.arcs.push([[L / 2 - h, y0 - sy * q.rhoM, q.rhoM], [L / 2 + h, y0 - sy * q.rhoM, q.rhoM]]); T.drops.push([L / 2, y0 - sy * 0.052, 0.055]); }
      else { const sx = px ? -1 : 1, x0 = px ? L : 0; T.arcs.push([[x0 + sx * c, y0 - sy * q.rhoC, q.rhoC], [x0 - sx * q.rhoC, y0 + sy * c, q.rhoC]]); T.drops.push([x0 - sx * 0.030, y0 - sy * 0.030, 0.055]); }
      T.segs.push([]);
    } else {                               // pool: a rounded point, then a straight facing into the pocket
      const arcs = [], segs = [];
      // V: the point; (ax, ay) along the nose, away from the pocket; (bx, by) into the rubber; cut: how far the facing turns
      const jaw = (vx, vy, ax, ay, bx, by, cut, len) => {
        const a = cut * Math.PI / 180, fx = -ax * Math.cos(a) + bx * Math.sin(a), fy = -ay * Math.cos(a) + by * Math.sin(a), half = (Math.PI - a) / 2;
        let ux = ax + fx, uy = ay + fy; const l = Math.hypot(ux, uy); ux /= l; uy /= l;
        const cx = vx + ux * q.rho / Math.sin(half), cy = vy + uy * q.rho / Math.sin(half), t = q.rho / Math.tan(half), tx = vx + fx * t, ty = vy + fy * t, nl = Math.hypot(tx - cx, ty - cy);
        arcs.push([cx, cy, q.rho]); segs.push([tx, ty, fx, fy, len, (tx - cx) / nl, (ty - cy) / nl]); return t;
      };
      if (px === 1) {
        const h = q.mouthM / 2, t = jaw(L / 2 - h, y0, -1, 0, 0, -sy, q.cutM, 0.05); jaw(L / 2 + h, y0, 1, 0, 0, -sy, q.cutM, 0.05);
        T.noseM = h + t; T.drops.push([L / 2, y0 - sy * (q.shelfM + 0.062), 0.062]);
      } else {
        const sx = px ? -1 : 1, x0 = px ? L : 0, c = q.mouthC / Math.SQRT2, t = jaw(x0 + sx * c, y0, sx, 0, 0, -sy, q.cutC, 0.07); jaw(x0, y0 + sy * c, 0, sy, -sx, 0, q.cutC, 0.07);
        const m = c / 2 - (q.shelfC + 0.064) / Math.SQRT2; T.noseC = c + t; T.drops.push([x0 + sx * m, y0 + sy * m, 0.064]);
      }
      T.arcs.push(arcs); T.segs.push(segs);
    }
  }
  return T;
}

// ---- balls -------------------------------------------------------------------------------------------
const FIELDS = ["x", "y", "z", "vx", "vy", "vz", "wx", "wy", "wz"];
export function newBalls(n, R) {
  const s = { n, t: 0, st: new Uint8Array(n).fill(GONE) };
  for (const f of FIELDS) s[f] = new Float64Array(n);
  s.z.fill(R); return s;
}
export function copyBalls(a) { const s = { n: a.n, t: a.t, st: a.st.slice() }; for (const f of FIELDS) s[f] = a[f].slice(); return s; }
export const packBalls = (s) => Array.from(s.st, (st, i) => (st === GONE ? 0 : [s.x[i], s.y[i]]));
export function unpackBalls(list, R) { const s = newBalls(list.length, R); list.forEach((p, i) => { if (p) { s.x[i] = p[0]; s.y[i] = p[1]; s.st[i] = REST; } }); return s; }

// ---- the cue -----------------------------------------------------------------------------------------
export const MISCUE = 0.5;                 // a tip further than this from the middle, in ball radii, slips off
// Ball speed for a cue speed, from momentum and the energy a leather tip gives back (A, TP A.30).
export function ballSpeed(T, V, off2) {
  const r = T.M / T.cue.mass, k = 1 + 2.5 * off2, e = 0.87;
  return V * (1 + Math.sqrt(Math.max(0, e - (1 - e) * r * k))) / (1 + r * k);
}
// Side spin pushes the end of the cue aside, and the ball leaves the other way (A, TP A.31).
export const squirt = (T, side) => Math.atan(2.5 * side * Math.sqrt(1 - side * side) / (1 + T.cue.end + 2.5 * (1 - side * side)));

// ---- engine ------------------------------------------------------------------------------------------
const SIDES = [[1, -1], [1, 1], [0, -1], [0, 1]];
const SOFT = 4e-3;        // m/s: slower contacts do not bounce, or balls rolling together would never settle
const SHELL = 2.2e-4;     // how far constant velocity can be off within one capped step
const TOUCH = 5e-7;       // closer than this is contact
const SETTLE = 1e-7;      // shortest step
const STILL = 1e-4;       // m/s: slip or speed below this counts as none
const HOP = 0.12;         // m/s: a slower bounce off the slate does not leave it

export function createEngine(T) {
  const { L, W, R, D, M, P, arcs, segs, drops, noseC, noseM, pockets } = T, SIN = T.nose - 1, COS = Math.sqrt(1 - SIN * SIN);
  const pocketOf = (x, y) => (x < L / 4 ? 0 : x > 0.75 * L ? 2 : 1) + (y > W / 2 ? 3 : 0);
  const onNose = (q, alongY) => !pockets || (alongY ? q >= noseC && q <= W - noseC : (q >= noseC && q <= L / 2 - noseM) || (q >= L / 2 + noseM && q <= L - noseC));
  const slick = (u) => P.thA + P.thB * Math.exp(-P.thC * u);

  // Cushion: the impulse equations of Mathavan, Jackson and Parkin (2010), eq. 14. The nose touches the ball
  // above its middle, so it also presses the ball into the table. (nx, ny) points from the ball to the cushion.
  const cushion = (s, i, nx, ny, steps = 40) => {
    const tx = ny, ty = -nx;
    let vx = s.vx[i] * tx + s.vy[i] * ty, vy = s.vx[i] * nx + s.vy[i] * ny, wx = s.wx[i] * tx + s.wy[i] * ty, wy = s.wx[i] * nx + s.wy[i] * ny, wz = s.wz[i];
    const vin = vy; if (vy <= 0) return 0;
    const e = Math.max(P.eMin, P.eC - P.eCv * Math.max(0, vy - 2)), k = 5 / (2 * R), d = [0, 0, 0, 0, 0];
    const f = (vx, vy, wx, wy, wz) => {
      const ix = vx + wy * R * SIN - wz * R * COS, iy = -vy * SIN + wx * R, im = Math.hypot(ix, iy) + 1e-9, cx = vx - wy * R, cy = vy + wx * R, cm = Math.hypot(cx, cy) + 1e-9;
      const mi = P.muC * Math.min(1, im / 0.01), mc = P.muS * Math.min(1, cm / 0.01);      // friction fades out with the last mm/s of slip
      const a = mi * ix / im, b = mi * iy / im, pc = Math.max(0, SIN + b * COS), c = mc * cx / cm * pc, g = mc * cy / cm * pc;
      d[0] = -(a + c); d[1] = -(COS - b * SIN + g); d[2] = -k * (b + g); d[3] = -k * (a * SIN - c); d[4] = k * a * COS;
    };
    const dP = 2.5 * vy / steps; let work = 0, back = 0, target = Infinity;
    for (let n = 0; n < 4 * steps; n++) {
      let h = dP; f(vx, vy, wx, wy, wz);
      if (target === Infinity && vy + h * d[1] <= 0) h = Math.max(1e-7, -vy / d[1]);
      f(vx + .5 * h * d[0], vy + .5 * h * d[1], wx + .5 * h * d[2], wy + .5 * h * d[3], wz + .5 * h * d[4]);
      const vm = vy + .5 * h * d[1];
      if (target !== Infinity) { const dW = -vm * COS * h; if (back + dW >= target) h *= (target - back) / dW; back += dW; }  // give back e² of the work
      else work += vm * COS * h;
      vx += h * d[0]; vy += h * d[1]; wx += h * d[2]; wy += h * d[3]; wz += h * d[4];
      if (target === Infinity && vy <= 1e-6) target = e * e * work;
      if (back >= target) break;
    }
    s.vx[i] = vx * tx + vy * nx; s.vy[i] = vx * ty + vy * ny; s.wx[i] = wx * tx + wy * nx; s.wy[i] = wx * ty + wy * ny; s.wz[i] = wz;
    if (s.st[i] !== AIR) s.st[i] = SLIDE;
    return vin;
  };

  // A ball coming down on the slate at speed vin: it bounces, and the cloth grips it while it does.
  const land = (s, i, vin) => {
    const ux = s.vx[i] - R * s.wy[i], uy = s.vy[i] + R * s.wx[i], u = Math.hypot(ux, uy), up = P.eSlate * vin;
    if (u > 1e-9) { const J = Math.min(P.muS * (1 + P.eSlate) * vin, u / 3.5), a = J * ux / u, b = J * uy / u, k = 2.5 / R; s.vx[i] -= a; s.vy[i] -= b; s.wx[i] -= k * b; s.wy[i] += k * a; }
    s.z[i] = R; if (up < HOP) { s.vz[i] = 0; s.st[i] = SLIDE; } else { s.vz[i] = up; s.st[i] = AIR; }
  };

  // Two balls and nothing else near them: normal impulse from restitution, friction impulse up to the amount
  // that stops the surfaces slipping. The cloth holds up a ball that is pressed down.
  const pair = (s, i, j) => {
    let nx = s.x[j] - s.x[i], ny = s.y[j] - s.y[i], nz = s.z[j] - s.z[i]; const d = Math.hypot(nx, ny, nz); nx /= d; ny /= d; nz /= d;
    const ax = s.vx[i] - s.vx[j], ay = s.vy[i] - s.vy[j], az = s.vz[i] - s.vz[j], vn = ax * nx + ay * ny + az * nz;
    if (vn <= 0) return 0;
    const Jn = 0.5 * (1 + (vn > SOFT ? P.eBB : 0)) * vn, ox = s.wx[i] + s.wx[j], oy = s.wy[i] + s.wy[j], oz = s.wz[i] + s.wz[j];
    const ux = ax - vn * nx + R * (oy * nz - oz * ny), uy = ay - vn * ny + R * (oz * nx - ox * nz), uz = az - vn * nz + R * (ox * ny - oy * nx), u = Math.hypot(ux, uy, uz);
    let fx = Jn * nx, fy = Jn * ny, fz = Jn * nz;
    if (u > 1e-9) {
      const Jt = Math.min(slick(u) * Jn, u / 7) / u, tx = Jt * ux, ty = Jt * uy, tz = Jt * uz, k = 2.5 / R;
      fx += tx; fy += ty; if (nz) fz += tz;
      for (const q of [i, j]) { s.wx[q] -= k * (ny * tz - nz * ty); s.wy[q] -= k * (nz * tx - nx * tz); s.wz[q] -= k * (nx * ty - ny * tx); }
    }
    s.vx[i] -= fx; s.vy[i] -= fy; s.vx[j] += fx; s.vy[j] += fy;
    if (s.st[i] !== AIR) s.st[i] = SLIDE; if (s.st[j] !== AIR) s.st[j] = SLIDE;
    if (fz) { s.vz[i] -= fz; s.vz[j] += fz; for (const q of [i, j]) if (s.z[q] <= R + 1e-6) { if (s.vz[q] < 0) land(s, q, -s.vz[q]); else if (s.vz[q] > HOP) s.st[q] = AIR; else s.vz[q] = 0; } }
    return vn;
  };

  // ---- motion on the cloth
  const slip = (s, i) => Math.hypot(s.vx[i] - R * s.wy[i], s.vy[i] + R * s.wx[i]);
  const speed = (s, i) => Math.hypot(s.vx[i], s.vy[i]);
  const glide = (s, i, h) => {              // h never crosses the end of the phase
    const st = s.st[i];
    if (st === AIR) { s.x[i] += s.vx[i] * h; s.y[i] += s.vy[i] * h; s.z[i] += s.vz[i] * h - 0.5 * G * h * h; s.vz[i] -= G * h; return; }
    if (s.wz[i]) { const z = Math.abs(s.wz[i]) - P.aSpin * h; s.wz[i] = z > 0 ? Math.sign(s.wz[i]) * z : 0; }
    if (st === SLIDE) {
      const ux = s.vx[i] - R * s.wy[i], uy = s.vy[i] + R * s.wx[i], u = Math.hypot(ux, uy), a = P.muS * G, cx = u > 0 ? ux / u : 0, cy = u > 0 ? uy / u : 0, k = 2.5 * a / R * h;
      s.x[i] += h * (s.vx[i] - 0.5 * a * cx * h); s.y[i] += h * (s.vy[i] - 0.5 * a * cy * h); s.vx[i] -= a * cx * h; s.vy[i] -= a * cy * h; s.wx[i] -= k * cy; s.wy[i] += k * cx;
    } else if (st === ROLL) {
      const v = speed(s, i), f = v > 0 ? P.aRoll * h / v : 1;
      s.x[i] += h * s.vx[i] * (1 - 0.5 * f); s.y[i] += h * s.vy[i] * (1 - 0.5 * f); s.vx[i] *= 1 - f; s.vy[i] *= 1 - f; s.wx[i] = -s.vy[i] / R; s.wy[i] = s.vx[i] / R;
    }
  };
  const phaseEnd = (s, i) => {
    const st = s.st[i];
    if (st === SLIDE) return slip(s, i) / (3.5 * P.muS * G);
    if (st === ROLL) return speed(s, i) / P.aRoll;
    if (st === AIR) return (s.vz[i] + Math.sqrt(Math.max(0, s.vz[i] * s.vz[i] + 2 * G * (s.z[i] - R)))) / G;
    return Infinity;
  };
  const settle = (s, i) => {
    if (s.st[i] === AIR && s.z[i] <= R + 1e-7 && s.vz[i] <= 0) land(s, i, -s.vz[i]);
    if (s.st[i] === SLIDE && slip(s, i) < STILL) { s.wx[i] = -s.vy[i] / R; s.wy[i] = s.vx[i] / R; s.st[i] = ROLL; }
    if (s.st[i] === ROLL && speed(s, i) < STILL) { s.vx[i] = s.vy[i] = s.wx[i] = s.wy[i] = s.wz[i] = 0; s.st[i] = REST; }
  };
  // First time |p + v t| = r for a point approaching the origin, or Infinity.
  const hit = (px, py, vx, vy, r, pz = 0, vz = 0) => {
    const b = px * vx + py * vy + pz * vz; if (b >= 0) return Infinity;
    const c = px * px + py * py + pz * pz - r * r; if (c <= 0) return 0;
    const a = vx * vx + vy * vy + vz * vz, q = b * b - a * c; return q < 0 ? Infinity : c / (-b + Math.sqrt(q));
  };
  const wallTime = (p, v, a, limit, sgn) => {     // exact along the normal
    const g = sgn * (limit - p), vv = sgn * v, aa = sgn * a; if (g <= 0) return vv > 0 ? 0 : Infinity;
    const q = vv * vv + 2 * aa * g; if (q < 0) return Infinity; const t = 2 * g / (vv + Math.sqrt(q)); return t > 0 ? t : Infinity;
  };

  // shot: { aim (radians from +x), V (cue speed, m/s), side, vert (tip offset in ball radii; right and up
  // positive), elev (how far the butt is raised, radians) }
  function strike(s, shot, i = 0) {
    const a = shot.side, b = shot.vert, th = shot.elev ?? 0, v = ballSpeed(T, shot.V, a * a + b * b), dir = shot.aim + squirt(T, a);
    const c = Math.cos(dir), n = Math.sin(dir), ct = Math.cos(th), st = Math.sin(th), k = 2.5 * v / R;
    s.vx[i] = v * ct * c; s.vy[i] = v * ct * n; s.vz[i] = 0; s.z[i] = R;
    s.wx[i] = k * (a * st * c - b * n); s.wy[i] = k * (a * st * n + b * c); s.wz[i] = k * a * ct;
    s.st[i] = SLIDE; if (st > 0) land(s, i, v * st);
    s.t = 0; return s;
  }

  // ---- the simulation
  // opt: record (callbacks), tMax, after (stop this long after the cue ball first touches a ball), cue (its index)
  // Returns the events in order: { t, hit: [i, j], v } { t, wall: i, v } { t, drop: i, k } { t, off: i }
  function simulate(s, opt = {}) {
    const N = s.n, rec = opt.record, tMax = opt.tMax ?? 60, after = opt.after ?? Infinity, cue = opt.cue ?? 0, moving = [], events = [];
    const out = { events, first: -1, tFirst: Infinity, jumped: -1, steps: 0, done: false };
    const damp = Math.sqrt(5) * -Math.log(P.eBB) / Math.hypot(Math.log(P.eBB), Math.PI) * Math.sqrt(P.kHertz * M / 2);
    const fx = new Float64Array(N), fy = new Float64Array(N), fz = new Float64Array(N), tx = new Float64Array(N), ty = new Float64Array(N), tz = new Float64Array(N), touching = new Set();
    let inContact = false, flying = false;
    const noteHit = (i, j, vn) => {
      if (out.first < 0 && (i === cue || j === cue)) { out.first = i === cue ? j : i; out.tFirst = s.t; }
      events.push({ t: s.t, hit: i < j ? [i, j] : [j, i], v: Math.max(0, vn) });   // in a cluster, balls can be parting by a hair when their contact is noted
    };
    const bounce = (i, nx, ny) => {
      if (s.vx[i] * nx + s.vy[i] * ny <= 0) return;
      const v = cushion(s, i, nx, ny); events.push({ t: s.t, wall: i, v, x: s.x[i], y: s.y[i] });
    };
    const gone = (i, e) => { e.at = [s.x[i], s.y[i], s.z[i], s.vx[i], s.vy[i], s.vz[i]]; s.st[i] = GONE; s.vx[i] = s.vy[i] = s.vz[i] = s.wx[i] = s.wy[i] = s.wz[i] = 0; events.push(e); };
    const edges = (i) => {
      if (s.st[i] === GONE) return; const x = s.x[i], y = s.y[i], b = R + TOUCH;
      if (x > 0.2 && x < L - 0.2 && y > 0.2 && y < W - 0.2) return;
      if (s.st[i] === AIR && s.z[i] - R > 0.5 * T.noseZ) {          // over the cushion: nothing stops it until it is off the table
        if (x < 0 || y < 0 || x > L || y > W) gone(i, { t: s.t, off: i }); return;
      }
      if (onNose(y, 1)) { if (x <= b) bounce(i, -1, 0); if (x >= L - b) bounce(i, 1, 0); }
      if (onNose(x, 0)) { if (y <= b) bounce(i, 0, -1); if (y >= W - b) bounce(i, 0, 1); }
      if (!pockets) return;
      const k = pocketOf(x, y);
      for (const J of arcs[k]) { const dx = J[0] - s.x[i], dy = J[1] - s.y[i], d = Math.hypot(dx, dy); if (d <= J[2] + R + TOUCH) bounce(i, dx / d, dy / d); }
      for (const g of segs[k]) { const dx = s.x[i] - g[0], dy = s.y[i] - g[1], a = dx * g[2] + dy * g[3]; if (a >= 0 && a <= g[4] && dx * g[5] + dy * g[6] <= R + TOUCH) bounce(i, -g[5], -g[6]); }
      const Q = drops[k];
      if (Math.hypot(s.x[i] - Q[0], s.y[i] - Q[1]) < Q[2] || x < -0.03 || y < -0.03 || x > L + 0.03 || y > W + 0.03) gone(i, { t: s.t, drop: i, k });
    };
    rec?.frame?.(s, false);
    while (s.t < tMax && out.steps < 300000) {
      out.steps++; moving.length = 0; flying = false;
      for (let i = 0; i < N; i++) { const st = s.st[i]; if (st === SLIDE || st === ROLL || st === AIR) moving.push(i); if (st === AIR) flying = true; }
      if (!moving.length) { out.done = true; break; }
      if (!inContact && s.t >= out.tFirst + after) break;

      if (inContact) {                     // ---- a small step with contact forces
        const h = P.dtC; let any = false, was = 0;
        for (const i of moving) { fx[i] = fy[i] = fz[i] = tx[i] = ty[i] = tz[i] = 0; was |= 1 << i; }   // balls woken in this step still meet every mover
        for (const i of moving) for (let j = 0; j < N; j++) {
          if (j === i || s.st[j] === GONE || (was >> j & 1 && j < i)) continue;
          const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], dz = s.z[j] - s.z[i], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= D * D) { touching.delete(i * 32 + j); continue; }
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, del = D - d, ax = s.vx[i] - s.vx[j], ay = s.vy[i] - s.vy[j], az = s.vz[i] - s.vz[j], vn = ax * nx + ay * ny + az * nz;
          if (!touching.has(i * 32 + j)) { touching.add(i * 32 + j); noteHit(i, j, vn); }
          const rt = Math.sqrt(del), F = Math.max(0, P.kHertz * del * rt + damp * Math.sqrt(rt) * vn);
          if (del > 1e-6 || Math.abs(vn) > SOFT) any = true;
          if (s.st[j] === REST) { s.st[j] = SLIDE; fx[j] = fy[j] = fz[j] = tx[j] = ty[j] = tz[j] = 0; }
          const ox = s.wx[i] + s.wx[j], oy = s.wy[i] + s.wy[j], oz = s.wz[i] + s.wz[j];
          const ux = ax - vn * nx + R * (oy * nz - oz * ny), uy = ay - vn * ny + R * (oz * nx - ox * nz), uz = az - vn * nz + R * (ox * ny - oy * nx), u = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-12;
          const Ft = Math.min(slick(u) * F, M * u / (7 * h)) / u, px = Ft * ux, py = Ft * uy, pz = Ft * uz, qx = F * nx + px, qy = F * ny + py, qz = nz ? F * nz + pz : 0;
          fx[i] -= qx; fy[i] -= qy; fz[i] -= qz; fx[j] += qx; fy[j] += qy; fz[j] += qz;
          const gx = R * (ny * pz - nz * py), gy = R * (nz * px - nx * pz), gz = R * (nx * py - ny * px);
          tx[i] -= gx; ty[i] -= gy; tz[i] -= gz; tx[j] -= gx; ty[j] -= gy; tz[j] -= gz;
        }
        if (!any) { inContact = false; touching.clear(); continue; }
        const I = 0.4 * M * R * R;
        for (let i = 0; i < N; i++) {
          const st = s.st[i]; if (st !== SLIDE && st !== ROLL && st !== AIR) continue;
          if (fx[i] || fy[i]) {
            s.vx[i] += h * fx[i] / M; s.vy[i] += h * fy[i] / M; s.wx[i] += h * tx[i] / I; s.wy[i] += h * ty[i] / I; s.wz[i] += h * tz[i] / I;
            if (st === AIR) s.vz[i] += h * fz[i] / M; else { s.st[i] = SLIDE; if (fz[i] > M * G) { s.vz[i] += h * fz[i] / M; if (s.vz[i] > HOP) s.st[i] = AIR; } }
          }
          fx[i] = fy[i] = fz[i] = tx[i] = ty[i] = tz[i] = 0;
          const e = phaseEnd(s, i); if (e < h) { glide(s, i, e); settle(s, i); if (s.st[i] !== REST) glide(s, i, h - e); if (s.z[i] < R) s.z[i] = R; } else glide(s, i, h);
          if (s.st[i] !== AIR) s.vz[i] = Math.max(0, s.vz[i]);
          edges(i);
        }
        s.t += h; rec?.frame?.(s, true); continue;
      }

      // ---- next event
      let h = 0.04;
      for (const i of moving) { if (s.st[i] === SLIDE) h = Math.min(h, 0.01); else if (s.st[i] === AIR) h = Math.min(h, 1e-3); h = Math.min(h, phaseEnd(s, i)); }
      for (const i of moving) {
        const air = s.st[i] === AIR;
        for (let j = 0; j < N; j++) {
          if (j === i || s.st[j] === GONE || (s.st[j] !== REST && j < i)) continue;
          const px = s.x[i] - s.x[j], py = s.y[i] - s.y[j], pz = s.z[i] - s.z[j], vx = s.vx[i] - s.vx[j], vy = s.vy[i] - s.vy[j], vz = flying ? s.vz[i] - s.vz[j] : 0;
          let t = Math.max(1e-6, hit(px, py, vx, vy, D + SHELL, pz, vz));   // the shell is not a contact: overshoot it rather than creep up to it
          const d2 = px * px + py * py + pz * pz;
          if (d2 < (D + SHELL) * (D + SHELL)) {
            const w = (px * vx + py * vy + pz * vz) / Math.sqrt(d2);         // parting speed
            if (w > -SOFT) t = Math.max(2e-3, w / (2 * P.muS * G));           // friction may bring a parting pair back
            else t = Math.min(1e-3, Math.max(SETTLE, hit(px, py, vx, vy, D, pz, vz)));
          }
          if (t < h) h = t;
        }
        const x = s.x[i], y = s.y[i], vx = s.vx[i], vy = s.vy[i], reach = 0.25 + (Math.abs(vx) + Math.abs(vy)) * h;
        if (x > reach && x < L - reach && y > reach && y < W - reach) continue;
        const sl = s.st[i] === SLIDE, a = air ? 0 : sl ? P.muS * G : P.aRoll, ux = sl ? vx - R * s.wy[i] : vx, uy = sl ? vy + R * s.wx[i] : vy, um = Math.hypot(ux, uy) || 1, ax = -a * ux / um, ay = -a * uy / um;
        for (const [isX, sg] of SIDES) {
          const p = isX ? x : y, v = isX ? vx : vy, acc = isX ? ax : ay, lim = sg < 0 ? R : (isX ? L : W) - R;
          if ((lim - p) * sg < -1e-4) continue;             // already past the nose, in a pocket mouth
          const t = wallTime(p, v, acc, lim, sg); if (t >= h) continue;
          const q = isX ? y + vy * t + 0.5 * ay * t * t : x + vx * t + 0.5 * ax * t * t;
          h = onNose(q, isX) ? t : Math.min(h, Math.max(t, 2e-3));
        }
        if (!pockets) continue;
        const k = pocketOf(x, y);
        for (const J of arcs[k]) {
          const px = x - J[0], py = y - J[1]; let t = Math.max(1e-6, hit(px, py, vx, vy, J[2] + R + SHELL));
          if (t === 1e-6) t = Math.min(1e-3, Math.max(SETTLE, hit(px, py, vx, vy, J[2] + R)));
          if (t < h) h = t;
        }
        for (const g of segs[k]) {
          const dx = x - g[0], dy = y - g[1], far = dx * g[5] + dy * g[6], vn = vx * g[5] + vy * g[6]; if (vn >= 0 || far < 0) continue;
          let t = Math.max(1e-6, (far - R - SHELL) / -vn); if (t === 1e-6) t = Math.min(1e-3, Math.max(SETTLE, (far - R) / -vn));
          const al = dx * g[2] + dy * g[3] + (vx * g[2] + vy * g[3]) * t; if (al >= -0.002 && al <= g[4] && t < h) h = t;
        }
        const Q = drops[k], t = hit(x - Q[0], y - Q[1], vx, vy, Q[2]); if (t < h) h = Math.max(t, 1e-5);
      }
      h = Math.max(h, SETTLE);
      for (const i of moving) glide(s, i, h);
      s.t += h;
      for (const i of moving) { settle(s, i); edges(i); }
      if (flying && out.first < 0 && out.jumped < 0 && s.st[cue] === AIR) for (let j = 0; j < N; j++) if (j !== cue && s.st[j] !== GONE && Math.hypot(s.x[j] - s.x[cue], s.y[j] - s.y[cue]) < 1.6 * R) out.jumped = j;

      // ---- contacts at the new time
      for (const i of moving) for (let j = 0; j < N; j++) {
        if (inContact || j === i || s.st[j] === GONE || s.st[i] === GONE || (j < i && moving.includes(j))) continue;
        const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i], dz = s.z[j] - s.z[i], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > (D + TOUCH) * (D + TOUCH)) continue;
        const d = Math.sqrt(d2), vn = ((s.vx[i] - s.vx[j]) * dx + (s.vy[i] - s.vy[j]) * dy + (s.vz[i] - s.vz[j]) * dz) / d; if (vn <= 2e-5) continue;
        const g0 = D + 1e-8 - d;
        if (g0 > 0) { const q = 0.5 * g0 / d; s.x[i] -= q * dx; s.y[i] -= q * dy; s.x[j] += q * dx; s.y[j] += q * dy; }   // undo the overlap that rounding leaves
        const near = vn > SOFT ? D + Math.max(5e-6, 3.5e-4 * vn) : 0;         // reach of the contact time
        let crowd = false;
        for (let k = 0; k < N && !crowd; k++) {
          if (k === i || k === j || s.st[k] === GONE) continue;
          crowd = Math.hypot(s.x[k] - s.x[i], s.y[k] - s.y[i], s.z[k] - s.z[i]) < near || Math.hypot(s.x[k] - s.x[j], s.y[k] - s.y[j], s.z[k] - s.z[j]) < near;
        }
        if (crowd) {                       // close the last fraction of a micrometre so that the contact step sees an overlap
          inContact = true; const ex = s.x[j] - s.x[i], ey = s.y[j] - s.y[i], ez = s.z[j] - s.z[i], e = Math.hypot(ex, ey, ez), q = (e - D + 1e-9) / e;
          if (q > 0) { s.x[i] += q * ex; s.y[i] += q * ey; }
        } else { noteHit(i, j, vn); pair(s, i, j); }
      }
      rec?.frame?.(s, false);
    }
    out.t = s.t;
    return out;
  }

  // The lowest the butt can go: the cue has to clear the cushion and any ball behind the cue ball.
  function minElev(s, aim, vert, i = 0) {
    const c = Math.cos(aim), n = Math.sin(aim), x = s.x[i], y = s.y[i], z = R * (1 + vert), cr = 0.007; let th = 0.02;
    const dx = c > 1e-6 ? x / c : c < -1e-6 ? (L - x) / -c : Infinity, dy = n > 1e-6 ? y / n : n < -1e-6 ? (W - y) / -n : Infinity, d = Math.min(dx, dy);
    if (d < 1.35) { th = Math.max(th, Math.atan2(T.noseZ + cr - z, d)); th = Math.max(th, Math.atan2(T.railZ + cr - z, d + T.rail.cushion + 0.02)); }
    for (let j = 0; j < s.n; j++) {
      if (j === i || s.st[j] === GONE) continue;
      const bx = x - s.x[j], by = y - s.y[j], a = bx * c + by * n, o = Math.abs(bx * n - by * c);
      if (a > 0 && a < 1.35 && o < R + cr) { const top = R + Math.sqrt(Math.max(0, (R + cr) ** 2 - o * o)); th = Math.max(th, Math.atan2(top + cr - z, Math.max(0.01, a - 0.3 * R))); }
    }
    return Math.min(th, 1.2);
  }
  return { T, strike, simulate, minElev, pocketOf, pair, cushion, slick };
}

// A seeded random number generator, so that racks, computer players and tests can be repeated.
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next.gauss = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
  return next;
}
