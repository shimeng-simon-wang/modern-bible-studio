/* Modern Bible Studio — Offline-Ready Service Worker
 * - Precaches app shell & PWA icons for fast repeat loads and offline fallback
 * - Network-first (offline fallback) for chapters, whose audio-track fields change as audio is mirrored
 * - Stale-while-revalidate caching for immutable book metadata & interlinear data
 * - Passes Range requests & streaming audio endpoints (/api/studio-audio, /api/tts) directly to network
 */
const SHELL_CACHE = 'mbs-shell-v40';
const API_CACHE = 'mbs-api-v40';

const SHELL_ASSETS = [
  '/',
  '/theme-init.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

// Also precache the hashed Vite bundles referenced by the shell so the app works offline after one visit
async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(SHELL_ASSETS);
  try {
    const html = await (await cache.match('/')).text();
    const assetUrls = [...new Set(Array.from(html.matchAll(/["'](\/assets\/[^"']+)["']/g), (m) => m[1]))];
    if (assetUrls.length) await cache.addAll(assetUrls);
  } catch {
    // best-effort: bundles will be cached on first use
  }
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheShell()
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

function offlineJson503() {
  return new Response(JSON.stringify({ error: '离线模式：本章尚未缓存，联网打开一次即可永久离线阅读。' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isCacheableCorpusApi(pathname) {
  return (
    pathname === '/api/books' ||
    pathname.startsWith('/api/interlinear/') ||
    pathname.startsWith('/api/commentary/') ||
    pathname === '/api/institutes' ||
    pathname.startsWith('/api/institutes/') ||
    pathname === '/api/topics' ||
    pathname.startsWith('/api/topics/') ||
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

  // Chapter payloads embed live audio availability (cached voices, studio tracks, mirrored narrators):
  // network-first so track lists are never stale, with cache fallback for offline reading
  if (url.pathname.startsWith('/api/chapters/')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match(request)) || offlineJson503()),
    );
    return;
  }

  // Immutable books & interlinear API: stale-while-revalidate for instant revisit & offline study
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
        return live || offlineJson503();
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
        // Never store the SPA HTML fallback under a script/style URL (e.g. a stale hashed bundle after deploy)
        const contentType = live.headers.get('content-type') || '';
        if (live.ok && !contentType.includes('text/html')) {
          cache.put(request, live.clone()).catch(() => {});
        }
        return live;
      }),
    );
  }
});
