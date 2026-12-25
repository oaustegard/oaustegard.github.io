/** The page's stated method: a cylinder as wide as the tire and as long as the rim, +27%, and 1% less for each mm that the rim is wider than recommended. */
const volume = (width, rimOver, bsd) => Math.PI * (width / 20) ** 2 * Math.PI * bsd / 10 * 1.27 * Math.max(0.85, 1 - rimOver / 100);
const slide = (page, label, value) => page.locator('div', { has: page.locator(`> label:has-text("${label}")`) }).last().locator('input').evaluate((e, v) => {
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
}, String(value));

module.exports = {
  page: '/biking/tire-volume.html',
  checks: [{
    name: 'volume and air for three setups, in PSI and in BAR',
    async run({ page, expect }) {
      const box = page.locator('div', { has: page.locator('> h3:has-text("Tire Volume")') }).last();
      const shows = async (ml, psi) => {
        await expect(box).toContainText(`${ml.toFixed(0)} ml`);
        await expect(box).toContainText(`${(ml * psi / 14.696).toFixed(0)} ml at ambient pressure`);
      };
      await shows(volume(28, 1, 622), 80);
      await slide(page, 'Tire Width', 40);                  /* recommended rim: 21 mm */
      await slide(page, 'Rim Width', 25);
      await page.selectOption('select', '584');
      await slide(page, 'Target Pressure', 45);
      await shows(volume(40, 4, 584), 45);
      await page.getByRole('button', { name: 'BAR' }).click();
      await slide(page, 'Target Pressure', 6);
      await shows(volume(40, 4, 584), 6 * 14.504);
    },
  }, {
    name: 'temperature adjustment works in absolute pressure, and ends at the target',
    phone: true,
    async run({ page, expect }) {
      await slide(page, 'Target Pressure', 30);
      await page.locator('input[type=checkbox]').check();
      await slide(page, 'Ambient Temperature', -10);
      await slide(page, 'Operating Temperature', 40);
      const box = page.locator('div', { has: page.locator('> h3:has-text("Temperature Adjustment")') }).last();
      /* 30 PSI on a gauge is 44.7 absolute: 44.696 × 263.15 / 313.15 - 14.696 = 22.9 */
      await expect(box).toContainText('Inflate to: 22.9 PSI');
      await expect(box).toContainText('Will reach: 30.0 PSI when riding');
    },
  }, {
    name: 'a saved setup is compared with the current one and can be loaded again',
    async run({ page, expect }) {
      await page.getByRole('button', { name: /Save Current Setup/ }).click();
      await slide(page, 'Tire Width', 50);
      await expect(page.locator('body')).toContainText(`${((volume(50, -8, 622) / volume(28, 1, 622) - 1) * 100).toFixed(1)}% larger volume`);
      await slide(page, 'Tire Width', 23);
      await expect(page.locator('body')).toContainText(`${((1 - volume(23, 2, 622) / volume(28, 1, 622)) * 100).toFixed(1)}% smaller volume`);
      await page.getByRole('button', { name: /Load/ }).click();
      await expect(page.locator('label', { hasText: 'Tire Width' })).toHaveText('Tire Width: 28mm');
    },
  }],
};
