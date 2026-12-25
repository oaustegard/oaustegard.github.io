// Lantern Eel. __eel is the page's own test hook: the game state S, step() for one grid step, and state.
module.exports = {
  page: '/games/lantern-eel/',
  checks: [{
    name: 'a dive: steer, bite, hit a jellyfish, and the best score is still there after a reload',
    init: "localStorage.getItem('lantern-eel-muted') || localStorage.setItem('lantern-eel-muted', 'true')", timeout: 80000,
    async run({ page, expect }) {
      await page.click('#startBtn');
      expect(await page.evaluate(() => __eel.state)).toBe('play');
      const r = await page.evaluate(() => {
        const S = __eel.S, [cols] = __eel.dims, out = {};
        dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true })); __eel.step(); out.dir = S.dir;
        const ahead = () => ({ x: (S.snake[0].x + 1) % cols, y: S.snake[0].y, rx: 0, ry: 0, s: 1 });
        S.fish = null; S.pearl = null; S.food = ahead(); __eel.step(); out.score = S.score; out.eaten = S.eaten;
        S.jellies.push({ ...ahead(), ph: 0, off: 1 }); __eel.step(); out.state = __eel.state; return out;
      });
      expect(r).toEqual({ dir: 'right', score: 10, eaten: 1, state: 'dying' });
      await expect(page.locator('#overView')).toBeVisible({ timeout: 45000 });
      await expect(page.locator('#rBest')).toHaveText('New personal best.');
      await page.reload(); await expect(page.locator('#best')).toHaveText('10');
    },
  }, {
    name: 'on a phone with arrows, the D-pad and Boost are on screen, and hiding the page pauses the dive',
    phone: true, timeout: 40000,
    async run({ page, expect }) {
      await page.tap('#titleView [data-ctl="arrows"]'); await page.tap('#startBtn');
      for (const s of ['.dpad', '.actions']) {
        const b = await page.locator(s).boundingBox(), v = page.viewportSize();
        expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height).toBe(true);
      }
      await page.tap('.dpad .l'); await expect.poll(() => page.evaluate(() => __eel.S.dir === 'left' || __eel.S.queue.includes('left') || __eel.state !== 'play')).toBe(true);
      await page.evaluate(() => { __eel.start(); Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await expect(page.locator('#pauseView')).toBeVisible();
      await page.tap('#resumeBtn'); await expect(page.locator('#pauseView')).toBeHidden();
    },
  }],
};
