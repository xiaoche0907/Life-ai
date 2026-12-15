












'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RawDevelop = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const m3 = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
  const mv3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    if (!det) throw new Error('矩阵不可逆');
    return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
  }
  const SRGB_Y = [0.2126729, 0.7151522, 0.0721750];
  const camMat = (meta) => { const rc = (meta && meta.rgbCam) || [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; return [rc[0][0], rc[0][1], rc[0][2], rc[1][0], rc[1][1], rc[1][2], rc[2][0], rc[2][1], rc[2][2]]; };





  const T_MIN = 1700, T_MAX = 14000, TINT_K = 1 / 3000;
  function xyOfT(T) {
    T = Math.max(1667, Math.min(25000, T));
    const t1 = 1e3 / T, t2 = t1 * t1, t3 = t2 * t1;
    const x = T <= 4000 ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t1 + 0.179910 : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t1 + 0.240390;
    const x2 = x * x, x3 = x2 * x;
    const y = T <= 2222 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683 : T <= 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867 : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
    return [x, y];
  }
  const uvOfXy = (x, y) => { const d = -2 * x + 12 * y + 3; return [4 * x / d, 6 * y / d]; };
  const xyOfUv = (u, v) => { const d = 2 * u - 8 * v + 4; return [3 * u / d, 2 * v / d]; };
  const locus = (T) => { const [x, y] = xyOfT(T); return uvOfXy(x, y); };

  function frame(T) {
    const m = 1e6 / T, a = locus(1e6 / (m - 0.5)), b = locus(1e6 / (m + 0.5));
    let tu = a[0] - b[0], tv = a[1] - b[1]; const l = Math.hypot(tu, tv) || 1; tu /= l; tv /= l;
    let nu = -tv, nv = tu; if (nv < 0) { nu = -nu; nv = -nv; }
    return { t: [tu, tv], n: [nu, nv] };
  }
  function camXyz3(meta) { const c = meta.camXyz; return [c[0][0], c[0][1], c[0][2], c[1][0], c[1][1], c[1][2], c[2][0], c[2][1], c[2][2]]; }

  function physMul(T, tint, meta) {
    const L = locus(T), f = frame(T), k = (tint || 0) * TINT_K;
    const [x, y] = xyOfUv(L[0] + f.n[0] * k, L[1] + f.n[1] * k);
    const cam = mv3(camXyz3(meta), [x / y, 1, (1 - x - y) / y]);
    return [cam[1] / cam[0], 1, cam[1] / cam[2]];
  }
  function tintAt(uv, T) { const L = locus(T), f = frame(T); return ((uv[0] - L[0]) * f.n[0] + (uv[1] - L[1]) * f.n[1]) / TINT_K; }
  function physTT(mul, meta) {
    const xyz = mv3(inv3(camXyz3(meta)), [1 / mul[0], 1 / mul[1], 1 / mul[2]]), s = xyz[0] + xyz[1] + xyz[2];
    const uv = uvOfXy(xyz[0] / s, xyz[1] / s);

    const g = (m) => { const T = 1e6 / m, L = locus(T), fr = frame(T); return (uv[0] - L[0]) * fr.t[0] + (uv[1] - L[1]) * fr.t[1]; };
    let lo = 1e6 / 25000, hi = 1e6 / 1667, glo = g(lo);
    if (glo * g(hi) > 0) { const T = Math.abs(g(lo)) < Math.abs(g(hi)) ? 25000 : 1667; return { temp: T, tint: tintAt(uv, T) }; }
    for (let i = 0; i < 64; i++) { const mid = (lo + hi) / 2, gm = g(mid); if (gm * glo > 0) { lo = mid; glo = gm; } else hi = mid; }
    const T = 1e6 / ((lo + hi) / 2);
    return { temp: T, tint: tintAt(uv, T) };
  }









  const CAL_TINT = 100, CAL_TINT_MAX = 50;
  const WB_CAL_CAM = { 'sony|ilce-7rm5': { m0: 60, step: 10,
    r: [1.25235, 1.23337, 1.21238, 1.17699, 1.12992, 1.08062, 1.03863, 1.00612, 0.97964, 0.9559, 0.93228, 0.90691, 0.87971, 0.85156, 0.82362, 0.79634, 0.76919, 0.7414, 0.71305, 0.68431, 0.65633, 0.62876, 0.60145, 0.57424, 0.54716, 0.52038, 0.49393, 0.46763, 0.44128, 0.41479, 0.38837, 0.36262, 0.33871, 0.31734, 0.29862, 0.28263, 0.26944, 0.25915, 0.25143, 0.24587, 0.24211, 0.23967, 0.23811, 0.23704, 0.23604, 0.23472, 0.23267, 0.22951, 0.22483, 0.21824, 0.20935, 0.19778, 0.18313, 0.16502, 0.14424, 0.14246, 0.13828, 0.13229, 0.12506, 0.11715, 0.10916, 0.10165, 0.09519, 0.09038, 0.08777, 0.08763, 0.08762],
    b: [0.05296, 0.07952, 0.108, 0.14861, 0.19931, 0.25323, 0.30306, 0.34644, 0.38538, 0.42186, 0.45721, 0.49219, 0.52675, 0.56064, 0.59377, 0.62653, 0.65941, 0.69289, 0.72694, 0.76137, 0.79533, 0.82829, 0.86045, 0.89218, 0.92393, 0.95619, 0.98935, 1.02325, 1.05737, 1.09111, 1.12388, 1.15476, 1.18255, 1.20661, 1.22714, 1.24437, 1.25849, 1.26972, 1.27841, 1.28495, 1.28988, 1.2934, 1.29585, 1.2976, 1.29905, 1.30057, 1.30254, 1.30536, 1.30941, 1.31506, 1.32272, 1.33275, 1.34557, 1.36155, 1.37998, 1.38447, 1.39125, 1.39972, 1.40926, 1.41926, 1.4291, 1.43816, 1.44584, 1.45151, 1.45456, 1.45473, 1.45474] } };
  const WB_CAL_GEN = { m0: 60, step: 10,
    dm: [-20, -19.88, -18.82, -13.72, -5.89, 1.96, 7.38, 9.87, 10.38, 9.79, 8.75, 7.7, 6.71, 5.68, 4.44, 2.99, 1.47, 0.09, -1.14, -2.26, -3.56, -4.97, -6.43, -7.87, -9.27, -10.66, -12.04, -13.4, -14.69, -15.92, -17.16, -18.6, -20.63, -23.48, -27.19, -31.8, -37.33, -43.83, -51.2, -59.29, -68, -77.15, -86.61, -96.23, -105.88, -115.43, -124.73, -133.66, -142.07, -149.82, -156.78, -162.81, -167.76, -171.49, -174.23, -183.58, -192.09, -199.97, -207.4, -214.59, -221.75, -229.07, -236.77, -245.05, -254.12, -264.07, -274.06],
    t: [10.41, 10.37, 10.28, 9.23, 7.53, 6.04, 5.52, 5.97, 6.98, 8.17, 9.25, 9.97, 10.31, 10.4, 10.42, 10.51, 10.64, 10.74, 10.82, 10.87, 10.87, 10.79, 10.64, 10.44, 10.28, 10.22, 10.31, 10.49, 10.68, 10.79, 10.81, 10.72, 10.56, 10.36, 10.14, 9.94, 9.77, 9.66, 9.6, 9.58, 9.61, 9.66, 9.7, 9.74, 9.76, 9.75, 9.71, 9.62, 9.49, 9.31, 9.06, 8.76, 8.4, 7.98, 7.54, 7.71, 7.85, 7.96, 8.03, 8.08, 8.11, 8.13, 8.14, 8.14, 8.14, 8.14, 8.14] };
  const tabAt = (tab, arr, M) => { const x = (M - tab.m0) / tab.step, n = arr.length - 1; if (x <= 0) return arr[0] + (arr[1] - arr[0]) * x; if (x >= n) return arr[n] + (arr[n] - arr[n - 1]) * (x - n); const i = Math.floor(x), f = x - i; return arr[i] + (arr[i + 1] - arr[i]) * f; };
  const camKey = (meta) => (String((meta && meta.make) || '') + '|' + String((meta && meta.model) || '')).toLowerCase();

  function curveLn(T, meta) {
    const M = 1e6 / T, cam = meta && !meta.display ? WB_CAL_CAM[camKey(meta)] : null;
    if (cam) return [tabAt(cam, cam.r, M), tabAt(cam, cam.b, M)];
    const G = WB_CAL_GEN, m = G ? physMul(1e6 / (M + tabAt(G, G.dm, M)), tabAt(G, G.t, M), meta) : physMul(T, 0, meta);
    return [Math.log(m[0]), Math.log(m[2])];
  }
  const wbCam = (meta) => !!(meta && !meta.display && WB_CAL_CAM[camKey(meta)]);
  function mulFromTT(T, tint, meta) {
    const L = curveLn(T, meta), f = Math.max(0.05, 1 + (tint || 0) / CAL_TINT);
    return [Math.exp(L[0]) * f, 1, Math.exp(L[1]) * f];
  }
  function ttFromMul(mul, meta) {
    const lr = Math.log(mul[0] / mul[1]), lb = Math.log(mul[2] / mul[1]), d = lr - lb;

    const g = (M) => { const L = curveLn(1e6 / M, meta); return d - (L[0] - L[1]); };
    let lo = 25, hi = 667;
    if (g(lo) > 0) hi = lo; else if (g(hi) < 0) lo = hi;
    else for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (g(m) > 0) hi = m; else lo = m; }
    const T = 1e6 / ((lo + hi) / 2), L = curveLn(T, meta), e = (lr - L[0] + lb - L[1]) / 2;
    return { temp: T, tint: CAL_TINT * (Math.exp(e) - 1) };
  }
  function asShotMul(meta) {
    const c = meta.camMul || [], p = meta.preMul || [];
    if (c[0] > 0 && c[1] > 0 && c[2] > 0) return [c[0] / c[1], 1, c[2] / c[1]];
    if (p[0] > 0 && p[1] > 0 && p[2] > 0) return [p[0] / p[1], 1, p[2] / p[1]];
    return [1, 1, 1];
  }


  const WB_PRESETS = { daylight: { lab: '日光', temp: 5238, tint: 0.6 }, cloudy: { lab: '阴天', temp: 6094, tint: 1.2 }, tungsten: { lab: '钨丝灯', temp: 2711, tint: 0.2 }, flash: { lab: '闪光灯', temp: 6533, tint: 0.8 },
    shade: { lab: '阴影', temp: 7704, tint: 1.5 }, fluor: { lab: '冷白色荧光灯', temp: 3968, tint: 10.4 }, fluorD: { lab: '日光白色荧光灯', temp: 5237, tint: -0.6 }, fluorDL: { lab: '日光荧光灯', temp: 6098, tint: 2.2 }, fluorW: { lab: '暖白色荧光灯', temp: 2981, tint: 7.6 } };
  const WB_MODES = ['shot', 'auto', 'daylight', 'cloudy', 'tungsten', 'flash', 'shade', 'fluor', 'fluorD', 'fluorDL', 'fluorW', 'custom'];



  const CURVES = ['std', 'hi', 'shadow', 'linear'];
  const COLORS = ['prof', 'std'];
  const LV0 = [0, 255, 0.5, 0, 255];
  const CV0 = [[0, 0], [255, 255]];
  const CHS = ['rgb', 'r', 'g', 'b'], CCHS = ['rgb', 'luma', 'r', 'g', 'b'];


  const CE_BANDS = [{ id: 'red', lab: '红', hue: 0, css: '#e5484d' }, { id: 'orange', lab: '橙', hue: 30, css: '#f08c28' }, { id: 'yellow', lab: '黄', hue: 60, css: '#f2d22b' }, { id: 'green', lab: '绿', hue: 120, css: '#46a758' },
    { id: 'cyan', lab: '青', hue: 180, css: '#14a8b8' }, { id: 'blue', lab: '蓝', hue: 240, css: '#3e63dd' }, { id: 'purple', lab: '紫', hue: 270, css: '#8e4ec6' }, { id: 'magenta', lab: '洋红', hue: 300, css: '#d6409f' }];
  const CE_HMAX = 30;
  const clampN = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function zeroDev() {
    return { curve: 'std', color: 'prof', wb: { mode: 'shot', temp: null, tint: null }, ev: 0, contrast: 0, bright: 0, sat: 0, hl: 0, sh: 0, white: 0, black: 0, vg: 0,
      levels: { rgb: LV0.slice(), r: LV0.slice(), g: LV0.slice(), b: LV0.slice() }, curves: { rgb: clone(CV0), luma: clone(CV0), r: clone(CV0), g: clone(CV0), b: clone(CV0) },
      ce: CE_BANDS.map(() => [0, 0, 0]) };
  }
  function normLv(a) {
    a = Array.isArray(a) ? a : LV0;
    const ib = clampN(a[0], 0, 253, 0); let iw = clampN(a[1], 2, 255, 255);
    if (iw - ib < 2) iw = Math.min(255, ib + 2);

    let m = Number(a[2]); if (!Number.isFinite(m)) m = 0.5; else if (m >= 1) m = Math.pow(0.5, m);
    return [r2(ib), r2(iw), r3(clampN(m, 0.02, 0.98, 0.5)), r2(clampN(a[3], 0, 255, 0)), r2(clampN(a[4], 0, 255, 255))];
  }
  function normCv(a) {
    if (!Array.isArray(a)) return clone(CV0);
    const pts = a.filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))).map((p) => [r2(clampN(p[0], 0, 255, 0)), r2(clampN(p[1], 0, 255, 0))]).sort((p, q) => p[0] - q[0]);
    const out = [];
    for (const p of pts) if (!out.length || p[0] - out[out.length - 1][0] >= 1) out.push(p);
    if (out.length < 2) return clone(CV0);
    return out.slice(0, 16);
  }
  function normDev(d) {
    d = d && typeof d === 'object' ? d : {};
    const o = zeroDev();
    o.curve = CURVES.includes(d.curve) ? d.curve : 'std';

    const col = d.color === 'c1' ? 'prof' : d.color;
    o.color = COLORS.includes(col) ? col : 'prof';
    const wb = d.wb || {};
    o.wb.mode = WB_MODES.includes(wb.mode) ? wb.mode : 'shot';
    if (o.wb.mode !== 'shot') { o.wb.temp = Math.round(clampN(wb.temp, T_MIN, T_MAX, 5500)); o.wb.tint = r2(clampN(wb.tint, -CAL_TINT_MAX, CAL_TINT_MAX, 0)); }
    o.ev = r2(clampN(d.ev, -4, 4, 0));
    o.contrast = Math.round(clampN(d.contrast, -50, 50, 0)); o.bright = Math.round(clampN(d.bright, -50, 50, 0)); o.sat = Math.round(clampN(d.sat, -100, 100, 0));
    for (const k of ['hl', 'sh', 'white', 'black']) o[k] = Math.round(clampN(d[k], -100, 100, 0));
    o.vg = r2(clampN(d.vg, -4, 4, 0));
    const lv = d.levels || {}, cv = d.curves || {};
    for (const c of CHS) o.levels[c] = normLv(lv[c]);
    for (const c of CCHS) o.curves[c] = normCv(cv[c]);
    const ce = Array.isArray(d.ce) ? d.ce : [];
    o.ce = CE_BANDS.map((_, i) => { const t = Array.isArray(ce[i]) ? ce[i] : []; return [Math.round(clampN(t[0], -CE_HMAX, CE_HMAX, 0)), Math.round(clampN(t[1], -100, 100, 0)), Math.round(clampN(t[2], -100, 100, 0))]; });
    return o;
  }
  const lvIsId = (a) => a[0] === 0 && a[1] === 255 && a[2] === 0.5 && a[3] === 0 && a[4] === 255;
  const cvIsId = (a) => a.every((p) => p[0] === p[1]);
  const ceIsZero = (ce) => ce.every((t) => !t[0] && !t[1] && !t[2]);
  function devIsDefault(d) {
    const q = normDev(d);
    return q.curve === 'std' && q.color === 'prof' && q.wb.mode === 'shot' && !q.ev && !q.contrast && !q.bright && !q.sat && !q.hl && !q.sh && !q.white && !q.black && !q.vg
      && CHS.every((c) => lvIsId(q.levels[c])) && CCHS.every((c) => cvIsId(q.curves[c])) && ceIsZero(q.ce);
  }
  const devKey = (d) => JSON.stringify(normDev(d));



  function monoSpline(pts) {
    const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const d = new Array(n - 1), m = new Array(n);
    for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }



  const BASE_EV = 0;
  const MID = 0.18, LOG2_MID = Math.log2(MID);
  const FILM = {
    std: [[-10, 0], [-8, 0.021], [-6, 0.030], [-5, 0.039], [-4, 0.052], [-3, 0.075], [-2, 0.115], [-1.5, 0.146], [-1, 0.19], [-0.5, 0.251], [0, 0.353], [0.5, 0.481], [1, 0.645], [1.5, 0.813], [2, 0.95], [2.4, 0.996], [2.8, 1]],
  };
  const FILM_FN = {}; for (const k in FILM) FILM_FN[k] = monoSpline(FILM[k]);


  function baseCurve(kind, x) {
    if (!(x > 0)) return 0;
    const t = Math.log2(x / MID);
    if (kind === 'linear') {
      const L = C1.fcLin, i = (t - C1.fcLinT0) / C1.fcLinTs;
      if (i <= 0) return L[0];
      if (i >= L.length - 1) return Math.min(1, L[L.length - 1] * Math.pow(2, C1.fcLinSlope * (t - (C1.fcLinT0 + C1.fcLinTs * (L.length - 1)))));
      const k = i | 0; return L[k] + (L[k + 1] - L[k]) * (i - k);
    }
    const s = FILM_FN.std(t);
    if (kind === 'hi') return clamp01(s + tbl65(C1.fcHi, s));
    if (kind === 'shadow') return clamp01(s + tbl65(C1.fcShadow, s));
    return s;
  }
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function tbl65(T, x) { const t = (x < 0 ? 0 : x > 1 ? 1 : x) * 64, i = t >= 64 ? 63 : t | 0; return T[i] + (T[i + 1] - T[i]) * (t - i); }

  function briF(b, v) {
    if (!b) return v;
    const a = Math.abs(b), T25 = b > 0 ? C1.bri25 : C1.briM25, T50 = b > 0 ? C1.bri50 : C1.briM50;
    const d = a <= 25 ? tbl65(T25, v) * a / 25 : tbl65(T25, v) + (tbl65(T50, v) - tbl65(T25, v)) * (a - 25) / 25;
    return v + d;
  }
  function conF(c, v) { return c ? v + tbl65(c > 0 ? C1.conP : C1.conN, v) * Math.abs(c) / 50 : v; }



  function midF(m, x) {
    if (m === 0.5) return x;
    if (m < 0.5) return Math.pow(x, Math.log(0.5) / Math.log(m));
    return x / ((1 / (1 - m) - 2) * (1 - x) + 1);
  }
  function levels(a, u) {
    const x = Math.max(0, Math.min(1, (u * 255 - a[0]) / (a[1] - a[0])));
    return (a[3] + (a[4] - a[3]) * midF(a[2], x)) / 255;
  }

  function cvSpline(pts) {
    const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    if (n === 2) return (x) => (x <= xs[0] ? ys[0] : x >= xs[1] ? ys[1] : ys[0] + (ys[1] - ys[0]) * (x - xs[0]) / (xs[1] - xs[0]));
    if (n === 3) {
      const [x0, x1, x2] = xs, [y0, y1, y2] = ys;
      return (x) => { if (x <= x0) return y0; if (x >= x2) return y2; return y0 * (x - x1) * (x - x2) / ((x0 - x1) * (x0 - x2)) + y1 * (x - x0) * (x - x2) / ((x1 - x0) * (x1 - x2)) + y2 * (x - x0) * (x - x1) / ((x2 - x0) * (x2 - x1)); };
    }

    const h = [], d = []; for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
    const A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
    A[0][0] = h[1]; A[0][1] = -(h[0] + h[1]); A[0][2] = h[0];
    for (let i = 1; i < n - 1; i++) { A[i][i - 1] = h[i - 1]; A[i][i] = 2 * (h[i - 1] + h[i]); A[i][i + 1] = h[i]; A[i][n] = 6 * (d[i] - d[i - 1]); }
    A[n - 1][n - 3] = h[n - 2]; A[n - 1][n - 2] = -(h[n - 3] + h[n - 2]); A[n - 1][n - 1] = h[n - 3];
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < n; r++) if (r !== c && A[c][c]) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
    }
    const M = A.map((row, i) => (row[i] ? row[n] / row[i] : 0));
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
      const a = xs[i + 1] - x, b = x - xs[i], hh = h[i];
      return (M[i] * a * a * a + M[i + 1] * b * b * b) / (6 * hh) + (ys[i] / hh - M[i] * hh / 6) * a + (ys[i + 1] / hh - M[i + 1] * hh / 6) * b;
    };
  }
  const cvFn = (pts) => { const f = cvSpline(pts.map((p) => [p[0] / 255, p[1] / 255])); return (v) => Math.max(0, Math.min(1, f(Math.max(0, Math.min(1, v))))); };





  const C1 = {"expKn":[-8,-6,-4,-3,-2,-1.5,-1,-0.5,0,0.5,1,1.5,2,3],
    "expV":[0.88,1.66,1.28,1.11,1.25,1.25,0.85,0.67,0.76,0.73,0.61,0.56,0.4,0.4],
    "conP":[0,-0.0048,-0.0114,-0.0187,-0.0328,-0.045,-0.0565,-0.0684,-0.0782,-0.086,-0.092,-0.0975,-0.1024,-0.1068,-0.1103,-0.112,-0.1115,-0.1093,-0.1053,-0.0999,-0.0924,-0.082,-0.0688,-0.0525,-0.0336,-0.0128,0.0089,0.0301,0.0497,0.0675,0.0839,0.0986,0.1117,0.123,0.1329,0.1416,0.1491,0.1553,0.1603,0.164,0.1665,0.1678,0.168,0.1671,0.1653,0.1625,0.1589,0.1545,0.1494,0.1437,0.1375,0.1307,0.1234,0.1156,0.1072,0.0982,0.0887,0.0788,0.0683,0.0575,0.0464,0.0351,0.0236,0.0119,0],
    "conN":[0,0.0015,0.0031,0.006,0.0104,0.0147,0.0187,0.0224,0.0255,0.0276,0.0289,0.0305,0.0322,0.0338,0.035,0.0355,0.0354,0.0348,0.0337,0.032,0.0298,0.0267,0.0224,0.0171,0.0108,0.004,-0.0031,-0.0102,-0.0168,-0.0229,-0.0285,-0.0336,-0.0381,-0.042,-0.0455,-0.0485,-0.0511,-0.0533,-0.055,-0.0563,-0.0572,-0.0576,-0.0577,-0.0574,-0.0567,-0.0557,-0.0544,-0.0528,-0.051,-0.049,-0.0467,-0.0443,-0.0417,-0.039,-0.0361,-0.033,-0.0298,-0.0264,-0.023,-0.0194,-0.0157,-0.0119,-0.008,-0.004,0],
    "bri25":[0,0.0034,0.0106,0.0214,0.0346,0.0467,0.0569,0.0661,0.0741,0.0813,0.0874,0.0933,0.0992,0.1048,0.11,0.1148,0.1193,0.1234,0.1269,0.1304,0.1337,0.1365,0.1387,0.1404,0.1418,0.1428,0.1435,0.144,0.1442,0.1441,0.1438,0.1431,0.1423,0.1413,0.1399,0.1383,0.1364,0.1342,0.1317,0.129,0.1261,0.1229,0.1195,0.1159,0.112,0.1079,0.1037,0.0993,0.0947,0.09,0.0851,0.0801,0.0749,0.0695,0.064,0.0584,0.0525,0.0465,0.0402,0.0338,0.0273,0.0206,0.0137,0.0066,0],
    "bri50":[0,0.0098,0.0318,0.0592,0.0915,0.1191,0.1415,0.1616,0.1779,0.1913,0.2027,0.2152,0.2258,0.2367,0.2471,0.254,0.2594,0.2646,0.2698,0.2746,0.2783,0.2809,0.2823,0.2828,0.2826,0.2818,0.2807,0.2792,0.277,0.2743,0.271,0.2675,0.2638,0.2599,0.2556,0.2508,0.2455,0.2399,0.2338,0.2273,0.2205,0.2134,0.2061,0.1985,0.1907,0.1827,0.1744,0.166,0.1575,0.1488,0.14,0.1311,0.122,0.1127,0.1033,0.0937,0.0839,0.0739,0.0638,0.0535,0.0431,0.0327,0.0222,0.0117,0],
    "briM25":[0,-0.0027,-0.0066,-0.0112,-0.0204,-0.0278,-0.0339,-0.0406,-0.0472,-0.0534,-0.0589,-0.0639,-0.0692,-0.0744,-0.0795,-0.0844,-0.0892,-0.0938,-0.0981,-0.1023,-0.1063,-0.1101,-0.1138,-0.1172,-0.1204,-0.1234,-0.1263,-0.1289,-0.1314,-0.1338,-0.1359,-0.1378,-0.1395,-0.141,-0.1422,-0.1432,-0.1438,-0.1443,-0.1443,-0.1441,-0.1435,-0.1426,-0.1414,-0.1398,-0.1378,-0.1355,-0.1328,-0.1296,-0.1261,-0.1222,-0.1178,-0.113,-0.1078,-0.1021,-0.0959,-0.0892,-0.0819,-0.0739,-0.0653,-0.0561,-0.0462,-0.0358,-0.0247,-0.0131,0],
    "briM50":[0,-0.0048,-0.0114,-0.0174,-0.0298,-0.0423,-0.0544,-0.0658,-0.0758,-0.0853,-0.0945,-0.1037,-0.1134,-0.123,-0.1321,-0.1409,-0.1496,-0.158,-0.1662,-0.1741,-0.1818,-0.1893,-0.1967,-0.2038,-0.2107,-0.2173,-0.2237,-0.2299,-0.2358,-0.2414,-0.2466,-0.2516,-0.2563,-0.2607,-0.2649,-0.2687,-0.2721,-0.275,-0.2775,-0.2795,-0.281,-0.2819,-0.2823,-0.2819,-0.2809,-0.2792,-0.2767,-0.2734,-0.2692,-0.2642,-0.2582,-0.2511,-0.2429,-0.2334,-0.2226,-0.2102,-0.1961,-0.1802,-0.162,-0.1418,-0.1193,-0.0946,-0.0679,-0.0393,0],
    "fcHi":[0,-0.0008,-0.0017,-0.0032,-0.0057,-0.0078,-0.0102,-0.0121,-0.0134,-0.0142,-0.0146,-0.0148,-0.0152,-0.0156,-0.016,-0.0162,-0.0162,-0.016,-0.0158,-0.0155,-0.0151,-0.0146,-0.0139,-0.0131,-0.0122,-0.0112,-0.0101,-0.009,-0.0079,-0.0067,-0.0055,-0.0042,-0.0029,-0.0015,-0.0001,0.0014,0.003,0.0047,0.0065,0.0083,0.0101,0.0119,0.0138,0.0156,0.0173,0.0188,0.0202,0.0213,0.0223,0.023,0.0234,0.0236,0.0235,0.023,0.0222,0.021,0.0195,0.0177,0.0157,0.0135,0.0112,0.0087,0.0061,0.0034,0],
    "fcShadow":[0,0.0014,0.0029,0.0056,0.01,0.0142,0.0178,0.0204,0.0219,0.0227,0.0231,0.0237,0.0245,0.0251,0.0256,0.0257,0.0256,0.0254,0.0249,0.0242,0.0233,0.0222,0.0208,0.0192,0.0174,0.0156,0.0137,0.0118,0.01,0.0081,0.0063,0.0045,0.0029,0.0014,0.0002,-0.0009,-0.0018,-0.0024,-0.0028,-0.003,-0.003,-0.0028,-0.0025,-0.0021,-0.0016,-0.0011,-0.0006,-0.0001,0.0004,0.0008,0.0011,0.0014,0.0016,0.0016,0.0016,0.0015,0.0013,0.001,0.0008,0.0006,0.0004,0.0003,0.0002,0.0001,0],
    "fcLinT0":-12,
    "fcLinTs":0.25,
    "fcLin":[0,0,0,0,0,0,0,0,0,0.0023,0.0047,0.0071,0.0095,0.0118,0.0139,0.0158,0.0173,0.0186,0.0196,0.0203,0.021,0.0216,0.0223,0.0232,0.0243,0.0257,0.0272,0.029,0.0309,0.0328,0.0349,0.037,0.0388,0.0409,0.0432,0.0464,0.0504,0.0554,0.0611,0.0671,0.074,0.0825,0.0934,0.1076,0.1258,0.1462,0.171,0.2026,0.2364,0.2691,0.3047,0.3483,0.4003,0.4619,0.5348,0.6301,0.7541],
    "fcLinSlope":0.9138,
    "hdrE0":-9,
    "hdrEs":0.25,
    "hdrAlpha":0.7,
    "hdr_hlP50":[0,0,0,0,0,0,0,0,0,0,0,0,0.0001,0.0002,0.0004,0.0006,0.0007,0.0009,0.0011,0.0013,0.0014,0.0015,0.0016,0.0016,0.0016,0.0017,0.0018,0.0019,0.002,0.0021,0.0024,0.0029,0.0034,0.004,0.0051,0.0081,0.0144,0.0257,0.0439,0.0693,0.0972,0.1206,0.1369,0.147,0.1517,0.1527,0.1527,0.1527,0.1527,0.1527],
    "hdr_hlP100":[0,0.0001,0.0003,0.0004,0.0003,0.0001,0,0.0003,0.0007,0.0012,0.0014,0.0013,0.0011,0.0011,0.0012,0.0016,0.0019,0.0021,0.0023,0.0026,0.0029,0.0031,0.0032,0.0032,0.0033,0.0034,0.0037,0.0039,0.004,0.0042,0.0047,0.0058,0.0069,0.008,0.0103,0.0164,0.0291,0.052,0.0902,0.1445,0.2051,0.2573,0.2936,0.3141,0.3222,0.3238,0.3238,0.3238,0.3238,0.3238],
    "hdr_hlM50":[0,-0.0002,-0.0003,-0.0002,0,0,0,0,0,0,0,0,-0.0001,-0.0002,-0.0004,-0.0006,-0.0008,-0.001,-0.0012,-0.0014,-0.0016,-0.0017,-0.0017,-0.0018,-0.0018,-0.0019,-0.002,-0.0021,-0.002,-0.0021,-0.0024,-0.0029,-0.0036,-0.0041,-0.0052,-0.0076,-0.0119,-0.0204,-0.0377,-0.0672,-0.1097,-0.164,-0.2293,-0.3032,-0.367,-0.3995,-0.4064,-0.4064,-0.4064,-0.4064],
    "hdr_hlM100":[0,-0.0004,-0.0006,-0.0004,-0.0001,-0.0002,-0.0004,-0.0006,-0.0007,-0.0009,-0.001,-0.001,-0.001,-0.0011,-0.0013,-0.0017,-0.0021,-0.0023,-0.0025,-0.0029,-0.0033,-0.0035,-0.0035,-0.0035,-0.0036,-0.0038,-0.004,-0.0041,-0.0041,-0.0042,-0.0048,-0.0059,-0.0071,-0.0082,-0.0103,-0.015,-0.0236,-0.0402,-0.0737,-0.1294,-0.2074,-0.3034,-0.4117,-0.5259,-0.6217,-0.6704,-0.6809,-0.6809,-0.6809,-0.6809],
    "hdr_shP50":[1.191,1.3148,1.5356,1.826,2.1183,2.3806,2.5819,2.6804,2.6457,2.466,2.1925,1.9493,1.8279,1.8214,1.8747,1.9345,1.97,1.9778,1.9644,1.9311,1.8778,1.8088,1.734,1.6619,1.5923,1.5185,1.4362,1.3457,1.2474,1.1419,1.0304,0.9124,0.7913,0.6731,0.5575,0.4445,0.3386,0.2408,0.1518,0.0819,0.0396,0.0191,0.0093,0.0047,0.0027,0.0022,0.0021,0.0021,0.0021,0.0021],
    "hdr_shP100":[2.4239,2.6166,2.8852,3.133,3.3126,3.4912,3.6739,3.7877,3.7708,3.5989,3.3205,3.0581,2.8956,2.8259,2.815,2.8324,2.8461,2.8345,2.7915,2.7196,2.6249,2.5162,2.4057,2.3021,2.2023,2.0962,1.979,1.8551,1.7303,1.6061,1.4819,1.3539,1.2127,1.0526,0.8834,0.7197,0.5654,0.4158,0.2717,0.1522,0.0761,0.0373,0.0184,0.0091,0.0052,0.0041,0.0039,0.0039,0.0039,0.0039],
    "hdr_shM50":[-0.449,-0.4623,-0.4855,-0.5135,-0.5474,-0.6007,-0.6759,-0.7671,-0.8795,-1.0195,-1.173,-1.2852,-1.2766,-1.1427,-0.9846,-0.8854,-0.8456,-0.8423,-0.8663,-0.9137,-0.975,-1.0321,-1.0648,-1.0587,-1.0145,-0.9533,-0.9006,-0.8637,-0.8278,-0.7763,-0.7089,-0.6368,-0.5674,-0.4951,-0.4098,-0.319,-0.2381,-0.1679,-0.1051,-0.0563,-0.0267,-0.0125,-0.0061,-0.0032,-0.0021,-0.0017,-0.0017,-0.0017,-0.0017,-0.0017],
    "hdr_shM100":[-2.5901,-2.6092,-2.6451,-2.676,-2.683,-2.6984,-2.6875,-2.5323,-2.299,-2.2103,-2.312,-2.484,-2.639,-2.7602,-2.8682,-2.975,-3.0642,-3.1142,-3.1201,-3.0932,-3.0422,-2.973,-2.9072,-2.8656,-2.8475,-2.8409,-2.8337,-2.8089,-2.7376,-2.5918,-2.3752,-2.1201,-1.8406,-1.5235,-1.1773,-0.8491,-0.5818,-0.3806,-0.2287,-0.1196,-0.0554,-0.0254,-0.0124,-0.0065,-0.0042,-0.0036,-0.0035,-0.0035,-0.0035,-0.0035],
    "hdr_whP50":[0,0.0001,0.0006,0.001,0.0013,0.0015,0.0019,0.0024,0.0032,0.0042,0.0047,0.0046,0.0043,0.0039,0.0038,0.0039,0.0042,0.0047,0.0052,0.0059,0.0065,0.0069,0.007,0.0069,0.0069,0.0071,0.0075,0.0078,0.0078,0.0079,0.0085,0.0096,0.0107,0.0115,0.013,0.0168,0.0232,0.0324,0.0476,0.0784,0.134,0.2081,0.2767,0.3192,0.3353,0.3381,0.3381,0.3381,0.3381,0.3381],
    "hdr_whP100":[0,0.0004,0.0016,0.0031,0.0041,0.005,0.0062,0.0075,0.0088,0.01,0.0104,0.0096,0.0084,0.0075,0.0073,0.0077,0.0084,0.0093,0.0105,0.0119,0.0132,0.0139,0.014,0.0138,0.0139,0.0144,0.0152,0.0157,0.0158,0.016,0.0171,0.0193,0.0215,0.023,0.0261,0.0339,0.047,0.0657,0.0978,0.1645,0.2877,0.4491,0.5822,0.6431,0.6549,0.6549,0.6549,0.6549,0.6549,0.6549],
    "hdr_whM50":[0,-0.0004,-0.0006,-0.0004,-0.0001,0,0,0,0,0,0,0,-0.0002,-0.0004,-0.0006,-0.0007,-0.0009,-0.0012,-0.0013,-0.0016,-0.0018,-0.0019,-0.0019,-0.0018,-0.0018,-0.0019,-0.002,-0.002,-0.0019,-0.0019,-0.0021,-0.0024,-0.0028,-0.003,-0.0033,-0.0041,-0.0053,-0.007,-0.0098,-0.0152,-0.0264,-0.0505,-0.1004,-0.1799,-0.2584,-0.2998,-0.3088,-0.3088,-0.3088,-0.3088],
    "hdr_whM100":[0,-0.0004,-0.0006,-0.0004,-0.0002,-0.0005,-0.001,-0.0014,-0.0015,-0.0016,-0.0015,-0.0015,-0.0014,-0.0014,-0.0017,-0.0021,-0.0023,-0.0025,-0.0027,-0.0031,-0.0035,-0.0037,-0.0037,-0.0037,-0.0037,-0.0038,-0.004,-0.004,-0.0039,-0.0039,-0.0042,-0.0048,-0.0055,-0.0059,-0.0065,-0.0081,-0.0105,-0.0139,-0.0194,-0.0301,-0.0521,-0.0973,-0.1845,-0.3154,-0.4408,-0.506,-0.52,-0.52,-0.52,-0.52],
    "hdr_bkP50":[4.5558,4.5882,4.6495,4.7339,4.8329,4.9464,5.0322,5.0189,4.8677,4.5822,4.2233,3.9014,3.6771,3.5203,3.3827,3.2419,3.096,2.9539,2.8158,2.6684,2.5,2.3077,2.0942,1.8734,1.664,1.4741,1.2987,1.1317,0.9712,0.8081,0.6249,0.4325,0.2739,0.1676,0.0977,0.052,0.0271,0.0158,0.0099,0.0063,0.0042,0.0028,0.0019,0.0013,0.0009,0.0008,0.0008,0.0008,0.0008,0.0008],
    "hdr_bkP100":[6.0038,6.0176,6.0385,6.06,6.0964,6.1643,6.2172,6.1765,6.0015,5.6922,5.3044,4.9449,4.6757,4.4743,4.2983,4.1243,3.9461,3.7694,3.5954,3.4143,3.2164,2.9977,2.76,2.5143,2.2765,2.054,1.8431,1.6375,1.4345,1.2212,0.973,0.7011,0.4645,0.2967,0.1805,0.0998,0.053,0.0309,0.0195,0.0124,0.0082,0.0056,0.0038,0.0026,0.0019,0.0016,0.0016,0.0016,0.0016,0.0016],
    "hdr_bkM50":[-0.7067,-0.7149,-0.7303,-0.7507,-0.7821,-0.8411,-0.9276,-1.0306,-1.1564,-1.3157,-1.4986,-1.6657,-1.7536,-1.7206,-1.5917,-1.4338,-1.3071,-1.2416,-1.237,-1.2794,-1.3492,-1.4213,-1.4747,-1.4974,-1.4838,-1.4356,-1.3662,-1.2924,-1.2182,-1.1303,-1.0103,-0.8544,-0.6801,-0.5022,-0.3271,-0.1814,-0.0926,-0.0513,-0.0317,-0.0204,-0.0136,-0.0092,-0.0061,-0.0042,-0.0032,-0.0029,-0.0029,-0.0029,-0.0029,-0.0029],
    "hdr_bkM100":[-2.6637,-2.7334,-2.8385,-2.9608,-3.0856,-3.2269,-3.3995,-3.6011,-3.8117,-4.014,-4.2288,-4.4255,-4.4309,-4.2532,-4.2089,-4.4204,-4.7032,-4.9367,-5.158,-5.4399,-5.7825,-6.1092,-6.3742,-6.5911,-6.7689,-6.8995,-6.9872,-7.0379,-7.0017,-6.6795,-5.7695,-4.3015,-2.8074,-1.7025,-0.9539,-0.4623,-0.2066,-0.1063,-0.0648,-0.0416,-0.0275,-0.0186,-0.0124,-0.0084,-0.0065,-0.006,-0.0059,-0.0059,-0.0059,-0.0059],
    "lvGamma":1.8,
    "midP":0.7250000000000003,
    "midM":1.3749999999999925};



  const N_PRE = 8192, X_MAX = 128, N_POST = 4096, N_GAIN = 1024, G_MIN = -14, G_MAX = 10, HL0 = 0.94;
  const RGC_THR = 0.8, RGC_LIM = 1.15, RGC_SC = (RGC_LIM - RGC_THR) / Math.sqrt(Math.pow((1 - RGC_THR) / (RGC_LIM - RGC_THR), -2) - 1);
  const srgbEnc = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  const SAT_LOOK = 0;


  const K_CON = 0.5, K_BRI = 0.8;

  const S2X = [0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.0721750, 0.0193339, 0.1191920, 0.9503041];
  const BRAD = [1.0478112, 0.0228866, -0.0501270, 0.0295424, 0.9904844, -0.0170491, -0.0092345, 0.0150436, 0.7521316];
  const P2X = [0.7976749, 0.1351917, 0.0313534, 0.2880402, 0.7118741, 0.0000857, 0, 0, 0.8252100];
  const S2P = m3(inv3(P2X), m3(BRAD, S2X)), P2S = inv3(S2P);
  const PRO_GAM = 1.8, PRO_YU = [0.288, 0.712, 0], PRO_Y = [0.2880402, 0.7118741, 0.0000857];
  const HDR_ALPHA = C1.hdrAlpha;

  const HDR_DESAT = 0.2;


  const VIG_A = 1, VIG_P = 2.1;


  const N_PSI = 4096, PSI_T0 = -20, PSI_T1 = 12;
  function vAt(t) { const K = C1.expKn, V = C1.expV; if (t <= K[0]) return V[0]; for (let i = 1; i < K.length; i++) if (t <= K[i]) return V[i - 1] + (V[i] - V[i - 1]) * (t - K[i - 1]) / (K[i] - K[i - 1]); return V[V.length - 1]; }
  const PSI = new Float32Array(N_PSI), PSIINV = new Float32Array(N_PSI);

  function rowAt(T, i, n) { i = i < 0 ? 0 : i > n - 1 ? n - 1 : i; const k = Math.floor(i), k1 = k < n - 1 ? k + 1 : k; return T[k] + (T[k1] - T[k]) * (i - k); }
  let PSI_S0 = 0, PSI_S1 = 1;
  (function buildPsi() {
    const dt = (PSI_T1 - PSI_T0) / (N_PSI - 1), tmp = new Float64Array(N_PSI);
    for (let i = 1; i < N_PSI; i++) { const a = PSI_T0 + (i - 1) * dt; let acc = 0; for (let k = 0; k < 8; k++) acc += 1 / vAt(a + (k + 0.5) * dt / 8); tmp[i] = tmp[i - 1] + acc * dt / 8; }
    const z = rowAt(tmp, (0 - PSI_T0) / dt, N_PSI);
    for (let i = 0; i < N_PSI; i++) PSI[i] = tmp[i] - z;
    PSI_S0 = PSI[0]; PSI_S1 = PSI[N_PSI - 1];
    let k = 0;
    for (let j = 0; j < N_PSI; j++) {
      const s = PSI_S0 + (PSI_S1 - PSI_S0) * j / (N_PSI - 1);
      while (k < N_PSI - 2 && PSI[k + 1] < s) k++;
      const f = PSI[k + 1] > PSI[k] ? (s - PSI[k]) / (PSI[k + 1] - PSI[k]) : 0;
      PSIINV[j] = PSI_T0 + (k + Math.max(0, Math.min(1, f))) * dt;
    }
  })();
  const psiOf = (t) => rowAt(PSI, (t - PSI_T0) / (PSI_T1 - PSI_T0) * (N_PSI - 1), N_PSI);
  const psiInv = (s) => rowAt(PSIINV, (s - PSI_S0) / (PSI_S1 - PSI_S0) * (N_PSI - 1), N_PSI);
  const flowT = (t, e) => psiInv(psiOf(t) + e);
  function flowX(x, e) { return x > 0 ? MID * Math.pow(2, flowT(Math.log2(x / MID), e)) : 0; }

  function hdrFn(k, v) {
    if (!v) return null;
    const a = Math.abs(v), s = v > 0 ? 'P' : 'M', T50 = C1['hdr_' + k + s + '50'], T100 = C1['hdr_' + k + s + '100'], n = T50.length;
    return (t) => { const i = (t - C1.hdrE0) / C1.hdrEs - 0.5, g50 = rowAt(T50, i, n); return a <= 50 ? g50 * a / 50 : g50 + (rowAt(T100, i, n) - g50) * (a - 50) / 50; };
  }

  const satOf = (v) => { const x = v / 100; return x >= 0 ? x * (0.6 - 0.1 * x) : x; };





  const CE_C0 = 0.06, CE_LUP = 0.5, CE_LDN = 0.6, SQ3_2 = 0.8660254037844386, ISQ3 = 0.5773502691896258, TAU = 2 * Math.PI;
  const ceAngle = (u0, u1, u2) => Math.atan2(SQ3_2 * (u1 - u2), u0 - 0.5 * (u1 + u2));
  const hsvPure = (h) => { const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
  const srgbToU = (r, g, b) => { const p = mv3(S2P, [SDEC(r), SDEC(g), SDEC(b)]); return p.map((v) => Math.pow(Math.max(0, v), 1 / PRO_GAM)); };
  let CE_A = null;

  function ceCenters() {
    if (CE_A) return CE_A;
    const a = new Float64Array(CE_BANDS.length);
    CE_BANDS.forEach((b, i) => { const u = srgbToU(...hsvPure(b.hue)); let t = ceAngle(u[0], u[1], u[2]); if (i) while (t <= a[i - 1]) t += TAU; a[i] = t; });
    CE_A = a; return a;
  }

  function ceOf(ce) {
    if (ceIsZero(ce)) return null;
    const a = ceCenters(), n = CE_BANDS.length, h = new Float64Array(n), s = new Float64Array(n), l = new Float64Array(n), U = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { h[i] = ce[i][0] * Math.PI / 180; s[i] = satOf(ce[i][1]); l[i] = ce[i][2] / 100; U[i * 4] = a[i]; U[i * 4 + 1] = h[i]; U[i * 4 + 2] = s[i]; U[i * 4 + 3] = l[i]; }
    return { a, h, s, l, U };
  }

  function ceApply(C, u) {
    const u0 = u[0], u1 = u[1], u2 = u[2], x = u0 - 0.5 * (u1 + u2), y = SQ3_2 * (u1 - u2), c = Math.sqrt(x * x + y * y);
    if (!(c > 1e-6)) return u;
    const a = C.a, n = a.length;
    let th = Math.atan2(y, x); while (th < a[0]) th += TAU; while (th >= a[0] + TAU) th -= TAU;
    let k = n - 1; for (let j = 0; j < n - 1; j++) if (th < a[j + 1]) { k = j; break; }
    const k1 = k < n - 1 ? k + 1 : 0, a1 = k < n - 1 ? a[k + 1] : a[0] + TAU, t = (th - a[k]) / (a1 - a[k]), w0 = 0.5 + 0.5 * Math.cos(Math.PI * t), w1 = 1 - w0;
    const q = c / CE_C0, g = q >= 1 ? 1 : q * q * (3 - 2 * q);
    const dh = (C.h[k] * w0 + C.h[k1] * w1) * g, ds = (C.s[k] * w0 + C.s[k1] * w1) * g, dl = (C.l[k] * w0 + C.l[k1] * w1) * g;
    if (!dh && !ds && !dl) return u;
    let X = x, Y = y;
    if (dh) { const cs = Math.cos(dh), sn = Math.sin(dh); X = x * cs - y * sn; Y = x * sn + y * cs; }
    X *= 1 + ds; Y *= 1 + ds;
    let L = PRO_YU[0] * u0 + PRO_YU[1] * u1 + PRO_YU[2] * u2;
    L = dl > 0 ? L + (1 - L) * dl * CE_LUP : L * (1 + dl * CE_LDN);
    const o0 = X * 2 / 3, o1 = -X / 3 + Y * ISQ3, o2 = -X / 3 - Y * ISQ3, m = L - (PRO_YU[0] * o0 + PRO_YU[1] * o1 + PRO_YU[2] * o2);
    u[0] = Math.max(0, m + o0); u[1] = Math.max(0, m + o1); u[2] = Math.max(0, m + o2);
    return u;
  }

  function ceBandOf(r, g, b) {
    const u = srgbToU(r, g, b), x = u[0] - 0.5 * (u[1] + u[2]), y = SQ3_2 * (u[1] - u[2]);
    if (Math.sqrt(x * x + y * y) < CE_C0 * 0.25) return -1;
    const th = Math.atan2(y, x), a = ceCenters();
    let best = 0, bd = 9; a.forEach((v, i) => { let d = Math.abs(th - v) % TAU; if (d > Math.PI) d = TAU - d; if (d < bd) { bd = d; best = i; } });
    return best;
  }

  function prepare(dev, meta) {
    const q = normDev(dev), asShot = asShotMul(meta);
    const mul = q.wb.mode === 'shot' || q.wb.temp == null ? asShot : mulFromTT(q.wb.temp, q.wb.tint, meta);
    const wb = [mul[0] / asShot[0], mul[1] / asShot[1], mul[2] / asShot[2]];
    const M = camMat(meta), MP = m3(S2P, M);

    const icc = q.color === 'prof' && meta && meta.icc ? PROFILES.get(meta.icc) || null : null;
    const disp = !!(meta && meta.display), ident = disp && dispIdent(q);
    const ev = q.ev + BASE_EV;

    const pre = new Float32Array(N_PRE);
    for (let i = 0; i < N_PRE; i++) { const t = i / (N_PRE - 1); pre[i] = baseCurve(q.curve, X_MAX * t * t * t * t); }

    const briOn = !!q.bright, conOn = !!q.contrast, bri = new Float32Array(N_POST + 1), con = new Float32Array(N_POST + 1);
    for (let i = 0; i <= N_POST; i++) { const v = i / (N_POST - 1); bri[i] = briF(q.bright, v); con[i] = conF(q.contrast, v); }

    const post = new Float32Array(N_POST * 3), lvM = q.levels.rgb, cvM = cvFn(q.curves.rgb), cvL = cvFn(q.curves.luma);
    const lvIdM = lvIsId(lvM), cvIdM = cvIsId(q.curves.rgb), cvIdL = cvIsId(q.curves.luma);
    let postId = lvIdM && cvIdM && cvIdL;
    ['r', 'g', 'b'].forEach((c, ch) => {
      const lv = q.levels[c], cf = cvFn(q.curves[c]), lvId = lvIsId(lv), cvId = cvIsId(q.curves[c]);
      if (!lvId || !cvId) postId = false;
      for (let i = 0; i < N_POST; i++) {
        let v = i / (N_POST - 1);
        if (!lvIdM) v = levels(lvM, v);
        if (!lvId) v = levels(lv, v);
        if (!cvIdM) v = cvM(v);
        if (!cvId) v = cf(v);
        if (!cvIdL) v = cvL(v);
        post[i * 3 + ch] = v;
      }
    });

    const dec = new Float32Array(N_POST + 1);
    for (let i = 0; i <= N_POST; i++) dec[i] = srgbEnc(Math.min(1, Math.pow(i / (N_POST - 1), 2.2)));

    const fns = [hdrFn('hl', q.hl), hdrFn('sh', q.sh), hdrFn('wh', q.white), hdrFn('bk', q.black)].filter(Boolean);
    const hdrOn = fns.length > 0, gain = new Float32Array(N_GAIN), gEV = new Float64Array(N_GAIN), dtG = (G_MAX - G_MIN) / (N_GAIN - 1);
    for (let i = 0; i < N_GAIN; i++) { const t = G_MIN + dtG * i; let g = 0; for (const f of fns) g += f(t); gEV[i] = g; }


    for (let i = N_GAIN - 2; i >= 0; i--) { const cap = gEV[i + 1] + dtG * 0.98; if (gEV[i] > cap) gEV[i] = cap; }
    for (let i = 0; i < N_GAIN; i++) gain[i] = Math.pow(2, gEV[i]);
    const sat = satOf(q.sat), vg = q.vg, ce = ceOf(q.ce), ceOn = !!ce;
    const pro = conOn || !!sat || !postId || ceOn;

    let flow = null;
    if (ev && !vg) { flow = new Float32Array(N_PRE); for (let i = 0; i < N_PRE; i++) { const t = i / (N_PRE - 1); flow[i] = flowX(X_MAX * t * t * t * t, ev); } }

    const fast = !hdrOn && !vg && !briOn && !pro;
    let comb = null;
    if (fast) { comb = new Float32Array(N_PRE * 3); for (let i = 0; i < N_PRE; i++) { const t = i / (N_PRE - 1), x = X_MAX * t * t * t * t, v = Math.pow(preAt(pre, ev ? flowX(x, ev) : x), 2.2); comb[i * 3] = comb[i * 3 + 1] = comb[i * 3 + 2] = v; } }
    return { q, key: JSON.stringify(q), mul, asShot, wb, M, MP, icc, iccId: icc ? meta.icc : '', disp, ident, ev, vg, pre, post, dec, bri, con, briOn, conOn, gain, hdrOn, sat, pro, fast, comb, flow, ce, ceOn };
  }

  function displayMeta() {
    const cx = m3(inv3(P2X), BRAD), rc = P2S;
    return { display: true, make: '', model: '', camMul: [1, 1, 1, 0], preMul: [1, 1, 1, 0],
      rgbCam: [[rc[0], rc[1], rc[2], 0], [rc[3], rc[4], rc[5], 0], [rc[6], rc[7], rc[8], 0]], camXyz: [[cx[0], cx[1], cx[2]], [cx[3], cx[4], cx[5]], [cx[6], cx[7], cx[8]], [0, 0, 0]] };
  }
  const dispIdent = (d) => devIsDefault(Object.assign({}, normDev(d), { color: 'prof' }));

  const PROFILES = new Map();
  const setProfile = (id, F) => { if (id && F) PROFILES.set(id, F); };
  const hasProfile = (id) => PROFILES.has(id);

  function iccPro(F, r, g, b, out) {
    const n1 = F.n - 1, G = F.G, G1 = G - 1, D = F.dense, cm = F.cmax;
    const gc = (T, x) => { if (!(x > 0)) return T[0]; let t = Math.sqrt(Math.sqrt(x / cm)) * n1; if (t >= n1) return T[n1]; const i = t | 0; return T[i] + (T[i + 1] - T[i]) * (t - i); };
    let fx = gc(F.inT[0], r) * G1, fy = gc(F.inT[1], g) * G1, fz = gc(F.inT[2], b) * G1;
    let ix = fx | 0, iy = fy | 0, iz = fz | 0; if (ix > G1 - 1) ix = G1 - 1; if (iy > G1 - 1) iy = G1 - 1; if (iz > G1 - 1) iz = G1 - 1;
    fx -= ix; fy -= iy; fz -= iz;
    const s1 = G * G * 3, s2 = G * 3, base = ix * s1 + iy * s2 + iz * 3;
    for (let c = 0; c < 3; c++) {
      const b0 = base + c;
      const c00 = D[b0] + (D[b0 + 3] - D[b0]) * fz, c01 = D[b0 + s2] + (D[b0 + s2 + 3] - D[b0 + s2]) * fz, c10 = D[b0 + s1] + (D[b0 + s1 + 3] - D[b0 + s1]) * fz, c11 = D[b0 + s1 + s2] + (D[b0 + s1 + s2 + 3] - D[b0 + s1 + s2]) * fz;
      const c0 = c00 + (c01 - c00) * fy, c1 = c10 + (c11 - c10) * fy;
      out[c] = c0 + (c1 - c0) * fx;
    }
    return out;
  }


  function rgcCh(v, ach) {
    const d = (ach - v) / ach;
    if (d <= RGC_THR) return v;
    const x = (d - RGC_THR) / RGC_SC;
    return ach - (RGC_THR + RGC_SC * x / Math.sqrt(1 + x * x)) * ach;
  }
  const pw = (x, g) => (x > 0 ? Math.pow(x, g) : 0);


  const N_PW = 4096;
  const mkUni = (g) => { const T = new Float32Array(N_PW + 2); for (let i = 0; i < N_PW + 2; i++) T[i] = Math.pow(i / N_PW, g); return T; };
  const mkQr = (f) => { const T = new Float32Array(N_PW + 2); for (let i = 0; i < N_PW + 2; i++) { const t = i / N_PW; T[i] = f(t * t * t * t); } return T; };
  const T_L22 = mkUni(2.2), T_L18 = mkUni(PRO_GAM), T_D22 = mkQr((x) => Math.pow(x, 1 / 2.2)), T_U18 = mkQr((x) => Math.pow(x, 1 / PRO_GAM)), T_ENC = mkQr(srgbEnc);

  function uniAt(T, v, g) { if (!(v > 0)) return 0; if (v >= 1) return Math.pow(v, g); const t = v * N_PW, i = t | 0; return T[i] + (T[i + 1] - T[i]) * (t - i); }
  function qrAt(T, x, f) { if (!(x > 0)) return f(0); if (x >= 1) return f(x); const t = Math.sqrt(Math.sqrt(x)) * N_PW, i = t | 0; return T[i] + (T[i + 1] - T[i]) * (t - i); }
  const fD22 = (x) => Math.pow(x, 1 / 2.2), fU18 = (x) => Math.pow(x, 1 / PRO_GAM);
  const L22 = (v) => uniAt(T_L22, v, 2.2), L18 = (u) => uniAt(T_L18, u, PRO_GAM), D22 = (x) => qrAt(T_D22, x, fD22), U18 = (x) => qrAt(T_U18, x, fU18), ENC = (x) => (x >= 1 ? 1 : qrAt(T_ENC, x, srgbEnc));

  const sdecF = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const T_SDEC = (() => { const T = new Float32Array(N_PW + 2); for (let i = 0; i < N_PW + 2; i++) T[i] = sdecF(i / N_PW); return T; })();
  const SDEC = (v) => (!(v > 0) ? 0 : v >= 1 ? sdecF(v) : (() => { const t = v * N_PW, i = t | 0; return T_SDEC[i] + (T_SDEC[i + 1] - T_SDEC[i]) * (t - i); })());

  const INV_TOP = MID * Math.pow(2, 2.8);
  function invStdExact(y) {
    if (!(y > 0)) return 0;
    const v = Math.pow(Math.min(1, y), 1 / 2.2), f = FILM_FN.std;
    if (v >= f(2.8)) return INV_TOP;
    let lo = -10, hi = 2.8; for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (f(m) < v) lo = m; else hi = m; }
    return MID * Math.pow(2, (lo + hi) / 2);
  }
  const N_INV = 4096, T_INV = (() => { const T = new Float32Array(N_INV + 1); for (let i = 0; i <= N_INV; i++) { const q = i / N_INV; T[i] = invStdExact(q * q * q * q); } return T; })();
  const INV = (y) => { if (!(y > 0)) return 0; if (y >= 1) return INV_TOP; const t = Math.sqrt(Math.sqrt(y)) * N_INV, i = t | 0; return T_INV[i] + (T_INV[i + 1] - T_INV[i]) * (t - i); };

  function dispToScene(r, g, b, out) {
    const a0 = SDEC(r), a1 = SDEC(g), a2 = SDEC(b);
    out = out || [0, 0, 0];
    out[0] = INV(S2P[0] * a0 + S2P[1] * a1 + S2P[2] * a2); out[1] = INV(S2P[3] * a0 + S2P[4] * a1 + S2P[5] * a2); out[2] = INV(S2P[6] * a0 + S2P[7] * a1 + S2P[8] * a2);
    return out;
  }



  const T3 = new Float64Array(3);
  function developPixel(P, r, g, b, B, o, oi, R) {
    const wb = P.wb;
    let pr, pg, pb;
    if (P.disp) {


      if (P.ident) {
        if (!P.oSpace) { o[oi] = r; o[oi + 1] = g; o[oi + 2] = b; return; }
        srgbTo(P.oSpace, r, g, b, o, oi); return;
      }
      const a0 = SDEC(r), a1 = SDEC(g), a2 = SDEC(b);
      pr = INV(S2P[0] * a0 + S2P[1] * a1 + S2P[2] * a2) * wb[0]; pg = INV(S2P[3] * a0 + S2P[4] * a1 + S2P[5] * a2) * wb[1]; pb = INV(S2P[6] * a0 + S2P[7] * a1 + S2P[8] * a2) * wb[2];
    } else {
      let cr = r * wb[0], cg = g * wb[1], cb = b * wb[2];
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (mx > HL0) { const t = Math.min(1, (mx - HL0) / (1 - HL0)), L = cr > cg ? (cr > cb ? cr : cb) : (cg > cb ? cg : cb), k = t * t * (3 - 2 * t); cr += (L - cr) * k; cg += (L - cg) * k; cb += (L - cb) * k; }
      if (P.icc) { iccPro(P.icc, cr, cg, cb, T3); pr = T3[0]; pg = T3[1]; pb = T3[2]; }
      else { const M = P.MP; pr = M[0] * cr + M[1] * cg + M[2] * cb; pg = M[3] * cr + M[4] * cg + M[5] * cb; pb = M[6] * cr + M[7] * cg + M[8] * cb; }
    }
    const ach = pr > pg ? (pr > pb ? pr : pb) : (pg > pb ? pg : pb);

    if (ach > 0 && !P.disp) { const mn = pr < pg ? (pr < pb ? pr : pb) : (pg < pb ? pg : pb); if (mn < ach * (1 - RGC_THR)) { pr = rgcCh(pr, ach); pg = rgcCh(pg, ach); pb = rgcCh(pb, ach); } }
    if (P.fast) { const C = P.comb; outTo(P, combAt(C, pr, 0), combAt(C, pg, 1), combAt(C, pb, 2), o, oi); return; }

    let e = P.ev;
    if (P.vg) { e += P.vg * VIG_A * pw(R, VIG_P); if (e) { pr = flowX(pr, e); pg = flowX(pg, e); pb = flowX(pb, e); } }
    else if (e) { const F = P.flow; pr = flowAt(F, pr, e); pg = flowAt(F, pg, e); pb = flowAt(F, pb, e); }

    if (P.hdrOn) {
      const Y = PRO_Y[0] * pr + PRO_Y[1] * pg + PRO_Y[2] * pb, tp = Math.log2(Y > 1e-9 ? Y : 1e-9) - LOG2_MID;
      let tb = B - LOG2_MID; if (e) tb = flowT(tb, e);
      const f = rowAt(P.gain, (tp + HDR_ALPHA * (tb - tp) - G_MIN) / (G_MAX - G_MIN) * (N_GAIN - 1), N_GAIN);
      pr *= f; pg *= f; pb *= f;

      if (f > 1) { const S = Math.pow(f, -HDR_DESAT), Yf = Y * f; pr = Yf + (pr - Yf) * S; pg = Yf + (pg - Yf) * S; pb = Yf + (pb - Yf) * S; }
    }
    const pre = P.pre;
    let v0 = preAt(pre, pr), v1 = preAt(pre, pg), v2 = preAt(pre, pb);

    if (P.briOn) {
      const T = P.bri, a0 = L22(v0), a1 = L22(v1), a2 = L22(v2);
      let s0 = P2S[0] * a0 + P2S[1] * a1 + P2S[2] * a2, s1 = P2S[3] * a0 + P2S[4] * a1 + P2S[5] * a2, s2 = P2S[6] * a0 + P2S[7] * a1 + P2S[8] * a2;
      const Y = SRGB_Y[0] * s0 + SRGB_Y[1] * s1 + SRGB_Y[2] * s2, k = Y > 1e-9 ? L22(decAt(T, D22(Y))) / Y : 1;
      s0 = s0 > 0 ? s0 * k + K_BRI * (L22(decAt(T, D22(s0))) - s0 * k) : s0 * k;
      s1 = s1 > 0 ? s1 * k + K_BRI * (L22(decAt(T, D22(s1))) - s1 * k) : s1 * k;
      s2 = s2 > 0 ? s2 * k + K_BRI * (L22(decAt(T, D22(s2))) - s2 * k) : s2 * k;
      v0 = D22(S2P[0] * s0 + S2P[1] * s1 + S2P[2] * s2); v1 = D22(S2P[3] * s0 + S2P[4] * s1 + S2P[5] * s2); v2 = D22(S2P[6] * s0 + S2P[7] * s1 + S2P[8] * s2);
    }
    let q0 = L22(v0), q1 = L22(v1), q2 = L22(v2);
    if (!P.pro) { outTo(P, q0, q1, q2, o, oi); return; }

    if (P.conOn) {
      const T = P.con, Y = PRO_Y[0] * q0 + PRO_Y[1] * q1 + PRO_Y[2] * q2, k = Y > 1e-9 ? L22(decAt(T, D22(Y))) / Y : 1;
      q0 = q0 * k + K_CON * (L22(decAt(T, D22(q0))) - q0 * k);
      q1 = q1 * k + K_CON * (L22(decAt(T, D22(q1))) - q1 * k);
      q2 = q2 * k + K_CON * (L22(decAt(T, D22(q2))) - q2 * k);
    }
    let u0 = U18(q0), u1 = U18(q1), u2 = U18(q2);
    if (P.ceOn) { const U = T3; U[0] = u0; U[1] = u1; U[2] = u2; ceApply(P.ce, U); u0 = U[0]; u1 = U[1]; u2 = U[2]; }
    if (P.sat) { const Yu = PRO_YU[0] * u0 + PRO_YU[1] * u1 + PRO_YU[2] * u2, s = 1 + P.sat; u0 = Yu + (u0 - Yu) * s; u1 = Yu + (u1 - Yu) * s; u2 = Yu + (u2 - Yu) * s; if (u0 < 0) u0 = 0; if (u1 < 0) u1 = 0; if (u2 < 0) u2 = 0; }
    const post = P.post;
    outTo(P, L18(lut3(post, u0, 0)), L18(lut3(post, u1, 1)), L18(lut3(post, u2, 2)), o, oi);
  }

  function outPro(q0, q1, q2, o, oi) {
    o[oi] = ENC(P2S[0] * q0 + P2S[1] * q1 + P2S[2] * q2); o[oi + 1] = ENC(P2S[3] * q0 + P2S[4] * q1 + P2S[5] * q2); o[oi + 2] = ENC(P2S[6] * q0 + P2S[7] * q1 + P2S[8] * q2);
  }



  const XYZ65 = { adobe: [0.5767309, 0.1855540, 0.1881852, 0.2973769, 0.6273491, 0.0752741, 0.0270343, 0.0706872, 0.9911085], p3: [0.4865709, 0.2656677, 0.1982173, 0.2289746, 0.6917385, 0.0792869, 0, 0.0451134, 1.0439444] };
  const P2X65 = m3(inv3(BRAD), P2X);
  const ADOBE_G = 563 / 256, encG = (g) => (x) => (x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(x, 1 / g));
  const OUTS = {
    srgb: { M: P2S, enc: srgbEnc, toXYZ65: S2X },
    adobe: { M: m3(inv3(XYZ65.adobe), P2X65), enc: encG(ADOBE_G), toXYZ65: XYZ65.adobe },
    p3: { M: m3(inv3(XYZ65.p3), P2X65), enc: srgbEnc, toXYZ65: XYZ65.p3 },
    prophoto: { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], enc: encG(PRO_GAM), toXYZ65: P2X65 },
  };
  function outTo(P, q0, q1, q2, o, oi) {
    const S = P.oSpace && OUTS[P.oSpace]; if (!S) { outPro(q0, q1, q2, o, oi); return; }
    const M = S.M, e = S.enc;
    o[oi] = e(M[0] * q0 + M[1] * q1 + M[2] * q2); o[oi + 1] = e(M[3] * q0 + M[4] * q1 + M[5] * q2); o[oi + 2] = e(M[6] * q0 + M[7] * q1 + M[8] * q2);
  }

  function srgbTo(space, r, g, b, o, oi) {
    const a0 = SDEC(r), a1 = SDEC(g), a2 = SDEC(b);
    outTo({ oSpace: space }, S2P[0] * a0 + S2P[1] * a1 + S2P[2] * a2, S2P[3] * a0 + S2P[4] * a1 + S2P[5] * a2, S2P[6] * a0 + S2P[7] * a1 + S2P[8] * a2, o, oi || 0);
  }

  function flowAt(F, x, e) {
    if (!(x > 0)) return 0;
    const t = Math.sqrt(Math.sqrt(x / X_MAX)) * (N_PRE - 1);
    if (t >= N_PRE - 1) return flowX(x, e);
    const i = t | 0; return F[i] + (F[i + 1] - F[i]) * (t - i);
  }
  function preAt(pre, x) {
    if (!(x > 0)) return pre[0];
    const t = Math.sqrt(Math.sqrt(x / X_MAX)) * (N_PRE - 1);
    if (t >= N_PRE - 1) return pre[N_PRE - 1];
    const i = t | 0, f = t - i;
    return pre[i] + (pre[i + 1] - pre[i]) * f;
  }
  function combAt(C, x, ch) {
    if (!(x > 0)) return C[ch];
    const t = Math.sqrt(Math.sqrt(x / X_MAX)) * (N_PRE - 1);
    if (t >= N_PRE - 1) return C[(N_PRE - 1) * 3 + ch];
    const i = t | 0, f = t - i, a = C[i * 3 + ch];
    return a + (C[i * 3 + 3 + ch] - a) * f;
  }
  function lut3(L, v, ch) {
    let t = v * (N_POST - 1); t = t < 0 ? 0 : t > N_POST - 1 ? N_POST - 1 : t;
    const i = t | 0, i1 = i < N_POST - 1 ? i + 1 : i, f = t - i;
    return L[i * 3 + ch] + (L[i1 * 3 + ch] - L[i * 3 + ch]) * f;
  }
  function decAt(D, v) {
    let t = v * (N_POST - 1); t = t < 0 ? 0 : t > N_POST ? N_POST : t;
    const i = t | 0, i1 = i < N_POST ? i + 1 : i, f = t - i;
    return D[i] + (D[i1] - D[i]) * f;
  }

  const vigR = (u, v) => Math.hypot(2 * u - 1, 2 * v - 1) * Math.SQRT1_2;



  function fieldSampler(field, W, H, rect) {
    rect = rect || [0, 0, 1, 1];
    const fw = field.w, fh = field.h, xi = new Int32Array(W * 2), xw = new Float32Array(W);
    for (let x = 0; x < W; x++) {
      let u = (rect[0] + (x + 0.5) / W * rect[2]) * fw - 0.5; u = u < 0 ? 0 : u > fw - 1 ? fw - 1 : u;
      const i = u | 0; xi[x * 2] = i; xi[x * 2 + 1] = i < fw - 1 ? i + 1 : i; xw[x] = u - i;
    }
    return { row(y, out) {
      let v = (rect[1] + (y + 0.5) / H * rect[3]) * fh - 0.5; v = v < 0 ? 0 : v > fh - 1 ? fh - 1 : v;
      const j = v | 0, j1 = j < fh - 1 ? j + 1 : j, wy = v - j, d = field.d, r0 = j * fw, r1 = j1 * fw;
      for (let x = 0; x < W; x++) { const a = xi[x * 2], b = xi[x * 2 + 1], w = xw[x]; const top = d[r0 + a] + (d[r0 + b] - d[r0 + a]) * w, bot = d[r1 + a] + (d[r1 + b] - d[r1 + a]) * w; out[x] = top + (bot - top) * wy; }
      return out;
    } };
  }

  function developRGBA8(P, src, scale, W, H, field, rect, out, rows) {
    out = out || new Uint8ClampedArray(W * H * 4);

    const st = src.length === W * H * 4 ? 4 : 3;
    const sm = fieldSampler(field, W, H, rect), Brow = new Float32Array(W), o = new Float32Array(3), rc = rect || [0, 0, 1, 1];
    const y0 = rows ? rows[0] : 0, y1 = rows ? rows[1] : H;
    for (let y = y0; y < y1; y++) {
      sm.row(y, Brow);
      const vv = rc[1] + (y + 0.5) / H * rc[3];
      for (let x = 0; x < W; x++) {
        const i = y * W + x, s = i * st;
        developPixel(P, src[s] * scale, src[s + 1] * scale, src[s + 2] * scale, Brow[x], o, 0, P.vg ? vigR(rc[0] + (x + 0.5) / W * rc[2], vv) : 0);
        const d = i * 4; out[d] = o[0] * 255; out[d + 1] = o[1] * 255; out[d + 2] = o[2] * 255; out[d + 3] = st === 4 ? src[s + 3] : 255;
      }
    }
    return out;
  }

  function developRows16(P, src, scale, W, H, field, onRow, rows) {
    const st = src.length === W * H * 4 ? 4 : 3;
    const sm = fieldSampler(field, W, H, null), Brow = new Float32Array(W), o = new Float32Array(3), row = new Uint16Array(W * 3);
    const y0 = rows ? rows[0] : 0, y1 = rows ? rows[1] : H;
    for (let y = y0; y < y1; y++) {
      sm.row(y, Brow);
      const vv = (y + 0.5) / H;
      for (let x = 0; x < W; x++) {
        const s = (y * W + x) * st;
        developPixel(P, src[s] * scale, src[s + 1] * scale, src[s + 2] * scale, Brow[x], o, 0, P.vg ? vigR((x + 0.5) / W, vv) : 0);
        row[x * 3] = o[0] * 65535 + 0.5; row[x * 3 + 1] = o[1] * 65535 + 0.5; row[x * 3 + 2] = o[2] * 65535 + 0.5;
      }
      onRow(y, row);
    }
  }



  const FIELD_EDGE = 1024;
  function shrink3(src, scale, w, h, tw, th) {
    const st = src.length === w * h * 4 ? 4 : 3;
    const fx = w / tw, fy = h / th, mid = new Float32Array(tw * h * 3), out = new Float32Array(tw * th * 3);
    for (let x = 0; x < tw; x++) {
      const a = x * fx, b = a + fx, i0 = Math.floor(a), i1 = Math.min(w, Math.ceil(b));
      for (let i = i0; i < i1; i++) {
        const wt = (Math.min(b, i + 1) - Math.max(a, i)) * scale; if (wt <= 0) continue;
        for (let y = 0; y < h; y++) { const s = (y * w + i) * st, d = (y * tw + x) * 3; mid[d] += src[s] * wt; mid[d + 1] += src[s + 1] * wt; mid[d + 2] += src[s + 2] * wt; }
      }
    }
    const inv = 1 / (fx * fy);
    for (let y = 0; y < th; y++) {
      const a = y * fy, b = a + fy, j0 = Math.floor(a), j1 = Math.min(h, Math.ceil(b)), o = y * tw * 3;
      for (let j = j0; j < j1; j++) { const wt = Math.min(b, j + 1) - Math.max(a, j); if (wt <= 0) continue; const r = j * tw * 3; for (let k = 0; k < tw * 3; k++) out[o + k] += mid[r + k] * wt; }
      for (let k = 0; k < tw * 3; k++) out[o + k] *= inv;
    }
    return out;
  }
  function boxMean(src, w, h, r) {

    const W1 = w + 1, I = new Float64Array(W1 * (h + 1)), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + s; } }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); out[y * w + x] = (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / ((y1 - y0) * (x1 - x0)); }
    }
    return out;
  }
  function baseField(src, scale, w, h, meta) {
    const k = Math.min(1, FIELD_EDGE / Math.max(w, h)), fw = Math.max(1, Math.round(w * k)), fh = Math.max(1, Math.round(h * k));
    const sm = shrink3(src, scale, w, h, fw, fh), M = camMat(meta);
    const yw = [SRGB_Y[0] * M[0] + SRGB_Y[1] * M[3] + SRGB_Y[2] * M[6], SRGB_Y[0] * M[1] + SRGB_Y[1] * M[4] + SRGB_Y[2] * M[7], SRGB_Y[0] * M[2] + SRGB_Y[1] * M[5] + SRGB_Y[2] * M[8]];
    const n = fw * fh, L = new Float32Array(n), L2 = new Float32Array(n);
    const disp = !!(meta && meta.display), q = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      let Y;
      if (disp) { dispToScene(sm[i * 3], sm[i * 3 + 1], sm[i * 3 + 2], q); Y = PRO_Y[0] * q[0] + PRO_Y[1] * q[1] + PRO_Y[2] * q[2]; }
      else Y = yw[0] * sm[i * 3] + yw[1] * sm[i * 3 + 1] + yw[2] * sm[i * 3 + 2];
      L[i] = Math.log2(Math.max(Y, 1 / 65536)); L2[i] = L[i] * L[i];
    }
    const r = Math.max(2, Math.round(0.02 * Math.max(fw, fh))), eps = 0.25;
    const mI = boxMean(L, fw, fh, r), mII = boxMean(L2, fw, fh, r), A = new Float32Array(n), Bc = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i], a = v / (v + eps); A[i] = a; Bc[i] = mI[i] - a * mI[i]; }
    const mA = boxMean(A, fw, fh, r), mB = boxMean(Bc, fw, fh, r), d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = mA[i] * L[i] + mB[i];
    return { w: fw, h: fh, d };
  }


  function autoMul(src, scale, n, step, asShot) {
    let sr = 0, sg = 0, sb = 0;
    for (let i = 0; i < n; i += step || 1) {
      const r = src[i * 3] * scale, g = src[i * 3 + 1] * scale, b = src[i * 3 + 2] * scale, mx = Math.max(r, g, b);
      if (mx > HL0 || g < 0.01) continue;
      sr += r; sg += g; sb += b;
    }
    if (!(sr > 0 && sg > 0 && sb > 0)) return null;
    const a = asShot || [1, 1, 1];
    return [a[0] * sg / sr, 1, a[2] * sg / sb];
  }

  function pickMul(rgb, asShot) {
    if (!(rgb[0] > 0 && rgb[1] > 0 && rgb[2] > 0)) return null;
    return [asShot[0] * rgb[1] / rgb[0], 1, asShot[2] * rgb[1] / rgb[2]];
  }


  function histogram(rgba, n, step) {
    const h = { r: new Uint32Array(256), g: new Uint32Array(256), b: new Uint32Array(256), l: new Uint32Array(256) };
    for (let i = 0; i < n; i += step || 1) { const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2]; h.r[r]++; h.g[g]++; h.b[b]++; h.l[(r * 54 + g * 183 + b * 19) >> 8]++; }
    return h;
  }

  function autoLevels(hist, clip) {
    const c = hist.l, tot = c.reduce((a, b) => a + b, 0), lim = tot * (clip == null ? 0.001 : clip);
    let lo = 0, hi = 255, s = 0;
    for (; lo < 250; lo++) { s += c[lo]; if (s > lim) break; }
    s = 0; for (; hi > lo + 4; hi--) { s += c[hi]; if (s > lim) break; }
    return [lo, hi, 0.5, 0, 255];
  }


  const sdec = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  let uEdges = null;
  function histToU(h) {
    if (!uEdges) { uEdges = new Float64Array(257); for (let i = 0; i <= 256; i++) uEdges[i] = Math.pow(sdec(Math.max(0, Math.min(1, (i - 0.5) / 255))), 1 / PRO_GAM) * 255 + 0.5; }
    const out = {};
    for (const k of ['r', 'g', 'b', 'l']) {
      const src = h[k], dst = new Float64Array(256);
      for (let i = 0; i < 256; i++) {
        const n = src[i]; if (!n) continue;
        const a = Math.max(0, uEdges[i]), b = Math.min(256, uEdges[i + 1]), w = b - a;
        if (w <= 1e-9) { dst[Math.min(255, Math.floor(a))] += n; continue; }
        for (let j = Math.floor(a); j < Math.ceil(b) && j < 256; j++) { const o = Math.min(b, j + 1) - Math.max(a, j); if (o > 0) dst[j] += n * o / w; }
      }
      out[k] = dst;
    }
    return out;
  }


  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  function toHalf(v) {
    f32[0] = v; const x = u32[0], s = (x >>> 16) & 0x8000; const e = ((x >>> 23) & 0xff) - 112; let m = x & 0x7fffff;
    if (e <= 0) { if (e < -10) return s; m |= 0x800000; const t = 14 - e; return s | ((m + (1 << (t - 1))) >> t); }
    if (e >= 31) return s | 0x7c00;
    const h = s | (e << 10) | (m >> 13);
    return (m & 0x1000) ? h + 1 : h;
  }
  function fromHalf(h) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
    if (!e) return s * m * 5.960464477539063e-8;
    if (e === 31) return m ? NaN : s * Infinity;
    return s * (1 + m / 1024) * Math.pow(2, e - 15);
  }
  let halfTable = null;
  const HALF_TABLE = () => { if (!halfTable) { halfTable = new Float32Array(65536); for (let i = 0; i < 65536; i++) halfTable[i] = fromHalf(i); } return halfTable; };

  function packHalf(src, W, H, field, rect) {
    const out = new Uint16Array(W * H * 4), sm = fieldSampler(field, W, H, rect), Brow = new Float32Array(W);
    for (let y = 0; y < H; y++) {
      sm.row(y, Brow);
      for (let x = 0; x < W; x++) { const i = y * W + x; out[i * 4] = toHalf(src[i * 3]); out[i * 4 + 1] = toHalf(src[i * 3 + 1]); out[i * 4 + 2] = toHalf(src[i * 3 + 2]); out[i * 4 + 3] = toHalf(Brow[x]); }
    }
    return out;
  }

  function developHalf(P, h16, W, H, out, rect) {
    out = out || new Uint8ClampedArray(W * H * 4);
    const o = new Float32Array(3), T = HALF_TABLE(), rc = rect || [0, 0, 1, 1];
    for (let y = 0, i = 0; y < H; y++) {
      const vv = rc[1] + (y + 0.5) / H * rc[3];
      for (let x = 0; x < W; x++, i++) {
        developPixel(P, T[h16[i * 4]], T[h16[i * 4 + 1]], T[h16[i * 4 + 2]], T[h16[i * 4 + 3]], o, 0, P.vg ? vigR(rc[0] + (x + 0.5) / W * rc[2], vv) : 0);
        out[i * 4] = o[0] * 255; out[i * 4 + 1] = o[1] * 255; out[i * 4 + 2] = o[2] * 255; out[i * 4 + 3] = 255;
      }
    }
    return out;
  }

  function halfMean(h16, W, H, cx, cy, r) {
    const T = HALF_TABLE(); let s0 = 0, s1 = 0, s2 = 0, n = 0;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(W - 1, cx + r); x++) { const i = (y * W + x) * 4; s0 += T[h16[i]]; s1 += T[h16[i + 1]]; s2 += T[h16[i + 2]]; n++; }
    return n ? [s0 / n, s1 / n, s2 / n] : null;
  }

  function autoMulHalf(h16, n, step, asShot, meta) {
    const T = HALF_TABLE(), disp = !!(meta && meta.display), q = [0, 0, 0]; let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < n; i += step || 1) {
      let r = T[h16[i * 4]], g = T[h16[i * 4 + 1]], b = T[h16[i * 4 + 2]];
      if (disp) { if (Math.max(r, g, b) > 0.98) continue; dispToScene(r, g, b, q); r = q[0]; g = q[1]; b = q[2]; }
      const mx = disp ? 0 : r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (mx > HL0 || g < 0.01) continue;
      s0 += r; s1 += g; s2 += b;
    }
    if (!(s0 > 0 && s1 > 0 && s2 > 0)) return null;
    const a = asShot || [1, 1, 1];
    return [a[0] * s1 / s0, 1, a[2] * s1 / s2];
  }






  const LUT_ROWS = 7;
  function lutTexData(P) {
    const W = N_PRE, d = new Float32Array(W * LUT_ROWS * 4), at = (row, i) => (row * W + i) * 4;
    for (let i = 0; i < N_PRE; i++) d[at(0, i)] = P.pre[i];
    for (let i = 0; i < N_POST; i++) { const o = at(1, i); d[o] = P.post[i * 3]; d[o + 1] = P.post[i * 3 + 1]; d[o + 2] = P.post[i * 3 + 2]; }
    for (let i = 0; i <= N_POST; i++) { const o = at(2, i); d[o] = P.dec[i]; d[o + 2] = P.bri[i]; d[o + 3] = P.con[i]; }
    for (let i = 0; i < N_GAIN; i++) d[at(2, i) + 1] = P.gain[i];
    if (P.comb) for (let i = 0; i < N_PRE; i++) { const o = at(3, i); d[o] = P.comb[i * 3]; d[o + 1] = P.comb[i * 3 + 1]; d[o + 2] = P.comb[i * 3 + 2]; }
    for (let i = 0; i < N_PSI; i++) { const o = at(4, i); d[o] = PSI[i]; d[o + 1] = PSIINV[i]; }
    if (P.icc) for (let i = 0; i < P.icc.n; i++) { const o = at(5, i); d[o] = P.icc.inT[0][i]; d[o + 1] = P.icc.inT[1][i]; d[o + 2] = P.icc.inT[2][i]; }
    for (let i = 0; i <= N_INV; i++) d[at(6, i)] = T_INV[i];
    return { w: W, h: LUT_ROWS, data: d };
  }
  const glf = (x) => { const s = String(x); return /[.eE]/.test(s) ? s : s + '.0'; };
  const GL_VERT = '#version 300 es\nin vec2 aPos;\nvoid main(){ gl_Position = vec4(aPos, 0.0, 1.0); }\n';
  const GL_FRAG = [
    '#version 300 es',
    'precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;',
    'uniform sampler2D uLin; uniform sampler2D uLut; uniform sampler3D uIcc;',
    'uniform vec3 uWb; uniform mat3 uM; uniform mat3 uS2P; uniform mat3 uP2S;',
    'uniform float uEv; uniform float uVg; uniform float uHdr; uniform float uSat; uniform float uBri; uniform float uCon; uniform float uPro; uniform float uFast;',
    'uniform float uIccOn; uniform float uIccN; uniform float uIccCmax; uniform float uIccG; uniform float uDisp; uniform float uIdent;',
    'uniform float uCeOn; uniform vec4 uCe[8];',
    'uniform vec4 uRect; uniform vec2 uSize;',
    'out vec4 oCol;',
    'const float N_PRE = ' + glf(N_PRE) + ', X_MAX = ' + glf(X_MAX) + ', N_POST = ' + glf(N_POST) + ', N_GAIN = ' + glf(N_GAIN) + ', G_MIN = ' + glf(G_MIN) + ', G_MAX = ' + glf(G_MAX) + ', HL0 = ' + glf(HL0) + ', LOG2_MID = ' + glf(LOG2_MID) + ', MID = ' + glf(MID) + ';',
    'const float RGC_THR = ' + glf(RGC_THR) + ', RGC_SC = ' + glf(RGC_SC) + ';',
    'const float N_PSI = ' + glf(N_PSI) + ', PSI_T0 = ' + glf(PSI_T0) + ', PSI_T1 = ' + glf(PSI_T1) + ', PSI_S0 = ' + glf(PSI_S0) + ', PSI_S1 = ' + glf(PSI_S1) + ';',
    'const float HDR_DESAT = ' + glf(HDR_DESAT) + ', HDR_ALPHA = ' + glf(HDR_ALPHA) + ', K_CON = ' + glf(K_CON) + ', K_BRI = ' + glf(K_BRI) + ', VIG_A = ' + glf(VIG_A) + ', VIG_P = ' + glf(VIG_P) + ', PRO_GAM = ' + glf(PRO_GAM) + ';',
    'const vec3 SY = vec3(' + SRGB_Y.map(glf).join(',') + '); const vec3 PRO_YU = vec3(' + PRO_YU.map(glf).join(',') + '); const vec3 PRO_Y = vec3(' + PRO_Y.map(glf).join(',') + ');',
    'vec4 tx(int x, int row){ return texelFetch(uLut, ivec2(x, row), 0); }',
    'float pw(float x, float g){ return x > 0.0 ? pow(x, g) : 0.0; }',
    'float rowAt(int row, int ch, float i, int n){ i = clamp(i, 0.0, float(n - 1)); int k = int(floor(i)); int k1 = min(k + 1, n - 1); float a = tx(k, row)[ch]; return a + (tx(k1, row)[ch] - a) * (i - float(k)); }',
    'float preAt(float x){ if (!(x > 0.0)) return tx(0,0).r; float t = sqrt(sqrt(x / X_MAX)) * (N_PRE - 1.0); if (t >= N_PRE - 1.0) return tx(int(N_PRE) - 1, 0).r; int i = int(floor(t)); float f = t - float(i); float a = tx(i,0).r; return a + (tx(i + 1,0).r - a) * f; }',
    'float postAt(float v, int ch){ float t = clamp(v * (N_POST - 1.0), 0.0, N_POST - 1.0); int i = int(floor(t)); int i1 = min(i + 1, int(N_POST) - 1); float f = t - float(i); float a = tx(i,1)[ch]; return a + (tx(i1,1)[ch] - a) * f; }',

    'float r2At(float v, int ch){ float t = clamp(v * (N_POST - 1.0), 0.0, N_POST); int i = int(floor(t)); int i1 = min(i + 1, int(N_POST)); float f = t - float(i); float a = tx(i,2)[ch]; return a + (tx(i1,2)[ch] - a) * f; }',
    'float combAt(float x, int ch){ if (!(x > 0.0)) return tx(0,3)[ch]; float t = sqrt(sqrt(x / X_MAX)) * (N_PRE - 1.0); if (t >= N_PRE - 1.0) return tx(int(N_PRE) - 1, 3)[ch]; int i = int(floor(t)); float f = t - float(i); float a = tx(i,3)[ch]; return a + (tx(i + 1,3)[ch] - a) * f; }',
    'float psiOf(float t){ return rowAt(4, 0, (t - PSI_T0) / (PSI_T1 - PSI_T0) * (N_PSI - 1.0), int(N_PSI)); }',
    'float psiInv(float s){ return rowAt(4, 1, (s - PSI_S0) / (PSI_S1 - PSI_S0) * (N_PSI - 1.0), int(N_PSI)); }',
    'float flowX(float x, float e){ return x > 0.0 ? MID * exp2(psiInv(psiOf(log2(x / MID)) + e)) : 0.0; }',
    'float rgc(float v, float ach){ float d = (ach - v) / ach; if (d <= RGC_THR) return v; float x = (d - RGC_THR) / RGC_SC; return ach - (RGC_THR + RGC_SC * x / sqrt(1.0 + x * x)) * ach; }',
    'float enc(float x){ return x <= 0.0 ? 0.0 : x >= 1.0 ? 1.0 : x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - 0.055; }',
    'vec3 outPro(vec3 q){ vec3 s = uP2S * q; return vec3(enc(s.r), enc(s.g), enc(s.b)); }',
    'float sdec(float v){ return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }',
    'const float N_INV = ' + glf(N_INV) + ', INV_TOP = ' + glf(INV_TOP) + ';',
    'float invAt(float y){ if (!(y > 0.0)) return 0.0; if (y >= 1.0) return INV_TOP; float t = sqrt(sqrt(y)) * N_INV; int i = int(floor(t)); float a = tx(i,6).r; return a + (tx(i + 1,6).r - a) * (t - float(i)); }',

    'float icIn(float x, int ch){ int n = int(uIccN); if (!(x > 0.0)) return tx(0,5)[ch]; float t = sqrt(sqrt(x / uIccCmax)) * (uIccN - 1.0); if (t >= uIccN - 1.0) return tx(n - 1, 5)[ch]; int i = int(floor(t)); float a = tx(i,5)[ch]; return a + (tx(i + 1,5)[ch] - a) * (t - float(i)); }',
    'vec3 iccPro(vec3 c){ float G1 = uIccG - 1.0; vec3 f = vec3(icIn(c.r, 0), icIn(c.g, 1), icIn(c.b, 2)) * G1; ivec3 i = min(ivec3(floor(f)), ivec3(int(G1) - 1)); vec3 w = f - vec3(i);',
    '  vec3 c000 = texelFetch(uIcc, ivec3(i.z, i.y, i.x), 0).rgb, c001 = texelFetch(uIcc, ivec3(i.z + 1, i.y, i.x), 0).rgb, c010 = texelFetch(uIcc, ivec3(i.z, i.y + 1, i.x), 0).rgb, c011 = texelFetch(uIcc, ivec3(i.z + 1, i.y + 1, i.x), 0).rgb;',
    '  vec3 c100 = texelFetch(uIcc, ivec3(i.z, i.y, i.x + 1), 0).rgb, c101 = texelFetch(uIcc, ivec3(i.z + 1, i.y, i.x + 1), 0).rgb, c110 = texelFetch(uIcc, ivec3(i.z, i.y + 1, i.x + 1), 0).rgb, c111 = texelFetch(uIcc, ivec3(i.z + 1, i.y + 1, i.x + 1), 0).rgb;',
    '  vec3 c00 = c000 + (c001 - c000) * w.z, c01 = c010 + (c011 - c010) * w.z, c10 = c100 + (c101 - c100) * w.z, c11 = c110 + (c111 - c110) * w.z;',
    '  vec3 c0 = c00 + (c01 - c00) * w.y, c1 = c10 + (c11 - c10) * w.y; return c0 + (c1 - c0) * w.x; }',
    'void main(){',
    '  vec4 L = texelFetch(uLin, ivec2(gl_FragCoord.xy), 0);',
    '  vec3 p;',

    '  if (uDisp > 0.5) {',
    '    if (uIdent > 0.5) { oCol = vec4(L.rgb, 1.0); return; }',
    '    vec3 q = uS2P * vec3(sdec(L.r), sdec(L.g), sdec(L.b)); p = vec3(invAt(q.r), invAt(q.g), invAt(q.b)) * uWb;',
    '  } else {',
    '    vec3 c = L.rgb * uWb; float mx = max(L.r, max(L.g, L.b));',
    '    if (mx > HL0) { float t = min(1.0, (mx - HL0) / (1.0 - HL0)); float k = t * t * (3.0 - 2.0 * t); float m = max(c.r, max(c.g, c.b)); c += (vec3(m) - c) * k; }',
    '    p = uIccOn > 0.5 ? iccPro(c) : uM * c;',
    '    float ach = max(p.r, max(p.g, p.b));',
    '    if (ach > 0.0 && min(p.r, min(p.g, p.b)) < ach * (1.0 - RGC_THR)) p = vec3(rgc(p.r, ach), rgc(p.g, ach), rgc(p.b, ach));',
    '  }',
    '  if (uFast > 0.5) { oCol = vec4(outPro(vec3(combAt(p.r, 0), combAt(p.g, 1), combAt(p.b, 2))), 1.0); return; }',
    '  float e = uEv;',
    '  if (uVg != 0.0) { vec2 uv = uRect.xy + gl_FragCoord.xy / uSize * uRect.zw; e += uVg * VIG_A * pw(length(2.0 * uv - 1.0) * 0.7071067811865476, VIG_P); }',
    '  if (e != 0.0) p = vec3(flowX(p.r, e), flowX(p.g, e), flowX(p.b, e));',
    '  if (uHdr > 0.5) { float Y = dot(PRO_Y, p); float tp = log2(Y > 1e-9 ? Y : 1e-9) - LOG2_MID; float tb = L.a - LOG2_MID; if (e != 0.0) tb = psiInv(psiOf(tb) + e);',
    '    float gf = rowAt(2, 1, (tp + HDR_ALPHA * (tb - tp) - G_MIN) / (G_MAX - G_MIN) * (N_GAIN - 1.0), int(N_GAIN)); p *= gf;',
    '    if (gf > 1.0) { float S = pow(gf, -HDR_DESAT); float Yf = Y * gf; p = Yf + (p - Yf) * S; } }',
    '  vec3 v = vec3(preAt(p.r), preAt(p.g), preAt(p.b));',
    '  if (uBri > 0.5) { vec3 s = uP2S * vec3(pw(v.r, 2.2), pw(v.g, 2.2), pw(v.b, 2.2)); float Y = dot(SY, s); float k = Y > 1e-9 ? pw(r2At(pw(Y, 1.0 / 2.2), 2), 2.2) / Y : 1.0;',
    '    s = vec3(s.r > 0.0 ? s.r * k + K_BRI * (pw(r2At(pw(s.r, 1.0 / 2.2), 2), 2.2) - s.r * k) : s.r * k, s.g > 0.0 ? s.g * k + K_BRI * (pw(r2At(pw(s.g, 1.0 / 2.2), 2), 2.2) - s.g * k) : s.g * k, s.b > 0.0 ? s.b * k + K_BRI * (pw(r2At(pw(s.b, 1.0 / 2.2), 2), 2.2) - s.b * k) : s.b * k);',
    '    vec3 a = uS2P * s; v = vec3(pw(a.r, 1.0 / 2.2), pw(a.g, 1.0 / 2.2), pw(a.b, 1.0 / 2.2)); }',
    '  vec3 q = vec3(pw(v.r, 2.2), pw(v.g, 2.2), pw(v.b, 2.2));',
    '  if (uPro < 0.5) { oCol = vec4(outPro(q), 1.0); return; }',
    '  if (uCon > 0.5) { float Y = dot(PRO_Y, q); float k = Y > 1e-9 ? pw(r2At(pw(Y, 1.0 / 2.2), 3), 2.2) / Y : 1.0;',
    '    q = vec3(q.r * k + K_CON * (pw(r2At(pw(q.r, 1.0 / 2.2), 3), 2.2) - q.r * k), q.g * k + K_CON * (pw(r2At(pw(q.g, 1.0 / 2.2), 3), 2.2) - q.g * k), q.b * k + K_CON * (pw(r2At(pw(q.b, 1.0 / 2.2), 3), 2.2) - q.b * k)); }',
    '  vec3 u = vec3(pw(q.r, 1.0 / PRO_GAM), pw(q.g, 1.0 / PRO_GAM), pw(q.b, 1.0 / PRO_GAM));',

    '  if (uCeOn > 0.5) { float x = u.r - 0.5 * (u.g + u.b), y = ' + glf(SQ3_2) + ' * (u.g - u.b), c = sqrt(x * x + y * y);',
    '    if (c > 1e-6) { float th = atan(y, x); for (int i = 0; i < 2; i++) { if (th < uCe[0].x) th += ' + glf(TAU) + '; } if (th >= uCe[0].x + ' + glf(TAU) + ') th -= ' + glf(TAU) + ';',
    '      int k = 7; for (int j = 0; j < 7; j++) { if (th < uCe[j + 1].x) { k = j; break; } }',
    '      int k1 = k < 7 ? k + 1 : 0; float a1 = k < 7 ? uCe[k + 1].x : uCe[0].x + ' + glf(TAU) + '; float t = (th - uCe[k].x) / (a1 - uCe[k].x); float w0 = 0.5 + 0.5 * cos(3.141592653589793 * t), w1 = 1.0 - w0;',
    '      float qq = c / ' + glf(CE_C0) + '; float g = qq >= 1.0 ? 1.0 : qq * qq * (3.0 - 2.0 * qq);',
    '      vec3 d = (uCe[k].yzw * w0 + uCe[k1].yzw * w1) * g;',
    '      if (d.x != 0.0 || d.y != 0.0 || d.z != 0.0) { float X = x, Y = y; if (d.x != 0.0) { float cs = cos(d.x), sn = sin(d.x); X = x * cs - y * sn; Y = x * sn + y * cs; }',
    '        X *= 1.0 + d.y; Y *= 1.0 + d.y; float L = dot(PRO_YU, u); L = d.z > 0.0 ? L + (1.0 - L) * d.z * ' + glf(CE_LUP) + ' : L * (1.0 + d.z * ' + glf(CE_LDN) + ');',
    '        vec3 o = vec3(X * 2.0 / 3.0, -X / 3.0 + Y * ' + glf(ISQ3) + ', -X / 3.0 - Y * ' + glf(ISQ3) + '); u = max(vec3(0.0), L - dot(PRO_YU, o) + o); } } }',
    '  if (uSat != 0.0) { float Yu = dot(PRO_YU, u); u = max(vec3(0.0), Yu + (u - Yu) * (1.0 + uSat)); }',
    '  q = vec3(pw(postAt(u.r, 0), PRO_GAM), pw(postAt(u.g, 1), PRO_GAM), pw(postAt(u.b, 2), PRO_GAM));',
    '  oCol = vec4(outPro(q), 1.0);',
    '}',
  ].join('\n');

  const colMajor = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

  return {
    SRGB_Y, m3, mv3, inv3, camMat,
    T_MIN, T_MAX, TINT_K, WB_PRESETS, WB_MODES, CURVES, COLORS, FILM, BASE_EV, MID, LV0, CV0, CHS, CCHS, HL0, SAT_LOOK,
    xyOfT, locus, mulFromTT, ttFromMul, physMul, physTT, curveLn, wbCam, CAL_TINT, CAL_TINT_MAX, asShotMul, OUTS, srgbTo, ADOBE_G,
    zeroDev, normDev, devIsDefault, devKey, monoSpline, cvSpline, baseCurve, levels, midF, cvFn, briF, conF, satOf,
    prepare, developPixel, developRGBA8, developRows16, developHalf, fieldSampler, baseField, shrink3, boxMean, autoMul, pickMul, histogram, autoLevels,
    toHalf, fromHalf, packHalf, halfMean, autoMulHalf, lutTexData, GL_VERT, GL_FRAG, colMajor,
    N_PRE, X_MAX, N_POST, N_GAIN, G_MIN, G_MAX, LUT_ROWS,
    C1, S2P, P2S, PRO_GAM, PRO_YU, PRO_Y, setProfile, hasProfile, iccPro, outPro, displayMeta, dispIdent, dispToScene, INV, K_CON, K_BRI, HDR_ALPHA, VIG_A, VIG_P, psiOf, psiInv, flowT, flowX, vigR, srgbEnc, histToU, sdec,
    CE_BANDS, CE_HMAX, ceCenters, ceOf, ceApply, ceBandOf, srgbToU,
  };
});
