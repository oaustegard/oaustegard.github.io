// Like Poll against a fake server: nothing is posted to Bluesky.
const DID = 'did:plc:poll22222222222222222222', ROOT = `at://${DID}/app.bsky.feed.post/3aaaaaaaaaa2a`;
const opt = (n, text) => ({ uri: `at://${DID}/app.bsky.feed.post/3aaaaaaaaab${n}a`, cid: 'c' + n, value: { text, reply: { root: { uri: ROOT }, parent: { uri: ROOT } } } });
const X = '<img src=x onerror="window.__xss=1">';
const likes = { '3aaaaaaaaab2a': ['a', 'b', 'c', 'd'], '3aaaaaaaaab3a': ['d', 'e'], '3aaaaaaaaab4a': [] };
async function server({ mock }) {
  await mock('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle*', { json: { did: DID } });
  await mock('https://plc.directory/**', { json: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.test' }] } });
  await mock('https://pds.test/xrpc/com.atproto.repo.getRecord*', { json: { uri: ROOT, cid: 'root', value: { text: `Lunch? ${X}\n\n🗳️ Poll` } } });
  await mock('https://pds.test/xrpc/com.atproto.repo.listRecords*', { json: { records: [opt(2, `1️⃣ Pølse ${X}\n\n♥ like to vote`), opt(3, '2️⃣ Soup\n\n♥ like to vote'), opt(4, '3️⃣ Nothing\n\n♥ like to vote'), { ...opt(5, '1️⃣ elsewhere'), value: { text: '1️⃣ not in this thread' } }] } });
  await mock('https://constellation.microcosm.blue/links/distinct-dids*', r => ({ json: { linking_dids: likes[new URL(r.url()).searchParams.get('target').split('/').pop()], cursor: null } }));
}
module.exports = {
  page: '/bsky/like-poll.html',
  checks: [{
    name: 'counts votes per option and leaves out an account that liked two',
    url: '/bsky/like-poll.html?poll=' + encodeURIComponent('https://bsky.app/profile/poll.test/post/3aaaaaaaaaa2a'),
    before: server,
    async run({ page, expect }) {
      await expect(page.locator('#resultsMsg')).toContainText('4 votes from 5 accounts. 1 account liked more than one option');
      const rows = await page.locator('#resultsOut tbody tr').evaluateAll(r => r.map(x => [...x.cells].map(c => c.innerText.replace(/\s+/g, ' ').trim())));
      expect(rows).toEqual([[`1️⃣ Pølse ${X}`, '3 (75%)', '4'], ['2️⃣ Soup', '1 (25%)', '2'], ['3️⃣ Nothing', '0 (0%)', '0']]);
      await expect(page.locator('#resultsOut .question')).toHaveText(`Lunch? ${X}`);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await page.locator('#pollUrl').fill('https://example.com/nothing');
      await page.locator('#resultsForm button').click();
      await expect(page.locator('#resultsMsg')).toHaveText('That does not look like a Bluesky post link');
    },
  }, {
    name: 'signed in, a poll goes out as a question, one reply per option and a reply gate',
    init: did => { sessionStorage.setItem('likepoll', JSON.stringify({ did: 'did:plc:poll22222222222222222222', handle: 'poll.test', pds: 'https://pds.test', accessJwt: 'x', refreshJwt: 'y' })); },
    async before(t) {
      await server(t); t.page.posts = [];
      await t.mock('https://pds.test/xrpc/com.atproto.repo.createRecord', r => { const b = r.postDataJSON(); t.page.posts.push(b); return { json: { uri: `at://${DID}/${b.collection}/3aaaaaaaaa${t.page.posts.length}2a`, cid: 'cid' + t.page.posts.length } }; });
    },
    async run({ page, expect }) {
      await expect(page.locator('#whoami')).toHaveText('@poll.test');
      await expect(page.locator('#postBtn')).toBeDisabled();
      await page.locator('#question').fill('Hva skal vi spise? 🫐 https://example.com/meny.');
      const o = page.locator('#opts input'); await o.nth(0).fill('Fårikål'); await o.nth(1).fill('Pizza 🍕');
      await page.locator('#addOpt').click(); await o.nth(2).fill('x'.repeat(250));
      await expect(page.locator('#preview .n').nth(3)).toHaveText(/^2\d\d\/300$/);
      await page.locator('#postBtn').click();
      await expect(page.locator('#postMsg')).toContainText('Posted.');
      expect(page.posts.map(p => p.collection.split('.').pop())).toEqual(['post', 'post', 'post', 'post', 'threadgate']);
      const [root, first, second] = page.posts.map(p => p.record);
      expect(first.reply.root.uri).toBe(`at://${DID}/app.bsky.feed.post/3aaaaaaaaa12a`);
      expect(second.text).toBe('2️⃣ Pizza 🍕\n\n♥ like to vote');
      /* link facets count UTF-8 bytes */
      const cut = f => Buffer.from(root.text).subarray(f.index.byteStart, f.index.byteEnd).toString();
      expect(root.facets.map(f => [cut(f), f.features[0].uri])).toEqual([['https://example.com/meny', 'https://example.com/meny'], ['Like Poll', 'https://austegard.com/bsky/like-poll.html']]);
    },
  }],
};
