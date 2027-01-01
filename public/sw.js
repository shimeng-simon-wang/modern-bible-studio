/* Modern Bible Studio — Offline-Ready Service Worker
 * - Precaches app shell & PWA icons for fast repeat loads and offline fallback
 * - Stale-while-revalidate caching for visited Bible chapters & book metadata
 * - Passes Range requests & streaming audio endpoints (/api/studio-audio, /api/tts) directly to network
 */
const SHELL_CACHE = 'mbs-shell-v2';
const API_CACHE = 'mbs-api-v2';

const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== API_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableCorpusApi(pathname) {
  return (
    pathname === '/api/books' ||
    pathname.startsWith('/api/chapters/') ||
    pathname.startsWith('/api/interlinear/') ||
    pathname === '/api/studio-audio/manifest'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept byte-range studio MP3 audio or live TTS endpoints
  if (
    url.pathname.startsWith('/api/studio-audio/') &&
    url.pathname !== '/api/studio-audio/manifest'
  ) {
    return;
  }
  if (
    url.pathname.startsWith('/api/bsb-audio/') ||
    url.pathname.startsWith('/api/tts/') ||
    url.pathname.startsWith('/api/search')
  ) {
    return;
  }

  // Mutable lexicon API: network-first with cache fallback
  if (url.pathname === '/api/lexicon') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  // Immutable Bible chapters & books API: stale-while-revalidate for instant revisit & offline study
  if (isCacheableCorpusApi(url.pathname)) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res.ok) {
              cache.put(request, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const live = await networkPromise;
        return (
          live ||
          new Response(JSON.stringify({ error: '离线模式：本章尚未缓存，联网打开一次即可永久离线阅读。' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          })
        );
      }),
    );
    return;
  }

  // Navigation requests: network-first, fall back to cached app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match('/')) || new Response('Offline', { status: 503 })),
    );
    return;
  }

  // Static Vite bundles, icons, and manifests: cache-first with background fill
  if (
    url.pathname.startsWith('/assets/') ||
    /\.(?:png|svg|ico|webp|woff2|css|js|webmanifest)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const live = await fetch(request);
        if (live.ok) {
          cache.put(request, live.clone()).catch(() => {});
        }
        return live;
      }),
    );
  }
});
