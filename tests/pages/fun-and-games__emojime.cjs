// The camera films a dark room with a bright disc in it: getUserMedia is given a canvas
const CAMERA = `(() => {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1280; c.height = 720;
  const draw = () => { g.fillStyle = '#050505'; g.fillRect(0, 0, 1280, 720); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(640, 360, 150, 0, 7); g.fill(); };
  draw(); setInterval(draw, 60);
  navigator.mediaDevices.getUserMedia = async () => (window.__stream = c.captureStream(15));
})()`;
const start = async (page) => {
  await page.locator('button:has-text("Start Camera"):not([disabled])').click({ timeout: 12000 });
  await page.waitForFunction(() => document.querySelector('pre').textContent.length > 200);
};

module.exports = {
  page: '/fun-and-games/emojime.html',
  checks: [{
    name: 'a dark room is shown in dark emojis, and Stop turns the camera off',
    init: CAMERA,
    async run({ page, expect }) {
      await start(page);
      const cell = (row, col) => page.evaluate(([row, col]) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(document.querySelector('pre').textContent.split('\n')[row])][col].segment, [row, col]);
      expect(await cell(2, 2)).not.toBe('⬜');
      expect(await cell(30, 30)).not.toBe(await cell(2, 2));
      await page.getByText('Stop Camera').click();
      expect(await page.evaluate(() => window.__stream.getTracks().every((t) => t.readyState === 'ended'))).toBe(true);
    },
  }, {
    name: 'the whole mirror fits on a phone',
    phone: true, init: CAMERA,
    async run({ page, expect }) {
      await start(page);
      const [text, box, width] = await page.evaluate(() => { const pre = document.querySelector('pre'), r = document.createRange(); r.selectNodeContents(pre); const t = r.getBoundingClientRect(), b = pre.getBoundingClientRect(); return [[t.width, t.height], [b.width, b.height], document.documentElement.scrollWidth - innerWidth]; });
      expect(text[0]).toBeLessThan(box[0] * 1.05); expect(text[0]).toBeGreaterThan(box[0] * 0.85);
      expect(text[1]).toBeLessThan(box[1] * 1.05); expect(width).toBeLessThanOrEqual(0);
    },
  }],
};
