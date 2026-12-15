



const { BrowserWindow, ipcMain, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const ctx = require('./ctx');
require('./skin-mask');

let win = null, ready = null, idleT = null, seq = 0;
const pend = new Map();
const memo = new Map();

ipcMain.on('imgwork-done', (_e, d) => {
  if (!d) return;
  if (d.id === 0 && d.ready) { if (ready && ready.resolve) ready.resolve(); return; }
  const r = pend.get(d.id);
  if (r) { pend.delete(d.id); r(d); }
});

function ensureWin() {
  if (win && !win.isDestroyed() && ready) return ready.promise;
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  ready = { promise, resolve };
  win = new BrowserWindow({
    show: false, width: 200, height: 200, skipTaskbar: true, focusable: false,
    webPreferences: { preload: path.join(ctx.SRC, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.on('closed', () => { win = null; ready = null; for (const r of pend.values()) r({ error: '图片工坊已关闭' }); pend.clear(); });
  win.webContents.on('render-process-gone', () => { try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) {} });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'imgwork.html'));
  return promise;
}
let opening = 0, queuedAnalysis = 0;
function releaseIdle() {
  if (opening || pend.size || !win || win.isDestroyed()) return;
  clearTimeout(idleT);
  win.destroy();
}
ctx.releaseImageAnalysis = () => {
  if (!require('./studio-load').current().compact || queuedAnalysis) return;
  releaseIdle();
  require('./skin-mask').releaseIdle();
};
function touchIdle() {
  clearTimeout(idleT);
  idleT = setTimeout(() => {
    if (pend.size || opening || (queuedAnalysis && !require('./studio-load').current().critical)) touchIdle();
    else releaseIdle();
  }, require('./studio-load').current().idleMs);
}


function pngMayHaveAlpha(buf) {
  try {
    if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50) return false;
    const colorType = buf[25];
    if (colorType === 4 || colorType === 6) return true;
    let off = 8;
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8);
      if (type === 'tRNS') return true;
      if (type === 'IDAT' || type === 'IEND') break;
      off += 12 + len;
    }
  } catch (e) {}
  return false;
}
const isJpeg = (b) => b.length > 2 && b[0] === 0xFF && b[1] === 0xD8;
const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
const u8 = (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);


async function runJob(job, timeoutMs) {
  opening++;
  try { await ensureWin(); } finally { opening--; }
  touchIdle();
  const id = ++seq;
  return new Promise((resolve) => {
    const t = setTimeout(() => { pend.delete(id); resolve({ error: '转码超时' }); }, timeoutMs || 60000);
    pend.set(id, (d) => { clearTimeout(t); touchIdle(); resolve(d); });
    try { win.webContents.send('imgwork-job', Object.assign({ id }, job)); }
    catch (e) { clearTimeout(t); pend.delete(id); resolve({ error: String(e && e.message || e) }); }
  });
}


