// Copia offline: la app y la última versión de los datos quedan guardadas para usar sin señal.
// Siempre va primero a la red, saltando la caché HTTP de GitHub Pages (10 min), para ver lo último.
const C = 'italia27-v17';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'crypto.js', 'store.js', 'firebase-config.js', 'chat-config.js', 'data.enc.json', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'files/rugby-entradas.enc', 'files/tren-flr-ven-felix.enc'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(C).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

// Avisos: el Worker manda {title, body, tag}; acá se muestran.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Italia 2027', { body: d.body || '', tag: d.tag || undefined, icon: 'icon-180.png', badge: 'icon-180.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => (ws[0] ? ws[0].focus() : self.clients.openWindow('./'))));
});
