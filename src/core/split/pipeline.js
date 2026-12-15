





'use strict';
const fs = require('fs');
const path = require('path');
const ops = require('./imgops');
const codec = require('./codec');
const models = require('./models');
const AUTOCAL = require('../../renderer/autocal-engine.js');

const WORK = 2048;
const G = 4096;
const st = {};

const lum = (rgb, n) => ops.toGray(rgb, n);
function jpegB64(rgb, w, h, maxEdge) {
  let r = rgb, ww = w, hh = h;
  if (Math.max(w, h) > maxEdge) { const k = maxEdge / Math.max(w, h); ww = Math.round(w * k); hh = Math.round(h * k); r = ops.resize(rgb, w, h, 3, ww, hh); }
  return codec.encodeJPEG(ww, hh, codec.rgbToRGBA(r, ww * hh), 88).toString('base64');
}


async function prep({ origPath, aiPath }, progress) {
  const ai = codec.decode(aiPath);
  st.hiW = ai.w; st.hiH = ai.h; st.hiRGB = ops.rgbaToRgb(ai.rgba, ai.w, ai.h);
  const k = Math.min(1, WORK / Math.max(ai.w, ai.h)); const w = Math.round(ai.w * k), h = Math.round(ai.h * k);
  st.w = w; st.h = h; st.k = k;
  const B = ops.resize(st.hiRGB, ai.w, ai.h, 3, w, h);
  st.B = B; const N = w * h;

  if (!origPath) {
    st.A = null; st.added = new Float32Array(N).fill(1); st.addedBin = st.added;
    progress('算深度');
    st.depth = await models.depth(B, w, h);
    return { w, h, hiW: st.hiW, hiH: st.hiH, shift: [0, 0], changed: 1, noOrig: true, imgs: [jpegB64(B, w, h, 1536)] };
  }
  const og = codec.decode(origPath);
  const A = ops.resize(ops.rgbaToRgb(og.rgba, og.w, og.h), og.w, og.h, 3, w, h);
  st.A = A;
  progress('对比原图找改动');

  const LA = lum(A, N), LB = lum(B, N); let best = { dx: 0, dy: 0, e: Infinity }; const S = 6;
  for (let dy = -S; dy <= S; dy++) for (let dx = -S; dx <= S; dx++) {
    let e = 0, n = 0;
    for (let y = S + 8; y < h - S - 8; y += 3) for (let x = S + 8; x < w - S - 8; x += 3) { e += Math.min(20, Math.abs(LA[y * w + x] - LB[(y + dy) * w + x + dx])); n++; }
    e /= n; if (e < best.e) best = { dx, dy, e };
  }
  const Bs = new Float32Array(N * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const yy = Math.min(h - 1, Math.max(0, y + best.dy)), xx = Math.min(w - 1, Math.max(0, x + best.dx));
    for (let c = 0; c < 3; c++) Bs[(y * w + x) * 3 + c] = B[(yy * w + xx) * 3 + c];
  }

  const Bc = Float32Array.from(Bs);
  for (let round = 0; round < 2; round++) {
    const d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = Math.abs(Bc[i * 3] - A[i * 3]) + Math.abs(Bc[i * 3 + 1] - A[i * 3 + 1]) + Math.abs(Bc[i * 3 + 2] - A[i * 3 + 2]);

    const samp = Float32Array.from(d.filter((_, i) => i % 7 === 0)).sort(); const cut = samp[Math.floor(samp.length * 0.25)];
    for (let c = 0; c < 3; c++) {
      let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
      for (let i = 0; i < N; i += 2) if (d[i] <= cut) { const x = Bs[i * 3 + c], y = A[i * 3 + c]; sx += x; sy += y; sxx += x * x; sxy += x * y; n++; }
      const a = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), b = (sy - a * sx) / n;
      for (let i = 0; i < N; i++) Bc[i * 3 + c] = Math.min(255, Math.max(0, a * Bs[i * 3 + c] + b));
    }
  }

  const Ab = [0, 1, 2].map((c) => ops.boxBlur(A.filter((_, i) => i % 3 === c), w, h, 1));
  const Bb = [0, 1, 2].map((c) => ops.boxBlur(Bc.filter((_, i) => i % 3 === c), w, h, 1));
  let dE = new Float32Array(N);
  for (let i = 0; i < N; i++) { const r = (Bb[0][i] - Ab[0][i]) / 255, g = (Bb[1][i] - Ab[1][i]) / 255, b = (Bb[2][i] - Ab[2][i]) / 255; dE[i] = Math.sqrt(r * r + g * g + b * b); }
  dE = ops.boxBlur(dE, w, h, 2);



  const T = Math.min(0.12, Math.max(0.05, ops.median(Array.from(dE.filter((_, i) => i % 11 === 0))) * 3.5));
  let m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = dE[i] > T ? 1 : 0;
  m = ops.dilate(ops.erode(m, w, h, 1), w, h, 1); m = ops.erode(ops.dilate(m, w, h, 3), w, h, 3);
  const { lab, areas } = ops.label(m, w, h); const minA = Math.max(64, N * 0.0003);
  for (let i = 0; i < N; i++) if (lab[i] && areas[lab[i]] < minA) m[i] = 0;
  m = ops.fillHoles(m, w, h, N * 0.02);
  const LBn = lum(Bs, N); for (let i = 0; i < N; i++) LBn[i] /= 255;
  st.added = ops.guided(LBn, m, w, h, 6, 1e-3);
  st.addedBin = new Float32Array(N); for (let i = 0; i < N; i++) st.addedBin[i] = st.added[i] > 0.5 ? 1 : 0;
  progress('算深度');
  st.depth = await models.depth(B, w, h);

  const only = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const a = st.added[i]; for (let c = 0; c < 3; c++) only[i * 3 + c] = B[i * 3 + c] * a + 128 * (1 - a); }
  return { w, h, hiW: st.hiW, hiH: st.hiH, shift: [best.dx, best.dy], changed: +(st.addedBin.reduce((s, v) => s + v, 0) / N).toFixed(3),
    imgs: [jpegB64(A, w, h, 1536), jpegB64(B, w, h, 1536), jpegB64(only, w, h, 1536)] };
}


