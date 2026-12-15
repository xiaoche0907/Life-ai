







const { BrowserWindow, ipcMain, screen, desktopCapturer, nativeImage } = require('electron');
const path = require('path');
const ctx = require('./ctx');

const SNAP_W = 480;
const IDLE_DESTROY_MS = 30000;
let win = null;
let idleTimer = null;
let nat = null;
const log = (m) => { try { ctx.dlog('[viewer] ' + m); } catch (e) {} };



function loadGdi() {
  if (nat) return nat;
  if (process.platform !== 'win32') throw new Error('GDI 仅 Windows 可用');
  const koffi = require('koffi');
  const u = koffi.load('user32.dll'), g = koffi.load('gdi32.dll');
  const BIH = koffi.struct('ORANGE_BIH', {
    biSize: 'uint32', biWidth: 'int32', biHeight: 'int32', biPlanes: 'uint16', biBitCount: 'uint16',
    biCompression: 'uint32', biSizeImage: 'uint32', biXPelsPerMeter: 'int32', biYPelsPerMeter: 'int32',
    biClrUsed: 'uint32', biClrImportant: 'uint32',
  });
  koffi.struct('ORANGE_BMI', { bmiHeader: BIH, bmiColors: koffi.array('uint32', 1) });
  nat = {
    koffi,
    GetDC: u.func('void* __stdcall GetDC(void* h)'),
    ReleaseDC: u.func('int __stdcall ReleaseDC(void* h, void* dc)'),
    CreateCompatibleDC: g.func('void* __stdcall CreateCompatibleDC(void* dc)'),
    CreateDIBSection: g.func('void* __stdcall CreateDIBSection(void* dc, ORANGE_BMI* bmi, uint32 usage, _Out_ void** bits, void* hSection, uint32 off)'),
    SelectObject: g.func('void* __stdcall SelectObject(void* dc, void* obj)'),
    SetStretchBltMode: g.func('int __stdcall SetStretchBltMode(void* dc, int mode)'),
    StretchBlt: g.func('bool __stdcall StretchBlt(void* dst, int x, int y, int w, int h, void* src, int sx, int sy, int sw, int sh, uint32 rop)'),
    DeleteObject: g.func('bool __stdcall DeleteObject(void* o)'),
    DeleteDC: g.func('bool __stdcall DeleteDC(void* dc)'),
  };
  return nat;
}

function grabGdi(disp) {
  const n = loadGdi();
  const sf = disp.scaleFactor || 1;

  const origin = screen.dipToScreenPoint ? screen.dipToScreenPoint({ x: disp.bounds.x, y: disp.bounds.y }) : { x: Math.round(disp.bounds.x * sf), y: Math.round(disp.bounds.y * sf) };
  const pw = Math.max(1, Math.round(disp.bounds.width * sf)), ph = Math.max(1, Math.round(disp.bounds.height * sf));
  const w = SNAP_W, h = Math.max(1, Math.round(SNAP_W * ph / pw));
  const t0 = Date.now();
  const sdc = n.GetDC(null);
  const mdc = n.CreateCompatibleDC(sdc);
  let hbm = null, old = null, buf = null;
  try {
    const bmi = { bmiHeader: { biSize: 40, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0 }, bmiColors: [0] };
    const bits = [null];
    hbm = n.CreateDIBSection(sdc, bmi, 0, bits, null, 0);
    if (!hbm || !bits[0]) throw new Error('CreateDIBSection 失败');
    old = n.SelectObject(mdc, hbm);
    n.SetStretchBltMode(mdc, 3);
    const ok = n.StretchBlt(mdc, 0, 0, w, h, sdc, origin.x, origin.y, pw, ph, 0x00CC0020);
    if (!ok) throw new Error('StretchBlt 失败');
    buf = Buffer.from(n.koffi.decode(bits[0], n.koffi.array('uint8', w * h * 4, 'Typed')));
  } finally {
    try { if (old) n.SelectObject(mdc, old); } catch (e) {}
    try { if (hbm) n.DeleteObject(hbm); } catch (e) {}
    try { n.DeleteDC(mdc); } catch (e) {}
    try { n.ReleaseDC(null, sdc); } catch (e) {}
  }

  for (let p = 3; p < buf.length; p += 4) buf[p] = 255;
  const img = nativeImage.createFromBitmap(buf, { width: w, height: h });
  const jpg = img.toJPEG(80);
  return { dataUrl: 'data:image/jpeg;base64,' + jpg.toString('base64'), ms: Date.now() - t0, w, h, via: 'gdi' };
}
async function grabFallback(disp) {
  const t0 = Date.now();
  const sf = disp.scaleFactor || 1;
  const pw = Math.round(disp.bounds.width * sf), ph = Math.round(disp.bounds.height * sf);
  const h = Math.max(1, Math.round(SNAP_W * ph / pw));
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: SNAP_W, height: h } });
  const src = sources.find((s) => s.display_id === String(disp.id)) || sources[0];
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return null;
  return { dataUrl: 'data:image/jpeg;base64,' + src.thumbnail.toJPEG(80).toString('base64'), ms: Date.now() - t0, w: SNAP_W, h, via: 'capturer' };
}
async function snapshot(disp) {
  try { return grabGdi(disp); } catch (e) { log('GDI 快照失败(' + (e && e.message) + ')，退回 desktopCapturer'); }
  try { return await grabFallback(disp); } catch (e) { log('desktopCapturer 也失败(' + (e && e.message) + ')，只压暗不模糊'); }
  return null;
}




