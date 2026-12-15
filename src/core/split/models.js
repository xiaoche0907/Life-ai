







'use strict';
const path = require('path');
const fs = require('fs');
const ort = require('onnxruntime-node');
try { ort.env.logLevel = 'error'; } catch {}
const ops = require('./imgops');

let MODEL_DIR = '';
let EXTRA_DIR = '';
const BUILTIN = {
  samEnc: 'sam_vision_encoder.onnx',
  samDec: 'sam_prompt_encoder_mask_decoder.onnx',
  samPt: 'sam_point_decoder.onnx',
  depth: 'depth_anything_v2_small.onnx',
  biref: 'birefnet_lite.onnx',
};


const BUILTIN_DL = { depth: 'da2s', biref: 'lite' };

const EXTRA = {
  vitm: ['hair', 'vitmatte_small.onnx'],
  bireffull: ['biref-full', 'model.onnx'],
  ben2: ['ben2', 'BEN2_Base.onnx'],
  da3s: ['da3s', 'model.onnx'],
  da3b: ['da3b', 'model.onnx'],
  sam2Enc: ['sam2t', 'vision_encoder.onnx'],
  sam2Dec: ['sam2t', 'prompt_encoder_mask_decoder.onnx'],
};

const GROUP_NEEDS = {
  depth: { da2s: ['depth'], da3s: ['da3s'], da3b: ['da3b'] },
  matte: { lite: ['biref'], full: ['bireffull'], ben2: ['ben2'], hair: ['biref', 'vitm'] },
  point: { sam1: ['samEnc', 'samDec', 'samPt'], sam2: ['sam2Enc', 'sam2Dec'] },
};
let CHOICE = { depth: 'da2s', matte: 'lite', point: 'sam1' };
const sessions = {};
let device = '';
function setModelDir(d) { MODEL_DIR = d; }
function setExtraDir(d) { EXTRA_DIR = d || ''; }
function pathOf(name) {
  if (EXTRA[name]) return path.join(EXTRA_DIR, EXTRA[name][0], EXTRA[name][1]);
  const p = path.join(MODEL_DIR, BUILTIN[name]);
  if (BUILTIN_DL[name] && EXTRA_DIR && !fs.existsSync(p)) {
    const q = path.join(EXTRA_DIR, BUILTIN_DL[name], BUILTIN[name]);
    if (fs.existsSync(q)) return q;
  }
  return p;
}
const has = (name) => (EXTRA[name] && !EXTRA_DIR ? false : fs.existsSync(pathOf(name)));
function setChoices(c) {
  for (const g of Object.keys(GROUP_NEEDS)) if (c && GROUP_NEEDS[g][c[g]]) CHOICE[g] = c[g];
}

function eff(g) {
  const want = CHOICE[g], need = GROUP_NEEDS[g][want];
  if (need && need.every(has)) return want;
  return Object.keys(GROUP_NEEDS[g])[0];
}
function fileOf(name) {
  const p = pathOf(name);
  if (fs.existsSync(p)) return p;
  if (BUILTIN_DL[name]) throw new Error('缺少模型文件 ' + BUILTIN[name] + '：先在生图进度卡背面「本地模型」里下载');
  throw new Error('缺少模型文件 ' + (EXTRA[name] ? EXTRA[name].join('/') : BUILTIN[name]) + '（' + (EXTRA[name] ? EXTRA_DIR : MODEL_DIR) + '）');
}
async function sess(name) {
  if (sessions[name]) return sessions[name];
  const file = fileOf(name);

  if (EXTRA[name]) {
    sessions[name] = await ort.InferenceSession.create(file, { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: 4, enableCpuMemArena: false, enableMemPattern: false });
    return sessions[name];
  }


  const canDml = process.platform === 'win32';
  const tries = (device === 'cpu' || !canDml) ? ['cpu'] : ['dml', 'cpu'];
  let last = null;
  for (const ep of tries) {
    try {
      sessions[name] = await ort.InferenceSession.create(file, { executionProviders: [ep], graphOptimizationLevel: 'all', enableMemPattern: ep !== 'dml' });
      if (!device) device = ep;
      return sessions[name];
    } catch (e) { last = e; if (ep === 'dml') device = 'cpu'; }
  }
  throw last;
}

