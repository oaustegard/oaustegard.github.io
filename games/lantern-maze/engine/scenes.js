// Vendored from oaustegard/experiments reciprocal-hrc-wgsl/web/scenes.js at 21677b0; edit it there, not here.
// scenes.js: scenes as lists of signed-distance shapes, rebuilt every frame from the time t (seconds) and an
// optional hero position (the pointer, in Move mode). Coordinates run 0..1 across the square, y down.
//
// A shape's material is an emission (radiance, linear RGB) and an absorption sigma per scene unit (RGB): the
// engine turns sigma into each half-pixel's transmittance exp(-sigma / 2N), so glass looks the same at every grid
// size. Walls and lights use sigma = 1e9 (opaque).

export const TAU = Math.PI * 2;
export const PAINT_N = 512;
const OPAQUE = [1e9, 1e9, 1e9];
const TYPE = { circle: 0, box: 1, ring: 2, seg: 3, wedge: 4, star: 5 };
const BLEND = { over: 0, add: 1, filter: 2, cut: 3, glow: 4 };

export const wall = () => ({ e: [0, 0, 0], s: OPAQUE });
// a lamp is opaque. A transparent glow would not shadow other lamps, but this method counts emission per cell
// crossed, not per distance, so a glow shows an X of brighter diagonals and axes
export const lamp = (rgb, k = 1) => ({ e: rgb.map((c) => c * k), s: OPAQUE });
// coloured glass passing `rgb` of the light through `depth` scene units of it
export const glass = (rgb, depth = 0.05) => ({ e: [0, 0, 0], s: rgb.map((t) => -Math.log(Math.max(t, 1e-4)) / depth) });

const S = (type, geo, mat, blend = "over") => mat.glow
  // emission per scene unit, so a chord through the middle (2r) adds up to k
  ? { type: TYPE[type], blend: BLEND.glow, ...geo, e: mat.e.map((v) => v / (2 * geo.p1)), s: mat.s }
  : { type: TYPE[type], blend: BLEND[blend], ...geo, ...mat };
export const circle = (x, y, r, mat, blend) => S("circle", { x, y, p1: r }, mat, blend);
export const box = (x, y, w, h, mat, { rot = 0, round = 0, blend } = {}) => S("box", { x, y, p1: w / 2, p2: h / 2, p3: round, rot }, mat, blend);
export const ring = (x, y, r, thick, mat, { start = 0, span = 0, rot = 0, blend } = {}) => S("ring", { x, y, p1: r, p2: thick / 2, p3: start, p4: span, rot }, mat, blend);
export const seg = (x0, y0, x1, y1, thick, mat, blend) => S("seg", { x: x0, y: y0, p1: x1, p2: y1, p3: thick / 2 }, mat, blend);
export const wedge = (x, y, r0, r1, start, span, mat, { rot = 0, blend } = {}) => S("wedge", { x, y, p1: r0, p2: r1, p3: start, p4: span, rot }, mat, blend);
export const star = (x, y, r, points, sharp, mat, { rot = 0, blend } = {}) => S("star", { x, y, p1: r, p2: 0, p3: points, p4: sharp, rot }, mat, blend);

// a: type, blend, rot, -   b: x, y, p1, p2   c: emission rgb, p3   d: sigma rgb, p4
export function encodeShapes(list, max = 512) {
  const n = Math.min(list.length, max);
  const f = new Float32Array(Math.max(1, n) * 16);
  for (let i = 0; i < n; i++) {
    const s = list[i], o = i * 16;
    f.set([s.type, s.blend, s.rot || 0, 0, s.x || 0, s.y || 0, s.p1 || 0, s.p2 || 0,
      s.e[0], s.e[1], s.e[2], s.p3 || 0, s.s[0], s.s[1], s.s[2], s.p4 || 0], o);
  }
  return { data: f, count: n };
}

const hsl = (h, s = 1, l = 0.5) => {
  const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
};
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------------------------------------- the scenes

