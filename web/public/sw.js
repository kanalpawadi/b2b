// Only one job: show a friendly page when the app is opened with no internet.
// It never stores the app, prices, orders or anyone's details, so nobody can
// see an old version or another person's data from it.
const CACHE = 'msc-offline-1';
const FILES = ['/offline.html', '/brand/app-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  else if (url.origin === self.location.origin && url.pathname === '/brand/app-192.png') e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)));
});
