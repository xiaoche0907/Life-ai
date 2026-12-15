





'use strict';
const path = require('path');
const fs = require('fs');
const ort = require('onnxruntime-node');
try { ort.env.logLevel = 'error'; } catch {}

const FILES = { det: 'face_detect_short.onnx', mesh: 'face_mesh_468.onnx' };
let DIR = '';
const sessions = {};
function init(dir) { DIR = dir || ''; }
const has = () => !!DIR && Object.values(FILES).every((f) => fs.existsSync(path.join(DIR, f)));
async function sess(k) {
  if (sessions[k]) return sessions[k];
  const f = path.join(DIR, FILES[k]);
  if (!fs.existsSync(f)) throw new Error('缺少人脸模型 ' + FILES[k] + '（' + DIR + '）');
  sessions[k] = await ort.InferenceSession.create(f, { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: 2 });
  return sessions[k];
}
async function release() { for (const k of Object.keys(sessions)) { const s = sessions[k]; delete sessions[k]; try { await s.release(); } catch (e) {} } }


function pyramid(rgba, w, h) {
  const lv = [{ d: rgba, w, h }];
  while (lv.length < 10) {
    const L = lv[lv.length - 1];
    if (L.w < 64 || L.h < 64) break;
    const w2 = L.w >> 1, h2 = L.h >> 1, d = new Uint8ClampedArray(w2 * h2 * 4), s = L.d;
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      const a = ((y * 2) * L.w + x * 2) * 4, b = a + 4, c = a + L.w * 4, e = c + 4, o = (y * w2 + x) * 4;
      for (let k = 0; k < 4; k++) d[o + k] = (s[a + k] + s[b + k] + s[c + k] + s[e + k] + 2) >> 2;
    }
    lv.push({ d, w: w2, h: h2 });
  }
  return lv;
}



function cropTensor(pyr, cx, cy, size, ang, S, range, outside) {
  const step = size / S;
  let k = 0; while (k + 1 < pyr.length && (1 << (k + 1)) <= step) k++;
  const L = pyr[k], sx = L.w / pyr[0].w, sy = L.h / pyr[0].h;
  const co = Math.cos(ang), si = Math.sin(ang), P = S * S, out = new Float32Array(3 * P);
  const lo = range === 'pm1' ? -1 : 0, sc = range === 'pm1' ? 2 / 255 : 1 / 255;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const nx = (i + 0.5) / S - 0.5, ny = (j + 0.5) / S - 0.5;
    const px = cx + (co * nx - si * ny) * size, py = cy + (si * nx + co * ny) * size;
    let x = px * sx - 0.5, y = py * sy - 0.5, o = j * S + i;
    if (outside === 'zero' && (x < -0.5 || y < -0.5 || x > L.w - 0.5 || y > L.h - 0.5)) { out[o] = out[P + o] = out[2 * P + o] = lo; continue; }
    x = x < 0 ? 0 : x > L.w - 1 ? L.w - 1 : x; y = y < 0 ? 0 : y > L.h - 1 ? L.h - 1 : y;
    const x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < L.w ? x0 + 1 : x0, y1 = y0 + 1 < L.h ? y0 + 1 : y0, a = x - x0, b = y - y0, d = L.d;
    const k00 = (y0 * L.w + x0) * 4, k10 = (y0 * L.w + x1) * 4, k01 = (y1 * L.w + x0) * 4, k11 = (y1 * L.w + x1) * 4;
    for (let c = 0; c < 3; c++) {
      const v = (d[k00 + c] * (1 - a) + d[k10 + c] * a) * (1 - b) + (d[k01 + c] * (1 - a) + d[k11 + c] * a) * b;
      out[c * P + o] = lo + v * sc;
    }
  }
  return out;
}


