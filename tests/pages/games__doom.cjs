// gPu(doom). These checks stop at DOOM's own menu: a level compiles for minutes on the software GPU.
const lit = page => page.evaluate(() => { const c = document.getElementById('dmenu'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] > 90) n++; return n; });
const loaded = page => page.waitForFunction(() => !document.getElementById('play').disabled && !document.getElementById('dmenu').hidden, null, { timeout: 60000 });
module.exports = {
  page: '/games/doom/',
  checks: [{
    name: "Freedoom loads and DOOM's menu is drawn; its keys reach the skill list and the options",
    timeout: 80000,
    async run({ page, expect }) {
      await loaded(page);
      expect(await lit(page)).toBeGreaterThan(300);
      expect(await page.locator('#map option').count()).toBeGreaterThan(7);
      await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
      await expect(page.locator('#menu')).toBeVisible();
      await page.keyboard.press('Escape'); await expect(page.locator('#menu')).toBeHidden();
    },
  }, {
    name: "Escape while the game is still loading does not leave DOOM's menu blank",
    timeout: 80000,
    async before({ ctx }) {
      await ctx.route('**/games/doom/e1.wad.gz', async r => { await new Promise(f => setTimeout(f, 2500)); await r.fallback(); });
    },
    async run({ page, expect }) {
      await page.keyboard.press('Escape');
      await loaded(page);
      expect(await lit(page)).toBeGreaterThan(300);
    },
  }],
};
