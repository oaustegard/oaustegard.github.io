const open = (page) => page.waitForFunction(() => window.maps && window.maps.state().scaleRatio, null, { timeout: 25000 });

module.exports = {
  page: '/deepzoom/kristiania-1917.html',
  checks: [{
    name: 'the 1917 sheet and today\'s map load and show the same place',
    live: true,
    async run({ page, expect }) {
      await open(page);
      await page.waitForFunction(() => [window.maps.hist, window.maps.modern].every((v) => v.world.getItemAt(0).getFullyLoaded()), null, { timeout: 25000 });
      const s = await page.evaluate(() => window.maps.state());
      expect(s.offset_m).toBeLessThan(5);
      expect(s.scaleRatio).toBeCloseTo(1, 1);
      expect(Math.abs(s.lat - 59.91)).toBeLessThan(0.05);
      expect(Math.abs(s.lon - 10.75)).toBeLessThan(0.08);
    },
  }, {
    name: 'opening a curtain link in the same tab switches to the curtain',
    async run({ page, expect }) {
      await open(page);
      await page.evaluate(() => { location.hash = '#m=curtain&o=70&c=25'; });
      await expect(page.locator('.modes button[data-mode="curtain"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 5000 });
      await expect(page.locator('#curtain .grip')).toHaveAttribute('aria-valuenow', '25');
    },
  }, {
    name: 'the address bar follows the mode and the opacity slider',
    async run({ page, expect }) {
      await open(page);
      await page.click('.modes button[data-mode="overlay"]');
      await page.waitForFunction(() => /m=overlay/.test(location.hash), null, { timeout: 6000 });
      await page.click('.modes button[data-mode="curtain"]');
      await page.waitForFunction(() => /m=curtain/.test(location.hash), null, { timeout: 6000 });
      await page.locator('#opacity').fill('30');
      await page.waitForFunction(() => /o=30/.test(location.hash), null, { timeout: 6000 });
    },
  }],
};
