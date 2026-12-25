const url = '/games/ball-maze/?debug';   // exposes the game state
module.exports = {
  page: '/games/ball-maze/',
  checks: [{
    name: 'rolling into the goal finishes the level, a hole costs 25 points, and a reload offers to continue',
    url,
    async run({ page, expect, log }) {
      await page.click('#start-btn');
      await page.waitForFunction(() => __ballMaze.game.state === 'playing');
      // from the cell before the goal, hold the arrow key that leads into it
      const key = await page.evaluate(() => {
        const { maze: m, ball } = __ballMaze.game, [[c, r], [gc]] = m.path.slice(-2);
        ball.x = m.ox + (c + 0.5) * m.cs; ball.y = m.oy + (r + 0.5) * m.cs;
        return gc > c ? 'ArrowRight' : 'ArrowDown';
      });
      await page.keyboard.down(key);
      await expect(page.locator('#message-title')).toHaveText('Level 1 complete!');
      await page.keyboard.up(key);
      await page.click('#message-btn');
      await expect(page.locator('#level-value')).toHaveText('2');
      const before = await page.evaluate(() => { const { maze, ball, score } = __ballMaze.game; Object.assign(ball, { x: maze.holes[0].x, y: maze.holes[0].y }); return score; });
      expect(before).toBeGreaterThan(100);
      await page.waitForFunction(() => __ballMaze.game.state === 'falling');
      const after = await page.evaluate(() => __ballMaze.game.score);
      expect(before - after).toBeGreaterThanOrEqual(24);   // the hole's own cell may add its point
      await page.waitForFunction(() => __ballMaze.game.state === 'playing');
      const { score, best } = await page.evaluate(() => __ballMaze.game);
      await page.reload();
      await expect(page.locator('#continue-btn')).toHaveText('Continue · Level 2');
      await expect(page.locator('#best-value')).toHaveText(String(best));
      await page.click('#continue-btn');
      await expect(page.locator('#score-value')).toHaveText(String(score));
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }],
};
