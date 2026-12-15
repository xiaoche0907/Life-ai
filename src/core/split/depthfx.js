














'use strict';
const fs = require('fs');
const ops = require('./imgops');
const codec = require('./codec');
const models = require('./models');
const cutout = require('./cutout');

const MAX_R = 0.025;
const HAZE_GAMMA = 1.3;

const bandOf = (range) => 0.01 + Math.pow(Math.max(0, Math.min(100, Number(range) || 0)) / 100, 1.5) * 0.4;


const QUALITY = {
  fast: { hair: false },
  std: { hair: true, band: 0.02, sig: 0.015, lo: 0.05, hi: 0.6, res: 28, sigK: 2.5, head: false },
  fine: { hair: true, band: 0.03, sig: 0.02, lo: 0.03, hi: 0.5, res: 30, sigK: 2.5, head: true },
};
let fx = null;

const levelRadii = (long) => [0.006, 0.012, 0.024, 0.048, 0.1, 0.18, 0.28, 0.42, 0.62, 1].map((t) => t * MAX_R * long);
const smooth = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const gray = (m, n) => { const o = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const v = Math.max(0, Math.min(255, Math.round(m[i] * 255))); o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = v; o[i * 4 + 3] = 255; } return o; };

const depth16 = (m, n) => { const o = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { const v = Math.max(0, Math.min(65535, Math.round(m[i] * 65535))); o[i * 4] = v >> 8; o[i * 4 + 1] = v & 255; o[i * 4 + 2] = v >> 8; o[i * 4 + 3] = 255; } return o; };



const edgePxOf = (v, long) => ((Math.max(0, Math.min(100, Number(v) || 0)) - 50) / 50) * long * 0.006;
const featherPxOf = (v, long) => (Math.max(0, Math.min(100, Number(v) || 0)) / 100) * long * 0.008;


function morph(src, w, h, r, isMax) {
  r = Math.round(r);
  if (r < 1) return src;
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length), q = new Int32Array(Math.max(w, h) + 2 * r + 2);
  const better = isMax ? (a, b) => a >= b : (a, b) => a <= b;
  const run = (inp, out, len, count, get, set) => {
    for (let c = 0; c < count; c++) {
      let head = 0, tail = 0;
      for (let i = 0; i < len + r; i++) {
        if (i < len) { const v = get(inp, c, i); while (tail > head && better(v, get(inp, c, q[tail - 1]))) tail--; q[tail++] = i; }
        const o = i - r;
        if (o >= 0) { while (q[head] < o - r) head++; set(out, c, o, get(inp, c, q[head])); }
      }
    }
  };
  run(src, tmp, w, h, (a, y, x) => a[y * w + x], (a, y, x, v) => { a[y * w + x] = v; });
  run(tmp, dst, h, w, (a, x, y) => a[y * w + x], (a, x, y, v) => { a[y * w + x] = v; });
  return dst;
}

function adjustK(K, w, h, edge, feather) {
  let m = K;
  if (Math.abs(edge) >= 0.5) m = morph(K, w, h, Math.abs(edge), edge > 0);
  if (feather >= 0.5) m = ops.gaussBlur(m, w, h, feather);
  return m;
}


function paintStroke(K, w, h, s) {
  const long = Math.max(w, h), rp = Math.max(0.75, s.r * long), P = s.pts.map((p) => [p[0] * w, p[1] * h]);
  const segs = P.length === 1 ? [[P[0], P[0]]] : [];
  for (let i = 0; i + 1 < P.length; i++) segs.push([P[i], P[i + 1]]);
  for (const [a, b] of segs) {
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - rp)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + rp));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - rp)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + rp));
    const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      let t = L2 ? ((cx - a[0]) * vx + (cy - a[1]) * vy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(cx - a[0] - vx * t, cy - a[1] - vy * t);
      if (d >= rp) continue;
      const c = 1 - smooth(0.5, 1, d / rp), i = y * w + x;
      K[i] = s.add ? Math.max(K[i], c) : Math.min(K[i], 1 - c);
    }
  }
}

function finalK(edge, feather, strokes) {
  const { w, h } = fx, long = Math.max(w, h);
  let K = adjustK(fx.K, w, h, edgePxOf(edge == null ? 50 : edge, long), featherPxOf(feather, long));
  if (Array.isArray(strokes) && strokes.length) {
    if (K === fx.K) K = Float32Array.from(K);
    for (const s of strokes) if (s && Array.isArray(s.pts) && s.pts.length) paintStroke(K, w, h, s);
  }
  return K;
}


