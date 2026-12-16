// NowCaption Web: the engine worker (one per language) and its messages.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- the engine worker: one per language ------------------------------------------------------------
let worker = null;
let engineState = 'starting';   // need-download | loading | ready | error
let engineWaiters = [];
let lastEngineStatus = null;    // shown again when the interface language changes (main.js showTexts)
// A size in MB, written the interface language's way (1,5 MB in German)
function mb(n) {
  const digits = n < 10485760 ? 1 : 0;
  return t('{size} MB', {size: (n / 1048576).toLocaleString(uiLang, {minimumFractionDigits: digits, maximumFractionDigits: digits})});
}

function startWorker() {
  const w = new Worker('engine-worker.js');
  worker = w;
  engineState = 'starting';
  lastEngineStatus = null;
  els.message.hidden = true;
  // an old language's worker still hands over the lines it finishes (see changeLanguage)
  w.onmessage = (e) => { if (w === worker || e.data.type === 'line') onEngineMessage(e.data); };
  w.onerror = (e) => { if (w === worker) showMessage(t('The speech engine stopped: {error}', {error: e.message || t('unknown error')})); };
  w.postMessage({type: 'fixes', list: settings.fixes});
  w.postMessage({type: 'profanity', mode: settings.profanity});
  w.postMessage({type: 'init', lang: settings.lang, download: false});  // loads at once if downloaded before
}

function onEngineMessage(m) {
  if (m.type === 'status') {
    engineState = m.state;
    lastEngineStatus = m;
    const name = langName(m.lang);
    if (m.state === 'need-download') {
      neededDownload = true;  // not in the cache (a model read from it also sends progress)
      els.placeholderNote.textContent = t('The first start in {language} downloads its speech model ({size}) once. After that it works offline.', {language: name, size: mb(m.bytes)});
      if (downloadedLangs.delete(m.lang)) renderLanguages();
    } else if (m.state === 'loading') {
      els.placeholderNote.textContent = '';
      setStatus(t('Loading the {language} speech model…', {language: name}));
    } else if (m.state === 'ready') {
      els.progress.hidden = true;
      els.placeholderNote.textContent = '';
      els.engineText.textContent = m.punctuation || m.lang !== 'en' ? t('{language} · runs on this device', {language: name})
        : t('{language} (no punctuation) · runs on this device', {language: name});
      setStatus(running ? listeningText() : t('Ready'));
      if (!downloadedLangs.has(m.lang)) { downloadedLangs.add(m.lang); renderLanguages(); }
      if (neededDownload) { neededDownload = false; keepModels(); }  // a model was just downloaded: keep it
      engineWaiters.forEach(f => f.resolve());
      engineWaiters = [];
      if (!running && !starting) setStartButtons();
    } else if (m.state === 'error') {
      showMessage(t('The speech engine could not start: {error}', {error: m.message}));
      engineWaiters.forEach(f => f.reject(new Error(m.message)));
      engineWaiters = [];
      if (!running && !starting) setStartButtons();
    }
  } else if (m.type === 'progress') {
    els.progress.hidden = false;
    if (!running) setStartButtons(t('Downloading… {pct}%', {pct: Math.floor(m.total ? 100 * m.loaded / m.total : 0)}), true);
    els.progressFill.style.width = (m.total ? 100 * m.loaded / m.total : 0).toFixed(1) + '%';
    els.progressText.textContent = t('Downloading the {language} speech model: {done} of {total}', {language: langName(), done: mb(m.loaded), total: mb(m.total)});
  } else if (m.type === 'caption') {
    // every word so far: the finished lines' and the live passage's (the settled text on screen is only the last 60 lines)
    if (trace) trace.captions.push({t: performance.now(), words: trace.lineWords + (m.live + ' ' + m.growing).split(/\s+/).filter(Boolean).length});
    renderCaption(m);
  } else if (m.type === 'line') {
    if (trace) trace.lineWords += m.text.split(/\s+/).filter(Boolean).length;
    lines.push({time: m.time, text: m.text});
    if (!els.transcriptPanel.hidden) renderTranscript();
  } else if (m.type === 'stats') {
    if (trace) trace.load.push(m.load);
    els.cpuText.textContent = t('Speech engine: {pct}% of one CPU core', {pct: Math.max(1, Math.round(m.load * 100))});
  }
}

// The language was just chosen: download (or load) its model now, before Start, so no words are lost to
// the download once people speak. Start waits, greyed out with the progress, until it is ready.
function prepareLanguage() {
  if (engineState === 'ready' || engineState === 'loading') return;
  if (!running && !starting) setStartButtons(t('Preparing…'), true);  // greyed out at once, before the first progress
  engineReady().catch(() => { /* shown by the status message */ });
}

// ---- keeping the models: a browser may clear a site's storage when the device runs short of space, but not
// once the site's storage is persistent. Asked when a model has downloaded or captions start, once a visit
// (Chrome and Safari decide by themselves, Firefox asks the person). Granted: nothing shows. Refused: one
// line under the languages in Display settings.
let neededDownload = false, keepAsked = false, keepRefused = false;
async function keepModels() {
  const storage = navigator.storage;
  if (!storage || !storage.persist || !downloadedLangs.size) return;
  try {
    const kept = storage.persisted ? await storage.persisted() : false;
    if (kept) keepRefused = false;
    else if (!keepAsked) {
      keepAsked = true;
      keepRefused = !(await storage.persist());
    }
    $('keepNote').hidden = !keepRefused;
  } catch (e) { /* not in this browser: nothing to say */ }
}

function engineReady() {
  if (engineState === 'ready') return Promise.resolve();
  return new Promise((resolve, reject) => {
    engineWaiters.push({resolve, reject});
    if (engineState !== 'loading') worker.postMessage({type: 'init', lang: settings.lang, download: true});
  });
}
