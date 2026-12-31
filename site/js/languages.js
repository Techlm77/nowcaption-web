// NowCaption Web: the languages (models/catalogue.json): tiles, choosing, removing.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- languages: models/catalogue.json (make-models-json.py) -----------------------------------------
let languages = [];            // the catalogue's languages, English first
const downloadedLangs = new Set();  // codes of the languages whose model is in this browser's cache

function langEntry(code = settings.lang) { return languages.find(l => l.code === code) || null; }
// The language's name in the interface language (the catalogue's English names are the keys, i18n.js)
function langName(code = settings.lang) { const l = langEntry(code); return l ? t(l.name) : (code === 'en' ? t('English') : code); }
// "Spanish (Español)": the name in the interface language, then the language's own (as the desktop app names it)
function langTitle(l) {
  const own = t(l.name);
  if (!l.native || l.native === own) return own;
  const name = own.endsWith(')') && own.includes(' (') ? own.slice(0, own.indexOf(' (')) : own;
  return name + ' (' + l.native + ')';
}
const HTML_LANG = {zh: 'zh-Hans'};  // for the right glyphs and screen readers (Japanese is 'ja' as it is: app.css
                                    // gives [lang|="ja"] Japanese fonts, Chinese keeps the browser's own for zh-Hans)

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
      sel.append(new Option(downloadedLangs.has(l.code) ? langTitle(l) : t('{language} · {size} download', {language: langTitle(l), size: mb(l.bytes)}), l.code));
    if (!languages.length) sel.append(new Option(t('English'), 'en'));
    sel.value = settings.lang;
  }
  renderLanguageGrid();
  const current = langEntry();
  const own = current ? t(current.name) : '';
  // the language's own name marked as that language (日本語 in Japanese fonts), the rest in the interface's
  els.langChipName.textContent = current ? '' : t('English');
  if (current) {
    const native = document.createElement('span');
    native.textContent = current.native || own;
    if (current.native) native.lang = HTML_LANG[current.code] || current.code;
    els.langChipName.append(native, current.native && current.native !== own ? ' · ' + own.replace(/ \(.*\)$/, '') : '');
  }
  const lang = HTML_LANG[settings.lang] || settings.lang;
  if (els.captionText.lang !== lang) {
    els.captionText.lang = lang;
    fitAll();  // Vietnamese and Hindi have their own line height (app.css, sizing.js)
  }
  els.transcriptList.lang = lang;
  // Display settings: the languages kept on this computer, each can be removed to free the space
  els.langList.textContent = '';
  for (const l of languages) {
    if (!downloadedLangs.has(l.code)) continue;
    const li = document.createElement('li');
    const name = document.createElement('span'); name.className = 'write'; name.textContent = langTitle(l);
    const size = document.createElement('span'); size.className = 'heard'; size.textContent = mb(l.bytes);
    const x = document.createElement('button'); x.type = 'button'; x.textContent = t('Remove');
    x.setAttribute('aria-label', t('Remove {language} from this device', {language: t(l.name)}));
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
    english.textContent = l.native && l.native !== t(l.name) ? t(l.name) : '';  // in the interface language
    const note = document.createElement('span');
    note.className = 'note';
    note.textContent = l.code === suggested && l.code !== 'en' ? t('Your browser’s language') :
      downloadedLangs.has(l.code) ? t('Ready on this device') : t('{size} download', {size: mb(l.bytes)});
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
// tiles' order (A to Z by English name: Chinese, Croatian, Czech, Danish, Dutch, English, ..., Italian, Japanese, Persian, ...; Hebrew between Greek and Hungarian, then Hindi, Indonesian between Hungarian and Italian, Lithuanian between Japanese and Persian, Turkish between Swedish and Ukrainian, then Vietnamese).
// Arabic and Bulgarian come last, after Vietnamese, so the round goes on to Chinese, A to Z, and the page still opens on Chinese's (index.html).
const CHOOSE = [['zh-Hans', '选择语言'], ['hr', 'Odaberite jezik'], ['cs', 'Vyberte jazyk'], ['da', 'Vælg sprog'],
  ['nl', 'Kies een taal'], ['en', 'Choose a language'], ['fi', 'Valitse kieli'], ['fr', 'Choisissez une langue'], ['de', 'Sprache auswählen'],
  ['el', 'Επιλέξτε γλώσσα'], ['he', 'בחרו שפה'], ['hi', 'भाषा चुनें'], ['hu', 'Válasszon nyelvet'], ['id', 'Pilih bahasa'], ['it', 'Seleziona una lingua'], ['ja', '言語を選んでください'],
  ['lt', 'Pasirinkite kalbą'], ['fa', 'زبان را انتخاب کنید'], ['pl', 'Wybierz język'],
  ['pt', 'Selecione um idioma'], ['ro', 'Selectați limba'], ['ru', 'Выберите язык'], ['sk', 'Vyberte jazyk'], ['es', 'Elige un idioma'],
  ['sv', 'Välj språk'], ['tr', 'Bir dil seçin'], ['uk', 'Виберіть мову'], ['vi', 'Chọn ngôn ngữ'], ['ar', 'اختر لغة'], ['bg', 'Изберете език']];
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
    Direction.apply(span, Direction.rightToLeft(span.textContent));  // Persian's reads from the right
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
  renderProfanity();  // its note: whether this language has a list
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
