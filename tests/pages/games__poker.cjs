const fs = require('fs'), path = require('path'), vm = require('vm');
// Runs the game's own sw.js in Node with in-memory caches: no https server or second visit needed.
const worker = SITE => {
  const stores = new Map([['another-page-model', new Map()], ['poker-old', new Map()]]), on = {}, hold = [];
  const caches = {
    open: async n => { await new Promise(r => setTimeout(r, 5)); if (!stores.has(n)) stores.set(n, new Map()); return { put: async (k, v) => { stores.get(n).set(k.url || k, await v.text()); }, add: async () => {}, addAll: async () => {}, match: async () => undefined }; },
    keys: async () => [...stores.keys()], delete: async n => stores.delete(n), match: async () => undefined,
  };
  const location = new URL('https://austegard.com/games/poker/sw.js');
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, location, registration: { scope: location.href.replace('sw.js', '') } };
  vm.runInNewContext(fs.readFileSync(path.join(SITE, 'games/poker/sw.js'), 'utf8'), { self, caches, location, URL, Request, Response, console, setTimeout, fetch: async () => new Response('the newest page') });
  return { stores, on, hold };
};
module.exports = {
  page: '/games/poker/',
  checks: [{
    name: "a new version clears this game's old files and leaves other pages' stored files alone",
    async run({ expect, SITE }) {
      const w = worker(SITE);
      w.on.activate({ waitUntil: p => w.hold.push(p) });
      await Promise.all(w.hold);
      expect([...w.stores.keys()]).toEqual(['another-page-model']);
    },
  }, {
    name: 'the page kept for offline play is the newest one seen',
    async run({ expect, SITE }) {
      const w = worker(SITE), quiet = () => {}; let answer;
      process.on('unhandledRejection', quiet);
      w.on.fetch({ request: { url: 'https://austegard.com/games/poker/', method: 'GET', mode: 'navigate', headers: new Headers() }, respondWith: p => { answer = p; }, waitUntil: p => w.hold.push(p) });
      expect(await (await answer).text()).toBe('the newest page');
      await Promise.all(w.hold); await new Promise(r => setTimeout(r, 40));
      process.off('unhandledRejection', quiet);
      expect([...w.stores.values()].map(s => s.get('index.html')).filter(Boolean)).toEqual(['the newest page']);
    },
  }, {
    name: 'in stud, two equal lowest up cards: the club brings in, not the spade',
    async run({ expect, SITE }) {
      const { Hand, stakesFor, rng, cardStr } = await import(require('url').pathToFileURL(path.join(SITE, 'games/poker/rules.js')).href);
      let ties = 0; const wrong = [];
      for (const variant of ['stud7', 'stud8', 'stud5']) for (let seed = 1; seed <= 200; seed++) {
        const h = new Hand({ variant, stakes: stakesFor(20), seats: [0, 1, 2, 3, 4, 5].map(seat => ({ seat, stack: 1000 })), n: 6, button: 0, rand: rng(seed) });
        const up = h.order.map(s => ({ s, c: h.upCards(s)[0] })), low = Math.min(...up.map(u => u.c >> 2)), tied = up.filter(u => u.c >> 2 === low);
        if (tied.length < 2) continue;
        ties++;
        const want = tied.sort((a, b) => 'cdhs'.indexOf(cardStr(a.c)[1]) - 'cdhs'.indexOf(cardStr(b.c)[1]))[0];
        if (h.toAct !== want.s) wrong.push(variant + ' ' + tied.map(u => cardStr(u.c)).join(' '));
      }
      expect(ties).toBeGreaterThan(20);
      expect(wrong.slice(0, 5)).toEqual([]);
    },
  }, {
    name: 'on a phone with a notch, the rules open clear of the status bar and fit the width',
    phone: true,
    async run({ page, expect }) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } });
      await page.click('#btn-rules');
      const box = await page.evaluate(() => { const r = document.querySelector('#rules .card').getBoundingClientRect(); return { top: r.top, left: r.left, over: r.right - innerWidth }; });
      expect(box.top).toBeGreaterThanOrEqual(59);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.over).toBeLessThanOrEqual(0);
    },
  }],
};
