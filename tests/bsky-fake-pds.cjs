// A pretend Bluesky server for the checks of the pages that read and write lists (tests/pages/bsky__*.cjs).
// It answers bsky.social and the public AppView from memory, so a check can sign in, page through lists and
// write records without anything reaching Bluesky.
//   const pds = fakePds({ lists: { friends: { name: "Oskar's friends", members: [did(1), did(2)] } } });
//   await pds.attach(ctx);   ... drive the page ...   pds.writes: every record the page created, in order
const ME = 'did:plc:me222222222222222222222x', NOW = '2026-01-02T03:04:05.000Z', CID = 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a';
const did = (n) => 'did:plc:m' + String(n).padStart(23, '0');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => did(a + i));

function fakePds(o = {}) {
  const lists = new Map(), names = o.names || {}, state = { writes: [], calls: [], logins: [], token: 1, refreshes: 0 };
  const uriOf = (rkey, owner = ME) => `at://${owner}/app.bsky.graph.list/${rkey}`;
  const actor = (d) => ({ did: d, handle: d === ME ? 'me.test' : `u${+d.slice(-6)}.test`, displayName: names[d] ?? '' });
  for (const [rkey, l] of Object.entries(o.lists || {})) lists.set(uriOf(rkey, l.owner), { name: l.name, purpose: l.purpose || 'curatelist', owner: l.owner || ME, members: [...(l.members || [])] });
  const view = (uri, l) => ({ uri, cid: CID, name: l.name, purpose: 'app.bsky.graph.defs#' + l.purpose, listItemCount: l.members.length, indexedAt: NOW, creator: { ...actor(l.owner), indexedAt: NOW } });
  const bad = (status, error, message, headers) => ({ status, json: { error, message }, headers });
  const session = () => ({ did: ME, handle: 'me.test', email: 'me@example.test', emailConfirmed: true, active: true, accessJwt: `access-${state.token}`, refreshJwt: `refresh-${state.token}` });

  function write(collection, record) {
    const uri = `at://${ME}/${collection}/r${state.writes.length}`;
    state.writes.push({ collection, ...record });
    if (collection === 'app.bsky.graph.list') lists.set(uri, { name: record.name, purpose: 'curatelist', owner: ME, members: [] });
    else { const l = lists.get(record.list); if (l && !l.members.includes(record.subject)) l.members.push(record.subject); }   // like the AppView: a second record for a member shows nothing new
    return { uri, cid: CID };
  }
  function answer(req) {
    const u = new URL(req.url()), nsid = u.pathname.split('/').pop(), q = u.searchParams, auth = (req.headers().authorization || '').replace('Bearer ', '');
    const body = req.method() === 'POST' && req.postData() ? JSON.parse(req.postData()) : null;
    state.calls.push(nsid);
    const special = o.intercept?.({ nsid, q, body, auth, state, bad });
    if (special) return special;
    if (nsid === 'com.atproto.server.createSession') {
      state.logins.push(body);
      return body.password === 'app-pass-word-0000' ? { json: session() } : bad(401, 'AuthenticationRequired', 'Invalid identifier or password');
    }
    if (nsid === 'com.atproto.server.refreshSession') { state.token++; state.refreshes++; return { json: session() }; }
    if (nsid === 'com.atproto.server.getSession') return { json: session() };
    if (auth && auth !== `access-${state.token}`) return bad(400, 'ExpiredToken', 'Token has expired');
    if (nsid === 'com.atproto.identity.resolveHandle') return { json: { did: ME } };
    if (nsid === 'app.bsky.graph.getLists') return { json: { lists: [...lists].filter(([, l]) => l.owner === ME).map(([uri, l]) => view(uri, l)) } };
    if (nsid === 'app.bsky.graph.getStarterPack') {
      const list = uriOf(o.pack.list, lists.has(uriOf(o.pack.list)) ? ME : o.pack.owner), l = lists.get(list);
      return { json: { starterPack: { uri: q.get('starterPack'), cid: CID, record: { $type: 'app.bsky.graph.starterpack', name: o.pack.name, list, createdAt: NOW }, creator: actor(l.owner), indexedAt: NOW,
        list: { uri: list, cid: CID, name: l.name, purpose: 'app.bsky.graph.defs#' + l.purpose } } } };
    }
    if (nsid === 'app.bsky.graph.getList') {
      const l = lists.get(q.get('list')), at = +(q.get('cursor') || 0), n = +(q.get('limit') || 50);
      if (!l) return bad(400, 'InvalidRequest', 'List not found');
      return { json: { list: view(q.get('list'), l), items: l.members.slice(at, at + n).map((d, i) => ({ uri: `at://${l.owner}/app.bsky.graph.listitem/i${at + i}`, subject: { ...actor(d), indexedAt: NOW } })),
        ...(at + n < l.members.length ? { cursor: String(at + n) } : {}) } };
    }
    if (nsid === 'com.atproto.repo.createRecord') return { json: write(body.collection, body.record) };
    if (nsid === 'com.atproto.repo.applyWrites') return { json: { results: body.writes.map((w) => ({ $type: 'com.atproto.repo.applyWrites#createResult', ...write(w.collection, w.value) })) } };
    return bad(501, 'MethodNotImplemented', `the fake server has no ${nsid}`);
  }
  return Object.assign(state, {
    lists, uriOf,
    subjects: (uri) => state.writes.filter((w) => w.collection === 'app.bsky.graph.listitem' && (!uri || w.list === uri)).map((w) => w.subject),
    attach: (ctx) => ctx.route(/^https:\/\/(bsky\.social|public\.api\.bsky\.app|api\.bsky\.app)\/xrpc\//, (r) => {
      const a = answer(r.request());
      return r.fulfill({ status: a.status || 200, contentType: 'application/json', body: JSON.stringify(a.json),
        headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'RateLimit-Limit, RateLimit-Reset, RateLimit-Remaining, RateLimit-Policy', ...(a.headers || {}) } });
    }),
  });
}
module.exports = { fakePds, did, range, ME, PASSWORD: 'app-pass-word-0000' };