async function losslessWebpForUpload(bytes, mime, limit, signal) {
  signal?.throwIfAborted();
  const worker = utilityProcess.fork(path.join(__dirname, 'upscale-webp-worker.js'), [], { stdio: 'ignore', serviceName: 'Life-ai 超分无损编码' });
  let timeout, onAbort;
  try {
    const result = await new Promise((resolve, reject) => {
      worker.once('exit', code => reject(new Error('无损编码进程退出（' + code + '）')));
      worker.once('message', resolve);
      onAbort = () => reject(signal.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      timeout = setTimeout(() => reject(new Error('无损编码超时')), 55000);
      worker.postMessage({ bytes, mime, limit });
    });
    if (result.oversized) return null;
    if (!result.bytes?.byteLength) throw new Error(result.error || '无损编码没有返回图片');
    return Buffer.from(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength);
  } finally {
    clearTimeout(timeout);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
    worker.kill();
  }
}

async function encodeWebpForUpload(buf, maxBytes) {
  const result = await runJob({ bytes: u8(buf), to: 'webp', quality: 1, maxBytes }, 55000);
  if (result.error || !result.bytes) throw new Error(result.error || '无法编码透明 WebP');
  return Buffer.from(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength);
}

async function convertFor(file, fmt) {
  const t0 = Date.now();
  let buf;
  try { buf = await fs.promises.readFile(file); } catch (e) { return file; }
  let to = null, checkAlpha = false;
  if (fmt === 'png' && !isPng(buf)) to = 'png';
  else if (fmt === 'jpg' && !isJpeg(buf)) { to = 'jpg'; checkAlpha = isPng(buf) ? pngMayHaveAlpha(buf) : true; }
  if (!to) return file;
  const r = await runJob({ bytes: u8(buf), to, quality: 0.95, checkAlpha: !!checkAlpha });
  if (r.keep === 'alpha') { try { ctx.dlog('[imgwork] ' + path.basename(file) + ' 带透明，保持 PNG'); } catch (e) {} return file; }
  if (r.error || !r.bytes) { try { ctx.dlog('[imgwork] 转' + to + '失败，原样贴回: ' + (r.error || '无数据')); } catch (e) {} return file; }

  const out = file.replace(/\.[a-z0-9]+$/i, '') + '.ret.' + to;
  try { await fs.promises.writeFile(out, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)); }
  catch (e) { return file; }
  try { ctx.dlog('[imgwork] ' + path.basename(file) + ' → ' + to.toUpperCase() + ' ' + r.w + 'x' + r.h + ' ' + (Date.now() - t0) + 'ms'); } catch (e) {}
  return out;
}
const originalTransfer = file => !!file && /^gen_original_/i.test(path.basename(file));
function prepareForReturn(file, fmt) {
  if (originalTransfer(file)) return Promise.resolve(file);
  if (!file || !(fmt === 'jpg' || fmt === 'png')) return Promise.resolve(file);
  const k = file + '|' + fmt;
  let p = memo.get(k);
  if (p) {

    return p.then((out) => {
      if (out === file || fs.existsSync(out)) return out;
      memo.delete(k);
      return prepareForReturn(file, fmt);
    });
  }
  p = convertFor(file, fmt).catch(() => file);
  memo.set(k, p);
  if (memo.size > 400) memo.delete(memo.keys().next().value);
  return p;
}
const returnFormat = () => {
  const f = ctx.config && ctx.config.gen && ctx.config.gen.returnFormat;
  return (f === 'legacy' || f === 'png' || f === 'jpg') ? f : 'jpg';
};












async function readRecipe(file) {
  try { return require('v8').deserialize(await fs.promises.readFile(file + '.corr')); }
  catch { return null; }
}
async function restoreCorrection(task, keep, previous, expected) {
  const r = await readRecipe(task.file);
  const saved = (keep === 'align' ? r?.geometry : r?.calib) ? r : null;


  const restored = await postProcess(task.rawFile, task.inputFile, {
    align: !saved || keep === 'align', calib:keep === 'calib', keep, saved,
    forceAlign:previous.includes('A'), forceCalib:previous.includes('C')
  }, task.selection);
  if (restored.error) throw Error(restored.error);
  if (!saved) {
    const found = correctionReport(restored.align, restored.calib)[keep];
    if (!found || (expected && ['before','after','person','skinOnly','noop'].some(k =>
      expected[k] != null && expected[k] !== found[k]))) throw Error('无法复原这张旧回图的另一项处理');
  }
  if (!restored.changed) throw Error('未能恢复单项处理');
  rememberAlphaBox(restored.file, restored.box);
  return restored;
}

