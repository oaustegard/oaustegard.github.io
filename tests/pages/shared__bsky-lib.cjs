// bsky/bsky-lib.js: the app-password sign-in that List to List, Anything to List, List Scout and the Processor share.
const S = (n, more = {}) => ({ did: 'did:plc:a', handle: 'a.example', accessJwt: 'access' + n, refreshJwt: 'refresh' + n, ...more });
const store = (s) => `if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('bsky_session', ${JSON.stringify(JSON.stringify(s))}); }`;
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('bsky_session')));
const resume = (page) => page.evaluate(async () => { const lib = await import('/bsky/bsky-lib.js'); await lib.initializeLib(); return !!(await lib.checkStoredSession()); });
/* a server that takes only the newest tokens, as Bluesky does */
const server = (host, seen = []) => async ({ mock }) => {
  await mock('https://*/xrpc/com.atproto.server.*', (r) => {
    const url = new URL(r.url()), token = (r.headers().authorization || '').slice(7); seen.push(url.host);
    if (url.host !== host) return { status: 400, json: { error: 'InvalidToken', message: 'wrong server' } };
    if (url.pathname.endsWith('refreshSession')) return token === 'refresh1' ? { json: S(2) } : { status: 400, json: { error: 'ExpiredToken', message: 'expired' } };
    return token === 'access2' ? { json: { did: 'did:plc:a', handle: 'a.example' } } : { status: 400, json: { error: 'ExpiredToken', message: 'expired' } };
  });
  await mock('https://*/xrpc/app.bsky.**', { json: { lists: [], did: 'did:plc:a', handle: 'a.example' } });
};
module.exports = {
  page: '/bsky/list-to-list.html',
  checks: [{
    name: 'renewed sign-in tokens are kept, so the next visit is still signed in',
    url: '/404.html', init: store(S(1)), before: server('bsky.social'),
    async run({ page, expect }) {
      expect(await resume(page)).toBe(true);
      expect(await kept(page)).toMatchObject({ accessJwt: 'access2', refreshJwt: 'refresh2' });
    },
  }, {
    name: 'a visit while Bluesky does not answer leaves the sign-in in place',
    url: '/404.html', init: store(S(1)),
    async before({ mock }) { await mock('https://*/xrpc/**', { status: 502, body: 'bad gateway' }); },
    async run({ page, expect }) {
      expect(await resume(page)).toBe(false);
      expect(await kept(page)).toMatchObject({ refreshJwt: 'refresh1' });
    },
  }, {
    name: 'a sign-in the server has ended is forgotten',
    url: '/404.html', init: store(S(0)), before: server('bsky.social'),
    async run({ page, expect }) {
      expect(await resume(page)).toBe(false);
      expect(await kept(page)).toBeNull();
    },
  }, {
    name: "a sign-in made in Pad on the person's own server works here and stays complete",
    url: '/404.html', init: store(S(1, { pds: 'https://pds.example' })), before: server('pds.example'),
    async run({ page, expect }) {
      expect(await resume(page)).toBe(true);
      expect(await kept(page)).toMatchObject({ pds: 'https://pds.example', refreshJwt: 'refresh2' });
    },
  }, {
    name: 'someone with 230 lists gets all of them',
    url: '/404.html',
    async before({ mock }) {
      await mock('https://public.api.bsky.app/xrpc/app.bsky.graph.getLists*', (r) => {
        const from = +(new URL(r.url()).searchParams.get('cursor') || 0), did = 'did:plc:a', n = Math.min(100, 230 - from);
        const lists = Array.from({ length: n }, (_, i) => ({ uri: `at://${did}/app.bsky.graph.list/${from + i}`, cid: 'bafyreigq4zsipbk5w3uqkbmh2w2633c4bjxsjvhk7wjoqg2cl4mb7ye7hq', name: 'List ' + (from + i), purpose: 'app.bsky.graph.defs#curatelist', indexedAt: '2026-12-01T00:00:00.000Z', creator: { did, handle: 'a.example' } }));
        return { json: { lists, ...(from + n < 230 ? { cursor: String(from + n) } : {}) } };
      });
    },
    async run({ page, expect }) {
      expect(await page.evaluate(async () => { const lib = await import('/bsky/bsky-lib.js'); await lib.initializeLib(); const l = (await lib.getLists('a.example')).data.lists; return [l.length, new Set(l.map((x) => x.name)).size]; })).toEqual([230, 230]);
    },
  }],
};
