










'use strict';
const { ipcMain, utilityProcess, app, shell, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ctx = require('./ctx');
const modelstore = require('./modelstore');
const PE = require('../renderer/portrait-engine.js');
const RD = require('../renderer/raw-develop.js');
const c1Profile = require('./portrait/c1-profile');
const outSpace = require('./portrait/out-space');
const hist = require('./portrait/hist');

const MODEL_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));

const RAW_RE = /\.(arw|cr2|cr3|nef|nrw|raf|orf|rw2|dng|pef|srw|iiq|3fr|fff|erf|kdc|dcr|mos|mef|mrw|rwl|srf|sr2)$/i;
const LIBRAW_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'libraw') : path.join(ctx.SRC, '..', 'vendor', 'libraw'));
const log = (m) => { try { ctx.dlog('[portrait] ' + m); } catch (e) {} };
const presetDir = () => path.join(app.getPath('documents'), '橙子', '人像预设');
const setFile = () => path.join(app.getPath('userData'), 'portrait.json');
const IDLE_MS = 10 * 60 * 1000;

const LIQ_NAME = '来福 液化', RT_NAME = '来福 祛瑕疵', GRAY_NAME = '来福 中性灰', DEV_NAME = '来福 调色', FLAT_NAME = '来福 人像精修', OWN = [FLAT_NAME, DEV_NAME, LIQ_NAME, RT_NAME, GRAY_NAME];




const PREVIEW_OPTS = [1200, 1600, 2000, 2560], WORK_OPTS = [2048, 3072, 4096], SEC_MAX = 99 * 3600 + 59 * 60 + 59;

const LOW_MEM = require('os').totalmem() < 15.5 * 1024 ** 3;
const SET_DEFAULTS = { fmt: 'jpg', quality: 95, dir: '', preview: LOW_MEM ? 1200 : 1600, work: LOW_MEM ? 2048 : 3072, clearSec: 60, miniSec: 600 };
const lite = () => !!ctx.config?.perf?.lite || require('./studio-load').current().compact;


let worker = null, idleTimer = null;
function getWorker() {
  if (worker) return worker;
  const w = utilityProcess.fork(path.join(__dirname, 'portrait-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 人像精修' });
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  w.on('message', (m) => { const p = pend.get(m.id); if (!p) return; pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); });
  w.on('exit', (code) => {
    for (const p of pend.values()) p.reject(new Error('人像精修工作进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : '')));
    pend.clear();
    if (worker && worker.w === w) { worker = null; dropCur(); }
  });
  const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  worker = { w, call, inited: call('init', modelstore.initArgs(MODEL_DIR())) };
  return worker;
}
function killWorker(why) {
  clearTimeout(idleTimer); idleTimer = null;
  if (worker) { try { worker.w.kill(); } catch (e) {} worker = null; log('工作进程关闭：' + (why || '')); }
  dropCur();
}


function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (busy || preBusy || flatBusy || preTimer || flatTimer) { touch(); return; }

    if (ptWin && !ptWin.isDestroyed() && ptWin.isVisible()) return;
    if (readSet().clearSec < 0) return;
    killWorker('闲置 10 分钟');
  }, IDLE_MS);
}

const tmpFile = (tag, ext) => path.join(ctx.genDir(), 'gen_pt_' + tag + ext);
const rm = (...fl) => { for (const f of fl) { try { if (f) fs.rmSync(f, { force: true }); } catch (e) {} } };
const urlOf = (p) => pathToFileURL(p).href + '?v=' + Date.now().toString(36);





let decChain = Promise.resolve(), bgChain = Promise.resolve();
const decJobs = new Set();
function rawDecode(file, mode, out, opt) {
  const job = { mode, bg: !!(opt && opt.bg), cancelled: false, fin: null };
  const jobFile = out + '_job.json';
  const run = () => new Promise((resolve, reject) => {
    if (job.cancelled) { reject(new Error('换图了，停掉')); return; }
    fs.writeFileSync(jobFile, JSON.stringify({ lib: LIBRAW_DIR(), file, mode, out }));
    const c = utilityProcess.fork(path.join(__dirname, 'portrait', 'raw-decode.js'), [jobFile], { stdio: 'pipe', serviceName: 'Life-ai 解RAW' });
    let err = '', done = false;
    const fin = (e, r) => { if (done) return; done = true; clearTimeout(t); decJobs.delete(job); try { c.kill(); } catch (x) {} rm(jobFile); if (e) reject(e); else resolve(r); };
    job.fin = fin; decJobs.add(job);
    if (job.bg) { try { require('os').setPriority(c.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {} }
    const t = setTimeout(() => fin(new Error('解码超时')), mode === 'full' ? 240000 : 90000);
    c.stderr && c.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    c.on('message', (m) => {
      if (m && m.ok) {

        if (m.meta) { try { m.meta.icc = c1Profile.profileFor(m.meta); } catch (e) { m.meta.icc = ''; } }
        fin(null, Object.assign(m, { bin: out + '.bin', json: out + '.json', jpg: out + '.jpg' }));
      } else fin(new Error('解不开这个相机原始文件：' + ((m && m.error) || '未知原因')));
    });
    c.on('exit', (code) => fin(new Error(job.cancelled ? '换图了，停掉' : '解码进程退出（' + code + '）' + (err ? '：' + err.split('\n').filter(Boolean).slice(-1)[0] : ''))));
  });
  if (mode === 'thumb') return run();
  decJobs.add(job);
  const chain = job.bg ? bgChain : decChain;
  const p = chain.then(run, run).finally(() => decJobs.delete(job));
  if (job.bg) bgChain = p.catch(() => {}); else decChain = p.catch(() => {});
  return p;
}

function abortFull() {
  for (const j of [...decJobs]) if (j.mode === 'full' && !j.bg) { j.cancelled = true; if (j.fin) j.fin(new Error('换图了，停掉')); }
}

const rawThumbs = new Map();
async function rawThumb(p) {
  let mt = 0; try { mt = Math.round(fs.statSync(p).mtimeMs); } catch (e) { return { ok: false, error: '文件不在了' }; }
  const k = p + '|' + mt;
  if (rawThumbs.has(k)) return rawThumbs.get(k);
  const out = tmpFile('rth' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), '');
  const r = await rawDecode(p, 'thumb', out);
  rm(out + '.json');
  const m = r.meta || {};
  const res = { ok: true, url: r.thumb ? urlOf(out + '.jpg') : '', flip: m.flip || 0, w: m.width, h: m.height, cam: [m.make, m.model].filter(Boolean).join(' ') };
  if (r.thumb) thumbFiles.add(out + '.jpg');
  rawThumbs.set(k, res);
  return res;
}

let cur = null;
let closed = false;
let busy = null;
let applyAbort = false;
const setBusy = (op, msg) => { busy = op ? { op, msg: msg || '' } : null; };
function dropCur() { if (cur) { rm(...cur.files); cur = null; } }

const bpErr = (r) => {
  const res = (r && r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || [];
  const bad = Array.isArray(res) ? res.find((x) => x && x._obj === 'error') : null;
  return (!r || !r.ok) ? ((r && r.error) || 'PS 没回应') : bad ? (bad.message || bad.result || 'PS 拒绝了') : '';
};
const batchPlay = (name, descriptors, ms) => ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: name, descriptors } }, ms || 30000);


