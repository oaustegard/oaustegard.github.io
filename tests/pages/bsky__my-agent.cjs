const fs = require('fs');
const API = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?*';
const post = (n, text, extra = {}) => ({ uri: `at://did:plc:a${n}/app.bsky.feed.post/3k${n}`, indexedAt: new Date(Date.now() - n * 60000).toISOString(),
  author: { did: `did:plc:a${n}`, handle: `user${n}.test`, displayName: `User ${n}`, ...extra }, record: { text, createdAt: new Date(Date.now() - n * 60000).toISOString() } });
const noModel = mock => mock('https://cdn.jsdelivr.net/**', { status: 404 });   // the 23 MB sentence model; words alone then decide
const search = (mock, feed, days = { json: { posts: [], hitsTotal: 0 } }) => mock(API, r => new URL(r.url()).searchParams.has('since') ? days : feed);

module.exports = {
  page: '/bsky/my-agent.html',
  checks: [{
    name: 'the tiles add up to the data file and new posts appear sorted by kind',
    async before({ mock }) {
      await noModel(mock);
      await search(mock, { json: { posts: [post(1, 'my agent wrote the code, opened a pull request and fixed the tests using claude'), post(2, 'my agent sold my novel to a publisher! book out next year'), post(3, 'no phrase here')] } });
    },
    async run({ page, expect, SITE }) {
      const d = JSON.parse(fs.readFileSync(SITE + '/bsky/my-agent-data.json', 'utf8'));
      const total = ['ai', 'human', 'unknown'].reduce((s, k) => s + d[k].reduce((a, b) => a + b, 0), 0);
      await expect(page.locator('#t-total')).toHaveText(total.toLocaleString('en-US'));
      await expect(page.locator('#feed li')).toHaveCount(2);
      await expect(page.locator('#feed li', { hasText: 'pull request' })).toHaveAttribute('data-cls', 'ai');
      await expect(page.locator('#feed li', { hasText: 'novel' })).toHaveAttribute('data-cls', 'human');
      await expect(page.locator('#c1 svg rect').first()).toBeAttached();
    },
  }, {
    name: 'when Bluesky\'s search refuses, the page says so and does not claim the missing days were fetched',
    phone: true,
    async before({ mock }) { await noModel(mock); await mock(API, { status: 429, json: { error: 'RateLimitExceeded' } }); },
    async run({ page, expect }) {
      await expect(page.locator('#live-txt')).toContainText('search unavailable');
      await expect(page.locator('#fill-note')).not.toContainText('Fetching');
      const note = await page.locator('#fill-note').textContent();
      if (note) expect(note).toContain('did not answer');
      expect(note).not.toContain('fetched and classified live');
    },
  }, {
    name: 'post text, names and handles by strangers stay text',
    async before({ mock }) {
      const x = '<img src=x onerror="window.__xss=1">';
      await noModel(mock);
      await search(mock, { json: { posts: [post(1, `my agent ${x}`, { displayName: x, handle: x })] } });
    },
    async run({ page, expect, sleep }) {
      await expect(page.locator('#feed li')).toHaveCount(1);
      await sleep(200);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await expect(page.locator('#feed .who b')).toHaveText('<img src=x onerror="window.__xss=1">');
    },
  }],
};
