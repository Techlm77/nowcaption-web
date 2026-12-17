// NowCaption Web: the transcript as subtitles, SubRip (.srt) and WebVTT (.vtt), timed from when each line
// was spoken. Only the format and the timing: the page (captions.js) hands it the lines and saves the file;
// test/subtitles.mjs tests it in Node.
// One of the page's scripts (index.html loads them in order; they share one global scope): everything is
// inside Subtitles, so none of its names can clash with another script's.
//
// A line becomes one cue, or several where it is long: at most 2 rows of about 42 characters (Chinese and
// Japanese 16, as subtitles for them are made: by characters, two columns each, no spaces added). Rows and cues break
// where the text does (after a full stop, then a comma) when that keeps them about even, else between words.
// A cue starts when its line started (a long line's later cues part-way, at the pace it was spoken) and ends
// when the next one starts: at most 7 s on screen, at least 1 s, and never over the next one (which then
// waits). The last cue stays for as long as it takes to read.
'use strict';

const Subtitles = (() => {
  const CJK = '぀-ヿ㐀-䶿一-鿿豈-﫿\u{20000}-\u{3134f}';  // kana and Han, as words.js
  const HAS_CJK = new RegExp(`[${CJK}]`, 'u');
  // two columns wide: Chinese characters, their marks (、。「」) and full-width forms (，！？)
  const WIDE = new RegExp(`[${CJK}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6]`, 'u');
  // the text's words: each Chinese character a word of its own, anything else up to a space
  const TOKEN = new RegExp(`(\\s*)([${CJK}]|[^\\s${CJK}]+)`, 'gu');
  // marks that stay with the word before ("好。", French "Bonjour !") and after ("「你", "« Oui")
  const CLOSES = /^[.,!?;:%)\]}…’”»、。，．！？：；）］｝〉》」』】〕〗〙〛〞〟،؛؟]/u;
  const OPENS = /^[(\[{‘“«¿¡（［｛〈《「『【〔〖〘〚〝]+$/u;
  const SENTENCE_END = /[.?!…。？！؟]['"’”»」』）)]*$/u;  // ؟ ، ؛: Persian's ? , ;
  const CLAUSE_END = /[,;:，；：、—–،؛]['"’”»」』）)]*$/u;

  // cols: columns a row, 2 rows a cue (a Chinese character is two columns: 16 a row); speak: columns a
  // second as people speak (a long line's later cues start at this pace); read: columns a second as people
  // read (how long the last cue stays)
  const LATIN = {cols: 42, speak: 15, read: 15};
  const CHINESE = {cols: 32, speak: 9, read: 14};
  // Japanese says more characters a second (5.6 on its YouTube test, Chinese 4.7), so a long line's later cues
  // come at its own pace. A line with kana is Japanese; Chinese has none. (The app's subtitles.py JAPANESE, KANA)
  const JAPANESE = {cols: 32, speak: 11, read: 14};
  const KANA = /[\u3041-\u30ff]/u;
  const DEFAULTS = {minMs: 1000, maxMs: 7000, lead: 0};
  // What a cut costs: each cue CUE (as few as can be, before anything else); a row or cue short of full,
  // by its share left empty, squared (about even rows and cues); a break between words ROW_BREAK or
  // CUE_BREAK, a third of that after a comma, nothing after a sentence.
  const CUE = 1000, ROW_BREAK = 30, CUE_BREAK = 60;

  function width(s) {
    let w = 0;
    for (const ch of s) w += WIDE.test(ch) ? 2 : 1;
    return w;
  }
  const slack = (w, cols) => 100 * ((cols - Math.min(w, cols)) / cols) ** 2;

  // A line's text as words {text, gap} (gap: ' ' where a space came before it, '' where none did, as inside
  // Chinese), with running totals so a row's width is a subtraction: W, their widths; G, their spaces; and
  // end[k], what a break after word k-1 costs (1, a third after a comma, 0 after a sentence).
  function words(text) {
    const units = [];
    for (const m of text.matchAll(TOKEN)) {
      const gap = m[1] ? ' ' : '', word = m[2], prev = units[units.length - 1];
      if (prev && (CLOSES.test(word) || OPENS.test(prev.text))) { prev.text += gap + word; continue; }
      units.push({text: word, gap});
    }
    const n = units.length, W = new Float64Array(n + 1), G = new Int32Array(n + 1), end = new Float64Array(n + 1);
    units.forEach((u, k) => {
      W[k + 1] = W[k] + width(u.text);
      G[k + 1] = G[k] + (u.gap ? 1 : 0);
      end[k + 1] = SENTENCE_END.test(u.text) ? 0 : CLAUSE_END.test(u.text) ? 1 / 3 : 1;
    });
    return {units, n, W, G, end};
  }

  // the width of words a..b-1 on one row: theirs, and a column for each space between them
  const span = (t, a, b) => t.W[b] - t.W[a] + t.G[b] - t.G[a + 1];
  function rowText(t, a, b) {
    let s = '';
    for (let k = a; k < b; k++) s += (k > a ? t.units[k].gap : '') + t.units[k].text;
    return s;
  }

  // Words a..b-1 as one row, or two about even ones broken after a mark where that keeps them even (a word
  // wider than a row has one to itself): {rows: [[a, m], [m, b]], cost, w}, or null if they do not fit.
  function layout(t, a, b, cols) {
    const w = span(t, a, b);
    if (w <= cols || b - a === 1) return {rows: [[a, b]], cost: 0, w};
    let best = null;
    for (let m = a + 1; m < b; m++) {
      const w1 = span(t, a, m);
      if (w1 > cols && m - a > 1) break;  // the first row only gets wider
      const w2 = span(t, m, b);
      if (w2 > cols && b - m > 1) continue;
      const cost = slack(w1, cols) + slack(w2, cols) + ROW_BREAK * t.end[m];
      if (!best || cost < best.cost) best = {rows: [[a, m], [m, b]], cost, w};
    }
    return best;
  }

  // A line's text as cues' rows [{rows, w}]: the cheapest cut (see CUE): best[k] is the cheapest for its
  // first k words, the last cue starting at from[k].
  function split(text, cols) {
    const t = words(text);
    if (!t.n) return [];
    const best = new Float64Array(t.n + 1).fill(Infinity), from = new Int32Array(t.n + 1), lays = [];
    best[0] = 0;
    for (let k = 1; k <= t.n; k++) {
      for (let a = k - 1; a >= 0; a--) {
        const l = layout(t, a, k, cols);
        if (!l) break;  // more words only make it wider
        const cost = best[a] + CUE + l.cost + slack(l.w, 2 * cols) + (a ? CUE_BREAK * t.end[a] : 0);
        if (cost < best[k]) { best[k] = cost; from[k] = a; lays[k] = l; }
      }
    }
    const out = [];
    for (let k = t.n; k > 0; k = from[k]) out.unshift({rows: lays[k].rows.map(([a, b]) => rowText(t, a, b)), w: lays[k].w});
    return out;
  }

  const clean = (text) => String(text == null ? '' : text).replace(/\s+/g, ' ').trim();

  // lines: [{time, text}] (time: Date.now() when it began); options: origin, the Date.now() the times count
  // from (when captions started: default the first line's); lead, ms to start every cue earlier (the time a
  // word takes to show); minMs, maxMs. Gives [{start, end, rows}], ms from origin, in order, apart.
  function cues(lines, options = {}) {
    const o = Object.assign({}, DEFAULTS, options);
    const items = (lines || []).map((l, n) => ({time: Number(l && l.time), text: clean(l && l.text), n}))
      .filter(l => l.text && Number.isFinite(l.time))
      .sort((a, b) => a.time - b.time || a.n - b.n);
    if (!items.length) return [];
    const origin = Number.isFinite(o.origin) && o.origin > 0 ? o.origin : items[0].time;
    const at = (t) => Math.max(0, t - origin - o.lead);
    const planned = [];
    items.forEach((l, n) => {
      const kind = HAS_CJK.test(l.text) ? (KANA.test(l.text) ? JAPANESE : CHINESE) : LATIN;
      const parts = split(l.text, kind.cols);
      const total = parts.reduce((w, p) => w + p.w, 0) || 1;
      const start = at(l.time), next = n + 1 < items.length ? at(items[n + 1].time) : Infinity;
      // a long line's later cues start part-way through it, at the pace it was spoken
      const spoken = Math.max(0, Math.min(next - start, 1000 * total / kind.speak));
      let before = 0;
      for (const p of parts) {
        planned.push({start: start + spoken * before / total, rows: p.rows,
                      read: Math.min(o.maxMs, Math.max(o.minMs, 1000 + 1000 * p.w / kind.read))});
        before += p.w;
      }
    });
    const out = [];
    let free = 0;  // where the cue before ends: nothing starts before it
    planned.forEach((c, k) => {
      const start = Math.max(Math.round(c.start), free);
      const next = k + 1 < planned.length ? Math.round(planned[k + 1].start) : null;
      let end = next === null ? start + Math.round(c.read) : Math.min(next, start + o.maxMs);
      end = Math.max(end, start + o.minMs);
      out.push({start, end, rows: c.rows});
      free = end;
    });
    return out;
  }

  const pad = (n, d = 2) => String(n).padStart(d, '0');
  // 3723004 -> 01:02:03,004 (SubRip) or 01:02:03.004 (WebVTT)
  function stamp(ms, mark) {
    ms = Math.max(0, Math.round(ms));
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${mark}${pad(ms % 1000, 3)}`;
  }

  // SubRip: numbered cues, blank lines between; Windows line ends, which every player reads
  function srt(list) {
    return list.map((c, i) => [String(i + 1), stamp(c.start, ',') + ' --> ' + stamp(c.end, ','),
      ...c.rows.map(r => r.replace(/-->/g, '→'))].join('\r\n') + '\r\n').join('\r\n');
  }

  // WebVTT: the same, with the text's <, > and & written as the format needs; note: a comment at the top
  function vtt(list, note) {
    const esc = (r) => r.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let out = 'WEBVTT\n\n';
    if (note) out += 'NOTE ' + clean(note).replace(/-->/g, '→') + '\n\n';
    return out + list.map((c, i) => [String(i + 1), stamp(c.start, '.') + ' --> ' + stamp(c.end, '.'),
      ...c.rows.map(esc)].join('\n') + '\n').join('\n');
  }

  return {cues, srt, vtt, stamp, width, split: (text, cols = LATIN.cols) => split(clean(text), cols)};
})();

if (typeof module !== 'undefined') module.exports = Subtitles;
