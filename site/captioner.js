// NowCaption Web: the desktop app's Captioner (src/nowcaption/engine/captioner.py, 1.2.7), ported to
// JavaScript for English with greedy search. It runs in the engine worker: audio in (16 kHz float),
// caption passage and finished lines out. What it keeps from the app:
//   - a new stream is warmed up with 0.96 s of silence (the model shows the first words late without it);
//   - digital silence (exact zeros: a tab with nothing playing) is decoded for 1 s, then the last
//     words are flushed once with 0.8 s of zeros and a new stream starts (1.2.7's silence fix);
//   - 0.8 s without new words, or 160 characters, ends a caption line;
//   - the newest 2 finished lines and the words being spoken are punctuated together as one passage,
//     older lines keep the punctuation they were shown with, so text on screen never jumps;
//   - a word the model repeats on one 80 ms frame is dropped (tokens.py).
'use strict';

const RATE = 16000;
const SILENCE_FLUSH_S = 1.0;
const WARMUP_S = 0.96;
const PAUSE_S = 0.8;
const MAX_LINE = 160;
const DISPLAY_LINES = 60;
const LIVE_LINES = 2;
const SAME_FRAME_S = 0.005;
const STREAM_RESET_CHARS = 20000;

// The recognizer's text from its tokens, without a word that copies the word before it and starts
// on the frame where that word ended (tokens.py). The last word is held back while it may still grow
// into such a copy.
function joinTokens(tokens, times) {
  const n = tokens.length;
  if (!times || times.length !== n) return tokens.join('').trim();
  const copies = [];
  for (let i = 1; i < n; i++) {
    if (Math.abs(times[i] - times[i - 1]) >= SAME_FRAME_S || tokens[i][0] !== ' ') continue;
    let first = i - 1;
    while (first && tokens[first][0] !== ' ') first--;
    let end = i + 1;
    while (end < n && tokens[end][0] !== ' ') end++;
    const before = tokens.slice(first, i).join(''), word = tokens.slice(i, end).join('');
    if (word === before || (end === n && before.startsWith(word))) copies.push([i, end]);
  }
  if (!copies.length) return tokens.join('').trim();
  const kept = [];
  let at = 0;
  for (const [first, end] of copies) {
    kept.push(...tokens.slice(at, first));
    at = end;
  }
  kept.push(...tokens.slice(at));
  return kept.join('').trim();
}

// The user's word list (the desktop app's words.py, English): words the model mishears and how to
// write them. Each fix is [heard, write]: every time the model says heard (whole words, any case),
// write is shown instead ("in video" -> "Nvidia"). Without heard, write only sets the spelling
// ("NVIDIA") wherever the model hears it right. Applied to the raw words (heard) and, after
// punctuation, to the punctuated words (spelled), keeping their marks: "nvidia's." -> "Nvidia's.".
const EDGE_MARKS = '.,?!;:"\'()[]¿¡…“”‘’«»-';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsOf = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const phrase = (text) => new RegExp("(?<![\\w'])" + wordsOf(text).map(escapeRe).join('\\s+') + "(?![\\w'])", 'g');

class WordFixes {
  constructor(fixes = []) {
    this.fixes = [];
    const swaps = [], spell = new Map();
    for (const [h, w] of fixes) {
      const write = wordsOf(w).join(' '), heard = wordsOf(h).join(' ').toLowerCase();
      if (!write) continue;
      this.fixes.push([heard, write]);
      const words = wordsOf(write);
      spell.set(words.map(x => x.toLowerCase()).join(' '), words);
      if (heard && heard !== write.toLowerCase()) swaps.push([heard, write.toLowerCase()]);
    }
    swaps.sort((a, b) => b[0].length - a[0].length);  // "and video card" before "and video"
    this.swaps = swaps.map(([heard, write]) => [phrase(heard), phrase(write), write]);
    this.spell = [...spell.entries()].map(([k, v]) => [k.split(' '), v]).sort((a, b) => b[0].length - a[0].length);
  }

  get size() { return this.fixes.length; }

