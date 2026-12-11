// NowCaption Web: the user's word list (Words panel).
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- word fixes -----------------------------------------------------------------------------------
function renderWords() {
  els.wordList.textContent = '';
  settings.fixes.forEach(([heard, write], i) => {
    const li = document.createElement('li');
    if (heard) {
      const h = document.createElement('span'); h.className = 'heard'; h.textContent = heard;
      const a = document.createElement('span'); a.className = 'arrow'; a.textContent = '→';
      li.append(h, a);
    }
    const w = document.createElement('span'); w.className = 'write'; w.textContent = write;
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×';
    x.setAttribute('aria-label', 'Remove ' + write);
    x.addEventListener('click', () => { settings.fixes.splice(i, 1); wordsChanged(); });
    li.append(w, x);
    els.wordList.append(li);
  });
  els.wordsEmpty.hidden = settings.fixes.length > 0;
}
function wordsChanged() {
  saveSettings();
  renderWords();
  if (worker) worker.postMessage({type: 'fixes', list: settings.fixes});
}
els.wordForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const heard = els.heardInput.value.trim(), write = els.writeInput.value.trim();
  if (!write) return;
  settings.fixes = settings.fixes.filter(([h, w]) => !(h.toLowerCase() === heard.toLowerCase() && (heard || w.toLowerCase() === write.toLowerCase())));
  settings.fixes.push([heard, write]);
  els.heardInput.value = els.writeInput.value = '';
  els.heardInput.focus();
  wordsChanged();
});
