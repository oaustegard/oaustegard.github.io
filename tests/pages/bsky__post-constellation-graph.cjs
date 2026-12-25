const DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', API = 'https://public.api.bsky.app/xrpc/', PAGE = '/bsky/post-constellation-graph.html';
const uri = k => `at://${DID}/app.bsky.feed.post/${k}`, WHEN = new Date(Date.now() - 36e5).toISOString();
const post = (k, o = {}) => ({ uri: uri(k), cid: 'c' + k, author: { did: DID, handle: 'alice.example.com', displayName: o.name || 'Alice' }, record: { text: o.text || 'text of ' + k, facets: o.facets, createdAt: WHEN }, embed: o.embed, likeCount: 1, replyCount: o.replyCount || 0, quoteCount: o.quoteCount || 0, repostCount: 0, indexedAt: WHEN });
const node = (p, replies) => ({ $type: 'app.bsky.feed.defs#threadViewPost', post: { ...p, replyCount: Math.max(p.replyCount, (replies || []).length) }, replies });
const evil = '<img src=x onerror="window.__xss=1">';
const at = u => PAGE + '?ea=1&url=' + encodeURIComponent(u);
const threads = map => r => { const t = map[new URL(r.url()).searchParams.get('uri')]; return t ? { json: { thread: t } } : { status: 400, json: { error: 'NotFound', message: 'Post not found' } }; };
const cards = page => page.locator('.graph-card');
module.exports = {
  page: PAGE,
  checks: [{
    name: 'draws a post with its replies, from an at:// address with a handle',
    phone: true,
    url: at('at://alice.example.com/app.bsky.feed.post/seed'),
    async before({ mock }) {
      await mock('https://cdn.bsky.app/**', { status: 404 });
      await mock(API + 'com.atproto.identity.resolveHandle*', { json: { did: DID } });
      const seed = node(post('seed', { text: 'Seed ' + evil, name: evil, embed: { $type: 'app.bsky.embed.gallery#view', items: [1, 2, 3, 4, 5].map(n => ({ $type: 'app.bsky.embed.gallery#viewImage', thumbnail: `https://cdn.bsky.app/t${n}.jpg`, fullsize: 'x', alt: evil })) } }), [node(post('r1'), []), node(post('r2'), [])]);
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: seed, 'at://alice.example.com/app.bsky.feed.post/seed': seed }));
    },
    async run({ page, expect }) {
      await expect(cards(page)).toHaveCount(3);
      await expect(page.locator('.graph-card.type-seed')).toContainText('Seed <img src=x');
      await expect(page.locator('.graph-card.type-seed img.embed-img')).toHaveCount(5);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a javascript: address in a post is not a link',
    url: at(uri('seed')),
    async before({ mock }) {
      const js = 'javascript:window.__xss=1';
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { text: 'Click here', facets: [{ index: { byteStart: 0, byteEnd: 5 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: js }] }], embed: { $type: 'app.bsky.embed.external#view', external: { uri: js, title: 'A card' } } }), []) }));
    },
    async run({ page, expect }) {
      await expect(cards(page)).toContainText('A card');
      expect(await page.locator('a[href^="javascript:" i]').count()).toBe(0);
    },
  }, {
    name: 'does not repeat a failed lookup every second',
    url: at(uri('seed')),
    async before({ page, mock }) {
      page.lookups = 0;
      await mock(API + 'app.bsky.feed.getPostThread*', r => {
        const u = new URL(r.url()).searchParams.get('uri');
        if (u === uri('seed')) return { json: { thread: node(post('seed'), [node(post('r1', { replyCount: 2 }), undefined)]) } };
        page.lookups++; return { status: 429, json: { error: 'RateLimitExceeded' } };
      });
    },
    async run({ page, expect, sleep }) {
      await expect(cards(page)).toHaveCount(2);
      await expect.poll(() => page.lookups, { timeout: 14000 }).toBe(1);
      await sleep(5000);
      expect(page.lookups).toBe(1);
    },
  }, {
    name: 'takes one page of quotes from a post with thousands',
    url: at(uri('seed')),
    async before({ page, mock }) {
      page.pages = 0;
      await mock(API + 'app.bsky.feed.getPostThread*', threads({ [uri('seed')]: node(post('seed', { quoteCount: 1200 }), []) }));
      await mock(API + 'app.bsky.feed.getQuotes*', () => { const p = ++page.pages; return { json: { cursor: p < 12 ? 'c' + p : undefined, posts: Array.from({ length: 100 }, (_, i) => post(`q${p}x${i}`)) } }; });
    },
    async run({ page, expect, sleep }) {
      await expect.poll(() => cards(page).count(), { timeout: 12000 }).toBeGreaterThan(50);
      await sleep(500);
      expect([page.pages, await cards(page).count()]).toEqual([1, 101]);
    },
  }, {
    name: 'a late answer for the previous post does not stop the next graph from growing',
    url: at(uri('first')),
    async before({ page, ctx }) {
      const step = {}; for (const k of ['quotes', 'replies']) step[k] = new Promise(d => { page['send_' + k] = d; });
      const map = { first: node(post('first', { quoteCount: 1 }), []), second: node(post('second'), [node(post('r1', { replyCount: 1 }), undefined)]), r1: node(post('r1'), [node(post('r2'), [])]) };
      const send = (r, json) => r.fulfill({ json, headers: { 'access-control-allow-origin': '*' } }).catch(() => {});
      await ctx.route(API + 'app.bsky.feed.getQuotes*', async r => { await step.quotes; await send(r, { posts: [post('late')] }); });
      await ctx.route(API + 'app.bsky.feed.getPostThread*', async r => { const k = new URL(r.request().url()).searchParams.get('uri').split('/').pop(); if (k === 'r1') await step.replies; await send(r, { thread: map[k] }); });
    },
    async run({ page, expect }) {
      await page.waitForRequest(/getQuotes/);
      await page.fill('#url-input', uri('second')); await page.press('#url-input', 'Enter');
      await expect(page.locator('.graph-card.type-seed')).toContainText('text of second');
      const answered = page.waitForResponse(/getQuotes/);
      page.send_quotes(); await answered; await page.waitForTimeout(300);
      page.send_replies();
      await expect(cards(page)).toHaveCount(3, { timeout: 12000 });
      await expect(page.locator('#viewport')).not.toContainText('text of late');
    },
  }],
};
