const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', SEED = `at://${DID}/app.bsky.feed.post/3kseed`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pic = n => ({ $type: 'app.bsky.embed.gallery#viewImage', thumbnail: `https://cdn.bsky.app/t${n}.png`, thumb: `https://cdn.bsky.app/t${n}.png`, fullsize: `https://cdn.bsky.app/f${n}.png`, alt: 'picture ' + n, aspectRatio: { width: 1, height: 1 } });
const post = (uri, embed) => ({ uri, cid: 'c', author: { did: DID, handle: 'alice.example.com' }, record: { text: '<b>Hello</b> æøå 🦋', createdAt: new Date().toISOString() }, embed, indexedAt: new Date().toISOString(), likeCount: 0, replyCount: 0, quoteCount: 0 });
const pictures = ctx => ctx.route('https://cdn.bsky.app/**', r => r.fulfill({ body: PNG, contentType: 'image/png' }));
module.exports = {
  page: '/bsky/post-image-show.html',
  checks: [{
    name: 'plays every image of a post, also when it has more than four',
    phone: true,
    url: '/bsky/post-image-show.html?url=' + encodeURIComponent(`https://bsky.app/profile/${DID}/post/3kseed?ref_src=x`),
    async before({ ctx, mock }) {
      await pictures(ctx);
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getQuotes*', { json: { posts: [] } });
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread*', { json: { thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: post(SEED, { $type: 'app.bsky.embed.gallery#view', items: [1, 2, 3, 4, 5].map(pic) }), replies: [] } } });
    },
    async run({ page, expect }) {
      await expect(page.locator('#counter')).toHaveText('1 / 5');
      await expect(page.locator('#body')).toHaveText('<b>Hello</b> æøå 🦋');
    },
  }, {
    name: 'plays the images found by a hashtag search',
    async before({ ctx, mock }) {
      await pictures(ctx);
      await mock('https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts*', { status: 403 });
      await mock('https://api.bsky.app/xrpc/app.bsky.feed.searchPosts*', { json: { posts: [post(SEED, { $type: 'app.bsky.embed.images#view', images: [pic(1), pic(2)] })] } });
    },
    async run({ page, expect }) {
      await page.fill('#urlInput', '#fjord');
      await page.press('#urlInput', 'Enter');
      await expect(page.locator('#counter')).toHaveText('1 / 2');
    },
  }, {
    name: 'HTML in the ?url= address shows as text',
    url: '/bsky/post-image-show.html?url=' + encodeURIComponent('https://bsky.app/profile/<img src=x onerror="window.__xss=1">/feed/x'),
    async before({ mock }) { await mock('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle*', { status: 400, json: { error: 'InvalidRequest' } }); },
    async run({ page, expect, sleep }) {
      await expect(page.locator('.error')).toContainText('Could not resolve handle');
      await sleep(500);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await expect(page.locator('.error')).toContainText('<img src=x');
    },
  }, {
    name: 'Bluesky search still answers without a login',
    live: true,
    url: '/bsky/post-image-show.html?url=%23photography',
    async run({ page, expect }) { await expect(page.locator('#counter')).toHaveText(/^1 \/ \d+/, { timeout: 14000 }); },
  }],
};
