// NowCaption Web: the speech engine, in a Web Worker. It downloads a language's model once (kept in the
// browser's Cache Storage, a cache per language), runs sherpa-onnx compiled to WebAssembly on one thread,
// resamples the audio to 16 kHz and turns it into captions with the Captioner (captioner.js).
// One worker captions one language: the page starts a new worker for another, so the old model's memory
// goes with the old worker.
//
// Messages in:  {type:'init', lang, download}       load language lang (a code in models/catalogue.json,
//                                                   English if none); download: allowed to fetch it
//               {type:'audio-port'} + transferred MessagePort: audio blocks {samples, rate} arrive on it
//               {type:'audio', samples, rate}       an audio block (tests: in order with the messages below)
//               {type:'fixes', list} | {type:'clear'} | {type:'finish'} | {type:'sync', id} (answered as is,
//                                                  with unstuck: times a fresh stream took over (tests))
//               {type:'profanity', mode}           the profanity filter: 'off', 'mask', 'hide' or 'remove'
// Messages out: {type:'status', state, lang, ...}  state: 'need-download' (bytes) | 'loading' |
//                                                  'ready' (loadMs, punctuation) | 'error' (message)
//               {type:'progress', loaded, total}
//               {type:'caption', settled, live, growing, gaps, since}   gaps: what goes between settled and
//                                                  live, and live and growing (' ', or '' inside Chinese);
//                                                  since: Date.now() when the live words began (0: none)
//               {type:'line', time, text}
//               {type:'stats', load}            share of one CPU core the engine used (last 5 s)
'use strict';

const ENGINE_DIR = 'engine/';
const ENGINE_GLUE = 'sherpa-onnx-wasm-nowcaption.js';
// The languages and their files: always from this site. Its "base" says where the files are downloaded
// from (make-models-json.py): this site's models/ by default, Hugging Face on the website (it allows
// cross-origin downloads; GitHub release downloads do not). The files are kept in the cache by their path,
// not that address, so moving them downloads nothing again.
const CATALOGUE = 'models/catalogue.json';
const CACHE_PREFIX = 'nowcaption-model-';  // + language code + '-' + a hash of its files (catalogue "cache")
const DONE_KEY = 'model-files/complete';   // written last: the language's files are all in its cache

importScripts('words.js', 'steady.js', 'profanity.js', 'captioner.js');

let ready = null;          // Promise of the loaded engine
let captioner = null;
let resampler = null;
let busyMs = 0, audioS = 0, statsAt = 0;
let fixes = [];            // the user's word list, applied when the captioner exists
let langCode = 'en';
let profanityMode = 'off'; // the profanity filter's mode, applied with this language's list (useProfanity)

const post = (msg, transfer) => self.postMessage(msg, transfer || []);

// ---- WebAssembly runtime -------------------------------------------------------------------------
let runtimeReady, runtimeFailed;
const runtime = new Promise((resolve, reject) => { runtimeReady = resolve; runtimeFailed = reject; });
runtime.catch(() => {});  // reported when a language loads
self.Module = {
  locateFile: (path) => ENGINE_DIR + path,
  onRuntimeInitialized: () => runtimeReady(),
  // The engine needs WebAssembly SIMD (Chrome/Edge 91, Firefox 89, Safari 16.4 and later). Where it cannot
  // start, say so: without this the page waited on "Loading the speech model" for ever.
  onAbort: (what) => runtimeFailed(new Error('this browser cannot run the speech engine (' + what + '). ' +
    'Please use a recent Chrome, Edge or Firefox, or Safari 16.4 or later')),
  print: () => {},
  printErr: (text) => console.warn('[engine]', text),
};
importScripts(ENGINE_DIR + ENGINE_GLUE, ENGINE_DIR + 'sherpa-onnx-asr.js', ENGINE_DIR + 'sherpa-onnx-punct.js');

// ---- model files: downloaded once, then read from Cache Storage -----------------------------------
async function language(code) {
  const r = await fetch(CATALOGUE, {cache: 'no-cache'});
  if (!r.ok) throw new Error(CATALOGUE + ': ' + r.status);
  const c = await r.json();
  const lang = c.languages.find(l => l.code === code);
  if (!lang) throw new Error('no speech model for the language "' + code + '"');
  const base = new URL(c.base || '', new URL(CATALOGUE, self.location.href));
  for (const f of lang.files) f.url = new URL(f.path, base).href;
  lang.countUrl = new URL('config.json', base).href;
  return lang;
}

