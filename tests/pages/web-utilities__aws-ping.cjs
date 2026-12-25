const fs = require('fs');
module.exports = {
  page: '/web-utilities/aws-ping.html',
  checks: [{
    name: 'picking Stockholm shows its latencies, closest region first',
    phone: true,
    async run({ page, expect, SITE }) {
      const { data } = JSON.parse(fs.readFileSync(SITE + '/web-utilities/aws-ping-p50-1y.json', 'utf8'));
      const items = page.locator('.region-item');
      await expect(items).toHaveCount(Object.keys(data).length, { timeout: 20000 });
      await expect(page.locator('.datacenter')).toHaveCount(Object.keys(data).length);
      await items.filter({ hasText: 'eu-north-1' }).tap();
      const ms = Object.values(data['eu-north-1']).filter(v => v > 0);
      await expect(page.locator('#selected-region')).toHaveText('eu-north-1');
      await expect(page.locator('#avg-latency')).toHaveText((ms.reduce((a, b) => a + b) / ms.length).toFixed(1) + 'ms');
      await expect(page.locator('#max-latency')).toHaveText(Math.max(...ms).toFixed(1) + 'ms');
      const shown = await page.locator('.region-item .latency-info').allTextContents();
      expect(shown.map(parseFloat)).toEqual(shown.map(parseFloat).sort((a, b) => a - b));
    },
  }],
};