async function docColor(docId) {
  if (psReady() || !docId) return { ok: false };
  const one = async (prop) => { try { const r = await batchPlay('来福：读文档色彩', [{ _obj: 'get', _target: [{ _property: prop }, { _ref: 'document', _id: docId }] }], 8000); const res = (r && r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || []; return res[0] && res[0]._obj !== 'error' ? res[0][prop] : null; } catch (e) { return null; } };
  const profile = await one('profile'), depth = await one('depth');
  return { ok: true, profile: typeof profile === 'string' ? profile : '', depth: Number(depth) || 0 };
}
const psReady = () => {
  if (!ctx.psConnected || !ctx.psConnected()) return 'PS 没连上（先打开 PS）';
  if (ctx.bridgeVer() < 74) return '桥接件需要更新，重启一次 PS';
  return '';
};


async function selectDocLayer(docId, layerId) {
  const d = [{ _obj: 'select', _target: [{ _ref: 'document', _id: docId }] }];
  if (layerId != null) d.push({ _obj: 'select', _target: [{ _ref: 'layer', _id: layerId }], makeVisible: false });
  const e = bpErr(await batchPlay('来福：选中要修的图层', d, 20000));
  if (e) throw new Error('那张图（或那一层）在 PS 里找不到了：' + e);
}


async function psHeavy(why, fn) {
  try { if (ctx.ownHold) ctx.ownHold(true, why); } catch (e) {}
  try { return await fn(); } finally { try { if (ctx.ownHold) ctx.ownHold(false, why); } catch (e) {} }
}

async function readActive(tag, files, maxEdge) {
  const rawPath = tmpFile(tag, '.raw');
  files.push(rawPath);
  const send = () => ctx.sendToPSAwait({ action: 'layerPixels', params: { outPath: rawPath, maxEdge } }, 120000);
  const r = maxEdge >= 1000 ? await psHeavy('人像精修读图层', send) : await send();
  const cap = r && r.result;
  if (!r || !r.ok || !cap || !cap.ok) throw new Error('读不到 PS 选中的图层：' + ((r && r.error) || (cap && cap.error) || '未知原因'));
  if (cap.path && cap.path !== rawPath) files.push(cap.path);
  return { cap, raw: cap.path || rawPath };
}
const psItem = (cap, docName) => {
  const b = cap.bounds;
  return { src: 'ps', docId: cap.docId, layerId: cap.layerId, name: (docName || '') + (docName ? ' · ' : '') + (cap.layerName || ''), layerName: cap.layerName || '', bounds: b, fullW: b.right - b.left, fullH: b.bottom - b.top };
};


async function readSource(tag, files, maxEdge) {
  const r = await readActive(tag, files, maxEdge);
  if (!OWN.includes(r.cap.layerName)) return r;
  const ls = await ctx.sendToPSAwait({ action: 'listLayerStack', params: {} }, 20000).catch(() => null);
  const L = (ls && ls.ok && ls.result && ls.result.layers) || [];
  const i = L.findIndex((x) => x.id === r.cap.layerId);
  if (i < 0) return r;
  for (let j = i + 1; j < L.length; j++) {
    const x = L[j];
    if (x.depth !== L[i].depth || x.parent !== L[i].parent) break;
    if (OWN.includes(x.name)) continue;
    await selectDocLayer(r.cap.docId, x.id);
    rm(r.raw);
    const r2 = await readActive(tag + 'b', files, maxEdge);
    log('选中的是「' + r.cap.layerName + '」，改读它底下的原图层「' + r2.cap.layerName + '」');
    return r2;
  }
  return r;
}
async function thumbOf(cap, raw, tag) {
  const out = tmpFile(tag, '_th.png');
  const W = getWorker(); await W.inited;
  await W.call('thumb', { rawPath: raw, w: cap.width, h: cap.height, comp: cap.comp, out, max: 160 });
  return out;
}
const thumbFiles = new Set();


async function psCurrent() {
  const e = psReady(); if (e) return { ok: false, error: e };
  const tag = Date.now().toString(36), files = [];
  try {
    const docs = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
    const { cap, raw } = await readSource(tag, files, 160);
    const dn = ((docs && docs.result && docs.result.docs) || []).find((d) => d.id === cap.docId);
    const th = await thumbOf(cap, raw, tag); thumbFiles.add(th);
    return { ok: true, item: Object.assign(psItem(cap, dn && dn.name), { thumb: urlOf(th) }) };
  } catch (err) { return { ok: false, error: (err && err.message) || String(err) }; }
  finally { rm(...files); }
}

async function psDocs() {
  const e = psReady(); if (e) return { ok: false, error: e };
  const r = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
  const docs = (r && r.ok && r.result && r.result.docs) || [];
  if (!docs.length) return { ok: false, error: 'PS 里没有打开的图' };
  const tag0 = Date.now().toString(36), items = [], skipped = [];
  let orig = null;
  try {
    const first = await readActive(tag0 + '_a', [], 16).catch(() => null);
    if (first) { orig = first.cap.docId; rm(first.raw); }
    for (let i = 0; i < docs.length; i++) {
      const files = [], tag = tag0 + '_' + i;
      setBusy('ps-docs', '读取 PS 里的图 ' + (i + 1) + '/' + docs.length + '…');
      try {
        await selectDocLayer(docs[i].id, null);
        const { cap, raw } = await readSource(tag, files, 160);
        const th = await thumbOf(cap, raw, tag); thumbFiles.add(th);
        items.push(Object.assign(psItem(cap, docs[i].name), { thumb: urlOf(th) }));
      } catch (err) { skipped.push(docs[i].name + '：' + ((err && err.message) || err)); }
      finally { rm(...files); }
    }
  } finally {
    if (orig != null) { try { await selectDocLayer(orig, null); } catch (e2) {} }
    setBusy(null);
  }
  return { ok: true, items, skipped };
}


const uploads = new Map();
function uploadBegin(p) {
  const w = p.w | 0, h = p.h | 0;
  if (!(w > 0 && h > 0) || w * h > 400e6) return { ok: false, error: '图片尺寸不对' };
  const uid = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), f = tmpFile(uid, '_up.raw');
  fs.writeFileSync(f, Buffer.alloc(0));
  uploads.set(uid, { path: f, w, h, got: 0 });
  return { ok: true, uid };
}
async function uploadChunk(p) {
  const u = uploads.get(p && p.uid); if (!u) return { ok: false, error: '上传已失效' };
  const b = Buffer.from(p.bytes.buffer ? new Uint8Array(p.bytes.buffer, p.bytes.byteOffset, p.bytes.byteLength) : p.bytes);
  await fs.promises.appendFile(u.path, b);
  u.got += b.length;
  return { ok: true, got: u.got };
}
function uploadEnd(p) {
  const u = uploads.get(p && p.uid); if (!u) return { ok: false, error: '上传已失效' };
  if (u.got !== u.w * u.h * 4) { rm(u.path); uploads.delete(p.uid); return { ok: false, error: '图片数据不完整' }; }
  return { ok: true };
}





let clearTimer = null, miniTimer = null, ptWin = null;
function clearNow(win, why) {
  if (busy) return false;
  killWorker(why);
  killBg(why); pfList = [];
  try { if (win && !win.isDestroyed()) win.webContents.executeJavaScript('window.__portraitCleared && window.__portraitCleared()').catch(() => {}); } catch (e) {}
  try { if (ctx.rearmReaps) ctx.rearmReaps(); } catch (e) {}
  return true;
}
function hookWin(sender) {
  const win = sender && BrowserWindow.fromWebContents(sender);
  if (!win || win._ptHooked) return;
  win._ptHooked = true;
  ptWin = win;
  win.on('hide', () => {
    clearTimeout(clearTimer); clearTimer = null;
    const sec = readSet().clearSec;
    if (sec < 0) return;
    const tryClear = () => {
      clearTimer = null;
      try {
        if (win.isDestroyed() || win.isVisible()) return;
        const cc = ctx.config && ctx.config.cards && ctx.config.cards.portrait;
        if (cc && cc.open !== false) return;

        if (!clearNow(win, '卡片收起 ' + fmtDur(sec))) clearTimer = setTimeout(tryClear, 5000);
      } catch (e) {}
    };
    clearTimer = setTimeout(tryClear, sec * 1000);
  });
  win.on('show', () => { clearTimeout(clearTimer); clearTimer = null; });
}

(ctx.miniHooks = ctx.miniHooks || []).push((id, on) => {
  if (id !== 'portrait') return;
  clearTimeout(miniTimer); miniTimer = null;
  if (!on) return;
  const sec = readSet().miniSec;
  if (sec < 0) return;
  const tryClear = () => {
    miniTimer = null;
    const w = ptWin;
    if (!w || w.isDestroyed() || !worker) return;
    if (!clearNow(w, '缩成小方块 ' + fmtDur(sec))) miniTimer = setTimeout(tryClear, 5000);
  };
  miniTimer = setTimeout(tryClear, sec * 1000);
});

ctx.reapVeto = ((prev) => (id) => {
  if (id === 'portrait' && worker && (readSet().clearSec < 0 || clearTimer)) return true;
  return prev ? prev(id) : false;
})(ctx.reapVeto);

ctx.keepOnClose = ((prev) => (id) => {
  if (id === 'portrait') return !!worker && readSet().clearSec !== 0;
  return prev ? prev(id) : false;
})(ctx.keepOnClose);
const fmtDur = (s) => (s >= 3600 ? Math.floor(s / 3600) + ' 小时' : '') + (s % 3600 >= 60 ? Math.floor((s % 3600) / 60) + ' 分' : '') + (s % 60 || s === 0 ? (s % 60) + ' 秒' : '');





const CACHE_MAX = 6;
const pcache = new Map();
function cacheBase(it) {
  if (it.src === 'ps') return it.docId != null && it.layerId != null ? 'ps:' + it.docId + ':' + it.layerId : '';
  if (!it.path) return '';
  let mt = 0; try { mt = Math.round(fs.statSync(it.path).mtimeMs); } catch (e) { return ''; }
  return (it.src === 'raw' ? 'raw:' : 'file:') + it.path + ':' + mt;
}


