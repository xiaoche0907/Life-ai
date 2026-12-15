









const { BrowserWindow, ipcMain, screen, nativeImage, app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const ctx = require('./ctx');

const STEPS = 20;
const IDLE_DESTROY_MS = 30000;

const keepMs = () => { const s = ctx.popupKeepSec ? ctx.popupKeepSec() : 120; return Math.max(0, s) * 1000; };
const PAD = 12;
const WORK = () => ctx.tweenWork || path.join(app.getPath('temp'), 'orange-tween');
const log = (m) => { try { ctx.dlog('[tween] ' + m); } catch (e) {} };

const engineDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'rife') : path.join(ctx.SRC, '..', 'vendor', 'rife'));




const MODELS = {
  '4.6': { dir: 'rife-v4.6', tta: true },
};
function settings() {
  const s = (ctx.config && ctx.config.tween) || {};
  let model = MODELS[s.model] ? s.model : '4.6';

  if (model !== '4.6' && !fs.existsSync(path.join(engineDir(), MODELS[model].dir, 'flownet.bin'))) { log('模型 ' + model + ' 不在，退回 4.6'); model = '4.6'; }
  return { preview: s.preview === 1024 ? 1024 : 768, fine: s.quality === 'fine' && MODELS[model].tta, model };
}
const fileUrl = (p) => (p ? 'file:///' + String(p).replace(/\\/g, '/') : null);
const taskOf = (id) => ((ctx.getGenTasks && ctx.getGenTasks()) || []).find((t) => t.id === id) || null;
const eligible = (t) => !!(t && t.file && t.inputFile && !t.operationJob && !t.brief && t.kind !== 'relight' && t.kind !== 'video' && !/^\[(?:实时打光|人像打光)\]/.test(t.tag || '') && fs.existsSync(t.file) && fs.existsSync(t.inputFile));

function imgDims(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(65536);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (n > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      for (let i = 2; i + 9 < n;) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch (e) {}
  return nativeImage.createFromPath(file).getSize();
}


let child = null;
let testGpuFail = false;






const MAC_MIN = [13, 7];
function macTooOld() {
  if (process.platform !== 'darwin') return '';
  try {
    const v = String(process.getSystemVersion ? process.getSystemVersion() : '').split('.').map(Number);
    if ((v[0] || 0) < MAC_MIN[0] || ((v[0] || 0) === MAC_MIN[0] && (v[1] || 0) < MAC_MIN[1])) return v.join('.');
  } catch (e) {}
  return '';
}
function exePath(dir) {
  if (process.platform !== 'darwin') return path.join(dir, 'rife-ncnn-vulkan.exe');

  const exe = app.isPackaged ? path.join(dir, 'rife-ncnn-vulkan') : path.join(ctx.SRC, '..', 'vendor', 'rife-mac', 'rife-ncnn-vulkan');

  try { if (fs.existsSync(exe) && !(fs.statSync(exe).mode & 0o111)) fs.chmodSync(exe, 0o755); } catch (e) {}



  if (!macUnquarantined) {
    macUnquarantined = true;
    try { require('child_process').execFileSync('/usr/bin/xattr', ['-d', 'com.apple.quarantine', exe], { stdio: 'ignore', timeout: 5000 }); log('已去掉光流引擎的隔离标记'); } catch (e) {}
  }
  return exe;
}
let macUnquarantined = false;
function runOnce(args, cpu, timeoutMs) {
  return new Promise((resolve) => {
    const dir = engineDir();
    const old = macTooOld();
    if (old) { resolve({ code: -3, err: '强度调节需要 macOS 13.7 或更新（这台是 ' + old + '）', ms: 0 }); return; }
    const exe = exePath(dir);
    if (!fs.existsSync(exe)) { resolve({ code: -2, err: '引擎文件缺失：' + exe, ms: 0 }); return; }
    const full = args.concat(['-m', path.join(dir, MODELS[settings().model].dir), '-j', '1:1:2'], cpu ? ['-g', '-1'] : (testGpuFail ? ['-g', '99'] : []));
    const t0 = Date.now();
    child = execFile(exe, full, { cwd: dir, windowsHide: true, timeout: timeoutMs, maxBuffer: 4 << 20 }, (e, _so, se) => {
      child = null;
      const err = String(se || '').split(/\r?\n/).filter((l) => /fail|error|invalid|not found/i.test(l)).slice(-2).join(' ');
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, killed: !!(e && e.killed), err, ms: Date.now() - t0 });
    });
  });
}