const BLUR_NAMES = ['清晰', '轻微虚化', '明显虚化', '强烈虚化'];
async function segment({ objects }, progress) {
  const { w, h, B, addedBin, depth: D } = st; const N = w * h;
  const noOrig = !st.A;
  const ys = [], xs = []; if (!noOrig) for (let i = 0; i < N; i += 1) if (addedBin[i]) { ys.push((i / w) | 0); xs.push(i % w); }
  const boxPx = (b) => [b[1] * w / 1000, b[0] * h / 1000, b[3] * w / 1000, b[2] * h / 1000];
  const snap = (p, bx) => {
    const x = p[1] * w / 1000, y = p[0] * h / 1000; let bi = -1, bd = Infinity;
    for (let j = 0; j < xs.length; j += 3) { if (xs[j] < bx[0] || xs[j] > bx[2] || ys[j] < bx[1] || ys[j] > bx[3]) continue; const d = (xs[j] - x) ** 2 + (ys[j] - y) ** 2; if (d < bd) { bd = d; bi = j; } }
    return bi < 0 ? [x, y] : [xs[bi], ys[bi]];
  };
  const objs = (objects || []).filter((o) => Array.isArray(o.box) && o.box.length === 4);
  const boxes = objs.map((o) => boxPx(o.box));
  const pos = objs.map((o, k) => (o.points && o.points.length ? o.points : [[(o.box[0] + o.box[2]) / 2, (o.box[1] + o.box[3]) / 2]]).map((p) => snap(p, boxes[k])));
  const prompts = objs.map((o, k) => {
    const bx = boxes[k];
    const neg = []; pos.forEach((ps, j) => { if (j !== k) for (const q of ps) if (q[0] >= bx[0] && q[0] <= bx[2] && q[1] >= bx[1] && q[1] <= bx[3]) neg.push(q); });
    return { box: bx, points: pos[k].concat(neg), labels: pos[k].map(() => 1).concat(neg.map(() => 0)) };
  });
  progress('SAM 切分 ' + objs.length + ' 件');
  const logits = await models.samSegment(B, w, h, prompts);

  const zone = ops.dilate(addedBin, w, h, 25);
  const keep = [];
  objs.forEach((o, k) => {
    let raw = 0, ch = 0; for (let i = 0; i < N; i++) if (logits[k][i] > 0) { raw++; if (addedBin[i]) ch++; }
    if (raw < 50) return;
    if (ch / raw < 0.5) { progress(null, '「' + o.name + '」原图本来就有，不拆'); return; }
    keep.push(k);
  });
  const owner = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) { if (!zone[i]) continue; let bv = 0, bk = -1; for (const k of keep) if (logits[k][i] > bv) { bv = logits[k][i]; bk = k; } owner[i] = bk; }
  const L = gray(B, N);
  st.objs = [];
  for (const k of keep) {
    let mk = new Float32Array(N); for (let i = 0; i < N; i++) mk[i] = owner[i] === k ? 1 : 0;
    const area = mk.reduce((s, v) => s + v, 0); if (area < 300) continue;
    mk = ops.fillHoles(mk, w, h, area * 0.03);
    for (let i = 0; i < N; i++) if (owner[i] >= 0 && owner[i] !== k) mk[i] = 0;
    const sides = []; let tl = false, tr = false, tt = false, tb = false;
    for (let y = 0; y < h; y++) { if (mk[y * w] || mk[y * w + 1] || mk[y * w + 2]) tl = true; if (mk[y * w + w - 1] || mk[y * w + w - 2] || mk[y * w + w - 3]) tr = true; }
    for (let x = 0; x < w; x++) { if (mk[x] || mk[w + x] || mk[2 * w + x]) tt = true; if (mk[(h - 1) * w + x] || mk[(h - 2) * w + x] || mk[(h - 3) * w + x]) tb = true; }
    if (tl) sides.push('left'); if (tr) sides.push('right'); if (tt) sides.push('top'); if (tb) sides.push('bottom');
    const dv = []; for (let i = 0; i < N; i += 2) if (mk[i] > 0.5) dv.push(D[i]);
    const core = ops.erode(mk, w, h, 4); const sharp = ops.laplacianVar(L, w, h, core);
    const bRaw = objs[k].blur, bNum = bRaw == null || bRaw === '' ? NaN : Number(bRaw);
    let blur = Number.isInteger(bNum) && bNum >= 0 && bNum <= 3 ? bNum : null, blurBy = 'ai';
    if (blur == null) { blur = sharp > 300 ? 0 : sharp > 120 ? 1 : sharp > 60 ? 2 : 3; blurBy = 'local'; }
    const occ = Array.isArray(objs[k].occludes) ? objs[k].occludes.map(Number).filter(Number.isFinite) : [];
    st.objs.push({ name: String(objs[k].name || '物体'), mask: mk, depth: ops.median(dv), sides, blur, blurBy, why: objs[k].blur_reason || objs[k].why || '', sharp: Math.round(sharp),
      vid: Number(objs[k].id), occ, full: typeof objs[k].full === 'string' ? objs[k].full.trim() : '' });
  }
  const order = stackOrder(st.objs, w, h, D);
  st.objs = order.list;
  if (order.notes.length) progress(null, '图层前后：' + order.notes.join('；'));
  return { objects: st.objs.map((o) => ({ name: o.name, blur: o.blur, blurName: BLUR_NAMES[o.blur], blurBy: o.blurBy, why: o.why, sides: o.sides, depth: +o.depth.toFixed(3), area: Math.round(o.mask.reduce((s, v) => s + v, 0)) })) };
}
function gray(rgb, n) { const g = lum(rgb, n); return g; }






