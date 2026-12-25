const fs = require('fs'), path = require('path'), vm = require('vm');
// Runs the game's own sw.js in Node with in-memory caches: no https server or second visit needed.
const worker = SITE => {
  const stores = new Map([['another-page-model', new Map()], ['mahjong-old', new Map()]]), on = {}, hold = [];
  const caches = {
    open: async n => { await new Promise(r => setTimeout(r, 5)); if (!stores.has(n)) stores.set(n, new Map()); return { put: async (k, v) => { stores.get(n).set(k.url || k, await v.text()); }, add: async () => {}, addAll: async () => {}, match: async () => undefined }; },
    keys: async () => [...stores.keys()], delete: async n => stores.delete(n), match: async () => undefined,
  };
  const location = new URL('https://austegard.com/games/mahjong/sw.js');
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, location, registration: { scope: location.href.replace('sw.js', '') } };
  vm.runInNewContext(fs.readFileSync(path.join(SITE, 'games/mahjong/sw.js'), 'utf8'), { self, caches, location, URL, Request, Response, console, setTimeout, fetch: async () => new Response('the newest page') });
  return { stores, on, hold };
};
module.exports = {
  page: '/games/mahjong/',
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
      w.on.fetch({ request: { url: 'https://austegard.com/games/mahjong/', method: 'GET', mode: 'navigate', headers: new Headers() }, respondWith: p => { answer = p; }, waitUntil: p => w.hold.push(p) });
      expect(await (await answer).text()).toBe('the newest page');
      await Promise.all(w.hold); await new Promise(r => setTimeout(r, 40));
      process.off('unhandledRejection', quiet);
      expect([...w.stores.values()].map(s => s.get('index.html')).filter(Boolean)).toEqual(['the newest page']);
    },
  }, {
    name: "a friend's name in a claim message is shown as text, not run as HTML",
    async run({ expect, SITE }) {
      const html = fs.readFileSync(path.join(SITE, 'games/mahjong/index.html'), 'utf8');
      expect(html).toMatch(/import\s*\{[^}]*\bescapeHtml\b[^}]*\}/);
      const a = html.indexOf('function onEvent('), src = html.slice(a, html.indexOf('\n}\n', a) + 2), shown = [];
      const env = { toast: h => shown.push(h), snd: () => {}, nameOf: () => '<img src=x onerror=alert(1)>', escapeHtml: s => s.replace(/</g, '&lt;') };
      new Function(...Object.keys(env), src + '; for (const t of ["pung", "chow", "kong", "addkong"]) onEvent({ t, seat: 1 }, { seat: 0 });')(...Object.values(env));
      expect(shown.length).toBe(4);
      expect(shown.filter(h => h.includes('<img'))).toEqual([]);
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
      await page.click('#rules-tab [data-v=tw]');
      expect(await page.isVisible('#rules-tw')).toBe(true);
    },
  }, {
    name: 'American rules: the Charleston passes the chosen tiles, the card opens, and play starts',
    phone: true, timeout: 60000,
    async run({ page, expect }) {
      await page.click('#set-var [data-v=us]');
      await page.click('#set-pace [data-v=brisk]');
      for (const id of ['#set-seat', '#set-var']) {
        expect(await page.evaluate(q => [...document.querySelectorAll(q + ' button')].every(b => b.getBoundingClientRect().right <= document.querySelector(q).getBoundingClientRect().right + 1), id)).toBe(true);
      }
      await page.click('#btn-solo');
      const asked = kind => page.waitForFunction(k => window.__mahjong.G.prompt?.kind === k, kind, { timeout: 15000 });
      await asked('pass');
      const hand = () => page.evaluate(() => window.__mahjong.G.view.players[0].hand);
      const first = await hand(), give = first.filter(id => id < 144).slice(0, 3);
      for (const id of give) {
        const [x, y] = await page.evaluate(i => { const h = window.__mahjong.layout.hitboxes.find(b => b.id === i); return [(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]; }, id);
        await page.mouse.click(x, y);
      }
      expect(await page.textContent('#actions')).toContain('Pass 3');
      await page.click('#actions [data-a=pass3]');
      await page.waitForFunction(() => window.__mahjong.G.view.passStep === 1);
      const after = await hand();
      expect(after.length).toBe(first.length);
      expect(after.filter(id => give.includes(id))).toEqual([]);
      await page.click('#btn-card');
      expect(await page.locator('#card .cardhand').count()).toBeGreaterThan(30);
      expect(await page.locator('#card .near').count()).toBeGreaterThan(0);
      await page.click('#card-close');
      // Answer the rest as the hints suggest until the first discard is wanted.
      await page.evaluate(async () => {
        const m = window.__mahjong;
        while (m.G.view.phase === 'charleston') {
          const o = m.G.prompt?.options;
          if (o) m.act(o.vote ? { type: 'vote', go: false } : { type: 'pass', ids: m.G.hint.ids });
          await new Promise(r => setTimeout(r, 30));
        }
      });
      expect((await hand()).length).toBe(first.length);
    },
  }],
};
