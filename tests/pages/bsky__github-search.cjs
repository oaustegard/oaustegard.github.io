// Bluesky answers are mocked: the page needs a login, and the hostile posts have to be written here.
const H = { 'access-control-allow-headers': '*' };
const link = uri => ({ index: { byteStart: 0, byteEnd: 4 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri }] });
const post = (n, text, ...uris) => ({ uri: `at://did:plc:a/app.bsky.feed.post/${n}`, author: { handle: `user${n}.test` }, record: { text, createdAt: '2026-12-24T00:00:00Z', facets: uris.map(link) } });

async function login(page, mock, search) {
  await mock('https://bsky.social/xrpc/com.atproto.server.createSession', r => r.method() === 'OPTIONS' ? { headers: H } : { headers: H, json: { accessJwt: 'test', did: 'did:plc:me', handle: 'me.test' } });
  await mock('https://bsky.social/xrpc/app.bsky.feed.searchPosts?*', r => r.method() === 'OPTIONS' ? { headers: H } : { headers: H, ...search(new URL(r.url()).searchParams) });
  await page.fill('#identifier', 'me.test');
  await page.fill('#password', 'aaaa-bbbb-cccc-dddd');
  await page.click('#login-form button');
}

module.exports = {
  page: '/bsky/github-search.html',
  checks: [{
    name: 'after login, a search lists the posts with GitHub links and asks Bluesky for exactly what was typed',
    async run({ page, expect, mock }) {
      const asked = [];
      await login(page, mock, q => { asked.push(q.get('q')); return { json: { posts: [post(1, 'a repo 🚀 på norsk', 'https://github.com/oaustegard/remex'), post(2, 'no link here')] } }; });
      await page.fill('#search-input', 'node.js "open source" -python from:austegard.com');
      await page.click('#search-button');
      await expect(page.locator('#feed .link')).toHaveCount(1);
      await expect(page.locator('#feed .links a')).toHaveAttribute('href', 'https://github.com/oaustegard/remex');
      await expect(page.locator('#feed .title a')).toHaveAttribute('href', 'https://bsky.app/profile/user1.test/post/1');
      expect(asked).toEqual(['github.com node.js "open source" -python from:austegard.com']);
    },
  }, {
    name: 'a link in a stranger\'s post cannot run script on the page',
    phone: true,
    async run({ page, expect, mock, sleep }) {
      await login(page, mock, () => ({ json: { posts: [
        post(1, '<img src=x onerror="window.__xss=1">', 'https://github.com/"autofocus/onfocus="window.__xss=2"x="'),
        post(2, 'script link', 'javascript:window.__xss=3//github.com')] } }));
      await page.click('#search-button');
      await expect(page.locator('#feed .link')).toHaveCount(2);
      await sleep(300);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(await page.evaluate(() => [...document.querySelectorAll('#feed a')].filter(a => !/^https?:\/\//.test(a.getAttribute('href')) || a.getAttributeNames().some(n => /^on|autofocus/.test(n))).length)).toBe(0);
    },
  }, {
    name: 'no hits, a rate limit and an expired login each say what happened',
    async run({ page, expect, mock }) {
      let answer = { json: { posts: [post(1, 'mentions github.com without a link')] } };
      await login(page, mock, () => answer);
      await page.click('#search-button');
      await expect(page.locator('#feed')).toContainText('No GitHub links found');
      answer = { status: 429, json: { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' } };
      await page.click('#search-button');
      await expect(page.locator('#search-error')).toContainText('limiting searches');
      answer = { status: 400, json: { error: 'ExpiredToken', message: 'Token has expired' } };
      await page.click('#search-button');
      await expect(page.locator('#login-error')).toContainText('expired');
      await expect(page.locator('#login-form')).toBeVisible();
    },
  }],
};
