/* 9:30 in the evening of July 4 in New York, when the UTC date is already July 5 */
const hours = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 6, 4, 21 + i)).toISOString().slice(0, 19) + '-04:00');
const period = (startTime, i) => ({ number: i + 1, name: '', startTime, endTime: startTime, temperature: 60 + i % 24, temperatureUnit: 'F', windSpeed: '5 mph', windDirection: 'SW',
  shortForecast: 'Clear', detailedForecast: 'Clear, with a low around 60.', probabilityOfPrecipitation: { value: 10 }, relativeHumidity: { value: 50 } });
async function before({ page, ctx, mock }) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'America/New_York' });
  await page.clock.setFixedTime('2026-07-05T01:30:00Z');
  await mock('https://tile.openstreetmap.org/**', { status: 204 });
  await mock('https://api.weather.gov/points/**', { json: { properties: { relativeLocation: { properties: { city: 'Smith Center', state: 'KS' } },
    forecast: 'https://api.weather.gov/gridpoints/X/1,1/forecast', forecastHourly: 'https://api.weather.gov/gridpoints/X/1,1/forecast/hourly' } } });
  await mock('https://api.weather.gov/gridpoints/X/1,1/forecast/hourly', { json: { properties: { periods: hours.map(period) } } });
  await mock('https://api.weather.gov/gridpoints/X/1,1/forecast', { json: { properties: { periods: hours.filter((_, i) => i % 12 === 0).map(period) } } });
}
const clickMap = async (page, expect) => {
  await expect(page.locator('#map canvas').first()).toBeAttached();
  await page.locator('#map').click();
};
const shown = async (page) => JSON.parse(await page.locator('#weather-data').textContent()).periods.map((p) => p.time);

module.exports = {
  page: '/biking/activity-weather.html',
  checks: [{
    name: 'today and tomorrow are calendar days, also in the evening, and the question to Claude carries them',
    before,
    async run({ page, ctx, expect }) {
      await clickMap(page, expect);
      await expect(page.locator('#weather-status')).toHaveText('Weather data ready!');
      expect(await shown(page)).toEqual(hours.filter((t) => t.startsWith('2026-07-04')));
      await page.selectOption('#timeframe', 'tomorrow');
      await expect.poll(() => shown(page)).toEqual(hours.filter((t) => t.startsWith('2026-07-05')));
      await page.selectOption('#timeframe', { label: 'Monday' });
      await expect.poll(() => shown(page)).toEqual(hours.filter((t) => t.startsWith('2026-07-06')));
      await page.fill('#activity', 'gå på tur & grill');
      await ctx.route('https://claude.ai/**', (r) => r.fulfill({ body: 'ok' }));
      const [tab] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('button', { name: /Claude/ }).click()]);
      await tab.waitForURL(/claude\.ai/);
      const q = new URL(tab.url()).searchParams.get('q');
      expect(q).toContain('best time monday to gå på tur & grill in Smith Center, KS?');
      expect(JSON.parse(q.split('Weather: ')[1]).periods).toHaveLength(24);
    },
  }, {
    name: 'a place outside the United States is explained',
    async before(t) { await before(t); await t.mock('https://api.weather.gov/points/**', { status: 404, json: { title: 'Data Unavailable For Requested Point' } }); },
    async run({ page, expect }) {
      await clickMap(page, expect);
      await expect(page.locator('#weather-status')).toContainText('only has forecasts for the United States');
    },
  }, {
    name: 'nothing is wider than a phone screen',
    phone: true,
    before,
    async run({ page, expect }) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    },
  }],
};
