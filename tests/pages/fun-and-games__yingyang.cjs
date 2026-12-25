// The page's animation is stepped with a synthetic clock, so the result does not depend on how fast the machine is.
const STEP = `
  window.__q = []; window.requestAnimationFrame = f => __q.push(f); window.__t = 0; performance.now = () => window.__t;
  window.__arcs = []; const arc = CanvasRenderingContext2D.prototype.arc;
  CanvasRenderingContext2D.prototype.arc = function (x, y, r, ...a) { if (this.canvas.id === 'c') __arcs.push([x, y, r]); return arc.call(this, x, y, r, ...a); };
  window.__step = n => { const rec = []; for (let i = 0; i < n; i++) { __t += 16; const q = __q.splice(0); __arcs.length = 0; q.forEach(f => f(__t)); rec.push([__arcs[2], __arcs[3]]); } return rec; };`;
module.exports = {
  page: '/fun-and-games/yingyang.html',
  checks: [{
    name: 'the white dot stays on the black half and the black dot on the white half, also while held',
    viewport: { width: 300, height: 300 }, init: STEP,
    async run({ page, expect }) {
      const run = () => page.evaluate(() => {
        const rec = __step(400), W = document.getElementById('c').width, c = W / 2, R = Math.round(W * 0.42);
        // the classic symbol: right half white, black lobe on top, white lobe below
        const white = ([x, y]) => Math.hypot(x - c, y - c + R / 2) < R / 2 ? false : Math.hypot(x - c, y - c - R / 2) < R / 2 ? true : x > c;
        const share = f => rec.filter(f).length / rec.length;
        return { a: share(([w]) => !white(w)), b: share(([, k]) => white(k)), moved: Math.max(...rec.map(([w]) => Math.hypot(w[0] - rec[0][0][0], w[1] - rec[0][0][1]))) / R };
      });
      const calm = await run();
      expect(calm.a).toBeGreaterThan(0.95); expect(calm.b).toBeGreaterThan(0.95); expect(calm.moved).toBeGreaterThan(0.3);
      await page.mouse.move(150, 150); await page.mouse.down();
      const held = await run(); await page.mouse.up();
      expect(held.a).toBeGreaterThan(0.8); expect(held.b).toBeGreaterThan(0.8);
    },
  }, {
    name: 'the page background shows around the circle and the link changes it',
    viewport: { width: 300, height: 300 },
    async run({ page, expect }) {
      await page.waitForFunction(() => { const c = document.getElementById('c'); return c.getContext('2d').getImageData(c.width / 2 + c.width * 0.3, c.height / 2, 1, 1).data[0] > 200; });
      expect(await page.evaluate(() => document.getElementById('c').getContext('2d').getImageData(2, 2, 1, 1).data[3])).toBe(0);
      const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const first = await bg(); await page.click('#bg'); expect(await bg()).not.toBe(first);
    },
  }],
};
