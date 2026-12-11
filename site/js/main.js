// NowCaption Web: what this device can do, and start-up (loaded last).
// The page: sound comes from the microphone, or from a shared tab or the whole computer (sources.js); an
// AudioWorklet (capture-worklet.js) hands it to the engine worker (engine.js, engine-worker.js), which
// recognises it on this device and sends back the captions (captions.js), shown in this window and in
// the Float and Second screen windows (windows.js), sized by sizing.js.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- what this device can do: phones and tablets have no screen sharing, floating or second screen ----
const coarse = matchMedia('(pointer: coarse)').matches;
if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) els.srcShare.hidden = true;
if (!document.fullscreenEnabled) els.fullBtn.hidden = true;
if (coarse) {  // a phone or tablet: the captions fill its screen already, and it has no second screen
  els.floatBtn.hidden = true;
  els.screenBtn.hidden = true;
  els.fullBtn.hidden = true;
}

// ---- start-up -------------------------------------------------------------------------------------
if (typeof settings.textSize !== 'number') settings.textSize = 4;
applySettings();
showSettings();
watchCaptions(els.captionBox);
renderWords();
chooseSource(settings.source === 'share' ? 'share' : 'mic');
listMics();
startWorker();
loadLanguages();
setStartButtons();
window.addEventListener('beforeunload', (e) => {
  if (running) { e.preventDefault(); e.returnValue = ''; }
});
