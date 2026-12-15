





const { BrowserWindow, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const ctx = require('./ctx');

const PAD = 12;


const LONG_FRAC = 0.30, LONG_MIN = 240, LONG_MAX = 640;
function longFor(anchor) {
  try {
    const wa = (anchor ? screen.getDisplayMatching(anchor) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
    return Math.max(LONG_MIN, Math.min(LONG_MAX, Math.round(Math.min(wa.width, wa.height) * LONG_FRAC)));
  } catch (e) { return 360; }
}
const SHORT_MIN = 140;
const log = (m) => { try { ctx.dlog('[refpeek] ' + m); } catch (e) {} };
let win = null, ready = false, pending = null, shownFile = '', owner = null;

function ensureWin() {
  if (win && !win.isDestroyed()) return win;
  ready = false;
  win = new BrowserWindow(ctx.glassWinOpts({ show: false, focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, width: 200, height: 200 }));
  win._isViewer = true;
  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setIgnoreMouseEvents(true); } catch (e) {}
  win.loadFile(path.join(ctx.SRC, 'renderer', 'refpeek.html'));
  win.webContents.on('did-finish-load', () => { ready = true; if (pending) { const p = pending; pending = null; show(p.file, p.anchor); } });
  win.on('closed', () => { win = null; ready = false; hide(); });
  return win;
}


function boundsFor(anchor, ww, wh) {
  const c = screen.getCursorScreenPoint();
  const wa = (anchor ? screen.getDisplayMatching(anchor) : screen.getDisplayNearestPoint(c)).workArea;
  let x, y;
  if (anchor) {
    const right = (wa.x + wa.width) - (anchor.x + anchor.width), left = anchor.x - wa.x;
    x = (right >= ww || right >= left) ? anchor.x + anchor.width - PAD + 4 : anchor.x + PAD - 4 - ww;
    const cy = (c.y >= anchor.y && c.y <= anchor.y + anchor.height) ? c.y : anchor.y + anchor.height / 2;
    y = Math.round(cy - wh / 2);
  } else {
    x = c.x + 16;
    y = Math.round(c.y - wh / 2);
  }
  return {
    x: Math.round(Math.max(wa.x - PAD, Math.min(x, wa.x + wa.width - ww + PAD))),
    y: Math.round(Math.max(wa.y - PAD, Math.min(y, wa.y + wa.height - wh + PAD))),
    width: Math.round(ww), height: Math.round(wh),
  };
}

function show(file, anchor) {
  if (shownFile === file && win?.isVisible()) return;
  const w = ensureWin();
  if (!ready) { pending = { file, anchor }; return; }
  let iw = 4, ih = 3;


  const size = ctx.imageDimensions?.(file);
  if (size?.w && size.h) {
    iw = size.w; ih = size.h;
  } else if (owner !== ctx.cardWins?.progress) {
    try {
      const s = nativeImage.createFromPath(file).getSize();
      if (s.width && s.height) { iw = s.width; ih = s.height; }
    } catch (e) {}
  }
  const k = longFor(anchor) / Math.max(iw, ih);
  let pw = iw * k, ph = ih * k;
  pw = Math.max(pw, SHORT_MIN);
  ph = Math.max(ph, SHORT_MIN);
  const b = boundsFor(anchor, pw + PAD * 2, ph + PAD * 2);
  try { w.setBounds(b); } catch (e) {}
  try { w.webContents.send('refpeek-img', { url: pathToFileURL(file).href, w: Math.round(pw), h: Math.round(ph) }); } catch (e) {}
  if (!w.isVisible()) { try { w.showInactive(); } catch (e) {} }
  if (shownFile !== file) log('显示 ' + path.basename(file) + ' ' + iw + 'x' + ih + ' @' + b.x + ',' + b.y);
  shownFile = file;
}
function hide() {
  if (owner) {
    owner.removeListener('hide', hide);
    owner.removeListener('closed', hide);
    owner = null;
  }
  pending = null;
  shownFile = '';
  if (win && !win.isDestroyed() && win.isVisible()) { try { win.hide(); } catch (e) {} }
}


function present(source, file) {
  if (!source || source.isDestroyed()) return;
  if (!file || !source.isVisible()) {
    if (source === owner) hide();
    return;
  }
  if (owner !== source) {
    hide();
    owner = source;
    source.once('hide', hide);
    source.once('closed', hide);
  }
  show(file, source.getBounds());
}

ipcMain.on('refpeek', (e, file) => {
  const gen = ctx.config?.gen || {};
  const valid = typeof file === 'string' && file &&
    [gen.refs, gen.refsBackup].some(list => Array.isArray(list) && list.includes(file)) && fs.existsSync(file);
  present(BrowserWindow.fromWebContents(e.sender), valid ? file : null);
});

function resultPreview(id, hint = false) {
  const task = id != null && ctx.getGenTasks?.().find(t => t.id === id);
  if (!task?.file || !['done','placed','deleted'].includes(task.status)) return null;

  const candidates = task.kind === 'video' ? [task.thumb] :
    hint ? [task.mid, task.thumb] : [task.mid, task.thumb, task.file];
  return candidates.find(p => typeof p === 'string' && p && fs.existsSync(p));
}

ctx.prepareProgressPreview = card => {
  if (!card || card.isDestroyed() || !ctx.getGenTasks?.().some(t => t.thumb || t.mid)) return;
  if (card.isVisible()) ensureWin();
  else card.once('show', () => { if (!card.isDestroyed()) ensureWin(); });
};

ipcMain.on('progress-peek-warm', (e, id) => {
  const card = ctx.cardWins?.progress;
  if (!card || card.isDestroyed() || !card.isVisible() ||
      e.sender !== card.webContents || e.senderFrame !== e.sender.mainFrame) return;
  const w = ensureWin();
  if (id == null || !ready) return;
  const file = resultPreview(id, true);
  if (file && file !== shownFile) w.webContents.send('refpeek-img', { hint:pathToFileURL(file).href });
});

ipcMain.on('progress-peek', (e, id) => {
  const source = ctx.cardWins?.progress;
  if (!source || source.isDestroyed() || e.sender !== source.webContents || e.senderFrame !== e.sender.mainFrame) return;
  present(source, resultPreview(id));
});
ctx.refPeekHide = () => { if (owner !== ctx.cardWins?.progress) hide(); };
