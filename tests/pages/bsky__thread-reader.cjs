const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', API = 'https://public.api.bsky.app/xrpc/';
const uri = k => `at://${DID}/app.bsky.feed.post/${k}`;
const post = (k, o = {}) => ({ uri: uri(k), cid: 'c' + k, author: { did: DID, handle: 'alice.example.com', displayName: o.name || 'Alice' }, record: { text: o.text || 'text of ' + k, facets: o.facets, createdAt: new Date(Date.now() - 36e5).toISOString() }, embed: o.embed, likeCount: 1, replyCount: o.replyCount || 0, repostCount: 0, indexedAt: new Date().toISOString() });
const node = (p, replies) => ({ $type: 'app.bsky.feed.defs#threadViewPost', post: { ...p, replyCount: Math.max(p.replyCount, (replies || []).length) }, replies });
const evil = '<img src=x onerror="window.__xss=1">';
// answers getPostThread for exactly the uris given, as the real API does
const threads = map => r => { const t = map[new URL(r.url()).searchParams.get('uri')]; return t ? (t.status ? t : { json: { thread: t } }) : { status: 400, json: { error: 'NotFound', message: 'Post not found' } }; };
const handles = mock => mock(API + 'com.atproto.identity.resolveHandle*', r => r.url().includes('alice.example.com') ? { json: { did: DID } } : { status: 400, json: { error: 'InvalidRequest' } });
const at = u => '/bsky/thread-reader.html?url=' + encodeURIComponent(u);
module.exports = {
  page: '/bsky/thread-reader.html',
  checks: [{
    name: 'shows a thread as a tree and skips deleted and blocked replies',
    phone: true,
    url: at('https://bsky.app/profile/alice.example.com/post/seed'),
    async before({ mock }) {
      await handles(mock);
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { text: 'Seed æøå 🦋 ' + evil, name: evil }), [node(post('r1'), [node(post('r2'), [])]), { $type: 'app.bsky.feed.defs#blockedPost', uri: 'at://x/y/z', blocked: true, author: { did: 'x' } }, { $type: 'app.bsky.feed.defs#notFoundPost', uri: 'at://x/y/w', notFound: true }]) }));
    },
    async run({ page, expect }) {
      await expect(page.locator('body')).toContainText('3 posts in thread');
      await expect(page.locator('#post-seed')).toContainText('Seed æøå 🦋 <img src=x');
      await expect(page.locator('#post-seed #post-r1 #post-r2')).toBeVisible();
      expect(await page.evaluate(() => [window.__xss, document.documentElement.scrollWidth > innerWidth + 2])).toEqual([undefined, false]);
    },
  }, {
    name: 'accepts every form of post address',
    async before({ mock }) { await handles(mock); await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed'), []) })); },
    async run({ page, expect }) {
      const D = encodeURIComponent(DID), box = page.locator('input[type=text]').first();
      for (const a of ['https://bsky.app/profile/alice.example.com/post/seed', 'https://bsky.app/profile/alice.example.com/post/seed/', 'https://bsky.app/profile/alice.example.com/post/seed?ref_src=embed', `https://bsky.app/profile/${DID}/post/seed`, `https://bsky.app/profile/${D}/post/seed`, uri('seed'), uri('seed') + '/', 'at://alice.example.com/app.bsky.feed.post/seed']) {
        await box.fill('nonsense'); await box.press('Enter');
        await expect(page.locator('.bg-red-50'), 'an address that is not a post').toContainText('Paste a bsky.app post URL');
        await box.fill(a); await box.press('Enter');
        await expect(page.locator('#post-seed'), a).toBeVisible({ timeout: 4000 });
      }
    },
  }, {
    name: 'a javascript: address in a post is not a link',
    url: at(uri('seed')),
    async before({ mock }) {
      const js = 'javascript:window.__xss=1';
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { text: 'Click here', facets: [{ index: { byteStart: 0, byteEnd: 5 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: js }] }], embed: { $type: 'app.bsky.embed.external#view', external: { uri: js, title: 'A card', description: 'd' } } }), []) }));
    },
    async run({ page, expect }) {
      await expect(page.locator('#post-seed')).toContainText('A card');
      expect(await page.locator('a[href^="javascript:" i]').count()).toBe(0);
    },
  }, {
    name: 'shows all the pictures of a post with five',
    url: at(uri('seed')),
    async before({ mock }) {
      await mock('https://cdn.bsky.app/**', { status: 404 });
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { embed: { $type: 'app.bsky.embed.gallery#view', items: [1, 2, 3, 4, 5].map(n => ({ $type: 'app.bsky.embed.gallery#viewImage', thumbnail: `https://cdn.bsky.app/t${n}.jpg`, fullsize: `https://cdn.bsky.app/f${n}.jpg`, alt: 'n' + n })) } }), []) }));
    },
    async run({ page, expect }) { await expect(page.locator('#post-seed a[href^="https://cdn.bsky.app/f"]')).toHaveCount(5); },
  }, {
    name: 'the play button on a video opens the post on Bluesky',
    url: at(uri('seed')),
    async before({ mock }) {
      await mock('https://video.bsky.app/**', { status: 404 });
      const video = { $type: 'app.bsky.embed.video#view', cid: 'v', playlist: 'https://video.bsky.app/p.m3u8', thumbnail: 'https://video.bsky.app/t.jpg', aspectRatio: { width: 9, height: 16 } };
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { embed: video }), []) }));
    },
    async run({ page, expect }) { await expect(page.locator('#post-seed a', { hasText: '▶' })).toHaveAttribute('href', `https://bsky.app/profile/${DID}/post/seed`); },
  }, {
    name: 'goes back to the thread view after a quote post',
    async before({ mock }) {
      const q = post('quoted');
      await mock(API + 'app.bsky.feed.getPostThread*', threads({
        [uri('quoting')]: node(post('quoting', { embed: { $type: 'app.bsky.embed.record#view', record: { $type: 'app.bsky.embed.record#viewRecord', uri: q.uri, cid: q.cid, author: q.author, value: q.record, embeds: [], indexedAt: q.indexedAt } } }), []),
        [uri('plain')]: node(post('plain'), [node(post('r1'), [])]) }));
    },
    async run({ page, expect }) {
      const box = page.locator('input[type=text]').first();
      await box.fill(uri('quoting')); await box.press('Enter');
      await expect(page.locator('h1')).toContainText('Quote Stack Viewer');
      await box.fill(uri('plain')); await box.press('Enter');
      await expect(page.locator('#post-r1')).toBeVisible();
      await expect(page.locator('h1')).toContainText('Thread Viewer');
    },
  }, {
    name: 'says so when part of a long thread could not be loaded',
    url: at(uri('seed')),
    async before({ mock }) { await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed'), [node(post('deep', { replyCount: 3 }), undefined)]), [uri('deep')]: { status: 429, json: { error: 'RateLimitExceeded' } } })); },
    async run({ page, expect }) { await expect(page.locator('body')).toContainText('some replies could not be loaded'); },
  }, {
    name: 'says so when a post has more replies than Bluesky hands out',
    url: at(uri('seed')),
    async before({ mock }) { await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { replyCount: 587 }), [node(post('r1'), [])]) })); },
    async run({ page, expect }) { await expect(page.locator('body')).toContainText('some replies could not be loaded'); },
  }],
};
