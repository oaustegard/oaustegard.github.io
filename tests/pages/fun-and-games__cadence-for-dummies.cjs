module.exports = {
  page: '/fun-and-games/cadence-for-dummies.html',
  checks: [{
    name: '20 counts in 7.5 seconds is 160 BPM, with a 155-165 playlist prompt', phone: true,
    async run({ page, expect }) {
      await page.click('.click-hint');
      await page.fill('#counts', '20'); await page.fill('#seconds', '7.5'); await page.click('.calculate-btn');
      await expect(page.locator('#result')).toContainText('160 BPM');
      await expect(page.locator('#spotifyPrompt')).toHaveText('upbeat songs with a cadence between 155 and 165');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await page.fill('#counts', ''); await page.press('#seconds', 'Enter');
      await expect(page.locator('#result')).toHaveText('Please enter valid numbers for both fields!');
      await page.locator('.back-button').first().click(); await expect(page.locator('#cover')).toBeVisible();
    },
  }],
};
