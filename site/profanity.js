// NowCaption Web: the profanity filter, the desktop app's (src/nowcaption/engine/profanity.py) and NowCaption for
// OBS's (outputs/profanity.cpp), rule for rule, so the same text gives the same result in all three
// (test/profanity-cases.json). Words from a list for the caption language are masked ("f***": the first
// letter kept), hidden ("****") or removed, as the visitor chose; it is off unless they turn it on.
// Words are matched whole (and a phrase of several words, word for word), after the word fixes, without case
// but with accents: "año" is not "ano". The marks around a word and an 's stay; a word removed gives its
// sentence end to the word before it. A language written without spaces (Chinese) has its entries found as
// runs of characters inside the text. The engine worker applies it to the passage it shows and to each line
// it finishes, so the captions, the transcript, Copy, Save and subtitle files all show the same.
// The lists are this site's own files (profanity/, LDNOOBW's, CC-BY-4.0: see NOTICE.txt there): no other
// address is ever asked for them. Text is handled a character (code point) at a time, as the app and the
// plugin count it, and spaces, lower case and Chinese spacing are theirs, not JavaScript's. Needs nothing else:
// the engine worker imports it, Node's tests require it, and the page loads it for LANGUAGES.
'use strict';

const Profanity = (() => {
  const CJK_RANGES = [[0x3040, 0x30ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xf900, 0xfaff], [0x20000, 0x3134f]];
  const CJK_OPEN = '（［｛〈《「『【〔〖〘〚〝';
  const CJK_CLOSE = '、。，．！？：；）］｝〉》」』】〕〗〙〛〞〟';
  const EDGE_MARKS = '.,?!;:"\'()[]¿¡…“”‘’«»-' + CJK_OPEN + CJK_CLOSE + '،؛؟';  // what punctuation may put around a word
  // A removed word's sentence end goes to the word before it, unless that word ends with a mark of its own.
  const SENTENCE_ENDS = '.?!…。？！؟';
  const MARKS = '.,?!;:…"\'»”’)。，？！：；、،؛؟';
  const MODES = ['off', 'mask', 'hide', 'remove'];
  // The languages with a list (profanity/<code>.txt). Chinese, Croatian, Greek, Romanian, Slovak and Ukrainian
  // have none: LDNOOBW has no list for them, and its Chinese list, matched inside running text, hides everyday words.
  const LANGUAGES = ['cs', 'da', 'de', 'en', 'es', 'fa', 'fi', 'fr', 'hu', 'it', 'nl', 'pl', 'pt', 'ru', 'sv'];

  // Python's str.isspace() for one character (as the app's str.split() and the plugin's split() count spaces)
  const isSpace = (c) => (c >= 0x09 && c <= 0x0d) || (c >= 0x1c && c <= 0x20) || c === 0x85 || c === 0xa0 ||
    c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f ||
    c === 0x205f || c === 0x3000;
  const isCjk = (c) => CJK_RANGES.some(([lo, hi]) => c >= lo && c <= hi);
  const cps = (s) => Array.from(s, ch => ch.codePointAt(0));  // a string as its characters' code points
  const str = (a) => {  // code points back to a string, a piece at a time (a call takes only so many arguments)
    let s = '';
    for (let i = 0; i < a.length; i += 8192) s += String.fromCodePoint(...a.slice(i, i + 8192));
    return s;
  };
  const has = (set, c) => set.includes(String.fromCodePoint(c));
  const hasCjkCp = (a) => a.some(isCjk);

  // Lower case as the plugin writes it (engine/text.cpp, to_lower): Latin, Greek and Cyrillic, one character for
  // one. JavaScript's toLowerCase() knows more of Unicode; the three must agree on any text.
  const LOWER = (() => {
    const m = new Map();
    const put = (c, to) => { if (!m.has(c)) m.set(c, to); };
    for (let c = 0x41; c < 0x5b; c++) put(c, c + 32);
    for (let c = 0xc0; c < 0xdf; c++) if (c !== 0xd7) put(c, c + 32);
    put(0x178, 0xff);
    for (const [lo, hi] of [[0x100, 0x137], [0x14a, 0x177], [0x182, 0x185], [0x1a0, 0x1a5], [0x1de, 0x1ef], [0x1f8, 0x21f],
      [0x222, 0x233], [0x460, 0x481], [0x48a, 0x4bf], [0x4d0, 0x52f], [0x1e00, 0x1e95], [0x1ea0, 0x1eff]])
      for (let c = lo; c <= hi; c++) put(c, c % 2 === 0 ? c + 1 : c);
    for (const [lo, hi] of [[0x139, 0x148], [0x179, 0x17e], [0x1cd, 0x1dc], [0x4c1, 0x4ce]])
      for (let c = lo; c <= hi; c++) put(c, c % 2 === 1 ? c + 1 : c);
    for (let c = 0x391; c < 0x3ac; c++) if (c !== 0x3a2) put(c, c + 32);
    put(0x386, 0x3ac);
    for (const c of [0x388, 0x389, 0x38a]) put(c, c + 37);
    put(0x38c, 0x3cc);
    for (const c of [0x38e, 0x38f]) put(c, c + 63);
    for (let c = 0x410; c < 0x430; c++) put(c, c + 32);
    for (let c = 0x400; c < 0x410; c++) put(c, c + 80);
    return m;
  })();
  const lowerCp = (a) => a.map(c => LOWER.get(c) ?? c);
  const lower = (s) => str(lowerCp(cps(s)));

  // Python's str.split(): the words between spaces, as code point arrays
  function split(a) {
    const out = [];
    let i = 0;
    while (i < a.length) {
      while (i < a.length && isSpace(a[i])) i++;
      let j = i;
      while (j < a.length && !isSpace(a[j])) j++;
      if (j > i) out.push(a.slice(i, j));
      i = j;
    }
    return out;
  }
  const joinWords = (words) => words.map(str).join(' ');

  // Chinese as words, by the plugin's rules (engine/words.cpp, the app's words.py), with its spaces
  const ASCII_OPEN = '([{', ASCII_CLOSE = '.,!?;:)]}%';
  const latin = (c) => (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
  function boundary(a, b) {
    if (!isSpace(a) && !has(CJK_OPEN, a) && !has(ASCII_OPEN, a) && (isCjk(b) || has(CJK_OPEN, b))) return true;
    return (isCjk(a) || has(CJK_CLOSE, a)) && !isSpace(b) && !has(CJK_CLOSE, b) && !has(ASCII_CLOSE, b);
  }
  function spacedCp(a) {
    const out = a.length ? [a[0]] : [];
    for (let i = 1; i < a.length; i++) {
      if (boundary(a[i - 1], a[i])) out.push(0x20);
      out.push(a[i]);
    }
    return out;
  }
  function gapCp(a, b) {
    if (!a.length || !b.length) return [0x20];
    const x = a[a.length - 1], y = b[0];
    if (!boundary(x, y)) return [0x20];
    if ((isCjk(x) && latin(y)) || (latin(x) && isCjk(y))) return [0x20];
    return [];
  }
  function joinedCp(words) {
    const out = [];
    words.forEach((w, i) => { if (i) out.push(...gapCp(words[i - 1], w)); out.push(...w); });
    return out;
  }
  function unspacedCp(a) {
    if (!hasCjkCp(a)) return a;
    const out = [];
    let start = 0;
    for (;;) {
      let nl = a.indexOf(0x0a, start);
      if (nl < 0) nl = a.length;
      out.push(...joinedCp(split(a.slice(start, nl))));
      if (nl === a.length) return out;
      out.push(0x0a);
      start = nl + 1;
    }
  }

  // (marks before, the word, marks and 's after) of a punctuated word (the app's WordFixes.core)
  function core(w) {
    let start = 0, end = w.length;
    while (start < end && has(EDGE_MARKS, w[start])) start++;
    while (end > start && has(EDGE_MARKS, w[end - 1])) end--;
    const c = w.slice(start, end), l = lowerCp(c);
    for (const s of [[0x27, 0x73], [0x2019, 0x73]])
      if (c.length > 2 && l[l.length - 2] === s[0] && l[l.length - 1] === s[1])
        return [w.slice(0, start), c.slice(0, -2), c.slice(-2).concat(w.slice(end))];
    return [w.slice(0, start), c, w.slice(end)];
  }

  // A list's entries: one a line, spaces tidied, lower case; blank lines and notes (#) left out.
  function entries(text) {
    const out = [];
    for (const line of String(text || '').split('\n')) {
      const e = joinWords(split(lowerCp(cps(line))));
      if (e && e[0] !== '#') out.push(e);
    }
    return out;
  }

  // The entries a language leaves out, one a line, from left-out.txt's text: "code entry" lines, # for notes.
  function leftOutFor(text, language) {
    let out = '';
    for (const line of String(text || '').split('\n')) {
      const sp = line.indexOf(' ');
      if (line && line[0] !== '#' && sp >= 0 && line.slice(0, sp) === language) out += line.slice(sp + 1) + '\n';
    }
    return out;
  }

  class Filter {
    // list: a list's text, one entry a line (# for a note); mode: 'mask', 'hide' or 'remove' (anything else is
    // off); leftOut: entries not filtered, one a line.
    constructor(list = '', mode = 'off', leftOut = '') {
      this.mode = MODES.includes(mode) ? mode : 'off';
      const skip = new Set(entries(leftOut));
      this.phrases = new Map();  // first word -> the phrases starting with it (arrays of words), longest first
      this.runs = [];            // entries with Chinese characters, without spaces (code point arrays), longest first
      for (const e of entries(list)) {
        if (skip.has(e)) continue;
        const a = cps(e);
        if (hasCjkCp(a)) { this.runs.push(a.filter(c => !isSpace(c))); continue; }
        const words = split(a).map(str);
        if (!this.phrases.has(words[0])) this.phrases.set(words[0], []);
        this.phrases.get(words[0]).push(words);
      }
      for (const p of this.phrases.values()) p.sort((x, y) => y.length - x.length);  // stable: the list's order otherwise
      this.runs.sort((x, y) => y.length - x.length);
    }

    get active() { return this.mode !== 'off' && (this.phrases.size > 0 || this.runs.length > 0); }

    hidden(word) {  // word (code points) as the mode shows it
      const out = word.map(() => 0x2a);
      if (this.mode === 'mask' && word.length) out[0] = word[0];
      return out;
    }

    // text (a passage or a line) with the list's words filtered. Text with nothing to filter comes back as it
    // was; text with something filtered has its spaces tidied, one between words.
    apply(text) {
      if (!this.active || !text) return text;
      return this.applyParts([text])[0];
    }

    // The parts of one passage (the finished words, the live ones, the words being spoken, as the worker shows
    // them), filtered as one text, as the app filters its passage: a phrase across two parts is found, and a
    // removed word's sentence end may go to the word before it in the part before. A part with nothing changed
    // comes back as it was.
    applyParts(parts) {
      if (!this.active) return parts.slice();
      const texts = parts.map(p => (p ? this.runsIn(p) : p));
      const words = [], owner = [];
      texts.forEach((p, k) => { for (const w of split(cps(p || ''))) { words.push(w); owner.push(k); } });
      const cores = words.map(core), lowered = cores.map(c => str(lowerCp(c[1])));
      const out = [];  // [word (code points), part]
      const changed = new Set();
      for (let i = 0; i < words.length;) {
        let n = 0;
        for (const phrase of this.phrases.get(lowered[i]) || []) {
          let same = i + phrase.length <= words.length;
          for (let k = 1; k < phrase.length && same; k++) same = lowered[i + k] === phrase[k];
          if (same) { n = phrase.length; break; }
        }
        if (!n) { out.push([words[i], owner[i]]); i++; continue; }
        for (let k = i; k < i + n; k++) {
          const [before, word, after] = cores[k];
          changed.add(owner[k]);
          if (this.mode !== 'remove') { out.push([before.concat(this.hidden(word), after), owner[k]]); continue; }
          // removed with its marks; a sentence's end stays, on the word before (if it has no mark of its own)
          for (const m of after) {
            const last = out[out.length - 1];
            if (has(SENTENCE_ENDS, m) && last && !has(MARKS, last[0][last[0].length - 1])) {
              last[0] = last[0].concat([m]);
              changed.add(last[1]);
              break;
            }
          }
        }
        i += n;
      }
      return texts.map((p, k) => (changed.has(k) ? joinWords(out.filter(o => o[1] === k).map(o => o[0])) : p));
    }

    // Chinese: entries found as runs of characters, in text from spaced() (one word a character) or in a line.
    runsIn(text) {
      const t = cps(text);
      if (!this.runs.length || !hasCjkCp(t)) return text;
      const plain = unspacedCp(t), out = [];
      let changed = false;
      for (let p = 0; p < plain.length;) {
        const r = this.runs.find(run => run.length <= plain.length - p && run.every((c, k) => plain[p + k] === c));
        if (!r) { out.push(plain[p++]); continue; }
        changed = true;
        if (this.mode !== 'remove') out.push(...this.hidden(plain.slice(p, p + r.length)));
        p += r.length;
      }
      if (!changed) return text;
      const same = plain.length === t.length && plain.every((c, k) => c === t[k]);
      return str(same ? out : spacedCp(out));
    }
  }

  return {Filter, MODES, LANGUAGES, leftOutFor, lower, OFF: new Filter()};
})();

if (typeof module !== 'undefined') module.exports = Profanity;