function eraseToBg(dB, strokes) {
  if (!Array.isArray(strokes) || !strokes.some((s) => s && !s.add)) return;
  const { w, h } = fx, E = new Float32Array(w * h);
  for (const s of strokes) if (s && !s.add && Array.isArray(s.pts) && s.pts.length) paintStroke(E, w, h, { add: true, r: s.r, pts: s.pts });
  for (let i = 0; i < E.length; i++) if (E[i] > 0) dB[i] += (fx.bgMed - dB[i]) * E[i];
}


function refine(m, w, h) {
  const { rgb } = cutout.state;
  const n = w * h, lum = new Float32Array(n), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { lum[i] = (rgb[i * 3] * 0.299 + rgb[i * 3 + 1] * 0.587 + rgb[i * 3 + 2] * 0.114) / 255; p[i] = m[i]; }
  const r = Math.max(2, Math.round(Math.max(w, h) / 1400));
  const q = ops.guided(lum, p, w, h, r, 1e-4);
  for (let i = 0; i < n; i++) q[i] = smooth(0.04, 0.96, q[i]);
  return q;
}






function hairMatte(K, w, h, Q) {
  const { rgb } = cutout.state;
  const n = w * h, long = Math.max(w, h);
  const fgSure = morph(K, w, h, 0.003 * long, false), near = morph(K, w, h, Q.band * long, true);
  const wF = new Float32Array(n), wB = new Float32Array(n);
  for (let i = 0; i < n; i++) { wF[i] = fgSure[i] > 0.95 ? 1 : 0; wB[i] = near[i] < 0.05 ? 1 : 0; }
  const sig = Q.sig * long;

  const est = (wt, withVar) => {
    const bw = ops.gaussBlur(wt, w, h, sig), out = new Float32Array(n * 3), vr = withVar ? new Float32Array(n) : null, ch = new Float32Array(n);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) ch[i] = rgb[i * 3 + c] * wt[i];
      const b = ops.gaussBlur(ch, w, h, sig);
      for (let i = 0; i < n; i++) out[i * 3 + c] = bw[i] > 1e-3 ? b[i] / bw[i] : -1;
      if (withVar) {
        for (let i = 0; i < n; i++) ch[i] = rgb[i * 3 + c] * rgb[i * 3 + c] * wt[i];
        const b2 = ops.gaussBlur(ch, w, h, sig);
        for (let i = 0; i < n; i++) if (bw[i] > 1e-3) vr[i] += Math.max(0, b2[i] / bw[i] - out[i * 3 + c] * out[i * 3 + c]);
      }
    }
    return { m: out, v: vr };
  };
  const F = est(wF, false).m, Bv = est(wB, true), B = Bv.m, VB = Bv.v, res2 = Q.res * Q.res;
  const cand = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (wF[i] || wB[i] || F[i * 3] < 0 || B[i * 3] < 0) continue;
    const fr = F[i * 3] - B[i * 3], fg = F[i * 3 + 1] - B[i * 3 + 1], fb = F[i * 3 + 2] - B[i * 3 + 2], d2 = fr * fr + fg * fg + fb * fb;
    if (d2 < 900) continue;
    const ir = rgb[i * 3] - B[i * 3], ig = rgb[i * 3 + 1] - B[i * 3 + 1], ib = rgb[i * 3 + 2] - B[i * 3 + 2];
    const dev = Math.sqrt(ir * ir + ig * ig + ib * ib);
    if (dev < Q.sigK * Math.sqrt(VB[i]) + 6) continue;
    const raw = Math.max(0, Math.min(1, (ir * fr + ig * fg + ib * fb) / d2));
    const er = ir - raw * fr, eg = ig - raw * fg, eb = ib - raw * fb;
    if (er * er + eg * eg + eb * eb > res2) continue;
    const al = smooth(Q.lo, Q.hi, raw);
    if (al > K[i]) cand[i] = al;
  }

  const keep = new Uint8Array(n), q = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let i = 0; i < n; i++) if (K[i] >= 0.5) { keep[i] = 1; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (!keep[j] && cand[j] > 0.1) { keep[j] = 1; q[qt++] = j; }
    }
  }
  const out = Float32Array.from(K);
  let found = 0;
  for (let i = 0; i < n; i++) if (cand[i] > 0 && keep[i]) { if (cand[i] > out[i] + 0.05) found++; out[i] = cand[i]; }
  return { K: out, found };
}