const ALIAS = { biref: ['biref', 'bireffull', 'ben2'], depth: ['depth', 'da3s', 'da3b'], samEnc: ['samEnc', 'sam2Enc'], samDec: ['samDec', 'sam2Dec'], samPt: ['samPt', 'sam2Dec'] };
async function release(name) {
  for (const n of ALIAS[name] || [name]) {
    const s = sessions[n]; delete sessions[n];
    if (s && s.release) { try { await s.release(); } catch {} }
  }
}
async function releaseAll() { for (const k of Object.keys(sessions)) await release(k); }

const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

function toTensor(rgb, w, h, tw, th, padW = tw, padH = th) {
  const r = ops.resize(rgb, w, h, 3, tw, th), out = new Float32Array(3 * padW * padH);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const s = (y * tw + x) * 3;
    for (let c = 0; c < 3; c++) out[c * padW * padH + y * padW + x] = (r[s + c] / 255 - MEAN[c]) / STD[c];
  }
  return new ort.Tensor('float32', out, [1, 3, padH, padW]);
}

function half(d) {
  if (!(d instanceof Uint16Array)) return Float32Array.from(d);
  const o = new Float32Array(d.length);
  for (let i = 0; i < d.length; i++) {
    const h = d[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    o[i] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? 0 : s * 65504) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return o;
}

function maskDims(masks) { const d = masks.dims, L = d.length; return { nm: L >= 3 ? d[L - 3] : 1, mh: d[L - 2], mw: d[L - 1] }; }






async function samSegment(rgb, w, h, prompts) {
  const v2 = eff('point') === 'sam2';
  const enc = await sess(v2 ? 'sam2Enc' : 'samEnc');
  const S = 1024, k = S / Math.max(w, h), tw = Math.round(w * k), th = Math.round(h * k);
  const encOut = await enc.run({ [enc.inputNames[0]]: toTensor(rgb, w, h, tw, th, S, S) });
  await release('samEnc');
  const dec = await sess(v2 ? 'sam2Dec' : 'samDec');
  const feeds0 = {};
  for (const n of dec.inputNames) {
    if (encOut[n]) feeds0[n] = encOut[n];
  }
  const outs = [];
  for (const p of prompts) {
    const pts = [], lab = [];
    for (let i = 0; i < (p.points || []).length; i++) { pts.push(p.points[i][0] * k, p.points[i][1] * k); lab.push(p.labels[i]); }
    let feeds;
    if (v2) {
      if (p.box) { pts.push(p.box[0] * k, p.box[1] * k, p.box[2] * k, p.box[3] * k); lab.push(2, 3); }
      const n = lab.length;
      feeds = Object.assign({}, feeds0, {
        input_points: new ort.Tensor('float32', Float32Array.from(pts), [1, n, 2]),
        input_labels: new ort.Tensor('float32', Float32Array.from(lab), [1, n]),
        input_masks: new ort.Tensor('float32', new Float32Array(256 * 256), [1, 1, 256, 256]),
        has_input_masks: new ort.Tensor('float32', Float32Array.from([0]), [1]),
      });
    } else {
      const n = lab.length;
      feeds = Object.assign({}, feeds0, {
        input_points: new ort.Tensor('float32', Float32Array.from(pts), [1, 1, n, 2]),
        input_labels: new ort.Tensor('int64', BigInt64Array.from(lab.map((v) => BigInt(v))), [1, 1, n]),
      });

      if (p.box && dec.inputNames.includes('input_boxes')) feeds.input_boxes = new ort.Tensor('float32', Float32Array.from(p.box.map((v) => v * k)), [1, 1, 4]);
    }
    const o = await dec.run(feeds);
    const masks = o.pred_masks || o[dec.outputNames.find((x) => /mask/i.test(x))];
    const iou = o.iou_scores || o[dec.outputNames.find((x) => /iou|score/i.test(x))];
    const { nm, mh, mw } = maskDims(masks);
    let best = 0; if (iou) for (let j = 1; j < nm; j++) if (iou.data[j] > iou.data[best]) best = j;
    const lowres = Float32Array.from(masks.data.subarray(best * mh * mw, (best + 1) * mh * mw));

    const up = ops.resize(lowres, mw, mh, 1, S, S);
    const cut = ops.crop(up, S, S, 1, 0, 0, tw, th);
    outs.push(ops.resize(cut, tw, th, 1, w, h));
  }
  await release('samDec');
  return outs;
}



async function depth(rgb, w, h, portraitEdge = 0) {
  const which = portraitEdge ? 'da2s' : eff('depth'), v3 = which !== 'da2s';
  const s = await sess(v3 ? which : 'depth');

  const k = portraitEdge ? portraitEdge / Math.max(w,h) : Math.min(1022 / Math.min(w, h), 1820 / Math.max(w, h));
  const tw = Math.max(14, Math.round(w * k / 14) * 14), th = Math.max(14, Math.round(h * k / 14) * 14);
  let t = toTensor(rgb, w, h, tw, th);
  if (v3) t = new ort.Tensor('float32', t.data, [1, 1, 3, th, tw]);
  const o = await s.run({ [s.inputNames[0]]: t });
  const d = o.predicted_depth || o[s.outputNames[0]]; const dh = d.dims[d.dims.length - 2], dw = d.dims[d.dims.length - 1];
  const raw = v3 ? Float32Array.from(d.data, (v) => 1 / Math.max(v, 1e-4)) : d.data;
  let mn = Infinity, mx = -Infinity; for (const v of raw) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const norm = new Float32Array(raw.length); for (let i = 0; i < norm.length; i++) norm[i] = (raw[i] - mn) / (mx - mn || 1);
  await release('depth');
  return ops.resize(norm, dw, dh, 1, w, h);
}




async function matte(rgb, w, h) {
  const which = eff('matte');
  const s = await sess(which === 'full' ? 'bireffull' : which === 'ben2' ? 'ben2' : 'biref');
  let m;
  if (which === 'ben2') {
    const S = 1024, r = ops.resize(rgb, w, h, 3, S, S), t = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) t[c * S * S + i] = r[i * 3 + c] / 255;
    const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, S, S]) });
    m = half(o[s.outputNames[0]].data);
    let mn = Infinity, mx = -Infinity; for (const v of m) { if (v < mn) mn = v; if (v > mx) mx = v; }
    for (let i = 0; i < m.length; i++) m[i] = (m[i] - mn) / (mx - mn || 1);
  } else {
    const o = await s.run({ [s.inputNames[0]]: toTensor(rgb, w, h, 1024, 1024) });
    const y = o[s.outputNames[s.outputNames.length - 1]];
    m = Float32Array.from(y.data);
    let mn = Infinity, mx = -Infinity; for (const v of m) { if (v < mn) mn = v; if (v > mx) mx = v; }
    if (mn < 0 || mx > 1) for (let i = 0; i < m.length; i++) m[i] = 1 / (1 + Math.exp(-m[i]));
  }
  const r = ops.resize(m, 1024, 1024, 1, w, h);
  for (let i = 0; i < r.length; i++) r[i] = r[i] < 0 ? 0 : r[i] > 1 ? 1 : r[i];
  return r;
}







