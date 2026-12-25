// Counts the particles drawn in one frame
const COUNT = `(() => { const { arc, fillRect } = CanvasRenderingContext2D.prototype; let n = 0; window.__particles = -1;
  CanvasRenderingContext2D.prototype.arc = function (...a) { n++; return arc.apply(this, a); };
  CanvasRenderingContext2D.prototype.fillRect = function (...a) { window.__particles = n; n = 0; return fillRect.apply(this, a); }; })()`;

module.exports = {
  page: '/fun-and-games/poetry-playground.html',
  checks: [{
    name: 'the Particle Intensity slider changes the number of particles',
    init: COUNT,
    async run({ page, expect }) {
      await page.getByText('Typography Controls').waitFor();
      const set = (v) => page.locator('input[type=range]').nth(3).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      const particles = () => page.evaluate(() => window.__particles);
      await expect.poll(particles).toBe(50);
      await set('1'); await expect.poll(particles).toBe(100);
      await set('0'); await expect.poll(particles).toBe(0);
    },
  }, {
    name: 'New Poem writes 3 to 7 lines, and the layout and size controls reach the poem',
    async run({ page, expect }) {
      await page.getByText('Typography Controls').waitFor();
      await page.getByText('New Poem').click();
      const lines = await page.locator('.fragment-line').count();
      expect(lines).toBeGreaterThanOrEqual(3); expect(lines).toBeLessThanOrEqual(7);
      await page.locator('input[type=range]').first().evaluate((e) => { e.value = 30; e.dispatchEvent(new Event('input', { bubbles: true })); });
      await page.getByRole('button', { name: 'scatter' }).click();
      const word = page.locator('.word-fragment').first();
      await expect(word).toHaveCSS('font-size', '30px'); await expect(word).toHaveCSS('position', 'absolute');
    },
  }],
};