async function headPass(subj, w, h, Q) {
  const { rgb } = cutout.state;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (subj[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { m: subj, gain: 0 };
  const long = Math.max(w, h), pad = Math.round(0.03 * long);
  const cx0 = Math.max(0, x0 - pad), cx1 = Math.min(w, x1 + pad), cy0 = Math.max(0, y0 - pad), cy1 = Math.min(h, y0 + Math.round((y1 - y0) * 0.45) + pad);
  const cw = cx1 - cx0, ch = cy1 - cy0, gain = long / Math.max(cw, ch);
  if (cw < 32 || ch < 32 || gain < 1.3) return { m: subj, gain };
  const crgb = new Float32Array(cw * ch * 3);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = ((cy0 + y) * w + cx0 + x) * 3, d = (y * cw + x) * 3; crgb[d] = rgb[s]; crgb[d + 1] = rgb[s + 1]; crgb[d + 2] = rgb[s + 2]; }
  const cm = await models.matte(crgb, cw, ch);
  const near = morph(subj, w, h, Q.band * long, true), out = Float32Array.from(subj);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (cy0 + y) * w + cx0 + x, v = cm[y * cw + x] * near[i]; if (v > out[i]) out[i] = v; }
  return { m: out, gain };
}


function bgDepth(depth, K, w, h) {
  const long = Math.max(w, h), ds = 4, sw = Math.max(1, Math.round(w / ds)), sh = Math.max(1, Math.round(h / ds)), m = sw * sh;
  const sK = ops.resize(K, w, h, 1, sw, sh), sD = ops.resize(depth, w, h, 1, sw, sh);
  const ex = morph(sK, sw, sh, 0.01 * long / ds, true);
  const wgt = new Float32Array(m), dw = new Float32Array(m);
  for (let i = 0; i < m; i++) { wgt[i] = ex[i] < 0.05 ? 1 : 0; dw[i] = sD[i] * wgt[i]; }
  const sig = 0.02 * long / ds, bD = ops.gaussBlur(dw, sw, sh, sig), bW = ops.gaussBlur(wgt, sw, sh, sig);
  const fill = new Float32Array(m), t = new Float32Array(m);
  for (let i = 0; i < m; i++) { fill[i] = bW[i] > 1e-4 ? bD[i] / bW[i] : sD[i]; t[i] = smooth(0, 0.3, ex[i]); }
  const F = ops.resize(fill, sw, sh, 1, w, h), T = ops.resize(t, sw, sh, 1, w, h), out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = depth[i] * (1 - T[i]) + F[i] * T[i];
  return out;
}

function bgColor(rgb, K, a, w, h) {
  const n = w * h, wt = new Float32Array(n), ch = new Float32Array(n), out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) wt[i] = (1 - K[i]) * (a ? a[i] : 1);
  const r = Math.max(2, 0.004 * Math.max(w, h)), bW = ops.gaussBlur(wt, w, h, r);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) ch[i] = rgb[i * 3 + c] * wt[i];
    const b = ops.gaussBlur(ch, w, h, r);
    for (let i = 0; i < n; i++) out[i * 3 + c] = bW[i] > 1e-3 ? b[i] / bW[i] : rgb[i * 3 + c];
  }
  return out;
}


function blurLevel(rgb, wgt, a, w, h, r) {
  const n = w * h, out = new Float32Array(n * 3);
  const ch = new Float32Array(n);
  const sw = ops.gaussBlur(wgt, w, h, r);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) ch[i] = rgb[i * 3 + c] * wgt[i];
    const b = ops.gaussBlur(ch, w, h, r);
    for (let i = 0; i < n; i++) out[i * 3 + c] = sw[i] > 1e-3 ? b[i] / sw[i] : rgb[i * 3 + c];
  }
  return { rgb: out, a: a ? ops.gaussBlur(a, w, h, r) : null };
}


