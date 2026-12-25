// Without WebGPU the page draws a flat table and works the breaks out on the CPU: the same physics, and quick to test.
const init = () => { Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true }); };
const before = ({ mock }) => mock('**/experiments/gpu-bridge/web/relay.js', { body: '', contentType: 'text/javascript' });
module.exports = {
  page: '/fun-and-games/snooker-break.html',
  checks: [{
    name: 'breaking off tells what the opponent is left with', phone: true, init, before,
    async run({ page, expect }) {
      await expect(page.locator('#breaks input')).toHaveCount(3, { timeout: 12000 });
      await page.click('#play'); await expect(page.locator('#play')).toHaveText('Skip to the end'); await page.click('#play');
      await expect(page.locator('#say')).toContainText(/Safe\.|The white stops|In-off|Foul/);
      await expect(page.locator('#play')).toHaveText('Break off');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    },
  }, {
    name: '2,000 end-red breaks leave a pot rarely and third-red breaks often', init, before, timeout: 60000,
    async run({ page, expect }) {
      await expect(page.locator('#breaks input')).toHaveCount(3, { timeout: 12000 });
      const run = async i => { await page.locator('#breaks input').nth(i).check(); await page.click('#many'); await expect(page.locator('#say')).toContainText('2,000 times', { timeout: 25000 }); return parseFloat((await page.locator('#say').innerText()).match(/leaves one: ([\d.]+)%/)[1]); };
      const end = await run(0), third = await run(1);
      expect(end).toBeLessThan(9); expect(third).toBeGreaterThan(20); expect(third).toBeLessThan(36);
    },
  }],
};
