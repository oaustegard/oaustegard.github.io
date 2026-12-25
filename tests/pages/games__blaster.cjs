// Math.random fixed at r puts every saucer at x = 0.9 r + 0.05 of the field's width.
const fixed = r => `Math.random = () => ${r};`;
module.exports = {
  page: '/games/blaster.html',
  checks: [{
    name: 'Space shoots down a saucer above the ship',
    init: fixed(0.5),
    async run({ page, expect, log }) {
      await page.click('#start');
      await page.keyboard.down('Space');
      await page.waitForFunction(() => +document.getElementById('score').textContent >= 12, null, { timeout: 12000 });
      await page.keyboard.up('Space');
      await expect(page.locator('#lives')).toHaveText('3');
      expect(log.filter(l => l.startsWith('pageerror'))).toEqual([]);
    },
  }, {
    name: 'on a phone, holding a finger on the field moves the ship there and fires',
    phone: true, init: fixed(0.9),
    async run({ page, ctx }) {
      await page.tap('#start');
      const box = await page.locator('#game').boundingBox();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * 0.86, y: box.y + box.height * 0.6 }] });
      await page.waitForFunction(() => +document.getElementById('score').textContent >= 12, null, { timeout: 12000 });
    },
  }],
};
