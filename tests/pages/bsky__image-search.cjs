// The GPU kernels, the query model and the tokenizer are replaced by small stand-ins: these checks are about what the
// page does with the images it finds, and must also run where there is only a software GPU.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JS = 'text/javascript';
module.exports = {
  page: '/bsky/image-search/',
  checks: [{
    name: 'a shared search fills the grid with full rows, and images of deleted posts leave no hole',
    url: '/bsky/image-search/?q=a%20cat%20asleep%20in%20a%20sunbeam',
    async before({ mock }) {
      await mock('**/bsky/image-search/tail.js', { contentType: JS, body: `export class RemexTail { static async create() { return new RemexTail(); } allocCorpus() { return {}; } loadCodes() {}
        async topk(q, m, c, n, k) { return [{ idx: Uint32Array.from({ length: k }, (_, i) => i * 7), score: Float32Array.from({ length: k }, (_, i) => 1 - i / 100) }]; } }` });
      await mock('**/bsky/image-search/engine.js', { contentType: JS, body: 'export class Eg2Engine { static async create() { return new Eg2Engine(); } async embedTo() {} }' });
      await mock('https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@*/**', { contentType: JS, body: 'export class Tokenizer { encode() { return { ids: [1, 2, 3] }; } }' });
      let n = 0;
      await mock('https://cdn.bsky.app/img/**', () => ++n % 8 === 0 ? { status: 404 } : { body: PIXEL, contentType: 'image/png' });
    },
    async run({ page, expect }) {
      await expect(page.locator('#status')).toContainText('images scanned', { timeout: 15000 });
      await page.evaluate(() => document.querySelectorAll('#grid img').forEach((i) => { i.loading = 'eager'; }));
      await page.waitForFunction(() => [...document.querySelectorAll('#grid img')].every((i) => i.complete && i.naturalWidth), null, { timeout: 8000 });
      const seen = await page.evaluate(() => ({ cols: getComputedStyle(document.getElementById('grid')).gridTemplateColumns.split(' ').length, tiles: document.querySelectorAll('#grid .tile:not([hidden])').length,
        links: [...document.querySelectorAll('#grid .tile a')].every((a) => /^https:\/\/bsky\.app\/profile\/did:(plc|web):[\w.:-]+\/post\/\w+$/.test(a.href)) }));
      expect(seen.tiles).toBeGreaterThan(20);
      expect(seen.tiles % seen.cols).toBe(0);
      expect(seen.links).toBe(true);
    },
  }, {
    name: 'without WebGPU the page says what it needs',
    phone: true, init: () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }),
    async run({ page, expect }) { await expect(page.locator('#status')).toContainText('needs WebGPU', { timeout: 15000 }); },
  }],
};
