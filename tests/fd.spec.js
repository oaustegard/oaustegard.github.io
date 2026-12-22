// @ts-check
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// FileDrop (/fd): two pages pair by link and send files over a real WebRTC connection. In the first group each
// page has a browser session of its own, and they meet in a stand-in for workers/rally-lobby. In the second
// group the lobby cannot be reached, so the pages pair by hand, with an invite link and a reply link.
// The parts below the page have their own tests: node --test scripts/fd/tests/*.test.mjs

const PAGE = '/fd';       // as GitHub Pages serves it, and as the links the page makes spell it
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const upload = (name, size) => ({ name, mimeType: 'application/octet-stream', buffer: crypto.randomBytes(size) });

/** What the Worker does: pass each message on to the others in the room, and say who comes and goes. */
class Lobby {
  constructor() { this.rooms = new Map(); this.count = 0; this.seen = []; this.open = true; }

  enter(ws) {
    if (!this.open) { ws.close(); return; }
    const name = new URL(ws.url()).pathname, room = this.rooms.get(name) || new Map(), id = String(++this.count).padStart(8, '0');
    this.rooms.set(name, room);
    const tell = (msg, to) => { for (const [other, socket] of room) if (other !== id && (!to || to === other)) socket.send(JSON.stringify(msg)); };
    ws.send(JSON.stringify({ t: 'hello', id, now: Date.now(), peers: [...room.keys()].map((other) => ({ id: other, name: 'fd' })) }));
    room.set(id, ws);
    tell({ t: 'join', peer: { id, name: 'fd' } });
    ws.onMessage((data) => {
      if (data === '{"t":"ping"}') { ws.send('{"t":"pong"}'); return; }
      this.seen.push(data);
      const msg = JSON.parse(String(data));
      tell({ ...msg, from: id }, msg.to);
    });
    ws.onClose(() => { room.delete(id); tell({ t: 'leave', id }); });
  }

  /** Cut everyone off; with open = false nobody gets back in. */
  cut() { for (const room of this.rooms.values()) for (const [id, ws] of [...room]) { room.delete(id); ws.close(); } }
}

async function prepare(context, lobby) {
  await context.route((url) => url.pathname === PAGE, (r) => r.fulfill({ path: path.join(__dirname, '..', 'fd.html') }));
  await context.routeWebSocket(/rally-lobby/, (ws) => (lobby ? lobby.enter(ws) : ws.close()));
  await context.addInitScript(() => {
    /* no STUN, and a handle on the channels so that a test can cut the connection */
    const Real = window.RTCPeerConnection;
    window.channels = [];
    window.RTCPeerConnection = class extends Real {
      constructor() {
        super({ iceServers: [] });
        this.addEventListener('datachannel', (ev) => window.channels.push(ev.channel));
      }
      createDataChannel(...args) { const dc = super.createDataChannel(...args); window.channels.push(dc); return dc; }
      addIceCandidate(c) { return window.blockDirect ? Promise.resolve() : super.addIceCandidate(c); }
    };
    /* folders are saved in the origin's private file system: a test cannot answer the system dialog */
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  });
}

async function inviteFrom(page) {
  await page.goto(PAGE);
  await expect(page.locator('#btn-copy-link')).toBeEnabled();
  await page.locator('#invite-text').focus();
  return page.locator('#invite-text').inputValue();
}

async function replyFrom(page, invite) {
  await page.goto(invite);
  await expect(page.locator('#btn-copy-answer')).toBeEnabled();
  return page.locator('#answer-out').inputValue();
}

const connected = (page) => expect(page.locator('#status')).toHaveText('Connected ✓');

async function pairByHand(context) {
  const a = await context.newPage(), b = await context.newPage();
  await a.locator('#answer-in').fill(await replyFrom(b, await inviteFrom(a)));
  await connected(a);
  await connected(b);
  return [a, b];
}

/** Send one file and return what arrived in the other side's downloads. */
async function send(from, to, file) {
  await from.locator('#file-input').setInputFiles(file);
  const download = to.waitForEvent('download');
  await to.locator('#accept-btn').click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe(file.name);
  return fs.readFileSync(await saved.path());
}

