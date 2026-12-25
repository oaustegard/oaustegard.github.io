module.exports = {
  page: '/bsky/',
  checks: [{
    name: 'every tool in the list opens, and A–Z puts them in order',
    before: ({ mock }) => mock('https://api.github.com/**', { json: [{ name: 'bsky_demo.js', path: 'bsky_demo.js', type: 'file', html_url: 'https://github.com/oaustegard/bookmarklets/blob/main/bsky_demo.js' }] }),
    async run({ page, expect }) {
      const links = await page.locator('#tools-list > li > a').evaluateAll((as) => as.map((a) => a.href));
      expect(links.length).toBeGreaterThan(20);
      const bad = await page.evaluate(async (urls) => {
        const out = [];
        for (const u of urls) { const r = await fetch(u, { method: 'GET' }); if (!r.ok) out.push(`${r.status} ${u}`); }
        return out;
      }, links);
      expect(bad).toEqual([]);
      await page.click('.sort-ctl button[data-sort="az"]');
      const names = await page.locator('#tools-list .nm').allTextContents();
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
      await expect(page.locator('github-toc')).toContainText(/bsky demo/i, { timeout: 6000 });
    },
  }],
};
