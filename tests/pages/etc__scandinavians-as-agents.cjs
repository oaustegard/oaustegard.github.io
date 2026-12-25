module.exports = {
  page: '/etc/scandinavians-as-agents.html',
  checks: [{
    name: 'the contents and the index lead to places on the page, the pictures load, and it fits a phone',
    phone: true,
    async run({ page, expect }) {
      const found = await page.evaluate(async () => {
        const images = [...document.images];
        for (const i of images) i.loading = 'eager';
        await Promise.all(images.map((i) => i.decode().catch(() => {})));
        return {
          dead: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => !document.getElementById(h.slice(1))),
          broken: images.filter((i) => !i.naturalWidth).map((i) => i.src),
          pictures: images.length,
          fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        };
      });
      expect(found).toEqual({ dead: [], broken: [], pictures: found.pictures, fits: true });
      expect(found.pictures).toBeGreaterThan(4);
      await page.goto('https://austegard.com/etc/scandinavians-as-agents.html#norwegian');
      await expect(page.locator('#norwegian')).toBeInViewport();
    },
  }],
};