  heard(raw) {
    for (const [heard, right, write] of this.swaps) {
      heard.lastIndex = 0;
      if (!heard.test(raw)) continue;
      const spans = [...raw.matchAll(right)].map(m => [m.index, m.index + m[0].length]);
      raw = raw.replace(heard, (m, offset) =>
        spans.some(([a, b]) => a <= offset && offset + m.length <= b) ? m : write);
    }
    return raw;
  }

  static core(word) {
    let start = 0, end = word.length;
    while (start < end && EDGE_MARKS.includes(word[start])) start++;
    while (end > start && EDGE_MARKS.includes(word[end - 1])) end--;
    const core = word.slice(start, end);
    for (const s of ["'s", '’s'])
      if (core.length > 2 && core.toLowerCase().endsWith(s))
        return [word.slice(0, start), core.slice(0, -2), core.slice(-2) + word.slice(end)];
    return [word.slice(0, start), core, word.slice(end)];
  }

  spelled(words) {
    if (!this.spell.length) return words;
    const out = words.slice(), cores = out.map(w => WordFixes.core(w));
    let i = 0;
    while (i < out.length) {
      let matched = false;
      for (const [key, spelling] of this.spell) {
        const n = key.length;
        if (i + n > out.length) continue;
        let same = true;
        for (let j = 0; j < n && same; j++) same = cores[i + j][1].toLowerCase() === key[j];
        if (!same) continue;
        for (let j = 0; j < n; j++) {
          const [before, core, after] = cores[i + j];
          if (core !== spelling[j]) out[i + j] = before + spelling[j] + after;
        }
        i += n;
        matched = true;
        break;
      }
      if (!matched) i++;
    }
    return out;
  }
}

// Sentence case for all-lower or all-upper text; mixed case is kept.
function tidy(text) {
  text = text.trim();
  if (!text || (text !== text.toLowerCase() && text !== text.toUpperCase())) return text;
  text = text.toLowerCase().replace(/\bi\b/g, 'I');
  return text[0].toUpperCase() + text.slice(1);
}

// Where a running line longer than MAX_LINE ends: after its last word that fits.
function lineCut(text) {
  const space = text.lastIndexOf(' ', MAX_LINE - 1);
  if (space >= 0) return space + 1;
  const first = text.indexOf(' ');
  return first >= 0 ? first + 1 : 0;
}

class Captioner {
  // engine: {createStream(), acceptWaveform(stream, samples), decodeReady(stream) -> bool (ran),
  //          result(stream) -> {tokens, timestamps, text}, freeStream(stream)}
  // punct: null or {addPunct(text) -> text}
  // onUpdate(passage), onLine({time, text}) for each line that leaves the live passage (final).
  constructor(engine, punct, onUpdate, onLine) {
    this.engine = engine;
    this.punct = punct;
    this.onUpdate = onUpdate;
    this.onLine = onLine;
    this.fixes = new WordFixes();
    this.clear(true);
  }

  // A new word list: its spelling applies to the lines still live and the words being spoken; what
  // it says the model mishears, to words heard from now on.
  setFixes(list) {
    this.fixes = new WordFixes(list || []);
    this.liveKey = null;
    if (this.partial.trim() || this.count > this.settled) this.update();
  }

  spell(text) {
    return this.fixes.size ? this.fixes.spelled(text.split(/\s+/).filter(Boolean)).join(' ') : text;
  }

  clear(quiet = false) {
    if (this.stream) this.engine.freeStream(this.stream);
    this.stream = this.engine.createStream();
    this.primed = false;
    this.result = null;
    this.recent = [];      // finished lines not yet settled, plus the newest settled one: {time, raw}
    this.first = 0;        // line number of recent[0]
    this.settled = 0;      // lines whose punctuation is frozen
    this.shown = [];       // settled lines' text as shown (the last DISPLAY_LINES)
    this.live = [];        // words of the live passage as last shown
    this.liveKey = null;
    this.liveInput = null; // {ctx, words} the live passage was punctuated from
    this.liveExact = true; // false while the last word's punctuation is copied (see grown)
    this.done = 0;
    this.partial = '';
    this.partialSince = null;
    this.quiet = 0;
    this.silentFor = 0;
    this.flushed = true;
    if (!quiet) this.update();
  }

