// NowCaption Web: where the sound comes from: microphone, or a shared tab or screen.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- sound sources --------------------------------------------------------------------------------
function chooseSource(src) {
  settings.source = src;
  saveSettings();
  els.srcMic.setAttribute('aria-checked', String(src === 'mic'));
  els.srcShare.setAttribute('aria-checked', String(src === 'share'));
  els.micChoice.hidden = src !== 'mic';
}
els.srcMic.addEventListener('click', () => chooseSource('mic'));
els.srcShare.addEventListener('click', () => chooseSource('share'));
els.micSelect.addEventListener('change', () => { settings.micId = els.micSelect.value; saveSettings(); });

async function listMics() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const sel = els.micSelect;
  sel.textContent = '';
  sel.append(new Option('Default microphone', ''));
  for (const d of devices) {
    if (d.deviceId === 'default' || d.deviceId === 'communications' || !d.label) continue;
    sel.append(new Option(d.label, d.deviceId));
  }
  sel.value = [...sel.options].some(o => o.value === settings.micId) ? settings.micId : '';
}
if (navigator.mediaDevices) navigator.mediaDevices.addEventListener('devicechange', listMics);

class UserError extends Error {}

async function openSound() {
  if (!navigator.mediaDevices) throw new UserError('This browser cannot capture sound here. Open the page over https or from this computer.');
  if (settings.source === 'mic') {
    const audio = {echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1};
    if (settings.micId) audio.deviceId = {exact: settings.micId};
    try {
      return await navigator.mediaDevices.getUserMedia({audio});
    } catch (e) {
      if (e.name === 'NotAllowedError') throw new UserError('The browser was not allowed to use the microphone. Allow it (the icon in the address bar), then press Start again.');
      if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') {
        settings.micId = '';
        return navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: true}});
      }
      throw e;
    }
  }
  if (!navigator.mediaDevices.getDisplayMedia) throw new UserError('This browser cannot share computer sound. Use Chrome or Edge, or choose People in the room.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false},
      systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include',
      windowAudio: 'system', monitorTypeSurfaces: 'include',
    });
  } catch (e) {
    if (e.name === 'NotAllowedError') throw new UserError('Sharing was cancelled.');
    throw e;
  }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach(t => t.stop());
    throw new UserError('No sound was shared. Choose a tab and switch on “Also share tab audio”, or on Windows choose ' +
      'the entire screen and switch on “Also share system audio”.');
  }
  stream.getVideoTracks().forEach(t => t.stop());  // only the sound is needed
  return stream;
}
