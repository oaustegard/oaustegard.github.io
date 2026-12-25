const { fakePds, did, range, PASSWORD } = require('../bsky-fake-pds.cjs');

const pick = async (page, which, name) => {
  await page.click(`#${which}ListDropdown`);
  await page.locator(`#${which}DropdownMenu .dropdown-item`, { hasText: name }).click({ timeout: 4000 });
};
const signIn = async (page) => {
  await page.fill('#handle', 'me.test'); await page.fill('#apppassword', PASSWORD); await page.click('#loginBtn');
  await page.waitForSelector('#listSection.active');
};
const merge = async (page) => { await page.click('#mergeBtn'); await page.waitForFunction(() => !document.getElementById('mergeBtn').disabled); };

let pds;
module.exports = {
  page: '/bsky/list-to-list.html',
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
    name: 'merges a 230-member list called "Oskar\'s friends" into one that has 170 of them: 60 records, each member once',
    async before({ ctx }) { pds = fakePds({ lists: { src: { name: "Oskar's friends", members: range(1, 230) }, dst: { name: 'Target', members: range(1, 170) } } }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await signIn(page); await pick(page, 'source', "Oskar's friends"); await pick(page, 'target', 'Target');
      await expect(page.locator('#selectedSourceList')).toHaveText("Oskar's friends");
      await merge(page);
      await expect(page.locator('#status')).toContainText('merged 60 new members');
      expect(pds.subjects().sort()).toEqual(range(171, 230).sort());
      expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(PASSWORD);
    },
  }, {
    name: 'a rate limit part way says how many went in and when to go on, and the second click adds only the rest',
    phone: true,
    async before({ ctx }) {
      pds = fakePds({ lists: { src: { name: 'Source', members: range(1, 50) }, dst: { name: 'Target' } },
        intercept: ({ nsid, state, bad }) => (nsid === 'com.atproto.repo.createRecord' && !state.lifted && state.writes.length === 20
          ? bad(429, 'RateLimitExceeded', 'Rate Limit Exceeded', { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1800) }) : null) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await pick(page, 'source', 'Source'); await pick(page, 'target', 'Target');
      await merge(page);
      await expect(page.locator('#status')).toContainText(/20 of 50 members.*Rate Limit Exceeded.*after \d/);
      pds.lifted = true;
      await merge(page);
      await expect(page.locator('#status')).toContainText('merged 30 new members');
      await expect(page.locator('#status')).not.toHaveClass(/alert-error/);
      expect(pds.subjects()).toEqual(range(1, 50));
    },
  }, {
    name: "someone else's list with HTML in its name shows as text",
    async before({ ctx }) { pds = fakePds({ lists: { dst: { name: 'Target' }, theirs: { owner: did(900), name: '<img src=x onerror="window.__xss=1">', members: range(1, 3) } } }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await signIn(page); await page.click('input[value=urlInput]');
      await page.fill('#sourceListUrl', `https://bsky.app/profile/${did(900)}/lists/theirs`); await page.click('#loadListBtn');
      await expect(page.locator('#loadedListInfo')).toContainText('(3 members)');
      await expect(page.locator('#loadedListInfo')).toContainText('<img src=x');
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