async function psHistId(docId) {
  try {
    if (docId != null) await batchPlay('来福：切到要读的文档', [{ _obj: 'select', _target: [{ _ref: 'document', _id: docId }] }], 15000);
    const r = await batchPlay('来福：读历史状态', [{ _obj: 'get', _target: [{ _ref: 'historyState', _enum: 'ordinal', _value: 'targetEnum' }] }], 8000);
    const res = (r && r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || [];
    return res[0] && res[0].ID != null ? res[0].ID : null;
  } catch (e) { return null; }
}
function cacheDrop(e) { if (!e) return; rm(e.preview, e.maps, e.raw, e.raw && e.raw + '.field', e.ana, e.pvLin, ...e.views.flatMap((v) => [v.preview, v.maps, v.lin])); pcache.delete(e.key); }
function cacheDropBase(base) { if (base) for (const e of [...pcache.values()]) if (e.base === base) cacheDrop(e); }
function cacheClear() { for (const e of [...pcache.values()]) cacheDrop(e); }
function cachePut(e) {
  cacheDrop(pcache.get(e.key));
  pcache.set(e.key, e);


  const curBase = cur && cur.item ? cacheBase(cur.item) : '';
  while (pcache.size > CACHE_MAX) {
    let old = null;
    for (const x of pcache.values()) {
      if (x === e) continue;
      if (curBase && x.base === curBase) continue;
      if (!old || x.t < old.t) old = x;
    }
    if (!old) break;
    cacheDrop(old);
  }
}


function respOf(e) {
  return Object.assign({}, e.res, {
    preview: urlOf(e.preview), maps: urlOf(e.maps), pvLin: e.pvLin ? urlOf(e.pvLin) : null,
    views: e.views.map((v) => ({ rect: v.rect, pw: v.pw, ph: v.ph, scale: v.scale, preview: urlOf(v.preview), maps: urlOf(v.maps), lin: v.lin ? urlOf(v.lin) : null })),
  });
}
function afterLoad(sender) {
  touch();
  closed = false;
  hookWin(sender);
  if (sender && !sender._portraitHooked) { sender._portraitHooked = true; sender.once('destroyed', () => { closed = true; killWorker('卡片关闭'); killBg('卡片关闭'); pfList = []; pfRun = null; cacheClear(); for (const u of uploads.values()) rm(u.path); uploads.clear(); }); }
}

function waitFullUpload(c) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { if (c.fullResolve) { c.fullResolve = null; log('等页面重传原图超时（按工作分辨率贴回）'); resolve(false); } }, 90000);
    c.fullResolve = (ok) => { clearTimeout(t); c.fullResolve = null; resolve(ok); };
  });
}
async function fullUpload(p) {
  const u = uploads.get(p && p.uid);
  if (!u) return { ok: false, error: '上传已失效' };
  uploads.delete(p.uid);
  try {
    if (!cur || !worker || cur.tag !== p.tag) return { ok: false, stale: true };
    const r = await worker.call('loadFull', { rawPath: u.path, w: u.w, h: u.h, comp: 4, token: cur.tag });
    if (r && r.ok) { cur.full = { w: u.w, h: u.h }; cur.fullOk = true; schedulePre(); }
    if (cur.fullResolve) cur.fullResolve(!!(r && r.ok));
    return { ok: !!(r && r.ok) };
  } finally { rm(u.path); }
}
async function loadCached(e, sender, t0, opt) {
  setBusy('load', '读取…');
  try {

    if (e.item && e.item.src === 'ps' && e.histId != null) {
      const h = await psHistId(e.item.docId).catch(() => null);
      if (h != null && h !== e.histId) throw new Error('这一层在 PS 里改过了，重新读');
    }
    dropCur();
    preParams = null;
    const W = getWorker(); await W.inited;
    const tag = Date.now().toString(36), isRaw = e.item.src === 'raw', hasDev = !!e.res.raw;
    const rr = await W.call('restore', { rawPath: e.raw, anaPath: e.ana, W: e.W, H: e.H, faces: e.res.faces, pose: e.res.pose, person: e.res.person, skinSeg: e.res.skinSeg, hasP: e.res.hasP, name: e.item.name, token: tag,
      raw: hasDev ? { meta: e.res.raw.meta, fullW: e.item.fullW, fullH: e.item.fullH } : null, dev: (opt && opt.dev) || null });
    e.t = Date.now();
    const item = Object.assign({}, e.item, opt && opt.item && opt.item.ps ? { ps: opt.item.ps } : {}), needFull = isRaw || e.W !== item.fullW || e.H !== item.fullH;

    cur = { item, tag, files: [], work: { W: e.W, H: e.H }, full: { w: item.fullW, h: item.fullH }, faces: e.res.faces, fullTask: null, fullOk: !needFull };
    if (needFull && item.src === 'ps') { const c = cur; cur.fullTask = readFull(c).catch((err) => { log('补读原尺寸失败（按工作分辨率贴回）：' + ((err && err.message) || err)); return false; }); }
    if (needFull && item.src === 'file') cur.fullTask = waitFullUpload(cur);
    if (isRaw) { const c = cur; cur.fullTask = readFullRaw(c).catch((err) => { log('解原尺寸失败：' + ((err && err.message) || err)); return false; }); }
    afterLoad(sender);
    log('打开「' + item.name + '」（缓存）' + (Date.now() - t0) + 'ms');

    return Object.assign(respOf(e), { ok: true, item, cached: true, tag, needFull: needFull && item.src === 'file', ms: Date.now() - t0 }, hasDev ? { raw: Object.assign({}, rr.raw, { devKey: e.res.raw.devKey }) } : {});
  } finally { setBusy(null); }
}
const dropUpload = (uid) => { const u = uid && uploads.get(uid); if (u) { rm(u.path); uploads.delete(uid); } };
async function load(it, sender, opt) {
  if (busy) { dropUpload(it && it.uid); return { ok: false, error: '上一步还没做完' }; }
  if (warmP) { setBusy('load', '等后台读完手上这一张…'); try { await warmP; } finally { setBusy(null); } }


  const prevLoad = cur, prevBase = cur && cur.item ? cacheBase(cur.item) : '';
  const switching = !prevLoad || cacheBase(it) !== prevBase;
  if (switching) abortFull();
  const tag = Date.now().toString(36), files = [], t0 = Date.now(), set = readSet();
  const base = cacheBase(it), key = base && base + '|' + set.work + '|' + set.preview;

  if (key && pfRun && pfRun.base === base && !(opt && opt.fresh)) { setBusy('load', '读取…'); try { await pfRun.promise; } catch (e) {} finally { setBusy(null); } }
  if (key && !(opt && opt.fresh) && pcache.has(key)) {
    try { return await loadCached(pcache.get(key), sender, t0, opt); }
    catch (err) { log('缓存读不回来，重新读：' + ((err && err.message) || err)); cacheDrop(pcache.get(key)); }
  }
  if (opt && opt.cacheOnly) return { ok: false, miss: true };
  if (opt && opt.fresh) cacheDropBase(base);
  try {
    let raw, w, h, comp, isFull = false, item = Object.assign({}, it), rawArg = null;
    if (it.src === 'ps') {
      const e = psReady(); if (e) return { ok: false, error: e };
      setBusy('load', '读取图层…');
      if (it.checkLayer) {
        const list = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
        const doc = list?.result?.docs?.find(d => d.id === it.docId);
        if (!doc || (doc.name && !it.name.startsWith(doc.name + ' · '))) throw Error('原 PS 文档未连接');
      }
      await selectDocLayer(it.docId, it.layerId);
      const r = await readActive(tag, files, set.work);
      if (it.checkLayer && it.layerName && it.layerName !== r.cap.layerName) throw Error('原 PS 图层未连接');
      if (r.cap.layerId !== it.layerId || r.cap.docId !== it.docId) throw new Error('PS 里那一层选不中（可能是图层组），在 PS 里点一下要修的那层再读');
      raw = r.raw; w = r.cap.width; h = r.cap.height; comp = r.cap.comp;
      item = Object.assign(item, psItem(r.cap, (it.name || '').split(' · ')[0]), { srgb: !!r.cap.srgb });
    } else if (it.src === 'raw') {
      if (!it.path || !fs.existsSync(it.path)) return { ok: false, error: '相机原始文件不在了：' + (it.path || '') };
      setBusy('load', '解相机原始文件…');
      const d = await rawDecode(it.path, 'half', tmpFile(tag, '_half'));
      files.push(d.bin); rm(d.json);
      raw = d.bin; w = d.w; h = d.h; comp = 3;
      item.fullW = d.meta.width || d.w * 2; item.fullH = d.meta.height || d.h * 2;
      rawArg = { linPath: d.bin, w: d.w, h: d.h, meta: d.meta, fullW: item.fullW, fullH: item.fullH };
    } else {
      const u = uploads.get(it.uid);
      if (!u) return { ok: false, error: '图片数据没传过来（重新加一次）' };
      raw = u.path; files.push(u.path); uploads.delete(it.uid);
      w = u.w; h = u.h; comp = 4; isFull = true;
      item.fullW = w; item.fullH = h;
    }
    delete item.uid;
    setBusy('load', '找脸、认皮肤…');
    dropCur();
    preParams = null;
    const W = getWorker(); await W.inited;
    const previewPath = tmpFile(tag, '_pv.png'), mapsPath = tmpFile(tag, '_maps.png'), viewPrefix = tmpFile(tag, '_v');
    const previewLin = tmpFile(tag, '_pvlin.bin');
    const cacheRaw = key ? tmpFile(tag, '_wk.raw') : null, cacheAna = key ? tmpFile(tag, '_ana.bin') : null;
    files.push(previewPath, mapsPath, previewLin);
    if (key) files.push(cacheRaw, cacheAna, cacheRaw + '.field');
    const res = await W.call('prep', { rawPath: raw, w, h, comp, isFull, previewPath, mapsPath, viewPrefix, previewMax: set.preview, workEdge: set.work, name: item.name, token: tag, cacheRaw, cacheAna,
      raw: rawArg, display: !rawArg, dev: (opt && opt.dev) || null, previewLin });
    for (const v of res.views || []) files.push(v.preview, v.maps, v.lin);
    rm(raw);
    const e = entryOf(key, base, item, res, { preview: previewPath, maps: mapsPath, pvLin: previewLin, raw: cacheRaw, ana: cacheAna });
    if (key && item.src === 'ps') e.histId = await psHistId(item.docId);

    if (key) cachePut(e);
    cur = { item, tag, files: key ? [] : files.filter((f) => f && f !== raw), work: { W: res.W, H: res.H }, full: { w: item.fullW, h: item.fullH }, faces: res.faces, fullTask: null,
      fullOk: item.src !== 'raw' && !(item.src === 'ps' && (res.W !== item.fullW || res.H !== item.fullH)) };


    if (item.src === 'ps' && (res.W !== item.fullW || res.H !== item.fullH)) {
      const c = cur;
      cur.fullTask = readFull(c).catch((err) => { log('补读原尺寸失败（按工作分辨率贴回）：' + ((err && err.message) || err)); return false; });
    }

    if (item.src === 'raw') { const c = cur; cur.fullTask = readFullRaw(c).catch((err) => { log('解原尺寸失败：' + ((err && err.message) || err)); return false; }); }
    afterLoad(sender);
    log('打开「' + item.name + '」' + item.fullW + 'x' + item.fullH + ' 工作 ' + res.W + 'x' + res.H + ' · ' + res.faces.length + ' 张脸' + (res.pose ? ' · 认出人体' : '')
      + (res.skinSeg ? '' : ' · 无分割（' + (res.personErr || '') + '）') + (res.faceErr ? ' · ' + res.faceErr : '') + ' · 找脸 ' + res.tFace + 'ms 分割 ' + res.tPerson + 'ms 共 ' + (Date.now() - t0) + 'ms');
    return Object.assign(respOf(e), { ok: true, item, tag, ms: Date.now() - t0 });
  } catch (e) {
    rm(...files);
    log('打开失败：' + ((e && e.stack) || e));

    if (switching && cur && cur === prevLoad && !cur.fullOk && worker && cur.item && cur.item.path && cur.item.src === 'raw') {
      const c = cur;
      cur.fullTask = readFullRaw(c).catch((err) => { log('补解原尺寸失败：' + ((err && err.message) || err)); return false; });
      log('新图没读成，接着解当前这张的原尺寸');
    }
    return { ok: false, error: (e && e.message) || String(e) };
  } finally { setBusy(null); }
}

