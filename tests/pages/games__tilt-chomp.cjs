// A phone the check can turn, tilt and put in a pocket (hide). The beta/gamma pairs are a phone tipped back 40 degrees,
// first level, then with the screen's right side 15 degrees down. angle 90: turned counter-clockwise; 270: clockwise.
const PHONE = `(() => {
  const P = window.__phone = { angle: 0, hidden: false, locks: 0 };
  try { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); } catch (e) {}
  Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => P.angle, configurable: true });
  Object.defineProperty(Document.prototype, 'hidden', { get: () => P.hidden, configurable: true });
  Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { P.locks++; return new EventTarget(); } }, configurable: true });
  DeviceOrientationEvent.requestPermission = async () => 'granted';
  P.tilt = ([beta, gamma]) => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
  P.hide = h => { P.hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
})()`;
const LEVEL = { 0: [40, 0], 90: [0, -40], 270: [0, 40] }, RIGHT = { 0: [40, 15], 90: [11.4, -41], 270: [-11.4, 41] };
const score = page => page.locator('#score').textContent().then(Number);
// Runs the page's own service worker in Node: one visit online, then one offline. Opening the cache takes a moment, as in a browser.
async function offlineCopy(SITE, dir) {
  const fs = require('fs'), vm = require('vm'), on = {}, kept = new Map([['index.html', 'page from the install']]); let online = true;
  const wait = ms => new Promise(r => setTimeout(r, ms)), origin = 'https://austegard.com', quiet = () => {};
  const cache = { put: async (k, r) => { kept.set(k, await r.text()); }, match: async k => kept.has(k) ? new Response(kept.get(k)) : undefined };
  vm.runInNewContext(fs.readFileSync(SITE + dir + 'sw.js', 'utf8'), { URL, Response, Request, location: new URL(origin + dir + 'sw.js'), self: { addEventListener: (n, f) => { on[n] = f; } },
    caches: { open: async () => { await wait(5); return cache; } }, fetch: async () => { if (!online) throw new TypeError('offline'); return new Response('page from today'); } });
  const visit = async () => { let reply; on.fetch({ request: { url: origin + dir, method: 'GET', mode: 'navigate' }, respondWith: p => { reply = p; }, waitUntil: p => p.catch(quiet) }); const body = await (await reply).text(); await wait(40); return body; };
  process.on('unhandledRejection', quiet);
  try { await visit(); online = false; return await visit(); } finally { process.off('unhandledRejection', quiet); }
}
module.exports = {
  page: '/games/tilt-chomp/',
  checks: [{
    name: 'eating pellets scores, the new High survives a reload, and hiding the page pauses the game',
    phone: true, init: PHONE, timeout: 60000,
    async run({ page, expect, sleep }) {
      await page.locator('#start').click();
      await expect.poll(() => score(page), { timeout: 20000 }).toBeGreaterThanOrEqual(40);
      const locks = await page.evaluate(() => { __phone.hide(true); return __phone.locks; });
      await expect(page.locator('#msg')).toHaveText('PAUSED'); const s = await score(page); await sleep(700);
      expect(await score(page)).toBe(s);
      await page.evaluate(() => __phone.hide(false));
      expect(await page.evaluate(() => __phone.locks)).toBe(locks + 1);         // the screen is kept on again
      await page.locator('#btn-pause').click(); await expect(page.locator('#msg')).toBeHidden();
      const hi = await page.locator('#hi').textContent(); await page.reload();
      expect(Number(await page.locator('#hi').textContent())).toBeGreaterThanOrEqual(Number(hi));
    },
  }, {
    name: 'the dial follows a roll to the right, held upright and in both landscape directions',
    phone: true, init: PHONE,
    async run({ page, expect }) {
      await page.locator('#start').click(); await page.waitForTimeout(100);
      for (const a of [0, 90, 270]) {
        await page.evaluate(([a, level, right]) => { __phone.angle = a; dispatchEvent(new Event('orientationchange')); __phone.tilt(level); __phone.tilt(right); }, [a, LEVEL[a], RIGHT[a]]);
        await expect.poll(() => page.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('marble')).transform).e), { timeout: 4000 }).toBeGreaterThan(5);
      }
    },
  }, {
    name: 'offline, the page is the one from the last visit, not the one from the day the game was installed',
    offline: true,
    async run({ expect, SITE }) { expect(await offlineCopy(SITE, '/games/tilt-chomp/')).toBe('page from today'); },
  }],
};
