module.exports = {
  page: '/ai-tools/page-scrawl.html',
  checks: [{
    name: 'the bookmarklet loads, draws a mark, takes a note and copies it',
    live: true,
    async run({ page, expect, sleep }) {
      await expect(page.locator('#status')).toContainText('ready', { timeout: 12000 });
      expect(await page.getAttribute('#bm', 'href')).toMatch(/^javascript:/);
      await page.click('#bm');
      await expect(page.getByText('0 marks')).toBeVisible();
      await page.mouse.move(340, 90); await page.mouse.down();
      await page.mouse.move(460, 95, { steps: 4 }); await page.mouse.move(570, 92, { steps: 4 }); await page.mouse.up();
      await sleep(200);
      await page.keyboard.type('Make this heading green');
      await page.keyboard.press('Enter');
      await expect(page.getByText('1 mark', { exact: false }).first()).toBeVisible();
      await page.getByText('Copy', { exact: true }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Make this heading green');
    },
  }, {
    name: 'when the script cannot be fetched, the page says so and links to it',
    before: ({ mock }) => mock('https://raw.githubusercontent.com/**', { status: 404, body: 'not found' }),
    async run({ page, expect }) {
      await expect(page.locator('#status')).toHaveText('could not load the script (HTTP 404); open overlay.js');
    },
  }],
};
