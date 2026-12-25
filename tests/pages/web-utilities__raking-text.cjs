module.exports = {
  page: '/web-utilities/raking-text.html',
  checks: [{
    name: 'the bookmarklet loads, lights the page, and Escape turns it off',
    live: true,
    async run({ page, expect }) {
      await expect(page.locator('#bm-note')).toHaveText('Drag this to your bookmarks bar.', { timeout: 15000 });
      expect(await page.locator('#bm').getAttribute('href')).toMatch(/^javascript:.{500,}/);
      const plain = await page.locator('h1').evaluate((h) => getComputedStyle(h).textShadow);
      await page.click('#try');
      await expect(page.locator('#try')).toHaveAttribute('aria-pressed', 'true');
      await page.mouse.move(300, 300);
      await page.waitForFunction((p) => getComputedStyle(document.querySelector('h1')).textShadow !== p, plain, { timeout: 8000 });
      await page.keyboard.press('Escape');
      await expect(page.locator('#try')).toHaveAttribute('aria-pressed', 'false');
      expect(await page.locator('h1').evaluate((h) => getComputedStyle(h).textShadow)).toBe(plain);
    },
  }, {
    name: 'when GitHub does not answer, the page points to the Bookmarklet Installer',
    before: ({ mock }) => mock('https://raw.githubusercontent.com/**', { status: 503, body: '' }),
    async run({ page, expect }) {
      await expect(page.locator('#bm-note a')).toHaveAttribute('href', /bookmarklet-installer\.html\?bookmarklet=raking_text\.js/, { timeout: 8000 });
    },
  }],
};