// Hugging Face counts a model's downloads by requests for its config.json: one HEAD request each time a
// browser downloads a language (never on later visits, when it comes from the cache). Nothing is sent
// with it; a failure changes nothing.
let counted = false;
function countDownload(lang) {
  if (counted || !lang.countUrl.startsWith('https://huggingface.co/')) return;
  counted = true;
  fetch(lang.countUrl, {method: 'HEAD', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'}).catch(() => {});
}

async function downloaded(lang) {
  return (await caches.has(lang.cache)) && !!(await (await caches.open(lang.cache)).match(DONE_KEY));
}

const fileKey = (f) => 'model-files/' + f.path;  // a key in the cache, never fetched
class NotDownloaded extends Error {}

async function sha256(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
}

// Each file of the language, from its cache or else downloaded (checked against its SHA-256, then kept),
// handed to use(file, bytes) one at a time, so only one file's bytes are held at once.
async function readFiles(lang, download, use) {
  const cache = await caches.open(lang.cache);
  const total = lang.files.reduce((n, f) => n + f.size, 0);
  let loaded = 0;
  for (const f of lang.files) {
    const kept = await cache.match(fileKey(f));
    let buf = kept ? new Uint8Array(await kept.arrayBuffer()) : null;
    if (buf && buf.length !== f.size) buf = null;  // cut short: fetch it again
    if (!buf) {
      if (!download) throw new NotDownloaded();
      countDownload(lang);
      const net = await fetch(f.url);
      if (!net.ok || !net.body) throw new Error(f.path + ': ' + net.status);
      const reader = net.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        post({type: 'progress', loaded: loaded + got, total});
      }
      buf = new Uint8Array(got);
      let at = 0;
      for (const p of parts) { buf.set(p, at); at += p.length; }
      parts.length = 0;
      if (got !== f.size || (await sha256(buf)) !== f.sha256)
        throw new Error('a downloaded file was damaged (' + f.path + '). Please try again.');
      await cache.put(fileKey(f), new Response(buf, {headers: {'content-type': 'application/octet-stream'}}));
    }
    loaded += f.size;
    post({type: 'progress', loaded, total});
    await use(f, buf);
  }
  await cache.put(DONE_KEY, new Response('1'));
  // older copies of this language's model, and the first version's single cache, are no longer needed
  for (const name of await caches.keys())
    if ((name.startsWith(CACHE_PREFIX + lang.code + '-') && name !== lang.cache) || name.startsWith('nowcaption-models-'))
      caches.delete(name);
}

// ---- the engine -----------------------------------------------------------------------------------
async function load(code, download) {
  const lang = await language(code);
  if (!download && !(await downloaded(lang))) {
    post({type: 'status', state: 'need-download', lang: lang.code, bytes: lang.bytes});
    return null;
  }
  post({type: 'status', state: 'loading', lang: lang.code});
  const t0 = performance.now();
  await runtime;
  const FS = self.Module.FS;
  try {
    await readFiles(lang, download, (f, bytes) => {
      FS.mkdirTree(f.fs.slice(0, f.fs.lastIndexOf('/')));
      FS.writeFile(f.fs, bytes);
    });
  } catch (e) {
    for (const f of lang.files) try { FS.unlink(f.fs); } catch (x) { /* not written */ }
    if (!(e instanceof NotDownloaded)) throw e;
    post({type: 'status', state: 'need-download', lang: lang.code, bytes: lang.bytes});  // a file has gone from the cache
    return null;
  }
  const m = lang.model, hw = lang.hotwords;
  const beam = lang.beam > 1;
  const rec = createOnlineRecognizer(self.Module, {
    featConfig: {sampleRate: 16000, featureDim: 80},
    modelConfig: {
      transducer: {encoder: m.encoder, decoder: m.decoder, joiner: m.joiner},
      paraformer: {encoder: '', decoder: ''},
      zipformer2Ctc: {model: ''},
      nemoCtc: {model: ''},
      toneCtc: {model: ''},
      tokens: m.tokens,
      numThreads: 1,
      provider: 'cpu',
      debug: 0,
      modelType: '',
      // a beam search can favour the words in the pack's list: one token per Chinese character
      modelingUnit: beam && hw ? 'cjkchar' : '',
      bpeVocab: '',
    },
    // greedy, or beam search keeping lang.beam guesses (Chinese: 2) as the app does
    decodingMethod: beam ? 'modified_beam_search' : 'greedy_search',
    maxActivePaths: beam ? lang.beam : 4,
    enableEndpoint: 0,
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 1.2,
    rule3MinUtteranceLength: 20,
    hotwordsFile: beam && hw ? hw.file : '',
    hotwordsScore: beam && hw ? hw.score : 1.5,
    ctcFstDecoderConfig: {graph: '', maxActive: 3000},
    ruleFsts: '',
    ruleFars: '',
  });
  if (!rec.handle) throw new Error('the speech model could not be loaded');
  let punct = null;
  if (lang.punct) {
    try {
      punct = createOnlinePunctuation(self.Module, {cnnBilstm: lang.punct.model, bpeVocab: lang.punct.vocab});
    } catch (e) {
      console.warn('punctuation unavailable', e);
    }
  }
  // the engine has its own copies now: the files' memory can go
  for (const f of lang.files) try { FS.unlink(f.fs); } catch (e) { /* already gone */ }

  const engine = {
    createStream: () => {
      const s = rec.createStream();
      // sherpa-onnx 2.0.2 and later drop a mark a result starts with ("." or "，") unless the stream keeps
      // it; this engine (2.0.1) keeps it in the tokens, which are what is read, and ignores the option. A
      // pack's model often writes a sentence's full stop only once the next one begins, and the Captioner
      // moves it back to the line it ends (LATE_MARKS). As the app does.
      s.setOption('keep_leading_punct', '1');
      return s;
    },
    acceptWaveform: (s, x) => s.acceptWaveform(16000, x),
    decodeReady: (s) => { let ran = false; while (rec.isReady(s)) { rec.decode(s); ran = true; } return ran; },
    result: (s) => rec.getResult(s),
    reset: (s) => rec.reset(s),
    freeStream: (s) => s.free(),
  };
  captioner = new Captioner(engine, punct,
    (p) => post({type: 'caption', settled: p.settled, live: p.live, growing: p.growing, gaps: p.gaps, since: p.since}),
    (line) => post({type: 'line', time: line.time, text: line.text}),
    {cased: lang.cased, rewrites: beam, tight: tight(lang.code)});  // Japanese: "10月1日", not "10 月 1 日"
  captioner.setFixes(fixes);
  await useProfanity();
  post({type: 'status', state: 'ready', lang: lang.code, loadMs: Math.round(performance.now() - t0), punctuation: !!punct});
  return engine;
}

// ---- the profanity filter: this language's list (profanity/, this site's own files), in the mode chosen ----
const profanityFiles = new Map();  // file name -> Promise of its text
function profanityFile(name) {
  if (!profanityFiles.has(name)) {
    profanityFiles.set(name, fetch('profanity/' + name).then(r => {
      if (!r.ok) throw new Error('profanity/' + name + ': ' + r.status);
      return r.text();
    }));
  }
  return profanityFiles.get(name);
}
let profanityAsked = 0;
// The filter for this worker's language in the mode chosen now, handed to the captioner (the newest asked for
// wins). Without the list (offline before it was ever kept, say) nothing is filtered.
async function useProfanity() {
  const mine = ++profanityAsked, mode = profanityMode;
  let filter = Profanity.OFF;
  if (mode !== 'off' && Profanity.LANGUAGES.includes(langCode)) {
    try {
      const [list, left] = await Promise.all([profanityFile(langCode + '.txt'), profanityFile('left-out.txt')]);
      filter = new Profanity.Filter(list, mode, Profanity.leftOutFor(left, langCode));
    } catch (e) {
      profanityFiles.clear();  // asked for again next time
      console.warn('profanity filter unavailable', e);
    }
  }
  if (mine === profanityAsked && captioner) captioner.setProfanity(filter);
}

// ---- resampling to 16 kHz -------------------------------------------------------------------------
// A windowed-sinc low-pass at 7.2 kHz, then linear interpolation to 16 kHz. Kept across blocks.
class Resampler {
  constructor(rate) {
    this.rate = rate;
    this.step = rate / 16000;
    const taps = 2 * Math.ceil(rate / 16000 * 16) + 1;
    const fc = 7200 / rate;
    this.h = new Float32Array(taps);
    const mid = (taps - 1) / 2;
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - mid;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (taps - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (taps - 1));
      this.h[i] = sinc * w;
      sum += this.h[i];
    }
    for (let i = 0; i < taps; i++) this.h[i] /= sum;
    this.hist = new Float32Array(taps - 1);  // the last input samples, for the filter
    this.pos = 0;                            // next output's position in the filtered input
    this.prev = 0;                           // the last filtered sample of the block before
  }
  process(x) {
    if (this.rate === 16000) return x;
    const h = this.h, n = h.length, buf = new Float32Array(this.hist.length + x.length);
    buf.set(this.hist);
    buf.set(x, this.hist.length);
    const m = x.length, y = new Float32Array(m);  // filtered input, aligned with x
    for (let i = 0; i < m; i++) {
      let acc = 0;
      for (let k = 0; k < n; k++) acc += h[k] * buf[i + k];
      y[i] = acc;
    }
    this.hist = buf.slice(buf.length - this.hist.length);
    // Output positions count in [prev, y0, y1, ...]: each output lies between two filtered samples.
    // Digital silence stays exactly zero once the filter has emptied (the Captioner relies on it).
    const out = [];
    while (this.pos < m) {
      const i = Math.floor(this.pos), f = this.pos - i;
      const a = i === 0 ? this.prev : y[i - 1], b = y[i];
      out.push(a + (b - a) * f);
      this.pos += this.step;
    }
    this.pos -= m;
    this.prev = y[m - 1];
    return Float32Array.from(out);
  }
}