function stackOrder(objs, w, h, D) {
  const K = objs.length, N = w * h, f = Math.max(w, h) / 2048;
  const lo = Math.max(3, 8 * f), hi = Math.max(lo + 4, 30 * f), near = Math.max(2, 4 * f), minN = Math.max(8, Math.round(15 * f));

  const minTouch = Math.max(20, Math.round(40 * f));
  const above = Array.from({ length: K }, () => new Set());
  const notes = [];
  const byVid = new Map(objs.map((o, i) => [o.vid, i]));
  objs.forEach((o, a) => { for (const v of o.occ) { const b = byVid.get(v); if (b != null && b !== a) above[a].add(b); } });
  const dist = objs.map((o) => ops.distanceTo(o.mask, w, h));
  const bb = objs.map((o) => { let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let i = 0; i < N; i++) if (o.mask[i] > 0.5) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; });
  for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) {
    if (above[a].has(b) || above[b].has(a)) continue;
    const A = bb[a], Bx = bb[b];
    if (A[0] - hi > Bx[2] || Bx[0] - hi > A[2] || A[1] - hi > Bx[3] || Bx[1] - hi > A[3]) continue;
    const X0 = Math.max(0, Math.min(A[0], Bx[0])), Y0 = Math.max(0, Math.min(A[1], Bx[1])), X1 = Math.min(w - 1, Math.max(A[2], Bx[2])), Y1 = Math.min(h - 1, Math.max(A[3], Bx[3]));
    let touch = 0; const da = [], db = [];
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      const i = y * w + x;
      if (objs[a].mask[i] > 0.5) { const d = dist[b][i]; if (d <= near) touch++; if (d >= lo && d <= hi) da.push(D[i]); }
      else if (objs[b].mask[i] > 0.5) { const d = dist[a][i]; if (d >= lo && d <= hi) db.push(D[i]); }
    }
    if (touch < minTouch || da.length < minN || db.length < minN) continue;
    const ma = ops.median(da), mb = ops.median(db);
    if (process.env['SPLIT' + '_' + 'DEBUG']) console.log('  [交界] ' + objs[a].name + ' ' + ma.toFixed(3) + ' / ' + objs[b].name + ' ' + mb.toFixed(3) + '（交界 ' + touch + 'px，整件 ' + objs[a].depth.toFixed(3) + ' / ' + objs[b].depth.toFixed(3) + '）');
    if (Math.abs(ma - mb) < 0.01) continue;

    if ((ma > mb) !== (objs[a].depth > objs[b].depth) && Math.abs(ma - mb) < 0.02) continue;
    if (ma > mb) above[a].add(b); else above[b].add(a);
  }

  const left = new Set(objs.map((_, i) => i)), out = [];
  while (left.size) {
    let pick = -1;
    for (const i of left) {
      let ok = true; for (const b of above[i]) if (left.has(b)) { ok = false; break; }
      if (ok && (pick < 0 || objs[i].depth < objs[pick].depth)) pick = i;
    }
    if (pick < 0) { for (const i of left) if (pick < 0 || objs[i].depth < objs[pick].depth) pick = i; notes.push('「' + objs[pick].name + '」前后关系有矛盾，按远近放'); }
    left.delete(pick); out.push(objs[pick]);
  }
  for (let a = 0; a < K; a++) for (const b of above[a]) {
    const ia = out.indexOf(objs[a]), ib = out.indexOf(objs[b]);
    if (ia > ib && objs[a].depth < objs[b].depth) notes.push('「' + objs[a].name + '」压在「' + objs[b].name + '」上面');
  }
  return { list: out, notes };
}



