module.exports = {
  page: '/no_ssl.html',
  checks: [{
    name: 'passes the visitor on to the http address after the question mark',
    url: '/no_ssl.html?http://example.com/a?b=c%20d',
    async before({ mock }) { await mock('http://example.com/**', { contentType: 'text/html', body: '<h1>plain http page</h1>' }); },
    async run({ page, expect }) {
      await expect(page.locator('h1')).toHaveText('plain http page');
      expect(page.url()).toBe('http://example.com/a?b=c%20d');
    },
  }, {
    name: 'a javascript: address is refused and explained',
    url: '/no_ssl.html?url=javascript:void(window.__xss=1)',
    async run({ page, expect, sleep }) {
      await sleep(1500);
      expect(await page.evaluate(() => [window.__xss, document.querySelector('a')])).toEqual([undefined, null]);
      await expect(page.locator('h2')).toHaveText('No redirect URL provided.');
      await expect(page.locator('p')).toContainText('https://austegard.com/no_ssl.html?http://example.com');
    },
  }],
};
