const HF = 'https://huggingface.co/austegard/latent-calculator-web/resolve/main/';
const noGpu = () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
module.exports = {
  page: '/ai-tools/latent-calculator/',
  checks: [{
    name: 'the page offers the weights Hugging Face serves, and every shard is there at its listed size',
    live: true, timeout: 40000,
    async run({ page, expect }) {
      await expect(page.locator('#variantBadge')).toHaveText('fp32 / fp16 available', { timeout: 15000 });
      const bad = await page.evaluate(async (hf) => {
        const meta = await (await fetch(hf + 'meta.json')).json(), files = new Map();
        for (const v of ['fp32', 'fp16']) for (const half of ['lower', 'upper']) {
          const g = meta.variants[v][half];
          files.set(g.model, g.model_bytes);
          for (const e of g.external) if (e.shards.length === 1) files.set(e.shards[0], e.bytes); else for (const s of e.shards) files.set(s, null);
        }
        const out = [];
        await Promise.all([...files].map(async ([f, bytes]) => {
          const r = await fetch(hf + f, { method: 'HEAD' }), n = +r.headers.get('content-length');
          if (!r.ok || (bytes && n && n !== bytes)) out.push([f, r.status, n, bytes]);
        }));
        return out;
      }, HF);
      expect(bad).toEqual([]);
    },
  }, {
    name: 'without WebGPU a failed download is reported and the button comes back',
    init: noGpu,
    async before({ ctx }) {
      const half = (n) => ({ model: n + '.onnx', model_bytes: 10, external: [] });
      const meta = { tokenizer: 'tokenizer.json', eos_token_id: 0, variants: { fp32: { lower: half('lower'), upper: half('upper') } }, query_head: half('q'), encoder: half('e') };
      const head = { 'access-control-allow-origin': '*' };
      await ctx.route(HF + '**', (r) => r.fulfill({ status: 404, headers: head, body: 'gone' }));
      await ctx.route(HF + 'meta.json', (r) => r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify(meta) }));
      await ctx.route(HF + 'tokenizer.json', (r) => r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify({ model: { vocab: { a: 0, 'Ċ': 1 }, merges: [] }, added_tokens: [] }) }));
    },
    async run({ page, expect }) {
      await page.click('#load');
      await expect(page.locator('#backend')).toHaveText('load failed', { timeout: 14000 });
      await expect(page.locator('#log')).toContainText('lower.onnx: HTTP 404');
      await expect(page.locator('#load')).toBeEnabled();
    },
  }],
};
