// NowCaption Web: showing the captions, and the transcript.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- captions -------------------------------------------------------------------------------------
let caption = {settled: '', live: '', growing: ''};
const lines = [];  // finished lines {time, text}
// What the subtitles' times count from: Date.now() when captions started (session.js), or when the
// transcript was cleared while they ran (sessionCleared). 0: not started since the page opened or Clear.
let sessionStart = 0, sessionCleared = false;

function tailText(text, max = 1200) {
  if (text.length <= max) return text;
  const cut = text.indexOf(' ', text.length - max);
  return cut < 0 ? text.slice(-max) : text.slice(cut + 1);
}

// What goes between two parts of the passage: a space, or nothing inside Chinese (the worker's gaps).
function gapText(c, i) { return c.gaps ? c.gaps[i] : ' '; }
function liveText(c) { return c.live + (c.live && c.growing ? gapText(c, 1) : '') + c.growing; }
// The text between the passage's three spans (any view of the captions has them: this page, the windows)
function setGaps(liveSpan, growingSpan, c) {
  for (const [span, i] of [[liveSpan, 0], [growingSpan, 1]]) {
    const t = span.previousSibling;
    if (t && t.nodeType === 3) t.nodeValue = gapText(c, i);
  }
}

function renderCaption(c) {
  caption = c;
  // Persian (any passage with more right-to-left letters than left-to-right ones) reads and lines up from the
  // right, an English word or a number in it too; every other passage exactly as before (direction.js)
  Direction.apply(els.captionText, Direction.rightToLeft(c.settled + c.live + c.growing));
  els.capSettled.textContent = tailText(c.settled);
  els.capSettled.classList.toggle('older', !!(c.live || c.growing));  // after Stop nothing is newer: no dimming
  els.capLive.textContent = c.live;
  els.capGrowing.textContent = c.growing;
  setGaps(els.capLive, els.capGrowing, c);
  if (c.settled || c.live || c.growing) els.waiting.hidden = true;
  mirrorCaption(c);
  if (!els.transcriptPanel.hidden) renderTranscriptPending();
}

function clock(t) {
  return new Date(t).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
}

function transcriptItem(time, text, pending) {
  const li = document.createElement('li');
  if (pending) li.className = 'pending';
  const when = document.createElement('time');
  when.textContent = time ? clock(time) : t('now');
  const s = document.createElement('span');
  s.textContent = text;
  Direction.apply(s, Direction.rightToLeft(text));  // each line in its own direction
  li.append(when, s);
  return li;
}

function renderTranscript() {
  els.transcriptList.textContent = '';
  for (const l of lines) els.transcriptList.append(transcriptItem(l.time, l.text));
  renderTranscriptPending();
  els.transcriptList.scrollTop = els.transcriptList.scrollHeight;
}

function renderTranscriptPending() {
  const last = els.transcriptList.lastElementChild;
  if (last && last.classList.contains('pending')) last.remove();
  const now = liveText(caption);
  if (now) els.transcriptList.append(transcriptItem(0, now, true));
  els.transcriptEmpty.hidden = !!(lines.length || now);
}

function transcriptText() {
  const out = lines.map(l => '[' + clock(l.time) + '] ' + l.text);
  const now = liveText(caption);
  if (now) out.push('[' + clock(Date.now()) + '] ' + now);
  return out.join('\n') + '\n';
}

function flash(button, text) {
  const old = button.textContent;
  button.textContent = text;
  setTimeout(() => { button.textContent = old; }, 1500);
}

els.copyBtn.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(transcriptText()); flash(els.copyBtn, t('Copied')); }
  catch (e) { flash(els.copyBtn, t('Copy failed')); }
});
els.saveBtn.addEventListener('click', () => {
  saveFile(`captions-${fileStamp()}.txt`, transcriptText(), 'text/plain;charset=utf-8');
});
els.clearBtn.addEventListener('click', () => {
  if (els.clearBtn.dataset.sure !== '1') {  // a second click within 3 s clears
    els.clearBtn.dataset.sure = '1';
    els.clearBtn.textContent = t('Click again to clear');
    setTimeout(() => { els.clearBtn.dataset.sure = ''; els.clearBtn.textContent = t('Clear'); }, 3000);
    return;
  }
  els.clearBtn.dataset.sure = '';
  els.clearBtn.textContent = t('Clear');
  lines.length = 0;
  sessionStart = running ? Date.now() : 0;  // a new transcript: its subtitles count from now
  sessionCleared = running;
  if (worker) worker.postMessage({type: 'clear'});
  renderCaption({settled: '', live: '', growing: ''});
  if (running) els.waiting.hidden = false;
  renderTranscript();
});