async function runRife(args, check, reset, tag, onCpu) {
  const r1 = await runOnce(args, false, 120000);
  if (r1.killed) return { ok: false, cancelled: true };
  if (check()) return { ok: true, via: '显卡', ms: r1.ms };

  if (r1.code === -2 || r1.code === -3) return { ok: false, error: r1.err };
  log(tag + ' 显卡没出结果 code=' + r1.code + (r1.err ? ' ' + r1.err : '') + ' → 改用 CPU');
  if (onCpu) onCpu();
  reset();
  const r2 = await runOnce(args, true, 600000);
  if (r2.killed) return { ok: false, cancelled: true };
  if (check()) return { ok: true, via: 'CPU', ms: r1.ms + r2.ms };
  return { ok: false, error: '强度计算失败（显卡和 CPU 都没算出来）' + (r2.err || r1.err ? '：' + (r2.err || r1.err) : '') };
}


function killChild(force) { if (applying && !force) return; try { if (child) child.kill(); } catch (e) {} }
const waitApply = async () => { for (let i = 0; i < 600 && applying; i++) await new Promise((r) => setTimeout(r, 200)); };

function writeJpeg(img, w, h, file, q) {
  const s = img.getSize();
  const im = (s.width === w && s.height === h) ? img : img.resize({ width: w, height: h, quality: 'best' });
  fs.writeFileSync(file, im.toJPEG(q || 95));
}


async function writeResult(t, B, w, h, file, q) {
  try { if (ctx.imgwork && ctx.imgwork.flattenOver && await ctx.imgwork.flattenOver(t.file, t.inputFile, w, h, file, q)) return; } catch (e) {}
  writeJpeg(B, w, h, file, q);
}


const frameCache = new Map();
let jobSeq = 0;
async function computeFrames(t, onCpu) {
  const { preview, model } = settings();
  const key = t.id + '|' + preview + '|' + model;
  if (frameCache.has(key)) return Object.assign({ cached: true }, frameCache.get(key));
  const my = ++jobSeq;
  await waitApply();
  if (my !== jobSeq) return { ok: false, cancelled: true };
  killChild();
  const dir = path.join(WORK(), String(t.id).replace(/[^\w-]/g, '_') + '_' + preview + '_' + model.replace(/\W/g, ''));
  const inDir = path.join(dir, 'in'), outDir = path.join(dir, 'out');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(inDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  const big=!!t.originalFile;
  const B = big?null:nativeImage.createFromPath(t.file), A = big?null:nativeImage.createFromPath(t.inputFile);
  if (!big && (B.isEmpty() || A.isEmpty())) return { ok: false, error: '原图或结果图读不出来' };
  const bs = big ? imgDims(t.file) : B.getSize();
  const sc = Math.min(1, preview / Math.max(bs.width, bs.height));
  const w = Math.max(2, Math.round(bs.width * sc)), h = Math.max(2, Math.round(bs.height * sc));
  const a=path.join(inDir,'00000001.jpg'),b=path.join(inDir,'00000002.jpg');
  if(big) {
    await require('./large-transfer').withWorker(run=>run('tweenInputs',{
      original:t.inputProxy&&fs.existsSync(t.inputProxy)?t.inputProxy:t.inputFile,
      result:t.file,w,h,a,b,previewOnly:true
    }));
  }else{writeJpeg(A,w,h,a);await writeResult(t,B,w,h,b);}
  const frames = Array.from({ length: STEPS + 1 }, (_, i) => path.join(outDir, String(i + 1).padStart(8, '0') + '.jpg'));
  const check = () => frames.every((f) => { try { return fs.statSync(f).size > 0; } catch (e) { return false; } });
  const reset = () => { fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true }); };
  const r = await runRife(['-i', inDir, '-o', outDir, '-n', String(STEPS * 2), '-f', '%08d.jpg'], check, reset, '预览 ' + t.id, onCpu);
  if (my !== jobSeq) return { ok: false, cancelled: true };
  if (!r.ok) return r;
  for (let i = STEPS + 2; i <= STEPS * 2; i++) { try { fs.unlinkSync(path.join(outDir, String(i).padStart(8, '0') + '.jpg')); } catch (e) {} }
  const res = { ok: true, frames, w, h, via: r.via, ms: r.ms };
  frameCache.set(key, res);
  log('预览 ' + t.id + ' ' + w + 'x' + h + ' ×' + (STEPS + 1) + ' 档 ' + r.via + ' 模型 ' + model + ' ' + r.ms + 'ms');
  return res;
}


