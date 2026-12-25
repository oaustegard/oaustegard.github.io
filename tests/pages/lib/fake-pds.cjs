// Signed-in Bluesky users without Bluesky: replaces /bsky/atproto-oauth.js with a stub that is always
// signed in, and answers identity lookups, repo records and Constellation from memory. No real account,
// no request leaves the browser. Each page picks its user: await signInAs(page, 'alice') before goto.
const S32 = '234567abcdefghijklmnopqrstuvwxyz';
let last = 0;
const tid = () => { let n = BigInt(last = Math.max(last + 1, Date.now() * 1000)) << 10n, s = ''; for (let i = 0; i < 13; i++) { s = S32[Number(n & 31n)] + s; n >>= 5n; } return s; };
const didOf = name => 'did:plc:' + (name + '2222222222222222222222222').replace(/[^a-z2-7]/g, '2').slice(0, 24);

async function fakePds(ctx, state = { repo: new Map(), writes: [] }) {   // pass the first call's result to share one server between two contexts
  const { repo, writes } = state;
  const json = (r, v, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(v) });
  await ctx.route('**/gpu-bridge/web/relay.js', r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // no test logs to the live relay
  await ctx.route('**/bsky/atproto-oauth.js*', r => r.fulfill({ contentType: 'text/javascript', body: `
    export class BskyOAuth {
      constructor() { this.callback = false; this.stale = false; }
      get url() { return new URL(location.href); }
      async init() {
        if (!window.__did) return null;
        const did = window.__did;
        return { handle: window.__handle, intent: null, session: { did, signOut: async () => {}, fetchHandler: (p, o) => fetch('https://pds.test' + p, o) } };
      }
      async signIn() { throw new Error('test stub: no sign-in'); }
      async signOut() {}
    }` }));
  await ctx.route('https://plc.directory/**', r => json(r, { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.test' }] }));
  await ctx.route('https://public.api.bsky.app/**', r => {
    const h = new URL(r.request().url()).searchParams.get('handle') || '';
    return h.endsWith('.test') ? json(r, { did: didOf(h.slice(0, -5)) }) : json(r, { error: 'InvalidRequest', message: 'Unable to resolve handle' }, 400);
  });
  await ctx.route('https://constellation.microcosm.blue/**', r => {
    const q = new URL(r.request().url()).searchParams, [col, field] = (q.get('source') || '').split(':');
    const records = [...repo.values()].filter(x => x.collection === col && x.value[field] === q.get('subject')).map(x => ({ did: x.did, collection: col, rkey: x.rkey }));
    return json(r, { total: records.length, records });
  });
  await ctx.route('https://pds.test/**', r => {
    const u = new URL(r.request().url()), m = u.pathname.split('/').pop(), q = Object.fromEntries(u.searchParams), b = r.request().postDataJSON() || {};
    const key = o => `${o.repo}/${o.collection}/${o.rkey}`;
    if (m.startsWith('com.atproto.space.')) return json(r, { error: 'MethodNotImplemented' }, 501);
    if (r.request().method() === 'POST') writes.push({ m, ...b });
    if (m === 'com.atproto.repo.createRecord' || m === 'com.atproto.repo.putRecord') {
      const rkey = b.rkey || tid(), rec = { did: b.repo, collection: b.collection, rkey, uri: `at://${b.repo}/${b.collection}/${rkey}`, cid: 'cid' + tid(), value: b.record };
      repo.set(key({ ...b, rkey }), rec); return json(r, { uri: rec.uri, cid: rec.cid });
    }
    if (m === 'com.atproto.repo.deleteRecord') { repo.delete(key(b)); return json(r, {}); }
    if (m === 'com.atproto.repo.getRecord') { const x = repo.get(key(q)); return x ? json(r, { uri: x.uri, cid: x.cid, value: x.value }) : json(r, { error: 'RecordNotFound' }, 400); }
    if (m === 'com.atproto.repo.describeRepo') return json(r, { did: q.repo, handle: q.repo.slice(8).replace(/2+$/, '') + '.test' });
    if (m === 'com.atproto.repo.listRecords') {
      let l = [...repo.values()].filter(x => x.did === q.repo && x.collection === q.collection).sort((a, z) => a.rkey < z.rkey ? -1 : 1);
      if (q.reverse !== 'true') l.reverse();
      if (q.cursor) l = l.filter(x => q.reverse === 'true' ? x.rkey > q.cursor : x.rkey < q.cursor);
      return json(r, { records: l.slice(0, +(q.limit || 50)).map(({ uri, cid, value }) => ({ uri, cid, value })) });
    }
    return json(r, { error: 'MethodNotImplemented' }, 501);
  });
  return state;
}
const signInAs = (page, name) => page.addInitScript(([did, h]) => { window.__did = did; window.__handle = h; }, [didOf(name), name + '.test']);
module.exports = { fakePds, signInAs, didOf };
