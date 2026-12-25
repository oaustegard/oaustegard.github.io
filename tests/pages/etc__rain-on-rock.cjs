module.exports = {
  page: '/etc/rain-on-rock.html',
  checks: [{
    name: 'every one of the seven scenes fades in, with its picture, also on a phone held sideways',
    async run({ page, expect }) {
      await page.setViewportSize({ width: 734, height: 343 });
      await page.addStyleTag({ content: 'html { scroll-behavior: auto !important }' });
      const seen = await page.evaluate(async () => {
        for (let y = 0; y <= document.body.scrollHeight; y += innerHeight / 4) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); }
        return [...document.querySelectorAll('section')].map((s) => [s.querySelector('.scene').classList.contains('visible'), s.querySelector('img').naturalWidth > 0]);
      });
      expect(seen).toEqual(Array(7).fill([true, true]));
    },
  }, {
    name: 'the arrow keys and the dots go to a scene',
    async run({ page, expect }) {
      await page.keyboard.press('ArrowDown');
      await expect(page.locator('h2', { hasText: 'The Parched Hillside' })).toBeInViewport();
      await page.locator('.nav-dot').last().click();
      await expect(page.locator('h2', { hasText: 'The Real Point' })).toBeInViewport({ timeout: 8000 });
    },
  }],
};