function maskHi(o) {
  if (o._hi) return o._hi;
  const { w, h, hiW, hiH } = st;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (o.mask[y * w + x] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return (o._hi = { X0: 0, Y0: 0, W: 1, H: 1, a: new Float32Array(1) });
  x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(w - 1, x1 + 2); y1 = Math.min(h - 1, y1 + 2);
  const sx = hiW / w, sy = hiH / h, cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const X0 = Math.round(x0 * sx), Y0 = Math.round(y0 * sy), X1 = Math.min(hiW, Math.round((x1 + 1) * sx)), Y1 = Math.min(hiH, Math.round((y1 + 1) * sy));
  return (o._hi = { X0, Y0, W: X1 - X0, H: Y1 - Y0, a: ops.resize(ops.crop(o.mask, w, h, 1, x0, y0, cw, ch), cw, ch, 1, X1 - X0, Y1 - Y0) });
}
const hiAt = (m, X, Y) => (X >= m.X0 && Y >= m.Y0 && X < m.X0 + m.W && Y < m.Y0 + m.H ? m.a[(Y - m.Y0) * m.W + X - m.X0] : 0);

const hiCrop = (m, x0, y0, cw, ch) => ops.crop(m.a, m.W, m.H, 1, x0 - m.X0, y0 - m.Y0, cw, ch);

async function grid({ outPath }) {
  const n = st.objs.length; const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const cw = Math.floor(G / cols), ch = Math.floor(G / rows);
  const canvas = new Float32Array(G * G * 3).fill(255);
  const { hiW, hiH, hiRGB } = st;
  const items = [];
  st.objs.forEach((o, i) => {
    const m = maskHi(o);
    let x0 = hiW, y0 = hiH, x1 = 0, y1 = 0;
    for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.a[y * m.W + x] > 0.02) { const X = m.X0 + x, Y = m.Y0 + y; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
    x1++; y1++; const w0 = x1 - x0, h0 = y1 - y0;
    const room = o.sides.length ? 0.55 : 0.76;


    const s = Math.min(8, cw * room / w0, ch * room / h0);
    const tw = Math.max(1, Math.round(w0 * s)), th = Math.max(1, Math.round(h0 * s));
    const cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch, mx = Math.floor(cw * 0.05), my = Math.floor(ch * 0.05);
    const R = o.sides.includes('right'), Lf = o.sides.includes('left'), Bt = o.sides.includes('bottom'), Tp = o.sides.includes('top');
    const px = cx + (R && !Lf ? mx : Lf && !R ? cw - tw - mx : Math.floor((cw - tw) / 2));
    const py = cy + (Bt && !Tp ? my : Tp && !Bt ? ch - th - my : Math.floor((ch - th) / 2));
    const rgb = ops.resize(ops.crop(hiRGB, hiW, hiH, 3, x0, y0, w0, h0), w0, h0, 3, tw, th);
    const al = ops.resize(hiCrop(m, x0, y0, w0, h0), w0, h0, 1, tw, th);
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const v = Math.min(1, Math.max(0, al[y * tw + x])), d = ((py + y) * G + px + x) * 3;
      for (let c = 0; c < 3; c++) canvas[d + c] = canvas[d + c] * (1 - v) + rgb[(y * tw + x) * 3 + c] * v;
    }
    items.push({ i, name: o.name, sides: o.sides, blur: o.blur, cell: [cx, cy, cw, ch], place: [px, py, tw, th], s, bbox: [x0, y0, x1, y1] });
  });
  fs.writeFileSync(outPath, codec.encodeJPEG(G, G, codec.rgbToRGBA(canvas, G * G), 94));
  st.grid = { cols, rows, items };
  return { cols, rows, items: items.map((it) => ({ name: it.name, sides: it.sides, blur: it.blur, full: st.objs[it.i].full || '' })) };
}





const aff = {
  compose: (P, Q) => [P[0] * Q[0] + P[1] * Q[3], P[0] * Q[1] + P[1] * Q[4], P[0] * Q[2] + P[1] * Q[5] + P[2],
    P[3] * Q[0] + P[4] * Q[3], P[3] * Q[1] + P[4] * Q[4], P[3] * Q[2] + P[4] * Q[5] + P[5]],
  inv: (P) => {
    const det = P[0] * P[4] - P[1] * P[3]; const a = P[4] / det, b = -P[1] / det, d = -P[3] / det, e = P[0] / det;
    return [a, b, -(a * P[2] + b * P[5]), d, e, -(d * P[2] + e * P[5])];
  },
  apply: (P, x, y) => [P[0] * x + P[1] * y + P[2], P[3] * x + P[4] * y + P[5]],
  scale: (k, l) => [k, 0, 0.5 * k - 0.5, 0, l, 0.5 * l - 0.5],
};