const hairOn = () => eff('matte') === 'hair';
async function hairRefine(rgb, w, h, mask) {
  const long = Math.max(w, h), ER = Math.max(2, Math.round(long * 0.005)), DR = Math.max(6, Math.round(long * 0.015)), T = 1024, n = w * h;
  const K = new Float32Array(n), inv = new Float32Array(n);
  for (let i = 0; i < n; i++) { K[i] = mask[i] >= 0.5 ? 1 : 0; inv[i] = 1 - K[i]; }
  const fg = ops.minFilter(K, w, h, ER), bg = ops.minFilter(inv, w, h, DR);
  const tri = new Float32Array(n);
  for (let i = 0; i < n; i++) tri[i] = fg[i] > 0.5 ? 1 : bg[i] > 0.5 ? 0 : 0.5;
  const s = await sess('vitm');
  const pos = (len) => (len <= T ? [0] : Array.from({ length: Math.ceil((len - T) / (T / 2)) + 1 }, (_, k) => Math.min(k * (T / 2), len - T)));
  const acc = new Float32Array(n), wsum = new Float32Array(n);
  try {
    for (const y0 of pos(h)) for (const x0 of pos(w)) {
      const tw = Math.min(T, w), th = Math.min(T, h);
      let unk = false;
      for (let y = 0; y < th && !unk; y++) for (let x = 0; x < tw; x++) if (tri[(y0 + y) * w + x0 + x] === 0.5) { unk = true; break; }
      if (!unk) continue;
      const pw = Math.ceil(tw / 32) * 32, ph = Math.ceil(th / 32) * 32, P = pw * ph, t = new Float32Array(4 * P);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        const si = (y0 + y) * w + x0 + x, di = y * pw + x;
        for (let c = 0; c < 3; c++) t[c * P + di] = rgb[si * 3 + c] / 127.5 - 1;
        t[3 * P + di] = tri[si];
      }
      const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 4, ph, pw]) });
      const al = o[s.outputNames[0]].data;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        const wgt = 1 + Math.min(x, y, tw - 1 - x, th - 1 - y), i = (y0 + y) * w + x0 + x;
        acc[i] += al[y * pw + x] * wgt; wsum[i] += wgt;
      }
    }
  } finally { await release('vitm'); }
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = tri[i] === 0.5 ? (wsum[i] ? acc[i] / wsum[i] : K[i]) : tri[i];
    a[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return a;
}




