// The white farmhouse from the 1920s on Flatøy: plan from Kartverket's map, heights from the laser survey, the rest from an aerial photograph of 1996 (Fjellanger Widerøe) and a recent one from the ground. The age is by local account.
// In 1984 and 1996 it has the wide windows with brown frames of the 1996 photograph, in the other years the four tall ones that it has now.
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
import { plate } from "./ferries.js";
export const FARMHOUSE = [[-2030.4, 15915.8]], SHED = [[-2007, 15917]];
const AT = [-2030.375, 15915.825, 41.7], TURN = 56.03 * Math.PI / 180, WHITE = 0xe9e8e2, TRIM = 0xf4f3ee, BROWN = 0x5d4436, SLATE = 0x8b897f, L = 5.5, W = 3.95;
// Half of the roof from the ridge to the eave, which turns out a little at the foot. Height above the lowest board.
const ROOF = [[0, 6.9], [2.6, 4.45], [3.3, 3.83], [3.9, 3.38], [4.35, 3.1]], span = (z) => { if (z <= 3.3) return W; let i = 1; while (i < ROOF.length - 1 && ROOF[i][1] > z) i++; const [a, b] = [ROOF[i - 1], ROOF[i]]; return Math.min(W, a[0] + (b[0] - a[0]) * (a[1] - z) / (a[1] - b[1])); }, drop = (v) => { let i = 1; while (i < ROOF.length - 1 && ROOF[i][0] < v) i++; const [a, b] = [ROOF[i - 1], ROOF[i]]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); };
// A window seen from outside: x to the right, z up, y out of the wall. `rows` are the heights of the bars as parts of the window, from below.
function pane(b, x, z, w, h, frame, rows, cols = 2) {
  b.color(frame).box(x, .03, z - .1, w + .24, .06, .1).box(x, .05, z + h, w + .3, .1, .11); for (const s of [1, -1]) b.box(x + s * (w / 2 + .05), .03, z, .1, .06, h); b.color(0x202a33, M.glass).box(x, .015, z, w, .03, h); b.color(frame);
  for (let i = 1; i < cols; i++) b.box(x - w / 2 + w * i / cols, .027, z, .085, .054, h); for (const s of [1, -1]) b.box(x + s * (w / 2 - .025), .027, z, .05, .054, h); b.box(x, .027, z, w, .054, .05).box(x, .027, z + h - .05, w, .054, .05); for (const [r, t] of rows) b.box(x, .025, z + h * r - t / 2, w, .05, t);
}
const TALL = [[.36, .035], [.68, .07]], CROSS = [[.66, .07]], SMALL = [[.33, .035], [.67, .035]];
export function farmhouse(year, ground) {
  const b = new Builder(), wide = year > 1980 && year < 2000, F = wide ? BROWN : TRIM; b.push(...AT, TURN);
  // cellar: plaster on the side to the road, stone towards the hill
  b.color(0xc9c7be, M.plaster).box(0, 0, -4.2, 2 * L - .1, 2 * W - .1, 4.2);
  // walls with boards
  b.color(WHITE).box(0, 0, 0, 2 * L, 2 * W, 3.3); for (const s of [1, -1]) { const g = ROOF.filter((q) => q[1] > 3.3); plate2(b, s * L, [[-W, 3.3], [W, 3.3], ...g.slice().reverse().map(([v, z]) => [v, z - .06]), ...g.slice(1).map(([v, z]) => [-v, z - .06])]); }
  b.color(0xbdbdb8); for (let z = 0; z < 6.7; z += .185) { const k = span(z); if (z < 3.05) for (const s of [1, -1]) b.box(0, s * (W + .006), z, 2 * L, .02, .022); for (const s of [1, -1]) b.box(s * (L + .006), 0, z, .02, 2 * k - .05, .022); }
  // slates, bargeboards, gutters and pipes
  b.color(SLATE, M.roof); for (const s of [1, -1]) for (let i = 1; i < ROOF.length; i++) { const [p, q] = [ROOF[i - 1], ROOF[i]], e = L + .22; b.quad([-e, s * p[0], p[1]], [e, s * p[0], p[1]], [e, s * q[0], q[1]], [-e, s * q[0], q[1]]); b.quad([-e, s * p[0], p[1] - .1], [e, s * p[0], p[1] - .1], [e, s * q[0], q[1] - .1], [-e, s * q[0], q[1] - .1]); }
  b.color(0x55544e).box(0, 0, 6.86, 2 * L + .44, .2, .09); b.color(TRIM); for (const e of [L + .22, -L - .22]) for (const s of [1, -1]) for (let i = 1; i < ROOF.length; i++) { const [p, q] = [ROOF[i - 1], ROOF[i]], k = Math.sign(e) * .05, up = .07, dn = -.24; for (const x of [e, e + k]) b.quad([x, s * p[0], p[1] + up], [x, s * q[0], q[1] + up], [x, s * q[0], q[1] + dn], [x, s * p[0], p[1] + dn]); b.quad([e - k * 1.4, s * p[0], p[1] + up], [e + k, s * p[0], p[1] + up], [e + k, s * q[0], q[1] + up], [e - k * 1.4, s * q[0], q[1] + up]); }
  b.color(TRIM); for (const x of [L, -L]) for (const y of [W, -W]) b.box(x + Math.sign(x) * .015, y + Math.sign(y) * .015, 0, .15, .15, 3.25); for (const s of [1, -1]) b.box(0, s * (W + .2), 2.98, 2 * L + .2, .42, .06);
  b.color(0x6e7276, M.gloss); for (const s of [1, -1]) b.tube([-L - .2, s * 4.4, 3.04], [L + .2, s * 4.4, 3.04], .065, .065, 6); b.color(TRIM); for (const x of [L - .1, -L + .1]) b.tube([x, -4.38, 3], [x, -W - .1, 2.65], .045, .045, 6).tube([x, -W - .1, 2.65], [x, -W - .1, -3], .045, .045, 6);
  // chimney
  b.color(0x59372e, M.brick).box(-.65, 0, 6.2, .9, .66, 1.42).box(-.65, 0, 7.62, 1.02, .78, .1).box(-.65, 0, 7.72, 1.12, .88, .12); b.color(0x2b2a2a); for (const x of [-.38, .38]) b.box(-.65 + x, 0, 7.84, .1, .6, .16); b.box(-.65, 0, 8, 1.06, .84, .06);
  // roof window
  if (!year || year > 1980) { const v = 2.75, k = Math.atan2(drop(2.3) - drop(3.2), .9); b.push(.6, -v, drop(v) + .05, 0, k).color(0x3b3d3f).box(0, 0, 0, .72, 1.02, .09).color(0x1d2832, M.glass).box(0, 0, .09, .56, .84, .012).pop(); }
  // the side to the road; the two gables; the diamond window at the top of each
  const face = (x, y, r) => b.push(x, y, 0, r), end = () => b.pop();
  face(0, -W, Math.PI); if (wide) { for (const x of [2.05, -1.75]) pane(b, x, .95, 2.3, 1.35, F, []); } else for (const x of [2.98, 1.6, -.72, -2.2]) pane(b, x, .87, .95, 1.36, F, TALL);
  pane(b, 2.9, -1.35, .8, .85, F, []); pane(b, -2.45, -1.35, 1, .95, F, []); b.color(wide ? 0x9a2a24 : TRIM).box(-.05, .03, -2.35, .95, .07, 2.05); end();
  for (const s of [1, -1]) { face(s * L, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2); for (const x of [1.6, -1.6]) pane(b, x, .87, 1.15, 1.36, F, TALL); pane(b, 0, 3.42, 1.35, 1.26, F, CROSS); for (const x of [2.32, -2.32]) pane(b, x, 3.24, .82, .95, F, SMALL);
    b.push(0, 0, 5.75, 0, 0, Math.PI / 4).color(TRIM).box(0, .03, -.42, .84, .06, .84).color(0x202a33, M.glass).box(0, .065, -.24, .48, .02, .48).color(TRIM).box(0, .08, -.24, .05, .02, .48).box(0, .08, -.025, .48, .02, .05).pop(); end(); }
  // the low part at the back, with the door; by local account it was added in about 1969, and until then a red shed stood to the east
  if (year && year < 1969) { b.color(0x6d4a32).box(1, W + .03, -.35, .95, .07, 2.05).color(TRIM).box(1, W + .03, 1.7, 1.15, .08, .1); for (const s of [1, -1]) b.box(1 + s * .53, W + .03, -.35, .1, .08, 2.05); b.color(0x8d8a83, M.stone).box(1, W + .55, -2.6, 1.7, 1, 2.2); b.pop(); shed(b, ground); } else {
  b.color(WHITE).prism([[-4, W], [5.3, W], [5.3, 5.8], [-4, 5.8]], -2.5, 2.05); for (const x of [-4, 5.3]) { b.quad([x, W, 2.05], [x, 5.8, 2.05], [x, 5.8, 2.1], [x, W, 2.95]); } b.color(SLATE, M.roof).quad([-4.15, W, 3], [5.45, W, 3], [5.45, 6, 2.08], [-4.15, 6, 2.08]); b.color(0x6d4a32).box(1, 5.82, -.9, .95, .06, 2.05); b.pop(); }
  prop(b, [1, 1, 1], .37); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) ground.lift(AT[0] + i * 5, AT[1] + j * 5, 50);
}
// The woodshed, workshop and outhouse under one roof. That it was red and stood some 20 m east of the house is by local account; its size and doors are guesses.
function shed(b, ground) {
  const [x, y] = SHED[0], c = Math.cos(TURN), s = Math.sin(TURN), L = 4, W = 2.3, E = 2.25, R = 3.95, z = Math.max(...[[L, W], [L, -W], [-L, W], [-L, -W], [0, 0]].map(([u, v]) => ground.at(x + u * c - v * s, y + u * s + v * c))) + .12;
  b.push(x, y, z, TURN).color(0x86837c, M.stone).box(0, 0, -2.4, 2 * L - .1, 2 * W - .1, 2.42).color(0x98302a).box(0, 0, 0, 2 * L, 2 * W, E); b.color(0x842721); for (let u = -L + .2; u < L; u += .2) for (const k of [1, -1]) b.box(u, k * (W + .008), .03, .025, .02, E - .06);
  for (const k of [1, -1]) { plate2(b, k * L, [[-W, E], [W, E], [0, R - .05]]); b.quad([-L - .3, 0, R], [L + .3, 0, R], [L + .3, k * (W + .32), E - .24], [-L - .3, k * (W + .32), E - .24]); }
  b.color(0x98302a); for (const k of [1, -1]) b.tri([k * L, W, E], [k * L, -W, E], [k * L, 0, R - .05]); b.color(SLATE, M.roof); for (const k of [1, -1]) b.quad([-L - .3, 0, R + .06], [L + .3, 0, R + .06], [L + .3, k * (W + .32), E - .18], [-L - .3, k * (W + .32), E - .18]);
  b.color(TRIM); for (const k of [1, -1]) for (const e of [1, -1]) b.quad([k * (L + .31), 0, R + .08], [k * (L + .31), e * (W + .32), E - .16], [k * (L + .31), e * (W + .32), E - .32], [k * (L + .31), 0, R - .08]).box(k * L, e * W, 0, .13, .13, E - .05);
  // towards the house: a wide door to the wood, one to the workshop with a window beside it, and a narrow one to the outhouse
  b.push(0, -W, 0, Math.PI); for (const [u, w, h] of [[-2.7, 1.7, 1.95], [.1, .95, 1.9], [3.1, .75, 1.85]]) { b.color(TRIM).box(u, .02, 0, w + .2, .06, h + .1).color(0x6e211c).box(u, .045, .02, w, .06, h); } pane(b, 1.75, .95, .8, .8, TRIM, CROSS); b.pop().pop();
}
// A flat wall across the house at x, from a ring of [y, z].
function plate2(b, x, ring) { for (let i = 1; i < ring.length - 1; i++) b.tri([x, ...ring[0]], [x, ...ring[i]], [x, ...ring[i + 1]]); }
