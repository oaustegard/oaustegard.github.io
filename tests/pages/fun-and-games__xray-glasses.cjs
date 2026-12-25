module.exports = {
  page: '/fun-and-games/xray-glasses/',
  checks: [{
    name: 'a refused camera says so and lets the visitor try again',
    init: `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));`,
    async run({ page, expect }) {
      await page.click('#start');
      await expect(page.locator('#steps')).toContainText('WebGPU ready', { timeout: 12000 });
      await expect(page.locator('#steps')).toContainText('Camera permission was refused');
      await expect(page.locator('#start')).toBeEnabled();
    },
  }],
};