  get count() { return this.first + this.recent.length; }

  format(text) {
    text = text.trim();
    if (this.punct && text && (text === text.toLowerCase() || text === text.toUpperCase())) {
      try {
        return this.spell(this.punct.addPunct(text.toLowerCase()).replace(/[,;]+$/, ''));
      } catch (e) {
        this.punct = null;  // keep captioning without punctuation rather than stop
      }
    }
    return this.spell(tidy(text));
  }

  feed(samples) {  // Float32Array at 16 kHz
    let zero = true;
    for (let i = 0; i < samples.length; i++) if (samples[i] !== 0) { zero = false; break; }
    if (zero) {
      this.silentFor += samples.length / RATE;
      if (this.silentFor < SILENCE_FLUSH_S) return this.decode(new Float32Array(samples.length));
      return this.flush();
    }
    this.silentFor = 0;
    this.flushed = false;
    this.decode(samples);
  }

  flush() {
    if (this.flushed) return;
    this.flushed = true;
    this.decode(new Float32Array(Math.round(0.8 * RATE)), true);
    if (this.silentFor >= SILENCE_FLUSH_S && this.result && !this.partial.trim()) this.restart(true);
  }

  decode(samples, force = false) {
    const s = this.stream;
    if (!this.primed) {
      this.primed = true;
      const warm = new Float32Array(Math.round(WARMUP_S * RATE) + samples.length);
      warm.set(samples, warm.length - samples.length);
      this.engine.acceptWaveform(s, warm);
    } else {
      this.engine.acceptWaveform(s, samples);
    }
    const ran = this.engine.decodeReady(s);
    if (ran || this.result === null) {
      const r = this.engine.result(s);
      this.result = joinTokens(r.tokens || [], r.timestamps || []) || (r.text || '').trim();
    }
    const text = this.result;
    let fresh = text.slice(this.done), committed = false;
    this.quiet = fresh !== this.partial ? 0 : this.quiet + samples.length / RATE;
    if (fresh.trim() && (force || this.quiet >= PAUSE_S || fresh.length > MAX_LINE)) {
      let cut = fresh.length;
      if (!force && fresh.length > MAX_LINE) cut = lineCut(fresh);
      if (cut) {
        const raw = fresh.slice(0, cut).trim();
        if (raw) this.addLine(raw);
        this.done += cut;
        fresh = fresh.slice(cut);
        committed = true;
        if (text.length > STREAM_RESET_CHARS && !fresh.trim()) this.restart(false);
      }
    }
    if (committed || fresh !== this.partial) {
      if (!fresh.trim()) this.partialSince = null;
      else if (committed || !this.partial.trim()) this.partialSince = Date.now();
      this.partial = fresh;
      this.update(!committed);
    }
  }

  restart(newStream) {
    if (newStream) {
      this.engine.freeStream(this.stream);
      this.stream = this.engine.createStream();
      this.engine.acceptWaveform(this.stream, new Float32Array(Math.round(WARMUP_S * RATE)));
      this.engine.decodeReady(this.stream);
    } else {
      this.engine.reset(this.stream);
    }
    this.done = 0;
    this.result = null;
  }

  addLine(raw) {
    this.recent.push({time: this.partialSince || Date.now(), raw: this.fixes.size ? this.fixes.heard(raw) : raw});
    if (this.count - this.settled > DISPLAY_LINES + LIVE_LINES) this.settle();
  }

  // Freeze the punctuation of all but the newest `live` lines.
  settle(live = LIVE_LINES) {
    while (this.count - this.settled > live) {
      const line = this.recent[this.settled - this.first];
      const n = line.raw.split(/\s+/).filter(Boolean).length;
      let text;
      if (this.live.length >= n) {
        text = this.live.slice(0, n).join(' ');
        this.live = this.live.slice(n);
      } else {
        this.live = [];
        text = this.format(line.raw);
      }
      this.shown.push(text);
      this.settled++;
      this.liveKey = null;
      this.liveInput = null;
      if (this.onLine) this.onLine({time: line.time, text});
    }
    if (this.shown.length > DISPLAY_LINES) this.shown.splice(0, this.shown.length - DISPLAY_LINES);
    const keep = Math.max(this.first, this.settled - 1);
    this.recent.splice(0, keep - this.first);
    this.first = keep;
  }

