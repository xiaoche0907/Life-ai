





'use strict';
const fs = require('fs');
const models = require('./split/models');
const ops = require('./split/imgops');


function keepLargest(bin, w, h) {
  const { lab, areas } = ops.label(bin, w, h);
  let best = 0; for (let i = 1; i < areas.length; i++) if (areas[i] > (areas[best] || 0)) best = i;
  const out = new Float32Array(w * h);
  if (best) for (let i = 0; i < out.length; i++) if (lab[i] === best) out[i] = 1;
  return out;
}




function keepMajor(bin, w, h, minFrac) {
  const { lab, areas } = ops.label(bin, w, h);
  let best = 0; for (let i = 1; i < areas.length; i++) if (areas[i] > (areas[best] || 0)) best = i;
  const floor = Math.max(8, (areas[best] || 0) * (minFrac || 0.08));
  const keep = new Uint8Array(areas.length);
  for (let i = 1; i < areas.length; i++) if (areas[i] >= floor) keep[i] = 1;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) if (lab[i] && keep[lab[i]]) out[i] = 1;
  return out;
}

function convexFill(bin, w, h) {
  const pts = [];
  for (let y = 0; y < h; y++) {
    let l = -1, r = -1; const o = y * w;
    for (let x = 0; x < w; x++) if (bin[o + x] > 0.5) { if (l < 0) l = x; r = x; }
    if (l >= 0) { pts.push([l, y]); if (r !== l) pts.push([r, y]); }
  }
  const out = new Float32Array(w * h);
  if (pts.length < 3) return out;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  for (let y = 0; y < h; y++) {
    let xmin = Infinity, xmax = -Infinity;
    for (let i = 0; i < hull.length; i++) {
      const [x1, y1] = hull[i], [x2, y2] = hull[(i + 1) % hull.length];
      if ((y < Math.min(y1, y2)) || (y > Math.max(y1, y2))) continue;
      if (y1 === y2) { xmin = Math.min(xmin, x1, x2); xmax = Math.max(xmax, x1, x2); continue; }
      const x = x1 + (y - y1) * (x2 - x1) / (y2 - y1);
      if (x < xmin) xmin = x; if (x > xmax) xmax = x;
    }
    if (xmin <= xmax) for (let x = Math.max(0, Math.ceil(xmin)); x <= Math.min(w - 1, Math.floor(xmax)); x++) out[y * w + x] = 1;
  }
  return out;
}
const fillHolesOf = (m, w, h, maxArea) => ops.fillHoles(m, w, h, maxArea);

async function shape(a) {
  const { w, h, box, kind } = a;
  const raw = fs.readFileSync(a.rawPath);
  if (raw.length !== w * h * 4) throw new Error('像素尺寸不对');
  const rgb = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = raw[i * 4 + 2]; rgb[i * 3 + 1] = raw[i * 4 + 1]; rgb[i * 3 + 2] = raw[i * 4]; }
  const clampB = (b, f) => {
    const dx = (b.x1 - b.x0) * f, dy = (b.y1 - b.y0) * f;
    return { x0: Math.max(0, Math.floor(b.x0 - dx)), y0: Math.max(0, Math.floor(b.y0 - dy)), x1: Math.min(w, Math.ceil(b.x1 + dx)), y1: Math.min(h, Math.ceil(b.y1 + dy)) };
  };
  let m;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0, bmin = Math.max(8, Math.min(bw, bh));
  try {
    if (kind === 'sam') {
      const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      const [L] = await models.samSegment(rgb, w, h, [{ box: [box.x0, box.y0, box.x1, box.y1], points: [[cx, cy]], labels: [1] }]);



      const objLike = a.part === 'object' || a.part === 'handprop' || a.part === 'nearprop' || a.part === 'ground';
      const E = clampB(box, objLike ? 0.30 : 0.12);
      let bin = new Float32Array(w * h);
      for (let y = E.y0; y < E.y1; y++) for (let x = E.x0; x < E.x1; x++) if (L[y * w + x] > 0) bin[y * w + x] = 1;

      if (objLike) bin = keepMajor(bin, w, h, 0.06);
      else bin = keepLargest(bin, w, h);
      if (a.part === 'face') m = convexFill(bin, w, h);
      else {

        const r = Math.max(2, Math.round(bmin * 0.015));
        m = fillHolesOf(ops.erode(ops.dilate(bin, w, h, r), w, h, r), w, h, bw * bh * 0.05);
      }
    } else {
      const M = await models.matte(rgb, w, h);
      const E = clampB(box, 0);
      m = new Float32Array(w * h);
      for (let y = E.y0; y < E.y1; y++) for (let x = E.x0; x < E.x1; x++) m[y * w + x] = M[y * w + x];
    }
  } finally { await models.releaseAll(); }


  if (a.part === 'object' || a.part === 'handprop' || a.part === 'nearprop') {
    try { m = ops.dilate(m, w, h, Math.max(2, Math.round(bmin * 0.02))); } catch (e) {}
  }

  const B = clampB(box, 0);
  let s = 0; for (let y = B.y0; y < B.y1; y++) for (let x = B.x0; x < B.x1; x++) s += m[y * w + x];
  const cover = s / Math.max(1, (B.x1 - B.x0) * (B.y1 - B.y0));
  if (cover < 0.12) return { ok: false, cover, error: '框里抠到的部位只有 ' + Math.round(cover * 100) + '%' };
  const soft = ops.boxBlur(m, w, h, Math.max(1, Math.round(bmin * 0.006)));
  const big = ops.resize(soft, w, h, 1, a.outW, a.outH);
  const out = Buffer.alloc(a.outW * a.outH);
  for (let i = 0; i < out.length; i++) { const v = big[i]; out[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255); }
  fs.writeFileSync(a.outPath, out);
  return { ok: true, cover, device: models.deviceUsed() };
}

const port = process.parentPort;
port.on('message', async (e) => {
  const { id, op, args } = e.data || {};
  try {
    if (op === 'init') { models.init(args); port.postMessage({ id, ok: true, result: {} }); return; }
    if (op === 'shape') { port.postMessage({ id, ok: true, result: await shape(args || {}) }); return; }
    throw new Error('未知步骤 ' + op);
  } catch (err) {
    port.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
});
