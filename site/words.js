// NowCaption Web: Chinese text as words, as the desktop app handles it (src/nowcaption/words.py, 1.2.7).
// Chinese (and Japanese) put no spaces between words. The Captioner handles text as words split at spaces
// (lines, the word list, the words being spoken), so inside it each Chinese character is a word of its
// own: spaced() puts a space wherever one such word ends and the next begins, and joined() takes those
// spaces out again for what people read. Full-width marks stay with the character next to them ("好。",
// "「你"), so a row never starts with a comma. Text without Chinese comes back unchanged from all of them.
'use strict';

const CJK = '぀-ヿ㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134f}';  // kana and Han
const CJK_OPEN = '（［｛〈《「『【〔〖〘〚〝';
const CJK_CLOSE = '、。，．！？：；）］｝〉》」』】〕〗〙〛〞〟';
// Persian (and Arabic) comma, semicolon and question mark: they end a clause or sentence as , ; ? do.
const ARABIC_MARKS = '،؛؟';
const ASCII_OPEN = '(\\[{', ASCII_CLOSE = '.,!?;:)\\]}%';
// Where a word ends inside text with no space: before a character or opening mark (not straight after an
// opening mark), and after a character or closing mark (not before a closing mark). It depends only on the
// two characters either side, so text that grows keeps its earlier spaces.
const BOUNDARY_SRC = `(?<=[^\\s${CJK_OPEN}${ASCII_OPEN}])(?=[${CJK}${CJK_OPEN}])` +
                     `|(?<=[${CJK}${CJK_CLOSE}])(?=[^\\s${CJK_CLOSE}${ASCII_CLOSE}])`;
const BOUNDARY = new RegExp(BOUNDARY_SRC, 'gu');
const BOUNDARY_AT = new RegExp(BOUNDARY_SRC, 'uy');  // sticky: a boundary at lastIndex
const CJK_CHAR = new RegExp(`[${CJK}]`, 'u');
const CJK_FIRST = new RegExp(`^[${CJK}]`, 'u');
const LATIN_FIRST = /^[A-Za-z0-9]/;  // letters and digits (words.py _LATIN)
// Languages written with no space either side of Latin letters and digits: Japanese runs them on with its
// own characters ("10月1日", "Tシャツ", "OKです"), where Chinese keeps one ("看 YouTube 视频"). (words.py TIGHT)
const TIGHT = new Set(['ja']);
function tight(language) { return TIGHT.has(language); }

// text with a space between each Chinese character (or kana) and the word next to it, so that splitting
// at spaces gives one word per character
function spaced(text) { return text.replace(BOUNDARY, ' '); }

function hasCjk(text) { return CJK_CHAR.test(text); }

// text's words: split at spaces, and each Chinese character a word of its own
function units(text) { return spaced(text).split(/\s+/).filter(Boolean); }

// the last and first character of a string (a character outside the BMP is two UTF-16 units)
function lastChar(s) {
  const c = s.charCodeAt(s.length - 1);
  return c >= 0xdc00 && c <= 0xdfff && s.length > 1 ? s.slice(-2) : s.slice(-1);
}
function firstChar(s) { return s ? String.fromCodePoint(s.codePointAt(0)) : ''; }

// What goes between word a and word b as people read them: nothing where Chinese runs on, a space
// between a Chinese character and a Latin letter or digit ("看 YouTube 视频") unless tight (Japanese:
// "10月1日"), and between other words.
function gap(a, b, tight = false) {
  const x = lastChar(a), y = firstChar(b);
  BOUNDARY_AT.lastIndex = x.length;
  if (!BOUNDARY_AT.test(x + y)) return ' ';
  if ((CJK_FIRST.test(x) && LATIN_FIRST.test(y)) || (LATIN_FIRST.test(x) && CJK_FIRST.test(y))) return tight ? '' : ' ';
  return '';
}

// the words as people read them: like words.join(' '), but with no space inside Chinese (tight: nor around a
// Latin word among Japanese, see TIGHT); units(joined(words)) gives the same words back
function joined(words, tight = false) {
  if (!words.length) return '';
  let out = words[0];
  for (let i = 1; i < words.length; i++) out += gap(words[i - 1], words[i], tight) + words[i];
  return out;
}

// text from spaced() as people read it, with its line breaks kept (tight: see joined)
function unspaced(text, tight = false) {
  if (!hasCjk(text)) return text;
  return text.split('\n').map(line => joined(line.split(/\s+/).filter(Boolean), tight)).join('\n');
}

if (typeof module !== 'undefined') module.exports = {CJK, CJK_OPEN, CJK_CLOSE, ARABIC_MARKS, TIGHT, tight, spaced, hasCjk, units, gap, joined, unspaced, lastChar, firstChar};
