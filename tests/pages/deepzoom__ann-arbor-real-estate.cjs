const noTiles = (ctx) => ctx.route(/\/tile\/|\/export(Image)?\?|tile\.openstreetmap|cartocdn|cyclosm/, (r) => r.abort());
const noRecords = (mock) => mock(/\/query\?/, { json: { features: [] } });

module.exports = {
  page: '/deepzoom/ann-arbor-real-estate.html',
  checks: [{
    name: 'searching for 315 E Liberty St opens that city parcel',
    live: true,
    before: ({ ctx }) => noTiles(ctx),
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__map);
      await page.fill('#q', '315 E Liberty St');
      await page.waitForSelector('#results li[data-i="0"]', { timeout: 10000 });
      await page.press('#q', 'Enter');
      await expect(page.locator('#info h2')).toContainText('Liberty', { timeout: 25000 });
      await expect(page.locator('#info')).toContainText('Parcel no.');
      expect(await page.locator('#hl .shapes path').count()).toBe(1);
      expect(await page.evaluate(() => location.search)).toContain('Liberty');
    },
  }, {
    name: 'a shared link with a selected property keeps its own zoom, centre and layers',
    url: '/deepzoom/ann-arbor-real-estate.html?ll=42.281000,-83.748000#16.00/42.28300/-83.75000/air/zpw',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); },
    async run({ page, expect, sleep }) {
      await page.waitForSelector('#info.open h2', { timeout: 10000 });
      await sleep(1200);
      expect(await page.evaluate(() => location.search + location.hash)).toBe('?ll=42.281000,-83.748000#16.00/42.28300/-83.75000/air/zpw');
    },
  }, {
    name: 'a link that names a property outside its view goes to the property',
    url: '/deepzoom/ann-arbor-real-estate.html?ll=42.281000,-83.748000#17.00/42.24000/-83.70000/osm/zp',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); },
    async run({ page, expect, sleep }) {
      await page.waitForSelector('#info.open h2', { timeout: 10000 });
      await sleep(1200);
      expect(await page.evaluate(() => location.hash)).toContain('#18.00/42.28100/-83.74800');
    },
  }, {
    name: 'opening another link in the same tab ticks the boxes of its environment layers',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); },
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map);
      await sleep(500);
      await page.evaluate(() => { location.hash = '#14.00/42.28000/-83.74000/osm/zow'; });
      await expect(page.locator('#env input[value="w"]')).toBeChecked({ timeout: 4000 });
      await expect(page.locator('#env input[value="o"]')).toBeChecked();
      await expect(page.locator('#records input[value="p"]')).not.toBeChecked();
    },
  }, {
    name: 'RentCast listings load on the map and their details show as plain text',
    url: '/deepzoom/ann-arbor-real-estate.html#15.00/42.28080/-83.74830/osm/c',
    before: async ({ ctx, mock }) => {
      await noTiles(ctx); await noRecords(mock);
      await mock('https://api.rentcast.io/**', { headers: { 'access-control-allow-headers': '*' }, json: [{ latitude: 42.2808, longitude: -83.7483, price: 450000, formattedAddress: '1 Test St, Ann Arbor, MI',
        bedrooms: 3, bathrooms: 2, squareFootage: 1500, yearBuilt: '<img src=x onerror="window.__xss=1">', listedDate: '2026-12-01T00:00:00Z', daysOnMarket: 24 }] });
    },
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map);
      await page.check('#lsOn');
      await page.fill('#lsKey', 'test');
      await page.click('#lsLoad');
      await expect(page.locator('#lsMsg')).toContainText('1 of 1', { timeout: 6000 });
      await page.locator('#hl g.ls').dispatchEvent('click');
      await expect(page.locator('#info h2')).toHaveText('$450,000');
      await expect(page.locator('#info')).toContainText('3 / 2');
      await sleep(400);
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    },
  }],
};
