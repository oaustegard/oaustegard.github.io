const fs = require('fs'), path = require('path');
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Page bodies come from one 6 MB file through HTTP Range requests, which GitHub Pages answers with 206.
const ranged = (ctx, SITE) => ctx.route('**/shell-search/shell.kbc/*', (r) => {
  const file = fs.readFileSync(path.join(SITE, new URL(r.request().url()).pathname));
  const m = /bytes=(\d+)-(\d+)/.exec(r.request().headers().range || '');
  if (!m) return r.fulfill({ status: 200, body: file });
  const [a, b] = [+m[1], Math.min(+m[2], file.length - 1)];
  return r.fulfill({ status: 206, body: file.subarray(a, b + 1), headers: { 'content-type': 'application/octet-stream', 'content-range': `bytes ${a}-${b}/${file.length}` } });
});
const site = process.env.SITE || path.join(__dirname, '../..');
const ask = async (page, q) => {
  await page.fill('#q', q);
  await page.press('#q', 'Enter');
  await page.waitForFunction(() => !document.getElementById('go').disabled && document.querySelector('.hit'));
  return page.$$eval('.hit h3', (a) => a.map((x) => x.textContent));
};

module.exports = {
  page: '/ai-tools/shell-search.html',
  checks: [{
    name: 'without the encoder, word search still finds the tool and shows a command',
    async before({ ctx }) { await ranged(ctx, site); await ctx.route('https://huggingface.co/**', (r) => r.abort()); },
    async run({ page, expect }) {
      await expect(page.locator('#status')).toContainText('lexical search ready', { timeout: 12000 });
      const hits = await ask(page, 'compare two files line by line');
      expect(hits.length).toBe(8);
      expect(hits.some((h) => /diff|comm|cmp/.test(h))).toBe(true);
      await expect(page.locator('.hit pre').first()).toBeVisible();
    },
  }, {
    name: 'with the encoder, "recover the password for a zip file I forgot" finds fcrackzip',
    live: true, timeout: 60000,
    async before({ ctx }) { await ranged(ctx, site); },
    async run({ page, expect }) {
      await expect(page.locator('#mode')).toHaveText('hybrid', { timeout: 45000 });
      expect(await ask(page, 'recover the password for a zip file I forgot')).toContain('fcrackzip');
    },
  }, {
    name: 'the page is no wider than a phone screen',
    phone: true,
    async run({ page, expect }) { expect(await wide(page)).toBeLessThanOrEqual(0); },
  }],
};
