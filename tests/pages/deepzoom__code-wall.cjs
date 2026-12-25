const open = (page) => page.waitForFunction(() => window.__setMode && window.viewer.world.getItemCount(), null, { timeout: 25000 });

module.exports = {
  page: '/deepzoom/code-wall.html',
  checks: [{
    name: 'clicking a line at reading size opens it on GitHub at the commit the wall was made from',
    async run({ page, expect, sleep }) {
      await open(page);
      await page.evaluate(() => {
        window.__got = []; window.__openLink = (h) => window.__got.push(h);
        const it = window.viewer.world.getItemAt(0), vp = window.viewer.viewport;
        vp.fitBounds(it.imageToViewportRectangle(400, 960, 800, 450), true);   // top of the first column
      });
      await sleep(1000);
      const box = await page.locator('#v').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForFunction(() => window.__got.length, null, { timeout: 5000 });
      expect(await page.evaluate(() => window.__got[0])).toMatch(/^https:\/\/github\.com\/oaustegard\/claude-skills\/blob\/[0-9a-f]{7,40}\/.+#L\d+$/);
    },
  }],
};
