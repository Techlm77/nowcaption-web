// NowCaption Web: the user's word list (Words panel), and the profanity filter under it.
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
    x.setAttribute('aria-label', t('Remove {word}', {word: write}));
    x.addEventListener('click', () => { settings.fixes.splice(i, 1); wordsChanged(); });
    li.append(w, x);
    els.wordList.append(li);
  });
  els.wordsEmpty.hidden = settings.fixes.length > 0;
  els.wordsExportBtn.disabled = !settings.fixes.length;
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
  settings.fixes = settings.fixes.filter(f => !WordListFiles.sameFix(f, [heard, write]));
  settings.fixes.push([heard, write]);
  els.heardInput.value = els.writeInput.value = '';
  els.heardInput.focus();
  wordsChanged();
});

// ---- sharing the list: Export saves it as a file, Import adds one's fixes (wordlist-files.js) ----------
els.wordsExportBtn.addEventListener('click', () => {
  if (!settings.fixes.length) return;
  saveFile('nowcaption-words.json', WordListFiles.serialize(settings.fixes), 'application/json');
  wordsFileMessage('');
});
els.wordsImportBtn.addEventListener('click', () => els.wordsFile.click());
els.wordsFile.addEventListener('change', async () => {
  const file = els.wordsFile.files[0];
  if (!file) return;
  let got;
  try { got = file.size > WordListFiles.MAX_BYTES ? {error: 'too-big'} : WordListFiles.read(await file.arrayBuffer()); }
  catch (e) { got = {error: 'unreadable'}; }
  els.wordsFile.value = '';  // the same file can be chosen again
  if (got.error) { wordsFileMessage(importError(got, file.name), true); return; }
  const m = WordListFiles.merge(settings.fixes, got.fixes);
  settings.fixes = m.list;
  if (m.added || m.changed) wordsChanged();
  wordsFileMessage(importDone(m, file.name));
});

function importDone(m, file) {
  if (!m.added && !m.changed) return t('Nothing new: everything in “{file}” is in the list already.', {file});
  const out = [t('Added from “{file}”: {added}.', {added: m.added, file})];
  if (m.changed) out.push(t('Changed to how the file writes them: {changed}.', {changed: m.changed}));
  if (m.same) out.push(t('Already in the list: {same}.', {same: m.same}));
  return out.join(' ');
}

function importError(e, file) {
  const text = e.text && e.text.length > 60 ? e.text.slice(0, 59) + '…' : e.text;
  const help = t('Choose a file saved with Export, or a text file with one fix per line: “jo anne → Joanne”, or just “NVIDIA”.');
  switch (e.error) {
    case 'too-big': return t('“{file}” is too big to be a word list.', {file});
    case 'not-text': return t('“{file}” is not a word list: it is not a text file.', {file}) + ' ' + help;
    case 'empty': return t('“{file}” has no word fixes in it.', {file});
    case 'newer': return t('“{file}” was saved by a newer version of NowCaption Web: reload this page, then import it again.', {file});
    case 'bad-line': return t('“{file}” is not a word list: line {line} is not a word fix (“{text}”).', {file, line: e.line, text}) + ' ' + help;
    case 'too-long': return t('“{file}” is not a word list: “{text}” is too long for a name or phrase.', {file, text});
    case 'too-many': return t('“{file}” has more than {max} word fixes: too many for one list.', {file, max: e.max});
    case 'unreadable': return t('“{file}” could not be read.', {file});
    default: return t('“{file}” is not a word list.', {file}) + ' ' + help;
  }
}

// ---- the profanity filter: off, mask, hide or remove; the engine worker filters with its language's list ----
// (profanity.js). A note says when the language spoken has none, so nothing is filtered.
function renderProfanity() {
  els.profanitySelect.value = settings.profanity;
  els.profanityNote.hidden = settings.profanity === 'off' || Profanity.LANGUAGES.includes(settings.lang);
}
els.profanitySelect.addEventListener('change', () => {
  settings.profanity = Profanity.MODES.includes(els.profanitySelect.value) ? els.profanitySelect.value : 'off';
  saveSettings();
  renderProfanity();
  if (worker) worker.postMessage({type: 'profanity', mode: settings.profanity});
});

function wordsFileMessage(text, error = false) {
  els.wordsFileMsg.textContent = text;
  els.wordsFileMsg.hidden = !text;
  els.wordsFileMsg.classList.toggle('error', error);
}
