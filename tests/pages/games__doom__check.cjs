// The GPU check page: it runs one kernel after another for minutes, so this looks at the start of a run and what a reload keeps.
module.exports = {
  page: '/games/doom/check.html',
  checks: [{
    name: 'Run the check reports the GPU and the WAD, and the report so far survives a reload',
    timeout: 80000,
    async run({ page, expect }) {
      await expect(page.locator('#out')).toContainText('Press "Run the check"');
      await page.click('#run');
      await expect(page.locator('#out')).toContainText('present module ok', { timeout: 60000 });
      await expect(page.locator('#out')).toContainText('adapter ');
      await page.click('#copy'); await expect(page.locator('#copy')).toHaveText('Copied');
      await page.reload();
      await expect(page.locator('#out')).toContainText('Last run, which did not finish'); await expect(page.locator('#out')).toContainText('wad     loaded');
    },
  }],
};
