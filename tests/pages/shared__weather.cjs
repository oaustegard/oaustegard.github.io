// scripts/weather.js: the weather line on the home page and the section pages.
const xss = '?wx=' + encodeURIComponent('t:3,ws:5,sym:<img src=x onerror="window.__xss=1">');
module.exports = {
  page: '/',
  checks: [{
    name: 'the ?wx= preview shows the weather it names',
    url: '/?wx=t:3,ws:5,wd:90,cl:90,pr:1,sym:lightrainshowers_day',
    async run({ page, expect }) {
      await expect(page.locator('#wx dd')).toContainText('3°C, light rain showers');
      await expect(page.locator('#wx-card tbody tr').first()).toContainText('light rain showers');
    },
  }, {
    name: 'HTML in the ?wx= link does not reach the page',
    url: '/' + xss,
    async run({ page, expect, sleep }) {
      await expect(page.locator('#wx dd')).toContainText('3°C'); await sleep(300);
      expect(await page.locator('#wx img[src=x], #wx-card img[src=x]').count()).toBe(0);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
