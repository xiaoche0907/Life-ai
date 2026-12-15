'use strict';
const { ipcMain, BrowserWindow, screen, desktopCapturer, clipboard, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');













let job = null;
const log = (s) => { try { ctx.dlog('[shot] ' + s); } catch (e) {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function grab(display) {
  const sz = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) };
  const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: sz });
  const s = list.find((x) => String(x.display_id) === String(display.id)) || (list.length === 1 ? list[0] : null);
  return s && s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail : null;
}

async function canvasSize() {
  const get = (prop) => ({ _obj: 'get', _target: [{ _property: prop }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }] });
  const r = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：读画布尺寸', descriptors: [get('width'), get('height'), get('resolution')] } }, 8000);
  const res = (r && r.ok && r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || [];
  const val = (o, k) => { const v = o && o[k]; return v && typeof v === 'object' ? { n: Number(v._value), u: v._unit || '' } : { n: Number(v), u: '' }; };
  const ppi = val(res[2], 'resolution').n;
  const px = (v) => (v.u === 'distanceUnit' ? (ppi > 0 ? v.n * ppi / 72 : NaN) : v.n);
  const w = Math.round(px(val(res[0], 'width'))), h = Math.round(px(val(res[1], 'height')));
  return w > 0 && h > 0 ? { w, h } : null;
}



function nativeRect(cw, ch, iw, ih) {
  const left = Math.round((cw - iw) / 2), top = Math.round((ch - ih) / 2);
  return { left, top, right: left + iw, bottom: top + ih };
}


function cropRect(picked, disp, imgW, imgH) {
  const bw = disp.width, bh = disp.height;
  const lx = Math.max(0, picked.x), ly = Math.max(0, picked.y);
  const hx = Math.min(bw, picked.x + picked.w), hy = Math.min(bh, picked.y + picked.h);
  if (!(hx > lx && hy > ly)) return null;
  const x = Math.max(0, Math.min(imgW - 1, Math.round(lx * imgW / bw)));
  const y = Math.max(0, Math.min(imgH - 1, Math.round(ly * imgH / bh)));
  const w = Math.max(1, Math.min(imgW - x, Math.round((hx - lx) * imgW / bw)));
  const h = Math.max(1, Math.min(imgH - y, Math.round((hy - ly) * imgH / bh)));
  return { x, y, width: w, height: h };
}


function placeOn(win, d) {
  const b = d.bounds;
  for (let i = 0; i < 4; i++) {

    try { win.setResizable(true); win.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height }); win.setResizable(false); } catch (e) {}
    let g = null;
    try { g = win.getBounds(); } catch (e) { g = null; }
    if (g && Math.abs(g.x - b.x) <= 1 && Math.abs(g.y - b.y) <= 1 && Math.abs(g.width - b.width) <= 1 && Math.abs(g.height - b.height) <= 1) return true;
  }
  return false;
}

function closeJob(result) {
  const j = job; job = null;
  if (!j) return;
  clearTimeout(j.t1);
  clearInterval(j.follow);
  for (const k of j.keys || []) { try { globalShortcut.unregister(k); } catch (e) {} }

  try { if (j.win && !j.win.isDestroyed()) { j.win.setOpacity(0); j.win.hide(); j.win.destroy(); } } catch (e) {}
  if (ctx.assertTopmost) { try { ctx.assertTopmost('截屏框选收场'); } catch (e) {} }
  j.resolve(result ? Object.assign({ display: j.display }, result) : null);
}

function pick() {
  return new Promise((resolve) => {
    let d = null;
    try { d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); } catch (e) { d = null; }
    if (!d) { try { d = screen.getPrimaryDisplay(); } catch (e) { d = null; } }
    if (!d) { resolve(null); return; }
    const b = d.bounds;
    const win = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false, transparent: true, backgroundColor: '#00000000', show: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, hasShadow: false, enableLargerThanScreen: true,
      webPreferences: { preload: path.join(ctx.SRC, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    job = { win, resolve, t1: null, follow: null, display: d, locked: false, keys: [] };
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMenuBarVisibility(false);


    let shown = false;
    const reveal = () => {
      if (shown || !(job && job.win === win) || win.isDestroyed()) return;
      shown = true;
      try { win.webContents.setZoomFactor(1); } catch (e) {}
      placeOn(win, job.display);
      win.show(); win.focus();
      placeOn(win, job.display);

      const reg = (key, fn) => { try { if (globalShortcut.register(key, fn)) job.keys.push(key); } catch (e) {} };
      reg('Escape', () => { if (job && job.win === win) closeJob(null); });
      reg('Return', () => { if (job && job.win === win && !win.isDestroyed()) win.webContents.executeJavaScript('window.__shot && window.__shot.ok()').catch(() => {}); });
    };
    win.webContents.on('did-finish-load', reveal);
    win.once('ready-to-show', reveal);
    win.on('closed', () => { if (job && job.win === win) closeJob(null); });
    win.loadFile(path.join(ctx.SRC, 'renderer', 'shot-multi.html')).catch(() => { if (job && job.win === win) closeJob(null); });

    job.follow = setInterval(() => {
      if (!(job && job.win === win) || win.isDestroyed()) return;
      if (job.locked) return;
      let nd = null;
      try { nd = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); } catch (e) { nd = null; }
      if (!nd || nd.id === job.display.id) return;
      job.display = nd;
      placeOn(win, nd);
      log('层跟到另一块屏 ' + nd.id + ' ' + JSON.stringify(nd.bounds));
    }, 120);
    job.t1 = setTimeout(() => { if (job && job.win === win) closeJob(null); }, 180000);
  });
}


