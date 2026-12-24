// The barn at Østergården on Flatøy, missing from today's map: place and size from SEFRAK, the national register of old buildings, the front from an aerial photograph of 21 June 1996 (Fjellanger Widerøe),
// the back, the wing and the end with the loft doors from recent photographs from the ground. One roof covers the whole of it: the loft runs on across the road and stands on the wall at the far side, level with the yard up there.
import { Builder, M } from "./build.js";
import { prop } from "./props.js";
export const BARN = [[-2012.6, 15852.4]];
const TURN = .843, FLOOR = 33.3, L = 7.95, W = 3.5, EAVE = 5.5, RIDGE = 9.1, BAY = 3, YARD = 4.6, RED = 0xa03330, DARK = 0x5c2a20, WHITE = 0xe4e2da, TILE = 0x9a4f3c, STONE = 0x86837c, WALL = 0xb7b2a4, TIN = 0x8f9494, YARDS = 0x675f51;
export function barn(year) {
  const b = new Builder(); b.push(...BARN[0], FLOOR, TURN);
  // the byre: rubble under the boards, plastered masonry at the end by the road
  b.color(STONE, M.stone).box(-L / 2 + .1, 0, -2, L + .2, 2 * W, 4.2).box(L / 2 + .1, 0, -2, L - .2, 2 * W - .06, 3.6).color(WALL, M.plaster).box(L / 2 + .1, -W / 2, 1.2, L - .2, W, EAVE - 1.2);
  // boards above, dark on the gable by the road
  b.color(RED).box(-L / 2 + .1, -W + .4, 2.15, L + .2, .9, EAVE - 2.15); b.box(0, .45, 2.2, 2 * L, 2 * W - .9, EAVE - 2.2).color(DARK).box(L - .04, 0, 2.2, .1, 2 * W - .02, EAVE - 2.2);
  for (const s of [1]) { const x = s * (L - .02); b.tri([x, -W, EAVE], [x, W, EAVE], [x, 0, RIDGE]).tri([x, W, EAVE], [x, -W, EAVE], [x, 0, RIDGE]); b.color(0x4a2119); for (let z = 2.4; z < RIDGE - .3; z += .24) { const w = z < EAVE ? W : W * (RIDGE - z) / (RIDGE - EAVE); b.box(s * (L + .005), 0, z, .03, 2 * w - .06, .03); } b.color(DARK); }
  b.color(0x8a2b29); for (let x = -L + .2; x < 0; x += .2) b.box(x, -W - .055, 2.17, .025, .02, EAVE - 2.2);
  // tiles and bargeboards
  const e0 = -L - BAY, e1 = L + .45, o = W + .45, low = EAVE - .45 * (RIDGE - EAVE) / W; b.color(TILE, M.roof); for (const s of [1, -1]) { b.quad([e0, 0, RIDGE + .12], [e1, 0, RIDGE + .12], [e1, s * o, low + .12], [e0, s * o, low + .12]); b.color(0x3b2a22).quad([e0, 0, RIDGE], [e1, 0, RIDGE], [e1, s * o, low], [e0, s * o, low]).color(TILE, M.roof); }
  b.color(0x874334).box((e0 + e1) / 2, 0, RIDGE + .06, e1 - e0, .26, .14); b.color(WHITE); for (const x of [e0, e1]) for (const s of [1, -1]) for (const k of [0, .05]) { const q = x + Math.sign(x) * k; b.quad([q, 0, RIDGE + .18], [q, s * o, low + .18], [q, s * o, low - .1], [q, 0, RIDGE - .1]); }
  // the loft across the road: floor on beams, low walls under the eaves, and the gable with double doors on the wall at the far side, with the road under it until the 1980s and firewood in 1996
  const m = -L - BAY / 2; b.color(0x6a5a48).box(m, 0, 4.24, BAY, 2 * W, .2); for (const x of [-L - .5, m - .1, -L - 2.4]) b.color(0x57483a).box(x, 0, 4.04, .2, 2 * W, .2); for (const y of [W - .1, -W + .1]) b.color(0x57483a).box(m, y, 4.04, BAY, .2, .22).color(RED).box(m, y, 4.26, BAY, .16, EAVE - 4.26);
  const g = e0 + .12, t = (x, k) => (k > 0 ? b.tri([x, W, EAVE], [x, -W, EAVE], [x, 0, RIDGE]) : b.tri([x, -W, EAVE], [x, W, EAVE], [x, 0, RIDGE])); b.color(RED).box(g + .06, 0, 4.02, .16, 2 * W, EAVE - 4.02); t(g - .02, 1); t(g + .14, -1); b.color(0x8a2b29); for (let y = -W + .2; y < W; y += .2) b.box(g - .035, y, YARD - .1, .03, .025, EAVE + (RIDGE - EAVE) * (1 - Math.abs(y) / W) - YARD);
  const tin = year > 1980; b.color(DARK).box(g - .05, 0, YARD, .06, 2.9, 2.75); for (const k of [1, -1]) { b.color(tin ? TIN : 0x5f4a38).box(g - .09, k * .7, YARD + .06, .06, 1.34, 2.6); for (let i = -3; i < 4; i++) b.color(tin ? 0x7d8282 : 0x4c3a2c).box(g - .125, k * .7 + i * .19, YARD + .06, .02, .03, 2.6); }
  // the back: a small window by the road, and a wing under a sheet of iron from the ridge down, which is drawn from 1984 on because its age is not known
  b.push(0, W, 0).color(WHITE).box(-5.9, .05, 3.3, .8, .06, .95).color(0x232a30, M.glass).box(-5.9, .09, 3.37, .62, .03, .8).pop();
  if (tin) {
    const a = -3.55, c = .9, o = 6.2, zr = RIDGE + .2, ze = 7.3, f = (y) => zr + (ze - zr) * y / o; b.color(WALL, M.plaster).box((a + c) / 2, (W + o) / 2 - .1, -1.6, c - a, o - W, 3.7).color(RED).box((a + c) / 2, (W + o) / 2 - .1, 2.1, c - a, o - W, f(o) - 2.2);
    for (const x of [a, c]) for (const k of [1, -1]) { const q = [[x, .6, f(.6) - .12], [x, o - .1, f(o) - .12], [x, o - .1, f(o) - .3], [x, W - .3, 4.4]]; b.color(RED).quad(...(k > 0 ? q : q.reverse())); }
    b.color(0xb0a49c); for (let y = W + .2; y < o - .1; y += .36) for (const x of [a - .01, c + .01]) b.box(x, y, 2.1, .03, .06, f(y) - 2.3); b.color(0x9a9d9b); b.quad([a - .2, 0, f(0)], [c + .2, 0, f(0)], [c + .2, o + .25, f(o + .25)], [a - .2, o + .25, f(o + .25)]).quad([a - .2, o + .25, f(o + .25) - .06], [c + .2, o + .25, f(o + .25) - .06], [c + .2, 0, f(0) - .06], [a - .2, 0, f(0) - .06]);
    b.color(0x858987); for (let x = a; x < c + .2; x += .3) b.quad([x, 0, f(0) + .03], [x + .08, 0, f(0) + .03], [x + .08, o + .25, f(o + .25) + .03], [x, o + .25, f(o + .25) + .03]);
  }
  cutting(b);
  if (year > 1990) { const c = [0xb98a5a, 0xa9764a, 0xc79c6b, 0x8f6a48]; for (let i = 0; i < 9; i++) for (let j = 0; j < 7 - Math.abs(i - 4) * .8; j++) b.color(c[(i * 5 + j * 3) % 4]).box(-L - .35 - i * .27, -W + .55 + (i + j) % 3 * .06, .15 + j * .2, .24, .5, .17); }
  // chimney
  b.color(0x9c3a30, M.brick).box(5.3, -.55, RIDGE - 1, .65, .65, 1.9).color(0x7d2d26).box(5.3, -.55, RIDGE + .9, .78, .78, .12);
  // the front: a door, an opening and small windows
  b.push(0, -W, 0, Math.PI); const at = (x, z, w, h, frame) => { b.color(frame).box(-x, .07, z - .07, w + .18, .1, h + .14).color(0x232a30, M.glass).box(-x, .115, z, w, .03, h).color(frame).box(-x, .125, z, .06, .04, h).box(-x, .125, z + h * .5, w, .04, .05); };
  at(-4.25, 3.35, .72, .85, WHITE); at(3.4, 3.35, .72, 1, WHITE); at(5.1, 3.35, .72, 1, WHITE); at(-4.4, .75, .5, .85, WHITE); b.color(0x8f2a26).box(6.5, .04, 0, .95, .08, 1.95).color(0x15130f).box(1.45, .03, -.2, 1.5, .06, 2.1); b.pop();
  b.pop(); prop(b, [1, 1, 1], .37);
}

