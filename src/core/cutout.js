




'use strict';
const { ipcMain, app, BrowserWindow, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ctx = require('./ctx');
const cutpct = require('./cutpct');
const modelstore = require('./modelstore');

const { makeWorker } = require('./cutout-worker');
const log = (m) => { try { ctx.dlog('[cutout] ' + m); } catch (e) {} };
const NAMES = { subject: '抠主体', background: '抠背景', objects: '物品' };


let worker = null;
function getWorker() {
  return worker || (worker = makeWorker(w => { if (worker?.w === w) worker = null; }));
}
function killWorker() { if (worker) { try { worker.w.kill(); } catch (e) {} worker = null; } }


function needBridge() {
  if (!ctx.psConnected || !ctx.psConnected()) throw new Error('PS 没连上（先打开 PS）');
  if (ctx.bridgeVer() < 73) throw new Error('桥接件需要更新，重启一次 PS');
}
const tmpFile = (tag, ext) => path.join(ctx.genDir(), 'gen_cut_' + tag + ext);
const rm = (...fs2) => { for (const f of fs2) { try { if (f) fs.rmSync(f, { force: true }); } catch (e) {} } };


async function grabLayer(tag, previewPath) {
  needBridge();
  if (ctx.popupCancel) ctx.popupCancel('cut');
  const rawPath = tmpFile(tag, '.raw');
  const r = await ctx.sendToPSAwait({ action: 'layerPixels', params: { outPath: rawPath, maxEdge: 2048 } }, 60000);
  const cap = r && r.result;
  if (!r || !r.ok || !cap || !cap.ok) throw new Error('读不到 PS 选中的图层：' + ((r && r.error) || (cap && cap.error) || '未知原因'));
  const W = getWorker();
  await W.inited;
  const got = cap.path || rawPath;
  if (cap.note) log('读图层 note: ' + cap.note);
  try { await W.call('loadLayer', { rawPath: got, w: cap.width, h: cap.height, comp: cap.comp, previewPath }); }
  finally { rm(rawPath, got); }
  return { cap, W };
}


async function toSelection(cap, W, mode, tag) {
  const b = cap.bounds, fullW = b.right - b.left, fullH = b.bottom - b.top;
  const maskPath = tmpFile(tag, '_mask.raw'), pngPath = tmpFile(tag, '_mask.png');
  try {
    const fin = await W.call('finalize', { mode, outPath: maskPath, fullW, fullH });
    if (fin.cover < 0.0005) throw new Error('没抠出东西（这一层里找不到' + (mode === 'background' ? '背景' : '主体') + '）');
    const params = { docId: cap.docId, path: maskPath, left: b.left, top: b.top, w: fullW, h: fullH };
    let r = await ctx.sendToPSAwait({ action: 'selectionFromMask', params }, 60000);
    if (r && !r.ok && /NO_PUTSELECTION/.test(String(r.error))) {
      log('这台 PS 不认 putSelection，改走透明度退路');
      await W.call('finalize', { mode, outPath: maskPath, fullW, fullH, pngPath });
      r = await ctx.sendToPSAwait({ action: 'selectionFromMask', params: Object.assign({ pngPath, forceFallback: true }, params) }, 60000);
    }
    const res = r && r.result;
    if (!r || !r.ok || !res || !res.ok) throw new Error('做选区失败：' + ((r && r.error) || (res && res.error) || '未知原因'));


    if (!res.refreshed) await refreshAnts(cap.docId);
    return { cover: fin.cover, px: fin.px, hair: !!fin.hair, how: res.how, note: res.note };
  } finally { rm(maskPath, pngPath); }
}
async function refreshAnts(docId) {
  const N = '来福临时选区' + Date.now();
  const r = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：抠图选区', descriptors: [
    { _obj: 'select', _target: [{ _ref: 'document', _id: docId }] },
    { _obj: 'duplicate', _target: [{ _ref: 'channel', _property: 'selection' }], name: N },
    { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _name: N } },
    { _obj: 'delete', _target: [{ _ref: 'channel', _name: N }] },
  ] } }, 30000);
  const list = (r && r.result && r.result.result) || [];
  const bad = list.filter((x) => x && x._obj === 'error');
  if (!r || !r.ok || bad.length) {
    log('补画蚂蚁线出错：' + ((r && r.error) || bad.map((x) => x.message || x.result).join('/')));
    await ctx.sendToPSAwait({ action: 'batchPlay', params: { descriptors: [{ _obj: 'delete', _target: [{ _ref: 'channel', _name: N }] }] } }, 15000);
  }
}


let busy = null;
ctx.cutoutBusy = () => !!busy;
const state = (s) => ctx.broadcast('cutout-state', s);

