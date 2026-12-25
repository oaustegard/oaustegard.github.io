// Two or three signed-in people on one fake server (lib/fake-pds.cjs), real WebRTC between their pages.
const { createHash, randomBytes } = require('crypto');
const { readFileSync } = require('fs');
const { fakePds, signInAs } = require('./lib/fake-pds.cjs');
const URL_ = 'https://austegard.com/bsky/filedrop.html';
const perms = ['camera', 'microphone', 'clipboard-read', 'clipboard-write'];   // with camera allowed, WebRTC uses plain local addresses
const recordPeers = () => { const R = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this); } }; };
const sha = b => createHash('sha256').update(b).digest('hex');

/* the peers open ?peer=alice.test first, so alice finds their knock as soon as she loads */
const arrive = (...names) => async ({ page, ctx }) => {
  const pds = await fakePds(ctx); const peers = page.peers = {};
  await signInAs(page, 'alice');
  for (const n of names) {
    const p = peers[n] = await ctx.newPage();
    await signInAs(p, n); await p.addInitScript(recordPeers);
    await p.goto(URL_ + '?peer=alice.test#nostun');
  }
  for (let i = 0; i < 80 && pds.writes.filter(w => /signal$/.test(w.collection)).length < names.length; i++) await new Promise(r => setTimeout(r, 100));
};
const card = (page, n) => page.locator('.peer', { hasText: n + '.test' });
async function connect(page, expect, ...names) {
  const peers = page.peers;
  for (const n of names) await card(page, n).locator('button.acc').click({ timeout: 12000 });
  for (const n of names) { await expect(card(page, n).locator('.pstate')).toHaveText(/^connected/, { timeout: 12000 }); await expect(peers[n].locator('.pstate')).toHaveText(/^connected/); }
}
async function pick(page, n, name, buffer) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), card(page, n).locator('button.send').click()]);
  await fc.setFiles({ name, mimeType: 'application/octet-stream', buffer });
}
async function receive(page, expect, name) {
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast-file')).toContainText(name);
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#accept-btn').click()]);
  return readFileSync(await d.path());
}

module.exports = {
  page: '/bsky/filedrop.html',
  checks: [{
    name: 'two people pair by link and files arrive intact both ways',
    url: '/bsky/filedrop.html#nostun', perms, before: arrive('bob'),
    async run({ page, expect }) {
      const peers = page.peers;
      await connect(page, expect, 'bob');
      await expect(page.locator('#status')).toHaveText('Connected to bob.test');
      const a = randomBytes(700001), b = Buffer.from('hei på deg 🫐');
      await pick(page, 'bob', 'blåbær.bin', a);
      expect(sha(await receive(peers.bob, expect, 'blåbær.bin'))).toBe(sha(a));
      await expect(page.locator('.f-status')).toContainText('Sent');
      await expect(peers.bob.locator('.f-status')).toContainText('SHA-256 verified');
      await pick(peers.bob, 'alice', '<img src=x onerror=window.__xss=1>.txt', b);
      expect(sha(await receive(page, expect, 'onerror'))).toBe(sha(b));
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }, {
    name: 'a peer who leaves mid-transfer is reported on every open file, and the offer they made is withdrawn',
    url: '/bsky/filedrop.html#nostun', perms, before: arrive('bob'),
    async run({ page, expect }) {
      const peers = page.peers;
      await connect(page, expect, 'bob');
      await pick(page, 'bob', 'one.bin', randomBytes(1000));
      await expect(page.locator('.f-status')).toHaveText(/Waiting for accept/);
      await pick(page, 'bob', 'two.bin', randomBytes(1000));
      await expect(page.locator('.f-status').nth(1)).toHaveText('Queued');
      await pick(peers.bob, 'alice', 'back.bin', randomBytes(1000));
      await expect(page.locator('#toast')).toBeVisible();
      await peers.bob.evaluate(() => window.__pcs.forEach(p => p.close()));
      await expect(page.locator('.f-status')).toHaveText(['Failed: bob.test disconnected', 'Failed: bob.test disconnected']);
      await expect(page.locator('#toast')).toBeHidden();
      await expect(page.locator('#status')).toHaveText('bob.test disconnected');
    },
  }, {
    name: 'a file waiting on one person does not hold up a file to someone else',
    url: '/bsky/filedrop.html#nostun', perms, before: arrive('bob', 'cara'),
    async run({ page, expect }) {
      const peers = page.peers;
      await connect(page, expect, 'bob', 'cara');
      await pick(page, 'bob', 'for-bob.txt', Buffer.from('b'));          // bob never answers
      await expect(peers.bob.locator('#toast')).toBeVisible();
      await pick(page, 'cara', 'for-cara.txt', Buffer.from('c'));
      expect((await receive(peers.cara, expect, 'for-cara.txt')).toString()).toBe('c');
    },
  }, {
    name: 'a large file over a slow connection does not overfill the channel',
    url: '/bsky/filedrop.html#nostun', perms, before: arrive('bob'),
    /* a slow link: the channel drains 64 KB every 20 ms and, like Chrome at 16 MB, send() throws once too much waits (here 2 MB) */
    init: () => {
      const P = RTCDataChannel.prototype, send = P.send, size = d => d.byteLength ?? d.length, q = new WeakMap();
      Object.defineProperty(P, 'bufferedAmount', { get() { return (q.get(this) || []).reduce((n, d) => n + size(d), 0); } });
      P.send = function (d) {
        if (!q.has(this)) { q.set(this, []); setInterval(() => { let n = 0; const l = q.get(this); while (l.length && n < 65536 && this.readyState === 'open') { const x = l.shift(); n += size(x); send.call(this, x); } }, 20); }
        if (this.bufferedAmount + size(d) > 2097152) throw new DOMException('RTCDataChannel send queue is full', 'OperationError');
        q.get(this).push(d);
      };
      window.setTimeout = (f => (cb, ms, ...a) => f(cb, ms === 50 ? 5 : ms, ...a))(window.setTimeout);   // the page retries every 50 ms; a slower link is the same as a quicker retry
    },
    async run({ page, expect }) {
      const peers = page.peers;
      await connect(page, expect, 'bob');
      const a = randomBytes(4 * 1024 * 1024);
      await pick(page, 'bob', 'video.mp4', a);
      expect(sha(await receive(peers.bob, expect, 'video.mp4'))).toBe(sha(a));
      await expect(page.locator('.f-status')).toContainText('Sent');
    },
  }],
};
