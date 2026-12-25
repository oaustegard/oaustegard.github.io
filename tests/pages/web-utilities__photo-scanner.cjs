const fs = require('fs');
// A "print" (left half red, right half green, white top edge) lying slightly turned on a dark table.
const photo = page => page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
  const x = c.getContext('2d'); x.fillStyle = '#202020'; x.fillRect(0, 0, 1200, 900);
  x.translate(600, 450); x.rotate(0.06);
  x.fillStyle = '#e02020'; x.fillRect(-360, -240, 360, 480); x.fillStyle = '#20c040'; x.fillRect(0, -240, 360, 480);
  x.fillStyle = '#ffffff'; x.fillRect(-360, -240, 720, 60);
  return c.toDataURL('image/jpeg', 0.95).split(',')[1];
});
const choose = (page, name, mimeType, buffer) => page.setInputFiles('#inp-lib', { name, mimeType, buffer });

module.exports = {
  page: '/web-utilities/photo-scanner.html',
  checks: [{
    name: 'a turned print on a table is found, straightened and saved the right way round with its date',
    timeout: 90000,
    init: () => { delete Navigator.prototype.canShare; },
    async run({ page, expect }) {
      await page.waitForFunction(() => cvReady, null, { timeout: 60000 });
      await choose(page, 'print.jpg', 'image/jpeg', Buffer.from(await photo(page), 'base64'));
      await expect(page.locator('#screen-crop')).toHaveClass(/active/);
      await page.waitForFunction(() => App.corners.length === 4 && App.corners[0].x > 50, null, { timeout: 15000 });
      const corners = await page.evaluate(() => App.corners);
      const want = [[-360, -240], [360, -240], [360, 240], [-360, 240]].map(([u, v]) => [600 + u * Math.cos(.06) - v * Math.sin(.06), 450 + u * Math.sin(.06) + v * Math.cos(.06)]);
      corners.forEach((c, i) => expect(Math.hypot(c.x - want[i][0], c.y - want[i][1])).toBeLessThan(12));
      await page.click('#btn-apply-crop');
      await expect(page.locator('#screen-adjust')).toHaveClass(/active/, { timeout: 20000 });
      await page.fill('#meta-date', '1987-06-05');
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#btn-save')]);
      expect(d.suggestedFilename()).toBe('scan_1987-06-05.jpg');
      const got = await page.evaluate(async b64 => {
        const url = 'data:image/jpeg;base64,' + b64, i = new Image(); i.src = url; await i.decode();
        const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0);
        const at = (u, v) => [...x.getImageData(c.width * u, c.height * v, 1, 1).data];
        return { ratio: i.width / i.height, left: at(.25, .6), right: at(.75, .6), top: at(.25, .05), date: piexif.load(url).Exif[piexif.ExifIFD.DateTimeOriginal] };
      }, fs.readFileSync(await d.path()).toString('base64'));
      expect(Math.abs(got.ratio - 1.5)).toBeLessThan(0.05);
      expect(got.left[0]).toBeGreaterThan(got.left[1] + 60);
      expect(got.right[1]).toBeGreaterThan(got.right[0] + 60);
      expect(Math.min(...got.top.slice(0, 3))).toBeGreaterThan(150);
      expect(got.date).toBe('1987:06:05 00:00:00');
    },
  }, {
    name: 'a file that is not a photo gives a message instead of loading for ever',
    async run({ page, expect }) {
      const said = []; page.on('dialog', d => { said.push(d.message()); d.accept(); });
      await choose(page, 'notes.jpg', 'image/jpeg', Buffer.from('this is not a picture'));
      await expect.poll(() => said.length, { timeout: 8000 }).toBe(1);
      expect(said[0]).toContain('cannot open that file');
      await expect(page.locator('#loading')).not.toHaveClass(/active/);
      await expect(page.locator('#screen-capture')).toHaveClass(/active/);
    },
  }],
};