async function deliver(file, img, w, h) {
  const toClip = () => { try { clipboard.writeImage(img); return true; } catch (e) { log('写剪贴板出错 ' + ((e && e.message) || e)); return false; } };
  const cb = ctx.comBridge;
  const connected = !!(ctx.psConnected && ctx.psConnected());
  let alive = connected;
  if (!alive && cb && cb.psProcessAlive) { try { alive = !!(await cb.psProcessAlive()); } catch (e) { alive = false; } }
  if (!alive) {
    if (!toClip()) return { ok: false, error: '截图没能放进剪贴板' };
    try { ctx.olog('📸 截屏 ' + w + '×' + h + '：PS 没开，已放进剪贴板（Ctrl+V 粘贴）', 'ok'); } catch (e) {}
    return { ok: true, where: 'clipboard', note: 'PS 没开：截图已放进剪贴板，Ctrl+V 粘贴' };
  }

  let docs = null, listErr = '';
  try {
    const ld = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 10000);
    if (ld && ld.ok) docs = (ld.result && (ld.result.docs || ld.result.documents)) || [];
    else listErr = (ld && ld.error) || '';
  } catch (e) { listErr = (e && e.message) || String(e); }

  if (connected && docs && docs.length) {
    let cv = null;
    try { cv = await canvasSize(); } catch (e) { cv = null; }
    if (cv) {
      const sel = nativeRect(cv.w, cv.h, w, h);
      let r = null;
      try { r = await ctx.sendToPSAwait({ action: 'placeImage', params: { path: file, docId: null, selection: sel, antiMode: 0 } }, 0); }
      catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
      if (r && r.ok) {
        const over = w > cv.w || h > cv.h;
        try { ctx.olog('📸 截屏 ' + w + '×' + h + ' 已按原尺寸贴进 PS 画布正中' + (over ? '（比画布大，超出的部分在画布外面，要的话自己拉一下）' : ''), 'ok'); } catch (e) {}
        return { ok: true, where: 'ps' };
      }
      const err = (r && r.error) || '没贴进 PS';
      const clip = toClip();
      try { ctx.olog('✗ 截屏没贴进 PS：' + err + (clip ? '（截图已放进剪贴板）' : ''), 'err'); } catch (e) {}
      return { ok: false, error: err + (clip ? '；截图已放进剪贴板' : '') };
    }
    const clip = toClip();
    return { ok: false, error: '读不到 PS 当前文档的尺寸（PS 可能正开着对话框）' + (clip ? '；截图已放进剪贴板' : '') };
  }

  let op = null;
  try { op = await require('./agent-ps').openFile({ path: file }); } catch (e) { op = { ok: false, error: (e && e.message) || String(e) }; }
  if (op && op.ok) {
    const why = connected ? 'PS 里没有打开的图' : 'PS 桥接没连上';
    try { ctx.olog('📸 截屏 ' + w + '×' + h + '：' + why + '，已在 PS 里打开这张截图', 'ok'); } catch (e) {}
    return { ok: true, where: 'psnew', note: why + '：已在 PS 里打开这张截图' };
  }
  const err = (op && op.error) || listErr || 'PS 没能打开这张截图';
  const clip = toClip();
  try { ctx.olog('✗ 截屏没能在 PS 里打开：' + err + (clip ? '（截图已放进剪贴板）' : ''), 'err'); } catch (e) {}
  return { ok: false, error: err + (clip ? '；截图已放进剪贴板' : '') };
}

async function run(opts) {
  if (job) return { ok: false, error: '正在截屏' };
  const picked = await pick();
  if (!picked) return { ok: false, canceled: true };
  const d = picked.display;
  await sleep(140);
  let img = null;
  try { img = await grab(d); } catch (e) { log('拍屏幕出错 ' + ((e && e.message) || e)); }
  if (!img) return { ok: false, error: '这块屏幕没拍下来' };
  const S = img.getSize();
  const cr = cropRect(picked, d.bounds, S.width, S.height);
  if (!cr || cr.width < 8 || cr.height < 8) return { ok: false, canceled: true };
  const dir = ctx.genDir(), stamp = Date.now();
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  const dt = new Date(stamp), p2 = (n) => String(n).padStart(2, '0');
  const file = path.join(dir, 'gen_shot_' + p2(dt.getHours()) + p2(dt.getMinutes()) + p2(dt.getSeconds()) + '_' + String(stamp).slice(-4) + '.png');
  const cut = img.crop(cr);
  fs.writeFileSync(file, cut.toPNG());

  if (opts && opts.addOnly) return { ok: true, w: cr.width, h: cr.height, file, addOnly: true };
  const r = await deliver(file, cut, cr.width, cr.height);
  return Object.assign({ w: cr.width, h: cr.height, file }, r);
}

ipcMain.handle('shot-run', (_e, opts) => run(opts).catch((e) => { closeJob(null); return { ok: false, error: (e && e.message) || String(e) }; }));
ipcMain.on('shot-state', (e, s) => {
  if (!job || !job.win || job.win.isDestroyed() || job.win.webContents !== e.sender) return;
  job.locked = !!(s && s.locked);
});
ipcMain.on('shot-done', (e, r) => {
  if (!job || !job.win || job.win.isDestroyed() || job.win.webContents !== e.sender) return;
  const ok = r && [r.x, r.y, r.w, r.h].every((n) => Number.isFinite(n)) && r.w > 0 && r.h > 0;
  closeJob(ok ? { x: r.x, y: r.y, w: r.w, h: r.h } : null);
});

ctx.shot = { _test: { cropRect, nativeRect, deliver, placeOn }, busy: () => !!job, cancel: () => closeJob(null) };
