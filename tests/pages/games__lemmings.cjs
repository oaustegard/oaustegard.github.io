// Lemmings. The GPU kernels compile first, which takes seconds; gpuLemmings is the page's own hook.
const begin = async page => {
  await page.locator('#levels button').first().click();
  await expect_enabled(page); await page.click('#bStart');
  await page.waitForFunction(() => gpuLemmings.playing && gpuLemmings.game.world?.out > 0, null, { timeout: 60000 });
};
const expect_enabled = page => page.waitForFunction(() => !document.getElementById('bStart').disabled, null, { timeout: 60000 });
module.exports = {
  page: '/games/lemmings/',
  checks: [{
    name: 'level 1 starts, lemmings come out of the hatch, and pause holds the clock',
    timeout: 90000,
    async run({ page, expect }) {
      await begin(page);
      await page.keyboard.press('p'); await page.waitForTimeout(500);
      const t = await page.textContent('#hTime'); await page.waitForTimeout(1500);
      expect(await page.textContent('#hTime')).toBe(t);
    },
  }, {
    name: 'Escape closes the skills sheet and the level goes on; a second Escape opens the level menu',
    timeout: 90000,
    async run({ page, expect }) {
      await begin(page);
      await page.keyboard.press('h'); await expect(page.locator('#skills')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#skills')).toBeHidden(); await expect(page.locator('#menu')).toBeHidden();
      expect(await page.evaluate(() => gpuLemmings.playing)).toBe(true);
      await page.keyboard.press('Escape'); await expect(page.locator('#menu')).toBeVisible();
    },
  }],
};
