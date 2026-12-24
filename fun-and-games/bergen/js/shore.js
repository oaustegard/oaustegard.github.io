// The shore at the Aust quay on Flatøy: three boathouses from the middle or late 1980s, their slipways, and the steps that come down from the side road behind them. The steps are as old
// as the quay, from the 1940s. Plans from Kartverket's map, looks from a recent photograph; the ages are by local account, and the maps agree.
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
import { plate } from "./ferries.js";
const RAD = Math.PI / 180, RED = 0x8c2628, TRIM = 0xe4e2da, DOOR = 0x596068, ROOF = 0x4c5259, STONE = 0x8b8d88, WOOD = 0x8a7a60;
// Middle of each house; the gables look down to the water, 36 degrees south of east.
const HOUSES = [[-1851.5, 15713.3], [-1853.1, 15709], [-1855.1, 15704.7]], TURN = -126.5 * RAD, W = 4.95, L = 9.1;
export const BOATHOUSES = HOUSES;
// x across the front, to the left for someone looking at it; y out towards the water.
function boathouse(b, x, y, z, slip) {
  const w = W / 2, f = L / 2, eave = 2.75, top = 4.75, roof = (h0, h1, o) => [[0, top + h0], [w + o, eave - o * .8 + h0], [w + o, eave - o * .8 + h1], [0, top + h1]]; b.push(x, y, z, TURN); b.color(0x8a8b86).box(0, 0, -2.2, W + .1, L + .1, 2.2);
  b.color(RED); plate(b, [[-w, 0], [w, 0], [w, eave], [0, top], [-w, eave]], -f, f); b.color(0x74201f); for (let q = .2; q < top - .2; q += .2) { const k = q < eave ? w : w * (top - q) / (top - eave); b.box(0, f + .012, q, k * 2, .02, .035); }
  b.color(ROOF, M.gloss); for (const s of [1, -1]) plate(b, roof(.02, .12, .22).map(([u, v]) => [u * s, v]), -f - .2, f + .32); b.color(TRIM); for (const s of [1, -1]) { plate(b, roof(-.16, .1, .24).map(([u, v]) => [u * s, v]), f + .32, f + .37); b.box(s * (w - .06), f + .03, 0, .13, .08, eave - .1); }
  b.color(DOOR).box(.55, f + .05, .05, 3.6, .08, 2.6); b.color(0x474d54); for (let i = 0; i <= 14; i++) b.box(.55 - 1.8 + i * .257, f + .1, .05, .035, .03, 2.6); b.color(TRIM).box(-1.32, f + .07, 0, .12, .1, 2.7).box(2.38, f + .07, 0, .1, .1, 2.7);
  b.color(0x22303a, M.glass).box(0, f + .04, 3.02, 1.25, .06, .82); b.color(TRIM); for (const s of [1, -1]) b.box(s * .68, f + .05, 2.95, .12, .08, .98); b.box(0, f + .05, 2.93, 1.45, .08, .1);
  b.color(0x6f1c20).box(-w - .02, f - .52, .05, .06, .86, 2.1);
  if (slip) { b.color(WOOD); for (const s of [1, -1]) b.tube([.5 + s * .55, f + .2, -.1], [.5 + s * .55, f + 7.4, -2.3], .1, .1, 4); for (let i = 0; i < 6; i++) b.box(.5, f + .8 + i * 1.2, -.42 - i * .367, 1.7, .16, .14); }
  b.pop();
}
// The way down from the side road, and how high the ground is there.
const WAY = [[-1876, 15698.5], [-1872.1, 15702.9], [-1869, 15707.6], [-1869.4, 15713.5], [-1869.2, 15716.2], [-1866.5, 15717.4], [-1863.4, 15719.4]];
function steps(b, ground) {
  const z = (x, y) => ground.at(x, y), S = [0]; for (let i = 1; i < WAY.length; i++) S.push(S[i - 1] + Math.hypot(WAY[i][0] - WAY[i - 1][0], WAY[i][1] - WAY[i - 1][1])); const n = Math.round(S.at(-1) / .36), at = (s) => { let i = 1; while (i < S.length - 1 && S[i] < s) i++; const k = (s - S[i - 1]) / (S[i] - S[i - 1]), a = WAY[i - 1], c = WAY[i]; return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, Math.atan2(c[1] - a[1], c[0] - a[0])]; };
  let low = Infinity; for (let i = 0; i <= n; i++) { const [x, y, a] = at(S.at(-1) * i / n), h = Math.min(low, z(x, y) + .12); low = h; b.color(i % 2 ? STONE : 0x7f827d); b.push(x, y, 0, a).box(0, 0, h - .55, .42, 1.25, .55).pop(); }
}
export function shore(year, ground) {
  const b = new Builder(); if (!year || year > 1946) steps(b, ground); if (!year || year > 1990) HOUSES.forEach(([x, y], i) => boathouse(b, x, y, 1.65, i < 2)); if (b.p.length) prop(b, [1, 1, 1], .37);
}
