







(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  if (root) root.ORANGE_AUTOALIGN_FACTORY = factory;
})(typeof self !== 'undefined' ? self : null, function () {
  'use strict';

  function toGray(px, w, h, rgba) {
    const iR = rgba ? 0 : 2, iB = rgba ? 2 : 0, g = new Float32Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += 4) g[i] = (0.299 * px[p + iR] + 0.587 * px[p + 1] + 0.114 * px[p + iB]) / 255;
    return g;
  }

  function blur121(src, w, h) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const r = y * w;
      for (let x = 0; x < w; x++) tmp[r + x] = 0.25 * src[r + (x > 0 ? x - 1 : x)] + 0.5 * src[r + x] + 0.25 * src[r + (x < w - 1 ? x + 1 : x)];
    }
    for (let y = 0; y < h; y++) {
      const u = (y > 0 ? y - 1 : y) * w, c = y * w, d = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++) out[c + x] = 0.25 * tmp[u + x] + 0.5 * tmp[c + x] + 0.25 * tmp[d + x];
    }
    return out;
  }

  function half2(src, w, h) {
    const nw = w >> 1, nh = h >> 1, out = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * nw + x] = 0.25 * (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]);
    }
    return { g: out, w: nw, h: nh };
  }


  function minEig(g, w, x, y, r) {
    let xx = 0, yy = 0, xy = 0, n = 0;
    for (let v = y - r; v <= y + r; v++) {
      const row = v * w;
      for (let u = x - r; u <= x + r; u++) {
        const i = row + u, gx = 0.5 * (g[i + 1] - g[i - 1]), gy = 0.5 * (g[i + w] - g[i - w]);
        xx += gx * gx; yy += gy * gy; xy += gx * gy; n++;
      }
    }
    xx /= n; yy /= n; xy /= n;
    return 0.5 * (xx + yy) - Math.sqrt(0.25 * (xx - yy) * (xx - yy) + xy * xy);
  }

  function pickPoints(g, w, h, cells, r, mx, my, minE) {
    const cx = Math.max(3, Math.round(cells * w / Math.max(w, h))), cy = Math.max(3, Math.round(cells * h / Math.max(w, h)));
    const cw = (w - 2 * mx) / cx, ch = (h - 2 * my) / cy, pts = [];
    if (cw < 2 || ch < 2) return pts;
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
      let best = -1, bx = 0, by = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        const x = Math.floor(mx + (i + (sx + 0.5) / 4) * cw), y = Math.floor(my + (j + (sy + 0.5) / 4) * ch);
        const s = minEig(g, w, x, y, r);
        if (s > best) { best = s; bx = x; by = y; }
      }
      if (best > minE) pts.push([bx, by]);
    }
    return pts;
  }


  function matchPoint(O, A, w, h, px, py, qx0, qy0, Rx, Ry, r) {
    const S = 2 * r + 1, n = S * S, T = new Float32Array(n);
    let m = 0, k = 0;
    for (let v = -r; v <= r; v++) { const row = (py + v) * w + px; for (let u = -r; u <= r; u++) { T[k] = O[row + u]; m += T[k++]; } }
    m /= n;
    let tt = 0;
    for (k = 0; k < n; k++) { T[k] -= m; tt += T[k] * T[k]; }
    if (tt < n * 6e-5) return null;
    const G = 2 * Rx + 1, GH = 2 * Ry + 1, sc = new Float32Array(G * GH).fill(-2);
    for (let dy = -Ry; dy <= Ry; dy++) for (let dx = -Rx; dx <= Rx; dx++) {
      const cx = qx0 + dx, cy = qy0 + dy;
      if (cx - r < 0 || cy - r < 0 || cx + r >= w || cy + r >= h) continue;
      let sa = 0, saa = 0, sta = 0;
      k = 0;
      for (let v = -r; v <= r; v++) {
        const row = (cy + v) * w + cx;
        for (let u = -r; u <= r; u++) { const a = A[row + u]; sa += a; saa += a * a; sta += T[k++] * a; }
      }
      const va = saa - sa * sa / n;
      if (va > 1e-9) sc[(dy + Ry) * G + dx + Rx] = sta / Math.sqrt(tt * va);
    }
    let bi = 0;
    for (let i = 1; i < sc.length; i++) if (sc[i] > sc[bi]) bi = i;
    const bx = bi % G, by = (bi / G) | 0;
    if (bx === 0 || by === 0 || bx === G - 1 || by === GH - 1) return null;
    let second = -2;
    for (let i = 0; i < sc.length; i++) {
      const x = i % G, y = (i / G) | 0;
      if (Math.max(Math.abs(x - bx), Math.abs(y - by)) >= 2 && sc[i] > second) second = sc[i];
    }
    const sub = (a, b, c) => { const d = a - 2 * b + c; return d < -1e-9 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0; };
    const best = sc[bi];
    const ox = sub(sc[bi - 1], best, sc[bi + 1]), oy = sub(sc[bi - G], best, sc[bi + G]);
    return { qx: qx0 + bx - Rx + ox, qy: qy0 + by - Ry + oy, score: best, gap: best - second };
  }

  const apply = (T, x, y) => [T[0] * x + T[1] * y + T[2], T[3] * x + T[4] * y + T[5]];


  function warpGray(A, w, h, T) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const q = apply(T, x + 0.5, y + 0.5);
      const u = Math.max(0, Math.min(w - 1.001, q[0] - 0.5)), v = Math.max(0, Math.min(h - 1.001, q[1] - 0.5));
      const x0 = u | 0, y0 = v | 0, tx = u - x0, ty = v - y0, i = y0 * w + x0;
      out[y * w + x] = (A[i] * (1 - tx) + A[i + 1] * tx) * (1 - ty) + (A[i + w] * (1 - tx) + A[i + w + 1] * tx) * ty;
    }
    return out;
  }


  function centerOf(M, idx, wts) {
    let sw = 0, mx = 0, my = 0, mu = 0, mv = 0;
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j], wi = wts ? wts[i] : 1; if (!(wi > 0)) continue;
      sw += wi; mx += wi * M[i][0]; my += wi * M[i][1]; mu += wi * M[i][2]; mv += wi * M[i][3];
    }
    return sw > 0 ? [sw, mx / sw, my / sw, mu / sw, mv / sw] : null;
  }
  function fitModel(fam, M, idx, wts) {
    const c0 = centerOf(M, idx, wts); if (!c0) return null;
    const [, mx, my, mu, mv] = c0;
    if (fam === 'shift') return [1, 0, mu - mx, 0, 1, mv - my];
    let sxx = 0, sxy = 0, syy = 0, sxu = 0, syu = 0, sxv = 0, syv = 0;
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j], wi = wts ? wts[i] : 1; if (!(wi > 0)) continue;
      const x = M[i][0] - mx, y = M[i][1] - my, u = M[i][2] - mu, v = M[i][3] - mv;
      sxx += wi * x * x; sxy += wi * x * y; syy += wi * y * y; sxu += wi * x * u; syu += wi * y * u; sxv += wi * x * v; syv += wi * y * v;
    }
    let a, b, c, d;
    if (fam === 'sim') {
      const den = sxx + syy; if (!(den > 1e-9)) return null;
      const p = (sxu + syv) / den, q = (sxv - syu) / den;
      a = p; b = -q; c = q; d = p;
    } else if (fam === 'axis') {
      if (!(sxx > 1e-9 && syy > 1e-9)) return null;
      a = sxu / sxx; b = 0; c = 0; d = syv / syy;
    } else {
      const det = sxx * syy - sxy * sxy;
      if (!(Math.abs(det) > 1e-9 * (sxx + syy) * (sxx + syy) + 1e-12)) return null;
      a = (sxu * syy - syu * sxy) / det; b = (syu * sxx - sxu * sxy) / det;
      c = (sxv * syy - syv * sxy) / det; d = (syv * sxx - sxv * sxy) / det;
    }
    return [a, b, mu - a * mx - b * my, c, d, mv - c * mx - d * my];
  }
  const resid = (T, m) => { const q = apply(T, m[0], m[1]); return Math.hypot(q[0] - m[2], q[1] - m[3]); };
  const median = (a) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };



  function robustFit(M, thr, w, h, pre) {
    if (M.length < 6) return null;
    let seed = 7919;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const all = M.map((_, i) => i);
    const inliersOf = (T, t) => { const a = []; for (let i = 0; i < M.length; i++) if (resid(T, M[i]) < t) a.push(i); return a; };
    let best = null, bestN = 0, bestE = Infinity;
    const minArea = 0.02 * w * h;
    for (let it = 0; it < 600; it++) {
      const i = (rnd() * M.length) | 0, j = (rnd() * M.length) | 0, k = (rnd() * M.length) | 0;
      if (i === j || j === k || i === k) continue;
      const area = Math.abs((M[j][0] - M[i][0]) * (M[k][1] - M[i][1]) - (M[k][0] - M[i][0]) * (M[j][1] - M[i][1])) / 2;
      if (area < minArea) continue;
      const T = fitModel('affine', M, [i, j, k]); if (!T) continue;
      const inl = inliersOf(T, thr);
      if (inl.length < bestN) continue;
      let e = 0; for (const q of inl) e += resid(T, M[q]);
      if (inl.length > bestN || e < bestE) { best = T; bestN = inl.length; bestE = e; }
    }

    for (let i = 0; i < M.length; i++) {
      const t = [1, 0, M[i][2] - M[i][0], 0, 1, M[i][3] - M[i][1]], n = inliersOf(t, thr).length;
      if (n > bestN) { best = t; bestN = n; bestE = Infinity; }
    }
    if (!best) return null;
    let inl = inliersOf(best, thr);
    const range = (ids) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const i of ids) { x0 = Math.min(x0, M[i][0]); x1 = Math.max(x1, M[i][0]); y0 = Math.min(y0, M[i][1]); y1 = Math.max(y1, M[i][1]); }
      return ids.length ? [(x1 - x0) / w, (y1 - y0) / h] : [0, 0];
    };
    const [xr, yr] = range(inl);
    const wide = xr >= 0.25 && yr >= 0.25 && inl.length >= 10;

    const irls = (Mx, T0, fam) => {
      let T = T0, cut = thr;
      const wts = new Float64Array(Mx.length);
      for (let it = 0; it < 10; it++) {
        const r = all.map((i) => resid(T, Mx[i]));
        const s = 1.4826 * median(r.filter((v) => v < cut));
        cut = Math.max(0.3, Math.min(thr, 4.685 * (s > 0 ? s : 0.05)));
        for (let i = 0; i < Mx.length; i++) { const u = r[i] / cut; wts[i] = u < 1 ? (1 - u * u) * (1 - u * u) : 0; }
        const T2 = fitModel(fam, Mx, all, wts); if (!T2) break;
        T = T2;
      }
      let score = 0;
      for (let i = 0; i < Mx.length; i++) { const u = resid(T, Mx[i]) / thr; if (u < 1) score += (1 - u * u) * (1 - u * u); }
      return { T, cut, score, fam };
    };
    let res = null;
    if (wide) {


      const ax = irls(M, fitModel('axis', M, inl) || best, 'axis'), af = irls(M, fitModel('affine', M, inl) || best, 'affine');
      res = af.score > ax.score * 1.1 ? af : ax;
    } else {


      const fam = Math.max(xr, yr) >= 0.25 && inl.length >= 8 ? 'sim' : 'shift';
      for (const [ex, ey] of (pre && pre.length ? pre : [[0, 0]])) {
        const P = [1 + ex, 0, -ex * w / 2, 0, 1 + ey, -ey * h / 2];
        const Mx = M.map((m) => { const p = apply(P, m[0], m[1]); return [p[0], p[1], m[2], m[3]]; });
        const r = irls(Mx, fitModel(fam, Mx, inl) || best, fam);
        if (!res || r.score > res.score + 1e-6) res = { T: compose(r.T, P), cut: r.cut, score: r.score, fam };
      }
    }
    const T = res.T, cut = res.cut, fam = res.fam;
    inl = inliersOf(T, cut);
    const sp = range(inl);
    return { T, inl, model: fam, spread: Math.min(sp[0], sp[1]), cut };
  }

  function compose(F, P) {
    return [F[0] * P[0] + F[1] * P[3], F[0] * P[1] + F[1] * P[4], F[0] * P[2] + F[1] * P[5] + F[2],
      F[3] * P[0] + F[4] * P[3], F[3] * P[1] + F[4] * P[4], F[3] * P[2] + F[4] * P[5] + F[5]];
  }







  function gradMag(L, which) {
    const key = which === 'O' ? '_gO' : '_gA';
    if (L[key]) return L[key];
    const src = which === 'O' ? L.O : L.A, w = L.w, h = L.h, g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : x, xr = x < w - 1 ? x + 1 : x, yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y;
      g[y * w + x] = 0.5 * Math.hypot(src[y * w + xr] - src[y * w + xl], src[yd * w + x] - src[yu * w + x]);
    }
    L[key] = g;
    return g;
  }

  function structure(L, T) {
    const gO = gradMag(L, 'O'), gA = gradMag(L, 'A'), w = L.w, h = L.h;
    let n = 0, so = 0, sa = 0, soa = 0, soo = 0, saa = 0, both = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const q = apply(T, x + 0.5, y + 0.5), u = q[0] - 0.5, v = q[1] - 0.5;
      if (u < 0 || v < 0 || u > w - 1 || v > h - 1) continue;
      const i = y * w + x, j = Math.round(v) * w + Math.round(u), o = gO[i], a = gA[j];
      if (o < 0.015 && a < 0.015) continue;
      n++; so += o; sa += a; soa += o * a; soo += o * o; saa += a * a;
      if (o >= 0.03 && a >= 0.03) both++;
    }
    if (n < 200 || both < 40) return 0;
    const cov = soo - so * so / n, cav = saa - sa * sa / n;
    if (cov < 1e-9 || cav < 1e-9) return 0;
    return (soa - so * sa / n) / Math.sqrt(cov * cav);
  }

  function similarity(L, T) {
    const n = L.w * L.h, A2 = new Float32Array(n), ok = new Uint8Array(n);
    let cnt = 0;
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const q = apply(T, x + 0.5, y + 0.5), u = q[0] - 0.5, v = q[1] - 0.5;
      if (u < 0 || v < 0 || u > L.w - 1 || v > L.h - 1) continue;
      const x0 = u | 0, y0 = v | 0, x1 = Math.min(L.w - 1, x0 + 1), y1 = Math.min(L.h - 1, y0 + 1), tx = u - x0, ty = v - y0;
      const i = y * L.w + x;
      A2[i] = (L.A[y0 * L.w + x0] * (1 - tx) + L.A[y0 * L.w + x1] * tx) * (1 - ty) + (L.A[y1 * L.w + x0] * (1 - tx) + L.A[y1 * L.w + x1] * tx) * ty;
      ok[i] = 1; cnt++;
    }
    if (cnt < 100) return 0;
    let al = 1, be = 0;
    for (let pass = 0; pass < 2; pass++) {
      let m = 0, so = 0, sa = 0, soa = 0, saa = 0;
      for (let i = 0; i < n; i++) {
        if (!ok[i] || (pass && Math.abs(L.O[i] - (al * A2[i] + be)) > 0.1)) continue;
        const o = L.O[i], a = A2[i]; m++; so += o; sa += a; soa += o * a; saa += a * a;
      }
      if (m < 50) break;
      const va = saa - sa * sa / m;
      al = va > 1e-9 ? (soa - so * sa / m) / va : 1; be = (so - al * sa) / m;
    }
    let good = 0;
    for (let i = 0; i < n; i++) if (ok[i] && Math.abs(L.O[i] - (al * A2[i] + be)) < 0.05) good++;
    return good / cnt;
  }






  function fit(origPx, aiPx, w, h, opts) {
    opts = opts || {};
    const rgba = !!opts.rgba;
    const lv = [{ O: blur121(toGray(origPx, w, h, rgba), w, h), A: blur121(toGray(aiPx, w, h, rgba), w, h), w, h }];


    while (Math.max(lv[lv.length - 1].w, lv[lv.length - 1].h) > 280 && Math.min(lv[lv.length - 1].w, lv[lv.length - 1].h) > 180) {
      const L = lv[lv.length - 1], o = half2(L.O, L.w, L.h), a = half2(L.A, L.w, L.h);
      lv.push({ O: o.g, A: a.g, w: o.w, h: o.h });
    }
    const lim = opts.limits || {};





    const rA = opts.aiAspect || 0, rS = opts.origAspect || w / h, kA = rA > 0 ? rA / rS : 1, limA = Number.isFinite(lim.aspect) ? lim.aspect : 0.15;
    const expl = [[0, 0]];
    if (Math.abs(Math.log(kA)) > 1e-4 && Math.abs(Math.log(kA)) < Math.log(1 + limA)) {
      if (kA > 1) expl.push([0, kA - 1], [1 / kA - 1, 0]); else expl.push([1 / kA - 1, 0], [0, kA - 1]);
    }
    const top = lv.length - 1, levels = [];
    let T = [1, 0, 0, 0, 1, 0], last = null, lastK = top;
    for (let k = top; k >= 0; k--) {
      const L = lv[k], coarse = k === top;
      if (!coarse) T = [T[0], T[1], T[2] * 2, T[3], T[4], T[5] * 2];
      const sr = opts.search || 0.08;
      const Rx = coarse ? Math.max(4, Math.ceil(sr * L.w)) : 3, Ry = coarse ? Math.max(4, Math.ceil(sr * L.h)) : 3;
      const r = coarse ? 7 : k === 0 ? 10 : 8;
      const pts = pickPoints(L.O, L.w, L.h, coarse ? 11 : k === 0 ? 18 : 14, r, r + Rx + 2, r + Ry + 2, 2e-6);
      const Aw = coarse ? L.A : warpGray(L.A, L.w, L.h, T);
      const M = [];
      for (const [px, py] of pts) {
        const m = matchPoint(L.O, Aw, L.w, L.h, px, py, px, py, Rx, Ry, r);
        if (!m || m.score < (coarse ? 0.6 : 0.5) || m.gap < (coarse ? 0.02 : 0)) continue;
        const q = coarse ? [m.qx + 0.5, m.qy + 0.5] : apply(T, m.qx + 0.5, m.qy + 0.5);
        M.push([px + 0.5, py + 0.5, q[0], q[1]]);
      }
      const est = robustFit(M, coarse ? 1.5 : 1.0, L.w, L.h, expl);
      levels.push({ k, w: L.w, pts: pts.length, matches: M.length, inliers: est ? est.inl.length : 0, model: est ? est.model : '-' });
      if (!est || est.inl.length < (opts.force ? (coarse?6:8) : (coarse ? 8 : 10))) {
        if (coarse) {
          return { ok: false, reason: '能对上的地方太少（' + (est ? est.inl.length : M.length) + ' 处），更像是 AI 改了构图或画面太平',
            stats: { levels, matches: M.length, inliers: est ? est.inl.length : 0 } };
        }
        continue;
      }
      T = est.T; last = { M, est, w: L.w, h: L.h }; lastK = k;
    }

    const up = Math.pow(2, lastK);
    const T0 = T.slice();
    const fx = (opts.fullW || w) / w, fy = (opts.fullH || h) / h;
    const sx = Math.hypot(T0[0], T0[3]), sy = Math.hypot(T0[1], T0[4]), rot = Math.atan2(T0[3], T0[0]) * 180 / Math.PI;
    const shear = (T0[0] * T0[1] + T0[3] * T0[4]) / (sx * sy);
    const c = apply(T0, w / 2, h / 2), shift = [(c[0] - w / 2) * fx, (c[1] - h / 2) * fy];
    let maxDisp = 0;
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) {
      const q = apply(T0, x, y); maxDisp = Math.max(maxDisp, Math.hypot((q[0] - x) * fx, (q[1] - y) * fy));
    }
    const inl = last.est.inl, M = last.M, k2 = up;
    const anchors = inl.map(i=>M[i].map((v,k)=>v*k2/(k%2?h:w)));
    const before = median(inl.map((i) => Math.hypot((M[i][2] - M[i][0]) * k2 * fx, (M[i][3] - M[i][1]) * k2 * fy)));
    const after = median(inl.map((i) => {
      const q = apply(last.est.T, M[i][0], M[i][1]);
      return Math.hypot((q[0] - M[i][2]) * k2 * fx, (q[1] - M[i][3]) * k2 * fy);
    }));
    const stats = {
      shift: shift.map((v) => +v.toFixed(2)), scale: [+((sx - 1) * 100).toFixed(2), +((sy - 1) * 100).toFixed(2)],
      rot: +rot.toFixed(3), shear: +shear.toFixed(4), maxDisp: +maxDisp.toFixed(2),
      before: +before.toFixed(2), after: +after.toFixed(2), afterLv: +(after / (k2 * Math.max(fx, fy))).toFixed(3),
      inliers: inl.length, matches: M.length, model: last.est.model, spread: +last.est.spread.toFixed(2), level: lastK, levels,
    };
    let reason = '';




    const Lc = lv[top], kc = Math.pow(2, top);
    const Tc = [T0[0], T0[1], T0[2] / kc, T0[3], T0[4], T0[5] / kc];
    const simil = similarity(Lc, Tc);
    const struct = structure(Lc, Tc);

    const same = simil >= (lim.same || 0.6) || struct >= (lim.structSame || 0.4);

    let ex = 0, ey = 0, un = Infinity;
    for (const [a, b] of expl) {
      const u = Math.max(Math.abs(sx - 1 - a), Math.abs(sy - 1 - b));
      if (u < un - 1e-9) { un = u; ex = a; ey = b; }
    }

    let gap = 0;
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const q = apply(T0, x, y);
      gap = Math.max(gap, -q[0] * fx, (q[0] - w) * fx, -q[1] * fy, (q[1] - h) * fy);
    }
    stats.similar = +simil.toFixed(2);
    stats.struct = +struct.toFixed(2);
    stats.aspect = [+(ex * 100).toFixed(2), +(ey * 100).toFixed(2)];
    stats.extra = +(un * 100).toFixed(2);
    stats.gap = Math.max(0, Math.round(gap));
    const shiftRel = Math.hypot(c[0] - w / 2, c[1] - h / 2) / Math.max(w, h);




    const iso = Math.abs((sx - 1) - (sy - 1)) <= (lim.strongIso || 0.03);
    const strong = same && iso && inl.length >= (lim.strongInliers || 20) && stats.afterLv <= (lim.strongResid || 0.6);
    stats.strong = strong;
    const lScale = strong ? (lim.strongScale || 0.10) : same ? (lim.scaleSame || 0.06) : (lim.scale || 0.01);
    const lShift = (strong ? (lim.strongShift || 0.05) : same ? (lim.shiftSame || 0.03) : (lim.shift || 0.01)) + 0.5 * Math.max(Math.abs(ex), Math.abs(ey));
    const lRot = strong ? (lim.strongRot || 3) : same ? (lim.rotSame || 2) : (lim.rot || 1);
    if (un > lScale) reason = '要缩放 ' + stats.scale.join('/') + '%';
    else if (Math.abs(rot) > lRot) reason = '要转 ' + stats.rot + '°';
    else if (Math.abs(shear) > (lim.shear || 0.01)) reason = '要斜切变形';
    else if (shiftRel > lShift) reason = '要挪 ' + Math.round(Math.hypot(shift[0], shift[1])) + ' 像素';
    if (reason) return { ok: false, reason: reason + '，幅度太大' + (same ? '' : '、画面大部分也换了') + '，更像是 AI 故意改了构图', T: T0, w, h, stats, anchors };
    if (stats.afterLv > 0.8) return { ok: false, reason: '算出来的挪法对不上（剩余偏差 ' + stats.after + ' 像素）', T: T0, w, h, stats, anchors };

    const minDisp = opts.minDisp || 1;
    if (maxDisp < minDisp) return { ok: true, noop: true, reason: '本来就是对齐的（偏差不到 ' + minDisp + ' 像素）', T: T0, w, h, stats, anchors };
    if (after >= before || (maxDisp < 3 && after > 0.85 * before)) return { ok: true, noop: true, reason: '只差 ' + stats.maxDisp + ' 像素、挪了也不会更准', T: T0, w, h, stats, anchors };
    return { ok: true, noop: false, reason: '', T: T0, w, h, stats, anchors };
  }


  function fullMatrix(T, w, h, W, H) {
    const kx = W / w, ky = H / h;
    return [T[0], T[1] * kx / ky, T[2] * kx, T[3] * ky / kx, T[4], T[5] * ky];
  }

  function canvasTransform(T, w, h, W, H) {
    const m = fullMatrix(T, w, h, W, H), det = m[0] * m[4] - m[1] * m[3];
    const ia = m[4] / det, ib = -m[1] / det, ic = -m[3] / det, id = m[0] / det;
    const ix = -(ia * m[2] + ib * m[5]), iy = -(ic * m[2] + id * m[5]);
    return [ia, ic, ib, id, ix, iy];
  }


  function skinBoundaries(m,T,w,h,pairs,range) {
    if (!m.skinRef || !m.skinAI || !m.reference || !m.sample) return [];
    const W=m.w,H=m.h, anchors=[];
    for (const vertical of [true,false]) {
      const length=vertical?H:W,breadth=vertical?W:H,found=[];
      for(let l=10;l<breadth-10;l+=5) {
        const pos=(k,t)=>vertical?[t,k]:[k,t];
        const idx=(k,t)=>vertical?k*W+t:t*W+k;
        for(let k=13;k<length-13;k++) {
          const sign=m.skinRef[idx(k-5,l)]>170 && m.skinRef[idx(k+5,l)]<90?1:
            m.skinRef[idx(k-5,l)]<90 && m.skinRef[idx(k+5,l)]>170?-1:0;
          if (!sign || sign*(m.skinRef[idx(k-1,l)]-m.skinRef[idx(k,l)])<=0) continue;
          const [ix,iy]=pos(k,l), x=(ix+.5)*w/W,y=(iy+.5)*h/H;
          if(pairs.some(p=>(p[0]-x)**2+(p[1]-y)**2<range*range)) continue;
          const a=apply(T,x,y);
          const near=Math.round((vertical?a[0]*W/w:a[1]*H/h)-.5);
          const at=Math.round((vertical?a[1]*H/h:a[0]*W/w)-.5);
          if(near<5 || near>=breadth-5 || at<13 || at>=length-13)continue;
          if(m.skinAI[idx(at-sign*9,near)]<155 || m.skinAI[idx(at+sign*9,near)]>115)continue;
          function peak(image,mid,cross) {
            const scores=[];
            for(let d=-8;d<=8;d++){
              let s=0;
              for(let j=cross-2;j<=cross+2;j++){
                const i=4*idx(mid+d-sign*3,j), q=4*idx(mid+d+sign*3,j);
                s+=image[i]-image[i+1]-image[q]+image[q+1];
              }
              scores.push(s/5);
            }
            const best=Math.max(...scores),n=scores.indexOf(best);
            if(best<13 || n<2 || n>14) return null;
            let y=0,total=0;
            for(let j=0;j<scores.length;j++)if(Math.abs(n-j)<=4) {
              const p=Math.max(0,scores[j]);
              y+=p*(mid+j-8);total+=p;
            } else if(scores[j]>.87*best) return null;
            return y/total+.5;
          }
          const origin=peak(m.reference,k,l),target=peak(m.sample,at,near);
          if(origin==null || target==null) continue;
          const h0=vertical?H:W, sc=(vertical?h:w)/h0;
          const axis=vertical?T[4]:T[0];
          const residual=((target*sc-(vertical?a[1]:a[0]))/axis-(origin-k-.5)*sc);
          if(Math.abs(residual)>range*.18)continue;
          found.push({x,y,l,residual});
          k+=9;
        }
      }
      for(const p of found){
        const near=found.filter(q=>Math.hypot(p.x-q.x,p.y-q.y)<range*.72 && Math.abs(p.residual-q.residual)<range*.05);
        if(new Set(near.map(q=>q.l)).size<5)continue;
        anchors.push({...p,vertical,value:median(near.map(q=>q.residual))});
      }
    }
    return anchors;
  }


  function subjectFit(r, orig, ai, W, H, opts, masks) {
    const s = r.stats, force = opts.force === true;
    if (!r.T || !masks?.orig || !masks.ai || !s || r.noop || Math.min(W,H)<150) return r;
    const [sx,sy] = s.scale;
    if (s.extra > (force?24:12) || Math.abs(sx-sy) > (force?7:3.5) ||
        Math.abs(s.rot) > (force?7:3) || Math.abs(s.shear) > (force?.045:.018) ||
        s.inliers < (force?6:8) || !r.T.every(Number.isFinite)) return r;
    const shrunk = Math.max(W,H)>1200;
    const scale=shrunk?2:1, w=Math.floor(W/scale), h=Math.floor(H/scale);
    const prep = px => {
      const g = blur121(toGray(px,W,H,opts.rgba),W,H);
      return shrunk ? half2(g,W,H).g : g;
    };
    const O=prep(orig), T=r.T.slice();
    T[2]/=scale; T[5]/=scale;
    const A=warpGray(prep(ai),w,h,T);
    const maskAt=(x,y,m)=> {
      if (x<0 || x>=w || y<0 || y>=h) return 0;
      return m[Math.floor(y*masks.h/h)*masks.w+Math.floor(x*masks.w/w)];
    };
    const subject=(x,y)=>{
      const q=apply(T,x,y);
      return Math.min(maskAt(x,y,masks.orig),maskAt(q[0],q[1],masks.ai));
    };
    const R=force?13:10, radius=8, pad=radius+2*R+2;
    const pts=pickPoints(O,w,h,46,radius,pad,pad,1.5e-5);
    const pairs=[];
    let eligible=0;
    for (const [x,y] of pts) {
      if (subject(x,y)<165) continue;
      eligible++;
      const m=matchPoint(O,A,w,h,x,y,x,y,R,R,radius);
      if (!m || m.score<(force?.74:.80) || m.gap<.025) continue;
      const u=Math.round(m.qx),v=Math.round(m.qy);
      const b=matchPoint(A,O,w,h,u,v,u,v,R,R,radius);
      if (!b || b.score<.7 || Math.hypot(m.qx-x+b.qx-u,m.qy-y+b.qy-v)>1.3) continue;
      pairs.push([x+.5,y+.5,m.qx-x,m.qy-y,m.score]);
    }
    if(pairs.length<(force?12:24) || pairs.length < eligible*(force?.16:.25)) return r;
    const span=i=>{const a=pairs.map(t=>t[i]);return Math.max(...a)-Math.min(...a);};
    if(span(0)<w*.17 || span(1)<h*.23) return r;

    const range=Math.max(w,h)*.071;
    function local(x,y,skip) {
      const samples=[];
      let support=0;
      for(const p of pairs) {
        if(skip!==undefined && tile(p)===skip) continue;
        const dx=(p[0]-x)/range,dy=(p[1]-y)/range,d2=dx*dx+dy*dy;
        if(d2>7) continue;
        const wt=Math.exp(-.5*d2)*p[4]*p[4];
        samples.push([dx,dy,p[2],p[3],wt]);
        support+=wt;
      }
      if(support<1 || samples.length<4) return [0,0];
      let u=0,v=0,a=0,b=0,c=0,d=0;
      for(let pass=0;pass<3;pass++) {
        let sum=.035,X=0,Y=0,XX=.15,XY=0,YY=.15,U=0,V=0,XU=0,YU=0,XV=0,YV=0;
        for(const [i,j,p,q,t] of samples){
          const e=p-u-a*i-b*j,f=q-v-c*i-d*j,wt=pass?t/(1+(e*e+f*f)/4):t;
          sum+=wt; X+=i*wt;Y+=j*wt;XX+=i*i*wt;XY+=i*j*wt;YY+=j*j*wt;
          U+=p*wt;V+=q*wt;XU+=i*p*wt;YU+=j*p*wt;XV+=i*q*wt;YV+=j*q*wt;
        }
        XX-=X*X/sum;XY-=X*Y/sum;YY-=Y*Y/sum;
        XU-=X*U/sum;YU-=Y*U/sum;XV-=X*V/sum;YV-=Y*V/sum;
        const det=XX*YY-XY*XY;
        if(det<1e-6) return [0,0];
        a=(XU*YY-YU*XY)/det;b=(YU*XX-XU*XY)/det;
        c=(XV*YY-YV*XY)/det;d=(YV*XX-XV*XY)/det;
        u=(U-a*X-b*Y)/sum;v=(V-c*X-d*Y)/sum;
      }
      const gain=Math.min(1,(support-1)/2, R/Math.max(.1,Math.hypot(u,v)));
      return [gain*u,gain*v];
    }
    function tile(p){return Math.floor(p[0]/range)+32*Math.floor(p[1]/range);}
    const kx=(opts.fullW||W)/w,ky=(opts.fullH||H)/h;
    const base=[],refined=[],raw=[];
    for(const p of pairs) {
      const [x,y,u,v]=p;
      const q=apply(T,x+u,y+v),[a,b]=local(x,y,tile(p));
      base.push(Math.hypot(u*kx,v*ky));
      raw.push(Math.hypot((q[0]-x)*kx,(q[1]-y)*ky));
      refined.push(Math.hypot((u-a)*kx,(v-b)*ky));
    }
    const p90=a=>a.slice().sort((a,b)=>a-b)[Math.floor(.9*a.length)];
    const before=median(raw),after=median(base),err=median(refined);
    if (after>=before*.6 || p90(base)>(force?10:7)*Math.max(kx,ky)) return r;
    const adjust=err<after*.91 && p90(refined)<p90(base)*1.03;
    const stats={...s,subject:{count:pairs.length,eligible,local:adjust,before:+before.toFixed(2),global:+after.toFixed(2),after:+(adjust?err:after).toFixed(2)}};
    const anchors=pairs.map(([x,y,dx,dy])=>{
      const [u,v]=apply(T,x+dx,y+dy);
      return [x*scale/W,y*scale/H,u*scale/W,v*scale/H];
    });
    const out={...r,ok:true,noop:false,stats,reason:'',anchors};
    if(!adjust) return out;
    const nx=Math.ceil(w/18)+1,ny=Math.ceil(h/18)+1;
    const u=new Float32Array(nx*ny),v=new Float32Array(nx*ny);
    const edges=skinBoundaries(masks,T,w,h,pairs,range);
    stats.subject.edges=edges.length;
    for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){
      const x=w*i/(nx-1),y=h*j/(ny-1);
      if(Math.min(x,y,w-x,h-y)<pad*.5) continue;
      let [du,dv]=subject(x,y)>=70?local(x,y):[0,0];
      if(edges.length) {
        let sx=0,sy=0,wx=0,wy=0;
        for(const e of edges) {
          const r2=((x-e.x)**2+(y-e.y)**2)/(range*range);
          if(r2>1)continue;
          const wt=(1-r2)**3;
          if(e.vertical){sy+=e.value*wt;wy+=wt;}
          else {sx+=e.value*wt;wx+=wt;}
        }
        if(wx>0)du+=Math.min(1,wx/3)*(sx/wx-du);
        if(wy>0)dv+=Math.min(1,wy/3)*(sy/wy-dv);
      }
      u[j*nx+i]=(T[0]*du+T[1]*dv)/w;
      v[j*nx+i]=(T[3]*du+T[4]*dv)/h;
    }

    for(const grid of [u,v]) for(let pass=0;pass<2;pass++) {
      const src=grid.slice();
      for(let j=1;j<ny-1;j++) for(let i=1;i<nx-1;i++){
        const n=j*nx+i;
        grid[n]=.5*src[n]+.125*(src[n-1]+src[n+1]+src[n-nx]+src[n+nx]);
      }
    }
    out.field={w:nx,h:ny,u,v};
    return out;
  }
  function relax(r,opts) {
    if (r.ok || !r.T || !r.T.every(Number.isFinite)) return r;
    const s=r.stats;
    const trusted=s.similar>=.42 || s.struct>=.25 ||
      (s.inliers>=9 && s.spread>=.18 && s.afterLv<=.62 && s.inliers/s.matches>=.28);
    const cap=Math.max(opts.fullW||r.w,opts.fullH||r.h);
    if (!trusted || s.afterLv>1 || s.after>=s.before || s.inliers<6 ||
        s.extra>24 || Math.abs(s.rot)>8 || Math.abs(s.shear)>.07 ||
        Math.hypot(...s.shift)>.17*cap || s.gap>.24*cap) return r;
    return {...r,ok:true,noop:false,reason:''};
  }



  function edgeSampler({T,w,h,field,rates},W,H) {
    const m=fullMatrix(T,w,h,W,H);
    function axis(size,cross,a,b,c,side) {
      const last=size-1;
      const lo=(a+b)*.5+c-.5;
      const hi=lo+b*(cross-1);
      const start=Math.max(0,-Math.min(lo,hi));
      const end=Math.max(0,Math.max(lo,hi)+(a-1)*last);


      const limit=(gap,i)=>Math.max(.78,Math.min(a-3*gap/size,
        Math.max(rates?.[i]??.8,1-Math.max(.028,4.3*gap/size))));
      const left=limit(start,side),right=limit(end,side+1);
      const blend=(gap,rate)=>Math.min(.13*gap,.23*(1-rate)*last);
      const l=blend(start,left),r=blend(end,right);
      const extent=(gap,s,k)=>gap>0?Math.ceil((gap+k)/Math.max(.001,a-s))+3:0;
      const band=Math.min(size,Math.max(extent(start,left,l),extent(end,right,r)));
      const join=(delta,k)=>delta<=-k ? 0 : delta>=k ? delta : (delta+k)*(delta+k)/(4*k);
      function bound(q,x) {
        const low=left*x,high=last-right*(last-x);
        if(start>0 && q<low+l) q=low+join(q-low,l);
        if(end>0 && q>high-r) q=high-join(high-q,r);
        return Math.max(0,Math.min(last,q));
      }
      return {bound,band};
    }
    const X=axis(W,H,m[0],m[1],m[2],0),Y=axis(H,W,m[4],m[3],m[5],2);
    const mapX=(x,y)=>X.bound(m[0]*(x+.5)+m[1]*(y+.5)+m[2]-.5,x);
    const mapY=(x,y)=>Y.bound(m[3]*(x+.5)+m[4]*(y+.5)+m[5]-.5,y);
    function point(x,y,out,i) {
      const xc=x+.5,yc=y+.5;
      let u=m[0]*xc+m[1]*yc+m[2]-.5, v=m[3]*xc+m[4]*yc+m[5]-.5;
      if(field) {
        const a=xc*(field.w-1)/W,b=yc*(field.h-1)/H,dx=a-(a|0),dy=b-(b|0);
        const p=(b|0)*field.w+(a|0),q=p+field.w,U=field.u,V=field.v;
        u+=W*((U[p]*(1-dx)+U[p+1]*dx)*(1-dy)+(U[q]*(1-dx)+U[q+1]*dx)*dy);
        v+=H*((V[p]*(1-dx)+V[p+1]*dx)*(1-dy)+(V[q]*(1-dx)+V[q+1]*dx)*dy);
      }
      out[i]=X.bound(u,x); out[i+1]=Y.bound(v,y);
    }
    return {point,mapX,mapY,m,bx:X.band,by:Y.band};
  }


  function limitField(f,w,h) {
    const {u,v}=f;
    for (const grid of [u,v]) {
      const perPixel=.065/(grid===u?w:h);
      const dx=perPixel*w/(f.w-1),dy=perPixel*h/(f.h-1);


      for(let pass=0;pass<2;pass++) {
        const step=pass?-1:1;
        for(let j=0;j<f.h;j++) for(let i=0;i<f.w;i++) {
          const k=pass?grid.length-1-j*f.w-i:j*f.w+i;
          let mag=Math.abs(grid[k]);
          if(i)mag=Math.min(mag,grid[k-step]*grid[k]<0?dx*.5:Math.abs(grid[k-step])+dx);
          if(j)mag=Math.min(mag,grid[k-step*f.w]*grid[k]<0?dy*.5:Math.abs(grid[k-step*f.w])+dy);
          grid[k]=Math.sign(grid[k])*mag;
        }
      }
    }
  }


  function reviewGeometry(r,geometry,W,H,fullW,fullH) {
    if (!r.anchors?.length) return true;
    const {w,h}=geometry;
    const scale=Math.max(fullW/w,fullH/h);
    const measure=()=>{
      const {point}=edgeSampler(geometry,W,H);
      const dist=[],q=[0,0];
      for (const [x,y,u,v] of r.anchors) {
        point(x*W-.5,y*H-.5,q,0);
        dist.push(Math.hypot(((q[0]+.5)/W-u)*fullW, ((q[1]+.5)/H-v)*fullH));
      }
      dist.sort((a,b)=>a-b);
      const at=p=>+dist[Math.ceil(p*dist.length)-1].toFixed(2);
      return {median:at(.5),p90:at(.9),p95:at(.95)};
    };
    if (geometry.field) limitField(geometry.field,w,h);
    const rates=geometry.rates=[.78,.78,.78,.78];
    const best=measure();
    if(r.stats.gap>0) {
      for(let i=0;i<4;i++) {
        for (const rate of [.972,.95,.92,.89,.86,.84,.82,.80,.79,.78]) {
          rates[i]=rate;
          const m=measure();
          if(m.median<=best.median+Math.min(.15*scale,.05*best.median) && m.p90<=best.p90+.35*scale &&
             m.p95<=best.p95+.7*scale) break;
        }
      }
    }
    const final=measure(),stats=r.stats.subject||r.stats;
    stats.after=final.median;
    stats.p90=final.p90;
    return final.median < stats.before && Number.isFinite(final.p95);
  }
  return { fit, fullMatrix, canvasTransform, apply, subjectFit, relax, edgeSampler, reviewGeometry };
});
