const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', API = 'https://public.api.bsky.app/xrpc/';
const post = (k, text, o = {}) => ({ uri: `at://${DID}/app.bsky.feed.post/${k}`, cid: k, author: { did: o.did || DID, handle: o.handle || 'alice.example.com', displayName: o.name || 'Alice' }, record: { text, createdAt: new Date(Date.now() - 36e5).toISOString() }, likeCount: 7, repostCount: 2, quoteCount: 1, replyCount: 1, indexedAt: new Date().toISOString() });
const evil = '<img src=x onerror="window.__xss=1">';
module.exports = {
  page: '/bsky/bsky-engagement-demo.html',
  checks: [{
    name: 'Load shows the likes, reposts and replies of a post',
    phone: true,
    async before({ mock }) {
      await mock(API + 'com.atproto.identity.resolveHandle*', { json: { did: DID } });
      await mock(API + 'app.bsky.feed.getLikes*', { json: { likes: [] } });
      await mock(API + 'app.bsky.feed.getQuotes*', { json: { posts: [] } });
      await mock(API + 'app.bsky.feed.getPostThread*', { json: { thread: { post: post('seed', 'root'), replies: [{ post: post('r1', 'A reply æøå ' + evil, { did: 'did:plc:b', handle: 'bob.example.com', name: evil }) }] } } });
    },
    async run({ page, expect, sleep }) {
      await page.fill('#uri-input', 'https://bsky.app/profile/alice.example.com/post/seed?ref_src=x');
      await page.click('text=Load');
      await expect(page.locator('.bsky-stats')).toContainText(/7\s*likes\s*3\s*reposts\s*1\s*reply/);
      await expect(page.locator('.bsky-comments-list')).toContainText('A reply æøå <img src=x');
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'says so when the post cannot be loaded',
    url: '/bsky/bsky-engagement-demo.html?uri=' + encodeURIComponent(evil),
    async before({ mock }) { await mock(API + '**', { status: 500, json: {} }); },
    async run({ page, expect }) {
      await expect(page.locator('#demo-target')).toContainText('Could not load that post. Invalid Bluesky URI: <img src=x');
      await page.fill('#uri-input', `at://${DID}/app.bsky.feed.post/seed`);
      await page.click('text=Load');
      await expect(page.locator('#demo-target')).toContainText('Thread fetch failed: 500');
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'shows a real post from ?uri=',
    live: true,
    url: '/bsky/bsky-engagement-demo.html?uri=' + encodeURIComponent('https://bsky.app/profile/austegard.com/post/3n3zegg7lt22v'),
    async run({ page, expect }) { await expect(page.locator('.bsky-stats')).toContainText(/\d+\s*likes/, { timeout: 12000 }); },
  }],
};