const ANCHORS = (() => { const a = []; for (const [fm, n] of [[16, 2], [8, 6]]) for (let y = 0; y < fm; y++) for (let x = 0; x < fm; x++) for (let k = 0; k < n; k++) a.push((x + 0.5) / fm, (y + 0.5) / fm); return Float32Array.from(a); })();
const sig = (v) => 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, v))));
async function detectTile(pyr, x0, y0, T, thr) {
  const s = await sess('det');
  const t = cropTensor(pyr, x0 + T / 2, y0 + T / 2, T, 0, 128, 'pm1', 'zero');
  const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, 128, 128]) });
  let reg = null, cls = null;
  for (const n of s.outputNames) { const v = o[n]; if (v.dims[v.dims.length - 1] === 16) reg = v.data; else cls = v.data; }
  const out = [];
  for (let i = 0; i < ANCHORS.length / 2; i++) {
    const sc = sig(cls[i]); if (sc < thr) continue;
    const ax = ANCHORS[i * 2], ay = ANCHORS[i * 2 + 1], r = i * 16;
    const xc = reg[r] / 128 + ax, yc = reg[r + 1] / 128 + ay, bw = reg[r + 2] / 128, bh = reg[r + 3] / 128;
    const kps = [];
    for (let k = 0; k < 6; k++) kps.push([x0 + (reg[r + 4 + k * 2] / 128 + ax) * T, y0 + (reg[r + 5 + k * 2] / 128 + ay) * T]);
    out.push({ score: sc, box: [x0 + (xc - bw / 2) * T, y0 + (yc - bh / 2) * T, x0 + (xc + bw / 2) * T, y0 + (yc + bh / 2) * T], kps });
  }
  return out;
}
const iou = (a, b) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const I = ix * iy, U = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - I;
  return U > 0 ? I / U : 0;
};

function nms(dets) {
  dets.sort((a, b) => b.score - a.score);
  const out = [], used = new Uint8Array(dets.length);
  for (let i = 0; i < dets.length; i++) {
    if (used[i]) continue;
    const grp = [];
    for (let j = i; j < dets.length; j++) if (!used[j] && iou(dets[i].box, dets[j].box) > 0.3) { used[j] = 1; grp.push(dets[j]); }
    let ws = 0; const box = [0, 0, 0, 0], kps = dets[i].kps.map(() => [0, 0]);
    for (const d of grp) { ws += d.score; for (let k = 0; k < 4; k++) box[k] += d.box[k] * d.score; d.kps.forEach((p, k) => { kps[k][0] += p[0] * d.score; kps[k][1] += p[1] * d.score; }); }
    out.push({ score: dets[i].score, box: box.map((v) => v / ws), kps: kps.map((p) => [p[0] / ws, p[1] / ws]), votes: grp.length });
  }
  return out;
}

async function detect(pyr, thr = 0.55) {
  const w = pyr[0].w, h = pyr[0].h, all = [];
  const L = Math.max(w, h);
  all.push(...await detectTile(pyr, (w - L) / 2, (h - L) / 2, L, thr));
  for (const f of [1, 0.5, 0.25]) {
    const T = Math.min(w, h) * f;
    if (T < 96) continue;
    const st = T / 2;
    for (let y = 0; y + T <= h + st * 0.5; y += st) for (let x = 0; x + T <= w + st * 0.5; x += st) {
      all.push(...await detectTile(pyr, Math.min(x, w - T), Math.min(y, h - T), T, thr));
    }
  }
  return nms(all).filter((d) => Math.min(d.box[2] - d.box[0], d.box[3] - d.box[1]) >= 24);
}


async function meshAt(pyr, roi) {
  const s = await sess('mesh');
  const t = cropTensor(pyr, roi.cx, roi.cy, roi.size, roi.ang, 192, '01', 'clamp');
  const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, 192, 192]) });
  let L = null, flag = null;
  for (const n of s.outputNames) { const v = o[n]; if (v.data.length >= 1404) L = v.data; else if (v.data.length === 1) flag = v.data[0]; }
  if (!L) throw new Error('关键点模型输出不对');
  const co = Math.cos(roi.ang), si = Math.sin(roi.ang), lm = new Float32Array(468 * 2);
  for (let i = 0; i < 468; i++) {
    const nx = L[i * 3] / 192 - 0.5, ny = L[i * 3 + 1] / 192 - 0.5;
    lm[i * 2] = roi.cx + (co * nx - si * ny) * roi.size;
    lm[i * 2 + 1] = roi.cy + (si * nx + co * ny) * roi.size;
  }
  const score = flag == null ? 1 : (flag >= 0 && flag <= 1 ? flag : sig(flag));
  return { lm, score };
}