async function renderFinal(t, pct) {
  const big=!!t.originalFile;
  const B = big ? null : nativeImage.createFromPath(t.file);
  if (!big && B.isEmpty()) return { ok: false, error: '结果图读不出来' };
  const bs = big ? imgDims(t.file) : B.getSize();
  if (pct >= 100) return { ok: true, file: t.file, w: bs.width, h: bs.height, via: '原图', ms: 0 };
  const A = big ? null : nativeImage.createFromPath(t.inputFile);
  if (!big && A.isEmpty()) return { ok: false, error: '原图读不出来' };
  const { fine, model } = settings();
  const dir = path.join(WORK(), 'final');
  fs.mkdirSync(dir, { recursive: true });
  const a = path.join(dir, big?'a.png':'a.jpg'), b = path.join(dir, big?'b.png':'b.jpg');
  if(big){
    await require('./large-transfer').withWorker(run=>run('tweenInputs',{original:t.inputFile,result:t.file,w:bs.width,h:bs.height,a,b}));
  }else{
    writeJpeg(A, bs.width, bs.height, a, 97);
    await writeResult(t, B, bs.width, bs.height, b, 97);
  }

  const out = path.join(ctx.genDir(), 'gen_tween_' + String(t.id).replace(/[^\w-]/g, '_') + '_' + pct + '_' + Date.now() + '.png');
  const check = () => {
    try { const s = imgDims(out); return s.width === bs.width && s.height === bs.height; } catch (e) { return false; }
  };
  const reset = () => { try { fs.unlinkSync(out); } catch (e) {} };
  killChild(true);
  const r = await runRife(['-0', a, '-1', b, '-o', out, '-s', String(pct / 100)].concat(fine ? ['-x', '-z'] : []), check, reset, '贴回 ' + t.id + ' ' + pct + '%');
  if (!r.ok) return r;
  return { ok: true, file: out, w: bs.width, h: bs.height, via: r.via + ' · RIFE ' + model + (fine ? '·精细' : ''), ms: r.ms };
}


let applying = false;
async function apply(id, pct) {
  const t = taskOf(id);
  if (!eligible(t)) return { ok: false, error: '这张没有原图，调不了强度' };
  if (applying) return { ok: false, error: '上一张还在贴，等一下' };
  applying = true;
  try {
    pct = Math.max(0, Math.min(100, Math.round(Number(pct) / 5) * 5));
    const fr = await renderFinal(t, pct);
    if (!fr.ok) { ctx.olog('🎚 强度 ' + pct + '%：' + (fr.error || '计算失败'), 'err'); return fr; }
    const canReplace = t.layerId != null && t.layerDoc != null && ctx.psConnected && ctx.psConnected() && ctx.bridgeVer && ctx.bridgeVer() >= 71;
    const base = { path: fr.file, selection: t.selection || null, antiMode: t.antiMode || 0 };
    const r = canReplace
      ? await ctx.sendToPSAwait({ action: 'replacePlaced', params: Object.assign(base, { docId: t.layerDoc, layerId: t.layerId, w: fr.w, h: fr.h }) }, 0)
      : await ctx.sendToPSAwait({ action: 'placeImage', params: Object.assign(base, { docId: t.docId || null }) }, 0);
    const res = (r && r.result) || {};
    if (!r || !r.ok || !(res.replaced || res.placed)) {
      const err = (r && r.error) || res.error || res.note || '贴回没成功';
      ctx.olog('🎚 强度 ' + pct + '% 贴回失败：' + err, 'err');
      return { ok: false, error: err };
    }
    const ids = Array.isArray(res.layerIds) ? res.layerIds : [];
    const patch = { status: 'placed', tweenPct: pct };
    if (ids[0] != null) { patch.layerId = ids[0]; patch.layerDoc = res.docId != null ? res.docId : (t.layerDoc != null ? t.layerDoc : t.docId || null); }
    ctx.genTaskUpdate(t, patch);
    let mode, msg;
    if (res.replaced) { mode = 'replaced'; msg = '已替换 PS 里那层'; }
    else if (res.hidOld) { mode = 'hid'; msg = '已贴成新图层，原来那层已隐藏（' + (res.reason || '无法原地替换') + '）'; }
    else { mode = 'placed'; msg = '已贴入 PS（新图层）' + (t.layerId != null && !canReplace ? '——PS 里的插件还是旧版，完全退出并重启一次 PS 后才能原地替换' : ''); }
    ctx.olog('🎚 强度 ' + pct + '% · ' + msg + ' · ' + fr.via + ' ' + fr.ms + 'ms');
    if (res.note) log('贴回 note: ' + res.note);
    if (mode !== 'replaced' && ctx.settleChartIfOn) ctx.settleChartIfOn(patch.layerDoc != null ? patch.layerDoc : (t.docId || null));
    return { ok: true, mode, msg, pct };
  } catch (e) {
    ctx.olog('🎚 强度贴回异常：' + ((e && e.message) || e), 'err');
    return { ok: false, error: String((e && e.message) || e) };
  } finally {
    applying = false;
  }
}


