// The rules run without a GPU: the page shows its "No WebGPU" card, and Enter starts the game behind it.
const init = `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });`;
const play = async page => {
  await page.waitForFunction(() => window.__a3d && !document.getElementById('nogpu').hidden);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => __a3d.game.phase === 'play');
};
const nextWave = page => page.waitForFunction(() => __a3d.game.wave === 2 && __a3d.game.phase === 'play' && __a3d.rocks.length > 1, null, { timeout: 20000 });
module.exports = {
  page: '/games/asteroids-3d/',
  checks: [{
    name: 'the last rock hitting the ship clears the wave and the next one comes',
    init,
    async run({ page, expect, log }) {
      await play(page);
      await page.evaluate(() => { __a3d.game.invuln = 0; __a3d.rocks = [__a3d.makeRock(2, [...__a3d.ship.p], [0, 0, 0])]; });
      await page.waitForFunction(() => __a3d.game.phase === 'dead');
      await nextWave(page);
      expect(await page.evaluate(() => [__a3d.game.lives, __a3d.game.score])).toEqual([4, 600]);   // 100 for the rock, 500 for the wave
      await page.reload();
      await expect(page.locator('#hi')).toHaveText('600');
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'a shot already in flight that takes the last rock while the ship is down clears the wave too',
    init,
    async run({ page, expect }) {
      await play(page);
      await page.evaluate(async () => {
        const { ship, makeRock, game } = __a3d, frame = () => new Promise(requestAnimationFrame);
        const far = makeRock(2, [ship.p[0], ship.p[1], ship.p[2] - 120], [0, 0, 0]);
        __a3d.rocks = [far]; await frame(); await frame();
        dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
        await frame(); await frame();
        game.invuln = 0; __a3d.rocks = [far, makeRock(2, [...ship.p], [0, 0, 0])];
      });
      await page.waitForFunction(() => __a3d.game.phase === 'dead' && !__a3d.rocks.length);
      await nextWave(page);
      expect(await page.evaluate(() => __a3d.game.score)).toBe(700);
    },
  }, {
    name: 'on a phone that refuses motion access, the page says why the ship will not steer',
    phone: true, init: init + `DeviceOrientationEvent.requestPermission = async () => 'denied';`,
    async run({ page, expect }) {
      await play(page);
      await expect(page.locator('#msg')).toHaveText('TILT IS BLOCKED');
    },
  }],
};
