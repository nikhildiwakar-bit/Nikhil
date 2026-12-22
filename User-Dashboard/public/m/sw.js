// Service worker: caches the app shell so it opens instantly and installs on the home screen.
// Attendance data (/api) is never cached: check-in always needs the live server.
const CACHE = 'attendance-m-v4';
const SHELL = ['/m/', '/m/m.js', '/css/app.css', '/css/m.css', '/css/theme.css', '/js/api.js', '/js/ui.js', '/js/icons.js', '/js/theme.js', '/js/theme-init.js', '/m/icon-192.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Network first, so a new version shows at once; the cache is only the offline fallback.
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/m/'))));
});
