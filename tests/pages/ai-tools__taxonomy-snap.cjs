module.exports = {
  page: '/ai-tools/taxonomy-snap.html',
  checks: [{
    name: 'on a phone the page fits and its search field is large enough that an iPhone does not zoom in',
    phone: true,
    async run({ page, expect }) {
      await expect(page.locator('#q')).toHaveCSS('font-size', '16px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    },
  }, {
    name: 'when the model cannot be fetched, the page says so and Load can be pressed again',
    before: ({ ctx }) => ctx.route('https://huggingface.co/**', (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: 'down' })),
    async run({ page, expect }) {
      await page.click('#load');
      await expect(page.locator('#mode')).toHaveText('failed', { timeout: 14000 });
      await expect(page.locator('#status')).toContainText('Could not load the model');
      await expect(page.locator('#load')).toBeEnabled();
    },
  }, {
    name: 'the encoder loads, passes its own test and files "Pillow" under pillows',
    live: true, timeout: 90000,
    async run({ page, expect }) {
      await page.click('#load');
      await expect(page.locator('#mode')).toHaveText('ready', { timeout: 80000 });
      await page.fill('#q', 'Pillow');
      await expect(page.locator('#hits .lab').first()).toContainText('Pillow');
    },
  }],
};