function entryOf(key, base, item, res, f) {
  return {
    key, base, item, t: Date.now(), W: res.W, H: res.H, raw: f.raw, ana: f.ana, preview: f.preview, maps: f.maps, pvLin: f.pvLin || null,
    views: (res.views || []).map((v) => ({ rect: [v.x0 / res.W, v.y0 / res.H, v.side / res.W, v.side / res.H], pw: v.pw, ph: v.ph, scale: v.pw / v.side, preview: v.preview, maps: v.maps, lin: v.lin || null })),
    res: { pw: res.pw, ph: res.ph, faces: res.faces, pose: res.pose, person: res.person, hasP: res.hasP, skinSeg: res.skinSeg, faceErr: res.faceErr, work: { W: res.W, H: res.H }, raw: res.raw || null },
  };
}




let bgW = null, bgIdle = null, pfList = [], pfRun = null;
function getBgWorker() {
  if (bgW) return bgW;
  const w = utilityProcess.fork(path.join(__dirname, 'portrait-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 人像精修预读' });
  try { require('os').setPriority(w.pid, require('os').constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) {}
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  w.on('message', (m) => { const p = pend.get(m.id); if (!p) return; pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); });
  w.on('exit', (code) => { for (const p of pend.values()) p.reject(new Error('预读进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : ''))); pend.clear(); if (bgW && bgW.w === w) bgW = null; });
  const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  bgW = { w, call, inited: call('init', modelstore.initArgs(MODEL_DIR())) };
  return bgW;
}
function killBg(why) { clearTimeout(bgIdle); bgIdle = null; if (bgW) { try { bgW.w.kill(); } catch (e) {} bgW = null; log('预读进程关闭：' + (why || '')); } }

function prefetch(items) {
  pfList = (Array.isArray(items) ? items : []).filter((it) => it && it.src === 'raw' && it.path).slice(0, 3);
  pumpPf();
}
async function pumpPf() {
  if (closed || pfRun || LOW_MEM) return;
  if (busy) { setTimeout(pumpPf, 1000); return; }
  const set = readSet(), keyOf = (it) => { const b = cacheBase(it); return b ? b + '|' + set.work + '|' + set.preview : ''; };
  const next = pfList.find((it) => { const k = keyOf(it); return k && !pcache.has(k) && !(cur && cur.item && cur.item.path === it.path); });
  if (!next) { clearTimeout(bgIdle); bgIdle = setTimeout(() => killBg('闲置'), 60000); return; }
  clearTimeout(bgIdle);
  pfList = pfList.filter((x) => x !== next);
  const base = cacheBase(next), key = keyOf(next), tag = 'pf' + Date.now().toString(36), t0 = Date.now();
  const f = { preview: tmpFile(tag, '_pv.png'), maps: tmpFile(tag, '_maps.png'), pvLin: tmpFile(tag, '_pvlin.bin'), raw: tmpFile(tag, '_wk.raw'), ana: tmpFile(tag, '_ana.bin') }, extra = [];
  pfRun = { base, promise: (async () => {
    const d = await rawDecode(next.path, 'half', tmpFile(tag, '_half'), { bg: true });
    rm(d.json); extra.push(d.bin);
    const fullW = d.meta.width || d.w * 2, fullH = d.meta.height || d.h * 2, name = next.name || path.basename(next.path);
    const W = getBgWorker(); await W.inited;
    const res = await W.call('prep', { rawPath: d.bin, w: d.w, h: d.h, comp: 3, isFull: false, previewPath: f.preview, mapsPath: f.maps, viewPrefix: tmpFile(tag, '_v'), previewMax: set.preview, workEdge: set.work, name, token: tag,
      cacheRaw: f.raw, cacheAna: f.ana, raw: { linPath: d.bin, w: d.w, h: d.h, meta: d.meta, fullW, fullH }, dev: next.dev || null, previewLin: f.pvLin, noCur: true });
    rm(d.bin);
    for (const v of res.views || []) extra.push(v.preview, v.maps, v.lin);
    if (pcache.has(key)) throw new Error('用户已经读过了');
    cachePut(entryOf(key, base, { src: 'raw', path: next.path, name, fullW, fullH }, res, f));
    log('预读好「' + name + '」' + (Date.now() - t0) + 'ms（下次切过来走缓存）');
  })() };
  try { await pfRun.promise; } catch (e) { rm(...Object.values(f), f.raw + '.field', ...extra); if (!/用户已经读过/.test(e.message)) log('预读失败 ' + path.basename(next.path) + '：' + ((e && e.message) || e)); }
  pfRun = null;
  pumpPf();
}




let warmP = null, warmStage = null, warmBackDoc = null;
async function warm(it, opt) {
  const set = readSet(), base = cacheBase(it), key = base && base + '|' + set.work + '|' + set.preview;
  if (!key) return { ok: false, error: '这张认不出来（PS 那一层没有身份 / 文件不在了）' };
  if (pcache.has(key)) { dropUpload(it.uid); warmStage = { t: '已读好', p: 100 }; return { ok: true, cached: true }; }
  if (it.src === 'file' && !it.uid) return { ok: false, needUpload: true };

  let warmOpen; warmP = new Promise((r) => { warmOpen = r; });
  try {

  if (!warmBackDoc && it.src === 'ps') {
    try {
      const q = await batchPlay('来福：读当前文档', [{ _obj: 'get', _target: [{ _property: 'documentID' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }] }], 8000);
      const res = (q && q.result && (Array.isArray(q.result) ? q.result : q.result.result)) || [];
      const id = res[0] && res[0].documentID;
      if (id != null) warmBackDoc = { docId: id, layerId: null };
    } catch (e) {}
  }
  for (let i = 0; i < 600 && busy; i++) await new Promise((r) => setTimeout(r, 100));
  if (pfRun && pfRun.base === base) { try { await pfRun.promise; } catch (e) {} if (pcache.has(key)) return { ok: true, cached: true }; }
  if (it.src === 'ps' && cur && cur.fullTask) { try { await cur.fullTask; } catch (e) {} }
  const tag = 'wm' + Date.now().toString(36), files = [], t0 = Date.now();
  const f = { preview: tmpFile(tag, '_pv.png'), maps: tmpFile(tag, '_maps.png'), pvLin: tmpFile(tag, '_pvlin.bin'), raw: tmpFile(tag, '_wk.raw'), ana: tmpFile(tag, '_ana.bin') }, extra = [];
  const run = (async () => {
    let raw, w, h, comp, isFull = false, item = Object.assign({}, it), rawArg = null;
    if (it.src === 'ps') {
      const e = psReady(); if (e) throw new Error(e);
      warmStage = { t: '读取图层…', p: 12 };
      await selectDocLayer(it.docId, it.layerId);
      const r = await readActive(tag, files, set.work);
      if (r.cap.layerId !== it.layerId || r.cap.docId !== it.docId) throw new Error('PS 里那一层选不中');
      raw = r.raw; w = r.cap.width; h = r.cap.height; comp = r.cap.comp;
      item = Object.assign(item, psItem(r.cap, (it.name || '').split(' · ')[0]), { srgb: !!r.cap.srgb });
    } else if (it.src === 'raw') {
      warmStage = { t: '解 RAW…', p: 12 };
      const d = await rawDecode(it.path, 'half', tmpFile(tag, '_half'), { bg: true });
      rm(d.json); files.push(d.bin);
      raw = d.bin; w = d.w; h = d.h; comp = 3;
      item.fullW = d.meta.width || d.w * 2; item.fullH = d.meta.height || d.h * 2;
      rawArg = { linPath: d.bin, w: d.w, h: d.h, meta: d.meta, fullW: item.fullW, fullH: item.fullH };
    } else {
      const u = uploads.get(it.uid);
      if (!u) throw new Error('图片数据没传过来');
      uploads.delete(it.uid); files.push(u.path);
      raw = u.path; w = u.w; h = u.h; comp = 4; isFull = true; item.fullW = w; item.fullH = h;
    }
    delete item.uid;
    warmStage = { t: '找脸、认皮肤…', p: 45 };
    const W = getBgWorker(); await W.inited;
    const res = await W.call('prep', { rawPath: raw, w, h, comp, isFull, previewPath: f.preview, mapsPath: f.maps, viewPrefix: tmpFile(tag, '_v'), previewMax: set.preview, workEdge: set.work, name: item.name, token: tag,
      cacheRaw: f.raw, cacheAna: f.ana, raw: rawArg, display: !rawArg, dev: (opt && opt.dev) || null, previewLin: f.pvLin, noCur: true });
    for (const v of res.views || []) extra.push(v.preview, v.maps, v.lin);
    if (pcache.has(key)) throw new Error('用户已经读过了');
    const we = entryOf(key, base, item, res, f);
    if (item.src === 'ps') we.histId = await psHistId(item.docId).catch(() => null);
    cachePut(we);
    warmStage = { t: '已读好', p: 100 };
    log('应用全部：读好「' + item.name + '」' + (Date.now() - t0) + 'ms（切过来走缓存）');
    return { ok: true, ms: Date.now() - t0, item: { docId: item.docId, layerId: item.layerId, fullW: item.fullW, fullH: item.fullH, name: item.name } };
  })();
  try { return await run; }
  catch (e) {
    rm(...Object.values(f), f.raw + '.field', ...extra);
    if (/用户已经读过/.test(e.message)) return { ok: true, cached: true };
    warmStage = { t: '读失败', p: 0 };
    log('应用全部：读「' + (it.name || '') + '」失败：' + ((e && e.message) || e));
    return { ok: false, error: (e && e.message) || String(e) };
  } finally { rm(...files); }
  } finally { if (warmOpen) warmOpen(); warmP = null; }
}

async function warmDone() {

  const back = (cur && cur.item && cur.item.src === 'ps' && cur.item.docId != null) ? { docId: cur.item.docId, layerId: cur.item.layerId } : warmBackDoc;
  try { if (back && back.docId != null) await selectDocLayer(back.docId, back.layerId); } catch (e) {}
  warmBackDoc = null;
  if (!pfRun) { clearTimeout(bgIdle); bgIdle = setTimeout(() => killBg('闲置'), 60000); }
  return { ok: true };
}

async function readFullRaw(c) {
  const out = tmpFile(c.tag + '_full', ''), t0 = Date.now();
  try {
    const d = await rawDecode(c.item.path, 'full', out);
    if (cur !== c) return false;
    const r = await worker.call('loadFullRaw', { linPath: d.bin, w: d.w, h: d.h, token: c.tag });
    if (!r || !r.ok) return false;
    if (d.w !== c.item.fullW || d.h !== c.item.fullH) { log('原尺寸 ' + d.w + 'x' + d.h + ' 和元数据 ' + c.item.fullW + 'x' + c.item.fullH + ' 不一样，按解出来的'); c.item.fullW = d.w; c.item.fullH = d.h; }
    c.full = { w: d.w, h: d.h };
    c.fullOk = true;
    log('原尺寸 RAW ' + d.w + 'x' + d.h + ' 解码 ' + d.ms + 'ms + 调色 ' + r.ms + 'ms（' + r.threads + ' 线程）共 ' + (Date.now() - t0) + 'ms');
    schedulePre();
    return true;
  } finally { rm(out + '.bin', out + '.json'); }
}


async function ensureFull(op) {
  if (!cur || cur.fullOk) return null;
  if (cur.item.src === 'ps') {
    setBusy(op, '重读原尺寸…');
    try { await readFull(cur); } catch (e) { log('重读原尺寸失败：' + ((e && e.message) || e)); }
    if (cur && cur.fullOk) return null;
  }
  return cur && cur.item.src === 'raw' ? '原尺寸没解出来（看日志），先点相机钮重读这张'
    : '原尺寸没读到（PS 正忙 / 图层换了 / 文档关了 / 原图没传完）——按工作分辨率出会糊，先点相机钮重读这张';
}

async function readFull(c) {
  const files = [];
  try {
    await selectDocLayer(c.item.docId, c.item.layerId);
    const r = await readActive(c.tag + '_full', files, Math.max(c.item.fullW, c.item.fullH) + 8);
    if (r.cap.layerId !== c.item.layerId || r.cap.docId !== c.item.docId) throw new Error('PS 里选中的图层换了');
    if (cur !== c) return false;
    const res = await worker.call('loadFull', { rawPath: r.raw, w: r.cap.width, h: r.cap.height, comp: r.cap.comp, token: c.tag });
    c.full = { w: r.cap.width, h: r.cap.height };
    if (res && res.ok) { c.fullOk = true; schedulePre(); }
    return !!(res && res.ok);
  } finally { rm(...files); }
}



let preTimer = null, preParams = null, preBusy = false;


let flatTimer = null, flatBusy = false;
const FLAT_IDLE = 2500;
function scheduleFlat() { clearTimeout(flatTimer); flatTimer = null; if (!lite()) flatTimer = setTimeout(runFlat, FLAT_IDLE); }
async function runFlat() {
  flatTimer = null;
  if (!cur || !worker || !preParams) return;
  if (preBusy || busy || preTimer) { flatTimer = setTimeout(runFlat, 800); return; }
  flatBusy = true;
  try { const r = await worker.call('preflat', { params: preParams, token: cur.tag }); log('后台合成整层 ' + JSON.stringify(r)); }
  catch (e) { log('后台合成整层失败：' + ((e && e.message) || e)); }
  finally { flatBusy = false; }
}
function schedulePre(params) {
  if (params) preParams = params;
  clearTimeout(preTimer); clearTimeout(flatTimer); flatTimer = null;
  preTimer = setTimeout(runPre, lite() ? 1000 : 250);
}
async function runPre() {
  preTimer = null;
  if (!cur || !worker || !preParams) return;
  if (preBusy || busy) { clearTimeout(preTimer); preTimer = setTimeout(runPre, 400); return; }
  preBusy = true;
  const params = preParams;
  let ok = false;
  try { const r = await worker.call('precompute', { params, token: cur.tag }); log('后台提前算 ' + JSON.stringify(r)); ok = !!(r && r.ok && r.flat); }
  catch (e) { log('提前算失败：' + ((e && e.message) || e)); }
  finally { preBusy = false; }
  if (ok && !preTimer) scheduleFlat();
}


async function ownStackAbove(item) {
  try {
    const r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: {} }, 20000);
    const L = (r && r.ok && r.result && r.result.layers) || [];
    const i = L.findIndex((x) => x.id === item.layerId);
    if (i < 0) return { anchor: item.layerId, old: [] };
    let anchor = item.layerId; const old = [];
    for (let j = i - 1; j >= 0; j--) {
      const x = L[j];
      if (x.depth !== L[i].depth || x.parent !== L[i].parent) break;
      if (OWN.includes(x.name)) { anchor = x.id; if (x.visible !== false) old.push(x); continue; }
      break;
    }
    return { anchor, old };
  } catch (e) { return { anchor: item.layerId, old: [] }; }
}
async function placeLayer(item, anchor, file, box, name) {
  const r = await ctx.sendToPSAwait({ action: 'placeFxLayer', params: { docId: item.docId, sourceLayerId: anchor, path: file, left: box.left, top: box.top, w: box.w, h: box.h, name } }, 180000);
  const res = r && r.result;
  if (!r || !r.ok || !res || !res.ok) throw new Error('贴「' + name + '」失败：' + ((r && r.error) || (res && res.error) || '未知原因'));
  if (res.note) log(name + ' note: ' + res.note);
  return res.layerId;
}
const anyWork = (p) => {
  const ng = PE.normNg(p && p.ng), rt = PE.normRt(p && p.rt), tpl = PE.normFace(p && p.tpl), sh = PE.normShape(p && p.shape);
  const faces = (cur && cur.faces || []).map((f, i) => PE.normFace(p && p.faces && p.faces[i] ? p.faces[i] : tpl));
  return PE.ngIsOn(ng) || !PE.rtIsZero(rt) || !PE.shapeIsZero(sh) || faces.some((q) => !PE.faceIsZero(q));
};


async function openInPS(item) {
  if (!item.path || !fs.existsSync(item.path)) throw new Error('原图片文件不在了：' + (item.path || ''));
  if (!ctx.comBridge || !ctx.comBridge.runJsx) throw new Error('这台机器上没法让 PS 打开文件');
  if (!(await ctx.comBridge.psProcessAlive())) throw new Error('PS 没开（先打开 PS）');
  const p = JSON.stringify(item.path.replace(/\\/g, '/'));
  const jsx = '(function(){var dd=app.displayDialogs;app.displayDialogs=DialogModes.NO;try{var f=new File(' + p + ');if(!f.exists)return "ERR:文件不在了";var d=app.open(f);return "OK:"+d.id;}catch(e){return "ERR:"+e.message;}finally{app.displayDialogs=dd;}})()';
  const r = await ctx.comBridge.runJsx(jsx, 120000);
  const raw = String((r && r.raw) || '');
  if (!r || !r.ok || !/^OK:/.test(raw)) throw new Error('PS 打开图片失败：' + ((r && r.error) || raw.replace(/^ERR:/, '') || '未知原因'));
  const docId = Number(raw.slice(3));
  const files = [], { cap } = await readActive(cur.tag + '_imp', files, 16);
  rm(...files);
  if (docId && cap.docId !== docId) throw new Error('PS 打开的那张没变成当前文档');
  const bw = cap.bounds.right - cap.bounds.left, bh = cap.bounds.bottom - cap.bounds.top;
  if (bw !== item.fullW || bh !== item.fullH) throw new Error('PS 里打开的尺寸（' + bw + '×' + bh + '）和这张图（' + item.fullW + '×' + item.fullH + '）对不上（相机原始格式/带旋转信息的图会这样），改用「导出」');
  return Object.assign({}, item, psItem(cap, path.basename(item.path)), { srgb: true, opened: true });
}



async function openRawInPS(file, item, devKey) {
  if (!ctx.comBridge || !ctx.comBridge.runJsx) throw new Error('这台机器上没法让 PS 打开文件');
  if (!(await ctx.comBridge.psProcessAlive())) throw new Error('PS 没开（先打开 PS）');
  const nm = path.basename(item.path || item.name || 'RAW').replace(/\.[^.]+$/, '');
  const r = await ctx.comBridge.runJsx(require('./portrait/raw-open-jsx').rawOpenJsx(file, nm), 180000);
  const raw = String((r && r.raw) || '');
  if (!r || !r.ok || !/^OK:/.test(raw)) throw new Error('PS 打开调好色的图失败：' + ((r && r.error) || raw.replace(/^ERR:/, '') || '未知原因'));
  const docId = Number(raw.slice(3));
  const files = [], { cap } = await readActive(cur.tag + '_imp', files, 16);
  rm(...files);
  if (docId && cap.docId !== docId) throw new Error('PS 新开的那张没变成当前文档');
  const bw = cap.bounds.right - cap.bounds.left, bh = cap.bounds.bottom - cap.bounds.top;
  if (bw !== item.fullW || bh !== item.fullH) throw new Error('PS 里打开的尺寸（' + bw + '×' + bh + '）和这张图（' + item.fullW + '×' + item.fullH + '）对不上');
  return { docId: cap.docId, layerId: cap.layerId, bounds: cap.bounds, devKey, name: nm };
}
async function docAlive(docId) {
  try { const r = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000); return !!((r && r.ok && r.result && r.result.docs) || []).find((d) => d.id === docId); } catch (e) { return false; }
}

async function apply(p, mode, outOpt) {
  if (!cur || !worker) return { ok: false, expired: true, error: '图层数据已经过期，重新读一次' };
  if (busy) return { ok: false, error: '上一步还没做完' };
  const params = p || {}, isRaw = cur.item.src === 'raw';

  const oo = outSpace.normOut(outOpt, 'psd');

  const devOn = !isRaw && !RD.dispIdent(params.dev);

  if (!isRaw && !devOn && !anyWork(params)) return { ok: false, error: '什么都没调，没有要贴的' };


  applyAbort = false;
  if (warmP) { setBusy('apply', '等后台读完手上这一张…'); try { await warmP; } finally { setBusy(null); } }
  if (applyAbort) return { ok: false, stopped: true, error: '已停止' };



  const stopped = () => applyAbort;
  const STOP = { ok: false, stopped: true, error: '已停止' };
  const t0 = Date.now(), tag = cur.tag + '_' + Date.now().toString(36), outFlat = tmpFile(tag, '_flat'), temp = [outFlat + '.psd', outFlat + '.png'];
  try {
    let item = cur.item, newDoc = false;
    const work = anyWork(params);
    if (item.src === 'file') {
      setBusy('apply', '在 PS 里打开图片…');
      item = cur.item = await openInPS(item);
    } else {
      const e = psReady(); if (e) return { ok: false, error: e };
    }
    if (cur.fullTask) { setBusy('apply', isRaw ? '解原尺寸…' : '读取原尺寸…'); await cur.fullTask; }
    if (stopped()) return STOP;
    { const fe = await ensureFull('apply'); if (fe) return { ok: false, error: fe }; }
    if (stopped()) return STOP;
    if (isRaw) {
      if (!cur.full || !(cur.full.w > 0) || cur.full.w * 2 < (item.fullW || 0)) return { ok: false, error: '原尺寸没解出来（看日志），先点相机钮重读这张' };
      const dk = RD.devKey(params.dev) + '|' + oo.space + oo.bits;
      let ps = item.ps && item.ps.devKey === dk && (await docAlive(item.ps.docId)) ? item.ps : null;
      if (!ps) {
        let psd;
        const oLab = outSpace.SPACES[oo.space].lab + ' · ' + oo.bits + ' 位';
        if (work) {
          setBusy('apply', '按原尺寸合成（' + oLab + '）…');
          const fr = await worker.call('flat', { params, out: outFlat, srgb: true, space: oo.space, bits: oo.bits });
          log('合成 ' + fr.w + 'x' + fr.h + ' ' + oLab + ' ' + JSON.stringify(fr.T));
          psd = fr.file;
        } else {
          setBusy('apply', '出原图（' + oLab + '）…');
          psd = tmpFile(tag, '_raw.psd'); temp.push(psd);
          const tr = await worker.call('rawPsd', { out: psd, params, space: oo.space, bits: oo.bits });
          log('原图 PSD ' + tr.w + 'x' + tr.h + ' ' + oLab + ' ' + tr.ms + 'ms');
        }
        if (stopped()) return STOP;
        setBusy('apply', '在 PS 里新开…');
        ps = await openRawInPS(psd, item, dk);
        cur.item = Object.assign({}, cur.item, { ps });
        const what = work ? '修好的图（新文档）' : '调好色的原图（新文档）';
        ctx.olog('🪞 人像精修：「' + ps.name + '」' + what.replace('（新文档）', '') + '已在 PS 新开，' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒', 'ok');
        return { ok: true, made: [what], newDoc: true, hidOld: 0, item: cur.item, ms: Date.now() - t0 };
      }
      cur.item = Object.assign({}, cur.item, { ps });
      item = Object.assign({}, cur.item, { docId: ps.docId, layerId: ps.layerId, bounds: ps.bounds, srgb: true, name: ps.name });
      if (!work) {
        ctx.olog('🪞 人像精修：「' + ps.name + '」在 PS 里已经开着（调色没变）', 'ok');
        return { ok: true, made: [], newDoc, hidOld: 0, item: cur.item, ms: Date.now() - t0 };
      }
    }
    setBusy('apply', '按原尺寸合成…');

    const depth = isRaw ? oo.bits : ((await docColor(item.docId).catch(() => null)) || {}).depth;



    const r = await worker.call('flat', { params, out: outFlat, srgb: !!item.srgb, bits: depth === 8 ? 8 : 16, space: isRaw ? oo.space : null });
    touch();
    if (stopped()) return STOP;
    setBusy('apply', '贴进 PS…');

    await selectDocLayer(item.docId, null);
    const { anchor, old } = await ownStackAbove(item);
    if (old.length) {
      const e = bpErr(await batchPlay('来福：隐藏上一次的人像精修', old.map((x) => ({ _obj: 'hide', null: [{ _ref: 'layer', _id: x.id }] }))));
      if (e) log('隐藏上一次的层失败：' + e);
    }
    const b = item.bounds, kx = item.fullW / r.sw, ky = item.fullH / r.sh;
    if (r.png && item.srgb) { try { await require('./srgb-tag').tagSrgbFile(r.file); } catch (e) {} }
    await placeLayer(item, anchor, r.file, { left: b.left + r.x0 * kx, top: b.top + r.y0 * ky, w: r.w * kx, h: r.h * ky }, FLAT_NAME);
    const made = [FLAT_NAME];

    try { const e2 = bpErr(await batchPlay('来福：选回原图层', [{ _obj: 'select', _target: [{ _ref: 'layer', _id: item.layerId }], makeVisible: false }])); if (e2) log('选回原图层失败：' + e2); } catch (e3) {}
    ctx.olog('🪞 人像精修：「' + item.name + '」' + (item.opened ? '已在 PS 打开，' : '') + '上方已新建「' + FLAT_NAME + '」'
      + (r.lambda < 0.999 ? '（液化幅度太大，已自动收到 ' + Math.round(r.lambda * 100) + '%）' : '') + (old.length ? '，上一次的已隐藏' : '') + '，' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒', 'ok');
    log('贴回分段 ' + JSON.stringify(r.T) + ' 工作进程 ' + r.ms + 'ms 共 ' + (Date.now() - t0) + 'ms');

    if (!isRaw && !newDoc) { const cb = cacheBase(item); for (const x of pcache.values()) if (x.base === cb) { x.histId = await psHistId(item.docId).catch(() => x.histId); break; } }
    return { ok: true, made, lambda: r.lambda, hidOld: old.length, newDoc, item: isRaw ? cur.item : item, ms: Date.now() - t0 };
  } catch (e) {
    const error = (e && e.message) || String(e);
    ctx.olog('🪞 人像精修贴回失败：' + error, 'err');
    return { ok: false, error };
  } finally { rm(...temp); setBusy(null); }
}


function readSet() { let s = {}; try { s = JSON.parse(fs.readFileSync(setFile(), 'utf8')) || {}; } catch (e) {} return cleanSet(Object.assign({}, SET_DEFAULTS, s)); }
function cleanSet(v) {
  v.fmt = v.fmt === 'psd' ? 'psd' : 'jpg';
  v.quality = Math.max(60, Math.min(100, Math.round(Number(v.quality) || 95)));
  v.preview = PREVIEW_OPTS.includes(Number(v.preview)) ? Number(v.preview) : SET_DEFAULTS.preview;
  v.work = WORK_OPTS.includes(Number(v.work)) ? Number(v.work) : SET_DEFAULTS.work;
  const secOf = (x, def) => { const n = Math.round(Number(x)); return !Number.isFinite(n) ? def : n < 0 ? -1 : Math.min(SEC_MAX, n); };
  v.clearSec = secOf(v.clearSec, SET_DEFAULTS.clearSec);
  v.miniSec = secOf(v.miniSec, SET_DEFAULTS.miniSec);
  v.dir = typeof v.dir === 'string' ? v.dir : '';


  const hv = v.hist && typeof v.hist === 'object' ? v.hist : {};
  const hd = Math.round(Number(hv.days));
  const hmx = Math.round(Number(hv.max));
  v.hist = {
    days: !Number.isFinite(hd) ? 30 : hd < 0 ? -1 : Math.min(3650, hd),
    setId: typeof hv.setId === 'string' ? hv.setId.slice(0, 60) : '',
    dir: typeof hv.dir === 'string' ? hv.dir : '',
    max: !Number.isFinite(hmx) ? 50 : Math.max(10, Math.min(200, hmx)),
  };
  return v;
}
function writeSet(s) { const v = cleanSet(Object.assign(readSet(), s || {})); fs.writeFileSync(setFile(), JSON.stringify(v, null, 2)); return v; }



const PT_OUT_NAME = '人像精修生图';
const defExportDir = () => path.join(ctx.genDir(), PT_OUT_NAME);
const exportDir = () => { const s = readSet(); return s.dir && fs.existsSync(s.dir) ? s.dir : defExportDir(); };
const OUT_RE = /_精修(\(\d+\))?\.(jpg|psd)$/i;
function cleanExports(why) {
  const d = Number(ctx.config && ctx.config.gen && ctx.config.gen.autoCleanDays) || 0;
  if (!d) return 0;
  const days = Math.max(1, Math.min(365, Math.floor(d))), cutoff = Date.now() - days * 86400000, dir = defExportDir();
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!OUT_RE.test(f)) continue;
      const p = path.join(dir, f);
      try { const s = fs.statSync(p); if (s.isFile() && s.mtimeMs < cutoff) { fs.unlinkSync(p); n++; } } catch (e) {}
    }
  } catch (e) { return 0; }
  if (n) log('导出夹自动清理（' + why + '）：删了 ' + n + ' 个超过 ' + days + ' 天的');
  return n;
}
const safeBase = (s) => String(s || '图片').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60).trim() || '图片';
function freeName(dir, base, ext) { let f = path.join(dir, base + ext), n = 2; while (fs.existsSync(f)) f = path.join(dir, base + '(' + (n++) + ')' + ext); return f; }
async function exportCur(p) {
  if (!cur || !worker) return { ok: false, expired: true, error: '图层数据已经过期，重新读一次' };
  if (busy) return { ok: false, error: '上一步还没做完' };
  const params = (p && p.params) || {}, s = readSet(), fmt = (p && p.fmt) || s.fmt, dir = exportDir(), oo = outSpace.normOut(p && p.out, fmt);
  const t0 = Date.now();
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (cur.fullTask) { setBusy('export', '读取原尺寸…'); await cur.fullTask; }
    { const fe = await ensureFull('export'); if (fe) return { ok: false, error: fe }; }
    setBusy('export', '按原尺寸合成…');
    const base = safeBase(cur.item.src === 'file' || cur.item.src === 'raw' ? path.basename(cur.item.path || cur.item.name) : (cur.item.name || '').split(' · ')[0]) + '_精修';
    const out = freeName(dir, base, fmt === 'psd' ? '.psd' : '.jpg');
    const noIcc = cur.item.src === 'ps' && cur.item.srgb === false;
    const r = await worker.call('exportImg', { params, fmt, outPath: out, quality: s.quality, space: oo.space, bits: oo.bits, noIcc });
    touch();
    log('导出 ' + out + ' ' + r.w + 'x' + r.h + ' ' + outSpace.SPACES[oo.space].lab + ' · ' + oo.bits + ' 位' + (r.merged ? '（合成一层）' : '') + ' ' + (Date.now() - t0) + 'ms');
    cleanExports('导出后');
    return { ok: true, file: out, dir, ms: Date.now() - t0, space: oo.space, bits: oo.bits, merged: !!r.merged };
  } catch (e) {
    const error = (e && e.message) || String(e);
    ctx.olog('🪞 人像精修导出失败：' + error, 'err');
    return { ok: false, error };
  } finally { setBusy(null); }
}


