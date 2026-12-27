// The reading room of the Law Library (William W. Cook Legal Research Building, York & Sawyer, 1931), a scene of its own that opens from the 3D view of the city.
// Length, width and the height of the panelling are the university's: 242 by 44 feet, 14 feet of oak, about 50 feet to the ceiling. The 11 bays between the corner towers are those of the
// laser survey. Furniture, windows, ceiling and colours were modelled from photographs; the crests in the glass and the books are invented.
// Local metres: x east, y north, z up from the floor, (0, 0) in the middle of the room. The entrance is in the middle of the north side.
import * as T from "../../fun-and-games/moco/vendor/three-lite.js";
import { mat, U } from "../../fun-and-games/moco/js/glsl.js";
import { Builder } from "../../fun-and-games/moco/js/build.js";

export const ROOM = { x: 1098.7, y: -183.2, bay: 5.75, half: 31.625, end: 36.6, wide: 6.7, deep: 4.35, ridge: 14.7, plate: 13.3 };
const { bay: B, half: HX, end: EX, wide: W, deep: DY, ridge: RIDGE, plate: PLATE } = ROOM, OAK = 4.27, SILL = 6.1, SPR = 10.4, HEAD = 12.2, WW = 1.85, BLIND = 2, STEP = B / 2, tau = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const K = { plain: 0, stone: 1, oak: 2, panel: 3, ceil: 4, glass: 5, cork: 6, brass: 7, glow: 8, iron: 9, beam: 10, table: 11 };
const lift = (y) => RIDGE - (RIDGE - PLATE) * Math.abs(y) / W, bow = (t) => .8 * Math.sqrt(Math.max(0, 1 - t * t)) + .2 * (1 - Math.abs(t));
// Tables stand across the room on both sides of the aisle, two to a bay, and leave the middle free between the entrance and the desk.
const TABLES = []; for (let i = -11; i < 11; i++) { const x = (i + .5) * STEP; if (Math.abs(x) > 5.5 && Math.abs(x) < 30) for (const s of [1, -1]) TABLES.push([x, s * 3.35]); }

