const ID = '0123456789abcdef0123456789abcdef';
const HTML = '<!DOCTYPE html><html><head><title>t</title></head><body><h1 id="hello">Hei fra gisten</h1><script>document.getElementById("hello").textContent += " æøå";</' + 'script></body></html>';
async function before({ mock }) {
  await mock('https://api.github.com/gists/**', (r) => (r.url().endsWith(ID)
    ? { json: { files: { 'notes.md': { language: 'Markdown', raw_url: 'https://gist.githubusercontent.com/x/raw/notes.md' }, 'page.html': { language: 'HTML', raw_url: 'https://gist.githubusercontent.com/x/raw/page.html' } } } }
    : { status: 404, json: { message: 'Not Found' } }));
  await mock('https://gist.githubusercontent.com/**', (r) => (r.url().endsWith('.md') ? { body: '# notes' } : { body: HTML }));
}
module.exports = {
  page: '/pv.html',
  checks: [
    /* the three forms that the page gives as examples */
    ...[ID, ID + '/page.html', 'gist.github.com/oaustegard/' + ID].map((typed) => ({
      name: `typing "${typed.replace(ID, '<gist id>')}" and pressing Preview shows the page, with its script run`,
      before,
      async run({ page, expect }) {
        await page.fill('#file', typed);
        await page.click('input[type=submit]');
        /* the previewed page is in a sandboxed frame of its own */
        const heading = async () => { for (const f of page.frames()) if (await f.locator('#hello').count().catch(() => 0)) return f.locator('#hello').textContent(); return null; };
        await expect.poll(heading, { timeout: 10000 }).toBe('Hei fra gisten æøå');
      },
    })),
    ...[true, false].map((phone) => ({
      name: `the buttons sit above the preview and still set its theme and lead back (${phone ? 'phone' : 'desktop'})`,
      url: '/pv.html?' + ID,
      phone,
      before,
      async run({ page, expect }) {
        const frame = page.frameLocator('iframe');
        await expect(frame.locator('#hello')).toBeVisible({ timeout: 10000 });
        const bar = await page.locator('#theme-controls').boundingBox(), view = await page.locator('iframe').boundingBox(), size = page.viewportSize();
        expect(bar.y).toBe(0);
        expect(view.y).toBeGreaterThanOrEqual(bar.y + bar.height);
        expect(Math.round(view.y + view.height)).toBe(size.height);
        await expect(frame.locator('#theme-controls')).toHaveCount(0);
        const colour = () => frame.locator('body').evaluate((b) => getComputedStyle(b).backgroundColor);
        await page.click('button[data-theme=dark]');
        await expect.poll(colour).toBe('rgb(26, 26, 26)');
        await page.click('button[data-theme=light]');
        await expect.poll(colour).not.toBe('rgb(26, 26, 26)');
        await page.click('#back-button');
        await expect(page.locator('#file')).toBeVisible();
      },
    })),
    {
      name: 'a gist that does not exist is reported, with the form still there',
      url: '/pv.html?ffffffffffffffffffffffffffffffff',
      before,
      async run({ page, expect }) {
        await expect(page.locator('#error-display')).toContainText('Gist not found');
        await expect(page.locator('#file')).toBeVisible();
      },
    },
  ],
};
