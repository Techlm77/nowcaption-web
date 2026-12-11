// NowCaption Web: text that a beam search may still change, held steady once it has been on screen a while.
// A port of the desktop app's src/nowcaption/engine/steady.py (1.2.7); its notes, in short:
//
// Greedy search never takes a token back, so the recognizer's text only grows, and the Captioner keeps
// character offsets into it. Beam search (Chinese, 2 paths) keeps several guesses and gives the best one
// so far: a later syllable can make another guess better, and words already shown change (for Chinese
// about 30 rewrites per 1,000 characters, of text shown for a median 0.7 s). Words that change after they
// have been read are hard to follow, so SteadyText freezes the shown text from the start up to the last
// whole word that has been on screen HOLD_S unchanged, and everything the Captioner has made into lines;
// only the newer tail may change. A rewrite inside the frozen text is not shown: the recognizer's text
// after the point that matches the frozen text's end is shown after it. On Chinese, freezing after 0.5 s
// keeps most of what the beam search gains.
//
// Time is the audio fed to the stream, in seconds: the page feeds it as it arrives, so it is time on
// screen, and tests that feed faster than real time get the same result.
// Offsets are in UTF-16 units here (Python counts characters); no model writes a character outside the
// BMP, and a freeze never ends inside one.
'use strict';

if (typeof module !== 'undefined' && typeof CJK_CLOSE === 'undefined') Object.assign(globalThis, require('./words.js'));  // Node

const HOLD_S = 0.5;      // a word shown unchanged this long never changes again
const TAIL_WORDS = 48;   // the words at the end of the frozen text matched when the recognizer rewrites it
const SLACK = 400;       // characters either side of where they are looked for in the recognizer's text
const STEADY_MARKS = CJK_CLOSE + CJK_OPEN + '.,?!;:…"\'()[]¿¡«»“”‘’-';  // what may stand around a word
const ALNUM = /^[\p{L}\p{N}]+$/u;  // Python's str.isalnum(): letters and digits of any script

const isAlnum = (s) => ALNUM.test(s);

// Whether text's last word is whole: a Chinese character (or kana) or a full-width closing mark. Nothing
// joins those, but a Latin word may still grow ("pl" into "plus").
function wholeAtEnd(text) {
  const c = lastChar(text);
  return !c || (c.length === 1 && CJK_CLOSE.includes(c)) || hasCjk(c);
}

// Whether the word before index at of text is whole there: a space follows it, or it is a Chinese
// character with a closing mark after it ("场" of "场，": the mark may still change, the character not).
function wholeBefore(text, at) {
  return text[at] === ' ' || (CJK_CLOSE.includes(text[at]) && hasCjk(lastChar(text.slice(0, at))));
}

function commonPrefix(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

function stripMarks(word, start = true) {
  let a = 0, b = word.length;
  if (start) while (a < b && STEADY_MARKS.includes(word[a])) a++;
  while (b > a && STEADY_MARKS.includes(word[b - 1])) b--;
  return word.slice(a, b);
}

// a word without the marks around it, for matching ("啊，" is "啊", "Hallo," is "Hallo")
function bare(word) { return stripMarks(word) || word; }

function bisectRight(xs, x) {
  let lo = 0, hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < xs[mid]) hi = mid; else lo = mid + 1;
  }
  return lo;
}

