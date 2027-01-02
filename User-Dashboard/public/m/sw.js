// Service worker: caches the app shell so it opens instantly and installs on the home screen.
// Attendance data (/api) is never cached: check-in always needs the live server.
const CACHE = 'attendance-m-v34';
const SHELL = ['/m/', '/m/m.js', '/css/app.css', '/css/m.css', '/css/theme.css', '/js/api.js', '/js/ui.js', '/js/dates.js', '/img/logo.png', '/img/logo-dark.png', '/js/icons.js', '/m/push.js', '/m/students.js', '/m/pay.js', '/js/pay.js', '/m/observations.js', '/m/event.js', '/m/selfie.js', '/m/crop.js', '/m/duties.js', '/js/observations.js', '/m/calendar.js', '/js/calendar.js', '/js/students.js', '/js/skills.js', '/js/parse-students.js', '/js/theme.js', '/js/theme-init.js', '/m/icon-192.png'];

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

// Reminders: shown even when the app is closed. Tapping one opens Today.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* show the generic text */ }
  self.clients.matchAll({ type: 'window' }).then((l) => l.forEach((c) => { if (new URL(c.url).pathname.startsWith('/m/')) c.postMessage({ refresh: true }); }));
  e.waitUntil(self.registration.showNotification(d.title || 'Attendance reminder', { body: d.body || 'Open the app to check in or out.', tag: d.tag || 'reminder', renotify: true, icon: '/m/icon-192.png', data: /^\/(m\/)?#/.test(d.url || '') ? d.url : '/m/#today' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const phone = e.notification.data.startsWith('/m/'); // otherwise the admin website
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).pathname.startsWith('/m/') === phone);
    if (open) return open.focus().then((c) => { c.postMessage({ open: e.notification.data }); });
    return self.clients.openWindow(e.notification.data);
  }));
});
