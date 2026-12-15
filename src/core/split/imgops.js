

'use strict';

function boxBlur(src, w, h, r) {
  if (r <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w; let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

function gaussBlur(src, w, h, sigma) {
  if (sigma <= 0) return Float32Array.from(src);
  const r = Math.max(1, Math.round(sigma * 0.9));
  return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
}
const dilate = (m, w, h, r) => { const b = boxBlur(m, w, h, r); for (let i = 0; i < b.length; i++) b[i] = b[i] > 1e-4 ? 1 : 0; return b; };
const erode = (m, w, h, r) => { const b = boxBlur(m, w, h, r); for (let i = 0; i < b.length; i++) b[i] = b[i] > 1 - 1e-4 ? 1 : 0; return b; };


function minFilter(src, w, h, r) {
  if (r <= 0) return Float32Array.from(src);
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = Infinity; for (let k = -r; k <= r; k++) { const v = src[y * w + Math.min(w - 1, Math.max(0, x + k))]; if (v < m) m = v; }
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = Infinity; for (let k = -r; k <= r; k++) { const v = tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x]; if (v < m) m = v; }
    dst[y * w + x] = m;
  }
  return dst;
}

function shrinkFeather(alpha, w, h, px) {
  const a = boxBlur(minFilter(alpha, w, h, px), w, h, px);
  for (let i = 0; i < a.length; i++) a[i] = a[i] < 0 ? 0 : a[i] > 1 ? 1 : a[i];
  return a;
}


function label(mask, w, h, thr = 0.5) {
  const lab = new Int32Array(w * h), areas = [0], st = new Int32Array(w * h);
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    if (!(mask[i] > thr) || lab[i]) continue;
    n++; let sp = 0, area = 0; st[sp++] = i; lab[i] = n;
    while (sp) {
      const p = st[--sp]; area++;
      const px = p % w, py = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = px + dx, y = py + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const q = y * w + x;
        if (mask[q] > thr && !lab[q]) { lab[q] = n; st[sp++] = q; }
      }
    }
    areas.push(area);
  }
  return { lab, areas };
}

function fillHoles(mask, w, h, maxArea) {
  const inv = new Float32Array(w * h); for (let i = 0; i < w * h; i++) inv[i] = mask[i] > 0.5 ? 0 : 1;
  const { lab, areas } = label(inv, w, h), touch = new Uint8Array(areas.length);
  for (let x = 0; x < w; x++) { touch[lab[x]] = 1; touch[lab[(h - 1) * w + x]] = 1; }
  for (let y = 0; y < h; y++) { touch[lab[y * w]] = 1; touch[lab[y * w + w - 1]] = 1; }
  const out = Float32Array.from(mask);
  for (let i = 0; i < w * h; i++) if (lab[i] && !touch[lab[i]] && areas[lab[i]] < maxArea) out[i] = 1;
  return out;
}

function distanceTo(mask, w, h) {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] > 0.5 ? 0 : INF;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3);
    if (y > 0) { v = Math.min(v, d[i - w] + 3); if (x > 0) v = Math.min(v, d[i - w - 1] + 4); if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
    if (y < h - 1) { v = Math.min(v, d[i + w] + 3); if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4); if (x > 0) v = Math.min(v, d[i + w - 1] + 4); }
    d[i] = v;
  }
  for (let i = 0; i < w * h; i++) d[i] /= 3;
  return d;
}

