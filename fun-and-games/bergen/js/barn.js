// The barn at Østergården on Flatøy, torn down since: place and size from SEFRAK, the national register of old buildings, the rest from an aerial photograph of 21 June 1996 (Fjellanger Widerøe).
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
export const BARN = [[-2012.6, 15852.4]];
const TURN = .843, FLOOR = 33.3, L = 7.95, W = 3.5, EAVE = 5.5, RIDGE = 9.1, BAY = 3, RED = 0xa03330, DARK = 0x5c2a20, WHITE = 0xe4e2da, TILE = 0x9a4f3c, STONE = 0x86837c, WALL = 0xb7b2a4;
export function barn(year) {
  const b = new Builder(); b.push(...BARN[0], FLOOR, TURN);
  // the byre: rubble under the boards, plastered masonry at the end by the road
  b.color(STONE, M.stone).box(-L / 2 + .1, 0, -2, L + .2, 2 * W, 4.2).box(L / 2 + .1, 0, -2, L - .2, 2 * W - .06, 3.6).color(WALL, M.plaster).box(L / 2 + .1, -W / 2, 1.2, L - .2, W, EAVE - 1.2);
  // boards above, dark on the back and on the gables
  b.color(RED).box(-L / 2 + .1, -W + .4, 2.15, L + .2, .9, EAVE - 2.15); b.color(DARK).box(0, .45, 2.2, 2 * L, 2 * W - .9, EAVE - 2.2);
  for (const s of [1, -1]) { const x = s * (L - .02); b.tri([x, -W, EAVE], [x, W, EAVE], [x, 0, RIDGE]).tri([x, W, EAVE], [x, -W, EAVE], [x, 0, RIDGE]); b.color(0x4a2119); for (let z = 2.4; z < RIDGE - .3; z += .24) { const w = z < EAVE ? W : W * (RIDGE - z) / (RIDGE - EAVE); b.box(s * (L + .005), 0, z, .03, 2 * w - .06, .03); } b.color(DARK); }
  b.color(0x8a2b29); for (let x = -L + .2; x < 0; x += .2) b.box(x, -W - .055, 2.17, .025, .02, EAVE - 2.2);
  // tiles, bargeboards and the open bay at the far end
  const e0 = -L - BAY, e1 = L + .45, o = W + .45, low = EAVE - .45 * (RIDGE - EAVE) / W; b.color(TILE, M.roof); for (const s of [1, -1]) { b.quad([e0, 0, RIDGE + .12], [e1, 0, RIDGE + .12], [e1, s * o, low + .12], [e0, s * o, low + .12]); b.color(0x3b2a22).quad([e0, 0, RIDGE], [e1, 0, RIDGE], [e1, s * o, low], [e0, s * o, low]).color(TILE, M.roof); }
  b.color(0x874334).box((e0 + e1) / 2, 0, RIDGE + .06, e1 - e0, .26, .14); b.color(WHITE); for (const x of [e0, e1]) for (const s of [1, -1]) for (const k of [0, .05]) { const q = x + Math.sign(x) * k; b.quad([q, 0, RIDGE + .18], [q, s * o, low + .18], [q, s * o, low - .1], [q, 0, RIDGE - .1]); }
  b.color(DARK); for (const [y, z] of [[-W + .1, 1.9], [W - .1, 3.3]]) b.box(e0 + .1, y, z, .18, .18, EAVE - .1 - z); b.box(e0 + .1, 0, EAVE - .2, .18, 2 * W, .2);
  // the bay at the far end: the bridge from the hillside to the loft, resting on the wall across the road, with the road under it until the 1980s, and firewood in 1996
  b.color(0x6a5a48).box(-L - 2.9, .3, 4.3, 5.9, 2 * W - 1.6, .2); for (let y = -W + 1.4; y < W - .6; y += 1.1) b.color(0x57483a).box(-L - 2.9, y, 4.06, 5.9, .18, .24); cutting(b);
  if (year > 1990) { const c = [0xb98a5a, 0xa9764a, 0xc79c6b, 0x8f6a48]; for (let i = 0; i < 9; i++) for (let j = 0; j < 7 - Math.abs(i - 4) * .8; j++) b.color(c[(i * 5 + j * 3) % 4]).box(-L - .35 - i * .27, -W + .55 + (i + j) % 3 * .06, .15 + j * .2, .24, .5, .17); }
  // chimney
  b.color(0x9c3a30, M.brick).box(5.3, -.55, RIDGE - 1, .65, .65, 1.9).color(0x7d2d26).box(5.3, -.55, RIDGE + .9, .78, .78, .12);
  // the front: a door, an opening and small windows
  b.push(0, -W, 0, Math.PI); const at = (x, z, w, h, frame) => { b.color(frame).box(-x, .07, z - .07, w + .18, .1, h + .14).color(0x232a30, M.glass).box(-x, .115, z, w, .03, h).color(frame).box(-x, .125, z, .06, .04, h).box(-x, .125, z + h * .5, w, .04, .05); };
  at(-4.25, 3.35, .72, .85, WHITE); at(3.4, 3.35, .72, 1, WHITE); at(5.1, 3.35, .72, 1, WHITE); at(-4.4, .75, .5, .85, WHITE); b.color(0x8f2a26).box(6.5, .04, 0, .95, .08, 1.95).color(0x15130f).box(1.45, .03, -.2, 1.5, .06, 2.1); b.pop();
  b.pop(); prop(b, [1, 1, 1], .37);
}

