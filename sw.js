// Copia offline: la app y la última versión de los datos quedan guardadas para usar sin señal.
// Siempre va primero a la red, saltando la caché HTTP de GitHub Pages (10 min), para ver lo último.
const C = 'italia27-v15';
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
