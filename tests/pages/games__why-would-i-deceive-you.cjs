// Keyboard mode (?sim): Space closes your eyes, S drops the smile. The clock runs five times as fast, so a six second stare takes a little over one.
const CLOCK = `(() => {
  const P = window.__phone = { hidden: false, skew: 0 }, real = performance.now.bind(performance), later = window.setTimeout;
  performance.now = () => real() * 5 + P.skew;
  window.setTimeout = (f, ms, ...a) => later(f, (ms || 0) / 5, ...a);
  Object.defineProperty(Document.prototype, 'hidden', { get: () => P.hidden, configurable: true });
  P.hide = h => { P.hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
})()`;
const start = async (page, mode) => { await page.locator(`[data-mode="${mode}"]`).first().click(); await page.locator('#b-start').click(); };
const seconds = page => page.locator('#hold-t').textContent().then(parseFloat);
module.exports = {
  page: '/games/why-would-i-deceive-you/',
  checks: [{
    name: 'holding the stare wins the scene, closing your eyes loses, and the best is kept after a reload',
    url: '/games/why-would-i-deceive-you/?sim', init: CLOCK, timeout: 60000,
    async run({ page, expect }) {
      await start(page, 'deceive');
      await page.waitForFunction(() => __wwidy.S.stats?.rounds === 1, null, { timeout: 25000 });
      await expect(page.locator('#valu')).not.toHaveText('VALUATION $0');
      await page.keyboard.down('Space'); await expect(page.locator('#over-h')).toBeVisible({ timeout: 25000 }); await page.keyboard.up('Space');
      await page.reload(); expect(await page.evaluate(() => Number(localStorage.getItem('wwidy.best.deceive')))).toBeGreaterThanOrEqual(1);
    },
  }, {
    name: 'a minute in another app does not hold the stare for you',
    url: '/games/why-would-i-deceive-you/?sim', init: CLOCK, timeout: 60000,
    async run({ page, expect }) {
      await start(page, 'deceive');
      await page.waitForFunction(() => { const s = parseFloat(document.getElementById('hold-t').textContent); return s > 0 && s < 5.6; }, null, { timeout: 25000 });
      const before = await seconds(page);
      await page.evaluate(() => { __phone.hide(true); __phone.skew += 60000; }); await page.waitForTimeout(300);
      const [left, rounds] = await page.evaluate(() => { __phone.hide(false); return [parseFloat(document.getElementById('hold-t').textContent), __wwidy.S.stats.rounds]; });
      expect(rounds, 'scenes won while away').toBe(0);
      expect(left, 'seconds still to hold').toBeGreaterThan(Math.max(.5, before - 3));
    },
  }],
};
