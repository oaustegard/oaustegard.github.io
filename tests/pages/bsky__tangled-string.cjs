const X = '<img src=x onerror="window.__xss=1"></code></pre><script>window.__xss=2</scr' + 'ipt>';
const STR = { '3one': { filename: 'hello.js', description: 'first ' + X, contents: `const a = "${X}";\n` }, '3two': { filename: 'notes.md', contents: '# æøå 🫐\n[x](javascript:window.__xss=3)' } };
module.exports = {
  page: '/bsky/tangled-string.html',
  checks: [{
    name: 'shows a string by handle/rkey, adds one by its tangled.org address, and keeps hostile text as text',
    url: '/bsky/tangled-string.html?s=alice.test/3one',
    async before({ mock }) {
      await mock('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle*', { json: { did: 'did:plc:alice' } });
      await mock('https://plc.directory/**', { json: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.test' }] } });
      await mock('https://pds.test/**', r => { const v = STR[new URL(r.url()).searchParams.get('rkey')]; return v ? { json: { value: v } } : { status: 400, json: { error: 'RecordNotFound' } }; });
    },
    async run({ page, expect }) {
      await expect(page.locator('.tangled-string-filename')).toHaveText('hello.js');
      await expect(page.locator('.tangled-string code.hljs')).toHaveText(STR['3one'].contents);
      await expect(page.locator('.tangled-string-desc')).toHaveText('first ' + X);
      await page.locator('#ref').fill('https://tangled.org/strings/alice.test/3two');
      await page.locator('#picker button').click();
      await expect(page.locator('.tangled-string-filename')).toHaveText(['hello.js', 'notes.md']);
      await expect(page.locator('.tangled-string code').nth(1)).toHaveText(STR['3two'].contents);
      await page.locator('#ref').fill('alice.test/gone');
      await page.locator('#ref').press('Enter');
      await expect(page.locator('.tangled-string-error')).toContainText('getRecord failed (400) for alice.test/gone');
      expect(await page.evaluate(() => [window.__xss, document.querySelectorAll('.tangled-string img, .tangled-string script').length])).toEqual([undefined, 0]);
    },
  }],
};
