module.exports = {
  page: '/etc/housing-affordability.html',
  checks: [{
    name: 'all five charts draw, with years written as 1970 and the brackets adding up to 100 metros',
    phone: true,
    async run({ page, expect }) {
      await expect.poll(() => page.evaluate(() => Object.keys(Chart.instances).length)).toBe(5);
      const charts = await page.evaluate(() => Object.fromEntries(Object.values(Chart.instances).map((c) => [c.canvas.id, { x: c.scales.x.ticks.map((t) => String(t.label)), sums: c.data.datasets.map((d) => d.data.reduce((a, v) => a + (v.y ?? v), 0)) }])));
      for (const id of ['chart-timeline', 'chart-scissors']) {
        expect(charts[id].x).toContain('1970');
        for (const label of charts[id].x) expect(label).toMatch(/^\d{4}$/);
      }
      expect(charts['chart-distribution'].sums).toEqual([100, 100]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    },
  }],
};
