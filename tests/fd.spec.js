// @ts-check
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// FileDrop (/fd): two pages pair by link and send files over a real WebRTC connection in one browser.
// The parts below the page have their own tests: node --test scripts/fd/tests/*.test.mjs

const PAGE = '/fd';       // as GitHub Pages serves it, and as the links the page makes spell it
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const upload = (name, size) => ({ name, mimeType: 'application/octet-stream', buffer: crypto.randomBytes(size) });

test.beforeEach(async ({ context }) => {
  await context.route((url) => url.pathname === PAGE, (r) => r.fulfill({ path: path.join(__dirname, '..', 'fd.html') }));
  await context.addInitScript(() => {
    /* no STUN, and a handle on the channels so that a test can cut the connection */
    const Real = window.RTCPeerConnection;
    window.channels = [];
    window.RTCPeerConnection = class extends Real {
      constructor() { super({ iceServers: [] }); this.addEventListener('datachannel', (ev) => window.channels.push(ev.channel)); }
      createDataChannel(...args) { const dc = super.createDataChannel(...args); window.channels.push(dc); return dc; }
    };
    /* folders are saved in the origin's private file system: a test cannot answer the system dialog */
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  });
});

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

async function pair(context) {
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

test('two pages pair by link and send files both ways, more than once', async ({ context }) => {
  const [a, b] = await pair(context);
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
  const [a, b] = await pair(context);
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

test('QR codes are optional: nothing is loaded for them until the button is pressed', async ({ page }) => {
  const scripts = [];
  page.on('request', (r) => { if (r.url().includes('/scripts/vendor/')) scripts.push(r.url()); });
  const invite = await inviteFrom(page);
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
  expect(text).toBe(invite + '&q=1');
  await page.locator('#btn-invite-qr').click();
  await expect(page.locator('#invite-qr-block')).toBeHidden();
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
