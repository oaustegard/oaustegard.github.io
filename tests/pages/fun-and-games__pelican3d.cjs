module.exports = {
  page: '/fun-and-games/pelican3d.html',
  checks: [{
    name: 'the pelican is drawn, pedals, and turns with a drag',
    async run({ page, expect, log }) {
      await page.waitForFunction(() => window.__pelican && window.__pelican.renderer.info.render.frame > 1, null, { timeout: 12000 });
      expect(await page.evaluate(() => window.__pelican.renderer.info.render.triangles)).toBeGreaterThan(10000);
      const az = () => page.evaluate(() => window.__pelican.orbit.az), before = await az();
      await page.mouse.move(600, 400); await page.mouse.down(); await page.mouse.move(700, 400, { steps: 2 }); await page.mouse.up();
      expect(Math.abs(await az() - before)).toBeGreaterThan(0.4);
      expect(log.filter((l) => l.startsWith('pageerror'))).toEqual([]);
    },
  }],
};
