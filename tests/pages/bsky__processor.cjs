// Bluesky's client library comes from esm.sh as on the real page; the posts are mocked.
const did = n => 'did:plc:' + 'abcdefghijklmnopqrstuvwx'.slice(0, 23) + n;
const CID = 'bafyreiavodzmc3gaacrzn7bsmftz64z453gkuubjzrbfxgrzcmhyqrsxky';
const post = (who, key, text, minute, extra = {}) => ({ uri: `at://${did(who)}/app.bsky.feed.post/${key}`, cid: CID, author: { did: did(who), handle: `user${who}.test` },
  record: { $type: 'app.bsky.feed.post', text, createdAt: `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z` }, indexedAt: `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`, likeCount: 0, repostCount: 0, ...extra });
const node = (p, replies = [], parent) => ({ $type: 'app.bsky.feed.defs#threadViewPost', post: p, replies, ...(parent ? { parent } : {}) });
const A = 'a', B = 'b', C = 'c';
const root = post(A, 'root', 'Root post', 0, { likeCount: 5 });
const THREAD = node(root, [
  node(post(B, 'r1', 'A question', 3), [node(post(A, 'r2', 'An answer', 9))]),
  node(post(C, 'r3', 'Just a comment', 20)),
  { $type: 'app.bsky.feed.defs#blockedPost', uri: `at://${did(C)}/app.bsky.feed.post/gone`, blocked: true, author: { did: did(C) } },
  { $type: 'app.bsky.feed.defs#notFoundPost', uri: `at://${did(C)}/app.bsky.feed.post/deleted`, notFound: true },
]);
const api = 'https://public.api.bsky.app/xrpc/app.bsky.';
const POST_URL = 'https://bsky.app/profile/usera.test/post/root';
const ready = page => page.waitForFunction(() => document.getElementById('app').style.display === 'block', null, { timeout: 25000 });
const json = async page => JSON.parse(await page.locator('#output').textContent());

module.exports = {
  page: '/bsky/processor.html',
  checks: [{
    name: 'a shared link gives the reply tree as JSON, without names and without deleted or blocked posts',
    live: true, timeout: 60000,
    url: '/bsky/processor.html?mode=replies&url=' + encodeURIComponent(POST_URL),
    before: ({ mock }) => mock(api + 'feed.getPostThread?*', { json: { thread: THREAD } }),
    async run({ page, expect }) {
      await ready(page);
      await expect(page.locator('#output')).toContainText('Root post');
      const t = await json(page);
      expect(t).toEqual({ id: 1, author: 'p1', content: 'Root post', likes: 5, replies: [
        { id: 2, author: 'p2', content: 'A question', delay: '3m', replies: [{ id: 3, author: 'p1', content: 'An answer', delay: '9m' }] },
        { id: 4, author: 'p3', content: 'Just a comment', delay: '20m' }] });
      expect(await page.locator('#output').textContent()).not.toMatch(/did:plc|user[abc]\.test/);
    },
  }, {
    name: 'a post that is gone, and a rate limit, are reported and the buttons work again',
    live: true, timeout: 60000,
    async run({ page, expect, mock }) {
      await ready(page);
      let answer = { status: 400, json: { error: 'NotFound', message: 'Post not found: at://x' } };
      await mock(api + 'feed.getPostThread?*', () => answer);
      await page.fill('#url-input', POST_URL);
      await page.evaluate(() => document.getElementById('process-replies').click());
      await expect(page.locator('#error')).toContainText('Post not found');
      answer = { status: 429, json: { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' } };
      await page.evaluate(() => document.getElementById('process-reverse').click());
      await expect(page.locator('#error')).toContainText('Rate Limit');
      await expect(page.locator('#process-replies')).toBeEnabled();
      await expect(page.locator('#process-replies')).toHaveText('Process Replies');
    },
  }, {
    name: 'quotes are listed even when one of them has an alt text longer than Bluesky\'s library allows',
    live: true, timeout: 60000,
    async run({ page, expect, mock }) {
      await ready(page);
      await mock(api + 'actor.getProfile?*', { json: { did: did(A), handle: 'usera.test' } });
      await mock(api + 'feed.getPostThread?*', { json: { thread: node(root) } });
      const video = { $type: 'app.bsky.embed.video#view', cid: CID, playlist: 'https://video.bsky.app/x.m3u8', alt: 'long '.repeat(400) };
      await mock(api + 'feed.getQuotes?*', { json: { uri: root.uri, posts: [post(B, 'q1', 'Quoting <b>this</b>', 5, { embed: video }), post(C, 'q2', 'Me too', 7, { likeCount: 9 })] } });
      await page.fill('#url-input', POST_URL);
      const b = await page.locator('#process-quotes').boundingBox();   // one click by a mouse that has just arrived on the button
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForFunction(() => document.getElementById('quote-filters').style.display === 'block');
      await page.mouse.down(); await page.mouse.up();
      await expect(page.locator('#output')).toContainText('Me too');
      expect((await json(page)).quotePosts.map((q) => [q.author, q.content, q.likes])).toEqual([['p3', 'Me too', 9], ['p2', 'Quoting <b>this</b>', undefined]]);
    },
  }, {
    name: 'on a phone one tap on a button processes the post, and both option groups are in view below it',
    live: true, phone: true, timeout: 60000,
    async run({ page, expect, mock }) {
      await ready(page);
      await mock(api + 'feed.getPostThread?*', { json: { thread: THREAD } });
      await page.fill('#url-input', POST_URL);
      const b = await page.locator('#process-replies').boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await expect(page.locator('#output')).toContainText('Root post');
      await expect(page.locator('#reply-filter-p1')).toBeVisible();
      await expect(page.locator('#quote-sort-chronological')).toBeVisible();
    },
  }],
};
