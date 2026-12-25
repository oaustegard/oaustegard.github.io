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
