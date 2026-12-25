const HOST = 'https://model-packs.austegard.workers.dev/**';
module.exports = {
  page: '/ai-tools/kokoro-voice/',
  checks: [{
    name: 'when the voice model cannot be fetched, the page says so and Speak stays off',
    url: '/ai-tools/kokoro-voice/?nosw',
    before: ({ mock }) => mock(HOST, { status: 503, body: 'down' }),
    async run({ page, expect }) {
      await expect(page.locator('#load-what')).toHaveText('Could not load: model: HTTP 503', { timeout: 12000 });
      await expect(page.locator('#speak')).toHaveText('Unavailable');
      await expect(page.locator('#speak')).toBeDisabled();
    },
  }, {
    name: 'text becomes the right British phonemes, and an unknown word is named',
    before: ({ mock }) => mock(HOST, { status: 503, body: 'down' }),
    async run({ page, expect }) {
      const r = await page.evaluate(async () => {
        const [{ G2P }, d] = await Promise.all([import('./g2p.js'), fetch('lexicon-gb.json').then((x) => x.json())]);
        const g = new G2P(d.gold, d.silver), a = g.phonemize('Hello [Muninn](/mˈuːnɪn/).'), b = g.phonemize('xqzvkj');
        return { ps: a.ps, unknown: b.unknown };
      });
      expect(r.ps).toMatch(/^h/);
      expect(r.ps).toContain('mˈuːnɪn');
      expect(r.unknown).toEqual(['xqzvkj']);
    },
  }, {
    name: 'the model file is still served to this site',
    live: true,
    before: ({ ctx }) => ctx.addInitScript(() => { window.realFetch = window.fetch.bind(window); }),
    async run({ page, expect }) {
      const r = await page.evaluate(async () => {
        const res = await realFetch('https://model-packs.austegard.workers.dev/kokoro-web/kokoro-v1.0-web-20261113.onnx', { method: 'HEAD' });
        return [res.status, res.headers.get('content-type')];
      });
      expect(r).toEqual([200, 'application/octet-stream']);
    },
  }],
};
