// Tilt Rally service worker: the page is network-first, other files cache-first with a background refresh.
// Every network fetch skips the HTTP cache (GitHub Pages sets max-age=600), so a new version is seen at once.
const VERSION = 'tilt-rally-v19';
const CORE = ['./', 'index.html', 'engine.js', 'net.js', 'tracks/nurburgring-gp.json', 'tracks/monaco.json', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      // The cache list is shared by every page on the site, so only this game's old versions go.
      .then(keys => Promise.all(keys.filter(k => k.startsWith('tilt-rally-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin && !FONT_HOSTS.includes(url.hostname)) return;
  // The page itself goes network-first, so an update shows on the next load; the cache is the offline copy.
  if (req.mode === 'navigate') {
    e.respondWith(
      // A navigate-mode Request cannot be re-initialised, so fetch its URL to bypass the HTTP cache.
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(res => {
          // Copy it before the page starts reading it; a response that has been read can't be cloned. Only the page: not a README or an icon opened by itself.
          if (res.ok && /\/(index\.html)?$/.test(url.pathname)) { const copy = res.clone(); e.waitUntil(caches.open(VERSION).then(c => c.put('index.html', copy))); }
          return res;
        })
        .catch(() => caches.open(VERSION).then(c => c.match('index.html')))
    );
    return;
  }
  e.respondWith(
    caches.open(VERSION).then(async cache => {
      const hit = await cache.match(req, { ignoreSearch: url.origin === location.origin });
      const fresh = fetch(req, url.origin === location.origin ? { cache: 'no-cache' } : {})
        .then(res => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; })
        .catch(() => null);
      // The game's own modules go network-first like the page, so a new page never runs against an old engine.js
      // or net.js; the cache answers only offline. Fonts and icons stay cache-first.
      if (url.origin === location.origin && /\.(js|json)$/.test(url.pathname)) { const res = await fresh; return res || hit || Response.error(); }
      if (hit) { e.waitUntil(fresh); return hit; }
      const res = await fresh;
      return res || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
    })
  );
});
