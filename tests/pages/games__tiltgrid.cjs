// Game time is stepped by hand (window.update) and drawing is off, so the check does not depend on the speed of the GPU.
const PHONE = `(() => {
  const P = window.__phone = { angle: 0, hidden: false, locks: 0 };
  Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => P.angle, configurable: true });
  Object.defineProperty(Document.prototype, 'hidden', { get: () => P.hidden, configurable: true });
  Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { P.locks++; return new EventTarget(); } }, configurable: true });
  DeviceOrientationEvent.requestPermission = async () => 'granted';
  P.tilt = ([beta, gamma]) => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
  P.hide = h => { P.hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
  P.run = s => { for (let i = 0; i < s * 60; i++) update(1 / 60); };
  addEventListener('DOMContentLoaded', () => { window.draw = () => {}; });
})()`;
// A phone tipped back 40 degrees: level, then with the screen's right side 15 degrees down. 90: turned counter-clockwise.
const LEVEL = { 0: [40, 0], 90: [0, -40], 270: [0, 40] }, RIGHT = { 0: [40, 15], 90: [11.4, -41], 270: [-11.4, 41] };
const start = async page => { await page.waitForFunction(() => window.TILTGRID?.Game.state === 'title', null, { timeout: 30000 }); await page.locator('#startBtn').click(); await page.evaluate(() => __phone.run(2.1)); };
module.exports = {
  page: '/games/tiltgrid/',
  checks: [{
    name: 'the arrow keys roll the marble, the finish leads to race 2, and the best score is there after a reload',
    init: PHONE, timeout: 60000,
    async run({ page, expect }) {
      await start(page); await page.keyboard.down('ArrowDown');
      const moved = await page.evaluate(() => { const p = TILTGRID.Game.player.p.slice(); __phone.run(.5); return TILTGRID.Game.player.p[2] - p[2]; }); await page.keyboard.up('ArrowDown');
      expect(moved).toBeGreaterThan(.2);
      await page.evaluate(() => { const G = TILTGRID.Game; Object.assign(G.player, { p: [6.5, 3, 34.5], v: [0, 0, 0], grounded: true }); G.state = 'play'; __phone.run(3.2); });
      await expect(page.locator('#raceNo')).toHaveText('Race 2 / 4');
      await page.evaluate(() => { __phone.run(2.1); TILTGRID.Game.time = .01; __phone.run(.1); });
      await expect(page.locator('#bTitle')).toHaveText('Time up'); await page.reload();
      await expect(page.locator('#bestLine')).toHaveText('Best on this device: 1,000');
    },
  }, {
    name: 'tilting the right side down rolls right, held upright and in both landscape directions',
    phone: true, init: PHONE, timeout: 60000,
    async run({ page, expect }) {
      await start(page);
      for (const a of [0, 90, 270]) {
        const [atRest, right] = await page.evaluate(([a, level, right]) => { __phone.tilt(level); __phone.angle = a; dispatchEvent(new Event('orientationchange')); const rest = tiltVector(); __phone.tilt(right); return [rest, tiltVector()]; }, [a, LEVEL[a], RIGHT[a]]);
        expect(Math.hypot(...atRest), 'level right after turning the phone').toBeLessThan(.05);
        expect(right[0], `push to the right with the screen at ${a} degrees`).toBeGreaterThan(.5);
      }
    },
  }, {
    name: 'hiding the page pauses the race and the music, and coming back keeps the screen on',
    init: PHONE, timeout: 60000,
    async run({ page, expect }) {
      await start(page); await expect.poll(() => page.evaluate(() => TILTGRID.Chip.ctx.state)).toBe('running');
      const [t, locks] = await page.evaluate(() => { __phone.hide(true); const t = TILTGRID.Game.time; __phone.run(5); return [t, __phone.locks]; });
      expect(await page.evaluate(() => TILTGRID.Game.time)).toBe(t);
      await expect.poll(() => page.evaluate(() => TILTGRID.Chip.ctx.state)).toBe('suspended');
      await page.evaluate(() => __phone.hide(false));
      await expect.poll(() => page.evaluate(() => TILTGRID.Chip.ctx.state)).toBe('running');
      expect(await page.evaluate(() => __phone.locks)).toBe(locks + 1);
      await page.locator('#bBtn').click(); await expect(page.locator('#banner')).toBeHidden();
    },
  }],
};
