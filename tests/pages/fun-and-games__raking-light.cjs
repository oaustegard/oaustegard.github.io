const ready = (page) => page.waitForFunction(() => /relief/.test(document.getElementById('hud-size').textContent), null, { timeout: 25000 });
const paste = async (page, svg) => {
  await page.evaluate((t) => { document.getElementById('paste').value = t; document.getElementById('paste-apply').click(); }, svg);
  await page.waitForFunction(() => document.getElementById('paste-msg').textContent, null, { timeout: 20000 });
  return page.locator('#paste-msg').textContent();
};
const noGpu = 'Object.defineProperty(navigator, "gpu", { value: undefined });';

module.exports = {
  page: '/fun-and-games/raking-light.html',
  checks: [{
    name: 'pasted SVG is read as stacked shapes, and the embed code carries it',
    init: noGpu,
    async run({ page, expect }) {
      await ready(page);
      const svg = '<svg viewBox="0 0 200 100"><rect width="200" height="100" fill="#fa0"/><circle cx="50" cy="50" r="30" fill="#05a"/><text x="90" y="60" font-size="24">Blåbær</text></svg>';
      expect(await paste(page, svg)).toBe('Loaded.');
      await expect(page.locator('#src-name')).toHaveText('Pasted SVG');
      expect(await page.locator('#embed').inputValue()).toContain('Blåbær');
      // Paint order becomes height: one shape at the corner, two in the circle.
      const layers = await page.evaluate(async (t) => {
        const m = await import('/fun-and-games/raking-light.js');
        const img = await m.svgImage(m.heightSVG(m.normalizeSVG(t).text), 200, 100);
        const c = document.createElement('canvas'); c.width = 200; c.height = 100;
        const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 200, 100); x.drawImage(img, 0, 0);
        return [x.getImageData(5, 5, 1, 1).data[0], x.getImageData(50, 50, 1, 1).data[0]].map((v) => Math.round(Math.log(1 - v / 255) / Math.log(0.8)));
      }, svg);
      expect(layers).toEqual([1, 2]);
    },
  }, {
    name: 'markup that is not an SVG gets a message and leaves the picture alone',
    init: noGpu,
    async run({ page, expect }) {
      await ready(page);
      expect(await paste(page, '<svg><rect')).toContain('not a valid SVG');
      await expect(page.locator('#src-name')).toHaveText('Card');
    },
  }, {
    name: 'code hidden in an SVG file does not run',
    init: noGpu,
    async run({ page, expect, sleep }) {
      await ready(page);
      const wrap = (x) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30">${x}<rect width="40" height="30" fill="#c33"/></svg>`;
      expect(await paste(page, wrap('<!--><img src=x onerror="window.__xss=1">-->'))).toBe('Loaded.');
      expect(await paste(page, wrap('<div xmlns="http://www.w3.org/1999/xhtml"><iframe src="javascript:parent.__xss=2"></iframe></div>'))).toBe('Loaded.');
      expect(await paste(page, wrap('<?x ><img src=x onerror="window.__xss=3">?>'))).toBe('Loaded.');
      await sleep(700);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
