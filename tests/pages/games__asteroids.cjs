// The game draws its text on the canvas, so the checks read what it draws.
const init = `window.__t = {}; window.__w = {}; { const f = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, x, y, max = Infinity) { const m = /^(Score|Level|Lives): (\\d+)$/.exec(t); if (m) __t[m[1]] = +m[2]; else __w[t] = Math.min(max, this.measureText(t).width); return f.apply(this, arguments); }; }`;
const button = page => page.locator('.topbar button').first();
module.exports = {
  page: '/games/asteroids.html',
  checks: [{
    name: 'Space starts a game, shots score, and Pause keeps the game for Resume',
    init,
    async run({ page, expect, log }) {
      await expect(button(page)).toHaveText('Start');
      await page.keyboard.press('Space');
      await expect(button(page)).toHaveText('Pause');
      await page.keyboard.down('Space'); await page.keyboard.down('ArrowLeft');
      await page.waitForFunction(() => __t.Score > 0, null, { timeout: 12000 });
      await page.keyboard.up('Space'); await page.keyboard.up('ArrowLeft');
      await button(page).click();
      await expect(button(page)).toHaveText('Resume');
      const paused = await page.evaluate(() => __t.Score);
      await button(page).click();
      await expect(button(page)).toHaveText('Pause');
      await page.evaluate(() => { delete __t.Score; });
      await page.waitForFunction(() => __t.Score !== undefined);
      expect(await page.evaluate(() => __t.Score)).toBeGreaterThanOrEqual(paused);
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'on a phone the links and instructions fit, and a thumb that slides keeps its hold',
    phone: true, init,
    async run({ page, ctx, expect }) {
      await page.waitForFunction(() => Object.keys(__w).length >= 4);
      expect(await page.evaluate(() => Math.max(...Object.values(__w)) - innerWidth)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('.topbar a')].map(a => a.getBoundingClientRect().right)) - innerWidth)).toBeLessThanOrEqual(0);
      await page.evaluate(() => { window.__cancelled = 0; document.querySelector('canvas').addEventListener('pointercancel', () => { __cancelled++; }); });
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', 60, 600);
      for (let i = 1; i <= 8; i++) await touch('touchMove', 60 + i * 2, 600 - i * 6);
      await touch('touchEnd');
      expect(await page.evaluate(() => __cancelled)).toBe(0);
    },
  }],
};