test.describe('one link', () => {
  let lobby;
  test.beforeEach(() => { lobby = new Lobby(); });

  /** A page in a browser session of its own, as on another device. */
  async function device(browser, baseURL) {
    const context = await browser.newContext({ baseURL });
    await prepare(context, lobby);
    return context.newPage();
  }

  async function linkFrom(page) {
    await page.goto(PAGE);
    await expect(page.locator('#btn-copy-link')).toBeEnabled();
    return page.locator('#invite-text').inputValue();
  }

  async function meet(browser, baseURL) {
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    const link = await linkFrom(a);
    await b.goto(link);
    await connected(a);
    await connected(b);
    return { a, b, link };
  }

  test('opening the link connects both pages, and files go both ways', async ({ browser, baseURL }) => {
    const { a, b, link } = await meet(browser, baseURL);
    for (const [from, to, size] of [[a, b, 3_000_000], [a, b, 10], [b, a, 500_000]]) {
      const file = upload(`file-${size}.bin`, size);
      expect(digest(await send(from, to, file))).toBe(digest(file.buffer));
    }
    await expect(a.locator('.file-row.ok')).toHaveCount(3);
    /* the lobby sees neither the secret nor an address */
    const seen = lobby.seen.join('\n'), secret = link.split('#r=')[1];
    expect(secret).toHaveLength(22);
    expect(lobby.seen.length).toBeGreaterThan(2);
    for (const msg of lobby.seen) expect(Object.keys(JSON.parse(msg)).every((key) => ['t', 'to', 'x'].includes(key))).toBe(true);
    for (const text of [secret, 'candidate', 'sdp', 'here']) expect(seen).not.toContain(text);
    expect([...lobby.rooms.keys()].join()).not.toContain(secret);
  });

  test('a link pasted into the box works too, and survives a reload', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    const link = await linkFrom(a);
    await b.goto(PAGE);
    await expect(b.locator('#btn-copy-link')).toBeEnabled();
    await b.locator('#answer-in').fill('Here you go: ' + link);
    await connected(a);
    await b.reload();
    await connected(b);
    await connected(a);
  });

  test('the page that made the link can come back after a reload, or through the link itself', async ({ browser, baseURL }) => {
    const { a, b, link } = await meet(browser, baseURL);
    await a.reload();
    await connected(a);
    await connected(b);
    await a.close();
    await expect(b.locator('#reconnect-title')).toHaveText('Connection lost');
    const again = await device(browser, baseURL);
    await again.goto(link);
    await connected(again);
    await connected(b);
    await expect(b.locator('#reconnect')).toBeHidden();
  });

  test('a page that opens the link first waits for the other one', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    const link = await linkFrom(a);
    await a.goto('about:blank');
    await b.goto(link);
    await expect(b.locator('#status')).toHaveText('Waiting for the other page');
    await a.goBack();
    await connected(b);
    await connected(a);
  });

  test('a transfer carries on by itself after the connection is lost', async ({ browser, baseURL }) => {
    const { a, b } = await meet(browser, baseURL);
    const file = upload('big.bin', 45_000_000);
    await a.locator('#file-input').setInputFiles(file);
    const download = b.waitForEvent('download');
    await b.locator('#accept-btn').click();
    await b.waitForFunction(() => document.querySelector('.file-row progress').value > 0.1);
    await b.evaluate(() => window.channels[0].close());
    expect(digest(fs.readFileSync(await (await download).path()))).toBe(digest(file.buffer));
    await expect(a.locator('.file-row.ok')).toHaveCount(1);
    expect(await b.evaluate(() => window.channels.length)).toBeGreaterThan(1);
  });

  test('a dead connection that still looks open is replaced when the page is back on screen', async ({ browser, baseURL }) => {
    const { a, b } = await meet(browser, baseURL);
    /* what iOS does to a suspended page: nothing sent on the old sockets arrives, and no event says so */
    await b.evaluate(() => {
      window.channels[0].send = () => {};
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    lobby.open = false;
    lobby.cut();
    await b.waitForTimeout(500);
    lobby.open = true;
    await b.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
    await b.waitForFunction(() => window.channels.length > 1 && window.channels[1].readyState === 'open');
    await connected(a);
    const file = upload('after.bin', 200_000);
    expect(digest(await send(b, a, file))).toBe(digest(file.buffer));
  });

  test('fd#nolobby pairs by hand and never contacts the lobby', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL);
    await a.goto(PAGE + '#nolobby');
    await expect(a.locator('#btn-copy-link')).toBeEnabled();
    expect(await a.locator('#invite-text').inputValue()).toContain('#o=');
    expect(lobby.count).toBe(0);
  });

  test('a third page is told that the link is in use, and gets its turn', async ({ browser, baseURL }) => {
    const { a, b, link } = await meet(browser, baseURL);
    const c = await device(browser, baseURL);
    await c.goto(link);
    await expect(c.locator('#status')).toHaveText('The link is in use');
    await connected(a);
    await b.close();
    await connected(c);
    await connected(a);
  });

  test('files meant for one person are not offered to the next one', async ({ browser, baseURL }) => {
    const { a, b, link } = await meet(browser, baseURL);
    await a.locator('#file-input').setInputFiles(upload('private.bin', 1000));
    await expect(b.locator('#toast.on')).toHaveCount(1);
    const c = await device(browser, baseURL);
    await c.goto(link);
    await expect(c.locator('#status')).toHaveText('The link is in use');
    await b.close();
    await expect(a.locator('#reconnect-title')).toHaveText('Connection lost');
    await expect(c.locator('#status')).toHaveText('The link is in use');
    /* the other person stays away, and after the wait the third page gets the place */
    await a.evaluate(() => { const now = Date.now; Date.now = () => now() + 121000; });
    await c.reload();
    await connected(c);
    await connected(a);
    await expect(a.locator('.file-row.bad .f-status')).toContainText('someone else connected');
    await expect(c.locator('#toast.on')).toHaveCount(0);
    const file = upload('for-c.bin', 1000);
    expect(digest(await send(a, c, file))).toBe(digest(file.buffer));
  });

  test('duplicating a tab leaves the connection alone and makes another link', async ({ browser, baseURL }) => {
    const { a, b, link } = await meet(browser, baseURL);
    const opened = a.context().waitForEvent('page');
    await a.evaluate(() => { window.open('/fd'); });       /* copies the sessionStorage, like Duplicate Tab */
    const copy = await opened;
    await expect(copy.locator('#btn-copy-link')).toBeEnabled();
    expect((await copy.locator('#invite-text').inputValue()).split('#')[1]).not.toBe(link.split('#')[1]);
    await copy.waitForTimeout(3000);
    for (const page of [a, b]) {
      await connected(page);
      expect(await page.evaluate(() => window.channels.length)).toBe(1);
    }
  });

  test('a damaged invite in the box does not cost the page its link', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    const link = await linkFrom(a);
    await a.locator('#answer-in').fill('#o=1abc');
    await expect(a.locator('#err')).toBeVisible();
    await b.goto(link);
    await connected(b);
    await connected(a);
  });

  test('a reload while the lobby is away keeps the link that was sent', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    const link = await linkFrom(a);
    lobby.open = false;
    lobby.cut();
    await a.reload();
    await expect(a.locator('#invite-hint')).toContainText('cannot reach its server');
    expect((await a.locator('#invite-text').inputValue()).split('#')[1]).toBe(link.split('#')[1]);
    lobby.open = true;
    await b.goto(link);
    await connected(b);
    await connected(a);
    await expect(a.locator('#invite-hint')).toHaveText('');
  });

  test('another tab of the same browser makes room for the other person', async ({ browser, baseURL }) => {
    const a = await device(browser, baseURL), link = await linkFrom(a);
    const twin = await a.context().newPage();
    await twin.goto(link);
    await connected(twin);
    await connected(a);
    const b = await device(browser, baseURL);
    await b.goto(link);
    await connected(b);
    const file = upload('for-b.bin', 1000);
    await b.locator('#file-input').setInputFiles(file);
    /* one of the two tabs has the connection, and only that one is offered the file */
    const offered = async () => await a.locator('#toast.on').count() + await twin.locator('#toast.on').count();
    await expect.poll(offered).toBe(1);
  });

  test('two networks that block direct connections: the page says so and connects once they allow it', async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const a = await device(browser, baseURL), b = await device(browser, baseURL);
    for (const page of [a, b]) await page.addInitScript(() => { window.blockDirect = true; });
    await b.goto(await linkFrom(a));
    await expect(b.locator('#reconnect-title')).toHaveText('No direct connection yet', { timeout: 45_000 });
    for (const page of [a, b]) await page.evaluate(() => { window.blockDirect = false; });
    await connected(a).catch(() => {});
    await expect(a.locator('#status')).toHaveText('Connected ✓', { timeout: 30_000 });
  });

  test('QR codes are optional: nothing is loaded for them until the button is pressed', async ({ browser, baseURL }) => {
    const page = await device(browser, baseURL);
    const scripts = [];
    page.on('request', (r) => { if (r.url().includes('/scripts/vendor/')) scripts.push(r.url()); });
    const invite = await linkFrom(page);
    await expect(page.locator('#invite-qr-block')).toBeHidden();
    expect(scripts).toEqual([]);
    await page.locator('#btn-invite-qr').click();
    await expect(page.locator('#invite-qr')).toBeVisible();
    await page.addScriptTag({ url: '/scripts/vendor/jsqr.js' });
    const text = await page.evaluate(async () => {
      const img = /** @type {HTMLImageElement} */ (document.getElementById('invite-qr'));
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      // @ts-ignore
      return window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height).data;
    });
    expect(text).toBe(invite);
    await page.locator('#btn-invite-qr').click();
    await expect(page.locator('#invite-qr-block')).toBeHidden();
  });
});

