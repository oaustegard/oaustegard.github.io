const SPY = `window.__chaos = null; const u3 = WebGLRenderingContext.prototype.uniform3f; WebGLRenderingContext.prototype.uniform3f = function (l, a, b, c) { window.__chaos = [a, b, c]; return u3.call(this, l, a, b, c); };`;
module.exports = {
  page: '/fun-and-games/currents-motion.html',
  checks: [{
    name: 'space holds the colours where they are instead of jumping',
    viewport: { width: 240, height: 160 }, init: SPY,
    async run({ page, expect }) {
      await page.mouse.click(120, 80);
      await page.waitForFunction(() => __chaos && Math.hypot(...__chaos) > 0.3, null, { timeout: 12000 });
      await page.keyboard.press('Space'); await page.waitForTimeout(300);
      const held = await page.evaluate(() => __chaos);
      expect(Math.hypot(...held)).toBeGreaterThan(0.2);
      await page.waitForTimeout(400); expect(await page.evaluate(() => __chaos)).toEqual(held);
    },
  }, {
    name: 'on a computer the mouse instructions stay up', init: 'delete DeviceOrientationEvent.requestPermission; delete DeviceMotionEvent.requestPermission;', viewport: { width: 240, height: 160 },
    async run({ page, expect }) {
      await page.mouse.click(120, 80); await page.waitForTimeout(4000);
      await expect(page.locator('#hint')).toContainText('steer with the cursor');
    },
  }, {
    name: 'on a phone, tilting takes over from touch', init: 'delete DeviceOrientationEvent.requestPermission; delete DeviceMotionEvent.requestPermission;', phone: true,
    async run({ page, expect }) {
      await page.touchscreen.tap(150, 300); await expect(page.locator('#gate')).toHaveClass(/gone/);
      await page.evaluate(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 120, beta: 40, gamma: 30 })));
      await expect(page.locator('#btn-motion')).toHaveClass(/live/);
    },
  }],
};
