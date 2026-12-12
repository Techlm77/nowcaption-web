// NowCaption Web: the words of the interface in the visitor's language.
// One of the page's scripts (index.html loads them in order; they share one global scope).
// The English text is the key, as in gettext: t('English text', {name: value}) gives the text in the
// interface language (web/i18n/<code>.json), or the English itself when there is no translation, so new
// text always shows, in English, until it is translated. {name} is replaced by the value.
// index.html: data-i18n marks an element whose text is translated (its English text, spaces squeezed, is the
// key; <i> and <b> inside are kept), data-i18n-attr="title aria-label" the attributes translated the same way.
// test/i18n_check.py lists what each language is missing.
'use strict';

// The interface languages in their own names, A to Z (Latin letters first)
const UI_LANGS = [['cs', 'Čeština'], ['da', 'Dansk'], ['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'],
  ['fr', 'Français'], ['it', 'Italiano'], ['hu', 'Magyar'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['pt', 'Português'],
  ['ro', 'Română'], ['fi', 'Suomi'], ['sv', 'Svenska'], ['el', 'Ελληνικά'], ['ru', 'Русский'], ['uk', 'Українська'],
  ['zh-Hans', '简体中文']];
const STRINGS = {};  // language code -> {English text: translation}, from i18n/<code>.json
let uiLang = 'en';

function t(text, vars) {
  let s = (STRINGS[uiLang] && STRINGS[uiLang][text]) || text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}

// The browser's own language if the interface has it (any Chinese: Simplified), else English.
function browserUiLang() {
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (code === 'zh' || code === 'cmn') return 'zh-Hans';
    if (UI_LANGS.some(([c]) => c === code)) return code;
  }
  return 'en';
}
// The choice saved in Display settings ('' or an unknown one: the browser's language)
function uiLangFor(choice) { return UI_LANGS.some(([c]) => c === choice) ? choice : browserUiLang(); }

// Its texts are fetched once (the service worker keeps them for offline use); without them it stays English.
async function setUiLang(choice) {
  let code = uiLangFor(choice);
  if (code !== 'en' && !STRINGS[code]) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 5000);
    try {
      const r = await fetch('i18n/' + code + '.json', {signal: stop.signal});
      if (!r.ok) throw new Error(r.status);
      STRINGS[code] = await r.json();
    } catch (e) {
      code = 'en';
    } finally {
      clearTimeout(timer);
    }
  }
  uiLang = code;
  document.documentElement.lang = code === 'en' ? 'en-GB' : code;
}

// The page's own text (index.html): each marked element's English, kept the first time, is the key.
const pageEnglish = new WeakMap();  // element -> {text, rich, attrs: {attribute: English}}
function translatePage(root = document) {
  for (const el of root.querySelectorAll('[data-i18n], [data-i18n-attr]')) {
    let en = pageEnglish.get(el);
    if (!en) {
      en = {attrs: {}};
      if (el.hasAttribute('data-i18n')) {
        en.rich = el.children.length > 0;
        en.text = (en.rich ? el.innerHTML : el.textContent).replace(/\s+/g, ' ').trim();
      }
      for (const a of (el.dataset.i18nAttr || '').split(/\s+/).filter(Boolean)) en.attrs[a] = el.getAttribute(a) || '';
      pageEnglish.set(el, en);
    }
    if (en.rich) setRichText(el, t(en.text));
    else if (en.text !== undefined) el.textContent = t(en.text);
    for (const [a, value] of Object.entries(en.attrs)) el.setAttribute(a, t(value));
  }
}
// Text with <i> and <b> in it: those two become elements, anything else stays plain text.
function setRichText(el, text) {
  el.textContent = '';
  for (const part of text.split(/(<[ib]>[^<]*<\/[ib]>)/)) {
    const m = /^<([ib])>([^<]*)<\/\1>$/.exec(part);
    if (!m) { if (part) el.append(part); continue; }
    const e = el.ownerDocument.createElement(m[1]);
    e.textContent = m[2];
    el.append(e);
  }
}

// Start at once with the language chosen in Display settings, else the browser's. The page stays hidden
// until its words are in (2 s at most), so it does not flash up in English first; main.js shows it.
const uiStart = (() => {
  let saved = '';
  try { saved = JSON.parse(localStorage.getItem('nowcaption-web') || '{}').uiLang || ''; } catch (e) { /* none */ }
  const root = document.documentElement;
  if (uiLangFor(saved) !== 'en') {
    root.style.visibility = 'hidden';
    setTimeout(() => { root.style.visibility = ''; }, 2000);
  }
  return setUiLang(saved);
})();
