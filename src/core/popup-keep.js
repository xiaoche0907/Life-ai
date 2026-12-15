





'use strict';

const DEF_W = 520, DEF_H = 640, MIN_W = 320, MIN_H = 240;


function clampSize(sz, wa, dflt) {
  const w0 = Number(sz && sz.w), h0 = Number(sz && sz.h);
  const dw = Number(dflt && (dflt.width || dflt.w)), dh = Number(dflt && (dflt.height || dflt.h));
  let w = Number.isFinite(w0) && w0 > 0 ? Math.round(w0) : (Number.isFinite(dw) && dw > 0 ? Math.round(dw) : DEF_W);
  let h = Number.isFinite(h0) && h0 > 0 ? Math.round(h0) : (Number.isFinite(dh) && dh > 0 ? Math.round(dh) : DEF_H);
  w = Math.max(MIN_W, w);
  h = Math.max(MIN_H, h);
  if (wa && Number.isFinite(wa.width) && Number.isFinite(wa.height)) {
    w = Math.min(w, Math.max(MIN_W, wa.width - 24));
    h = Math.min(h, Math.max(MIN_H, wa.height - 24));
  }
  return { w, h };
}


function winOpts(extra) {
  return Object.assign({
    resizable: true,
    minWidth: MIN_W,
    minHeight: MIN_H,
    maximizable: false,
    minimizable: false,
  }, extra || {});
}





function watch(kind, win, getCfg, save) {
  let t = null;
  const rec = () => {
    t = null;
    if (!win || win.isDestroyed()) return;
    const [w, h] = win.getSize();
    const c = getCfg();
    if (!c.popupSize) c.popupSize = {};
    const old = c.popupSize[kind];
    if (old && old.w === (w | 0) && old.h === (h | 0)) return;
    c.popupSize[kind] = { w: w | 0, h: h | 0 };
    save();
  };
  try {
    win.on('resized', () => { if (t) clearTimeout(t); rec(); });
    win.on('resize', () => { if (t) clearTimeout(t); t = setTimeout(rec, 500); });
    win.on('closed', () => { if (t) { clearTimeout(t); t = null; } });
  } catch (e) {}
}


const timers = new Map();
function hold(kind, ms, fn) {
  cancel(kind);
  const sec = Math.max(0, Number(ms) || 0);
  if (sec <= 0) { try { fn(); } catch (e) {} return 0; }
  const t = setTimeout(() => { timers.delete(kind); try { fn(); } catch (e) {} }, sec * 1000);
  try { if (t.unref) t.unref(); } catch (e) {}
  timers.set(kind, t);
  return sec;
}
function cancel(kind) {
  const t = timers.get(kind);
  if (!t) return false;
  clearTimeout(t);
  timers.delete(kind);
  return true;
}
const pending = (kind) => timers.has(kind);

module.exports = { DEF_W, DEF_H, MIN_W, MIN_H, clampSize, winOpts, watch, hold, cancel, pending };