function restoreCardTop(win, why) {
  let sup = false;
  try { sup = !!(ctx.cardsTopSuppressed && ctx.cardsTopSuppressed()); } catch (e) {}
  if (!sup) { try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {} }
  else { try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix(why); } catch (e) {} }
  try { if (ctx.assertTopmost) ctx.assertTopmost(why); } catch (e) {}



  setTimeout(() => { try { if (ctx.raiseLoneCards) ctx.raiseLoneCards(); } catch (e) {} }, 60);
}

const RAW_EXTS = RAW_RE.source.replace(/^\\\.\(|\)\$$/g, '').split('|');
async function pickFiles(sender) {
  const win = BrowserWindow.fromWebContents(sender);
  try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); } catch (e) {}
  let r;
  try {
    r = await dialog.showOpenDialog(win || undefined, { title: '加图片或相机原始文件', properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片 / 相机原始文件', extensions: ['jpg', 'jpeg', 'png', 'webp'].concat(RAW_EXTS) }, { name: '相机原始文件', extensions: RAW_EXTS }, { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  } finally { restoreCardTop(win, '人像精修选图'); }
  return r && !r.canceled ? r.filePaths : [];
}

async function chooseDir(sender, title, defPath) {
  const win = BrowserWindow.fromWebContents(sender);

  try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); } catch (e) {}
  let r;
  try {
    r = await dialog.showOpenDialog(win || undefined, { title, defaultPath: defPath, properties: ['openDirectory', 'createDirectory'] });
  } finally { restoreCardTop(win, '人像精修选文件夹'); }
  return r && !r.canceled && r.filePaths.length ? r.filePaths[0] : null;
}
async function pickDir(sender) {
  const p = await chooseDir(sender, '导出到哪个文件夹', exportDir());
  if (!p) return { ok: false, canceled: true };
  return { ok: true, settings: writeSet({ dir: p }) };
}

