module.exports = {
  page: '/ai-tools/ui-sdk-preact/',
  checks: [{
    name: 'a component opens from its address and its example works',
    url: '/ai-tools/ui-sdk-preact/#accordion',
    async run({ page, log, expect }) {
      await expect(page.locator('h1, h2').filter({ hasText: 'Accordion' }).first()).toBeVisible();
      const trigger = page.locator('main button[aria-expanded="false"]').first();
      const name = (await trigger.textContent()).trim();
      await trigger.click();
      await expect(page.locator('main button[aria-expanded="true"]').filter({ hasText: name }).first()).toBeVisible();
      expect(log.filter((l) => l.startsWith('pageerror'))).toEqual([]);
    },
  }],
};
