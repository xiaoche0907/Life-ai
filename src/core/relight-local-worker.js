





'use strict';
const models = require('./split/models');
const codec = require('./split/codec');
const ops = require('./split/imgops');

const ZS = 0.7;
const BAND = 0.03;
const DET = 0.004;


function blurN(num, den, w, h, s) {
  const a = ops.gaussBlur(num, w, h, s), b = ops.gaussBlur(den, w, h, s);
  const o = new Float32Array(a.length);
  for (let i = 0; i < o.length; i++) o[i] = b[i] > 1e-4 ? a[i] / b[i] : 0;
  return o;
}






function buildMaps(d, K, rgba, w, h) {
  const L = Math.max(w, h), n = w * h;
  const Kd = ops.boxBlur(K, w, h, Math.max(1, Math.round(L * BAND)));
  const wb = new Float32Array(n), dw = new Float32Array(n);
  for (let i = 0; i < n; i++) { wb[i] = Kd[i] < 0.02 ? 1 - K[i] : 0; dw[i] = d[i] * wb[i]; }
  const bgD = blurN(dw, wb, w, h, L * 0.03);
  const d2 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Kd[i] / 0.25), bw = t * t * (3 - 2 * t);
    const target = K[i] * d[i] + (1 - K[i]) * (bgD[i] || d[i]);
    d2[i] = d[i] + bw * (target - d[i]);
  }
  const ms = new Float32Array(n), mb = new Float32Array(n), a1 = new Float32Array(n), a2 = new Float32Array(n);
  for (let i = 0; i < n; i++) { ms[i] = K[i] >= 0.5 ? 1 : 0; mb[i] = 1 - ms[i]; a1[i] = d2[i] * ms[i]; a2[i] = d2[i] * mb[i]; }
  const smS = blurN(a1, ms, w, h, L * 0.0015), smB = blurN(a2, mb, w, h, L * 0.004);
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) sm[i] = ms[i] ? smS[i] : smB[i];
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255;
  const lb = ops.gaussBlur(lum, w, h, L * 0.004);
  const Hd = new Float32Array(n);
  for (let i = 0; i < n; i++) Hd[i] = (lum[i] - lb[i]) * DET * L * K[i];
  const k = ZS * L / 2;
  const pick = (arr, i, j) => (ms[j] === ms[i] ? arr[j] : arr[i]);
  const normal = new Uint8Array(n * 4), depth = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const il = y * w + Math.max(0, x - 1), ir = y * w + Math.min(w - 1, x + 1);
    const iu = Math.max(0, y - 1) * w + x, id = Math.min(h - 1, y + 1) * w + x;
    const gx = (pick(sm, i, ir) - pick(sm, i, il)) * k + (Hd[ir] - Hd[il]) / 2;
    const gy = (pick(sm, i, id) - pick(sm, i, iu)) * k + (Hd[id] - Hd[iu]) / 2;
    let nx = -gx, ny = gy, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const o = i * 4;
    normal[o] = Math.round((nx + 1) * 127.5); normal[o + 1] = Math.round((ny + 1) * 127.5);
    normal[o + 2] = Math.round((nz + 1) * 127.5); normal[o + 3] = 255;
    const v = Math.round(Math.max(0, Math.min(1, sm[i])) * 255);
    depth[o] = depth[o + 1] = depth[o + 2] = v; depth[o + 3] = 255;
  }
  return { normal, depth };
}


async function maps({ b64, maxEdge = 2048 }) {
  const im = codec.decode(Buffer.from(b64, 'base64'));
  let { w, h, rgba } = im;
  const sc = Math.min(1, maxEdge / Math.max(w, h));
  if (sc < 1) {
    const nw = Math.max(2, Math.round(w * sc)), nh = Math.max(2, Math.round(h * sc));
    const f = new Float32Array(rgba.length); for (let i = 0; i < f.length; i++) f[i] = rgba[i];
    const r = ops.resize(f, w, h, 4, nw, nh);
    rgba = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) rgba[i] = r[i] < 0 ? 0 : r[i] > 255 ? 255 : Math.round(r[i]);
    w = nw; h = nh;
  }
  const n = w * h, rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2]; }
  const t0 = Date.now();
  const d = await models.depth(rgb, w, h);
  const t1 = Date.now();
  const K = await models.matte(rgb, w, h);
  await models.releaseAll();
  const t2 = Date.now();
  const m = buildMaps(d, K, rgba, w, h);
  return {
    w, h, srcW: im.w, srcH: im.h, device: models.deviceUsed(),
    msDepth: t1 - t0, msMatte: t2 - t1, msMaps: Date.now() - t2,
    normal: codec.encodePNG(w, h, m.normal).toString('base64'),
    depth: codec.encodePNG(w, h, m.depth).toString('base64'),
  };
}

const port = process.parentPort;
if (port) {
  port.on('message', async (e) => {
    const { id, op, args } = e.data || {};
    try {
      if (op === 'init') { models.init(args); port.postMessage({ id, ok: true, result: {} }); return; }
      if (op !== 'maps') throw new Error('未知步骤 ' + op);
      port.postMessage({ id, ok: true, result: await maps(args || {}) });
    } catch (err) {
      port.postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
  });
}
module.exports = { maps, buildMaps, setModelDir: models.setModelDir };
