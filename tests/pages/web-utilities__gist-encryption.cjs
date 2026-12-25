const { webcrypto } = require('crypto');
const TEXT = 'Hei på deg, blåbærsyltetøy 🫐\nline two\n\n  indented';
const encrypt = async page => {
  await page.fill('#encrypt-text', TEXT);
  await page.click('#encrypt-form button[type=submit]');
  await page.waitForSelector('#encrypt-result.show');
  return [await page.textContent('#key-display'), await page.textContent('#encrypted-display')];
};
const decrypt = async (page, key, json) => {
  await page.fill('#decrypt-key', key);
  await page.fill('#decrypt-text', json);
  await page.click('#decrypt-form button[type=submit]');
};
module.exports = {
  page: '/web-utilities/gist-encryption.html',
  checks: [{
    name: 'the output is AES-256-GCM that another program can open, with a new key and IV each time',
    async run({ page, expect }) {
      const [key, json] = await encrypt(page), box = JSON.parse(json);
      const k = await webcrypto.subtle.importKey('raw', Buffer.from(key, 'base64'), 'AES-GCM', false, ['decrypt']);
      const plain = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(box.iv, 'base64') }, k, Buffer.from(box.data, 'base64'));
      expect(new TextDecoder().decode(plain)).toBe(TEXT);
      expect(Buffer.from(key, 'base64').length).toBe(32);
      await page.click('#encrypt-form button[type=submit]');
      await page.waitForFunction(k => document.getElementById('key-display').textContent !== k, key);
      expect(JSON.parse(await page.textContent('#encrypted-display')).iv).not.toBe(box.iv);
    },
  }, {
    name: 'decrypted text keeps its line breaks on screen, and a wrong key says what is wrong',
    phone: true,
    async run({ page, expect }) {
      const [key, json] = await encrypt(page);
      await decrypt(page, key, json);
      await page.waitForSelector('#decrypt-result.show');
      expect(await page.innerText('#decrypted-display')).toBe(TEXT);
      const other = Buffer.from(key, 'base64'); other[0] ^= 1;
      await decrypt(page, other.toString('base64'), json);
      await page.waitForSelector('#decrypt-error.show');
      await expect(page.locator('#decrypt-result')).toBeHidden();
      await expect(page.locator('#error-message')).toContainText('key does not match');
    },
  }, {
    name: 'a gist URL without a username makes a share link, and that link opens the text without sending the key',
    async run({ page, ctx, mock, expect }) {
      const [key, json] = await encrypt(page), id = 'a1902d995b5c6157a9eaf69afa355723', sent = [];
      await page.fill('#gist-id-input', 'https://gist.github.com/' + id);
      await page.click('#generate-url-btn');
      const link = await page.textContent('#share-url');
      expect(link).toBe(`https://austegard.com/pv.html?${id}#key=${encodeURIComponent(key)}`);
      await mock('https://api.github.com/gists/*', { json: { files: { 'gistfile1.txt': { language: 'Text', raw_url: 'https://gist.githubusercontent.com/x/' + id + '/raw/gistfile1.txt' } } } });
      await mock('https://gist.githubusercontent.com/**', { body: json });
      ctx.on('request', r => sent.push(r.url() + JSON.stringify(r.headers()) + (r.postData() || '')));
      await page.goto(link);
      // the preview page may show it in a frame of its own
      const shown = async () => (await Promise.all(page.frames().map(f => f.evaluate(() => document.body.innerText).catch(() => '')))).join();
      await expect.poll(shown, { timeout: 9000 }).toContain('blåbærsyltetøy');
      expect(sent.length).toBeGreaterThan(1);
      expect(sent.filter(s => s.includes(key) || s.includes(encodeURIComponent(key)))).toEqual([]);
    },
  }, {
    name: 'only pages on austegard.com can use the message API, not one whose address contains the name',
    async run({ page, expect }) {
      const ask = origin => page.evaluate(origin => new Promise(done => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = e => done(e.data.success);
        port2.postMessage = (post => m => post.call(port2, m))(port2.postMessage);   // the page passes a target origin, which a port has no use for
        window.dispatchEvent(new MessageEvent('message', { origin, source: port2, data: { type: 'gist-encrypt', text: 'x' } }));
        setTimeout(done, 700, 'no answer');
      }), origin);
      for (const bad of ['https://austegard.com.evil.example', 'https://notaustegard.com', 'http://austegard.com']) expect(await ask(bad)).toBe('no answer');
      for (const good of ['https://austegard.com', 'https://muninn.austegard.com']) expect(await ask(good)).toBe(true);
    },
  }],
};
