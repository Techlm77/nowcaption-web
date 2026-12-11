// NowCaption Web: showing the captions, and the transcript.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- captions -------------------------------------------------------------------------------------
let caption = {settled: '', live: '', growing: ''};
const lines = [];  // finished lines {time, text}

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
  const t = document.createElement('time');
  t.textContent = time ? clock(time) : 'now';
  const s = document.createElement('span');
  s.textContent = text;
  li.append(t, s);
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
  try { await navigator.clipboard.writeText(transcriptText()); flash(els.copyBtn, 'Copied'); }
  catch (e) { flash(els.copyBtn, 'Copy failed'); }
});
els.saveBtn.addEventListener('click', () => {
  const blob = new Blob([transcriptText()], {type: 'text/plain;charset=utf-8'});
  const a = document.createElement('a');
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  a.download = `captions-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
els.clearBtn.addEventListener('click', () => {
  if (els.clearBtn.dataset.sure !== '1') {  // a second click within 3 s clears
    els.clearBtn.dataset.sure = '1';
    els.clearBtn.textContent = 'Click again to clear';
    setTimeout(() => { els.clearBtn.dataset.sure = ''; els.clearBtn.textContent = 'Clear'; }, 3000);
    return;
  }
  els.clearBtn.dataset.sure = '';
  els.clearBtn.textContent = 'Clear';
  lines.length = 0;
  if (worker) worker.postMessage({type: 'clear'});
  renderCaption({settled: '', live: '', growing: ''});
  if (running) els.waiting.hidden = false;
  renderTranscript();
});
