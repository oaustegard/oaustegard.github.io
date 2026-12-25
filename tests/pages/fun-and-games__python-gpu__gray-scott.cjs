module.exports = {
  page: '/fun-and-games/python-gpu/gray-scott.html',
  checks: [{
    name: 'the GPU agrees with CPython and a preset sets the feed and kill rates',
    url: '/fun-and-games/python-gpu/gray-scott.html?px=20000',
    async run({ page, expect }) {
      await expect(page.locator('#check')).toContainText('✓ GPU matches CPython', { timeout: 12000 });
      await page.selectOption('#preset', 'mitosis');
      await expect(page.locator('#grid')).toContainText('F 0.0367 · k 0.0649');
    },
  }],
};
