// NowCaption Web: the words of the interface in the visitor's language.
// One of the page's scripts (index.html loads them in order; they share one global scope).
// t('English text', {name: value}) gives the text in the interface language, or the English itself when
// there is no translation: new text always shows, in English, until it is translated. {name} is replaced.
'use strict';

const STRINGS = {};  // language code -> {English text: translation}; filled by the translations
let uiLang = 'en';

function t(text, vars) {
  let s = (STRINGS[uiLang] && STRINGS[uiLang][text]) || text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}
