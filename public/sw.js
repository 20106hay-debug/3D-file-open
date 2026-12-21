/* eslint-disable no-restricted-globals */
/**
 * Service Worker for HK CSDI 3D Map Viewer (Offline App Shell + Graceful CDN Caching)
 * - Precaches app shell, manifest, icons, and standalone HTML viewer.
 * - Never intercepts blob:, data:, chrome-extension:, or non-GET requests.
 * - Provides postMessage inspection & cache reset for in-app troubleshooting.
 */

const CACHE_VERSION = 'csdi-3d-v1';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/csdi-3d-viewer.html',
];

const CDN_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => null),
          ),
        ),
      )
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
            .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableHttpResponse(res) {
  if (!res) return false;
  return res.status === 200 || res.type === 'opaque';
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (isCacheableHttpResponse(response)) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const shell = await caches.match(fallbackUrl);
      if (shell) return shell;
    }
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="background:#020617;color:#e2e8f0;font-family:sans-serif;padding:24px;"><h2>離線模式（暫無快取頁面）</h2><p>請連線一次後再離線開啟本程式。</p></body>',
      {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      },
    );
  }
}

async function cacheFirst(request, isCdn) {
  const cached = await caches.match(request);
  if (cached) return cached;

  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (isCacheableHttpResponse(response)) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    // Graceful non-hanging offline failure response so callers/UI can show a clear notice
    return new Response(
      isCdn
        ? '/* Offline: CDN resource unavailable in cache */'
        : 'Offline: resource not cached',
      {
        status: 503,
        statusText: 'Service Unavailable (Offline)',
        headers: {
          'Content-Type': request.url.endsWith('.js') || request.url.endsWith('.mjs')
            ? 'application/javascript; charset=utf-8'
            : request.url.endsWith('.css')
              ? 'text/css; charset=utf-8'
              : 'text/plain; charset=utf-8',
          'X-CSDI-Offline-Miss': '1',
        },
      },
    );
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only handle http(s); never touch blob:, data:, file:, chrome-extension:
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const sameOrigin = url.origin === self.location.origin;
  const isCdn = CDN_HOSTS.has(url.hostname);

  // Skip Vite dev HMR / ping / module endpoints so dev server never stalls or serves stale modules
  if (
    sameOrigin &&
    (url.pathname.startsWith('/@vite') ||
      url.pathname.startsWith('/__vite') ||
      url.pathname.startsWith('/@fs/') ||
      url.pathname.startsWith('/@id/') ||
      url.pathname.startsWith('/node_modules/') ||
      url.pathname.startsWith('/src/'))
  ) {
    return;
  }

  // Navigation requests (app shell & standalone HTML)
  if (req.mode === 'navigate' || (sameOrigin && (url.pathname === '/' || url.pathname.endsWith('.html')))) {
    const fallback = url.pathname.endsWith('csdi-3d-viewer.html')
      ? '/csdi-3d-viewer.html'
      : '/index.html';
    event.respondWith(networkFirst(req, fallback));
    return;
  }

  // Manifest, icons, hashed /assets/*, images, fonts (same-origin static assets)
  if (
    sameOrigin &&
    (url.pathname === '/manifest.webmanifest' ||
      url.pathname.startsWith('/assets/') ||
      /\.(?:svg|png|jpg|jpeg|webp|woff2?|ico)$/i.test(url.pathname))
  ) {
    event.respondWith(cacheFirst(req, false));
    return;
  }

  // Other same-origin JS/CSS/MJS (network-first with offline cache fallback)
  if (sameOrigin && /\.(?:js|mjs|css)$/i.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  // External CDN scripts / fonts (used by standalone HTML & Google Fonts)
  if (isCdn) {
    event.respondWith(cacheFirst(req, true));
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'GET_CACHE_STATUS') {
    event.waitUntil(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        const runtimeCache = await caches.open(RUNTIME_CACHE);
        const [shellKeys, runtimeKeys] = await Promise.all([
          shellCache.keys(),
          runtimeCache.keys(),
        ]);
        const payload = {
          version: CACHE_VERSION,
          shellCount: shellKeys.length,
          runtimeCount: runtimeKeys.length,
          totalCount: shellKeys.length + runtimeKeys.length,
        };
        if (port) port.postMessage(payload);
        else if (event.source) event.source.postMessage({ type: 'CACHE_STATUS', ...payload });
      })(),
    );
    return;
  }

  if (data.type === 'CLEAR_CACHES') {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        const payload = { cleared: true, count: keys.length };
        if (port) port.postMessage(payload);
        else if (event.source) event.source.postMessage({ type: 'CACHES_CLEARED', ...payload });
      })(),
    );
  }
});