let embCache = null;
async function samEmbed(rgb, w, h) {
  const v2 = eff('point') === 'sam2';
  const enc = await sess(v2 ? 'sam2Enc' : 'samEnc');
  const S = 1024, k = S / Math.max(w, h), tw = Math.round(w * k), th = Math.round(h * k);
  const o = await enc.run({ [enc.inputNames[0]]: toTensor(rgb, w, h, tw, th, S, S) });
  embCache = { v2, emb: o.image_embeddings || o[enc.outputNames[0]], hr0: o.high_res_feats_0, hr1: o.high_res_feats_1, k, tw, th, w, h };
  await release('samEnc');
}

async function samPoint(points, labels) {
  if (!embCache) throw new Error('图还没编码');
  const { v2, emb, k, tw, th } = embCache, S = 1024;
  const dec = await sess(v2 ? 'sam2Dec' : 'samPt');
  const pts = []; points.forEach((p) => pts.push(p[0] * k, p[1] * k));
  const n = labels.length;
  const o = await dec.run(v2 ? {
    image_embeddings: emb, high_res_feats_0: embCache.hr0, high_res_feats_1: embCache.hr1,
    input_points: new ort.Tensor('float32', Float32Array.from(pts), [1, n, 2]),
    input_labels: new ort.Tensor('float32', Float32Array.from(labels), [1, n]),
    input_masks: new ort.Tensor('float32', new Float32Array(256 * 256), [1, 1, 256, 256]),
    has_input_masks: new ort.Tensor('float32', Float32Array.from([0]), [1]),
  } : {
    image_embeddings: emb,
    input_points: new ort.Tensor('float32', Float32Array.from(pts), [1, 1, n, 2]),
    input_labels: new ort.Tensor('int64', BigInt64Array.from(labels.map((v) => BigInt(v))), [1, 1, n]),
  });
  const masks = o.pred_masks || o[dec.outputNames.find((x) => /mask/i.test(x))];
  const iou = o.iou_scores || o[dec.outputNames.find((x) => /iou|score/i.test(x))];
  const { nm, mh, mw } = maskDims(masks);
  const out = [];
  for (let j = 0; j < nm; j++) {
    const low = Float32Array.from(masks.data.subarray(j * mh * mw, (j + 1) * mh * mw));
    out.push(ops.crop(ops.resize(low, mw, mh, 1, S, S), S, S, 1, 0, 0, tw, th));
  }
  return { masks: out, iou: Array.from(iou.data).slice(0, nm), w: tw, h: th };
}
function samForget() { embCache = null; }

function init(a) { setModelDir(a && a.modelDir); setExtraDir(a && a.extraDir); setChoices(a && a.choices); }

module.exports = {
  init, setModelDir, setExtraDir, setChoices, effective: () => ({ depth: eff('depth'), matte: eff('matte'), point: eff('point') }), hairOn,
  samSegment, depth, matte, hairRefine, release, releaseAll, deviceUsed: () => device, forceCpu: () => { device = 'cpu'; }, samEmbed, samPoint, samForget,
  _test: { pathOf },
};
