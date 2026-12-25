// bsky/bsky-core.js: turns Bluesky posts into the text the Processor page shows.
const author = { did: 'did:plc:a', handle: 'a.example' }, enc = (s) => Buffer.byteLength(s);
const text = 'Gratulerer 🎉👩‍🚀 på Flatøy: example.com/a… 🙂 slutt', at = enc(text.slice(0, text.indexOf('example')));
module.exports = {
  page: '/bsky/processor.html',
  checks: [{
    name: 'a shortened link after emoji becomes the full address, in the right place',
    async before({ mock }) {
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread*', { json: { thread: { $type: 'app.bsky.feed.defs#threadViewPost', replies: [], post: { uri: 'at://did:plc:a/app.bsky.feed.post/3kaaa', cid: 'bafyreigq4zsipbk5w3uqkbmh2w2633c4bjxsjvhk7wjoqg2cl4mb7ye7hq', author, indexedAt: '2026-12-01T00:00:00.000Z', record: { $type: 'app.bsky.feed.post', text, createdAt: '2026-12-01T00:00:00.000Z', facets: [{ index: { byteStart: at, byteEnd: at + enc('example.com/a…') }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://example.com/a/long/path' }] }] } } } } });
    },
    async run({ page, expect }) {
      await page.locator('#url-input').fill('https://bsky.app/profile/a.example/post/3kaaa');
      await page.locator('#process-replies').click();
      await expect(page.locator('#output')).toContainText('"content"');
      expect(JSON.parse(await page.locator('#output').textContent()).content).toBe('Gratulerer 🎉👩‍🚀 på Flatøy: https://example.com/a/long/path 🙂 slutt');
    },
  }],
};
