// NowCaption Web: full screen, Float and Second screen.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- full screen: only the captions ----------------------------------------------------------------
async function toggleFull() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({navigationUI: 'hide'});
  } catch (e) { setStatus(t('Full screen is not allowed here.')); }
}
// The full view: in full screen, or on a phone held sideways (below)
function showFull() {
  const real = !!document.fullscreenElement, full = real || sideways;
  const was = els.body.classList.contains('full');
  els.body.classList.toggle('full', full);
  els.body.classList.toggle('sideways', sideways);
  els.fullBtn.setAttribute('aria-pressed', String(real));
  els.fullBtn.querySelector('span').textContent = real ? t('Exit full screen') : t('Full screen');
  if (full && !was) togglePanel(null, false);
  if (!full) els.body.classList.remove('show-bar', 'idle-cursor');
}
document.addEventListener('fullscreenchange', showFull);
els.fullBtn.addEventListener('click', toggleFull);

// ---- a phone held sideways: only the captions, as in full screen; upright again, back to normal -----
// Decided by the device (device.js: a touch screen under 600 pixels on its shorter side), so a tablet or a
// wide, short window stays as it is. A tap on the captions shows the bar for a few seconds; in it, Full
// screen also hides the browser's own bar where the browser can (Chrome on Android; not Safari on iPhone).
let sideways = false, sidewaysHinted = false, hintTimer = null;
function checkSideways() {
  const device = Device.read(window);
  const now = Device.phoneSideways(device);
  if (now === sideways) return;
  sideways = now;
  if (Device.isPhone(device)) els.fullBtn.hidden = !(now && document.fullscreenEnabled);
  if (!now && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  showFull();
  if (!now) $('sidewaysHint').classList.remove('show');
  hintSideways();
}
// Once a visit, when the captions are on screen sideways (turned while captioning, or Start pressed sideways)
function hintSideways() {
  if (!sideways || sidewaysHinted || !els.welcome.hidden || !els.langStep.hidden) return;
  sidewaysHinted = true;
  const hint = $('sidewaysHint');
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), 4000);
}
if (screen.orientation) screen.orientation.addEventListener('change', checkSideways);
window.addEventListener('orientationchange', checkSideways);  // Safari before 16.4
window.addEventListener('resize', checkSideways);

function showBarAWhile() {
  els.body.classList.add('show-bar');
  clearTimeout(barTimer);
  barTimer = setTimeout(() => els.body.classList.remove('show-bar'), 4000);
}
els.stage.addEventListener('click', (e) => {
  if (!sideways || e.target.closest('button, a, input, select, label, .panel')) return;
  if (els.body.classList.contains('show-bar')) els.body.classList.remove('show-bar');
  else showBarAWhile();
});
els.bar.addEventListener('click', () => { if (sideways) showBarAWhile(); });  // still in use: stays a while longer

let barTimer = null, cursorTimer = null;
document.addEventListener('mousemove', (e) => {
  if (!els.body.classList.contains('full')) return;
  els.body.classList.remove('idle-cursor');
  clearTimeout(cursorTimer);
  cursorTimer = setTimeout(() => els.body.classList.add('idle-cursor'), 2500);
  if (e.clientY < 70 || els.bar.contains(e.target)) {
    els.body.classList.add('show-bar');
    clearTimeout(barTimer);
    barTimer = setTimeout(() => { if (!els.bar.matches(':hover')) els.body.classList.remove('show-bar'); }, 2500);
  }
});

// ---- caption windows: Float (a small window above the others) and Second screen (a projector) -----
// Both are captions only, with the same text as this window: the main window keeps its own captions and
// all its buttons. Each is a document of our own, with the site's stylesheet and the display settings.
const mirrors = new Set();  // {win, settled, live, growing, text}

function captionWindow(win, extraClass) {
  const doc = win.document;
  doc.documentElement.lang = document.documentElement.lang;
  const title = doc.title;  // set by the caller; emptying the head below takes the <title> away
  doc.head.textContent = '';
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('app.css', location.href).href;
  doc.head.append(meta, link);
  doc.title = title;
  applySettings(doc);
  doc.body.className = 'pip ' + (extraClass || '');
  doc.body.innerHTML = '<section class="captions"><div class="caption-text"><div class="caption-inner">' +
    '<span class="older"></span> <span></span> <span></span></div></div><p class="screen-hint"></p></section>';
  const box = doc.querySelector('.captions');
  const spans = doc.querySelectorAll('.caption-inner span');
  const m = {win, box, settled: spans[0], live: spans[1], growing: spans[2], text: doc.querySelector('.caption-text'),
             hint: doc.querySelector('.screen-hint')};
  mirrors.add(m);
  watchCaptions(box);
  link.addEventListener('load', () => fitCaptions(box));  // sizes again once the stylesheet is in
  mirrorCaption(caption);
  const gone = () => mirrors.delete(m);
  win.addEventListener('pagehide', gone);
  win.addEventListener('beforeunload', gone);
  return m;
}

