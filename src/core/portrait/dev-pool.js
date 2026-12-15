


'use strict';
const os = require('os');
const path = require('path');
let Worker = null;
try { ({ Worker } = require('worker_threads')); } catch (e) { Worker = null; }
const RD = require('../../renderer/raw-develop');

const N = Math.max(1, Math.min(8, (os.cpus() || []).length - 1));
let pool = null, seq = 0, src = null;
const pend = new Map();


function threadSource() {
  if (src) return src;
  const fs = require('fs');
  const rd = fs.readFileSync(path.join(__dirname, '..', '..', 'renderer', 'raw-develop.js'), 'utf8');
  src = 'const module = { exports: {} };\n(function (module) {\n' + rd + '\n})(module);\nconst RD = module.exports;\n'
    + 'const { parentPort } = require("worker_threads");\n'
    + 'parentPort.on("message", (m) => {\n'
    + '  try {\n'
    + '    if (m.mode === "rgb16") { const out = m.out, W = m.W; RD.developRows16(m.P, m.src, m.scale, W, m.H, m.field, (y, row) => out.set(row, (y - m.y0) * W * 3), m.rows); }\n'
    + '    else RD.developRGBA8(m.P, m.src, m.scale, m.W, m.H, m.field, null, m.out, m.rows);\n'
    + '    parentPort.postMessage({ id: m.id, ok: true });\n'
    + '  } catch (e) { parentPort.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) }); }\n'
    + '});\n';
  return src;
}
function getPool() {
  if (pool || !Worker || N < 2) return pool;
  try {
    const code = threadSource();
    pool = Array.from({ length: N }, () => {
      const w = new Worker(code, { eval: true });
      w.on('message', (m) => { const p = pend.get(m.id); if (!p) return; pend.delete(m.id); if (--w._busy <= 0) { w._busy = 0; w.unref(); } m.ok ? p.resolve() : p.reject(new Error(m.error)); });
      w.on('error', (e) => { for (const p of pend.values()) p.reject(e); pend.clear(); pool = null; });
      w._busy = 0; w.unref();
      return w;
    });
  } catch (e) { pool = null; }
  return pool;
}
const run = (w, msg) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); if (w._busy++ === 0) w.ref(); w.postMessage(Object.assign({ id }, msg)); });

const slimP = (P) => ({ key: P.key, wb: P.wb, M: P.M, MP: P.MP, icc: P.icc, iccId: P.iccId, ev: P.ev, vg: P.vg, pre: P.pre, post: P.post, dec: P.dec, bri: P.bri, con: P.con, briOn: P.briOn, conOn: P.conOn, gain: P.gain, hdrOn: P.hdrOn, sat: P.sat, pro: P.pro, fast: P.fast, comb: P.comb, flow: P.flow, disp: P.disp, ident: P.ident, ce: P.ce, ceOn: P.ceOn, oSpace: P.oSpace });



async function develop(P, src, scale, W, H, field, out, opt) {
  opt = opt || {};
  const mode = opt.mode || 'rgba8', y0 = opt.rows ? opt.rows[0] : 0, y1 = opt.rows ? opt.rows[1] : H;
  const pl = getPool();
  if (!pl || y1 - y0 < 64) {
    if (mode === 'rgba8') return RD.developRGBA8(P, src, scale, W, H, field, null, out, [y0, y1]);
    RD.developRows16(P, src, scale, W, H, field, (y, row) => { if (y >= y0 && y < y1) out.set(row, (y - y0) * W * 3); }, [y0, y1]);
    return out;
  }
  const shared = (a) => (a.buffer instanceof SharedArrayBuffer ? a : (() => { const s = new a.constructor(new SharedArrayBuffer(a.byteLength)); s.set(a); return s; })());
  const s = shared(src), o = out.buffer instanceof SharedArrayBuffer ? out : null;
  const target = o || new out.constructor(new SharedArrayBuffer(out.byteLength));
  const p = slimP(P), step = Math.ceil((y1 - y0) / pl.length);
  await Promise.all(pl.map((w, k) => {
    const a = y0 + k * step, b = Math.min(y1, a + step);
    return a < b ? run(w, { P: p, src: s, srcType: s.constructor.name, scale, W, H, field, out: target, outType: target.constructor.name, rows: [a, b], y0, mode }) : null;
  }));
  if (!o) out.set(target);
  return out;
}

const sharedArray = (Ctor, n) => new Ctor(new SharedArrayBuffer(n * Ctor.BYTES_PER_ELEMENT));
function close() { if (pool) { for (const w of pool) { try { w.terminate(); } catch (e) {} } pool = null; } }

module.exports = { develop, sharedArray, close, threads: () => (Worker && N >= 2 ? N : 1) };
