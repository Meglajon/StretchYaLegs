// Stretch Ya Legs service worker: keeps the app itself available offline.
// Bump VERSION whenever app files change so phones pick up the new version.
const VERSION = 'syl-v6';
const SHELL = [
  './', 'index.html', 'css/styles.css',
  'js/app.js', 'js/weather.js', 'js/advice.js', 'js/discover.js', 'js/routing.js',
  'js/geo.js', 'js/map.js', 'js/store.js', 'js/walkmode.js', 'js/hours.js', 'js/mark.js',
  'manifest.webmanifest', 'assets/logo.svg', 'assets/icon-192.png', 'assets/icon-512.png', 'assets/share-qr.svg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // weather & maps go straight to the network
  // Network first so updates show up quickly; fall back to the saved copy when offline.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))),
  );
});