// ---- pictures drawn once: the oak panelling with its shelves and doors, the painted ceiling, the leaded windows ----
function rng(s) { return () => ((s = Math.imul(s ^ s >>> 15, 2246822519) ^ Math.imul(s ^ s >>> 13, 3266489917)) >>> 0) / 4294967296; }
function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
function tex(c) { const t = new T.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 8; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.colorSpace = T.NoColorSpace; return t; }
const oak = (r, l = 1) => { const k = l * (.86 + .28 * r()); return `rgb(${112 * k | 0},${72 * k | 0},${46 * k | 0})`; };
function arch(g, x, y, w, h, rise) { g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + rise); for (let i = 0; i <= 16; i++) { const t = -1 + i / 8; g.lineTo(x + (t + 1) / 2 * w, y + rise - rise * bow(t)); } g.lineTo(x + w, y + h); g.closePath(); }
function boards(g, r, x, y, w, h, l) { g.fillStyle = oak(r, l); g.fillRect(x, y, w, h); g.globalAlpha = .16; for (let i = 0; i < w / 5; i++) { g.fillStyle = r() < .5 ? "#2a150a" : "#b57a48"; const u = x + r() * w; g.fillRect(u, y, 1 + r() * 1.5, h); } g.globalAlpha = 1; }
function raised(g, r, x, y, w, h, l = 1) { g.fillStyle = "#2c170c"; g.fillRect(x, y, w, h); boards(g, r, x + 4, y + 4, w - 8, h - 8, l); g.fillStyle = "rgba(255,205,150,.28)"; g.fillRect(x + 4, y + h - 7, w - 8, 3); g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(x + 4, y + 4, w - 8, 4); g.fillRect(x + 4, y + 4, 3, h - 8); }
function shelves(g, r, x, y, w, h, n, green) {
  g.fillStyle = "#1c0f08"; g.fillRect(x, y, w, h); const SETS = green ? [["#1f4a40", "#d9c98e"], ["#27594a", "#e2d6a4"]] : [["#c2ab84", "#8a2b22"], ["#b79d74", "#2c2724"], ["#cdbb97", "#99402f"], ["#7a3426", "#d8bd7a"], ["#a98f68", "#6e2a20"], ["#d2c4a6", "#3a3f4a"]];
  for (let k = 0; k < n; k++) { const y1 = y + (k + 1) * h / n - 4, H = h / n - 6; let u = x + 3; while (u < x + w - 4) { const [c, l] = SETS[r() * SETS.length | 0], m = 5 + r() * 14 | 0, t = 5.5 + r() * 3, a = H * (.74 + r() * .2); for (let j = 0; j < m && u < x + w - 5; j++) { g.fillStyle = c; g.fillRect(u, y1 - a, t - .8, a); g.fillStyle = l; g.fillRect(u, y1 - a * .78, t - .8, a * .13); g.fillRect(u, y1 - a * .5, t - .8, a * .1); g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(u + t - 1.6, y1 - a, 1.2, a); u += t; } if (r() < .16) u += 10 + r() * 24; } g.fillStyle = "#6d4022"; g.fillRect(x, y1, w, 4); }
  const s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, "rgba(255,196,110,.42)"); s.addColorStop(.3, "rgba(255,170,80,.1)"); s.addColorStop(1, "rgba(10,4,0,.42)"); g.fillStyle = s; g.fillRect(x, y, w, h);
}
// One bay of panelling, 5.75 by 4.27 m: a frieze of small pointed arches, panels, and below them books or a door in a stone arch.
function bayOf(g, x, y, w, h, kind, seed) {
  const r = rng(seed), H = h / OAK, S = w / B; boards(g, r, x, y, w, h, .92); g.fillStyle = "#2b160b"; g.fillRect(x, y + .2 * H, w, 4); for (let i = 0; i < 46; i++) { g.fillStyle = i % 2 ? "#4f2c17" : "#8f5a34"; g.fillRect(x + i * w / 46, y + .05 * H, w / 46, .14 * H); }
  const n = 14; for (let i = 0; i < n; i++) { const u = x + (i + .14) * w / n, m = w / n * .72; g.fillStyle = "#2a150a"; arch(g, u, y + .3 * H, m, .72 * H, .2 * H); g.fill(); boards(g, r, u + 3, y + .52 * H, m - 6, .47 * H, .8); g.strokeStyle = "#a06a40"; g.lineWidth = 2.2; arch(g, u, y + .3 * H, m, .72 * H, .2 * H); g.stroke(); g.beginPath(); g.arc(u + m / 2, y + .5 * H, m * .24, 0, tau); g.stroke(); }
  for (let i = 0; i < 6; i++) raised(g, r, x + (i + .06) * w / 6, y + 1.12 * H, w / 6 * .88, .62 * H, 1.02);
  const top = y + 1.86 * H, low = h - 1.86 * H; g.fillStyle = "#8b5530"; g.fillRect(x, top - 5, w, 5);
  const book = (a, c, green) => { shelves(g, r, x + a * S, top + .08 * H, (c - a) * S, low - .62 * H, 5, green); raised(g, r, x + a * S, y + h - .5 * H, (c - a) * S, .4 * H); };
  if (kind === "door") {
    book(.3, 1.6); book(4.15, 5.45, true); const a = x + 1.85 * S, m = 2.05 * S; g.fillStyle = "#c9bfa8"; arch(g, a, y + 1.36 * H, m, h - 1.36 * H, .42 * H); g.fill(); g.strokeStyle = "rgba(90,80,64,.7)"; g.lineWidth = 2; for (const e of [.05, .12]) { arch(g, a + e * S, y + (1.36 + e) * H, m - 2 * e * S, h - 1.36 * H, .4 * H); g.stroke(); } for (let i = 1; i < 6; i++) { g.fillStyle = "rgba(90,80,64,.4)"; g.fillRect(a, y + h - i * .45 * H, .2 * S, 2); g.fillRect(a + m - .2 * S, y + h - i * .45 * H, .2 * S, 2); }
    g.fillStyle = "#1a0d06"; arch(g, a + .22 * S, y + 1.58 * H, m - .44 * S, h - 1.58 * H, .34 * H); g.fill(); boards(g, r, a + .3 * S, y + 2.05 * H, m - .6 * S, h - 2.05 * H, .72); const pw = (m - .6 * S) / 2; for (const i of [0, 1]) { g.fillStyle = "#33403f"; g.fillRect(a + (.38) * S + i * pw, y + 2.2 * H, pw - .16 * S, 1.05 * H); g.strokeStyle = "#1a0d06"; g.lineWidth = 2; for (let q = 0; q <= 4; q++) { g.strokeRect(a + .38 * S + i * pw, y + 2.2 * H, (pw - .16 * S) * q / 4, 1.05 * H); g.strokeRect(a + .38 * S + i * pw, y + 2.2 * H, pw - .16 * S, 1.05 * H * q / 4); } raised(g, r, a + .38 * S + i * pw, y + 3.42 * H, pw - .16 * S, .66 * H, .8); }
  } else { book(.28, 1.92, kind === "green"); book(2.06, 3.7); book(3.84, 5.48); }
}
function panelling() {
  const [c, g] = canvas(2048, 1536); bayOf(g, 0, 0, 1024, 760, "books", 11); bayOf(g, 1024, 0, 1024, 760, "door", 23);
  // the carved screen of the entrance, 5.75 by 6.2 m
  { const r = rng(5), x = 0, y = 776, w = 1024, h = 760, H = h / 6.2, S = w / B; boards(g, r, x, y, w, h, .74); const n = 11; for (let i = 0; i < n; i++) { g.strokeStyle = "#a87446"; g.lineWidth = 3; g.fillStyle = "#241107"; arch(g, x + (i + .1) * w / n, y + .35 * H, w / n * .8, 1.15 * H, .35 * H); g.fill(); g.stroke(); boards(g, r, x + (i + .24) * w / n, y + .85 * H, w / n * .52, .6 * H, .8); } g.fillStyle = "#cfc4ab"; arch(g, x + 1.05 * S, y + 1.75 * H, 3.65 * S, h - 1.75 * H, 1.15 * H); g.fill(); g.fillStyle = "#15100c"; arch(g, x + 1.4 * S, y + 2.1 * H, 2.95 * S, h - 2.1 * H, .95 * H); g.fill();
    g.strokeStyle = "#cfc4ab"; g.lineWidth = 9; for (let i = 0; i < 5; i++) { arch(g, x + (1.45 + i * .57) * S, y + 2.75 * H, .54 * S, .75 * H, .3 * H); g.stroke(); } g.fillStyle = "#cfc4ab"; g.fillRect(x + 1.4 * S, y + 3.42 * H, 2.95 * S, .13 * H); for (const i of [0, 1]) { boards(g, r, x + (1.55 + i * 1.37) * S, y + 3.65 * H, 1.28 * S, h - 3.65 * H, .66); g.fillStyle = "#5d6b66"; g.fillRect(x + (1.72 + i * 1.37) * S, y + 3.85 * H, .94 * S, 1.1 * H); g.strokeStyle = "#1a0d06"; g.lineWidth = 2.5; for (let q = 1; q < 5; q++) { g.strokeRect(x + (1.72 + i * 1.37) * S, y + 3.85 * H, .94 * S * q / 5, 1.1 * H); g.strokeRect(x + (1.72 + i * 1.37) * S, y + 3.85 * H, .94 * S, 1.1 * H * q / 5); } } }
  // under the great windows, and the two returns beside them
  { const r = rng(31), x = 1024, y = 776, w = 1024, h = 760, H = h / OAK; boards(g, r, x, y, w, h, .92); for (let i = 0; i < 46; i++) { g.fillStyle = i % 2 ? "#4f2c17" : "#8f5a34"; g.fillRect(x + i * w / 46, y + .05 * H, w / 46, .14 * H); } for (let k = 0; k < 2; k++) for (let i = 0; i < 8; i++) raised(g, r, x + (i + .06) * w / 8, y + (.3 + k * .95) * H, w / 8 * .88, .86 * H); for (let i = 0; i < 4; i++) shelves(g, r, x + (i + .05) * w / 4, y + 2.35 * H, w / 4 * .9, 1.5 * H, 4, false); }
  return tex(c);
}
function ceiling() {        // two panels, .84 by 1.44 m: blue-green leaves round a gilt flower, and a gilt lozenge on brown
  const [c, g] = canvas(1024, 512); for (const v of [0, 1]) {
    const x = v * 512, r = rng(7 + v); g.save(); g.translate(x, 0); boards(g, r, 0, 0, 512, 512, .8); g.fillStyle = "#231208"; g.fillRect(34, 34, 444, 444); g.strokeStyle = "#a87a3c"; g.lineWidth = 7; g.strokeRect(46, 46, 420, 420); g.fillStyle = v ? "#46301d" : "#4a5f57"; g.fillRect(56, 56, 400, 400); for (let i = 0; i < 900; i++) { g.fillStyle = v ? `rgba(20,8,0,${r() * .14})` : `rgba(${r() < .5 ? "20,44,40" : "140,168,150"},${r() * .16})`; g.fillRect(56 + r() * 392, 56 + r() * 392, 5 + r() * 18, 3 + r() * 9); }
    g.translate(256, 256); const leaf = (a, l, w, col) => { g.save(); g.rotate(a); g.fillStyle = col; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(w, -l * .3, w * 1.2, -l * .75, 0, -l); g.bezierCurveTo(-w * 1.2, -l * .75, -w, -l * .3, 0, 0); g.fill(); g.restore(); };
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; leaf(a, 262, 74, v ? "#5f4226" : "#33473f"); leaf(a, 236, 44, v ? "#94753f" : "#6d8478"); g.save(); g.rotate(a); g.strokeStyle = "#a07f45"; g.lineWidth = 7; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 14, -40); g.bezierCurveTo(s * 92, -84, s * 96, -196, s * 22, -214); g.stroke(); g.beginPath(); g.arc(s * 40, -196, 15, 0, tau); g.stroke(); } g.restore(); leaf(i * Math.PI / 2, 158, 30, v ? "#7d5d30" : "#8f7340"); }
    g.fillStyle = "#a8853f"; g.beginPath(); g.arc(0, 0, 40, 0, tau); g.fill(); g.fillStyle = "#6d3f1c"; g.beginPath(); g.arc(0, 0, 22, 0, tau); g.fill(); g.restore(); }
  return tex(c);
}
function crest(g, r, x, y, s) {     // a small coat of arms with colours of its own
  const C = ["#3b55a0", "#a0433a", "#c9a758", "#4b7a62", "#5b6f9c", "#e6e2d6", "#3a3f4a"], a = C[r() * 5 | 0], b = C[(r() * 5 | 0) + 1], e = C[r() * 7 | 0], round = r() < .4; g.save(); g.translate(x, y); g.fillStyle = "#1c2024"; g.beginPath(); const path = (k) => { g.beginPath(); if (round) g.arc(0, 0, s * k, 0, tau); else { g.moveTo(-s * k, -s * k); g.lineTo(s * k, -s * k); g.lineTo(s * k, 0); g.quadraticCurveTo(s * k * .9, s * k * .8, 0, s * k * 1.3); g.quadraticCurveTo(-s * k * .9, s * k * .8, -s * k, 0); g.closePath(); } }; path(1.12); g.fill(); path(1); g.fillStyle = a; g.fill(); g.clip(); g.fillStyle = b; const q = r();
  if (q < .25) g.fillRect(-s, -s * .25, 2 * s, s * .5); else if (q < .5) { g.fillRect(-s, -s, s, s); g.fillRect(0, 0, s, s * 1.4); } else if (q < .75) { g.beginPath(); g.moveTo(-s, s); g.lineTo(0, -s * .3); g.lineTo(s, s); g.lineTo(s, s * .4); g.lineTo(0, -s * .9); g.lineTo(-s, s * .4); g.fill(); } else { g.beginPath(); g.arc(0, 0, s * .5, 0, tau); g.fill(); } g.fillStyle = e; g.beginPath(); g.arc(0, 0, s * .2, 0, tau); g.fill(); g.restore();
}
// A window of `n` lights: pale leaded glass, a row of crests below the transom and one above, tracery in the arch.
function windowOf(g, x, y, w, h, n, seed, { w: ww, sill, spr, head, bar }) {
  const r = rng(seed), S = w / (2 * ww), Z = h / (head - sill), Y = (z) => y + (head - z) * Z, L = w / n; g.fillStyle = "#4a4740"; g.fillRect(x, y, w, h);
  const pane = (a, z0, z1, rise, m) => { const u = x + a * L + m, v = L - 2 * m; g.save(); arch(g, u, Y(z1), v, (z1 - z0) * Z, rise * Z); g.clip(); for (let p = Y(z1); p < Y(z0); p += .16 * Z) for (let q = u; q < u + v; q += .125 * S) { const k = r(); g.fillStyle = `rgb(${206 + k * 30 | 0},${226 + k * 22 | 0},${228 + k * 26 | 0})`; if (k > .93) g.fillStyle = "#b8d4dc"; g.fillRect(q + .9, p + .9, .125 * S - 1.9, .16 * Z - 1.9); } g.restore(); };
  for (let i = 0; i < n; i++) { pane(i, sill + .08, bar - .1, .22, .07 * S); pane(i, bar + .1, spr + .1, .34, .07 * S); crest(g, r, x + (i + .5) * L, Y((sill + bar) / 2 + .1), Math.min(.19 * S, L * .22)); crest(g, r, x + (i + .5) * L, Y(bar + (spr - bar) * .72 + ((i * 7) % 3 - 1) * .16), Math.min(.19 * S, L * .22)); }
  for (const [z0, z1] of [[spr + .22, spr + (head - spr) * .55], [spr + (head - spr) * .6, head + .3]]) for (let i = 0; i < 2 * n; i++) { const L0 = L; g.save(); const u = x + i * L0 / 2 + .035 * S, v = L0 / 2 - .07 * S; arch(g, u, Y(z1), v, (z1 - z0) * Z, .22 * Z); g.fillStyle = "#dcebee"; g.fill(); g.strokeStyle = "rgba(60,62,60,.8)"; g.lineWidth = 1.6; for (let p = 1; p < 5; p++) { g.beginPath(); g.moveTo(u, Y(z1) + p * (z1 - z0) * Z / 5); g.lineTo(u + v, Y(z1) + p * (z1 - z0) * Z / 5); g.stroke(); } g.restore(); }
}
export const SIDE = { w: WW, sill: SILL, spr: SPR, head: HEAD, bar: 7.75 }, END = { w: 3.45, sill: 4.45, spr: 9.3, head: 11.7, bar: 6.1 };
function windows() { const [c, g] = canvas(2048, 1024); for (let k = 0; k < 2; k++) windowOf(g, k * 512, 0, 512, 1024, 4, 101 + k * 17, SIDE); windowOf(g, 1024, 0, 1024, 1024, 7, 77, END); return tex(c); }

