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

// ---- the bar: its buttons show only their icons when their words do not fit, as in a narrow window, and
// if it is still too wide (a phone), the Start button's words take two lines. The words' length depends on
// the interface language. Checked whenever the window or the bar changes.
function fitBar() {
  const tools = els.bar.querySelector('.tools');
  const words = document.createRange();
  words.selectNodeContents(els.startBtn);  // a button may be narrower than its words: they are cut off, not overflowing
  const cut = () => words.getBoundingClientRect().width > els.startBtn.clientWidth -
    parseFloat(getComputedStyle(els.startBtn).paddingLeft) - parseFloat(getComputedStyle(els.startBtn).paddingRight) + 1;
  const over = () => els.bar.scrollWidth > els.bar.clientWidth + 1 || tools.scrollWidth > tools.clientWidth + 1 || cut();
  els.bar.classList.remove('icons', 'tight');
  if (over()) els.bar.classList.add('icons');
  if (over()) els.bar.classList.add('tight');
}
new MutationObserver(fitBar).observe(els.bar, {subtree: true, childList: true, characterData: true, attributeFilter: ['hidden']});
new MutationObserver(fitBar).observe(els.body, {attributeFilter: ['class']});
window.addEventListener('resize', fitBar);
if (document.fonts) document.fonts.ready.then(fitBar);  // the lettering arrives after the first layout

// ---- start-up -------------------------------------------------------------------------------------
if (typeof settings.textSize !== 'number') settings.textSize = 4;
applySettings();
showSettings();
watchCaptions(els.captionBox);
checkSideways();  // a phone held sideways: captions only (windows.js)
renderWords();
renderProfanity();
chooseSource(settings.source === 'share' ? 'share' : 'mic');
listMics();
startWorker();
loadLanguages();
setStartButtons();
uiStart.then(showTexts);  // the interface language's words, once they are in (i18n.js)
window.addEventListener('beforeunload', (e) => {
  if (running) { e.preventDefault(); e.returnValue = ''; }
});

// ---- the interface language: every text shown again in it (at start, and when changed in Display) -----
// index.html's marked text (translatePage), then what the scripts wrote; the engine's last state is shown
// again, so its status line and notes change too.
function showTexts() {
  translatePage();
  if (!els.startBtn.disabled) setStartButtons();
  showSettings();
  renderWords();
  renderProfanity();
  renderLanguages();
  listMics();
  if (els.message.hidden) setStatus(running ? listeningText() : t('Ready'));
  if (running) els.stateText.textContent = listeningText();
  if (soundKeeper && soundKeeper.paused) showSoundPaused(true);
  if (lastEngineStatus) onEngineMessage(lastEngineStatus);
  if (!els.transcriptPanel.hidden) renderTranscript();
  document.documentElement.style.visibility = '';
}
