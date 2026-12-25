// Fake GPS, plus Safari's rule that a wake lock is granted only while a tap is being handled.
const init = () => {
  const watches = [];
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition(ok, err) { watches.push({ ok, err }); return watches.length; }, clearWatch() {} } });
  window.__fix = c => watches.forEach(w => w.ok({ coords: { latitude: 0, longitude: 0, accuracy: 5, altitude: null, heading: null, speed: null, ...c }, timestamp: Date.now() }));
  window.__fail = code => watches.forEach(w => w.err({ code, message: 'test' }));
  let tap = false; window.__locks = 0;
  addEventListener('click', () => { tap = true; }, true);
  window.__tapIsOver = () => { tap = false; };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { async request() { if (!tap) throw new DOMException('needs a tap', 'NotAllowedError'); window.__locks++; const l = new EventTarget(); l.release = async () => {}; return l; } } });
};
module.exports = {
  page: '/fun-and-games/speedo.html',
  checks: [{
    name: '26.8224 m/s shows 60 MPH and 10 minutes per 10 miles', phone: true, init,
    async run({ page, expect }) {
      await page.click('#start-button');
      await page.evaluate(() => __fix({ speed: 26.8224 }));
      await expect(page.locator('#speed-display')).toHaveText('60');
      await page.click('#unit-display');
      await expect(page.locator('#speed-display')).toHaveText('10');
      await expect(page.locator('#unit-display')).toHaveText('MIN/10MI');
      await page.click('#unit-display');
      await page.evaluate(() => __fix({ speed: null }));
      await expect(page.locator('#speed-display')).toHaveText('0');
    },
  }, {
    name: 'refusing location says so', phone: true, init,
    async run({ page, expect }) {
      await page.click('#start-button');
      await page.evaluate(() => __fail(1));
      await expect(page.locator('#error-message')).toContainText('permission denied');
      await expect(page.locator('#start-button')).toBeVisible();
    },
  }, {
    name: 'one tap mirrors, a double tap only rotates', phone: true, init,
    async run({ page, expect, sleep }) {
      await page.click('#start-button'); await page.evaluate(() => __fix({ speed: 10 }));
      const cls = () => page.evaluate(() => [...document.getElementById('speedometer').classList].join(' '));
      await page.click('#speed-display'); await sleep(450); expect(await cls()).toBe('hud-mode');
      await page.click('#speed-display'); await sleep(450); expect(await cls()).toBe('');
      await page.dblclick('#speed-display', { delay: 40 }); await sleep(450); expect(await cls()).toBe('rotated');
    },
  }, {
    name: 'the screen stays awake in Safari even if the first GPS fix comes long after the tap', phone: true, init,
    async run({ page, expect }) {
      await page.click('#start-button');
      await page.evaluate(() => { __tapIsOver(); __fix({ speed: 10 }); });
      await expect(page.locator('#speedometer')).toBeVisible();
      expect(await page.evaluate(() => __locks)).toBe(1);
    },
  }, {
    name: 'Start can be reached with the phone on its side', phone: true, init,
    async run({ page, expect }) {
      await page.setViewportSize({ width: 734, height: 343 });
      await page.locator('#start-button').scrollIntoViewIfNeeded();
      const r = await page.locator('#start-button').boundingBox();
      expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + r.height).toBeLessThanOrEqual(343);
    },
  }],
};
