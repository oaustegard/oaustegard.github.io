const fs = require('fs'), path = require('path'), vm = require('vm');
// Runs the game's own sw.js in Node with in-memory caches: no https server or second visit needed.
const worker = SITE => {
  const stores = new Map([['another-page-model', new Map()], ['prism-break-old', new Map()]]), on = {}, hold = [];
  const caches = {
    open: async n => { await new Promise(r => setTimeout(r, 5)); if (!stores.has(n)) stores.set(n, new Map()); return { put: async (k, v) => { stores.get(n).set(k.url || k, await v.text()); }, add: async () => {}, addAll: async () => {}, match: async () => undefined }; },
    keys: async () => [...stores.keys()], delete: async n => stores.delete(n), match: async () => undefined,
  };
  const location = new URL('https://austegard.com/games/prism-break/sw.js');
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, location, registration: { scope: location.href.replace('sw.js', '') } };
  vm.runInNewContext(fs.readFileSync(path.join(SITE, 'games/prism-break/sw.js'), 'utf8'), { self, caches, location, URL, Request, Response, console, setTimeout, fetch: async () => new Response('the newest page') });
  return { stores, on, hold };
};
module.exports = {
  page: '/games/prism-break/',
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
      w.on.fetch({ request: { url: 'https://austegard.com/games/prism-break/', method: 'GET', mode: 'navigate', headers: new Headers() }, respondWith: p => { answer = p; }, waitUntil: p => w.hold.push(p) });
      expect(await (await answer).text()).toBe('the newest page');
      await Promise.all(w.hold); await new Promise(r => setTimeout(r, 40));
      process.off('unhandledRejection', quiet);
      expect([...w.stores.values()].map(s => s.get('index.html')).filter(Boolean)).toEqual(['the newest page']);
    },
  }],
};