// ---- the building ----
const TAN = 0xd3cab7, WOOD = 0x7d5438, DARK = 0x523523;
function shell() {
  const b = new Builder(), rim = ({ w, sill, spr, head }, f) => { const a = w + .3 * f, z0 = sill - .5 * f, h = head + .3 * f, P = [[-a, z0], [-a, spr]]; for (let i = 1; i < 16; i++) { const t = -1 + i / 8; P.push([a * t, spr + (h - spr) * bow(t)]); } P.push([a, spr], [a, z0]); return P; };
  // An opening in a wall: P(u, z, d) gives the point at u along it, z up and d into it. The wall runs from u0 to u1 and from z0 to z1.
  const open = (P, O, u0, u1, z0, z1, deep, blind) => {
    const f = rim(O, 1), n = rim(O, 0), a = -f[0][0]; b.color(TAN, K.stone); b.quad(P(u0, z0, 0), P(-a, z0, 0), P(-a, z1, 0), P(u0, z1, 0)); b.quad(P(a, z0, 0), P(u1, z0, 0), P(u1, z1, 0), P(a, z1, 0)); if (f[0][1] > z0) b.quad(P(-a, z0, 0), P(a, z0, 0), P(a, f[0][1], 0), P(-a, f[0][1], 0));
    for (let i = 1; i < f.length; i++) { if (i > 1 && i < f.length - 1) b.quad(P(f[i - 1][0], f[i - 1][1], 0), P(f[i][0], f[i][1], 0), P(f[i][0], z1, 0), P(f[i - 1][0], z1, 0)); b.quad(P(...f[i - 1], 0), P(...f[i], 0), P(...n[i], deep), P(...n[i - 1], deep)); } b.quad(P(...f[0], 0), P(...n[0], deep), P(...n.at(-1), deep), P(...f.at(-1), 0));
    b.color(blind ? 0xcfc2a8 : 0xffffff, blind ? K.stone : K.glass); for (let i = 2; i < n.length - 1; i++) b.quad(P(n[i - 1][0], O.sill, deep), P(n[i][0], O.sill, deep), P(...n[i], deep), P(...n[i - 1], deep));
  };
  const bar = (P, u0, u1, z0, z1, d0, d1) => { const c = [P(u0, z0, d0), P(u1, z0, d0), P(u1, z1, d0), P(u0, z1, d0)], e = [P(u0, z0, d1), P(u1, z0, d1), P(u1, z1, d1), P(u0, z1, d1)]; b.quad(...c); for (let i = 0; i < 4; i++) b.quad(c[i], c[(i + 1) % 4], e[(i + 1) % 4], e[i]); };
  for (const s of [1, -1]) {
    for (let i = -5; i <= 5; i++) {
      const x = i * B, P = (u, z, d) => [x + u, s * (W + d), z], blind = s < 0 && Math.abs(i) <= BLIND; open(P, SIDE, -B / 2, B / 2, OAK - .2, PLATE + .1, blind ? .3 : .75, blind); b.color(0xc9bea6, K.stone);
      if (!blind) { for (const k of [-1, 0, 1]) bar(P, k * WW / 2 - .07, k * WW / 2 + .07, SILL, SPR + .5, .5, .75); bar(P, -WW, WW, SIDE.bar - .09, SIDE.bar + .09, .5, .75); }
      bar(P, -WW - .45, WW + .45, SILL - .82, SILL - .6, -.14, 0); for (let k = 0; k < 9; k++) bar(P, (k - 4) * .44 - .1, (k - 4) * .44 + .1, SILL - 1.02, SILL - .84, -.09, 0);
      // panelling: a flat picture, posts that stand out from it and rise over its cornice
      b.color(0xffffff, K.panel); const gate = s > 0 && i === 0, z = gate ? 6.2 : OAK, y = s * (W - (gate ? .5 : .1)); b.quad([x - B / 2, y, 0], [x + B / 2, y, 0], [x + B / 2, y, z], [x - B / 2, y, z]);
      b.color(WOOD, K.oak); b.box(x, s * (W - .18), OAK - .02, B, .36, .16); b.box(x, s * (W - .14), 0, B, .2, .16); if (gate) { for (const e of [-1, 1]) b.box(x + e * (B / 2 - .1), s * (W - .32), 0, .28, .46, 6.7); b.box(x, s * (W - .3), 6.2, B, .6, .22); for (let k = 0; k < 12; k++) b.box(x + (k - 5.5) * .46, s * (W - .42), 6.42, .1, .1, k % 2 ? .3 : .16); }
      const door = (Math.abs(i) + (s > 0 ? 0 : 1)) % 2 === 0; for (const e of [0, 1]) if (!gate && !(e && door)) b.box(x - B / 2 + e * STEP, s * (W - .2), 0, .15, .24, OAK + .3).box(x - B / 2 + e * STEP, s * (W - .2), OAK + .3, .2, .28, .07);
      if (!gate) { b.color(0xb8904c, K.brass); for (const e of door ? [-1.92, 1.92] : [-1.77, 0, 1.77]) b.box(x + e, s * (W - .36), 2.5, .7, .1, .07); }
    }
    for (let i = 0; i <= 11; i++) {     // a corbel and a flat pier under each truss
      const x = -HX + i * B; b.color(TAN, K.stone); b.box(x, s * (W - .06), OAK, .9, .14, 6.3); b.loft([[10.4, .1], [10.75, .24], [11.05, .42], [11.35, .5]].map(([z, d]) => [[x - .16 - d * .5, s * W, z], [x - .16 - d * .5, s * (W - d), z], [x + .16 + d * .5, s * (W - d), z], [x + .16 + d * .5, s * W, z]]), { flat: true });
    }
  }
  // ceiling, its ribs, and the trusses
  b.color(0xffffff, K.ceil); for (const s of [1, -1]) b.quad([-HX, 0, RIDGE], [HX, 0, RIDGE], [HX, s * W, PLATE], [-HX, s * W, PLATE]);
  b.color(0x6f4a2e, K.oak); for (let i = -4; i <= 4; i++) { const y = i * W / 4, z = lift(y); b.box(0, y - Math.sign(i) * .06, z - (i % 2 ? .13 : .2), 2 * HX, i % 2 ? .13 : .2, .22); } for (let i = 0; i < 11; i++) for (let k = 1; k < 4; k++) for (const s of [1, -1]) { const x = -HX + (i + k / 4) * B, w = k === 2 ? .09 : .06, d = k === 2 ? .17 : .11; b.quad([x - w, 0, RIDGE - d], [x + w, 0, RIDGE - d], [x + w, s * W, PLATE - d], [x - w, s * W, PLATE - d]); for (const e of [-w, w]) b.quad([x + e, 0, RIDGE], [x + e, s * W, PLATE], [x + e, s * W, PLATE - d], [x + e, 0, RIDGE - d]); }
  for (const s of [1, -1]) { b.color(0x5d361c, K.beam); b.box(0, s * (W - .17), PLATE - .62, 2 * HX, .34, .7); }
  const under = (y) => { const a = Math.abs(y); return lift(y) - .8 - (a > 4.6 ? 1.35 * ((a - 4.6) / 2.1) ** 2.4 : 0); };
  for (let i = 0; i <= 11; i++) { const x = -HX + i * B, n = 28, w = .27; b.color(0x6f4a2e, K.beam); for (let k = 0; k < n; k++) { const a = -W + k * 2 * W / n, c = a + 2 * W / n; for (const e of [-w, w]) b.quad([x + e, a, under(a)], [x + e, c, under(c)], [x + e, c, lift(c)], [x + e, a, lift(a)]); b.quad([x - w, a, under(a)], [x + w, a, under(a)], [x + w, c, under(c)], [x - w, c, under(c)]); b.color(0xb08a4e, K.beam); for (const e of [-w - .05, w + .05]) b.quad([x + e, a, under(a)], [x + e, c, under(c)], [x + e, c, under(c) + .13], [x + e, a, under(a) + .13]); b.color(0x6f4a2e, K.beam); }
    b.color(0x94672f, K.brass); b.loft([[RIDGE - .7, .34], [RIDGE - .95, .3], [RIDGE - 1.2, .17], [RIDGE - 1.32, .02]].map(([z, r]) => Array.from({ length: 8 }, (_, k) => [x + r * 1.1 * Math.cos(k * tau / 8), r * Math.sin(k * tau / 8), z])), { close: true }); }
  // the two ends: an arch between the towers, and the great window behind it
  for (const s of [1, -1]) {
    const P = (u, z, d) => [s * (HX + d), u, z], O = { w: DY - .3, sill: .5, spr: 9.6, head: 12.1 }, f = rim(O, 1), Q = (u, z, d) => [s * (EX + d), u, z]; b.color(TAN, K.stone); b.quad(P(-W, 0, 0), P(-DY, 0, 0), P(-DY, 14.8, 0), P(-W, 14.8, 0)); b.quad(P(DY, 0, 0), P(W, 0, 0), P(W, 14.8, 0), P(DY, 14.8, 0));
    for (let i = 2; i < f.length - 1; i++) { const a = f[i - 1], c = f[i]; b.color(TAN, K.stone); b.quad(P(a[0], a[1], 0), P(c[0], c[1], 0), P(c[0], 14.8, 0), P(a[0], 14.8, 0)); b.quad(P(...a, 0), P(...c, 0), P(...c, EX - HX), P(...a, EX - HX)); } b.quad(P(-DY, 0, 0), P(-DY, 9.6, 0), P(-DY, 9.6, 5), P(-DY, 0, 5)); b.quad(P(DY, 0, 0), P(DY, 9.6, 0), P(DY, 9.6, 5), P(DY, 0, 5));
    for (const [w, d] of [[.1, .16], [.3, .1]]) { const g = f.map(([u, z]) => [u + Math.sign(u) * w, z + (z > 9.6 ? w : 0)]); b.color(0xcabda2, K.stone); for (let i = 1; i < g.length; i++) { const [a, c] = [g[i - 1], g[i]], m = (q) => [q[0] * (1 + .16 / DY), q[1] + (q[1] > 9.6 ? .16 : 0)]; b.quad(P(...a, -d), P(...c, -d), P(...m(c), -d), P(...m(a), -d)); b.quad(P(...a, -d), P(...c, -d), P(...c, 0), P(...a, 0)); b.quad(P(...m(a), -d), P(...m(c), -d), P(...m(c), 0), P(...m(a), 0)); } }
    open(Q, END, -DY, DY, OAK - .3, 12.6, .6, false); b.color(0xc2b69c, K.stone); for (let k = 1; k < 7; k++) { const u = (k / 7 * 2 - 1) * END.w; bar(Q, u - .07, u + .07, END.sill, END.spr + 1.2, .35, .6); } bar(Q, -END.w, END.w, END.bar - .1, END.bar + .1, .35, .6);
    b.color(0xffffff, K.panel); b.quad(Q(-DY, 0, -.12), Q(DY, 0, -.12), Q(DY, OAK, -.12), Q(-DY, OAK, -.12)); for (const e of [1, -1]) { b.quad([s * HX, e * (DY - .1), 0], [s * EX, e * (DY - .1), 0], [s * EX, e * (DY - .1), OAK], [s * HX, e * (DY - .1), OAK]); b.quad([s * (HX - .1), e * DY, 0], [s * (HX - .1), e * W, 0], [s * (HX - .1), e * W, OAK], [s * (HX - .1), e * DY, OAK]); }
    b.color(WOOD, K.oak); b.box(s * (EX - .2), 0, OAK - .02, .4, 2 * DY, .16); for (const e of [1, -1]) { b.box(s * (HX + 2.5), e * (DY - .16), OAK - .02, 5, .32, .16); b.box(s * (HX - .14), e * (DY + W) / 2, OAK - .02, .3, W - DY, .16); b.box(s * (HX - .12), e * DY, 0, .34, .34, OAK + .75); }
  }
  b.color(0xffffff, K.cork); b.quad([-EX, -W, 0], [EX, -W, 0], [EX, W, 0], [-EX, W, 0]);
  // the desk across from the entrance
  b.color(DARK, K.oak); b.box(0, -5.2, 0, 7.4, .55, 1.08); for (const e of [-1, 1]) b.box(e * 3.45, -6, 0, .5, 1.3, 1.08); b.color(WOOD, K.table); b.box(0, -5.2, 1.08, 7.7, .8, .06); b.color(WOOD, K.oak); for (let i = 0; i < 7; i++) b.box((i - 3) * 1.03, -4.9, .14, .8, .06, .8);
  return b;
}
function table() {       // 3.9 m long, its length along y, with a long brass lamp on two stems
  const b = new Builder(); b.color(0x8a6140, K.table); b.box(0, 0, .71, 1.36, 3.9, .065); b.color(DARK, K.oak); b.box(0, 0, .6, 1.1, 3.6, .11); for (const s of [1, -1]) { b.box(0, s * 1.25, .1, .62, .5, .5).box(0, s * 1.25, 0, 1, .62, .1); for (const e of [1, -1]) b.box(e * .3, s * 1.25, .1, .1, .56, .5); } b.box(0, 0, .16, .12, 2.1, .14);
  b.color(0xc79a48, K.brass); for (const s of [1, -1]) { b.tube([0, s * .75, .775], [0, s * .75, .8], .1, .085, 10, true); b.tube([0, s * .75, .8], [0, s * .75, 1.27], .017, .017, 6); b.tube([0, s * .75, .95], [0, s * .75, 1.0], .034, .034, 6); }
  b.color(0x8f8a76, K.brass); const n = 8, S = [-1.32, 1.32].map((y) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * Math.PI; return [Math.cos(t) * .16, y, 1.22 + Math.sin(t) * .13]; })); b.loft(S); b.color(0xffdf9e, K.glow); b.box(0, 0, 1.235, .1, 2.4, .02); b.color(0xe8dfc4, K.plain); b.box(.35, .1, .775, .1, .02, .13); return b;
}
function chair() {       // a captain's chair, facing +x
  const b = new Builder(); b.color(0x68452e, K.oak); const seat = Array.from({ length: 10 }, (_, i) => [.24 * Math.cos(i * tau / 10), .235 * Math.sin(i * tau / 10)]); b.prism(seat, .43, .47); for (const [x, y] of [[.17, .17], [.17, -.17], [-.17, .17], [-.17, -.17]]) b.tube([x, y, .43], [x * 1.45, y * 1.4, 0], .02, .016, 4); b.tube([.2, .2, .2], [.2, -.2, .2], .012, .012, 3); b.tube([-.2, .2, .2], [-.2, -.2, .2], .012, .012, 3);
  const arc = (t) => [-.04 - .25 * Math.cos(t), .29 * Math.sin(t)], n = 10; for (let i = 0; i < n; i++) { const t = -1.9 + i / (n - 1) * 3.8, [x, y] = arc(t); b.tube([x * .82, y * .8, .47], [x, y, .69], .011, .011, 3); }
  b.color(0x553522, K.oak); const S = Array.from({ length: 13 }, (_, i) => { const t = -2 + i / 3, [x, y] = arc(t), o = [x * 1.16, y * 1.13], h = .69, up = Math.abs(t) < 1.1 ? .12 : .035; return [[x * .92, y * .92, h], [...o, h], [...o, h + up], [x * .92, y * .92, h + up]]; }); b.loft(S, { close: true, flat: true }); return b;
}
function chandelier() {  // nine feet of iron with two rings of candles; z = 0 at the lower ring
  const b = new Builder(), hoop = (r, z, w, k = 24) => { for (let i = 0; i < k; i++) { const a = i * tau / k, c = (i + 1) * tau / k; b.tube([r * Math.cos(a), r * Math.sin(a), z], [r * Math.cos(c), r * Math.sin(c), z], w, w, 4); } }, at = (r, a, z) => [r * Math.cos(a), r * Math.sin(a), z]; b.color(0x2b2520, K.iron);
  hoop(.82, 0, .022); hoop(.8, -.13, .014); hoop(.44, .92, .02); hoop(.42, .82, .012); hoop(.2, 1.42, .016, 12); b.tube([0, 0, -.95], [0, 0, 2.0], .022, .022, 6); b.tube([0, 0, -1.12], [0, 0, -.9], .012, .07, 6); b.tube([0, 0, -.9], [0, 0, -.78], .07, .02, 6); for (const z of [.3, .7, 1.15, 1.6]) b.tube([0, 0, z], [0, 0, z + .09], .055, .055, 6);
  for (let i = 0; i < 12; i++) { const a = i * tau / 12; let q = at(.82, a, -.02); for (const [r, z] of [[.74, -.34], [.5, -.58], [.2, -.72], [.03, -.86]]) { const c = at(r, a, z); b.tube(q, c, .012, .012, 3); q = c; } b.tube(at(.82, a + .13, -.13), at(.86, a + .13, .14), .012, .004, 3); }
  for (let i = 0; i < 6; i++) { const a = i * tau / 6; let q = at(.03, a, .18); for (const [r, z] of [[.35, .3], [.62, .16], [.82, 0]]) { const c = at(r, a, z); b.tube(q, c, .012, .012, 3); q = c; } q = at(.03, a, 1.08); for (const [r, z] of [[.24, 1.14], [.44, .92]]) { const c = at(r, a, z); b.tube(q, c, .01, .01, 3); q = c; } }
  for (const [n, r, z] of CANDLES) for (let i = 0; i < n; i++) { const p = at(r, (i + .5) * tau / n, z); b.color(0x2b2520, K.iron); b.tube([p[0], p[1], p[2]], [p[0], p[1], p[2] + .03], .035, .05, 6); b.color(0xf2e6c4, K.plain); b.tube([p[0], p[1], p[2] + .03], [p[0], p[1], p[2] + .17], .017, .017, 5); b.color(0xffd890, K.glow); b.tube([p[0], p[1], p[2] + .17], [p[0], p[1], p[2] + .24], .018, .002, 5); }
  b.color(0x2b2520, K.iron); b.tube([0, 0, 2], [0, 0, 5.4], .012, .012, 4); return b;
}
const CANDLES = [[12, .86, .02], [8, .47, .94], [4, .2, 1.44]], LAMPS = []; for (let i = 0; i <= 11; i++) for (const s of [1, -1]) LAMPS.push([-HX + (i === 0 ? .35 : i === 11 ? 10.65 : i) * B, s * 4.35, 8.25]);