const hairFor = (mode) => modelstore.current('matte') === 'hair' && (mode === 'subject' || mode === 'background');
async function runOne(mode, hair) {
  const tag = Date.now().toString(36);
  const t0 = Date.now();
  const { cap, W } = await grabLayer(tag);
  await W.call('subject', { hair });
  const r = await toSelection(cap, W, mode, tag);
  ctx.olog('✂ ' + NAMES[mode] + '：「' + cap.layerName + '」已做成选区（占这层 ' + Math.round(r.cover * 100) + '%，' + (r.hair ? '发丝精修：未收缩羽化' : '收缩羽化 ' + r.px + 'px') + '，' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒）', 'ok');
  log(mode + ' ' + cap.width + 'x' + cap.height + ' how=' + r.how + ' matte=' + modelstore.current('matte') + (r.note ? ' note=' + r.note : ''));
}
ipcMain.handle('cutout-status', () => ({ busy }));
ipcMain.handle('cutout-run', (_e, mode) => {
  if (!NAMES[mode] || mode === 'objects') return { ok: false, error: '不认识的抠图方式' };
  if (busy) return { ok: false, error: '上一次抠图还没完' };
  const nd = modelstore.need(['matte'], NAMES[mode]);
  if (nd) return nd;
  const hair = hairFor(mode);
  if (pick) closePick('改做' + NAMES[mode]);

  if (ctx.popupCancel) ctx.popupCancel('cut');
  const mt = modelstore.current('matte');
  const run = cutpct.begin(mode, 'run', hair ? 'hair' : mt !== 'lite' ? mt : '');
  busy = mode; state({ mode, state: 'running', phase: 'run', est: run.est, t0: run.t0 });
  setImmediate(() => {
    let ok = false, error = '';
    runOne(mode, hair).then(() => { ok = true; cutpct.end(run); }, (e) => { error = (e && e.message) || String(e); ctx.olog('✂ ' + NAMES[mode] + '失败：' + error, 'err'); })
      .finally(() => { busy = null; state({ mode, state: 'idle', ok, error }); if (!pick) killWorker(); });
  });
  return { ok: true };
});


let pick = null;
let win = null, topTimer = null, clickTimer = null, lastDown = true;
const PAD = 12;
function raise() {
  try { if (win && !win.isDestroyed() && win.isVisible()) { if (!(ctx.win32RaiseTop && ctx.win32RaiseTop(win))) win.moveTop(); } } catch (e) {}
}
const prevOnTop = ctx.viewerOnTop;
ctx.viewerOnTop = () => { if (prevOnTop) prevOnTop(); raise(); };

function boundsFor(ar) {
  const pw = ctx.cardWins && ctx.cardWins.progress;
  const ref = (pw && !pw.isDestroyed() && pw.isVisible()) ? pw.getBounds() : null;
  const pt = ref ? { x: Math.round(ref.x + ref.width / 2), y: Math.round(ref.y + ref.height / 2) } : screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const gap = 8;
  const right = ref ? (wa.x + wa.width) - (ref.x + ref.width) - gap : wa.width;
  const left = ref ? ref.x - wa.x - gap : 0;
  const side = right >= left ? 'right' : 'left';
  const availW = Math.max(right, left) - PAD * 2;
  let ih = Math.min(wa.height - 24 - PAD * 2, 860), iw = ih * ar;
  if (iw > availW && availW >= 300) { iw = availW; ih = iw / ar; }
  if (iw > wa.width * 0.8 - PAD * 2) { iw = wa.width * 0.8 - PAD * 2; ih = iw / ar; }
  const W = Math.round(Math.max(iw, 280) + PAD * 2), H = Math.round(ih + PAD * 2);
  let x;
  if (!ref || availW < 300) x = wa.x + Math.round((wa.width - W) / 2);
  else x = side === 'right' ? ref.x + ref.width + gap : ref.x - gap - W;
  const cy = ref ? ref.y + ref.height / 2 : wa.y + wa.height / 2;
  const y = Math.max(wa.y, Math.min(Math.round(cy - H / 2), wa.y + wa.height - H));
  return { x: Math.max(wa.x, Math.min(x, wa.x + wa.width - W)), y, width: W, height: H };
}
function send(ch, p) {
  if (!win || win.isDestroyed()) return;
  if (!win._ready) { win._queue.push([ch, p]); return; }
  try { win.webContents.send(ch, p); } catch (e) {}
}
function openWin(b) {
  if (win && !win.isDestroyed()) { try { win.destroy(); } catch (e) {} }

  const w = win = new BrowserWindow(ctx.glassWinOpts(ctx.popupOpts('cut', b)));
  ctx.popupWatch('cut', win);
  ctx.popupCancel('cut');
  win.setAlwaysOnTop(true, 'screen-saver');
  win._queue = [];
  win.on('closed', () => { if (win === w) win = null; });
  win.webContents.on('did-finish-load', () => {
    win._ready = true;
    const q = win._queue; win._queue = [];
    for (const [ch, p] of q) { try { win.webContents.send(ch, p); } catch (e) {} }
  });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'cutout.html'));
}