function mirrorCaption(c) {
  for (const m of mirrors) {
    if (m.win.closed) { mirrors.delete(m); continue; }
    m.settled.textContent = tailText(c.settled);
    m.settled.classList.toggle('older', !!(c.live || c.growing));
    m.live.textContent = c.live;
    m.growing.textContent = c.growing;
    setGaps(m.live, m.growing, c);  // no spaces between the parts of Chinese
    if (m.text.lang !== els.captionText.lang) {
      m.text.lang = els.captionText.lang;
      fitCaptions(m.box);  // Vietnamese and Hindi have their own line height (app.css, sizing.js)
    }
    Direction.apply(m.text, els.captionText.dir === 'rtl');  // right to left as the main captions (renderCaption)
  }
}

// When a caption window closes (its own close button, or ours), its button goes back to normal.
function onClosed(win, done) {
  win.addEventListener('pagehide', done);
  const watch = setInterval(() => { if (win.closed) { clearInterval(watch); done(); } }, 1000);
  window.addEventListener('pagehide', () => { if (!win.closed) win.close(); });
}

// Float: Document Picture-in-Picture (Chrome and Edge 116+) stays above every window, a full-screen
// presentation too; elsewhere (Firefox, Safari) a small window of its own, which the browser cannot keep on top.
let pipWindow = null;
async function toggleFloat() {
  if (pipWindow && !pipWindow.closed) { pipWindow.close(); return; }
  const width = Math.min(1000, screen.availWidth - 40);
  const size = Math.max(14, screen.height * (SIZE_SHARE[settings.textSize] || 0.05));
  const {lh, room} = captionLines(els.captionText);
  const height = Math.round(size * lh * 3 + size * room + 30);  // three lines at the chosen size; resize it for more
  let onTop = true, win;
  if (window.documentPictureInPicture) {
    win = await window.documentPictureInPicture.requestWindow({width, height});
  } else {
    win = window.open('', 'nowcaption-float', `popup,width=${width},height=${height}`);
    if (!win) {
      setStatus(t('The browser blocked the caption window: allow pop-ups for this page, then press Float again.'));
      return;
    }
    onTop = false;
  }
  pipWindow = win;
  win.document.title = t('Captions');
  captionWindow(win, 'float');
  els.floatBtn.setAttribute('aria-pressed', 'true');
  setStatus(onTop ? t('The captions float above other windows.')
                  : t('The captions are in their own window. This browser cannot keep it above others (Chrome and Edge can).'));
  onClosed(win, () => {
    if (pipWindow === win) pipWindow = null;
    els.floatBtn.setAttribute('aria-pressed', 'false');
  });
}
els.floatBtn.addEventListener('click', () => toggleFloat().catch(e => setStatus(t('Could not float the captions: {error}', {error: e.message}))));

// Second screen: a captions-only window for a projector or another display; Chrome and Edge open it on the other screen.
let screenWindow = null, screenHintTimer = null;
async function toggleSecondScreen() {
  if (screenWindow && !screenWindow.closed) { screenWindow.close(); return; }
  let features = 'popup,width=1280,height=720', placed = false;
  try {
    // asks once to "manage windows": only when there is another screen (screen.isExtended needs no permission)
    if ('getScreenDetails' in window && screen.isExtended !== false) {
      const details = await window.getScreenDetails();
      const other = details.screens.find(sc => sc !== details.currentScreen);
      if (other) {
        features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
        placed = true;
      }
    }
  } catch (e) { /* not allowed: it opens here, to be dragged across */ }
  const win = window.open('', 'nowcaption-screen', features);
  if (!win) {
    setStatus(t('The browser blocked the caption window: allow pop-ups for this page, then press Second screen again.'));
    return;
  }
  screenWindow = win;
  win.document.title = t('NowCaption Web: captions');
  const m = captionWindow(win, 'screen');
  const doc = win.document;
  m.hint.textContent = placed ? t('Double-click for full screen · Esc to leave')
    : t('Drag this window to the projector, then double-click for full screen · Esc to leave');
  const showHint = () => {
    if (doc.fullscreenElement) return;
    m.hint.classList.add('show');
    clearTimeout(screenHintTimer);
    screenHintTimer = setTimeout(() => m.hint.classList.remove('show'), 4000);
  };
  doc.addEventListener('dblclick', () => {
    if (doc.fullscreenElement) doc.exitFullscreen();
    else doc.documentElement.requestFullscreen().catch(() => {});
  });
  doc.addEventListener('fullscreenchange', () => { if (doc.fullscreenElement) m.hint.classList.remove('show'); else showHint(); });
  doc.addEventListener('mousemove', showHint);
  showHint();
  els.screenBtn.setAttribute('aria-pressed', 'true');
  onClosed(win, () => {
    if (screenWindow === win) screenWindow = null;
    els.screenBtn.setAttribute('aria-pressed', 'false');
  });
}
els.screenBtn.addEventListener('click', () => toggleSecondScreen().catch(e => setStatus(t('Could not open the caption window: {error}', {error: e.message}))));
