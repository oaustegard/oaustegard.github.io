const { fakePds, did, range, PASSWORD } = require('../bsky-fake-pds.cjs');

const EVIL = '<img src=x onerror="window.__xss=1">';
const person = (d, name) => ({ did: d, handle: `u${+d.slice(-6)}.test`, displayName: name ?? '' });
const signIn = async (page) => {
  await page.fill('#handle', 'me.test'); await page.fill('#apppassword', PASSWORD); await page.click('#loginBtn');
  await page.waitForSelector('#sourceCard:not(.hidden)');
};
const target = async (page, name) => { await page.click('#targetDropdown'); await page.locator('#targetMenu .dropdown-option', { hasText: name }).first().click(); };
const add = async (page) => { await page.click('#addToListBtn'); await page.waitForFunction(() => document.getElementById('addToListBtn').textContent === 'Add to List'); };

let pds;
module.exports = {
  page: '/bsky/anything-to-list.html',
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
    name: '230 followers, read in pages of 100, go on a list that has 190 of them: 40 records, nobody twice',
    async before({ ctx }) {
      pds = fakePds({ lists: { dst: { name: "Oskar's list", members: range(1, 190) } }, intercept: ({ nsid, q }) => {
        if (nsid !== 'app.bsky.graph.getFollowers') return null;
        const at = +(q.get('cursor') || 0), all = range(1, 230);
        return { json: { followers: all.slice(at, at + 100).map((d) => person(d)), ...(at + 100 < 230 ? { cursor: String(at + 100) } : {}) } };
      } });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await page.fill('#sourceInput', '@someone.test'); await page.click('#resolveBtn');
      await page.click('input[value=followers]'); await page.click('#resolveBtn');
      await expect(page.locator('#resolvedInfo')).toContainText('230 accounts');
      await target(page, "Oskar's list"); await add(page);
      await expect(page.locator('#status')).toContainText('Added 40 accounts');
      expect(pds.subjects()).toEqual(range(191, 230));
      expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(PASSWORD);
    },
  }, {
    name: 'a display name with HTML in it shows as text, and an expired sign-in renews itself during a search',
    async before({ ctx }) {
      pds = fakePds({ lists: {}, intercept: ({ nsid, auth, state, bad }) => {
        if (nsid !== 'app.bsky.feed.searchPosts') return null;
        if (auth === 'access-1') return bad(400, 'ExpiredToken', 'Token has expired');
        return { json: { posts: [{ author: person(did(1), EVIL) }, { author: person(did(2), 'Åse Ødegård') }, { author: person(did(1), EVIL) }] } };
      } });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await page.fill('#sourceInput', 'sourdough bread'); await page.click('#resolveBtn'); await page.click('#resolveBtn');
      await expect(page.locator('#resolvedInfo')).toContainText('2 accounts');
      await page.click('#resolvedInfo summary');
      await expect(page.locator('.account-item .name').first()).toHaveText(EVIL);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(pds.refreshes).toBe(1);
    },
  }, {
    name: 'a pasted column of handles is read as handles, and each "Create New List" makes its own list',
    phone: true,
    async before({ ctx }) {
      pds = fakePds({ lists: {}, intercept: ({ nsid, q }) => (nsid === 'com.atproto.identity.resolveHandle' ? { json: { did: did(+q.get('handle').match(/\d+/)[0]) } } : null) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      const paste = async (text) => {
        await page.evaluate((t) => navigator.clipboard.writeText(t), text);
        await page.fill('#sourceInput', ''); await page.focus('#sourceInput'); await page.keyboard.press('ControlOrMeta+V'); await page.click('#resolveBtn');
      };
      await signIn(page);
      await paste('u1.test\n@u2.test\nu3.test');
      await expect(page.locator('#resolvedInfo')).toContainText('3 accounts');
      await target(page, 'Create New List'); await page.fill('#newListName', 'First'); await add(page);
      await expect(page.locator('#status')).toContainText('Added 3 accounts');
      await expect(page.locator('#targetLabel')).toHaveText('First');   // the menu names the list that the next click adds to
      await paste('u4.test\nu5.test');
      await expect(page.locator('#resolvedInfo')).toContainText('2 accounts');
      await target(page, 'Create New List'); await page.fill('#newListName', 'Second'); await add(page);
      await expect(page.locator('#status')).toContainText('Added 2 accounts');
      const made = pds.writes.filter((w) => w.collection === 'app.bsky.graph.list').map((w) => w.name);
      expect(made).toEqual(['First', 'Second']);
      expect([...pds.lists.values()].map((l) => [l.name, l.members])).toEqual([['First', range(1, 3)], ['Second', range(4, 5)]]);
    },
  }, {
    name: 'mutuals of an account with 620 follows, 450 of whom follow back: all 450, and a hashtag link with ø in it searches for #brød',
    async before({ ctx }) {
      pds = fakePds({ lists: {}, asked: [], intercept: ({ nsid, q, state }) => {
        if (nsid === 'app.bsky.graph.getRelationships') return { json: { actor: did(900), relationships: q.getAll('others').map((d) => ({ $type: 'app.bsky.graph.defs#relationship', did: d, following: 'at://x', ...(+d.slice(-6) > 170 ? { followedBy: 'at://x' } : {}) })) } };
        if (nsid === 'app.bsky.feed.searchPosts') { state.query = q.get('q'); return { json: { posts: [{ author: person(did(1)) }] } }; }
        const all = nsid === 'app.bsky.graph.getFollows' ? range(1, 620) : nsid === 'app.bsky.graph.getFollowers' ? range(171, 5000).reverse() : null, at = +(q.get('cursor') || 0);
        return all && { json: { [nsid.endsWith('s') && nsid.includes('Followers') ? 'followers' : 'follows']: all.slice(at, at + 100).map((d) => person(d)), ...(at + 100 < all.length ? { cursor: String(at + 100) } : {}) } };
      } });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await page.fill('#sourceInput', '@someone.test'); await page.click('#resolveBtn');
      await page.click('input[value=mutuals]'); await page.click('#resolveBtn');
      await expect(page.locator('#resolvedInfo')).toContainText('450 accounts');
      await page.fill('#sourceInput', 'https://bsky.app/hashtag/br%C3%B8d'); await page.click('#resolveBtn'); await page.click('#resolveBtn');
      await expect(page.locator('#resolvedInfo')).toContainText('1 accounts');
      expect(pds.query).toBe('#brød');
    },
  }, {
    name: 'a rate limit part way says how many went in, and the second click adds only the rest',
    async before({ ctx }) {
      pds = fakePds({ lists: { src: { owner: did(900), name: 'Theirs', members: range(1, 45) } },
        intercept: ({ nsid, state, bad }) => (nsid === 'com.atproto.repo.createRecord' && !state.lifted && state.writes.length === 21
          ? bad(429, 'RateLimitExceeded', 'Rate Limit Exceeded', { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1800) }) : null) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await signIn(page); await page.fill('#sourceInput', `https://bsky.app/profile/${did(900)}/lists/src`); await page.click('#resolveBtn');
      await expect(page.locator('#resolvedInfo')).toContainText('45 accounts');
      await target(page, 'Create New List'); await page.fill('#newListName', 'Copy'); await add(page);
      await expect(page.locator('#status')).toContainText(/20 of 45 accounts.*Rate Limit Exceeded.*after \d/);
      pds.lifted = true; await add(page);
      await expect(page.locator('#status')).toContainText('Added 25 accounts');
      expect(pds.writes.filter((w) => w.collection === 'app.bsky.graph.list').length).toBe(1);
      expect(pds.subjects()).toEqual(range(1, 45));
    },
  }],
};
