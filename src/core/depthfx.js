




'use strict';
const { ipcMain, utilityProcess, app, BrowserWindow, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ctx = require('./ctx');
const cutpct = require('./cutpct');
const modelstore = require('./modelstore');

const MODEL_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));
const log = (m) => { try { ctx.dlog('[depthfx] ' + m); } catch (e) {} };
const NAMES = { blur: '虚化', haze: '空气透视' };

const last = { blur: { strength: 40, range: 20, feather: 0, edge: 50 }, haze: { strength: 50, start: 0, feather: 0, edge: 50 } };
const pct01 = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d; };


const QUAL = { fast: { maxEdge: 2048, name: '快' }, std: { maxEdge: 4096, name: '标准' }, fine: { maxEdge: 4096, name: '精细' } };
const dcfg = () => { const c = ctx.config; if (!c.depthfx || typeof c.depthfx !== 'object') c.depthfx = { quality: 'std', hazeColor: null }; return c.depthfx; };
const qualityNow = () => (QUAL[dcfg().quality] ? dcfg().quality : 'std');


let worker = null;
function getWorker() {
  if (worker) return worker;
  const w = utilityProcess.fork(path.join(__dirname, 'split-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 虚化' });
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  w.on('message', (m) => {
    const p = pend.get(m.id); if (!p) return;
    if (m.progress || m.note) return;
    pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
  });
  w.on('exit', (code) => {
    for (const p of pend.values()) p.reject(new Error('虚化工作进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : '')));
    pend.clear();
    if (worker && worker.w === w) worker = null;
  });
  const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  worker = { w, call, inited: call('init', modelstore.initArgs(MODEL_DIR())) };
  return worker;
}
function killWorker() { if (worker) { try { worker.w.kill(); } catch (e) {} worker = null; } }

const tmpFile = (tag, ext) => path.join(ctx.genDir(), 'gen_fx_' + tag + ext);
const rm = (...fl) => { for (const f of fl) { try { if (f) fs.rmSync(f, { force: true }); } catch (e) {} } };
const state = (s) => ctx.broadcast('cutout-state', s);


let cur = null;
let win = null, topTimer = null, clickTimer = null, lastDown = true, busy = null, applying = false;
let busyTok = null;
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


  const w = win = new BrowserWindow(ctx.glassWinOpts(ctx.popupOpts('fx', b)));
  ctx.popupWatch('fx', win);
  ctx.popupCancel('fx');
  win.setAlwaysOnTop(true, 'screen-saver');
  win._queue = [];
  win.on('closed', () => { if (win === w) win = null; });
  win.webContents.on('did-finish-load', () => {
    w._ready = true;
    const q = w._queue; w._queue = [];
    for (const [ch, p] of q) { try { w.webContents.send(ch, p); } catch (e) {} }
  });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'depthfx.html'));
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
    if (!inside(win.getBounds()) && !(pw && !pw.isDestroyed() && pw.isVisible() && inside(pw.getBounds()))) closeFx('点了弹窗外面');
  }
  lastDown = down;
}


let keepCur = null;
function dropKeep() {
  if (!keepCur) return;
  try { rm(...keepCur.files); } catch (e) {}
  keepCur = null;
}
function closeFx(why) {
  const hadPopup = !!cur;
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;




  let cancelled = null;
  if (busy && hadPopup && busyTok) { cancelled = busy; busyTok.cancelled = true; busyTok = null; busy = null; killWorker(); }
  dropKeep();

  if (cur && !busy) keepCur = cur;
  else if (cur) rm(...cur.files);
  cur = null;
  if (win && !win.isDestroyed()) { try { win.setOpacity(0); } catch (e) {} try { win.destroy(); } catch (e) {} }
  win = null;

  if (!busy) {


    const rel = () => { if (applying) { const t = setTimeout(rel, 2000); try { t.unref && t.unref(); } catch (e) {} return; } dropKeep(); killWorker(); };
    if (ctx.popupHold) ctx.popupHold('fx', rel); else rel();
  }
  if (cancelled) state({ mode: cancelled, state: 'idle', ok: null, error: '', cancelled: true });
  try { if (ctx.assertTopmost) ctx.assertTopmost('虚化弹窗关闭'); } catch (e) {}
  log('关闭 · ' + (why || '') + (cancelled ? '（准备途中，已取消）' : ''));
}