function writePreviewK() {
  const { w, h, pw, ph, paths } = fx;
  const { rgb, a } = cutout.state;
  const pn = pw * ph, pK = ops.resize(fx.K, w, h, 1, pw, ph);
  fs.writeFileSync(paths.subj, codec.encodePNG(pw, ph, gray(pK, pn)));
  const prgb = ops.resize(rgb, w, h, 3, pw, ph);
  const pa = a ? ops.resize(a, w, h, 1, pw, ph) : null;
  if (paths.dbg) fs.writeFileSync(paths.dbg, codec.encodePNG(pw, ph, depth16(bgDepth(ops.resize(fx.depth, w, h, 1, pw, ph), pK, pw, ph), pn)));
  if (paths.bhat) fs.writeFileSync(paths.bhat, codec.encodePNG(pw, ph, codec.rgbToRGBA(bgColor(prgb, pK, pa, pw, ph), pn)));
  if (fx.mode !== 'blur') return null;
  const wgt = new Float32Array(pn);
  for (let i = 0; i < pn; i++) wgt[i] = (1 - pK[i]) * (pa ? pa[i] : 1);
  return levelRadii(Math.max(pw, ph)).map((r, i) => {
    const L = blurLevel(prgb, wgt, null, pw, ph, r);
    const f = paths.levelPrefix + i + '.jpg';
    fs.writeFileSync(f, codec.encodeJPEG(pw, ph, codec.rgbToRGBA(L.rgb, pn), 90));
    return { r, file: f };
  });
}

async function fxPrep({ mode, quality, previewPath, depthPath, dbgPath, bhatPath, subjPath, levelPrefix, previewMax }) {
  const cs = cutout.state;
  if (!cs) throw new Error('还没读图层');
  const { w, h, rgb, a } = cs;
  const Q = QUALITY[quality] || QUALITY.std;
  const depth = await models.depth(rgb, w, h);
  const k = Math.min(1, (previewMax || 1024) / Math.max(w, h)), pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k));
  fx = { w, h, mode, depth, K: null, ref: 0, dmin: 0, edits: [], pw, ph, quality: QUALITY[quality] ? quality : 'std', paths: { subj: subjPath, dbg: dbgPath, bhat: bhatPath, levelPrefix } };
  const prgb = ops.resize(rgb, w, h, 3, pw, ph);
  fs.writeFileSync(previewPath, codec.encodeJPEG(pw, ph, codec.rgbToRGBA(prgb, pw * ph), 92));
  fs.writeFileSync(depthPath, codec.encodePNG(pw, ph, depth16(ops.resize(depth, w, h, 1, pw, ph), pw * ph)));

  let subj = await models.matte(rgb, w, h);
  let headGain = 0;
  if (Q.head) { const hp = await headPass(subj, w, h, Q); subj = hp.m; headGain = hp.gain; }
  await models.release('biref');
  const ds = [];
  for (let i = 0; i < w * h; i += 7) if (subj[i] > 0.5) ds.push(depth[i]);
  let ref, dmin = Infinity;
  if (ds.length > w * h / 7 * 0.005) { ds.sort((x, y) => x - y); ref = ds[ds.length >> 1]; }
  else { const all = []; for (let i = 0; i < w * h; i += 7) all.push(depth[i]); all.sort((x, y) => x - y); ref = all[Math.floor(all.length * 0.9)]; }
  for (let i = 0; i < w * h; i++) if (depth[i] < dmin) dmin = depth[i];
  fx.K = refine(subj, w, h);
  let hairFound = 0;
  if (Q.hair) { const hm = hairMatte(fx.K, w, h, Q); fx.K = hm.K; hairFound = hm.found; }
  fx.ref = ref; fx.dmin = dmin;

  { const bs = []; for (let i = 0; i < w * h; i += 11) if (fx.K[i] < 0.05) bs.push(depth[i]); bs.sort((x, y) => x - y); fx.bgMed = bs.length > 50 ? bs[bs.length >> 1] : dmin; }
  const levels = writePreviewK();
  const res = { pw, ph, w, h, ref, dmin, bgMed: fx.bgMed, quality: fx.quality, hairFound, headGain: Math.round(headGain * 10) / 10 };
  if (mode === 'blur') {
    res.levels = levels;
    res.maxR = MAX_R * Math.max(pw, ph);
    res.band = bandOf(20);
    await cutout.samPrep();
  } else {

    const idx = [];
    for (let i = 0; i < w * h; i += 3) if (!a || a[i] > 0.5) idx.push(i);
    idx.sort((x, y) => depth[x] - depth[y]);
    const far = idx.slice(0, Math.max(1, Math.floor(idx.length * 0.05)));
    const c = [0, 0, 0];
    for (const i of far) for (let j = 0; j < 3; j++) c[j] += rgb[i * 3 + j];
    res.haze = c.map((v) => Math.round(v / far.length + (255 - v / far.length) * 0.35));
    res.gamma = HAZE_GAMMA;
  }
  return res;
}


