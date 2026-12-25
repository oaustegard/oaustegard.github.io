// Two people aboard, one of them with HTML in her name; orbits and place are mocked or the page's own snapshot
const PEOPLE = { results: [
  { id: 1, name: 'Ada <img src=x onerror="window.__xss=1">', agency: { abbrev: 'ESA' }, nationality: 'Norwegian', last_flight: '2026-12-01T00:00:00Z', time_in_space: 'P30DT2H', flights_count: 1, spacewalks_count: 0, eva_time: 'P0D', bio: 'x'.repeat(60), profile_image_thumbnail: 'javascript:window.__xss=1', type: { id: 1 } },
  { id: 2, name: 'Wang Li', agency: { abbrev: 'CNSA' }, nationality: 'Chinese', last_flight: '2026-11-01T00:00:00Z', time_in_space: 'P60D', flights_count: 2, spacewalks_count: 1, eva_time: 'PT6H', bio: '', type: { id: 1 } },
] };
const open = async (page) => { await page.locator('#swear').click(); await page.waitForFunction(() => document.querySelector('#sheet').dataset.state === 'open', null, { timeout: 30000, polling: 200 }); };
const mocks = async ({ mock }) => {
  await mock('https://ll.thespacedevs.com/**', { json: PEOPLE });
  await mock('https://celestrak.org/**', { status: 500, body: '' });   // falls back to the elements in the page
  await mock('https://ipwho.is/**', { json: { success: true, latitude: 60.4, longitude: 5.3, city: 'Bergen', country_code: 'NO' } });
};

module.exports = {
  page: '/fun-and-games/marauders-map.html',
  checks: [{
    name: 'the oath opens the map: people sorted by station, both stations placed, and the page says the elements are a snapshot',
    before: mocks, viewport: { width: 640, height: 480 },   // small: there is no GPU to draw it
    async run({ page, expect }) {
      await open(page);
      await expect(page.locator('.who')).toHaveCount(2);
      await expect(page.locator('[data-where=iss]')).toContainText('km up'); await expect(page.locator('[data-where=css]')).toContainText('km up');
      const alt = await page.locator('[data-where=iss]').textContent();
      expect(+alt.match(/(\d+) km up/)[1]).toBeGreaterThan(300); expect(+alt.match(/(\d+) km up/)[1]).toBeLessThan(500);
      await expect(page.locator('#readout')).toContainText('From Bergen, NO');
      await expect(page.locator('#prov')).toContainText('embedded snapshot');
      await page.locator('.who').first().click();
      await expect(page.locator('#card')).toContainText('Career in space');
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
      expect(await page.locator('#card img').count()).toBe(0);
    },
  }, {
    name: 'Mischief managed folds the map, and it opens again, on a phone',
    phone: true, before: mocks,
    async run({ page, expect }) {
      await open(page);
      await page.locator('#mischief').click();
      await page.waitForFunction(() => document.querySelector('#sheet').dataset.state === 'folded', null, { timeout: 15000, polling: 200 });
      await open(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    },
  }],
};
