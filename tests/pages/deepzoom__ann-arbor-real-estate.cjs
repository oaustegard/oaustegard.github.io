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
  }, {
    name: 'searching for the Big House finds Michigan Stadium and goes there',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); await mock('https://geocode.arcgis.com/**', { json: { candidates: [] } }); },
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map);
      await page.fill('#q', 'the big house');
      await expect(page.locator('#results li').first()).toContainText('Michigan Stadium', { timeout: 6000 });
      await page.press('#q', 'Enter');
      await page.waitForFunction(() => /^#17\.40\/42\.2658\d\/-83\.7487\d/.test(location.hash), null, { timeout: 15000 });
    },
  }, {
    // The blocks come from a public bucket and are left out here: this is the way in and out, over the ground and the landmark models that the site itself holds.
    name: 'the 3D button opens the city, a landmark button flies to it, and 2D goes back to that spot on the map',
    url: '/deepzoom/ann-arbor-real-estate.html?detail=low#17.00/42.28080/-83.74830/osm/c', viewport: { width: 900, height: 520 },
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); await ctx.route(/\/maps\/annarbor\//, (r) => r.abort()); },
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map);
      await page.click('#deep');
      await expect(page.locator('body')).toHaveClass(/three/, { timeout: 60000 });
      await page.waitForFunction(() => location.hash.includes('/3d,'), null, { timeout: 15000 });
      if (await page.locator('#layersToggle').isVisible()) await page.click('#layersToggle');
      await page.locator('#sights button', { hasText: 'Michigan Stadium' }).click();
      await page.waitForFunction(() => Math.abs(+location.hash.split('/')[1] - 42.2636) < .002, null, { timeout: 30000 });
      await page.click('#deep');
      await sleep(600);
      const [, lat, lon] = await page.evaluate(() => location.hash.slice(1).split('/').map(Number));
      expect(Math.hypot(lat - 42.2658, (lon + 83.7487) * .74)).toBeLessThan(.0015);
    },
  }, {
    name: 'searching for the reading room leads into the Law Library, its link leads back there, and the button leads out',
    url: '/deepzoom/ann-arbor-real-estate.html?detail=low#17.00/42.27420/-83.73930/osm/c', viewport: { width: 640, height: 420 }, timeout: 90000,
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); await mock('https://geocode.arcgis.com/**', { json: { candidates: [] } }); await ctx.route(/\/maps\/annarbor\//, (r) => r.abort()); },
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map);
      await page.fill('#q', 'reading room');
      await expect(page.locator('#results li').first()).toContainText('Law Library reading room', { timeout: 6000 });
      await page.press('#q', 'Enter');
      await expect(page.locator('#indoors')).toHaveText('Go outside', { timeout: 60000 });
      await sleep(1200);
      const link = page.url(); expect(link).toContain('/3d,');
      await page.goto('about:blank'); await page.goto(link);
      await expect(page.locator('#indoors')).toHaveText('Go outside', { timeout: 60000 });
      await page.locator('#indoors').click();
      await expect(page.locator('#indoors')).toHaveText('Go inside the Law Library');
    },
  }, {
    name: 'the game day landmark fills Michigan Stadium, and the button ends the game',
    url: '/deepzoom/ann-arbor-real-estate.html?detail=low#17.00/42.26587/-83.74872/osm/c', viewport: { width: 640, height: 420 }, timeout: 90000,
    before: async ({ ctx, mock }) => { await noTiles(ctx); await noRecords(mock); await mock('https://geocode.arcgis.com/**', { json: { candidates: [] } }); await ctx.route(/\/maps\/annarbor\//, (r) => r.abort()); },
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__map);
      await page.fill('#q', 'game day');
      await expect(page.locator('#results li').first()).toContainText('Game day at the Big House', { timeout: 6000 });
      await page.press('#q', 'Enter');
      await expect(page.locator('#indoors')).toHaveText('End the game', { timeout: 60000 });
      await page.locator('#indoors').click();
      await expect(page.locator('#indoors')).toHaveText('Game day');
    },
  }],
};
