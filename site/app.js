// NowCaption Web: the page. Sound comes from the microphone, or from a shared tab or the whole
// computer (getDisplayMedia); an AudioWorklet hands it to the engine worker (engine-worker.js),
// which recognises it on this computer and sends back the captions.
'use strict';

const $ = (id) => document.getElementById(id);
const els = {
  body: document.body, bar: $('bar'), stage: $('stage'),
  state: $('state'), stateText: $('stateText'), meterFill: $('meterFill'),
  fullBtn: $('fullBtn'), floatBtn: $('floatBtn'), screenBtn: $('screenBtn'), transcriptBtn: $('transcriptBtn'), wordsBtn: $('wordsBtn'),
  settingsBtn: $('settingsBtn'), installBtn: $('installBtn'), startBtn: $('startBtn'), bigStartBtn: $('bigStartBtn'),
  captionBox: $('captionBox'), capSettled: $('capSettled'), capLive: $('capLive'), capGrowing: $('capGrowing'),
  welcome: $('welcome'), waiting: $('waiting'), srcMic: $('srcMic'), srcShare: $('srcShare'),
  micChoice: $('micChoice'), micSelect: $('micSelect'), langSelects: [$('langSelect2')],
  langStep: $('langStep'), langGrid: $('langGrid'), langChipName: $('langChipName'), langChange: $('langChange'),
  captionText: $('captionText'), langList: $('langList'), langsEmpty: $('langsEmpty'),
  placeholderNote: $('placeholderNote'), message: $('message'),
  progress: $('progress'), progressFill: $('progressFill'), progressText: $('progressText'),
  transcriptPanel: $('transcriptPanel'), transcriptList: $('transcriptList'), transcriptEmpty: $('transcriptEmpty'),
  copyBtn: $('copyBtn'), saveBtn: $('saveBtn'), clearBtn: $('clearBtn'),
  wordsPanel: $('wordsPanel'), wordForm: $('wordForm'), heardInput: $('heardInput'), writeInput: $('writeInput'),
  wordList: $('wordList'), wordsEmpty: $('wordsEmpty'),
  settingsPanel: $('settingsPanel'), fillInput: $('fillInput'), sizeInput: $('sizeInput'), sizeOut: $('sizeOut'),
  linesInput: $('linesInput'), linesOut: $('linesOut'), themeChoices: $('themeChoices'), fontChoices: $('fontChoices'),
  boldInput: $('boldInput'), centreInput: $('centreInput'), upperInput: $('upperInput'), dimInput: $('dimInput'),
  awakeInput: $('awakeInput'),
  statusText: $('statusText'), cpuText: $('cpuText'), engineText: $('engineText'),
};

// ---- settings -------------------------------------------------------------------------------------
const DEFAULTS = {textSize: 4, fill: true, lines: 3, theme: 'dark', font: 'legible', bold: false, centre: false,
                  upper: false, dim: true, awake: true, source: 'mic', micId: '', fixes: [], lang: 'en'};
const settings = Object.assign({}, DEFAULTS);
try { Object.assign(settings, JSON.parse(localStorage.getItem('nowcaption-web') || '{}')); } catch (e) { /* none */ }
if (!Array.isArray(settings.fixes)) settings.fixes = [];
function saveSettings() {
  try { localStorage.setItem('nowcaption-web', JSON.stringify(settings)); } catch (e) { /* private window */ }
}

function applySettings(doc = document) {
  const root = doc.documentElement, set = (k, v) => root.style.setProperty(k, v);
  set('--cap-weight', settings.bold ? 800 : 600);
  set('--cap-align', settings.centre ? 'center' : 'left');
  set('--cap-transform', settings.upper ? 'uppercase' : 'none');
  set('--cap-older', settings.dim ? .6 : 1);
  set('--cap-font', settings.font === 'system' ? 'var(--sys-font)' : 'var(--ui-font)');
  if (settings.theme === 'dark') delete root.dataset.theme; else root.dataset.theme = settings.theme;
}

function showSettings() {
  els.sizeInput.value = settings.textSize;
  els.sizeOut.textContent = SIZE_NAMES[settings.textSize] || '';
  els.fillInput.checked = settings.fill;
  els.linesInput.value = settings.lines;
  els.linesInput.disabled = settings.fill;
  els.linesOut.textContent = settings.fill ? 'as many as fit' : settings.lines;
  for (const b of els.themeChoices.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme));
  for (const b of els.fontChoices.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.font === settings.font));
  els.boldInput.checked = settings.bold;
  els.centreInput.checked = settings.centre;
  els.upperInput.checked = settings.upper;
  els.dimInput.checked = settings.dim;
  els.awakeInput.checked = settings.awake;
}

function changeSetting(key, value) {
  settings[key] = value;
  saveSettings();
  applySettings();
  for (const m of mirrors) if (!m.win.closed) applySettings(m.win.document);
  showSettings();
  fitAll();
  if (key === 'awake') keepAwake(running && value);
}

