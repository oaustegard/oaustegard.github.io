const KEEP = `const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return g.call(this, t, { ...o, preserveDrawingBuffer: true }); };`;
// share of pixels lit in at least one channel, and dark specks: pixels far darker than both neighbours above and below, or left and right
const measure = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => {
  const c = document.querySelector('canvas'), o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.drawImage(c, 0, 0);
  const W = o.width, H = o.height, d = x.getImageData(0, 0, W, H).data; let lit = 0, holes = 0;
  for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) { const p = 4 * (j * W + i); if (d[p] > 128 || d[p + 1] > 128 || d[p + 2] > 128) lit++;
    for (let k = 0; k < 3; k++) if (d[p + k] < 40 && ((d[p + k - 8] > 200 && d[p + k + 8] > 200) || (d[p + k - 8 * W] > 200 && d[p + k + 8 * W] > 200))) { holes++; break; } }
  done({ lit: lit / (W * H), holes });
})));
module.exports = {
  page: '/fun-and-games/shader.html',
  checks: [{
    name: 'draws solid bands with no dark dashes along their middle', live: true,
    viewport: { width: 400, height: 300 }, init: KEEP,
    async run({ page, expect }) {
      await page.waitForSelector('canvas'); await page.waitForTimeout(600);
      const a = await measure(page); expect(a.lit).toBeGreaterThan(0.03); expect(a.holes).toBeLessThan(5);
    },
  }, {
    name: 'the wheel zooms, and so does a pinch on a touch screen', live: true, phone: true,
    init: `const u1 = WebGLRenderingContext.prototype.uniform1f; WebGLRenderingContext.prototype.uniform1f = function (l, v) { window.__zoom = v; return u1.call(this, l, v); };`,   // zoom is the last one set each frame
    async run({ page, expect }) {
      const zoom = () => page.evaluate(() => window.__zoom);
      await expect.poll(zoom, { timeout: 15000 }).toBe(1.5);
      await page.evaluate(() => document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: 1000, cancelable: true })));
      await expect.poll(zoom, { timeout: 8000 }).toBeCloseTo(2.5, 3);
      await page.evaluate(() => { const c = document.querySelector('canvas'), t = (type, d) => c.dispatchEvent(new TouchEvent(type, { cancelable: true, touches: [-d, d].map((x, i) => new Touch({ identifier: i, target: c, clientX: 200 + x, clientY: 300 })) })); t('touchstart', 100); t('touchmove', 50); });
      await expect.poll(zoom, { timeout: 8000 }).toBeCloseTo(1.25, 3);
    },
  }, {
    name: 'without WebGL it says so', live: true,
    init: `HTMLCanvasElement.prototype.getContext = () => null;`,
    async run({ page, expect }) { await expect(page.locator('#app')).toContainText('needs WebGL', { timeout: 10000 }); },
  }],
};
