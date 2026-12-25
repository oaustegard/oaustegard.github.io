// bsky/bsky-engagement.js: the Bluesky replies under every blog post.
const root = 'did:plc:oskar', post = (did, handle, text, facets, name) => ({ uri: `at://${did}/app.bsky.feed.post/3kaaa`, cid: 'x', author: { did, handle, displayName: name || handle }, record: { text, facets, createdAt: '2026-12-01T00:00:00Z' }, likeCount: 1, replyCount: 0, repostCount: 0, quoteCount: 0 });
const link = (byteEnd, uri) => [{ index: { byteStart: 0, byteEnd }, features: [{ $type: 'app.bsky.richtext.facet#link', uri }] }];
module.exports = {
  page: '/blog/trust-the-data-not-your-imagination.html',
  checks: [{
    name: 'a reply with a javascript: link shows as text, a web link works, and a name is not HTML',
    async before({ mock }) {
      await mock('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle*', { json: { did: root } });
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getLikes*', { json: { likes: [] } });
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getQuotes*', { json: { posts: [] } });
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread*', { json: { thread: { post: post(root, 'austegard.com', 'The post'), replies: [
        { post: post('did:plc:a', 'a.example', 'click me', link(8, 'javascript:window.__xss=1'), '<img src=x onerror="window.__xss=2">') },
        { post: post('did:plc:b', 'b.example', 'good link', link(9, 'https://example.com/a?b=1&c="2"')) }] } } });
    },
    async run({ page, expect }) {
      await expect(page.locator('.bsky-comment-body')).toHaveText(['click me', 'good link']);
      expect(await page.locator('.bsky-comment-body a').evaluateAll((a) => a.map((x) => x.getAttribute('href')))).toEqual(['https://example.com/a?b=1&c="2"']);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
