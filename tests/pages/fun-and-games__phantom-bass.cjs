// Reads the page's own analyser: the level in dB at a frequency.
const level = (page, hz) => page.evaluate(f => { const d = new Float32Array(analyser.frequencyBinCount); analyser.getFloatFrequencyData(d); const i = Math.round(f / ctx.sampleRate * analyser.fftSize); return Math.max(d[i - 1], d[i], d[i + 1]); }, hz);
module.exports = {
  page: '/fun-and-games/phantom-bass.html',
  checks: [{
    name: 'partials 2, 3 and 4 of 100 Hz sound at 200, 300 and 400 Hz with nothing at 100 Hz', phone: true,
    async run({ page, expect }) {
      await page.click('[data-pre="2,3,4"]'); await expect(page.locator('#r1')).toContainText('so the pitch is 100 Hz, even though there is nothing at 100 Hz');
      await page.click('#p1'); await expect(page.locator('#p1')).toHaveText('Stop');
      for (const f of [200, 300, 400]) await expect.poll(() => level(page, f), { timeout: 9000 }).toBeGreaterThan(-45);
      expect(await level(page, 100)).toBeLessThan(-70);
      await page.click('[data-pre="1-8"]'); await expect.poll(() => level(page, 100), { timeout: 9000 }).toBeGreaterThan(-45);
      await page.click('#stopAll'); await expect(page.locator('#p1')).toHaveText('Play');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    },
  }, {
    name: 'the bassline plays, and picking harmonics only says so', phone: true,
    async run({ page, expect }) {
      await page.click('#p3'); await expect(page.locator('#r3')).toContainText('Hearing the real bass, through the small-speaker filter');
      await page.click('[data-src=harm]'); await page.click('[data-spk=full]'); await expect(page.locator('#r3')).toContainText('Hearing virtual bass, harmonics only, full range');
      await page.click('#p3'); await expect(page.locator('#r3')).toContainText('Ready: virtual bass, harmonics only');
    },
  }],
};
