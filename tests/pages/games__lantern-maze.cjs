// Lantern Maze. __game is the page's own hook; update(dt) advances the game without waiting for the GPU. N=128 keeps the lighting cheap.
const ready = page => page.waitForFunction(() => window.__game?.state.maze, null, { timeout: 60000 });
module.exports = {
  page: '/games/lantern-maze/',
  checks: [{
    name: 'holding a finger along the shortest way walks out of the maze and on to a bigger one',
    phone: true, url: '/games/lantern-maze/?seed=5&N=128', timeout: 90000,
    async run({ page, expect }) {
      await ready(page);
      const won = await page.evaluate(() => {
        const G = __game, S = G.state, v = document.getElementById('view'), M = S.maze, n = M.n; v.setPointerCapture = () => {};
        const exit = Math.floor(M.exit.y / M.cell) * n + Math.floor(M.exit.x / M.cell), prev = { 0: -1 }, q = [0], path = [];
        const next = k => { const x = k % n, y = k / n | 0, o = []; if (x < n - 1 && !(M.walls[k] & 1)) o.push(k + 1); if (x > 0 && !(M.walls[k - 1] & 1)) o.push(k - 1); if (y < n - 1 && !(M.walls[k] & 2)) o.push(k + n); if (y > 0 && !(M.walls[k - n] & 2)) o.push(k - n); return o; };
        for (const k of q) for (const j of next(k)) if (!(j in prev)) { prev[j] = k; q.push(j); }
        for (let k = exit; k !== -1; k = prev[k]) path.unshift(k);
        for (const k of path) {
          const c = G.cellCentre(k % n, k / n | 0), r = v.getBoundingClientRect();
          v.dispatchEvent(new PointerEvent(k === path[0] ? 'pointerdown' : 'pointermove', { pointerId: 1, pointerType: 'touch', bubbles: true, clientX: r.left + c.x * r.width, clientY: r.top + c.y * r.height }));
          for (let i = 0; i < 200 && !S.won && Math.hypot(c.x - S.player.x, c.y - S.player.y) > 0.1 * M.cell; i++) G.update(0.05);
        }
        v.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch', bubbles: true })); return S.won;
      });
      expect(won).toBe(true);
      await page.locator('#next').tap();
      expect(await page.evaluate(() => [__game.state.level, __game.state.maze.n, __game.state.won])).toEqual([2, 9, false]);
    },
  }, {
    name: 'on a phone held sideways the whole maze and the buttons are on screen',
    viewport: { width: 734, height: 343 }, url: '/games/lantern-maze/?seed=5&N=128', timeout: 60000,
    async run({ page, expect }) {
      for (const id of ['view', 'hud', 'drop', 'raise', 'torch', 'restart', 'monsters']) {
        const b = await page.locator('#' + id).boundingBox();
        expect([id, b.x >= 0 && b.y >= 0 && b.x + b.width <= 734 && b.y + b.height <= 343]).toEqual([id, true]);
      }
    },
  }, {
    name: 'with monsters on, three falls end the game and Enter starts the same maze again',
    url: '/games/lantern-maze/?seed=5&N=128&mode=monsters', timeout: 60000,
    async run({ page, expect }) {
      await ready(page);
      const lives = await page.evaluate(() => { const G = __game, out = []; for (let i = 0; i < 3; i++) { const h = G.mon.holes[0]; G.mon.grace = 0; G.set({ player: { x: h.x, y: h.y } }); G.update(0.05); out.push(G.mon.lives); } return out; });
      expect(lives).toEqual([2, 1, 0]); await expect(page.locator('#msg')).toContainText('No lives left');
      await page.keyboard.press('Enter'); await expect(page.locator('#msg')).toBeHidden();
      expect(await page.evaluate(() => [__game.mon.lives, __game.state.seed])).toEqual([3, 5]);
    },
  }],
};
