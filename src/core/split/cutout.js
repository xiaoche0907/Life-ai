




'use strict';
const fs = require('fs');
const ops = require('./imgops');
const codec = require('./codec');
const models = require('./models');

let cs = null;

async function loadLayer({ rawPath, w, h, comp, previewPath }) {
  const buf = fs.readFileSync(rawPath);
  const n = w * h;
  if (buf.length < n * comp) throw new Error('图层数据不完整（' + buf.length + '<' + (n * comp) + '）');
  const rgb = new Float32Array(n * 3);
  const a = comp === 4 ? new Float32Array(n) : null;
  for (let i = 0; i < n; i++) {
    const al = comp === 4 ? buf[i * 4 + 3] / 255 : 1;
    if (a) a[i] = al;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = buf[i * comp + c] * al + 255 * (1 - al);
  }
  cs = { w, h, rgb, a, subj: null, objs: new Map(), seq: 0 };
  if (previewPath) {
    const k = Math.min(1, 1600 / Math.max(w, h)), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k));
    fs.writeFileSync(previewPath, codec.encodeJPEG(pw, ph, codec.rgbToRGBA(ops.resize(rgb, w, h, 3, pw, ph), pw * ph), 90));
  }
  return { w, h, transparent: !!a };
}



async function subject({ hair } = {}) {
  if (!cs) throw new Error('还没读图层');
  cs.subj = await models.matte(cs.rgb, cs.w, cs.h);
  cs.hair = false;
  if (hair && models.hairOn()) {
    await models.release('biref');
    cs.subj = await models.hairRefine(cs.rgb, cs.w, cs.h, cs.subj);
    cs.hair = true;
  }
  return { hair: cs.hair };
}

async function samPrep() {
  if (!cs) throw new Error('还没读图层');
  await models.samEmbed(cs.rgb, cs.w, cs.h);
  return {};
}




function pickWhole(r, cx, cy, strict) {
  const n = r.w * r.h, best = Math.max(...r.iou);
  const ix = Math.max(0, Math.min(r.w - 1, Math.floor(cx * r.w))), iy = Math.max(0, Math.min(r.h - 1, Math.floor(cy * r.h))), at = iy * r.w + ix;
  let pick = -1, pickArea = 0;
  r.masks.forEach((m, j) => {
    if (r.iou[j] < best * 0.92 || !(m[at] > 0)) return;
    let area = 0; for (let i = 0; i < n; i++) if (m[i] > 0) area++;
    if (!area || area / n > 0.6) return;
    const { lab, areas } = ops.label(m, r.w, r.h, 0);
    if (areas[lab[at]] / area < 0.85) return;
    if (pick < 0 || area > pickArea) { pick = j; pickArea = area; }
  });
  if (pick >= 0) return pick;
  return strict ? -1 : r.iou.indexOf(best);
}


async function samClick({ x, y, add }) {
  if (!cs) throw new Error('还没读图层');
  const px = Math.max(0, Math.min(cs.w - 1, x * cs.w)), py = Math.max(0, Math.min(cs.h - 1, y * cs.h));
  for (const [id, o] of cs.objs) {
    const ix = Math.min(o.pw - 1, Math.floor(x * o.pw)), iy = Math.min(o.ph - 1, Math.floor(y * o.ph));
    if (o.m[iy * o.pw + ix] > 0.5) { cs.objs.delete(id); return { removed: id }; }
  }
  const r = await models.samPoint([[px, py]], [1]);
  const j = pickWhole(r, x, y);
  const m = soft(r.masks[j]);
  let cleared = false;
  if (!add && cs.objs.size) { cs.objs.clear(); cleared = true; }
  const id = ++cs.seq;
  cs.objs.set(id, { m, pw: r.w, ph: r.h });
  return { id, cleared, png: highlightPng(m, r.w, r.h) };
}


const soft = (lg) => { const m = new Float32Array(lg.length); for (let i = 0; i < m.length; i++) { const v = 1 / (1 + Math.exp(-lg[i])); m[i] = v < 0.05 ? 0 : v; } return m; };

function highlightPng(m, w, h) {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < m.length; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = m[i] > 0.5 ? 255 : Math.round(m[i] * 2 * 255 * 0.6); }
  return 'data:image/png;base64,' + codec.encodePNG(w, h, rgba).toString('base64');
}





