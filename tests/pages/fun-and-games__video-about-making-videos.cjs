const at = (page) => page.locator('#cur').textContent();
module.exports = {
  page: '/fun-and-games/video-about-making-videos.html',
  checks: [{
    name: 'plays, pauses, and jumps to a chapter',
    url: '/fun-and-games/video-about-making-videos.html?lite=1',
    async run({ page, expect }) {
      await expect(page.locator('#big')).toBeEnabled({ timeout: 12000 });
      await page.click('#big');
      await expect.poll(() => at(page), { timeout: 20000 }).not.toBe('0:00');
      await page.click('#pp');
      const t = await at(page);
      await page.waitForTimeout(2500);
      expect(await at(page)).toBe(t);
      await page.locator('#chap button').nth(3).click();
      await expect(page.locator('#cur')).toHaveText('0:30');
    },
  }],
};
