// Listens to whatever reaches the speakers
const EAR = `(() => { const connect = AudioNode.prototype.connect; let ear = null;
  AudioNode.prototype.connect = function (dest, ...rest) { if (dest instanceof AudioDestinationNode) { ear = ear || Object.assign(dest.context.createAnalyser(), { fftSize: 8192 }); connect.call(this, ear); } return connect.call(this, dest, ...rest); };
  window.__level = async (ms) => { let top = 0; const d = new Float32Array(8192), end = performance.now() + ms; while (performance.now() < end) { ear.getFloatTimeDomainData(d); top = Math.max(top, Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length)); await new Promise((r) => setTimeout(r, 60)); } return top; }; })()`;
const power = async (page) => { await page.locator('#power').click(); await page.waitForFunction(() => document.querySelector('#led').classList.contains('on'), null, { timeout: 30000 }); };

module.exports = {
  page: '/fun-and-games/strudel-fm.html',
  checks: [{
    name: 'every station writes bars whose code Strudel can read, in its own style and tempo',
    async run({ page, expect }) {
      await page.locator('#presets .key').first().waitFor();
      const stations = await page.evaluate(() => { const fm = window.__fm, out = {};
        for (const id of Object.keys(fm.STYLES)) { document.querySelector(`#presets .key[data-id="${id}"]`).click(); fm.bars.clear();
          for (const start of [0, 4, 8, 12]) fm.writePhrase(fm.planPhrase(start));
          const bars = [...fm.bars.values()]; let notes = 0, silent = 0;
          for (const bar of bars) for (const layer of Object.keys(bar.parts)) { if (!bar.parts[layer]) continue; /* a rest */ if (!bar.pats[layer]) { silent++; continue; } notes += bar.pats[layer].queryArc(bar.b, bar.b + 1).length; }
          out[id] = { bars: bars.length, notes: notes > 16, silent, bpm: document.querySelector('#bpm').textContent === String(fm.STYLES[id].bpm) }; }
        return out; });
      expect(Object.keys(stations)).toHaveLength(7);
      for (const [id, s] of Object.entries(stations)) expect(s, id).toEqual({ bars: 16, notes: true, silent: 0, bpm: true });
    },
  }, {
    name: 'POWER plays the Sleep station, and POWER again is silent within two seconds',
    live: true, init: EAR, timeout: 60000,
    async run({ page, expect, sleep }) {
      await page.locator('#presets .key[data-id=sleep]').click();
      await power(page);
      await expect.poll(() => page.evaluate(() => window.__level(500)), { timeout: 15000 }).toBeGreaterThan(0.01);
      await page.locator('#power').click(); await sleep(1500);
      expect(await page.evaluate(() => window.__level(500))).toBeLessThan(0.002);
    },
  }],
};