let win = null, idleTimer = null, topTimer = null, clickTimer = null, lastDown = true, curId = null;
function raise() {
  try {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (!(ctx.win32RaiseTop && ctx.win32RaiseTop(win))) win.moveTop();
  } catch (e) {}
}
const prevOnTop = ctx.viewerOnTop;
ctx.viewerOnTop = () => { if (prevOnTop) prevOnTop(); raise(); };


function boundsFor(t) {
  const pw = ctx.cardWins && ctx.cardWins.progress;
  const ref = (pw && !pw.isDestroyed() && pw.isVisible()) ? pw.getBounds() : null;
  const pt = ref ? { x: Math.round(ref.x + ref.width / 2), y: Math.round(ref.y + ref.height / 2) } : screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const sz = imgDims(t.file);
  const ar = (sz.width && sz.height) ? sz.width / sz.height : 1;
  const gap = 8;
  const right = ref ? (wa.x + wa.width) - (ref.x + ref.width) - gap : wa.width;
  const left = ref ? ref.x - wa.x - gap : 0;
  const side = right >= left ? 'right' : 'left';
  const availW = Math.max(right, left) - PAD * 2;
  let ih = Math.min(wa.height - 24 - PAD * 2, 860);
  let iw = ih * ar;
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
const sameBounds = (a, b) => a && b && a.x === b.x && a.y === b.y;
function ensureWin(b) {

  if (win && !win.isDestroyed() && !sameBounds(win.getBounds(), b)) destroy('换位置');
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow(ctx.glassWinOpts(ctx.popupOpts('tween', b)));
  if (ctx.popupWatch) ctx.popupWatch('tween', win);
  if (ctx.popupCancel) ctx.popupCancel('tween');
  win._isTween = true;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.on('closed', () => { win = null; });
  win._queue = [];

  win.webContents.on('did-finish-load', () => {
    win._ready = true;
    const q = win._queue; win._queue = [];
    for (const [ch, p] of q) { try { win.webContents.send(ch, p); } catch (e) {} }
  });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'tween.html'));
  return win;
}
function send(ch, payload) {
  if (!win || win.isDestroyed()) return;
  if (!win._ready) { win._queue.push([ch, payload]); return; }
  try { win.webContents.send(ch, payload); } catch (e) {}
}

