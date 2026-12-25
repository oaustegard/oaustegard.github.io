const fs = require('fs'), path = require('path');
const FORECAST = 'https://api.met.no/**', TIDE = /vannstand\.kartverket\.no/;
module.exports = {
  page: '/',
  checks: [{
    name: 'the weather card and the tide show live values',
    live: true,
    async run({ page, expect }) {
      await expect(page.locator('#wx-card')).toBeVisible({ timeout: 20000 });
      await expect(page.locator('#wx-card tbody tr').first()).toContainText(/\d/);
      await expect(page.locator('.wx-tide')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('.tide-now')).toContainText(/\d/);
      expect(await page.locator('#wx-card').innerText()).not.toMatch(/NaN|undefined/);
    },
  }, {
    name: 'with the weather and tide services down the page still works, without an empty card',
    phone: true,
    async before({ ctx }) { for (const url of [FORECAST, TIDE]) await ctx.route(url, route => route.fulfill({ status: 503, body: '' })); },
    async run({ page, expect, sleep, SITE }) {
      await sleep(1500);
      await expect(page.locator('#wx-card')).toBeHidden();
      expect(await page.locator('body').innerText()).not.toMatch(/NaN|undefined/);
      const missing = await page.locator('a[href]').evaluateAll(links => links.map(a => a.href));
      expect(missing.map(h => new URL(h)).filter(u => u.origin === 'https://austegard.com' && !u.pathname.startsWith('/experiments/'))
        .map(u => decodeURIComponent(u.pathname)).filter(p => !fs.existsSync(path.join(SITE, p)))).toEqual([]);
    },
  }],
};
