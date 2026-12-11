// Yomu offline helper (service worker).
// It keeps a copy of the app on your phone so Yomu still opens with no internet.
// It never touches your saved cards (those live in the app itself) or your Apps Script calls.

const CACHE = 'yomu-app-v1';

// What gets saved for offline: the app page and the Anki exporter it loads.
const APP_FILES = [
  './',
  './index.html',
  'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-wasm.js',
  'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-wasm.wasm'
];

// 1. First visit: save the app files. One file failing doesn't stop the rest.
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(APP_FILES.map(url => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

// 2. Take over right away, and clear out copies from older versions of this file.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 3. Every time the app asks for a file:
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);

  // Leave these alone: Apps Script / Gemini calls (not GET) and the app's own update check.
  if (req.method !== 'GET' || url.searchParams.has('check')) return;

  // The app page: try the internet first so you always get the newest version,
  // and fall back to the saved copy when you're offline (or the internet takes over 4 seconds).
  if (req.mode === 'navigate' || (url.origin === location.origin && url.pathname.endsWith('.html'))) {
    event.respondWith(networkFirst(req));
    return;
  }

  // Fonts and the Anki exporter barely change: use the saved copy, and save it the first time.
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) || url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith(cacheFirst(req));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, fail) => setTimeout(() => fail(new Error('slow')), 4000))
    ]);
    if (res && res.ok) cache.put('./index.html', res.clone());
    return res;
  } catch (e) {
    return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  } catch (e) {
    return Response.error();
  }
}
