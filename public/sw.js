/* eslint-disable no-restricted-globals */
/**
 * Service Worker for HK CSDI 3D Map Viewer (Offline App Shell + Strict 200 Build Caching)
 * - Resolves all shell precache URLs relative to self.registration.scope (/ or /3D-file-open/).
 * - Only caches 200 OK compiled build assets (never uncompiled /src/main.tsx HTML, 404s, or HTML as JS/CSS).
 * - Normalizes _r= cache-busting query params so CacheStorage never accumulates duplicate query keys.
 * - Supports SKIP_WAITING, FORCE_REFRESH, GET_CACHE_STATUS, and CLEAR_CACHES messages.
 */

const CACHE_VERSION = 'csdi-3d-v4';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const PRECACHE_RELATIVE_URLS = [
  '',
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'pwa-192x192.png',
  'pwa-512x512.png',
  'apple-touch-icon.png',
  'csdi-3d-viewer.html',
];

function getScopeInfo() {
  const scopeHref =
    (self.registration && self.registration.scope) ||
    new URL('./', self.location.href).href;
  const scopeUrl = new URL(scopeHref);
  const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : `${scopeUrl.pathname}/`;
  return { scopeHref, scopePath };
}

function buildPrecacheUrls() {
  const { scopeHref } = getScopeInfo();
  return PRECACHE_RELATIVE_URLS.map((rel) => new URL(rel, scopeHref).href);
}

const PRECACHE_URLS = buildPrecacheUrls();

