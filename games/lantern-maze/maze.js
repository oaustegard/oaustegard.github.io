// maze.js: the maze generator, carried out of game.js. rng is a seeded LCG; makeMaze(n, seed, open = false)
// builds the maze, its wall rectangles, start, exit and pickups for an n x n grid. WT is half a wall's
// thickness in scene units; makeMaze reads `open` (the ?open=1 flag) where game.js used OPEN.
import { PAINT_N } from "./engine/scenes.js";

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const WT = 2.5 / PAINT_N;   // half a wall's thickness, scene units

// walls[k] bit 1: wall to the east of cell k, bit 2: wall to the south. Start top-left; the exit is the cell
// farthest from it along the corridors
export function makeMaze(n, seed, open = false) {
  const R = rng(seed);
  const walls = new Uint8Array(n * n).fill(3), seen = new Uint8Array(n * n);
  const stack = [[0, 0]]; seen[0] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy, dx, dy])
      .filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !seen[b * n + a]);
    if (!nb.length) { stack.pop(); continue; }
    const [a, b, dx, dy] = nb[Math.floor(R() * nb.length)];
    if (dx === 1) walls[y * n + x] &= ~1; else if (dx === -1) walls[b * n + a] &= ~1;
    else if (dy === 1) walls[y * n + x] &= ~2; else walls[b * n + a] &= ~2;
    seen[b * n + a] = 1; stack.push([a, b]);
  }
  for (let i = 0; i < Math.round(n * n * 0.06); i++) {   // a few loops, so there is more than one way
    const x = Math.floor(R() * n), y = Math.floor(R() * n);
    if (R() < 0.5) { if (x < n - 1) walls[y * n + x] &= ~1; } else if (y < n - 1) walls[y * n + x] &= ~2;
  }
  const openings = (x, y) => {
    const k = y * n + x, out = [];
    if (x < n - 1 && !(walls[k] & 1)) out.push([x + 1, y]);
    if (x > 0 && !(walls[k - 1] & 1)) out.push([x - 1, y]);
    if (y < n - 1 && !(walls[k] & 2)) out.push([x, y + 1]);
    if (y > 0 && !(walls[k - n] & 2)) out.push([x, y - 1]);
    return out;
  };
  const dist = new Int32Array(n * n).fill(-1); dist[0] = 0;
  const q = [[0, 0]];
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [a, b] of openings(x, y)) if (dist[b * n + a] < 0) { dist[b * n + a] = dist[y * n + x] + 1; q.push([a, b]); }
  }
  let exit = 0;
  for (let k = 0; k < n * n; k++) if (dist[k] > dist[exit]) exit = k;
  const far = dist[exit];
  const taken = new Set([0, exit]);
  const pick = (cands) => {
    const c = cands.filter((k) => !taken.has(k));
    if (!c.length) return null;
    const k = c[Math.floor(R() * c.length)]; taken.add(k); return k;
  };
  const pickups = [];
  const pole = pick([...Array(n * n).keys()].filter((k) => dist[k] >= 0.25 * far && dist[k] <= 0.5 * far));
  if (pole !== null) pickups.push({ kind: "pole", k: pole });
  const deadEnds = [...Array(n * n).keys()].filter((k) => openings(k % n, Math.floor(k / n)).length === 1);
  for (let i = 0; i < 1 + Math.floor(n / 5); i++) {
    const k = pick(deadEnds.length > i + 2 ? deadEnds : [...Array(n * n).keys()]);
    if (k !== null) pickups.push({ kind: "lamp", k });
  }
  // wall rectangles in scene units: [x0, y0, x1, y1]
  const c = 1 / n, t = WT, b = 1.6 * WT, rects = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const w = walls[y * n + x];
    if (w & 1 && x < n - 1) rects.push([(x + 1) * c - t, y * c - t, (x + 1) * c + t, (y + 1) * c + t]);
    if (w & 2 && y < n - 1) rects.push([x * c - t, (y + 1) * c - t, (x + 1) * c + t, (y + 1) * c + t]);
  }
  if (open) rects.length = 0;   // ?open=1: no inner walls (tuning the torch)
  rects.push([-1, -1, b, 2], [1 - b, -1, 2, 2], [-1, -1, 2, b], [-1, 1 - b, 2, 2]);
  const centre = (k) => ({ x: ((k % n) + 0.5) * c, y: (Math.floor(k / n) + 0.5) * c });
  for (const p of pickups) Object.assign(p, centre(p.k), { got: false });
  return { n, cell: c, walls, rects, dist, far, start: centre(0), exit: centre(exit), pickups };
}
