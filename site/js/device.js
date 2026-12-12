// NowCaption Web: what phones and tablets need. Whether this is a phone held sideways (its captions then
// fill the screen: windows.js), and sound that comes back after the device interrupted it (session.js).
// Only the logic, no page elements: test/device.mjs tests it in Node.
// One of the page's scripts (index.html loads them in order; they share one global scope): everything is
// inside Device, so none of its names can clash with another script's.
'use strict';

const Device = (() => {
  // A phone: a touch screen (coarse pointer) whose shorter side is under 600 CSS pixels, where Android
  // draws the line between phones and tablets. A tablet, a touch-screen laptop (its pointer is the
  // touchpad: fine) or a wide, short desktop window is never one, whatever its shape.
  const PHONE_SIDE = 600;
  function isPhone(v) {
    const side = Math.min(v.screenWidth || 0, v.screenHeight || 0);
    return !!v.coarse && side > 0 && side < PHONE_SIDE;
  }

  // Held sideways: the screen's orientation, so a keyboard that makes the window short does not count.
  // The Screen Orientation API (Chrome, Firefox, Safari 16.4+), else iOS's older window.orientation
  // (90 or -90), else the window's shape.
  function isLandscape(v) {
    if (v.orientationType) return v.orientationType.startsWith('landscape');
    if (typeof v.windowOrientation === 'number') return Math.abs(v.windowOrientation) === 90;
    return !!v.windowLandscape;
  }

  function phoneSideways(v) { return isPhone(v) && isLandscape(v); }

  // The screen's longer side: a phone's letters are a share of it, upright or sideways (Android swaps its
  // screen's width and height when the phone turns, iOS does not), so turning it never makes them smaller.
  function longSide(v) { return Math.max(v.screenWidth || 0, v.screenHeight || 0); }

  // What a window says about its device, for the ones above
  function read(win) {
    const scr = win.screen || {};
    return {
      coarse: win.matchMedia('(pointer: coarse)').matches,
      screenWidth: scr.width || 0, screenHeight: scr.height || 0,
      orientationType: (scr.orientation && scr.orientation.type) || '',
      windowOrientation: typeof win.orientation === 'number' ? win.orientation : undefined,
      windowLandscape: win.matchMedia('(orientation: landscape)').matches,
    };
  }

  // Keeps captioning's AudioContext running. Phones and tablets stop it for a call, Siri, another app or
  // the screen locking (Safari's state is then 'interrupted' or 'suspended'; Chrome on Android suspends a
  // tab in the background). When the page is in front again, or the context stops while it is in front,
  // it is resumed. resume() may never answer without a tap (Safari): if the context is still not running
  // after a moment, onPaused(true) asks for a tap, and the next tap resumes it (tap(), called in the tap's
  // own event: only then may Safari start sound). onPaused(false) once it runs again. stop(): captions
  // were stopped (or the context closed): it never resumes the context again.
  class SoundKeeper {
    constructor(ctx, {visible = () => true, onPaused = () => {}, wait = 1500, timers = globalThis} = {}) {
      this.ctx = ctx;
      this.visible = visible;
      this.onPaused = onPaused;
      this.wait = wait;
      this.timers = timers;
      this.paused = false;
      this.stopped = false;
      this.trying = null;  // the resume being waited for
      this.onState = () => this.check();
      ctx.addEventListener('statechange', this.onState);
    }

    // The context should be running: resume it if not (only while the page is in front; when hidden, the
    // page calls this again once it is back). Resolves true if it runs.
    check() {
      if (this.stopped) return Promise.resolve(false);
      const state = this.ctx.state;
      if (state === 'running') { this.setPaused(false); return Promise.resolve(true); }
      if (state === 'closed') { this.stop(); return Promise.resolve(false); }
      if (!this.visible()) return Promise.resolve(false);
      return this.trying || this.resume();
    }

    // A tap, key or click: resume now, inside the event, even if an earlier try is still waiting.
    tap() {
      if (this.stopped || this.ctx.state === 'running' || this.ctx.state === 'closed') return Promise.resolve(this.ctx.state === 'running');
      return this.resume();
    }

    resume() {
      const attempt = new Promise((done) => {
        let over = false, timer = null;
        const finish = () => {
          if (over) return;
          over = true;
          this.timers.clearTimeout(timer);
          if (this.trying === attempt) this.trying = null;
          const ok = this.ctx.state === 'running';
          if (!this.stopped) {
            if (ok) this.setPaused(false);
            else if (this.visible()) this.setPaused(true);  // hidden: nobody to ask; tried again when back
          }
          done(ok && !this.stopped);
        };
        timer = this.timers.setTimeout(finish, this.wait);
        let p;
        try { p = this.ctx.resume(); } catch (e) { p = Promise.reject(e); }
        Promise.resolve(p).then(finish, finish);
      });
      this.trying = attempt;
      return attempt;
    }

    setPaused(paused) {
      if (paused === this.paused) return;
      this.paused = paused;
      this.onPaused(paused);
    }

    stop() {
      if (this.stopped) return;
      this.stopped = true;
      this.ctx.removeEventListener('statechange', this.onState);
      this.setPaused(false);
    }
  }

  return {isPhone, isLandscape, phoneSideways, longSide, read, SoundKeeper};
})();

if (typeof module !== 'undefined') module.exports = Device;
