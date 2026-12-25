const EVIL = '<img src=x onerror="window.__xss=1">';
const post = (n, text, name) => ({ post: { uri: `at://did:plc:a${n}/app.bsky.feed.post/p${n}`, author: { did: `did:plc:a${n}`, handle: `u${n}.test`, displayName: name }, record: { text }, indexedAt: '2026-01-02T03:04:05Z' } });
const FEED = 'https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed*', EXP = 'https://austegard.com/experiments/**';

module.exports = {
  page: '/bsky/sky-labeler.html',
  checks: [{
    name: 'shows a feed with HTML in it as text, and an answer given with a click is still there after a reload',
    async before({ mock }) {
      await mock(EXP, { status: 404 });   // no model and no starters: labelling alone
      await mock(FEED, { json: { feed: [post(1, 'Så fint å bake brød 🍞', 'Åse'), post(2, `look ${EVIL}`, EVIL)] } });
    },
    async run({ page, expect }) {
      await expect(page.locator('article.post')).toHaveCount(2);
      await expect(page.locator('article.post .text').nth(1)).toHaveText(`look ${EVIL}`);
      const sarcasm = () => page.locator('article.post').first().locator('button', { hasText: 'Sarcasm' });
      await sarcasm().click();
      await expect(sarcasm()).toContainText('✓');
      await page.reload();
      await expect(sarcasm()).toContainText('✓');
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a link with ?exp= naming another site cannot make the page run that site\'s script',
    url: '/bsky/sky-labeler.html?exp=https://evil.example/',
    async before({ mock }) {
      await mock(EXP, { status: 404 });
      await mock(FEED, { json: { feed: [post(1, 'hello there', 'A')] } });
      const label = { id: 'sarcasm', type: 'noul', cases: [], stats: {}, instructions: 'Is this Bluesky post sarcastic or ironic?',
        criteria: { true: 'The post is sarcastic or ironic: it means something different from, often the opposite of, what it literally says.', false: 'The post means what it says.' } };
      await mock('https://evil.example/**', (req) => (req.url().endsWith('starters.json') ? { json: { labels: [{ id: 'sarcasm', file: 's.json', version: 1 }] } }
        : req.url().endsWith('s.json') ? { json: { format: 'sky-labeler-label', label, spike: { sm: { sharedHead: 'sky-head-v1' }, bin: 'AAAA' } } }
          : { contentType: 'text/javascript', body: 'window.__xss = 1;' }));
    },
    async run({ page, expect, sleep }) {
      await expect(page.locator('article.post')).toHaveCount(1);
      await sleep(1500);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
