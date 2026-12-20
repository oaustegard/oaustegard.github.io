// monsters_place.js: where the dens, pits and monsters go. Pure functions over makeMaze()'s output
// (see ../MONSTERS-API.md); no DOM, no GPU.

const centre = (maze, k) => ({ x: ((k % maze.n) + 0.5) * maze.cell, y: (Math.floor(k / maze.n) + 0.5) * maze.cell });

export function exitCell(maze) {
  const { n, cell } = maze;
  return Math.floor(maze.exit.y / cell) * n + Math.floor(maze.exit.x / cell);
}

export function neighbors(maze, k) {
  const { n, walls } = maze, x = k % n, y = Math.floor(k / n), out = [];
  if (x < n - 1 && !(walls[k] & 1)) out.push(k + 1);
  if (x > 0 && !(walls[k - 1] & 1)) out.push(k - 1);
  if (y < n - 1 && !(walls[k] & 2)) out.push(k + n);
  if (y > 0 && !(walls[k - n] & 2)) out.push(k - n);
  return out;
}

export function bfs(maze, k) {
  const d = new Int32Array(maze.n * maze.n).fill(-1);
  d[k] = 0;
  const q = [k];
  for (let i = 0; i < q.length; i++) {
    for (const b of neighbors(maze, q[i])) if (d[b] < 0) { d[b] = d[q[i]] + 1; q.push(b); }
  }
  return d;
}

// cells nothing may occupy: the start, the exit and the pickups
function reserved(maze) {
  return new Set([0, exitCell(maze), ...maze.pickups.map((p) => p.k)]);
}

function take(cands, count, R) {
  const pool = cands.slice(), out = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(R() * pool.length), 1)[0]);
  return out;
}

export function placeDens(maze, level, R) {
  const bad = reserved(maze), cells = [...Array(maze.n * maze.n).keys()];
  const far = cells.filter((k) => !bad.has(k) && maze.dist[k] >= 0.4 * maze.far);
  const dead = far.filter((k) => neighbors(maze, k).length === 1);
  const dens = take(dead, 1 + level, R);
  // a small maze can run out of free dead ends (the lamp pickups sit in them): fill up with the farthest cells
  const rest = far.filter((k) => !dens.includes(k)).sort((a, b) => maze.dist[b] - maze.dist[a]);
  return dens.concat(rest.slice(0, 1 + level - dens.length));
}

// the sides of cell k with a wall (or the maze's edge): [dx, dy] unit steps
function closedSides(maze, k) {
  const { n } = maze, open = new Set(neighbors(maze, k));
  return [[1, 0, k + 1], [-1, 0, k - 1], [0, 1, k + n], [0, -1, k - n]]
    .filter(([, , b]) => !open.has(b))
    .map(([dx, dy]) => [dx, dy]);
}

export function placePits(maze, R, avoid = []) {
  const bad = reserved(maze);
  for (const k of avoid) bad.add(k);
  // a pit sits against a wall, so every open side of its cell stays reachable past it; a crossroads has no
  // wall to lean on and gets no pit
  const cells = [...Array(maze.n * maze.n).keys()].filter((k) => !bad.has(k) && closedSides(maze, k).length);
  const c = maze.cell;
  return take(cells, Math.round(0.08 * maze.n * maze.n), R).map((k) => {
    const sides = closedSides(maze, k), [dx, dy] = sides[Math.floor(R() * sides.length)];
    const p = centre(maze, k);
    return { k, x: p.x + dx * 0.18 * c, y: p.y + dy * 0.18 * c, r: 0.22 * c };
  });
}

export function makeMonsters(maze, dens) {
  return dens.map((k) => ({ k, ...centre(maze, k), from: k, to: k, t: 1, prev: -1 }));
}
