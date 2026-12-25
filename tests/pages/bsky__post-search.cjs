// A small snapshot in the page's own file format, so the check does not depend on the daily one.
const zlib = require('zlib');
const PUBLISHED = 'https://raw.githubusercontent.com/oaustegard/oaustegard.github.io/bsky-post-search-data/post-search.bin';
const gz = x => zlib.gzipSync(Buffer.from(JSON.stringify(x)));
const vecs = n => zlib.gzipSync(Buffer.alloc(4 * (n + 1) + 4 * n));   // no SparseUp terms
function snapshot(posts, liked) {
  const parts = { posts: gz(posts), vecs: vecs(posts.length), liked: gz(liked), liked_vecs: vecs(liked.length) }, sections = {};
  let at = 0;
  for (const [k, b] of Object.entries(parts)) { sections[k] = [at, b.length]; at += b.length; }
  const head = Buffer.from(JSON.stringify({ sections, built: '2026-12-24T06:17:00Z', max_rkey: '3zzzzzzzzzzzz', max_like_rkey: '3zzzzzzzzzzzz', labels: ['person', 'organization'] }));
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  return Buffer.concat([Buffer.from('PSN1'), len, head, ...Object.values(parts)]);
}
const mine = (rkey, date, text, src = 'bluesky', facets = [], embed = null) => [rkey, `${date}T12:00:00Z`, text, src, null, facets, embed, null, []];
const liked = (n, date, text, facets = [], embed = null, who = ['did:plc:stranger', 'stranger.test', 'A stranger']) =>
  [`at://${who[0]}/app.bsky.feed.post/${n}`, `${date}T12:00:00Z`, text, 'bluesky', null, facets, embed, null, [], who];
const OWN = [
  mine('3aaaaaaaaaaa2', '2015-03-04', '🐦 Archive: Riding the fjord road in the rain', 'twitter'),
  mine('3aaaaaaaaaaa3', '2023-05-06', '🐘 Archive: Fjord photos from Flatøy', 'mastodon'),
  mine('3aaaaaaaaaaa4', '2026-11-12', 'A blog post about WebGPU', 'bluesky', [[2, 11, 'https://austegard.com/blog/']]),
];
const quiet = async (mock, bin, url = PUBLISHED) => {
  await mock('**/experiments/gpu-bridge/web/relay.js', { body: '', contentType: 'text/javascript' });   // no logs sent from a check
  await mock('https://cdn.jsdelivr.net/**', { status: 404 });
  await mock(url, { body: bin, contentType: 'application/octet-stream' });
};

module.exports = {
  page: '/bsky/post-search/',
  checks: [{
    name: 'typing finds the posts that use the word, and -word leaves some out',
    url: '/bsky/post-search/?catchup=0',
    before: ({ mock }) => quietSnap(mock, OWN, []),
    async run({ page, expect }) {
      await expect(page.locator('#status')).toContainText('3 posts');
      await page.fill('#q', 'fjord');
      await expect(page.locator('#results .post')).toHaveCount(2);
      await expect(page.locator('#results')).toContainText('Flatøy');
      await page.fill('#q', 'fjord -rain');
      await expect(page.locator('#results .post')).toHaveCount(1);
      await expect(page.locator('#results .date')).toHaveAttribute('href', 'https://bsky.app/profile/austegard.com/post/3aaaaaaaaaaa3');
      await page.fill('#q', 'webgpu');
      await expect(page.locator('#results .ptext a')).toHaveAttribute('href', 'https://austegard.com/blog/');
    },
  }, {
    name: 'links in a liked post by a stranger open web pages only, never script',
    url: '/bsky/post-search/?catchup=0&in=likes&q=stranger',
    phone: true,
    before: ({ mock }) => quietSnap(mock, OWN, [
      liked(1, '2026-12-01', 'stranger link', [[0, 13, 'javascript:window.__xss=1']], { link: 'javascript:window.__xss=2', title: 'stranger card' }),
      liked(2, '2026-12-02', '🐦 Archive (reply to javascript:window.__xss=3): stranger reply'),
      liked(3, '2026-12-03', 'stranger <img src=x onerror="window.__xss=4">', [[0, 8, 'https://example.com/"onmouseover="window.__xss=5']]),
    ]),
    async run({ page, expect, sleep }) {
      await expect(page.locator('#results .post')).toHaveCount(3);
      expect(await page.evaluate(() => [...document.querySelectorAll('#results a')].filter(a => !/^https?:$/.test(a.protocol) || a.getAttributeNames().some(n => n.startsWith('on'))).length)).toBe(0);
      await expect(page.locator('#results')).toContainText('stranger card');
      await expect(page.locator('#results a[href^="https://example.com/"]')).toHaveCount(1);
      await sleep(200);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a snapshot named in the page address (?data=) cannot put markup on the page',
    url: '/bsky/post-search/?catchup=0&data=https://snapshot.test/x.bin&q=fjord',
    before: ({ mock }) => quietSnap(mock, [...OWN, mine('x"><img src=x onerror="window.__xss=1">', '2026-12-05', 'fjord trap')], [], 'https://snapshot.test/x.bin'),
    async run({ page, expect, sleep }) {
      await expect(page.locator('#results .post')).toHaveCount(3, { timeout: 12000 });
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(await page.locator('#results img').count()).toBe(0);
    },
  }, {
    name: 'a topic named after something in a stranger\'s post is shown as text',
    url: '/bsky/post-search/?catchup=0', init: () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }),
    before: ({ mock }) => quietSnap(mock, OWN, []),
    async run({ page, expect, sleep }) {
      await page.evaluate(async () => {
        const { Topics, denseRows } = await import('/bsky/post-search/topics.js');
        const n = 60, q = new Int8Array(n * 100).map((_, i) => ((i * 37) % 90) - 45), box = document.body.appendChild(document.createElement('div'));
        const t = new Topics(box, { onPick() {} });
        await t.cluster({ ...denseRows(q, n, 100), n }, 6, { labeler: () => ({ labels: Array(6).fill(['<img src=x onerror="window.__xss=1">']), generic: [] }) });
        t.update([...Array(n).keys()], (d) => d % 4, 4, [0, 3]);
      });
      await expect(page.locator('.tp-name').first()).toHaveText('<img src=x onerror="window.__xss=1">');
      await sleep(200);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'the published snapshot still loads and answers a search',
    live: true, timeout: 40000,
    url: '/bsky/post-search/?catchup=0&q=webgpu',
    before: ({ mock }) => mock('**/experiments/gpu-bridge/web/relay.js', { body: '', contentType: 'text/javascript' }),
    async run({ page, expect }) {
      await expect(page.locator('#results .post').first()).toBeVisible({ timeout: 35000 });
      await expect(page.locator('#summary')).toContainText('posts');
    },
  }],
};
function quietSnap(mock, posts, likes, url) { return quiet(mock, snapshot(posts, likes), url); }