async function readLayer(tag, files, maxEdge, expect) {
  const f = (ext) => { const p = tmpFile(tag, ext); files.push(p); return p; };
  const rawPath = f('.raw'), pv0 = f('_pv0.jpg');

  const r = await ctx.sendToPSAwait({ action: 'layerPixels', params: { outPath: rawPath, maxEdge } }, 90000);
  const cap = r && r.result;
  if (!r || !r.ok || !cap || !cap.ok) throw new Error('读不到 PS 选中的图层：' + ((r && r.error) || (cap && cap.error) || '未知原因'));
  if (cap.path && cap.path !== rawPath) files.push(cap.path);
  if (expect && (cap.layerId !== expect.layerId || cap.docId !== expect.docId)) { rm(rawPath, cap.path); throw new Error('PS 里选中的图层换了，关掉弹窗重新打开'); }
  const W = getWorker();


  try {
    await W.inited;
    await W.call('loadLayer', { rawPath: cap.path || rawPath, w: cap.width, h: cap.height, comp: cap.comp, previewPath: pv0 });
  } finally {
    rm(rawPath, cap.path);
    for (const p of [rawPath, cap.path]) { const i = p ? files.indexOf(p) : -1; if (i >= 0) files.splice(i, 1); }
  }
  return { cap, W, pv0 };
}



async function historyId() {
  try {
    const r = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福虚化：读历史状态', descriptors: [{ _obj: 'get', _target: [{ _ref: 'historyState', _enum: 'ordinal', _value: 'targetEnum' }] }] } }, 8000);
    const res = r && r.ok && r.result && (Array.isArray(r.result) ? r.result : r.result.result);
    const id = Array.isArray(res) && res[0] && res[0].ID;
    return id != null ? id : null;
  } catch (e) { return null; }
}


async function prepFx() {
  const my = cur, { mode, tag, W, files } = cur;
  const f = (ext) => { const p = tmpFile(tag, ext); if (!files.includes(p)) files.push(p); return p; };
  const t0 = Date.now();
  const res = await W.call('fxPrep', { mode, quality: cur.quality, previewPath: f('_pv.jpg'), depthPath: f('_dep.png'), dbgPath: f('_dbg.png'), bhatPath: f('_bhat.png'), subjPath: f('_subj.png'), levelPrefix: path.join(ctx.genDir(), 'gen_fx_' + tag + '_lv'), previewMax: 1024 });
  if (cur !== my) return;
  cur.haze = res.haze || null;
  if (res.levels) for (const L of res.levels) if (!files.includes(L.file)) files.push(L.file);
  const v = cur.ver = (cur.ver || 0) + 1;
  const at = (re) => urlOf(files.find((x) => re.test(x)), v);
  const ready = Object.assign({}, res, {
    preview: at(/_pv\.jpg$/), depth: at(/_dep\.png$/), dbg: at(/_dbg\.png$/), bhat: at(/_bhat\.png$/), subj: at(/_subj\.png$/),
    levels: (res.levels || []).map((L) => ({ r: L.r, url: urlOf(L.file, v) })),
  });
  cur.readySig = ready;
  send('fx-ready', ready);
  log(NAMES[mode] + ' 准备好「' + cur.cap.layerName + '」' + cur.cap.width + 'x' + cur.cap.height + ' 精度 ' + QUAL[cur.quality].name
    + (res.hairFound ? ' 找回发丝 ' + res.hairFound + 'px' : '') + (res.headGain ? ' 上半身再抠×' + res.headGain : '') + ' ' + (Date.now() - t0) + 'ms');
}


async function currentLayerIds() {
  const r = await ctx.sendToPSAwait({ action: 'docState', params: {} }, 8000);
  const s = r && r.ok && r.result;
  if (!s || !s.ok || !s.activeLayers || !s.activeLayers.length) return null;
  return { docId: s.docId, layerId: s.activeLayers[0].id };
}

