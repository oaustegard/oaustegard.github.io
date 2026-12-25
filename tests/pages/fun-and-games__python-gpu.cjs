module.exports = {
  page: '/fun-and-games/python-gpu/',
  checks: [{
    name: 'links to the four demos and the playground, and each one is there',
    async run({ page, expect }) {
      const links = await page.locator('a[href$=".html"]').evaluateAll((as) => [...new Set(as.map((a) => a.href))].filter((h) => h.includes('/python-gpu/')));
      expect(links.map((l) => l.split('/').pop()).sort()).toEqual(['galaxy.html', 'gray-scott.html', 'mandelbrot.html', 'playground.html', 'ripples.html']);
      for (const l of links) expect(await page.evaluate((u) => fetch(u).then((r) => r.status), l)).toBe(200);
    },
  }],
};
