const PHONE = `(() => {
  const P = window.__phone = { hidden: false, locks: 0 };
  Object.defineProperty(Document.prototype, 'hidden', { get: () => P.hidden, configurable: true });
  Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { P.locks++; return new EventTarget(); } }, configurable: true });
  P.hide = h => { P.hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
})()`;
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
  page: '/games/tilt-rally/',
  checks: [{
    name: 'Start engine leads to a race where the arrow keys drive, a lost window lets go of the keys, and coming back keeps the screen on',
    init: PHONE, viewport: { width: 640, height: 360 }, timeout: 120000,
    live: true,   // without a GPU the race can take minutes to reach the start
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__game && __game()?.frames > 0, null, { timeout: 40000 });
      await page.locator('#start').click(); await expect(page.locator('#intro')).toBeHidden();
      await page.waitForFunction(() => __game().state === 'race', null, { timeout: 40000 });
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction(() => __game().cars.find(c => c.local)?.speed > 2, null, { timeout: 30000 });
      await page.evaluate(() => dispatchEvent(new Event('blur')));
      await expect.poll(() => page.evaluate(() => __game().input.thr), { timeout: 10000 }).toBeLessThanOrEqual(0);
      const locks = await page.evaluate(() => { const n = __phone.locks; __phone.hide(true); __phone.hide(false); return n; });
      expect(await page.evaluate(() => __phone.locks)).toBe(locks + 1);
    },
  }, {
    name: 'without WebGPU the page says so and offers neither a race nor a lobby that could not start one',
    init: "Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true });",
    async run({ page, expect }) {
      await expect(page.getByText('does not offer')).toBeVisible();
      await expect(page.locator('#start')).toBeDisabled(); await expect(page.locator('#friends')).toBeDisabled();
    },
  }, {
    name: 'offline, the page is the one from the last visit, not the one from the day the game was installed',
    offline: true,
    async run({ expect, SITE }) { expect(await offlineCopy(SITE, '/games/tilt-rally/')).toBe('page from today'); },
  }],
};
