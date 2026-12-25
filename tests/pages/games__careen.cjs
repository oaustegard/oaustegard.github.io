// ?renderer=2d keeps the software GPU out of it; the seed fixes the board.
const url = '/games/careen/?renderer=2d&seed=5';
module.exports = {
  page: '/games/careen/',
  checks: [{
    name: 'a turn that lines up a colour scores, the dial follows a turn made while tiles pop, and Restart keeps the best score',
    url,
    async run({ page, expect, log }) {
      await page.waitForFunction(() => window.__careen && __careen.state.renderer);
      await page.click('#startBtn');
      await page.waitForFunction(() => __careen.state.phase === 'idle');
      const dial = await page.evaluate(async () => {
        const { rows, tiles } = __careen.board;
        for (const t of tiles.values()) if (t.r === rows - 1) t.color = 0;   // the bottom row is all one colour once it moves
        document.querySelector('#dial [data-dir=left]').click();
        while (__careen.state.phase !== 'popping') await new Promise(requestAnimationFrame);
        document.querySelector('#dial [data-dir=up]').click();
        await new Promise(requestAnimationFrame);
        return [__careen.state.g, document.querySelector('#dial button.on').dataset.dir];
      });
      expect(dial).toEqual(['up', 'up']);
      await page.click('#pauseBtn');
      const score = await page.evaluate(() => __careen.state.score);
      expect(score).toBeGreaterThanOrEqual(30);
      const best = 'best ' + score.toLocaleString('en-US');
      await page.click('#restartBtn');
      await expect(page.locator('#score')).toHaveText('0');
      await expect(page.locator('#best')).toHaveText(best);
      await page.reload();
      await expect(page.locator('#best')).toHaveText(best);
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'on a phone with motion access, the tip says to tilt and tilting left slides the tiles left',
    url, phone: true, init: `DeviceOrientationEvent.requestPermission = async () => 'granted';`,
    async run({ page, expect }) {
      const tilt = (beta, gamma) => page.evaluate(o => dispatchEvent(new DeviceOrientationEvent('deviceorientation', o)), { alpha: 0, beta, gamma });
      await page.waitForFunction(() => window.__careen && __careen.state.renderer);
      await page.tap('#startBtn');
      await page.waitForFunction(() => __careen.state.mode === 'play');
      await tilt(45, 0);
      await expect(page.locator('#tip')).toHaveText('Tilt to slide the tiles');
      for (let i = 0; i < 25; i++) await tilt(45, -40);
      await page.waitForFunction(() => __careen.state.g === 'left');
    },
  }],
};
