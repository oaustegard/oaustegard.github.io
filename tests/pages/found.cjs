/* The page decrypts its GitHub token with the key in the link. The test puts in a token of its own, encrypted the way
   found/generator.html does it, and answers for api.github.com: nothing is filed anywhere. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const KEY = 'testKeyTestKeyTestKey123', TOKEN = 'not-a-real-token';
function encrypted() {
  const key = crypto.pbkdf2Sync(KEY, 'found-item-salt-v1', 100000, 32, 'sha256'), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(TOKEN), c.final(), c.getAuthTag()]).toString('hex');
}
let filed;
async function before({ ctx }) {
  filed = [];
  const html = fs.readFileSync(path.join(__dirname, '../../found/index.html'), 'utf8').replace(/ENCRYPTED_PAT: '[0-9a-f]+'/, `ENCRYPTED_PAT: '${encrypted()}'`);
  await ctx.route((u) => u.host === 'austegard.com' && u.pathname === '/found/', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await ctx.route('https://api.github.com/**', (r) => {
    if (r.request().method() === 'POST') filed.push({ url: r.request().url(), auth: r.request().headers().authorization, ...r.request().postDataJSON() });
    return r.fulfill({ status: r.request().method() === 'POST' ? 201 : 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{}' });
  });
}
const link = `/found/?k=${KEY}&n=${encodeURIComponent('Blå flaske 🧴 <img src=x onerror="window.__xss=1">')}&m=${encodeURIComponent('Ring meg & takk <b>x</b>')}`;

module.exports = {
  page: '/found/',
  checks: [{
    name: 'a finder sees the item and the message as text, and the note goes out as one GitHub issue',
    phone: true,
    url: link,
    before,
    async run({ page, expect }) {
      await expect(page.locator('#item-name')).toHaveText('Blå flaske 🧴 <img src=x onerror="window.__xss=1">');
      await expect(page.locator('#owner-message')).toHaveText('Ring meg & takk <b>x</b>');
      expect(await page.evaluate(() => [window.__xss, document.documentElement.scrollWidth <= document.documentElement.clientWidth])).toEqual([undefined, true]);
      await page.locator('#submit-btn').click();
      await expect(page.locator('#submit-error')).toHaveText('Please enter a message');
      await page.fill('#finder-message', 'Fant den på bussen 🚌');
      await page.fill('#finder-contact', 'kari@example.com');
      await page.locator('#submit-btn').click();
      await expect(page.locator('#success')).toBeVisible();
      expect(filed).toHaveLength(1);
      expect(filed[0]).toMatchObject({ url: 'https://api.github.com/repos/oaustegard/found-item/issues', auth: 'Bearer ' + TOKEN });
      for (const text of ['Fant den på bussen 🚌', 'kari@example.com']) expect(filed[0].body).toContain(text);
    },
  }, {
    name: 'a link without the right key says that it is invalid',
    url: '/found/?k=wrong&n=Bottle',
    async run({ page, expect }) { await expect(page.locator('#error')).toBeVisible(); await expect(page.locator('#content')).toBeHidden(); },
  }],
};
