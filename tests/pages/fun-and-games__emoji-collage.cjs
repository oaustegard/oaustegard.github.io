const file = (name, mimeType, b64) => ({ name, mimeType, buffer: Buffer.from(b64, 'base64') });
// a red disc on a transparent background, 60 x 60
const STICKER = file('sticker.png', 'image/png', 'iVBORw0KGgoAAAANSUhEUgAAADwAAAA8CAYAAAA6/NlyAAAArElEQVR42u2ZwQ2EQAwDsy6DCui/Giq4NqCCu885uwZmvkh2RskDQRUAAAAAAABAjZlln30/vz3bjmM8QviX5Ar5kSQ6Q1ypss6cVmH3kO48JQ/Xkat0WXe+7iDr7FG9DN1lu64+Noxw0Dk7etkwwggjjPBjhWd9lnH2smGEw8763z42nLxlR4+ShpmRr8ShOnOVPFxHnpI30nEx/FtaJb/qNRUAAAAAAACqqi5ZF0w6bJ4BDAAAAABJRU5ErkJggg==');
// stored 40 x 30 with EXIF orientation 6: shown upright it is 30 x 40, red above blue
const PORTRAIT = file('portrait.jpg', 'image/jpeg', '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAeACgDASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAQFBv/EABgQAQADAQAAAAAAAAAAAAAAAAAFQ4HB/8QAFgEBAQEAAAAAAAAAAAAAAAAABgcI/8QAGxEAAQUBAQAAAAAAAAAAAAAAAAMGNYKyAQL/2gAMAwEAAhEDEQA/AOIAGi2kchXvEayQr3iNZWpEo210irtl1q58gAhDhsAM8mjSOQr3iNZIV7xGsrUiUba6RV2y61c+QAQhw//Z');
const ready = (page) => page.getByText('Emoji palette ready!').waitFor({ timeout: 12000 });
const pixel = (page, x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('#processingCanvas'); return [...c.getContext('2d').getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data]; }, [x, y]);
const sizes = (page) => page.locator('input[type=number]').evaluateAll((els) => els.map((e) => +e.value));

module.exports = {
  page: '/fun-and-games/emoji-collage.html',
  checks: [{
    name: 'a phone photo stored sideways gives an upright collage, and the PNG is one emoji per cell',
    async run({ page, expect }) {
      await ready(page);
      await page.setInputFiles('input[type=file]', PORTRAIT);
      await expect.poll(() => sizes(page)).toEqual([32, 43]);
      const top = await pixel(page, 0.5, 0.1), bottom = await pixel(page, 0.5, 0.9);
      expect(top[0]).toBeGreaterThan(150); expect(bottom[2]).toBeGreaterThan(150);
      await page.getByText('Generate Collage').click();
      await expect(page.locator('.emoji-row')).toHaveCount(43);
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('Download as PNG').click()]);
      const png = require('fs').readFileSync(await download.path());
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([32 * 30, 43 * 30]);
    },
  }, {
    name: 'the transparent parts of a PNG count as white, not black',
    async run({ page, expect }) {
      await ready(page);
      await page.setInputFiles('input[type=file]', STICKER);
      await expect.poll(() => sizes(page)).toEqual([32, 32]);
      expect(await pixel(page, 0.02, 0.02)).toEqual([255, 255, 255, 255]);
      await expect(page.locator('input[type=color]')).toHaveValue('#ffffff');
    },
  }, {
    name: 'a file that is not a picture gives a message, and an emptied size box does not break the page',
    async run({ page, expect, log }) {
      await ready(page);
      await page.setInputFiles('input[type=file]', { name: 'IMG_0001.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') });
      await expect(page.getByRole('alert')).toContainText('IMG_0001.heic');
      await page.setInputFiles('input[type=file]', STICKER);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const width = page.locator('input[type=number]').first();
      await width.fill(''); await width.press('Tab');
      await width.fill('24'); await width.press('Tab');
      await expect.poll(() => sizes(page)).toEqual([24, 24]);
      expect(log.filter((l) => l.startsWith('pageerror'))).toEqual([]);
    },
  }],
};