async function openFx(mode, pct) {
  if (!ctx.psConnected || !ctx.psConnected()) throw new Error('PS 没连上（先打开 PS）');
  if (ctx.bridgeVer() < 74) throw new Error('桥接件需要更新，重启一次 PS');
  const quality = qualityNow();
  const ui = (ctx.config && ctx.config.ui) || {};


  const lm = keepCur && keepCur.cap ? await currentLayerIds().catch(() => null) : null;


  const wAlive = !!(keepCur && keepCur.W && worker && keepCur.W === worker);
  const filesOk = !!(keepCur && Array.isArray(keepCur.files) && keepCur.files.every((f) => { try { return fs.existsSync(f); } catch (e) { return false; } }));
  const sameLayer = !!(lm && keepCur && lm.layerId === keepCur.cap.layerId && lm.docId === keepCur.cap.docId);
  const sameHist = !!(sameLayer && keepCur.histId != null && (await historyId()) === keepCur.histId);
  if (keepCur && wAlive && filesOk && sameLayer && sameHist && keepCur.mode === mode && keepCur.quality === quality && keepCur.readySig && keepCur.W) {
    const k = keepCur;
    keepCur = null;
    if (ctx.popupCancel) ctx.popupCancel('fx');
    cur = k; cur.files = k.files || [];
    openWin(boundsFor(cur.cap.width / cur.cap.height));
    send('fx-data', { mode, quality, hazeColor: dcfg().hazeColor || null, preview: pathToFileURL(cur.pv0).href, layer: cur.cap.layerName, last: last[mode], accent: ui.accent || null, blind: ui.featureNotes === false, pct });
    try { win.showInactive(); } catch (e) {}
    raise();
    clearInterval(topTimer); topTimer = setInterval(raise, 350);
    lastDown = true;
    clearInterval(clickTimer); clickTimer = setInterval(pollClick, 60);
    send('fx-ready', cur.readySig);
    log(NAMES[mode] + ' 接着上次那份「' + cur.cap.layerName + '」（没有重读、没有重算）');
    return;
  }
  dropKeep();
  if (ctx.popupCancel) ctx.popupCancel('fx');
  const tag = Date.now().toString(36), files = [];
  const { cap, W, pv0 } = await readLayer(tag, files, QUAL[quality].maxEdge);
  cur = { mode, tag, cap, W, files, quality, pv0, histId: await historyId() };
  openWin(boundsFor(cap.width / cap.height));
  send('fx-data', { mode, quality, hazeColor: dcfg().hazeColor || null, preview: pathToFileURL(pv0).href, layer: cap.layerName, last: last[mode], accent: ui.accent || null, blind: ui.featureNotes === false, pct });
  try { win.showInactive(); } catch (e) {}
  raise();
  clearInterval(topTimer); topTimer = setInterval(raise, 350);
  lastDown = true;
  clearInterval(clickTimer); clickTimer = setInterval(pollClick, 60);

  await prepFx();
}

const urlOf = (p, v) => pathToFileURL(p).href + (v ? '?v=' + v : '');



async function anchorFor(cap, mode) {
  try {
    let r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: {} }, 20000);

    if (r && r.ok && r.result && cap.docId != null && r.result.docId !== cap.docId) {
      await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福虚化：切回原文档', descriptors: [{ _obj: 'select', _target: [{ _ref: 'document', _id: cap.docId }] }] } }, 15000);
      r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: {} }, 20000);
      if (!(r && r.ok && r.result && r.result.docId === cap.docId)) return cap.layerId;
    }
    const L = (r && r.ok && r.result && r.result.layers) || [];
    const i = L.findIndex((x) => x.id === cap.layerId);
    if (i < 0) return cap.layerId;
    let anchor = cap.layerId;
    for (let j = i - 1; j >= 0; j--) {
      const x = L[j];
      if (x.depth !== L[i].depth || x.parent !== L[i].parent) break;
      if (/^来福 景深虚化/.test(x.name)) { anchor = x.id; continue; }
      if (/^来福 空气透视/.test(x.name) && mode === 'haze') { anchor = x.id; continue; }
      break;
    }
    return anchor;
  } catch (e) { return cap.layerId; }
}

