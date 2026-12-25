const zoom = (page) => page.locator('#zoom');
module.exports = {
  page: '/fun-and-games/python-gpu/mandelbrot.html',
  checks: [{
    name: 'the GPU agrees with CPython and a shared link opens on its view',
    url: '/fun-and-games/python-gpu/mandelbrot.html?px=20000#x=-0.7436&y=0.1318&s=0.032&i=500',
    async run({ page, expect }) {
      await expect(page.locator('#check')).toContainText('✓ GPU matches CPython', { timeout: 12000 });
      await expect(zoom(page)).toContainText('100×');
      await expect(page.locator('#iters-out')).toHaveText('500');
    },
  }, {
    name: 'a link that lost its zoom or holds nonsense opens the whole set',
    url: '/fun-and-games/python-gpu/mandelbrot.html?px=20000#x=-0.75&y=0.1',
    async run({ page, expect }) {
      await expect(zoom(page)).toContainText('1.00×', { timeout: 12000 });
    },
  }, {
    name: 'another link pasted into the open tab opens',
    url: '/fun-and-games/python-gpu/mandelbrot.html?px=20000',
    async run({ page, expect }) {
      await expect(zoom(page)).toContainText('1.00×', { timeout: 12000 });
      await page.evaluate(() => { location.hash = '#x=-0.7436&y=0.1318&s=0.032&i=500'; });
      await expect(zoom(page)).toContainText('100×', { timeout: 12000 });
    },
  }],
};