function cellAt(cell, f) {
  if (!(f < 1)) return { rgb: cell.rgb, a: cell.a, w: cell.w, h: cell.h, F: [1, 0, 0, 0, 1, 0] };
  const w = Math.max(2, Math.round(cell.w * f)), h = Math.max(2, Math.round(cell.h * f));
  return { rgb: ops.resize(cell.rgb, cell.w, cell.h, 3, w, h), a: ops.resize(cell.a, cell.w, cell.h, 1, w, h), w, h, F: aff.scale(w / cell.w, h / cell.h) };
}
const tScale = (T) => Math.sqrt(Math.abs(T[0] * T[4] - T[1] * T[3]));


function smallGrid(x0, y0, cw, ch) {
  const q = Math.min(1, 512 / Math.max(cw, ch)), sw = Math.max(16, Math.round(cw * q)), sh = Math.max(16, Math.round(ch * q));
  return { sw, sh, q, G: aff.compose([1, 0, x0, 0, 1, y0], aff.inv(aff.scale(sw / cw, sh / ch))) };
}

function renderSmall(cell, T, sg) {
  const c = cellAt(cell, sg.q / tScale(T));
  return ops.warpRGBA(c.rgb, c.a, c.w, c.h, aff.compose(c.F, aff.compose(T, sg.G)), sg.sw, sg.sh);
}

function visBox(o, thr = 0.5) {
  const m = maskHi(o); let bx0 = Infinity, by0 = Infinity, bx1 = -1, by1 = -1;
  for (let y = 0; y < m.H; y += 2) for (let x = 0; x < m.W; x += 2) if (m.a[y * m.W + x] > thr) { const X = m.X0 + x, Y = m.Y0 + y; if (X < bx0) bx0 = X; if (X > bx1) bx1 = X; if (Y < by0) by0 = Y; if (Y > by1) by1 = Y; }
  return bx1 < 0 ? null : { bx0, by0, bx1: bx1 + 1, by1: by1 + 1 };
}

