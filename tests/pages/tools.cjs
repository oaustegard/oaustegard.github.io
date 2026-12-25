const fs = require('fs'), path = require('path');
module.exports = {
  page: '/tools.html',
  checks: [{
    name: 'every listed page exists, A-Z sorts the lists, and the search box opens the search page',
    phone: true,
    async run({ page, expect, SITE }) {
      const hrefs = await page.locator('.place-list a[href]').evaluateAll(links => links.map(a => a.href));
      expect(hrefs.length).toBeGreaterThan(100);
      const missing = hrefs.map(h => new URL(h)).filter(u => u.origin === 'https://austegard.com' && !u.pathname.startsWith('/experiments/'))
        .filter(u => !fs.existsSync(path.join(SITE, decodeURIComponent(u.pathname))));
      expect(missing.map(u => u.pathname)).toEqual([]);
      await page.locator('.sort-ctl button', { hasText: 'A' }).first().tap();
      const names = await page.locator('.place-list').first().evaluate(list => [...list.children].map(li => li.querySelector('a').textContent.trim().toLowerCase()));
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })));
      await page.fill('#q', 'pdf');
      await page.press('#q', 'Enter');
      await expect(page).toHaveURL(/\/search\/\?q=pdf&kind=tool/);
    },
  }],
};