// ---- subtitles: Save as subtitle file, SubRip (.srt) or WebVTT (.vtt) -------------------------------------
// The finished lines, and the words not final yet, timed from when captions started (sessionStart), so they
// line up with a recording started at the same moment. subtitles.js splits and times them.
// A line's time is when its first words showed, 0.4 to 0.8 s after they were spoken (test/e2e.mjs with
// ?trace=1, against where speech starts in its clips): its cues start this much earlier.
const SUBTITLE_LEAD_MS = 500;

function subtitleOrigin() {
  if (sessionStart) return sessionStart;
  const first = lines.reduce((t, l) => Math.min(t, l.time), Infinity);  // a line that came after Clear
  return Number.isFinite(first) ? first : 0;
}

function subtitleCues() {
  const all = lines.slice();
  const now = liveText(caption);
  if (now) all.push({time: caption.since || Date.now(), text: now});
  return Subtitles.cues(all, {origin: subtitleOrigin(), lead: SUBTITLE_LEAD_MS});
}

function subtitleNote() {
  const from = subtitleOrigin();
  if (!from) return t('Times count from when the captions start, so they line up with a recording started then.');
  return sessionCleared
    ? t('Times count from {time}, when the transcript was cleared, so they line up with a recording started then.', {time: clock(from)})
    : t('Times count from {time}, when the captions started, so they line up with a recording started then.', {time: clock(from)});
}

function showSubsMenu(open, focus = false) {
  els.subsMenu.hidden = !open;
  els.subsBtn.setAttribute('aria-expanded', String(open));
  if (open) els.subsNote.textContent = subtitleNote();
  if (focus) (open ? els.subsMenu.querySelector('[role="menuitem"]') : els.subsBtn).focus();
}

function saveSubtitles(kind) {
  showSubsMenu(false, true);
  const cues = subtitleCues();
  if (!cues.length) { flash(els.subsBtn, t('Nothing to save yet')); return; }
  const from = new Date(subtitleOrigin()), pad = (n) => String(n).padStart(2, '0');
  const name = `captions-${fileStamp(from)}.${kind}`;
  if (kind === 'vtt') {
    const when = `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())} ${clock(from)}`;
    saveFile(name, Subtitles.vtt(cues, t('NowCaption Web. Times count from {time}.', {time: when})), 'text/vtt;charset=utf-8');
  } else {
    saveFile(name, '\uFEFF' + Subtitles.srt(cues), 'application/x-subrip;charset=utf-8');  // the mark: players read it as UTF-8
  }
}

els.subsBtn.addEventListener('click', () => showSubsMenu(els.subsMenu.hidden, true));
els.subsBtn.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); showSubsMenu(true, true); }
});
els.subsMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-subs]');
  if (b) saveSubtitles(b.dataset.subs);
});
els.subsMenu.addEventListener('keydown', (e) => {
  const items = [...els.subsMenu.querySelectorAll('[role="menuitem"]')];
  const i = items.indexOf(document.activeElement);
  const go = {ArrowDown: i + 1, ArrowUp: i - 1 + items.length, Home: 0, End: items.length - 1}[e.key];
  if (go !== undefined) { e.preventDefault(); items[go % items.length].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); showSubsMenu(false, true); }
  else if (e.key === 'Tab') showSubsMenu(false);
});
// a click or focus anywhere else closes it
document.addEventListener('pointerdown', (e) => {
  if (!els.subsMenu.hidden && !els.subsMenu.parentElement.contains(e.target)) showSubsMenu(false);
});
els.subsMenu.parentElement.addEventListener('focusout', (e) => {
  if (!els.subsMenu.hidden && e.relatedTarget && !els.subsMenu.parentElement.contains(e.relatedTarget)) showSubsMenu(false);
});
