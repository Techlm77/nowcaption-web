// NowCaption Web: Start and Stop, the sound level, messages, keeping the screen awake.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- start and stop -------------------------------------------------------------------------------
let running = false, starting = false;
let sound = null, audioCtx = null, captureNode = null, sourceName = '';  // the microphone's or the shared tab's name, if given
let soundKeeper = null;  // resumes audioCtx after an interruption (device.js; below)

function listeningText() {
  const mic = settings.source === 'mic';
  if (!sourceName) return mic ? t('Listening to the microphone') : t('Listening to the shared sound');
  return mic ? t('Listening to {name}', {name: sourceName}) : t('Listening to “{name}”', {name: sourceName});
}

async function start() {
  if (running || starting) return;
  starting = true;
  setStartButtons(t('Starting…'), true);
  els.message.hidden = true;
  try {
    // ask for the sound first: sharing a screen must follow the click at once
    sound = await openSound();
    if (trace) trace.soundAt = performance.now();
    const track = sound.getAudioTracks()[0];
    sourceName = track.label || '';
    // ended while a phone had the page out of sight: the microphone is taken again once it is back (below)
    track.addEventListener('ended', () => { if (!hiddenWhileListening) stop(t('The shared sound has ended.')); });
    if (settings.source === 'mic') listMics();
    if (engineState !== 'ready') setStatus(t('Loading the {language} speech model…', {language: langName()}));
    await engineReady();
    await openAudio(sound);
    running = true;
    if (!sessionStart) sessionStart = Date.now();  // what the subtitles' times count from (captions.js)
    els.body.classList.add('running');
    els.welcome.hidden = true;
    els.langStep.hidden = true;
    els.waiting.hidden = !!(caption.settled || caption.live || caption.growing);
    els.state.hidden = false;
    els.stateText.textContent = listeningText();
    setStatus(listeningText());
    keepAwake(settings.awake);
    soundKeeper.check();  // the sound may not start without a tap yet (Safari): then it asks for one
    hintSideways();       // a phone held sideways: how to reach the buttons (windows.js)
    keepModels();
  } catch (e) {
    closeAudio();
    showMessage(e instanceof UserError ? e.message : t('Could not start: {error}', {error: e.message || e}), e instanceof UserError, e instanceof UserError && e.retry);
  } finally {
    starting = false;
    setStartButtons();
  }
}

function setStartButtons(text, disabled = false) {
  for (const b of [els.startBtn, els.bigStartBtn]) {
    b.textContent = text || (running ? t('Stop') : t('Start captions'));
    b.disabled = disabled;
  }
  els.startBtn.classList.toggle('stop', running && !text);
}

async function openAudio(stream) {
  let source;
  try {
    if (query.get('rate') === 'native') throw new Error('test: the worker resamples');
    // the browser resamples to 16 kHz itself where it can (Chrome, Edge)
    audioCtx = new AudioContext({sampleRate: 16000, latencyHint: 'playback'});
    source = audioCtx.createMediaStreamSource(stream);
  } catch (e) {
    if (audioCtx) audioCtx.close();
    audioCtx = new AudioContext({latencyHint: 'playback'});  // the worker resamples instead (Firefox)
    source = audioCtx.createMediaStreamSource(stream);
  }
  await audioCtx.audioWorklet.addModule('capture-worklet.js');
  captureNode = new AudioWorkletNode(audioCtx, 'nowcaption-capture', {numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1]});
  const channel = new MessageChannel();
  worker.postMessage({type: 'audio-port'}, [channel.port2]);
  captureNode.port.postMessage({port: channel.port1}, [channel.port1]);
  captureNode.port.onmessage = (e) => { if (e.data.level !== undefined) meter(e.data.level); };
  const mute = audioCtx.createGain();
  mute.gain.value = 0;  // the node must reach the output to keep running; nothing is heard
  source.connect(captureNode);
  captureNode.connect(mute);
  mute.connect(audioCtx.destination);
  soundKeeper = new Device.SoundKeeper(audioCtx, {visible: () => document.visibilityState === 'visible', onPaused: showSoundPaused});
}

function closeAudio() {
  if (soundKeeper) { soundKeeper.stop(); soundKeeper = null; }
  if (captureNode) { captureNode.port.onmessage = null; captureNode.disconnect(); captureNode = null; }
  if (audioCtx) { audioCtx.close(); audioCtx = null; }
  if (sound) { sound.getTracks().forEach(t => t.stop()); sound = null; }
  meter(0);
}

function stop(reason) {
  if (!running) return;
  running = false;
  closeAudio();
  worker.postMessage({type: 'finish'});  // the words being spoken become a finished line
  els.body.classList.remove('running');
  els.state.hidden = true;
  els.waiting.hidden = true;
  els.cpuText.textContent = '';
  setStartButtons();
  setStatus(reason || t('Stopped. Press Start to carry on.'));
  keepAwake(false);
  if (!caption.settled && !caption.live && !caption.growing) els.welcome.hidden = false;
}

els.startBtn.addEventListener('click', () => (running ? stop() : start()));
els.bigStartBtn.addEventListener('click', () => start());

function meter(level) {
  const pct = Math.min(100, Math.max(0, (20 * Math.log10(level + 1e-9) + 60) / 60 * 100));
  els.meterFill.style.width = pct.toFixed(0) + '%';
}

function setStatus(text) { els.statusText.textContent = text; }

function showMessage(text, plain, retry) {  // retry: Try again under it (sources.js)
  els.langStep.hidden = true;
  els.welcome.hidden = false;
  els.message.hidden = false;
  els.message.classList.toggle('plain', !!plain);
  els.message.classList.toggle('retry', !!retry);
  els.message.textContent = text;
  if (retry) document.getElementById('retryBtn').focus();  // in sight, below a long card
  els.progress.hidden = true;
  setStatus(plain ? t('Not started') : t('Something went wrong'));
}

// ---- keep the screen awake while captioning --------------------------------------------------------
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { /* not allowed here: fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && running && settings.awake) keepAwake(true);
});
// A phone silences the microphone of a browser that is not in front (another app, the screen off), and
// Chrome then goes on sending silence when the page is back (Android 16, Chrome 133): captions stopped for
// good while still "Listening". Back in front, take the microphone again.
let hiddenWhileListening = false;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenWhileListening = running && coarse && settings.source === 'mic'; return; }
  if (hiddenWhileListening && running && !starting) { stop(); start(); }
  hiddenWhileListening = false;
});

// ---- sound that comes back after an interruption ---------------------------------------------------
// A call, Siri, another app or the screen locking stops the page's sound (Safari on iPhone and iPad; Chrome
// on Android in the background). Back in front, it is resumed; if the browser allows that only in a tap,
// the captions say so, and the next tap or key anywhere resumes it. Never after Stop (closeAudio ends it).
const checkSound = () => { if (soundKeeper && running && !starting) soundKeeper.check(); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkSound(); });
window.addEventListener('pageshow', checkSound);
window.addEventListener('focus', checkSound);
for (const type of ['touchend', 'click', 'keydown'])
  document.addEventListener(type, () => { if (soundKeeper && running) soundKeeper.tap(); }, {capture: true, passive: true});

function showSoundPaused(paused) {
  const text = coarse ? t('The sound is paused. Tap to carry on.') : t('The sound is paused. Click to carry on.');
  $('soundNoteText').textContent = text;
  $('soundNote').hidden = !paused;
  if (paused) setStatus(text);
  else if (running && els.message.hidden) setStatus(listeningText());
}