async function fxEdit({ x, y, add }) {
  if (!fx || fx.mode !== 'blur') throw new Error('还没准备好');
  const r = await cutout.maskAt(Number(x), Number(y));
  const m = refine(ops.resize(r.m, r.w, r.h, 1, fx.w, fx.h), fx.w, fx.h);
  const K = fx.K;
  for (let i = 0; i < K.length; i++) K[i] = add ? Math.max(K[i], m[i]) : Math.min(K[i], 1 - m[i]);
  fx.edits.push({ x, y, add: !!add });
  return { levels: writePreviewK() };
}



function hat(k, r, R) {
  const K = R.length - 1;
  if (k === K && r >= R[K]) return 1;
  if (k > 0 && r >= R[k - 1] && r <= R[k]) return (r - R[k - 1]) / ((R[k] - R[k - 1]) || 1);
  if (k < K && r >= R[k] && r <= R[k + 1]) return (R[k + 1] - r) / ((R[k + 1] - R[k]) || 1);
  return 0;
}



function levelAt(pre, rgb, wgt, a, w, h, r) {
  const n = w * h, ds = Math.max(1, Math.min(8, Math.floor(r / 3)));
  const sw = ds === 1 ? w : Math.max(1, Math.round(w / ds)), sh = ds === 1 ? h : Math.max(1, Math.round(h / ds));
  const pP = ds === 1 ? pre : ops.resize(pre, w, h, 3, sw, sh), pW = ds === 1 ? wgt : ops.resize(wgt, w, h, 1, sw, sh);
  const pRGB = ds === 1 ? rgb : ops.resize(rgb, w, h, 3, sw, sh), m = sw * sh, rr = r / ds;
  const bW = ops.gaussBlur(pW, sw, sh, rr), ch = new Float32Array(m), low = new Float32Array(m * 3);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < m; i++) ch[i] = pP[i * 3 + c];
    const b = ops.gaussBlur(ch, sw, sh, rr);
    for (let i = 0; i < m; i++) low[i * 3 + c] = bW[i] > 1e-3 ? b[i] / bW[i] : pRGB[i * 3 + c];
  }
  const aLow = a ? ops.gaussBlur(ds === 1 ? a : ops.resize(a, w, h, 1, sw, sh), sw, sh, rr) : null;
  if (ds === 1) return { rgb: low, a: aLow };
  return { rgb: ops.resize(low, sw, sh, 3, w, h), a: aLow ? ops.resize(aLow, sw, sh, 1, w, h) : null };
}