const memoryLane = require('./large-transfer').adaptiveLane();
function postProcess(file,origFile,want,sel) {
  if (!originalTransfer(file)) return renderCorrection(file,origFile,want,sel,false);
  queuedAnalysis++;
  return memoryLane(async () => {
    const proxy = origFile?.replace(/\.\w+$/,'.proxy.png');
    const source = proxy && fs.existsSync(proxy) ? proxy : origFile;

    if (!source || (source===origFile && !fs.existsSync(proxy))) return {error:'缺少原图分析副本'};


    return renderCorrection(file,source,want,sel,true);
  }).finally(() => { queuedAnalysis--; if (!queuedAnalysis) touchIdle(); });
}
async function renderCorrection(file, origFile, want, sel, keepSize) {
  const t0 = Date.now();
  let a, o;
  try {
    let sampleFile=file;
    if (keepSize) {
      sampleFile=file.replace(/\.\w+$/,'.proxy.png');
      if (!fs.existsSync(sampleFile)) await require('./large-transfer').review(file);
    }
    [a,o]=await Promise.all([fs.promises.readFile(sampleFile),fs.promises.readFile(origFile)]);
  }
  catch (e) { return { error: '读不到图片（' + ((e && e.code) || e) + '）' }; }
  const fmt = returnFormat(), smart = !(ctx.config && ctx.config.gen && ctx.config.gen.toSmartObject === false);
  const to = keepSize || want.single || want.keep ? 'png' : smart && (fmt === 'jpg' || fmt === 'png') ? fmt : (isPng(a) ? 'png' : 'jpg');
  const sw = sel && sel.right - sel.left, sh = sel && sel.bottom - sel.top;



  const limRaw = ctx.config && ctx.config.gen ? Number(ctx.config.gen.alignLimit) : NaN;
  const aspectLim = Number.isFinite(limRaw) ? Math.max(0, Math.min(0.5, limRaw / 100)) : 0.15;


  const fitW = sw > 0 ? Math.round(sw) : 0, fitH = sh > 0 ? Math.round(sh) : 0;
  const r = await runJob({ kind: 'post', analyzeOnly:!!keepSize, bytes: u8(a), orig: u8(o), to, quality: 0.95, align: !!want.align, calib: !!want.calib,
    fullW: fitW, fullH: fitH, fitW:keepSize||want.single ? 0 : fitW, fitH:keepSize||want.single ? 0 : fitH, aspectLim,
    saved:want.saved, keep:want.keep, combined:want.combined, saveRecipe:want.saveRecipe,
    subject:want.subject, aligned:want.aligned,
    baseGeometry:want.combined && want.calib ? (await readRecipe(file))?.geometry : undefined,
    forceAlign:!!want.forceAlign, forceCalib:!!want.forceCalib }, 54000);
  if (r.error) return { error: r.error };
  const ms = Date.now() - t0;
  try { ctx.dlog('[post] ' + path.basename(file) + ' 对齐=' + JSON.stringify(r.align) + ' 校准=' + JSON.stringify(r.calib) + ' 共' + ms + 'ms'); } catch (e) {}

  const savePrev = (target) => {
    try {
      if (!target) return;
      const base = target.replace(/\.[a-z0-9]+$/i, '');
      if (r.thumb) fs.writeFileSync(base + '.thumb.jpg', Buffer.from(r.thumb.buffer, r.thumb.byteOffset, r.thumb.byteLength));
      if (r.mid) fs.writeFileSync(base + '.mid.jpg', Buffer.from(r.mid.buffer, r.mid.byteOffset, r.mid.byteLength));
    } catch (e) {}
  };
  if (!r.changed) { savePrev(file); return { changed: false, file, align: r.align, calib: r.calib, box: r.box || null, ms }; }
  const suffix = (r.aligned ? '.aln' : '') + (r.calibrated ? '.cal' : '');
  const base = file.replace(/\.[a-z0-9]+$/i, '');
  const tail = (suffix || '.fit') + '.' + r.ext;
  let out = base + tail;
  if (fs.existsSync(out)) out = base + '.' + Date.now().toString(36) + '-' + (++seq) + tail;
  try {
    if(keepSize) {
      const correct = stage => require('./large-transfer').withWorker(run =>
        run('correct',{file, target:out, geometry:r.geometry, cal:r.cal, stage}));
      const fast = process.platform === 'win32' && ctx.config?.gen?.autoReturn !== false &&
        ctx.config?.gen?.toSmartObject !== false && ctx.psConnected?.() && !want.single;
      const result = fast ? await require('./ps-return-psd').prepare(out, correct) : await correct();
      r.box=result.box;
    } else await fs.promises.writeFile(out, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength));
  }
  catch (e) { return { error: '写不了处理结果（' + ((e && e.code) || e) + '）' }; }
  savePrev(out);
  if (r.recipe) {
    try { await fs.promises.writeFile(out + '.corr', require('v8').serialize(r.recipe)); }
    catch (e) { ctx.dlog?.('[post] 保存单项处理参数失败 ' + e.message); }
  }
  return { changed: true, file: out, align: r.align, calib: r.calib, box: r.box || null, ms };
}

