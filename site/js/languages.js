// NowCaption Web: the languages (models/catalogue.json): tiles, choosing, removing.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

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
      changeLanguage(l.code).then(prepareLanguage);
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
for (const sel of els.langSelects) sel.addEventListener('change', () => changeLanguage(sel.value).then(prepareLanguage));
