// NowCaption Web: the side panels: Transcript, Words, Display.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- side panels ----------------------------------------------------------------------------------
const PANELS = [[els.transcriptPanel, els.transcriptBtn], [els.wordsPanel, els.wordsBtn], [els.settingsPanel, els.settingsBtn]];
function togglePanel(panel, open) {
  open = open === undefined ? !!panel && panel.hidden : open;
  for (const [p, b] of PANELS) {
    const show = p === panel && open;
    p.hidden = !show;
    b.setAttribute('aria-expanded', String(show));
  }
  if (panel === els.transcriptPanel && open) renderTranscript();
}
for (const [p, b] of PANELS) b.addEventListener('click', () => togglePanel(p));
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => togglePanel(null, false));

// ---- saving a file from a panel: the transcript, its subtitles, the word list --------------------------
// Made on this device: the text in a Blob, and a link to it clicked.
function saveFile(name, text, type) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// a time for a file's name: 2026-12-11-1403
function fileStamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
