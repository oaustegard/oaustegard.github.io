// A phone made of numbers: __play sends motion events on a clock of its own, __touch taps the screen.
const phoneInit = () => {
  let now = 1000; const timers = [];
  performance.now = () => now;
  window.setTimeout = (fn, ms) => timers.push({ at: now + (ms || 0), fn }); window.clearTimeout = id => { if (timers[id - 1]) timers[id - 1].fn = () => {}; };
  DeviceMotionEvent.requestPermission = async () => window.__answer || 'granted';
  // n samples dt ms apart; a knock in direction dir rings from sample `at` on
  window.__play = (dt, n, at = -1, dir = [0, 0, 1]) => {
    for (let i = 0; i < n; i++) {
      now += dt; const k = at >= 0 && i >= at ? 6 * Math.exp(-(i - at) / 4) * Math.cos((i - at) * 1.3) : 0;
      const acceleration = { x: dir[0] * k, y: dir[1] * k, z: dir[2] * k };
      const e = new DeviceMotionEvent('devicemotion', { acceleration, accelerationIncludingGravity: acceleration, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 16 });
      Object.defineProperty(e, 'timeStamp', { value: now }); dispatchEvent(e);
      timers.forEach(t => { if (t.fn && t.at <= now) { const f = t.fn; t.fn = null; f(); } });
    }
  };
  window.__touch = (sel, x, y) => { const target = document.querySelector(sel), t = new Touch({ identifier: 1, target, clientX: x * innerWidth, clientY: y * innerHeight }); target.dispatchEvent(new TouchEvent('touchstart', { touches: [t], changedTouches: [t], targetTouches: [t], bubbles: true, cancelable: true })); };
};
const open = async page => { await page.click('#grant-btn'); await page.waitForSelector('#collect.active'); await page.evaluate(() => __play(16, 30)); };
const zone = (page, id) => page.evaluate(z => document.querySelector(`.zone-btn[data-zone="${z}"]`).click(), id);
const count = async page => +await page.locator('#capture-count').textContent();
module.exports = {
  page: '/fun-and-games/tap-localizer.html',
  checks: [{
    name: 'knocks on the back are counted when the sensor runs a little slower than 60 Hz', phone: true, init: phoneInit,
    async run({ page, expect }) {
      await open(page); await zone(page, 'back');
      await page.evaluate(() => { for (let i = 0; i < 3; i++) __play(17, 60, 20); });
      expect(await count(page)).toBe(3);
    },
  }, {
    name: 'touching the glass while training another zone is not counted', phone: true, init: phoneInit,
    async run({ page, expect }) {
      await open(page); await zone(page, 'back');
      await page.evaluate(() => { __play(16, 20); __touch('#capture-area', 0.5, 0.5); __play(16, 60, 1); });
      expect(await count(page)).toBe(0);
      await page.evaluate(() => { __touch('.zone-btn[data-zone=left]', 0.5, 0.5); __play(16, 3, 1); document.querySelector('.zone-btn[data-zone=left]').click(); __play(16, 60); });
      expect(await count(page)).toBe(0);                          // nor is the tap that opened the zone
      await page.evaluate(() => __play(16, 60, 20)); expect(await count(page)).toBe(1);
    },
  }, {
    name: 'a tap on the screen is recognised as one and placed near where it landed', phone: true, init: phoneInit,
    async run({ page, expect }) {
      await open(page); await zone(page, 'front');
      await page.evaluate(() => { for (let i = 0; i < 10; i++) { const left = i % 2; __play(16, 30); __touch('#capture-area', left ? 0.2 : 0.8, 0.5); __play(16, 60, 1, left ? [1, 0, 0] : [0, 1, 0]); } });
      expect(await count(page)).toBe(10); await page.evaluate(() => document.getElementById('done-btn').click());
      await zone(page, 'back'); await page.evaluate(() => { for (let i = 0; i < 4; i++) __play(16, 60, 20); }); expect(await count(page)).toBe(4);
      await page.evaluate(() => { document.getElementById('done-btn').click(); document.getElementById('infer-btn').click(); });
      await page.evaluate(() => { __play(16, 30); __touch('#infer', 0.2, 0.5); __play(16, 60, 1, [1, 0, 0]); });
      await expect(page.locator('#pred-trig')).toHaveText('touch+accel'); await expect(page.locator('#pred-zone')).toHaveText('screen');
      expect(parseInt(await page.locator('#pos-err').textContent())).toBeLessThan(10);
      await page.evaluate(() => __play(16, 60, 20)); await expect(page.locator('#pred-zone')).toHaveText('back');
    },
  }, {
    name: 'a device without a motion sensor says so instead of waiting forever', init: 'delete DeviceOrientationEvent.requestPermission; delete DeviceMotionEvent.requestPermission;',
    async run({ page, expect }) {
      await page.click('#grant-btn'); await expect(page.locator('#grant-err')).toBeVisible({ timeout: 8000 });
      await expect(page.locator('#grant-err')).toContainText('No motion data');
    },
  }, {
    name: 'refusing motion access says so', phone: true, init: () => { DeviceMotionEvent.requestPermission = async () => 'denied'; },
    async run({ page, expect }) { await page.click('#grant-btn'); await expect(page.locator('#grant-err')).toHaveText('Permission denied.'); },
  }],
};