// ---- light ----
const LIGHT = /* glsl */`
const float B = ${B}, HX = ${HX}, EX = ${EX}, W = ${W}, DY = ${DY}, RIDGE = ${RIDGE}, PLATE = ${PLATE};
uniform vec3 uOrigin, uDay, uSunIn, uWarm; uniform float uEv; float uTall = 1.;
float bow(float t){ return .8 * sqrt(max(0., 1. - t * t)) + .2 * (1. - abs(t)); }
// How much of a window is open at (u, z), softened by e: the shape of the arch, the bars between its n lights, the transom.
float pane(vec2 q, float w, float sill, float spr, float head, float bar, float n, float e){
  float ez = e * uTall, t = clamp(q.x / w, -1., 1.), top = spr + (head - spr) * bow(t), m = smoothstep(-e, e, w - abs(q.x)) * smoothstep(-ez, ez, q.y - sill) * smoothstep(-ez, ez, top - q.y); float L = 2. * w / n, c = abs(fract((q.x + w) / L) - .5) * L, k = .13 / L;
  return m * mix(smoothstep(-e, e, L * .5 - .09 - c), 1. - k, smoothstep(.1, .5, e)) * mix(1. - smoothstep(.1 + e, .1 - e, abs(q.y - bar)), .95, smoothstep(.1, .5, e)); }
float side(vec3 h, float s, float e){ if (abs(h.x) > HX) return 0.; float i = floor(h.x / B + .5); if (s < 0. && abs(i) < ${BLIND + .5}) return 0.; return pane(vec2(h.x - i * B, h.z), ${WW}, ${SILL.toFixed(1)}, ${SPR}, ${HEAD}, ${SIDE.bar}, 4., e); }
float tail(vec3 h, float e){ return pane(vec2(h.y, h.z), ${END.w}, ${END.sill}, ${END.spr}, ${END.head}, ${END.bar}, 7., e); }
// Light from a long row of windows on one side, exact for a strip without ends.
float strip(vec2 n, vec2 a, vec2 b){ float m = length(n); if (m < .02) return 0.; n /= m; a = normalize(a); b = normalize(b); float sa = n.x * a.y - n.y * a.x, sb = n.x * b.y - n.y * b.x; if (dot(n, a) < 0.) sa = sign(sa); if (dot(n, b) < 0.) sb = sign(sb); return .5 * abs(sb - sa) * m; }
vec3 daylight(vec3 p, vec3 n){
  float south = 1. - .72 * smoothstep(17., 11., abs(p.x)); vec2 q = p.yz; float e = 0.; e += strip(n.yz, vec2(W, 6.2) - q, vec2(W, 11.8) - q) * .5 * smoothstep(-.02, .3, W - p.y) + strip(n.yz, vec2(-W, 6.2) - q, vec2(-W, 11.8) - q) * .5 * south * smoothstep(-.02, .3, W + p.y); e *= 1. - .55 * smoothstep(HX - 4., EX, abs(p.x));
  for (int i = 0; i < 2; i++) { vec3 l = vec3(i == 0 ? EX : -EX, 0., 8.) - p; float d2 = dot(l, l) + 9.; l /= sqrt(d2); e += max(dot(n, l) * .8 + .2, 0.) * abs(l.x) * 34. / (3.14 * d2 + 34.); } return uDay * e * .8; }
vec3 lamplight(vec3 p, vec3 n){
  float e = 0.; for (int s = -1; s < 2; s += 2) { vec2 l = vec2(float(s) * 4.35, 8.9) - p.yz; float d = length(l); e += max(dot(n.yz, l / d) * .75 + .25, 0.) / (d + .9); } return uWarm * e * 1.5 * (.94 + .06 * cos(p.x / B * 6.2832)); }
vec3 bounce(vec3 p, vec3 n){ float up = n.z * .5 + .5; vec3 f = mix(vec3(.30, .19, .10), vec3(.40, .36, .30), up); return (uDay * .30 + uWarm * .2) * f * (.7 + .3 * smoothstep(0., 5., p.z)); }
// The sun through the glass: follow the ray back to the wall it came through.
vec3 sunlight(vec3 p, vec3 n){
  float c = dot(n, uSun); if (c <= 0. || uSunIn.r <= 0.) return vec3(0); float t = 1e9, m = 0.; vec3 h; if (abs(uSun.y) > .02) { t = (sign(uSun.y) * (W + .75) - p.y) / uSun.y; h = p + uSun * t; if (t > .1 && abs(h.x) < HX) { float g = t - .75 / abs(uSun.y); vec3 f = p + uSun * g; m = side(h, sign(uSun.y), .02 + t * .012) * step(${SILL - .5}, f.z) * smoothstep(${HEAD + .4}, ${HEAD}, f.z); if (abs(p.x) > HX && abs(p.y + uSun.y * (HX - abs(p.x)) / uSun.x * sign(p.x)) > DY) m = 0.; } }
  if (abs(uSun.x) > .02) { float u = (sign(uSun.x) * EX - p.x) / uSun.x; h = p + uSun * u; if (u > .1 && abs(h.y) < DY) m = max(m, tail(h, .02 + u * .012) * (u < t ? 1. : 0.)); } return uSunIn * c * m; }
// What a polished surface shows from o in direction d, blurred the more the further away it is.
vec3 seen(vec3 o, vec3 d, float rough){
  vec3 q = vec3((sign(d.x) * EX - o.x) / d.x, (sign(d.y) * W - o.y) / d.y, (13.4 - o.z) / max(d.z, 1e-3)); if (d.z < 0.) q.z = 1e9; float t = min(q.x, q.y), over = smoothstep(-.16, .16, (t - q.z) / t); t = min(t, q.z * 1.2); vec3 h = o + d * t; float e = .06 + t * rough; uTall = rough > .045 && rough < .055 ? 5. : 1.; vec3 oak = vec3(.17, .09, .05), stone = vec3(.68, .6, .47);
  vec3 top = vec3(.13, .085, .045) * (uDay * .3 + uWarm * .32); if (over > .995) return top; float g; vec3 n; if (q.y < q.x) { g = side(h, sign(d.y), e); n = vec3(0., -sign(d.y), 0.); } else { g = tail(h, e); n = vec3(-sign(d.x), 0., 0.); stone *= mix(1., .6, smoothstep(DY - e, DY + e, abs(h.y))); }
  vec3 a = mix(oak, stone, smoothstep(4.27 - e, 4.27 + e, h.z)); vec3 c = a * (daylight(h, n) + lamplight(h, n) + bounce(h, n)); return mix(mix(c, uDay * 1.15, g), top, over); }
vec3 tone(vec3 c){ c *= uEv; c = clamp((c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14), 0., 1.); c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, .86); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
`;
const VS = (inst) => /* glsl */`in vec3 position; in vec3 nrm; in vec4 col; ${inst ? "in mat4 instanceMatrix;" : ""} uniform vec3 uOrigin; out vec3 vP, vN, vL, vC; flat out float vK;
void main(){ mat4 m = ${inst ? "instanceMatrix" : "mat4(1.)"}; vec4 p = m * vec4(position, 1.); vP = p.xyz; vL = position; vN = mat3(m) * nrm; vC = pow(col.rgb / 255., vec3(2.2)); vK = floor(col.w + .5); gl_Position = project(p.xyz + uOrigin - cameraPosition); }`;
const FS = /* glsl */`in vec3 vP, vN, vL, vC; flat in float vK; uniform sampler2D uOak, uCeil, uWin; ${LIGHT}
float n2(vec2 p){ return texture(uNoise, p).r; }
// The shade under and beside the tables, on the floor.
float under(vec2 p){ float far = smoothstep(5.9, 5.3, abs(p.x)) + smoothstep(29.6, 30.2, abs(p.x)); vec2 q = vec2((fract(p.x / ${STEP}) - .5) * ${STEP}, abs(p.y) - 3.35), d = abs(q) - vec2(.68, 1.95); float s = length(max(d, 0.)) + min(max(d.x, d.y), 0.); return mix(mix(.34, 1., smoothstep(-.55, .5, s)), 1., far); }
void main(){
  vec3 p = vP, V = normalize(cameraPosition - uOrigin - p), N = normalize(vN); if (dot(N, V) < 0.) N = -N; float k = vK, f = length(fwidth(p)), gl = 0., ao = 1.; vec3 a = vC, em = vec3(0); vec2 u = abs(N.y) > .6 ? p.xz : abs(N.x) > .6 ? p.yz : p.xy;
  if (k == 1.) { vec2 q = u / vec2(.98, .46); float r = floor(q.y); q.x += .5 * mod(r, 2.) + .27 * hash(vec2(r, 5.)); vec2 e = abs(fract(q) - .5) * vec2(.98, .46); float h = hash(floor(q) + 3.), j = max(smoothstep(.013 + f, .004, .49 - e.x), smoothstep(.013 + f, .004, .23 - e.y)), fd = 1. - smoothstep(.1, .4, f); a *= mix(1., (.93 + .13 * h) * (1. - .16 * j), fd) * (.92 + .16 * n2(u * .21)); a = mix(a, a * vec3(1.02, .94, .82), step(.76, fract(h * 13.)) * .8 * fd); }
  else if (k == 2. || k == 10. || k == 11.) { vec2 g = abs(N.z) > .6 ? (k == 11. ? vL.yx : p.xy) : u.yx; if (k == 2. && abs(N.z) <= .6) g = u.yx; a *= .78 + .3 * n2(g * vec2(.05, .9)) + .2 * n2(g * vec2(.11, 3.1)); gl = k == 11. ? .5 : .16;
    if (k == 10.) { float s = abs(N.x) > .6 ? p.y : abs(N.y) > .6 ? p.x : p.y; float r = abs(sin(s * 9.4)) * .5 + .5 * sin(s * 18.8 + p.z * 14.) * cos(p.z * 11.), fd = 1. - smoothstep(.03, .16, f); a = mix(a, vec3(.34, .22, .08), smoothstep(.35, .7, r) * .5 * fd + .12 * (1. - fd)); a *= mix(1., .7 + .5 * r, fd * .6); } }
  else if (k == 3.) { vec2 q; vec2 dx, dy; if (abs(N.y) > .6 && abs(p.x) < HX) { float i = floor(p.x / B + .5), door = p.y > 0. ? mod(abs(i) + 1., 2.) : mod(abs(i), 2.); vec2 w = vec2(p.x / B + .5, 1. - p.z / 4.27); dx = dFdx(w); dy = dFdy(w); q = vec2(fract(w.x), w.y); q = i == 0. && p.y > 0. ? vec2(q.x * .5, (776. + 760. * (1. - p.z / 6.2)) / 1536.) : vec2((q.x + door) * .5, q.y * 760. / 1536.); }
    else { float s = abs(N.x) > .6 ? p.y : p.x; vec2 w = vec2(s / 8.7 + .5, 1. - p.z / 4.27); dx = dFdx(w); dy = dFdy(w); q = vec2(.5 + .5 * clamp(fract(w.x), .002, .998), (776. + 758. * w.y) / 1536.); }
    q.y = 1. - q.y; vec2 s = vec2(.5, -.5); a = lin(textureGrad(uOak, q, dx * s, dy * s).rgb) * vec3(1.42, 1.5, 1.55); gl = .14; float z = p.z; em = a * vec3(1., .7, .36) * uWarm.r * .8 * smoothstep(1.2, 2.3, z) * smoothstep(2.5, 2.35, z); ao = .72 + .28 * smoothstep(0., 1.6, z); }
  else if (k == 4.) { vec2 w = vec2((p.x + HX) / B * 4., p.y / W * 4.), c = floor(w), q = fract(w); float t = step(.93, hash(c + 9.)) ; vec2 s = vec2(.5, 1.); a = lin(textureGrad(uCeil, vec2((q.x + t) * .5, q.y), dFdx(w) * s, dFdy(w) * s).rgb) * (.85 + .3 * hash(c)); a = mix(vec3(dot(a, vec3(.33))), a, .72) * vec3(1.25, 1.15, 1.02); ao = .75 + .25 * smoothstep(.0, .22, min(min(q.x, 1. - q.x), min(q.y, 1. - q.y))); }
  else if (k == 5.) { vec2 q; if (abs(N.y) > .6) { float i = floor(p.x / B + .5); q = vec2((p.x - i * B) / ${2 * WW} + .5, (p.z - ${SILL.toFixed(1)}) / ${(HEAD - SILL).toFixed(3)}); vec2 dx = dFdx(q), dy = dFdy(q); q.x = clamp(q.x, .002, .998); a = textureGrad(uWin, vec2((q.x + step(.5, hash(vec2(i, sign(p.y))))) * .25, q.y), dx * vec2(.25, 1.), dy * vec2(.25, 1.)).rgb; }
    else { q = vec2(p.y / ${2 * END.w} + .5, (p.z - ${END.sill}) / ${(END.head - END.sill).toFixed(3)}); a = texture(uWin, vec2(.5 + q.x * .5, q.y)).rgb; }
    a = lin(a); vec3 o = uDay * (.5 + .2 * smoothstep(5., 12., p.z)) * (.88 + .2 * n2(p.xz * .05 + p.y * .03)); o += uSunIn * .16 * step(0., dot(uSun, -N)); outC = vec4(tone(a * o + a * uWarm * .03), 1.); return; }
  else if (k == 6.) { vec2 q = p.xy / .92; float h = hash(floor(q)), g = n2(p.xy * 2.3), g2 = n2(p.xy * 7.); vec2 e = abs(fract(q) - .5); a = vec3(.37, .212, .092) * (.84 + .2 * h) * (.8 + .22 * g + .18 * g2); a *= 1. - .16 * smoothstep(.49, .5, max(e.x, e.y)) * (1. - smoothstep(.01, .05, f)); ao = under(p.xy) * (.7 + .3 * smoothstep(0., .8, W - abs(p.y))); gl = .75; }
  else if (k == 7.) { gl = 1.; } else if (k == 8.) { outC = vec4(tone(vC * uWarm * 7. + vC * .3), 1.); return; } else if (k == 9.) { gl = .3; }
  if (k == 11. && N.z > .6) { float d = length(vL.xy * vec2(1., .32)); em = a * vec3(1., .72, .4) * uWarm.r * 1.5 * exp(-d * d * 3.2); gl = .6; } if (k == 2. && p.z < .75) ao *= .55 + .6 * p.z;
  vec3 c = a * (daylight(p, N) * ao + lamplight(p, N) * ao + bounce(p, N) * ao + sunlight(p, N) * mix(1., ao, .6)) + em;
  if (gl > 0.) { vec3 r = reflect(-V, N); r += step(abs(r), vec3(1e-3)) * 1e-3; float F = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.), ro = k == 6. ? .05 : k == 7. ? .03 : .08; vec3 s = seen(p, r, ro); if (k == 7.) c = c * .5 + vC * 1.1 * s; else c += s * F * gl * mix(1., ao, .7); }
  outC = vec4(tone(c), 1.); }`;
