module.exports = {
  page: '/web-utilities/wordcraft/',
  checks: [{
    name: 'the word processor loads from jsDelivr and draws its window',
    live: true, timeout: 60000,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.wasmBindings || /could not load/.test(document.getElementById('wordcraft_loading')?.textContent), null, { timeout: 50000 });
      await expect(page.locator('body')).not.toContainText('could not load');
      await expect(page.locator('#wordcraft_loading')).toBeHidden({ timeout: 9000 });
    },
  }, {
    name: 'a download that fails says so instead of loading forever',
    before: ({ mock }) => mock('https://cdn.jsdelivr.net/**', { status: 503 }),
    async run({ page, expect }) {
      await expect(page.locator('#wordcraft_loading')).toHaveText('WordCraft could not load: HTTP 503');
    },
  }],
};