async function pickCacheDir(sender) {
  const p = await chooseDir(sender, '选择缓存文件夹（生图结果、进度卡、人像精修的临时文件都放这里）', ctx.genDir());
  if (!p) return { ok: false, canceled: true };
  try { fs.mkdirSync(p, { recursive: true }); fs.accessSync(p, fs.constants.W_OK); } catch (e) { return { ok: false, error: '这个文件夹写不进去：' + (e.message || e) }; }
  return { ok: true, path: p };
}




const SEL_KEYS = ['ng', 'skin', 'blem', 'line', 'jaw', 'mkup', 'eye', 'nose', 'mouth', 'face', 'shape', 'dev', 'link'];
function normSel(s) {
  if (!Array.isArray(s)) return null;
  const o = s.filter((k) => SEL_KEYS.includes(k));
  return o.length ? Array.from(new Set(o)) : null;
}
function presetPack(j) {
  const p = PE.normPreset(j && j.params);
  const dev = j && j.params && j.params.dev;
  if (dev && typeof dev === 'object') p.dev = dev;
  return p;
}
function listPresets() {


  const out = [];
  const dir = presetDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!j || !j.name || !j.params) continue;
        out.push({ id: 'u_' + f.replace(/\.json$/, ''), name: String(j.name).slice(0, 40), factory: false, file: f, sel: normSel(j.sel), params: presetPack(j) });
      } catch (e) { log('预设解析失败 ' + f + ': ' + (e && e.message)); }
    }
  } catch (e) { log('预设夹不可读: ' + (e && e.message)); }
  return out;
}
const safeName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
function presetSave(p) {
  const name = safeName(p && p.name);
  if (!name) return { ok: false, error: '预设名为空' };
  const sel = normSel(p && p.sel);
  if (!sel) return { ok: false, error: '至少要勾一样要存的东西' };
  const dir = presetDir();
  fs.mkdirSync(dir, { recursive: true });
  const params = presetPack(p);
  if (!sel.includes('dev')) delete params.dev;
  fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ name, sel, params }, null, 2), 'utf8');
  ctx.broadcast?.('portrait-presets-changed', {});
  return { ok: true, id: 'u_' + name, presets: listPresets() };
}
function presetDelete(id) {
  const hit = listPresets().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '预设不存在' };
  if (hit.factory) return { ok: false, error: '出厂预设不能删' };
  try { fs.unlinkSync(path.join(presetDir(), hit.file)); } catch (e) { return { ok: false, error: e.message }; }
  ctx.broadcast?.('portrait-presets-changed', {});
  return { ok: true, presets: listPresets() };
}



