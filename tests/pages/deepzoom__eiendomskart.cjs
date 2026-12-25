const noTiles = (ctx) => ctx.route(/cache\.kartverket\.no|wms\.geonorge\.no|tile\.openstreetmap|arcgisonline|maps\.eox\.at/, (r) => r.abort());
const results = async (page, text) => {
  await page.waitForFunction(() => window.__map);
  await page.fill('#q', text);
  await page.waitForSelector('#results li', { timeout: 10000 });
  return page.locator('#results li').allTextContents();
};

module.exports = {
  page: '/deepzoom/eiendomskart.html',
  checks: [{
    name: 'a click in Storgata in Oslo opens property 208/646 with its address',
    live: true,
    url: '/deepzoom/eiendomskart.html#18.00/59.91394/10.75215/topo/p',
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__map && window.__map.displayZ() > 17.9);
      const box = await page.locator('#map').boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator('#info h2')).toHaveText('208/646', { timeout: 12000 });
      await expect(page.locator('#info')).toContainText('Storgata 28B, 0184 OSLO', { timeout: 12000 });
      expect(await page.locator('#hl path').count()).toBeGreaterThan(0);
    },
  }, {
    name: 'a shared link opens the same place, base map and overlays',
    phone: true,
    url: '/deepzoom/eiendomskart.html#17.00/59.91390/10.75220/grey/lpb',
    before: ({ ctx }) => noTiles(ctx),
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__map && window.__map.displayZ() > 16.9);
      await sleep(600);
      expect(await page.evaluate(() => location.hash)).toBe('#17.00/59.91390/10.75220/grey/lpb');
      expect(await page.evaluate(() => [...document.querySelectorAll('#layers input:checked')].map((i) => i.value).sort().join(''))).toBe('bgreylp');
    },
  }, {
    name: 'a bare 208/646 typed on the opening view asks for a municipality',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await mock('**/kommuneinfo/v1/punkt*', { status: 404, body: 'Ingen treff' }); },
    async run({ page, expect }) {
      const r = await results(page, '208/646');
      expect(r.join()).not.toContain('undefined');
      expect(r.join()).toContain('Oslo 208/646');
    },
  }, {
    name: 'when the search services are down it says so instead of "No matches"',
    before: async ({ ctx, mock }) => { await noTiles(ctx); await mock(/ws\.geonorge\.no|api\.kartverket\.no/, { status: 503, body: 'down' }); },
    async run({ page, expect }) {
      expect((await results(page, 'Tromsø')).join()).toContain('did not answer');
      await page.fill('#q', '');
      expect((await results(page, '0301 208/646')).join()).toContain('did not answer');
    },
  }, {
    name: 'Våler 1/1 offers both municipalities called Våler',
    before: async ({ ctx, mock }) => {
      await noTiles(ctx);
      await mock('**/kommuneinfo/v1/sok*', { json: { kommuner: [{ kommunenummer: '3419', kommunenavnNorsk: 'Våler' }, { kommunenummer: '3114', kommunenavnNorsk: 'Våler' }] } });
      await mock('**/eiendom/v1/geokoding*', { json: { type: 'FeatureCollection', features: [{}] } });
    },
    async run({ page, expect }) {
      const r = await results(page, 'Våler 1/1');
      expect(r.length).toBe(2);
      expect(r[0]).toContain('3419');
      expect(r[1]).toContain('3114');
    },
  }],
};
