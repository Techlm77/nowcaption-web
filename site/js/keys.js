// NowCaption Web: keyboard shortcuts.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- keys -----------------------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); running ? stop() : start(); }
  else if (k === 'f') toggleFloat().catch(() => {});
  else if (k === 'u') toggleFull();
  else if (k === 's') toggleSecondScreen().catch(() => {});
  else if (k === 't') togglePanel(els.transcriptPanel);
  else if (k === 'w') togglePanel(els.wordsPanel);
  else if (k === 'd') togglePanel(els.settingsPanel);
  else if (k === 'escape') togglePanel(null, false);
});
