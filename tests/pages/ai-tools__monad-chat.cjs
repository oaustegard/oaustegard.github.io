const HOST = 'https://model-packs.austegard.workers.dev/**';
const noGpu = () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
module.exports = {
  page: '/ai-tools/monad-chat/',
  checks: [{
    name: 'when the weights cannot be fetched, the page says so and Send works again',
    init: noGpu,
    before: ({ mock }) => mock(HOST, { status: 503, body: 'down' }),
    async run({ page, expect }) {
      await page.fill('#q', 'Is a cat a mammal? <img src=x onerror="window.__xss=1">');
      await page.press('#q', 'Enter');
      await expect(page.locator('#status')).toContainText('Could not load', { timeout: 12000 });
      await expect(page.locator('#backend')).toHaveText('CPU (WASM)');   // no WebGPU: it says which path it takes
      await expect(page.locator('#send')).toHaveText('Send');
      await expect(page.locator('#load')).toBeEnabled();
      await expect(page.locator('.msg.user .body')).toContainText('<img src=x');
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'the three sets of weights are still served to this site',
    live: true,
    async run({ page, expect }) {
      const r = await page.evaluate(async () => {
        const { BASE, MODELS } = await import('./monad.js');
        const urls = ['model.onnx', 'tokenizer.json', ...Object.values(MODELS).map((m) => m.dir + '/model.packed')];
        return Promise.all(urls.map(async (u) => (await fetch(BASE + u, { method: 'HEAD' })).status));
      });
      expect(r).toEqual([200, 200, 200, 200, 200]);
    },
  }],
};
