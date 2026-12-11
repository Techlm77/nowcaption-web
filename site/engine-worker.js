// NowCaption Web: the speech engine, in a Web Worker. It downloads the model once (kept in the
// browser's Cache Storage), runs sherpa-onnx compiled to WebAssembly on one thread, resamples the
// audio to 16 kHz and turns it into captions with the Captioner (captioner.js).
//
// Messages in:  {type:'init', download}             load the model (download: allowed to fetch it)
//               {type:'audio-port'} + transferred MessagePort: audio blocks {samples, rate} arrive on it
//               {type:'clear'} | {type:'finish'}
// Messages out: {type:'status', state, ...}  state: 'need-download' | 'loading' | 'ready' | 'error'
//               {type:'progress', loaded, total}
//               {type:'caption', settled, live, growing}
//               {type:'line', time, text}
//               {type:'stats', load}            share of one CPU core the engine used (last 5 s)
'use strict';

const ENGINE_DIR = 'engine/';
const ENGINE_GLUE = 'sherpa-onnx-wasm-nowcaption.js';
const MODEL_CACHE = 'nowcaption-models';

importScripts('captioner.js');

let ready = null;          // Promise of the loaded engine
let captioner = null;
let resampler = null;
let busyMs = 0, audioS = 0, statsAt = 0;
let fixes = [];            // the user's word list, applied when the captioner exists

const post = (msg, transfer) => self.postMessage(msg, transfer || []);

// ---- WebAssembly runtime -------------------------------------------------------------------------
let runtimeReady;
const runtime = new Promise(resolve => { runtimeReady = resolve; });
self.Module = {
  locateFile: (path) => ENGINE_DIR + path,
  onRuntimeInitialized: () => runtimeReady(),
  print: () => {},
  printErr: (text) => console.warn('[engine]', text),
};
importScripts(ENGINE_DIR + ENGINE_GLUE, ENGINE_DIR + 'sherpa-onnx-asr.js', ENGINE_DIR + 'sherpa-onnx-punct.js');

// ---- model files: downloaded once, then read from Cache Storage -----------------------------------
async function modelList() {
  const r = await fetch('models/models.json', {cache: 'no-cache'});
  if (!r.ok) throw new Error('models/models.json: ' + r.status);
  const list = await r.json();  // {version, base, files: [{path, size, fs}]}
  // the model files live under base: models/ on a test server, Hugging Face on the website (it allows
  // browsers to download from it; GitHub's release downloads do not)
  const base = new URL(list.base || '', new URL('models/models.json', self.location.href)).href;
  for (const f of list.files) f.url = new URL(f.path, base).href;
  return list;
}

async function cachedAll(list) {
  const cache = await caches.open(MODEL_CACHE + '-' + list.version);
  for (const f of list.files) if (!(await cache.match(f.url))) return false;
  return true;
}

async function readFiles(list, download) {
  const cache = await caches.open(MODEL_CACHE + '-' + list.version);
  const total = list.files.reduce((n, f) => n + f.size, 0);
  let loaded = 0;
  const out = [];
  for (const f of list.files) {
    let resp = await cache.match(f.url);
    if (!resp) {
      if (!download) throw new Error('not downloaded');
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
      const buf = new Uint8Array(got);
      let at = 0;
      for (const p of parts) { buf.set(p, at); at += p.length; }
      await cache.put(f.url, new Response(buf, {headers: {'content-type': 'application/octet-stream'}}));
      out.push({fs: f.fs, data: buf});
    } else {
      out.push({fs: f.fs, data: new Uint8Array(await resp.arrayBuffer())});
    }
    loaded += f.size;
    post({type: 'progress', loaded, total});
  }
  // old versions of the model are no longer needed
  for (const name of await caches.keys())
    if (name.startsWith(MODEL_CACHE + '-') && name !== MODEL_CACHE + '-' + list.version) caches.delete(name);
  return out;
}

// ---- the engine -----------------------------------------------------------------------------------
async function load(download) {
  const list = await modelList();
  if (!download && !(await cachedAll(list))) {
    post({type: 'status', state: 'need-download', bytes: list.files.reduce((n, f) => n + f.size, 0)});
    return null;
  }
  post({type: 'status', state: 'loading'});
  const t0 = performance.now();
  const files = await readFiles(list, download);
  await runtime;
  const FS = self.Module.FS;
  for (const f of files) {
    const dir = f.fs.slice(0, f.fs.lastIndexOf('/'));
    FS.mkdirTree(dir);
    FS.writeFile(f.fs, f.data);
    f.data = null;
  }
  const m = list.model;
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
      modelingUnit: '',
      bpeVocab: '',
    },
    decodingMethod: 'greedy_search',
    maxActivePaths: 4,
    enableEndpoint: 0,
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 1.2,
    rule3MinUtteranceLength: 20,
    hotwordsFile: '',
    hotwordsScore: 1.5,
    ctcFstDecoderConfig: {graph: '', maxActive: 3000},
    ruleFsts: '',
    ruleFars: '',
  });
  let punct = null;
  if (list.punct) {
    try {
      punct = createOnlinePunctuation(self.Module, {cnnBilstm: list.punct.model, bpeVocab: list.punct.vocab});
    } catch (e) {
      console.warn('punctuation unavailable', e);
    }
  }
  // the engine has its own copies now: the files' memory can go
  for (const f of files) try { FS.unlink(f.fs); } catch (e) { /* already gone */ }

  const engine = {
    createStream: () => rec.createStream(),
    acceptWaveform: (s, x) => s.acceptWaveform(16000, x),
    decodeReady: (s) => { let ran = false; while (rec.isReady(s)) { rec.decode(s); ran = true; } return ran; },
    result: (s) => rec.getResult(s),
    reset: (s) => rec.reset(s),
    freeStream: (s) => s.free(),
  };
  captioner = new Captioner(engine, punct,
    (p) => post({type: 'caption', settled: p.settled, live: p.live, growing: p.growing}),
    (line) => post({type: 'line', time: line.time, text: line.text}));
  captioner.setFixes(fixes);
  post({type: 'status', state: 'ready', loadMs: Math.round(performance.now() - t0), punctuation: !!punct});
  return engine;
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
      if (!ready || msg.download) ready = load(!!msg.download);
      const engine = await ready;
      if (!engine) ready = null;
    } else if (msg.type === 'audio-port') {
      e.ports[0].onmessage = onAudio;
    } else if (msg.type === 'fixes') {
      fixes = msg.list || [];
      if (captioner) captioner.setFixes(fixes);
    } else if (msg.type === 'clear') {
      if (captioner) captioner.clear();
    } else if (msg.type === 'finish') {
      if (captioner) captioner.finish();
    }
  } catch (err) {
    ready = null;
    post({type: 'status', state: 'error', message: String(err && err.message || err)});
  }
};
