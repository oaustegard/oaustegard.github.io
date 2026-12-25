const DATA = 'https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/site-search-data/';
const first = page => page.locator('#results h3 a').first();
module.exports = {
  page: '/search/',
  checks: [{
    name: 'a search for a tool lists that tool first, and typing a new one replaces it',
    live: true,
    url: '/search/?q=tire+volume&kind=tool',
    async run({ page, expect }) {
      await expect(first(page)).toHaveAttribute('href', /austegard\.com\/biking\/tire-volume\.html/, { timeout: 30000 });
      await page.fill('#q', 'aws latency map');
      await expect(first(page)).toHaveAttribute('href', /austegard\.com\/web-utilities\/aws-ping\.html/, { timeout: 15000 });
      await expect(page).toHaveURL(/q=aws\+latency\+map&kind=tool/);
    },
  }, {
    name: 'an index from another site cannot make a result run script',
    live: true,
    url: '/search/?q=tire+volume&index=https://index.example/',
    // the real index under another address, with every result's link changed to javascript:
    async before({ ctx }) {
      await ctx.route('https://index.example/**', async route => {
        const url = DATA + route.request().url().slice('https://index.example/'.length);
        const reply = await route.fetch({ url });
        let body = await reply.body();
        if (/\/d\/\d+\.json$/.test(url)) body = Buffer.from(body.toString().replace(/"u": ?"[^"]*"/g, '"u":"javascript:void(window.__xss=1)//"'));
        await route.fulfill({ status: reply.status(), body, headers: { 'access-control-allow-origin': '*' } });
      });
    },
    async run({ page, expect }) {
      await expect(first(page)).toBeVisible({ timeout: 30000 });
      await expect(first(page)).not.toHaveAttribute('href', /^https:\/\/austegard/);   // the changed index is the one in use
      await first(page).click();
      expect(await page.evaluate(() => window.__xss ?? null)).toBeNull();
    },
  }, {
    name: 'an index that does not load gives a message',
    async before({ mock }) { await mock(DATA + '**', { status: 503, body: '' }); },
    async run({ page, expect }) { await expect(page.locator('#status')).toContainText('could not be loaded', { timeout: 10000 }); },
  }],
};
