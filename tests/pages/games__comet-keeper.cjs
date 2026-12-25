// Skips the training run, and keeps the page's audio contexts within reach.
const init = `localStorage.getItem('comet-keeper:settings') || localStorage.setItem('comet-keeper:settings', '{"trained":true}');
  window.__audio = []; { const A = AudioContext; window.AudioContext = class extends A { constructor(...a) { super(...a); __audio.push(this); } }; }`;
const viewport = { width: 360, height: 560 };
module.exports = {
  page: '/games/comet-keeper/',
  checks: [{
    name: 'losing the last heart ends the game, and the best score is still there after a reload',
    init, viewport,
    async run({ page, expect, log }) {
      await page.click('#playBtn');
      await page.waitForFunction(() => CK.game.mode === 'play' && CK.game.sentinels.length);
      await page.evaluate(() => { CK.game.score = 4321; CK.game.hearts = 1; CK.game.sentinels[0].z = 6; });   // one sentinel breaks through
      await expect(page.locator('#over')).toBeVisible({ timeout: 15000 });
      await expect(page.locator('#finalStats')).toContainText('New best');
      await page.reload();
      await expect(page.locator('#bestLine')).toHaveText('Best 4,321 · wave 1');
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'leaving the page pauses the game and stops the music, and coming back brings the sound back',
    init, viewport,
    async run({ page, expect }) {
      const leave = hidden => page.evaluate(h => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
      const sound = () => page.evaluate(() => __audio[0].state);
      await page.click('#playBtn');
      await page.waitForFunction(() => CK.game.mode === 'play');
      await expect.poll(sound).toBe('running');
      await leave(true);
      await expect(page.locator('#pause')).toBeVisible();
      await expect.poll(sound).toBe('suspended');
      await leave(false);
      await expect.poll(sound).toBe('running');
    },
  }],
};