els.sizeInput.addEventListener('input', () => changeSetting('textSize', +els.sizeInput.value));
els.fillInput.addEventListener('change', () => changeSetting('fill', els.fillInput.checked));
els.linesInput.addEventListener('input', () => changeSetting('lines', +els.linesInput.value));
els.themeChoices.addEventListener('click', (e) => { const b = e.target.closest('[data-theme]'); if (b) changeSetting('theme', b.dataset.theme); });
els.fontChoices.addEventListener('click', (e) => { const b = e.target.closest('[data-font]'); if (b) changeSetting('font', b.dataset.font); });
els.boldInput.addEventListener('change', () => changeSetting('bold', els.boldInput.checked));
els.centreInput.addEventListener('change', () => changeSetting('centre', els.centreInput.checked));
els.upperInput.addEventListener('change', () => changeSetting('upper', els.upperInput.checked));
els.dimInput.addEventListener('change', () => changeSetting('dim', els.dimInput.checked));
els.awakeInput.addEventListener('change', () => changeSetting('awake', els.awakeInput.checked));

// ---- caption size: from the Size setting and the screen; the window decides how much fits -----------
// The letters keep their size when a window is resized: a wider window holds more words a line, a taller
// one more lines. The size is a share of the height of the screen the window is on, so a projector shows
// bigger letters than a laptop at the same setting. Only a window too small for two lines (or the chosen
// number) makes them smaller, and a very narrow one keeps at least about twelve letters a line.
const SIZE_NAMES = ['Smallest', 'Smaller', 'Small', 'Medium-small', 'Medium', 'Medium-large', 'Large', 'Larger', 'Largest'];
const SIZE_SHARE = [0.025, 0.03, 0.035, 0.042, 0.05, 0.06, 0.07, 0.08, 0.09];  // of the screen's height
const LETTER_EM = 0.53;  // the average letter's width, in em, of the caption lettering
const fitted = new Set();

function fitCaptions(box) {
  const text = box.querySelector('.caption-text');
  if (!text) return;
  const view = box.ownerDocument.defaultView;
  const style = view.getComputedStyle(box);
  const w = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const h = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  if (w <= 0 || h <= 0) return;
  const lh = 1.22;
  const small = view.matchMedia('(pointer: coarse)').matches ? 22 : 14;
  const screenH = (view.screen && view.screen.height) || view.innerHeight;
  let size = screenH * (SIZE_SHARE[settings.textSize] || 0.05);
  size = Math.min(size, h / ((settings.fill ? 2 : settings.lines) * lh));  // two lines (or the chosen ones) fit
  size = Math.min(size, w / (12 * LETTER_EM));                             // about twelve letters a line at least
  size = Math.max(small, Math.min(size, 220));
  box.style.setProperty('--cap-size', size.toFixed(1) + 'px');
  // The height of one line as this browser lays it out (Firefox rounds line boxes, so 1.22 × the size is
  // not always exact): the captions then show only whole lines, never a sliver of the one above.
  let probe = text.querySelector('.cap-probe');
  if (!probe) {
    probe = box.ownerDocument.createElement('div');
    probe.className = 'cap-probe';
    probe.setAttribute('aria-hidden', 'true');
    probe.textContent = 'Hg';
    text.append(probe);
  }
  const line = probe.getBoundingClientRect().height || size * lh;
  const lines = settings.fill ? Math.max(1, Math.floor(h / line)) : settings.lines;
  box.style.setProperty('--cap-lines', lines);
  box.style.setProperty('--cap-maxh', Math.max(line, lines * line - 1).toFixed(2) + 'px');
}

function watchCaptions(box) {
  const view = box.ownerDocument.defaultView;
  const observer = new view.ResizeObserver(() => fitCaptions(box));
  observer.observe(box);
  fitted.add(box);
  fitCaptions(box);
  view.addEventListener('pagehide', () => { observer.disconnect(); fitted.delete(box); });
}

function fitAll() { for (const box of fitted) fitCaptions(box); }

// ---- side panels ----------------------------------------------------------------------------------
const PANELS = [[els.transcriptPanel, els.transcriptBtn], [els.wordsPanel, els.wordsBtn], [els.settingsPanel, els.settingsBtn]];
function togglePanel(panel, open) {
  open = open === undefined ? !!panel && panel.hidden : open;
  for (const [p, b] of PANELS) {
    const show = p === panel && open;
    p.hidden = !show;
    b.setAttribute('aria-expanded', String(show));
  }
  if (panel === els.transcriptPanel && open) renderTranscript();
}
for (const [p, b] of PANELS) b.addEventListener('click', () => togglePanel(p));
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => togglePanel(null, false));