function guided(I, p, w, h, r, eps) {
  const mI = boxBlur(I, w, h, r), mp = boxBlur(p, w, h, r);
  const II = new Float32Array(w * h), Ip = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { II[i] = I[i] * I[i]; Ip[i] = I[i] * p[i]; }
  const mII = boxBlur(II, w, h, r), mIp = boxBlur(Ip, w, h, r);
  const a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { a[i] = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = boxBlur(a, w, h, r), mb = boxBlur(b, w, h, r), q = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const v = ma[i] * I[i] + mb[i]; q[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  return q;
}


function resize(src, w, h, ch, nw, nh) {
  const dst = new Float32Array(nw * nh * ch);
  if (nw <= w && nh <= h) {
    const sx = w / nw, sy = h / nh;
    for (let y = 0; y < nh; y++) {
      const y0 = y * sy, y1 = y0 + sy, iy0 = Math.floor(y0), iy1 = Math.min(h, Math.ceil(y1));
      for (let x = 0; x < nw; x++) {
        const x0 = x * sx, x1 = x0 + sx, ix0 = Math.floor(x0), ix1 = Math.min(w, Math.ceil(x1));
        let wsum = 0; const acc = [0, 0, 0, 0];
        for (let yy = iy0; yy < iy1; yy++) {
          const wy = Math.min(yy + 1, y1) - Math.max(yy, y0);
          for (let xx = ix0; xx < ix1; xx++) {
            const wx = Math.min(xx + 1, x1) - Math.max(xx, x0), wt = wx * wy, o = (yy * w + xx) * ch;
            for (let c = 0; c < ch; c++) acc[c] += src[o + c] * wt;
            wsum += wt;
          }
        }
        const o = (y * nw + x) * ch; for (let c = 0; c < ch; c++) dst[o + c] = acc[c] / wsum;
      }
    }
    return dst;
  }
  for (let y = 0; y < nh; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * h / nh - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * w / nw - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const o = (y * nw + x) * ch, a = (y0 * w + x0) * ch, b = (y0 * w + x1) * ch, c = (y1 * w + x0) * ch, d = (y1 * w + x1) * ch;
      for (let k = 0; k < ch; k++) dst[o + k] = (src[a + k] * (1 - tx) + src[b + k] * tx) * (1 - ty) + (src[c + k] * (1 - tx) + src[d + k] * tx) * ty;
    }
  }
  return dst;
}

function crop(src, w, h, ch, x0, y0, cw, chh, fill = 0) {
  const dst = new Float32Array(cw * chh * ch).fill(fill);
  for (let y = 0; y < chh; y++) {
    const sy = y0 + y; if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < cw; x++) {
      const sx = x0 + x; if (sx < 0 || sx >= w) continue;
      const s = (sy * w + sx) * ch, d = (y * cw + x) * ch;
      for (let c = 0; c < ch; c++) dst[d + c] = src[s + c];
    }
  }
  return dst;
}
const rgbaToRgb = (u8, w, h) => { const o = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) { o[i * 3] = u8[i * 4]; o[i * 3 + 1] = u8[i * 4 + 1]; o[i * 3 + 2] = u8[i * 4 + 2]; } return o; };
const toGray = (rgb, n) => { const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]; return g; };
function rgbAlphaToRGBA(rgb, a, n) {
  const o = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) { const v = rgb[i * 3 + c]; o[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }
    const v = a[i] * 255; o[i * 4 + 3] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  }
  return o;
}

function laplacianVar(gray, w, h, mask) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!(mask[i] > 0.5)) continue;
    const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
    s += v; s2 += v * v; n++;
  }
  return n ? s2 / n - (s / n) * (s / n) : 0;
}
const median = (vals) => { if (!vals.length) return 0; const a = Float32Array.from(vals).sort(); return a[a.length >> 1]; };



