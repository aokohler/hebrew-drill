// Keeps the app working offline. Pages from other sites (Pealim) are never cached.
const CACHE = 'hebrew-drill-v25';
const FILES = ['./', 'index.html', 'verbs.js', 'ulpan.js', 'ulpan.css', 'theme.css', 'ulpan-pack.enc.json', 'study.js', 'homework.js', 'motivate.js', 'voice.js', 'interact.js', 'widget-script.txt', 'widget-words.json', 'push.js', 'sync.js', 'fonts/assistant-hebrew-400-normal.woff2', 'fonts/assistant-latin-400-normal.woff2', 'fonts/assistant-hebrew-600-normal.woff2', 'fonts/assistant-latin-600-normal.woff2', 'fonts/assistant-hebrew-700-normal.woff2', 'fonts/assistant-latin-700-normal.woff2', 'fonts/frank-ruhl-libre-hebrew-500-normal.woff2', 'fonts/frank-ruhl-libre-latin-500-normal.woff2', 'fonts/frank-ruhl-libre-hebrew-700-normal.woff2', 'fonts/frank-ruhl-libre-latin-700-normal.woff2', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }) // always ask the server, not the phone's 10-minute copy
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});

// Daily reminder notifications.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'עברית', {
    body: d.body || 'Ten minutes of Hebrew today?', icon: 'icon-192.png', badge: 'icon-192.png',
    tag: 'daily-reminder', data: { url: d.url || './' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow(e.notification.data && e.notification.data.url || './');
  }));
});
