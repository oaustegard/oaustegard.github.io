const parse = async (page, html) => { await page.click('text=Input HTML'); await page.fill('textarea', html); await page.click('text=Parse HTML'); };
const output = async page => { await page.click('nav >> text=Output'); return page.inputValue('textarea'); };
const rows = n => Array.from({ length: n }, (_, i) => `<tr><td>r${i + 1}</td></tr>`).join('');
const TABLES = `<table id="a"><thead><tr><th>H</th></tr></thead><tbody>${rows(10)}</tbody></table><table id="b"><thead><tr><th>H</th></tr></thead><tbody>${rows(8)}</tbody></table>`;
const count = (page, html) => page.evaluate(h => { const d = new DOMParser().parseFromString(h, 'text/html'); return [d.querySelectorAll('#a tr').length, d.querySelectorAll('#b tr').length]; }, html);
module.exports = {
  page: '/web-utilities/trimmer.html',
  checks: [{
    name: 'untrimmed output keeps the words, spaces, entities and quotes of the input',
    async run({ page, expect }) {
      const html = '<p>One <b>two</b> <i>three</i>, price &lt; 5 &amp;amp; up</p>\n  <a title="say &quot;hi&quot;">link</a><pre><b>a</b>\n<b>b</b></pre>';
      await parse(page, html);
      const out = await output(page);
      expect(out).toBe('<body><p>One <b>two</b> <i>three</i>, price &lt; 5 &amp;amp; up</p><a title="say &quot;hi&quot;">link</a><pre><b>a</b>\n<b>b</b></pre></body>');
    },
  }, {
    name: 'Keep 3 Rows trims only its own table, and Keep 5 Rows brings two back',
    async run({ page, expect }) {
      await parse(page, TABLES);
      await page.locator('button:has-text("Keep 3 Rows")').first().click();
      expect(await count(page, await output(page))).toEqual([4, 9]);
      await page.click('nav >> text=Structure');
      await page.locator('button:has-text("Keep 5 Rows")').first().click();
      expect(await count(page, await output(page))).toEqual([6, 9]);
    },
  }, {
    name: 'Keep 1 on the body-row pattern keeps one body row, not only the header',
    async run({ page, expect }) {
      await parse(page, TABLES);
      await page.locator('div.bg-white.p-2', { has: page.locator('code', { hasText: /^table>tbody>tr$/ }) }).locator('text=Keep 1').click();
      expect(await count(page, await output(page))).toEqual([2, 1]);
    },
  }, {
    name: 'the preview shows the page but runs none of its code',
    async run({ page, expect, sleep }) {
      await parse(page, '<h2>Shown</h2><p>&lt;img src=x onerror="parent.__xss=1;window.__xss=1"&gt;</p><img src=x onerror="parent.__xss=1;window.__xss=1">');
      await page.click('nav >> text=Preview');
      await sleep(700);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      await expect(page.frameLocator('iframe').locator('h2')).toHaveText('Shown');
    },
  }],
};