async function calibrate(file, origFile) {
  const r = await postProcess(file, origFile, { calib: true });
  if (r.error) return { error: r.error };
  const c = r.calib || {};
  if (!r.changed) return { ok: false, reason: c.reason, stats: c.stats };
  return { ok: true, file: r.file, stats: c.stats, ms: r.ms };
}


function alignWords(s) {
  const out = [], dx = s.shift ? s.shift[0] : 0, dy = s.shift ? s.shift[1] : 0;
  const px = (v) => Math.round(Math.abs(v));
  if (px(dx) >= 1) out.push((dx > 0 ? '往左挪 ' : '往右挪 ') + px(dx));
  if (px(dy) >= 1) out.push((dy > 0 ? '往上挪 ' : '往下挪 ') + px(dy));
  const [kx, ky] = s.scale || [0, 0], pct = (v) => Math.abs(v).toFixed(Math.abs(v) < 1 ? 2 : 1) + '%';
  if (Math.abs(kx - ky) < 0.1 && Math.abs(kx) >= 0.05) out.push((kx > 0 ? '缩小 ' : '放大 ') + pct((kx + ky) / 2));
  else {
    if (Math.abs(kx) >= 0.05) out.push((kx > 0 ? '横向缩小 ' : '横向放大 ') + pct(kx));
    if (Math.abs(ky) >= 0.05) out.push((ky > 0 ? '竖向缩小 ' : '竖向放大 ') + pct(ky));
  }
  if (Math.abs(s.rot || 0) >= 0.05) out.push('转回 ' + Math.abs(s.rot).toFixed(1) + '°');
  let t = out.join('、') || '微调';
  if (s.aspect && (s.aspect[0] || s.aspect[1])) t += '；AI 出图比例和选区差 ' + Math.abs(s.aspect[0] || s.aspect[1]).toFixed(1) + '%，多半是这个造成的';
  if (s.subject) t = (s.subject.local ? '人物分区对齐' : '人物整体对齐') + '，复核 ' + s.subject.count + ' 处，' + t;
  if (s.gap >= 1) t += '，边缘缺口约 ' + s.gap + ' 像素，已限制局部形变';
  const check = s.subject || s;
  if (Number.isFinite(check.p90)) t += '，90% 匹配点偏差不超过 ' + check.p90 + ' 像素';
  return t;
}





const correctionWarnings = new Map();
function rememberCorrectionWarnings(file, warnings, report) {
  correctionWarnings.set(file, {warnings, report});
  if (correctionWarnings.size > 400) correctionWarnings.delete(correctionWarnings.keys().next().value);
  return file;
}
const warningsFor = file => [...(correctionWarnings.get(file)?.warnings || [])];
const reportFor = file => correctionWarnings.get(file)?.report;
function correctionReport(a, c) {
  const report = {};
  if (a?.ok) report.align = a.noop ? {noop:true, reason:a.reason} :
    {before:a.stats?.subject?.before??a.stats?.before, after:a.stats?.subject?.after??a.stats?.after, forced:!!a.stats?.forced, change:alignWords(a.stats || {})};
  if (c?.ok) {
    const s = c.stats || {};
    report.calib = s.skinOnly ? {skinOnly:true,skin:s.skin} :
      {before:s.beforeMed, after:s.afterMed, fraction:s.inlierFrac, local:s.localCells, chroma:s.chroma, skin:s.skin, neutral:s.neutral,person:!!s.person,forced:!!s.forced};
  }
  return report;
}

