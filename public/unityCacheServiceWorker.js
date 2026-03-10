// ServiceWorker.js
const CACHE_NAME = 'unity-webgl-cache-v4';
const UNITY_EXTS = ['.data', '.wasm', '.framework.js', '.loader.js'];
const STATIC_EXTS = ['.css', '.js', '.png', '.ico', '.webmanifest'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => (k !== CACHE_NAME ? caches.delete(k) : null)));
    await self.clients.claim();
  })());
});

// Cache-first for Unity + static assets; bypass Range requests (let the network handle them).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only handle same-origin
  if (url.origin !== self.location.origin) return;

  // Ignore Range requests (Unity/Chrome may request ranges for .data/.wasm)
  if (req.headers.has('range')) return;

  const isUnityBuildAsset =
    url.pathname.startsWith(self.registration.scope.replace(self.location.origin, '')) &&
    (
      url.pathname.endsWith('/Build/unitywasm.data') ||
      url.pathname.endsWith('/Build/unitywasm.wasm') ||
      url.pathname.endsWith('/Build/unitywasm.framework.js') ||
      url.pathname.endsWith('/Build/unitywasm.loader.js')
    );

  const isStatic =
    STATIC_EXTS.some(ext => url.pathname.endsWith(ext)) ||
    url.pathname.startsWith('/TemplateData/');

  if (!(isUnityBuildAsset || isStatic)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: false });
    if (cached) return cached;

    try {
      const resp = await fetch(req, { credentials: 'same-origin' });
      if (resp && (resp.ok || resp.type === 'opaque')) {
        // Avoid caching error responses
        cache.put(req, resp.clone());
      }
      return resp;
    } catch {
      return new Response('Offline and asset not cached.', { status: 503 });
    }
  })());
});