async function build({ bananaPath, selection, outDir, tag }, progress) {
  const { hiW, hiH, hiRGB } = st;
  const out = codec.decode(bananaPath); const GO = ops.resize(ops.rgbaToRgb(out.rgba, out.w, out.h), out.w, out.h, 3, G, G);
  const AIg = lum(hiRGB, hiW * hiH);
  const items = [];
  for (const it of st.grid.items) {
    const o = st.objs[it.i]; const [cx, cy, cw, ch] = it.cell, [px, py, tw, th] = it.place, s = it.s, [x0, y0] = it.bbox;
    progress('抠图「' + o.name + '」');
    const rgb = ops.crop(GO, G, G, 3, cx, cy, cw, ch);
    const a = await models.matte(rgb, cw, ch);

    const inPlace = new Float32Array(cw * ch); for (let y = py - cy; y < py - cy + th; y++) for (let x = px - cx; x < px - cx + tw; x++) inPlace[y * cw + x] = 1;
    const { lab } = ops.label(a, cw, ch); const ids = new Set(); for (let i = 0; i < cw * ch; i++) if (lab[i] && inPlace[i] && a[i] > 0.5) ids.add(lab[i]);
    if (!ids.size) { progress(null, '「' + o.name + '」香蕉回图里没找到，跳过'); continue; }
    const keepM = new Float32Array(cw * ch); for (let i = 0; i < cw * ch; i++) keepM[i] = ids.has(lab[i]) ? 1 : 0;
    const keepD = ops.dilate(keepM, cw, ch, 2); for (let i = 0; i < a.length; i++) a[i] *= keepD[i];
    const cell = { rgb, a, w: cw, h: ch };

    let T = [s, 0, (px - cx) - s * x0 + 0.5 * s - 0.5, 0, s, (py - cy) - s * y0 + 0.5 * s - 0.5];


    progress('对位「' + o.name + '」');
    const T0 = T, cands = [];
    const add = (Tc, how) => { const d = visDiff(o, cell, Tc); if (d) cands.push(Object.assign({ T: Tc, how }, d)); };
    const ecc = (Ts) => { let Te = Ts; for (let pass = 0; pass < 2; pass++) { const T2 = registerT(o, cell, Te, AIg); if (!T2) break; Te = T2; } return Te; };
    add(T0, '拼图原位');
    const Te = ecc(T0); if (Te !== T0) add(Te, '精配');
    const rg = regionOf(o);
    const ca = rg && coarseAlign(o, cell, T0, AIg, rg.bx0, rg.by0, rg.cw, rg.ch);
    if (ca) { const Tc = aff.compose(T0, aff.inv(ca.S)); add(Tc, '粗找×' + ca.k.toFixed(2)); const Tce = ecc(Tc); if (Tce !== Tc) add(Tce, '粗找×' + ca.k.toFixed(2) + '+精配'); }
    cands.sort((p, q) => p.score - q.score);
    const pick = cands[0];
    if (pick) T = pick.T;
    const moved = !!pick && pick.how !== '拼图原位';
    if (pick && pick.diff > 30) progress(null, '「' + o.name + '」香蕉画得和原件差别大（看得见部分平均差 ' + pick.diff.toFixed(0) + '），按最像的位置放：' + pick.how);
    items.push({ o, cell, T, moved, how: pick ? pick.how : '拼图原位', fitDiff: pick ? Math.round(pick.diff) : null });
  }
  progress('校色');
  colorMatch(items, hiRGB, hiW, hiH);

  const kx = (selection.right - selection.left) / hiW, ky = (selection.bottom - selection.top) / hiH;
  const D2S = aff.compose(aff.inv(aff.scale(kx, ky)), [1, 0, -selection.left, 0, 1, -selection.top]);
  const S2D = aff.inv(D2S);


  const res = [];
  for (let j = 0; j < items.length; j++) {
    const { o, cell, T } = items[j];
    progress('生成图层「' + o.name + '」');

    let ax0 = cell.w, ay0 = cell.h, ax1 = -1, ay1 = -1;
    for (let y = 0; y < cell.h; y++) for (let x = 0; x < cell.w; x++) if (cell.a[y * cell.w + x] > 0.004) { if (x < ax0) ax0 = x; if (x > ax1) ax1 = x; if (y < ay0) ay0 = y; if (y > ay1) ay1 = y; }
    if (ax1 < 0) continue;
    const C2D = aff.compose(S2D, aff.inv(T));
    const cs = [[ax0 - 1, ay0 - 1], [ax1 + 1, ay0 - 1], [ax0 - 1, ay1 + 1], [ax1 + 1, ay1 + 1]].map(([x, y]) => aff.apply(C2D, x, y));
    const ox = Math.floor(Math.min(...cs.map((p) => p[0]))) - 4, oy = Math.floor(Math.min(...cs.map((p) => p[1]))) - 4;
    const dw = Math.ceil(Math.max(...cs.map((p) => p[0]))) + 5 - ox, dh = Math.ceil(Math.max(...cs.map((p) => p[1]))) + 5 - oy;
    if (!(dw > 0 && dh > 0) || dw * dh > 120e6) { progress(null, '「' + o.name + '」图层尺寸异常（' + dw + '×' + dh + '），跳过'); continue; }

    const c = cellAt(cell, Math.sqrt(kx * ky) / tScale(T));
    const r = ops.warpRGBA(c.rgb, c.a, c.w, c.h, aff.compose(c.F, aff.compose(T, aff.compose(D2S, [1, 0, ox, 0, 1, oy]))), dw, dh);
    if (items[j].cm) {
      const n = dw * dh, px = new Uint8ClampedArray(n * 4);
      for (let i = 0; i < n; i++) { px[i * 4] = r.rgb[i * 3]; px[i * 4 + 1] = r.rgb[i * 3 + 1]; px[i * 4 + 2] = r.rgb[i * 3 + 2]; px[i * 4 + 3] = 255; }
      AUTOCAL.applyInPlace(px, items[j].cm, 1, true);
      for (let i = 0; i < n; i++) { r.rgb[i * 3] = px[i * 4]; r.rgb[i * 3 + 1] = px[i * 4 + 1]; r.rgb[i * 3 + 2] = px[i * 4 + 2]; }
    }
    const a = ops.shrinkFeather(r.a, dw, dh, 2);
    let bx0 = dw, by0 = dh, bx1 = -1, by1 = -1;
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) if (a[y * dw + x] > 0.004) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < 0) continue;
    const cw2 = bx1 - bx0 + 1, ch2 = by1 - by0 + 1;
    const png = codec.encodePNG(cw2, ch2, ops.rgbAlphaToRGBA(ops.crop(r.rgb, dw, dh, 3, bx0, by0, cw2, ch2), ops.crop(a, dw, dh, 1, bx0, by0, cw2, ch2), cw2 * ch2));
    const file = path.join(outDir, `gen_split_${tag}_${String(j).padStart(2, '0')}.png`); fs.writeFileSync(file, png);
    res.push({ path: file, name: o.name, left: ox + bx0, top: oy + by0, w: cw2, h: ch2, depth: o.depth, k: st.objs.indexOf(o), colorBy: items[j].colorBy || 'none', registered: items[j].moved, how: items[j].how, fitDiff: items[j].fitDiff });
  }
  await models.releaseAll();
  return { layers: res, device: models.deviceUsed() };
}




