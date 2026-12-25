module.exports = {
  page: '/fun-and-games/emoji-collage2.html',
  checks: [{
    name: 'the old address leads to the Emoji Collage Maker',
    async run({ page, expect }) {
      await page.waitForURL('**/fun-and-games/emoji-collage.html');
      await expect(page.locator('h1')).toHaveText('Emoji Collage Maker');
    },
  }],
};