// ---- word fixes -----------------------------------------------------------------------------------
function renderWords() {
  els.wordList.textContent = '';
  settings.fixes.forEach(([heard, write], i) => {
    const li = document.createElement('li');
    if (heard) {
      const h = document.createElement('span'); h.className = 'heard'; h.textContent = heard;
      const a = document.createElement('span'); a.className = 'arrow'; a.textContent = '→';
      li.append(h, a);
    }
    const w = document.createElement('span'); w.className = 'write'; w.textContent = write;
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×';
    x.setAttribute('aria-label', 'Remove ' + write);
    x.addEventListener('click', () => { settings.fixes.splice(i, 1); wordsChanged(); });
    li.append(w, x);
    els.wordList.append(li);
  });
  els.wordsEmpty.hidden = settings.fixes.length > 0;
}
function wordsChanged() {
  saveSettings();
  renderWords();
  if (worker) worker.postMessage({type: 'fixes', list: settings.fixes});
}
els.wordForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const heard = els.heardInput.value.trim(), write = els.writeInput.value.trim();
  if (!write) return;
  settings.fixes = settings.fixes.filter(([h, w]) => !(h.toLowerCase() === heard.toLowerCase() && (heard || w.toLowerCase() === write.toLowerCase())));
  settings.fixes.push([heard, write]);
  els.heardInput.value = els.writeInput.value = '';
  els.heardInput.focus();
  wordsChanged();
});

// ---- test hooks (?trace=1: the times of caption updates and the engine's load, for test/longrun.mjs) ----
const query = new URLSearchParams(location.search);
const trace = query.get('trace') === '1' ? {captions: [], load: [], lineWords: 0} : null;
if (trace) window.__trace = trace;

// ---- languages: models/catalogue.json (make-models-json.py) -----------------------------------------
let languages = [];            // the catalogue's languages, English first
const downloadedLangs = new Set();  // codes of the languages whose model is in this browser's cache

function langEntry(code = settings.lang) { return languages.find(l => l.code === code) || null; }
function langName(code = settings.lang) { const l = langEntry(code); return l ? l.name : (code === 'en' ? 'English' : code); }
// "Spanish (Español)": the English name, then the language's own (as the desktop app names it)
function langTitle(l) {
  if (!l.native || l.native === l.name) return l.name;
  const name = l.name.endsWith(')') && l.name.includes(' (') ? l.name.slice(0, l.name.indexOf(' (')) : l.name;
  return name + ' (' + l.native + ')';
}
const HTML_LANG = {zh: 'zh-Hans'};  // for the right glyphs and screen readers

async function loadLanguages() {
  try {
    const r = await fetch('models/catalogue.json', {cache: 'no-cache'});
    if (!r.ok) throw new Error(r.status);
    languages = (await r.json()).languages || [];
  } catch (e) {
    languages = [];
  }
  await checkDownloaded();
  if (!langEntry() && languages.length) changeLanguage('en');
  renderLanguages();
  if (!settings.langChosen && languages.length > 1 && !running) showLanguageStep(true);  // a first visit
}

async function checkDownloaded() {
  downloadedLangs.clear();
  if (!window.caches) return;
  for (const l of languages) {
    try {
      if ((await caches.has(l.cache)) && (await (await caches.open(l.cache)).match('model-files/complete'))) downloadedLangs.add(l.code);
    } catch (e) { /* no storage here */ }
  }
}

function renderLanguages() {
  for (const sel of els.langSelects) {  // on the welcome card, and in Display settings
    sel.textContent = '';
    for (const l of languages)
      sel.append(new Option(langTitle(l) + (downloadedLangs.has(l.code) ? '' : ' · ' + mb(l.bytes) + ' download'), l.code));
    if (!languages.length) sel.append(new Option('English', 'en'));
    sel.value = settings.lang;
  }
  renderLanguageGrid();
  const current = langEntry();
  els.langChipName.textContent = current ? (current.native || current.name) + (current.native && current.native !== current.name ? ' · ' + current.name.replace(/ \(.*\)$/, '') : '') : 'English';
  const lang = HTML_LANG[settings.lang] || settings.lang;
  els.captionText.lang = lang;
  els.transcriptList.lang = lang;
  // Display settings: the languages kept on this computer, each can be removed to free the space
  els.langList.textContent = '';
  for (const l of languages) {
    if (!downloadedLangs.has(l.code)) continue;
    const li = document.createElement('li');
    const name = document.createElement('span'); name.className = 'write'; name.textContent = langTitle(l);
    const size = document.createElement('span'); size.className = 'heard'; size.textContent = mb(l.bytes);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Remove';
    x.setAttribute('aria-label', 'Remove ' + l.name + ' from this device');
    x.addEventListener('click', () => removeLanguage(l));
    li.append(name, size, x);
    els.langList.append(li);
  }
  els.langsEmpty.hidden = els.langList.children.length > 0;
}

// The first screen of a first visit: every language as a tile, in its own name, A to Z by its English name;
// the browser's own language is marked. Chosen once; "Change" on the start card (or Display settings) brings the tiles back.
function browserLanguage() {
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    const code = String(tag).toLowerCase().split('-')[0];
    const alias = {nb: 'no', nn: 'no', cmn: 'zh'}[code] || code;
    if (languages.some(l => l.code === alias)) return alias;
  }
  return 'en';
}