function roiFromLm(lm) {
  const ang = Math.atan2(lm[263 * 2 + 1] - lm[33 * 2 + 1], lm[263 * 2] - lm[33 * 2]);
  const co = Math.cos(ang), si = Math.sin(ang);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < 468; i++) {
    const x = lm[i * 2], y = lm[i * 2 + 1], u = co * x + si * y, v = -si * x + co * y;
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { cx: co * uc - si * vc, cy: si * uc + co * vc, size: Math.max(u1 - u0, v1 - v0) * 1.5, ang };
}

async function faces(rgba, w, h) {
  const pyr = pyramid(rgba, w, h);
  const dets = await detect(pyr);
  const out = [];
  for (const d of dets.slice(0, 16)) {
    const [r, l] = d.kps;
    const bw = d.box[2] - d.box[0], bh = d.box[3] - d.box[1];
    let roi = { cx: (d.box[0] + d.box[2]) / 2, cy: (d.box[1] + d.box[3]) / 2, size: Math.max(bw, bh) * 1.5, ang: Math.atan2(l[1] - r[1], l[0] - r[0]) };
    let m = await meshAt(pyr, roi);
    if (m.score < 0.5) continue;
    roi = roiFromLm(m.lm);
    const m2 = await meshAt(pyr, roi);
    if (m2.score >= 0.5) m = m2;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < 468; i++) { const x = m.lm[i * 2], y = m.lm[i * 2 + 1]; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }

    const dup = out.findIndex((f) => iou(f.box, box) > 0.5);
    if (dup >= 0) { if (out[dup].score >= m.score) continue; out.splice(dup, 1); }
    out.push({ lm: m.lm, score: m.score, det: d.score, box });
  }
  out.sort((a, b) => (b.box[2] - b.box[0]) - (a.box[2] - a.box[0]));
  return out.slice(0, 10);
}




const POSE_FILE = 'pose_landmark_full.onnx';
const hasPose = () => !!DIR && fs.existsSync(path.join(DIR, POSE_FILE));
async function poseAt(pyr, roi) {
  if (!sessions.pose) sessions.pose = await ort.InferenceSession.create(path.join(DIR, POSE_FILE), { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: 2 });
  const s = sessions.pose;
  const t = cropTensor(pyr, roi.cx, roi.cy, roi.size, roi.ang, 256, '01', 'zero');
  const o = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, 256, 256]) });
  let L = null, flag = null;
  for (const n of s.outputNames) { const v = o[n]; if (v.data.length === 195) L = v.data; else if (v.data.length === 1) flag = v.data[0]; }
  if (!L) throw new Error('人体关键点模型输出不对');
  const co = Math.cos(roi.ang), si = Math.sin(roi.ang), pts = [];
  for (let i = 0; i < 33; i++) {
    const nx = L[i * 5] / 256 - 0.5, ny = L[i * 5 + 1] / 256 - 0.5;

    pts.push([roi.cx + (co * nx - si * ny) * roi.size, roi.cy + (si * nx + co * ny) * roi.size, sig(L[i * 5 + 3]), L[i * 5 + 2] / 256 * roi.size]);
  }
  return { pts, score: flag == null ? 1 : (flag >= 0 && flag <= 1 ? flag : sig(flag)) };
}
async function pose(rgba, w, h, personBox) {
  if (!hasPose() || !personBox) return null;
  const pyr = pyramid(rgba, w, h);
  const [x0, y0, x1, y1] = personBox;
  let roi = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) * 1.25, ang: 0 };
  let r = await poseAt(pyr, roi);
  if (r.score < 0.5) return null;

  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const p of r.pts) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); }
  const sx = (r.pts[11][0] + r.pts[12][0]) / 2, sy = (r.pts[11][1] + r.pts[12][1]) / 2, hx = (r.pts[23][0] + r.pts[24][0]) / 2, hy = (r.pts[23][1] + r.pts[24][1]) / 2;
  roi = { cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2, size: Math.max(bx1 - bx0, by1 - by0) * 1.25, ang: Math.atan2(sy - hy, sx - hx) + Math.PI / 2 };
  const r2 = await poseAt(pyr, roi);
  if (r2.score >= 0.5) r = r2;
  return r.pts;
}

module.exports = { init, has, faces, pose, hasPose, release, _test: { pyramid, cropTensor, detect, meshAt, roiFromLm, nms, ANCHORS } };