const CDN_HOSTS = new Set([
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

function stripCacheBustKey(requestUrl) {
  try {
    const u = new URL(requestUrl);
    u.searchParams.delete('_r');
    return u.href;
  } catch {
    return requestUrl;
  }
}

self.addEventListener('install', (event) => {
  const urlsToCache = buildPrecacheUrls();
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          urlsToCache.map(async (url) => {
            const res = await fetch(new Request(url, { cache: 'reload' })).catch(() => null);
            if (!res) return null;
            const isHtml = url.endsWith('.html') || url.endsWith('/');
            if (isHtml) {
              if (await isCacheableHtmlResponse(res)) {
                await cache.put(url, res);
              }
            } else if (isCacheableAssetResponse(url, res, false)) {
              await cache.put(url, res);
            }
            return null;
          }),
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

async function isCacheableHtmlResponse(res) {
  if (!res || !res.ok || res.status !== 200 || res.type !== 'basic') {
    return false;
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html')) {
    return false;
  }
  try {
    const text = await res.clone().text();
    if (!text || text.trim().length < 60) return false;
    // Never cache uncompiled source HTML referencing /src/main.tsx or Vite dev hooks
    if (
      text.includes('/src/main.tsx') ||
      /<script[^>]+src=["']\/src\//i.test(text) ||
      text.includes('@vite/client')
    ) {
      return false;
    }
    const hasRootContainer = text.includes('id="root"') || text.includes("id='root'");
    if (hasRootContainer) {
      // Main SPA shell must reference compiled Vite assets bundle
      return text.includes('/assets/');
    }
    return text.includes('HK CSDI 3D');
  } catch {
    return false;
  }
}

function isCacheableAssetResponse(requestUrl, res, isCdn) {
  if (!res) return false;
  if (isCdn && res.type === 'opaque') return true;
  if (!res.ok || res.status !== 200) return false;
  if (!isCdn && res.type !== 'basic') return false;

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  // Never cache an HTML 404/fallback page under a JS/CSS/manifest/image cache entry
  if (
    /\.(?:js|mjs|css|svg|png|jpe?g|webp|woff2?|ico|webmanifest)(?:\?|$)/i.test(requestUrl) &&
    contentType.includes('text/html')
  ) {
    return false;
  }
  return true;
}

async function getValidCachedHtml(cache, candidates) {
  for (const key of candidates) {
    if (!key) continue;
    const matched = await cache.match(key);
    if (!matched) continue;
    if (await isCacheableHtmlResponse(matched)) {
      return matched;
    }
    // Purge stale/uncompiled HTML from cache immediately
    await cache.delete(key).catch(() => {});
  }
  return null;
}

async function networkFirstHtml(request, fallbackRelativePath) {
  const { scopeHref } = getScopeInfo();
  const fallbackUrl = fallbackRelativePath ? new URL(fallbackRelativePath, scopeHref).href : null;
  const canonicalUrl = stripCacheBustKey(request.url);
  const cache = await caches.open(SHELL_CACHE);

  try {
    let fetchReq;
    try {
      fetchReq = new Request(request.url, { cache: 'no-store', credentials: 'same-origin' });
    } catch {
      fetchReq = request;
    }
    const response = await fetch(fetchReq);
    if (await isCacheableHtmlResponse(response)) {
      cache.put(canonicalUrl, response.clone()).catch(() => {});
      if (fallbackUrl) {
        cache.put(fallbackUrl, response.clone()).catch(() => {});
      }
      return response;
    }

    // Server returned an error (e.g. 404/500) or uncompiled HTML: do NOT cache and do NOT fall back to invalid HTML.
    return response;
  } catch {
    const validCached = await getValidCachedHtml(cache, [canonicalUrl, request, fallbackUrl]);
    if (validCached) return validCached;

    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="background:#020617;color:#e2e8f0;font-family:sans-serif;padding:24px;"><h2>離線模式（暫無有效快取頁面）</h2><p>請連線一次以取得最新已編譯程式後，再離線開啟。</p></body>',
      {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      },
    );
  }
}

async function networkFirstAsset(request) {
  const canonicalUrl = stripCacheBustKey(request.url);
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (isCacheableAssetResponse(request.url, response, false)) {
      cache.put(canonicalUrl, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = (await caches.match(canonicalUrl)) || (await caches.match(request));
    if (cached) return cached;
    return new Response('Offline: resource not cached', {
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
    });
  }
}

async function cacheFirst(request, isCdn) {
  const canonicalUrl = isCdn ? request.url : stripCacheBustKey(request.url);
  const cached = (await caches.match(canonicalUrl)) || (await caches.match(request));
  if (cached) return cached;

  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (isCacheableAssetResponse(request.url, response, isCdn)) {
      cache.put(canonicalUrl, response.clone()).catch(() => {});
    }
    return response;
  } catch {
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
  const { scopePath } = getScopeInfo();

  if (sameOrigin && !url.pathname.startsWith(scopePath)) {
    return;
  }

  const relPath = sameOrigin ? url.pathname.slice(scopePath.length) : '';

  // Skip Vite dev HMR / ping / module endpoints so dev server never stalls or serves stale modules
  if (
    sameOrigin &&
    (relPath.startsWith('@vite') ||
      relPath.startsWith('__vite') ||
      relPath.startsWith('@fs/') ||
      relPath.startsWith('@id/') ||
      relPath.startsWith('node_modules/') ||
      relPath.startsWith('src/'))
  ) {
    return;
  }

  // Navigation requests (app shell & standalone HTML)
  if (req.mode === 'navigate' || (sameOrigin && (relPath === '' || relPath.endsWith('.html')))) {
    const fallbackRel = relPath.endsWith('csdi-3d-viewer.html')
      ? 'csdi-3d-viewer.html'
      : 'index.html';
    event.respondWith(networkFirstHtml(req, fallbackRel));
    return;
  }

  // Manifest, icons, hashed assets/*, images, fonts (same-origin static assets)
  if (
    sameOrigin &&
    (relPath === 'manifest.webmanifest' ||
      relPath.startsWith('assets/') ||
      /\.(?:svg|png|jpg|jpeg|webp|woff2?|ico)$/i.test(relPath))
  ) {
    event.respondWith(cacheFirst(req, false));
    return;
  }

  // Other same-origin JS/CSS/MJS (network-first with offline cache fallback)
  if (sameOrigin && /\.(?:js|mjs|css)$/i.test(relPath)) {
    event.respondWith(networkFirstAsset(req));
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

  if (data.type === 'FORCE_REFRESH') {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        await self.skipWaiting();
        await self.clients.claim();
        const payload = { refreshed: true, clearedCaches: keys.length };
        if (port) port.postMessage(payload);
        else if (event.source) event.source.postMessage({ type: 'FORCE_REFRESH_DONE', ...payload });
      })(),
    );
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
          scope: getScopeInfo().scopePath,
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