  punctuated(context, words) {
    if (!words.length) return [];
    const out = this.format(context.concat(words).join(' ')).split(/\s+/).filter(Boolean);
    if (out.length === context.length + words.length) return out.slice(context.length);
    return this.format(words.join(' ')).split(/\s+/).filter(Boolean);
  }

  // The passage as last shown, with its last word grown into words' last word and cased and
  // punctuated like it ("Annie." becomes "Annie's."), or null if anything else changed. The model
  // spells long words out a piece at a time; in WebAssembly the punctuation model takes 30-40 ms
  // a run, so a word that only grew reuses the punctuation already shown for it.
  grown(ctx, words) {
    const old = this.liveInput, live = this.live;
    if (!old || !words.length || old.ctx.join(' ') !== ctx.join(' ') || old.words.length !== words.length) return null;
    for (let i = 0; i < words.length - 1; i++) if (old.words[i] !== words[i]) return null;
    const before = old.words[old.words.length - 1], after = words[words.length - 1];
    const shown = live.length === old.words.length ? live[live.length - 1] : '';
    const core = shown.replace(/[.,?!]+$/, '');
    if (!after.startsWith(before) || core.toLowerCase() !== before) return null;
    let word;
    if (core === before) word = after;
    else if (core === before[0].toUpperCase() + before.slice(1) && before !== 'i') word = after[0].toUpperCase() + after.slice(1);
    else return null;
    const out = live.slice(0, -1).concat([word + shown.slice(core.length)]);
    return this.fixes.size ? this.fixes.spelled(out) : out;  // it may have grown into a listed word
  }

  // The settled lines still shown, and the live passage (the newest lines + the words being spoken).
  // growing: only the words being spoken changed (no line finished).
  passage(growing = false) {
    if (!this.liveExact && this.liveInput && this.count - this.settled > LIVE_LINES) {
      this.live = this.punctuated(this.liveInput.ctx, this.liveInput.words);  // lines freeze fully punctuated
      this.liveExact = true;
    }
    this.settle();
    const ctx = this.settled ? this.recent[this.settled - 1 - this.first].raw.split(/\s+/).filter(Boolean) : [];
    const liveLines = this.recent.slice(this.settled - this.first).map(l => l.raw);
    const partial = this.fixes.size ? this.fixes.heard(this.partial.trim()) : this.partial.trim();
    const words = liveLines.concat(partial ? [partial] : []).join(' ').split(/\s+/).filter(Boolean);
    const key = ctx.join(' ') + '\u0000' + words.join(' ');
    if (key !== this.liveKey || !(growing || this.liveExact)) {
      const out = growing && key !== this.liveKey ? this.grown(ctx, words) : null;
      this.liveExact = out === null;
      this.live = out === null ? this.punctuated(ctx, words) : out;
      this.liveKey = key;
      this.liveInput = {ctx, words};
    }
    // how many of the live words are the words still being spoken (shown lighter)
    const spoken = partial ? partial.split(/\s+/).length : 0;
    return {
      settled: this.shown.join(' '),
      live: this.live.slice(0, Math.max(0, this.live.length - spoken)).join(' '),
      growing: this.live.slice(Math.max(0, this.live.length - spoken)).join(' '),
    };
  }

  update(growing = false) {
    if (this.onUpdate) this.onUpdate(this.passage(growing));
  }

  // Everything still pending (live lines and the words being spoken) becomes final.
  finish() {
    const raw = this.partial.trim();
    if (raw) this.addLine(raw);
    this.partial = '';
    this.partialSince = null;
    this.passage();
    this.settle(0);
    this.update();
  }
}

if (typeof module !== 'undefined') module.exports = {Captioner, WordFixes, joinTokens, tidy, lineCut};
