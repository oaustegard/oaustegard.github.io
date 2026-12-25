// Stand-ins for the files of github.com/oaustegard/bookmarklets
const FILES = {
  'mark_page.js': 'javascript:(function(){\n/* @title: Mark <i>page</i> */\n/* @description: Marks the <img src=x onerror="window.__xss=1"> page */\n/* @domains: example.com */\ndocument.documentElement.dataset.mark = "50% done & \'fine\'";\n})();',
  'encoded.js': 'javascript:void%20function(){document.documentElement.dataset.mark%20=%20%22encoded%22}()',
};
const github = async ({ mock }) => {
  await mock('https://api.github.com/repos/oaustegard/bookmarklets/contents/**', { json: Object.keys(FILES).map(name => ({ name })) });
  await mock('https://raw.githubusercontent.com/oaustegard/bookmarklets/**', r => ({ body: FILES[new URL(r.url()).pathname.split('/').pop()] }));
};
const link = page => page.locator('#bookmarkletLink a');
module.exports = {
  page: '/web-utilities/bookmarklet-installer.html',
  checks: [{
    name: 'the link to drag runs the code and leaves the page in place',
    before: github,
    async run({ page, expect }) {
      for (const [file, mark] of [['mark_page.js', "50% done & 'fine'"], ['encoded.js', 'encoded']]) {
        await page.locator(`#bookmarkletSelect option[value="${file}"]`).waitFor({ state: 'attached' });
        await page.selectOption('#bookmarkletSelect', file);
        await expect(link(page)).toHaveAttribute('href', /^javascript:/);
        await expect(page.locator('#error')).toBeHidden();
        await page.evaluate(url => { location.href = url; }, await link(page).getAttribute('href'));
        await expect(page.locator('html')).toHaveAttribute('data-mark', mark);
        await expect(page.locator('h1')).toContainText('Bookmarklet Installer');
      }
    },
  }, {
    name: 'a title or description with HTML in it is shown as text',
    before: github,
    url: '/web-utilities/bookmarklet-installer.html?bookmarklet=mark_page.js',
    async run({ page, expect }) {
      await expect(link(page)).toHaveText('Mark <i>page</i>');
      await expect(page.locator('#metadataInfo')).toContainText('<img src=x');
      expect(await page.evaluate(() => window.__xss ?? null)).toBeNull();
    },
  }, {
    name: 'Back leaves a page opened from a share link',
    before: github,
    url: '/web-utilities/',
    async run({ page, expect }) {
      await page.goto('https://austegard.com/web-utilities/bookmarklet-installer.html?bookmarklet=mark_page.js');
      await expect(link(page)).toBeVisible();
      await page.evaluate(() => history.back());
      await expect(page).toHaveURL('https://austegard.com/web-utilities/');
    },
  }],
};
