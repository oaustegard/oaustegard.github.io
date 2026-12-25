module.exports = {
  page: '/ai-tools/cors-probe.html',
  checks: [{
    name: 'an open host reads, a closed host is blocked, and each URL is shown as typed',
    async before({ ctx, mock }) {
      await mock('https://open.example/**', req => ({ body: req.method() === 'HEAD' ? '' : 'x'.repeat(req.headers().range ? 100 : 5000), headers: { 'x-extra': '1' } }));
      await ctx.route('https://closed.example/**', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': 'https://other.example' }, body: 'secret' }));
    },
    async run({ page, expect }) {
      const box = page.locator('#urls input');
      await box.nth(0).fill('https://open.example/f.bin?a=1&region=us&copy=2');
      await box.nth(1).fill('https://closed.example/f.bin');
      await box.nth(2).fill('');
      for (let i = 0; i < 2; i++) {                          // a second run replaces the first
        await page.click('#run');
        await expect(page.locator('#status')).toContainText('done');
        await expect(page.locator('#out tbody tr')).toHaveCount(2);
      }
      const cells = page.locator('#out tbody td');
      await expect(cells.nth(0)).toHaveText('https://open.example/f.bin?a=1&region=us&copy=2');
      await expect(cells.nth(1)).toHaveText(/^200 5000 B/);
      await expect(cells.nth(3)).toHaveText(/^200 100 B/);
      await expect(cells.nth(6)).toHaveText(/^blocked: /);
    },
  }],
};