function renderLanguageGrid() {
  const grid = els.langGrid;
  grid.textContent = '';
  const suggested = browserLanguage();
  const order = [...languages].sort((a, b) => a.name.localeCompare(b.name, 'en'));  // A to Z by English name
  for (const l of order) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lang-tile';
    b.setAttribute('role', 'listitem');
    if (l.code === settings.lang) b.setAttribute('aria-current', 'true');
    const native = document.createElement('span');
    native.className = 'native';
    native.textContent = l.native || l.name;
    native.lang = HTML_LANG[l.code] || l.code;
    const english = document.createElement('span');
    english.className = 'english';
    english.textContent = l.native && l.native !== l.name ? l.name : '';
    const note = document.createElement('span');
    note.className = 'note';
    note.textContent = l.code === suggested && l.code !== 'en' ? 'Your browser’s language' :
      downloadedLangs.has(l.code) ? 'Ready on this device' : mb(l.bytes) + ' download';
    b.append(native, english, note);
    b.addEventListener('click', () => {
      settings.langChosen = true;
      saveSettings();
      showLanguageStep(false);
      changeLanguage(l.code);
    });
    grid.append(b);
  }
}

function showLanguageStep(show) {
  els.langStep.hidden = !show;
  els.welcome.hidden = show;
  cycleTitle(show);
}

// The heading says "Choose a language" in each language in turn, fading from one to the next, in the
// tiles' order (A to Z by English name: Chinese, Czech, Danish, Dutch, English, ...).
const CHOOSE = [['zh-Hans', '选择语言'], ['cs', 'Vyberte jazyk'], ['da', 'Vælg sprog'],
  ['nl', 'Kies een taal'], ['en', 'Choose a language'], ['fi', 'Valitse kieli'], ['fr', 'Choisissez une langue'], ['de', 'Sprache auswählen'],
  ['el', 'Επιλέξτε γλώσσα'], ['hu', 'Válasszon nyelvet'], ['it', 'Seleziona una lingua'], ['pl', 'Wybierz język'],
  ['pt', 'Selecione um idioma'], ['ro', 'Selectați limba'], ['ru', 'Выберите язык'], ['es', 'Elige un idioma'],
  ['sv', 'Välj språk'], ['uk', 'Виберіть мову']];
let titleTimer = null, titleAt = 0, titleBusy = false;
// Fade out, change the words, fade in: each step waits for the one before (Web Animations), so the new
// words always fade in rather than appearing at once.
async function nextTitle(span) {
  if (titleBusy) return;
  titleBusy = true;
  try {
    const ease = {duration: 450, easing: 'ease-in-out', fill: 'forwards'};
    await span.animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'translateY(-6px)'}], ease).finished;
    titleAt = (titleAt + 1) % CHOOSE.length;
    span.lang = CHOOSE[titleAt][0];
    span.textContent = CHOOSE[titleAt][1];
    await span.animate([{opacity: 0, transform: 'translateY(6px)'}, {opacity: 1, transform: 'none'}], ease).finished;
  } catch (e) { /* the page went away mid-fade */ }
  titleBusy = false;
}
function cycleTitle(on) {
  clearInterval(titleTimer);
  const span = $('langTitle');
  if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches || !span.animate) return;
  titleTimer = setInterval(() => nextTitle(span), 3000);
}

els.langChange.addEventListener('click', () => showLanguageStep(true));

// The model in use stays loaded until the page closes or the language changes; then it downloads again.
async function removeLanguage(l) {
  try { await caches.delete(l.cache); } catch (e) { /* gone already */ }
  await checkDownloaded();
  renderLanguages();
}

