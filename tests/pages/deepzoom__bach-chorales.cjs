const open = (page) => page.waitForFunction(() => window.__chorales && window.viewer.world.getItemCount(), null, { timeout: 25000 });

module.exports = {
  page: '/deepzoom/bach-chorales.html',
  checks: [{
    name: 'all 351 chorales are there, and Play moves through the bars of the one picked',
    async run({ page, expect }) {
      await open(page);
      expect(await page.evaluate(() => window.__chorales.cards.length)).toBe(351);
      await page.evaluate(() => window.__chorales.select(0));
      await expect(page.locator('#panel .bwv')).toContainText('BWV');
      await page.click('#play');
      await expect(page.locator('#pos')).toHaveText(/^bar [1-9]\d* of \d+$/, { timeout: 8000 });
      await page.click('#play');
      await expect(page.locator('#play')).toHaveText('Play');
    },
  }, {
    name: 'pressing Play twice while the sound is still starting plays the chorale once',
    // A phone can take a moment to start its audio output.
    init: `const A = window.AudioContext; window.AudioContext = class extends A {
      constructor(o) { super(o); this._up = false; }
      get state() { return this._up ? super.state : 'suspended'; }
      resume() { return new Promise((r) => setTimeout(() => { this._up = true; r(super.resume()); }, 400)); } };`,
    async run({ page, expect, sleep }) {
      await open(page);
      const notes = await page.evaluate(() => {
        window.__started = 0;
        const s = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function (...a) { window.__started++; return s.apply(this, a); };
        window.__chorales.select(0);
        document.getElementById('play').click(); document.getElementById('play').click();
        return window.__chorales.cards[0].n[1];
      });
      await sleep(1500);
      expect(await page.evaluate(() => window.__started)).toBe(notes);
      expect(await page.evaluate(() => window.__play.playing)).toBe(true);
    },
  }, {
    name: 'opening a link to another chorale in the same tab goes there',
    async run({ page, expect }) {
      await open(page);
      const want = await page.evaluate(() => { const c = window.__chorales.cards[40]; location.hash = '#c=' + encodeURIComponent(c.bwv) + '&v=0,0,3000,2000'; return c.label; });
      await expect(page.locator('#panel .bwv')).toHaveText(want, { timeout: 5000 });
    },
  }],
};
