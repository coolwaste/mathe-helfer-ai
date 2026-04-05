/**
 * service-worker.js – Mathe Helfer AI
 *
 * Strategy:
 *  - App shell (HTML, CSS, fonts, icons): Cache-first with network fallback
 *  - API calls (/api/*): Network-only (never cache sensitive image data)
 *  - Third-party CDN assets (fonts, FontAwesome): Cache-first with long TTL
 *
 * Privacy note: No image data is ever cached by this service worker.
 */

const CACHE_NAME    = 'mathe-helfer-v1';
const OFFLINE_URL   = '/offline.html'; // optional fallback page

// Assets to pre-cache on install (app shell)
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
];

// URL patterns that must NEVER be cached (API / sensitive data)
const NEVER_CACHE_PATTERNS = [
  /\/api\//,             // backend API calls
  /TU_BACKEND/,         // backend placeholder domain
];

// ============================================================
// INSTALL – pre-cache app shell
// ============================================================
self.addEventListener('install', (event) => {
  console.log('[SW] Installing Mathe Helfer AI…');

  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching app shell');
      return cache.addAll(PRECACHE_ASSETS);
    })
  );

  // Take control immediately (don't wait for old SW to unload)
  self.skipWaiting();
});

// ============================================================
// ACTIVATE – clean up old caches
// ============================================================
self.addEventListener('activate', (event) => {
  console.log('[SW] Activating…');

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => {
            console.log('[SW] Deleting old cache:', name);
            return caches.delete(name);
          })
      );
    })
  );

  // Claim all open clients immediately
  self.clients.claim();
});

// ============================================================
// FETCH – routing logic
// ============================================================
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // --- 1. Skip non-GET requests entirely (POST for API calls)
  if (request.method !== 'GET') return;

  // --- 2. Never cache API or backend calls (privacy-critical)
  if (NEVER_CACHE_PATTERNS.some((pattern) => pattern.test(request.url))) {
    event.respondWith(fetch(request));
    return;
  }

  // --- 3. Never cache chrome-extension or non-http requests
  if (!url.protocol.startsWith('http')) return;

  // --- 4. CDN assets (fonts, icons) – Cache-first
  if (
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com' ||
    url.hostname === 'cdnjs.cloudflare.com'
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // --- 5. App shell – Network-first with cache fallback
  event.respondWith(networkFirst(request));
});

// ============================================================
// STRATEGIES
// ============================================================

/**
 * Network-first: try network, fall back to cache.
 * Best for HTML pages that should be fresh.
 */
async function networkFirst(request) {
  try {
    const networkResponse = await fetch(request);

    // Cache successful responses (2xx only)
    if (networkResponse && networkResponse.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, networkResponse.clone());
    }

    return networkResponse;
  } catch (_err) {
    // Network failed – try cache
    const cached = await caches.match(request);
    if (cached) return cached;

    // Last resort: return offline page if navigating
    if (request.mode === 'navigate') {
      return caches.match('/index.html');
    }

    // Nothing available
    return new Response('Offline – Keine Verbindung', {
      status: 503,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    });
  }
}

/**
 * Cache-first: serve from cache, update cache in background.
 * Best for static assets that rarely change (fonts, icons).
 */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (_err) {
    return new Response('Resource not available offline', { status: 503 });
  }
}

// ============================================================
// BACKGROUND SYNC (optional – queues failed requests)
// ============================================================
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-analysis') {
    console.log('[SW] Background sync triggered for analysis queue');
    // Implement retry logic here if needed
  }
});

// ============================================================
// PUSH NOTIFICATIONS (optional scaffold)
// ============================================================
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const data = event.data.json();
  self.registration.showNotification(data.title || 'Mathe Helfer AI', {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-72.png',
  });
});
