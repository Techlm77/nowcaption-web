// NowCaption Web: the engine worker (one per language) and its messages.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- the engine worker: one per language ------------------------------------------------------------
let worker = null;
let engineState = 'starting';   // need-download | loading | ready | error
let engineWaiters = [];
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';

function startWorker() {
  const w = new Worker('engine-worker.js');
  worker = w;
  engineState = 'starting';
  els.message.hidden = true;
  // an old language's worker still hands over the lines it finishes (see changeLanguage)
  w.onmessage = (e) => { if (w === worker || e.data.type === 'line') onEngineMessage(e.data); };
  w.onerror = (e) => { if (w === worker) showMessage('The speech engine stopped: ' + (e.message || 'unknown error')); };
  w.postMessage({type: 'fixes', list: settings.fixes});
  w.postMessage({type: 'init', lang: settings.lang, download: false});  // loads at once if downloaded before
}

function onEngineMessage(m) {
  if (m.type === 'status') {
    engineState = m.state;
    const name = langName(m.lang);
    if (m.state === 'need-download') {
      els.placeholderNote.textContent = 'The first start in ' + name + ' downloads its speech model (' + mb(m.bytes) + ') once. After that it works offline.';
      if (downloadedLangs.delete(m.lang)) renderLanguages();
    } else if (m.state === 'loading') {
      els.placeholderNote.textContent = '';
      setStatus('Loading the ' + name + ' speech model…');
    } else if (m.state === 'ready') {
      els.progress.hidden = true;
      els.placeholderNote.textContent = '';
      els.engineText.textContent = name + (m.punctuation || m.lang !== 'en' ? '' : ' (no punctuation)') + ' · runs on this device';
      setStatus(running ? listeningText() : 'Ready');
      if (!downloadedLangs.has(m.lang)) { downloadedLangs.add(m.lang); renderLanguages(); }
      engineWaiters.forEach(f => f.resolve());
      engineWaiters = [];
      if (!running && !starting) setStartButtons();
    } else if (m.state === 'error') {
      showMessage('The speech engine could not start: ' + m.message);
      engineWaiters.forEach(f => f.reject(new Error(m.message)));
      engineWaiters = [];
      if (!running && !starting) setStartButtons();
    }
  } else if (m.type === 'progress') {
    els.progress.hidden = false;
    if (!running) setStartButtons(t('Downloading… {pct}%', {pct: Math.floor(m.total ? 100 * m.loaded / m.total : 0)}), true);
    els.progressFill.style.width = (m.total ? 100 * m.loaded / m.total : 0).toFixed(1) + '%';
    els.progressText.textContent = 'Downloading the ' + langName() + ' speech model: ' + mb(m.loaded) + ' of ' + mb(m.total);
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
    els.cpuText.textContent = 'Speech engine: ' + Math.max(1, Math.round(m.load * 100)) + '% of one CPU core';
  }
}

// The language was just chosen: download (or load) its model now, before Start, so no words are lost to
// the download once people speak. Start waits, greyed out with the progress, until it is ready.
function prepareLanguage() {
  if (engineState === 'ready' || engineState === 'loading') return;
  if (!running && !starting) setStartButtons(t('Preparing…'), true);  // greyed out at once, before the first progress
  engineReady().catch(() => { /* shown by the status message */ });
}

function engineReady() {
  if (engineState === 'ready') return Promise.resolve();
  return new Promise((resolve, reject) => {
    engineWaiters.push({resolve, reject});
    if (engineState !== 'loading') worker.postMessage({type: 'init', lang: settings.lang, download: true});
  });
}
