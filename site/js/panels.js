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