// ---- messages -------------------------------------------------------------------------------------
function onAudio(e) {
  const {samples, rate} = e.data;
  if (!captioner) return;
  if (!resampler || resampler.rate !== rate) resampler = new Resampler(rate);
  const x = resampler.process(samples);
  const t0 = performance.now();
  captioner.feed(x);
  busyMs += performance.now() - t0;
  audioS += x.length / 16000;
  const now = performance.now();
  if (now - statsAt > 5000 && audioS > 0) {
    post({type: 'stats', load: busyMs / 1000 / audioS});
    busyMs = 0;
    audioS = 0;
    statsAt = now;
  }
}

self.onmessage = async (e) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      if (msg.lang) langCode = msg.lang;
      // One load at a time: a request while one runs waits for it, and only downloads if that one could not
      // load the model (it was only checking the cache). Two at once fetched every file twice (240 MB) and
      // one of them then failed.
      if (!ready) ready = load(langCode, !!msg.download);
      else if (msg.download) ready = ready.then(engine => engine || load(langCode, true));
      const mine = ready;
      const engine = await mine;
      if (!engine && ready === mine) ready = null;
    } else if (msg.type === 'audio-port') {
      e.ports[0].onmessage = onAudio;
      // a new start: the first CPU figure covers its first 5 s, not just its first block (which, with the
      // engine's first run, read as 600% of one core)
      busyMs = 0; audioS = 0; statsAt = performance.now();
    } else if (msg.type === 'audio') {
      onAudio(e);
    } else if (msg.type === 'sync') {
      post({type: 'sync', id: msg.id, unstuck: captioner ? captioner.unstuck : 0});
    } else if (msg.type === 'fixes') {
      fixes = msg.list || [];
      if (captioner) captioner.setFixes(fixes);
    } else if (msg.type === 'profanity') {
      profanityMode = Profanity.MODES.includes(msg.mode) ? msg.mode : 'off';
      if (captioner) await useProfanity();
    } else if (msg.type === 'clear') {
      if (captioner) captioner.clear();
    } else if (msg.type === 'finish') {
      if (captioner) {
        captioner.finish();
        // Stop, not quitting as in the app: the stream still holds the words finish() made a line, and
        // the next sound (a block still on its way, or the next Start) showed them again. Start afresh.
        captioner.restart(!captioner.steady);
      }
    }
  } catch (err) {
    ready = null;
    post({type: 'status', state: 'error', lang: langCode, message: String(err && err.message || err)});
  }
};
