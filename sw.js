// Copia offline: la app y la última versión de los datos quedan guardadas para usar sin señal.
const C = 'italia27-v1';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'crypto.js', 'store.js', 'firebase-config.js', 'data.enc.json', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
// Red primero (para ver siempre lo último); si no hay señal, la copia.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
