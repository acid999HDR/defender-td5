// Offline cache. Bump VERSION on every release so phones pick up the new files.
const VERSION = 'td5-v0.10.0';
const TILES = 'td5-tiles';            // kept across releases
const MAX_TILES = 4000;               // ~100 MB at most
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'leaflet.js', 'leaflet.css', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const TILE_HOSTS = /(^|\.)tile\.opentopomap\.org$|^tile\.openstreetmap\.org$/;

self.addEventListener('install', e => {
  // cache:'reload' skips the browser's HTTP cache, so a new release never installs old files
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

let puts = 0;
async function trimTiles(c) {
  if (++puts % 200) return;          // check the size now and then, not on every tile
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]); // oldest first
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Map tiles: only tiles you have viewed are kept, so areas you looked at with signal still show without it.
  if (TILE_HOSTS.test(url.hostname)) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req.url);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') { c.put(req.url, res.clone()); trimTiles(c); }
        return res;
      } catch (_) { return new Response('', { status: 504 }); }
    }));
    return;
  }

  if (url.origin !== location.origin) return;
  // App files: answer from cache at once (works with no signal), refresh the cache in the background.
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('index.html') : null);
    const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || Response.error();
  }));
});