const isBrief = (t) => !!(t.brief || /^\[(?:实时打光|人像打光)\]/.test(t.tag || '') || t.kind === 'video');
function sequence() {
  const tasks = (ctx.getGenTasks && ctx.getGenTasks()) || [];
  const map = new Map();
  tasks.forEach((t) => { const k = t.batchId || t.id; if (!map.has(k)) map.set(k, []); map.get(k).push(t); });
  const out = [];
  for (const batch of map.values()) for (const t of batch) if (t.file && !isBrief(t)) out.push(t);
  return out;
}
const fileUrl = (p) => (p ? 'file:///' + String(p).replace(/\\/g, '/') : null);
function itemsOf(seq, curIdx) {
  return seq.map((t, i) => {

    let mid = t.mid || null;
    if (!mid && ctx.midOf && Math.abs(i - curIdx) <= 2) { try { mid = t.mid = ctx.midOf(t.file); } catch (e) {} }
    return { id: t.id, file: fileUrl(t.file), path: t.file, mid: fileUrl(mid), status: t.status, prompt: t.prompt || '', docId: t.docId || null, selection: t.selection || null, antiMode: t.antiMode || 0,
      imageOperation: !!t.operationJob, previewOnly: t.kind === 'text' || (!!t.operationJob && (!t.operationJob.docId || t.operationJob.svg)) };
  });
}










let u32 = null;
function loadU32() {
  if (u32 !== null) return u32;
  if (process.platform !== 'win32') { u32 = false; return u32; }
  try {
    const koffi = require('koffi');
    const u = koffi.load('user32.dll');
    u32 = { koffi, RedrawWindow: u.func('bool __stdcall RedrawWindow(void* hwnd, void* rect, void* rgn, uint32 flags)') };
  } catch (e) { u32 = false; log('清屏不可用(koffi 加载失败)：' + (e && e.message)); }
  return u32;
}

const RDW_ALL = 0x1 | 0x4 | 0x80 | 0x100;
function redrawDesktop(why) {
  const t0 = Date.now();
  const u = loadU32();
  let ok = false;
  if (u) { try { ok = !!u.RedrawWindow(null, null, null, RDW_ALL); } catch (e) {} }
  log('清屏 × ' + (why || '') + ' ok=' + ok + ' 耗时 ' + (Date.now() - t0) + 'ms');
}


