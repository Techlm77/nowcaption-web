// NowCaption Web: the desktop app's Captioner (src/nowcaption/engine/captioner.py, 1.2.7), ported to
// JavaScript. It runs in the engine worker: audio in (16 kHz float), caption passage and finished lines
// out. What it keeps from the app:
//   - a new stream is warmed up with 0.96 s of silence (the model shows the first words late without it);
//   - digital silence (exact zeros: a tab with nothing playing) is decoded for 1 s, then the last
//     words are flushed once with 0.8 s of zeros and the stream starts again (1.2.7's silence fix);
//   - 0.8 s without new words, or 160 characters, ends a caption line;
//   - English: the newest 2 finished lines and the words being spoken are punctuated together as one
//     passage, older lines keep the punctuation they were shown with, so text on screen never jumps;
//   - a language pack's model writes its own capitals and punctuation (cased): its words are shown as
//     written, with two habits put right (LATE_MARKS, OPENERS). Chinese is handled as one word per
//     character (words.js) and shown without spaces;
//   - a beam search (Chinese) can change words it has already given: its text is held steady (steady.js);
//   - a word the model repeats on one 80 ms frame is dropped (tokens.py);
//   - two people talking at once: when the model is left following the voice that stopped, a fresh stream
//     decodes the last 3 s again and takes over (unstick: the app's two-voices fix, after 1.2.7);
//   - the profanity filter (profanity.js) comes last, after the word fixes: on the passage each update shows,
//     as one text, and on each line as it is finished, as the app's Captioner applies it.
// Needs words.js and steady.js loaded first (importScripts in the worker; require in Node); the profanity
// filter is handed in (setProfanity).
'use strict';

if (typeof module !== 'undefined' && typeof SteadyText === 'undefined') {  // Node (tests)
  Object.assign(globalThis, require('./words.js'));
  Object.assign(globalThis, require('./steady.js'));
}

