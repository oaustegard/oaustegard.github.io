const { fakePds, did, range, ME } = require('../bsky-fake-pds.cjs');

// Who follows whom in the pretend network: 1 follows 2..251, 2 follows 300, 300 follows 301.
const FOLLOWS = { [did(1)]: range(2, 251), [did(2)]: [did(300)], [did(300)]: [did(301)] };
const followersOf = (d) => Object.keys(FOLLOWS).filter((a) => FOLLOWS[a].includes(d));
const byActor = (a) => (a.startsWith('did:') ? a : did(+a.match(/\d+/)[0]));
const profile = (d) => ({ did: d, handle: `u${+d.slice(-6)}.test`, displayName: '', followsCount: (FOLLOWS[d] || []).length, followersCount: followersOf(d).length, postsCount: 3, createdAt: '2024-01-02T03:04:05Z' });
const network = ({ nsid, q }) => {
  const page = (all, key) => { const at = +(q.get('cursor') || 0); return { json: { [key]: all.slice(at, at + 100).map(profile), ...(at + 100 < all.length ? { cursor: String(at + 100) } : {}) } }; };
  if (nsid === 'app.bsky.actor.getProfile') return { json: profile(byActor(q.get('actor'))) };
  if (nsid === 'app.bsky.actor.getProfiles') return { json: { profiles: q.getAll('actors').map(profile) } };
  if (nsid === 'app.bsky.graph.getFollows') return page(FOLLOWS[q.get('actor')] || [], 'follows');
  if (nsid === 'app.bsky.graph.getFollowers') return page(followersOf(q.get('actor')), 'followers');
  if (nsid === 'app.bsky.graph.getRelationships') return { json: { relationships: q.getAll('others').map((o) => ({ did: o, ...((FOLLOWS[q.get('actor')] || []).includes(o) ? { following: 'at://x' } : {}), ...((FOLLOWS[o] || []).includes(q.get('actor')) ? { followedBy: 'at://x' } : {}) })) } };
  return null;
};
// Stands in for the Bluesky OAuth library, already signed in; its session writes to the fake server.
const OAUTH = `export class BrowserOAuthClient { static async load() { return new BrowserOAuthClient(); }
  async init() { return { session: { did: '${ME}', getTokenInfo: async () => ({ scope: 'transition:generic' }), fetchHandler: (path, init) => fetch('https://bsky.social' + path, init) } }; } }`;

let pds;
module.exports = {
  page: '/bsky/six-degrees/',
  checks: [{
    name: 'finds the three-hop chain u1, u2, u300, u301 and calls it proven shortest',
    async before({ ctx }) { pds = fakePds({ intercept: network }); await pds.attach(ctx); },
    async run({ page, expect }) {
      await page.fill('#pa', '@u1.test'); await page.fill('#pb', 'https://bsky.app/profile/u301.test'); await page.click('#find');
      await expect(page.locator('#pOut .verdict')).toHaveText('3 hops, proven shortest.', { timeout: 12000 });
      await expect(page.locator('#pOut .path .pcard .h')).toHaveText(['@u1.test', '@u2.test', '@u300.test', '@u301.test']);
    },
  }, {
    name: 'a list of 250 accounts whose second batch fails says 200 are on it, and the next click adds the other 50 to the same list',
    init: "localStorage.setItem('six-degrees:signedIn', 'true')",
    async before({ ctx, mock }) {
      await mock('https://cdn.jsdelivr.net/npm/@atproto/oauth-client-browser*/**', { contentType: 'text/javascript', body: OAUTH });
      pds = fakePds({ intercept: (r) => (r.nsid === 'com.atproto.repo.applyWrites' && !r.state.lifted && r.state.writes.length > 200 ? r.bad(400, 'InvalidRequest', 'Something broke') : network(r)) });
      await pds.attach(ctx);
    },
    async run({ page, expect }) {
      await expect(page.locator('#acctOut')).toContainText('Signed in');
      await page.fill('#who', 'u1.test'); await page.click('#load');
      await expect(page.locator('#next')).toContainText('Last run');   // one run at a time: loading has to end first
      await page.click('button[data-run="1"]:enabled');
      const set = page.locator('details.set', { hasText: '(250)' }).first();
      await set.locator('summary').click(); await set.locator('[data-a=list]').click(); await set.locator('[data-a=create]').click();
      await expect(set.locator('.st')).toContainText('200 accounts on the list');
      pds.lifted = true; await set.locator('[data-a=create]').click();
      await expect(set.locator('.st')).toContainText('open the list');
      expect(pds.writes.filter((w) => w.collection === 'app.bsky.graph.list').length).toBe(1);
      expect(pds.subjects().sort()).toEqual(range(2, 251).sort());
    },
  }],
};