const histRoot = () => { const d = readSet().hist.dir; return d && fs.existsSync(d) ? d : path.join(app.getPath('documents'), '橙子', '人像精修'); };
const histCfg = (patch) => { const h = readSet().hist; return writeSet({ hist: Object.assign({}, h, patch || {}) }); };
function histNew(name) {
  const r = hist.create(histRoot(), name, readSet().hist.max);
  if (!r.ok) return r;
  histCfg({ setId: r.set.id });
  if (r.dropped && r.dropped.length) ctx.olog('🗂 修图记录满了 ' + readSet().hist.max + ' 套，最久没用的「' + r.dropped.join('」「') + '」已删掉', 'warn');
  return { ok: true, set: r.set, existing: !!r.existing, dropped: r.dropped || [], sets: hist.list(histRoot(), readSet().hist.max), stat: hist.stat(histRoot()) };
}


function moveHist(from, to) {
  if (!from || !to || path.resolve(from) === path.resolve(to)) return { ok: true, moved: 0 };
  let names = [];
  try { names = fs.readdirSync(from, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return { ok: true, moved: 0 }; }
  fs.mkdirSync(to, { recursive: true });
  let n = 0;
  for (const nm of names) {
    const a = path.join(from, nm), b = path.join(to, nm);
    if (fs.existsSync(b)) continue;
    try { fs.renameSync(a, b); n++; }
    catch (e) { try { fs.cpSync(a, b, { recursive: true }); fs.rmSync(a, { recursive: true, force: true }); n++; } catch (e2) { log('修图记录搬「' + nm + '」失败：' + ((e2 && e2.message) || e2)); } }
  }
  return { ok: true, moved: n };
}
async function pickHistDir(sender) {
  const p = await chooseDir(sender, '修图记录存到哪个文件夹', histRoot());
  if (!p) return { ok: false, canceled: true };
  const old = histRoot(), h = histCfg({ dir: p }).hist, to = histRoot();
  const moved = (old !== to) ? moveHist(old, to) : { ok: true, moved: 0 };
  ctx.olog('🗂 修图记录位置改为 ' + to + (moved.moved ? '，已搬过去 ' + moved.moved + ' 套' : ''), 'ok');
  return { ok: true, dir: h.dir, root: to, moved: moved.moved || 0, stat: hist.stat(to, h.max) };
}
function histUse(id) {
  const s = hist.readSet(histRoot(), id);
  if (!s) return { ok: false, error: '这一组不在了' };
  s.usedAt = Date.now(); hist.writeSet(histRoot(), s);
  histCfg({ setId: s.id });
  histPending = s.id;
  return { ok: true, set: s };
}

let histPending = '';
function histTake() { const id = histPending; histPending = ''; const s = id ? hist.readSet(histRoot(), id) : null; return s ? { ok: true, set: s } : { ok: false }; }

function histSave(p) {
  const r = hist.saveItem(histRoot(), String(p.setId || ''), p);
  return r.ok ? { ...r, stat: hist.stat(histRoot(), readSet().hist.max) } : r;
}



async function quickPreset(payer) {
  const id = payer && payer.id, out = payer && payer.out;
  if (busy) return { ok: false, error: '上一步还没做完' };
  const hit = listPresets().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '预设不存在（可能被删了）' };
  const prev = cur, prevItem = prev && prev.item ? Object.assign({}, prev.item) : null, prevLoaded = !!prev;
  let opened = null;
  try {
    const c = await psCurrent();
    if (!c || !c.ok) return { ok: false, error: (c && c.error) || '读不到 PS 当前这一层（先在 PS 里点一下要修的那层）' };
    const item = c.item;
    const r = await load(item, null, { fresh: true });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '读这一层失败' };
    opened = cur;
    const q = PE.normPreset(hit.params);
    const faces = (cur.faces || []).map(() => Object.assign({}, q.face));
    const params = { ng: q.ng, rt: q.rt, shape: q.shape, link: q.link, mkc: q.mkc, tpl: q.face, faces, strokes: [] };
    if (hit.params && hit.params.dev) params.dev = hit.params.dev;
    const a = await apply(params, 'place', out);
    if (!a || !a.ok) return a || { ok: false, error: '贴回失败' };
    ctx.olog('⚡ 一键预设「' + hit.name + '」已贴到「' + (item.name || '') + '」上 · ' + (a.ms / 1000).toFixed(1) + ' 秒', 'ok');
    return { ok: true, made: a.made, ms: a.ms, item, preset: hit.name };
  } catch (err) {
    return { ok: false, error: (err && err.message) || String(err) };
  } finally {

    if (prevLoaded && prevItem && (!opened || prevItem.docId !== (opened.item && opened.item.docId) || prevItem.layerId !== opened.item.layerId)) {
      const back = await load(prevItem, null, {}).catch(() => null);
      if (!back || !back.ok) log('一键预设之后没读回原来那张：' + ((back && back.error) || '未知原因'));
    } else if (!prevLoaded && opened) { try { dropCur(); } catch (e) {} }
  }
}



