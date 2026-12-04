// Aseel service worker. Caches static app files only (HTML/CSS/JS/images from this site).
// Never caches Firebase, Google, or any other-origin request, so no child/health data is stored by it.
// To ship an update, bump VERSION: old caches are deleted on activate.
const VERSION = 'aseel-static-v12';
const OFFLINE_URL = 'offline.html';
const PRECACHE = ['offline.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('aseel-static-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cacheKey(url, isNav) {
  // HTML pages are keyed by path only, so query strings (child ids) are never stored.
  return isNav ? new Request(url.origin + url.pathname) : new Request(url.href);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // Firebase/Google/etc: untouched
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  const isNav = req.mode === 'navigate';
  const key = cacheKey(url, isNav);
  e.respondWith((async () => {
    try {
      const res = await fetch(req);                           // network first: updates reach users right away
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(key, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(key);
      if (hit) return hit;
      if (isNav) return (await caches.match(OFFLINE_URL)) || Response.error();
      return Response.error();
    }
  })());
});