async function applyFx(p) {
  const { mode, tag, cap, W } = cur;
  const s = pct01(p && p.strength, 0), feather = pct01(p && p.feather, 0), edge = pct01(p && p.edge, 50);
  const b = cap.bounds, fullW = b.right - b.left, fullH = b.bottom - b.top;
  const t0 = Date.now();

  const strokes = (Array.isArray(p && p.strokes) ? p.strokes : []).slice(0, 400).map((st) => ({
    add: !!(st && st.add), r: Math.max(0.001, Math.min(0.2, Number(st && st.r) || 0.02)),
    pts: (Array.isArray(st && st.pts) ? st.pts : []).slice(0, 4000).filter((q) => Array.isArray(q) && Number.isFinite(Number(q[0])) && Number.isFinite(Number(q[1]))).map((q) => [Number(q[0]), Number(q[1])]),
  })).filter((st) => st.pts.length);
  const edgeTxt = (feather ? '、羽化 ' + feather + '%' : '') + (edge !== 50 ? '、边缘 ' + (edge > 50 ? '扩大' : '收缩') + ' ' + Math.abs(edge - 50) * 2 + '%' : '') + (strokes.length ? '、涂抹 ' + strokes.length + ' 笔' : '');
  let detail = '';
  if (mode === 'blur') {
    const range = pct01(p && p.range, 20);
    last.blur = { strength: s, range, feather, edge };
    const out = tmpFile(tag, '_blur.png');
    cur.files.push(out);
    await W.call('fxApplyBlur', { strength: s / 100, focus: p && p.focus, range, feather, edge, strokes, outPath: out });

    if (cap.srgb) { try { await require('./srgb-tag').tagSrgbFile(out); } catch (e) {} }
    const r = await ctx.sendToPSAwait({ action: 'placeFxLayer', params: { docId: cap.docId, sourceLayerId: await anchorFor(cap, 'blur'), path: out, left: b.left, top: b.top, w: fullW, h: fullH, name: '来福 景深虚化' } }, 180000);
    const res = r && r.result;
    if (!r || !r.ok || !res || !res.ok) throw new Error((r && r.error) || (res && res.error) || '贴回失败');
    if (res.note) log('虚化 note: ' + res.note);
    detail = '强度 ' + s + '%、景深范围 ' + range + '%' + edgeTxt;
  } else {

    if (!(s > 0)) { ctx.olog('🌫 空气透视：浓度 0 = 不起雾，没有新建图层', 'info'); return; }
    const start = pct01(p && p.start, 0);
    last.haze = { strength: s, start, feather, edge };
    const out = tmpFile(tag, '_haze.raw');
    cur.files.push(out);
    const c = (p && Array.isArray(p.color) && p.color.length === 3) ? p.color.map((x) => Math.max(0, Math.min(255, Math.round(Number(x) || 0)))) : (cur.haze || [200, 205, 210]);

    if (p && p.colorPicked) { dcfg().hazeColor = c.slice(); try { ctx.saveConfig(); } catch (e) {} }
    await W.call('fxApplyHaze', { outPath: out, fullW, fullH, start, feather, edge, color: c, strokes });

    const anchor = await anchorFor(cap, 'haze');
    const bpq = async (descriptors, commandName) => {
      const q = await ctx.sendToPSAwait({ action: 'batchPlay', params: { descriptors, commandName } }, 30000);
      const res = q && q.ok && q.result && (Array.isArray(q.result) ? q.result : q.result.result);
      return !!(q && q.ok && !(Array.isArray(res) && res.some((x) => x && x._obj === 'error')));
    };
    const TMP = '来福空透临时选区' + Date.now();
    const selSaved = await bpq([{ _obj: 'duplicate', _target: [{ _ref: 'channel', _property: 'selection' }], name: TMP }], '来福空气透视：暂存选区').catch(() => false);
    let r;
    try {
      r = await ctx.sendToPSAwait({ action: 'hazeLayer', params: { docId: cap.docId, sourceLayerId: anchor, maskPath: out, left: b.left, top: b.top, w: fullW, h: fullH, color: { r: c[0], g: c[1], b: c[2] }, opacity: s, name: '来福 空气透视' } }, 180000);
    } finally {
      if (selSaved) await bpq([
        { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _name: TMP } },
        { _obj: 'delete', _target: [{ _ref: 'channel', _name: TMP }] },
      ], '来福空气透视：放回选区').catch(() => false);
    }
    const res = r && r.result;
    if (!r || !r.ok || !res || !res.ok) throw new Error((r && r.error) || (res && res.error) || '建雾层失败');
    if (res.note) log('空气透视 note: ' + res.note);
    detail = '浓度 ' + s + '%、起雾远近 ' + start + '%' + edgeTxt;
  }


  try { await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福虚化：选回原图层', descriptors: [{ _obj: 'select', _target: [{ _ref: 'layer', _id: cap.layerId }, { _ref: 'document', _id: cap.docId }], makeVisible: false }] } }, 15000); } catch (e) {}
  if (cur && cur.cap === cap) cur.histId = await historyId();
  ctx.olog('🌫 ' + NAMES[mode] + '：「' + cap.layerName + '」上方已新建「来福 ' + (mode === 'blur' ? '景深虚化' : '空气透视') + '」（' + detail + '，' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒）', 'ok');
}


ipcMain.handle('depthfx-edit', async (_e, p) => {
  if (!cur || cur.mode !== 'blur') return { ok: false, error: '弹窗已关闭' };
  try {
    const r = await cur.W.call('fxEdit', { x: Number(p && p.x), y: Number(p && p.y), add: !!(p && p.add) });
    const v = ++cur.ver, at = (re) => urlOf(cur.files.find((x) => re.test(x)), v);
    return { ok: true, subj: at(/_subj\.png$/), dbg: at(/_dbg\.png$/), bhat: at(/_bhat\.png$/), levels: (r.levels || []).map((L) => ({ r: L.r, url: urlOf(L.file, v) })) };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});


ipcMain.handle('depthfx-quality', (_e, q) => {
  if (!QUAL[q]) return { ok: false, error: '不认识的精度' };
  dcfg().quality = q;
  try { ctx.saveConfig(); } catch (e) {}
  if (!cur) return { ok: true, rerun: false };
  if (busy || applying) return { ok: false, error: '正在算，稍等' };
  if (cur.quality === q) return { ok: true, rerun: false };
  const mode = cur.mode, prevQ = cur.quality, prevMax = QUAL[prevQ].maxEdge, my = cur;
  cur.quality = q;
  const tok = busyTok = {};
  const run = cutpct.begin(mode, 'quality', q);
  busy = mode; state({ mode, state: 'running', phase: 'quality', est: run.est, t0: run.t0 });
  setImmediate(async () => {
    let error = '';
    try {
      if (QUAL[q].maxEdge !== prevMax) {
        const { cap } = await readLayer(my.tag, my.files, QUAL[q].maxEdge, my.cap);
        if (cur !== my) return;
        my.cap = cap;
        my.histId = await historyId();
      }
      await prepFx();
      log('换精度 → ' + QUAL[q].name);
    } catch (e) {
      error = (e && e.message) || String(e);


      if (cur === my) { my.quality = prevQ; dcfg().quality = prevQ; try { ctx.saveConfig(); } catch (e2) {} send('fx-state', { state: 'error', msg: error, quality: prevQ }); }
    } finally { if (tok.cancelled) return; if (!error) cutpct.end(run); busy = null; busyTok = null; state({ mode, state: 'idle', ok: error ? false : null, error }); }
  });
  return { ok: true, rerun: true };
});

ipcMain.handle('depthfx-open', (_e, mode) => {
  if (!NAMES[mode]) return { ok: false, error: '不认识的效果' };
  if (busy || applying) return { ok: false, error: '上一次还没完' };
  const nd = modelstore.need(['depth', 'matte'], NAMES[mode]);
  if (nd) return nd;
  if (cur) closeFx('重新打开');
  const tok = busyTok = {};
  const run = cutpct.begin(mode, 'open', qualityNow());
  busy = mode; state({ mode, state: 'running', phase: 'open', est: run.est, t0: run.t0 });
  setImmediate(() => {
    let error = '';
    openFx(mode, { est: run.est, t0: run.t0 }).catch((e) => {
      if (tok.cancelled) return;
      error = (e && e.message) || String(e);
      ctx.olog('🌫 ' + NAMES[mode] + '打不开：' + error, 'err');

      if (cur) send('fx-state', { state: 'error', msg: error }); else { busy = null; closeFx('打开失败'); }
    }).finally(() => { if (tok.cancelled) return; if (!error) cutpct.end(run); busy = null; busyTok = null; state({ mode, state: 'idle', ok: error ? false : null, error }); });
  });
  return { ok: true };
});
ipcMain.handle('depthfx-apply', async (_e, p) => {
  if (!cur) return { ok: false, error: '弹窗已关闭' };
  if (applying) return { ok: false, error: '正在贴回' };
  applying = true;
  const mode = cur.mode;
  const run = cutpct.begin(mode, 'apply', cur.quality);
  state({ mode, state: 'running', phase: 'apply', est: run.est, t0: run.t0 });
  try {
    await applyFx(p || {});
    cutpct.end(run);
    closeFx('贴回');
    state({ mode, state: 'idle', ok: true, error: '' });
    return { ok: true };
  } catch (e) {
    const error = (e && e.message) || String(e);
    ctx.olog('🌫 ' + NAMES[mode] + '贴回失败：' + error, 'err');
    state({ mode, state: 'idle', ok: false, error });
    return { ok: false, error };
  } finally { applying = false; }
});
ipcMain.handle('depthfx-status', () => ({ busy: busy || (applying && cur && cur.mode) || null }));
ipcMain.on('depthfx-close', () => closeFx('页面关闭'));

module.exports = { _test: { boundsFor, QUAL } };
