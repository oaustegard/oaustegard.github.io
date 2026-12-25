const { fakePds, range, PASSWORD } = require('../bsky-fake-pds.cjs');

const signIn = async (page) => {
  await page.fill('#handle', 'me.test'); await page.fill('#apppassword', PASSWORD); await page.click('#loginBtn');
  await page.waitForSelector('#packSection.active');
  await page.fill('#packurl', 'https://bsky.app/starter-pack/me.test/3kabc');
};
const convert = async (page) => { await page.click('#convertBtn'); await page.waitForFunction(() => !document.getElementById('convertBtn').disabled); };

let pds;
module.exports = {
  page: '/bsky/starterpack-to-list.html',
  checks: [{
    name: 'Sign out forgets the tokens and shows the sign-in form again',
    phone: true,
    async before({ ctx }) { pds = fakePds({ lists: { dst: { name: 'Target' } } }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await signIn(page);
      expect(await page.evaluate(() => !!localStorage.getItem('bsky_session'))).toBe(true);
      await expect(page.locator('#signedIn')).toContainText('Signed in as @me.test');
      await page.locator('#signedIn button').click();
      await expect(page.locator('#loginBtn')).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('bsky_session'))).toBeNull();
    },
  }, {
    name: 'a 150-member pack goes on a list that has 110 of them: 40 records, nobody twice',
    async before({ ctx }) { pds = fakePds({ pack: { name: 'Pack', list: 'pack' }, lists: { pack: { name: 'Pack', purpose: 'referencelist', members: range(1, 150) }, dst: { name: "Oskar's list", members: range(1, 110) } } }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await signIn(page); await page.click('#listDropdown');
      await page.locator('#dropdownMenu .dropdown-item', { hasText: "Oskar's list" }).click();
      await expect(page.locator('#selectedList')).toHaveText("Oskar's list");
      await convert(page);
      await expect(page.locator('#status')).toContainText('Conversion complete!');
      expect(pds.subjects()).toEqual(range(111, 150));
    },
  }, {
    name: 'a new list that stops at 20 of 45 says so, and the second click finishes the same list',
    phone: true,
    async before({ ctx }) {
      pds = fakePds({ pack: { name: 'Pack', list: 'pack' }, lists: { pack: { name: 'Pack', purpose: 'referencelist', members: range(1, 45) } },
        intercept: ({ nsid, state, bad }) => (nsid === 'com.atproto.repo.createRecord' && !state.lifted && state.writes.length === 21
          ? bad(429, 'RateLimitExceeded', 'Rate Limit Exceeded', { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1800) }) : null) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await page.click('#listDropdown'); await page.click('.create-new'); await page.fill('#newListName', 'Nye venner 🎿');
      await convert(page);
      await expect(page.locator('#status')).toContainText('20 of 45 members');
      pds.lifted = true;
      await convert(page);
      await expect(page.locator('#status')).toContainText('Conversion complete!');
      expect(pds.writes.filter((w) => w.collection === 'app.bsky.graph.list').map((w) => w.name)).toEqual(['Nye venner 🎿']);
      expect(pds.subjects()).toEqual(range(1, 45));
    },
  }],
};
