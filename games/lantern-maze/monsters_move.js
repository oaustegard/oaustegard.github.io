// monsters_move.js: how monsters move and catch. They walk cell to cell only while the light where they stand
// is at or below FREEZE; near the player they chase along the corridors. Pure functions (../MONSTERS-API.md).
import { neighbors, bfs } from "./monsters_place.js";

export const FREEZE = 0.02;
export const speed = (level) => 0.5 + 0.1 * level;   // cells a second
const CHASE = 5;          // corridor cells
const REACH = 0.35;       // cells: a monster this close catches you

const centre = (maze, k) => ({ x: ((k % maze.n) + 0.5) * maze.cell, y: (Math.floor(k / maze.n) + 0.5) * maze.cell });

function nextCell(m, maze, toPlayer, R) {
  const nb = neighbors(maze, m.k);
  if (!nb.length) return m.k;
  if (toPlayer[m.k] >= 0 && toPlayer[m.k] <= CHASE) {
    let best = nb[0];
    for (const b of nb) if (toPlayer[b] >= 0 && toPlayer[b] < toPlayer[best]) best = b;
    return best;
  }
  const fwd = nb.filter((b) => b !== m.prev);
  const pool = fwd.length ? fwd : nb;
  return pool[Math.floor(R() * pool.length)];
}

export function stepMonsters(monsters, maze, playerK, light, dt, level, R) {
  const toPlayer = bfs(maze, playerK);
  monsters.forEach((m, i) => {
    const l = light[i];
    if (l === undefined || l === null || Number.isNaN(l) || l > FREEZE) return;   // frozen, or no reading yet
    let move = speed(level) * dt;
    while (move > 0) {
      if (m.t >= 1) {
        m.prev = m.from === m.to ? m.prev : m.from;
        m.k = m.to;
        m.from = m.k;
        m.to = nextCell(m, maze, toPlayer, R);
        m.t = m.to === m.k ? 1 : 0;
        if (m.to === m.k) break;
      }
      const d = Math.min(move, 1 - m.t);
      m.t += d; move -= d;
    }
    const a = centre(maze, m.from), b = centre(maze, m.to);
    m.x = a.x + (b.x - a.x) * m.t;
    m.y = a.y + (b.y - a.y) * m.t;
    if (m.t >= 1) m.k = m.to;
  });
  return monsters;
}

export function checkCaught(game, maze, monsters, pits) {
  const p = game.player;
  let reason = null;
  if (monsters.some((m) => Math.hypot(m.x - p.x, m.y - p.y) < REACH * maze.cell)) reason = "monster";
  else if (pits.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < h.r)) reason = "pit";
  if (!reason) return { caught: false };
  game.lives -= 1;
  p.x = maze.start.x; p.y = maze.start.y;
  return { caught: true, reason };
}
