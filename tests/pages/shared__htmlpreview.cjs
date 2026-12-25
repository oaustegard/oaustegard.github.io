// scripts/htmlpreview.js: /pv shows anyone's page, so its scripts must not run on this origin.
const HTML = (body, head = '') => ({ body: `<!DOCTYPE html><html><head><title>A stranger's page</title>${head}</head><body>${body}</body></html>`, contentType: 'text/html' });
const inner = async (page) => {
  await page.waitForSelector('iframe[sandbox]', { timeout: 8000 });
  const f = page.frameLocator('iframe[sandbox]'); await f.locator('#theme-controls').waitFor({ timeout: 8000 }); return f;
};
module.exports = {
  page: '/pv.html',
  checks: [{
    name: 'a previewed page runs, but cannot read what other tools here have stored',
    url: '/pv.html?https://stranger.example/x.html',
    init: `if (window.origin === 'https://austegard.com') localStorage.setItem('bsky_session', 'FAKE');`,
    async before({ mock }) {
      await mock('https://stranger.example/x.html', HTML('<p id="out">not run</p><script>let r; try { r = String(localStorage.getItem("bsky_session")); } catch (e) { r = e.name; } try { r += " " + parent.localStorage.getItem("bsky_session"); } catch (e) { r += " " + e.name; } document.getElementById("out").textContent = "read: " + r;</script>'));
    },
    async run({ page, expect }) {
      await expect.poll(async () => { for (const f of page.frames()) { const t = await f.locator('#out').textContent({ timeout: 300 }).catch(() => ''); if (/^read/.test(t)) return t; } return ''; }, { timeout: 9000 }).toBe('read: null SecurityError');
      await expect(page).toHaveTitle("A stranger's page");
    },
  }, {
    name: 'a gist by id shows its page, in-page links scroll, and Back returns to the form',
    phone: true,
    url: '/pv.html?a1902d995b5c6157a9eaf69afa355723',
    async before({ mock }) {
      await mock('https://api.github.com/gists/*', { json: { files: { 'index.html': { language: 'HTML', raw_url: 'https://gist.githubusercontent.com/oaustegard/a1902d995b5c6157a9eaf69afa355723/raw/index.html' } } } });
      await mock('https://gist.githubusercontent.com/**', HTML('<h1>Hello gist</h1><a id="jump" href="#end">jump</a><p><a id="js" href="javascript:void(document.querySelector(&quot;h1&quot;).textContent=&quot;clicked&quot;)">run</a></p><div style="height:3000px"></div><p id="end">the end</p><script>localStorage.setItem("n", 1); localStorage.m = 2; document.querySelector("h1").textContent += " " + localStorage.getItem("n") + localStorage.length;</script>'));
    },
    async run({ page, expect }) {
      const f = await inner(page);
      await expect(f.locator('h1')).toHaveText('Hello gist 12');
      await f.locator('#jump').click();
      await expect(f.locator('#end')).toBeInViewport();
      await f.locator('#theme-controls button[data-theme="dark"]').click();
      await expect.poll(() => page.evaluate(() => localStorage.getItem('pv-theme'))).toBe('dark');
      await expect(f.locator('body')).toHaveCSS('background-color', 'rgb(26, 26, 26)');
      await f.locator('#js').click();
      await expect(f.locator('h1')).toHaveText('clicked');
      await f.locator('#back-button').click();
      await page.waitForURL('https://austegard.com/pv.html');
      await expect(page.locator('#previewform')).toBeVisible();
    },
  }, {
    name: 'an encrypted gist is decrypted with the key in the link',
    async before({ mock, page }) {
      await mock('https://enc.example/e.json', async () => ({}));
    },
    async run({ page, ctx, expect }) {
      const { key, body } = await page.evaluate(async () => {
        const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))), k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode('<html><head></head><body><h1>Blåbær</h1></body></html>'));
        return { key: b64(await crypto.subtle.exportKey('raw', k)), body: JSON.stringify({ iv: b64(iv), data: b64(data) }) };
      });
      await ctx.route('https://enc.example/e.json', (r) => r.fulfill({ status: 200, body, headers: { 'access-control-allow-origin': '*' } }));
      await page.goto('https://austegard.com/pv.html?https://enc.example/e.json#key=' + encodeURIComponent(key));
      await expect((await inner(page)).locator('h1')).toHaveText('Blåbær');
    },
  }],
};
