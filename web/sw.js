// KMUSIC PWA Service Worker
const CACHE_NAME = 'kmusic-v3';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/liquid-glass.css',
  '/css/kmusic-refinement.css',
  '/js/api.js',
  '/js/library.js',
  '/js/player.js',
  '/js/auth.js',
  '/js/app.js',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/kmusic-mark.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[SW] Pre-caching warning:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Pass-through for live audio streams, video embeds and API calls.
  if (
    url.pathname.startsWith('/stream_audio') ||
    url.pathname.startsWith('/stream_video') ||
    url.pathname.startsWith('/api/') ||
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  const isNavigation = event.request.mode === 'navigate';
  const isAppCode = /\.(?:js|css)$/.test(url.pathname) || url.pathname === '/manifest.json';

  // App code and documents are network-first: a deploy must reach the phone on
  // the very next open. The cache is only an offline fallback.
  if (isNavigation || isAppCode) {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          if (isNavigation) {
            const shell = await caches.match('/index.html');
            if (shell) return shell;
          }
          return Response.error();
        })
    );
    return;
  }

  // Stale-while-revalidate for images, icons and fonts.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cachedResponse = await cache.match(event.request);
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => cachedResponse);

      return cachedResponse || networkFetch;
    })
  );
});
