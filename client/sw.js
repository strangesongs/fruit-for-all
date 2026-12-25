// Bump when the precache list or caching strategy changes. Since v3 every .js/.css
// file is content-hashed (see scripts/build-html.mjs), so cache-first is safe: a new
// deploy ships new file names, and index.html is fetched network-first.
const CACHE_VERSION = 'ffa-static-v5'; // v5: the app's own files are precached, so it opens offline after one visit
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const APP_SHELL = ['/', '/index.html', '/manifest.json', '/favicon.svg', '/loquat-48.png', '/loquat-192.png', '/loquat-512.png'];

// The app's hashed .js/.css files: scripts/build-html.mjs fills this in, so the saved page
// and the files it asks for always come from the same build.
const BUILD_FILES = [/* build-files */];
// How long a page load may wait on the network before the saved app opens instead.
const NAVIGATE_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // First, and all or nothing: a saved page without its files would open blank.
      await cache.addAll(BUILD_FILES);
      await Promise.all(
        APP_SHELL.map(async (url) => {
          try {
            const response = await fetch(url, { cache: 'no-cache' });
            if (response.ok) {
              await cache.put(url, response.clone());
            }
          } catch (error) {
            // Install should not fail if one optional asset misses.
          }
        })
      );
      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('static-') && name !== STATIC_CACHE)
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') return;

  // Never cache API responses or map tiles; these should always stay network-fresh.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/user/') || url.pathname.startsWith('/save/')) return;
  if (url.hostname.includes('stadiamaps.com') || url.hostname.includes('openstreetmap.org')) return;

  // App shell navigation fallback for same-origin routes.
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const network = fetch(request);
        const saved = async () => (await caches.open(STATIC_CACHE)).match('/index.html');
        // One bar of signal can hang for minutes: after a few seconds, open the saved app,
        // which says the connection is slow and keeps trying to load finds.
        const slow = new Promise((resolve) => setTimeout(resolve, NAVIGATE_TIMEOUT_MS)).then(saved);
        try {
          return (await Promise.race([network, slow])) || (await network);
        } catch (error) {
          return (await saved()) || Response.error();
        }
      })()
    );
    return;
  }

  // Cache-first for same-origin static assets only.
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;

        const response = await fetch(request);
        if (response.ok && /\.(?:js|css|png|svg|webp|ico|woff2?)$/i.test(url.pathname)) {
          await cache.put(request, response.clone());
        }
        return response;
      })()
    );
  }
});
