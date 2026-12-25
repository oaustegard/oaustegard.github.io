const crypto = require('crypto');
const fs = require('fs');
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const FILES = () => [
  { name: 'empty.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) },
  { name: 'Blåbær & «été» 🫐 #1.txt', mimeType: 'text/plain', buffer: Buffer.from('æøå 🫐\n'.repeat(1000)) },
  { name: 'big.bin', mimeType: 'application/octet-stream', buffer: crypto.randomBytes(30 * 1024 * 1024) },
];

/** A stand-in for workers/rally-lobby: it passes messages on between the pages in a room, and says who comes and goes. */
async function lobby({ ctx }) {
  const rooms = new Map();
  let count = 0;
  await ctx.routeWebSocket(/rally-lobby/, (ws) => {
    const name = new URL(ws.url()).pathname, room = rooms.get(name) || new Map(), id = String(++count).padStart(8, '0');
    rooms.set(name, room);
    const tell = (msg, to) => { for (const [other, socket] of room) if (other !== id && (!to || to === other)) socket.send(JSON.stringify(msg)); };
    ws.send(JSON.stringify({ t: 'hello', id, now: Date.now(), peers: [...room.keys()].map((other) => ({ id: other, name: 'fd' })) }));
    room.set(id, ws);
    tell({ t: 'join', peer: { id, name: 'fd' } });
    ws.onMessage((data) => {
      if (data === '{"t":"ping"}') { ws.send('{"t":"pong"}'); return; }
      const msg = JSON.parse(String(data));
      tell({ ...msg, from: id }, msg.to);
    });
    ws.onClose(() => { room.delete(id); tell({ t: 'leave', id }); });
  });
  await ctx.addInitScript(() => {
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Real { constructor() { super({ iceServers: [] }); } };   /* no STUN */
    delete window.showDirectoryPicker;       /* its system dialog cannot be answered here. Without it files arrive as downloads, as on a phone */
  });
}
const CONNECTED = 'Connected ✓';
async function linkFrom(page, expect) {
  await expect(page.locator('#btn-copy-link')).toBeEnabled({ timeout: 10000 });
  return page.locator('#invite-text').inputValue();
}
async function pair(page, ctx, expect) {
  const link = await linkFrom(page, expect), other = await ctx.newPage();
  await other.goto(link);
  for (const p of [page, other]) await expect(p.locator('#status')).toHaveText(CONNECTED, { timeout: 15000 });
  return { link, other };
}
/** Offer files from one page, accept them on the other, and return the hashes of what arrived. */
async function send(from, to, files, expect) {
  const got = [];
  const listen = (d) => got.push(d.path().then((p) => hash(fs.readFileSync(p))));
  to.on('download', listen);
  await from.locator('#file-input').setInputFiles(files);
  await to.locator('#accept-btn').click();
  await expect(from.locator('#files')).not.toContainText(/Waiting|Queued|Sent \d/, { timeout: 40000 });
  await expect.poll(() => got.length, { timeout: 15000 }).toBe(files.length);
  to.off('download', listen);
  return Promise.all(got);
}

module.exports = {
  page: '/fd',
  checks: [{
    name: 'two pages pair by link and exchange an empty file, a name with emoji and 30 MB, both ways, byte for byte',
    timeout: 90000,
    before: lobby,
    async run({ page, ctx, expect }) {
      const { other } = await pair(page, ctx, expect);
      for (const [from, to] of [[page, other], [other, page]]) {
        const files = FILES();
        expect(await send(from, to, files, expect)).toEqual(files.map((f) => hash(f.buffer)));
        /* the names of the downloads, as the page asks for them: a browser in a C locale saves the second one as "download" */
        const names = await to.locator('.f-status a').evaluateAll((links) => links.map((a) => a.download));
        expect(names.sort()).toEqual(files.map((f) => f.name).sort());
      }
      await expect(page.locator('.file-row.ok')).toHaveCount(6);
    },
  }, {
    name: 'when the other page is closed this one says so, and connects again when the link is reopened',
    timeout: 60000,
    before: lobby,
    async run({ page, ctx, expect }) {
      const { link, other } = await pair(page, ctx, expect);
      await other.close();
      await expect(page.locator('#reconnect')).toBeVisible({ timeout: 20000 });
      await expect(page.locator('#reconnect-title')).toHaveText('Connection lost');
      const again = await ctx.newPage();
      await again.goto(link);
      for (const p of [page, again]) await expect(p.locator('#status')).toHaveText(CONNECTED, { timeout: 20000 });
      await expect(page.locator('#reconnect')).toBeHidden();
    },
  }, {
    name: 'on a phone the link opens, fits the screen, and a file can be accepted',
    phone: true,
    timeout: 60000,
    before: lobby,
    async run({ page, ctx, expect }) {
      const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      expect(await fits(page)).toBe(true);
      const { other } = await pair(page, ctx, expect);
      expect(await fits(other)).toBe(true);
      const [file] = FILES().slice(1);
      expect(await send(page, other, [file], expect)).toEqual([hash(file.buffer)]);
    },
  }, {
    name: 'the real meeting place answers and introduces two pages',
    live: true,
    timeout: 60000,
    async run({ page, ctx, expect }) {
      await pair(page, ctx, expect);
      await expect(page.locator('body')).not.toHaveClass(/by-hand/);
    },
  }],
};
