const EXAMPLES = 8;

module.exports = {
  page: '/fun-and-games/strudel-composer.html',
  checks: [{
    name: 'Strudel reads all eight examples, every scale in them exists, and Open in strudel.cc carries the code',
    init: 'window.open = (url) => { window.__opened = url; }; window.__log = []; document.addEventListener("strudel.log", (e) => window.__log.push(e.detail.message));',
    async run({ page, expect }) {
      await expect(page.locator('.chip')).toHaveCount(EXAMPLES);
      for (let i = 0; i < EXAMPLES; i++) {
        await page.locator('.chip').nth(i).click();
        // each "$:" line is one layer; ask Strudel for the first four cycles of it, as the player would
        const layers = await page.evaluate(async () => {
          const code = document.querySelector('#code').value, S = window.strudel, names = Object.keys(S).filter((n) => { try { return !!new Function(n, ''); } catch (e) { return false; } }); S.miniAllStrings(); window.__log.length = 0;
          return code.split('\n').filter((l) => l.startsWith('$:')).map((l) => new Function(...names, 'return ' + l.slice(2).replace(/"([^"]*)"/g, 'mini("$1")'))(...names.map((n) => S[n])).queryArc(0, 4).length);
        });
        expect(layers.length).toBeGreaterThanOrEqual(3); expect(Math.min(...layers), await page.locator('.chip').nth(i).textContent()).toBeGreaterThan(0);
        expect(await page.evaluate(() => window.__log.filter((m) => /incomplete|invalid|error/i.test(m)))).toEqual([]);
      }
      await page.locator('#open').click();
      const opened = await page.evaluate(() => [window.__opened, document.querySelector('#code').value]);
      expect(Buffer.from(decodeURIComponent(opened[0].split('#')[1]), 'base64').toString()).toBe(opened[1]);
    },
  }],
};
