// NowCaption Web: keeps the page and the speech engine on this computer, so it opens and works
// without a connection. The model files are kept by the engine worker in their own cache.
const SHELL = 'nowcaption-shell-v28';
const FILES = ['./', 'index.html', 'app.css', 'js/i18n.js', 'js/dom.js', 'js/settings.js', 'js/sizing.js', 'js/panels.js', 'js/wordfixes.js', 'js/trace.js', 'js/languages.js', 'js/engine.js', 'js/captions.js', 'js/sources.js', 'js/session.js', 'js/windows.js', 'js/keys.js', 'js/install.js', 'js/main.js', 'words.js', 'steady.js', 'captioner.js', 'engine-worker.js', 'capture-worklet.js',
  'models/catalogue.json',
  // the interface's words in each language (js/i18n.js fetches the visitor's)
  ...['cs', 'da', 'de', 'el', 'es', 'fi', 'fr', 'hu', 'it', 'nl', 'pl', 'pt', 'ro', 'ru', 'sv', 'uk', 'zh-Hans'].map(c => 'i18n/' + c + '.json'),
  'manifest.webmanifest', 'fonts/atkinson-next-latin.woff2', 'fonts/atkinson-next-latin-ext.woff2', 'fonts/nowcaption-devanagari.woff2', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'privacy.html', 'privacy.css',
  'js/subtitles.js', 'js/wordlist-files.js',
  'js/device.js', 'js/direction.js',
  // the profanity filter and its lists (the engine worker fetches the language's when the filter is on)
  'profanity.js', 'profanity/left-out.txt',
  ...['cs', 'da', 'de', 'en', 'es', 'fa', 'fi', 'fr', 'hu', 'it', 'nl', 'pl', 'pt', 'ru', 'sv'].map(c => 'profanity/' + c + '.txt'),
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

// The page's own files and the list of languages: from the network when it answers (so updates arrive),
// else from the cache. The model files are left to the engine worker's cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const model = url.pathname.includes('/models/') && !url.pathname.endsWith('/models/catalogue.json');
  if (e.request.method !== 'GET' || url.origin !== location.origin || model) return;
  // no-cache: ask the server every time (a 304 costs nothing), so a new version shows on the next load
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => {
    if (r.ok) {
      const copy = r.clone();  // before the page reads the body: a clone made later fails ("body already used")
      caches.open(SHELL).then(c => c.put(e.request, copy));
    }
    return r;
  }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
