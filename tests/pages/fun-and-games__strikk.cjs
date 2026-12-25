module.exports = {
  page: '/fun-and-games/strikk/',
  checks: [{
    name: 'the machine starts on WebGPU, knits your own words, and Pause stops it',
    url: '/fun-and-games/strikk/?w=40&h=20&speed=600&post=0', timeout: 60000,
    async run({ page, expect }) {
      await page.locator('.panel').waitFor({ timeout: 25000 });
      await expect(page.locator('#fail')).toBeHidden();
      const stitches = () => page.evaluate(() => { const c = document.querySelector('.chart'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = ''; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2] + ','; return s; });
      const rose = await stitches();
      await page.locator('select').selectOption('words');
      await page.locator('input[type=text]').fill('Blåbær'); await page.locator('input[type=text]').press('Enter');
      await expect.poll(stitches, { timeout: 15000 }).not.toBe(rose);
      await page.getByRole('button', { name: 'Pause' }).click();
      await expect.poll(() => page.evaluate(() => window.__strikk.state.playing), { timeout: 15000 }).toBe(false);
    },
  }],
};
