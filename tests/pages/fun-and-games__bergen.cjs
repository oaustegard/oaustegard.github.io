// Software rendering takes minutes to draw the city, so this checks the way in: the loading screen, the files it asks for, and the weather service.
module.exports = {
  page: '/fun-and-games/bergen/',
  checks: [{
    name: 'the loading screen comes up without an error, and every listed block of land is there',
    url: '/fun-and-games/bergen/?detail=low&still=1',
    async run({ page, expect, log }) {
      await expect(page.locator('#ui')).toContainText(/\w/, { timeout: 12000 });
      await expect(page.locator('#ui')).not.toContainText(/Reload to start again|HTTP \d/);
      expect(log.filter((l) => /^pageerror|^http [45].*austegard\.com\/fun-and-games/.test(l))).toEqual([]);
    },
  }, {
    name: 'the weather service still answers',
    live: true,
    url: '/fun-and-games/bergen/README.md',
    async run({ page, expect }) {
      const w = await page.evaluate(() => import('/fun-and-games/bergen/js/weather.js').then((m) => m.weatherNow()));
      expect(w?.text).toMatch(/\w/);
      expect([0, 1, 2, 3]).toContain(w.kind);
    },
  }],
};
