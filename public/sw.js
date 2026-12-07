// Minimal service worker: makes the web app installable and lets the app screens open
// when the network is slow. Data (/api) always comes live from the server.
const CACHE = 'ftc-sr-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'ftc-pdf-view').map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // "View PDF": the PDF the app put in the cache under view-pdf/<n>/<file name> (src/lib/pdfView.js)
  if (url.origin === self.location.origin && url.pathname.includes('/view-pdf/')) {
    e.respondWith(
      caches
        .open('ftc-pdf-view')
        .then((c) => c.match(e.request.url))
        .then((r) => r || new Response('This PDF is no longer open here. Open it again from the app.', { status: 404 }))
    );
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // network first, fall back to the cached copy
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./')))
  );
});
