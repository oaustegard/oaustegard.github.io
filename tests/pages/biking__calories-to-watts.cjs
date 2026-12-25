const result = (page) => page.evaluate(() => [document.getElementById('out').innerText, document.getElementById('detail').innerText]);
module.exports = {
  page: '/biking/calories-to-watts.html',
  checks: [{
    name: '1000 kcal over 2 hours gives 146 W on Zwift, 141 W on a Wahoo, 125 W from Strava, and W/kg',
    async run({ page, expect }) {
      await page.fill('#kcal', '1000');
      for (const time of ['2:00:00', '2:00', '120']) {
        await page.fill('#time', time);
        /* 1000 / 120 = 8.33 kcal/min, times 17.5 = 145.8 W; 145.8 W for 7200 s = 1050 kJ */
        expect(await result(page)).toEqual(['146 W average', '8.33 kcal/min × 17.5 · about 1,050 kJ of work']);
      }
      await page.selectOption('#src', '16.9');
      expect((await result(page))[0]).toBe('141 W average');
      await page.selectOption('#src', '14.95');
      await page.fill('#kg', '78');
      expect(await result(page)).toEqual(['125 W average', '8.33 kcal/min × 14.95 · about 897 kJ of work · 1.60 W/kg']);
    },
  }, {
    name: 'a ride under an hour, which Strava shows as 45:30, counts as minutes and seconds',
    async run({ page, expect }) {
      await page.fill('#kcal', '700');
      await page.fill('#time', '45:30');
      expect((await result(page))[0]).toBe('269 W average');       /* 700 / 45.5 × 17.5 */
      await page.fill('#time', '1:05');                            /* still an hour and five minutes */
      expect((await result(page))[0]).toBe('188 W average');
    },
  }, {
    name: 'the time field does not ask an iPhone for a keypad without a colon',
    phone: true,
    async run({ page, expect }) {
      expect(await page.locator('#time').evaluate((e) => e.inputMode)).not.toMatch(/numeric|decimal|tel/);
    },
  }, {
    name: 'missing input is explained',
    async run({ page, expect }) {
      await page.fill('#time', '');
      expect(await result(page)).toEqual(['–', 'Enter calories and a moving time.']);
    },
  }],
};