function coarseAlign(o, cell, T, AIg, bx0, by0, cw, ch) {
  const { hiW, hiH } = st;
  const qc = Math.min(1, 128 / Math.max(cw, ch)), gw = Math.max(16, Math.round(cw * qc)), gh = Math.max(16, Math.round(ch * qc));
  const Gc = aff.compose([1, 0, bx0, 0, 1, by0], aff.inv(aff.scale(gw / cw, gh / ch)));
  const tpl = ops.resize(ops.crop(AIg, hiW, hiH, 1, bx0, by0, cw, ch), cw, ch, 1, gw, gh);
  const vis = ops.resize(hiCrop(maskHi(o), bx0, by0, cw, ch), cw, ch, 1, gw, gh);
  const mIdx = []; for (let i = 0; i < gw * gh; i++) if (vis[i] > 0.5) mIdx.push(i);
  if (mIdx.length < 40) return null;
  const vb = visBox(o), cxs = (vb.bx0 + vb.bx1) / 2, cys = (vb.by0 + vb.by1) / 2;
  const R = Math.round(0.3 * Math.max(gw, gh));
  let best = { score: -Infinity }, idScore = -Infinity;
  const scales = [1]; for (let si = 0; si <= 12; si++) scales.push(0.6 * Math.pow(1.6 / 0.6, si / 12));
  for (const k of scales) {
    const Sk = [k, 0, cxs - k * cxs, 0, k, cys - k * cys];
    const c = cellAt(cell, qc / (tScale(T) / k));
    const lay = ops.warpRGBA(c.rgb, c.a, c.w, c.h, aff.compose(c.F, aff.compose(T, aff.compose(aff.inv(Sk), Gc))), gw, gh);
    const lg = ops.toGray(lay.rgb, gw * gh);
    const score = (dx, dy) => {
      let n = 0, st1 = 0, sl = 0, stt = 0, sll = 0, stl = 0;
      for (const i of mIdx) {
        const x = i % gw - dx, y = ((i / gw) | 0) - dy; if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
        const j = y * gw + x; if (lay.a[j] < 0.5) continue;
        const t = tpl[i], l = lg[j]; n++; st1 += t; sl += l; stt += t * t; sll += l * l; stl += t * l;
      }
      const cover = n / mIdx.length; if (cover < 0.5) return -Infinity;
      const vt = stt - st1 * st1 / n, vl = sll - sl * sl / n; if (vt <= 1e-6 || vl <= 1e-6) return -Infinity;
      return ((stl - st1 * sl / n) / Math.sqrt(vt * vl)) * Math.sqrt(cover);
    };
    if (k === 1) idScore = score(0, 0);
    let kb = { score: -Infinity };
    for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) { const s2 = score(dx, dy); if (s2 > kb.score) kb = { score: s2, dx, dy }; }
    for (let dy = kb.dy - 1; dy <= kb.dy + 1; dy++) for (let dx = kb.dx - 1; dx <= kb.dx + 1; dx++) { const s2 = score(dx, dy); if (s2 > kb.score) kb = { score: s2, dx, dy }; }
    if (kb.score > best.score) best = { score: kb.score, k, dx: kb.dx, dy: kb.dy };
  }

  if (!(best.score > 0.2) || best.score < idScore + 0.05) return null;
  const S = aff.compose([1, 0, best.dx / qc, 0, 1, best.dy / qc], [best.k, 0, cxs - best.k * cxs, 0, best.k, cys - best.k * cys]);
  return { S, score: best.score, k: best.k };
}



function visDiff(o, cell, T) {
  const { hiW, hiH, hiRGB } = st;
  const vb = visBox(o); if (!vb) return null;
  const cw = vb.bx1 - vb.bx0, ch = vb.by1 - vb.by0; const sg = smallGrid(vb.bx0, vb.by0, cw, ch);
  const lay = renderSmall(cell, T, sg);
  const ogS = ops.resize(ops.crop(hiRGB, hiW, hiH, 3, vb.bx0, vb.by0, cw, ch), cw, ch, 3, sg.sw, sg.sh);
  const visC = ops.resize(hiCrop(maskHi(o), vb.bx0, vb.by0, cw, ch), cw, ch, 1, sg.sw, sg.sh);
  let s = 0, n = 0, nv = 0;
  for (let i = 0; i < sg.sw * sg.sh; i++) {
    if (!(visC[i] > 0.5)) continue; nv++;
    if (!(lay.a[i] > 0.9)) continue; n++;
    s += Math.abs(lay.rgb[i * 3] - ogS[i * 3]) + Math.abs(lay.rgb[i * 3 + 1] - ogS[i * 3 + 1]) + Math.abs(lay.rgb[i * 3 + 2] - ogS[i * 3 + 2]);
  }
  if (!nv || !n) return null;
  const diff = s / n / 3, cover = n / nv;
  return { diff, cover, score: diff + 60 * (1 - cover) };
}


function regionOf(o) {
  const { hiW, hiH } = st;
  const vb = visBox(o); if (!vb) return null;
  const pad = Math.round(0.03 * Math.max(hiW, hiH));
  const bx0 = Math.max(0, vb.bx0 - pad), by0 = Math.max(0, vb.by0 - pad), bx1 = Math.min(hiW, vb.bx1 + pad), by1 = Math.min(hiH, vb.by1 + pad);
  return { vb, bx0, by0, cw: bx1 - bx0, ch: by1 - by0 };
}


