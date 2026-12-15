








(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ColorEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const N_DEFAULT = 33;
  const METHODS = [
    { id: 'combo', name: '组合（推荐）', desc: '直方图→三维线性→直方图。人像和风景都最稳' },
    { id: 'mkl', name: '三维线性', desc: '照顾颜色之间的关系，人像最自然' },
    { id: 'reinhard', name: '均值方差', desc: 'Lab 整体冷暖/明暗对齐，最温和' },
    { id: 'hist', name: '直方图匹配', desc: '换调子最狠；参考图很夸张时容易把人一起染掉' },
  ];
  const METHOD_IDS = METHODS.map((m) => m.id);


  const s2l = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const l2s = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function rgb2lab(r, g, b) {

    const R = s2l(r), G = s2l(g), B = s2l(b);
    const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
    const Y = (0.2126729 * R + 0.7151522 * G + 0.0721750 * B) / 1.0;
    const Z = (0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883;
    const f = (t) => (t > 0.008856451679 ? Math.cbrt(t) : (7.787037037 * t + 16 / 116));
    const fx = f(X), fy = f(Y), fz = f(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function lab2rgb(L, a, b) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const finv = (t) => (t > 0.2068965517 ? t * t * t : (t - 16 / 116) / 7.787037037);
    const X = finv(fx) * 0.95047, Y = finv(fy), Z = finv(fz) * 1.08883;
    const R = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
    const G = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z;
    const B = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
    return [l2s(clamp01(R)), l2s(clamp01(G)), l2s(clamp01(B))];
  }



  function stats(rgb) {
    const n = rgb.length / 3;
    const step = Math.max(1, Math.floor(n / 200000));
    let sr = 0, sg = 0, sb = 0, cnt = 0;
    const h = [new Float64Array(256), new Float64Array(256), new Float64Array(256)];
    const bin = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    let sl = [0, 0, 0], sl2 = [0, 0, 0];
    for (let i = 0; i < n; i += step) {
      const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      sr += r; sg += g; sb += b; cnt++;
      h[0][bin(r)]++; h[1][bin(g)]++; h[2][bin(b)]++;
      const L = rgb2lab(r, g, b);
      sl[0] += L[0]; sl[1] += L[1]; sl[2] += L[2];
      sl2[0] += L[0] * L[0]; sl2[1] += L[1] * L[1]; sl2[2] += L[2] * L[2];
    }
    const mean = [sr / cnt, sg / cnt, sb / cnt];
    const labMean = sl.map((v) => v / cnt);
    const labStd = sl2.map((v, i) => Math.sqrt(Math.max(1e-9, v / cnt - labMean[i] * labMean[i])));
    const cdf = h.map((hh) => { const c = new Float64Array(256); let s = 0; for (let i = 0; i < 256; i++) { s += hh[i]; c[i] = s / cnt; } return c; });
    return { mean, labMean, labStd, cdf, n: cnt };
  }



  const midCdf = (cdf) => { const F = new Float64Array(256); for (let v = 0; v < 256; v++) F[v] = ((v ? cdf[v - 1] : 0) + cdf[v]) / 2; return F; };
  function invCdf(F, p) {
    if (p <= F[0]) return 0;
    if (p >= F[255]) return 255;
    let lo = 0, hi = 255;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m] < p) lo = m; else hi = m; }
    const d = F[hi] - F[lo];
    return d > 1e-12 ? lo + (p - F[lo]) / d : hi;
  }



  function extendEnds(T, lo, hi, step, top) {
    for (let v = lo - 1; v >= 0; v--) T[v] = Math.max(0, T[lo] - (lo - v) * step);
    for (let v = hi + 1; v < 256; v++) T[v] = Math.min(top, T[hi] + (v - hi) * step);
    return T;
  }
  const popRange = (cdf) => { let lo = 0, hi = 255; while (lo < 255 && cdf[lo] <= 0) lo++; while (hi > lo && cdf[hi - 1] >= 1) hi--; return [lo, hi]; };
  function histTable(cdfS, cdfR) {
    const FS = midCdf(cdfS), FR = midCdf(cdfR), T = new Float32Array(256);
    for (let v = 0; v < 256; v++) T[v] = invCdf(FR, FS[v]) / 255;
    const [lo, hi] = popRange(cdfS);
    extendEnds(T, lo, hi, 1 / 255, 1);
    for (let v = 1; v < 256; v++) if (T[v] < T[v - 1]) T[v] = T[v - 1];
    return T;
  }
  const tabAt = (T, v) => {
    const x = clamp01(v) * 255, i = Math.min(254, Math.floor(x)), t = x - i;
    return T[i] + (T[i + 1] - T[i]) * t;
  };



  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (!isFinite(det) || Math.abs(det) < 1e-12) return null;
    return [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
      (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
      (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
  }
  function mul3(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
      m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
      m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }
  function msqrt(m) {

    let a = m.slice(), V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (let it = 0; it < 40; it++) {
      const pairs = [[0, 1], [0, 2], [1, 2]];
      for (const [i, j] of pairs) {
        if (Math.abs(a[i * 3 + j]) < 1e-12) continue;
        const theta = (a[j * 3 + j] - a[i * 3 + i]) / (2 * a[i * 3 + j]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < 3; k++) { const aik = a[i * 3 + k], ajk = a[j * 3 + k]; a[i * 3 + k] = c * aik - s * ajk; a[j * 3 + k] = s * aik + c * ajk; }
        for (let k = 0; k < 3; k++) { const aki = a[k * 3 + i], akj = a[k * 3 + j]; a[k * 3 + i] = c * aki - s * akj; a[k * 3 + j] = s * aki + c * akj; }
        for (let k = 0; k < 3; k++) { const vik = V[k * 3 + i], vjk = V[k * 3 + j]; V[k * 3 + i] = c * vik - s * vjk; V[k * 3 + j] = s * vik + c * vjk; }
      }
    }

    const d = [Math.sqrt(Math.max(0, a[0])), Math.sqrt(Math.max(0, a[4])), Math.sqrt(Math.max(0, a[8]))];
    const out = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let s = 0; for (let k = 0; k < 3; k++) s += V[i * 3 + k] * d[k] * V[j * 3 + k];
      out[i * 3 + j] = s;
    }
    return out;
  }

  function linMean(rgb) {
    const n = rgb.length / 3, step = Math.max(1, Math.floor(n / 200000));
    let r = 0, g = 0, b = 0, cnt = 0;
    for (let i = 0; i < n; i += step) { r += s2l(rgb[i * 3]); g += s2l(rgb[i * 3 + 1]); b += s2l(rgb[i * 3 + 2]); cnt++; }
    cnt = Math.max(1, cnt);
    return [r / cnt, g / cnt, b / cnt];
  }
  function cov3(rgb, mean, linear) {
    const n = rgb.length / 3, step = Math.max(1, Math.floor(n / 200000));
    const c = new Array(9).fill(0); let cnt = 0;
    for (let i = 0; i < n; i += step) {
      let r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      if (linear) { r = s2l(r); g = s2l(g); b = s2l(b); }
      const dr = r - mean[0], dg = g - mean[1], db = b - mean[2];
      c[0] += dr * dr; c[1] += dr * dg; c[2] += dr * db;
      c[4] += dg * dg; c[5] += dg * db; c[8] += db * db;
      cnt++;
    }
    c[3] = c[1]; c[6] = c[2]; c[7] = c[5];
    for (let i = 0; i < 9; i++) c[i] /= cnt;
    return c;
  }


  function makeMapper(method, rgbSrc, rgbRef) {
    if (method === 'reinhard') {
      const sS = stats(rgbSrc), sR = stats(rgbRef);
      return (r, g, b) => {
        const L = rgb2lab(r, g, b);
        for (let i = 0; i < 3; i++) {
          const v = sS.labStd[i] > 1e-6 ? (L[i] - sS.labMean[i]) / sS.labStd[i] * sR.labStd[i] + sR.labMean[i] : sR.labMean[i];
          L[i] = v;
        }
        const o = lab2rgb(L[0], L[1], L[2]);
        return [clamp01(o[0]), clamp01(o[1]), clamp01(o[2])];
      };
    }
    if (method === 'hist') {
      const sS = stats(rgbSrc), sR = stats(rgbRef);
      const T = [0, 1, 2].map((c) => histTable(sS.cdf[c], sR.cdf[c]));
      return (r, g, b) => [tabAt(T[0], r), tabAt(T[1], g), tabAt(T[2], b)];
    }
    if (method === 'mkl') {
      const ls = linMean(rgbSrc), lr = linMean(rgbRef);
      const A = cov3(rgbSrc, ls, true), B = cov3(rgbRef, lr, true);



      for (const k of [0, 4, 8]) { A[k] += 1e-4; B[k] += 1e-4; }
      const Da = msqrt(A), Dai = inv3(Da);
      if (!Dai) return null;
      const inner = msqrt((() => { const t = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += Da[i * 3 + k] * B[k * 3 + j]; t[i * 3 + j] = s; } const u = new Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += t[i * 3 + k] * Da[k * 3 + j]; u[i * 3 + j] = s; } return u; })());
      const T = new Array(9).fill(0);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += Dai[i * 3 + k] * inner[k * 3 + j]; T[i * 3 + j] = s; }
      const Mx = new Array(9).fill(0);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += T[i * 3 + k] * Dai[k * 3 + j]; Mx[i * 3 + j] = s; }
      return (r, g, b) => {
        const x = [s2l(r), s2l(g), s2l(b)];
        const y = mul3(Mx, [x[0] - ls[0], x[1] - ls[1], x[2] - ls[2]]);
        return [clamp01(l2s(clamp01(y[0] + lr[0]))), clamp01(l2s(clamp01(y[1] + lr[1]))), clamp01(l2s(clamp01(y[2] + lr[2])))];
      };
    }
    return null;
  }


  function mapAll(f, rgb) {
    const out = new Float32Array(rgb.length);
    for (let i = 0; i < rgb.length; i += 3) { const o = f(rgb[i], rgb[i + 1], rgb[i + 2]); out[i] = o[0]; out[i + 1] = o[1]; out[i + 2] = o[2]; }
    return out;
  }



  function buildLUT(rgbSrc, rgbRef, method, opt) {
    const N = (opt && opt.size) || N_DEFAULT;
    let f;
    if (method === 'combo') {

      const fh = makeMapper('hist', rgbSrc, rgbRef);
      const mid = mapAll(fh, rgbSrc);
      const fm = makeMapper('mkl', mid, rgbRef);
      if (!fm) f = fh;
      else {
        const fh2 = makeMapper('hist', mapAll(fm, mid), rgbRef);
        f = (r, g, b) => { const a = fh(r, g, b); const c = fm(a[0], a[1], a[2]); return fh2(c[0], c[1], c[2]); };
      }
    } else {
      f = makeMapper(method, rgbSrc, rgbRef);
      if (!f) return null;
    }
    const lut = new Float32Array(N * N * N * 3);
    let p = 0;
    for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) {
      const o = f(ri / (N - 1), gi / (N - 1), bi / (N - 1));
      lut[p++] = o[0]; lut[p++] = o[1]; lut[p++] = o[2];
    }
    smooth3(lut, N, (opt && opt.smooth != null) ? opt.smooth : 1);
    monotone3(lut, N);
    return lut;
  }



  function smooth3(lut, N, passes) {
    if (!passes) return;
    const tmp = new Float32Array(lut.length);
    const span = (v) => (v > 0 && v < N - 1 ? 1 : 0);
    for (let s = 0; s < passes; s++) {
      for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
        const i = ((b * N + g) * N + r) * 3;
        const kb = span(b), kg = span(g), kr = span(r);
        for (let c = 0; c < 3; c++) {
          let v = 0, n = 0;
          for (let db = -kb; db <= kb; db++) for (let dg = -kg; dg <= kg; dg++) for (let dr = -kr; dr <= kr; dr++) {
            v += lut[(((b + db) * N + (g + dg)) * N + (r + dr)) * 3 + c]; n++;
          }
          tmp[i + c] = v / n;
        }
      }
      lut.set(tmp);
    }
  }


  function monotone3(lut, N) {
    const S = [3, N * 3, N * N * 3];
    for (let c = 0; c < 3; c++) {
      const st = S[c];
      for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
        const pos = c === 0 ? r : c === 1 ? g : b;
        if (!pos) continue;
        const i = ((b * N + g) * N + r) * 3 + c;
        if (lut[i] < lut[i - st]) lut[i] = lut[i - st];
      }
    }
  }

  function evalLUT(lut, N, r, g, b, out) {
    const x = clamp01(r) * (N - 1), y = clamp01(g) * (N - 1), z = clamp01(b) * (N - 1);
    const x0 = Math.min(N - 2, Math.floor(x)), y0 = Math.min(N - 2, Math.floor(y)), z0 = Math.min(N - 2, Math.floor(z));
    const fx = x - x0, fy = y - y0, fz = z - z0;
    const base = ((z0 * N + y0) * N + x0) * 3;
    const sR = 3, sG = N * 3, sB = N * N * 3;
    for (let c = 0; c < 3; c++) {
      const i000 = base + c, i100 = i000 + sR, i010 = i000 + sG, i110 = i010 + sR;
      const i001 = i000 + sB, i101 = i001 + sR, i011 = i001 + sG, i111 = i011 + sR;
      const v00 = lut[i000] + (lut[i100] - lut[i000]) * fx;
      const v10 = lut[i010] + (lut[i110] - lut[i010]) * fx;
      const v01 = lut[i001] + (lut[i101] - lut[i001]) * fx;
      const v11 = lut[i011] + (lut[i111] - lut[i011]) * fx;
      const v0 = v00 + (v10 - v00) * fy, v1 = v01 + (v11 - v01) * fy;
      out[c] = v0 + (v1 - v0) * fz;
    }
    return out;
  }



  function applyToImage(rgba, lut, N, strength, opt) {
    const n = rgba.length / 4;
    const out = new Uint8ClampedArray(rgba.length);
    const t = strength == null ? 1 : Math.max(0, Math.min(1, strength));
    const dither = !(opt && opt.dither === false);
    const v = [0, 0, 0];
    let seed = 1234567;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const r = rgba[o] / 255, g = rgba[o + 1] / 255, b = rgba[o + 2] / 255;
      evalLUT(lut, N, r, g, b, v);
      for (let c = 0; c < 3; c++) {
        const orig = c === 0 ? r : c === 1 ? g : b;
        let val = orig + (v[c] - orig) * t;
        if (dither) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; val += ((seed >> 8) % 256 / 256 - 0.5) / 255; }
        out[o + c] = val <= 0 ? 0 : val >= 1 ? 255 : Math.round(val * 255);
      }
      out[o + 3] = rgba[o + 3];
    }
    return out;
  }


  function colorGap(rgbA, rgbB) {
    const a = stats(rgbA), b = stats(rgbB);
    const d = (x, y) => Math.abs(x - y) * 255;
    return (d(a.mean[0], b.mean[0]) + d(a.mean[1], b.mean[1]) + d(a.mean[2], b.mean[2])) / 3;
  }
  function gapAfter(rgbBefore, lut, N, rgbRef) {
    const n = rgbBefore.length / 3, step = Math.max(1, Math.floor(n / 100000));
    const after = new Float32Array(Math.ceil(n / step) * 3);
    const v = [0, 0, 0]; let k = 0;
    for (let i = 0; i < n; i += step) {
      evalLUT(lut, N, rgbBefore[i * 3], rgbBefore[i * 3 + 1], rgbBefore[i * 3 + 2], v);
      after[k++] = v[0]; after[k++] = v[1]; after[k++] = v[2];
    }
    return colorGap(after.subarray(0, k), rgbRef);
  }






  const CURVE_XS = [0, 8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 152, 176, 200, 228, 255];
  function inv3b(M) {
    const [a, b, c, d, e, f, g, h, i] = M;
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (!isFinite(det) || Math.abs(det) < 1e-12) return null;
    return [A / det, (c * h - b * i) / det, (b * f - c * e) / det,
      B / det, (a * i - c * g) / det, (c * d - a * f) / det,
      C / det, (b * g - a * h) / det, (a * e - b * d) / det];
  }

  function distMap(a, b) {
    const HA = new Float64Array(256), HB = new Float64Array(256);
    for (let i = 0; i < a.length; i++) HA[Math.max(0, Math.min(255, Math.round(a[i] * 255)))]++;
    for (let i = 0; i < b.length; i++) HB[Math.max(0, Math.min(255, Math.round(b[i] * 255)))]++;
    const map = new Float32Array(256);
    let ca = 0, cb = 0, ib = 0;
    const na = Math.max(1, a.length), nb = Math.max(1, b.length);
    for (let v = 0; v < 256; v++) {
      ca += HA[v];

      while (ib < 255 && (cb + HB[ib]) / nb < ca / na) { cb += HB[ib]; ib++; }
      map[v] = ib;
    }

    let lo = 0, hi = 255;
    while (lo < 255 && !HA[lo]) lo++;
    while (hi > lo && !HA[hi]) hi--;
    extendEnds(map, lo, hi, 1, 255);
    for (let v = 1; v < 256; v++) if (map[v] < map[v - 1]) map[v] = map[v - 1];
    return map;
  }

  function samplePairs(rgbSrc, lut, N, maxN) {
    const n = rgbSrc.length / 3;
    const step = Math.max(1, Math.floor(n / (maxN || 60000)));
    const cnt = Math.ceil(n / step);
    const X = new Float32Array(cnt * 3), Y = new Float32Array(cnt * 3);
    const v = [0, 0, 0]; let k = 0;
    for (let i = 0; i < n; i += step) {
      const r = rgbSrc[i * 3], g = rgbSrc[i * 3 + 1], b = rgbSrc[i * 3 + 2];
      evalLUT(lut, N, r, g, b, v);
      X[k * 3] = r; X[k * 3 + 1] = g; X[k * 3 + 2] = b;
      Y[k * 3] = v[0]; Y[k * 3 + 1] = v[1]; Y[k * 3 + 2] = v[2];
      k++;
    }
    return { X: X.subarray(0, k * 3), Y: Y.subarray(0, k * 3), n: k };
  }



  function ridgeFit(X, Y, n, lam) {
    const mx = [0, 0, 0], my = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { mx[c] += X[i * 3 + c]; my[c] += Y[i * 3 + c]; }
    for (let c = 0; c < 3; c++) { mx[c] /= n; my[c] /= n; }
    const C = new Array(9).fill(0), Cy = new Array(9).fill(0);
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
      const da = X[i * 3 + a] - mx[a];
      for (let b = 0; b < 3; b++) { C[a * 3 + b] += da * (X[i * 3 + b] - mx[b]); Cy[a * 3 + b] += da * (Y[i * 3 + b] - my[b]); }
    }
    for (let k = 0; k < 9; k++) { C[k] /= n; Cy[k] /= n; }
    const L = lam * (C[0] + C[4] + C[8]) / 3 + 1e-9;
    const A = C.slice(); A[0] += L; A[4] += L; A[8] += L;
    const Ai = inv3b(A);
    if (!Ai) return null;
    const M = new Array(9).fill(0), add = [0, 0, 0];
    for (let o = 0; o < 3; o++) {
      const rhs = [Cy[o] + (o === 0 ? L : 0), Cy[3 + o] + (o === 1 ? L : 0), Cy[6 + o] + (o === 2 ? L : 0)];
      for (let j = 0; j < 3; j++) M[o * 3 + j] = Ai[j * 3] * rhs[0] + Ai[j * 3 + 1] * rhs[1] + Ai[j * 3 + 2] * rhs[2];
      add[o] = my[o] - (M[o * 3] * mx[0] + M[o * 3 + 1] * mx[1] + M[o * 3 + 2] * mx[2]);
    }
    return { M, add };
  }
  const IDM = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  function curvesAll(X, n, pts) {
    const o = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) o[i] = curveAt(pts[i % 3], clamp01(X[i]) * 255) / 255;
    return o;
  }
  function curvesFrom(A, B, n) {
    const out = [];
    for (let c = 0; c < 3; c++) {
      const a = new Float32Array(n), b = new Float32Array(n);
      for (let i = 0; i < n; i++) { a[i] = A[i * 3 + c]; b[i] = B[i * 3 + c]; }
      const map = distMap(a, b);
      out.push(CURVE_XS.map((x) => Math.round(map[x])));
    }
    return out;
  }




  function fitAdjust(rgbSrc, lut, N, opt) {
    const { X, Y, n } = samplePairs(rgbSrc, lut, N, (opt && opt.maxN) || 60000);
    let e0 = 0;
    for (let i = 0; i < n * 3; i++) e0 += Math.abs(X[i] - Y[i]);
    const errOf = (P) => { let e = 0; for (let i = 0; i < n * 3; i++) e += Math.abs(P[i] - Y[i]); return e / (n * 3) * 255; };
    const preC = curvesFrom(X, Y, n);
    const Xpre = curvesAll(X, n, preC);
    let best = null;
    for (const usePre of [false, true]) {
      const Xin = usePre ? Xpre : X;
      for (const lam of [0, 0.05, 0.2]) {
        const f = ridgeFit(Xin, Y, n, lam);
        if (!f || f.M.some((v) => !isFinite(v) || Math.abs(v) > 2) || f.add.some((v) => !isFinite(v) || Math.abs(v) > 2)) continue;
        const I = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const x = [Xin[i * 3], Xin[i * 3 + 1], Xin[i * 3 + 2]];
          for (let o = 0; o < 3; o++) I[i * 3 + o] = clamp01(f.M[o * 3] * x[0] + f.M[o * 3 + 1] * x[1] + f.M[o * 3 + 2] * x[2] + f.add[o]);
        }
        const post = curvesFrom(I, Y, n);
        const e = errOf(curvesAll(I, n, post));
        if (!best || e < best.errAfter - 1e-9) best = { pre: usePre ? preC : null, mix: f.M, add: f.add, curves: post, errAfter: e, kind: (usePre ? '前曲线+' : '') + '串色+后曲线', lam };
      }
    }

    if (!best) best = { pre: null, mix: IDM.slice(), add: [0, 0, 0], curves: preC, errAfter: errOf(Xpre), kind: '只用曲线', lam: null };
    return Object.assign(best, { errBefore: e0 / (n * 3) * 255, n });
  }

  function curveAt(pts, x) {
    if (x <= CURVE_XS[0]) return pts[0];
    for (let k = 1; k < CURVE_XS.length; k++) {
      if (x <= CURVE_XS[k]) {
        const x0 = CURVE_XS[k - 1], x1 = CURVE_XS[k];
        return pts[k - 1] + (pts[k] - pts[k - 1]) * ((x - x0) / (x1 - x0));
      }
    }
    return pts[CURVE_XS.length - 1];
  }

  function adjustAt(fit, r, g, b, strength) {
    const t = strength == null ? 1 : Math.max(0, Math.min(1, strength));
    const M = fit.mix || IDM, A = fit.add || [0, 0, 0];
    const src = [r, g, b];
    const x = fit.pre ? src.map((v, c) => curveAt(fit.pre[c], clamp01(v) * 255) / 255) : src;
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const m = clamp01(M[c * 3] * x[0] + M[c * 3 + 1] * x[1] + M[c * 3 + 2] * x[2] + A[c]);
      const y = curveAt(fit.curves[c], m * 255) / 255;
      out[c] = clamp01(src[c] + (y - src[c]) * t);
    }
    return out;
  }


  function applyAdjust(rgba, fit, strength, opt) {
    const n = rgba.length / 4, out = new Uint8ClampedArray(rgba.length);
    const t = strength == null ? 1 : Math.max(0, Math.min(1, strength));
    const dither = !(opt && opt.dither === false);
    const M = fit.mix || IDM, A = fit.add || [0, 0, 0];

    const tab = (pts) => { const m = new Float32Array(256); for (let x = 0; x < 256; x++) m[x] = curveAt(pts, x); return m; };
    const C = [0, 1, 2].map((c) => tab(fit.curves[c]));
    const P = fit.pre ? [0, 1, 2].map((c) => tab(fit.pre[c])) : null;
    const at = (T, v) => { const x = clamp01(v) * 255, i0 = Math.min(254, Math.floor(x)), f = x - i0; return T[i0] + (T[i0 + 1] - T[i0]) * f; };
    let seed = 987654321;
    const x = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      for (let c = 0; c < 3; c++) x[c] = P ? at(P[c], rgba[o + c] / 255) / 255 : rgba[o + c] / 255;
      for (let c = 0; c < 3; c++) {
        const m = M[c * 3] * x[0] + M[c * 3 + 1] * x[1] + M[c * 3 + 2] * x[2] + A[c];
        const y = at(C[c], m);
        const s = rgba[o + c];
        let z = s + (y - s) * t;
        if (dither) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; z += ((seed >> 8) % 256 / 256 - 0.5); }
        out[o + c] = z <= 0 ? 0 : z >= 255 ? 255 : Math.round(z);
      }
      out[o + 3] = rgba[o + 3];
    }
    return out;
  }


  function rgbOf(rgba) {
    const n = rgba.length / 4, out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { out[i * 3] = rgba[i * 4] / 255; out[i * 3 + 1] = rgba[i * 4 + 1] / 255; out[i * 3 + 2] = rgba[i * 4 + 2] / 255; }
    return out;
  }

  function toCube(lut, N, title) {
    const L = ['TITLE "' + (title || 'orange color match') + '"', 'LUT_3D_SIZE ' + N];
    for (let p = 0; p < lut.length; p += 3) L.push(lut[p].toFixed(6) + ' ' + lut[p + 1].toFixed(6) + ' ' + lut[p + 2].toFixed(6));
    return L.join('\n') + '\n';
  }

  return { N_DEFAULT, METHODS, METHOD_IDS, CURVE_XS, buildLUT, evalLUT, applyToImage, stats, rgbOf, colorGap, gapAfter, toCube, smooth3, monotone3, rgb2lab, lab2rgb, fitAdjust, adjustAt, applyAdjust, curveAt, _s2l: s2l, _l2s: l2s };
});
