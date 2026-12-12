// NowCaption Web: the size of the caption text and how many lines fit, in any window.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- caption size: from the Size setting and the screen; the window decides how much fits -----------
// The letters keep their size when a window is resized: a wider window holds more words a line, a taller
// one more lines. The size is a share of the height of the screen the window is on, so a projector shows
// bigger letters than a laptop at the same setting. Only a window too small for two lines (or the chosen
// number) makes them smaller, and a very narrow one keeps at least about twelve letters a line.
const SIZE_NAMES = ['Smallest', 'Smaller', 'Small', 'Medium-small', 'Medium', 'Medium-large', 'Large', 'Larger', 'Largest'];
const SIZE_SHARE = [0.025, 0.03, 0.035, 0.042, 0.05, 0.06, 0.07, 0.08, 0.09];  // of the screen's height
const LETTER_EM = 0.53;  // the average letter's width, in em, of the caption lettering
const fitted = new Set();

function fitCaptions(box) {
  const text = box.querySelector('.caption-text');
  if (!text) return;
  const view = box.ownerDocument.defaultView;
  const style = view.getComputedStyle(box);
  const w = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const h = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  if (w <= 0 || h <= 0) return;
  const lh = 1.22;
  const small = view.matchMedia('(pointer: coarse)').matches ? 22 : 14;
  const device = Device.read(view);  // a phone: its longer side, so turning it sideways keeps the size (device.js)
  const screenH = (Device.isPhone(device) && Device.longSide(device)) || (view.screen && view.screen.height) || view.innerHeight;
  let size = screenH * (SIZE_SHARE[settings.textSize] || 0.05);
  size = Math.min(size, h / ((settings.fill ? 2 : settings.lines) * lh));  // two lines (or the chosen ones) fit
  size = Math.min(size, w / (12 * LETTER_EM));                             // about twelve letters a line at least
  size = Math.max(small, Math.min(size, 220));
  box.style.setProperty('--cap-size', size.toFixed(1) + 'px');
  // The height of one line as this browser lays it out (Firefox rounds line boxes, so 1.22 × the size is
  // not always exact): the captions then show only whole lines, never a sliver of the one above.
  let probe = box.querySelector(':scope > .cap-probe');
  if (!probe) {
    probe = box.ownerDocument.createElement('div');
    probe.className = 'cap-probe';
    probe.setAttribute('aria-hidden', 'true');
    probe.textContent = 'Hg';
    box.append(probe);  // beside the captions, not in them: their text stays only the captions
  }
  const line = probe.getBoundingClientRect().height || size * lh;
  const lines = settings.fill ? Math.max(1, Math.floor(h / line)) : settings.lines;
  box.style.setProperty('--cap-lines', lines);
  box.style.setProperty('--cap-maxh', Math.max(line, lines * line - 1).toFixed(2) + 'px');
}

function watchCaptions(box) {
  const view = box.ownerDocument.defaultView;
  const observer = new view.ResizeObserver(() => fitCaptions(box));
  observer.observe(box);
  fitted.add(box);
  fitCaptions(box);
  view.addEventListener('pagehide', () => { observer.disconnect(); fitted.delete(box); });
}

function fitAll() { for (const box of fitted) fitCaptions(box); }