const sameBounds = (a, b) => a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
function ensureWin(disp) {

  if (win && !win.isDestroyed() && !sameBounds(win.getBounds(), disp.bounds)) destroy();
  if (win && !win.isDestroyed()) return win;
  const opts = ctx.glassWinOpts({
    x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height,
    show: false, minimizable: false, maximizable: false, movable: false,
  });
  win = new BrowserWindow(opts);
  win._isViewer = true;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.on('closed', () => { win = null; });
  win.webContents.on('did-finish-load', () => { win._ready = true; if (win._pending) { const p = win._pending; win._pending = null; try { win.webContents.send('viewer-data', p); } catch (e) {} } });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'viewer.html'));
  return win;
}
function sendData(w, payload) {
  if (w._ready) { try { w.webContents.send('viewer-data', payload); } catch (e) {} }
  else w._pending = payload;
}
function raise() {
  try { if (win && !win.isDestroyed() && win.isVisible()) win.moveTop(); } catch (e) {}
}


let topTimer = null;
function guardTop(on) {
  clearInterval(topTimer); topTimer = null;
  if (on) topTimer = setInterval(raise, 350);
}
function hide(why) {
  guardTop(false);
  if (!win || win.isDestroyed()) return;
  const wasVisible = !!win.isVisible();
  if (wasVisible) {


    try { win.setOpacity(0); } catch (e) {}
    try { win.hide(); } catch (e) {}
    try { win.setOpacity(1); } catch (e) {}

    let stillVisible = null;
    try { stillVisible = win.isVisible(); } catch (e) {}
    if (stillVisible) log('⚠ 隐藏未生效，窗口仍在屏上');
    redrawDesktop('收起');
  }
  clearTimeout(idleTimer);
  idleTimer = setTimeout(destroy, IDLE_DESTROY_MS);





  if (wasVisible) {
    try { if (ctx.assertTopmost) ctx.assertTopmost('看图层收起'); } catch (e) {}
    try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('看图层收起'); } catch (e) {}
  }
  log('收起 · ' + (why || '') + (wasVisible ? ' · 已重申层序' : ''));
}
function destroy() {
  guardTop(false);
  clearTimeout(idleTimer); idleTimer = null;
  if (!win || win.isDestroyed()) { win = null; return; }
  const wasVisible = !!win.isVisible();
  if (wasVisible) { try { win.setOpacity(0); } catch (e) {} }
  try { win.destroy(); } catch (e) {}
  win = null;

  try { if (ctx.assertTopmost) ctx.assertTopmost('看图层销毁'); } catch (e) {}

  redrawDesktop('销毁');
}

async function open(taskId) {
  const seq = sequence();
  const idx = seq.findIndex((t) => t.id === taskId);
  if (idx < 0) { ctx.olog('🖼 这张还没有结果图，看不了大图', 'err'); return { ok: false, error: 'no-file' }; }
  const t0 = Date.now();
  clearTimeout(idleTimer); idleTimer = null;
  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

  const snap = await snapshot(disp);
  const w = ensureWin(disp);
  sendData(w, { items: itemsOf(seq, idx), index: idx, snap: snap ? snap.dataUrl : null, disp: { w: disp.bounds.width, h: disp.bounds.height }, accent: (ctx.config && ctx.config.ui && ctx.config.ui.accent) || null });
  try { w.setOpacity(1); } catch (e) {}
  try { w.showInactive(); } catch (e) {}
  raise();
  guardTop(true);
  log('打开 #' + (idx + 1) + '/' + seq.length + ' 屏=' + disp.bounds.width + 'x' + disp.bounds.height + '@' + disp.scaleFactor
    + ' 快照=' + (snap ? snap.via + ' ' + snap.w + 'x' + snap.h + ' ' + snap.ms + 'ms' : '无') + ' 总耗时 ' + (Date.now() - t0) + 'ms');
  return { ok: true, index: idx, count: seq.length, ms: Date.now() - t0 };
}


ctx.viewerSync = () => {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  try {
    const seq = sequence();
    win.webContents.send('viewer-items', { items: itemsOf(seq, -99) });
  } catch (e) {}
};
ctx.viewerOnTop = raise;

ipcMain.handle('viewer-open', (_e, taskId) => {


  setImmediate(() => { open(taskId).catch((e) => { try { ctx.dlog('[viewer] open异步失败 ' + (e && e.message)); } catch {} }); });
  return { ok: true, opening: true };
});
ipcMain.on('viewer-close', () => hide('页面关闭'));
ipcMain.handle('viewer-state', () => ({ exists: !!(win && !win.isDestroyed()), visible: !!(win && !win.isDestroyed() && win.isVisible()) }));
