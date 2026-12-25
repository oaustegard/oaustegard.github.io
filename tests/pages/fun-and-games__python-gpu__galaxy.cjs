module.exports = {
  page: '/fun-and-games/python-gpu/galaxy.html',
  checks: [{
    name: 'the GPU agrees with CPython, time runs, and Pause stops it',
    url: '/fun-and-games/python-gpu/galaxy.html?px=20000&n=64',
    async run({ page, expect }) {
      await expect(page.locator('#check')).toContainText('✓ GPU matches CPython', { timeout: 12000 });
      await expect(page.locator('#stars')).toHaveValue('64');
      await expect(page.locator('#time')).not.toHaveText('t = 0.0', { timeout: 8000 });
      await page.click('#pause');
      const t = await page.locator('#time').textContent();
      await page.waitForTimeout(400);
      expect(await page.locator('#time').textContent()).toBe(t);
    },
  }],
};
