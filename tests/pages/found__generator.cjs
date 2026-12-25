const path = require('path');
module.exports = {
  page: '/found/generator.html',
  checks: [{
    name: 'the QR code reads back as a found-page link with the item, the message and the key',
    phone: true,
    async run({ page, expect, SITE }) {
      await page.getByRole('button', { name: 'Generate', exact: true }).click();
      const key = await page.locator('input[type=text]').first().inputValue();
      expect(key).toMatch(/^[A-Za-z0-9]{24}$/);
      expect((await page.locator('input[type=text]').first().boundingBox()).width).toBeGreaterThan(200);      /* room to read it on a phone */
      await page.getByPlaceholder('Blue Water Bottle').fill('Blå flaske 🧴 & "co" #1');
      await page.locator('textarea').fill('Ring meg på 555 + takk');
      await page.getByRole('button', { name: 'Generate QR Code' }).click();
      await page.addScriptTag({ path: path.join(SITE, 'scripts/vendor/jsqr.js') });
      const read = () => page.evaluate(() => {
        const from = document.querySelector('#print-area canvas'), to = document.createElement('canvas');
        to.width = from.width * 2; to.height = from.height * 2;
        const g = to.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(from, 0, 0, to.width, to.height);
        const found = jsQR(g.getImageData(0, 0, to.width, to.height).data, to.width, to.height);
        return found && found.data;
      });
      await expect.poll(read, { timeout: 8000 }).toContain('https://austegard.com/found/?k=');
      const got = new URL(await read());
      expect(Object.fromEntries(got.searchParams)).toEqual({ k: key, n: 'Blå flaske 🧴 & "co" #1', m: 'Ring meg på 555 + takk' });
      await page.reload();
      await expect(page.locator('input[type=text]').first()).toHaveValue(key);     /* the key is remembered */
    },
  }],
};
