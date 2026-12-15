








'use strict';
const { ipcMain, utilityProcess } = require('electron');
const fs = require('fs');
const path = require('path');
const ctx = require('./ctx');

const MIN = 256, MAX = 1600, STEP = 64;
const snap = (v) => { const n = Math.round((Number(v) || MIN) / STEP) * STEP; return n < MIN ? MIN : n > MAX ? MAX : n; };
const cfg = () => { const c = ctx.config; if (!c.thumbs || typeof c.thumbs !== 'object') c.thumbs = { w: 0 }; return c.thumbs; };
const curW = () => (Number(cfg().w) === 0 ? 0 : snap(cfg().w));
const preference = () => ({ ok: true, w: curW(), manualW: snap(cfg().manualW || curW() || 384), min: MIN, max: MAX, step: STEP });
const log = (m) => { try { ctx.dlog('[thumbs] ' + m); } catch (e) {} };

const base = (f) => String(f).replace(/\.[a-z0-9]+$/i, '');
const variantPath = (f, w) => (w >= MAX && fs.existsSync(base(f) + '.mid.jpg') ? base(f) + '.mid.jpg' : base(f) + '.t' + w + '.jpg');

function dims(file) {
  try {
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(65536); const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
    if (n > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      for (let i = 2; i + 9 < n;) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch (e) {}
  return null;
}

ctx.imageDimensions = dims;

async function dropOthers(file, keep) {
  const b = base(file), deletes = [];
  for (let width = MIN + STEP; width <= MAX; width += STEP) {
    const old = b + '.t' + width + '.jpg';
    if (old !== keep) deletes.push(fs.promises.unlink(old).catch(()=>{}));
  }
  await Promise.all(deletes);
}

async function make(file, w, adjacent = false) {
  if (!file || !fs.existsSync(file) || /\.(mp4|webm|mov)$/i.test(file)) return null;
  const out = variantPath(file, w);
  if (fs.existsSync(out)) { const d = dims(out); return d ? { file, path: out, w, iw: d.w, ih: d.h } : null; }
  const mid = base(file) + '.mid.jpg';
  const usePreview=/^(gen_original_|input_[0-9a-f]{8}-)/i.test(path.basename(file));
  const proxy = base(file) + '.proxy.png';
  const src = fs.existsSync(mid) && (usePreview || (dims(mid) || { w: 0 }).w >= w)
    ? mid : usePreview && fs.existsSync(proxy) ? proxy : file;
  if (adjacent && src !== mid) return null;
  const r = await workerCall({ src, out, w });
  if (!r || !r.ok) { log('生成失败 ' + file + ' ' + ((r && r.error) || '')); return null; }
  await dropOthers(file, out);
  return { file, path: out, w, iw: r.iw, ih: r.ih };
}



const IDLE_KILL_MS = 4000, ACTIVE_IDLE_MS = 16000;
let worker = null, idleT = null, seq = 0;
const pend = new Map();
function getWorker() {
  if (worker) return worker;
  const w = utilityProcess.fork(path.join(__dirname, 'thumbs-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 缩略图' });
  w.stdout && w.stdout.on('data', () => {});
  w.stderr && w.stderr.on('data', () => {});
  w.on('message', (m) => { const p = pend.get(m && m.id); if (p) { pend.delete(m.id); p(m); } });
  w.on('exit', () => {

    for (const [id, p] of pend) if (p.worker === w) {
      pend.delete(id);
      p({ ok: false, error: '缩略图进程退出' });
    }
    if (worker === w) worker = null;
  });
  worker = w;
  return w;
}
function workerCall(args) {
  clearTimeout(idleT); idleT = null;
  return new Promise((resolve) => {
    let w;
    try { w = getWorker(); } catch (e) { resolve({ ok: false, error: '缩略图进程起不来: ' + e.message }); return; }
    const id = ++seq;
    const tmo = setTimeout(() => { if (pend.delete(id)) resolve({ ok: false, error: '超时' }); }, 30000);
    const finish = m => { clearTimeout(tmo); resolve(m); };
    finish.worker = w;
    pend.set(id, finish);
    w.postMessage(Object.assign({ id }, args));
  });
}
function idleKill() {
  clearTimeout(idleT);
  if (!worker) return;


  const card = ctx.cardWins?.progress;
  const busy = card && !card.isDestroyed() && card.isVisible() &&
    ctx.getGenTasks?.().some(t => t.status === 'running');
  idleT = setTimeout(() => {
    if (!queue.length && !pend.size && worker) {
      try { worker.kill(); } catch (e) {}
      worker = null;
    }
  }, require('./studio-load').current().critical ? 1500 : busy ? ACTIVE_IDLE_MS : IDLE_KILL_MS);
}

const queue = [];
const queued = new Set();


const failed = new Map();
const FAIL_TTL = 5 * 60 * 1000;
const isFailed = (f) => {
  const t = failed.get(f);
  if (!t) return false;
  if (Date.now() - t > FAIL_TTL) { failed.delete(f); return false; }
  return true;
};
let running = false;
async function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) { idleKill(); return; }
  running = true;
  let r = null;
  try { r = await make(job.file, job.w, job.adjacent); } catch (e) {
    log('生成失败 ' + job.file + ' ' + e.message);
  }
  queued.delete(job.file + '|' + job.w);
  if (!r && !job.adjacent) failed.set(job.file, Date.now());
  if (r) { try { if (!job.wc.isDestroyed()) job.wc.send('thumbs-ready', r); } catch (e) {} }
  running = false;
  pump();
}

ipcMain.handle('thumbs', (e, p) => {
  const op = p && p.op;
  if (op === 'get') return preference();
  if (op === 'set') {
    cfg().w = Number(p.w) === 0 ? 0 : snap(p.w);
    if (cfg().w) cfg().manualW = cfg().w;
    try { ctx.saveConfig(); } catch (err) {}
    log('缩略图宽 → ' + (cfg().w || '自动'));
    return preference();
  }
  if (op === 'pick') {

    const w = snap(p.w);
    const adjacent = !!p.adjacent;


    const pressure = require('./studio-load').current();
    if (adjacent && (pressure.scarce || (pressure.critical && (!worker || w > 640))))
      return { ok:true, w, ready:[] };
    const visible = !adjacent && Array.isArray(p.visible) ? new Set(p.visible) : null;


    for (let i = queue.length - 1; i >= 0; i--) {
      const job = queue[i];
      if (job.wc !== e.sender) continue;
      if (job.w !== w || (adjacent && job.adjacent) || (visible && !visible.has(job.file))) {
        queued.delete(job.file + '|' + job.w);
        queue.splice(i, 1);
      } else if (visible?.has(job.file)) job.adjacent = false;
    }
    if (w <= MIN) return { ok: true, w, ready: [] };
    const ready = [];
    for (const f of (Array.isArray(p.files) ? p.files : []).slice(0, 200)) {
      if (typeof f !== 'string' || !f) continue;
      if (isFailed(f)) continue;
      const out = variantPath(f, w);
      if (fs.existsSync(out)) { const d = dims(out); if (d) { ready.push({ file: f, path: out, w, iw: d.w, ih: d.h }); continue; } }
      const k = f + '|' + w;
      if (queued.has(k)) continue;
      queued.add(k);
      queue.push({ file: f, w, wc: e.sender, adjacent });
    }
    if (!adjacent) queue.sort((a, b) => Number(a.adjacent) - Number(b.adjacent));
    pump();
    return { ok: true, w, ready };
  }
  return { ok: false, error: '未知操作 ' + op };
});

module.exports = { _test: { snap, variantPath, make, MIN, MAX, STEP } };