// Another language: a new engine worker, so the old model's memory goes with the old one. The words still
// being spoken in the old language are finished first, so the transcript keeps them.
async function changeLanguage(code) {
  if (code === settings.lang && worker) return;
  if (running) stop();
  settings.lang = code;
  saveSettings();
  renderLanguages();
  if (worker) {
    const old = worker;
    worker = null;
    old.postMessage({type: 'finish'});
    await new Promise(resolve => {
      const t = setTimeout(resolve, 1000);
      old.addEventListener('message', (e) => { if (e.data.type === 'sync') { clearTimeout(t); resolve(); } });
      old.postMessage({type: 'sync'});
    });
    old.terminate();
    engineWaiters.forEach(f => f.reject(new Error('the language changed')));
    engineWaiters = [];
  }
  startWorker();
}
for (const sel of els.langSelects) sel.addEventListener('change', () => changeLanguage(sel.value));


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
    } else if (m.state === 'error') {
      showMessage('The speech engine could not start: ' + m.message);
      engineWaiters.forEach(f => f.reject(new Error(m.message)));
      engineWaiters = [];
    }
  } else if (m.type === 'progress') {
    els.progress.hidden = false;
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

function engineReady() {
  if (engineState === 'ready') return Promise.resolve();
  return new Promise((resolve, reject) => {
    engineWaiters.push({resolve, reject});
    if (engineState !== 'loading') worker.postMessage({type: 'init', lang: settings.lang, download: true});
  });
}

// ---- captions -------------------------------------------------------------------------------------
let caption = {settled: '', live: '', growing: ''};
const lines = [];  // finished lines {time, text}

function tailText(text, max = 1200) {
  if (text.length <= max) return text;
  const cut = text.indexOf(' ', text.length - max);
  return cut < 0 ? text.slice(-max) : text.slice(cut + 1);
}

// What goes between two parts of the passage: a space, or nothing inside Chinese (the worker's gaps).
function gapText(c, i) { return c.gaps ? c.gaps[i] : ' '; }
function liveText(c) { return c.live + (c.live && c.growing ? gapText(c, 1) : '') + c.growing; }
// The text between the passage's three spans (any view of the captions has them: this page, the windows)
function setGaps(liveSpan, growingSpan, c) {
  for (const [span, i] of [[liveSpan, 0], [growingSpan, 1]]) {
    const t = span.previousSibling;
    if (t && t.nodeType === 3) t.nodeValue = gapText(c, i);
  }
}

function renderCaption(c) {
  caption = c;
  els.capSettled.textContent = tailText(c.settled);
  els.capSettled.classList.toggle('older', !!(c.live || c.growing));  // after Stop nothing is newer: no dimming
  els.capLive.textContent = c.live;
  els.capGrowing.textContent = c.growing;
  setGaps(els.capLive, els.capGrowing, c);
  if (c.settled || c.live || c.growing) els.waiting.hidden = true;
  mirrorCaption(c);
  if (!els.transcriptPanel.hidden) renderTranscriptPending();
}

function clock(t) {
  return new Date(t).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
}

function transcriptItem(time, text, pending) {
  const li = document.createElement('li');
  if (pending) li.className = 'pending';
  const t = document.createElement('time');
  t.textContent = time ? clock(time) : 'now';
  const s = document.createElement('span');
  s.textContent = text;
  li.append(t, s);
  return li;
}

function renderTranscript() {
  els.transcriptList.textContent = '';
  for (const l of lines) els.transcriptList.append(transcriptItem(l.time, l.text));
  renderTranscriptPending();
  els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
}

function renderTranscriptPending() {
  const last = els.transcriptList.lastElementChild;
  if (last && last.classList.contains('pending')) last.remove();
  const now = liveText(caption);
  if (now) els.transcriptList.append(transcriptItem(0, now, true));
  els.transcriptEmpty.hidden = !!(lines.length || now);
}

function transcriptText() {
  const out = lines.map(l => '[' + clock(l.time) + '] ' + l.text);
  const now = liveText(caption);
  if (now) out.push('[' + clock(Date.now()) + '] ' + now);
  return out.join('\n') + '\n';
}

function flash(button, text) {
  const old = button.textContent;
  button.textContent = text;
  setTimeout(() => { button.textContent = old; }, 1500);
}

els.copyBtn.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(transcriptText()); flash(els.copyBtn, 'Copied'); }
  catch (e) { flash(els.copyBtn, 'Copy failed'); }
});
els.saveBtn.addEventListener('click', () => {
  const blob = new Blob([transcriptText()], {type: 'text/plain;charset=utf-8'});
  const a = document.createElement('a');
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  a.download = `captions-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
els.clearBtn.addEventListener('click', () => {
  if (els.clearBtn.dataset.sure !== '1') {  // a second click within 3 s clears
    els.clearBtn.dataset.sure = '1';
    els.clearBtn.textContent = 'Click again to clear';
    setTimeout(() => { els.clearBtn.dataset.sure = ''; els.clearBtn.textContent = 'Clear'; }, 3000);
    return;
  }
  els.clearBtn.dataset.sure = '';
  els.clearBtn.textContent = 'Clear';
  lines.length = 0;
  if (worker) worker.postMessage({type: 'clear'});
  renderCaption({settled: '', live: '', growing: ''});
  if (running) els.waiting.hidden = false;
  renderTranscript();
});

// ---- sound sources --------------------------------------------------------------------------------
function chooseSource(src) {
  settings.source = src;
  saveSettings();
  els.srcMic.setAttribute('aria-checked', String(src === 'mic'));
  els.srcShare.setAttribute('aria-checked', String(src === 'share'));
  els.micChoice.hidden = src !== 'mic';
}
els.srcMic.addEventListener('click', () => chooseSource('mic'));
els.srcShare.addEventListener('click', () => chooseSource('share'));
els.micSelect.addEventListener('change', () => { settings.micId = els.micSelect.value; saveSettings(); });

async function listMics() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const sel = els.micSelect;
  sel.textContent = '';
  sel.append(new Option('Default microphone', ''));
  for (const d of devices) {
    if (d.deviceId === 'default' || d.deviceId === 'communications' || !d.label) continue;
    sel.append(new Option(d.label, d.deviceId));
  }
  sel.value = [...sel.options].some(o => o.value === settings.micId) ? settings.micId : '';
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', listMics);

class UserError extends Error {}

async function openSound() {
  if (!navigator.mediaDevices) throw new UserError('This browser cannot capture sound here. Open the page over https or from this computer.');
  if (settings.source === 'mic') {
    const audio = {echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1};
    if (settings.micId) audio.deviceId = {exact: settings.micId};
    try {
      return await navigator.mediaDevices.getUserMedia({audio});
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new UserError('The browser was not allowed to use the microphone. Allow it (the icon in the address bar), then press Start again.');
      if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') {
        settings.micId = '';
        return navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: true}});
      }
      throw e;
    }
  }
  if (!navigator.mediaDevices.getDisplayMedia) throw new UserError('This browser cannot share computer sound. Use Chrome or Edge, or choose People in the room.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
      systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include',
      windowAudio: 'system', monitorTypeSurfaces: 'include',
    });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new UserError('Sharing was cancelled.');
    throw e;
  }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach(t => t.stop());
    throw new UserError('No sound was shared. Choose a tab and switch on “Also share tab audio”, or on Windows choose ' +
      'the entire screen and switch on “Also share system audio”.');
  }
  stream.getVideoTracks().forEach(t => t.stop());  // only the sound is needed
  return stream;
}

// ---- start and stop -------------------------------------------------------------------------------
let running = false, starting = false;
let sound = null, audioCtx = null, captureNode = null, sourceName = '';

function listeningText() { return 'Listening to ' + sourceName; }

async function start() {
  if (running || starting) return;
  starting = true;
  setStartButtons('Starting…', true);
  els.message.hidden = true;
  try {
    // ask for the sound first: sharing a screen must follow the click at once
    sound = await openSound();
    if (trace) trace.soundAt = performance.now();
    const track = sound.getAudioTracks()[0];
    sourceName = settings.source === 'mic' ? (track.label || 'the microphone') : (track.label ? '“' + track.label + '”' : 'the shared sound');
    track.addEventListener('ended', () => stop('The shared sound has ended.'));
    if (settings.source === 'mic') listMics();
    if (engineState !== 'ready') setStatus('Loading the ' + langName() + ' speech model…');
    await engineReady();
    await openAudio(sound);
    running = true;
    els.body.classList.add('running');
    els.welcome.hidden = true;
    els.langStep.hidden = true;
    els.waiting.hidden = !!(caption.settled || caption.live || caption.growing);
    els.state.hidden = false;
    els.stateText.textContent = listeningText();
    setStatus(listeningText());
    keepAwake(settings.awake);
  } catch (e) {
    closeAudio();
    showMessage(e instanceof UserError ? e.message : 'Could not start: ' + (e.message || e), e instanceof UserError);
  } finally {
    starting = false;
    setStartButtons();
  }
}

function setStartButtons(text, disabled = false) {
  for (const b of [els.startBtn, els.bigStartBtn]) {
    b.textContent = text || (running ? 'Stop' : 'Start captions');
    b.disabled = disabled;
  }
  els.startBtn.classList.toggle('stop', running && !text);
}

async function openAudio(stream) {
  let source;
  try {
    if (query.get('rate') === 'native') throw new Error('test: the worker resamples');
    // the browser resamples to 16 kHz itself where it can (Chrome, Edge)
    audioCtx = new AudioContext({sampleRate: 16000, latencyHint: 'playback'});
    source = audioCtx.createMediaStreamSource(stream);
  } catch (e) {
    if (audioCtx) audioCtx.close();
    audioCtx = new AudioContext({latencyHint: 'playback'});  // the worker resamples instead (Firefox)
    source = audioCtx.createMediaStreamSource(stream);
  }
  await audioCtx.audioWorklet.addModule('capture-worklet.js');
  captureNode = new AudioWorkletNode(audioCtx, 'nowcaption-capture', {numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1]});
  const channel = new MessageChannel();
  worker.postMessage({type: 'audio-port'}, [channel.port2]);
  captureNode.port.postMessage({port: channel.port1}, [channel.port1]);
  captureNode.port.onmessage = (e) => { if (e.data.level !== undefined) meter(e.data.level); };
  const mute = audioCtx.createGain();
  mute.gain.value = 0;  // the node must reach the output to keep running; nothing is heard
  source.connect(captureNode);
  captureNode.connect(mute);
  mute.connect(audioCtx.destination);
  if (audioCtx.state === 'suspended') await audioCtx.resume();
}

function closeAudio() {
  if (captureNode) { captureNode.port.onmessage = null; captureNode.disconnect(); captureNode = null; }
  if (audioCtx) { audioCtx.close(); audioCtx = null; }
  if (sound) { sound.getTracks().forEach(t => t.stop()); sound = null; }
  meter(0);
}

function stop(reason) {
  if (!running) return;
  running = false;
  closeAudio();
  worker.postMessage({type: 'finish'});  // the words being spoken become a finished line
  els.body.classList.remove('running');
  els.state.hidden = true;
  els.waiting.hidden = true;
  els.cpuText.textContent = '';
  setStartButtons();
  setStatus(reason || 'Stopped. Press Start to carry on.');
  keepAwake(false);
  if (!caption.settled && !caption.live && !caption.growing) els.welcome.hidden = false;
}

els.startBtn.addEventListener('click', () => (running ? stop() : start()));
els.bigStartBtn.addEventListener('click', () => start());

function meter(level) {
  const pct = Math.min(100, Math.max(0, (20 * Math.log10(level + 1e-9) + 60) / 60 * 100));
  els.meterFill.style.width = pct.toFixed(0) + '%';
}

function setStatus(text) { els.statusText.textContent = text; }

function showMessage(text, plain) {
  els.langStep.hidden = true;
  els.welcome.hidden = false;
  els.message.hidden = false;
  els.message.classList.toggle('plain', !!plain);
  els.message.textContent = text;
  els.progress.hidden = true;
  setStatus(plain ? 'Not started' : 'Something went wrong');
}

// ---- keep the screen awake while captioning --------------------------------------------------------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { /* not allowed here: fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && running && settings.awake) keepAwake(true);
});

// ---- full screen: only the captions ----------------------------------------------------------------
async function toggleFull() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({navigationUI: 'hide'});
  } catch (e) { setStatus('Full screen is not allowed here.'); }
}
document.addEventListener('fullscreenchange', () => {
  const full = !!document.fullscreenElement;
  els.body.classList.toggle('full', full);
  els.fullBtn.setAttribute('aria-pressed', String(full));
  els.fullBtn.querySelector('span').textContent = full ? 'Exit full screen' : 'Full screen';
  if (full) togglePanel(null, false);
});
els.fullBtn.addEventListener('click', toggleFull);

let barTimer = null, cursorTimer = null;
document.addEventListener('mousemove', (e) => {
  if (!els.body.classList.contains('full')) return;
  els.body.classList.remove('idle-cursor');
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => els.body.classList.add('idle-cursor'), 2500);
  if (e.clientY < 70 || els.bar.contains(e.target)) {
    els.body.classList.add('show-bar');
    clearTimeout(barTimer);
    barTimer = setTimeout(() => { if (!els.bar.matches(':hover')) els.body.classList.remove('show-bar'); }, 2500);
  }
});

// ---- caption windows: Float (a small window above the others) and Second screen (a projector) -----
// Both are captions only, with the same text as this window: the main window keeps its own captions and
// all its buttons. Each is a document of our own, with the site's stylesheet and the display settings.
const mirrors = new Set();  // {win, settled, live, growing, text}

function captionWindow(win, extraClass) {
  const doc = win.document;
  doc.head.textContent = '';
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('app.css', location.href).href;
  doc.head.append(meta, link);
  applySettings(doc);
  doc.body.className = 'pip ' + (extraClass || '');
  doc.body.innerHTML = '<section class="captions"><div class="caption-text"><div class="caption-inner">' +
    '<span class="older"></span> <span></span> <span></span></div></div><p class="screen-hint"></p></section>';
  const box = doc.querySelector('.captions');
  const spans = doc.querySelectorAll('.caption-inner span');
  const m = {win, settled: spans[0], live: spans[1], growing: spans[2], text: doc.querySelector('.caption-text'),
             hint: doc.querySelector('.screen-hint')};
  mirrors.add(m);
  watchCaptions(box);
  link.addEventListener('load', () => fitCaptions(box));  // sizes again once the stylesheet is in
  mirrorCaption(caption);
  const gone = () => mirrors.delete(m);
  win.addEventListener('pagehide', gone);
  win.addEventListener('beforeunload', gone);
  return m;
}

function mirrorCaption(c) {
  for (const m of mirrors) {
    if (m.win.closed) { mirrors.delete(m); continue; }
    m.settled.textContent = tailText(c.settled);
    m.settled.classList.toggle('older', !!(c.live || c.growing));
    m.live.textContent = c.live;
    m.growing.textContent = c.growing;
    setGaps(m.live, m.growing, c);  // no spaces between the parts of Chinese
    m.text.lang = els.captionText.lang;
  }
}

// When a caption window closes (its own close button, or ours), its button goes back to normal.
function onClosed(win, done) {
  win.addEventListener('pagehide', done);
  const watch = setInterval(() => { if (win.closed) { clearInterval(watch); done(); } }, 1000);
  window.addEventListener('pagehide', () => { if (!win.closed) win.close(); });
}

// Float: Document Picture-in-Picture (Chrome and Edge 116+) stays above every window, a full-screen
// presentation too; elsewhere (Firefox, Safari) a small window of its own, which the browser cannot keep on top.
let pipWindow = null;
async function toggleFloat() {
  if (pipWindow && !pipWindow.closed) { pipWindow.close(); return; }
  const width = Math.min(1000, screen.availWidth - 40);
  const size = Math.max(14, screen.height * (SIZE_SHARE[settings.textSize] || 0.05));
  const height = Math.round(size * 1.22 * 3 + 30);  // three lines at the chosen size; resize it for more
  let onTop = true, win;
  if (window.documentPictureInPicture) {
    win = await window.documentPictureInPicture.requestWindow({width, height});
  } else {
    win = window.open('', 'nowcaption-float', `popup,width=${width},height=${height}`);
    if (!win) {
      setStatus('The browser blocked the caption window: allow pop-ups for this page, then press Float again.');
      return;
    }
    onTop = false;
  }
  pipWindow = win;
  win.document.title = 'Captions';
  captionWindow(win, 'float');
  els.floatBtn.setAttribute('aria-pressed', 'true');
  setStatus(onTop ? 'The captions float above other windows.'
                  : 'The captions are in their own window. This browser cannot keep it above others (Chrome and Edge can).');
  onClosed(win, () => {
    if (pipWindow === win) pipWindow = null;
    els.floatBtn.setAttribute('aria-pressed', 'false');
  });
}
els.floatBtn.addEventListener('click', () => toggleFloat().catch(e => setStatus('Could not float the captions: ' + e.message)));

// Second screen: a captions-only window for a projector or a TV; Chrome and Edge open it on the other screen.
let screenWindow = null, screenHintTimer = null;
async function toggleSecondScreen() {
  if (screenWindow && !screenWindow.closed) { screenWindow.close(); return; }
  let features = 'popup,width=1280,height=720', placed = false;
  try {
    if ('getScreenDetails' in window) {  // asks once to "manage windows"
      const details = await window.getScreenDetails();
      const other = details.screens.find(sc => sc !== details.currentScreen);
      if (other) {
        features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
        placed = true;
      }
    }
  } catch (e) { /* not allowed: it opens here, to be dragged across */ }
  const win = window.open('', 'nowcaption-screen', features);
  if (!win) {
    setStatus('The browser blocked the caption window: allow pop-ups for this page, then press Second screen again.');
    return;
  }
  screenWindow = win;
  win.document.title = 'NowCaption Web: captions';
  const m = captionWindow(win, 'screen');
  const doc = win.document;
  m.hint.textContent = (placed ? 'Double-click' : 'Drag this window to the projector, then double-click') +
    ' for full screen · Esc to leave';
  const showHint = () => {
    if (doc.fullscreenElement) return;
    m.hint.classList.add('show');
    clearTimeout(screenHintTimer);
    screenHintTimer = setTimeout(() => m.hint.classList.remove('show'), 4000);
  };
  doc.addEventListener('dblclick', () => {
    if (doc.fullscreenElement) doc.exitFullscreen();
    else doc.documentElement.requestFullscreen().catch(() => {});
  });
  doc.addEventListener('fullscreenchange', () => { if (doc.fullscreenElement) m.hint.classList.remove('show'); else showHint(); });
  doc.addEventListener('mousemove', showHint);
  showHint();
  els.screenBtn.setAttribute('aria-pressed', 'true');
  onClosed(win, () => {
    if (screenWindow === win) screenWindow = null;
    els.screenBtn.setAttribute('aria-pressed', 'false');
  });
}
els.screenBtn.addEventListener('click', () => toggleSecondScreen().catch(e => setStatus('Could not open the caption window: ' + e.message)));

// ---- keys -----------------------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); running ? stop() : start(); }
  else if (k === 'f') toggleFloat().catch(() => {});
  else if (k === 'u') toggleFull();
  else if (k === 's') toggleSecondScreen().catch(() => {});
  else if (k === 't') togglePanel(els.transcriptPanel);
  else if (k === 'w') togglePanel(els.wordsPanel);
  else if (k === 'd') togglePanel(els.settingsPanel);
  else if (k === 'escape') togglePanel(null, false);
});

// ---- installing as an app -------------------------------------------------------------------------
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  els.installBtn.hidden = false;
});
els.installBtn.addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  els.installBtn.hidden = true;
});
window.addEventListener('appinstalled', () => { els.installBtn.hidden = true; });
if ('serviceWorker' in navigator && window.isSecureContext)
  navigator.serviceWorker.register('sw.js').catch(() => { /* works without, just not offline */ });

// ---- what this device can do: phones and tablets have no screen sharing, floating or second screen ----
const coarse = matchMedia('(pointer: coarse)').matches;
if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) els.srcShare.hidden = true;
if (!document.fullscreenEnabled) els.fullBtn.hidden = true;
if (coarse) {  // a phone or tablet: the captions fill its screen already, and it has no second screen
  els.floatBtn.hidden = true;
  els.screenBtn.hidden = true;
  els.fullBtn.hidden = true;
}

// ---- start-up -------------------------------------------------------------------------------------
if (typeof settings.textSize !== 'number') settings.textSize = 4;
applySettings();
showSettings();
watchCaptions(els.captionBox);
renderWords();
chooseSource(settings.source === 'share' ? 'share' : 'mic');
listMics();
startWorker();
loadLanguages();
setStartButtons();
window.addEventListener('beforeunload', (e) => {
  if (running) { e.preventDefault(); e.returnValue = ''; }
});