const RATE = 16000;
const SILENCE_FLUSH_S = 1.0;
const WARMUP_S = 0.96;
const PAUSE_S = 0.8;
const MAX_LINE = 160;
const DISPLAY_LINES = 60;
const LIVE_LINES = 2;
const SAME_FRAME_S = 0.005;
const STREAM_RESET_CHARS = 20000;
// A beam search's stream starts again at the first natural break after this many characters, and after
// every pause in digital silence: sherpa-onnx's beam search compares whole token histories at every step,
// so its CPU grew with the stream, and guesses that differ only in words long finished fill its paths.
const BEAM_RESET_CHARS = 1000;
// Two people talking at once: the model follows the louder voice, and when that voice stops it can ignore
// the one still talking until the overlap leaves its memory of the last 5.6 s of sound (the encoder's left
// context), so captions stopped for 5 to 8 s (see unstick). After STALL_S of sound no quieter than
// STALL_LEVEL of the speech words came with (20 dB: on a call one person can be that much quieter than
// another) and no new word, the last STALL_BACK_S of sound is decoded again on a fresh stream; if that finds
// words, captions go on from it. A fresh stream that finds none waits twice as long before the next try, up
// to STALL_MAX_S. Loudness is measured over the last LOUD_S: 40 ms pieces of quiet speech are often quieter
// still. Only when words were coming (STALL_ARM_WORDS in the STALL_ARM_S before the last one), and at most
// once in STALL_EVERY_S: music and noise rarely give words that fast, and a fresh stream would only guess.
const STALL_S = 1.2;
const STALL_BACK_S = 3.0;
const STALL_LEVEL = 0.1;
const STALL_FLOOR = 100 / 32768;  // sound quieter than this never counts as speech
const STALL_MAX_S = 8.0;
const LOUD_S = 0.5;
const STALL_ARM_WORDS = 3;
const STALL_ARM_S = 3.0;
const STALL_EVERY_S = 10.0;
// A model that writes its own punctuation often ends a sentence only once it hears the next one begin:
// after a pause, the full stop or question mark came first in the next line in 30 of 39 German and 15 of
// 39 Spanish test sentences. It goes back to the end of the line it belongs to (Persian's ، ؛ ؟ too).
const LATE_MARKS = new RegExp('^\\s*([.?!,;:…»)' + CJK_CLOSE + ARABIC_MARKS + ']+)(?=\\s|$)', 'u');
// The end of a phrase in Chinese, where a line too long goes on in the next (see lineCut).
const PHRASE_END = new RegExp('[.,?!;:…' + CJK_CLOSE + ARABIC_MARKS + '] ', 'gu');
// Opening question and exclamation marks that the model wrote straight after the word or mark before
// them (Spanish ",¿cierto?"): a space goes in front of them. It only adds a space in front of a mark
// already there, so text read earlier stays the start of the text read later.
const OPENERS = /(?<=[^\s¿¡(«"“])([¿¡])/gu;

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
// Words are of any script ("año", "кот"), and Chinese a character at a time (units, words.js).
const EDGE_MARKS = '.,?!;:"\'()[]¿¡…“”‘’«»-' + CJK_OPEN + CJK_CLOSE + '،؛؟';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsOf = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const phrase = (text) => new RegExp("(?<![\\p{L}\\p{N}_'])" + units(text).map(escapeRe).join('\\s+') + "(?![\\p{L}\\p{N}_'])", 'gu');

class WordFixes {
  constructor(fixes = []) {
    this.fixes = [];
    const swaps = [], spell = new Map();
    for (const [h, w] of fixes) {
      const write = wordsOf(w).join(' '), heard = wordsOf(h).join(' ').toLowerCase();
      if (!write) continue;
      this.fixes.push([heard, write]);
      const words = units(write);
      spell.set(words.map(x => x.toLowerCase()).join(' '), words);
      if (heard && heard !== write.toLowerCase()) swaps.push([units(heard).join(' '), units(write.toLowerCase()).join(' ')]);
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

// Words as people read them (Chinese without spaces between characters; tight: Japanese, see words.js TIGHT).
function show(words, tight = false) {
  const text = words.join(' ');
  return hasCjk(text) ? joined(words, tight) : text;
}

// Sentence case for all-lower or all-upper text; mixed case is kept.
function tidy(text) {
  text = text.trim();
  if (!text || (text !== text.toLowerCase() && text !== text.toUpperCase())) return text;
  text = text.toLowerCase().replace(/\bi\b/g, 'I');
  return text[0].toUpperCase() + text.slice(1);
}

// Where a running line longer than MAX_LINE ends (0: not yet, it is one word still growing): after its
// last word that fits. Chinese has a space after every character, so it ends after the last comma or
// full stop in the second half instead, if there is one: the words go on unbroken in the next line,
// but a line is a row of its own in the transcript.
function lineCut(text) {
  const space = text.lastIndexOf(' ', MAX_LINE - 1);
  let cut = space >= 0 ? space + 1 : text.indexOf(' ') + 1;
  if (cut && hasCjk(text)) {
    const head = text.slice(0, MAX_LINE + 1);
    PHRASE_END.lastIndex = MAX_LINE >> 1;
    for (let m; (m = PHRASE_END.exec(head));) cut = m.index + m[0].length;
  }
  return cut;
}

// A block's sum of squares, as the app's float(np.dot(samples, samples)) gives it: a float32 number. The
// app's BLAS adds in float32, in an order of its own (it depends on the CPU); here the sum is in float64 and
// rounded once to float32, so the two differ by at most a few units in the last place.
function energy(samples) {
  let e = 0;
  for (let i = 0; i < samples.length; i++) e += samples[i] * samples[i];
  return Math.fround(e);
}

class Captioner {
  // engine: {createStream(), acceptWaveform(stream, samples), decodeReady(stream) -> bool (ran),
  //          result(stream) -> {tokens, timestamps, text}, reset(stream), freeStream(stream)}
  // punct: null or {addPunct(text) -> text}
  // onUpdate(passage), onLine({time, text}) for each line that leaves the live passage (final).
  // options: {cased: the model writes its own capitals and punctuation (a language pack's), so its words
  //           are shown as written; rewrites: it decodes with beam search, which can change words it has
  //           already given, so its text is held steady (SteadyText); tight: its language runs Latin words on
  //           with its own characters (Japanese, words.js TIGHT)}
  constructor(engine, punct, onUpdate, onLine, options = {}) {
    this.engine = engine;
    this.punct = punct;
    this.onUpdate = onUpdate;
    this.onLine = onLine;
    this.cased = !!options.cased;
    this.tight = !!options.tight;
    this.steady = options.rewrites ? new SteadyText() : null;
    this.fixes = new WordFixes();
    this.profanity = null;  // the profanity filter (a Profanity.Filter), or null for none
    // seconds of sound watched; when a fresh stream last took over (see unstick). Kept by clear(), as in the app.
    this.clock = 0;
    this.lastUnstick = -STALL_EVERY_S;
    this.level = 0;    // how loud the sound was when words came (see STALL_LEVEL)
    this.unstuck = 0;  // times a fresh stream took over (see unstick)
    this.clear(true);
  }

  // A new word list: its spelling applies to the lines still live and the words being spoken; what
  // it says the model mishears, to words heard from now on.
  setFixes(list) {
    this.fixes = new WordFixes(list || []);
    this.liveKey = null;
    if (this.partial.trim() || this.count > this.settled) this.update();
  }

  // A new profanity filter (another mode): the passage on screen shows it at once; lines already finished
  // stay as they were.
  setProfanity(filter) {
    this.profanity = filter && filter.active ? filter : null;
    if (this.shownOut.length || this.partial.trim() || this.count > this.settled) this.update();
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
    this.shown = [];       // settled lines' text as shown (the last DISPLAY_LINES), Chinese spaced
    this.shownOut = [];    // the same lines as people read them (Chinese without spaces)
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
    this.fed = 0;          // seconds of audio the stream has been given: SteadyText's clock
    if (this.steady) this.steady.reset();
    this.watchReset();
    if (!quiet) this.update();
  }

  get count() { return this.first + this.recent.length; }

  // The model's words punctuated and cased, then spelled the word list's way. A cased model's words are
  // kept as it wrote them.
  format(text) {
    text = text.trim();
    if (this.cased) return this.spell(text);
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

  // After the flush in digital silence the stream starts again, warmed up at once, so the next words are
  // captioned exactly as if it had just started: a new stream, or for a beam search the same one reset
  // (on Chinese reset() measured as well or better; for the others a new stream: reset() keeps the
  // feature extractor and made English worse).
  flush() {
    if (this.flushed) return;
    this.flushed = true;
    this.decode(new Float32Array(Math.round(0.8 * RATE)), true);
    if (this.silentFor >= SILENCE_FLUSH_S && this.result && !this.partial.trim()) this.restart(!this.steady);
  }

  decode(samples, force = false) {
    const s = this.stream;
    if (!this.primed) {
      this.primed = true;
      const warm = new Float32Array(Math.round(WARMUP_S * RATE) + samples.length);
      warm.set(samples, warm.length - samples.length);
      this.engine.acceptWaveform(s, warm);
      this.fed += WARMUP_S;
    } else {
      this.engine.acceptWaveform(s, samples);
    }
    this.fed += samples.length / RATE;
    const ran = this.engine.decodeReady(s);
    if (ran || this.result === null) this.read();  // only a decode changes it: one 40 ms block in four
    if (!force) this.watch(samples);
    const text = this.result;
    let fresh = text.slice(this.done), committed = false;
    const late = this.cased ? LATE_MARKS.exec(fresh) : null;
    if (late) {  // the end of the newest finished line's sentence (a stray mark, if there is none)
      if (this.count > this.settled) this.endLine(late[1]);
      this.done += late[0].length;
      fresh = text.slice(this.done);
      if (this.steady) this.steady.hold(this.done);
    }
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
        if (this.steady) this.steady.hold(this.done);  // a finished line never changes
        const limit = this.steady ? BEAM_RESET_CHARS : STREAM_RESET_CHARS;
        if (text.length > limit && !fresh.trim()) this.restart(false);  // bound the stream's text at a natural break
      }
    }
    if (committed || fresh !== this.partial) {
      if (!fresh.trim()) this.partialSince = null;
      else if (committed || !this.partial.trim()) this.partialSince = Date.now();
      this.partial = fresh;
      this.update(!committed);
    }
  }

  // A stream's text, as the recognizer gives it (the app's Recognizer.get_result: tokens.py).
  heardBy(s) {
    const r = this.engine.result(s);
    return joinTokens(r.tokens || [], r.timestamps || []) || (r.text || '').trim();
  }

  // The stream's text after a decode, as shown (see SteadyText).
  read() {
    let text = this.heardBy(this.stream);
    // spaced: Chinese gets a space after each character, so its words are split like any other
    // language's; people read it without them (passage, onLine)
    if (this.cased) text = spaced(text.replace(OPENERS, ' $1'));
    if (this.steady) text = this.steady.update(text, this.fed);  // only the newest words may change
    this.result = text;
  }

  // Nothing to compare with yet: a new stream, or a cleared one (see unstick).
  watchReset() {
    this.heardText = null;   // the text when the last word came
    this.noWord = 0;         // seconds since the last word
    this.stall = 0;          // of them, as loud as speech
    this.stallWait = STALL_S;
    this.recentAudio = [];   // the last STALL_BACK_S of sound
    this.recentLen = 0;
    this.energy = [];        // the last LOUD_S: [sum of squares, samples]
    this.energySum = 0;
    this.energyLen = 0;
    this.words = 0;          // the stream's word count
    this.wordTimes = [];     // when it last grew (see STALL_ARM_S)
  }

  // After a decode: note whether words came, and how loud the sound was.
  watch(samples) {
    const n = samples.length;
    this.recentAudio.push(samples);
    this.recentLen += n;
    while (this.recentLen - this.recentAudio[0].length >= STALL_BACK_S * RATE) this.recentLen -= this.recentAudio.shift().length;
    const e = energy(samples);
    this.energy.push([e, n]);
    this.energySum += e;
    this.energyLen += n;
    while (this.energyLen - this.energy[0][1] >= LOUD_S * RATE) {
      const [e0, n0] = this.energy.shift();
      this.energySum -= e0;
      this.energyLen -= n0;
    }
    const loud = this.energyLen ? Math.sqrt(Math.max(this.energySum, 0) / this.energyLen) : 0;
    this.clock += n / RATE;
    if (this.result !== this.heardText) {
      this.heardText = this.result;
      this.noWord = 0;
      this.stall = 0;
      this.stallWait = STALL_S;
      if (loud) this.level = !this.level ? loud : 0.9 * this.level + 0.1 * loud;
      const words = wordsOf(this.result).length;
      for (let k = Math.min(Math.max(words - this.words, 0), STALL_ARM_WORDS); k > 0; k--) this.wordTimes.push(this.clock);
      this.words = words;
      while (this.wordTimes.length && this.wordTimes[0] < this.clock - STALL_ARM_S) this.wordTimes.shift();
      return;
    }
    this.noWord += n / RATE;
    if (this.level && loud > Math.max(STALL_FLOOR, STALL_LEVEL * this.level)) this.stall += n / RATE;
    if (this.stall >= this.stallWait && this.wordTimes.length >= STALL_ARM_WORDS
        && this.clock - this.lastUnstick >= STALL_EVERY_S) this.unstick();
  }

  // Sound as loud as speech, and no new word for a while: decode the last of it again on a fresh stream,
  // warmed up as a new stream is. If that hears words, the words being spoken become a line and captions go
  // on from the fresh stream (the old one is freed); if not, the fresh one is freed and the next try waits
  // twice as long. Measured in the app, through the Captioner, with a second voice over the first for 2 to
  // 6 s (as loud, or 4 dB louder), then one going on alone: captions that stopped over 2 s longer than
  // without the second voice, English 7 -> 1 of 84, Spanish 6 -> 1 of 118, Chinese (beam search) 13 -> 2
  // of 120; without the second voice, and on music and noise, the same words.
  unstick() {
    const all = new Float32Array(this.recentLen);  // np.concatenate(recent_audio)
    let at = 0;
    for (const x of this.recentAudio) { all.set(x, at); at += x.length; }
    const keep = Math.trunc(Math.min(this.noWord, STALL_BACK_S) * RATE);
    const back = keep ? all.subarray(Math.max(0, all.length - keep)) : all;  // all[-keep:]
    const fresh = this.engine.createStream();
    const warm = new Float32Array(Math.round(WARMUP_S * RATE) + back.length);
    warm.set(back, warm.length - back.length);
    this.engine.acceptWaveform(fresh, warm);
    this.engine.decodeReady(fresh);
    if (!wordsOf(this.heardBy(fresh)).length) {
      this.engine.freeStream(fresh);
      this.stall = 0;
      this.stallWait = Math.min(2 * this.stallWait, STALL_MAX_S);
      return false;
    }
    this.commitPartial();
    this.engine.freeStream(this.stream);
    this.stream = fresh;
    this.done = 0;
    this.result = null;
    this.fed = WARMUP_S + back.length / RATE;
    if (this.steady) this.steady.reset();
    this.read();
    this.watchReset();
    this.heardText = this.result;
    this.words = wordsOf(this.result).length;
    this.lastUnstick = this.clock;
    this.unstuck++;
    return true;
  }

  // The stream starts again at a natural break (nothing is still being spoken): a new one, or the same
  // one reset. A new stream, and a beam search's, is warmed up at once, in the pause, as a new stream is;
  // greedy search's 20,000-character reset is not (as in the app).
  restart(newStream) {
    if (newStream) {
      this.engine.freeStream(this.stream);
      this.stream = this.engine.createStream();
    } else {
      this.engine.reset(this.stream);
    }
    this.done = 0;
    this.result = null;
    this.watchReset();
    if (this.steady) this.steady.reset();
    if (newStream || this.steady) {
      this.engine.acceptWaveform(this.stream, new Float32Array(Math.round(WARMUP_S * RATE)));
      this.fed = WARMUP_S;
      this.engine.decodeReady(this.stream);
    }
  }

  addLine(raw) {
    this.recent.push({time: this.partialSince || Date.now(), raw: this.fixes.size ? this.fixes.heard(raw) : raw});
    if (this.count - this.settled > DISPLAY_LINES + LIVE_LINES) this.settle();
  }

  // Add marks (a full stop, say) to the end of the newest finished line, still live.
  endLine(marks) {
    this.recent[this.count - 1 - this.first].raw += marks;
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
      this.shownOut.push(unspaced(text, this.tight));
      this.settled++;
      this.liveKey = null;
      this.liveInput = null;
      const out = this.shownOut[this.shownOut.length - 1];
      if (this.onLine) this.onLine({time: line.time, text: this.profanity ? this.profanity.apply(out) : out});
    }
    if (this.shown.length > DISPLAY_LINES) {
      this.shown.splice(0, this.shown.length - DISPLAY_LINES);
      this.shownOut.splice(0, this.shownOut.length - DISPLAY_LINES);
    }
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
    const liveWords = this.live.slice(0, Math.max(0, this.live.length - spoken));
    const spokenWords = this.live.slice(Math.max(0, this.live.length - spoken));
    // the settled lines still in the passage: those of its last DISPLAY_LINES lines, live ones included
    const oldest = this.count - DISPLAY_LINES;
    let settled = '';
    for (const t of this.shownOut.slice(Math.max(0, oldest - (this.settled - this.shownOut.length)))) {
      if (t) settled = settled ? settled + gap(settled, t, this.tight) + t : t;
    }
    // As people read them: Chinese without spaces, and through the profanity filter as one passage. gaps: what
    // goes between settled and the live words (or the words being spoken, if no line is live), and between the
    // live words and the words being spoken: a space, nothing inside Chinese, '' where one side is empty.
    let parts = [settled, show(liveWords, this.tight), show(spokenWords, this.tight)];
    if (this.profanity) parts = this.profanity.applyParts(parts);
    const out = {settled: parts[0], live: parts[1], growing: parts[2]};
    const next = out.live || out.growing;
    out.gaps = [out.settled && next ? gap(out.settled, next, this.tight) : '', out.live && out.growing ? gap(out.live, out.growing, this.tight) : ''];
    // since: when the live passage began (its oldest live line's time, or the words being spoken's), so a
    // transcript saved before it is final can still be timed (the page's subtitles)
    const firstLive = this.recent[this.settled - this.first];
    out.since = (firstLive && firstLive.time) || this.partialSince || 0;
    return out;
  }

  update(growing = false) {
    if (this.onUpdate) this.onUpdate(this.passage(growing));
  }

  // The words being spoken become a finished line.
  commitPartial() {
    const raw = this.partial.trim();
    if (raw) this.addLine(raw);
    this.partial = '';
    this.partialSince = null;
  }

  // Everything still pending (live lines and the words being spoken) becomes final.
  finish() {
    this.commitPartial();
    this.passage();
    this.settle(0);
    this.update();
  }
}

if (typeof module !== 'undefined') module.exports = {Captioner, WordFixes, joinTokens, tidy, lineCut, show, energy};