async function fxApplyBlur({ strength, focus, range, edge, feather, strokes, outPath }) {
  const cs = cutout.state;
  if (!cs || !fx || fx.mode !== 'blur') throw new Error('还没准备好');
  const { w, h, rgb, a } = cs, n = w * h, s = Math.max(0, Math.min(1, Number(strength) || 0));
  const fz = Number.isFinite(Number(focus)) ? Number(focus) : fx.ref, band = bandOf(range);
  const R = [0].concat(levelRadii(Math.max(w, h)));
  const K = finalK(edge, feather, strokes);
  const wgt = new Float32Array(n), pre = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { wgt[i] = (1 - K[i]) * (a ? a[i] : 1); pre[i * 3] = rgb[i * 3] * wgt[i]; pre[i * 3 + 1] = rgb[i * 3 + 1] * wgt[i]; pre[i * 3 + 2] = rgb[i * 3 + 2] * wgt[i]; }

  const Dbg = bgDepth(fx.depth, fx.K, w, h), bHat = bgColor(rgb, fx.K, a, w, h);
  eraseToBg(Dbg, strokes);
  let dzMax = 0;
  for (let i = 0; i < n; i++) { const d = Math.abs(Dbg[i] - fz); if (d > dzMax) dzMax = d; }
  const maxR = MAX_R * Math.max(w, h) * s, span = Math.max(0.01, dzMax - band), rad = new Float32Array(n);
  for (let i = 0; i < n; i++) rad[i] = maxR * (Math.max(0, Math.abs(Dbg[i] - fz) - band) / span);
  const acc = new Float32Array(n * 3), accA = new Float32Array(n);
  for (let k = 0; k < R.length; k++) {
    let any = false;
    for (let i = 0; i < n; i++) if (hat(k, rad[i], R) > 0) { any = true; break; }
    if (!any) continue;
    const L = k === 0 ? { rgb, a } : levelAt(pre, rgb, wgt, a, w, h, R[k]);
    for (let i = 0; i < n; i++) {
      const t = hat(k, rad[i], R);
      if (!t) continue;
      acc[i * 3] += L.rgb[i * 3] * t; acc[i * 3 + 1] += L.rgb[i * 3 + 1] * t; acc[i * 3 + 2] += L.rgb[i * 3 + 2] * t;
      accA[i] += (L.a ? L.a[i] : 1) * t;
    }
  }
  const rgba = new Uint8Array(n * 4);
  let on = 0;
  for (let i = 0; i < n; i++) {



    const k = K[i], wE = smooth(0, 0.3, k), am = Math.min(1, rad[i] / 1.5);
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.max(0, Math.min(255, Math.round(acc[i * 3 + c] + wE * (rgb[i * 3 + c] - bHat[i * 3 + c]))));
    const al = (1 - k) * am * Math.min(1, accA[i]);
    rgba[i * 4 + 3] = Math.round(al * 255);
    if (al > 0.5) on++;
  }
  fs.writeFileSync(outPath, codec.encodePNG(w, h, rgba));
  return { w, h, cover: on / n };
}





const hazeRamp = (ref, dmin, st) => { const T = Math.max(0.01, ref - dmin), d0 = ref - st * 0.85 * T; return { d0, span: Math.max(0.01, d0 - dmin, 0.35 * T) }; };


function hazeEdge(mm, k, H, I0, I1, I2, b0, b1, b2) {
  if (mm <= 0 || k <= 0.02 || k >= 0.98) return mm;
  const xr = H[0] - I0, xg = H[1] - I1, xb = H[2] - I2, d2 = xr * xr + xg * xg + xb * xb;
  if (d2 <= 25) return mm;
  const pr = ((H[0] - b0) * xr + (H[1] - b1) * xg + (H[2] - b2) * xb) / d2;
  return Math.max(mm, Math.min(1, mm * pr));
}
async function fxApplyHaze({ outPath, fullW, fullH, start, edge, feather, color, strokes }) {
  const cs = cutout.state;
  if (!cs || !fx || fx.mode !== 'haze') throw new Error('还没准备好');
  const { w, h, a, rgb } = cs, n = w * h;
  const st = Math.max(0, Math.min(100, Number(start) || 0)) / 100;
  const { d0, span } = hazeRamp(fx.ref, fx.dmin, st);
  const K = finalK(edge, feather, strokes);
  const H = Array.isArray(color) && color.length === 3 ? color.map(Number) : [200, 205, 210];
  const Dbg = bgDepth(fx.depth, fx.K, w, h), bHat = bgColor(rgb, fx.K, a, w, h);
  eraseToBg(Dbg, strokes);
  let m = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const mm = Math.pow(Math.max(0, Math.min(1, (d0 - Dbg[i]) / span)), HAZE_GAMMA) * (1 - K[i]) * (a ? a[i] : 1);
    m[i] = hazeEdge(mm, K[i], H, rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], bHat[i * 3], bHat[i * 3 + 1], bHat[i * 3 + 2]);
  }
  if (fullW !== w || fullH !== h) m = ops.resize(m, w, h, 1, fullW, fullH);
  const N = fullW * fullH, g = Buffer.alloc(N);
  for (let i = 0; i < N; i++) g[i] = Math.max(0, Math.min(255, Math.round(m[i] * 255)));
  fs.writeFileSync(outPath, g);
  return { w: fullW, h: fullH };
}

function fxReset() { fx = null; return {}; }

module.exports = { fxPrep, fxEdit, fxApplyBlur, fxApplyHaze, fxReset, _test: { morph, adjustK, bgDepth, bgColor, hazeEdge, paintStroke, QUALITY, state: () => fx } };
