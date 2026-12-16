// Keeps the app working offline. Pages from other sites (Pealim) are never cached.
const CACHE = 'hebrew-drill-v7';
const FILES = ['./', 'index.html', 'verbs.js', 'ulpan.js', 'ulpan.css', 'theme.css', 'ulpan-pack.enc.json', 'fonts/assistant-hebrew-400-normal.woff2', 'fonts/assistant-latin-400-normal.woff2', 'fonts/assistant-hebrew-600-normal.woff2', 'fonts/assistant-latin-600-normal.woff2', 'fonts/assistant-hebrew-700-normal.woff2', 'fonts/assistant-latin-700-normal.woff2', 'fonts/frank-ruhl-libre-hebrew-500-normal.woff2', 'fonts/frank-ruhl-libre-latin-500-normal.woff2', 'fonts/frank-ruhl-libre-hebrew-700-normal.woff2', 'fonts/frank-ruhl-libre-latin-700-normal.woff2', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first, so updates show up straight away; the cache is the offline fallback.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
