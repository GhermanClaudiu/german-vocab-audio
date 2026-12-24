'use strict';
// Page files only: network first, so a new version or lot shows up at once; the saved copy when there is no connection.
// The MP3s are not handled here (see "Offline" in app.js).
const CACHE = 'gva-page';
const PAGE = ['./', 'app.js', 'style.css', 'icon.png', 'manifest.webmanifest', 'icon-192.png', 'lots/index.json'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(PAGE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.mp3')) return;
  event.respondWith(answer(event.request, url));
});

async function answer(request, url) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
  // no-cache: ask the server every time; GitHub Pages lets the browser keep files for 10 minutes otherwise.
  const online = fetch(request.url, { cache: 'no-cache' }).then(async response => {
    // Word lists of single lots are kept only by the download button.
    if (response.ok && !url.search) await cache.put(request, response.clone());
    return response;
  });
  if (!saved) return online;
  const slow = new Promise(resolve => setTimeout(resolve, 3000, saved));   // weak signal: do not wait for ever
  return Promise.race([online.catch(() => saved), slow]);
}
