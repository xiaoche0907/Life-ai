











(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./portrait-detail'));
  else { root.PortraitEngine = factory(root.makePortraitDetail); root.PORTRAIT_ENGINE_FACTORY = factory; }
})(typeof self !== 'undefined' ? self : this, function (makeDetail) {
  'use strict';



  const IDX = {
    oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
    eyeL: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
    eyeR: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
    browL: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
    browR: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
    lipsOut: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
    lipsIn: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
    jawL: [93, 132, 58, 172, 136, 150, 149, 176, 148],
    jawR: [323, 361, 288, 397, 365, 379, 378, 400, 377],
    cheekL: [127, 234, 93, 132, 58],
    cheekR: [356, 454, 323, 361, 288],
    skinSample: [50, 280, 205, 425, 151, 108, 337, 199, 36, 266, 118, 347],
  };
  const N_LM = 468;




  const LIQ = [
    { g: 'jaw', k: 'jawTight', lab: '下巴收紧', tip: '对选中人脸局部提拉，锁住下巴尖与颈部下沿' },
    { g: 'eye', k: 'eyeSize', lab: '大小', pair: true, tip: '眼睛整体放大 / 缩小' },
    { g: 'eye', k: 'eyeH', lab: '高度', pair: true, tip: '往右=眼睛上下睁大' },
    { g: 'eye', k: 'eyeW', lab: '宽度', pair: true, tip: '往右=眼睛左右拉长' },
    { g: 'eye', k: 'eyeTilt', lab: '斜度', pair: true, tip: '往右=眼尾上扬，往左=眼尾下垂' },
    { g: 'eye', k: 'eyeDist', lab: '距离', pair: true, tip: '往右=两眼分开，往左=往鼻梁靠' },
    { g: 'eye', k: 'pupil', lab: '瞳孔', pair: true, tip: '往右=黑眼珠变大（只动眼眶里面，眼皮不动）' },
    { g: 'nose', k: 'noseH', lab: '高度', tip: '往右=鼻头往上提，往左=往下拉' },
    { g: 'nose', k: 'noseW', lab: '宽度', tip: '往右=鼻翼变宽，往左=变窄' },
    { g: 'nose', k: 'noseX', lab: '左右位置', tip: '整个鼻子往画面右边（往右）/ 左边（往左）挪' },
    { g: 'nose', k: 'bridge', lab: '鼻梁高度', tip: '往右=鼻梁更挺（鼻梁两侧往中间收，显得更高），往左=更塌' },
    { g: 'nose', k: 'alar', lab: '鼻翼大小', tip: '往右=两边鼻翼变大，往左=变小（鼻头不动）' },
    { g: 'nose', k: 'tip', lab: '鼻尖大小', tip: '往右=鼻头变大，往左=变小巧' },
    { g: 'mouth', k: 'smile', lab: '微笑', pair: true, tip: '往右=嘴角上扬，往左=下撇' },
    { g: 'mouth', k: 'lipUp', lab: '上唇', tip: '往右=上唇变厚，往左=变薄' },
    { g: 'mouth', k: 'lipLow', lab: '下唇', tip: '往右=下唇变厚，往左=变薄' },
    { g: 'mouth', k: 'mouthW', lab: '宽度', pair: true, tip: '往右=嘴巴变宽，往左=变窄（拆开左右=只拉那一边的嘴角）' },
    { g: 'mouth', k: 'mouthH', lab: '高度', tip: '往右=嘴巴上下变大，往左=变小' },
    { g: 'mouth', k: 'mlip', lab: 'M 唇', tip: '往右=上唇两个唇峰往上翘、中间往下，唇形成 M 字；往左=唇峰变平' },
    { g: 'face', k: 'fore', lab: '上庭', tip: '发际线到眉毛（额头）：往右=变高，往左=变低' },
    { g: 'face', k: 'mid', lab: '中庭', tip: '眉毛到鼻底：往右=变长（鼻子拉长，下面跟着往下），往左=变短；眼睛不动' },
    { g: 'face', k: 'low', lab: '下庭', tip: '鼻底到下巴：往右=变长，往左=变短；鼻子以上不动' },
    { g: 'face', k: 'philtrum', lab: '人中', tip: '鼻底到上唇：往右=人中变长（嘴往下），往左=变短（嘴往上）；下巴不动' },
    { g: 'face', k: 'chin', lab: '下巴', tip: '往右=下巴变长，往左=变短' },
    { g: 'face', k: 'chinTip', lab: '尖下巴', tip: '往右=下巴收尖，往左=变圆变宽' },
    { g: 'face', k: 'jaw', lab: '下颌', pair: true, tip: '往右=下颌变宽，往左=收窄（瘦下颌）' },
    { g: 'face', k: 'vface', lab: 'V 脸', tip: '往右=下颌两边往里收、下巴微微往下，脸成 V 形；颧骨不动' },
    { g: 'face', k: 'faceW', lab: '脸宽', pair: true, tip: '往右=脸变宽，往左=瘦脸' },
    { g: 'face', k: 'cheek', lab: '颧骨', pair: true, tip: '往右=颧骨往外，往左=往里收（下颌不动）' },
    { g: 'face', k: 'small', lab: '脸轮廓', tip: '往右=整个脸的轮廓往里收（五官大小不变），往左=变大（要连五官一起缩用全身美型里的「小脸」）' },
    { g: 'face', k: 'short', lab: '短脸', tip: '往右=脸变短（下巴往上、发际线往下），往左=变长；眼睛不动' },
  ];
  const FACE_KEYS = [];
  for (const r of LIQ) { if (r.pair) FACE_KEYS.push(r.k + 'L', r.k + 'R'); else FACE_KEYS.push(r.k); }
  const zeroFace = () => { const o = {}; for (const k of FACE_KEYS) o[k] = 0; return o; };
  const clampI = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

  function normFace(p) {
    const o = zeroFace();
    if (p && typeof p === 'object') for (const r of LIQ) {
      if (!r.pair) { o[r.k] = clampI(p[r.k], r.k === 'jawTight' ? 0 : -100, 100, 0); continue; }
      for (const sd of ['L', 'R']) o[r.k + sd] = clampI(p[r.k + sd] != null ? p[r.k + sd] : p[r.k], -100, 100, 0);
    }
    return o;
  }

  const LIQ_GAIN = 0.62;
  const liqCurve = (v) => (v === 0 ? 0 : Math.sign(v) * Math.pow(Math.min(1, Math.abs(v)), 1.25) * LIQ_GAIN);
  const faceIsZero = (p) => FACE_KEYS.every((k) => !p || !p[k]);






  const NG_DEFAULTS = { amt: 0, body: 0, depth: 0, depthB: 0, size: 50, tol: 50 };


  function normNg(p) {
    const q = p || {};
    return { amt: clampI(q.amt, 0, 200, NG_DEFAULTS.amt), body: clampI(q.body, 0, 200, NG_DEFAULTS.body), depth: clampI(q.depth, 0, 100, NG_DEFAULTS.depth), depthB: clampI(q.depthB, 0, 100, NG_DEFAULTS.depthB), size: clampI(q.size, 50, 100, NG_DEFAULTS.size), tol: NG_DEFAULTS.tol };
  }
  const ngIsOn = (ng) => !!ng && (ng.amt > 0 || ng.body > 0 || ng.depth > 0 || ng.depthB > 0);

  const FACTORY_PRESETS = [
    { id: 'f_ng', name: '只做中性灰', params: { ng: { amt: 100, size: 50, tol: 50 }, rt: {}, face: {} } },
    { id: 'f_daily', name: '日常精修', params: { ng: { amt: 100 }, rt: { smooth: 20, even: 30, tone: 25, spot: 70, shine: 35, darkc: 45, bags: 30, lip: 25, fore: 45, crow: 45, bunny: 35, naso: 35, cheekl: 35, mario: 35, peri: 35, neck: 40, bodyb: 50 }, face: {} } },
    { id: 'f_pro', name: '高级质感', params: { ng: { amt: 100, body: 60, depth: 35 }, rt: { even: 25, tone: 35, spot: 60, darkc: 40, bags: 25, hilite: 20, contour: 20 }, face: {} } },
    { id: 'f_makeup', name: '淡妆', params: { ng: { amt: 100 }, rt: { spot: 50, lipc: 35, blush: 30, contour: 25, hilite: 25, brow: 30, aegyo: 30, eyeb: 30 }, face: {} } },
    { id: 'f_bigeye', name: '大眼小脸', params: { ng: { amt: 0 }, rt: {}, face: { eyeSizeL: 40, eyeSizeR: 40, faceW: -40, jaw: -45, chin: 15 } } },
    { id: 'f_smile', name: '微笑唇', params: { ng: { amt: 0 }, rt: {}, face: { smile: 55, lipUp: 20, lipLow: 15 } } },
    { id: 'f_fine', name: '精致五官', params: { ng: { amt: 100 }, rt: { spot: 60, darkc: 40 }, face: { eyeSizeL: 25, eyeSizeR: 25, noseW: -35, mouthW: -15, faceW: -20, jaw: -20 } } },
    { id: 'f_body', name: '显瘦高挑', params: { ng: { amt: 100 }, rt: {}, face: {}, shape: { slim: 25, waist: 35, legs: 35, thigh: 25, calf: 20, head: 10 } } },
  ];

  function normPreset(p) {
    return { ng: normNg(p && p.ng), rt: normRt(p && p.rt), face: normFace(p && p.face), shape: normShape(p && p.shape), link: normLink(p && p.link), mkc: normMkc(p && p.mkc) };
  }

  function normLink(l) {
    const o = {};
    if (l && typeof l === 'object') for (const k of Object.keys(l)) if (/^(rt|liq|sh)\.[A-Za-z]+$/.test(k) && l[k] === false) o[k] = false;
    return o;
  }


  const smoother = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10));
  const smooth01 = (a, b, x) => smoother((x - a) / (b - a));

  const P = (lm, i) => [lm[i * 2], lm[i * 2 + 1]];
  function mean(lm, ids) { let x = 0, y = 0; for (const i of ids) { x += lm[i * 2]; y += lm[i * 2 + 1]; } return [x / ids.length, y / ids.length]; }

  function scaleLm(norm, w, h) { const o = new Float32Array(norm.length); for (let i = 0; i < norm.length; i += 2) { o[i] = norm[i] * w; o[i + 1] = norm[i + 1] * h; } return o; }


  function geom(lm) {
    const cL = mean(lm, IDX.eyeL), cR = mean(lm, IDX.eyeR);
    let ux = cR[0] - cL[0], uy = cR[1] - cL[1];
    const D = Math.hypot(ux, uy) || 1; ux /= D; uy /= D;
    const lu = (p, c) => (p[0] - c[0]) * ux + (p[1] - c[1]) * uy;
    const lv = (p, c) => -(p[0] - c[0]) * uy + (p[1] - c[1]) * ux;
    const dU = (a, b) => Math.abs(lu(a, b)), dV = (a, b) => Math.abs(lv(a, b));
    const c = [(cL[0] + cR[0]) / 2, (cL[1] + cR[1]) / 2];
    const hw = Math.max(dU(P(lm, 454), P(lm, 234)) / 2, D * 0.6);
    const eye = (ids, outer, inner, top, bot) => {
      const ce = mean(lm, ids);
      return { c: ce, aw: Math.max(dU(P(lm, outer), P(lm, inner)) / 2, D * 0.12), ah: Math.max(dV(P(lm, top), P(lm, bot)) / 2, D * 0.03) };
    };
    const eL = eye(IDX.eyeL, 33, 133, 159, 145), eR = eye(IDX.eyeR, 263, 362, 386, 374);
    const brow = mean(lm, IDX.browL.concat(IDX.browR));

    const nA = P(lm, 129), nB = P(lm, 358);
    const nose = { c: [(nA[0] + nB[0]) / 2, (nA[1] + nB[1]) / 2], nw: Math.max(dU(nA, nB) / 2, D * 0.15), len: Math.max(dV(P(lm, 2), P(lm, 168)), D * 0.4) };
    const m61 = P(lm, 61), m291 = P(lm, 291), m0 = P(lm, 0), m17 = P(lm, 17);
    const mouth = {
      c: [(m61[0] + m291[0] + m0[0] + m17[0]) / 4, (m61[1] + m291[1] + m0[1] + m17[1]) / 4],
      mw: Math.max(dU(m61, m291) / 2, D * 0.2), mh: Math.max(dV(m0, m17), D * 0.1),
      up: Math.max(dV(m0, P(lm, 13)), D * 0.03), low: Math.max(dV(m17, P(lm, 14)), D * 0.03),
    };
    return { lm, ux, uy, D, c, cL, cR, hw, eL, eR, brow, nose, mouth, lu, lv };
  }


  function findIris(rgba, w, h, lm) {
    const out = [];
    for (const [ids, a, b] of [[IDX.eyeL, 33, 133], [IDX.eyeR, 263, 362]]) {
      const poly = polyOf(lm, ids), ew = Math.hypot(lm[a * 2] - lm[b * 2], lm[a * 2 + 1] - lm[b * 2 + 1]);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w, Math.ceil(x1)); y1 = Math.min(h, Math.ceil(y1));
      const cw = x1 - x0, ch = y1 - y0;
      if (!(ew >= 8 && cw >= 6 && ch >= 3)) { out.push(null); continue; }
      const inM = new Uint8Array(cw * ch), Y = new Float32Array(cw * ch), P2 = Float64Array.from(poly.flat());
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const k = y * cw + x, i = ((y0 + y) * w + x0 + x) * 4;
        inM[k] = insideDist(P2, x0 + x + 0.5, y0 + y + 0.5) > 0 ? 1 : 0;
        Y[k] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      }
      let best = null;
      for (const kr of [0.17, 0.2, 0.23, 0.26]) {
        const r = kr * ew, r2 = r * r, ro2 = (1.45 * r) * (1.45 * r), stp = Math.max(1, r / 5), R = Math.ceil(1.45 * r);
        for (let cy = 0; cy < ch; cy += stp) for (let cx = 0; cx < cw; cx += stp) {
          if (!inM[(cy | 0) * cw + (cx | 0)]) continue;
          let si = 0, ni = 0, so = 0, no = 0;
          for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(ch, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(cw, Math.ceil(cx + R)); x++) {
            const k = y * cw + x; if (!inM[k]) continue;
            const d2 = (x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy);
            if (d2 < r2) { si += Y[k]; ni++; } else if (d2 < ro2) { so += Y[k]; no++; }
          }
          if (ni < 0.35 * Math.PI * r2 || no < 4) continue;
          const sc = so / no - si / ni;
          if (!best || sc > best.sc) best = { sc, x: x0 + cx, y: y0 + cy, r };
        }
      }
      out.push(best && best.sc > 6 ? [best.x, best.y, best.r] : null);
    }
    return out;
  }




  function aff(g, c, ra, rb, core, A, t, a00n) {
    return { t: 0, cx: c[0], cy: c[1], ux: g.ux, uy: g.uy, ia: 1 / ra, ib: 1 / rb, core, a00: A[0], a00n: a00n == null ? A[0] : a00n, a01: A[1], a10: A[2], a11: A[3], tu: t[0], tv: t[1], R: Math.max(ra, rb) * 1.001 };
  }

  function band(g, c, ra, coreU, up, dn, t) {
    return { t: 1, cx: c[0], cy: c[1], ux: g.ux, uy: g.uy, ia: 1 / ra, coreU, up: Math.max(1e-3, up), dn: Math.max(1e-3, dn), tu: t[0], tv: t[1], R: Math.hypot(ra, Math.max(up, dn)) * 1.001 };
  }

  function pts(points, disps, r) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) { x0 = Math.min(x0, p[0] - r); y0 = Math.min(y0, p[1] - r); x1 = Math.max(x1, p[0] + r); y1 = Math.max(y1, p[1] + r); }
    const q = { t: 2, P: Float64Array.from(points.flat()), Dd: Float64Array.from(disps.flat()), ir2: 1 / (r * r), box: [x0, y0, x1, y1] };


    if (points.length > 8) {
      const cell = Math.max(1e-3, r), K = 1 << 20, g = new Map();
      for (let i = 0; i < points.length; i++) {
        const k = (Math.floor(points[i][0] / cell) + K) * (1 << 22) + (Math.floor(points[i][1] / cell) + K);
        let a = g.get(k); if (!a) g.set(k, a = []); a.push(i);
      }
      q.grid = { cell, g, K };
    }
    return q;
  }

  function clipTo(q, poly, fe) { q.clipP = Float64Array.from(poly.flat()); q.clipFe = Math.max(0.5, fe); q.clipBB = polyBox(q.clipP); return q; }

  function excludeP(q, poly, fe) { q.notP = Float64Array.from(poly.flat()); q.notFe = Math.max(0.5, fe); q.notBB = polyBox(q.notP); return q; }

  const polyBox = (P2) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < P2.length; i += 2) { const x = P2[i], y = P2[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; };


  function insideDist(P2, x, y, bb, pad) {
    const e = pad || 0;
    if (bb && (x < bb[0] - e || x > bb[2] + e || y < bb[1] - e || y > bb[3] + e)) return -1e9;
    const n = P2.length >> 1; let inside = false, md = Infinity;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = P2[i * 2], yi = P2[i * 2 + 1], xj = P2[j * 2], yj = P2[j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      const dx = xj - xi, dy = yj - yi, ll = dx * dx + dy * dy;
      let t = ll > 0 ? ((x - xi) * dx + (y - yi) * dy) / ll : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - xi - t * dx, y - yi - t * dy); if (d < md) md = d;
    }
    return inside ? md : -md;
  }



  function fstretch(g, ctrl, latR, core, vEnd) {
    const v0 = ctrl[0][0], v1 = Math.max(ctrl[ctrl.length - 1][0] + 2, vEnd || 0);
    if (!(v1 > v0 + 2)) return null;
    const c = ctrl.filter((p) => p[0] > v1 - 1e-6).length ? ctrl : ctrl.concat([[v1, 0]]);
    const st = Math.max(0.5, (v1 - v0) / 256), n = Math.ceil((v1 - v0) / st) + 1;
    let tab = new Float32Array(n), any = false;
    for (let i = 0, k = 0; i < n; i++) {
      const v = v0 + i * st;
      while (k < c.length - 2 && v > c[k + 1][0]) k++;
      const a = c[k], b = c[k + 1], t = b[0] > a[0] ? Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))) : 0;
      tab[i] = a[1] + (b[1] - a[1]) * t; if (tab[i]) any = true;
    }
    if (!any) return null;
    const r = Math.max(1, Math.round(n * 0.035));
    for (let pass = 0; pass < 2; pass++) {
      const o = new Float32Array(n);
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { s += tab[j]; c++; } o[i] = s / c; }
      o[0] = tab[0]; o[n - 1] = tab[n - 1]; tab = o;
    }
    const cs = [[-latR, v0], [latR, v0], [-latR, v1], [latR, v1]].map(([u, v]) => [g.c[0] + u * g.ux - v * g.uy, g.c[1] + u * g.uy + v * g.ux]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of cs) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return { t: 5, cx: g.c[0], cy: g.c[1], ux: g.ux, uy: g.uy, v0, st, tab, ia: 1 / latR, core, box: [x0, y0, x1, y1] };
  }
  const boxOf = (q) => (q.t === 2 || q.t >= 3 ? q.box : [q.cx - q.R, q.cy - q.R, q.cx + q.R, q.cy + q.R]);


  function facePrims(g, p, iris) {
    const out = [];
    const s = (k) => liqCurve((Number(p[k]) || 0) / 100);
    const V = (d) => vecV(g, d), U = (d) => vecU(g, d), lm = g.lm;

    for (const side of ['L', 'R']) {
      const e = side === 'L' ? g.eL : g.eR, sg = side === 'L' ? -1 : 1;

      const pu = s('pupil' + side);
      if (pu) {
        const ir = iris && iris[side === 'L' ? 0 : 1], c = ir ? [ir[0], ir[1]] : e.c, r = ir ? ir[2] : Math.max(0.9 * e.ah, 0.4 * e.aw), m = pu * 0.3;
        out.push(clipTo(aff(g, c, 1.9 * r, 1.9 * r, 0.45, [m, 0, 0, m], [0, 0]), polyOf(lm, side === 'L' ? IDX.eyeL : IDX.eyeR), 0.18 * r));
      }
      const ss = s('eyeSize' + side) * 0.25, sh = s('eyeH' + side) * 0.25, sw = s('eyeW' + side) * 0.18;
      const th = s('eyeTilt' + side) * 10 * Math.PI / 180 * (side === 'L' ? 1 : -1);
      const dist = s('eyeDist' + side) * 0.08 * g.D * sg;
      if (!ss && !sh && !sw && !th && !dist) continue;
      const mx = (1 + ss) * (1 + sw), my = (1 + ss) * (1 + sh), co = Math.cos(th), si = Math.sin(th);

      const A = [co * mx - 1, -si * my, si * mx, co * my - 1];
      out.push(aff(g, e.c, 2.0 * e.aw, 1.35 * e.aw, 0.35, A, [dist, 0]));
    }

    const n = g.nose;
    if (s('noseW')) out.push(aff(g, n.c, 1.7 * n.nw, 0.25 * n.len, 0.2, [s('noseW') * 0.25, 0, 0, 0], [0, 0]));
    if (s('noseH')) {
      const toLip = Math.max(g.D * 0.05, Math.abs(g.lv(P(lm, 0), n.c)) * 0.9);
      out.push(band(g, n.c, 1.9 * n.nw, 0.35, 0.75 * n.len, toLip, [0, -s('noseH') * 0.1 * n.len]));
    }

    if (s('noseX')) out.push(excludeP(aff(g, lerp2(P(lm, 168), P(lm, 2), 0.72), 1.9 * n.nw, 0.75 * n.len, 0.62, [0, 0, 0, 0], [s('noseX') * 0.18 * n.nw, 0]), grow(polyOf(lm, IDX.lipsOut), 0.03 * g.D), 0.02 * g.D));
    if (s('bridge')) out.push(aff(g, lerp2(P(lm, 168), P(lm, 4), 0.42), 1.15 * n.nw, 0.5 * n.len, 0.3, [-s('bridge') * 0.22, 0, 0, 0], [0, 0]));
    if (s('alar')) {
      const m = s('alar') * 0.45;
      for (const id of [129, 358]) out.push(aff(g, lerp2(n.c, P(lm, id), 0.72), 0.62 * n.nw, 0.5 * n.nw, 0.3, [m, 0, 0, m], [0, 0]));
    }


    if (s('tip')) { const m = s('tip') * 0.2; out.push(aff(g, lerp2(P(lm, 1), P(lm, 4), 0.7), 1.05 * n.nw, 0.85 * n.nw, 0.55, [m, 0, 0, m], [0, 0])); }

    const m = g.mouth;
    for (const [idx, sg, sd] of [[61, -1, 'L'], [291, 1, 'R']]) {
      const v = s('smile' + sd);
      if (v) out.push(aff(g, P(g.lm, idx), 0.6 * m.mw, 0.55 * m.mw, 0.15, [0, 0, 0, 0], [sg * v * 0.05 * m.mw, -v * 0.12 * m.mw]));
    }
    if (s('lipUp')) {
      const toNose = Math.max(g.D * 0.05, Math.abs(g.lv(P(g.lm, 0), P(g.lm, 2))) * 0.85);
      out.push(band(g, P(g.lm, 0), 0.9 * m.mw, 0.25, toNose, m.up, [0, -s('lipUp') * 0.4 * m.up]));
    }
    if (s('lipLow')) {
      const toChin = Math.max(g.D * 0.05, Math.abs(g.lv(P(g.lm, 152), P(g.lm, 17))) * 0.6);
      out.push(band(g, P(g.lm, 17), 0.9 * m.mw, 0.25, m.low, toChin, [0, s('lipLow') * 0.4 * m.low]));
    }
    const mra = 1.45 * m.mw, mrb = Math.max(1.3 * m.mh, 0.5 * m.mw);
    if (s('mouthWL') || s('mouthWR')) out.push(aff(g, m.c, mra, mrb, 0.45, [s('mouthWR') * 0.2, 0, 0, 0], [0, 0], s('mouthWL') * 0.2));
    if (s('mouthH')) out.push(aff(g, m.c, mra, mrb, 0.45, [0, 0, 0, s('mouthH') * 0.25], [0, 0]));


    if (s('mlip')) {
      const a = s('mlip') * m.up;
      out.push(pts([P(lm, 37), P(lm, 267), P(lm, 39), P(lm, 269), P(lm, 61), P(lm, 291), P(lm, 13), P(lm, 2)],
        [V(-0.42 * a), V(-0.42 * a), V(-0.22 * a), V(-0.22 * a), [0, 0], [0, 0], [0, 0], [0, 0]], 0.6 * m.mw));
      out.push(band(g, P(lm, 0), 0.28 * m.mw, 0.5, Math.max(g.D * 0.05, m.up * 1.6), Math.max(g.D * 0.05, m.up * 1.6), [0, 0.5 * a]));
    }

    const L = faceLen(g, lm), vOf = (id) => g.lv(P(lm, id), g.c);
    if (s('fore')) {
      const p10 = P(lm, 10), fh = Math.max(g.D * 0.3, Math.abs(g.lv(p10, g.brow)));
      out.push(band(g, p10, 0.95 * g.hw, 0.5, 0.9 * fh, fh, [0, -s('fore') * 0.18 * fh]));
    }

    const vChin = vOf(152), vNose = vOf(2), vLipT = vOf(0), vLipB = vOf(17), vBrow = g.lv(g.brow, g.c), vEyeB = Math.max(vOf(145), vOf(374)), neck = vChin + 0.5 * L;
    const lat = 1.3 * g.hw;
    if (s('mid')) { const a = s('mid') * 0.08 * L, q = fstretch(g, [[vBrow, 0], [vEyeB, 0], [vNose, a], [vChin, a], [neck, 0]], lat, 0.7); if (q) out.push(q); }
    if (s('low')) { const a = s('low') * 0.1 * L, q = fstretch(g, [[vNose, 0], [vChin, a], [neck, 0]], lat, 0.7); if (q) out.push(q); }
    if (s('philtrum')) { const a = s('philtrum') * 0.3 * Math.max(g.D * 0.08, vLipT - vNose), q = fstretch(g, [[vNose - 0.08 * g.D, 0], [vNose, 0], [vLipT, a], [vChin, 0]], 0.9 * m.mw, 0.6); if (q) out.push(q); }
    if (s('short')) {
      const a = s('short') * 0.07 * L, vTop = vOf(10);
      const q = fstretch(g, [[vTop - 0.4 * L, 0], [vTop, 0.45 * a], [vBrow, 0.1 * a], [0, 0], [vNose, -0.35 * a], [vChin, -a], [neck, 0]], lat, 0.7); if (q) out.push(q);
    }
    if (s('chin')) {
      const p152 = P(lm, 152), ch = Math.max(g.D * 0.2, Math.abs(g.lv(p152, P(lm, 17))));
      out.push(band(g, p152, 0.75 * g.hw, 0.3, 0.95 * ch, 0.7 * ch, [0, s('chin') * 0.15 * ch]));
    }

    const cen = mean(lm, IDX.oval);
    const contour = (ids, wts, amt, horizontal, sgn) => {
      const pp = [], dd = [];
      for (let i = 0; i < ids.length; i++) {
        const a = P(lm, ids[Math.max(0, i - 1)]), b = P(lm, ids[Math.min(ids.length - 1, i + 1)]), q = P(lm, ids[i]);
        let nx, ny;
        if (horizontal) { nx = g.ux * sgn; ny = g.uy * sgn; }
        else {
          nx = -(b[1] - a[1]); ny = b[0] - a[0];
          const L2 = Math.hypot(nx, ny) || 1; nx /= L2; ny /= L2;
          if (nx * (q[0] - cen[0]) + ny * (q[1] - cen[1]) < 0) { nx = -nx; ny = -ny; }
        }
        pp.push(q); dd.push([nx * amt * wts[i], ny * amt * wts[i]]);
      }
      return { pp, dd };
    };
    if (s('jawL') || s('jawR')) {
      const W = [0.15, 0.4, 0.75, 1.0, 1.0, 0.85, 0.6, 0.35, 0.15];
      const a = contour(IDX.jawL, W, s('jawL') * 0.07 * g.hw, false), b = contour(IDX.jawR, W, s('jawR') * 0.07 * g.hw, false);
      out.push(pts(a.pp.concat(b.pp, [P(lm, 152)]), a.dd.concat(b.dd, [[0, 0]]), 0.5 * g.hw));
    }
    if (s('faceWL') || s('faceWR')) {
      const W = [0.45, 1.0, 0.95, 0.6, 0.25];
      const a = contour(IDX.cheekL, W, s('faceWL') * 0.06 * g.hw, true, -1), b = contour(IDX.cheekR, W, s('faceWR') * 0.06 * g.hw, true, 1);
      out.push(pts(a.pp.concat(b.pp), a.dd.concat(b.dd), 0.55 * g.hw));
    }

    if (s('cheekL') || s('cheekR')) {
      const W = [0.75, 1.0, 0.55, 0, 0];
      const a = contour([127, 234, 93, 132, 58], W, s('cheekL') * 0.065 * g.hw, true, -1), b = contour([356, 454, 323, 361, 288], W, s('cheekR') * 0.065 * g.hw, true, 1);
      out.push(pts(a.pp.concat(b.pp), a.dd.concat(b.dd), 0.42 * g.hw));
    }

    const toMid = (id, k) => { const q = P(lm, id), su = g.lu(q, P(lm, 152)) < 0 ? 1 : -1; return U(su * k); };
    if (s('vface')) {
      const a = s('vface') * 0.085 * g.hw, dn = s('vface') * 0.025 * L;
      const ids = JAW, W = [0.55, 0.9, 1, 0.85, 0.55, 0.22, 0, 0.22, 0.55, 0.85, 1, 0.9, 0.55], DN = [0, 0, 0, 0.1, 0.35, 0.7, 1, 0.7, 0.35, 0.1, 0, 0, 0];
      const pp = ids.map((id) => P(lm, id)).concat([P(lm, 234), P(lm, 454), P(lm, 93), P(lm, 323)]);
      const dd = ids.map((id, i) => add2(toMid(id, a * W[i]), V(dn * DN[i]))).concat([[0, 0], [0, 0], [0, 0], [0, 0]]);
      out.push(pts(pp, dd, 0.45 * g.hw));
    }

    if (s('chinTip')) {
      const a = s('chinTip') * 0.06 * g.hw, dn = s('chinTip') * 0.03 * L;
      const ids = [149, 176, 148, 152, 377, 400, 378], W = [0.4, 0.8, 1, 0, 1, 0.8, 0.4], DN = [0, 0.15, 0.45, 0.8, 0.45, 0.15, 0];
      const pp = ids.map((id) => P(lm, id)).concat([P(lm, 172), P(lm, 397), P(lm, 17)]);
      const dd = ids.map((id, i) => add2(toMid(id, a * W[i]), V(dn * DN[i]))).concat([[0, 0], [0, 0], [0, 0]]);
      out.push(pts(pp, dd, 0.32 * g.hw));
    }

    if (s('small')) {
      const k = s('small') * 0.07, cc = mean(lm, IDX.oval);
      const pp = IDX.oval.map((id) => P(lm, id)), dd = pp.map((q) => [(cc[0] - q[0]) * k, (cc[1] - q[1]) * k]);
      const anc = [g.eL.c, g.eR.c, P(lm, 4), g.mouth.c, P(lm, 168)];
      out.push(pts(pp.concat(anc), dd.concat(anc.map(() => [0, 0])), 0.5 * g.hw));
    }
    return out;
  }

  function buildPrims(faces, params, grp) {
    const out = [];
    (faces || []).forEach((f, i) => {
      let p = params && params[i];
      if (p && grp) { const o = {}; for (const r of LIQ) if (r.g === grp) { if (r.pair) { o[r.k + 'L'] = p[r.k + 'L']; o[r.k + 'R'] = p[r.k + 'R']; } else o[r.k] = p[r.k]; } p = o; }
      if (f && f.lm && p && !faceIsZero(p)) out.push(...facePrims(f.g || geom(f.lm), p, f.iris));
    });
    if (grp) for (const q of out) q.grp = grp;
    return out;
  }


  function liqPrims(faces, fps, pose, shape, frame, cups) {
    const out = [];
    for (const g of ['eye', 'nose', 'mouth', 'face']) out.push(...buildPrims(faces, fps, g));
    const sp = shapePrims(pose, faces, shape, frame, cups); for (const q of sp) q.grp = 'shape';
    return out.concat(sp);
  }


  function evalD(prims, x, y, o) {
    let dx = 0, dy = 0;
    for (let k = 0; k < prims.length; k++) {
      const q = prims[k];
      if (q.t === 2) {
        const b = q.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        const P2 = q.P, Dd = q.Dd, n = P2.length >> 1;
        let sw = 0, sx = 0, sy = 0, prod = 1;
        if (q.grid) {
          const G = q.grid, gi = Math.floor(x / G.cell), gj = Math.floor(y / G.cell);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const a = G.g.get((gi + dx + G.K) * (1 << 22) + (gj + dy + G.K)); if (!a) continue;
            for (let t = 0; t < a.length; t++) {
              const i = a[t], ex = x - P2[i * 2], ey = y - P2[i * 2 + 1], r2 = (ex * ex + ey * ey) * q.ir2;
              if (r2 >= 1) continue;
              const f = (1 - r2) * (1 - r2);
              sw += f; sx += f * Dd[i * 2]; sy += f * Dd[i * 2 + 1]; prod *= 1 - f;
            }
          }
        } else for (let i = 0; i < n; i++) {
          const ex = x - P2[i * 2], ey = y - P2[i * 2 + 1], r2 = (ex * ex + ey * ey) * q.ir2;
          if (r2 >= 1) continue;
          const f = (1 - r2) * (1 - r2);
          sw += f; sx += f * Dd[i * 2]; sy += f * Dd[i * 2 + 1]; prod *= 1 - f;
        }
        if (sw > 0) { const wt = (1 - prod) / sw * (q.gate ? q.gate(x,y) : 1); dx += sx * wt; dy += sy * wt; }
        continue;
      }
      if (q.t === 3) {


        const b = q.box; if (x < b[0] || x > b[2]) continue;
        const tab = q.tab, n = tab.length;
        let u = (y - q.y0) / q.st; u = u < 0 ? 0 : u > n - 1 ? n - 1 : u;
        const i = u | 0, i1 = i + 1 < n ? i + 1 : i, a = u - i;
        dy += tab[i] * (1 - a) + tab[i1] * a;
        continue;
      }
      if (q.t === 4) {
        const b = q.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        const px = x - q.ax, py = y - q.ay, t = (px * q.dx + py * q.dy) * q.iL2, e = (py * q.dx - px * q.dy) * q.iL, ae = Math.abs(e);
        if (ae >= q.R2) continue;
        let wa = 1;
        if (t < 0) { const s = -t * q.L / q.fe; if (s >= 1) continue; wa = 1 - smoother(s); }
        else if (t > 1) { const s = (t - 1) * q.L / q.fe; if (s >= 1) continue; wa = 1 - smoother(s); }
        if (q.tw > 0) { const z = (t - q.tc) / q.tw; wa *= Math.exp(-z * z); }
        const mag = ae <= q.R ? ae : q.R * (1 - smoother((ae - q.R) / (q.R2 - q.R)));
        const d = -q.k * wa * mag * (e < 0 ? -1 : 1);
        dx += d * q.nx; dy += d * q.ny;
        continue;
      }
      if (q.t === 7) {
        const b = q.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        let sx = 0, sy = 0, sw = 0;
        for (const e of q.c) {
          const lx = x - e.cx, ly = y - e.cy, u = lx * e.e1x + ly * e.e1y, v = lx * e.e2x + ly * e.e2y, rho = Math.sqrt((u * e.ia) ** 2 + (v * e.ib) ** 2);
          if (rho >= 2) continue;
          let du = 0, dv = 0, w = 0;
          if (e.s) {

            const tr = rho - 1, ws = rho <= 1 ? 1 : 1 - tr * tr * (3 - 2 * tr), ua = u + 0.1 * e.a, va = v + 0.55 * e.b;
            du += ua * e.s * (0.725 + 0.275 * Math.tanh(ua / (0.3 * e.a))) * ws;
            dv += va * e.s * smooth01(-0.15 * e.b, 0.25 * e.b, va) * ws;
            w = ws;
          }
          if (e.lift && rho < 1.8) { const wl = rho <= 1 ? 1 : 1 - smoother((rho - 1) / 0.8); dv -= e.lift * e.b * wl; w = Math.max(w, wl); }
          if (!w) continue;
          sx += w * (du * e.e1x + dv * e.e2x); sy += w * (du * e.e1y + dv * e.e2y); sw += w;
        }
        if (sw > 0) { dx += sx / sw; dy += sy / sw; }
        continue;
      }
      if (q.t === 5) {
        const b = q.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        const ex = x - q.cx, ey = y - q.cy, lu = ex * q.ux + ey * q.uy, lv = -ex * q.uy + ey * q.ux, tab = q.tab, n = tab.length;
        const u = (lv - q.v0) / q.st; if (u < 0 || u > n - 1) continue;
        const xu = Math.abs(lu) * q.ia; if (xu >= 1) continue;
        const wu = xu <= q.core ? 1 : 1 - smoother((xu - q.core) / (1 - q.core));
        const i = u | 0, i1 = i + 1 < n ? i + 1 : i, a = u - i, dv = (tab[i] * (1 - a) + tab[i1] * a) * wu;
        dx -= dv * q.uy; dy += dv * q.ux;
        continue;
      }
      const ex = x - q.cx, ey = y - q.cy;
      if (ex > q.R || ex < -q.R || ey > q.R || ey < -q.R) continue;
      const lu = ex * q.ux + ey * q.uy, lv = -ex * q.uy + ey * q.ux;
      let du, dv;
      if (q.t === 0) {
        const a = lu * q.ia, b = lv * q.ib, r2 = a * a + b * b;
        if (r2 >= 1) continue;
        const r = Math.sqrt(r2);
        let w = r <= q.core ? 1 : 1 - smoother((r - q.core) / (1 - q.core));
        if (q.clipP) { const d = insideDist(q.clipP, x, y, q.clipBB); if (d < 0) continue; if (d < q.clipFe) w *= smoother(d / q.clipFe); }
        if (q.notP) { const d = insideDist(q.notP, x, y, q.notBB, q.notFe); if (d > -q.notFe) { if (d > 0) continue; w *= smoother(-d / q.notFe); } }
        du = w * ((lu < 0 ? q.a00n : q.a00) * lu + q.a01 * lv + q.tu); dv = w * (q.a10 * lu + q.a11 * lv + q.tv);
      } else {
        const xu = Math.abs(lu) * q.ia; if (xu >= 1) continue;
        const wu = xu <= q.coreU ? 1 : 1 - smoother((xu - q.coreU) / (1 - q.coreU));
        const wv = lv < 0 ? 1 - smoother(-lv / q.up) : 1 - smoother(lv / q.dn);
        const w = wu * wv; if (w <= 0) continue;
        du = w * q.tu; dv = w * q.tv;
      }
      dx += du * q.ux - dv * q.uy; dy += du * q.uy + dv * q.ux;
    }
    o[0] = dx; o[1] = dy;
    return o;
  }




  const MIN_DET = 0.3;


  function buildMap(prims, W, H, step, fz) {
    if (!prims || !prims.length) return null;
    const sampler = (f) => (x, y) => {
      let u = x * f.w / W - 0.5, v = y * f.h / H - 0.5;
      u = u < 0 ? 0 : u > f.w - 1 ? f.w - 1 : u; v = v < 0 ? 0 : v > f.h - 1 ? f.h - 1 : v;
      const i = u | 0, j = v | 0, i1 = i + 1 < f.w ? i + 1 : i, j1 = j + 1 < f.h ? j + 1 : j, a = u - i, b = v - j, d = f.d;
      const r = (d[j * f.w + i] * (1 - a) + d[j * f.w + i1] * a) * (1 - b) + (d[j1 * f.w + i] * (1 - a) + d[j1 * f.w + i1] * a) * b;
      return r < 0 ? 0 : r > 1 ? 1 : r;
    };
    let evalF;
    if (fz && fz.byGrp) {
      const groups = new Map();
      for (const q of prims) { const g = q.grp || ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(q); }
      const parts = [...groups].map(([g, ps]) => ({ ps, at: fz.byGrp[g] ? sampler(fz.byGrp[g]) : null })), t = [0, 0];
      evalF = (x, y, o) => {
        let dx = 0, dy = 0;
        for (const pt of parts) { evalD(pt.ps, x, y, t); if (!t[0] && !t[1]) continue; const k = pt.at ? 1 - pt.at(x, y) : 1; dx += t[0] * k; dy += t[1] * k; }
        o[0] = dx; o[1] = dy; return o;
      };
    } else {
      const fzAt = fz && fz.d ? sampler(fz) : null;
      evalF = (x, y, o) => { evalD(prims, x, y, o); if (fzAt) { const k = 1 - fzAt(x, y); o[0] *= k; o[1] *= k; } return o; };
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of prims) { const b = boxOf(q); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
    if (!(x1 > x0 && y1 > y0)) return null;
    const g = Math.max(1, step | 0);
    const gx0 = Math.floor(x0 / g) * g, gy0 = Math.floor(y0 / g) * g;
    const nx = Math.ceil((x1 - gx0) / g) + 2, ny = Math.ceil((y1 - gy0) / g) + 2, N = nx * ny;
    const fx = new Float32Array(N), fy = new Float32Array(N), o = [0, 0];
    let maxD = 0;


    const one = [0];
    for (const q of prims) {
      one[0] = q;
      const b = boxOf(q), i0 = Math.max(0, Math.floor((b[0] - gx0) / g) - 1), i1 = Math.min(nx - 1, Math.ceil((b[2] - gx0) / g) + 1);
      const j0 = Math.max(0, Math.floor((b[1] - gy0) / g) - 1), j1 = Math.min(ny - 1, Math.ceil((b[3] - gy0) / g) + 1);
      if (i1 < i0 || j1 < j0) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        evalD(one, gx0 + i * g, gy0 + j * g, o);
        const k = j * nx + i; fx[k] += o[0]; fy[k] += o[1];
      }
    }

    if (fz && fz.byGrp) {
      const groups = new Map();
      for (const q of prims) { const gg = q.grp || ''; if (!groups.has(gg)) groups.set(gg, []); groups.get(gg).push(q); }
      const parts = [...groups].map(([gg, ps]) => ({ ps, at: fz.byGrp[gg] ? sampler(fz.byGrp[gg]) : null }));
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = gx0 + i * g, y = gy0 + j * g;
        let dx = 0, dy = 0;
        for (const pt of parts) { evalD(pt.ps, x, y, o); if (!o[0] && !o[1]) continue; const kk = pt.at ? 1 - pt.at(x, y) : 1; dx += o[0] * kk; dy += o[1] * kk; }
        fx[k] = dx; fy[k] = dy;
      }
    } else if (fz && fz.d) {
      const fzAt = sampler(fz);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, kk = 1 - fzAt(gx0 + i * g, gy0 + j * g); fx[k] *= kk; fy[k] *= kk; }
    }
    for (let k = 0; k < N; k++) { const m = Math.abs(fx[k]) + Math.abs(fy[k]); if (m > maxD) maxD = m; }
    if (maxD < 1e-3) return null;

    const minDet = (lam) => {
      let mn = Infinity;
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i;
        const a = lam * (fx[k + 1] - fx[k]) / g, b = lam * (fx[k + nx] - fx[k]) / g, c = lam * (fy[k + 1] - fy[k]) / g, d = lam * (fy[k + nx] - fy[k]) / g;
        const det = (1 + a) * (1 + d) - b * c; if (det < mn) mn = det;
      }
      return mn;
    };
    let lambda = 1;
    if (minDet(1) < MIN_DET) { let lo = 0, hi = 1; for (let it = 0; it < 12; it++) { const mid = (lo + hi) / 2; if (minDet(mid) >= MIN_DET) lo = mid; else hi = mid; } lambda = lo; }
    if (lambda !== 1) for (let k = 0; k < N; k++) { fx[k] *= lambda; fy[k] *= lambda; }



    const sampleF = (x, y) => {
      const u = (x - gx0) / g, v = (y - gy0) / g;
      if (u < 0 || v < 0 || u >= nx - 1 || v >= ny - 1) { o[0] = 0; o[1] = 0; return; }
      const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * nx + i;
      o[0] = (fx[k] * (1 - a) + fx[k + 1] * a) * (1 - b) + (fx[k + nx] * (1 - a) + fx[k + nx + 1] * a) * b;
      o[1] = (fy[k] * (1 - a) + fy[k + 1] * a) * (1 - b) + (fy[k + nx] * (1 - a) + fy[k + nx + 1] * a) * b;
    };
    const bx = new Float32Array(N), by = new Float32Array(N), oN = [0, 0];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, qx = gx0 + i * g, qy = gy0 + j * g;
      let sx = qx - fx[k], sy = qy - fy[k];
      if (fx[k] || fy[k]) {
        for (let it = 0; it < 6; it++) { sampleF(sx, sy); const nx2 = qx - o[0], ny2 = qy - o[1]; const ch = Math.abs(nx2 - sx) + Math.abs(ny2 - sy); sx = nx2; sy = ny2; if (ch < 0.01) break; }
        let ch = 1;
        for (let it = 0; it < 3; it++) { evalF(sx, sy, o); const nx2 = qx - o[0] * lambda, ny2 = qy - o[1] * lambda; ch = Math.abs(nx2 - sx) + Math.abs(ny2 - sy); sx = nx2; sy = ny2; if (ch < 0.0015) break; }

        if (ch >= 0.0015) {
          for (let it = 0; it < 6; it++) {
            evalF(sx, sy, o); const d0x = o[0], d0y = o[1], rx = sx + d0x * lambda - qx, ry = sy + d0y * lambda - qy;
            if (Math.abs(rx) + Math.abs(ry) < 0.0015) break;
            evalF(sx + 0.5, sy, oN); const jxx = (oN[0] - d0x) * 2, jyx = (oN[1] - d0y) * 2;
            evalF(sx, sy + 0.5, oN); const jxy = (oN[0] - d0x) * 2, jyy = (oN[1] - d0y) * 2;
            const A = 1 + lambda * jxx, B = lambda * jxy, Cc = lambda * jyx, Dd = 1 + lambda * jyy, det = A * Dd - B * Cc;
            if (!(Math.abs(det) > 1e-6)) break;
            sx -= (Dd * rx - B * ry) / det; sy -= (A * ry - Cc * rx) / det;
          }
        }
      }
      bx[k] = sx - qx; by[k] = sy - qy;
    }

    const mg = Math.ceil(maxD * lambda) + 2;
    const box = [Math.max(0, Math.floor(x0) - mg), Math.max(0, Math.floor(y0) - mg), Math.min(W, Math.ceil(x1) + mg), Math.min(H, Math.ceil(y1) + mg)];
    return { x0: gx0, y0: gy0, step: g, nx, ny, bx, by, box, lambda, maxD: maxD * lambda };
  }

  function mapAt(map, x, y, o) {
    const u = (x - map.x0) / map.step, v = (y - map.y0) / map.step, nx = map.nx;
    if (u < 0 || v < 0 || u >= nx - 1 || v >= map.ny - 1) { o[0] = 0; o[1] = 0; return o; }
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * nx + i, bx = map.bx, by = map.by;
    o[0] = (bx[k] * (1 - a) + bx[k + 1] * a) * (1 - b) + (bx[k + nx] * (1 - a) + bx[k + nx + 1] * a) * b;
    o[1] = (by[k] * (1 - a) + by[k + 1] * a) * (1 - b) + (by[k + nx] * (1 - a) + by[k + nx + 1] * a) * b;
    return o;
  }



  function sampleBilinear(src, w, h, x, y, out, oi) {
    if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
    if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
    const i = x | 0, j = y | 0, i1 = i + 1 < w ? i + 1 : i, j1 = j + 1 < h ? j + 1 : j, a = x - i, b = y - j;
    const k00 = (j * w + i) * 4, k10 = (j * w + i1) * 4, k01 = (j1 * w + i) * 4, k11 = (j1 * w + i1) * 4;
    const w00 = (1 - a) * (1 - b), w10 = a * (1 - b), w01 = (1 - a) * b, w11 = a * b;
    const A00 = src[k00 + 3] * w00, A10 = src[k10 + 3] * w10, A01 = src[k01 + 3] * w01, A11 = src[k11 + 3] * w11;
    const As = A00 + A10 + A01 + A11;
    if (As <= 0) { out[oi] = out[oi + 1] = out[oi + 2] = out[oi + 3] = 0; return; }
    for (let c = 0; c < 3; c++) out[oi + c] = (src[k00 + c] * A00 + src[k10 + c] * A10 + src[k01 + c] * A01 + src[k11 + c] * A11) / As;
    out[oi + 3] = As;
  }
  const cr = (t) => { const a = Math.abs(t); return a < 1 ? 1.5 * a * a * a - 2.5 * a * a + 1 : a < 2 ? -0.5 * a * a * a + 2.5 * a * a - 4 * a + 2 : 0; };
  function sampleCubic(src, w, h, x, y, out, oi) {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    const wx = [cr(1 + a), cr(a), cr(1 - a), cr(2 - a)], wy = [cr(1 + b), cr(b), cr(1 - b), cr(2 - b)];
    let r = 0, g = 0, bl = 0, al = 0;
    for (let n = 0; n < 4; n++) {
      const yy = Math.min(h - 1, Math.max(0, j - 1 + n)), row = yy * w;
      for (let m = 0; m < 4; m++) {
        const xx = Math.min(w - 1, Math.max(0, i - 1 + m)), k = (row + xx) * 4, wt = wx[m] * wy[n] * src[k + 3];
        r += src[k] * wt; g += src[k + 1] * wt; bl += src[k + 2] * wt; al += wt;
      }
    }
    if (al <= 0.5) { out[oi] = out[oi + 1] = out[oi + 2] = out[oi + 3] = 0; return; }
    out[oi] = r / al; out[oi + 1] = g / al; out[oi + 2] = bl / al; out[oi + 3] = al;
  }





  function warpRGBA(src, w, h, map, cubic, onRow, coarse) {
    const [bx0, by0, bx1, by1] = map.box, ow = bx1 - bx0, oh = by1 - by0;
    const out = new Uint8ClampedArray(ow * oh * 4), tmp = new Float64Array(4), o = [0, 0];
    const samp = cubic ? sampleCubic : sampleBilinear;
    if (coarse >= 2) {
      const C = Math.min(4, coarse | 0), half = C / 2, u32 = new Uint32Array(out.buffer);
      const gs = 1 / map.step, nx = map.nx, ny = map.ny, mbx = map.bx, mby = map.by, mx0 = map.x0, my0 = map.y0;
      for (let y = 0; y < oh; y += C) {
        const cy = by0 + y + half, v = (cy - my0) * gs, vin = v >= 0 && v < ny - 1, j = v | 0, b = v - j, b1 = 1 - b, yE = Math.min(oh, y + C);
        for (let x = 0; x < ow; x += C) {
          const cx = bx0 + x + half;
          let dx = 0, dy = 0;
          if (vin) {
            const u = (cx - mx0) * gs;
            if (u >= 0 && u < nx - 1) {
              const i = u | 0, a = u - i, a1 = 1 - a, k = j * nx + i;
              dx = (mbx[k] * a1 + mbx[k + 1] * a) * b1 + (mbx[k + nx] * a1 + mbx[k + nx + 1] * a) * b;
              dy = (mby[k] * a1 + mby[k + 1] * a) * b1 + (mby[k + nx] * a1 + mby[k + nx + 1] * a) * b;
            }
          }
          let sx = cx - 0.5 + dx, sy = cy - 0.5 + dy;
          sx = sx < 0 ? 0 : sx > w - 1 ? w - 1 : sx; sy = sy < 0 ? 0 : sy > h - 1 ? h - 1 : sy;
          const i0 = sx | 0, j0 = sy | 0, i1 = i0 + 1 < w ? i0 + 1 : i0, j1 = j0 + 1 < h ? j0 + 1 : j0, fa = sx - i0, fb = sy - j0;
          const k00 = (j0 * w + i0) * 4, k10 = (j0 * w + i1) * 4, k01 = (j1 * w + i0) * 4, k11 = (j1 * w + i1) * 4;
          let pix;
          if ((src[k00 + 3] & src[k10 + 3] & src[k01 + 3] & src[k11 + 3]) === 255) {
            const w00 = (1 - fa) * (1 - fb), w10 = fa * (1 - fb), w01 = (1 - fa) * fb, w11 = fa * fb;
            const r = (src[k00] * w00 + src[k10] * w10 + src[k01] * w01 + src[k11] * w11 + 0.5) | 0;
            const g = (src[k00 + 1] * w00 + src[k10 + 1] * w10 + src[k01 + 1] * w01 + src[k11 + 1] * w11 + 0.5) | 0;
            const bl = (src[k00 + 2] * w00 + src[k10 + 2] * w10 + src[k01 + 2] * w01 + src[k11 + 2] * w11 + 0.5) | 0;
            pix = 0xff000000 | (bl << 16) | (g << 8) | r;
          } else {
            samp(src, w, h, sx, sy, tmp, 0);
            const c = (q) => { q = (q + 0.5) | 0; return q < 0 ? 0 : q > 255 ? 255 : q; };
            pix = (c(tmp[3]) << 24) | (c(tmp[2]) << 16) | (c(tmp[1]) << 8) | c(tmp[0]);
          }
          const xE = Math.min(ow, x + C);
          for (let yy = y; yy < yE; yy++) { const ro = yy * ow; for (let xx = x; xx < xE; xx++) u32[ro + xx] = pix; }
        }
      }
      return { x0: bx0, y0: by0, w: ow, h: oh, data: out };
    }
    for (let y = 0; y < oh; y++) {
      const py = by0 + y;
      for (let x = 0; x < ow; x++) {
        const px = bx0 + x, di = (y * ow + x) * 4;
        mapAt(map, px + 0.5, py + 0.5, o);
        if (Math.abs(o[0]) < 0.004 && Math.abs(o[1]) < 0.004) { const si = (py * w + px) * 4; out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = src[si + 3]; continue; }
        samp(src, w, h, px + o[0], py + o[1], tmp, 0);
        out[di] = tmp[0]; out[di + 1] = tmp[1]; out[di + 2] = tmp[2]; out[di + 3] = tmp[3];
      }
      if (onRow && (y & 63) === 63) onRow(y / oh);
    }
    return { x0: bx0, y0: by0, w: ow, h: oh, data: out };
  }

  function warpScalar(f, w, h, map, coarse) {
    const out = Float32Array.from(f), o = [0, 0];
    if (!map) return out;
    const [bx0, by0, bx1, by1] = map.box, st = coarse >= 2 ? Math.min(4, coarse | 0) : 1;
    for (let py = by0; py < by1; py += st) for (let px = bx0; px < bx1; px += st) {
      mapAt(map, px + 0.5 * st, py + 0.5 * st, o);
      if (Math.abs(o[0]) < 0.004 && Math.abs(o[1]) < 0.004) continue;
      let x = px + 0.5 * st - 0.5 + o[0], y = py + 0.5 * st - 0.5 + o[1];
      x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
      const i = x | 0, j = y | 0, i1 = i + 1 < w ? i + 1 : i, j1 = j + 1 < h ? j + 1 : j, a = x - i, b = y - j;
      const v = (f[j * w + i] * (1 - a) + f[j * w + i1] * a) * (1 - b) + (f[j1 * w + i] * (1 - a) + f[j1 * w + i1] * a) * b;
      if (st === 1) out[py * w + px] = v;
      else for (let dy = 0; dy < st && py + dy < by1; dy++) for (let dx = 0; dx < st && px + dx < bx1; dx++) out[(py + dy) * w + px + dx] = v;
    }
    return out;
  }


  function boxPass(src, dst, w, h, r, horiz) {
    const n = 2 * r + 1;
    if (horiz) {
      for (let y = 0; y < h; y++) {
        const o = y * w; let s = 0;
        for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
        let x=0;
        for(;x<Math.min(w,r);x++){dst[o+x]=s/n;s+=src[o+Math.min(w-1,x+r+1)]-src[o];}
        for(;x<w-r-1;x++){dst[o+x]=s/n;s+=src[o+x+r+1]-src[o+x-r];}
        for(;x<w;x++){dst[o+x]=s/n;s+=src[o+w-1]-src[o+x-r];}
      }
    } else {


      const s = new Float64Array(w);
      for (let k = -r; k <= r; k++) { const o = Math.min(h - 1, Math.max(0, k)) * w; for (let x = 0; x < w; x++) s[x] += src[o + x]; }
      for (let y = 0; y < h; y++) {
        const o = y * w, a = Math.min(h - 1, y + r + 1) * w, b = Math.max(0, y - r) * w;
        for (let x = 0; x < w; x++) { dst[o + x] = s[x] / n; s[x] += src[a + x] - src[b + x]; }
      }
    }
  }
  function blur3(src, w, h, r, b) {
    if (r <= 0) return Float32Array.from(src);
    const a = new Float32Array(w*h);
    for (let p = 0; p < 3; p++) { boxPass(p===0?src:a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
    return a;
  }
  function gauss(src, w, h, sigma) {
    if (!(sigma > 0.3)) return Float32Array.from(src);
    const v = sigma * sigma;
    const r = Math.floor((-1 + Math.sqrt(1 + 4 * v)) / 2), v0 = r * (r + 1), v1 = (r + 1) * (r + 2);
    const scratch=new Float32Array(w*h);
    if(r>0 && v===v0)return blur3(src,w,h,r,scratch);
    const B = blur3(src, w, h, r + 1,scratch);
    if (v1 - v < 1e-6) return B;
    const A = r > 0 ? blur3(src, w, h, r,scratch) : src, t = (v - v0) / (v1 - v0);
    for (let i = 0; i < B.length; i++) B[i] = A[i] + (B[i] - A[i]) * t;
    return B;
  }


  function gaussFast(src, w, h, sigma) {
    if (!(sigma >= 6)) return gauss(src, w, h, sigma);
    return gaussDown(src, w, h, sigma, Math.min(8, Math.floor(sigma / 3)));
  }

  function gaussDS(src, w, h, sigma) {
    if (!(sigma >= 3)) return gauss(src, w, h, sigma);
    return gaussDown(src, w, h, sigma, Math.min(8, Math.floor(sigma / 1.5)));
  }
  function gaussDown(src, w, h, sigma, q) {
    const sw = Math.ceil(w / q), sh = Math.ceil(h / q);
    const small = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      const y0 = y * q, y1 = Math.min(h, y0 + q);
      for (let x = 0; x < sw; x++) {
        const x0 = x * q, x1 = Math.min(w, x0 + q);
        let s = 0;
        for (let yy = y0; yy < y1; yy++) { const o = yy * w; for (let xx = x0; xx < x1; xx++) s += src[o + xx]; }
        small[y * sw + x] = s / ((y1 - y0) * (x1 - x0));
      }
    }
    const b = gauss(small, sw, sh, sigma / q), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let v = (y + 0.5) / q - 0.5; v = v < 0 ? 0 : v > sh - 1 ? sh - 1 : v;
      const j = v | 0, j1 = j + 1 < sh ? j + 1 : j, fb = v - j;
      for (let x = 0; x < w; x++) {
        let u = (x + 0.5) / q - 0.5; u = u < 0 ? 0 : u > sw - 1 ? sw - 1 : u;
        const i = u | 0, i1 = i + 1 < sw ? i + 1 : i, fa = u - i;
        out[y * w + x] = (b[j * sw + i] * (1 - fa) + b[j * sw + i1] * fa) * (1 - fb) + (b[j1 * sw + i] * (1 - fa) + b[j1 * sw + i1] * fa) * fb;
      }
    }
    return out;
  }

  function boxOfMap(m, w, h, thr, pad) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const o = y * w; let any = false;
      for (let x = 0; x < w; x++) if (m[o + x] > thr) { any = true; if (x < x0) x0 = x; if (x > x1) x1 = x; }
      if (any) { if (y < y0) y0 = y; y1 = y; }
    }
    if (x1 < 0) return null;
    return [Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(w, x1 + 1 + pad), Math.min(h, y1 + 1 + pad)];
  }
  const cropF = (src, w, b) => { const cw = b[2] - b[0], ch = b[3] - b[1], o = new Float32Array(cw * ch); for (let y = 0; y < ch; y++) o.set(src.subarray((b[1] + y) * w + b[0], (b[1] + y) * w + b[2]), y * cw); return o; };













  const NG_KEEP = 0.3, NG_EPS = 0.042, NG_STRUCT = 0.08, NG_BIG_STRUCT = 0.12;
  function ngSigmas(F, size) {
    const sz = (size == null ? NG_DEFAULTS.size : size) / 100;
    const s0 = Math.max(0.7, 0.0045 * F), s1 = Math.max(s0 * 2, 0.012 * F), s2 = Math.max(s1 * 2, F * (0.03 + 0.05 * sz));
    return { s0, s1, s2, s3: s2 * 3, ss: s0, sl: s2 };
  }

  function ngField(Y, S, w, h, F, size, zone) {
    if(zone && zone.bounds){
      const b=zone.bounds,halo=Math.ceil(ngSigmas(F,size).s3*3.5)+6;

      const sg=ngSigmas(F,size),factor=s=>s>=3?Math.min(8,Math.floor(s/1.5)):1;
      const gcd=(a,b)=>b?gcd(b,a%b):a;
      const a=factor(sg.s2),d=factor(sg.s3),align=sg.s0>=2?24:a*d/gcd(a,d);
      const r=[Math.max(0,Math.floor((b[0]-halo)/align)*align),Math.max(0,Math.floor((b[1]-halo)/align)*align),
        Math.min(w,Math.ceil((b[2]+halo)/16)*16),Math.min(h,Math.ceil((b[3]+halo)/16)*16)];
      const cw=r[2]-r[0],ch=r[3]-r[1];
      if(cw*ch<.78*w*h){
        const fs=ngField(cropF(Y,w,r),cropF(S,w,r),cw,ch,F,size);
        fs.stride=w;fs.ox=r[0];fs.oy=r[1];
        if(fs.box)fs.box=b;
        return fs;
      }
    }
    const n = w * h, sg = ngSigmas(F, size);

    const q = sg.s0 >= 2 ? Math.min(4, Math.max(2, Math.floor(sg.s0 / 0.9))) : 1;
    if (q > 1) {
      const sw = Math.ceil(w / q), sh = Math.ceil(h / q), Ys = new Float32Array(sw * sh), Ss = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        let a = 0, b = 0, c = 0;
        for (let yy = y * q; yy < Math.min(h, y * q + q); yy++) for (let xx = x * q; xx < Math.min(w, x * q + q); xx++) { const i = yy * w + xx; a += Y[i]; b += S[i]; c++; }
        Ys[y * sw + x] = a / c; Ss[y * sw + x] = b / c;
      }
      const fs = ngField(Ys, Ss, sw, sh, F / q, size), d1 = new Float32Array(n), dD = new Float32Array(n), yb = Float32Array.from(Y);
      for (let y = 0; y < h; y++) {
        let v = (y + 0.5) / q - 0.5; v = v < 0 ? 0 : v > sh - 1 ? sh - 1 : v;
        const j = v | 0, j1 = j + 1 < sh ? j + 1 : j, fb = v - j;
        for (let x = 0; x < w; x++) {
          const i0 = y * w + x; if (S[i0] <= 0.001) continue;
          let u = (x + 0.5) / q - 0.5; u = u < 0 ? 0 : u > sw - 1 ? sw - 1 : u;
          const i = u | 0, i1 = i + 1 < sw ? i + 1 : i, fa = u - i;
          const k00 = j * sw + i, k10 = j * sw + i1, k01 = j1 * sw + i, k11 = j1 * sw + i1;
          const w00 = (1 - fa) * (1 - fb), w10 = fa * (1 - fb), w01 = (1 - fa) * fb, w11 = fa * fb;
          d1[i0] = fs.d1[k00] * w00 + fs.d1[k10] * w10 + fs.d1[k01] * w01 + fs.d1[k11] * w11;
          dD[i0] = fs.dD[k00] * w00 + fs.dD[k10] * w10 + fs.dD[k01] * w01 + fs.dD[k11] * w11;
          yb[i0] = fs.yb[k00] * w00 + fs.yb[k10] * w10 + fs.yb[k01] * w01 + fs.yb[k11] * w11;
        }
      }

      return { d1, dD, yb, w, box: boxOfMap(S, w, h, 0.001, 0) };
    }
    const d1 = new Float32Array(n), dD = new Float32Array(n), yb = Float32Array.from(Y);

    const bx = boxOfMap(S, w, h, 0.02, Math.ceil(sg.s3 * 3) + 2);
    if (!bx) return { d1, dD, yb, w, box: null };
    const cw = bx[2] - bx[0], ch = bx[3] - bx[1], cn = cw * ch;
    const Yc = cropF(Y, w, bx), Sc = cropF(S, w, bx), SY = new Float32Array(cn);
    for (let i = 0; i < cn; i++) SY[i] = Sc[i] * Yc[i];

    const N = (s) => { const a = gaussDS(SY, cw, ch, s), b = gaussDS(Sc, cw, ch, s); for (let i = 0; i < cn; i++) a[i] /= b[i] + 1e-4; return { v: a, d: b }; };
    const n0 = N(sg.s0), n2 = N(sg.s2), n3 = N(sg.s3);


    const I = n0.v, rb = Math.max(2, Math.round(sg.s2 * 1.5)), eps = NG_EPS * NG_EPS;
    const wS = boxMean(Sc, cw, ch, rb), tI = new Float32Array(cn), tII = new Float32Array(cn);
    for (let i = 0; i < cn; i++) { tI[i] = Sc[i] * I[i]; tII[i] = tI[i] * I[i]; }
    const mI = boxMean(tI, cw, ch, rb), mII = boxMean(tII, cw, ch, rb), tA = tI, tB = tII;
    for (let i = 0; i < cn; i++) {
      const d = wS[i] + 1e-4, mu = mI[i] / d, va = Math.max(0, mII[i] / d - mu * mu), a = va / (va + eps);
      tA[i] = Sc[i] * a; tB[i] = Sc[i] * (mu - a * mu);
    }
    const mA = boxMean(tA, cw, ch, rb), mB = boxMean(tB, cw, ch, rb);
    const c1 = new Float32Array(cn), cD = new Float32Array(cn);
    for (let i = 0; i < cn; i++) {
      const s = Sc[i]; if (s <= 0.001) continue;
      const wt = s * smooth01(0.12, 0.45, n2.d[i]);
      if (wt <= 0) continue;
      const d = wS[i] + 1e-4, T = (mA[i] / d) * I[i] + mB[i] / d, bS = I[i] - T, bB = n2.v[i] - n3.v[i];
      c1[i] = -bS * (1 - NG_KEEP) * Math.exp(-(bS * bS) / (NG_STRUCT * NG_STRUCT)) * wt;
      cD[i] = bB * 0.6 * Math.exp(-(bB * bB) / (NG_BIG_STRUCT * NG_BIG_STRUCT)) * wt * smooth01(0.3, 0.7, n3.d[i]);
      yb[(bx[1] + ((i / cw) | 0)) * w + bx[0] + (i % cw)] = I[i];
    }

    const sm = sg.s0 * 0.5;
    if (sm > 0.6) {
      const gS = new Float32Array(cn); for (let i = 0; i < cn; i++) gS[i] = c1[i] * Sc[i];
      const a = gauss(gS, cw, ch, sm), b = gauss(Sc, cw, ch, sm);
      for (let i = 0; i < cn; i++) if (c1[i]) c1[i] = a[i] / (b[i] + 1e-4);
    }
    for (let y = 0; y < ch; y++) { d1.set(c1.subarray(y * cw, (y + 1) * cw), (bx[1] + y) * w + bx[0]); dD.set(cD.subarray(y * cw, (y + 1) * cw), (bx[1] + y) * w + bx[0]); }
    return { d1, dD, yb, w, box: bx };
  }



  function ngGray(fs, zone, ng, n, reuse) {
    const out = reuse && reuse.length === n ? reuse.fill(0) : new Float32Array(n);
    out.nz = null;
    if (!fs) return out;
    const kF = (ng.amt || 0) / 100, kB = (ng.body || 0) / 100, kD = (ng.depth || 0) / 100, kDB = (ng.depthB || 0) / 100;
    if (!kF && !kB && !kD && !kDB) return out;
    const d1 = fs.d1, dD = fs.dD, yb = fs.yb;
    if (fs.box === null) return out;

    const W = fs.stride || (fs.box && fs.w ? fs.w : n), B = fs.box && fs.w ? fs.box : [0, 0, n, 1];
    let nx0 = Infinity, ny0 = -1, nx1 = -1, ny1 = -1;
    for (let yy = B[1]; yy < B[3]; yy++) {
      let r0 = -1, r1 = -1;
      const shift=fs.stride?(yy-fs.oy)*fs.w-fs.ox-yy*W:0;
      for (let i = yy * W + B[0], iE = yy * W + B[2]; i < iE; i++) {
        const j=i+shift,a = d1[j], b = dD[j]; if (!a && !b) continue;
        const z = zone ? zone[i] : 1, k = kF * z + kB * (1 - z);
        const delta = k * a + (kD * z + kDB * (1 - z)) * b;
        if (!delta) continue;
        const y = yb[j] < 0.001 ? 0.001 : yb[j] > 0.999 ? 0.999 : yb[j];
        const f = delta < 0 ? y * (1 - y) : Math.sqrt(y) - y;
        out[i] = delta / (2 * Math.max(0.02, f));
        if (r0 < 0) r0 = i; r1 = i;
      }
      if (r0 >= 0) { const o = yy * W; if (r0 - o < nx0) nx0 = r0 - o; if (r1 - o + 1 > nx1) nx1 = r1 - o + 1; if (ny0 < 0) ny0 = yy; ny1 = yy + 1; }
    }

    out.nz = W === n ? undefined : ny0 >= 0 ? [nx0, ny0, nx1, ny1] : null;
    return out;
  }

  const grayOf = (g1v, k) => { const G = 0.5 + k * g1v; return G <= 0 ? 0 : G >= 1 ? 255 : Math.round(G * 255); };

  function softLight(b, G) { return G <= 0.5 ? b - (1 - 2 * G) * b * (1 - b) : b + (2 * G - 1) * (Math.sqrt(b) - b); }
  function lumaOf(rgba, n) { const Y = new Float32Array(n); for (let i = 0; i < n; i++) Y[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255; return Y; }

  function faceZone(faces, w, h, F) {
    const zone = new Float32Array(w * h);
    if (!faces || !faces.length) return zone;
    for (const f of faces) { const g = f.g || geom(f.lm); fillPoly(zone, w, h, grow(polyOf(f.lm, IDX.oval), g.D * 0.25), 1); }
    const sigma=Math.max(1,(F||Math.max(w,h)*.15)*.03);
    const b=boxOfMap(zone,w,h,.001,Math.ceil(sigma*4)+4);
    if(!b)return zone;
    const cw=b[2]-b[0],ch=b[3]-b[1];
    const z=gaussFast(cropF(zone,w,b),cw,ch,sigma);
    for(let i=0;i<z.length;i++)z[i]=Math.min(1,z[i]);
    for(let y=0;y<ch;y++)zone.set(z.subarray(y*cw,(y+1)*cw),(y+b[1])*w+b[0]);
    zone.bounds=b;
    return zone;
  }



  function ycc(r, g, b) { return [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, 128 + 0.5 * r - 0.418688 * g - 0.081312 * b]; }
  function skinModel(rgba, w, h, faces) {
    const ys = [], cbs = [], crs = [];
    for (const f of faces || []) {
      const g = f.g || geom(f.lm), rad = Math.max(1, Math.round(g.D * 0.06));
      for (const id of IDX.skinSample) {
        const p = P(f.lm, id), cx = Math.round(p[0]), cy = Math.round(p[1]);
        for (let y = cy - rad; y <= cy + rad; y++) for (let x = cx - rad; x <= cx + rad; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h || (x - cx) * (x - cx) + (y - cy) * (y - cy) > rad * rad) continue;
          const k = (y * w + x) * 4; if (rgba[k + 3] < 200) continue;
          const t = ycc(rgba[k], rgba[k + 1], rgba[k + 2]); ys.push(t[0]); cbs.push(t[1]); crs.push(t[2]);
        }
      }
    }

    if (ys.length < 30) return { mb: 102, mr: 153, i00: 1 / 144, i01: 0, i11: 1 / 100, ymed: 150, generic: true };
    const ord = ys.map((v, i) => i).sort((a, b) => ys[a] - ys[b]);
    const keep = ord.slice(Math.floor(ord.length * 0.1), Math.ceil(ord.length * 0.92));
    let mb = 0, mr = 0; for (const i of keep) { mb += cbs[i]; mr += crs[i]; } mb /= keep.length; mr /= keep.length;
    let sbb = 0, srr = 0, sbr = 0; for (const i of keep) { const a = cbs[i] - mb, b = crs[i] - mr; sbb += a * a; srr += b * b; sbr += a * b; }
    sbb = sbb / keep.length + 9; srr = srr / keep.length + 9; sbr /= keep.length;
    const det = sbb * srr - sbr * sbr;
    const model={ mb, mr, i00:srr/det, i01:-sbr/det, i11:sbb/det, ymed:ys[keep[keep.length>>1]] };
    if(faces.length>1){
      model.local=faces.map(f=>{
        const g=f.g||geom(f.lm),stat=skinModel(rgba,w,h,[f]);
        return {stat,x:g.c[0]-g.uy*g.D*.48,y:g.c[1]+g.ux*g.D*.48,r:g.hw*1.65};
      }).filter(f=>!f.stat.generic);
    }
    return model;
  }

  function skinDist(rgba, w, h, m) {
    const n = w * h, d = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (!m) { d[i] = 0; continue; }
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      const Y = 0.299 * r + 0.587 * g + 0.114 * b, cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b - m.mb, crr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b - m.mr;
      const md = cb * cb * m.i00 + 2 * cb * crr * m.i01 + crr * crr * m.i11;
      const dark = Math.max(0, m.ymed * 0.4 - Y) / Math.max(8, m.ymed * 0.15);
      d[i] = Math.sqrt(md + dark * dark);
    }
    if(m?.local?.length){
      const weights=new Float32Array(w*h);
      for(const {x,y,r,stat:t} of m.local){
        for(let v=Math.max(0,Math.floor(y-r));v<Math.min(h,y+r);v++)for(let u=Math.max(0,Math.floor(x-r));u<Math.min(w,x+r);u++){
          const i=v*w+u,k=((x-u)**2+(y-v)**2)/(r*r);
          if(k>=1||1-k<=weights[i])continue;
          weights[i]=1-k;
          const a=rgba[i*4],b=rgba[i*4+1],c=rgba[i*4+2],Y=.299*a+.587*b+.114*c;
          const cb=128-.168736*a-.331264*b+.5*c-t.mb,cr=128+.5*a-.418688*b-.081312*c-t.mr;
          const dark=Math.max(0,t.ymed*.4-Y)/Math.max(8,t.ymed*.15);
          const dist=Math.sqrt(cb*cb*t.i00+2*cb*cr*t.i01+cr*cr*t.i11+dark*dark);
          d[i]+=(dist-d[i])*(1-smooth01(.5,1,k));
        }
      }
    }
    return d;
  }

  function fillPoly(mask, w, h, poly, val) {
    let y0 = Infinity, y1 = -Infinity;
    for (const p of poly) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(h - 1, Math.ceil(y1));
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5; xs.length = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = xa; x <= xb; x++) mask[y * w + x] = val;
      }
    }
  }

  function grow(poly, m) {
    let cx = 0, cy = 0; for (const p of poly) { cx += p[0]; cy += p[1]; } cx /= poly.length; cy /= poly.length;
    return poly.map((p) => { const dx = p[0] - cx, dy = p[1] - cy, L = Math.hypot(dx, dy) || 1; return [p[0] + dx / L * m, p[1] + dy / L * m]; });
  }
  const polyOf = (lm, ids) => ids.map((i) => P(lm, i));



  function allowMask(w, h, faces, person, opt) {
    const segOn = !!(opt && opt.skinSeg), rgba = (opt && opt.rgba) || null;
    const n = w * h, A = new Float32Array(n);
    if (person) for (let i = 0; i < n; i++) A[i] = person[i]; else A.fill(1);
    const tmp = new Float32Array(n), cut = new Float32Array(n);
    for (const f of faces || []) {
      const g = f.g || geom(f.lm), lm = f.lm;
      if (!segOn) {
        const oval = polyOf(lm, IDX.oval), ovalG = grow(oval, g.D * 0.04);
        let ocx = 0, ocy = 0; for (const p of oval) { ocx += p[0]; ocy += p[1]; } ocx /= oval.length; ocy /= oval.length;
        let rad = 0; for (const p of oval) rad = Math.max(rad, Math.hypot(p[0] - ocx, p[1] - ocy));
        const zone = rad * 1.35;
        fillPoly(tmp, w, h, ovalG, 1);
        const chinV = g.lv(P(lm, 152), g.c);
        const zx0 = Math.max(0, Math.floor(ocx - zone)), zx1 = Math.min(w - 1, Math.ceil(ocx + zone)), zy0 = Math.max(0, Math.floor(ocy - zone)), zy1 = Math.min(h - 1, Math.ceil(ocy + zone));
        for (let y = zy0; y <= zy1; y++) for (let x = zx0; x <= zx1; x++) {
          const i = y * w + x;
          if (tmp[i] || (x + 0.5 - ocx) ** 2 + (y + 0.5 - ocy) ** 2 > zone * zone) continue;
          const q = [x + 0.5, y + 0.5], v = g.lv(q, g.c), u = Math.abs(g.lu(q, g.c));
          if (v > chinV - g.D * 0.1 && u < g.hw * 0.95) continue;
          A[i] = 0;
        }
        fillPoly(tmp, w, h, ovalG, 0);
      }
      fillPoly(cut, w, h, grow(polyOf(lm, IDX.eyeL), g.eL.aw * 0.35), 1);
      fillPoly(cut, w, h, grow(polyOf(lm, IDX.eyeR), g.eR.aw * 0.35), 1);
      fillPoly(cut, w, h, grow(polyOf(lm, IDX.browL), g.D * 0.05), 1);
      fillPoly(cut, w, h, grow(polyOf(lm, IDX.browR), g.D * 0.05), 1);
      fillPoly(cut, w, h, grow(polyOf(lm, IDX.lipsOut), g.D * 0.03), 1);


      const nose = grow(polyOf(lm, [98, 97, 2, 326, 327, 294, 278, 344, 440, 275, 4, 45, 220, 115, 48, 64]), g.D * 0.01);
      if (rgba) {
        fillPoly(tmp, w, h, nose, 1);
        const b = ptsBox(nose, 1), x0 = Math.max(0, Math.floor(b[0])), y0 = Math.max(0, Math.floor(b[1])), x1 = Math.min(w, Math.ceil(b[2])), y1 = Math.min(h, Math.ceil(b[3]));
        const ys = [];
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x; if (tmp[i]) ys.push(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]); }
        if (ys.length > 8) {
          ys.sort((a, c) => a - c);
          const lim = ys[Math.floor(ys.length * 0.6)] * 0.55;
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x; if (tmp[i] && 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2] < lim) cut[i] = 1; }
        }
        fillPoly(tmp, w, h, nose, 0);
      } else fillPoly(cut, w, h, nose, 1);
    }
    for (let i = 0; i < n; i++) if (cut[i]) A[i] = 0;
    const D0 = faces && faces.length ? Math.max(...faces.map((f) => (f.g || geom(f.lm)).D)) : Math.max(w, h) * 0.05;
    const s = gauss(A, w, h, Math.max(0.8, D0 * 0.015));
    for (let i = 0; i < n; i++) s[i] = Math.min(s[i], person ? person[i] : 1);
    return s;
  }

  function skinFrom(d, A, tol) {
    const t = 1.5 + 3 * ((tol == null ? NG_DEFAULTS.tol : tol) / 100), lo = 0.6 * t, hi = 1.4 * t;
    const S = new Float32Array(A.length);
    for (let i = 0; i < S.length; i++) S[i] = A[i] * (1 - smooth01(lo, hi, d[i]));
    return S;
  }

  function faceScale(faces, w, h) {
    let F = 0;
    for (const f of faces || []) { const g = f.g || geom(f.lm); F = Math.max(F, g.hw * 2); }
    return F || Math.max(w, h) * 0.15;
  }







  function paintStroke(m, w, h, st, rect) {
    const [rx, ry, rw, rh] = rect || [0, 0, 1, 1];
    const L = Math.max(w / rw, h / rh), R = Math.max(0.5, st.r * L), R2 = R * R, ps = st.pts;
    if (!ps || !ps.length) return;
    const fe = st.f == null ? 0.5 : Math.max(0, Math.min(1, st.f)), inner = Math.max(0, Math.min(1 - fe, 1 - 1 / R));
    const P2 = ps.map((p) => [(p[0] - rx) / rw * w, (p[1] - ry) / rh * h]);
    const seg = P2.length === 1 ? [[P2[0], P2[0]]] : P2.slice(1).map((p, i) => [P2[i], p]);
    for (const [a, b] of seg) {
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - R)), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + R));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - R)), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + R));
      const dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - a[0], py = y + 0.5 - a[1];
        let t = ll > 0 ? (px * dx + py * dy) / ll : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - t * dx, ey = py - t * dy, d2 = ex * ex + ey * ey;
        if (d2 >= R2) continue;
        const v = 1 - smooth01(inner, 1, Math.sqrt(d2) / R), i = y * w + x;
        if (v > m[i]) m[i] = v;
      }
    }
  }

  function strokeMasks(strokes, w, h, rect) {
    if (!strokes || !strokes.length) return { add: null, erase: null, any: false };
    const add = new Float32Array(w * h), erase = new Float32Array(w * h);
    const tmp = new Float32Array(w * h);
    for (const st of strokes) {
      tmp.fill(0); paintStroke(tmp, w, h, st, rect);
      const a = st.add ? add : erase, b = st.add ? erase : add;
      for (let i = 0; i < tmp.length; i++) if (tmp[i] > 0) { if (tmp[i] > a[i]) a[i] = tmp[i]; b[i] *= 1 - tmp[i]; }
    }
    return { add, erase, any: true };
  }

  function applyStrokes(S, sm) {
    if (!sm || !sm.any) return S;
    const o = new Float32Array(S.length);
    for (let i = 0; i < S.length; i++) o[i] = Math.max(S[i], sm.add[i]) * (1 - sm.erase[i]);
    return o;
  }


  const MASK_SECS = ['ng', 'skin', 'blem', 'line', 'jaw', 'mkup', 'eye', 'nose', 'mouth', 'face', 'shape'];
  const LIQ_SECS = ['jaw', 'eye', 'nose', 'mouth', 'face', 'shape'];
  const strokesOf = (strokes, sec) => (strokes || []).filter((s) => !s.sec || s.sec === sec);
  function normStrokes(a) {
    return (Array.isArray(a) ? a : []).slice(0, 400).map((s) => {
      const o = {
        add: !!(s && s.add), r: Math.max(0.001, Math.min(0.2, Number(s && s.r) || 0.02)),
        pts: (Array.isArray(s && s.pts) ? s.pts : []).slice(0, 4000).filter((q) => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1])).map((q) => [+q[0], +q[1]]),
      };
      if (s && MASK_SECS.includes(s.sec)) o.sec = s.sec;
      if (s && s.f != null && Number.isFinite(+s.f)) o.f = Math.max(0, Math.min(1, +s.f));
      return o;
    }).filter((s) => s.pts.length);
  }










  const RT = [
    { g: 'skin', k: 'smooth', lab: '脸部磨皮', gain: 1, tip: '脸部磨皮：斑驳、坑洼、不匀的明暗颜色抹平，毛孔颗粒稍微减淡；鼻翼、唇边、眼皮这些五官轮廓不动（脸以外的皮肤见下面「身体磨皮」）' },
    { g: 'skin', k: 'even', lab: '均肤', gain: 1, tip: '高低频均肤：大一档的颜色和明暗不匀（发红、发黄、暗沉的一片）往周围肤色拉，五官立体感不动' },
    { g: 'skin', k: 'tone', lab: '统一肤色', gain: 1, tip: '整个人的皮肤（脸、脖子、手臂…）颜色统一：发红、发黄的那几块往大多数皮肤的肤色拉，亮度不动' },
    { g: 'skin', k: 'bsmooth', lab: '身体磨皮', gain: 1, tip: '脸以外的皮肤磨皮（同上：不匀的抹平、毛孔稍微减淡、轮廓不动）' },
    { g: 'blem', k: 'spot', lab: '祛斑痘', gain: 1, tip: '脸上的痘痘、痘印、小斑点（红的、深的小点）' },
    { g: 'blem', k: 'shine', lab: '油光', gain: 0.85, tip: '额头、鼻子、脸颊上发白的油光' },
    { g: 'blem', k: 'darkc', lab: '黑眼圈', pair: true, gain: 0.85, tip: '下眼睑下面发青发暗的那一片，往周围肤色拉' },
    { g: 'blem', k: 'bags', lab: '眼袋', pair: true, gain: 0.9, tip: '眼袋下沿那道阴影提亮（鼓包的形状不动）' },
    { g: 'line', k: 'fore', lab: '抬头纹', gain: 1, tip: '额头上横的纹' },
    { g: 'line', k: 'lip', lab: '唇纹', gain: 0.85, tip: '嘴唇上的竖纹抹平（唇线不动）' },
    { g: 'line', k: 'crow', lab: '眼周纹', pair: true, gain: 1, tip: '眼尾鱼尾纹 + 下眼睑细纹' },
    { g: 'line', k: 'bunny', lab: '鼻背纹', gain: 1, tip: '鼻梁两边皱鼻子出来的纹' },
    { g: 'line', k: 'naso', lab: '法令纹', pair: true, gain: 0.9, tip: '鼻翼到嘴角那道沟：淡化，不会抹平（抹平了不像本人）' },
    { g: 'line', k: 'cheekl', lab: '脸颊纹', pair: true, gain: 1, tip: '脸颊上的细纹' },
    { g: 'line', k: 'mario', lab: '木偶纹', pair: true, gain: 0.9, tip: '嘴角往下巴那道纹：淡化' },
    { g: 'line', k: 'peri', lab: '唇周纹', gain: 1, tip: '嘴唇外面一圈的细纹（上唇上方那排竖纹）' },
    { g: 'line', k: 'neck', lab: '颈纹', gain: 1, tip: '脖子上横的纹' },
    { g: 'line', k: 'sidef', lab: '副乳', gain: 1, tip: '腋下到胸侧那一块的褶皱纹理抹平、褶子的阴影提亮（要认得出肩膀和胯）' },

    { g: 'jaw', k: 'jawLift', lab: '双下巴消除', gain: 1, tip: '识别颏下第二道暗褶，局部提拉并修复阴影。识别不准时可画线指定下颌边界' },
    { g: 'jaw', k: 'jawLine', lab: '下颌线清晰度', gain: 1, tip: '沿真实下巴下缘恢复明暗交界，保留脸型' },
    { g: 'jaw', k: 'neckSoft', lab: '颈部褶皱淡化', gain: 1, tip: '减淡下巴与颈部交界处的细褶和暗纹' },
    { g: 'mkup', k: 'basecoat', lab: '轻透底妆', gain: 1, tip: '按每张脸的肤色减少局部色差，保留皮肤明暗与纹理' },
    { g: 'mkup', k: 'shadow', lab: '渐变眼影', pair: true, col: true, gain: 1, tip: '沿上睑分层晕染，内眼角浅、眼尾深' },
    { g: 'mkup', k: 'liner', lab: '眼线', pair: true, gain: 1, tip: '沿睫毛根部描线，在眼尾自然变细' },
    { g: 'mkup', k: 'lashes', lab: '睫毛', pair: true, gain: 1, tip: '顺着眼睑走势补充细睫毛' },
    { g: 'mkup', k: 'lipc', lab: '唇色浓度', bi: true, col: true, gain: 1.45, tip: '往右=嘴唇颜色更饱满红润（跟随 AI=按原来的唇色加深；自己挑了颜色=像 PS「颜色」混合那样换成这个颜色，唇纹明暗不变），往左=唇色变淡' },
    { g: 'mkup', k: 'blush', lab: '腮红', pair: true, bi: true, col: true, gain: 1.6, tip: '往右=苹果肌一团淡淡的颜色（跟随 AI=粉色；自己挑了颜色=按「颜色」混合换成这个颜色），往左=脸颊原有的红晕变淡' },
    { g: 'mkup', k: 'contour', lab: '修容', pair: true, bi: true, gain: 2.6, tip: '往右=颧骨下、下颌边、鼻侧压暗，脸更立体；往左=这几处原有的阴影提亮' },
    { g: 'mkup', k: 'hilite', lab: '高光', pair: true, bi: true, gain: 1.5, tip: '往右=脸上本来就亮的地方（鼻梁、额头、颧骨、下巴）再提亮；往左=把这些高光压下去' },
    { g: 'mkup', k: 'brow', lab: '眉毛', pair: true, bi: true, col: true, gain: 1.5, tip: '往右=眉毛加深、稀的地方补一点，往左=眉毛变淡' },
    { g: 'mkup', k: 'aegyo', lab: '卧蚕', pair: true, bi: true, gain: 1.6, tip: '往右=下眼睑下面那条卧蚕提亮、下沿一点阴影，往左=卧蚕变平' },
    { g: 'mkup', k: 'eyeb', lab: '亮眼', pair: true, bi: true, gain: 1.4, tip: '往右=眼睛提亮、黑白更分明、眼白去红血丝，往左=眼神变柔' },
    { g: 'body', k: 'bodyb', lab: '身体瑕疵', gain: 1, tip: '身上（脸以外）的痘、斑、小疤' },
    { g: 'body', k: 'stretch', lab: '妊娠纹', gain: 1, tip: '肚子、胯、大腿上的条纹（新的红紫纹好去，老的白纹只能变淡）' },
  ];
  const RT_KEYS = RT.map((r) => r.k), RT_MAP = {};
  for (const r of RT) RT_MAP[r.k] = r;

  const rtSec = (k) => { const g = RT_MAP[rtBase(k)] && RT_MAP[rtBase(k)].g; return g === 'body' ? 'blem' : g; };
  const RT_VKEYS = [];
  for (const r of RT) { if (r.pair) RT_VKEYS.push(r.k + 'L', r.k + 'R'); else RT_VKEYS.push(r.k); }
  const zeroRt = () => { const o = {}; for (const k of RT_VKEYS) o[k] = 0; return o; };

  function normRt(p) {
    const o = zeroRt();
    if (p && typeof p === 'object') for (const r of RT) {
      const lo = r.bi ? -100 : 0;
      if (!r.pair) { o[r.k] = clampI(p[r.k], lo, 100, 0); continue; }
      for (const sd of ['L', 'R']) o[r.k + sd] = clampI(p[r.k + sd] != null ? p[r.k + sd] : p[r.k], lo, 100, 0);
    }
    return o;
  }
  const rtIsZero = (p) => RT_VKEYS.every((k) => !p || !p[k]);

  const RT_TERMS = []; for (const r of RT) { RT_TERMS.push(r.k); if (r.bi) RT_TERMS.push(r.k + '~'); }
  const rtBase = (vk) => (vk.charCodeAt(vk.length - 1) === 126 ? vk.slice(0, -1) : vk);

  const RT_GAMMA = 1.3;
  function rtK(rt, vk) {
    const key = rtBase(vk), neg = key !== vk, r = RT_MAP[key]; if (!r) return 0;
    const f = (v) => { v = (Number(v) || 0) * (neg ? -1 : 1); return v > 0 ? (r.gain || 1) * Math.pow(Math.min(100, v) / 100, RT_GAMMA) : 0; };
    return r.pair ? { L: f(rt && rt[key + 'L']), R: f(rt && rt[key + 'R']) } : f(rt && rt[key]);
  }

  const MKC_KEYS = RT.filter((r) => r.col).map((r) => r.k);
  function normMkc(p) { const o = detail.options(p); for (const k of MKC_KEYS) o[k] = clampI(p && p[k], -1, 359, -1); return o; }

  const rtCacheKey = (vk, mkc) => (RT_MAP[vk] && RT_MAP[vk].col && mkc && mkc[vk] >= 0 ? vk + '@' + mkc[vk] : vk) + detail.variant(vk,mkc);
  const kZero = (k) => (typeof k === 'number' ? !k : !k || (!k.L && !k.R));
  const kSame = (a, b) => (typeof a === 'number' || typeof b === 'number' ? a === b : !!a && !!b && a.L === b.L && a.R === b.R);


  const vecU = (g, u) => [g.ux * u, g.uy * u];
  const vecV = (g, v) => [-g.uy * v, g.ux * v];
  const add2 = (p, a, b) => [p[0] + (a ? a[0] : 0) + (b ? b[0] : 0), p[1] + (a ? a[1] : 0) + (b ? b[1] : 0)];
  const shiftPts = (pts, d) => pts.map((p) => [p[0] + d[0], p[1] + d[1]]);
  const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  function ptsBox(pts, pad) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
    return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
  }
  function clampBox(b, W, H) {
    const x0 = Math.max(0, Math.floor(b[0])), y0 = Math.max(0, Math.floor(b[1])), x1 = Math.min(W, Math.ceil(b[2])), y1 = Math.min(H, Math.ceil(b[3]));
    return x1 - x0 > 2 && y1 - y0 > 2 ? [x0, y0, x1, y1] : null;
  }
  const unionBox = (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

  function cropOf(C, box, Smap) {
    const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0, n = w * h, W = C.w, src = C.rgba, Sm = Smap || C.S;
    const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), Y = new Float32Array(n), S = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      let si = (y0 + y) * W + x0, di = y * w;
      for (let x = 0; x < w; x++, si++, di++) {
        const r = src[si * 4], g = src[si * 4 + 1], b = src[si * 4 + 2];
        R[di] = r; G[di] = g; B[di] = b; Y[di] = 0.299 * r + 0.587 * g + 0.114 * b; S[di] = Sm[si];
      }
    }
    return { x0, y0, w, h, n, R, G, B, Y, S };
  }
  const gC = (c, a, s) => gaussFast(a, c.w, c.h, s);


  function nb(c, X, Wt, s, bw) {
    const n = c.n, XW = new Float32Array(n);
    for (let i = 0; i < n; i++) XW[i] = X[i] * Wt[i];
    const a = gC(c, XW, s), b = bw || gC(c, Wt, s);
    for (let i = 0; i < n; i++) a[i] = a[i] / (b[i] + 1e-3);
    return a;
  }
  function polyM(c, pts, feather) {
    const m = new Float32Array(c.n);
    fillPoly(m, c.w, c.h, shiftPts(pts, [-c.x0, -c.y0]), 1);
    return feather > 0.6 ? gauss(m, c.w, c.h, feather) : m;
  }

  function ellM(c, cen, ra, rb, g, inner) {
    const m = new Float32Array(c.n), a0 = inner == null ? 0.55 : inner;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const dx = x + c.x0 + 0.5 - cen[0], dy = y + c.y0 + 0.5 - cen[1];
      const u = (dx * g.ux + dy * g.uy) / ra, v = (-dx * g.uy + dy * g.ux) / rb, r = Math.sqrt(u * u + v * v);
      if (r < 1) m[y * c.w + x] = 1 - smooth01(a0, 1, r);
    }
    return m;
  }

  function lineDist(c, line) {
    const n = c.n, D = new Float32Array(n), T = new Float32Array(n), segs = [];
    let tot = 0;
    for (let i = 0; i + 1 < line.length; i++) { const L = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]); segs.push([line[i], line[i + 1], tot, L]); tot += L; }
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const px = x + c.x0 + 0.5, py = y + c.y0 + 0.5;
      let best = Infinity, bt = 0;
      for (const [a, b, s0, L] of segs) {
        const dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy;
        let t = ll > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy) / ll : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - a[0] - t * dx, ey = py - a[1] - t * dy, d = ex * ex + ey * ey;
        if (d < best) { best = d; bt = (s0 + t * L) / (tot || 1); }
      }
      D[y * c.w + x] = Math.sqrt(best); T[y * c.w + x] = bt;
    }
    return { D, T };
  }
  function bandM(c, line, hw) {
    const { D, T } = lineDist(c, line), m = new Float32Array(c.n);
    for (let i = 0; i < c.n; i++) if (D[i] < hw) m[i] = (1 - smooth01(0.4, 1, D[i] / hw)) * smooth01(0, 0.12, T[i]) * smooth01(0, 0.12, 1 - T[i]);
    return m;
  }
  const mulInto = (a, b) => { for (let i = 0; i < a.length; i++) a[i] *= b[i]; return a; };
  const subInto = (a, b) => { for (let i = 0; i < a.length; i++) a[i] *= 1 - b[i]; return a; };
  const maxInto = (a, b) => { for (let i = 0; i < a.length; i++) if (b[i] > a[i]) a[i] = b[i]; return a; };
  const piece = (c) => ({ x0: c.x0, y0: c.y0, w: c.w, h: c.h, d: new Float32Array(c.n * 3) });

  function hess(Ys, w, i) {
    const hxx = Ys[i - 1] - 2 * Ys[i] + Ys[i + 1], hyy = Ys[i - w] - 2 * Ys[i] + Ys[i + w], hxy = (Ys[i - w - 1] + Ys[i + w + 1] - Ys[i - w + 1] - Ys[i + w - 1]) / 4;
    const tr = (hxx + hyy) / 2, dq = Math.sqrt((hxx - hyy) * (hxx - hyy) / 4 + hxy * hxy);
    return [tr + dq, tr - dq];
  }

  function boxMean(src, w, h, r) { const a = new Float32Array(w * h), b = new Float32Array(w * h); boxPass(src, a, w, h, r, true); boxPass(a, b, w, h, r, false); return b; }


  function guided(I, ps, w, h, r, eps) {
    const n = w * h, mI = boxMean(I, w, h, r), II = new Float32Array(n);
    for (let i = 0; i < n; i++) II[i] = I[i] * I[i];
    const mII = boxMean(II, w, h, r), vI = new Float32Array(n);
    for (let i = 0; i < n; i++) vI[i] = mII[i] - mI[i] * mI[i];
    return ps.map((p) => {
      const Ip = new Float32Array(n); for (let i = 0; i < n; i++) Ip[i] = I[i] * p[i];
      const mP = boxMean(p, w, h, r), mIp = boxMean(Ip, w, h, r), A = new Float32Array(n), B = new Float32Array(n);
      for (let i = 0; i < n; i++) { const a = (mIp[i] - mI[i] * mP[i]) / (vI[i] + eps); A[i] = a; B[i] = mP[i] - a * mI[i]; }
      const mA = boxMean(A, w, h, r), mB = boxMean(B, w, h, r), q = new Float32Array(n);
      for (let i = 0; i < n; i++) q[i] = mA[i] * I[i] + mB[i];
      return q;
    });
  }

  function yccToRgb(dY, dCb, dCr, o, k) { o[k] = dY + 1.402 * dCr; o[k + 1] = dY - 0.344136 * dCb - 0.714136 * dCr; o[k + 2] = dY + 1.772 * dCb; }
  const cbOf = (c, i) => 128 - 0.168736 * c.R[i] - 0.331264 * c.G[i] + 0.5 * c.B[i];
  const crOf = (c, i) => 128 + 0.5 * c.R[i] - 0.418688 * c.G[i] - 0.081312 * c.B[i];















  const SM_T1 = 5, SM_T2 = 16, SM_D1 = 5, SM_D2 = 14, SM_G1 = 4, SM_G2 = 10;
  const SM_COARSE = 0.88;
  const SM_FINE = 0.22;
  function fsSmooth(c, R, s1, s2, amt) {
    const n = c.n, w = c.w, S = c.S, lum = (r, g, b, i) => 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
    const bS1 = gC(c, S, s1), bR = nb(c, c.R, S, s1, bS1), bG = nb(c, c.G, S, s1, bS1), bB = nb(c, c.B, S, s1, bS1), bY = new Float32Array(n);
    for (let i = 0; i < n; i++) bY[i] = lum(bR, bG, bB, i);

    const s0 = Math.max(0.7, s1 * 0.34);
    const bS0 = gC(c, S, s0), fR = nb(c, c.R, S, s0, bS0), fG = nb(c, c.G, S, s0, bS0), fB = nb(c, c.B, S, s0, bS0);
    const y0 = nb(c, bY, S, s2), W = new Float32Array(n);
    for (let i = 0; i < n; i++) W[i] = S[i] * (1 - smooth01(SM_T1, SM_T2, Math.abs(bY[i] - y0[i])));
    const bW = gC(c, W, s2), tR = nb(c, bR, W, s2, bW), tG = nb(c, bG, W, s2, bW), tB = nb(c, bB, W, s2, bW);
    const out = piece(c); let any = false;
    for (let i = 0; i < n; i++) {
      const m = R[i] * amt; if (m < 0.003) continue;
      const x = i % w, y = (i / w) | 0;
      const gx = x > 0 && x < w - 1 ? (bY[i + 1] - bY[i - 1]) / 2 : 0, gy = y > 0 && y < c.h - 1 ? (bY[i + w] - bY[i - w]) / 2 : 0;
      const gate = 1 - smooth01(SM_G1, SM_G2, Math.hypot(gx, gy) * s1);
      if (gate < 0.003) continue;
      const keep = (1 - smooth01(SM_T1, SM_T2, Math.abs(bY[i] - lum(tR, tG, tB, i)))) * gate;
      const dd = Math.abs(c.Y[i] - bY[i]), kA = (1 - smooth01(SM_D1, SM_D2, dd)) * gate;
      const pore=1-.34*smooth01(3,9,dd);
      const kc=SM_COARSE*kA, kf=SM_FINE*kA*pore;
      out.d[i * 3] = ((tR[i] - bR[i]) * keep - kc * (fR[i] - bR[i]) - kf * (c.R[i] - fR[i])) * m;
      out.d[i * 3 + 1] = ((tG[i] - bG[i]) * keep - kc * (fG[i] - bG[i]) - kf * (c.G[i] - fG[i])) * m;
      out.d[i * 3 + 2] = ((tB[i] - bB[i]) * keep - kc * (fB[i] - bB[i]) - kf * (c.B[i] - fB[i])) * m;
      any = true;
    }
    return any ? out : null;
  }

  function fsEven(c, R, s1, s2) {
    const n = c.n, Cb = new Float32Array(n), Cr = new Float32Array(n);
    for (let i = 0; i < n; i++) { Cb[i] = cbOf(c, i); Cr[i] = crOf(c, i); }
    const bS1 = gC(c, c.S, s1), bS2 = gC(c, c.S, s2);
    const y1 = nb(c, c.Y, c.S, s1, bS1), y2 = nb(c, c.Y, c.S, s2, bS2), b1 = nb(c, Cb, c.S, s1, bS1), b2 = nb(c, Cb, c.S, s2, bS2), r1 = nb(c, Cr, c.S, s1, bS1), r2 = nb(c, Cr, c.S, s2, bS2);
    const out = piece(c); let any = false;
    for (let i = 0; i < n; i++) {
      const m = R[i]; if (m < 0.003) continue;
      const dY = y1[i] - y2[i], dB = b1[i] - b2[i], dR = r1[i] - r2[i];
      const mY = 0.5 * Math.exp(-(dY * dY) / 256), mC = 0.85 * Math.exp(-(dB * dB + dR * dR) / 400);
      yccToRgb(-dY * mY * m, -dB * mC * m, -dR * mC * m, out.d, i * 3); any = true;
    }
    return any ? out : null;
  }



  function wrinkleCore(c, R, sw, cap, both) {
    const n = c.n, w = c.w, Ys = gC(c, c.Y, sw), Yb = nb(c, c.Y, c.S, sw * 4);
    let L = new Float32Array(n), any = false;
    for (let y = 1; y < c.h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, r = R[i]; if (r < 0.01) continue;
      const v = Ys[i] - Yb[i];
      if (v >= 0 && !both) continue;
      const [l1, l2] = hess(Ys, w, i);
      let lin;
      if (v < 0) lin = l1 > 0 ? smooth01(0.15, 0.55, (l1 - Math.abs(l2)) / (l1 + Math.abs(l2) + 1e-6)) : 0;
      else lin = l2 < 0 ? smooth01(0.15, 0.55, (-l2 - Math.abs(l1)) / (-l2 + Math.abs(l1) + 1e-6)) : 0;
      const m = lin * smooth01(1, 5, Math.abs(v)) * r;
      if (m > 0.01) { L[i] = m; any = true; }
    }
    if (!any) return null;
    L = gC(c, L, sw);
    for (let i = 0; i < n; i++) L[i] = R[i] > 0.01 ? Math.min(1, L[i] * 1.8) : 0;
    const W2 = new Float32Array(n); for (let i = 0; i < n; i++) W2[i] = c.S[i] * (1 - L[i]);
    const bW3 = gC(c, W2, sw * 3), fr = nb(c, c.R, W2, sw * 3, bW3), fg = nb(c, c.G, W2, sw * 3, bW3), fb = nb(c, c.B, W2, sw * 3, bW3);
    const sf = sw * 0.35, lr = gC(c, c.R, sf), lg = gC(c, c.G, sf), lb = gC(c, c.B, sf), out = piece(c);
    for (let i = 0; i < n; i++) { const m=L[i]*cap*(1-.8*smooth01(24,54,Math.abs(Ys[i]-Yb[i]))); if (m < 0.003) continue; out.d[i * 3] = (fr[i] - lr[i]) * m; out.d[i * 3 + 1] = (fg[i] - lg[i]) * m; out.d[i * 3 + 2] = (fb[i] - lb[i]) * m; }
    return out;
  }

  function lumaDelta(c, R, sm, sb, cap) {
    const out = piece(c), Ym = gC(c, c.Y, sm), Yb = nb(c, c.Y, c.S, sb);
    const Rl = gC(c, c.R, sm), Gl = gC(c, c.G, sm), Bl = gC(c, c.B, sm);
    let any = false;
    for (let i = 0; i < c.n; i++) {
      if (R[i] < 0.01) continue;
      const v = Ym[i] - Yb[i]; if (v >= 0) continue;
      const k = -v * R[i] * cap / Math.max(1, Ym[i]);
      out.d[i * 3] = Rl[i] * k; out.d[i * 3 + 1] = Gl[i] * k; out.d[i * 3 + 2] = Bl[i] * k;
      any = true;
    }
    return any ? out : null;
  }



  function spotCore(c, Rm, Ff) {
    const n = c.n, w = c.w, sa = Math.max(0.6, 0.0025 * Ff), sb = 0.015 * Ff, sf = 0.0012 * Ff, sh = Math.max(1.2, 0.005 * Ff);
    const skinB=gC(c,c.S,sb),Ya = gC(c, c.Y, sa), Yb = nb(c, c.Y, c.S, sb,skinB), Yh = gC(c, c.Y, sh);
    const rho = new Float32Array(n); for (let i = 0; i < n; i++) rho[i] = c.R[i] - (c.G[i] + c.B[i]) / 2;
    const ra = gC(c, rho, sa), rb = nb(c, rho, c.S, sb,skinB), rh = gC(c, rho, sh);
    let M = new Float32Array(n), any = false;
    for (let y = 1; y < c.h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (Rm[i] < 0.01) continue;
      const dark = smooth01(3, 12, Yb[i] - Ya[i]), red = smooth01(4, 14, ra[i] - rb[i]);
      if (!dark && !red) continue;
      let v = 0;
      if (dark) { const [l1, l2] = hess(Yh, w, i); if (l1 > 0) v = dark * smooth01(0.3, 0.6, l2 / l1); }
      if (red) { const [l1, l2] = hess(rh, w, i); if (l2 < 0) v = Math.max(v, red * smooth01(0.3, 0.6, l1 / l2)); }

      const deep=smooth01(29,58,Yb[i]-Ya[i])*(1-red);
      v*=1-.96*deep;
      if (v >= 0.3) { M[i] = v * Rm[i]; any = true; }
    }
    if (!any) return null;
    M = gC(c, M, sa); for (let i = 0; i < n; i++) M[i] = Math.min(1, M[i] * 1.8) * (Rm[i] > 0.01 ? 1 : 0);
    const W2 = new Float32Array(n); for (let i = 0; i < n; i++) W2[i] = c.S[i] * (1 - M[i]);
    const bWb = gC(c, W2, sb), fr = nb(c, c.R, W2, sb, bWb), fg = nb(c, c.G, W2, sb, bWb), fbb = nb(c, c.B, W2, sb, bWb);
    const lr = gC(c, c.R, sf), lg = gC(c, c.G, sf), lb = gC(c, c.B, sf), out = piece(c);
    for (let i = 0; i < n; i++) { const m = M[i]; if (m < 0.003) continue; out.d[i * 3] = (fr[i] - lr[i]) * m; out.d[i * 3 + 1] = (fg[i] - lg[i]) * m; out.d[i * 3 + 2] = (fbb[i] - lb[i]) * m; }
    return out;
  }

  const LID_L = [33, 7, 163, 144, 145, 153, 154, 155, 133], LID_R = [263, 249, 390, 373, 374, 380, 381, 382, 362];
  const JAW = [172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397];
  const faceLen = (g, lm) => Math.max(g.D, Math.abs(g.lv(P(lm, 152), g.c) - g.lv(P(lm, 10), g.c)));

  function underEye(g, lm, ids, a, b) {
    const lid = polyOf(lm, ids);
    return shiftPts(lid, vecV(g, a * g.D)).concat(shiftPts(lid, vecV(g, b * g.D)).reverse());
  }
  const eyeCut = (c, f, m) => { const g = f.g; return maxInto(polyM(c, grow(polyOf(f.lm, IDX.eyeL), g.D * m), 0), polyM(c, grow(polyOf(f.lm, IDX.eyeR), g.D * m), 0)); };

  function noseFade(c, f) {
    const g = f.g, a = P(f.lm, 168), b = P(f.lm, 2), dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy || 1, m = new Float32Array(c.n);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const px = x + c.x0 + 0.5 - a[0], py = y + c.y0 + 0.5 - a[1];
      let t = (px * dx + py * dy) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
      m[y * c.w + x] = smooth01(0.18 * g.D, 0.34 * g.D, Math.hypot(px - t * dx, py - t * dy));
    }
    return m;
  }



  function softSkin(c, D) { const s = gC(c, c.S, 0.06 * D); for (let i = 0; i < c.n; i++) s[i] = Math.max(c.S[i], smooth01(0.15, 0.5, s[i])); return s; }

  function hueDir(h) {
    const k = (n) => { const t = (n + h / 60) % 6; return 255 * (1 - Math.max(0, Math.min(t, 4 - t, 1))); };
    const r = k(5), gg = k(3), b = k(1), cb = -0.168736 * r - 0.331264 * gg + 0.5 * b, cr = 0.5 * r - 0.418688 * gg - 0.081312 * b, L = Math.hypot(cb, cr) || 1;
    return [cb / L, cr / L];
  }

  function hslRgb(h, s, l) {
    const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)];
  }


  function colorMode(br, bg, bb, cr, cg, cb, o) {
    const d = (0.3 * br + 0.59 * bg + 0.11 * bb) - (0.3 * cr + 0.59 * cg + 0.11 * cb);
    let r = cr + d, g = cg + d, b = cb + d;
    const l = 0.3 * r + 0.59 * g + 0.11 * b, n = Math.min(r, g, b), x = Math.max(r, g, b);
    if (n < 0) { const k = l / (l - n); r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k; }
    if (x > 255) { const k = (255 - l) / (x - l); r = l + (r - l) * k; g = l + (g - l) * k; b = l + (b - l) * k; }
    o[0] = r; o[1] = g; o[2] = b; return o;
  }






  function colorPaint(c, R, hue, sat, lig, top, gain) {
    const col = hslRgb(hue, sat, lig), out = piece(c), o = [0, 0, 0], A = top / (gain || 1);
    let sy = 0, sn = 0;
    for (let i = 0; i < c.n; i++) if (R[i] > 0.05) { sy += c.Y[i]; sn++; }
    const yRef = sn ? sy / sn : 128;
    let any = false;
    for (let i = 0; i < c.n; i++) {
      const m = R[i]; if (m < 0.005) continue;
      const rel = Math.max(-1, Math.min(1, (c.Y[i] - yRef) / Math.max(6, yRef * 0.2)));
      const kk = m * A * (0.78 + 0.22 * rel);
      const desat = rel < 0 ? -rel * 0.22 : 0;
      const cr = col[0] + (c.R[i] - col[0]) * desat, cg = col[1] + (c.G[i] - col[1]) * desat, cb = col[2] + (c.B[i] - col[2]) * desat;
      colorMode(c.R[i], c.G[i], c.B[i], cr, cg, cb, o);
      out.d[i * 3] = (o[0] - c.R[i]) * kk; out.d[i * 3 + 1] = (o[1] - c.G[i]) * kk; out.d[i * 3 + 2] = (o[2] - c.B[i]) * kk;
      any = true;
    }
    return any ? out : null;
  }

  function lipRegion(C, f, pad) { return detail.lipRegion(C,f,pad); }
  function blushRegion(C, f) { return detail.blushRegion(C,f); }
  function contourRegion(C, f) {
    const g = f.g, lm = f.lm, D = g.D;




    const side = (top, low, corner, jaw, alar, sg) => {
      const st = add2(lerp2(P(lm, top), P(lm, low), 0.5), vecU(g, sg * 0.08 * D));
      return [
        [st, add2(lerp2(st, P(lm, corner), 0.5), vecV(g, -0.03 * D))],
        polyOf(lm, jaw).map((p) => add2(p, vecU(g, sg * 0.05 * D))),
        [add2(lerp2(P(lm, 168), P(lm, 4), 0.33), vecU(g, -sg * 0.1 * D)), add2(P(lm, alar), vecU(g, sg * 0.02 * D), vecV(g, -0.08 * D))],
      ];
    };
    const lines = side(93, 132, 61, [58, 172, 136, 150, 149], 129, 1).concat(side(323, 361, 291, [288, 397, 365, 379, 378], 358, -1));
    const all = [].concat(...lines), box = clampBox(ptsBox(all, 0.4 * D + 3), C.w, C.h); if (!box) return null;
    const c = cropOf(C, box);




    let R = new Float32Array(c.n);
    lines.forEach((ln, i) => { const b = bandM(c, ln, [0.13, 0.095, 0.07][i % 3] * D); const k = [0.85, 0.7, 0.5][i % 3]; for (let j = 0; j < c.n; j++) if (b[j] * k > R[j]) R[j] = b[j] * k; });
    R = gC(c, R, 0.15 * D);

    const sk = gC(c, c.S, 0.015 * D);
    for (let i = 0; i < c.n; i++) R[i] *= smooth01(0.3, 0.8, sk[i]);
    const cut = maxInto(maxInto(eyeCut(c, f, 0.12), polyM(c, grow(polyOf(lm, IDX.browL), 0.06 * D), 0.03 * D)), polyM(c, grow(polyOf(lm, IDX.browR), 0.06 * D), 0.03 * D));
    for (let i = 0; i < c.n; i++) R[i] *= 1 - cut[i];
    return { c, R };
  }




  function hiliteMask(C, f) {
    const g = f.g, lm = f.lm, D = g.D, oval = grow(polyOf(lm, IDX.oval), -0.03 * D);
    const box = clampBox(ptsBox(oval, 0.09 * D * 3 + 3), C.w, C.h); if (!box) return null;
    const c = cropOf(C, box), n = c.n;
    const cut = maxInto(maxInto(gC(c, eyeCut(c, f, 0.08), 0.05 * D), polyM(c, grow(polyOf(lm, IDX.lipsOut), 0.03 * D), 0.04 * D)),
      maxInto(polyM(c, grow(polyOf(lm, IDX.browL), 0.05 * D), 0.04 * D), polyM(c, grow(polyOf(lm, IDX.browR), 0.05 * D), 0.04 * D)));
    const face = mulInto(polyM(c, oval, 0.12 * D), softSkin(c, D));
    for (let i = 0; i < n; i++) face[i] *= 1 - Math.min(1, cut[i]);
    const Ym = gC(c, c.Y, Math.max(0.7, 0.02 * D)), Yb = nb(c, c.Y, c.S, 0.09 * D);
    let M = new Float32Array(n), any = false;
    for (let i = 0; i < n; i++) { const ex = Ym[i] - Yb[i]; if (ex <= 0 || face[i] < 0.01) continue; M[i] = smooth01(0, 16, ex) * face[i]; any = true; }
    if (!any) return null;
    M = gC(c, M, 0.045 * D);
    return { c, M, Ym, Yb };
  }
  function browRegion(C, f, pad) {
    const g = f.g, lm = f.lm, Ff = 2 * g.hw, polys = [grow(polyOf(lm, IDX.browL), g.D * 0.04), grow(polyOf(lm, IDX.browR), g.D * 0.04)];
    const box = clampBox(ptsBox(polys[0].concat(polys[1]), 0.05 * Ff * 3 + 3 + (pad || 0) * 3), C.w, C.h); if (!box) return null;
    const c = cropOf(C, box);
    return { c, Ff, R: maxInto(polyM(c, polys[0], g.D * 0.02), polyM(c, polys[1], g.D * 0.02)) };
  }

  const detail = makeDetail({ IDX,P,polyOf,ptsBox,clampBox,cropOf,polyM,piece,colorMode,hslRgb,gaussFast,eyeCut,softSkin,pts,yccToRgb,boxOfMap,nb,browRegion });
  const FACE_FX = {
    ...detail.fx,
    smooth(C, f) {
      const g = f.g, Ff = 2 * g.hw, oval = grow(polyOf(f.lm, IDX.oval), g.D * 0.04);
      const s1 = Math.max(0.8, 0.0035 * Ff), s2 = Math.max(3, 0.02 * Ff);
      const box = clampBox(ptsBox(oval, s2 * 3 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, oval, g.D * 0.03), c.S);

      const prot = gC(c, eyeCut(c, f, 0.1), 0.04 * g.D);
      for (let i = 0; i < c.n; i++) R[i] *= 1 - 0.75 * Math.min(1, prot[i]);
      return fsSmooth(c, R, s1, s2, 0.95);
    },
    even(C, f) {
      const g = f.g, Ff = 2 * g.hw, oval = grow(polyOf(f.lm, IDX.oval), g.D * 0.04), s1 = Math.max(0.8, 0.006 * Ff), s2 = 0.05 * Ff;
      const box = clampBox(ptsBox(oval, s2 * 3 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, oval, g.D * 0.03), c.S);
      return fsEven(c, R, s1, s2);
    },
    spot(C, f) {
      const g = f.g, Ff = 2 * g.hw, oval = grow(polyOf(f.lm, IDX.oval), g.D * 0.05);
      const box = clampBox(ptsBox(oval, Ff * 0.05 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, oval, g.D * 0.02), c.S);
      return spotCore(c, R, Ff);
    },
    shine(C, f) {
      const g = f.g, Ff = 2 * g.hw, oval = grow(polyOf(f.lm, IDX.oval), g.D * 0.08), sbig = 0.03 * Ff, ss = 0.004 * Ff;
      const box = clampBox(ptsBox(oval, sbig * 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, oval, g.D * 0.03), c.S);
      const Ys = gC(c, c.Y, ss), Yb = nb(c, c.Y, c.S, sbig);
      const bSb = gC(c, c.S, sbig), br = nb(c, c.R, c.S, sbig, bSb), bg = nb(c, c.G, c.S, sbig, bSb), bb = nb(c, c.B, c.S, sbig, bSb);
      const lr = gC(c, c.R, ss), lg = gC(c, c.G, ss), lb = gC(c, c.B, ss), out = piece(c);
      let any = false;
      for (let i = 0; i < c.n; i++) {
        const ex = Ys[i] - Yb[i]; if (ex <= 4 || R[i] < 0.01) continue;
        const m = smooth01(4, 22, ex) * R[i], t = (Yb[i] + 0.3 * ex) / Math.max(1, Yb[i]);
        out.d[i * 3] = (br[i] * t - lr[i]) * m; out.d[i * 3 + 1] = (bg[i] * t - lg[i]) * m; out.d[i * 3 + 2] = (bb[i] * t - lb[i]) * m; any = true;
      }
      return any ? out : null;
    },
    darkc(C, f) {
      const g = f.g, Ff = 2 * g.hw, regs = [underEye(g, f.lm, LID_L, 0.02, 0.3), underEye(g, f.lm, LID_R, 0.02, 0.3)], sr = 0.06 * Ff, sl = 0.015 * Ff;
      const box = clampBox(ptsBox(regs[0].concat(regs[1]), sr * 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(mulInto(maxInto(polyM(c, regs[0], g.D * 0.05), polyM(c, regs[1], g.D * 0.05)), c.S), noseFade(c, f));
      const big = maxInto(polyM(c, grow(regs[0], g.D * 0.08), g.D * 0.03), polyM(c, grow(regs[1], g.D * 0.08), g.D * 0.03));
      const W2 = new Float32Array(c.n); for (let i = 0; i < c.n; i++) W2[i] = c.S[i] * (1 - big[i]);
      subInto(W2, eyeCut(c, f, 0.1));
      const bWr = gC(c, W2, sr), rr = nb(c, c.R, W2, sr, bWr), rg = nb(c, c.G, W2, sr, bWr), rb = nb(c, c.B, W2, sr, bWr), lr = gC(c, c.R, sl), lg = gC(c, c.G, sl), lb = gC(c, c.B, sl), out = piece(c);
      let any = false;
      for (let i = 0; i < c.n; i++) {
        if (R[i] < 0.01) continue;
        const yr = 0.299 * rr[i] + 0.587 * rg[i] + 0.114 * rb[i], yl = 0.299 * lr[i] + 0.587 * lg[i] + 0.114 * lb[i];

        const cold=(lb[i]-lr[i])-(rb[i]-rr[i]);
        const m=R[i]*.85*Math.max(smooth01(-1,4,yr-yl),.6*smooth01(3,16,cold)*smooth01(-9,0,yr-yl))
          *Math.min(1,28/Math.max(1,yr-yl))*smooth01(.003,.06,bWr[i]);
        if (m < 0.003) continue;
        out.d[i * 3] = (rr[i] - lr[i]) * m; out.d[i * 3 + 1] = (rg[i] - lg[i]) * m; out.d[i * 3 + 2] = (rb[i] - lb[i]) * m; any = true;
      }
      return any ? out : null;
    },
    bags(C, f) {
      const g = f.g, Ff = 2 * g.hw, regs = [underEye(g, f.lm, LID_L, 0.12, 0.5), underEye(g, f.lm, LID_R, 0.12, 0.5)];
      const box = clampBox(ptsBox(regs[0].concat(regs[1]), 0.05 * Ff * 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(mulInto(maxInto(polyM(c, regs[0], g.D * 0.07), polyM(c, regs[1], g.D * 0.07)), c.S), noseFade(c, f));
      return lumaDelta(c, R, 0.008 * Ff, 0.05 * Ff, 0.9);
    },
    lip(C, f) {
      const g = f.g, Ff = 2 * g.hw, outer = grow(polyOf(f.lm, IDX.lipsOut), -g.D * 0.015), inner = grow(polyOf(f.lm, IDX.lipsIn), g.D * 0.01), s = 0.006 * Ff;
      const box = clampBox(ptsBox(outer, s * 3 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = subInto(polyM(c, outer, g.D * 0.008), polyM(c, inner, g.D * 0.008));
      const lr = gC(c, c.R, s), lg = gC(c, c.G, s), lb = gC(c, c.B, s), out = piece(c);
      for (let i = 0; i < c.n; i++) { const m = R[i] * 0.75; if (m < 0.005) continue; out.d[i * 3] = (lr[i] - c.R[i]) * m; out.d[i * 3 + 1] = (lg[i] - c.G[i]) * m; out.d[i * 3 + 2] = (lb[i] - c.B[i]) * m; }
      return out;
    },



    lipc: detail.lipstick,
    blush(C, f) {
      const q = blushRegion(C, f); if (!q) return null;
      const { c, R } = q, hue = C.mkc && C.mkc.blush >= 0 ? C.mkc.blush : -1;
      if (hue >= 0) return colorPaint(c, R, hue, 0.62, 0.62, 0.55, RT_MAP.blush.gain);
      const out = piece(c), d = [-2.5, 8.5];
      for (let i = 0; i < c.n; i++) { const m = R[i]; if (m < 0.005) continue; yccToRgb(-2 * m, d[0] * m, d[1] * m, out.d, i * 3); }
      return out;
    },
    contour(C, f) {
      const q = contourRegion(C, f); if (!q) return null;


      const { c, R } = q, D = f.g.D, out = piece(c), Ym = gC(c, c.Y, Math.max(0.7, 0.012 * D)), Yb = nb(c, c.Y, c.S, 0.09 * D);
      for (let i = 0; i < c.n; i++) {
        if (R[i] < 0.005) continue;
        const m=R[i]*(.46+.54*smooth01(0,10,Yb[i]-Ym[i]))*smooth01(20,86,Ym[i])*(1-.75*smooth01(24,56,Yb[i]-Ym[i]));
        out.d[i * 3] = -0.075 * c.R[i] * m; out.d[i * 3 + 1] = -0.09 * c.G[i] * m; out.d[i * 3 + 2] = -0.1 * c.B[i] * m;
      }
      return out;
    },

    hilite(C, f) {
      const q = hiliteMask(C, f); if (!q) return null;

      const { c, M } = q, out = piece(c);
      for (let i = 0; i < c.n; i++) {
        const m = M[i]; if (m < 0.003) continue;
        const Y = Math.max(1, c.Y[i]), dy = (255 - Y) * m * 0.19 * smooth01(45,120,Y), k = 0.7 * dy / Y, w = 0.3 * m * 0.19;
        out.d[i * 3] = c.R[i] * k + (255 - c.R[i]) * w; out.d[i * 3 + 1] = c.G[i] * k + (255 - c.G[i]) * w; out.d[i * 3 + 2] = c.B[i] * k + (255 - c.B[i]) * w;
      }
      return out;
    },
    aegyo(C, f) {
      const g = f.g, lm = f.lm, D = g.D;
      const b1 = [underEye(g, lm, LID_L, 0.012, 0.1), underEye(g, lm, LID_R, 0.012, 0.1)], b2 = [underEye(g, lm, LID_L, 0.1, 0.17), underEye(g, lm, LID_R, 0.1, 0.17)];
      const box = clampBox(ptsBox(b2[0].concat(b2[1], b1[0], b1[1]), D * 0.06 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), cut = eyeCut(c, f, 0), nf = noseFade(c, f), sf = 0.012 * D;
      const m1 = mulInto(subInto(gC(c, maxInto(polyM(c, b1[0], D * 0.025), polyM(c, b1[1], D * 0.025)), sf), cut), nf);
      const m2 = mulInto(subInto(gC(c, maxInto(polyM(c, b2[0], D * 0.03), polyM(c, b2[1], D * 0.03)), sf), m1), nf);
      const out = piece(c);
      for (let i = 0; i < c.n; i++) {
        const a=m1[i]*.084*smooth01(38,126,c.Y[i]), b=m2[i]*.046*smooth01(75,168,c.Y[i])*(1-cut[i]); if (a < 0.0005 && b < 0.0005) continue;
        out.d[i * 3] = (255 - c.R[i]) * a - c.R[i] * b; out.d[i * 3 + 1] = (255 - c.G[i]) * a - c.G[i] * b; out.d[i * 3 + 2] = (255 - c.B[i]) * a - c.B[i] * b;
      }
      return out;
    },
    eyeb(C, f) {
      const g = f.g, lm = f.lm, D = g.D, polys = [grow(polyOf(lm, IDX.eyeL), -D * 0.006), grow(polyOf(lm, IDX.eyeR), -D * 0.006)];
      const box = clampBox(ptsBox(polys[0].concat(polys[1]), D * 0.1 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = maxInto(polyM(c, polys[0], D * 0.008), polyM(c, polys[1], D * 0.008)), Yl = gC(c, c.Y, 0.03 * D), Ys = gC(c, c.Y, Math.max(0.7, 0.004 * D));
      let sy = 0, sw = 0; for (let i = 0; i < c.n; i++) { sy += Ys[i] * R[i]; sw += R[i]; }
      if (sw < 4) return null;
      const ym = sy / sw, out = piece(c);
      for (let i = 0; i < c.n; i++) {
        const m = R[i]; if (m < 0.005) continue;

        const wht = smooth01(0, 25, Ys[i] - ym);
        yccToRgb((0.05 * (255 - c.Y[i]) + 0.35 * (Ys[i] - Yl[i])) * m, -0.4 * (cbOf(c, i) - 128) * wht * m, -0.45 * (crOf(c, i) - 128) * wht * m, out.d, i * 3);
      }
      return out;
    },
    fore(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, up = vecV(g, -0.07 * g.D);
      const poly = shiftPts(polyOf(lm, [70, 63, 105, 66, 107, 336, 296, 334, 293, 300]), up).concat(shiftPts(polyOf(lm, [284, 332, 297, 338, 10, 109, 67, 103, 54]), vecV(g, 0.03 * g.D)));
      const sw = 0.0045 * Ff, box = clampBox(ptsBox(poly, sw * 12 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, poly, g.D * 0.04), c.S);
      return wrinkleCore(c, R, sw, 0.9, false);
    },
    crow(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = Math.max(0.6, 0.003 * Ff);
      const cL = add2(P(lm, 33), vecU(g, -0.2 * g.D), vecV(g, 0.03 * g.D)), cR = add2(P(lm, 263), vecU(g, 0.2 * g.D), vecV(g, 0.03 * g.D));
      const ue = [underEye(g, lm, LID_L, 0.03, 0.16), underEye(g, lm, LID_R, 0.03, 0.16)];
      const box = clampBox(ptsBox([cL, cR].concat(ue[0], ue[1]), 0.26 * g.D + sw * 12), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = maxInto(maxInto(ellM(c, cL, 0.24 * g.D, 0.22 * g.D, g), ellM(c, cR, 0.24 * g.D, 0.22 * g.D, g)), maxInto(polyM(c, ue[0], g.D * 0.03), polyM(c, ue[1], g.D * 0.03)));
      mulInto(subInto(R, eyeCut(c, f, 0.06)), c.S);
      return wrinkleCore(c, R, sw, 0.9, false);
    },
    bunny(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = Math.max(0.6, 0.003 * Ff), cen = add2(P(lm, 6), vecV(g, 0.05 * g.D));
      const box = clampBox(ptsBox([cen], 0.32 * g.D + sw * 12), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(subInto(ellM(c, cen, 0.3 * g.D, 0.2 * g.D, g), eyeCut(c, f, 0.1)), c.S);
      return wrinkleCore(c, R, sw, 0.9, false);
    },



    naso(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = 0.01 * Ff, hw = 0.075 * g.D, D = g.D;
      const fixed = (alar, corner, s) => [add2(P(lm, alar), vecU(g, s * 0.05 * D)), add2(P(lm, corner), vecU(g, s * 0.08 * D), vecV(g, -0.02 * D)), add2(P(lm, corner), vecU(g, s * 0.12 * D), vecV(g, 0.3 * D))];
      const guess = [fixed(129, 61, -1), fixed(358, 291, 1)];
      const box = clampBox(ptsBox(guess[0].concat(guess[1]), 0.36 * D + sw * 12), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), Ys = gC(c, c.Y, Math.max(0.7, sw)), Yb = nb(c, c.Y, c.S, sw * 5);
      const at = (A, x, y) => { x -= c.x0 + 0.5; y -= c.y0 + 0.5; if (x < 0 || y < 0 || x > c.w - 1 || y > c.h - 1) return NaN; const i = x | 0, j = y | 0, i1 = Math.min(c.w - 1, i + 1), j1 = Math.min(c.h - 1, j + 1), a = x - i, b = y - j; return (A[j * c.w + i] * (1 - a) + A[j * c.w + i1] * a) * (1 - b) + (A[j1 * c.w + i] * (1 - a) + A[j1 * c.w + i1] * a) * b; };
      const toImg = (u, v) => [g.c[0] + u * g.ux - v * g.uy, g.c[1] + u * g.uy + v * g.ux];
      const lines = [];
      for (const [alar, corner, s, gl] of [[129, 61, -1, guess[0]], [358, 291, 1, guess[1]]]) {
        const ua = g.lu(P(lm, alar), g.c), va = g.lv(P(lm, alar), g.c), uc = g.lu(P(lm, corner), g.c), vc = g.lv(P(lm, corner), g.c);
        const v0 = va - 0.02 * D, v1 = vc + 0.28 * D, rows = 16, found = [];
        for (let r = 0; r <= rows; r++) {
          const v = v0 + (v1 - v0) * r / rows, t = Math.max(0, Math.min(1, (v - va) / Math.max(1, vc - va)));
          const uIn = ua + (uc - ua) * t + s * 0.02 * D;
          let best = 0, bu = 0;
          for (let k = 0; k <= 32; k++) {
            const u = uIn + s * 0.32 * D * k / 32, p = toImg(u, v), sk = at(c.S, p[0], p[1]); if (!(sk > 0.4)) continue;
            const dep = at(Yb, p[0], p[1]) - at(Ys, p[0], p[1]);
            if (dep > best) { best = dep; bu = u; }
          }
          if (best > 1.5) found.push([v, bu]);
        }
        if (found.length < 6) { lines.push(gl); continue; }
        for (let i = 1; i + 1 < found.length; i++) { const a3 = [found[i - 1][1], found[i][1], found[i + 1][1]].sort((x, y) => x - y); found[i][1] = a3[1]; }
        lines.push(found.filter((_, i) => i % 2 === 0 || i === found.length - 1).map(([v, u]) => toImg(u, v)));
      }
      const R = mulInto(subInto(maxInto(bandM(c, lines[0], hw), bandM(c, lines[1], hw)), polyM(c, grow(polyOf(lm, IDX.lipsOut), D * 0.04), D * 0.01)), c.S);
      return wrinkleCore(c, R, sw, 0.75, false);
    },
    cheekl(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = 0.004 * Ff;
      const cens = [add2(lerp2(P(lm, 50), P(lm, 61), 0.5), vecU(g, -0.15 * g.D)), add2(lerp2(P(lm, 280), P(lm, 291), 0.5), vecU(g, 0.15 * g.D))];
      const box = clampBox(ptsBox(cens, 0.36 * g.D + sw * 12), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = maxInto(ellM(c, cens[0], 0.28 * g.D, 0.32 * g.D, g), ellM(c, cens[1], 0.28 * g.D, 0.32 * g.D, g));
      mulInto(subInto(R, eyeCut(c, f, 0.15)), c.S);
      return wrinkleCore(c, R, sw, 0.85, false);
    },
    mario(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = 0.008 * Ff, hw = 0.08 * g.D;
      const side = (corner, chin, s) => [add2(P(lm, corner), vecU(g, s * 0.03 * g.D), vecV(g, 0.04 * g.D)), lerp2(P(lm, corner), P(lm, chin), 0.85)];
      const lines = [side(61, 176, -1), side(291, 400, 1)];
      const box = clampBox(ptsBox(lines[0].concat(lines[1]), hw + sw * 12), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(subInto(maxInto(bandM(c, lines[0], hw), bandM(c, lines[1], hw)), polyM(c, grow(polyOf(lm, IDX.lipsOut), g.D * 0.03), g.D * 0.01)), c.S);
      return wrinkleCore(c, R, sw, 0.75, false);
    },
    peri(C, f) {
      const g = f.g, lm = f.lm, Ff = 2 * g.hw, sw = Math.max(0.6, 0.0025 * Ff), lips = polyOf(lm, IDX.lipsOut), big = grow(lips, g.D * 0.17);
      const box = clampBox(ptsBox(big, sw * 12 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(subInto(polyM(c, big, g.D * 0.04), polyM(c, grow(lips, g.D * 0.03), g.D * 0.01)), c.S);
      return wrinkleCore(c, R, sw, 0.9, false);
    },
    neck(C, f) {
      const g = f.g, Ff = 2 * g.hw, jaw = polyOf(f.lm, JAW), L = faceLen(g, f.lm), sw = 0.005 * Ff;
      const poly = shiftPts(jaw, vecV(g, 0.12 * L)).concat(shiftPts(jaw, vecV(g, 0.9 * L)).reverse());
      const box = clampBox(ptsBox(poly, sw * 12 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box), R = mulInto(polyM(c, poly, g.D * 0.08), c.S);
      return wrinkleCore(c, R, sw, 0.85, false);
    },
  };

  const ycc3 = (c) => { const n = c.n, Cb = new Float32Array(n), Cr = new Float32Array(n); for (let i = 0; i < n; i++) { Cb[i] = cbOf(c, i); Cr[i] = crOf(c, i); } return [Cb, Cr]; };
  const FACE_FX_NEG = {

    lipc(C, f) {
      const D = f.g.D, q = lipRegion(C, f, 0.3 * D); if (!q) return null;
      const { c, R } = q, n = c.n, [Cb, Cr] = ycc3(c), W2 = new Float32Array(n);
      for (let i = 0; i < n; i++) W2[i] = c.S[i] * (1 - Math.min(1, R[i] * 3));
      const bW22 = gC(c, W2, 0.22 * D), sb = nb(c, Cb, W2, 0.22 * D, bW22), sr = nb(c, Cr, W2, 0.22 * D, bW22), sy = nb(c, c.Y, W2, 0.22 * D, bW22), out = piece(c);
      let any = false;
      for (let i = 0; i < n; i++) { const m = R[i]; if (m < 0.005) continue; yccToRgb((sy[i] - c.Y[i]) * 0.3 * m, (sb[i] - Cb[i]) * 0.55 * m, (sr[i] - Cr[i]) * 0.55 * m, out.d, i * 3); any = true; }
      return any ? out : null;
    },

    blush(C, f) {
      const q = blushRegion(C, f); if (!q) return null;
      const { c, R } = q, n = c.n, D = f.g.D, [Cb, Cr] = ycc3(c), W2 = new Float32Array(n);
      for (let i = 0; i < n; i++) W2[i] = c.S[i] * (1 - R[i]);
      const bW30 = gC(c, W2, 0.3 * D), rb = nb(c, Cb, W2, 0.3 * D, bW30), rr = nb(c, Cr, W2, 0.3 * D, bW30), out = piece(c);
      for (let i = 0; i < n; i++) {
        const m = R[i]; if (m < 0.005) continue;
        const e = Cr[i] - rr[i]; if (e <= 0) continue;
        yccToRgb(0, (rb[i] - Cb[i]) * 0.45 * m * smooth01(0, 4, e), -e * 0.85 * m, out.d, i * 3);
      }
      return out;
    },

    contour(C, f) { const q = contourRegion(C, f); return q ? lumaDelta(q.c, q.R, Math.max(0.7, 0.012 * f.g.D), 0.09 * f.g.D, 0.85) : null; },

    hilite(C, f) {
      const q = hiliteMask(C, f); if (!q) return null;
      const { c, M, Ym, Yb } = q, out = piece(c);
      for (let i = 0; i < c.n; i++) {
        const m = M[i]; if (m < 0.003) continue;
        const k = -Math.max(0, Ym[i] - Yb[i]) * 0.75 * m / Math.max(1, Ym[i]);
        out.d[i * 3] = c.R[i] * k; out.d[i * 3 + 1] = c.G[i] * k; out.d[i * 3 + 2] = c.B[i] * k;
      }
      return out;
    },

    brow(C, f) {
      const D = f.g.D, q = browRegion(C, f, 0.2 * D); if (!q) return null;
      const { c, R, Ff } = q, n = c.n, W2 = new Float32Array(n);
      for (let i = 0; i < n; i++) W2[i] = c.S[i] * (1 - R[i]);
      const bW10 = gC(c, W2, 0.1 * D), fr = nb(c, c.R, W2, 0.1 * D, bW10), fg = nb(c, c.G, W2, 0.1 * D, bW10), fb = nb(c, c.B, W2, 0.1 * D, bW10), ss = Math.max(0.6, 0.0015 * Ff);
      const lr = gC(c, c.R, ss), lg = gC(c, c.G, ss), lb = gC(c, c.B, ss), out = piece(c);
      for (let i = 0; i < n; i++) { const m = R[i] * 0.5; if (m < 0.003) continue; out.d[i * 3] = (fr[i] - lr[i]) * m; out.d[i * 3 + 1] = (fg[i] - lg[i]) * m; out.d[i * 3 + 2] = (fb[i] - lb[i]) * m; }
      return out;
    },
  };
  const flipD = (p) => { if (p) for (let i = 0; i < p.d.length; i++) p.d[i] = -p.d[i]; return p; };

  function bodySkin(C) {
    if (C._body) return C._body;
    const z = C.zone || (C.zone = faceZone(C.faces, C.w, C.h, C.F)), o = new Float32Array(C.w * C.h);
    for (let i = 0; i < o.length; i++) o[i] = C.S[i] * (1 - z[i]);
    C._body = o;
    return o;
  }



  function sideZones(pose) {
    const ok = (i) => pose && pose[i] && pose[i][2] > 0.5;
    if (!ok(11) || !ok(12) || !ok(23) || !ok(24)) return [];
    const p = (i) => [pose[i][0], pose[i][1]], sh = Math.hypot(pose[11][0] - pose[12][0], pose[11][1] - pose[12][1]);
    if (sh < 8) return [];
    const midS = lerp2(p(11), p(12), 0.5), out = [];
    for (const [si, hi] of [[11, 23], [12, 24]]) {

      const S0 = p(si), H0 = p(hi), dx = H0[0] - S0[0], dy = H0[1] - S0[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const A = lerp2(S0, H0, 0.25), ox = S0[0] - midS[0], oy = S0[1] - midS[1];
      out.push({ cen: [A[0] + ox * 0.1, A[1] + oy * 0.1], ra: 0.2 * L, rb: 0.17 * sh, ux, uy });
    }
    return out;
  }
  const BODY_FX = {
    bodyb(C) {
      const S = bodySkin(C), F = C.F, box = boxOfMap(S, C.w, C.h, 0.01, Math.ceil(0.015 * F * 3) + 2); if (!box) return null;
      const c = cropOf(C, box, S);
      return spotCore(c, c.S, F);
    },
    stretch(C) {
      const S = bodySkin(C), F = C.F, sw = 0.006 * F, box = boxOfMap(S, C.w, C.h, 0.01, Math.ceil(sw * 12) + 2); if (!box) return null;
      const c = cropOf(C, box, S);

      const er = gC(c, c.S, sw * 4), R = new Float32Array(c.n);
      for (let i = 0; i < c.n; i++) R[i] = Math.max(0, Math.min(1, (er[i] - 0.5) * 2)) * c.S[i];
      return wrinkleCore(c, R, sw, 0.85, true);
    },
    bsmooth(C) {
      const S = bodySkin(C), F = C.F, s1 = Math.max(0.8, 0.004 * F), s2 = Math.max(3, 0.02 * F);
      const box = boxOfMap(S, C.w, C.h, 0.01, Math.ceil(s2 * 3 + s1 * 3) + 2); if (!box) return null;
      const c = cropOf(C, box, S);
      return fsSmooth(c, c.S, s1, s2, 0.95);
    },

    tone: detail.tone,

    sidef(C) {
      const zs = sideZones(C.pose); if (!zs.length) return null;
      const S = bodySkin(C), F = C.F, sw = Math.max(0.8, 0.016 * F);
      const pts = []; for (const z of zs) { const r = Math.max(z.ra, z.rb); pts.push([z.cen[0] - r, z.cen[1] - r], [z.cen[0] + r, z.cen[1] + r]); }
      const box = clampBox(ptsBox(pts, sw * 12 + 3), C.w, C.h); if (!box) return null;
      const c = cropOf(C, box, S), R = new Float32Array(c.n), er = gC(c, c.S, sw * 4);
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
        const i = y * c.w + x; if (c.S[i] < 0.01) continue;
        let m = 0;
        for (const z of zs) {
          const dx = x + c.x0 + 0.5 - z.cen[0], dy = y + c.y0 + 0.5 - z.cen[1];
          const u = (dx * z.ux + dy * z.uy) / z.ra, v = (-dx * z.uy + dy * z.ux) / z.rb, r = Math.sqrt(u * u + v * v);
          if (r < 1) m = Math.max(m, 1 - smooth01(0.55, 1, r));
        }
        R[i] = m * c.S[i] * Math.max(0, Math.min(1, (er[i] - 0.5) * 2));
      }
      return wrinkleCore(c, R, sw, 0.9, false);
    },
  };

  function splitLR(p, f) {
    const g = f.g, a = P(f.lm, 168), b = P(f.lm, 152);
    let nx = b[1] - a[1], ny = -(b[0] - a[0]); const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
    if (nx * g.ux + ny * g.uy < 0) { nx = -nx; ny = -ny; }
    const tw = 0.06 * g.D, n = p.w * p.h, pL = { x0: p.x0, y0: p.y0, w: p.w, h: p.h, d: new Float32Array(n * 3), s: 'L' }, pR = { x0: p.x0, y0: p.y0, w: p.w, h: p.h, d: new Float32Array(n * 3), s: 'R' };
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x, wR = smooth01(-tw, tw, (x + p.x0 + 0.5 - a[0]) * nx + (y + p.y0 + 0.5 - a[1]) * ny);
      for (let c = 0; c < 3; c++) { const v = p.d[i * 3 + c]; pR.d[i * 3 + c] = v * wR; pL.d[i * 3 + c] = v - v * wR; }
    }
    return [pL, pR];
  }




  function eraseCut(C, p) {
    const E = C.E; if (!E || !p) return p;
    for (let y = 0; y < p.h; y++) {
      const ei = (p.y0 + y) * C.w + p.x0, di = y * p.w * 3;
      for (let x = 0; x < p.w; x++) { const e = E[ei + x]; if (e > 0) { const k = 1 - e, j = di + x * 3; p.d[j] *= k; p.d[j + 1] *= k; p.d[j + 2] *= k; } }
    }
    return p;
  }


  function trimPiece(p){
    const {w,h,d}=p;
    if(w*h<1200)return p;
    let x0=w,y0=h,x1=0,y1=0;
    for(let y=0;y<h;y++){
      const off=y*w*3;let x=0,r=w;
      while(x<w&&!d[off+x*3]&&!d[off+x*3+1]&&!d[off+x*3+2])x++;
      if(x===w)continue;
      while(r>x&&!d[off+r*3-1]&&!d[off+r*3-2]&&!d[off+r*3-3])r--;
      x0=Math.min(x,x0);x1=Math.max(r,x1);y0=Math.min(y,y0);y1=y+1;
    }
    if(y0===h)return {...p,w:1,h:1,d:new Float32Array(3)};
    const width=x1-x0,height=y1-y0;
    if(width*height>w*h*.88)return p;
    const buf=new Float32Array(width*height*3);
    for(let y=y0;y<y1;y++)buf.set(d.subarray(3*(w*y+x0),3*(w*y+x1)),(y-y0)*width*3);
    return {...p,x0:p.x0+x0,y0:p.y0+y0,w:width,h:height,d:buf};
  }
  function rtUnit(C, vk, faceIdx) {
    const key = rtBase(vk), neg = key !== vk;
    if (FACE_FX[key]) {
      const out = [], pair = !!(RT_MAP[key] && RT_MAP[key].pair);
      const fn = !neg ? FACE_FX[key] : FACE_FX_NEG[key] || ((C2, f) => flipD(FACE_FX[key](C2, f)));
      (C.faces || []).forEach((f, i) => {
        if (faceIdx != null && i !== faceIdx) return;
        if (!f.g) f.g = geom(f.lm);
        const p = eraseCut(C, fn(C, f)); if (!p) return;
        if (pair) out.push(...splitLR(p, f).map(trimPiece)); else out.push(trimPiece(p));
      });
      return out;
    }
    if (BODY_FX[key] && !neg) { const p = eraseCut(C, BODY_FX[key](C)); return p ? [p] : []; }
    return [];
  }
  const RT_FACE = Object.keys(FACE_FX), RT_BODY = Object.keys(BODY_FX);

  function addPieces(acc, W, pieces, k) {
    if (kZero(k)) return;
    for (const p of pieces || []) {
      const kk = typeof k === 'number' ? k : p.s ? k[p.s] : (k.L + k.R) / 2;
      if (!kk) continue;
      for (let y = 0; y < p.h; y++) {
        let si = y * p.w * 3, di = ((p.y0 + y) * W + p.x0) * 3;
        for (let x = 0; x < p.w * 3; x++) acc[di + x] += p.d[si + x] * kk;
      }
    }
  }







  const SHAPE = [
    { k: 'slim', lab: '瘦身', tip: '整个身体（含手臂）往身体中线收；往左=变壮' },
    { k: 'height', lab: '增高', tip: '脖子以下整体拉长（横线不弯）；往左=变矮' },
    { k: 'head', lab: '小头', tip: '整颗头连头发、帽子一起缩小（下巴不动）；往左=变大' },
    { k: 'faceS', lab: '小脸', tip: '只缩脸（五官跟着一起），头发和头顶不动、下巴不动；往左=变大' },
    { k: 'neckLen', lab: '脖子长度', tip: '往右=脖子变长' },
    { k: 'neckW', lab: '脖子宽度', tip: '往右=脖子变粗，往左=变细' },
    { k: 'shoulder', lab: '肩宽', pair: true, tip: '往右=肩膀变宽，往左=变窄' },
    { k: 'arm', lab: '手臂', pair: true, tip: '往右=手臂变粗，往左=变细' },
    { k: 'bust', lab: '丰胸', pair: true, tip: '往右=胸变大，往左=变小' },
    { k: 'bustPos', lab: '胸部位置', tip: '往右=往上提，往左=往下' },
    { k: 'upper', lab: '上半身', tip: '肩到胯这一段：往右=变长' },
    { k: 'lower', lab: '下半身', tip: '胯到脚踝这一段：往右=变长' },
    { k: 'waist', lab: '瘦腰', tip: '腰往里收；往左=变粗' },
    { k: 'waistLen', lab: '长短腰', tip: '胸下到胯这一段：往右=腰变长' },
    { k: 'thigh', lab: '瘦大腿', pair: true, tip: '往右=大腿变细' },
    { k: 'calf', lab: '瘦小腿', pair: true, tip: '往右=小腿变细' },
    { k: 'legs', lab: '长腿', tip: '膝盖到脚踝拉长（显腿长最自然的那一段）' },
  ];
  const SHAPE_MAP = {}; for (const r of SHAPE) SHAPE_MAP[r.k] = r;
  const SHAPE_VKEYS = []; for (const r of SHAPE) { if (r.pair) SHAPE_VKEYS.push(r.k + 'L', r.k + 'R'); else SHAPE_VKEYS.push(r.k); }
  const zeroShape = () => { const o = {}; for (const k of SHAPE_VKEYS) o[k] = 0; return o; };
  function normShape(p) {
    const o = zeroShape();
    if (p && typeof p === 'object') for (const r of SHAPE) {
      const lo = r.min == null ? -100 : r.min;
      if (!r.pair) { o[r.k] = clampI(p[r.k], lo, 100, 0); continue; }
      for (const sd of ['L', 'R']) o[r.k + sd] = clampI(p[r.k + sd] != null ? p[r.k + sd] : p[r.k], lo, 100, 0);
    }
    return o;
  }
  const shapeIsZero = (p) => SHAPE_VKEYS.every((k) => !p || !p[k]);

  function capsule(A, B, R, R2, k, fe, tc, tw) {
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (!(L > 1) || !k) return null;
    const pad = R2 + (fe || R);
    return { t: 4, ax: A[0], ay: A[1], dx, dy, L, iL: 1 / L, iL2: 1 / (L * L), nx: -dy / L, ny: dx / L, R, R2, k, fe: fe || R, tc: tc || 0, tw: tw || 0,
      box: [Math.min(A[0], B[0]) - pad, Math.min(A[1], B[1]) - pad, Math.max(A[0], B[0]) + pad, Math.max(A[1], B[1]) + pad] };
  }




  function vmapPrim(bands, free, frame) {
    const [fx0, fy0, fx1, fy1] = frame, Hf = fy1 - fy0;
    if (!(Hf > 4)) return null;
    const st = Math.max(1, Hf / 1024), n = Math.ceil(Hf / st) + 1, rho = new Float64Array(n).fill(1);

    const win = (y, a, b) => { const e = Math.max(1, Math.min(0.12 * (b - a), (b - a) / 4)); return smooth01(a, a + 2 * e, y) * (1 - smooth01(b - 2 * e, b, y)); };
    let any = false, exTop = 0, exBot = 0;
    for (const B of bands) {
      if (!(B.b > B.a + 2) || Math.abs(B.s - 1) < 1e-4) continue;
      any = true;
      let ex = 0;
      for (let i = 0; i < n; i++) { const d = (B.s - 1) * win(fy0 + i * st, B.a, B.b); rho[i] += d; ex += d * st; }
      if (B.anchor === 'below') exTop += ex; else if (B.anchor === 'above') exBot += ex; else { exTop += ex / 2; exBot += ex / 2; }
    }
    if (!any) return null;
    const zone = (Fr) => { const fw = new Float64Array(n); let fl = 0; if (Fr && Fr.b > Fr.a + 2) for (let i = 0; i < n; i++) { fw[i] = win(fy0 + i * st, Fr.a, Fr.b); fl += fw[i] * st; } return { fw, fl }; };
    const T = zone(free.top), Bt = zone(free.bot);




    const take = (Z, ex) => { if (!(Z.fl > 1) || !ex) return ex; const c = Math.max(-0.4, Math.min(1.5, -ex / Z.fl)); for (let i = 0; i < n; i++) rho[i] += c * Z.fw[i]; return ex + c * Z.fl; };
    const leftTop = take(T, exTop), leftBot = take(Bt, exBot);
    for (let i = 0; i < n; i++) if (rho[i] < 0.3) rho[i] = 0.3;

    const tab = new Float32Array(n); let acc = 0;
    for (let i = 0; i < n; i++) { tab[i] = acc - i * st - leftTop; if (i < n - 1) acc += (rho[i] + rho[i + 1]) / 2 * st; }
    return { t: 3, y0: fy0, st, tab, box: [fx0, fy0, fx1, fy1], over: { top: Math.max(0, leftTop), bot: Math.max(0, leftBot) } };
  }


  function poseFace(pose, faces) {
    if (!faces || !faces.length) return null;
    const ok0 = pose && pose[0] && pose[0][2] > 0.5;
    let face = null;
    if (ok0) { let bd = Infinity; for (const f of faces) { const g = f.g || geom(f.lm), d = Math.hypot(g.c[0] - pose[0][0], g.c[1] - pose[0][1]); if (d < bd) { bd = d; face = f; } } }
    else face = faces.reduce((a, f) => ((f.g || geom(f.lm)).hw > (a.g || geom(a.lm)).hw ? f : a), faces[0]);
    if (face && !face.g) face.g = geom(face.lm);
    return face;
  }













  function bustPriors(pose, faces) {
    const ok = (i) => !!(pose && pose[i] && pose[i][2] > 0.5), p = (i) => [pose[i][0], pose[i][1]];
    if (!ok(11) || !ok(12) || !ok(23) || !ok(24)) return null;
    const shW = Math.hypot(pose[11][0] - pose[12][0], pose[11][1] - pose[12][1]); if (shW < 8) return null;
    const midS = lerp2(p(11), p(12), 0.5), midH = lerp2(p(23), p(24), 0.5);
    const tax = midH[0] - midS[0], tay = midH[1] - midS[1], tL = Math.hypot(tax, tay) || 1, tux = tax / tL, tuy = tay / tL;
    const face = poseFace(pose, faces);
    const headT = (k, fb) => {
      if (!face) return fb * tL;
      const chin = P(face.lm, 152), Hh = faceLen(face.g, face.lm), s0 = (chin[0] - midS[0]) * tux + (chin[1] - midS[1]) * tuy;
      return Math.max(0.08 * tL, Math.min(0.92 * tL, s0 + k * Hh));
    };
    const bustT = Math.min(headT(1.0, 0.25), 0.3 * tL);
    let frontX = 0;
    if (pose[11].length > 3 && pose[12].length > 3) { const dx = pose[12][0] - pose[11][0], dz = pose[12][3] - pose[11][3]; frontX = Math.max(-0.3 * shW, Math.min(0.3 * shW, 0.25 * (dx > 0 ? dz : -dz))); }
    const m0 = [midS[0] + tux * bustT + frontX, midS[1] + tuy * bustT], faceW = face ? 2 * face.g.hw : 0;
    const R = Math.min(0.27 * shW, Math.max(0.2 * shW, 0.55 * faceW));
    const leftIs11 = pose[11][0] <= pose[12][0];
    const priors = [leftIs11 ? 11 : 12, leftIs11 ? 12 : 11].map((si) => { const S0 = p(si); return { cx: m0[0] + (S0[0] - midS[0]) * 0.5, cy: m0[1] + (S0[1] - midS[1]) * 0.5, R }; });
    return { ax: { midS, tux, tuy, shW }, priors };
  }

  function priorCups(bp) {
    if (!bp) return null;
    const { ax, priors } = bp, phi = Math.atan2(ax.tuy, ax.tux);
    return priors.map((q) => {
      const sd = Math.sign((q.cx - ax.midS[0]) * -ax.tuy + (q.cy - ax.midS[1]) * ax.tux) || 1;
      return { cx: q.cx, cy: q.cy, a: 0.85 * q.R, b: 0.85 * q.R, phi, side: sd };
    });
  }

  function bustFind(rgba, W, H, Pm, pose, faces) {
    const bp = bustPriors(pose, faces); if (!bp) return null;
    const { ax, priors } = bp, { shW } = ax, across = [-ax.tuy, ax.tux], down = [ax.tux, ax.tuy];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of priors) { x0 = Math.min(x0, q.cx - q.R); y0 = Math.min(y0, q.cy - q.R); x1 = Math.max(x1, q.cx + q.R); y1 = Math.max(y1, q.cy + q.R); }
    const pad = 0.5 * shW;
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad)); x1 = Math.min(W, Math.ceil(x1 + pad)); y1 = Math.min(H, Math.ceil(y1 + pad + 0.5 * shW));
    const w = x1 - x0, h = y1 - y0, n = w * h;
    if (w < 8 || h < 8) return priorCups(bp);
    const Y = new Float32Array(n), Pc = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y0 + y) * W + x0 + x, i = y * w + x; Y[i] = 0.299 * rgba[s * 4] + 0.587 * rgba[s * 4 + 1] + 0.114 * rgba[s * 4 + 2]; Pc[i] = Pm ? Pm[s] : 1; }
    const Ys = gaussFast(Y, w, h, Math.max(1, 0.022 * shW)), GX = new Float32Array(n), GY = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; GX[i] = (Ys[i + 1] - Ys[i - 1]) / 2; GY[i] = (Ys[i + w] - Ys[i - w]) / 2; }

    const gs = [];
    for (let i = 0; i < n; i += 3) if (Pc[i] > 0.5) gs.push(Math.hypot(GX[i], GY[i]));
    gs.sort((p1, p2) => p1 - p2);
    const gref = Math.max(1, gs.length ? gs[Math.floor(gs.length * 0.75)] * 1.5 : 4);
    const bil = (A, x, y) => {
      x -= x0; y -= y0; if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return null;
      const xi = x | 0, yi = y | 0, a = x - xi, b = y - yi, k = yi * w + xi;
      return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + w] * (1 - a) + A[k + w + 1] * a) * b;
    };
    const NS = 40, cs = [], sn = [];
    for (let k = 0; k < NS; k++) { const t = (k + 0.5) / NS * 2 * Math.PI; cs.push(Math.cos(t)); sn.push(Math.sin(t)); }
    const dn = Math.max(1, 0.02 * shW);
    const frame = (q, side) => { const lat = [across[0] * side, across[1] * side], ct = Math.cos(q.th), st = Math.sin(q.th); return [[lat[0] * ct + down[0] * st, lat[1] * ct + down[1] * st], [-lat[0] * st + down[0] * ct, -lat[1] * st + down[1] * ct]]; };
    function score(q, side, prior) {
      const asp = q.b / q.a; if (asp < 0.75 || asp > 1.35 || Math.abs(q.th) > 0.45) return -9;
      const pc = bil(Pc, q.cx, q.cy); if (pc == null || pc < 0.6) return -9;
      const [e1, e2] = frame(q, side);
      let E = 0, Wt = 0, out = 0, Wo = 0;
      for (let k = 0; k < NS; k++) {
        const c = cs[k], s = sn[k], px = q.cx + q.a * c * e1[0] + q.b * s * e2[0], py = q.cy + q.a * c * e1[1] + q.b * s * e2[1];
        let nx = c / q.a * e1[0] + s / q.b * e2[0], ny = c / q.a * e1[1] + s / q.b * e2[1]; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;

        const wgt = (0.12 + 0.88 * Math.max(0, s) + 0.5 * Math.max(0, c) * (s > -0.5 ? 1 : 0.3)) * (c < 0 ? 0.6 : 1);
        let bst = 0, any = false;
        for (const o of [-dn, 0, dn]) { const gx = bil(GX, px + nx * o, py + ny * o), gy = bil(GY, px + nx * o, py + ny * o); if (gx == null) continue; any = true; bst = Math.max(bst, Math.min(1, Math.abs(gx * nx + gy * ny) / gref)); }
        Wt += wgt; if (any) E += bst * wgt;
        const pv = bil(Pc, px, py); if (pv != null && s > -0.3) { const wo = c < 0.3 ? 1 : 0.4; out += wo * (pv < 0.35 ? 1 : 0); Wo += wo; }
      }
      E /= Wt || 1; out /= Wo || 1;
      let I = 0, ni = 0;
      for (const r of [0, 0.35, 0.65]) for (let k = 0; k < (r ? 8 : 1); k++) {
        const t = k / 8 * 2 * Math.PI, px = q.cx + r * (q.a * Math.cos(t) * e1[0] + q.b * Math.sin(t) * e2[0]), py = q.cy + r * (q.a * Math.cos(t) * e1[1] + q.b * Math.sin(t) * e2[1]);
        const gx = bil(GX, px, py), gy = bil(GY, px, py); if (gx == null) continue; I += Math.min(1, Math.hypot(gx, gy) / gref); ni++;
      }
      I /= ni || 1;
      const ddx = q.cx - prior.cx, ddy = q.cy - prior.cy, along = ddx * down[0] + ddy * down[1], acr = ddx * across[0] + ddy * across[1];
      const d = Math.hypot(acr / (0.3 * shW), along / ((along > 0 ? 0.55 : 0.3) * shW)), sz = Math.log(Math.sqrt(q.a * q.b) / prior.R) / Math.log(1.6);
      return E - 0.35 * I - 0.8 * out - 0.5 * d * d - 0.3 * sz * sz;
    }
    const res = [], st = 0.05 * shW;
    for (let k = 0; k < priors.length; k++) {
      const prior = priors[k], side = Math.sign((prior.cx - ax.midS[0]) * across[0] + (prior.cy - ax.midS[1]) * across[1]) || (k ? 1 : -1);
      const cand = [];
      for (let dy = -6; dy <= 12; dy++) for (let dx = -6; dx <= 6; dx++) {
        const cx = prior.cx + dx * st * across[0] + dy * st * down[0], cy = prior.cy + dx * st * across[1] + dy * st * down[1];
        for (const rf of [0.6, 0.75, 0.9, 1.05, 1.2, 1.4]) for (const asp of [0.85, 1, 1.15]) for (const th of [-0.35, -0.17, 0, 0.17, 0.35]) {
          const r = prior.R * rf, q = { cx, cy, a: r / Math.sqrt(asp), b: r * Math.sqrt(asp), th };
          const s = score(q, side, prior); if (s > -9) cand.push([s, q]);
        }
      }
      cand.sort((A, B) => B[0] - A[0]);

      const picked = [];
      for (const [s0, q0] of cand) {
        if (picked.length >= 24) break;
        if (picked.some(([, pq]) => Math.hypot(pq.cx - q0.cx, pq.cy - q0.cy) < 0.08 * shW && Math.abs(Math.log(pq.a * pq.b / (q0.a * q0.b))) < 0.3)) continue;
        picked.push([s0, q0]);
      }
      const tops = [];
      for (const [s0, q0] of picked) {
        let q = Object.assign({}, q0), s = s0;
        for (const stp of [0.5, 0.25, 0.12]) {
          let moved = true;
          while (moved) {
            moved = false;
            for (const [key, dv] of [['cx', stp * st], ['cy', stp * st], ['a', stp * 0.1 * prior.R], ['b', stp * 0.1 * prior.R], ['th', stp * 0.1]]) for (const sg of [1, -1]) {
              const q2 = Object.assign({}, q); q2[key] += sg * dv; if (q2.a < 0.4 * prior.R || q2.b < 0.4 * prior.R) continue;
              const s2 = score(q2, side, prior); if (s2 > s + 1e-4) { q = q2; s = s2; moved = true; }
            }
          }
        }
        tops.push([s, q]);
      }
      res.push({ side, tops });
    }
    if (res.some((r) => !r.tops.length)) return priorCups(bp);
    let pair = null, bestS = -Infinity;
    for (const [sa, qa] of res[0].tops) for (const [sb, qb] of res[1].tops) {
      const dx = qb.cx - qa.cx, dy = qb.cy - qa.cy, dd = Math.hypot(dx, dy), ra = Math.sqrt(qa.a * qa.b), rb = Math.sqrt(qb.a * qb.b);
      const dAlong = Math.abs(dx * down[0] + dy * down[1]), dAcross = Math.abs(dx * across[0] + dy * across[1]);
      const ov = Math.max(0, 0.9 * (ra + rb) - dd) / (ra + rb);
      const pen = 3 * ov + 0.4 * Math.max(0, Math.abs(Math.log(ra / rb)) - Math.log(1.35)) + 400 * Math.max(0, dAlong / shW - 0.06) ** 2
        + 20 * Math.max(0, 0.3 - dAcross / shW) + 20 * Math.max(0, dAcross / shW - 0.85);
      if (sa + sb - pen > bestS) { bestS = sa + sb - pen; pair = [qa, qb]; }
    }
    return pair.map((q, k) => { const [, e2] = frame(q, res[k].side), e1 = frame(q, res[k].side)[0]; return { cx: q.cx, cy: q.cy, a: q.a, b: q.b, phi: Math.atan2(e2[1], e2[0]), side: Math.sign(e1[0] * -e2[1] + e1[1] * e2[0]) || 1 }; });
  }

  const cupsNorm = (cps, W, H, auto) => (cps && cps.length === 2 ? { L: cupN(cps[0], W, H), R: cupN(cps[1], W, H), auto: !!auto } : null);
  const cupN = (q, W, H) => ({ x: q.cx / W, y: q.cy / H, a: q.a / W, b: q.b / W, phi: q.phi, side: q.side });

  function cupsPx(N, rect, pw, ph) {
    if (!N || !N.L || !N.R) return null;
    const [rx, ry, rw, rh] = rect || [0, 0, 1, 1];
    return [N.L, N.R].map((q) => ({ cx: (q.x - rx) / rw * pw, cy: (q.y - ry) / rh * ph, a: q.a / rw * pw, b: q.b / rw * pw, phi: q.phi, side: q.side }));
  }

  function normCups(N) {
    if (!N || typeof N !== 'object') return null;
    const one = (q) => {
      if (!q || typeof q !== 'object') return null;
      const x = Number(q.x), y = Number(q.y), a = Number(q.a), b = Number(q.b), phi = Number(q.phi), side = Number(q.side) < 0 ? -1 : 1;
      if (![x, y, a, b, phi].every(Number.isFinite) || a <= 0 || b <= 0) return null;
      return { x: Math.max(-1, Math.min(2, x)), y: Math.max(-1, Math.min(2, y)), a: Math.min(1, a), b: Math.min(1, b), phi, side };
    };
    const L = one(N.L), R = one(N.R);
    return L && R ? { L, R, auto: N.auto !== false } : null;
  }



  function cupsPrim(E, ss, lift) {
    const c = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    (E || []).forEach((e, k) => {
      const s = ss[k];
      if (!e || !(e.a > 1) || !(e.b > 1) || (!s && !lift)) return;
      const e2x = Math.cos(e.phi), e2y = Math.sin(e.phi), Rr = Math.max(e.a, e.b) * 2 + 0.55 * e.b;
      c.push({ cx: e.cx, cy: e.cy, a: e.a, b: e.b, ia: 1 / e.a, ib: 1 / e.b, e1x: -e2y * e.side, e1y: e2x * e.side, e2x, e2y, s: Math.max(-0.5, Math.min(0.6, s || 0)), lift: lift || 0 });
      x0 = Math.min(x0, e.cx - Rr); y0 = Math.min(y0, e.cy - Rr); x1 = Math.max(x1, e.cx + Rr); y1 = Math.max(y1, e.cy + Rr);
    });
    return c.length ? { t: 7, c, box: [x0, y0, x1, y1] } : null;
  }
  function shapePrims(pose, faces, sp, frame, cups) {
    const out = [];
    if (!sp || shapeIsZero(sp)) return out;

    const c = (k) => liqCurve((Number(sp[k]) || 0) / 100) / LIQ_GAIN;
    const ok = (i) => !!(pose && pose[i] && pose[i][2] > 0.5);
    const p = (i) => [pose[i][0], pose[i][1]];

    let face = null;
    if (faces && faces.length) {
      if (ok(0)) { let bd = Infinity; for (const f of faces) { const g = f.g || geom(f.lm), d = Math.hypot(g.c[0] - pose[0][0], g.c[1] - pose[0][1]); if (d < bd) { bd = d; face = f; } } }
      else face = faces.reduce((a, f) => ((f.g || geom(f.lm)).hw > (a.g || geom(a.lm)).hw ? f : a), faces[0]);
      if (face && !face.g) face.g = geom(face.lm);
    }



    if (c('head') && face) {
      const g = face.g, L = faceLen(g, face.lm), chin = P(face.lm, 152), m = -0.12 * c('head'), hb = face.head;
      let hc, ra, rb, G = g;
      if (hb && hb[3] > hb[1] + 4 && hb[2] > hb[0] + 4) {
        G = { ux: 1, uy: 0, lu: (p, c0) => p[0] - c0[0], lv: (p, c0) => p[1] - c0[1] };
        hc = [(hb[0] + hb[2]) / 2, (hb[1] + chin[1]) / 2];
        ra = Math.max(1.7 * g.hw, (hb[2] - hb[0]) / 2 * 1.2); rb = Math.max(0.95 * L, (chin[1] - hb[1]) / 2 * 1.25);
      } else { hc = add2(mean(face.lm, IDX.oval), vecV(g, -0.35 * L)); ra = 2.3 * g.hw; rb = 1.35 * L; }
      const cu = G.lu(chin, hc), cv = G.lv(chin, hc);
      out.push(aff(G, hc, ra, rb, 0.65, [m, 0, 0, m], [-m * cu, -m * cv]));
    }

    if (c('faceS') && face) {
      const g = face.g, L = faceLen(g, face.lm), hc = mean(face.lm, IDX.oval), chin = P(face.lm, 152);
      const m = -0.12 * c('faceS'), cu = g.lu(chin, hc), cv = g.lv(chin, hc);
      out.push(aff(g, hc, 1.35 * g.hw, 0.8 * L, 0.55, [m, 0, 0, m], [-m * cu, -m * cv]));
    }
    if (!ok(11) || !ok(12)) return out;
    const subjLeftIsScreenLeft = pose[11][0] <= pose[12][0];
    const SIDE = (sd) => ((sd === 'L') === subjLeftIsScreenLeft ? { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27 } : { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28 });
    const shW = Math.hypot(pose[11][0] - pose[12][0], pose[11][1] - pose[12][1]);
    if (shW < 8) return out;
    const midS = lerp2(p(11), p(12), 0.5), hipsOk = ok(23) && ok(24), midH = hipsOk ? lerp2(p(23), p(24), 0.5) : [midS[0], midS[1] + 1.4 * shW];



    const tax = midH[0] - midS[0], tay = midH[1] - midS[1], tL = Math.hypot(tax, tay) || 1, tux = tax / tL, tuy = tay / tL;
    const headT = (k, fb) => {
      if (!face) return fb * tL;
      const chin = P(face.lm, 152), H = faceLen(face.g, face.lm), s0 = (chin[0] - midS[0]) * tux + (chin[1] - midS[1]) * tuy;
      return Math.max(0.08 * tL, Math.min(0.92 * tL, s0 + k * H));
    };

    const waistT = Math.min(headT(1.85, 0.5), 0.6 * tL), onAxis = (t) => [midS[0] + tux * t, midS[1] + tuy * t];



    let frontX = 0;
    if (pose[11].length > 3 && pose[12].length > 3) {
      const dx = pose[12][0] - pose[11][0], dz = pose[12][3] - pose[11][3];
      frontX = Math.max(-0.3 * shW, Math.min(0.3 * shW, 0.25 * (dx > 0 ? dz : -dz)));
    }

    const kneesOk = ok(25) && ok(26), anklesOk = ok(27) && ok(28);
    const feetY = Math.max(...[27, 28, 29, 30, 31, 32].filter(ok).map((i) => pose[i][1]), -Infinity);
    const headTop = face ? P(face.lm, 10)[1] - 0.35 * faceLen(face.g, face.lm) : (ok(0) ? pose[0][1] - 0.6 * shW : midS[1] - 1.2 * shW);


    const bands = [], Hf = frame[3] - frame[1];
    const ankleY = anklesOk ? (pose[27][1] + pose[28][1]) / 2 : null, kneeY = kneesOk ? (pose[25][1] + pose[26][1]) / 2 : null;
    if (c('height')) bands.push({ a: midS[1], b: ankleY != null ? ankleY : frame[3], s: 1 + 0.08 * c('height'), anchor: 'above' });
    if (c('neckLen') && face) bands.push({ a: P(face.lm, 152)[1], b: midS[1] - 0.04 * shW, s: 1 + 0.45 * c('neckLen'), anchor: 'below' });
    if (c('upper') && hipsOk) bands.push({ a: midS[1], b: midH[1], s: 1 + 0.12 * c('upper'), anchor: 'above' });


    if (c('waistLen') && hipsOk) {
      const ta = Math.min(headT(1.3, 0.45), 0.45 * tL), tb = Math.max(ta + 0.08 * tL, Math.min(headT(2.35, 0.8), 0.85 * tL));
      bands.push({ a: onAxis(ta)[1], b: onAxis(tb)[1], s: 1 + 0.3 * c('waistLen'), anchor: 'above' });
    }
    if (c('lower') && hipsOk && ankleY != null) bands.push({ a: midH[1], b: ankleY, s: 1 + 0.12 * c('lower'), anchor: 'above' });
    if (c('legs') && kneeY != null && ankleY != null) bands.push({ a: kneeY, b: ankleY, s: 1 + 0.2 * c('legs'), anchor: 'above' });
    if (bands.length) {
      const free = { top: { a: frame[1], b: headTop - 0.03 * Hf }, bot: feetY > -Infinity ? { a: feetY + 0.03 * Hf, b: frame[3] } : null };
      const vm = vmapPrim(bands, free, frame); if (vm) out.push(vm);
    }

    const lowEnd = ankleY != null ? [midS[0], ankleY] : kneeY != null ? [midS[0], kneeY] : [midH[0], midH[1] + 0.3 * shW];
    if (c('slim')) { const q = capsule(midS, lowEnd, 0.5 * shW, 1.35 * shW, 0.09 * c('slim'), 0.4 * shW); if (q) out.push(q); }



    if (c('waist')) { const fx = 0.8 * frontX, q = capsule([midS[0] + fx, midS[1]], [midH[0] + fx, midH[1]], 0.42 * shW, 1.15 * shW, 0.22 * c('waist'), 0.3 * shW, waistT / tL, 0.22); if (q) out.push(q); }
    if (c('neckW') && face) { const q = capsule(P(face.lm, 152), midS, 0.16 * shW, 0.45 * shW, -0.2 * c('neckW'), 0.12 * shW); if (q) out.push(q); }
    for (const sd of ['L', 'R']) {
      const J = SIDE(sd);
      const a = c('arm' + sd);
      if (a && ok(J.el)) {
        const q1 = capsule(p(J.sh), p(J.el), 0.11 * shW, 0.3 * shW, -0.18 * a, 0.1 * shW); if (q1) out.push(q1);
        if (ok(J.wr)) { const q2 = capsule(p(J.el), p(J.wr), 0.085 * shW, 0.24 * shW, -0.18 * a, 0.08 * shW); if (q2) out.push(q2); }
      }
      const th = c('thigh' + sd);
      if (th && ok(J.hip) && ok(J.kn)) { const q = capsule(p(J.hip), p(J.kn), 0.17 * shW, 0.42 * shW, 0.14 * th, 0.12 * shW); if (q) out.push(q); }
      const ca = c('calf' + sd);
      if (ca && ok(J.kn) && ok(J.an)) { const q = capsule(p(J.kn), p(J.an), 0.11 * shW, 0.3 * shW, 0.14 * ca, 0.1 * shW); if (q) out.push(q); }
      const so = c('shoulder' + sd);
      if (so) {
        const S0 = p(J.sh), dir = [S0[0] - midS[0], S0[1] - midS[1]], dl = Math.hypot(dir[0], dir[1]) || 1, ux = dir[0] / dl, uy = dir[1] / dl, d = 0.08 * so * shW;
        const arm = ok(J.el) ? lerp2(S0, p(J.el), 0.3) : [S0[0], S0[1] + 0.3 * shW];
        out.push(pts([S0, arm, midS], [[ux * d, uy * d], [ux * d * 0.8, uy * d * 0.8], [0, 0]], 0.45 * shW));
      }
    }


    const bL = c('bustL'), bR = c('bustR'), bp = c('bustPos');
    if ((bL || bR || bp) && hipsOk) {
      const E = cups && cups.length === 2 ? cups : priorCups(bustPriors(pose, faces));
      if (E) { const q = cupsPrim(E, [bL > 0 ? 0.22 * bL : 0.18 * bL, bR > 0 ? 0.22 * bR : 0.18 * bR], 0.2 * bp); if (q) out.push(q); }
    }
    return out;
  }

  function shapeAvail(pose, hasFace) {
    const ok = (i) => !!(pose && pose[i] && pose[i][2] > 0.5), sh = ok(11) && ok(12), hips = sh && ok(23) && ok(24);
    const kn = ok(25) && ok(26), an = ok(27) && ok(28);
    return {
      slim: sh, height: sh, head: hasFace, faceS: hasFace, neckLen: sh && hasFace, neckW: sh && hasFace, shoulder: sh, arm: sh && (ok(13) || ok(14)), bust: hips, bustPos: hips,
      upper: hips, lower: hips && an, waist: hips, waistLen: hips, thigh: hips && kn, calf: kn && an, legs: kn && an, side: hips,
    };
  }

  return {
    detail, IDX, N_LM, LIQ, FACE_KEYS, zeroFace, normFace, faceIsZero, liqCurve, NG_DEFAULTS, normNg, ngIsOn, normPreset, normLink, FACTORY_PRESETS,
    RT, RT_KEYS, RT_VKEYS, RT_MAP, RT_FACE, RT_BODY, RT_TERMS, rtBase, rtIsFace: (vk) => !!FACE_FX[rtBase(vk)], MKC_KEYS, normMkc, rtCacheKey,
    zeroRt, normRt, rtIsZero, rtK, kZero, kSame, rtUnit, addPieces, sideZones, findIris, fstretch, hueDir,
    SHAPE, SHAPE_MAP, SHAPE_VKEYS, zeroShape, normShape, shapeIsZero, shapePrims, shapeAvail, capsule, vmapPrim,
    bustPriors, bustFind, priorCups, cupsNorm, cupsPx, normCups, cupsPrim, cupsOn: (sp) => !!sp && ['bustL', 'bustR', 'bustPos'].some((k) => Number(sp[k])),
    paintStroke, strokeMasks, applyStrokes, normStrokes, MASK_SECS, LIQ_SECS, strokesOf, rtSec, liqPrims,
    scaleLm, geom, facePrims, buildPrims, evalD, buildMap, mapAt, warpRGBA, warpScalar,
    gauss, gaussFast, boxOfMap, ngSigmas, ngField, ngGray, faceZone, grayOf, softLight, lumaOf, skinModel, skinDist, allowMask, skinFrom, faceScale, fillPoly,
    sampleBilinear, sampleCubic, guided,
  };
});
