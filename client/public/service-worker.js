/* eslint-disable no-restricted-globals */
// Dream Country Visas — Production Service Worker (PWABuilder-compatible)

const CACHE_VERSION = 'v1.0.0';
const APP_SHELL_CACHE = `dc-app-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `dc-runtime-${CACHE_VERSION}`;
const IMAGE_CACHE = `dc-images-${CACHE_VERSION}`;
const FONT_CACHE = `dc-fonts-${CACHE_VERSION}`;

const VALID_CACHES = new Set([
  APP_SHELL_CACHE,
  RUNTIME_CACHE,
  IMAGE_CACHE,
  FONT_CACHE,
]);

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/landing-img/DC-log.webp',
  '/landing-img/DC-favicon.png',
];

const MAX_IMAGE_ENTRIES = 120;

// Trim cache size so offline image storage remains bounded.
async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(
      keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key))
    );
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('dc-') && !VALID_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Cache-first strategy for immutable hashed assets and fonts.
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone());
  }
  return response;
}

// Stale-while-revalidate strategy for images and font CSS.
async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response && response.ok) {
        await cache.put(request, response.clone());
        if (maxEntries) {
          trimCache(cacheName, maxEntries);
        }
      }
      return response;
    })
    .catch(() => cached);

  return cached || networkPromise;
}

// Network-first strategy for HTML navigations with SPA + offline fallback.
async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      const cache = await caches.open(APP_SHELL_CACHE);
      cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    const cachedPage =
      (await caches.match(request)) ||
      (await caches.match('/index.html')) ||
      (await caches.match('/offline.html'));
    return (
      cachedPage ||
      new Response('Offline', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain' },
      })
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Do not intercept analytics/tracking requests.
  if (
    url.hostname.includes('googletagmanager.com') ||
    url.hostname.includes('google-analytics.com')
  ) {
    return;
  }

  // SPA navigation requests.
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  // Google Fonts stylesheets and font files.
  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
    return;
  }
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request, FONT_CACHE));
    return;
  }

  // Skip other third-party cross-origin requests.
  if (url.origin !== self.location.origin) return;

  // Vite hashed build assets (/static-files/*).
  if (url.pathname.startsWith('/static-files/')) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  // Images and icons.
  if (
    request.destination === 'image' ||
    url.pathname.startsWith('/images/') ||
    url.pathname.startsWith('/landing-img/') ||
    url.pathname.startsWith('/menu/') ||
    url.pathname.startsWith('/icons/')
  ) {
    event.respondWith(
      staleWhileRevalidate(request, IMAGE_CACHE, MAX_IMAGE_ENTRIES)
    );
    return;
  }

  // Other same-origin GET requests: network-first with runtime cache fallback.
  event.respondWith(
    fetch(request)
      .then(async (response) => {
        if (response && response.ok) {
          const cache = await caches.open(RUNTIME_CACHE);
          cache.put(request, response.clone());
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

