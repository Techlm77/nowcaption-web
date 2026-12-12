// NowCaption Web: where the sound comes from: microphone, or a shared tab or screen.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- what can be shared here ----------------------------------------------------------------------
// Only Chromium browsers (Chrome, Edge) send sound with a shared tab or screen; Firefox and Safari share the
// picture alone, so captions would start and hear nothing. No API says so outright: the setting that keeps a
// shared tab's sound playing (suppressLocalAudioPlayback, Chrome and Edge 109+) exists only where shared sound
// does, so it stands in for it. The whole computer's sound (Entire screen, with system audio) is Windows only.
//   'screen': a tab or the whole computer   'tab': a tab only
//   'none': no sound (the choice is shown greyed, saying which browsers can)   '': phones and tablets (hidden)
const shareKind = (() => {
  const md = navigator.mediaDevices, ua = navigator.userAgentData;
  const phone = ua ? ua.mobile : /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
  if (!md || !md.getDisplayMedia || phone) return '';
  const c = md.getSupportedConstraints ? md.getSupportedConstraints() : {};
  if (!c.suppressLocalAudioPlayback && !c.restrictOwnAudio) return 'none';
  return /Windows/i.test(ua ? ua.platform : navigator.userAgent) ? 'screen' : 'tab';
})();
const canShare = shareKind === 'screen' || shareKind === 'tab';
const shareTip = $('shareTip');
els.srcShare.hidden = !shareKind;
els.srcShare.setAttribute('aria-disabled', String(shareKind === 'none'));
for (const el of document.querySelectorAll('[data-share]')) el.hidden = el.dataset.share !== shareKind;

// ---- sound sources --------------------------------------------------------------------------------
function chooseSource(src) {
  if (src === 'share' && !canShare) src = 'mic';
  settings.source = src;
  saveSettings();
  els.srcMic.setAttribute('aria-checked', String(src === 'mic'));
  els.srcShare.setAttribute('aria-checked', String(src === 'share'));
  els.micChoice.hidden = src !== 'mic';
  shareTip.hidden = src !== 'share';
  shareTip.classList.remove('again');
  if (els.message.classList.contains('retry')) els.message.hidden = true;  // a share's Try again, no longer chosen
}
els.srcMic.addEventListener('click', () => chooseSource('mic'));
els.srcShare.addEventListener('click', () => chooseSource('share'));
els.micSelect.addEventListener('change', () => { settings.micId = els.micSelect.value; saveSettings(); });

async function listMics() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const sel = els.micSelect;
  sel.textContent = '';
  sel.append(new Option(t('Default microphone'), ''));
  for (const d of devices) {
    if (d.deviceId === 'default' || d.deviceId === 'communications' || !d.label) continue;
    sel.append(new Option(d.label, d.deviceId));
  }
  sel.value = [...sel.options].some(o => o.value === settings.micId) ? settings.micId : '';
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', listMics);

// A problem the visitor can fix; retry: the message offers Try again (session.js showMessage)
class UserError extends Error {
  constructor(message, retry = false) { super(message); this.retry = retry; }
}
$('retryBtn').addEventListener('click', () => start());

// No sound came with the share: its sound switch was off, or a window or the screen was chosen where only a
// tab's sound can be shared. What was shared (displaySurface) says which.
function noSoundText(surface) {
  if (surface === 'browser') return t('The tab was shared without its sound. Try again, and this time switch on tab audio in the share window.');
  if (shareKind === 'screen') return t('No sound came with the share. Try again, choose Entire screen, and this time switch on system audio.');
  return t('This browser can share a tab’s sound, but not a window’s or the screen’s. Try again and choose a tab, with tab audio switched on.');
}

async function openSound() {
  if (!navigator.mediaDevices) throw new UserError(t('This browser cannot capture sound here. Open the page over https or from this computer.'));
  if (settings.source === 'mic') {
    const audio = {echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1};
    if (settings.micId) audio.deviceId = {exact: settings.micId};
    try {
      return await navigator.mediaDevices.getUserMedia({audio});
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new UserError(t('The browser was not allowed to use the microphone. Allow it (the icon in the address bar), then press Start again.'));
      if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') {
        settings.micId = '';
        return navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: true}});
      }
      throw e;
    }
  }
  if (!navigator.mediaDevices.getDisplayMedia) throw new UserError(t('This browser cannot share computer sound. Use Chrome or Edge, or choose People in the room.'));
  let stream;
  // The browser's share window covers the middle of the page: while it is open, the tip (which switch to turn
  // on) waits below it (app.css body.picking). The switch is “Also share tab audio” for a tab, and “Share with
  // system audio” (Chrome 159, Edge 157) or “Also share system audio” (older) for the entire screen.
  shareTip.classList.remove('again');
  els.body.classList.add('picking');
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
      systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include',
      windowAudio: 'system', monitorTypeSurfaces: 'include',
    });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new UserError(t('Sharing was cancelled.'));
    throw e;
  } finally {
    els.body.classList.remove('picking');
  }
  if (!stream.getAudioTracks().length) {
    const video = stream.getVideoTracks()[0];
    const surface = video && video.getSettings ? video.getSettings().displaySurface : '';
    stream.getTracks().forEach(t => t.stop());
    shareTip.classList.add('again');
    throw new UserError(noSoundText(surface), true);
  }
  stream.getVideoTracks().forEach(t => t.stop());  // only the sound is needed
  return stream;
}
