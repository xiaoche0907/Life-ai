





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

init(require('electron').app.isPackaged ? path.join(process.resourcesPath,'split-models') : path.resolve(__dirname,'../../../../vendor/split-models'))
module.exports=async function locate(buffer){
 const {data,info:{width:w,height:h}}=await require('sharp')(buffer).resize(720,720,{fit:'inside',withoutEnlargement:true}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const pyr=pyramid(data,w,h),len=Math.max(w,h),all=[]
 for(const f of [1,.55,.32]){
  const tile=f*len
  if(tile<92)break
  const X=Math.max(1,Math.ceil((w/tile-1)*1.5)+1),Y=Math.max(1,Math.ceil((h/tile-1)*1.5)+1)
  for(let j=0;j<Y;j++)for(let i=0;i<X;i++){
   const x=X===1?(w-tile)/2:i*(w-tile)/(X-1)
   const y=Y===1?(h-tile)/2:j*(h-tile)/(Y-1)
   all.push(...await detectTile(pyr,x,y,tile,.65))
  }
 }
 const faces=nms(all).filter(d=>d.score>.76&&d.votes>=2&&d.box[2]-d.box[0]>=13&&d.box[0]<w&&d.box[2]>0&&d.box[1]<h&&d.box[3]>0)
 if(!faces.length)return null
 const region={x1:1,y1:1,x2:0,y2:0,n:faces.length}
 for(const {box:[a,b,c,d]} of faces){
  region.x1=Math.min(region.x1,Math.max(0,(a-(c-a)*.2)/w))
  region.x2=Math.max(region.x2,Math.min(1,(c+(c-a)*.2)/w))
  region.y1=Math.min(region.y1,Math.max(0,(b-(d-b)*.62)/h))
  region.y2=Math.max(region.y2,Math.min(1,(d+(d-b)*.23)/h))
 }
 return region
}

