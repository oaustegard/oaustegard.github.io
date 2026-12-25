// Pad: typing, reload, import, and two people on one pad (fake server in lib/fake-pds.cjs, real WebRTC).
const { existsSync, readFileSync } = require('fs');
const { fakePds, signInAs } = require('./lib/fake-pds.cjs');
const perms = ['camera', 'microphone', 'clipboard-read', 'clipboard-write'];   // with camera allowed, WebRTC uses plain local addresses
/* the pad lists itself in pad-index once its saved text is loaded, in the same step that starts listening to typing */
const ready = page => page.waitForFunction(() => { const d = new URLSearchParams(location.search).get('d'); return d && (localStorage.getItem('pad-index') || '').includes(d); });
const reload = async page => { await page.waitForTimeout(400); await page.reload(); await ready(page); };
const DID = 'did:plc:r2whjvupgfw55mllpksnombn';
const withString = contents => async ({ mock }) => {
  await mock('https://plc.directory/**', { json: { service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.test' }] } });
  await mock('https://pds.test/**', r => { const q = new URL(r.url()).searchParams; return q.get('repo') === DID && q.get('rkey') === '3abc' ? { json: { value: { filename: 'notes.txt', contents } } } : { status: 400, json: {} }; });
};

module.exports = {
  page: '/bsky/pad.html',
  checks: [{
    name: 'text and title are back after a reload, also when one emoji was swapped for another',
    async run({ page, expect }) {
      await ready(page);
      await page.locator('#titleInput').fill('Blåbær');
      await page.locator('#editor').fill('Middag klokka 5 👍 æøå');
      await page.locator('#editor').fill('Middag klokka 5 👎 æøå');
      await page.locator('#editor').fill('Middag klokka 5 👎 🇳🇴 æøå');
      await page.locator('#editor').fill('Middag klokka 5 👎 🇳🇱 æøå');
      await reload(page);
      await expect(page.locator('#editor')).toHaveValue('Middag klokka 5 👎 🇳🇱 æøå');
      await expect(page.locator('#titleInput')).toHaveValue('Blåbær');
    },
  }, {
    name: 'an imported string with Windows line endings can be edited without scrambling it',
    before: withString('one\r\ntwo\r\nthree\r\nfour'),
    async run({ page, expect }) {
      await ready(page);
      await page.locator('#importBtn').click();
      await page.locator('#importInput').fill(DID + '/3abc');
      await page.locator('#importSubmitBtn').click();
      await expect(page.locator('#editor')).toHaveValue('one\ntwo\nthree\nfour');
      await page.locator('#editor').press('Control+End');
      await page.keyboard.type(' five');
      await reload(page);
      await expect(page.locator('#editor')).toHaveValue('one\ntwo\nthree\nfour five');
    },
  }, {
    name: 'imports from a tangled.org address that names the account by DID',
    before: withString('hello'),
    async run({ page, expect }) {
      await ready(page);
      await page.locator('#importBtn').click();
      await page.locator('#importInput').fill('https://tangled.org/strings/' + DID + '/3abc');
      await page.locator('#importSubmitBtn').click();
      await expect(page.locator('#editor')).toHaveValue('hello');
      await expect(page.locator('#titleInput')).toHaveValue('notes.txt');
    },
  }, {
    name: 'two people edit one pad live, only ciphertext reaches the server, and a guest who leaves is reported',
    perms, timeout: 40000,
    async before({ page, ctx }) { page.pds = await fakePds(ctx); await signInAs(page, 'alice'); page.on('dialog', d => d.accept()); },
    async run({ page, ctx, expect, SITE }) {
      await expect(page.locator('#statusText')).toContainText('alice.test');
      await page.locator('#editor').fill('from alice');
      await page.locator('#shareBtn').click();
      await expect(page.locator('#shareLinkInput')).toHaveValue(/peer=did.*#k=/);
      const link = await page.locator('#shareLinkInput').inputValue();
      /* the guest is another browser: own storage, same server */
      const other = await ctx.browser().newContext({ permissions: perms });
      const type = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript' };
      await other.route('https://austegard.com/**', r => { const f = SITE + new URL(r.request().url()).pathname; return existsSync(f) ? r.fulfill({ body: readFileSync(f), contentType: type[f.split('.').pop()] }) : r.fulfill({ status: 404 }); });
      await fakePds(other, page.pds);
      const guest = await other.newPage();
      await signInAs(guest, 'bob');
      await guest.addInitScript(() => { const R = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this); } }; });
      try {
        await guest.goto(link);
        await expect(guest.locator('#editor')).toHaveValue('from alice');
        await expect(guest.locator('#joinBtn')).toHaveText('Editing · live', { timeout: 20000 });
        await expect(page.locator('#statusText')).toContainText('1 peer ');
        await guest.locator('#editor').fill('from alice and bob 🫐');
        await expect(page.locator('#editor')).toHaveValue('from alice and bob 🫐', { timeout: 2000 });
        await page.locator('#editor').fill('from alice and bob 🫐\nok');
        await expect(guest.locator('#editor')).toHaveValue('from alice and bob 🫐\nok', { timeout: 2000 });
        const sent = JSON.stringify(page.pds.writes);
        expect(sent).not.toContain('from alice');
        expect(sent).not.toContain(new URL(link).hash.slice(3));
        await guest.evaluate(() => window.__pcs.forEach(p => p.close()));
        await expect(page.locator('#statusText')).toContainText('0 peers');
      } finally { await other.close(); }
    },
  }, {
    name: 'after publishing, the link opens the string on tangled.org',
    async before({ page, ctx }) { page.pds = await fakePds(ctx); await signInAs(page, 'alice'); page.on('dialog', d => d.accept()); },
    async run({ page, expect }) {
      await expect(page.locator('#statusText')).toContainText('alice.test');
      await page.locator('#titleInput').fill('a.txt');
      await page.locator('#editor').fill('public text');
      await page.locator('#publishBtn').click();
      /* tangled.org answers 200 at /strings/<handle>/<rkey> and 404 at /@<handle>/strings/<rkey> */
      await expect(page.locator('#publishResultLink')).toHaveAttribute('href', /^https:\/\/tangled\.org\/strings\/alice\.test\/[a-z2-7]{13}$/);
      expect(page.pds.writes.filter(w => w.collection === 'sh.tangled.string').map(w => w.record.contents)).toEqual(['public text']);
    },
  }],
};
