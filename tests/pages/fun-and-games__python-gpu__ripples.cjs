module.exports = {
  page: '/fun-and-games/python-gpu/ripples.html',
  checks: [{
    name: 'the GPU agrees with CPython and the mode in the address is chosen',
    url: '/fun-and-games/python-gpu/ripples.html?px=20000&mode=calm',
    async run({ page, expect }) {
      await expect(page.locator('#check')).toContainText('✓ GPU matches CPython', { timeout: 12000 });
      await expect(page.locator('#mode')).toHaveValue('calm');
    },
  }],
};
