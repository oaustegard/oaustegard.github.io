// offline: true in every check: relay.js is served by another repository, and the game must run without it.
// A phone the check can turn and tilt. angle 90: turned counter-clockwise (top edge to the left); 270: clockwise.
// The beta/gamma pairs are a phone tipped back 40 degrees, first level, then with the screen's right side 15 degrees down.
const PHONE = `(() => {
  const P = window.__phone = { angle: 0, ask: 'granted', wait: 0 };
  try { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); } catch (e) {}
  Object.defineProperty(ScreenOrientation.prototype, 'angle', { get: () => P.angle, configurable: true });
  DeviceOrientationEvent.requestPermission = () => new Promise(r => setTimeout(() => r(P.ask), P.wait));
  P.tilt = ([beta, gamma], n = 30) => { for (let i = 0; i < n; i++) dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma })); };
})()`;
const LEVEL = { 0: [40, 0], 90: [0, -40], 270: [0, 40] }, RIGHT = { 0: [40, 15], 90: [11.4, -41], 270: [-11.4, 41] };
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
  page: '/games/swarmfall/',
  checks: [{
    name: 'clearing stage 1 leads to stage 2, and losing every ship ends the game with a card',
    phone: true, offline: true, init: PHONE,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__sf?.renderer);
      await page.locator('#startBtn').click();
      await expect(page.locator('#wave')).toHaveText('1', { timeout: 8000 });
      await page.evaluate(() => { const G = __sf; const run = s => { for (let i = 0; i < s * 120; i++) G.update(1 / 120); };
        run(2); G.game.inv.forEach(v => G.killEnemy(v, 'test')); run(.1); if (G.game.phase !== 'clear') throw new Error('stage 1 did not clear'); run(4); });
      await expect(page.locator('#wave')).toHaveText('2');
      expect(Number((await page.locator('#score').textContent()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(1600);  // forty enemies at 40 points or more
      await page.evaluate(() => { const G = __sf; for (let i = 0; i < 120 * 300 && G.game.phase !== 'over'; i++) { if (G.ship.alive) { G.ship.inv = 0; G.game.shield = 0; if (i % 60 === 0) G.game.ebul.push({ x: G.ship.x, y: 598, vx: 0, vy: 1, type: 'orb', t: 0 }); } G.update(1 / 120); } });
      await expect(page.locator('#overTitle')).toBeVisible({ timeout: 20000 });
    },
  }, {
    name: 'rolling the phone right flies right, held upright and in both landscape directions',
    phone: true, offline: true, init: PHONE,
    async run({ page, expect }) {
      await page.waitForFunction(() => window.__sf?.renderer);
      await page.locator('#startBtn').click(); await page.evaluate(p => __phone.tilt(p), LEVEL[0]);
      await page.locator('#plumbBtn').click();
      await page.waitForTimeout(1700);   // for a second and a half after a tap the finger steers, not the tilt
      for (const a of [0, 90, 270]) {
        const x = await page.evaluate(([a, level, right]) => {
          __phone.angle = a; dispatchEvent(new Event('orientationchange')); __phone.tilt(level); document.getElementById('gauge').click(); __phone.tilt(right);
          __sf.ship.inv = 1e9; for (let i = 0; i < 120; i++) __sf.update(1 / 120); return __sf.ship.x;
        }, [a, LEVEL[a], RIGHT[a]]);
        expect(x, `ship x with the screen at ${a} degrees (180 is the middle)`).toBeGreaterThan(230);
      }
    },
  }, {
    name: 'on an iPhone the battle waits for the motion prompt and the LEVEL card',
    phone: true, offline: true, init: PHONE + ';__phone.wait = 2500;',
    async run({ page, expect, sleep }) {
      await page.waitForFunction(() => window.__sf?.renderer);
      await page.locator('#startBtn').click(); await sleep(1500);
      expect(await page.evaluate(() => __sf.game.demo)).toBe(true);            // the prompt is still up
      await page.waitForFunction(() => __sf.motion.listening, null, { timeout: 6000 });
      await page.evaluate(p => __phone.tilt(p), LEVEL[0]); await sleep(900);
      await page.locator('#plumbBtn').click();
      await expect(page.locator('#wave')).toHaveText('1');
    },
  }, {
    name: 'a new best score survives quitting to the menu and a reload',
    offline: true, init: PHONE,
    async run({ page, expect }) {
      await page.evaluate(() => localStorage.setItem('swarmfall-best-easy', '500')); await page.reload();
      await page.waitForFunction(() => window.__sf?.renderer);
      await page.locator('#startBtn').click(); await expect(page.locator('#wave')).toHaveText('1', { timeout: 8000 });
      await page.evaluate(() => { for (let i = 0; i < 240; i++) __sf.update(1 / 120); __sf.game.inv.slice(0, 40).forEach(v => __sf.killEnemy(v, 'test')); });
      await page.keyboard.press('p'); await expect(page.locator('#resumeBtn')).toBeVisible();
      const best = await page.locator('#hi').textContent(); expect(Number(best.replace(/\D/g, ''))).toBeGreaterThan(500);
      await page.locator('#quitBtn').click(); await page.reload();
      await expect(page.locator('#hi')).toHaveText(best);
    },
  }, {
    name: 'offline, the page is the one from the last visit, not the one from the day the game was installed',
    offline: true,
    async run({ expect, SITE }) { expect(await offlineCopy(SITE, '/games/swarmfall/')).toBe('page from today'); },
  }],
};