// The hillside across the lane: by local account a cliff face with an old stone wall built up around it. Where the rock ends and the wall begins is a guess.
// Each row is 1 m further along the barn: the lane, then the hillside before the cut at 12, 13, 14.4 and 15.4 m from the middle of the barn, in metres above FLOOR.
const HILL = [[-0.73,0.4,0.83,2.53,3.14],[-0.64,1.13,1.5,2.89,3.69],[-0.54,1.84,2.01,2.93,3.77],[-0.41,2.58,2.76,3.05,3.82],[-0.27,3.39,3.51,3.69,3.95],[-0.12,4.14,4.09,4.23,4.4],[0.04,4.54,4.45,4.6,4.53],[0.21,4.54,4.6,4.6,4.6],[0.39,4.6,4.6,4.6,4.6],[0.58,4.6,4.6,4.6,4.6],[0.77,4.55,4.6,4.6,4.6],[0.94,4.6,4.6,4.6,4.6],[1.11,4.6,4.6,4.6,4.6],[1.28,4.58,4.6,4.6,4.6],[1.46,4.6,4.6,4.6,4.6],[1.65,4.6,4.6,4.6,4.6],[1.85,4.45,4.35,4.39,4.48],[2.04,4.33,4.13,4.02,4.06],[2.19,4.66,4.32,3.78,3.81],[2.33,4.37,4.27,3.76,3.75],[2.48,4.0,4.0,3.71,3.72],[2.67,4.54,4.15,3.69,3.69],[2.9,4.33,4.06,3.67,3.67]];
function cutting(b) {
  const n = HILL.length, R = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5; return v - Math.floor(v); }, F = -10.75, ROCK = [0x8a8780, 0x7b7973, 0x96918a, 0x6f6d69, 0x858b80];
  const P = HILL.map(([lane, a, c, d, e], i) => { const y = i - 10, w = Math.min(1, .15 + Math.min(i, n - 1 - i) * .4), top = Math.min(lane + (a - lane) * w, y > -4 && y < 5 ? 4.02 : 9), mid = lane + (top - lane) * (.5 + .24 * Math.sin(i * .8 + 1) + .14 * R(i, 9)); return { y, top, mid, lane, back: [[F - .32, y, y > -4 && y < 5 ? Math.max(top, a) : top], [-13, y, Math.max(top, c) + .05], [-14.4, y, d + .05], [-15.4, y, e - .2]] }; });
  const face = (p, i) => [0, .3, .62, 1].map((t, k) => [F - (k === 3 ? .02 : .32 * R(i, k)), p.y + (k % 3 && i && i < n - 1 ? .5 * R(i, k + 4) - .25 : 0), p.lane - .6 + (p.mid - p.lane + .6) * t]);
  for (let i = 1; i < n; i++) {
    const p = P[i - 1], q = P[i], a = face(p, i - 1), c = face(q, i);
    for (let k = 1; k < 4; k++) { b.color(ROCK[(i * 3 + k * 2) % 5]).tri(a[k - 1], c[k - 1], c[k]).color(ROCK[(i * 2 + k) % 5]).tri(a[k - 1], c[k], a[k]); }
    b.color(STONE, M.stone).quad([F, p.y, p.mid - .05], [F, q.y, q.mid - .05], [F, q.y, q.top], [F, p.y, p.top]).quad([F, p.y, p.top], [F, q.y, q.top], q.back[0], p.back[0]);
    for (let k = 1; k < 4; k++) (p.y >= -4 && q.y <= 6 ? b.color(YARDS) : p.y < -4 ? b.color(STONE, M.stone) : b.color(0x47512b)).quad(p.back[k - 1], q.back[k - 1], q.back[k], p.back[k]);
  }
  for (const i of [0, n - 1]) { const p = P[i], u = [[F, p.y, p.top], ...p.back], z = p.lane - .8; b.color(STONE, M.stone); for (let k = 1; k < u.length; k++) { const g = [u[k - 1], u[k], [u[k][0], p.y, z], [u[k - 1][0], p.y, z]]; b.quad(...g).quad(g[3], g[2], g[1], g[0]); } }
}