test.describe('by hand, without the lobby', () => {
  test.beforeEach(({ context }) => prepare(context, null));

  test('two pages pair by link and send files both ways, more than once', async ({ context }) => {
    const [a, b] = await pairByHand(context);
    for (const [from, to, size] of [[a, b, 3_000_000], [a, b, 10], [b, a, 500_000]]) {
      const file = upload(`file-${size}.bin`, size);
      expect(digest(await send(from, to, file))).toBe(digest(file.buffer));
    }
    await expect(a.locator('.file-row.ok')).toHaveCount(3);
  });

  test('a clicked reply link connects the tab that made the invite', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage(), clicked = await context.newPage();
    await clicked.goto(await replyFrom(b, await inviteFrom(a)));
    await expect(clicked.locator('#courier-title')).toHaveText('Reply delivered');
    await connected(a);
    await connected(b);
  });

  test('an invite pasted into the box is answered', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    const invite = await inviteFrom(a);
    await b.goto(PAGE);
    await b.locator('#answer-in').fill('Here you go: ' + invite);
    await expect(b.locator('#btn-copy-answer')).toBeEnabled();
    await a.locator('#answer-in').fill(await b.locator('#answer-out').inputValue());
    await connected(a);
  });

  test('the reply to another invite is refused', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    const reply = await replyFrom(b, await inviteFrom(a));
    await inviteFrom(a);
    await a.locator('#answer-in').fill(reply);
    await expect(a.locator('#err')).toBeVisible();
    await expect(a.locator('#btn-copy-link')).toBeEnabled();
  });

  test('a folder of 300 files, chosen before connecting, arrives complete', async ({ context }, info) => {
    const dir = info.outputPath('many');
    fs.mkdirSync(dir + '/sub', { recursive: true });
    for (let i = 0; i < 300; i++) fs.writeFileSync(`${dir}/${i % 2 ? 'sub/' : ''}${i}.txt`, i ? 'file ' + i : '');
    const a = await context.newPage(), b = await context.newPage();
    const invite = await inviteFrom(a);
    await a.locator('#dir-input').setInputFiles(dir);
    await expect(a.locator('.f-status')).toHaveText('Goes out when you are connected');
    await a.locator('#answer-in').fill(await replyFrom(b, invite));
    await b.locator('#accept-btn').click();
    await expect(b.locator('.file-row.ok')).toHaveCount(1);
    const read = (name) => b.evaluate(async (parts) => {
      let at = await navigator.storage.getDirectory();
      for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part);
      return (await (await at.getFileHandle(parts[parts.length - 1])).getFile()).text();
    }, name.split('/'));
    expect(await read('many/0.txt')).toBe('');
    expect(await read('many/298.txt')).toBe('file 298');
    expect(await read('many/sub/299.txt')).toBe('file 299');
  });

  test('a transfer carries on after the connection is lost and paired again', async ({ context }) => {
    const [a, b] = await pairByHand(context);
    const file = upload('big.bin', 45_000_000);
    await a.locator('#file-input').setInputFiles(file);
    const download = b.waitForEvent('download');
    await b.locator('#accept-btn').click();
    await b.waitForFunction(() => document.querySelector('.file-row progress').value > 0.1);
    await b.evaluate(() => window.channels[0].close());
    for (const page of [a, b]) await expect(page.locator('#reconnect-title')).toHaveText('Connection lost');
    await expect(b.locator('.f-status')).toHaveText('Interrupted');

    await expect(b.locator('#btn-copy-link')).toBeEnabled();
    await b.locator('#invite-text').focus();
    await a.locator('#answer-in').fill(await b.locator('#invite-text').inputValue());
    await expect(a.locator('#btn-copy-answer')).toBeEnabled();
    await b.locator('#answer-in').fill(await a.locator('#answer-out').inputValue());
    expect(digest(fs.readFileSync(await (await download).path()))).toBe(digest(file.buffer));
    await expect(a.locator('.file-row.ok')).toHaveCount(1);
  });

  test('pasting a reply that is in use already is no error', async ({ context }) => {
    const a = await context.newPage(), b = await context.newPage();
    const reply = await replyFrom(b, await inviteFrom(a));
    await b.close();                                   /* the other side is gone, so this never connects */
    await a.locator('#answer-in').fill(reply);
    await expect(a.locator('#status')).toHaveText('Connecting…');
    await a.locator('#answer-in').fill(reply);
    await expect(a.locator('#answer-in')).toHaveValue('');
    await expect(a.locator('#err')).toBeHidden();
    await expect(a.locator('#status')).toHaveText('Connecting…');
  });

  test('the table games still pair through signaling.js', async ({ context }) => {
    const host = await context.newPage(), guest = await context.newPage();
    for (const page of [host, guest]) {
      await page.goto(PAGE);
      await page.evaluate(async () => {
        const net = await import('/scripts/tabletop/net.js');
        // @ts-ignore
        Object.assign(window, net, { seen: [], note: (...what) => window.seen.push(what.join(' ')) });
      });
    }
    const invite = await host.evaluate(async () => {
      // @ts-ignore
      const { HostNet, note } = window, on = (name) => (...args) => note(name, ...args.map((a) => a.t || a));
      // @ts-ignore
      window.net = new HostNet({ onJoin: on('join'), onMessage: on('message'), onLeave: on('leave'), onStatus() {} });
      // @ts-ignore
      return (await window.net.invite(2)).link;
    });
    const reply = await guest.evaluate(async (link) => {
      // @ts-ignore
      const { GuestNet, parseLink, note } = window, { code, seat } = parseLink(link);
      // @ts-ignore
      window.net = new GuestNet({ onOpen() { window.net.send({ t: 'hello', name: 'Ann' }); }, onMessage: (m) => note(m.t, m.seat), onClose: () => note('closed'), onStatus() {} });
      // @ts-ignore
      return window.net.accept(code, seat);
    }, invite);
    // @ts-ignore
    expect(await host.evaluate((link) => window.net.applyReply(link), reply)).toBe(2);
    // @ts-ignore
    const seen = (page) => expect.poll(() => page.evaluate(() => window.seen));
    await seen(host).toEqual(['join 2 Ann']);
    await seen(guest).toEqual(['welcome 2']);
    // @ts-ignore
    await host.evaluate(() => window.net.drop(2));
    await seen(guest).toEqual(expect.arrayContaining(['bye ', 'closed']));
  });
});
