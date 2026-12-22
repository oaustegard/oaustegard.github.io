// What the opponent is left with: for every red and every pocket, can the ball be potted straight,
// and how often would a player with a given aiming error pot it? Best chance wins.
// The same arithmetic runs in engine.wgsl.
import { N, L, W, R, D, JAWS, GONE } from "./engine.js";

export const JAW_GIVE = 0.004;          // a ball may brush this far into a jaw and still drop
export const THROW_SD = 0.0035;         // object-ball direction error that aim does not explain, rad
const erf = (x) => { const t = 1 / (1 + 0.47047 * x); return 1 - t * (0.3480242 + t * (-0.0958798 + t * 0.7478556)) * Math.exp(-x * x); };

// Distance from point q to the segment a-b, or a large number beyond the ends.
function clear(s, ax, ay, bx, by, skipA, skipB) {
  const ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy;
  for (let k = 0; k < N; k++) {
    if (k === skipA || k === skipB || s.st[k] === GONE) continue;
    const qx = s.x[k] - ax, qy = s.y[k] - ay, t = Math.max(0, Math.min(1, (qx * ux + qy * uy) / l2));
    const ex = qx - t * ux, ey = qy - t * uy;
    if (ex * ex + ey * ey < D * D) return false;
  }
  return true;
}
// The range of directions from (x, y) that pass between a pocket's two jaws: [middle, half width].
export function pocketWindow(x, y, k) {
  const A = JAWS[2 * k], B = JAWS[2 * k + 1];
  const mx = (A[0] + B[0]) / 2 - x, my = (A[1] + B[1]) / 2 - y, base = Math.atan2(my, mx);
  const side = (J) => {
    const qx = J[0] - x, qy = J[1] - y, d = Math.hypot(qx, qy), r = J[2] + R - JAW_GIVE;
    if (d <= r) return null;
    let a = Math.atan2(qy, qx) - base; a -= 2 * Math.PI * Math.round(a / (2 * Math.PI));
    return a > 0 ? [1, a - Math.asin(r / d)] : [-1, a + Math.asin(r / d)];
  };
  const a = side(A), b = side(B);
  if (!a || !b || a[0] === b[0]) return [base, -1];
  const hi = a[0] > 0 ? a[1] : b[1], lo = a[0] > 0 ? b[1] : a[1];
  return [base + (hi + lo) / 2, (hi - lo) / 2];
}
// Bridging over a cushion spoils the cue action: aiming error grows as the white nears the rail behind it.
export const railFactor = (d) => 1 + 0.8 * Math.max(0, 1 - d / 0.12);

export function potOptions(s, aimSd) {
  const out = []; if (s.st[0] === GONE) return out;
  const cx = s.x[0], cy = s.y[0];
  for (let i = 1; i <= 15; i++) {
    if (s.st[i] === GONE) continue;
    const x = s.x[i], y = s.y[i];
    for (let k = 0; k < 6; k++) {
      const [th, w] = pocketWindow(x, y, k); if (w <= 0) continue;
      const ux = Math.cos(th), uy = Math.sin(th), gx = x - D * ux, gy = y - D * uy;       // ghost ball
      const dx = gx - cx, dy = gy - cy, d = Math.hypot(dx, dy), c = (dx * ux + dy * uy) / d;
      if (c < 0.2) continue;                                                               // thinner than 78 degrees
      if (gx < R || gx > L - R || gy < R || gy > W - R) continue;
      const J = JAWS[2 * k], J2 = JAWS[2 * k + 1], px = (J[0] + J2[0]) / 2, py = (J[1] + J2[1]) / 2;
      const run = Math.hypot(px - x, py - y);
      if (!clear(s, cx, cy, gx, gy, 0, i) || !clear(s, x, y, x + run * ux, y + run * uy, 0, i)) continue;
      // room for the cue: distance from the white back to the cushion along the shot line
      const bx = dx > 0 ? (cx - R) / Math.max(1e-6, dx / d) : (L - R - cx) / Math.max(1e-6, -dx / d);
      const by = dy > 0 ? (cy - R) / Math.max(1e-6, dy / d) : (W - R - cy) / Math.max(1e-6, -dy / d);
      const sd = Math.hypot(aimSd * railFactor(Math.min(bx, by)) * d / (D * c), THROW_SD);
      out.push({ red: i, pocket: k, p: erf(w / (Math.SQRT2 * sd)), cut: Math.acos(Math.min(1, c)) * 180 / Math.PI, d, run, gx, gy });
    }
  }
  return out.sort((a, b) => b.p - a.p);
}
export function judge(s, out, aimSd) {
  const legal = out.first >= 1 && out.first <= 15 && s.st[0] !== GONE;
  const foul = !legal || out.potted.some(b => b === 0 || b > 15);
  const opts = foul ? [] : potOptions(s, aimSd);
  let loose = 0;
  for (let i = 1; i <= 15; i++) {
    if (s.st[i] === GONE) continue;
    let near = 1; for (let j = 1; j <= 15; j++) if (j !== i && s.st[j] !== GONE) near = Math.min(near, Math.hypot(s.x[i] - s.x[j], s.y[i] - s.y[j]) - D);
    if (near > D) loose++;                     // a full ball of daylight all round
  }
  return { foul, best: opts[0]?.p ?? 0, options: opts, loose, baulk: s.x[0] - R };
}
