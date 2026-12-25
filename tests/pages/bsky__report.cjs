const post = (n, o = {}) => ({
  uri: `at://did:plc:a/app.bsky.feed.post/${n}`, cid: 'cid' + n, author: { did: 'did:plc:a', handle: 'a.example.com' },
  record: { text: 'post ' + n, facets: o.link ? [{ index: { byteStart: 0, byteEnd: 4 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: o.link }] }] : [] },
  embed: o.external && { $type: 'app.bsky.embed.external#view', external: o.external },
  likeCount: 5, repostCount: 2, indexedAt: new Date(Date.now() - 36e5).toISOString(),
});
const search = 'https://api.bsky.app/xrpc/app.bsky.feed.searchPosts*';
const oldSearch = 'https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts*';
const answer = (...posts) => r => ({ json: { posts: r.url().includes('sort=top') ? posts : [] } });
const icons = mock => mock('https://icons.duckduckgo.com/**', { status: 404 });
module.exports = {
  page: '/bsky/report.html',
  checks: [{
    name: 'lists shared links, from link cards and from links in the text',
    async before({ mock }) {
      await icons(mock);
      await mock(oldSearch, { status: 403 });
      await mock(search, answer(
        post(1, { external: { uri: 'https://news.example.com/story?utm=1', title: 'A story & more', description: 'About it' } }),
        post(2, { link: 'https://blog.example.org/entry' })));
    },
    async run({ page, expect }) {
      await expect(page.locator('.link')).toHaveCount(2);
      await expect(page.locator('.link-group')).toContainText('A story & more');
      await expect(page.locator('.link-group')).toContainText('blog.example.org/entry');
      await expect(page.locator('#processed-posts')).toHaveText('2 posts processed');
    },
  }, {
    name: 'HTML in a stranger\'s link title shows as text',
    async before({ mock }) {
      await icons(mock);
      const evil = '<img src=x onerror="window.__xss=1">';
      for (const u of [oldSearch, search]) await mock(u, answer(post(1, { external: { uri: 'https://news.example.com/x', title: evil, description: evil, thumb: 'https://cdn.example.com/a.jpg"onerror="window.__xss=1' } })));
      await mock('https://cdn.example.com/**', { status: 404 });
    },
    async run({ page, expect, sleep }) {
      await expect(page.locator('.link')).toHaveCount(1);
      await sleep(500);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await expect(page.locator('.link .title')).toContainText('<img src=x');
    },
  }, {
    name: 'reloading the page does not count the same post twice',
    async before({ mock }) {
      await icons(mock);
      for (const u of [oldSearch, search]) await mock(u, answer(post(1, { external: { uri: 'https://news.example.com/x', title: 'Once', description: '' } })));
    },
    async run({ page, expect }) {
      await expect(page.locator('.link .metadata')).toContainText(/1 post,\s+2 reposts,\s+5 likes/);
      await page.reload();
      await expect(page.locator('#processed-posts')).toHaveText('1 posts processed');
      await expect(page.locator('.link .metadata')).toContainText(/1 post,\s+2 reposts,\s+5 likes/);
    },
  }, {
    name: 'says so when Bluesky search fails',
    phone: true,
    async before({ mock }) { for (const u of [oldSearch, search]) await mock(u, { status: 500 }); },
    async run({ page, expect }) { await expect(page.locator('.last-updated')).toContainText('Could not load posts from Bluesky'); },
  }, {
    name: 'switching language during the first search keeps the languages apart',
    async before({ mock, ctx }) {
      await icons(mock);
      for (const u of [oldSearch, search]) await ctx.route(u, async r => {
        const lang = new URL(r.request().url()).searchParams.get('lang');
        if (lang === 'en') await new Promise(d => setTimeout(d, 1500));
        await r.fulfill({ json: { posts: [post(lang, { external: { uri: `https://${lang}.example.com/x`, title: 'Story in ' + lang, description: '' } })] }, headers: { 'access-control-allow-origin': '*' } });
      });
    },
    async run({ page, expect }) {
      await page.selectOption('#language-select', 'no');
      await expect(page.locator('.link-group')).toContainText('Story in no');
      await expect(page.locator('.link-group')).not.toContainText('Story in en');
    },
  }, {
    name: 'Bluesky search still answers without a login',
    live: true,
    async run({ page, expect }) { await expect(page.locator('.link').nth(4)).toBeVisible({ timeout: 12000 }); },
  }],
};