export const SCENES = [
  {
    id: "rose", name: "Rose window", exposure: 0.28, animated: true,
    blurb: "A lamp inside a ring of coloured glass panes separated by lead: each pane throws its own colour outward, and the lead throws spokes of shadow.",
    shapes(t, hero) {
      const out = [], c = 0.5, n = 12, spin = t * 0.08;
      const jewels = [[0.95, 0.25, 0.25], [0.95, 0.7, 0.2], [0.3, 0.85, 0.35], [0.25, 0.55, 1], [0.75, 0.35, 1], [1, 0.45, 0.7]];
      for (let i = 0; i < n; i++) {
        const a0 = spin + (i * TAU) / n;
        out.push(wedge(c, c, 0.105, 0.19, a0, TAU / n, glass(jewels[i % jewels.length], 0.05)));
      }
      for (let i = 0; i < n; i++) {
        const a = spin + (i * TAU) / n;
        out.push(seg(c + 0.105 * Math.cos(a), c + 0.105 * Math.sin(a), c + 0.19 * Math.cos(a), c + 0.19 * Math.sin(a), 0.007, wall()));
      }
      for (let i = 0; i < 6; i++) {             // tracery in the inner ring
        const a = -spin * 1.5 + (i * TAU) / 6;
        out.push(circle(c + 0.068 * Math.cos(a), c + 0.068 * Math.sin(a), 0.012, wall()));
      }
      const h = hero || { x: c, y: c };
      out.push(circle(h.x, h.y, 0.026, lamp([1, 0.93, 0.82], 60)));
      return out;
    },
  },
  {
    id: "stage", name: "Three spotlights", exposure: 0.08, animated: true,
    blurb: "A red, a green and a blue lamp light the same pillars. Where one lamp is blocked you see the mix of the other two: cyan, magenta and yellow shadows; drag to move the big pillar.",
    shapes(t, hero) {
      const out = [];
      const lamps = [[0.2, [1, 0.12, 0.08]], [0.5, [0.1, 1, 0.2]], [0.8, [0.15, 0.3, 1]]];
      for (const [x, rgb] of lamps) out.push(circle(x, 0.035, 0.014, lamp(rgb, 120)));
      const h = hero || { x: 0.5 + 0.12 * Math.sin(t * 0.5), y: 0.42 };
      out.push(circle(h.x, h.y, 0.055, wall()));
      out.push(circle(0.3, 0.62, 0.022, wall()));
      out.push(circle(0.7, 0.6, 0.03, wall()));
      out.push(box(0.5, 0.74, 0.02, 0.09, wall(), { rot: 0.3 * Math.sin(t * 0.7) }));
      return out;
    },
  },
  {
    id: "obscura", name: "Camera obscura", exposure: 0.5, animated: true,
    blurb: "Three lamps on the left shine through one small hole in a wall. Their beams cross in the hole and land upside down on the back wall, red at the bottom and blue at the top: a pinhole camera. Drag to move the green lamp.",
    shapes(t, hero) {
      const out = [];
      out.push(circle(0.06, 0.3 + 0.05 * Math.sin(t * 0.6), 0.03, lamp([1, 0.12, 0.08], 40)));
      const g = hero || { x: 0.09, y: 0.5 };
      out.push(circle(g.x, g.y, 0.03, lamp([0.12, 1, 0.2], 40)));
      out.push(circle(0.06, 0.7 - 0.05 * Math.sin(t * 0.6), 0.03, lamp([0.12, 0.3, 1], 40)));
      const hole = 0.02, x = 0.25;
      out.push(box(x, (0.5 - hole / 2) / 2, 0.008, 0.5 - hole / 2, wall()));
      out.push(box(x, 1 - (0.5 - hole / 2) / 2, 0.008, 0.5 - hole / 2, wall()));
      out.push(box(0.97, 0.5, 0.02, 0.94, wall()));
      return out;
    },
  },
  {
    id: "lighthouse", name: "Lighthouse", exposure: 0.45, animated: true,
    blurb: "A lamp in a turning shade with three slots, one of them glazed amber. The beams sweep across a field of rocks, each casting a long shadow.",
    shapes(t, hero) {
      const out = [], c = 0.5, a = t * 0.35;
      const R = rng(7);
      for (let i = 0; i < 26; i++) {
        const r = 0.17 + 0.33 * R(), th = R() * TAU;
        const x = c + r * Math.cos(th), y = c + r * Math.sin(th);
        if (x < 0.03 || x > 0.97 || y < 0.03 || y > 0.97) continue;
        out.push(circle(x, y, 0.006 + 0.014 * R(), wall()));
      }
      for (let k = 0; k < 3; k++) {
        const s = a + (k * TAU) / 3;
        out.push(ring(c, c, 0.085, 0.018, wall(), { start: s + 0.16, span: TAU / 3 - 0.32 }));
        if (k === 1) out.push(wedge(c, c, 0.076, 0.094, s - 0.17, 0.34, glass([1, 0.55, 0.1], 0.02)));
      }
      const h = hero || { x: c, y: c };
      out.push(circle(h.x, h.y, 0.035, lamp([1, 0.95, 0.85], 55)));
      return out;
    },
  },
  {
    id: "filters", name: "Colour filters", exposure: 0.2, animated: true,
    blurb: "White light from one lamp through overlapping cyan, magenta and yellow filters. Each filter takes out one primary, so the overlaps pass blue, red and green, and the light leaves as a full colour wheel.",
    shapes(t, hero) {
      const out = [];
      const L = hero || { x: 0.5, y: 0.035 };
      out.push(circle(L.x, L.y, 0.02, lamp([1, 1, 1], 70)));
      const cols = [[0.04, 1, 1], [1, 0.04, 1], [1, 1, 0.04], [0.04, 1, 1]];
      const bob = 0.01 * Math.sin(t * 0.5);
      cols.forEach((rgb, i) => {
        const x = 0.5 + (i - 1.5) * 0.105;
        out.push(circle(x, 0.24 + (i % 2 ? bob : -bob), 0.075, glass(rgb, 0.03)));
      });
      out.push(box(0.5, 0.975, 1, 0.03, wall()));
      return out;
    },
  },
  {
    id: "orrery", name: "Two suns", exposure: 0.02, animated: true,
    blurb: "A warm sun and a cool sun, with planets and moons orbiting between them. Every body casts two shadows, each tinted by the other sun.",
    shapes(t, hero) {
      const out = [];
      const s1 = { x: 0.5 + 0.17 * Math.cos(t * 0.2), y: 0.5 + 0.17 * Math.sin(t * 0.2) };
      const s2 = hero || { x: 0.5 - 0.17 * Math.cos(t * 0.2), y: 0.5 - 0.17 * Math.sin(t * 0.2) };
      out.push(circle(s1.x, s1.y, 0.022, lamp([1, 0.55, 0.2], 60)));
      out.push(circle(s2.x, s2.y, 0.018, lamp([0.3, 0.55, 1], 80)));
      const planets = [[0.33, 0.021, 0.5, 0], [0.4, 0.03, -0.31, 2], [0.26, 0.013, 0.9, 4]];
      for (const [r, pr, w, ph] of planets) {
        const x = 0.5 + r * Math.cos(t * w + ph), y = 0.5 + r * Math.sin(t * w + ph);
        out.push(circle(x, y, pr, wall()));
        out.push(circle(x + 0.055 * Math.cos(t * 2.2 * Math.sign(w) + ph), y + 0.055 * Math.sin(t * 2.2 * Math.sign(w) + ph), pr * 0.35, wall()));
      }
      return out;
    },
  },
  {
    id: "forest", name: "Forest", exposure: 0.47, animated: true,
    blurb: "A lamp wanders through a grid of trunks. The gaps line up into corridors of light that open and close as it moves.",
    shapes(t, hero) {
      const out = [];
      const k = 11, R = rng(3);
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
        const x = (i + 0.5 + (j % 2) * 0.5) / k, y = (j + 0.5) / k;
        if (x > 0.98) continue;
        out.push(circle(x + 0.01 * (R() - 0.5), y + 0.01 * (R() - 0.5), 0.011 + 0.005 * R(), wall()));
      }
      const h = hero || { x: 0.5 + 0.3 * Math.sin(t * 0.23), y: 0.5 + 0.27 * Math.sin(t * 0.31 + 1) };
      out.push(circle(h.x, h.y, 0.016, lamp([1, 0.85, 0.6], 70)));
      return out;
    },
  },
  {
    id: "blinds", name: "Venetian blinds", exposure: 0.3, animated: true,
    blurb: "A low sun shines through a column of turning slats. As they close, the stripes of light thin out and swing across the floor.",
    shapes(t, hero) {
      const sun = hero || { x: 0.035, y: 0.18 };
      const out = [circle(sun.x, sun.y, 0.03, lamp([1, 0.88, 0.7], 60))];
      const ang = 0.55 * Math.sin(t * 0.35) + 0.25;
      const n = 13;
      for (let i = 0; i < n; i++) out.push(box(0.15, (i + 0.5) / n, 0.007, 0.05, wall(), { rot: ang + Math.PI / 2 }));
      out.push(circle(0.72, 0.62, 0.05, glass([0.2, 0.6, 1], 0.06)));
      out.push(star(0.62, 0.85, 0.045, 5, 2.6, glass([1, 0.45, 0.15], 0.05), { rot: -t * 0.15 }));
      return out;
    },
  },
  {
    id: "kaleido", name: "Kaleidoscope", exposure: 0.15, animated: true,
    blurb: "Six copies of a few glass shards and walls turning around a white lamp: the colours fan out into a six-fold mandala.",
    shapes(t, hero) {
      const out = [], c = 0.5, R = rng(19), k = 6;
      const parts = [];
      for (let i = 0; i < 5; i++) parts.push({ r: 0.07 + 0.22 * R(), a: R() * TAU / k, w: 0.02 + 0.05 * R(), h: 0.01 + 0.03 * R(), rot: R() * TAU, col: hsl(i / 4 * 0.8, 1, 0.45), solid: i === 4 });
      const spin = t * 0.1;
      for (let j = 0; j < k; j++) for (const p of parts) {
        const a = p.a + spin + (j * TAU) / k, x = c + p.r * Math.cos(a), y = c + p.r * Math.sin(a);
        out.push(box(x, y, p.w, p.h, p.solid ? wall() : glass(p.col.map((v) => 0.03 + 0.97 * v), 0.02), { rot: p.rot + a, round: 0.004 }));
      }
      const h = hero || { x: c, y: c };
      out.push(circle(h.x, h.y, 0.018, lamp([1, 1, 1], 100)));
      return out;
    },
  },
  {
    id: "maze", name: "Maze", exposure: 0.60, animated: false, paint: "maze",
    blurb: "Lamps in the corridors of a maze, with light turning no corners: every lit cell has a straight line of sight to a lamp. Drag a lamp, or paint new walls.",
    shapes(t, hero) {
      const out = [];
      const c = (i) => (i + 0.5) / 10;
      out.push(circle(c(5), c(5), 0.016, lamp([1, 0.8, 0.45], 80)));
      out.push(circle(c(1), c(8), 0.016, lamp([0.3, 0.6, 1], 80)));
      out.push(circle(c(8), c(2), 0.016, lamp([1, 0.3, 0.5], 80)));
      const h = hero || { x: c(2), y: c(2) };
      out.push(circle(h.x, h.y, 0.016, lamp([0.4, 1, 0.5], 80)));
      return out;
    },
  },
  {
    id: "blank", name: "Blank", exposure: 0.1, animated: false,
    blurb: "One lamp and nothing else: paint walls, lamps and glass, then drag the lamp around.",
    shapes(t, hero) {
      const h = hero || { x: 0.5, y: 0.5 };
      return [circle(h.x, h.y, 0.02, lamp([1, 0.95, 0.9], 60))];
    },
  },
];

