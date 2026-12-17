// NowCaption Web: the display settings: kept in localStorage, applied to every caption window.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- settings -------------------------------------------------------------------------------------
const DEFAULTS = {textSize: 4, fill: true, lines: 3, theme: 'dark', font: 'legible', bold: false, centre: false,
                  upper: false, dim: true, awake: true, source: 'mic', micId: '', fixes: [], lang: 'en',
                  uiLang: '',     // the interface language chosen here ('': the browser's, i18n.js)
                  profanity: 'off'};  // the profanity filter: 'off', 'mask', 'hide' or 'remove' (profanity.js)
const settings = Object.assign({}, DEFAULTS);
try { Object.assign(settings, JSON.parse(localStorage.getItem('nowcaption-web') || '{}')); } catch (e) { /* none */ }
if (!Array.isArray(settings.fixes)) settings.fixes = [];
if (!Profanity.MODES.includes(settings.profanity)) settings.profanity = 'off';
function saveSettings() {
  try { localStorage.setItem('nowcaption-web', JSON.stringify(settings)); } catch (e) { /* private window */ }
}

function applySettings(doc = document) {
  const root = doc.documentElement, set = (k, v) => root.style.setProperty(k, v);
  set('--cap-weight', settings.bold ? 800 : 600);
  set('--cap-align', settings.centre ? 'center' : 'start');  // start: the left, the right for right-to-left captions
  set('--cap-transform', settings.upper ? 'uppercase' : 'none');
  set('--cap-older', settings.dim ? .6 : 1);
  set('--cap-font', settings.font === 'system' ? 'var(--sys-font)' : 'var(--ui-font)');
  set('--cap-font-ja', settings.font === 'system' ? 'var(--sys-font-ja)' : 'var(--ui-font-ja)');  // Japanese captions (app.css)
  if (settings.theme === 'dark') delete root.dataset.theme; else root.dataset.theme = settings.theme;
}

function showSettings() {
  els.sizeInput.value = settings.textSize;
  els.sizeOut.textContent = t(SIZE_NAMES[settings.textSize] || '');
  els.fillInput.checked = settings.fill;
  els.linesInput.value = settings.lines;
  els.linesInput.disabled = settings.fill;
  els.linesOut.textContent = settings.fill ? t('as many as fit') : settings.lines;
  for (const b of els.themeChoices.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme));
  for (const b of els.fontChoices.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.font === settings.font));
  els.boldInput.checked = settings.bold;
  els.centreInput.checked = settings.centre;
  els.upperInput.checked = settings.upper;
  els.dimInput.checked = settings.dim;
  els.awakeInput.checked = settings.awake;
  els.uiLangSelect.value = uiLang;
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

// The interface language (i18n.js), in their own names: the page's words change at once, nothing else does.
for (const [code, name] of UI_LANGS) {
  const o = new Option(name, code);
  o.lang = code;
  els.uiLangSelect.append(o);
}
els.uiLangSelect.addEventListener('change', async () => {
  settings.uiLang = els.uiLangSelect.value;
  saveSettings();
  await setUiLang(settings.uiLang);
  showTexts();
});
