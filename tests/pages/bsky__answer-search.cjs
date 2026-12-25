// A small index in the page's own file format, with stand-ins for the GPU engine, the scan and the tokenizer: these checks
// are about what the page does with the posts it finds (tests/answer-search-index.mjs covers the search itself).
const zlib = require('zlib'), crypto = require('crypto'), fs = require('fs');
const SITE = process.env.SITE || require('path').resolve(__dirname, '../..');
const JS = 'text/javascript', now = Math.floor(Date.now() / 1000);
const POSTS = ['Open weights licenses are <b>confusing</b> to most people. Ok.', 'A second post about licenses for open models.', 'Third post, nothing about law in it at all.'];
function snapshot() {
  const n = POSTS.length, codes = Buffer.alloc(n * 96), aux = Buffer.alloc(n * 8);
  const posts = zlib.gzipSync(JSON.stringify({ authors: [['old-handle.test', 'did:plc:writer'], ['x"onmouseover="window.__xss=1', 'did:plc:other']], posts: POSTS.map((_, i) => [i % 2, '3mx5jwjux322' + 'xyz'[i], now - 86400]), texts: POSTS }));
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(SITE + '/bsky/embedders/models/ettin/fold256.f32')).digest('hex');
  const head = Buffer.from(JSON.stringify({ n, d: 256, bits: 3, codes_layout: 'bitplanes', fold: { sha256 }, doc_prompt: '', newest: { t: now - 86400 }, oldest_t: now - 5 * 86400, built: new Date().toISOString(),
    sections: { codes: [0, codes.length], aux: [codes.length, aux.length], posts: [codes.length + aux.length, posts.length] } }));
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  return Buffer.concat([Buffer.from('ASNP'), len, head, codes, aux, posts]);
}
module.exports = {
  page: '/bsky/answer-search/',
  checks: [{
    name: 'a shared question is quoted from posts, and a failed page of new posts is said and fetched again later',
    url: '/bsky/answer-search/?q=open%20weights%20licenses',
    async before({ mock }) {   // the list's newer posts come in two pages, and the second fails once
      await mock('https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/bsky-answer-search-data/snapshot-256x3.bin', { body: snapshot(), contentType: 'application/octet-stream' });
      await mock('**/bsky/embedders/engine.js*', { contentType: JS, body: 'export const foldHead = (m, b) => [m, b]; export class SmallEngine { static async create() { const e = new SmallEngine(); e.dim = 256; return e; } async embed(batch) { return new Float32Array(batch.length * 256).fill(1 / 16); } }' });
      await mock('**/bsky/answer-search/scan256.js', { contentType: JS, body: `export class Scan256 { static async create() { return new Scan256(); } allocCorpus(capacity) { return { capacity }; } loadCodes() {} encode() { return {}; }
        async topk(q, c, n, k) { const m = Math.min(n, k); return { idx: Uint32Array.from({ length: m }, (_, i) => n - 1 - i), score: new Float32Array(m).fill(0.5) }; } }` });
      await mock('https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@*/**', { contentType: JS, body: 'export class Tokenizer { encode() { return { ids: [1, 2, 3] }; } }' });
      let failed = false;
      const live = { post: { uri: 'at://did:plc:livetester/app.bsky.feed.post/3zzzzzzzzzzza', indexedAt: new Date().toISOString(), author: { did: 'did:plc:livetester', handle: 'live.test' }, record: { text: 'My herring sings Norwegian ballads at midnight.' } } };
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getListFeed?*', (r) => {
        if (!new URL(r.url()).searchParams.get('cursor')) return { json: { feed: [live], cursor: 'two' } };
        if (!failed) { failed = true; return { status: 500, json: { error: 'InternalServerError' } }; }
        return { json: { feed: [] } };
      });
    },
    async run({ page, expect }) {
      await expect(page.locator('#log .picks li')).toHaveCount(3, { timeout: 20000 });
      await expect(page.locator('#log .picks')).toContainText('Open weights licenses are <b>confusing</b> to most people.');
      const links = await page.locator('#log .picks a, #log .posts a').evaluateAll((as) => as.map((a) => [a.href, a.getAttributeNames().join()]));
      expect(links.filter(([h, names]) => !/^https:\/\/bsky\.app\/profile\/did:plc:\w+\/post\/\w+$/.test(h) || /on/.test(names))).toEqual([]);
      await expect(page.locator('#status')).not.toContainText('catching up');
      expect(await page.evaluate(() => window.answers.retrieval.addNew())).toBe(1);   // the next try also gets the first page's post
      await page.fill('#q', 'herring');
      await page.press('#q', 'Enter');
      await expect(page.locator('#log .picks')).toContainText('My herring sings');
    },
  }, {
    name: 'without WebGPU a question gets an answer about what the page needs',
    phone: true, init: () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }),
    async run({ page, expect }) {
      await page.fill('#q', 'claude code pricing');
      await page.press('#q', 'Enter');
      await expect(page.locator('#log .bad')).toContainText('needs WebGPU');
    },
  }],
};
