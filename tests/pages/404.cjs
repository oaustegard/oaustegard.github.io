const fs = require('fs'), path = require('path');
// Serve 404.html, without its front matter, at every address that has no file, as GitHub Pages does
const pages404 = async ({ ctx }) => {
  const root = path.join(__dirname, '../..');
  const body = fs.readFileSync(path.join(root, '404.html'), 'utf8').replace(/^---[^]*?---\n/, '');
  // Only the address matters here: a page that exists is answered with a line of HTML, and styles and fonts are left out
  await ctx.route(url => url.hostname === 'austegard.com' && url.pathname !== '/404.html', route => {
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    const file = path.join(root, decodeURIComponent(new URL(route.request().url()).pathname));
    const exists = fs.existsSync(file.endsWith('/') ? file + 'index.html' : file);
    return route.fulfill({ status: exists ? 200 : 404, contentType: 'text/html; charset=utf-8', body: exists ? '<p>Here</p>' : body });
  });
  const locs = ['/web-utilities/csv-to-xslx.html', '/biking/tire-volume.html'].map(p => `<url><loc>https://austegard.com${p}</loc></url>`).join('');
  await ctx.route('https://austegard.com/sitemap.xml', route => route.fulfill({ contentType: 'application/xml', body: `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locs}</urlset>` }));
};
const go = (page, address) => page.goto('https://austegard.com' + address, { waitUntil: 'commit' }).catch(() => {});
module.exports = {
  page: '/404.html',
  checks: [{
    name: 'every moved address leads to a page that exists, with its query and hash',
    before: pages404,
    timeout: 60000,
    async run({ page, expect, SITE }) {
      const source = fs.readFileSync(path.join(SITE, '404.html'), 'utf8').match(/const MOVED = (\{[^]*?\n    \});/)[1];
      const moved = Object.entries(new Function(`return ${source}`)());
      expect(moved.length).toBeGreaterThan(10);
      for (const [from, to] of moved) {
        const slash = /\.\w+$/.test(from) ? '' : '/';
        expect(fs.existsSync(path.join(SITE, to, slash && 'index.html')), to).toBe(true);
        await go(page, `${from}${slash}?a=1#b`);
        await page.waitForURL(`https://austegard.com${to}${slash}?a=1#b`, { timeout: 8000, waitUntil: 'commit' });
      }
    },
  }, {
    name: 'a page that moved to another folder is found by its file name',
    before: pages404,
    async run({ page, expect }) {
      await go(page, '/tire-volume.html?w=28');
      await expect(page.locator('#message a')).toHaveAttribute('href', '/biking/tire-volume.html?w=28');
      await page.waitForURL('https://austegard.com/biking/tire-volume.html?w=28', { timeout: 8000, waitUntil: 'commit' });
    },
  }, {
    name: 'an unknown address is shown as text',
    before: pages404,
    async run({ page, expect }) {
      await go(page, '/a/%3Cimg%20src=x%20onerror=window.__xss=1%3E');
      await expect(page.locator('#message')).toContainText('Nothing on this site is named');
      expect(await page.evaluate(() => window.__xss ?? null)).toBeNull();
    },
  }],
};