function pollClick() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const nat = ctx.win32 && ctx.win32();
  if (!nat || !nat.GetAsyncKeyState) return;
  const down = ((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2)) & 0x8000) !== 0;
  if (down && !lastDown) {
    const p = screen.getCursorScreenPoint();
    const inside = (bb) => bb && p.x >= bb.x && p.x < bb.x + bb.width && p.y >= bb.y && p.y < bb.y + bb.height;
    const pw = ctx.cardWins && ctx.cardWins.progress;
    if (!inside(win.getBounds()) && !(pw && !pw.isDestroyed() && pw.isVisible() && inside(pw.getBounds()))) closePick('点了弹窗外面');
  }
  lastDown = down;
}
function closePick(why) {
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;
  if (pick && pick.preview) rm(pick.preview);
  pick = null;
  if (win && !win.isDestroyed()) { try { win.setOpacity(0); } catch (e) {} try { win.destroy(); } catch (e) {} }
  win = null;

  if (!busy) { if (ctx.popupHold) ctx.popupHold('cut', killWorker); else killWorker(); }
  try { if (ctx.assertTopmost) ctx.assertTopmost('点选弹窗关闭'); } catch (e) {}
  log('点选关闭 · ' + (why || ''));
}
async function openPick() {
  const tag = Date.now().toString(36);
  const preview = tmpFile(tag, '_pv.jpg');
  const { cap, W } = await grabLayer(tag, preview);
  pick = { cap, W, tag, preview };
  pick.ready = W.call('samPrep');
  pick.ready.catch(() => {});
  const ui = (ctx.config && ctx.config.ui) || {};
  openWin(boundsFor(cap.width / cap.height));
  send('cut-data', { preview: pathToFileURL(preview).href + '?t=' + tag, w: cap.width, h: cap.height, layer: cap.layerName, accent: ui.accent || null, blind: ui.featureNotes === false });
  try { win.showInactive(); } catch (e) {}
  raise();
  clearInterval(topTimer); topTimer = setInterval(raise, 350);
  lastDown = true;
  clearInterval(clickTimer); clickTimer = setInterval(pollClick, 60);
  pick.ready.then(() => send('cut-state', { state: 'ready' }), (e) => send('cut-state', { state: 'error', msg: (e && e.message) || '准备失败' }));
  log('点选打开「' + cap.layerName + '」' + cap.width + 'x' + cap.height);
}
ipcMain.handle('cutout-pick-open', () => {
  if (busy) return { ok: false, error: '上一次抠图还没完' };
  const nd = modelstore.need(['point'], '抠物品');
  if (nd) return nd;
  if (pick) closePick('重新打开');
  const run = cutpct.begin('objects', 'open');
  busy = 'objects'; state({ mode: 'objects', state: 'running', phase: 'open', est: run.est, t0: run.t0 });
  setImmediate(() => {
    let error = '';
    openPick().catch((e) => { error = (e && e.message) || String(e); ctx.olog('✂ 物品点选打不开：' + error, 'err'); })
      .finally(() => {
        if (!error) cutpct.end(run);



        busy = null;
        if (error) closePick('打开失败');
        state({ mode: 'objects', state: 'idle', ok: error ? false : null, error });
      });
  });
  return { ok: true };
});
ipcMain.handle('cutout-pick-click', async (_e, p) => {
  if (!pick) return { ok: false, error: '弹窗已关闭' };
  try {
    await pick.ready;
    const r = await pick.W.call('samClick', { x: Number(p && p.x), y: Number(p && p.y), add: !!(p && p.add) });
    return Object.assign({ ok: true }, r);
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});
ipcMain.handle('cutout-pick-box', async (_e, p) => {
  if (!pick) return { ok: false, error: '弹窗已关闭' };
  try {
    await pick.ready;
    const b = p || {};
    const r = await pick.W.call('samBox', { x0: Number(b.x0), y0: Number(b.y0), x1: Number(b.x1), y1: Number(b.y1), add: !!b.add });
    log('框选 试' + r.tried + '点 收' + r.added.length + '件 ' + r.ms + 'ms');
    return Object.assign({ ok: true }, r);
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});
ipcMain.handle('cutout-pick-apply', async () => {
  if (!pick) return { ok: false, error: '弹窗已关闭' };
  if (pick.applying) return { ok: false, error: '正在做选区' };
  pick.applying = true;
  const { cap, W, tag } = pick;
  try {
    const t0 = Date.now();
    const r = await toSelection(cap, W, 'objects', tag);
    ctx.olog('✂ 物品：「' + cap.layerName + '」点选的物件已做成选区（占这层 ' + Math.round(r.cover * 100) + '%，收缩羽化 ' + r.px + 'px，' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒）', 'ok');
    closePick('确定');
    state({ mode: 'objects', state: 'idle', ok: true, error: '' });
    return { ok: true };
  } catch (e) {
    if (pick) pick.applying = false;
    ctx.olog('✂ 物品做选区失败：' + ((e && e.message) || e), 'err');
    return { ok: false, error: (e && e.message) || String(e) };
  }
});
ipcMain.on('cutout-pick-close', () => closePick('页面关闭'));

module.exports = { _test: { boundsFor } };
