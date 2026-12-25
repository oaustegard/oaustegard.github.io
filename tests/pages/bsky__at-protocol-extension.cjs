module.exports = {
  page: '/bsky/at-protocol-extension.html',
  checks: [{
    name: 'shows the extension’s README from GitHub and links to the project', live: true,
    async run({ page, expect }) {
      await page.waitForFunction(() => (document.querySelector('zero-md')?.shadowRoot?.textContent || '').length > 500, null, { timeout: 14000 });
      await expect(page.locator('zero-md h1').first()).toContainText(/protocol/i);
      await expect(page.locator('body > p a')).toHaveAttribute('href', /github\.com\/oaustegard\/at-protocol-extension/);
    },
  }],
};
