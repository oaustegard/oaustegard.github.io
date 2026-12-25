// Fake GPS, plus Safari's rule that a wake lock is granted only while a tap is being handled.
const init = () => {
  const watches = [];
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition(ok, err) { watches.push({ ok, err }); return watches.length; }, clearWatch() {} } });
  window.__fix = c => watches.forEach(w => w.ok({ coords: { latitude: 60, longitude: 5, accuracy: 5, altitude: null, heading: null, speed: null, ...c }, timestamp: Date.now() }));
  let tap = false; window.__locks = 0;
  addEventListener('click', () => { tap = true; }, true);
  window.__tapIsOver = () => { tap = false; };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { async request() { if (!tap) throw new DOMException('needs a tap', 'NotAllowedError'); window.__locks++; const l = new EventTarget(); l.release = async () => {}; return l; } } });
  // A drive due north: 60 legs of 111 m at 30 m/s, climbing 1.85 m on each
  window.__drive = () => {
    const real = Date.now; let now = real(); Date.now = () => now;
    for (let i = 0; i <= 60; i++) { __fix({ latitude: 60 + i * 111 / 111194.93, speed: 30, heading: 0, altitude: 100 + i * 1.85 }); now += 3700; }
    Date.now = real;
  };
};
const start = async page => { await page.evaluate(() => document.getElementById('start-button').click()); };
const text = (page, id) => page.evaluate(i => document.getElementById(i).textContent.trim(), id);
module.exports = {
  page: '/fun-and-games/car-dashboard.html',
  checks: [{
    name: 'a 6.66 km drive at 30 m/s reads 4.1 mi, 67 MPH, +1.7% and N', phone: true, init,
    async run({ page, expect }) {
      await start(page); await page.evaluate(() => __drive());
      expect(await text(page, 'speed-display')).toBe('67');
      expect(await text(page, 'trip-display')).toBe('4.1');
      expect(await text(page, 'avg-speed-display')).toBe('67');
      expect(await text(page, 'max-speed-display')).toBe('67');
      expect(await text(page, 'grade-display')).toBe('+1.7%');
      expect(await text(page, 'heading-text')).toBe('N 0°');
      expect(await text(page, 'hist-val-6')).toBe('100%');
    },
  }, {
    name: 'KM/H changes the labels along with the numbers', phone: true, init,
    async run({ page, expect }) {
      await start(page); await page.evaluate(() => __drive());
      await page.evaluate(() => document.querySelector('[data-unit=kph]').click());
      const labels = await page.evaluate(() => [...document.querySelectorAll('.info-label')].map(e => e.textContent).join('|'));
      expect(await text(page, 'trip-display')).toBe('6.7'); expect(await text(page, 'avg-speed-display')).toBe('108');
      expect(labels).toContain('Trip (km)'); expect(labels).toContain('Avg KPH'); expect(labels).toContain('Max KPH');
      expect(await page.evaluate(() => document.querySelectorAll('.histogram-label')[6].textContent)).toBe('97-113');
    },
  }, {
    name: 'the elapsed time keeps counting while no new GPS fix arrives', phone: true, init,
    async run({ page, expect }) {
      await start(page); await page.evaluate(() => __fix({ speed: 0 }));
      await expect(page.locator('#elapsed-display')).toHaveText('0:02', { timeout: 6000 });
    },
  }, {
    name: 'the compass arrow takes the short way past north', phone: true, init,
    async run({ page, expect, sleep }) {
      await start(page); await page.evaluate(() => __fix({ speed: 10, heading: 358 })); await sleep(600);
      const seen = await page.evaluate(async () => {
        __fix({ speed: 10, heading: 2 }); const a = [], el = document.getElementById('compass-arrow'), t0 = performance.now();
        while (performance.now() - t0 < 500) { await new Promise(requestAnimationFrame); const m = new DOMMatrix(getComputedStyle(el).transform); a.push(Math.atan2(m.b, m.a) * 180 / Math.PI); }
        return a;
      });
      expect(Math.max(...seen.map(Math.abs))).toBeLessThan(10);     // never swings away from north
      expect(seen.at(-1)).toBeCloseTo(2, 0);
    },
  }, {
    name: 'the screen stays awake in Safari even if the first GPS fix comes long after the tap', phone: true, init,
    async run({ page, expect }) {
      await start(page); await page.evaluate(() => { __tapIsOver(); __fix({ speed: 10 }); });
      await expect(page.locator('#dashboard')).toBeVisible();
      expect(await page.evaluate(() => __locks)).toBe(1);
    },
  }, {
    name: 'Start and the settings Close button can be reached with the phone on its side', phone: true, init,
    async run({ page, expect }) {
      await page.setViewportSize({ width: 734, height: 343 });
      const inView = async sel => { await page.locator(sel).scrollIntoViewIfNeeded(); const r = await page.locator(sel).boundingBox(); expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + r.height).toBeLessThanOrEqual(343); };
      await inView('#start-button'); await page.click('#start-button'); await page.evaluate(() => __fix({ speed: 10 }));
      await page.evaluate(() => document.getElementById('settings-panel').classList.add('visible'));
      await inView('[data-unit=kph]'); await inView('#close-settings');
      await page.click('#close-settings'); await expect(page.locator('#settings-panel')).toBeHidden();
    },
  }],
};
