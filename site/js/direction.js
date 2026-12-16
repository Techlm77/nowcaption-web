// NowCaption Web: which way a caption passage reads, by the desktop app's rule (words.py right_to_left; the
// OBS plugin's too): right to left when it has more letters of right-to-left scripts (Unicode bidi class R
// or AL: Hebrew, Arabic, Persian) than of left-to-right ones (class L), so a Persian passage with an English
// name or a number in it still reads from the right. Digits, marks and spaces count for neither.
// Only the logic: captions.js and windows.js put dir="rtl" on the captions; test/direction.mjs tests it in
// Node against the app's own rule (Python's unicodedata) on every code point and on random text.
// One of the page's scripts (index.html loads them in order; they share one global scope): everything is
// inside Direction, so none of its names can clash with another script's.
'use strict';

const Direction = (() => {
  // Each code point's bidi class as the app reads it (unicodedata.bidirectional, Unicode 16.0), in runs from
  // code point 0: how far each run starts after the one before (base 36), then its kind: L (left to right),
  // R (right to left: R or AL) or . (neither). Written by test/direction_ref.py --table.
  const RUNS = '1tLq.6Lq.1bL1.aL1.4L1.5Ln.1Lv.1Lch.2L7.eL2.eL5.9L1.3lL4.2L2.2L4.1L1.6L1.1L3.1L1.1Lk.1L2b.1L3w.7L4m.1L12.2L1d.1gR1.1R1.2R1.2R1.9Rr.4R6.jR1.2R1.1R1.dR1c.yR3.1R2t.fR2.7R2.aRk.1R2.1Ru.tR2h.bR1.eR17.9R2.4R1.3Ro.4R1.9R1.3R1.7Rf.1Rp.5R1.1Rb.5Rv.hR16.1lL1j.1L1.1L4.8L4.1L3.7La.2Lt.1L2.1L8.2L2.2Lm.1L7.1L1.3L4.3L4.6L2.2L2.1L1.8L1.4L2.1L3.4Lc.2L7.1L2.5L1.1L6.4L2.2Lm.1L7.1L2.1L2.1L2.4L3.oL4.1L1.7La.2L3.1L1.cL1.1L9.1L3.1Lm.1L7.1L2.1L5.3L4.8L1.1L2.3L1.fL2.4Lb.8L1.8L2.1L8.2L2.2Lm.1L7.1L2.1L5.3L2.1L1.6L2.2L2.aL1.4L2.1L3.4Li.bL1.1L6.3L3.1L4.3L2.1L1.1L2.3L2.3L3.3Lc.4L2.1L2.3L3.1L3.3L1.6L1.eLd.eL3.1L8.1L3.1Ln.1Lg.3L1.3L4.jL3.2L1.2L2.4La.7L1.7L2.1Lb.1L3.1Ln.1La.1L5.3L8.1L3.1L2.9L2.6L2.1L2.4La.1L3.eLb.1L3.1L15.2L4.5L3.1L3.1L2.4Le.4Lq.2L2.1Li.3Lo.1L9.1L1.2L7.8L3.6L8.6La.2L3.cL1c.1L2.cL7.8Ld.11L2.1L1.1L5.1Lo.1L1.1La.1L2.9L1.2L5.1L1.9La.2L4.wLo.2Lr.1L1.1L1.5La.1L10.iL1.5L1.2L5.1dL8.1L6.1Ld.11L19.4L1.6L1.2L2.2Lp.2L4.3Lg.4Ld.1L2.2L6.1Lf.1L14.1L1.5L1.2Lah.1L4.2L7.1L1.1L4.2L15.1L4.2Lx.1L4.2L7.1L1.1L4.2Lf.1L1l.1L4.2L1v.5Lt.3Lg.gL2e.2L6.3Lhr.1Lq.5L2h.7Li.3L1.9Lj.2L3.9Li.eLd.1L3.fL1g.2L1.7L8.1L2.bL7.1L1.3La.12La.6L2h.7L5.2Ly.1L1.5L1y.aLv.4L4.2L3.4L2.1L6.dL14.2L5.bL18.4Lq.6Lb.11Ln.2L2.3L1k.1L1.9L1.1L2.8L6.dLa.6La.6Le.2eL1c.1L1.5L1.1L5.1La.1Lt.9Lc.2Lw.4L2.2L1.3L1k.1L1.2L3.1L1.3L2.8L1c.8L2.5Lf.3L1q.5L17.2Lb.bL1.dL1.7L4.1L6.1L3.2L1.5L5c.1sL7q.2L6.2L12.2L6.2L8.1L1.1L1.1L1.1Lv.2L1h.1L7.1L1.3L3.1L7.3L4.2L6.4Ld.5L3.1L7.hL1R1.2pL1.dL1.gLd.2tL1.4L1.2La.1L1.3L5.6L1.1L1.1L1.1L4.1Lb.2L4.5L5.4L2.gL15.bxL1x.qL1.7aL26.ciL1.9fL74.lcL6d.6L4.3L2.cL12.1L1.5L1.2L1k.7L2.fLn.9L7.1L7.1L7.1L7.1L7.1L7.1L7.1L7.faL3.pL9.4L2.1L5.2L5.4L2e.6L3.1L2i.1L4.5L17.1L2m.1L1c.1cL19.3L1c.gLs.3L1e.fLc.4L4n.4L2r.2Lv.1L534.1sLh3h.1vL8t.3Ls.kL1b.hLu.2L28.2L6.16L2u.1L1x.2L2.1L1.1L8.lLg.1L3.1L4.1Lp.2L1.8L8.8L1g.cL1w.aLc.oLd.1L12.8Lp.bL2.bLu.6L1c.1L2.4L2.2Lg.1Lb.4L7.1Lp.1L15.6L2.2L2.bL3.1L8.1L1.2La.2Lw.1L1f.1L1.3L2.2L5.2L1.1L1.oLh.2L8.bL6.2L6.2L6.9L7.1L7.1L1m.6L39.1L2.1L4.3La.6L8mc.cLn.4L1d.4L6su.2L2y.12L7.cL5.5R1.1Ra.1Rd.1R5.1R1.1R2.1R2.1R3h.gRa3.iR1s.2R1i.14Rd.37R5.1R3r.10Lq.6Lq.bL2h.3L6.2L6.2L6.2L3.zLc.1Lq.1Lj.1L2.1Lf.2Le.yL3f.5L1.1L1.4L19.3L9.25L2.1tL19.3nLt.3L1d.1bL10.9Lu.5L12.aLu.1L11.4Le.16L4e.2La.6L10.4L10.4L14.8L1g.bLc.1Lf.1L7.1L2.1Lb.1Lf.1L7.1L2.3L1g.cL8n.9Lm.aL8.oL6.1L16.1L9.1xR6.2R1.1R18.1R2.3R1.2Rn.1R20.8R9.1cRj.1R2.5Rx.4Rq.5R1.1sR1k.4Rk.2R1b.fR4.1R3.1Rt.aR9.7R9.7R1s.wR11.6Rc.9R1i.aRm.2Rr.5Rq.7R4.cR7.28R21.1jR1f.dR1f.7R16.12Rs.9Rn.8R2.6oR16.3R1.2R2.gR3.1nR14.8Rm.bR9.mRi.4R4.12Rs.kRn.9L1.1L1i.fL7.oLa.1L2.2L1.cL1d.4L2.2L7.bL1.2Lp.7La.9L10.5L1.9Li.8Lz.1L3.bL1g.9La.4L2.1Lg.1Lk.bLi.1Ls.3L2.1L1.2L6.1L2.1rL7.1L1.1L4.1Lf.1Lb.6L1b.1L3.dLa.8L2.1L8.2L2.2Lm.1L7.1L2.1L5.3L3.1L4.2L2.2L3.2L1.6L1.5L7.sLa.1L1.2L1.1L12.1L4.7L1.2L1.1L4.1L2.1L1.1L1.1L3.1L2.13L1k.8L2.3L1.1Ll.1L1.1L3.uL1f.6L1.1L4.2L1.2L4.8La.4mL1e.6L4.2L1.2Lr.10L1f.8L2.1L1.2L4.bLa.12L17.1L1.1L2.6L1.1L2.6La.6Lk.sLr.3L1.1L2.4L1.9Ln.55L1b.9L1.2L1.2sL2b.cL8.2L1.2L8.1L2.1Lu.1L2.4L1.1L4.1L3.9La.1yL8.2L16.8L4.1L4.rL1.6L2.2L14.6L2.4L8.9L1.6L2.3L1a.dL1.2L9.dL21.7La.52Ly.eLa.6L9.1L12.eL8.aLt.3Lw.pL1.7L1.2L1.23L7.1L2.1L12.lL1.9La.6L6.1L2.1L11.4L2.1L1.1L1.7La.8mLj.2L4.9Lf.1L10.8L2.1L1.1Ln.2eL1.fLl.16Lpn.2uL33.1L5.bL5g.218L2r.dLu8.1L6.pL32z.5Lg7.5a1Lu.cL3.3La.1c6Lft.7Lv.1La.4L29.1La.6Lu.7L1.aL1c.7Lf.aLa.1L7.1Ll.5Lj.c0L1m.5iL2j.2tL23.5L1k.bLd.1sL2.1L1.cL2.eL4qg.8Lye.15La.6w7L4.1L7.1L2.1L83.fL1.tL3.2L1.eL4.8Lb0.1s4L2z.5Ld.3L9.7La.2L1.2L1.37aLq.gwL38.1oL6u.aL13.2L1q.3L9.gL2.7Lu.4L1n.5zLk.cLk.30Lp.3rL2d.1L1z.1L2.2L1.2L2.2L4.1Lc.1L1.1L7.1L1t.1L4.2L8.1L7.1Ls.1L4.1L5.1L1.3L7.1L9g.2Lp.1Lp.1Lv.1Lp.1Lv.1Lp.1Lv.1Lp.1Lv.1Lp.1L8.1gLe8.1jL4.1eL8.1Le.1L7.voLv.6L6.79L1q.42L19.aL7.2La.4L2.8wLu.iL18.4La.d2Ls.4La.5yLu.2Lb.4L1.dcL7.1L4.1L2.1Lf.1R5h.2R9.1cR1w.7R1.4Ra.4R2.ltR1w.24R1p.5eR4.1Rr.1R2.1R1.2R1.1Ra.1R4.1R1.1R1.6R1.4R1.1R1.1R1.1R3.1R2.1R1.2R1.1R1.1R1.1R1.1R1.1R2.1R1.2R4.1R7.1R4.1R4.1R1.1Ra.1Rh.5R3.1R5.1Rh.gkLv.1L1m.6L1p.1lLt.dL18.4L9.7L2.2paLwyo.wL37e.6L66.2L4g2.eL5rl.fLha.1wiLf2.15uL3t7.5L38g.gnrkL1eke.2L1eke.';
  const starts = [], kinds = [];
  for (let m, at = 0, re = /([0-9a-z]+)([LR.])/g; (m = re.exec(RUNS));) {
    at += parseInt(m[1], 36);
    starts.push(at);
    kinds.push(m[2]);
  }
  const BMP = new Uint8Array(0x10000);  // 0 neither, 1 L, 2 R: the code points of every caption so far
  const CODE = {'.': 0, L: 1, R: 2};
  for (let i = 0; i < starts.length && starts[i] < 0x10000; i++)
    BMP.fill(CODE[kinds[i]], starts[i], Math.min(i + 1 < starts.length ? starts[i + 1] : 0x10000, 0x10000));

  // 'L', 'R' or '.' for one code point
  function kind(cp) {
    if (cp < 0x10000) return '.LR'[BMP[cp]];
    let lo = 0, hi = starts.length - 1;  // the last run starting at or before cp
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= cp) lo = mid; else hi = mid - 1;
    }
    return kinds[lo];
  }

  function rightToLeft(text) {
    let rtl = 0, ltr = 0;
    for (const ch of text || '') {
      const k = kind(ch.codePointAt(0));
      if (k === 'R') rtl++;
      else if (k === 'L') ltr++;
    }
    return rtl > ltr;
  }

  // Give an element the direction of its text: dir="rtl" when it reads right to left, else no dir at all
  // (so everything else is exactly as it was: the page's own left to right).
  function apply(el, rtl) {
    if (rtl) { if (el.dir !== 'rtl') el.dir = 'rtl'; }
    else if (el.hasAttribute('dir')) el.removeAttribute('dir');
  }

  return {kind, rightToLeft, apply};
})();

if (typeof module !== 'undefined') module.exports = Direction;
