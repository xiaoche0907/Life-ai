




'use strict';
const path = require('path');
const fs = require('fs');
const ort = require('onnxruntime-node');
const ops = require('../split/imgops');

const FILE = 'selfie_multiclass_256.onnx';
const S = 256;
let DIR = '', sess = null;
let threads = 4;
function init(dir, parallel = 4) { DIR = dir || ''; threads = parallel; }
const has = () => !!DIR && fs.existsSync(path.join(DIR, FILE));
async function session() {
  if (sess) return sess;
  sess = await ort.InferenceSession.create(path.join(DIR, FILE), { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: threads });
  return sess;
}
async function release() { if (sess) { const s = sess; sess = null; try { await s.release(); } catch (e) {} } }


async function skinTile(pyr, x0, y0, T) {
  const s = await session();
  const L0 = pyr[0], step = T / S;
  let k = 0; while (k + 1 < pyr.length && (1 << (k + 1)) <= step) k++;
  const L = pyr[k], sx = L.w / L0.w, sy = L.h / L0.h, P = S * S, t = new Float32Array(3 * P).fill(-1);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const px = x0 + (i + 0.5) * step, py = y0 + (j + 0.5) * step, o = j * S + i;
    if (px < 0 || py < 0 || px >= L0.w || py >= L0.h) continue;
    let x = px * sx - 0.5, y = py * sy - 0.5;
    x = x < 0 ? 0 : x > L.w - 1 ? L.w - 1 : x; y = y < 0 ? 0 : y > L.h - 1 ? L.h - 1 : y;
    const xi = x | 0, yi = y | 0, x1 = xi + 1 < L.w ? xi + 1 : xi, y1 = yi + 1 < L.h ? yi + 1 : yi, a = x - xi, b = y - yi, d = L.d;
    const k00 = (yi * L.w + xi) * 4, k10 = (yi * L.w + x1) * 4, k01 = (y1 * L.w + xi) * 4, k11 = (y1 * L.w + x1) * 4;

    for (let c = 0; c < 3; c++) t[c * P + o] = ((d[k00 + c] * (1 - a) + d[k10 + c] * a) * (1 - b) + (d[k01 + c] * (1 - a) + d[k11 + c] * a) * b) / 127.5 - 1;
  }
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, S, S]) });
  const y = out[s.outputNames[0]].data;
  const p = new Float32Array(P), q = new Float32Array(P), hr = new Float32Array(P), cl = new Float32Array(P);
  for (let i = 0; i < P; i++) {
    let mx = -Infinity; for (let c = 0; c < 6; c++) if (y[i * 6 + c] > mx) mx = y[i * 6 + c];
    let e = 0, sk = 0, bg = 0, ha = 0, co = 0; for (let c = 0; c < 6; c++) { const v = Math.exp(y[i * 6 + c] - mx); e += v; if (c === 2 || c === 3) sk += v; if (c === 0) bg = v; if (c === 1) ha = v; if (c === 4) co = v; }
    p[i] = sk / e; q[i] = 1 - bg / e; hr[i] = ha / e; cl[i] = co / e;
  }
  return { p, q, hr, cl };
}



async function skinMap(pyr, w, h, faces, portraitOnly = false) {
  const acc = new Float32Array(w * h), accP = new Float32Array(w * h), accH = portraitOnly ? null : new Float32Array(w * h), accC = portraitOnly ? null : new Float32Array(w * h), wsum = new Float32Array(w * h);
  const add = (t, x0, y0, T, gain) => {
    const p = t.p, q = t.q, hr = t.hr, cl = t.cl;

    const xa = Math.max(0, Math.floor(x0)), ya = Math.max(0, Math.floor(y0)), xb = Math.min(w, Math.ceil(x0 + T)), yb = Math.min(h, Math.ceil(y0 + T));
    for (let y = ya; y < yb; y++) {
      const v = ((y + 0.5 - y0) / T) * S - 0.5, vy = Math.abs((y + 0.5 - y0) / T - 0.5) * 2;
      const j = Math.max(0, Math.min(S - 1, Math.floor(v))), j1 = Math.min(S - 1, j + 1), b = Math.max(0, Math.min(1, v - j));
      for (let x = xa; x < xb; x++) {
        const u = ((x + 0.5 - x0) / T) * S - 0.5, ux = Math.abs((x + 0.5 - x0) / T - 0.5) * 2;
        const i = Math.max(0, Math.min(S - 1, Math.floor(u))), i1 = Math.min(S - 1, i + 1), a = Math.max(0, Math.min(1, u - i));
        const w00 = (1 - a) * (1 - b), w10 = a * (1 - b), w01 = (1 - a) * b, w11 = a * b;
        const val = p[j * S + i] * w00 + p[j * S + i1] * w10 + p[j1 * S + i] * w01 + p[j1 * S + i1] * w11;
        const valP = q[j * S + i] * w00 + q[j * S + i1] * w10 + q[j1 * S + i] * w01 + q[j1 * S + i1] * w11;
        const valH = portraitOnly ? 0 : hr[j * S + i] * w00 + hr[j * S + i1] * w10 + hr[j1 * S + i] * w01 + hr[j1 * S + i1] * w11;
        const valC = portraitOnly ? 0 : cl[j * S + i] * w00 + cl[j * S + i1] * w10 + cl[j1 * S + i] * w01 + cl[j1 * S + i1] * w11;
        const c = Math.max(ux, vy), wt = gain * Math.max(0.05, 1 - c * c);
        const k = y * w + x; acc[k] += val * wt; accP[k] += valP * wt; if (!portraitOnly) { accH[k] += valH * wt; accC[k] += valC * wt; } wsum[k] += wt;
      }
    }
  };

  const L = Math.max(w, h);
  add(await skinTile(pyr, (w - L) / 2, (h - L) / 2, L), (w - L) / 2, (h - L) / 2, L, 0.5);
  const T = Math.max(256, Math.min(w, h) * 0.6), st = T / 2;
  for (let y = 0; ; y += st) {
    const y0 = Math.min(y, Math.max(0, h - T));
    for (let x = 0; ; x += st) {
      const x0 = Math.min(x, Math.max(0, w - T));
      add(await skinTile(pyr, x0, y0, T), x0, y0, T, 1);
      if (x0 + T >= w) break;
    }
    if (y0 + T >= h) break;
  }

  for (const f of faces || []) {
    const b = f.box, s = Math.max(b[2] - b[0], b[3] - b[1]) * 3.2, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2 + (b[3] - b[1]) * 0.25;
    add(await skinTile(pyr, cx - s / 2, cy - s / 2, s), cx - s / 2, cy - s / 2, s, 4);
  }
  for (let i = 0; i < acc.length; i++) { const s = wsum[i]; acc[i] = s > 0 ? acc[i] / s : 0; accP[i] = s > 0 ? accP[i] / s : 0; if (!portraitOnly) { accH[i] = s > 0 ? accH[i] / s : 0; accC[i] = s > 0 ? accC[i] / s : 0; } }
  return { skin: acc, person: accP, hair: accH, cloth: accC };
}


function refine(prob, rgba, w, h, F) {
  const n = w * h, I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  const r = Math.max(2, Math.round(F * 0.02));
  return ops.guided(I, prob, w, h, r, 1e-3);
}

module.exports = { init, has, skinMap, refine, release, _test: { skinTile } };