ctx.portraitListPresets = () => listPresets();

ctx.portraitQuickPreset = (p) => psHeavy('人像精修快速预设', () => quickPreset(p));

let portraitTasks;
ipcMain.handle('portrait', async (e, msg) => {
  const op = msg && msg.op, payload = msg && msg.payload;
  try {
    switch (op) {
      case 'tasks': {
        const page = pathToFileURL(path.join(__dirname, '..', 'renderer', 'portrait.html')).href;
        if (e.senderFrame?.url.split(/[?#]/)[0] !== page) return { ok: false, error: '请从人像精修卡打开任务' };
        portraitTasks ||= require('./portrait/tasks')(path.join(app.getPath('userData'), 'portrait-tasks'));
        return await portraitTasks(payload || {});
      }
      case 'ps-current': return await psCurrent();
      case 'ps-docs': return await psDocs();
      case 'upload-begin': return uploadBegin(payload || {});
      case 'upload-chunk': return await uploadChunk(payload || {});
      case 'upload-end': return uploadEnd(payload || {});
      case 'load': return await load((payload && payload.item) || {}, e.sender, payload || {});
      case 'full-upload': return await fullUpload(payload || {});
      case 'forget-item': cacheDropBase(cacheBase((payload && payload.item) || {})); return { ok: true };
      case 'raw-thumb': return await rawThumb((payload && payload.path) || '');

      case 'icc': try { return { ok: true, bytes: c1Profile.readProfile(payload && payload.path) }; } catch (err) { return { ok: false, error: err.message }; }
      case 'prefetch': prefetch(payload && payload.items); return { ok: true };
      case 'pick': return await pickFiles(e.sender);
      case 'precompute': if (cur) { touch(); schedulePre(payload && payload.params); } return { ok: true };

      case 'jaw-depth': {
        if (!cur || !worker) return { ok: false, error: '还没读图' };
        touch();
        try {
          const W=getWorker(), token=cur.tag;
          await W.inited;
          return await W.call('jawDepth', {token});
        } catch (err) { return {ok:false,error:String(err.message||err)}; }
      }
      case 'bust-find': if (!cur || !worker) return { ok: false, error: '还没读图' }; touch(); try { const W = getWorker(); await W.inited; return await W.call('bustFind', {}); } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
      case 'apply': return await psHeavy('人像精修贴回', () => apply(payload && payload.params, 'place', payload && payload.out));
      case 'stop': applyAbort = true; return { ok: true, busy: busy ? busy.op : null };
      case 'warm': return await warm((payload && payload.item) || {}, payload || {});
      case 'warm-status': return { ok: true, stage: warmStage };
      case 'warm-done': return await warmDone();
      case 'export': return await exportCur(payload || {});

      case 'out-info': {
        const spaces = Object.keys(outSpace.SPACES).map((k) => { const pf = outSpace.profileOf(k); return { id: k, lab: outSpace.SPACES[k].lab, from: pf.from === '生成' ? '' : path.basename(pf.from) }; });
        const doc = payload && payload.docId ? await docColor(payload.docId) : null;
        return { ok: true, spaces, doc };
      }
      case 'settings': return { ok: true, settings: Object.assign(payload && payload.set ? writeSet(payload.set) : readSet(), { dir: exportDir() }) };
      case 'pick-dir': return await pickDir(e.sender);
      case 'pick-cache-dir': return await pickCacheDir(e.sender);
      case 'open-hist-dir': { const d = readSet().hist.dir || histRoot(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      case 'open-export-dir': { const d = exportDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      case 'status': return { ok: true, busy: busy ? busy.op : null, msg: busy ? busy.msg : '', loaded: !!cur, pre: preBusy || !!preTimer || flatBusy || !!flatTimer };
      case 'presets': return { ok: true, presets: listPresets() };
      case 'preset-save': return presetSave(payload);
      case 'preset-delete': return presetDelete(payload && payload.id);
      case 'quick-preset': return await psHeavy('人像精修一键预设', () => quickPreset(payload));


      case 'hist-list': { try { hist.clean(histRoot(), readSet().hist.days); } catch (e) {} const h = readSet().hist; return { ok: true, sets: hist.list(histRoot(), h.max), stat: hist.stat(histRoot(), h.max), days: h.days, max: h.max, dir: h.dir, root: histRoot(), cur: h.setId }; }
      case 'hist-new': return histNew(payload && payload.name);
      case 'hist-use': return histUse(payload && payload.id);
      case 'hist-open': { const s = hist.readSet(histRoot(), payload && payload.id); if (!s) return { ok: false, error: '这一组不在了' }; s.usedAt = Date.now(); hist.writeSet(histRoot(), s); return { ok: true, set: s }; }
      case 'hist-take': return histTake();
      case 'hist-save': return histSave(payload || {});
      case 'hist-del-item': return hist.delItem(histRoot(), payload && payload.setId, payload && payload.itemId);
      case 'hist-del': return hist.delSet(histRoot(), payload && payload.id);
      case 'hist-stat': return Object.assign({ ok: true }, hist.stat(histRoot(), readSet().hist.max));
      case 'hist-clean': { const r = hist.clean(histRoot(), payload && payload.days != null ? Number(payload.days) : readSet().hist.days); return Object.assign({ ok: true }, r, hist.stat(histRoot(), readSet().hist.max)); }
      case 'hist-days': { const h = histCfg({ days: payload && payload.days }).hist; return { ok: true, days: h.days }; }

      case 'hist-max': { const h = histCfg({ max: payload && payload.max }).hist; return { ok: true, max: h.max, stat: hist.stat(histRoot(), h.max) }; }

      case 'hist-pick-dir': return await pickHistDir(e.sender);
      case 'hist-reset-dir': {
        const old = histRoot(), h = histCfg({ dir: '' }).hist, to = histRoot();
        const moved = (old !== to) ? moveHist(old, to) : { ok: true, moved: 0 };
        return { ok: true, dir: h.dir, root: to, moved: moved.moved || 0, stat: hist.stat(to, h.max) };
      }
      case 'hist-open-dir': { const d = histRoot(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      case 'hist-thumb': {
        try { const f = hist.thumbPath(histRoot(), payload && payload.setId, payload && payload.itemId); const b = fs.readFileSync(f); return { ok: true, data: 'data:image/jpeg;base64,' + b.toString('base64') }; }
        catch (e) { return { ok: false, error: '缩略图不在了' }; }
      }
      case 'hist-pic': {
        try {
          const src = hist.picPath(histRoot(), payload && payload.setId, payload && payload.itemId);
          if (!fs.existsSync(src)) return { ok: false, error: '记录里没有这张的整图' };
          const out = tmpFile('hist_' + String(payload && payload.itemId || 'x').replace(/[^\w-]/g, '') + '_' + Date.now().toString(36), '.jpg');
          fs.copyFileSync(src, out);
          return { ok: true, path: out };
        } catch (e) { return { ok: false, error: (e && e.message) || '读不到记录里的图' }; }
      }
      case 'open-folder': { const d = presetDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      case 'close': clearTimeout(flatTimer); flatTimer = null; killWorker('卡片要求'); killBg('卡片关闭'); pfList = []; cacheClear(); for (const f of thumbFiles) rm(f); thumbFiles.clear(); rawThumbs.clear(); for (const u of uploads.values()) rm(u.path); uploads.clear(); return { ok: true };
      default: return { ok: false, error: '未知操作 ' + op };
    }
  } catch (err) {
    log(op + ' 异常: ' + ((err && err.stack) || err));
    return { ok: false, error: (err && err.message) || String(err) };
  }
});


setTimeout(() => { try { cleanExports('启动'); } catch (e) {} }, 60000).unref();
setInterval(() => { try { cleanExports('定时'); } catch (e) {} }, 6 * 3600000).unref();

module.exports = { _test: { listPresets, presetDir, readSet, cleanExports, defExportDir, OUT_RE } };