async function samBox({ x0, y0, x1, y1, add }) {
  if (!cs) throw new Error('还没读图层');
  const t0 = Date.now();
  const bx0 = Math.max(0, Math.min(x0, x1)), bx1 = Math.min(1, Math.max(x0, x1)), by0 = Math.max(0, Math.min(y0, y1)), by1 = Math.min(1, Math.max(y0, y1));
  if (bx1 - bx0 < 0.003 || by1 - by0 < 0.003) return { added: [], cleared: false, tried: 0, ms: 0 };
  const bw = bx1 - bx0, bh = by1 - by0, ar = (bw * cs.w) / (bh * cs.h);
  const N = 30, nx = Math.max(2, Math.min(9, Math.round(Math.sqrt(N * ar)))), ny = Math.max(2, Math.min(9, Math.round(N / nx)));
  let seen = null, mw = 0, mh = 0;
  const kept = [];

  const prevIds = add ? [] : [...cs.objs.keys()];

  const exist = add ? [...cs.objs.values()] : [];
  for (const o of exist) if (!o.on) { o.on = Uint8Array.from(o.m, (v) => (v > 0.5 ? 1 : 0)); o.area = o.on.reduce((a, b) => a + b, 0); }
  const added = [];
  let tried = 0;
  for (let gy = 0; gy < ny; gy++) for (let gx = 0; gx < nx; gx++) {
    const x = bx0 + (gx + 0.5) / nx * bw, y = by0 + (gy + 0.5) / ny * bh;
    if (seen) { const ix = Math.min(mw - 1, Math.floor(x * mw)), iy = Math.min(mh - 1, Math.floor(y * mh)); if (seen[iy * mw + ix]) continue; }
    tried++;
    const r = await models.samPoint([[x * cs.w, y * cs.h]], [1]);
    if (!seen) { mw = r.w; mh = r.h; seen = new Uint8Array(mw * mh); }
    const j = pickWhole(r, x, y, true);
    const n = mw * mh, ix0 = Math.floor(bx0 * mw), ix1 = Math.ceil(bx1 * mw), iy0 = Math.floor(by0 * mh), iy1 = Math.ceil(by1 * mh);
    if (j < 0) {
      const lb = r.masks[r.iou.indexOf(Math.max(...r.iou))];
      for (let i = 0; i < n; i++) if (lb[i] > 0) seen[i] = 1;
      continue;
    }
    const lg = r.masks[j];
    const on = new Uint8Array(n);
    let area = 0, inside = 0;
    for (let i = 0; i < n; i++) {
      if (!(lg[i] > 0)) continue;
      on[i] = 1; seen[i] = 1; area++;
      const px = i % mw, py = (i / mw) | 0;
      if (px >= ix0 && px < ix1 && py >= iy0 && py < iy1) inside++;
    }

    const boxArea = (ix1 - ix0) * (iy1 - iy0);
    if (area < Math.max(30, n * 0.0002, boxArea * 0.003) || area > n * 0.6 || inside / area < 0.7) continue;

    const dup = (o, oa) => { let s = 0; for (let i = 0; i < n; i++) if (on[i] && o[i]) s++; return s > 0.8 * Math.min(area, oa); };
    if (kept.some((k) => dup(k.on, k.area)) || exist.some((e) => dup(e.on, e.area))) continue;
    const m = soft(lg);
    kept.push({ on, area });
    const id = ++cs.seq;
    cs.objs.set(id, { m, pw: mw, ph: mh, on, area });
    added.push({ id, png: highlightPng(m, mw, mh) });
  }
  let cleared = false;
  if (added.length && prevIds.length) { for (const id of prevIds) cs.objs.delete(id); cleared = true; }
  return { added, cleared, tried, ms: Date.now() - t0 };
}


async function finalize({ mode, outPath, fullW, fullH, pngPath }) {
  if (!cs) throw new Error('还没读图层');
  const { w, h } = cs, n = w * h;
  let m;
  if (mode === 'objects') {
    if (!cs.objs.size) throw new Error('还没点选物件');
    m = new Float32Array(n);
    for (const o of cs.objs.values()) {
      const up = ops.resize(o.m, o.pw, o.ph, 1, w, h);
      for (let i = 0; i < n; i++) if (up[i] > m[i]) m[i] = up[i];
    }
  } else {
    if (!cs.subj) await subject();
    m = mode === 'background' ? cs.subj.map((v) => 1 - v) : Float32Array.from(cs.subj);
  }
  if (cs.a) for (let i = 0; i < n; i++) m[i] *= cs.a[i];
  if (fullW !== w || fullH !== h) m = ops.resize(m, w, h, 1, fullW, fullH);


  const hair = mode !== 'objects' && !!cs.hair;
  const px = hair ? 0 : shrinkPx(fullW, fullH);
  if (px) m = ops.shrinkFeather(m, fullW, fullH, px);
  const N = fullW * fullH, gray = Buffer.alloc(N);
  let on = 0;
  for (let i = 0; i < N; i++) { const v = m[i] < 0 ? 0 : m[i] > 1 ? 1 : m[i]; gray[i] = Math.round(v * 255); if (v > 0.5) on++; }
  fs.writeFileSync(outPath, gray);

  if (pngPath) {
    const rgba = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 255; rgba[i * 4 + 3] = gray[i]; }
    fs.writeFileSync(pngPath, codec.encodePNG(fullW, fullH, rgba));
  }
  return { w: fullW, h: fullH, cover: on / N, px, hair };
}
const shrinkPx = () => 1;

function reset() { cs = null; models.samForget(); return {}; }

module.exports = { loadLayer, subject, samPrep, samClick, samBox, finalize, reset };

Object.defineProperty(module.exports, 'state', { get: () => cs, enumerable: false });

Object.defineProperty(module.exports, 'maskAt', { enumerable: false, value: async (x, y) => {
  if (!cs) throw new Error('还没读图层');
  const r = await models.samPoint([[Math.max(0, Math.min(cs.w - 1, x * cs.w)), Math.max(0, Math.min(cs.h - 1, y * cs.h))]], [1]);
  return { m: soft(r.masks[pickWhole(r, x, y)]), w: r.w, h: r.h };
} });