// paint layers some scenes start from, at PAINT_N x PAINT_N: emission+coverage and sigma per texel
export function initialPaint(kind, pe, ps) {
  pe.fill(0); ps.fill(0);
  if (kind !== "maze") return;
  const n = 10, cell = PAINT_N / n, R = rng(5);
  const seen = new Uint8Array(n * n), walls = [];
  // walls[i] bit 1: wall to the east, bit 2: wall to the south
  for (let i = 0; i < n * n; i++) walls.push(3);
  const stack = [[0, 0]]; seen[0] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy, dx, dy]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !seen[b * n + a]);
    if (!nb.length) { stack.pop(); continue; }
    const [a, b, dx, dy] = nb[Math.floor(R() * nb.length)];
    if (dx === 1) walls[y * n + x] &= ~1; else if (dx === -1) walls[b * n + a] &= ~1;
    else if (dy === 1) walls[y * n + x] &= ~2; else walls[b * n + a] &= ~2;
    seen[b * n + a] = 1; stack.push([a, b]);
  }
  for (let i = 0; i < 22; i++) { const k = Math.floor(R() * n * n); walls[k] &= R() < 0.5 ? ~1 : ~2; }   // a few loops
  const t = 2.5;
  const put = (x0, y0, x1, y1) => {
    [x0, y0, x1, y1] = [x0, y0, x1, y1].map(Math.round);
    for (let y = Math.max(0, y0); y < Math.min(PAINT_N, y1); y++) for (let x = Math.max(0, x0); x < Math.min(PAINT_N, x1); x++) {
      const k = (y * PAINT_N + x) * 4; pe[k + 3] = 1; ps[k] = ps[k + 1] = ps[k + 2] = 1e9;
    }
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const w = walls[y * n + x];
    if (w & 1 && x < n - 1) put((x + 1) * cell - t, y * cell - t, (x + 1) * cell + t, (y + 1) * cell + t);
    if (w & 2 && y < n - 1) put(x * cell - t, (y + 1) * cell - t, (x + 1) * cell + t, (y + 1) * cell + t);
  }
}
