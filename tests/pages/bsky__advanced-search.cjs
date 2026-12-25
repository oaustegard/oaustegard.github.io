const out = page => page.locator('#url-out').textContent().then(t => new URL(t).searchParams);
module.exports = {
  page: '/bsky/advanced-search.html',
  checks: [{
    name: 'the form writes a Bluesky search link, and the same link opens the form filled in',
    async run({ page, expect }) {
      await page.fill('#f-query', 'blåbær 🫐');
      await page.fill('#f-exact', 'open source');
      await page.fill('#f-none', 'crypto nft');
      await page.locator('.f-value').first().fill('@austegard.com');
      await page.selectOption('#f-replies', 'none');
      await page.fill('#f-since', '2026-01-02');
      const q = await out(page);
      expect(q.get('q')).toBe('blåbær 🫐 "open source" -crypto -nft');
      expect([q.get('author'), q.get('replies'), q.get('since')]).toEqual(['austegard.com', 'none', '2026-01-02']);
      await page.reload();
      await expect(page.locator('#f-query')).toHaveValue('blåbær 🫐');
      await expect(page.locator('#f-exact')).toHaveValue('open source');
      await expect(page.locator('#f-none')).toHaveValue('crypto nft');
      await expect(page.locator('.f-value').first()).toHaveValue('austegard.com');
    },
  }, {
    name: 'a quoted phrase under "None of these words" is excluded, not required',
    phone: true,
    async run({ page, expect }) {
      await page.fill('#f-query', 'austegard');
      await page.fill('#f-none', '"machine learning" spam');
      expect((await out(page)).get('q')).toBe('austegard -"machine learning" -spam');
      await page.reload();
      await expect(page.locator('#f-none')).toHaveValue('"machine learning" spam');
      expect((await out(page)).get('q')).toBe('austegard -"machine learning" -spam');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    },
  }, {
    name: 'markup in the page address stays text',
    url: '/bsky/advanced-search.html?q=%3Cimg%20src%3Dx%20onerror%3D%22window.__xss%3D1%22%3E&author=%22%3E%3Cimg%20src%3Dx%20onerror%3Dwindow.__xss%3D2%3E',
    async run({ page, expect, sleep }) {
      await page.check('input[name="urlstyle"][value="operators"]');
      await sleep(200);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(await page.locator('main img, #warnings img, #url-out img').count()).toBe(0);
    },
  }],
};
