const noGpu = 'Object.defineProperty(navigator, "gpu", { value: undefined });';
const painted = (page) => page.waitForFunction(() => /regions/.test(document.getElementById('meta').textContent) && document.getElementById('busy').hidden, null, { timeout: 40000, polling: 500 });

module.exports = {
  page: '/fun-and-games/self-painting.html',
  checks: [{
    name: 'the sample is traced into a playable SVG, and hiding a layer goes into the link',
    url: '/fun-and-games/self-painting.html?order=sweep&detail=24&size=700&loop=20&group=f4',
    // the page keeps its result inside a module; the finished SVG is also the first SVG it puts in a Blob
    init: noGpu + `const B = window.Blob; window.Blob = class extends B { constructor(p, o) { super(p, o); if (o?.type === 'image/svg+xml' && !window.__made && /@keyframes/.test(p[0])) window.__made = { svg: p[0] }; } };`,
    timeout: 90000,
    async run({ page, expect }) {
      await painted(page);
      const svg = await page.evaluate(() => {
        const { svg } = window.__made;
        const d = new DOMParser().parseFromString(svg, 'image/svg+xml');
        return { bad: !!d.querySelector('parsererror'), paths: d.querySelectorAll('path').length, keyframes: /@keyframes/.test(svg), loop: document.getElementById('scrub').max };
      });
      expect(svg.bad).toBe(false);
      expect(svg.paths).toBeGreaterThan(50);
      expect(svg.keyframes).toBe(true);
      expect(svg.loop).toBe('20');
      await page.locator('#layerList li input[type=checkbox]').first().uncheck();
      await page.waitForFunction(() => /edit=[^&]*:off/.test(location.search), null, { timeout: 8000, polling: 200 });
    },
  }, {
    name: 'a link with a hidden layer opens with it hidden',
    url: '/fun-and-games/self-painting.html?order=sweep&detail=24&size=700&loop=20&group=f4&edit=1:off',
    init: noGpu,
    timeout: 90000,
    async run({ page, expect }) {
      await painted(page);
      await expect(page.locator('#layerList li input[type=checkbox]').first()).not.toBeChecked();
      await expect(page.locator('#detail')).toHaveValue('24');
    },
  }, {
    name: 'a picture address that cannot be read gets a message',
    url: '/fun-and-games/self-painting.html?order=sweep&img=https://pictures.example/none.jpg',
    init: noGpu,
    before: ({ mock }) => mock('https://pictures.example/**', { status: 404, body: '' }),
    async run({ page, expect }) {
      await expect(page.locator('#busy')).toContainText("didn't give a picture", { timeout: 8000 });
    },
  }],
};