// The hillside across the lane: by local account a face carved out of the rock, with a cement wall. How much is rock and how much is cement is a guess.
// Each row is 1 m further along the barn: the lane, then the hillside before the cut at 12, 13, 14.4 and 15.4 m from the middle of the barn, in metres above FLOOR.
const HILL = [[-0.77,0.63,1.51,2.86,3.58],[-0.64,0.76,1.58,2.89,3.65],[-0.55,0.85,1.67,2.93,3.72],[-0.46,0.95,1.82,3.05,3.85],[-0.26,1.21,1.97,3.19,3.98],[-0.14,1.52,2.27,3.42,4.11],[0.03,1.89,2.67,3.7,4.24],[0.23,2.3,3.06,3.99,4.51],[0.32,2.77,3.56,4.45,4.78],[0.6,3.38,4.16,4.85,5.03],[0.83,3.92,4.67,5.05,5.28],[0.91,4.24,4.8,5.28,5.43],[1.09,4.35,4.91,5.41,5.58],[1.29,4.38,4.93,5.37,5.6],[1.44,4.3,4.86,5.34,5.62],[1.58,4.35,4.89,5.4,5.68],[1.88,4.47,5,5.5,5.74],[2.14,4.54,5.12,5.53,5.64],[2.2,4.75,5.22,5.48,5.54],[2.28,4.76,5.21,5.46,5.49],[2.47,4.66,5.2,5.4,5.44],[2.59,4.81,5.14,5.32,5.46],[2.81,4.83,5.09,5.28,5.48]];
function cutting(b) {
  const n = HILL.length, R = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); }, F = -10.75, ROCK = [0x8a8780, 0x7b7973, 0x96918a, 0x6f6d69, 0x858b80];
  const P = HILL.map(([lane, a, c, d, e], i) => { const y = i - 10, w = Math.min(1, .15 + Math.min(i, n - 1 - i) * .4), top = Math.min(lane + (a - lane) * w, y > -4 && y < 5 ? 4.02 : 9), mid = lane + (top - lane) * (.56 + .16 * R(i, 9)); return { y, top, mid, lane, back: [[F - .32, y, top], [-13, y, Math.max(top, c * w + top * (1 - w)) + .05], [-14.4, y, d + .05], [-15.4, y, e - .2]] }; });
  const face = (p, i) => [0, .3, .62, 1].map((t, k) => [F - (k === 3 ? .02 : .32 * R(i, k)), p.y + (k % 3 && i && i < n - 1 ? .5 * R(i, k + 4) - .25 : 0), p.lane - .6 + (p.mid - p.lane + .6) * t]);
  for (let i = 1; i < n; i++) {
    const p = P[i - 1], q = P[i], a = face(p, i - 1), c = face(q, i);
    for (let k = 1; k < 4; k++) { b.color(ROCK[(i * 3 + k * 2) % 5]).tri(a[k - 1], c[k - 1], c[k]).color(ROCK[(i * 2 + k) % 5]).tri(a[k - 1], c[k], a[k]); }
    b.color(0xa9a69e, M.plaster).quad([F, p.y, p.mid - .05], [F, q.y, q.mid - .05], [F, q.y, q.top], [F, p.y, p.top]).quad([F, p.y, p.top], [F, q.y, q.top], q.back[0], p.back[0]);
    for (let k = 1; k < 4; k++) b.color(0x586238).quad(p.back[k - 1], q.back[k - 1], q.back[k], p.back[k]);
  }
  for (const i of [0, n - 1]) { const p = P[i], u = [p.back[0], p.back[1], [-13, p.y, p.lane - .6], [F, p.y, p.lane - .6]], v = [F, p.y, p.top]; b.color(0x586238); for (const g of [[v, ...u.slice(0, 1), u[2], u[3]], [u[0], u[1], u[2], u[2]]]) b.quad(...g).quad(g[3], g[2], g[1], g[0]); }
}
