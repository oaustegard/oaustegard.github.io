// The GPU engines, the scan and the tokenizer are replaced by small stand-ins: these checks are about what the page does
// with the posts it finds, and must also run where there is only a software GPU.
const JS = 'text/javascript';
module.exports = {
  page: '/bsky/embedders/',
  checks: [{
    name: 'one search fills all three columns with posts, each linked by its author\'s permanent id',
    url: '/bsky/embedders/?q=bluesky%20custom%20feeds',
    async before({ mock }) {
      await mock('**/bsky/embedders/tail.js', { contentType: JS, body: `let made = 0; export class RemexTail { static async create() { const t = new RemexTail(); t.at = 5000 * made++; return t; } allocCorpus() { return {}; } loadCodes() {}
        async topk(q, m, c, n, k) { return [{ idx: Uint32Array.from({ length: k }, (_, i) => this.at + i * 7), score: Float32Array.from({ length: k }, (_, i) => 1 - i / 100) }]; } }` });
      await mock('**/bsky/embedders/engine.js', { contentType: JS, body: 'export class SmallEngine { static async create() { return new SmallEngine(); } async embed() { return new Float32Array(768); } destroy() {} }' });
      await mock('**/bsky/image-search/engine.js', { contentType: JS, body: 'export class Eg2Engine { static async create() { return new Eg2Engine(); } async embed() { return new Float32Array(768); } destroy() {} }' });
      await mock('https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@*/**', { contentType: JS, body: 'export class Tokenizer { encode() { return { ids: [1, 2, 3] }; } }' });
    },
    async run({ page, expect }) {
      for (const id of ['ettin', 'leaf', 'eg2']) await expect(page.locator(`#col-${id} ol li`)).toHaveCount(10, { timeout: 25000 });
      const links = await page.locator('.col ol li .meta a').evaluateAll((as) => as.map((a) => a.href));
      expect(links.filter((h) => !/^https:\/\/bsky\.app\/profile\/did:(plc|web):[\w.:-]+\/post\/\w+$/.test(h))).toEqual([]);
      await expect(page.locator('#agree')).toContainText('0/10');
    },
  }, {
    name: 'without WebGPU the page says what it needs',
    phone: true, init: () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }),
    async run({ page, expect }) { await expect(page.locator('#status')).toContainText('needs WebGPU', { timeout: 15000 }); },
  }],
};
