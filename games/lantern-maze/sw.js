// Lantern Maze service worker: network first for every file, the cache only as the offline copy, so a new
// version shows on the next load. build.json and the relay pass straight through.
const VERSION = 'lantern-maze-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  // The cache list is shared by every page on the site, so only this game's old versions go.
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('lantern-maze-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('build.json')) return;
  e.respondWith(
    fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
      .then(res => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(k => k.put(req, c)); } return res; })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
