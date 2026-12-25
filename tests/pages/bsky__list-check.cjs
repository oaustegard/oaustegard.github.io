const ME = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', OWNER = 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb', PDS = 'https://pds.example';
const EVIL = '"><img src=x onerror=window.__xss=1>';
// listitem rkey -> what the record's `list` says
const ITEMS = {
  good: `at://${OWNER}/app.bsky.graph.list/good`, busy: `at://${OWNER}/app.bsky.graph.list/busy`, gone: `at://${OWNER}/app.bsky.graph.list/gone`,
  evil: `at://${OWNER}/app.bsky.graph.list/${EVIL}`, junk: 'not a list',
};
const row = (page, name) => page.locator('ul.rows > li', { hasText: name });

module.exports = {
  page: '/bsky/list-check/',
  checks: [{
    name: 'lists an account is on, one the AppView is too busy to serve (unconfirmed, not "hidden"), one it hides, and two broken records',
    url: `/bsky/list-check/?actor=${ME}`,
    async before({ mock }) {
      await mock('https://plc.directory/**', { json: { service: [{ id: '#atproto_pds', serviceEndpoint: PDS }] } });
      await mock('https://slingshot.microcosm.blue/**', { status: 404, json: { error: 'RecordNotFound' } });
      await mock('https://constellation.microcosm.blue/**', (req) => {
        const u = new URL(req.url());
        if (u.pathname === '/links/count') return { json: { total: 5 } };
        if (u.searchParams.get('collection') === 'app.bsky.graph.starterpack') return { json: { total: 0, linking_records: [], cursor: null } };
        return { json: { total: 5, cursor: null, linking_records: Object.keys(ITEMS).map((rkey) => ({ did: OWNER, collection: 'app.bsky.graph.listitem', rkey })) } };
      });
      await mock(`${PDS}/**`, (req) => {
        const q = new URL(req.url()).searchParams;
        if (q.get('collection') === 'app.bsky.graph.listitem') return { json: { value: { subject: ME, list: ITEMS[q.get('rkey')], createdAt: '2026-01-02T03:04:05Z' } } };
        if (q.get('collection') === 'app.bsky.graph.list') return { json: { value: { name: `list ${q.get('rkey').slice(0, 4)}`, purpose: 'app.bsky.graph.defs#curatelist' } } };
        return { json: { records: [] } };
      });
      await mock('https://public.api.bsky.app/**', (req) => {
        const u = new URL(req.url()), list = u.searchParams.get('list') || '';
        if (u.pathname.endsWith('getProfile')) return { json: { did: ME, handle: 'someone.test', displayName: EVIL } };
        if (list.endsWith('/busy')) return { status: 429, json: { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' } };
        if (!list.endsWith('/good')) return { status: 400, json: { error: 'InvalidRequest', message: 'List not found' } };
        return { json: { list: { uri: list, name: 'Bakere på Bluesky', purpose: 'app.bsky.graph.defs#curatelist', listItemCount: 12, creator: { did: OWNER, handle: 'owner.test' } }, items: [] } };
      });
    },
    async run({ page, expect }) {
      await expect(page.locator('#status')).toContainText('Done: 5 listitems checked, on 1 list in effect');
      await expect(row(page, 'Bakere på Bluesky')).toContainText('12 members');
      await expect(row(page, 'list gone')).toContainText('list hidden');
      await expect(row(page, 'list busy')).toContainText('unconfirmed');
      await expect(row(page, 'does not name a list')).toHaveCount(1);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'finds qntm.org in the starter pack "Tech Folks"',
    live: true, timeout: 40000,
    url: '/bsky/list-check/?actor=qntm.org&list=' + encodeURIComponent('https://bsky.app/starter-pack/pfrazee.com/3l2stmy4ote2b'),
    async run({ page, expect }) { await expect(page.locator('#verdict')).toContainText('is on', { timeout: 35000 }); },
  }],
};
