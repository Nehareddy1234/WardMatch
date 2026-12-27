// Keeps the app opening without internet. The closet itself is in the browser's own storage, not here.
const CACHE = 'wardmatch-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())
));

self.addEventListener('activate', e => e.waitUntil(
  // Other apps on the same github.io address keep their caches.
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('wardmatch-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  if (e.request.mode === 'navigate') {
    // Newest version when online, saved one when not. Inner pages all use the same index file.
    e.respondWith(fetch(e.request).then(r => r.ok ? r : caches.match('./index.html').then(hit => hit || r)).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
});
