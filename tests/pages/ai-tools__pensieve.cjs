const ask = async (page, q) => {
  await page.fill('#q', q);
  await page.press('#q', 'Enter');
  await page.waitForFunction(() => !document.getElementById('go').disabled && document.querySelector('.hit'));
};

module.exports = {
  page: '/ai-tools/pensieve/',
  checks: [{
    name: 'word search finds the record, and the account and app buttons narrow it',
    before: ({ ctx }) => ctx.route('https://huggingface.co/**', (r) => r.abort()),
    async run({ page, expect }) {
      await expect(page.locator('#status')).toContainText('lexical search ready', { timeout: 12000 });
      await ask(page, 'WebRTC signaling server');
      await expect(page.locator('.hit').first()).toContainText(/WebRTC/i);
      await page.click('[data-who="muninn.austegard.com"]');
      await expect.poll(() => page.$$eval('.badge', (a) => [...new Set(a.map((x) => x.textContent))].join())).toBe('Muninn');
      await page.click('[data-app="Tangled"]');
      await expect.poll(() => page.$$eval('.kind', (a) => a.every((x) => /tangled/i.test(x.textContent)))).toBe(true);
    },
  }, {
    name: 'the encoder still loads and the search turns hybrid',
    live: true, timeout: 60000,
    async run({ page, expect }) {
      await expect(page.locator('#mode')).toHaveText('hybrid', { timeout: 45000 });
      await ask(page, "the Norwegian oil fund's ethical exclusions");
      await expect(page.locator('.hit').first()).toContainText('Norges Bank Investment Management');
    },
  }, {
    name: 'the page is no wider than a phone screen',
    phone: true,
    async run({ page, expect }) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    },
  }],
};
