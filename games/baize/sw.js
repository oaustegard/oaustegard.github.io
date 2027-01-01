// Baize service worker: network first for every file, the cache only as the offline copy, so a new
// version shows on the next load. build.json and the relay pass straight through.
const VERSION = 'baize-v2';
// Everything a game needs, kept from the first visit. tests/pages/games__baize.cjs checks the list against the folder.
const FILES = ['./', 'style.css', 'ui.js', 'app.js', 'rules.js', 'physics.js', 'stroke.js', 'ai.js', 'ai-worker.js', 'scene.js', 'flat.js', 'sound.js',
  'vendor/preact.module.js', 'vendor/hooks.module.js', 'vendor/htm.module.js', 'manifest.json', 'icon.svg', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(VERSION).then(k => k.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))); });
self.addEventListener('activate', e => {
  // The cache list is shared by every page on the site, so only this game's old versions go.
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('baize-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
