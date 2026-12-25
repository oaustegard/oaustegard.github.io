module.exports = {
  page: '/fun-and-games/epicycles.html',
  checks: [{
    name: 'typing "hei på deg" draws HEI PÅ DEG, the capitals the box shows',
    viewport: { width: 500, height: 400 },
    init: `window.__words = []; const ft = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { __words.push(t); return ft.call(this, t, ...a); };`,
    async run({ page, expect }) {
      await page.fill('#word', 'hei på deg'); await page.press('#word', 'Enter');
      await expect.poll(() => page.evaluate(() => __words.at(-1))).toBe('HEI PÅ DEG');
      // the gold thread is on the canvas
      await page.waitForFunction(() => { const c = document.getElementById('c'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 2] < 140) n++; return n > 15; }, null, { timeout: 25000 });
    },
  }, {
    name: 'circles stay round when the window is shorter than 100vh, as in iOS Safari',
    phone: true, init: `Object.defineProperty(window, 'innerHeight', { get: () => Math.round(document.documentElement.clientHeight * 0.87) });`,
    async run({ page, expect }) {
      const r = await page.evaluate(() => { const c = document.getElementById('c'), b = c.getBoundingClientRect(); return [c.width / b.width, c.height / b.height]; });
      expect(r[1] / r[0]).toBeCloseTo(1, 2);
    },
  }],
};