function registerT(o, cell, T, AIg) {
  const { hiW, hiH } = st;
  const rg = regionOf(o); if (!rg) return null;
  const { vb, bx0, by0, cw, ch } = rg; const sg = smallGrid(bx0, by0, cw, ch);
  const lay = renderSmall(cell, T, sg);
  const tpl = ops.gaussBlur(ops.resize(ops.crop(AIg, hiW, hiH, 1, bx0, by0, cw, ch), cw, ch, 1, sg.sw, sg.sh), sg.sw, sg.sh, 1.5);
  const inp = ops.gaussBlur(ops.toGray(lay.rgb, sg.sw * sg.sh), sg.sw, sg.sh, 1.5);
  const visC = ops.resize(hiCrop(maskHi(o), bx0, by0, cw, ch), cw, ch, 1, sg.sw, sg.sh);
  let mk = new Float32Array(sg.sw * sg.sh); for (let i = 0; i < mk.length; i++) mk[i] = visC[i] > 0.5 && lay.a[i] > 0.8 ? 1 : 0;
  mk = ops.erode(mk, sg.sw, sg.sh, 2);
  if (mk.reduce((s, v) => s + v, 0) < 300) return null;
  const W = ops.eccAffinePyr(tpl, inp, sg.sw, sg.sh, mk); if (!W) return null;
  const scx = Math.hypot(W[0], W[3]), scy = Math.hypot(W[1], W[4]), ang = Math.atan2(W[3], W[0]) * 180 / Math.PI;
  if (!(scx > 0.85 && scx < 1.15 && scy > 0.85 && scy < 1.15 && Math.abs(ang) < 10)) return null;

  const Dm = aff.compose(sg.G, aff.compose(Array.from(W), aff.inv(sg.G)));
  const cxv = (vb.bx0 + vb.bx1) / 2, cyv = (vb.by0 + vb.by1) / 2, [ux, uy] = aff.apply(Dm, cxv, cyv);
  if (Math.hypot(ux - cxv, uy - cyv) > 0.07 * Math.max(hiW, hiH)) return null;
  return aff.compose(T, Dm);
}


function colorMatch(items, hiRGB, hiW, hiH) {
  const jobs = [];
  for (const it of items) {
    const vb = visBox(it.o); if (!vb) continue;
    const cw = vb.bx1 - vb.bx0, ch = vb.by1 - vb.by0; const sg = smallGrid(vb.bx0, vb.by0, cw, ch);
    const lay = renderSmall(it.cell, it.T, sg);
    const ogS = ops.resize(ops.crop(hiRGB, hiW, hiH, 3, vb.bx0, vb.by0, cw, ch), cw, ch, 3, sg.sw, sg.sh);
    const visC = ops.resize(hiCrop(maskHi(it.o), vb.bx0, vb.by0, cw, ch), cw, ch, 1, sg.sw, sg.sh);
    const n = sg.sw * sg.sh, ai = new Uint8ClampedArray(n * 4), og = new Uint8ClampedArray(n * 4); let nv = 0;
    for (let i = 0; i < n; i++) {
      if (lay.a[i] > 0.9 && visC[i] > 0.5) { for (let c = 0; c < 3; c++) { ai[i * 4 + c] = lay.rgb[i * 3 + c]; og[i * 4 + c] = ogS[i * 3 + c]; } nv++; }
      else { og[i * 4] = og[i * 4 + 1] = og[i * 4 + 2] = 255; }
      ai[i * 4 + 3] = og[i * 4 + 3] = 255;
    }
    if (nv < 400) continue;
    jobs.push({ it, ai, og, w: sg.sw, h: sg.sh });
  }
  const OPT = { rgba: true, minInlier: 0.02, maxResidual: 6 };
  let G2 = null;
  if (jobs.length > 1) {
    const MW = Math.max(...jobs.map((j) => j.w)), MH = jobs.reduce((s, j) => s + j.h, 0);
    const ai = new Uint8ClampedArray(MW * MH * 4), og = new Uint8ClampedArray(MW * MH * 4);
    for (let i = 0; i < MW * MH; i++) { ai[i * 4 + 3] = 255; og.fill(255, i * 4, i * 4 + 4); }
    let yo = 0; for (const j of jobs) { for (let y = 0; y < j.h; y++) { ai.set(j.ai.subarray(y * j.w * 4, (y + 1) * j.w * 4), (yo + y) * MW * 4); og.set(j.og.subarray(y * j.w * 4, (y + 1) * j.w * 4), (yo + y) * MW * 4); } yo += j.h; }
    const g = AUTOCAL.fit(ai, og, MW, MH, OPT); if (g.ok) G2 = g;
  }
  for (const j of jobs) {
    const own = AUTOCAL.fit(j.ai, j.og, j.w, j.h, OPT);
    j.it.colorBy = own.ok ? 'own' : G2 ? 'global' : 'none';
    j.it.cm = own.ok ? own : G2;
  }
}

module.exports = { prep, segment, grid, build, BLUR_NAMES, _state: st };
