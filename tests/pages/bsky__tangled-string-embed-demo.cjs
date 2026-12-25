const X = '<img src=x onerror="window.__xss=1"></code></pre><script>window.__xss=2</scr' + 'ipt>';
const pds = value => async ({ mock }) => {
  await mock('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle*', { json: { did: 'did:plc:alice' } });
  await mock('https://plc.directory/**', { json: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.test' }] } });
  await mock('https://pds.test/**', { json: { value } });
};
module.exports = {
  page: '/bsky/tangled-string-embed-demo.html',
  checks: [{
    name: 'both ways of embedding show the string', before: pds({ filename: 'a.js', contents: 'let x = 1;' }),
    async run({ page, expect }) {
      await expect(page.locator('.tangled-string code.hljs')).toHaveText(['let x = 1;', 'let x = 1;']);
    },
  }, {
    name: 'on someone else’s site a hostile string stays text and breaks nothing', before: pds({ filename: X + '.html', description: X, contents: X.repeat(50) }),
    async run({ page, expect, mock }) {
      await mock('https://blog.example/**', { contentType: 'text/html', body: '<!doctype html><title>b</title><body><p id="own">my post</p><script src="https://austegard.com/bsky/tangled-string-embed.js" data-string="at://alice.test/sh.tangled.string/3a"></script><div data-tangled-string="alice.test/3b"></div><div data-tangled-string="nonsense"></div></body>' });
      await page.goto('https://blog.example/post');
      await expect(page.locator('.tangled-string code.hljs')).toHaveText([X.repeat(50), X.repeat(50)]);
      await expect(page.locator('.tangled-string-error')).toHaveText('tangled-string-embed: could not parse reference "nonsense"');
      await expect(page.locator('#own')).toHaveText('my post');
      expect(await page.evaluate(() => [window.__xss, document.querySelectorAll('.tangled-string img, .tangled-string script').length])).toEqual([undefined, 0]);
    },
  }],
};