const GLOW = [/* glsl */`in vec3 position; in vec2 uv; out vec2 vU; uniform vec3 uOrigin; void main(){ vec4 v = vec4(mat3(viewMatrix) * (position + uOrigin - cameraPosition), 1.); float d = -v.z; v.xy += uv * (.2 + d * .004); vU = uv; gl_Position = projectionMatrix * v; }`, /* glsl */`in vec2 vU; uniform vec3 uWarm; void main(){ float d = dot(vU, vU); if (d > 1.) discard; float g = pow(1. - d, 3.); outC = vec4(vec3(1., .74, .38) * uWarm.r * (.34 * g + .8 * pow(1. - d, 24.)), 1.); }`];

export function readingRoom(R, floor) {
  const o = new T.Vector3(ROOM.x, ROOM.y, floor), un = { uOrigin: { value: o }, uDay: { value: new T.Vector3() }, uSunIn: { value: new T.Vector3() }, uWarm: { value: new T.Vector3(1, .74, .42) }, uEv: { value: 1 }, uOak: { value: panelling() }, uCeil: { value: ceiling() }, uWin: { value: windows() } }, scene = new T.Scene(), one = mat(VS(false), FS, un, { side: T.DoubleSide }), many = mat(VS(true), FS, un, { side: T.DoubleSide });
  for (const k of ["uOak", "uCeil", "uWin"]) un[k].value.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); un.uCeil.value.wrapT = T.RepeatWrapping;
  const add = (m) => { m.frustumCulled = false; scene.add(m); return m; }, crowd = (b, L) => { const g = b.geo(), m = new T.InstancedMesh(g, many, L.length), q = new T.Matrix4(); L.forEach(([x, y, z, a], i) => m.setMatrixAt(i, q.makeRotationZ(a || 0).setPosition(x, y, z || 0))); return add(m); };
  add(new T.Mesh(shell().geo(), one)); crowd(table(), TABLES); crowd(chandelier(), LAMPS); const r = rng(3), seats = []; for (const [x, y] of TABLES) for (const s of [1, -1]) for (const k of [-1.2, 0, 1.2]) seats.push([x + s * (.86 + r() * .16), y + k + (r() - .5) * .16, 0, (s > 0 ? Math.PI : 0) + (r() - .5) * .5]); crowd(chair(), seats);
  const P = [], Q = [], I = []; for (const [x, y, z] of LAMPS) for (const [n, c, h] of CANDLES) for (let i = 0; i < n; i++) { const a = (i + .5) * tau / n, s = P.length / 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(x + c * Math.cos(a), y + c * Math.sin(a), z + h + .2); Q.push(u, v); } I.push(s, s + 1, s + 2, s, s + 2, s + 3); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(Q, 2)); g.setIndex(I); const halo = add(new T.Mesh(g, mat(...GLOW, un, { transparent: true, depthWrite: false, blending: T.AdditiveBlending }))); halo.renderOrder = 5;
  // Where one can stand: not in the tables or the desk, and in the narrower bay under the great windows.
  const free = (x, y) => { const u = Math.abs(x -= o.x), v = Math.abs(y -= o.y); if (u > EX - .5 || v > (u > HX - .2 ? DY - .3 : W - .42)) return false; if (y < -4.7 && u < 4) return false; return !TABLES.some(([a, c]) => Math.abs(x - a) < .68 && Math.abs(y - c) < 1.95); };
  const ground = { at: () => floor, hill: () => floor, roof: () => floor, step: (x, y) => free(x, y) ? floor : null, top: () => floor, trees: () => [], way: () => null, cell: () => true };
  return {
    scene, ground, floor, name: "Law Library reading room", start: { p: [o.x - 26.5, o.y, floor + 1.68], yaw: Math.PI / 2, pitch: .12 },
    has: (x, y, z) => Math.abs(x - o.x) < EX && Math.abs(y - o.y) < W && z > floor - .5 && z < floor + 14,
    keep(p) { p.x = clamp(p.x, o.x - EX + .6, o.x + EX - .6); const w = Math.abs(p.x - o.x) > HX - .3 ? DY - .4 : W - .5; p.y = clamp(p.y, o.y - w, o.y + w); p.z = clamp(p.z, floor + .5, floor + 11.8); },
    // The windows follow the sky outside: bright by day, warm when the sun is low, nearly black at night, when the candles take over.
    light(sun) { const d = clamp((sun.z + .12) / .5, 0, 1) ** .8, low = clamp(1 - sun.z / .35, 0, 1), up = clamp(sun.z / .12, 0, 1); un.uDay.value.set(1.5 * (1 + .12 * low), 1.68 * (1 - .04 * low), 1.76 * (1 - .22 * low)).multiplyScalar(.012 + d); un.uSunIn.value.set(7.5, 6.6 - 1.5 * low, 5.4 - 2.6 * low).multiplyScalar(up); const e = 1 - .45 * d; un.uWarm.value.set(e, e * .72, e * .4); un.uEv.value = 1.05 + .75 * (1 - d); },
  };
}