async function autoFix(file, inputFile, prefix, sel, opt) {

  const want = {
    align: !(opt?.noAlign ?? (ctx.config?.gen?.autoAlignOn===false)),
    calib: !(opt?.noCalib ?? (ctx.config?.gen?.autoCalOn===false)),
    forceAlign:opt?.forceAlign,forceCalib:opt?.forceCalib,
    single:opt?.single, combined:opt?.combined, aligned:opt?.aligned, subject:opt?.subject, saveRecipe:true
  };
  if (!(want.align || want.calib) || !file) return file;
  prefix = prefix || '';
  const say = (m, lv) => { try { ctx.olog(m, lv); } catch (e) {} };
  const names = [want.align && '自动对齐', want.calib && '整体校准'].filter(Boolean).join(' / ');
  if (!inputFile || !fs.existsSync(inputFile)) { say(prefix + names + '：没有原选区截图可对照，按原图贴回'); return rememberCorrectionWarnings(file, [names + '未完成，缺少原选区截图']); }
  const r = await postProcess(file, inputFile, want, sel);
  if (r.error) { say(prefix + names + '出错（' + r.error + '），按原图贴回', 'err'); return rememberCorrectionWarnings(file, [names + '未完成，' + r.error]); }
  const a = r.align, c = r.calib;
  const warnings = [];
  if (want.align && !a?.ok) warnings.push('自动对齐未完成，' + (a?.reason || '未返回校正结果'));
  if (want.calib && !c?.ok) warnings.push('自动校色未完成，' + (c?.reason || '未返回校正结果'));
  if (a) {
    const s = a.stats || {};
    if (!a.ok) say(prefix + '📐 自动对齐：不挪——' + a.reason + '，按原样贴回');
    else if (a.noop) say(prefix + '📐 自动对齐：' + a.reason + '，不用挪');
    else say(prefix + '📐 ' + (s.forced?'强制':'自动') + '对齐：错位 ' + (s.subject?.before??s.before) + ' → ' + (s.subject?.after??s.after) + ' 像素（' + alignWords(s) + '；参与计算 ' + (s.subject?.count??s.inliers) + ' 处，用时 ' + (a.ms / 1000).toFixed(1) + ' 秒）');
  }
  if (c) {
    const s = c.stats || {};
    if (s.skin) say(prefix + '🎨 肤色校准，平均色度偏差 ' + s.skin.before + ' → ' + s.skin.after + '（复核 ' + s.skin.count + ' 个皮肤采样点）');
    if (s.neutral) say(prefix + '🎨 近灰区域校准，平均色度偏差 ' + s.neutral.before + ' → ' + s.neutral.after + '（复核 ' + s.neutral.count + ' 个采样点）');
    if (s.skinOnly) {
      warnings.push('自动校色已执行，仅校正皮肤，部分区域仍有色差');
      say(prefix + '🎨 整体校色未通过，仅应用肤色校准。' + c.reason);
    }
    if (c.ok && s.chroma) {
      const { before, after } = s.chroma;
      if (after >= 8 || (after >= 4 && after > before + .5)) warnings.push('自动校色已执行，部分区域仍有色差（色度偏差 P90 ' + before + ' → ' + after + '）');
    }
    if (!c.ok) say(prefix + '🎨 整体校准：不校——' + c.reason + '，按原图贴回');
    else if (!s.skinOnly) say(prefix + '🎨 ' + (s.forced?'强制':'') + (s.person?'人物校色':'整体校准') + '：偏色 ' + s.beforeMed + ' → ' + s.afterMed + '（参与计算 ' + Math.round((s.inlierFrac || 0) * 100) + '%，用时 ' + (c.ms / 1000).toFixed(1) + ' 秒）' +
      (s.chroma?'，局部色度偏差 P90 '+s.chroma.before+' → '+s.chroma.after+'（复核 '+s.chroma.count+' 个采样点）':''));
  }
  const finalFile = r.changed ? r.file : file;

  rememberAlphaBox(finalFile, r.box);
  return rememberCorrectionWarnings(finalFile, warnings, correctionReport(a,c));
}



const alphaBoxes = new Map();
function rememberAlphaBox(file, box) {
  if (!file) return;
  if (box && Array.isArray(box) && box.length === 4) alphaBoxes.set(file, box.map((v) => Math.max(0, Math.min(1, Number(v) || 0))));
  else alphaBoxes.delete(file);
  if (alphaBoxes.size > 400) alphaBoxes.delete(alphaBoxes.keys().next().value);
}
const alphaBoxFor = (file) => (file && alphaBoxes.get(file)) || null;


