const head = page => page.locator('#headline').textContent();
module.exports = {
  page: '/fun-and-games/catch-up.html',
  checks: [{
    // 18 mph for 10 min is a 3 mile gap; 22 - 18 closes it in 45 min, 16.5 miles
    name: '10 minutes late at 22 against 18 mph catches them after 16.5 miles and 45 minutes', phone: true,
    async run({ page, expect }) {
      expect(await head(page)).toBe('You catch them after 16.5 mi of chasing, in 45 min.');
      await expect(page.locator('#d1')).toContainText('3.00 mi up the road');
      await page.fill('#route', '10');
      await expect(page.locator('#d3')).toContainText("you'd need 25.7 mph");     // 10 / (10/18 - 1/6)
      await page.fill('#mySpeed', '18'); expect(await head(page)).toBe('Never.');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    },
  }, {
    name: 'the numbers round-trip through the link',
    async run({ page, expect }) {
      await page.fill('#groupSpeed', '19.5'); await page.fill('#late', '7'); await page.locator('summary', { hasText: 'costs in watts' }).click(); await page.selectOption('#massUnit', 'kg'); await page.fill('#mass', '90');
      const h = await head(page); await page.click('#share'); await expect(page.locator('#shareMsg')).toHaveText('Copied');
      const url = await page.evaluate(() => navigator.clipboard.readText()); await page.goto(url);
      expect(await head(page)).toBe(h); await expect(page.locator('#massUnit')).toHaveValue('kg'); await expect(page.locator('#mass')).toHaveValue('90');
    },
  }, {
    name: 'five hours reads 5 h 0 min, not 4 h 60 min', url: '/fun-and-games/catch-up.html?group=17.7&late=5.08&you=18',
    async run({ page, expect }) { expect(await head(page)).toContain('in 5 h 0 min'); },
  }],
};
