// NowCaption Web: the word list as a file, so one list of names can be shared across computers (Words
// panel: Export, Import). Only the format: the page (wordfixes.js) reads and saves the files;
// test/wordlist.mjs tests it in Node.
// One of the page's scripts (index.html loads them in order; they share one global scope): everything is
// inside WordListFiles, so none of its names can clash with another script's.
//
// Export writes {"nowcaption_words": 1, "fixes": [[heard, write], ...]} (heard "" for spelling only).
// Import reads that, or a text file with one fix per line: "heard → write", "heard => write" (or ->, or a
// tab between them, as copied from a spreadsheet), or just "Write" for how a word is written; empty lines
// and lines starting with # are left out. Anything else is refused as a whole, with the reason.
'use strict';

const WordListFiles = (() => {
  const FORMAT = 1;
  const MAX_BYTES = 1 << 20;  // a list of names is a few kB: anything bigger is some other file
  const MAX_FIXES = 5000;
  const MAX_CHARS = 80;       // a name or a phrase (a long one: an organisation's), not a sentence
  const SEPARATOR = /→|=>|->|\t+/;
  const BINARY = /[\u0000-\u0008\u000e-\u001f\u007f]/;  // control characters no text file has
  const tidy = (s) => String(s).replace(/\s+/g, ' ').trim();

  // The add form's test (wordfixes.js): the same heard words (any case), and for a spelling-only fix
  // (heard "") the same written word (any case).
  function sameFix([h1, w1], [h2, w2]) {
    return h1.toLowerCase() === h2.toLowerCase() && (!!h1 || w1.toLowerCase() === w2.toLowerCase());
  }

  // A file's bytes as text: UTF-8 (with or without its mark), UTF-16 with its mark (Windows Notepad's
  // "Unicode"), or else Windows-1252 (older Windows Notepad's "ANSI").
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    try { return new TextDecoder('utf-8', {fatal: true}).decode(b); } catch (e) { /* not UTF-8 */ }
    return new TextDecoder('windows-1252').decode(b);
  }

  // The fixes read, or why not: {fixes: [[heard, write], ...]} or {error, line?, text?, max?}, error one of
  //   too-big   more than MAX_BYTES                  not-text  not a text file (a picture, a document)
  //   empty     no fixes in it                       not-list  JSON that is not a word list
  //   newer     a word list from a newer version     bad-line  line `line` (`text`) is not a fix
  //   too-long  a fix (`text`, on `line`) longer than a name or phrase
  //   too-many  more than `max` fixes
  function read(bytes) {
    if ((bytes.byteLength ?? bytes.length) > MAX_BYTES) return {error: 'too-big'};
    return parse(decode(bytes));
  }

  function parse(text) {
    text = String(text).replace(/^\uFEFF/, '');
    if (BINARY.test(text)) return {error: 'not-text'};
    const body = text.trim();
    if (!body) return {error: 'empty'};
    return body[0] === '{' || body[0] === '[' ? fromJson(body) : fromLines(text);
  }

  function fromJson(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { return {error: 'not-list'}; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || !('nowcaption_words' in data)) return {error: 'not-list'};
    const v = data.nowcaption_words;
    if (v !== FORMAT) return {error: Number.isInteger(v) && v > FORMAT ? 'newer' : 'not-list'};
    if (!Array.isArray(data.fixes)) return {error: 'not-list'};
    const fixes = [];
    for (const f of data.fixes) {
      if (!Array.isArray(f) || f.length !== 2 || typeof f[0] !== 'string' || typeof f[1] !== 'string') return {error: 'not-list'};
      const fix = [tidy(f[0]), tidy(f[1])];
      if (!fix[1]) return {error: 'not-list'};
      if (fix[0].length > MAX_CHARS || fix[1].length > MAX_CHARS) return {error: 'too-long', text: fix[0] || fix[1]};
      fixes.push(fix);
    }
    return done(fixes);
  }

  function fromLines(text) {
    const fixes = [];
    const rows = text.split(/\r\n|\r|\n/);
    for (let i = 0; i < rows.length; i++) {
      const line = tidy(rows[i]);
      if (!line || line[0] === '#') continue;
      const parts = rows[i].split(SEPARATOR).map(tidy);
      if (parts.length > 2 || !parts[parts.length - 1]) return {error: 'bad-line', line: i + 1, text: line};
      const fix = parts.length === 2 ? parts : ['', parts[0]];
      if (fix[0].length > MAX_CHARS || fix[1].length > MAX_CHARS) return {error: 'too-long', line: i + 1, text: line};
      fixes.push(fix);
    }
    return done(fixes);
  }

  function done(fixes) {
    if (!fixes.length) return {error: 'empty'};
    if (fixes.length > MAX_FIXES) return {error: 'too-many', max: MAX_FIXES};
    return {fixes};
  }

  // The list as a file: one fix a line, so it reads (and diffs) well.
  function serialize(fixes) {
    const rows = fixes.map(([h, w]) => '    [' + JSON.stringify(h) + ', ' + JSON.stringify(w) + ']');
    return '{\n  "nowcaption_words": ' + FORMAT + ',\n  "fixes": [' + (rows.length ? '\n' + rows.join(',\n') + '\n  ' : '') + ']\n}\n';
  }

  // The fixes added to the list one by one as the add form adds them: one the list has already (sameFix,
  // written the same) is skipped; one written differently replaces it (and moves to the end, as the form
  // does). {list (a new array), added, same, changed}
  function merge(list, fixes) {
    const out = list.map(([h, w]) => [h, w]);
    let added = 0, same = 0, changed = 0;
    for (const fix of fixes) {
      const i = out.findIndex(f => sameFix(f, fix));
      if (i < 0) { out.push([fix[0], fix[1]]); added++; }
      else if (out[i][1] === fix[1]) same++;
      else { out.splice(i, 1); out.push([fix[0], fix[1]]); changed++; }
    }
    return {list: out, added, same, changed};
  }

  return {read, parse, decode, serialize, merge, sameFix, MAX_BYTES, MAX_FIXES};
})();

if (typeof module !== 'undefined') module.exports = WordListFiles;
