module.exports = {
  page: '/style-guide.html',
  checks: [{
    name: 'loads its styles and images and fits a phone',
    phone: true,
    async run({ page, expect }) {
      await expect(page.locator('h1').first()).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--olive').trim())).not.toBe('');
      const [wide, broken] = await page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth,
        [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src)]);
      expect(wide).toBeLessThanOrEqual(0);
      expect(broken).toEqual([]);
    },
  }],
};