function pollClick() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const nat = ctx.win32 && ctx.win32();
  if (!nat || !nat.GetAsyncKeyState) return;
  const down = ((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2)) & 0x8000) !== 0;
  if (down && !lastDown) {
    const p = screen.getCursorScreenPoint();
    const inside = (b) => b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    const pw = ctx.cardWins && ctx.cardWins.progress;
    if (!inside(win.getBounds()) && !(pw && !pw.isDestroyed() && pw.isVisible() && inside(pw.getBounds()))) hide('点了弹窗外面');
  }
  lastDown = down;
}
function itemsFor(t) {
  const tasks = (ctx.getGenTasks && ctx.getGenTasks()) || [];
  const batch = tasks.filter((x) => (t.batchId ? x.batchId === t.batchId : x.id === t.id) && eligible(x));
  return batch.map((x) => ({ id: x.id, thumb: fileUrl(x.thumb || x.file), full: fileUrl(x.mid || x.file), pct: x.tweenPct != null ? x.tweenPct : 100, antiMode: x.antiMode || 0 }));
}
async function select(id) {
  const t = taskOf(id);
  if (!eligible(t)) { send('tween-state', { id, state: 'error', msg: '这张没有原图，调不了强度' }); return; }
  curId = id;
  send('tween-state', { id, state: 'computing', msg: '准备中…' });
  let res;
  try { res = await computeFrames(t, () => send('tween-state', { id, state: 'computing', msg: '显卡算不动，改用 CPU 计算中…' })); }
  catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
  if (res.cancelled || curId !== id) return;
  if (!res.ok) { send('tween-state', { id, state: 'error', msg: res.error || '计算失败' }); ctx.olog('🎚 强度预览失败：' + (res.error || ''), 'err'); return; }
  send('tween-frames', { id, frames: res.frames.map(fileUrl), via: res.via, ms: res.ms, cached: !!res.cached });
}
async function open(id) {
  const t = taskOf(id);
  if (!eligible(t)) { ctx.olog('🎚 这张没有原图（文生图/原图已被清理），调不了强度', 'err'); return; }
  clearTimeout(idleTimer); idleTimer = null;
  const items = itemsFor(t);
  const w = ensureWin(boundsFor(t));
  const ui = (ctx.config && ctx.config.ui) || {};
  send('tween-data', { items, index: Math.max(0, items.findIndex((x) => x.id === id)), accent: ui.accent || null, blind: ui.featureNotes === false });
  try { w.setOpacity(1); } catch (e) {}
  try { w.showInactive(); } catch (e) {}
  raise();
  clearInterval(topTimer); topTimer = setInterval(raise, 350);
  lastDown = true;
  clearInterval(clickTimer); clickTimer = setInterval(pollClick, 60);
  log('打开 ' + id + '（同批可调 ' + items.length + ' 张）');
  select(id);
}
function hide(why) {
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;
  jobSeq++; killChild(); curId = null;
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) {
    try { win.setOpacity(0); } catch (e) {}
    try { win.hide(); } catch (e) {}
    try { win.setOpacity(1); } catch (e) {}
    try { if (ctx.assertTopmost) ctx.assertTopmost('强度弹窗收起'); } catch (e) {}
  }
  clearTimeout(idleTimer);
  const km = keepMs();
  if (km <= 0) { destroy('弹窗保留设为 0'); return; }
  idleTimer = setTimeout(() => destroy('空闲超时'), km);
  log('收起 · ' + (why || ''));
}
function destroy(why) {
  if (applying) { const t = setTimeout(() => destroy(why), 2000); try { t.unref && t.unref(); } catch (e) {} return; }
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;
  clearTimeout(idleTimer); idleTimer = null;
  jobSeq++; killChild();
  if (win && !win.isDestroyed()) { try { win.setOpacity(0); } catch (e) {} try { win.destroy(); } catch (e) {} }
  win = null;

  frameCache.clear();
  try { fs.rmSync(WORK(), { recursive: true, force: true }); } catch (e) {}
  try { if (ctx.assertTopmost) ctx.assertTopmost('强度弹窗销毁'); } catch (e) {}
  log('销毁 · ' + (why || ''));
}

try { fs.rmSync(WORK(), { recursive: true, force: true }); } catch (e) {}

ipcMain.handle('tween-open', (_e, id) => {
  setImmediate(() => { open(id).catch((e) => log('打开失败 ' + (e && e.message))); });
  return { ok: true };
});
ipcMain.handle('tween-select', (_e, id) => { setImmediate(() => { select(id).catch((e) => log('切换失败 ' + (e && e.message))); }); return { ok: true }; });
ipcMain.handle('tween-apply', (_e, p) => apply(p && p.id, p && p.pct));
ipcMain.on('tween-close', () => hide('页面关闭'));

module.exports = { _test: { computeFrames, renderFinal, imgDims, gpuFail: (v) => { testGpuFail = !!v; } } };
