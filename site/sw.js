// NowCaption Web: keeps the page and the speech engine on this computer, so it opens and works
// without a connection. The model files are kept by the engine worker in their own cache.
const SHELL = 'nowcaption-shell-v2';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'captioner.js', 'engine-worker.js', 'capture-worklet.js',
  'manifest.webmanifest', 'fonts/atkinson-next-latin.woff2', 'fonts/atkinson-next-latin-ext.woff2', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'engine/sherpa-onnx-wasm-nowcaption.js', 'engine/sherpa-onnx-wasm-nowcaption.wasm',
  'engine/sherpa-onnx-asr.js', 'engine/sherpa-onnx-punct.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('nowcaption-shell-') && k !== SHELL).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

// The page's own files: from the network when it answers (so updates arrive), else from the cache.
// The model files are left to the engine worker's cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/models/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) caches.open(SHELL).then(c => c.put(e.request, r.clone()));
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