async function autoFixB64(files, imageB64, dir, namePrefix, logPrefix, sel) {
  if (!files || !files.length) return files;
  if (ctx.config?.gen?.autoCalOn===false && ctx.config.gen.autoAlignOn===false) return files;
  let inFile = null;
  try {
    const buf = Buffer.from(imageB64 || '', 'base64');
    if (buf.length) {
      inFile = path.join(dir, namePrefix + Date.now() + '_in' + (isPng(buf) ? '.png' : '.jpg'));
      await fs.promises.writeFile(inFile, buf);
    }
  } catch (e) { inFile = null; }
  const out = [];
  for (const f of files) out.push(await autoFix(f, inFile, logPrefix, sel));
  return out;
}




async function flattenOver(file, underFile, w, h, outFile, q) {
  let a, o;
  try { a = await fs.promises.readFile(file); } catch (e) { return false; }
  if (!isPng(a) || !pngMayHaveAlpha(a)) return false;
  try { o = await fs.promises.readFile(underFile); } catch (e) { return false; }
  const r = await runJob({ kind: 'flatten', bytes: u8(a), orig: u8(o), w, h, quality: (q || 95) / 100 }, 60000);
  if (r.error || !r.bytes) { try { ctx.dlog('[imgwork] 垫底转 JPEG 失败: ' + (r.error || '无数据')); } catch (e) {} return false; }
  try { await fs.promises.writeFile(outFile, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)); } catch (e) { return false; }
  return true;
}





const bleedMemo = new Map();
async function bleedFile(file, sel, sides, E) {
  const selW = sel.right - sel.left, selH = sel.bottom - sel.top;
  if (!file || !(selW > 0 && selH > 0)) return null;
  const key = [file, selW, selH, sides.l ? 1 : 0, sides.t ? 1 : 0, sides.r ? 1 : 0, sides.b ? 1 : 0, E ? E.x + ',' + E.y : ''].join('|');
  const hit = bleedMemo.get(key);
  if (hit && fs.existsSync(hit.file)) return hit;
  let buf;
  try { buf = await fs.promises.readFile(file); } catch (e) { return null; }
  const png = isPng(buf);
  const r = await runJob({ kind: 'bleed', bytes: u8(buf), sides, selW, selH, E: E || null, png, quality: 0.97 }, 60000);
  if (r.error || !r.bytes) { try { ctx.dlog('[bleed] ' + path.basename(file) + ' 补出血失败，照原图贴: ' + (r.error || '无数据')); } catch (e) {} return null; }
  const out = file.replace(/\.[a-z0-9]+$/i, '') + '.bld.' + (png ? 'png' : 'jpg');
  try { await fs.promises.writeFile(out, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)); } catch (e) { return null; }
  const res = { file: out, pad: r.pad, w: r.w, h: r.h, kx: r.kx, ky: r.ky };
  bleedMemo.set(key, res);
  if (bleedMemo.size > 200) bleedMemo.delete(bleedMemo.keys().next().value);
  return res;
}



async function videoFrame(file, t, outFile) {
  const url = 'file:///' + String(file).replace(/\\/g, '/');
  const r = await runJob({ kind: 'vframe', url, t: t || 0 }, 30000);
  if (r.error || !r.bytes) return { error: r.error || '取帧失败' };
  const out = outFile || file.replace(/\.[a-z0-9]+$/i, '') + '.jpg';
  try { await fs.promises.writeFile(out, Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength)); }
  catch (e) { return { error: '写不了视频帧（' + ((e && e.code) || e) + '）' }; }
  return { file: out, w: r.w, h: r.h, dur: r.dur };
}

ctx.imgwork = { prepareForReturn, returnFormat, pngMayHaveAlpha, calibrate, postProcess, autoFix, autoFixB64, warningsFor, reportFor, alphaBoxFor, restoreCorrection, flattenOver, videoFrame, bleedFile, encodeWebpForUpload, losslessWebpForUpload };
module.exports = ctx.imgwork;