// Where the shown text goes on in raw after kept, when raw no longer starts with it (the recognizer
// rewrote frozen words): after the stretch of raw that is fewest word edits from kept's last TAIL_WORDS
// words (marks around words ignored), found near where kept ends; of those, the one whose last word is
// kept's last word, then the one ending nearest to where kept ends. The end comes before a space when
// kept ends inside a word or after one (or at the start of a word when kept ends with a space), so words
// never run together, and before the marks after the matching word that kept has without them.
function realigned(kept, raw) {
  let tail = [...kept.matchAll(/\S+/g)].slice(-(TAIL_WORDS + 1));
  const whole = tail.length <= TAIL_WORDS;  // kept's start must then be raw's start too
  if (!whole) tail = tail.slice(1);
  const pattern = tail.map(m => bare(m[0]));
  let lo = 0;
  if (!whole) {
    const end = Math.max(0, tail[0].index - SLACK);
    lo = (end > 0 ? raw.lastIndexOf(' ', end - 1) : -1) + 1;
  }
  const spans = [], re = /\S+/g, window = raw.slice(0, kept.length + SLACK);
  re.lastIndex = lo;
  for (let m; (m = re.exec(window));) spans.push([m.index, m.index + m[0].length]);
  const ids = new Map();
  const codes = spans.map(([a, b]) => {
    const w = bare(raw.slice(a, b));
    if (!ids.has(w)) ids.set(w, ids.size);
    return ids.get(w);
  });
  // Edit distance of the pattern against every stretch of raw ending at each word (starting at the first
  // word if whole, anywhere otherwise): a row of the table per word of the pattern.
  const n = spans.length;
  let row = Array.from({length: n + 1}, (_, j) => (whole ? j : 0));
  for (const w of pattern) {
    const id = ids.has(w) ? ids.get(w) : -1;
    const next = new Array(n + 1);
    next[0] = row[0] + 1;
    for (let j = 1; j <= n; j++) next[j] = Math.min(row[j] + 1, row[j - 1] + (codes[j - 1] !== id ? 1 : 0));
    for (let j = 1; j <= n; j++) next[j] = Math.min(next[j], next[j - 1] + 1);  // a run of insertions
    row = next;
  }
  const lastWord = pattern.length ? pattern[pattern.length - 1] : null;
  const last = lastWord !== null && ids.has(lastWord) ? ids.get(lastWord) : -1;
  const ends = (j) => (j ? spans[j - 1][1] : lo);
  let j = 0, best = null;
  for (let k = 0; k <= n; k++) {
    const key = [row[k], k && codes[k - 1] === last ? 0 : 1, Math.abs(ends(k) - kept.length), k];
    if (best === null || key[0] < best[0] || (key[0] === best[0] && (key[1] < best[1] ||
        (key[1] === best[1] && key[2] < best[2])))) {
      best = key;
      j = k;
    }
  }
  if (kept.endsWith(' ')) return j < n ? spans[j][0] : raw.length;
  if (!j) return lo ? lo - 1 : 0;
  let end = spans[j - 1][1];
  if (!STEADY_MARKS.includes(kept.slice(-1))) {  // the marks after the matching word are shown after kept's
    const word = raw.slice(spans[j - 1][0], end);
    end -= Math.min(word.length - stripMarks(word, false).length, word.length - 1);
  }
  return end;
}

// The recognizer's text as shown while it may still be rewritten: shown = kept + raw[at:], where kept is
// the frozen start that never changes again and raw the recognizer's latest text.
class SteadyText {
  constructor(holdS = HOLD_S) {
    this.holdS = holdS;
    this.reset();
  }

  // a new or reset stream: nothing shown, nothing frozen
  reset() {
    this.raw = '';
    this.kept = '';
    this.at = 0;
    this.since = [];     // when each character of raw[at:] was first shown as it is now
    this.short = false;  // kept goes on past the end of raw (the recognizer took words out of it)
    this.open = false;   // kept ends inside a word the Captioner made into a line (it may go on)
  }

  get text() { return this.kept + this.raw.slice(this.at); }

  // Freeze the first n characters of the shown text (the Captioner made them into lines).
  hold(n) {
    const k = Math.min(n - this.kept.length, this.raw.length - this.at);
    if (k > 0) {
      this.keep(k);
      const next = this.raw.slice(this.at, this.at + 1);
      this.open = isAlnum(lastChar(this.raw.slice(0, this.at)) + next);
    }
  }

  // The shown text for the recognizer's new text raw at time now (seconds of audio fed).
  update(raw, now) {
    this.freeze(now);
    const old = this.raw, kept = this.kept, n = kept.length;
    let at;
    if (raw.startsWith(kept) && !this.grows(raw, n)) {
      at = n;  // as nearly always: no frozen word changed
      this.short = false;
    } else if (!this.short && raw.slice(0, this.at) === old.slice(0, this.at) && !this.grows(raw, this.at)) {
      at = this.at;  // a rewrite of frozen words, unchanged since the last update
    } else {
      at = realigned(kept, raw);
      this.short = at >= raw.length;
    }
    const same = commonPrefix(old.slice(this.at), raw.slice(at));
    this.since = this.since.slice(0, same).concat(new Array(Math.max(0, raw.length - at - same)).fill(now));
    this.raw = raw;
    this.at = at;
    return this.text;
  }

  // whether raw makes kept's last word longer ("cat" into "cats"; "cat," is a mark after it)
  grows(raw, at) {
    return !this.open && at < raw.length && isAlnum(raw[at]) && isAlnum(this.kept.slice(-1));
  }

  // freeze the words that have been shown unchanged for holdS by now
  freeze(now) {
    let k = bisectRight(this.since, now - this.holdS);
    if (!k) return;
    const tail = this.raw.slice(this.at);
    if (!(k === tail.length && wholeAtEnd(tail))) {
      let j = Math.min(k, tail.length - 1);
      while (j > 0 && !wholeBefore(tail, j)) j--;
      k = j;
    }
    if (k > 0) {
      this.keep(k);
      this.open = false;
    }
  }

  keep(k) {
    this.kept += this.raw.slice(this.at, this.at + k);
    this.at += k;
    this.since.splice(0, k);
  }
}

if (typeof module !== 'undefined') module.exports = {SteadyText, realigned, HOLD_S};
