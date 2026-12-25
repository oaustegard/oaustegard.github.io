// Every service worker on this site, run in Node with a pretend cache store. All pages share one origin, so they
// share one cache list too, and a browser under test would fetch the published worker, not the one in this checkout.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execSync } = require('child_process');
const ORIGIN = 'https://austegard.com';

function start(root, file, stores) {
  const on = {}, net = { online: true }, scope = new URL('/' + file, ORIGIN);
  const urlOf = k => new URL(typeof k === 'string' ? k : k.url, scope).href;
  const open = async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    await new Promise(r => setTimeout(r, 3));   // opening a cache takes a moment, as in a browser
    return {
      put: async (k, r) => { m.set(urlOf(k), await r.text()); }, add: async k => { m.set(urlOf(k), 'install'); }, addAll: async ks => { for (const k of ks) m.set(urlOf(k), 'install'); },
      match: async k => m.has(urlOf(k)) ? new Response(m.get(urlOf(k))) : undefined, keys: async () => [...m.keys()].map(url => ({ url })), delete: async k => m.delete(urlOf(k)),
    };
  };
  const caches = { open, keys: async () => [...stores.keys()], delete: async k => stores.delete(k), has: async k => stores.has(k),
    match: async k => { for (const n of stores.keys()) { const r = await (await open(n)).match(k); if (r) return r; } } };
  class Req { constructor(u, o = {}) { this.url = urlOf(u); this.method = 'GET'; this.mode = 'cors'; this.headers = new Headers(); Object.assign(this, o); } clone() { return this; } }
  const self = { addEventListener: (n, f) => { on[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {}, matchAll: async () => [] }, location: scope, registration: { scope: new URL('./', scope).href }, origin: ORIGIN };
  const fetch = async r => { if (!net.online) throw new TypeError('offline'); return new Response('today: ' + new URL(urlOf(r)).pathname); };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), { self, caches, fetch, URL, URLSearchParams, Response, Headers, Request: Req, location: scope, console, setTimeout, clients: self.clients, skipWaiting: self.skipWaiting, addEventListener: self.addEventListener });
  const fire = async (name, extra = {}) => { const waits = []; let reply; on[name]?.({ waitUntil: p => waits.push(Promise.resolve(p).catch(() => {})), respondWith: p => { reply = p; }, ...extra }); const r = reply && await reply; const text = r && await r.text(); await Promise.all(waits); await new Promise(f => setTimeout(f, 15)); return text; };
  return { net, fire, visit: p => fire('fetch', { request: new Req(p, { mode: 'navigate', destination: 'document' }) }), dir: new URL('./', scope).pathname };
}

const workers = SITE => execSync('git ls-files -co --exclude-standard "*sw.js"', { cwd: SITE }).toString().split('\n').filter(f => f && !f.startsWith('tests/'));

module.exports = {
  page: '/404.html',
  checks: [{
    name: 'a new service worker removes its own old cache and nobody else\'s',
    async run({ SITE, expect }) {
      const wrong = [];
      for (const f of workers(SITE)) {
        const stores = new Map([['someone-elses-game-v1', new Map()]]);
        const w = start(SITE, f, stores); await w.fire('install');
        const own = [...stores.keys()].find(k => k !== 'someone-elses-game-v1'), old = own?.replace(/\d+$/, '0') + (/\d$/.test(own || '') ? '' : '-old');
        if (own) stores.set(old, new Map());
        await w.fire('activate');
        if (!stores.has('someone-elses-game-v1')) wrong.push(f + ' deleted another page\'s cache');
        if (own && !stores.has(own)) wrong.push(f + ' deleted its current cache');
        if (own && /\d$/.test(own) && stores.has(old)) wrong.push(`${f} kept its old cache ${old}`);
      }
      expect(wrong).toEqual([]);
    },
  }, {
    name: 'a game opened offline is the version from the last visit, even after its README was opened',
    async run({ SITE, expect }) {
      const wrong = [], quiet = () => {};
      process.on('unhandledRejection', quiet);   // a worker that copies a page too late rejects on its own; the visit below shows it
      for (const f of workers(SITE).filter(f => f.startsWith('games/'))) {
        const w = start(SITE, f, new Map()); await w.fire('install'); await w.fire('activate');
        await w.visit(w.dir); await w.visit(w.dir + 'README.md'); w.net.online = false;
        const page = await w.visit(w.dir).catch(e => 'error: ' + e.message);
        if (page !== 'today: ' + w.dir) wrong.push(`${f}: ${page}`);
      }
      process.off('unhandledRejection', quiet);
      expect(wrong).toEqual([]);
    },
  }],
};
