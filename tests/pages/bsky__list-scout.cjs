const { fakePds, did, range, PASSWORD } = require('../bsky-fake-pds.cjs');

const signIn = async (page) => {
  await page.fill('#handle', 'me.test'); await page.fill('#apppw', PASSWORD); await page.click('#loginBtn');
  await page.waitForSelector('#scoutCard:not([hidden])');
};
// Stands in for a finished run: n accounts in the review table, all ticked
const review = (page, dids) => page.evaluate((ds) => {
  window.scout.show(ds.map((d, i) => ({ did: d, handle: `u${i}.test`, name: i ? 'Åse' : '<img src=x onerror="window.__xss=1">', bio: '', followers: 5, hits: 3, replyFrac: 0.5, ppd: 2, share: 0.8, topicPerDay: 1.6, flags: [], checked: true,
    posts: Array.from({ length: 12 }, (_, k) => ({ p: 0.8, text: `sourdough ${k}`, t: k, reply: false })) })));
  document.getElementById('listCard').hidden = false;
}, dids);
const make = async (page) => { await page.click('#make'); await page.waitForFunction(() => !document.getElementById('make').disabled); };

let pds;
module.exports = {
  page: '/bsky/list-scout/',
  checks: [{
    name: 'the ticked accounts go on an existing list, the ones already on it are skipped, and the password is not kept',
    async before({ ctx }) { pds = fakePds({ lists: { dst: { name: 'Bakers', members: range(1, 105) } } }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await signIn(page); await review(page, range(101, 115));
      await page.selectOption('#target', { label: 'Bakers (105)' }); await make(page);
      await expect(page.locator('#made')).toContainText('Added 10 accounts (5 were already on it)');
      expect(pds.subjects()).toEqual(range(106, 115));
      expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(PASSWORD);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a new list that a rate limit stops at 8 of 20 says so, and the second click finishes the same list',
    phone: true,
    async before({ ctx }) {
      pds = fakePds({ lists: {}, intercept: ({ nsid, state, bad }) => (nsid === 'com.atproto.repo.createRecord' && !state.lifted && state.writes.length === 9
        ? bad(429, 'RateLimitExceeded', 'Rate Limit Exceeded', { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1800) }) : null) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await review(page, range(1, 20));
      await page.fill('#listName', 'Bakere'); await make(page);
      await expect(page.locator('#made')).toContainText(/8 of 20: Rate Limit Exceeded.*after \d/);
      pds.lifted = true; await make(page);
      await expect(page.locator('#made')).toContainText('Added 12 accounts (8 were already on it)');
      expect(pds.writes.filter((w) => w.collection === 'app.bsky.graph.list').map((w) => w.name)).toEqual(['Bakere']);
      expect(pds.subjects()).toEqual(range(1, 20));
    },
  }],
};
