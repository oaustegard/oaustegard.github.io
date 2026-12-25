module.exports = {
  page: '/ai-tools/embedding-inversion.html',
  checks: [{
    name: 'searching and picking a target shows its six attempts in both arms',
    async run({ page, expect }) {
      await expect(page.locator('#status')).toHaveText('1000 of 1000 targets');
      await page.fill('#q', 'batman');
      const hit = page.locator('#list li').first(), text = await hit.locator('span').nth(1).innerText();
      await hit.click();
      await expect(page.locator('#tgt')).toHaveText(text);
      await expect(page.locator('#rf li')).toHaveCount(7);   // nearest training string plus rounds 0 to 5
      await expect(page.locator('#rb li')).toHaveCount(7);
      expect(new URL(page.url()).hash).toMatch(/^#\d+$/);
      await page.fill('#q', '');
      await page.click('[data-exact]');
      const n = await page.evaluate(async () => {
        const norm = (s) => s.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean).join(' ');
        const d = await (await fetch('embedding-inversion-results.json')).json();
        return d.items.filter((i) => norm(i.t) === norm(i.f.h[5]) || norm(i.t) === norm(i.b.h[5])).length;
      });
      await expect(page.locator('#status')).toHaveText(`${n} of 1000 targets`);
    },
  }, {
    name: 'the page is no wider than a phone screen',
    phone: true,
    async run({ page, expect }) {
      await expect(page.locator('#head tbody tr')).toHaveCount(8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    },
  }],
};
