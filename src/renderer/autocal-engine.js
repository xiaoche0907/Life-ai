





(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  if (root) root.ORANGE_AUTOCAL_FACTORY = factory;
})(typeof self !== 'undefined' ? self : null, function () {
  'use strict';
  const N = 9, N3 = N * N * N;
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  const linear = Float64Array.from({length:4097}, (_,i) => {
    const c = i / 4096;
    return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
  });
  function srgbToLinear(c) {
    if (c <= 0 || c >= 1) return c <= 0 ? c / 12.92 : c === 1 ? 1 : Math.pow((c + .055) / 1.055, 2.4);
    const x = c * 4096, i = x | 0;
    return linear[i] + (x - i) * (linear[i+1] - linear[i]);
  }
  function labF(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }

  function lab(r, g, b, out, o) {
    const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
    const fx = labF((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047);
    const fy = labF(0.2126729 * R + 0.7151522 * G + 0.0721750 * B);
    const fz = labF((0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883);
    out[o] = 116 * fy - 16; out[o + 1] = 500 * (fx - fy); out[o + 2] = 200 * (fy - fz);
  }
  function deltaE(r1, g1, b1, r2, g2, b2) {
    const a = new Float32Array(3), b = new Float32Array(3);
    lab(r1, g1, b1, a, 0); lab(r2, g2, b2, b, 0);
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }


  function toRgbBlur(px, w, h, rgba) {
    const iR = rgba ? 0 : 2, iB = rgba ? 2 : 0;
    const raw = new Float32Array(w * h * 3);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) { raw[i * 3] = px[p + iR] / 255; raw[i * 3 + 1] = px[p + 1] / 255; raw[i * 3 + 2] = px[p + iB] / 255; }
    const out = new Float32Array(raw.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s0 = 0, s1 = 0, s2 = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const k = (yy * w + xx) * 3; s0 += raw[k]; s1 += raw[k + 1]; s2 += raw[k + 2]; n++;
        }
      }
      const k = (y * w + x) * 3; out[k] = s0 / n; out[k + 1] = s1 / n; out[k + 2] = s2 / n;
    }
    return out;
  }


  function baseWeights(A, O, w, h) {
    const lum = (X, i) => 0.299 * X[i * 3] + 0.587 * X[i * 3 + 1] + 0.114 * X[i * 3 + 2];
    const wb = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const xl = x > 0 ? i - 1 : i, xr = x < w - 1 ? i + 1 : i, yu = y > 0 ? i - w : i, yd = y < h - 1 ? i + w : i;
      const gA = Math.hypot(lum(A, xr) - lum(A, xl), lum(A, yd) - lum(A, yu));
      const gO = Math.hypot(lum(O, xr) - lum(O, xl), lum(O, yd) - lum(O, yu));
      const g = Math.max(gA, gO) / 0.06;
      let v = 1 / (1 + g * g);
      for (let c = 0; c < 3; c++) {
        const a = A[i * 3 + c], o = O[i * 3 + c];
        if (a > 0.985 || o > 0.985 || a < 0.015 || o < 0.015) { v *= 0.25; break; }
      }
      wb[i] = v;
    }
    return wb;
  }


  function solve4(S, T) {
    const a = S.map((r) => r.slice()), b = T.map((r) => r.slice());
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      [a[c], a[p]] = [a[p], a[c]]; [b[c], b[p]] = [b[p], b[c]];
      const d = a[c][c] || 1e-12;
      for (let r = 0; r < 4; r++) {
        if (r === c) continue;
        const f = a[r][c] / d;
        for (let k = c; k < 4; k++) a[r][k] -= f * a[c][k];
        for (let k = 0; k < 3; k++) b[r][k] -= f * b[c][k];
      }
    }
    const M = [[], [], []];
    for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) M[k][r] = b[r][k] / (a[r][r] || 1e-12);
    return M;
  }

  function lutEval(L, r, g, b, out) {
    const fr = clamp01(r) * (N - 1), fg = clamp01(g) * (N - 1), fb = clamp01(b) * (N - 1);
    const r0 = Math.min(N - 2, fr | 0), g0 = Math.min(N - 2, fg | 0), b0 = Math.min(N - 2, fb | 0);
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    const base = ((r0 * N + g0) * N + b0) * 3, G = N * 3, R = N * G;
    for (let ch = 0; ch < 3; ch++) {
      const i = base + ch, j = i + R;
      const a = L[i] + tb * (L[i+3] - L[i]), b1 = L[i+G] + tb * (L[i+G+3] - L[i+G]);
      const c = L[j] + tb * (L[j+3] - L[j]), d = L[j+G] + tb * (L[j+G+3] - L[j+G]);
      const lo = a + tg * (b1 - a);
      out[ch] = lo + tr * (c + tg * (d - c) - lo);
    }
  }





  function evalModel(model, r, g, b, out) {
    const M = model.M;
    lutEval(model.lut, r, g, b, out);
    out[0] = clamp01(M[0][0] * r + M[0][1] * g + M[0][2] * b + M[0][3] + out[0]);
    out[1] = clamp01(M[1][0] * r + M[1][1] * g + M[1][2] * b + M[1][3] + out[1]);
    out[2] = clamp01(M[2][0] * r + M[2][1] * g + M[2][2] * b + M[2][3] + out[2]);
  }


  function affineLS(A, O, idx, wArr, lut, ridge) {
    const S = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], T = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const tmp = new Float32Array(3), x = [0, 0, 0, 1], y = [0, 0, 0];
    let wsum = 0;
    const cnt = idx ? idx.length : O.length / 3;
    for (let j = 0; j < cnt; j++) {
      const i = idx ? idx[j] : j, wi = wArr ? wArr[i] : 1; if (wi <= 0) continue;
      x[0] = A[i * 3]; x[1] = A[i * 3 + 1]; x[2] = A[i * 3 + 2];
      if (lut) lutEval(lut, x[0], x[1], x[2], tmp); else tmp[0] = tmp[1] = tmp[2] = 0;
      y[0] = O[i * 3] - tmp[0]; y[1] = O[i * 3 + 1] - tmp[1]; y[2] = O[i * 3 + 2] - tmp[2];
      for (let r = 0; r < 4; r++) { for (let k = 0; k < 4; k++) S[r][k] += wi * x[r] * x[k]; for (let k = 0; k < 3; k++) T[r][k] += wi * x[r] * y[k]; }
      wsum += wi;
    }
    const lam = ridge * wsum;
    for (let k = 0; k < 3; k++) { S[k][k] += lam; T[k][k] += lam; }
    return solve4(S, T);
  }
  function affineEval(M, r, g, b, out) {
    out[0] = clamp01(M[0][0] * r + M[0][1] * g + M[0][2] * b + M[0][3]);
    out[1] = clamp01(M[1][0] * r + M[1][1] * g + M[1][2] * b + M[1][3]);
    out[2] = clamp01(M[2][0] * r + M[2][1] * g + M[2][2] * b + M[2][3]);
  }




  function ransacAffine(A, O, labO, labA, wb, n, w, h, opts) {
    let seed = 9781;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const cand = []; for (let i = 0; i < n; i++) if (wb[i] > 0.3) cand.push(i);
    const I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
    if (cand.length < 100) return { best: I, alt: null };
    const pick = (k) => { const a = new Array(k); for (let j = 0; j < k; j++) a[j] = cand[(rnd() * cand.length) | 0]; return a; };
    const scoreSet = pick(Math.min(2500, cand.length));
    const TAU = opts.tau || 5, t = new Float32Array(3), lp = new Float32Array(3);
    const evalH = (M) => {
      let s = 0, cnt = 0, mag = 0; const mask = new Uint8Array(scoreSet.length);
      scoreSet.forEach((i, j) => {
        affineEval(M, A[i * 3], A[i * 3 + 1], A[i * 3 + 2], t); lab(t[0], t[1], t[2], lp, 0);
        const e = Math.hypot(lp[0] - labO[i * 3], lp[1] - labO[i * 3 + 1], lp[2] - labO[i * 3 + 2]);
        if (e < TAU) { s += 1 - (e / TAU) * (e / TAU); cnt++; mask[j] = 1; }
        mag += Math.hypot(lp[0] - labA[i * 3], lp[1] - labA[i * 3 + 1], lp[2] - labA[i * 3 + 2]);
      });
      return { M, s, cnt, mag: mag / scoreSet.length, mask };
    };
    const hs = [evalH(I)];
    const hyps = opts.hyp || 400, rad2 = Math.pow(0.12 * Math.max(w, h), 2);




    const plausible = (M) => {
      for (let k = 0; k < 3; k++) if (!(M[k][k] > 0.3 && M[k][k] < 2.5) || Math.abs(M[k][3]) > 0.4) return false;
      const L = [0.299, 0.587, 0.114];
      let lo = 0, hi = 0;
      for (let k = 0; k < 3; k++) { lo += L[k] * clamp01(M[k][3]); hi += L[k] * clamp01(M[k][0] + M[k][1] + M[k][2] + M[k][3]); }
      return hi - lo >= 0.6;
    };


    const pickLocal = (k) => {
      const i0 = cand[(rnd() * cand.length) | 0], x0 = i0 % w, y0 = (i0 / w) | 0, a = [i0];
      for (let tries = 0; a.length < k && tries < 400; tries++) {
        const i = cand[(rnd() * cand.length) | 0], dx = i % w - x0, dy = ((i / w) | 0) - y0;
        if (dx * dx + dy * dy < rad2) a.push(i);
      }
      return a;
    };
    for (let k = 0; k < hyps; k++) { const M = affineLS(A, O, k & 1 ? pickLocal(5) : pick(5), null, null, 0.02); if (plausible(M)) hs.push(evalH(M)); }

    hs.sort((a, b) => b.s - a.s);
    for (let k = 0; k < Math.min(15, hs.length); k++) {
      const inl = scoreSet.filter((_, j) => hs[k].mask[j]); if (inl.length < 30) continue;
      const M2 = affineLS(A, O, inl, null, null, 1e-3); if (!plausible(M2)) continue;
      const h2 = evalH(M2); if (h2.s > hs[k].s) hs[k] = h2;
    }
    const best = hs.reduce((a, b) => (b.s > a.s ? b : a));



    const quorum = 0.35 * scoreSet.length;
    let alt = null;
    for (const hh of hs) {
      if (hh.cnt < quorum || hh.mag > best.mag - 3) continue;
      let ov = 0; for (let j = 0; j < hh.mask.length; j++) if (hh.mask[j] && best.mask[j]) ov++;
      if (ov / hh.cnt < 0.3 && (!alt || hh.s > alt.s)) alt = hh;
    }
    const polish = (h0) => {
      let b = h0;
      for (let r = 0; r < 3; r++) {
        const inl = scoreSet.filter((_, j) => b.mask[j]); if (inl.length < 30) break;
        const M2 = affineLS(A, O, inl, null, null, 1e-3); if (!plausible(M2)) break;
        const h2 = evalH(M2);
        if (h2.s >= b.s) b = h2; else break;
      }
      return b;
    };
    return { best: polish(best).M, alt: alt ? polish(alt).M : null };
  }


  function medianInliers(e, wb, cut) {
    const H = new Float64Array(1001); let tot = 0;
    for (let i = 0; i < e.length; i++) { if (wb[i] < 0.3 || e[i] >= cut) continue; H[Math.min(1000, (e[i] * 10) | 0)]++; tot++; }
    if (!tot) return cut / 3;
    let acc = 0; for (let k = 0; k <= 1000; k++) { acc += H[k]; if (acc >= tot / 2) return k / 10; }
    return 100;
  }
  function percentile(vals, p) {
    if (!vals.length) return NaN;
    const s = Float32Array.from(vals).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  }
  function blur3(arr, ch) {
    const tmp = new Float64Array(arr.length);
    const idx = (r, g, b) => (r * N + g) * N + b;
    for (let axis = 0; axis < 3; axis++) {
      for (let r = 0; r < N; r++) for (let g = 0; g < N; g++) for (let b = 0; b < N; b++) {
        const p = [r, g, b], lo = p.slice(), hi = p.slice();
        lo[axis] = Math.max(0, p[axis] - 1); hi[axis] = Math.min(N - 1, p[axis] + 1);
        const i0 = idx(p[0], p[1], p[2]), il = idx(lo[0], lo[1], lo[2]), ih = idx(hi[0], hi[1], hi[2]);
        for (let c = 0; c < ch; c++) tmp[i0 * ch + c] = 0.25 * arr[il * ch + c] + 0.5 * arr[i0 * ch + c] + 0.25 * arr[ih * ch + c];
      }
      arr.set(tmp);
    }
  }






  function fit(aiPx, origPx, w, h, opts) {
    opts = opts || {};
    const n = w * h;
    const A = toRgbBlur(aiPx, w, h, !!opts.rgba), O = toRgbBlur(origPx, w, h, !!opts.rgba);
    const wb = baseWeights(A, O, w, h);
    for (let i = 0; i < n; i++) if (aiPx[4*i+3] < 245 || origPx[4*i+3] < 245) wb[i] = 0;
    const labO = new Float32Array(n * 3), labA = new Float32Array(n * 3), lp = new Float32Array(3);
    for (let i = 0; i < n; i++) { lab(O[i * 3], O[i * 3 + 1], O[i * 3 + 2], labO, i * 3); lab(A[i * 3], A[i * 3 + 1], A[i * 3 + 2], labA, i * 3); }

    const cand = ransacAffine(A, O, labO, labA, wb, n, w, h, opts);
    const tmp = new Float32Array(3), TAU = opts.tau || 5;
    const iters = opts.iters || 10;
    const CMIN = opts.minCut || 5, CMAX = opts.maxCut || 12;


    function refine(M0, startW, lut0) {
      const model = { M: M0, lut: lut0 ? Float32Array.from(lut0) : new Float32Array(N3 * 3), off: [0, 0, 0] };
      const wgt = new Float32Array(n), e = new Float32Array(n);
      const residuals = () => {
        for (let i = 0; i < n; i++) {
          evalModel(model, A[i * 3], A[i * 3 + 1], A[i * 3 + 2], tmp);
          lab(tmp[0], tmp[1], tmp[2], lp, 0);
          e[i] = Math.hypot(lp[0] - labO[i * 3], lp[1] - labO[i * 3 + 1], lp[2] - labO[i * 3 + 2]);
        }
      };
      const reweight = (c) => { for (let i = 0; i < n; i++) { const u = e[i] / c; wgt[i] = u < 1 ? wb[i] * (1 - u * u) * (1 - u * u) : 0; } };
      residuals();
      let c = Math.min(CMAX, Math.max(CMIN, 2 * TAU));
      if (startW) wgt.set(startW); else reweight(c);

      for (let it = 0; it < iters; it++) {

        model.M = affineLS(A, O, null, wgt, model.lut, 0.01);

        if (it >= 1) {
          const num = new Float64Array(N3 * 3), den = new Float64Array(N3);
          for (let i = 0; i < n; i++) {
            const wi = wgt[i]; if (wi <= 0) continue;
            const r = A[i * 3], g = A[i * 3 + 1], b = A[i * 3 + 2], M = model.M;
            const t0 = O[i * 3] - (M[0][0] * r + M[0][1] * g + M[0][2] * b + M[0][3]);
            const t1 = O[i * 3 + 1] - (M[1][0] * r + M[1][1] * g + M[1][2] * b + M[1][3]);
            const t2 = O[i * 3 + 2] - (M[2][0] * r + M[2][1] * g + M[2][2] * b + M[2][3]);
            const fr = r * (N - 1), fg = g * (N - 1), fb = b * (N - 1);
            const r0 = Math.min(N - 2, fr | 0), g0 = Math.min(N - 2, fg | 0), b0 = Math.min(N - 2, fb | 0);
            const tr = fr - r0, tg = fg - g0, tb = fb - b0;
            for (let dr = 0; dr < 2; dr++) for (let dg = 0; dg < 2; dg++) for (let db = 0; db < 2; db++) {
              const k = wi * (dr ? tr : 1 - tr) * (dg ? tg : 1 - tg) * (db ? tb : 1 - tb);
              const cell = ((r0 + dr) * N + (g0 + dg)) * N + (b0 + db);
              num[cell * 3] += k * t0; num[cell * 3 + 1] += k * t1; num[cell * 3 + 2] += k * t2; den[cell] += k;
            }
          }
          blur3(num, 3); blur3(den, 1);
          let dsum = 0; for (let k = 0; k < N3; k++) dsum += den[k];
          const prior = 0.3 * dsum / N3;
          for (let k = 0; k < N3; k++) for (let ch = 0; ch < 3; ch++)
            model.lut[k * 3 + ch] = Math.max(-0.15, Math.min(0.15, num[k * 3 + ch] / (den[k] + prior)));
          const off = [0, 0, 0]; let ws = 0;
          for (let i = 0; i < n; i++) { const wi = wgt[i]; if (wi <= 0) continue; for (let ch = 0; ch < 3; ch++) off[ch] += wi * (O[i * 3 + ch] - A[i * 3 + ch]); ws += wi; }
          model.off = ws ? off.map((v) => v / ws) : [0, 0, 0];
        }

        residuals();
        const s = Math.max(0.8, 1.4826 * medianInliers(e, wb, c));
        c = Math.min(CMAX, Math.max(CMIN, 3.5 * s));
        reweight(c);
      }
      return { model, e, c };
    }


    const groupOf = (M) => {
      const g = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (wb[i] < 0.05) continue;
        affineEval(M, A[i * 3], A[i * 3 + 1], A[i * 3 + 2], tmp); lab(tmp[0], tmp[1], tmp[2], lp, 0);
        if (Math.hypot(lp[0] - labO[i * 3], lp[1] - labO[i * 3 + 1], lp[2] - labO[i * 3 + 2]) < TAU) g[i] = 1;
      }
      return g;
    };



    let r, choice = 'single', keep = null;
    if (cand.alt) {
      const gB = groupOf(cand.best), gA = groupOf(cand.alt);
      const uw = new Float32Array(n); for (let i = 0; i < n; i++) if (gB[i] || gA[i]) uw[i] = wb[i];
      const ru = refine(cand.best, uw);
      const kept = (g) => { let a = 0, b = 0; for (let i = 0; i < n; i++) if (g[i]) { a++; if (ru.e[i] < ru.c) b++; } return a ? b / a : 0; };
      keep = [+kept(gB).toFixed(2), +kept(gA).toFixed(2)];
      if (keep[0] >= 0.8 && keep[1] >= 0.8) { r = ru; choice = 'union'; }
      else { const aw = new Float32Array(n); for (let i = 0; i < n; i++) if (gA[i]) aw[i] = wb[i]; r = refine(cand.alt, aw); choice = 'smaller'; }
    } else r = refine(cand.best, null);





    const GROW = opts.grow || 15;
    const inCount = (rr) => { let k = 0; for (let i = 0; i < n; i++) if (wb[i] >= 0.05 && rr.e[i] < rr.c) k++; return k; };
    let grows = 0;
    for (let g = 0; g < 3; g++) {
      const sw = new Float32Array(n); let coreN = 0, candN = 0;
      for (let i = 0; i < n; i++) {
        if (wb[i] < 0.05) continue;
        if (r.e[i] < r.c) { sw[i] = wb[i]; coreN++; } else if (r.e[i] < GROW) { sw[i] = wb[i]; candN++; }
      }
      if (candN < 0.02 * n || !coreN) break;
      const r2 = refine(r.model.M, sw, r.model.lut);
      let kept = 0; const bef = [], aft = [];
      for (let i = 0; i < n; i++) if (wb[i] >= 0.05 && r.e[i] < r.c) { if (r2.e[i] < r.c) kept++; if (i % 5 === 0) { bef.push(r.e[i]); aft.push(r2.e[i]); } }
      const medB = percentile(bef, 0.5), medA = percentile(aft, 0.5);
      if (kept / coreN >= 0.92 && medA <= medB * 1.2 + 0.3 && inCount(r2) > inCount(r) * 1.01) { r = r2; grows++; } else break;
    }
    const model = r.model, e = r.e, c = r.c;


    const inlier = new Uint8Array(n);
    let inN = 0, validN = 0;
    const before = [], after = [];
    for (let i = 0; i < n; i++) {
      if (wb[i] < 0.05) continue;
      validN++;
      if (e[i] < c) {
        inlier[i] = 1; inN++;
        if (i % 3 === 0) {
          before.push(Math.hypot(labA[i * 3] - labO[i * 3], labA[i * 3 + 1] - labO[i * 3 + 1], labA[i * 3 + 2] - labO[i * 3 + 2]));
          after.push(e[i]);
        }
      }
    }
    const inlierFrac = validN ? inN / validN : 0;

    let mag = 0, magN = 0;
    for (let i = 0; i < n; i += 4) {
      if (wb[i] < 0.05) continue;
      evalModel(model, A[i * 3], A[i * 3 + 1], A[i * 3 + 2], tmp); lab(tmp[0], tmp[1], tmp[2], lp, 0);
      mag += Math.hypot(lp[0] - labA[i * 3], lp[1] - labA[i * 3 + 1], lp[2] - labA[i * 3 + 2]); magN++;
    }
    const corrMag = magN ? mag / magN : 0;

    let mono = true; const prev = [-1, -1, -1], f0 = new Float32Array(3), f1 = new Float32Array(3);
    for (let k = 0; k <= 20; k++) {
      const v = k / 20; evalModel(model, v, v, v, tmp);
      for (let ch = 0; ch < 3; ch++) { if (tmp[ch] < prev[ch] - 0.01) mono = false; prev[ch] = tmp[ch]; }
    }
    evalModel(model, 0, 0, 0, f0); evalModel(model, 1, 1, 1, f1);
    const lumOf = (v) => 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
    const range = lumOf(f1) - lumOf(f0);

    const stats = {
      cut: +c.toFixed(2), inlierFrac: +inlierFrac.toFixed(3),
      beforeMed: +percentile(before, 0.5).toFixed(2), afterMed: +percentile(after, 0.5).toFixed(2),
      beforeP90: +percentile(before, 0.9).toFixed(2), afterP90: +percentile(after, 0.9).toFixed(2),
      corrMag: +corrMag.toFixed(2), mono, range: +range.toFixed(3), choice, keep, grows,
      off: (model.off || [0, 0, 0]).map((v) => +(v * 255).toFixed(1)),
    };
    if (opts.debug) stats.debug = { ransacBest: cand.best, ransacAlt: cand.alt };

    const minFrac = opts.minInlier || 0.3, maxRes = opts.maxResidual || 4, maxCorr = opts.maxCorr || 15;
    let reason = '';
    if (inlierFrac < minFrac) reason = '能参考的区域只有 ' + (inlierFrac * 100).toFixed(0) + '%，太少';
    else if (stats.afterMed > maxRes) reason = '算出来的整体调色对不上（剩余色差 ' + stats.afterMed + '）';
    else if (corrMag > maxCorr) reason = '要改的幅度太大（平均 ' + stats.corrMag + '），更像是 AI 故意改的';
    else if (!mono || range < 0.5) reason = '算出来的调色会压平或反转明暗';
    return { ok: !reason, reason, M: model.M, lut: model.lut, inlier, stats };
  }




  function fitLocalChroma(ai, orig, w, h, model) {
    const step = Math.max(12, Math.max(w, h) / 30);
    const cols = Math.max(1, Math.round(w / step)), rows = Math.max(1, Math.round(h / step));
    const cells = new Array(cols * rows).fill(null), rgb = new Float32Array(3);
    const fallback = new Array(cells.length);
    const median = values => values.sort((a, b) => a - b)[values.length >> 1];
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      const x0 = Math.round(cx * w / cols), x1 = Math.round((cx + 1) * w / cols);
      const y0 = Math.round(cy * h / rows), y1 = Math.round((cy + 1) * h / rows);
      const us = [], vs = [], reds = [], greens = [], blues = [];
      const darkU = [], darkV = [], darkG = [], darkRG = [], darkBG = [];
      let sumA = 0, sumO = 0, aa = 0, oo = 0, ao = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const p = 4 * (y * w + x);
        if (ai[p + 3] < 245 || orig[p + 3] < 245) continue;
        evalModel(model, ai[p] / 255, ai[p + 1] / 255, ai[p + 2] / 255, rgb);
        const r = 255 * rgb[0], g = 255 * rgb[1], b = 255 * rgb[2];
        const u = r - g, v = b - g, ou = orig[p] - orig[p + 1], ov = orig[p + 2] - orig[p + 1];
        const ya = g + .2126 * u + .0722 * v, yo = orig[p + 1] + .2126 * ou + .0722 * ov;
        if (Math.abs(ya - yo) > 64 || Math.min(ya, yo) < 10 || Math.max(ya, yo) > 246) continue;
        const du = ou - u, dv = ov - v;
        if (Math.max(ya, yo) < 110 && Math.abs(ya-yo) < 18 && Math.hypot(du,dv) <= 30 &&
            Math.max(Math.abs(u), Math.abs(v), Math.abs(ou), Math.abs(ov)) < 24) {
          darkU.push(du); darkV.push(dv); darkG.push(g); darkRG.push(u); darkBG.push(v);
        }
        if (Math.hypot(du, dv) > 16) {

          const ca = Math.sqrt(u * u + v * v - u * v), co = Math.sqrt(ou * ou + ov * ov - ou * ov);
          const dot = u * ou + v * ov - .5 * (u * ov + v * ou);
          const warmCast = ca > co && co > 8 && dot > .86 * ca * co && Math.hypot(du,dv) < 32;
          if (!warmCast && (ca < 18 || co < 48 || co <= ca || dot < .84 * ca * co)) continue;
        }
        us.push(du); vs.push(dv); reds.push(r); greens.push(g); blues.push(b);
        sumA += ya; sumO += yo; aa += ya * ya; oo += yo * yo; ao += ya * yo;
      }
      const index = cy * cols + cx;
      if (darkU.length >= .24 * (x1-x0) * (y1-y0)) {
        const u = median(darkU), v = median(darkV), d = Math.hypot(u,v);
        const spread = Math.hypot(median(darkU.map(x=>Math.abs(x-u))),median(darkV.map(x=>Math.abs(x-v))));
        if (d > 2 && spread < 2 + .28*d) fallback[index] = {
          rg:median(darkRG), bg:median(darkBG), g:median(darkG), u:u*.8, v:v*.8, dark:true
        };
      }
      const count = us.length;
      if (count < Math.max(16, .35 * (x1 - x0) * (y1 - y0))) continue;
      const va = aa / count - (sumA / count) ** 2, vo = oo / count - (sumO / count) ** 2;
      const cov = ao / count - sumA * sumO / (count * count);
      if (Math.max(va, vo) > 36 && cov < .55 * Math.sqrt(Math.max(1, va) * Math.max(1, vo))) continue;
      const du = median(us), dv = median(vs), size = Math.hypot(du, dv);
      if (size < 1.2) continue;
      const spread = Math.hypot(median(us.map(v => Math.abs(v - du))), median(vs.map(v => Math.abs(v - dv))));
      if (spread > 3 + .36 * size) continue;
      const gain = Math.min(.96, 48 / size) * (1 - .22 * spread / (3 + .36 * size));
      const g = median(greens);
      cells[cy * cols + cx] = { rg: median(reds) - g, g, bg: median(blues) - g, u: du * gain, v: dv * gain };
    }



    for (let i=0; i<cells.length; i++) if (!cells[i] && fallback[i]) cells[i] = fallback[i];
    const supported = cells.map((cell, index) => {
      if (!cell) return null;
      const x = index % cols, y = Math.floor(index / cols);
      let u = cell.u * 3, v = cell.v * 3, weight = 3;
      const size = Math.hypot(cell.u, cell.v);
      for (let j = Math.max(0, y - 1); j <= Math.min(rows - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(cols - 1, x + 1); i++) {
          const other = cells[j * cols + i];
          if (!other || other === cell) continue;
          const length = Math.hypot(other.u, other.v);
          if (length < size / 2 || length > size * 2 || cell.u * other.u + cell.v * other.v < .8 * size * length) continue;
          u += other.u; v += other.v; weight++;
        }
      }
      if ((size > 9 || cell.dark) && weight < 5) return null;
      return { ...cell, u: u / weight, v: v / weight, strong: size > 12 && !cell.dark };
    });
    const active = supported.filter(Boolean).length;
    return active ? { cells: supported, cols, rows, active } : null;
  }

  function headroom(v, d) {
    if (d > 0) return (1 - v) / d;
    if (d < 0) return -v / d;
    return 1;
  }

  function addLocalChroma(grid, fx, fy, rgb) {
    const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
    const start = iy * grid.cols + ix;
    if (!grid.cells[start] && !grid.cells[start+1] && !grid.cells[start+grid.cols] && !grid.cells[start+grid.cols+1]) return;
    const r = rgb[0] * 255, g = rgb[1] * 255, b = rgb[2] * 255;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const colorLight = clamp01((chroma - 6) / 12);
    let du = 0, dv = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const spatial = (i ? dx : 1 - dx) * (j ? dy : 1 - dy);
      if (!spatial) continue;
      const c = grid.cells[(iy + j) * grid.cols + ix + i];
      if (!c) continue;
      const distance = Math.max(Math.abs(r - g - c.rg), Math.abs(b - g - c.bg), (c.dark ? .65 : .23) * Math.abs(g - c.g));
      const t = clamp01((distance - 5) / 40);
      const weight = spatial * (1 - t * t * (3 - 2 * t)) * (c.strong ? colorLight : 1);
      du += c.u * weight; dv += c.v * weight;
    }
    if (!du && !dv) return;
    shiftChroma(rgb,du,dv);
  }

  function shiftChroma(rgb,du,dv) {
    const dg = (-.2126 * du - .0722 * dv) / 255, dr = dg + du / 255, db = dg + dv / 255;

    const k = Math.min(1, headroom(rgb[0], dr), headroom(rgb[1], dg), headroom(rgb[2], db));
    rgb[0] += k * dr; rgb[1] += k * dg; rgb[2] += k * db;
  }



  function chromaField(points, current, mask, w, h, dense, neutral) {
    const u = new Int16Array(w*h), v = new Int16Array(w*h);
    const pool = [], weights = new Float32Array(500);
    let active = 0;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=y*w+x, p=4*i;
      if (mask[i]<125 || current[p+3]<245) continue;
      const g=current[p+1], rg=current[p]-g, bg=current[p+2]-g, l=g+.2126*rg+.0722*bg;
      if (l<7 || l>247 || Math.max(Math.abs(rg),Math.abs(bg))<4) continue;
      let n=0, sw=0, su=0, sv=0;
      const stride = dense ? 2 : 1;
      for(let dy=-10;dy<=10;dy+=stride) {
        const row=(y+dy)*w;
        if(y+dy<0 || y+dy>=h)continue;
        for(let dx=-10;dx<=10;dx+=stride) {
          if(x+dx<0 || x+dx>=w || (!dx && !dy))continue;
          const pt=points[row+x+dx];
          if(!pt)continue;
          const dl=pt.l-l, a=pt.u-rg, b=pt.v-bg;
          const color=(a*a+b*b)/150 + dl*dl/850;
          if (color>6) continue;
          const d=1+(dx*dx+dy*dy)/36+color;
          const weight=1/(d*d);
          pool[n]=pt; weights[n++]=weight;
          sw+=weight; su+=weight*pt.du; sv+=weight*pt.dv;
        }
      }
      if(n<10 || sw<1.4) continue;
      const mu=su/sw, mv=sv/sw, radius=5+.25*Math.hypot(mu,mv);
      let total=0, du=0, dv=0, sumL=0, sumO=0, ll=0, oo=0, lo=0;
      for(let k=0;k<n;k++){
        const pt=pool[k], a=pt.du-mu, b=pt.dv-mv;
        const weight=weights[k]/(1+(a*a+b*b)/(radius*radius));
        total+=weight; du+=weight*pt.du; dv+=weight*pt.dv;
        sumL+=weight*pt.l; sumO+=weight*pt.ref;
        ll+=weight*pt.l*pt.l; oo+=weight*pt.ref*pt.ref; lo+=weight*pt.l*pt.ref;
      }
      const agreement=total/sw;
      if (agreement < (neutral ? .60 : .43)) continue;
      const va=ll-sumL*sumL/total, vb=oo-sumO*sumO/total, cov=lo-sumL*sumO/total;
      if(Math.max(va,vb)>80*total && cov<.45*Math.sqrt(Math.max(1,va)*Math.max(1,vb))) continue;
      du/=total; dv/=total;
      const length=Math.hypot(du,dv);
      if(length<1.15 || (length>15 && n<20))continue;
      const k=Math.min(neutral ? .8 : .97,(neutral ? 13 : 30)/length)*clamp01((agreement-.38)/.36)*clamp01(total/(dense?3.5:6));
      u[i]=Math.round(du*k*128); v[i]=Math.round(dv*k*128);
      active++;
    }
    return active ? {w,h,u,v,guide:current,mask,neutral} : null;
  }


  function fitSkin(ai, orig, w, h, mask, model) {
    if (!mask || mask.length !== w*h) return null;
    const current = new Uint8ClampedArray(ai);
    if (model) applyInPlace(current,model,1,true,{width:w,height:h,y:0});
    return fitRegion(current,orig,w,h,mask,false);
  }

  function fitRegion(current,orig,w,h,mask,neutral) {
    const held=[], points=new Array(w*h);
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const i=y*w+x, p=i*4;
      if (mask[i]<175 || current[p+3]<245 || orig[p+3]<245) continue;
      const u=current[p]-current[p+1], v=current[p+2]-current[p+1];
      const a=orig[p]-orig[p+1], b=orig[p+2]-orig[p+1];
      const l=current[p+1]+.2126*u+.0722*v, ref=orig[p+1]+.2126*a+.0722*b;
      const du=a-u, dv=b-v, size=Math.hypot(du,dv);
      if (Math.min(l,ref)<(neutral?7:12) || Math.max(l,ref)>244 || Math.abs(l-ref)>(neutral?13:26) || size>(neutral?22:42)) continue;
      const c=Math.hypot(u,v), o=Math.hypot(a,b);


      const pale = Math.min(l,ref)>24 && o<Math.min(26,Math.max(10,.21*ref)) && c<Math.min(53,Math.max(15,.34*l));
      if (neutral) {
        if (o>18 || c>28 || (o>12 && c>15 && u*a+v*b<.70*c*o)) continue;
      } else if (!pale && (Math.min(c,o)<5 || (size>12 && u*a+v*b < .68*c*o))) continue;
      const pt={x,y,p,u,v,du,dv,l,ref,size};
      if ((((x>>1)+3*(y>>1))&3)===0) held.push(pt);
      else points[i]=pt;
    }
    if (held.length < (neutral ? Math.max(96,.002*w*h) : 24)) return null;
    const field = chromaField(points,current,mask,w,h,held.length>4000,neutral);
    if (!field) return null;
    const before=[],after=[], rgb=new Float32Array(3);
    const oldLab=new Float32Array(3),newLab=new Float32Array(3),refLab=new Float32Array(3);
    const bands=Array.from({length:3},()=>({n:0,sum:0}));
    for(const pt of held){
      const {p,x,y,u,v,du,dv}=pt;
      for(let k=0;k<3;k++)rgb[k]=current[p+k]/255;
      addField(field,x,y,rgb);
      const g=Math.round(255*rgb[1]);
      before.push(pt.size);
      after.push(Math.hypot(Math.round(255*rgb[0])-g-u-du, Math.round(255*rgb[2])-g-v-dv));
      const band=bands[pt.ref<60 ? 0 : pt.ref>185 ? 2 : 1];
      band.n++;
      lab(current[p]/255,current[p+1]/255,current[p+2]/255,oldLab,0);
      lab(Math.round(255*rgb[0])/255,g/255,Math.round(255*rgb[2])/255,newLab,0);
      lab(orig[p]/255,orig[p+1]/255,orig[p+2]/255,refLab,0);
      band.sum += Math.hypot(newLab[0]-refLab[0],newLab[1]-refLab[1],newLab[2]-refLab[2])
                - Math.hypot(oldLab[0]-refLab[0],oldLab[1]-refLab[1],oldLab[2]-refLab[2]);
    }
    const avg=a=>a.reduce((x,y)=>x+y,0)/a.length;
    const b=avg(before),a=avg(after);

    if (bands.some(band=>band.n>=24 && band.sum/band.n>.1) || bands.reduce((s,band)=>s+band.sum,0)>=0) return null;
    if (b-a<(neutral ? .14 : .35) || a>b*.94 || percentile(after,.9)>percentile(before,.9)+.3) return null;
    field.stats={before:+b.toFixed(2),after:+a.toFixed(2),count:held.length};
    return field;
  }

  function refineRegions(current,orig,w,h,mask,model) {
    const skin=mask && fitRegion(current,orig,w,h,new Uint8Array(mask),false);
    if (skin) model.stats.skin=skin.stats;
    const eligible=new Uint8Array(w*h);
    for(let i=0;i<w*h;i++) {
      if(mask && mask[i]>55) continue;
      const p=i*4, g=current[p+1], ref=orig[p+1];
      const u=current[p]-g,v=current[p+2]-g;
      if(Math.max(Math.abs(u),Math.abs(v))<4 || Math.hypot(u,v)>28)continue;
      if(Math.hypot(orig[p]-ref,orig[p+2]-ref)>18 || Math.abs(g-ref)>16)continue;
      eligible[i]=255;
    }
    const surface=fitRegion(current,orig,w,h,eligible,true);
    if (!surface) return skin;
    model.stats.neutral=surface.stats;
    if (!skin) return surface;
    skin.neutralMask=eligible;
    for(let i=0;i<w*h;i++) if(surface.u[i] || surface.v[i]) {
      skin.u[i]=surface.u[i];skin.v[i]=surface.v[i];skin.mask[i]=255;
    }
    return skin;
  }

  function addField(s, x, y, rgb) {
    const ix=x|0, iy=y|0, p=iy*s.w+ix, q=iy+1<s.h?p+s.w:p;
    const m=s.mask, d=ix+1<s.w?1:0, f=x-ix, t=y-iy;
    if (!(m[p] | m[p+d] | m[q] | m[q+d])) return;
    const prob=(m[p]*(1-f)+m[p+d]*f)*(1-t)+(m[q]*(1-f)+m[q+d]*f)*t;
    if (prob<=120) return;
    const z=clamp01((prob-120)/100), confidence=z*z*(3-2*z);
    const u=255*(rgb[0]-rgb[1]), v=255*(rgb[2]-rgb[1]);
    const strength=Math.max(Math.abs(u),Math.abs(v));
    const skinTone=clamp01((strength-3)/(5+3*clamp01((rgb[1]*255-40)/60))), neutralTone=clamp01((strength-2)/4);
    if(!neutralTone)return;
    let du=0,dv=0;
    for(let j=0;j<=1;j++)for(let i=0;i<=1;i++){
      const spatial=(i?f:1-f)*(j?t:1-t);
      if(!spatial)continue;
      const index=(j?q:p)+i*d;
      if(!s.u[index]&&!s.v[index])continue;
      const tone=s.neutral || s.neutralMask?.[index] ? neutralTone : skinTone;
      const a=4*index, g=s.guide[a+1];
      const match=Math.max(Math.abs(u-s.guide[a]+g),Math.abs(v-s.guide[a+2]+g),.25*Math.abs(rgb[1]*255-g));
      const r=clamp01((match-6)/20);
      const weight=confidence*tone*spatial*(1-r*r*(3-2*r))/128;
      du+=s.u[index]*weight; dv+=s.v[index]*weight;
    }
    if(du || dv) shiftChroma(rgb,du,dv);
  }


  function fitPerson(ai,orig,w,h,regions,force) {
    if (!regions?.orig || !regions.ai || regions.w!==w || regions.h!==h) return null;
    const mask=new Uint8Array(w*h), input=new Uint8ClampedArray(ai);
    let n=0,union=0;
    for(let i=0;i<mask.length;i++){
      const p=regions.orig[i],q=regions.ai[i];
      if(Math.max(p,q)>=175) union++;
      mask[i]=Math.min(p,q);
      if(mask[i]<195) input[i*4+3]=0;
      else n++;
    }
    if(n<Math.max(180,w*h*(force?.025:.055)) || n<union*(force?.42:.62)) return null;
    const m=fit(input,orig,w,h,{rgba:true,minInlier:force?.27:.45,maxResidual:force?7:4.5,maxCorr:force?24:15});
    if(!m.ok || m.stats.afterMed>m.stats.beforeMed+.08) return null;
    m.region={w,h,mask};
    m.stats.person=true;
    return m;
  }


  function applySparse(px,model,strip) {
    const {width,height}=strip, cache=strip.cache, grid=model.local;
    if (!cache.sparse || cache.sparse.model!==model || cache.sparse.width!==width) {
      const spans=[];
      const xs=grid && Float64Array.from({length:width},(_,x)=>Math.max(0, Math.min(grid.cols-1, (x+.5)*grid.cols/width-.5)));
      const bits=grid ? grid.rows : 1;
      for(let iy=0;iy<bits;iy++) {
        const ranges=[];
        for(let x=0;x<width;x++) {
          const ix=grid?(xs[x]|0):0;
          const k=grid?iy*grid.cols+ix:0;
          const active=!!(grid&&(grid.cells[k] || grid.cells[k+1] || grid.cells[k+grid.cols] || grid.cells[k+grid.cols+1]));
          const last=ranges[ranges.length-1];
          if(last && last.active===active)last.right=x+1;
          else ranges.push({active,right:x+1});
        }
        spans.push(ranges);
      }
      cache.sparse={model,width,xs,spans,packed:new Uint32Array(65536),keys:new Uint32Array(65536),colors:new Float32Array(3*65536)};
    }
    const {xs,spans,packed,keys,colors}=cache.sparse;
    const out=new Float32Array(3);
    const pixels=new Uint32Array(px.buffer,px.byteOffset,px.length/4);
    const encode=()=>Math.round(clamp01(out[0])*255) | Math.round(clamp01(out[1])*255)<<8 | Math.round(clamp01(out[2])*255)<<16;
    for(let base=0,y=strip.y||0;base<pixels.length;base+=width,y++){
      const fy=grid?Math.max(0,Math.min(grid.rows-1,(y+.5)*grid.rows/height-.5)):0;
      let p=base;
      for(const span of spans[fy|0]) {
        const end=base+span.right;
        for(;p<end;p++) {
          const color=pixels[p], key=1+(color&0xffffff), h=Math.imul(key,0x9e3779b1)>>>16;
          if(keys[h]!==key) {
            evalModel(model,(color&255)/255,((color>>>8)&255)/255,((color>>>16)&255)/255,out);
            keys[h]=key;
            const k=3*h;
            colors[k]=out[0];colors[k+1]=out[1];colors[k+2]=out[2];
            packed[h]=encode();
          }
          const alpha=color & 0xff000000;
          if(!span.active || !alpha) pixels[p]=alpha|packed[h];
          else {
            const k=3*h;
            out[0]=colors[k];out[1]=colors[k+1];out[2]=colors[k+2];
            addLocalChroma(grid,xs[p-base],fy,out);
            pixels[p]=alpha|encode();
          }
        }
      }
    }
    return px;
  }

  function applyInPlace(px, model, strength, rgba, strip) {
    const iR = rgba ? 0 : 2, iB = rgba ? 2 : 0, t = new Float32Array(3), s = strength == null ? 1 : strength;
    if (!s) return px;
    const grid = model.local && strip ? model.local : null;
    const width = strip?.width || px.length / 4;
    const field = strip && (model.field || model.skin);
    const region=strip && model.region;
    const map = strip && model.backMap;
    if (strip?.cache && strip.width > 0 && strip.height > 0 && rgba && s===1 &&
        !field && !region && !map && px.BYTES_PER_ELEMENT===1 && !(px.byteOffset%4) &&
        !(px.length%(4*strip.width)) && new Uint8Array(new Uint32Array([1]).buffer)[0]===1)
      return applySparse(px,model,strip);
    const at = (v, n) => Math.max(0, Math.min(n-1, v*n-.5));
    const sx = field && Float64Array.from({length:width},(_,x)=>Math.max(0,Math.min(field.w-1,(x+.5)*field.w/width-.5)));
    let sy = 0;
    const xs = grid && Float64Array.from({length:width}, (_,x) => Math.max(0, Math.min(grid.cols-1, (x+.5) * grid.cols / width - .5)));


    const cache = strip?.cache || {};
    if (cache.model !== model) {
      cache.model = model;
      cache.colors = new Float32Array(65536 * 3);
      cache.keys = new Uint32Array(65536);
    }
    const { colors, keys } = cache;
    let x = 0, y = strip?.y || 0, fy = 0;
    for (let p = 0; p < px.length; p += 4) {
      if (grid && x === 0) fy = Math.max(0,Math.min(grid.rows-1,(y+.5)*grid.rows/strip.height-.5));
      if (field && x === 0) sy = Math.max(0,Math.min(field.h-1,(y+.5)*field.h/strip.height-.5));
      const R = px[p+iR], G = px[p+1], B = px[p+iB];
      const key = 1 + ((R << 16) | (G << 8) | B);
      const h = Math.imul(key, 0x9e3779b1) >>> 16, k = h * 3;
      if (keys[h] === key) {
        t[0] = colors[k]; t[1] = colors[k+1]; t[2] = colors[k+2];
      } else {
        evalModel(model, R/255, G/255, B/255, t);
        keys[h] = key; colors[k] = t[0]; colors[k+1] = t[1]; colors[k+2] = t[2];
      }
      let rx, ry;
      if (map) {
        const u = (x+.5)/width, v = (y+.5)/strip.height;
        rx = u*map[0] + v*map[2] + map[4];
        ry = u*map[1] + v*map[3] + map[5];
      }
      if (grid && px[p+3]) addLocalChroma(grid, map ? at(rx,grid.cols) : xs[x], map ? at(ry,grid.rows) : fy, t);
      if (field && px[p+3] >= 245) addField(field,map ? at(rx,field.w) : sx[x],map ? at(ry,field.h) : sy,t);
      let amount=s;
      if (region) {
        const {mask,w,h}=region;
        const u=map ? at(rx,w) : Math.max(0,(x+.5)*w/width-.5),v=map ? at(ry,h) : Math.max(0,(y+.5)*h/strip.height-.5);
        const i=u|0,j=v|0,a=u-i,b=v-j,o=j*w+i,r=i+1<w?1:0,k=j+1<h?o+w:o;
        const prob=(mask[o]*(1-a)+mask[o+r]*a)*(1-b)+(mask[k]*(1-a)+mask[k+r]*a)*b;
        const z=clamp01((prob-140)/55);
        amount*=z*z*(3-2*z);
      }
      if (++x === width) { x = 0; y++; }
      if(!amount)continue;
      px[p+iR] = Math.round(255 * clamp01(amount === 1 ? t[0] : R/255*(1-amount) + amount*t[0]));
      px[p+1] = Math.round(255 * clamp01(amount === 1 ? t[1] : G/255*(1-amount) + amount*t[1]));
      px[p+iB] = Math.round(255 * clamp01(amount === 1 ? t[2] : B/255*(1-amount) + amount*t[2]));
    }
    return px;
  }



  function checkChroma(ai, orig, w, h, model, mask) {
    const global = new Uint8ClampedArray(ai), local = new Uint8ClampedArray(ai);
    applyInPlace(global, model, 1, true);
    if (model.local) applyInPlace(local, model, 1, true, {width:w, height:h, y:0});
    const buckets = [[], [], []], indices = [];
    let count = 0;
    for (let i = 0; i < ai.length; i += 12) {
      if (ai[i+3] < 245 || orig[i+3] < 245) continue;
      const u = orig[i]-orig[i+1], v = orig[i+2]-orig[i+1];
      const du = ai[i]-ai[i+1]-u, dv = ai[i+2]-ai[i+1]-v;
      if (Math.abs(ai[i+1]-orig[i+1]+.2126*du+.0722*dv)>16 || du*du+dv*dv>1024) continue;
      count++;
      indices.push(i);
      buckets[0].push(Math.hypot(du,dv));
      buckets[1].push(Math.hypot(global[i]-global[i+1]-u, global[i+2]-global[i+1]-v));
      if (model.local) buckets[2].push(Math.hypot(local[i]-local[i+1]-u, local[i+2]-local[i+1]-v));
    }
    if (count < 100) return;
    const score = a => {
      const sorted = Float32Array.from(a).sort();
      return { p90: +sorted[Math.floor(.9 * a.length)].toFixed(2), mean: a.reduce((s,v)=>s+v,0)/a.length };
    };
    const raw = score(buckets[0]), base = score(buckets[1]);
    let result = model.local ? score(buckets[2]) : base;
    if (result.mean > base.mean + .02 || result.p90 > base.p90 + .35) {
      model.local = null;
      result = base;
    }
    if (mask !== undefined) {
      model.field=refineRegions(model.local ? local : global,orig,w,h,mask,model);
      if (model.field) {
        const final = applyInPlace(new Uint8ClampedArray(ai),model,1,true,{width:w,height:h,y:0});
        const refined = score(indices.map(i => {
          const dg=final[i+1]-orig[i+1];
          return Math.hypot(final[i]-orig[i]-dg,final[i+2]-orig[i+2]-dg);
        }));
        if (refined.mean > result.mean + .01 || refined.p90 > result.p90+.3) {
          model.field=null;
          delete model.stats.skin;
          delete model.stats.neutral;
        } else result=refined;
      }
    }
    model.stats.chroma = { before:raw.p90, after:result.p90, count };
  }

  return { fit, fitPerson, fitLocalChroma, fitSkin, checkChroma, applyInPlace, evalModel, deltaE, lab };
});
