const SPACE = '2715dc50-ec59-11ea-a2c3-a73bb0df49ab';
module.exports = {
  page: '/web-utilities/webex.html',
  checks: [{
    name: 'a space id or a full Webex link in the address becomes the Webex link',
    async run({ page, expect }) {
      for (const query of [`?space=${SPACE}`, `?webexteams://im?space=${SPACE}`]) {
        // the forward to webexteams: leaves the load event pending
        await page.goto('https://austegard.com/web-utilities/webex.html' + query, { waitUntil: 'commit' }).catch(() => {});
        await page.waitForFunction(() => document.getElementById('lnk')?.href.startsWith('https://austegard.com/web-utilities/webex.html?space='), null, { timeout: 8000 });
        expect(await page.getAttribute('#wx', 'href')).toBe(`webexteams://im?space=${SPACE}`);
      }
    },
  }, {
    name: 'the example names this page, the source link exists, and the page fits a phone',
    phone: true,
    async run({ page, expect }) {
      await expect(page.locator('#lnk')).toHaveText(`webex.html?space=${SPACE}`);
      await expect(page.locator('a[href*="/blob/main/"]')).toHaveAttribute('href', /\/web-utilities\/webex\.html$/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    },
  }],
};