function bilinear(img, w, h, x, y) {
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return NaN;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = x - x0, ty = y - y0;
  return (img[y0 * w + x0] * (1 - tx) + img[y0 * w + x1] * tx) * (1 - ty) + (img[y1 * w + x0] * (1 - tx) + img[y1 * w + x1] * tx) * ty;
}
function solve6(H, b) {
  const n = 6, A = H.map((r, i) => r.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}
function eccAffine(tpl, inp, w, h, mask, W0, iters = 100, eps = 1e-5) {
  const W = W0 ? Float64Array.from(W0) : Float64Array.from([1, 0, 0, 0, 1, 0]);
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    gx[i] = (inp[y * w + Math.min(w - 1, x + 1)] - inp[y * w + Math.max(0, x - 1)]) / 2;
    gy[i] = (inp[Math.min(h - 1, y + 1) * w + x] - inp[Math.max(0, y - 1) * w + x]) / 2;
  }
  const idx = []; for (let i = 0; i < w * h; i++) if (mask[i] > 0.5) idx.push(i);
  if (idx.length < 200) return null;
  let prev = -Infinity;
  for (let it = 0; it < iters; it++) {

    const T = [], I = [], G = [];
    for (const i of idx) {
      const x = i % w, y = (i / w) | 0;
      const u = W[0] * x + W[1] * y + W[2], v = W[3] * x + W[4] * y + W[5];
      const iv = bilinear(inp, w, h, u, v); if (Number.isNaN(iv)) continue;
      const ix = bilinear(gx, w, h, u, v), iy = bilinear(gy, w, h, u, v);
      T.push(tpl[i]); I.push(iv); G.push([ix * x, ix * y, ix, iy * x, iy * y, iy]);
    }
    const n = T.length; if (n < 200) return null;
    let mt = 0, mi = 0; for (let k = 0; k < n; k++) { mt += T[k]; mi += I[k]; } mt /= n; mi /= n;
    const Gm = [0, 0, 0, 0, 0, 0]; for (const g of G) for (let j = 0; j < 6; j++) Gm[j] += g[j] / n;
    let tt = 0, ii = 0, ti = 0; const gt = [0, 0, 0, 0, 0, 0], gi = [0, 0, 0, 0, 0, 0];
    const H = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0]);
    for (let k = 0; k < n; k++) {
      const t = T[k] - mt, iv = I[k] - mi, g = G[k];
      tt += t * t; ii += iv * iv; ti += t * iv;
      for (let a = 0; a < 6; a++) { const ga = g[a] - Gm[a]; gt[a] += ga * t; gi[a] += ga * iv; for (let b = a; b < 6; b++) H[a][b] += ga * (g[b] - Gm[b]); }
    }
    for (let a = 0; a < 6; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    const rho = ti / Math.sqrt(tt * ii + 1e-12);
    const Hgi = solve6(H, gi), Hgt = solve6(H, gt); if (!Hgi || !Hgt) return null;
    let giHgi = 0, gtHgi = 0; for (let a = 0; a < 6; a++) { giHgi += gi[a] * Hgi[a]; gtHgi += gt[a] * Hgi[a]; }
    const den = ti - gtHgi; if (Math.abs(den) < 1e-12) return null;
    const lambda = (ii - giHgi) / den;
    const dp = Hgt.map((v, a) => lambda * v - Hgi[a]);
    W[0] += dp[0]; W[1] += dp[1]; W[2] += dp[2]; W[3] += dp[3]; W[4] += dp[4]; W[5] += dp[5];
    if (Math.abs(rho - prev) < eps) break;
    prev = rho;
  }
  return W;
}

function eccAffinePyr(tpl, inp, w, h, mask) {
  const hw = Math.max(8, w >> 1), hh = Math.max(8, h >> 1);
  const t2 = resize(tpl, w, h, 1, hw, hh), i2 = resize(inp, w, h, 1, hw, hh), m2 = resize(mask, w, h, 1, hw, hh);
  for (let i = 0; i < m2.length; i++) m2[i] = m2[i] > 0.5 ? 1 : 0;
  let W = eccAffine(t2, i2, hw, hh, m2, null, 60, 1e-5);
  if (W) { W[2] *= w / hw; W[5] *= h / hh; }
  return eccAffine(tpl, inp, w, h, mask, W, 60, 1e-6) || W;
}

function warpRGBA(rgb, a, w, h, W, ow, oh) {
  const orgb = new Float32Array(ow * oh * 3), oa = new Float32Array(ow * oh);
  const R = new Float32Array(w * h), Gc = new Float32Array(w * h), B = new Float32Array(w * h), PA = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { PA[i] = a[i]; R[i] = rgb[i * 3] * a[i]; Gc[i] = rgb[i * 3 + 1] * a[i]; B[i] = rgb[i * 3 + 2] * a[i]; }
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const u = W[0] * x + W[1] * y + W[2], v = W[3] * x + W[4] * y + W[5];
    const al = bilinear(PA, w, h, u, v); if (Number.isNaN(al) || al <= 1e-4) continue;
    const o = y * ow + x; oa[o] = al;
    orgb[o * 3] = bilinear(R, w, h, u, v) / al; orgb[o * 3 + 1] = bilinear(Gc, w, h, u, v) / al; orgb[o * 3 + 2] = bilinear(B, w, h, u, v) / al;
  }
  return { rgb: orgb, a: oa };
}

module.exports = {
  boxBlur, gaussBlur, dilate, erode, minFilter, shrinkFeather, label, fillHoles, distanceTo, guided,
  resize, crop, rgbaToRgb, toGray, rgbAlphaToRGBA, laplacianVar, median, bilinear, eccAffine, eccAffinePyr, warpRGBA,
};
