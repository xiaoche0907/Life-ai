










(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.GlowEngine = factory(); root.GLOW_ENGINE_FACTORY = factory; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = {
    thr: 0.50,
    bloom: 4.5,
    radius: 2.5,
    soft: 0.35,
    bloomCA: 0,
    streaks: 0,
    slen: 14,
    sangle: 0,
    sgain: 8,
    streakCA: 0,
    lensCA: 0,
    lensFall: 0.5,
    fringe: 0,
    tint: '#ffd8a8',
    tintAmt: 0.35,
    opacity: 100,
    blend: 'screen',

    glitch: 'off',
    gAmt: 0.5,
    gDensity: 0.5,
    gSize: 0.5,
    gShift: 0.3,
    gSeed: 1,
    halftone: 'off',
    htSize: 0.35,
    htAngle: 0,
    htMix: 1,
    grain: 0,
    grainSize: 0.3,
    scan: 0,
    scanDensity: 0.5,
    pixel: 0,

    oil: 'off',
    oilAmt: 1,
    oilBrush: 0.4,
    oilLen: 0.5,
    oilDetail: 0.6,
    oilImpasto: 0.5,
    oilLight: 135,
    oilCanvas: 0.3,
    oilSeed: 1,

    ana: 0,
    anaLen: 0.5,
    anaColor: '#6aa8ff',
    halo: 0,
    haloR: 0.4,



    mb: 'off',
    mbAmt: 0.75,
    mbLen: 0.35,
    mbAngle: 180,
    mbGhosts: 5,
    mbDecay: 0.5,
    mbSharp: 1,
    mbHi: 0,
    mbRGB: 0,
  };
  const BLENDS = ['screen', 'linearDodge', 'lighten'];
  const GLITCHES = ['off', 'artifact', 'wave', 'signal', 'diverge', 'vhs'];
  const HALFTONES = ['off', 'color', 'screen', 'news'];
  const OILS = ['off', 'real', 'impr', 'knife'];
  const TRAILS = ['off', 'trail', 'ghost', 'pan', 'shake'];

  const caMul = (ca, up, down, floor) => [1 + up * ca, 1, Math.max(floor, 1 - down * ca)];

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  function normParams(p) {
    const o = Object.assign({}, DEFAULTS, p || {});
    o.thr = clamp01(num(o.thr, DEFAULTS.thr));
    o.bloom = Math.max(0, Math.min(12, num(o.bloom, DEFAULTS.bloom)));
    o.radius = Math.max(0.2, Math.min(25, num(o.radius, DEFAULTS.radius)));
    o.soft = clamp01(num(o.soft, DEFAULTS.soft));
    o.bloomCA = clamp01(num(o.bloomCA, 0));
    o.streaks = [0, 2, 4, 6, 8].includes(Number(o.streaks)) ? Number(o.streaks) : DEFAULTS.streaks;
    o.slen = Math.max(1, Math.min(40, num(o.slen, DEFAULTS.slen)));
    o.sangle = ((num(o.sangle, 0) % 180) + 180) % 180;
    o.sgain = Math.max(0, Math.min(20, num(o.sgain, DEFAULTS.sgain)));
    o.streakCA = clamp01(num(o.streakCA, 0));
    o.lensCA = clamp01(num(o.lensCA, 0));
    o.lensFall = clamp01(num(o.lensFall, DEFAULTS.lensFall));
    o.fringe = clamp01(num(o.fringe, 0));
    o.tintAmt = clamp01(num(o.tintAmt, DEFAULTS.tintAmt));
    o.opacity = Math.max(0, Math.min(100, num(o.opacity, 100)));
    o.blend = BLENDS.includes(o.blend) ? o.blend : 'screen';
    if (!/^#[0-9a-fA-F]{6}$/.test(String(o.tint || ''))) o.tint = DEFAULTS.tint;
    o.glitch = GLITCHES.includes(o.glitch) ? o.glitch : 'off';
    for (const k of ['gAmt', 'gDensity', 'gSize', 'gShift', 'htSize', 'htMix', 'grain', 'grainSize', 'scan', 'scanDensity', 'pixel']) o[k] = clamp01(num(o[k], DEFAULTS[k]));
    o.gSeed = Math.max(0, Math.floor(num(o.gSeed, 1))) % 100000;
    o.halftone = HALFTONES.includes(o.halftone) ? o.halftone : 'off';
    o.htAngle = Math.max(0, Math.min(90, num(o.htAngle, 0)));
    o.oil = OILS.includes(o.oil) ? o.oil : 'off';
    for (const k of ['oilAmt', 'oilBrush', 'oilLen', 'oilDetail', 'oilImpasto', 'oilCanvas']) o[k] = clamp01(num(o[k], DEFAULTS[k]));
    o.oilLight = ((num(o.oilLight, DEFAULTS.oilLight) % 360) + 360) % 360;
    o.oilSeed = Math.max(0, Math.floor(num(o.oilSeed, 1))) % 100000;
    for (const k of ['film', 'filmAmt', 'filmFade', 'filmVig', 'filmLeak', 'filmSeed']) delete o[k];
    for (const k of ['ana', 'anaLen', 'halo', 'haloR']) o[k] = clamp01(num(o[k], DEFAULTS[k]));
    for (const k of ['rays', 'rayLen', 'rayDecay', 'rayX', 'rayY']) delete o[k];
    if (!/^#[0-9a-fA-F]{6}$/.test(String(o.anaColor || ''))) o.anaColor = DEFAULTS.anaColor;
    o.mb = TRAILS.includes(o.mb) ? o.mb : 'off';
    for (const k of ['mbAmt', 'mbLen', 'mbDecay', 'mbSharp', 'mbHi', 'mbRGB']) o[k] = clamp01(num(o[k], DEFAULTS[k]));
    o.mbAngle = ((num(o.mbAngle, DEFAULTS.mbAngle) % 360) + 360) % 360;
    o.mbGhosts = Math.max(2, Math.min(12, Math.round(num(o.mbGhosts, DEFAULTS.mbGhosts))));
    return o;
  }

  const trailOn = (p) => p.mb !== 'off' && p.mbAmt > 0.001 && p.mbLen > 0.001;
  const filtersOn = (p) => trailOn(p) || (p.oil !== 'off' && p.oilAmt > 0.001) || (p.glitch !== 'off' && p.gAmt > 0.001 && p.gDensity > 0.001) || (p.halftone !== 'off' && p.htMix > 0.001) || p.grain > 0.001 || p.scan > 0.001 || p.pixel > 0.001;
  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }


  function extract(src, w, h, thr, out) {
    const knee = 0.12;
    const n = w * h;
    const R = out[0], G = out[1], B = out[2];
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const r = src[o] / 255, g = src[o + 1] / 255, b = src[o + 2] / 255;
      const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      let m = (L - thr) / knee;
      m = m < 0 ? 0 : m > 1 ? 1 : m;
      m = m * m * (3 - 2 * m);
      R[i] = r * m; G[i] = g * m; B[i] = b * m;
    }
  }


  function boxH(src, dst, w, h, r) {
    const span = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[row + (k < 0 ? 0 : k >= w ? w - 1 : k)];
      for (let x = 0; x < w; x++) {
        dst[row + x] = sum / span;
        const a = x + r + 1, b = x - r;
        sum += src[row + (a >= w ? w - 1 : a)] - src[row + (b < 0 ? 0 : b)];
      }
    }
  }
  function boxV(src, dst, w, h, r) {
    const span = 2 * r + 1;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[(k < 0 ? 0 : k >= h ? h - 1 : k) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = sum / span;
        const a = y + r + 1, b = y - r;
        sum += src[(a >= h ? h - 1 : a) * w + x] - src[(b < 0 ? 0 : b) * w + x];
      }
    }
  }

  function blur3(plane, tmp, w, h, r) {
    r = Math.max(0, Math.round(r));
    if (r === 0) return;
    for (let k = 0; k < 3; k++) { boxH(plane, tmp, w, h, r); boxV(tmp, plane, w, h, r); }
  }


  function sampleBilinear(plane, w, h, x, y) {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0;
    const x0 = x | 0, y0 = y | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
    const fx = x - x0, fy = y - y0;
    const a = plane[y0 * w + x0], b = plane[y0 * w + x1], c = plane[y1 * w + x0], d = plane[y1 * w + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }


  function streakLine(planes, w, h, angleDeg, ks, out) {
    const a = angleDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const RW = Math.ceil(Math.abs(w * ca) + Math.abs(h * sa)) + 2;
    const RH = Math.ceil(Math.abs(w * sa) + Math.abs(h * ca)) + 2;
    const cx = w / 2, cy = h / 2, rcx = RW / 2, rcy = RH / 2;
    const rot = new Float32Array(RW * RH);
    for (let c = 0; c < 3; c++) {
      const P = planes[c];
      const k = ks[c], gain = 1 - k;

      for (let v = 0; v < RH; v++) {
        const vy = v - rcy;
        for (let u = 0; u < RW; u++) {
          const ux = u - rcx;
          rot[v * RW + u] = sampleBilinear(P, w, h, ca * ux - sa * vy + cx, sa * ux + ca * vy + cy);
        }
      }

      for (let v = 0; v < RH; v++) {
        const row = v * RW;
        let acc = 0;
        for (let u = 0; u < RW; u++) { acc = rot[row + u] + k * acc; rot[row + u] = acc; }
      }


      for (let v = 0; v < RH; v++) {
        const row = v * RW;
        let acc = 0;
        for (let u = RW - 1; u >= 0; u--) {
          const fwd = rot[row + u];
          const orig = fwd - k * (u > 0 ? rot[row + u - 1] : 0);
          acc = orig + k * acc;
          rot[row + u] = (fwd + acc - orig) * gain;
        }
      }

      const O = out[c];
      for (let y = 0; y < h; y++) {
        const yy = y - cy;
        for (let x = 0; x < w; x++) {
          const xx = x - cx;
          O[y * w + x] += sampleBilinear(rot, RW, RH, ca * xx + sa * yy + rcx, -sa * xx + ca * yy + rcy);
        }
      }
    }
  }


  function sampleCh(src, w, h, ch, x, y) {
    if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
    if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
    const x0 = x | 0, y0 = y | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
    const fx = x - x0, fy = y - y0;
    const a = src[(y0 * w + x0) * 4 + ch], b = src[(y0 * w + x1) * 4 + ch], c = src[(y1 * w + x0) * 4 + ch], d = src[(y1 * w + x1) * 4 + ch];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }

  function sampleClamp(plane, w, h, x, y) {
    if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
    if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
    const x0 = x | 0, y0 = y | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
    const fx = x - x0, fy = y - y0;
    const a = plane[y0 * w + x0], b = plane[y0 * w + x1], c = plane[y1 * w + x0], d = plane[y1 * w + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }



  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const wrapX = (x, w) => { x %= w; return x < 0 ? x + w : x; };

  function sampleRowCh(A, w, h, ch, x, y) {
    const yy = Math.max(0, Math.min(h - 1, Math.round(y)));
    const xf = wrapX(x, w), x0 = Math.floor(xf), x1 = (x0 + 1) % w, t = xf - x0;
    const o = yy * w * 4;
    return A[o + x0 * 4 + ch] * (1 - t) + A[o + x1 * 4 + ch] * t;
  }

  function fxPixelate(A, B, w, h, p, long) {
    const cell = Math.max(1, Math.round(p.pixel * 0.04 * long));
    if (cell <= 1) { B.set(A); return; }
    for (let by = 0; by < h; by += cell) for (let bx = 0; bx < w; bx += cell) {
      const ex = Math.min(w, bx + cell), ey = Math.min(h, by + cell);
      let r = 0, g = 0, b = 0, c = 0;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const o = (y * w + x) * 4; r += A[o]; g += A[o + 1]; b += A[o + 2]; c++; }
      r /= c; g /= c; b /= c;
      for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const o = (y * w + x) * 4; B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = 255; }
    }
  }



  function fxHalftone(A, B, w, h, p, long) {
    const cell = Math.max(2, (0.003 + p.htSize * 0.017) * long), n = w * h;
    const pl = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], tmp = new Float32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 4) { pl[0][i] = A[o] / 255; pl[1][i] = A[o + 1] / 255; pl[2][i] = A[o + 2] / 255; }
    for (let c = 0; c < 3; c++) blur3(pl[c], tmp, w, h, cell * 0.35);
    const mode = p.halftone, mix = p.htMix, rot = p.htAngle * Math.PI / 180;

    function dot(x, y, ang, val) {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const u = x * ca + y * sa, v = -x * sa + y * ca;
      const iu = Math.floor(u / cell), iv = Math.floor(v / cell);
      const cu = (iu + 0.5) * cell, cv = (iv + 0.5) * cell;
      const cx = cu * ca - cv * sa, cy = cu * sa + cv * ca;
      const k = val(cx, cy);
      if (k <= 0.002) return 0;

      const r = cell * 0.609 * Math.sqrt(k), d = Math.hypot(u - cu, v - cv);
      const cov = r - d + 0.5;
      return cov <= 0 ? 0 : cov >= 1 ? 1 : cov;
    }
    const at = (c, x, y) => sampleClamp(pl[c], w, h, x, y);
    const cmyk = (x, y) => { const r = at(0, x, y), g = at(1, x, y), b = at(2, x, y), K = 1 - Math.max(r, g, b), d = 1 - K || 1; return [(1 - r - K) / d, (1 - g - K) / d, (1 - b - K) / d, K]; };
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      let r, g, b;
      if (mode === 'news') {
        const cov = dot(x, y, Math.PI / 4 + rot, (cx, cy) => { const L = 0.2126 * at(0, cx, cy) + 0.7152 * at(1, cx, cy) + 0.0722 * at(2, cx, cy); return 1 - L; });
        r = 0.96 - cov * 0.86; g = 0.95 - cov * 0.85; b = 0.91 - cov * 0.82;
      } else if (mode === 'screen') {

        let col = null;
        const cov = dot(x, y, Math.PI / 4 + rot, (cx, cy) => {
          const cr = at(0, cx, cy), cg = at(1, cx, cy), cb = at(2, cx, cy);
          col = [Math.round(cr * 4) / 4, Math.round(cg * 4) / 4, Math.round(cb * 4) / 4];
          return 0.2 + 0.75 * (1 - (0.2126 * cr + 0.7152 * cg + 0.0722 * cb));
        });
        const pr = 0.94, pg = 0.91, pb = 0.85;
        const c = col || [pr, pg, pb];
        r = pr + (c[0] - pr) * cov; g = pg + (c[1] - pg) * cov; b = pb + (c[2] - pb) * cov;
      } else {
        const angs = [15, 75, 0, 45].map((a) => a * Math.PI / 180 + rot);
        const cC = dot(x, y, angs[0], (cx, cy) => cmyk(cx, cy)[0]), cM = dot(x, y, angs[1], (cx, cy) => cmyk(cx, cy)[1]);
        const cY = dot(x, y, angs[2], (cx, cy) => cmyk(cx, cy)[2]), cK = dot(x, y, angs[3], (cx, cy) => cmyk(cx, cy)[3]);
        r = (1 - cC) * (1 - cK); g = (1 - cM) * (1 - cK); b = (1 - cY) * (1 - cK);
      }
      B[o] = A[o] + (r * 255 - A[o]) * mix; B[o + 1] = A[o + 1] + (g * 255 - A[o + 1]) * mix; B[o + 2] = A[o + 2] + (b * 255 - A[o + 2]) * mix; B[o + 3] = 255;
    }
  }


  function fxGlitch(A, B, w, h, p, long) {
    B.set(A);
    const R = rng(p.gSeed * 7919 + GLITCHES.indexOf(p.glitch) * 104729);
    const amt = p.gAmt, den = p.gDensity, size = p.gSize, sh = p.gShift;
    const H = h / long, W = w / long;
    const put = (o, r, g, b) => { B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = 255; };
    if (p.glitch === 'artifact') {


      const unit = 0.008 + size * 0.04, N = Math.round(den * 126), cs = sh * unit * 0.6 * long;
      for (let e = 0; e < N; e++) {
        const bw = unit * (1 + Math.floor(R() * 6)), bh = unit * (1 + Math.floor(R() * 2.2));
        const x0 = R() * W - bw * 0.3, y0 = R() * H - bh * 0.3, dx = (R() * 2 - 1) * amt * 0.22, kind = R(), drop = Math.floor(R() * 3);
        const px0 = Math.max(0, Math.floor(x0 * long)), py0 = Math.max(0, Math.floor(y0 * long));
        const px1 = Math.min(w, Math.ceil((x0 + bw) * long)), py1 = Math.min(h, Math.ceil((y0 + bh) * long));
        const off = dx * long, q = Math.max(1, unit * long * 0.5);
        for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) {
          let sx = x - off, sy = y;
          if (kind > 0.6 && kind <= 0.85) { sx = Math.floor(sx / q) * q + q / 2; sy = Math.floor(y / q) * q + q / 2; }
          else if (kind > 0.45 && kind <= 0.6) sx = px0 - off;
          const o = (y * w + x) * 4;
          const c = [sampleRowCh(A, w, h, 0, sx - cs, sy), sampleRowCh(A, w, h, 1, sx, sy), sampleRowCh(A, w, h, 2, sx + cs, sy)];
          if (kind > 0.85) c[drop] = c[drop] * (1 - amt);
          put(o, c[0], c[1], c[2]);
        }
      }
    } else if (p.glitch === 'wave') {

      const A1 = amt * 0.05 * long, f = 1.5 + den * 34, ph1 = R() * 6.283, ph2 = R() * 6.283, m2 = size * 0.6;
      const lag = sh * 0.02, cs = sh * 0.006 * long;
      const dxAt = (yn) => A1 * ((1 - m2) * Math.sin(6.283 * f * yn + ph1) + m2 * Math.sin(6.283 * f * 2.7 * yn + ph2));
      for (let y = 0, o = 0; y < h; y++) {
        const yn = y / long, dG = dxAt(yn), dR = dxAt(yn + lag), dB = dxAt(yn - lag);
        for (let x = 0; x < w; x++, o += 4) put(o, sampleRowCh(A, w, h, 0, x - dR - cs, y), sampleRowCh(A, w, h, 1, x - dG, y), sampleRowCh(A, w, h, 2, x - dB + cs, y));
      }
    } else if (p.glitch === 'signal') {

      const base = sh * 0.004 * long;
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) put(o, sampleRowCh(A, w, h, 0, x - base, y), A[o + 1], sampleRowCh(A, w, h, 2, x + base, y));
      const N = Math.round(den * 34);
      for (let e = 0; e < N; e++) {
        const y0 = R() * H, bh = 0.002 + R() * R() * (0.012 + size * 0.07), dx = (R() * 2 - 1) * amt * 0.3;
        const partial = R() < 0.35, xa = partial ? R() * W * 0.7 : 0, xb = partial ? xa + (0.15 + R() * 0.5) * W : W;
        const gain = 1 + (R() * 2 - 1) * 0.25 * amt, cs = (sh * 0.02 + R() * sh * 0.02) * long;
        const py0 = Math.max(0, Math.floor(y0 * long)), py1 = Math.min(h, Math.ceil((y0 + bh) * long));
        const px0 = Math.max(0, Math.floor(xa * long)), px1 = Math.min(w, Math.ceil(xb * long)), off = dx * long;
        for (let y = py0; y < py1; y++) for (let x = px0; x < px1; x++) {
          const o = (y * w + x) * 4;
          put(o, sampleRowCh(A, w, h, 0, x - off - cs, y) * gain, sampleRowCh(A, w, h, 1, x - off, y) * gain, sampleRowCh(A, w, h, 2, x - off + cs, y) * gain);
        }
      }
      const L = Math.round(den * 8 * amt);
      for (let e = 0; e < L; e++) {
        const y = Math.floor(R() * h), a = 0.25 + R() * 0.5;
        for (let x = 0, o = y * w * 4; x < w; x++, o += 4) { const v = 255 * a * (0.5 + 0.5 * R()); B[o] = B[o] + (v - B[o]) * a; B[o + 1] = B[o + 1] + (v - B[o + 1]) * a; B[o + 2] = B[o + 2] + (v - B[o + 2]) * a; }
      }
    } else if (p.glitch === 'diverge') {

      const strip = 0.008 + size * 0.07, M = Math.ceil(H / strip) + 1, prob = Math.min(1, den * 1.25);
      const offs = [];
      for (let s = 0; s < M; s++) { const on = R() < prob, a = (R() * 2 - 1) * amt * 0.1; offs.push(on ? [a, -a * (0.5 + R() * 0.8)] : [0, 0]); }
      const vy = sh * 0.012 * long;
      for (let y = 0, o = 0; y < h; y++) {
        const s = Math.min(M - 1, Math.floor((y / long) / strip)), oR = offs[s][0] * long, oB = offs[s][1] * long;
        for (let x = 0; x < w; x++, o += 4) put(o, sampleRowCh(A, w, h, 0, x - oR, y + vy), A[o + 1], sampleRowCh(A, w, h, 2, x - oB, y - vy));
      }
    } else if (p.glitch === 'vhs') {



      const n = w * h, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n), tmp = new Float32Array(n);
      for (let i = 0, o = 0; i < n; i++, o += 4) { const yy = 0.299 * A[o] + 0.587 * A[o + 1] + 0.114 * A[o + 2]; Y[i] = yy; U[i] = A[o + 2] - yy; V[i] = A[o] - yy; }
      const cr = Math.max(1, Math.round((0.003 + size * 0.012) * long));
      for (let k = 0; k < 3; k++) { boxH(U, tmp, w, h, cr); U.set(tmp); boxH(V, tmp, w, h, cr); V.set(tmp); }

      const yr = Math.max(1, Math.round(0.0016 * long));
      boxH(Y, tmp, w, h, yr); Y.set(tmp);
      const sp = (P, sx, y) => { const xx = sx < 0 ? 0 : sx > w - 1 ? w - 1 : sx, x0 = xx | 0, x1 = x0 + 1 < w ? x0 + 1 : x0, t = xx - x0, o = y * w; return P[o + x0] * (1 - t) + P[o + x1] * t; };
      const cs = (0.003 + sh * 0.02) * long, wob = amt * 0.0025 * long, wf = 40 + size * 60, wph = R() * 6.283;
      const snow = amt * 14, cg = 1.15;
      const bands = [], NB = Math.round(den * 14);
      for (let e = 0; e < NB; e++) bands.push({ y0: R() * H, bh: 0.002 + R() * 0.006 * (0.5 + size), dx: (R() * 2 - 1) * amt * 0.03, nz: 0.3 + R() * 0.5 });
      const hsH = 0.035 * (0.5 + amt);
      for (let y = 0, o = 0; y < h; y++) {
        const yn = y / long;
        let dx = wob * Math.sin(yn * wf + wph), nz = 0;
        for (const b of bands) if (yn >= b.y0 && yn < b.y0 + b.bh) { dx += b.dx * long; nz = Math.max(nz, b.nz * amt); }
        const fb = H - yn;
        if (fb < hsH) { const t = 1 - fb / hsH; dx += t * t * amt * 0.06 * long; nz = Math.max(nz, t * 0.6 * amt); }
        const cy = Math.floor(yn / 0.0015);
        for (let x = 0; x < w; x++, o += 4) {
          const cx = Math.floor(x / long / 0.002), sx = x - dx, yv = sp(Y, sx, y) * 0.94 + 10 + (hash4(cx, cy, p.gSeed, 79) - 0.5) * snow;
          const uv = sp(U, sx - cs, y) * cg, vv = sp(V, sx - cs, y) * cg;
          let r = yv + vv, b = yv + uv, g = (yv - 0.299 * r - 0.114 * b) / 0.587;
          if (nz > 0 && hash4(cx, cy, p.gSeed, 77) < nz * 0.4) { const v = 200 + 55 * hash4(cx, cy, p.gSeed, 78); r += (v - r) * 0.75; g += (v - g) * 0.75; b += (v - b) * 0.75; }
          put(o, r, g, b);
        }
      }
    }

    const fade = Math.min(1, amt / 0.25) * Math.min(1, den / 0.15);
    if (fade < 1) for (let i = 0; i < B.length; i += 4) { B[i] = A[i] + (B[i] - A[i]) * fade; B[i + 1] = A[i + 1] + (B[i + 1] - A[i + 1]) * fade; B[i + 2] = A[i + 2] + (B[i + 2] - A[i + 2]) * fade; }
  }


  function fxScan(A, B, w, h, p, long) {
    const P = Math.max(2, (0.003 + (1 - p.scanDensity) * 0.012) * long), k = p.scan * 0.6;
    for (let y = 0, o = 0; y < h; y++) {
      const c = Math.cos(Math.PI * (y / P)), m = 1 - k * c * c;
      for (let x = 0; x < w; x++, o += 4) { B[o] = A[o] * m; B[o + 1] = A[o + 1] * m; B[o + 2] = A[o + 2] * m; B[o + 3] = 255; }
    }
  }

  function fxGrain(A, B, w, h, p, long) {
    const gc = Math.max(1, (0.0006 + p.grainSize * 0.004) * long), amp = p.grain * 110;
    const hash = (x, y, c) => { let t = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(c + p.gSeed, 1442695041); t = Math.imul(t ^ (t >>> 13), 1274126177); return (((t ^ (t >>> 16)) >>> 0) / 4294967296) - 0.5; };
    const val = (u, v, c) => { const x0 = Math.floor(u), y0 = Math.floor(v), tx = u - x0, ty = v - y0; const a = hash(x0, y0, c), b = hash(x0 + 1, y0, c), cc = hash(x0, y0 + 1, c), d = hash(x0 + 1, y0 + 1, c); return (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty; };
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
      const u = x / gc, v = y / gc, L = val(u, v, 0) * amp;
      B[o] = A[o] + L + val(u, v, 1) * amp * 0.35; B[o + 1] = A[o + 1] + L + val(u, v, 2) * amp * 0.35; B[o + 2] = A[o + 2] + L + val(u, v, 3) * amp * 0.35; B[o + 3] = 255;
    }
  }






  const OIL_MAX = 3072;
  const OIL_STYLE = {


    real: { size: 1, steps: [2, 14], fc: 0.65, tol: 0.11, jit: 0.025, ang: 0, sat: 1.05, soft: 0.3, bristle: 0.16, knife: false, layers: [2, 5] },
    impr: { size: 0.7, steps: [1, 3], fc: 0, tol: 0.18, jit: 0.06, ang: 0.35, sat: 1.2, soft: 0.4, bristle: 0.18, knife: false, layers: [2, 4] },
    knife: { size: 1.7, steps: [1, 4], fc: 0, tol: 0.15, jit: 0.04, ang: 0.15, sat: 1.06, soft: 0.06, bristle: 0.03, knife: true, layers: [2, 4] },
  };
  const hash4 = (a, b, c, d) => {
    let t = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041) + Math.imul(d | 0, 2246822519);
    t = Math.imul(t ^ (t >>> 13), 1274126177); t ^= t >>> 16;
    return (t >>> 0) / 4294967296;
  };
  const vnoise = (x, s) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash4(i, s, 7, 3) * (1 - u) + hash4(i + 1, s, 7, 3) * u; };
  const sm01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  let oilScratch = { n: 0, D: null, AL: null, AC: null };
  let oilMemo = null;



  function blurS(plane, tmp, w, h, sigma) {
    if (!(sigma > 0.05)) return;
    const v = sigma * sigma, r = Math.floor((-1 + Math.sqrt(1 + 4 * v)) / 2);
    const v0 = r * r + r, v1 = (r + 1) * (r + 2), t = (v - v0) / (v1 - v0);
    if (r >= 3) { blur3(plane, tmp, w, h, t < 0.5 ? r : r + 1); return; }
    if (t < 0.02) { blur3(plane, tmp, w, h, r); return; }
    const a = plane.slice();
    blur3(a, tmp, w, h, r);
    blur3(plane, tmp, w, h, r + 1);
    for (let i = 0; i < plane.length; i++) plane[i] = a[i] + (plane[i] - a[i]) * t;
  }


  function oilPaint(src, w, h, p, prog) {
    const S = OIL_STYLE[p.oil] || OIL_STYLE.real, n = w * h, long = Math.max(w, h), seed = p.oilSeed | 0;
    const tmp = new Float32Array(n);
    const R0 = Math.max(1.5, (0.004 + p.oilBrush * 0.022) * long * S.size), rMin = Math.max(1, 0.0015 * long);

    const Lm = new Float32Array(n);
    for (let i = 0; i < n; i++) Lm[i] = 0.2126 * src[0][i] + 0.7152 * src[1][i] + 0.0722 * src[2][i];
    blurS(Lm, tmp, w, h, 0.0012 * long);
    const jxx = new Float32Array(n), jxy = new Float32Array(n), jyy = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const yu = (y > 0 ? y - 1 : y) * w, yd = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const gx = (Lm[y * w + (x < w - 1 ? x + 1 : x)] - Lm[y * w + (x > 0 ? x - 1 : x)]) * 0.5, gy = (Lm[yd + x] - Lm[yu + x]) * 0.5;
        jxx[i] = gx * gx; jxy[i] = gx * gy; jyy[i] = gy * gy;
      }
    }
    const ts = R0 * 0.6;
    blurS(jxx, tmp, w, h, ts); blurS(jxy, tmp, w, h, ts); blurS(jyy, tmp, w, h, ts);



    const fd = (x, y) => { const u = x / long * 2, v = y / long * 2, i = Math.floor(u), j = Math.floor(v), fu = sm01(u - i), fv = sm01(v - j);
      const a = hash4(i, j, seed, 404), b = hash4(i + 1, j, seed, 404), c = hash4(i, j + 1, seed, 404), d = hash4(i + 1, j + 1, seed, 404);
      return ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv) * Math.PI * 2; };
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {

      const dxy = jxx[i] - jyy[i], coh = Math.sqrt(dxy * dxy + 4 * jxy[i] * jxy[i]);
      const wE = sm01((Math.sqrt(coh) * long - 1.5) / 4);
      const th2 = Math.atan2(2 * jxy[i], dxy) + Math.PI, ps2 = 2 * fd(x, y);
      const cx = wE * Math.cos(th2) + (1 - wE) * Math.cos(ps2), sy = wE * Math.sin(th2) + (1 - wE) * Math.sin(ps2);
      const ph = 0.5 * Math.atan2(sy, cx);
      jxy[i] = Math.cos(ph); jyy[i] = Math.sin(ph);
    }
    const tx = jxy, ty = jyy, Hm = jxx; Hm.fill(0);

    const C = [src[0].slice(), src[1].slice(), src[2].slice()];
    for (let c = 0; c < 3; c++) blurS(C[c], tmp, w, h, R0 * 1.2);
    const ref = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const nL = S.layers[0] + Math.round(p.oilDetail * (S.layers[1] - S.layers[0]));
    const radii = [];
    for (let k = 0, r = R0; k < nL; k++, r /= 2) { if (k > 0 && r < rMin * 0.99) break; radii.push(Math.max(r, rMin)); }
    const T = 0.1 - 0.07 * p.oilDetail;
    const maxSteps = S.steps[0] + Math.round(p.oilLen * S.steps[1]);

    const thickK = S.knife ? 0.35 : 0.2;
    const at = (x, y) => (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x))));
    const pts = [];

    function stroke(x0, y0, r, k, ci, cj) {
      const i0 = at(x0, y0), hj = (s) => hash4(k * 8 + s, ci, cj, seed);
      const vj = 1 + (hj(1) - 0.5) * 2 * S.jit;
      const col = [0, 1, 2].map((c) => clamp01(ref[c][i0] * vj + (hj(2 + c) - 0.5) * S.jit));
      let dx = tx[i0], dy = ty[i0];
      if (S.ang) { const a = (hj(6) - 0.5) * 2 * S.ang, ca = Math.cos(a), sa = Math.sin(a), ndx = dx * ca - dy * sa; dy = dx * sa + dy * ca; dx = ndx; }

      const walk = (sg, steps) => {
        const out = [];
        let cx = x0, cy = y0, pdx = dx * sg, pdy = dy * sg;
        for (let s = 0; s < steps; s++) {
          let ndx = pdx, ndy = pdy;
          if (S.fc > 0) {
            const q = at(cx, cy); let fx = tx[q], fy = ty[q];
            if (fx * pdx + fy * pdy < 0) { fx = -fx; fy = -fy; }
            ndx = S.fc * fx + (1 - S.fc) * pdx; ndy = S.fc * fy + (1 - S.fc) * pdy;
            const l = Math.hypot(ndx, ndy) || 1; ndx /= l; ndy /= l;
          }
          const nx = cx + ndx * r, ny = cy + ndy * r;
          if (nx < -r || ny < -r || nx > w + r || ny > h + r) break;
          const q2 = at(nx, ny);
          if ((Math.abs(ref[0][q2] - col[0]) + Math.abs(ref[1][q2] - col[1]) + Math.abs(ref[2][q2] - col[2])) / 3 > S.tol) break;
          out.push(nx, ny); cx = nx; cy = ny; pdx = ndx; pdy = ndy;
        }
        return out;
      };
      const fwd = walk(1, Math.ceil(maxSteps / 2)), back = walk(-1, Math.floor(maxSteps / 2));
      pts.length = 0;
      for (let i = back.length - 2; i >= 0; i -= 2) pts.push(back[i], back[i + 1]);
      pts.push(x0, y0);
      for (let i = 0; i < fwd.length; i++) pts.push(fwd[i]);

      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (let i = 0; i < pts.length; i += 2) { bx0 = Math.min(bx0, pts[i]); bx1 = Math.max(bx1, pts[i]); by0 = Math.min(by0, pts[i + 1]); by1 = Math.max(by1, pts[i + 1]); }
      bx0 = Math.max(0, Math.floor(bx0 - r * 1.25 - 1)); by0 = Math.max(0, Math.floor(by0 - r * 1.25 - 1));
      bx1 = Math.min(w - 1, Math.ceil(bx1 + r * 1.25 + 1)); by1 = Math.min(h - 1, Math.ceil(by1 + r * 1.25 + 1));
      if (bx1 < bx0 || by1 < by0) return;
      const bw = bx1 - bx0 + 1, bn = bw * (by1 - by0 + 1);
      if (oilScratch.n < bn) oilScratch = { n: bn, D: new Float32Array(bn), AL: new Float32Array(bn), AC: new Float32Array(bn) };
      const D = oilScratch.D, AL = oilScratch.AL, AC = oilScratch.AC;
      D.fill(1e9, 0, bn);
      const m = pts.length / 2;
      let acc = 0;
      if (m === 1) {
        for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
          const rx = x - x0, ry = y - y0, j = (y - by0) * bw + (x - bx0);
          D[j] = Math.hypot(rx, ry); AL[j] = 0; AC[j] = -rx * dy + ry * dx;
        }
      } else {
        for (let s = 0; s < m - 1; s++) {
          const px = pts[s * 2], py = pts[s * 2 + 1], vx = pts[s * 2 + 2] - px, vy = pts[s * 2 + 3] - py, len = Math.hypot(vx, vy) || 1e-6, ux = vx / len, uy = vy / len;
          const sx0 = Math.max(bx0, Math.floor(Math.min(px, px + vx) - r * 1.25 - 1)), sx1 = Math.min(bx1, Math.ceil(Math.max(px, px + vx) + r * 1.25 + 1));
          const sy0 = Math.max(by0, Math.floor(Math.min(py, py + vy) - r * 1.25 - 1)), sy1 = Math.min(by1, Math.ceil(Math.max(py, py + vy) + r * 1.25 + 1));
          for (let y = sy0; y <= sy1; y++) for (let x = sx0; x <= sx1; x++) {
            const rx = x - px, ry = y - py;
            let t = rx * ux + ry * uy; t = t < 0 ? 0 : t > len ? len : t;
            const ex = rx - ux * t, ey = ry - uy * t, d = Math.sqrt(ex * ex + ey * ey), j = (y - by0) * bw + (x - bx0);
            if (d < D[j]) { D[j] = d; AL[j] = acc + t; AC[j] = -rx * uy + ry * ux; }
          }
          acc += len;
        }
      }


      const Lt = acc, sid = hj(7) * 997, rs = r * (0.8 + 0.4 * hj(8)), thick = thickK * rs, rag = S.knife ? 0.06 : 0.2, mixR = S.knife ? 0.1 : S.fc > 0 ? 0.28 : 0.18;


      const bw1 = sm01((rs / 7 - 1.2) / 1.6), bw2 = sm01((rs / 19 - 1.2) / 1.6);
      for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
        const j = (y - by0) * bw + (x - bx0), d = D[j];
        if (d >= rs * 1.25 + 1) continue;
        const a = Lt > 0 ? AL[j] / Lt : 0.5;
        const u0 = AC[j];
        const wp = S.knife || m === 1 ? 1 : (0.55 + 0.45 * sm01(a / 0.18)) * (1 - 0.5 * sm01((a - 0.65) / 0.35));
        const eN = vnoise(AL[j] / (rs * 0.7) + sid + (u0 > 0 ? 50 : 0), 21) - 0.5;
        const re = rs * wp * (1 + rag * eN * 2);
        let al = (re - d) / Math.max(0.6, re * S.soft);
        if (al <= 0) continue;
        if (al > 1) al = 1;
        const u = AC[j] / rs;
        const n1 = vnoise(u * 7 + sid, 11) - 0.5, n2 = vnoise(u * 19 + sid, 13) - 0.5;
        const br = (n1 * 0.65 + n2 * 0.35) * 2;
        const brH = (n1 * 0.65 * bw1 + n2 * 0.35 * bw2) * 2;
        if (!S.knife && a > 0.72) al *= 1 - sm01((a - 0.72) / 0.28) * (br < -0.1 ? 0.85 : 0.3);
        if (!S.knife) { const ee = d / re; al *= (1 - 0.2 * a) * (1 - sm01((ee - 0.62) / 0.38) * (br < 0 ? 0.65 : 0.1)); }
        const q = y * w + x, sh = 1 + S.bristle * br, e = d / re;
        const c0 = col[0] + (ref[0][q] - col[0]) * mixR, c1 = col[1] + (ref[1][q] - col[1]) * mixR, c2 = col[2] + (ref[2][q] - col[2]) * mixR;
        C[0][q] += (c0 * sh - C[0][q]) * al; C[1][q] += (c1 * sh - C[1][q]) * al; C[2][q] += (c2 * sh - C[2][q]) * al;
        const hg = S.knife ? 0.75 + 0.45 * sm01((e - 0.7) / 0.27) : 0.6 + 0.4 * (1 - e * e) + 2 * brH * S.bristle;
        Hm[q] += (hg * thick * (S.knife ? 1 : 0.6 + 0.4 * wp) - Hm[q]) * al;
      }
    }

    for (let k = 0; k < radii.length; k++) {
      const r = radii[k], gs = k === 0 ? r * 1.5 : r;

      for (let c = 0; c < 3; c++) { ref[c].set(src[c]); blurS(ref[c], tmp, w, h, r * 0.45); }
      const gw = Math.ceil(w / gs), gh = Math.ceil(h / gs), cells = [];
      if (k === 0) {
        for (let cj = 0; cj < gh; cj++) for (let ci = 0; ci < gw; ci++) {
          const jx = hash4(ci, cj, seed, 101) - 0.5, jy = hash4(ci, cj, seed, 202) - 0.5;
          cells.push([hash4(k, ci, cj, seed + 303), (ci + 0.5 + jx * 0.9) * gs, (cj + 0.5 + jy * 0.9) * gs, ci, cj]);
        }
      } else {


        const G = gw * gh, sum = new Float32Array(G), cnt = new Float32Array(G), wx = new Float32Array(G), wy = new Float32Array(G), ws = new Float32Array(G);
        for (let y = 0; y < h; y++) {
          const cj = Math.min(gh - 1, Math.floor(y / r)) * gw;
          for (let x = 0; x < w; x++) {
            const i = y * w + x, e = (Math.abs(C[0][i] - ref[0][i]) + Math.abs(C[1][i] - ref[1][i]) + Math.abs(C[2][i] - ref[2][i])) / 3;
            const g = cj + Math.min(gw - 1, Math.floor(x / r)), e2 = e * e;
            sum[g] += e; cnt[g]++; wx[g] += e2 * x; wy[g] += e2 * y; ws[g] += e2;
          }
        }
        for (let g = 0; g < G; g++) if (cnt[g] && sum[g] / cnt[g] > T && ws[g] > 0) { const ci = g % gw, cj = (g / gw) | 0; cells.push([hash4(k, ci, cj, seed + 303), wx[g] / ws[g], wy[g] / ws[g], ci, cj]); }
      }
      cells.sort((a, b) => a[0] - b[0]);
      for (const c of cells) stroke(c[1], c[2], r, k, c[3], c[4]);
      if (prog) prog((k + 1) / (radii.length + 1), '油画笔触 ' + (k + 1) + '/' + radii.length);
    }
    return { C, Hm };
  }

  function fxOil(A, B, w, h, p, long, prog) {
    const S = OIL_STYLE[p.oil] || OIL_STYLE.real, n = w * h;

    const sc = Math.min(1, OIL_MAX / long), pw = Math.max(1, Math.round(w * sc)), ph = Math.max(1, Math.round(h * sc)), pn = pw * ph;

    let fp = 2166136261 ^ (w * 31 + h);
    const u32 = new Uint32Array(A.buffer, A.byteOffset, A.length >> 2);
    for (let i = 0; i < u32.length; i++) fp = Math.imul(fp ^ u32[i], 16777619);
    const mkey = [fp >>> 0, w, h, p.oil, p.oilBrush, p.oilLen, p.oilDetail, p.oilSeed].join('|');
    let painted = oilMemo && oilMemo.key === mkey ? oilMemo.res : null;
    if (!painted) {
      const src = [new Float32Array(pn), new Float32Array(pn), new Float32Array(pn)];
      const fx = w / pw, fy = h / ph;
      for (let y = 0, i = 0; y < ph; y++) {
        const ya = Math.floor(y * fy), yb = Math.max(ya + 1, Math.min(h, Math.floor((y + 1) * fy)));
        for (let x = 0; x < pw; x++, i++) {
          const xa = Math.floor(x * fx), xb = Math.max(xa + 1, Math.min(w, Math.floor((x + 1) * fx)));
          let r = 0, g = 0, b = 0, c = 0;
          for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) { const o = (yy * w + xx) * 4; r += A[o]; g += A[o + 1]; b += A[o + 2]; c++; }
          r /= c * 255; g /= c * 255; b /= c * 255;
          const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          src[0][i] = clamp01(L + (r - L) * S.sat); src[1][i] = clamp01(L + (g - L) * S.sat); src[2][i] = clamp01(L + (b - L) * S.sat);
        }
      }
      painted = oilPaint(src, pw, ph, p, prog);
      oilMemo = pn <= 1200000 ? { key: mkey, res: painted } : null;
    }
    if (prog) prog(0.9, '颜料凸起与画布');

    const s = 1 / sc, Hf = new Float32Array(n), Cp = painted.C, Hm = painted.Hm;
    const samp = (pl, x, y) => sampleClamp(pl, pw, ph, (x + 0.5) * sc - 0.5, (y + 0.5) * sc - 0.5);


    const P = Math.max(2, 0.0028 * long), cw = p.oilCanvas, chH = cw * P * 0.1;

    const weave = (x, y) => {
      const u = x / P + 0.35 * (vnoise(y / P * 0.23, 31) - 0.5), v = y / P + 0.35 * (vnoise(x / P * 0.29, 37) - 0.5), iu = Math.floor(u), iv = Math.floor(v);
      const a = Math.abs(Math.sin(Math.PI * u)), b = Math.abs(Math.sin(Math.PI * v));
      const t = ((iu + iv) & 1) ? b * 0.85 + a * 0.15 : a * 0.85 + b * 0.15;
      return t * (0.85 + 0.3 * hash4(iu, iv, 5, 9));
    };


    const k = p.oilImpasto * 0.9, az = p.oilLight * Math.PI / 180, el = 0.7;
    const Wv = cw > 0.001 ? new Float32Array(n) : null;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) Hf[i] = (sc === 1 ? Hm[i] : samp(Hm, x, y)) * s;
    blurS(Hf, new Float32Array(n), w, h, 0.0016 * long);
    for (let i = 0; i < n; i++) Hf[i] *= k;
    if (Wv) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const wv = weave(x, y); Wv[i] = wv; Hf[i] += wv * chH * 0.5; }

    const lx = Math.cos(az) * Math.cos(el), ly = -Math.sin(az) * Math.cos(el), lz = Math.sin(el);
    let hx = lx, hy = ly, hz = lz + 1; const hl = Math.hypot(hx, hy, hz); hx /= hl; hy /= hl; hz /= hl;
    const spec0 = Math.pow(hz, 60), spA = 0.3 * p.oilImpasto * 255;
    const amt = p.oilAmt;
    for (let y = 0, i = 0, o = 0; y < h; y++) {
      const yu = (y > 0 ? y - 1 : y) * w, yd = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++, i++, o += 4) {
        let r, g, b;
        if (sc === 1) { r = Cp[0][i]; g = Cp[1][i]; b = Cp[2][i]; } else { r = samp(Cp[0], x, y); g = samp(Cp[1], x, y); b = samp(Cp[2], x, y); }
        let shade = 1, spec = 0;
        if (k > 0.001 || Wv) {
          const gx = (Hf[y * w + (x < w - 1 ? x + 1 : x)] - Hf[y * w + (x > 0 ? x - 1 : x)]) * 0.5, gy = (Hf[yd + x] - Hf[yu + x]) * 0.5;
          let nx = -gx, ny = -gy, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
          shade = 1 + ((nx * lx + ny * ly + nz * lz) / lz - 1) * 0.8;
          shade = shade < 0.55 ? 0.55 : shade > 1.5 ? 1.5 : shade;
          const nh = nx * hx + ny * hy + nz * hz;
          spec = nh > hz ? (Math.pow(nh, 60) - spec0) * spA : 0;
        }
        const wd = Wv ? 1 - 0.05 * cw * (1 - Wv[i]) : 1;
        const vr = r * 255 * shade * wd + spec, vg = g * 255 * shade * wd + spec, vb = b * 255 * shade * wd + spec;
        B[o] = A[o] + (vr - A[o]) * amt; B[o + 1] = A[o + 1] + (vg - A[o + 1]) * amt; B[o + 2] = A[o + 2] + (vb - A[o + 2]) * amt; B[o + 3] = 255;
      }
    }
  }



  function transposeF(P, w, h) { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x * h + y] = P[y * w + x]; return o; }


  function filterRow(row, n, L, dir, dc, center, tmp, pre) {
    if (L < 0.5) return;
    if (center) {

      const Lh = L / 2, k = Math.floor(Lh), fr = Lh - k, norm = 1 / (2 * Lh + 1);
      pre[0] = 0; for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + row[i];
      for (let i = 0; i < n; i++) {
        const a = i - k < 0 ? 0 : i - k, b = i + k + 1 > n ? n : i + k + 1;
        let s = pre[b] - pre[a];
        if (i - k - 1 >= 0) s += row[i - k - 1] * fr;
        if (i + k + 1 < n) s += row[i + k + 1] * fr;
        tmp[i] = s * norm;
      }
      for (let i = 0; i < n; i++) row[i] = tmp[i];
      return;
    }
    const ia = dir > 0 ? 0 : n - 1, st = dir > 0 ? 1 : -1;
    const k = Math.floor(L), fr = L - k, nb = 1 / (L + 1);
    const tau = Math.max(0.5, L / 3), a = Math.exp(-1 / tau), na = 1 - a;
    let sum = 0, e = 0;
    for (let j = 0, i = ia; j < n; j++, i += st) {
      const x = row[i];
      sum += x;
      const o1 = i - st * (k + 1);
      if (o1 >= 0 && o1 < n) sum -= row[o1];
      const box = (sum + (o1 >= 0 && o1 < n ? row[o1] * fr : 0)) * nb;
      e = x + a * e;
      tmp[i] = box * (1 - dc) + e * na * dc;
    }
    for (let i = 0; i < n; i++) row[i] = tmp[i];
  }

  function smearPlanes(planes, w, h, ux, uy, lens, dc, center) {
    let W = w, H = h, P = planes, tr = false;
    if (Math.abs(uy) > Math.abs(ux)) { P = planes.map((q) => transposeF(q, w, h)); W = h; H = w; const t0 = ux; ux = uy; uy = t0; tr = true; }
    const t = uy / ux, dir = ux > 0 ? 1 : -1;
    const ext = Math.ceil(Math.abs(t) * (W - 1)) + 2, H2 = H + ext;
    const off = t > 0 ? Math.ceil(t * (W - 1)) + 1 : 1;
    const S = new Float32Array(W * H2), row = new Float32Array(W), tmp = new Float32Array(W), pre = new Float64Array(W + 1);
    const out = [];
    for (let pi = 0; pi < P.length; pi++) {
      const Q = P[pi];
      for (let yy = 0; yy < H2; yy++) {
        for (let x = 0; x < W; x++) {
          const y = yy + x * t - off, y0 = Math.floor(y), f = y - y0;
          let v = 0;
          if (y0 >= 0 && y0 < H) v += Q[y0 * W + x] * (1 - f);
          if (y0 + 1 >= 0 && y0 + 1 < H) v += Q[(y0 + 1) * W + x] * f;
          row[x] = v;
        }
        filterRow(row, W, lens[pi] * Math.abs(ux), dir, dc, center, tmp, pre);
        S.set(row, yy * W);
      }
      const R = new Float32Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const yy = y - x * t + off, y0 = Math.floor(yy), f = yy - y0;
        R[y * W + x] = S[y0 * W + x] * (1 - f) + S[(y0 + 1) * W + x] * f;
      }
      out.push(tr ? transposeF(R, W, H) : R);
    }
    return out;
  }

  function maskTo(aux, w, h) {
    if (!aux || !aux.mask || !(aux.mw > 0) || !(aux.mh > 0)) return null;
    const M = aux.mask, mw = aux.mw, mh = aux.mh, o = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) {
      const fy = Math.max(0, Math.min(mh - 1, (y + 0.5) * mh / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(mh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++, i++) {
        const fx = Math.max(0, Math.min(mw - 1, (x + 0.5) * mw / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(mw - 1, x0 + 1), tx = fx - x0;
        const a = M[y0 * mw + x0] + (M[y0 * mw + x1] - M[y0 * mw + x0]) * tx, b = M[y1 * mw + x0] + (M[y1 * mw + x1] - M[y1 * mw + x0]) * tx;
        o[i] = (a + (b - a) * ty) / 255;
      }
    }
    return o;
  }
  const TRAIL_WORK = 3072;
  function fxTrail(A, B, w, h, p, long, prog, aux) {
    const n = w * h;
    const ws = Math.min(1, TRAIL_WORK / long), ww = Math.max(1, Math.round(w * ws)), wh = Math.max(1, Math.round(h * ws)), wn = ww * wh, wl = Math.max(ww, wh);

    let src = A;
    if (ws < 1) {
      src = new Float32Array(wn * 4);
      const sx = w / ww, sy = h / wh;
      for (let y = 0; y < wh; y++) {
        const ya = Math.floor(y * sy), yb = Math.max(ya + 1, Math.floor((y + 1) * sy));
        for (let x = 0; x < ww; x++) {
          const xa = Math.floor(x * sx), xb = Math.max(xa + 1, Math.floor((x + 1) * sx));
          let r = 0, g = 0, b = 0, c = 0;
          for (let yy = ya; yy < yb && yy < h; yy++) for (let xx = xa; xx < xb && xx < w; xx++) { const o = (yy * w + xx) * 4; r += A[o]; g += A[o + 1]; b += A[o + 2]; c++; }
          const o = (y * ww + x) * 4; src[o] = r / c; src[o + 1] = g / c; src[o + 2] = b / c; src[o + 3] = 255;
        }
      }
    }
    if (prog) prog(0.1, '慢门拖影');
    let mode = p.mb;
    const mW = maskTo(aux, ww, wh);
    if (!mW && (mode === 'trail' || mode === 'ghost')) mode = 'shake';
    const mF = mW ? (ws < 1 ? maskTo(aux, w, h) : mW) : null;
    const ang = p.mbAngle * Math.PI / 180, ux = Math.cos(ang), uy = -Math.sin(ang);
    const L = (0.01 + 0.39 * Math.pow(p.mbLen, 1.6)) * wl;
    const sp = p.mbRGB * 0.4, lens3 = [L * (1 + sp), L, L * Math.max(0.2, 1 - sp)];
    const amt = p.mbAmt, sharp = p.mbSharp, dc = p.mbDecay;

    let col = null, al = null, hl = null;
    const lum = (o) => (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) / 255;
    const hiW = (o) => { const l = lum(o); const t = (l - 0.6) / 0.38; return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };
    if (mode === 'ghost') {
      const K = p.mbGhosts, Cp = [new Float32Array(wn), new Float32Array(wn), new Float32Array(wn)], A2 = new Float32Array(wn);
      const sm = (P, x, y) => sampleBilinear(P, ww, wh, x, y);
      const Sr = new Float32Array(wn), Sg = new Float32Array(wn), Sb = new Float32Array(wn);
      for (let i = 0, o = 0; i < wn; i++, o += 4) { const m = mW[i]; Sr[i] = src[o] * m; Sg[i] = src[o + 1] * m; Sb[i] = src[o + 2] * m; }

      for (let k = K; k >= 1; k--) {
        const ak = amt * 0.85 * Math.pow(1 - (k - 1) / K, 0.5 + 2 * dc);
        const s0 = lens3[0] * k / K, s1 = lens3[1] * k / K, s2 = lens3[2] * k / K, split = sp > 0.001;
        for (let y = 0, i = 0; y < wh; y++) for (let x = 0; x < ww; x++, i++) {
          const gx = x - ux * s1, gy = y - uy * s1;
          const mm = sm(mW, gx, gy);
          const a = ak * mm;
          if (a <= 1e-5) continue;
          let cr, cg, cb;
          cg = sm(Sg, gx, gy) / mm;
          if (!split) { cr = sm(Sr, gx, gy) / mm; cb = sm(Sb, gx, gy) / mm; }
          else {
            const rx = x - ux * s0, ry = y - uy * s0, bx = x - ux * s2, by = y - uy * s2;
            const mr = sm(mW, rx, ry), mb2 = sm(mW, bx, by);
            cr = mr > 1e-4 ? sm(Sr, rx, ry) / mr : cg; cb = mb2 > 1e-4 ? sm(Sb, bx, by) / mb2 : cg;
          }
          Cp[0][i] = Cp[0][i] * (1 - a) + cr * a; Cp[1][i] = Cp[1][i] * (1 - a) + cg * a; Cp[2][i] = Cp[2][i] * (1 - a) + cb * a;
          A2[i] = A2[i] * (1 - a) + a;
        }
        if (prog) prog(0.1 + 0.6 * (K - k + 1) / K, '慢门拖影');
      }
      col = Cp; al = A2;
    } else {
      const masked = mode === 'trail', bgOnly = mode === 'pan';
      const R = new Float32Array(wn), G = new Float32Array(wn), Bc = new Float32Array(wn), Wt = new Float32Array(wn);
      for (let i = 0, o = 0; i < wn; i++, o += 4) {
        const m = mW ? mW[i] : 0, wgt = masked ? m : bgOnly ? 1 - m : 1;
        R[i] = src[o] * wgt; G[i] = src[o + 1] * wgt; Bc[i] = src[o + 2] * wgt; Wt[i] = wgt;
      }
      const center = mode === 'pan', dcm = center ? 0 : dc;
      let out;
      if (sp > 0.001) {
        const r = smearPlanes([R, Wt], ww, wh, ux, uy, [lens3[0], lens3[0]], dcm, center);
        const g = smearPlanes([G, Wt], ww, wh, ux, uy, [lens3[1], lens3[1]], dcm, center);
        const b = smearPlanes([Bc, Wt], ww, wh, ux, uy, [lens3[2], lens3[2]], dcm, center);
        out = { r: r[0], rw: r[1], g: g[0], gw: g[1], b: b[0], bw: b[1] };
      } else {
        const s = smearPlanes([R, G, Bc, Wt], ww, wh, ux, uy, [L, L, L, L], dcm, center);
        out = { r: s[0], rw: s[3], g: s[1], gw: s[3], b: s[2], bw: s[3] };
      }
      if (prog) prog(0.6, '慢门拖影');
      col = [new Float32Array(wn), new Float32Array(wn), new Float32Array(wn)];
      for (let i = 0, o = 0; i < wn; i++, o += 4) {
        col[0][i] = out.rw[i] > 1e-4 ? out.r[i] / out.rw[i] : src[o];
        col[1][i] = out.gw[i] > 1e-4 ? out.g[i] / out.gw[i] : src[o + 1];
        col[2][i] = out.bw[i] > 1e-4 ? out.b[i] / out.bw[i] : src[o + 2];
      }
      if (masked) { al = new Float32Array(wn); for (let i = 0; i < wn; i++) { const v = 1.5 * out.gw[i]; al[i] = amt * (v > 1 ? 1 : v); } }
      if (p.mbHi > 0.001) {
        const hr = new Float32Array(wn), hg = new Float32Array(wn), hb = new Float32Array(wn);
        for (let i = 0, o = 0; i < wn; i++, o += 4) {
          const m = mW ? mW[i] : 0, wgt = (masked ? m : bgOnly ? 1 - m : 1) * hiW(o);
          hr[i] = src[o] / 255 * wgt; hg[i] = src[o + 1] / 255 * wgt; hb[i] = src[o + 2] / 255 * wgt;
        }
        hl = smearPlanes([hr, hg, hb], ww, wh, ux, uy, [lens3[0] * 1.25, lens3[1] * 1.25, lens3[2] * 1.25], Math.max(dcm, 0.35), center);
      }
    }
    if (prog) prog(0.8, '慢门拖影');

    const up = ws < 1;
    const fx = up ? new Float32Array(w) : null, fy = up ? new Float32Array(h) : null;
    if (up) { for (let x = 0; x < w; x++) fx[x] = Math.max(0, Math.min(ww - 1, (x + 0.5) * ww / w - 0.5)); for (let y = 0; y < h; y++) fy[y] = Math.max(0, Math.min(wh - 1, (y + 0.5) * wh / h - 0.5)); }
    const at = (P, x, y, i) => (up ? sampleBilinear(P, ww, wh, fx[x], fy[y]) : P[i]);
    const hiK = p.mbHi * 3;
    for (let y = 0, i = 0, o = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++, o += 4) {
        const r0 = A[o], g0 = A[o + 1], b0 = A[o + 2];
        let r = r0, g = g0, b = b0;
        const m = mF ? mF[i] : 0;
        if (mode === 'ghost') {
          const a = at(al, x, y, i);
          r = r0 * (1 - a) + at(col[0], x, y, i); g = g0 * (1 - a) + at(col[1], x, y, i); b = b0 * (1 - a) + at(col[2], x, y, i);
        } else if (mode === 'trail') {
          const a = at(al, x, y, i);
          r = r0 + (at(col[0], x, y, i) - r0) * a; g = g0 + (at(col[1], x, y, i) - g0) * a; b = b0 + (at(col[2], x, y, i) - b0) * a;
        } else {
          const k = mode === 'pan' ? amt * (1 - m * sharp) : amt * (1 - 0.6 * sharp);
          r = r0 + (at(col[0], x, y, i) - r0) * k; g = g0 + (at(col[1], x, y, i) - g0) * k; b = b0 + (at(col[2], x, y, i) - b0) * k;
        }
        if (hl) {
          const s = hiK * amt;
          r = 255 - (255 - r) * (1 - Math.min(1, at(hl[0], x, y, i) * s));
          g = 255 - (255 - g) * (1 - Math.min(1, at(hl[1], x, y, i) * s));
          b = 255 - (255 - b) * (1 - Math.min(1, at(hl[2], x, y, i) * s));
        }

        if ((mode === 'trail' || mode === 'ghost') && m > 0) { const k = m * sharp; r += (r0 - r) * k; g += (g0 - g) * k; b += (b0 - b) * k; }
        B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = 255;
      }
    }
    if (prog) prog(1, '慢门拖影');
  }
  function applyFilters(src, w, h, p, prog, aux) {
    const long = Math.max(w, h);
    let A = new Uint8ClampedArray(src), B = new Uint8ClampedArray(src.length);
    const step = (fn) => { fn(A, B, w, h, p, long, prog, aux); const t = A; A = B; B = t; };
    if (trailOn(p)) step(fxTrail);
    if (p.oil !== 'off' && p.oilAmt > 0.001) step(fxOil);
    if (p.pixel > 0.001) step(fxPixelate);
    if (p.halftone !== 'off' && p.htMix > 0.001) step(fxHalftone);
    if (p.glitch !== 'off' && p.gAmt > 0.001 && p.gDensity > 0.001) step(fxGlitch);
    if (p.scan > 0.001) step(fxScan);
    if (p.grain > 0.001) step(fxGrain);
    return A;
  }



  function createPipeline(srcRGBA, w, h, opts) {
    const onProgress = opts && typeof opts.onProgress === 'function' ? opts.onProgress : null;
    let lastFx = null;

    let aux = opts && opts.mask ? { mask: opts.mask, mw: opts.mw, mh: opts.mh } : null, auxVer = aux ? 1 : 0;
    const fxKey = (q) => JSON.stringify(q) + '|m' + auxVer;
    const n = w * h;
    const long = Math.max(w, h);
    const hi = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const bl = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const stk = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const tmp = new Float32Array(n);
    const tmp2 = new Float32Array(n);
    const gateP = new Float32Array(n);
    const layer = new Uint8ClampedArray(n * 4);
    const view = new Uint8ClampedArray(n * 4);
    const base = new Uint8ClampedArray(n * 4);
    let lensActive = false;
    const key = { hi: null, bl: null, stk: null, lens: null, light: 'off' };
    const stats = { ms: 0, stages: '' };




    function stageLens(p) {
      const k = [p.lensCA, p.lensFall, p.fringe].join('|');
      if (key.lens === k) return false;
      lensActive = p.lensCA > 0.001 || p.fringe > 0.001;
      if (lensActive) {
        const cx = (w - 1) / 2, cy = (h - 1) / 2, R = Math.hypot(cx, cy) || 1;
        const maxS = p.lensCA * 0.02 * long;
        const pw = 1 + p.lensFall * 3;
        for (let y = 0, o = 0; y < h; y++) {
          const dy = y - cy;
          for (let x = 0; x < w; x++, o += 4) {
            const dx = x - cx, d = Math.hypot(dx, dy);
            let ux = 0, uy = 0;
            if (d > 0.5 && maxS > 0) { const s = maxS * Math.pow(d / R, pw); ux = dx / d * s; uy = dy / d * s; }
            base[o] = ux || uy ? sampleCh(srcRGBA, w, h, 0, x - ux, y - uy) : srcRGBA[o];
            base[o + 1] = srcRGBA[o + 1];
            base[o + 2] = ux || uy ? sampleCh(srcRGBA, w, h, 2, x + ux, y + uy) : srcRGBA[o + 2];
            base[o + 3] = 255;
          }
        }
        if (p.fringe > 0.001) {

          for (let i = 0, o = 0; i < n; i++, o += 4) {
            const L = (0.2126 * base[o] + 0.7152 * base[o + 1] + 0.0722 * base[o + 2]) / 255;
            let m = (L - 0.72) / 0.2; m = m < 0 ? 0 : m > 1 ? 1 : m;
            tmp2[i] = m * m * (3 - 2 * m);
          }
          const H = tmp2.slice();
          blur3(tmp2, tmp, w, h, 0.004 * long * (1 + p.fringe));
          const amt = p.fringe * 255;
          for (let i = 0, o = 0; i < n; i++, o += 4) {
            const f = tmp2[i] - H[i];
            if (f <= 0) continue;
            base[o] = base[o] + f * amt * 1.2;
            base[o + 1] = base[o + 1] + f * amt * 0.1;
            base[o + 2] = base[o + 2] + f * amt * 1.6;
          }
        }
      }
      key.lens = k;
      return true;
    }

    function stageHi(p) {
      const k = String(p.thr);
      if (key.hi === k) return false;
      extract(srcRGBA, w, h, p.thr, hi);
      key.hi = k; key.bl = null; key.stk = null;
      return true;
    }
    function stageBloom(p) {
      const k = [p.thr, p.radius, p.soft, p.bloomCA].join('|');
      if (key.bl === k) return false;
      const r = p.radius / 100 * long;





      const ca = p.bloomCA;


      const w1 = p.soft, w2 = p.soft * p.soft * 0.35;
      const norm = 1 / (1 + w1 + w2);
      for (let c = 0; c < 3; c++) {
        const H = hi[c], B = bl[c];

        tmp2.set(H); blur3(tmp2, tmp, w, h, r);
        for (let i = 0; i < n; i++) B[i] = tmp2[i] * norm;
        if (w1 > 0.001) {
          blur3(tmp2, tmp, w, h, r * 2);
          for (let i = 0; i < n; i++) B[i] += tmp2[i] * w1 * norm;
          if (w2 > 0.001) {
            blur3(tmp2, tmp, w, h, r * 4);
            for (let i = 0; i < n; i++) B[i] += tmp2[i] * w2 * norm;
          }
        }
      }
      if (ca > 0.001) {
        const cx = (w - 1) / 2, cy = (h - 1) / 2, R = Math.hypot(cx, cy) || 1;



        const thr2 = p.thr + (1 - p.thr) * 0.5;
        for (let i = 0, o = 0; i < n; i++, o += 4) {
          const L = (0.2126 * srcRGBA[o] + 0.7152 * srcRGBA[o + 1] + 0.0722 * srcRGBA[o + 2]) / 255;
          let m = (L - thr2) / 0.12;
          m = m < 0 ? 0 : m > 1 ? 1 : m;
          gateP[i] = L * m * m * (3 - 2 * m);
        }
        blur3(gateP, tmp, w, h, r);
        for (let i = 0; i < n; i++) tmp2[i] = 0.2126 * hi[0][i] + 0.7152 * hi[1][i] + 0.0722 * hi[2][i];
        blur3(tmp2, tmp, w, h, r);
        for (let i = 0; i < n; i++) {
          const d = tmp2[i];
          const g = d > 1e-5 ? gateP[i] / d : 0;
          gateP[i] = g > 1 ? 1 : g;
        }

        const maxS = ca * (0.6 * r + 0.015 * long);
        for (const [c, sign] of [[0, -1], [2, 1]]) {
          tmp2.set(bl[c]);
          const B = bl[c];
          for (let y = 0, i = 0; y < h; y++) {
            const dy = y - cy;
            for (let x = 0; x < w; x++, i++) {
              const dx = x - cx, d = Math.hypot(dx, dy);
              if (d < 0.5 || gateP[i] < 0.002) continue;
              const s = sign * maxS * (0.35 + 0.65 * d / R) * gateP[i];
              B[i] = sampleClamp(tmp2, w, h, x + dx / d * s, y + dy / d * s);
            }
          }
        }




        for (let i = 0; i < n; i++) tmp2[i] = 0.2126 * hi[0][i] + 0.7152 * hi[1][i] + 0.0722 * hi[2][i];
        blur3(tmp2, tmp, w, h, Math.max(1, 0.005 * long));
        const F = tmp2, fs = ca * 0.008 * long + 0.5, gain = 0.7;
        const BR = bl[0], BB = bl[2];
        for (let y = 0, i = 0; y < h; y++) {
          const dy = y - cy;
          for (let x = 0; x < w; x++, i++) {
            const dx = x - cx, d = Math.hypot(dx, dy);
            if (d < 0.5 || gateP[i] < 0.002) continue;
            const ux = dx / d * fs, uy = dy / d * fs, f0 = F[i], gg = gain * gateP[i];
            const fr = sampleClamp(F, w, h, x - ux, y - uy) - f0;
            const fb = sampleClamp(F, w, h, x + ux, y + uy) - f0;
            if (fr > 0) BR[i] += fr * gg;
            if (fb > 0) BB[i] += fb * gg;
          }
        }
      }
      key.bl = k;
      return true;
    }
    function stageStreak(p) {
      const k = [p.thr, p.streaks, p.slen, p.sangle, p.streakCA].join('|');
      if (key.stk === k) return false;
      for (let c = 0; c < 3; c++) stk[c].fill(0);
      if (p.streaks > 0) {
        const lines = p.streaks / 2;
        const lenPx = Math.max(1, p.slen / 100 * long);
        const mul = caMul(p.streakCA, 0.6, 0.45, 0.2);
        const ks = mul.map((m) => Math.pow(0.05, 1 / Math.max(1, lenPx * m)));
        for (let i = 0; i < lines; i++) streakLine(hi, w, h, p.sangle + i * (180 / lines), ks, stk);

        for (let c = 0; c < 3; c++) { const S = stk[c], H = hi[c], core = lines * (1 - ks[c]); for (let i = 0; i < n; i++) { S[i] -= H[i] * core; if (S[i] < 0) S[i] = 0; } }
      }
      key.stk = k;
      return true;
    }



    const anaP = new Float32Array(n), haloP = new Float32Array(n), Lh = new Float32Array(n);
    function stageLight(p) {

      const k = (p.ana > 0.001 || p.halo > 0.001) ? [p.ana, p.anaLen, p.halo, p.haloR].join('|') : 'off';
      if (key.light === k) return false;
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        const L = (0.2126 * srcRGBA[o] + 0.7152 * srcRGBA[o + 1] + 0.0722 * srcRGBA[o + 2]) / 255;
        Lh[i] = L * sm01((L - 0.62) / 0.12);
      }



      anaP.fill(0);
      if (p.ana > 0.001) {
        const lenPx = Math.max(2, (0.05 + p.anaLen * 0.6) * long), kk = Math.pow(0.05, 1 / lenPx), g1 = 1 - kk;
        const top = (v) => { let t = (v - 0.75) / 0.25; t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t; };
        const thin = tmp;
        thin.fill(0);
        for (let x = 0; x < w; x++) {
          let y = 0;
          while (y < h) {
            if (top(Lh[y * w + x]) <= 0) { y++; continue; }
            let pk = 0, sm = 0, sy = 0;
            while (y < h) { const v = top(Lh[y * w + x]); if (v <= 0) break; if (v > pk) pk = v; sm += v; sy += v * y; y++; }
            const yc = Math.round(sy / sm);
            thin[yc * w + x] = Math.max(thin[yc * w + x], sm * 0.5);
          }
        }
        for (let y = 0; y < h; y++) {
          const o = y * w;
          let acc = 0;
          for (let x = 0; x < w; x++) { const v = thin[o + x]; acc = acc * kk + v; anaP[o + x] = acc; }
          acc = 0;
          for (let x = w - 1; x >= 0; x--) { const v = thin[o + x]; acc = acc * kk + v; anaP[o + x] = (anaP[o + x] + acc - 2 * v) * g1; }
        }
        blur3(anaP, tmp, w, h, Math.max(1, 0.0015 * long));
      }

      haloP.fill(0);
      if (p.halo > 0.001) {
        haloP.set(Lh);
        blur3(haloP, tmp, w, h, (0.002 + p.haloR * 0.02) * long);
        for (let i = 0; i < n; i++) { const v = haloP[i] - Lh[i] * 0.85; haloP[i] = v > 0 ? v : 0; }
      }
      key.light = k;
      return true;
    }
    function composite(p) {
      const [tr, tg, tb] = hexRgb(p.tint);
      const ta = p.tintAmt, op = p.opacity / 100, mode = p.blend;
      const bA = p.bloom, sA = p.sgain;
      const S = lensActive ? base : srcRGBA;

      const lightOn = p.ana > 0.001 || p.halo > 0.001;
      const ac = hexRgb(p.anaColor), aa = p.ana * 14, ha = p.halo * 3;
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        let r = bA * bl[0][i] + sA * stk[0][i];
        let g = bA * bl[1][i] + sA * stk[1][i];
        let b = bA * bl[2][i] + sA * stk[2][i];
        if (ta > 0) {


          const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const kc = 1 - ta * 0.55;
          r = L * (1 - ta + tr * ta) + (r - L) * kc;
          g = L * (1 - ta + tg * ta) + (g - L) * kc;
          b = L * (1 - ta + tb * ta) + (b - L) * kc;
          if (r < 0) r = 0; if (g < 0) g = 0; if (b < 0) b = 0;
        }
        if (lightOn) {
          r += aa * anaP[i] * ac[0] + ha * haloP[i];
          g += aa * anaP[i] * ac[1] + ha * haloP[i] * 0.32;
          b += aa * anaP[i] * ac[2] + ha * haloP[i] * 0.12;
        }
        r = r > 1 ? 1 : r; g = g > 1 ? 1 : g; b = b > 1 ? 1 : b;
        layer[o] = r * 255; layer[o + 1] = g * 255; layer[o + 2] = b * 255; layer[o + 3] = 255;

        const sr = S[o] / 255, sg = S[o + 1] / 255, sb = S[o + 2] / 255;
        let vr, vg, vb;
        if (mode === 'linearDodge') { vr = sr + r; vg = sg + g; vb = sb + b; }
        else if (mode === 'lighten') { vr = sr > r ? sr : r; vg = sg > g ? sg : g; vb = sb > b ? sb : b; }
        else { vr = sr + r - sr * r; vg = sg + g - sg * g; vb = sb + b - sb * b; }
        view[o] = (sr + (vr - sr) * op) * 255; view[o + 1] = (sg + (vg - sg) * op) * 255; view[o + 2] = (sb + (vb - sb) * op) * 255; view[o + 3] = 255;
      }
    }
    return {
      width: w, height: h,
      render(params) {
        const p = normParams(params);
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const done = [];
        if (stageHi(p)) done.push('高光');
        if (stageBloom(p)) done.push('漫射');
        if (stageStreak(p)) done.push('星芒');
        if (stageLens(p)) done.push('镜头');
        if (stageLight(p)) done.push('光效');
        composite(p); done.push('合成');

        const fx = filtersOn(p);
        let shown = view;
        if (fx) { shown = applyFilters(view, w, h, p, onProgress, aux); done.push('滤镜'); lastFx = { key: fxKey(p), out: shown }; }
        else lastFx = null;
        stats.ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
        stats.stages = done.join('+');
        return { layer, view: shown, lensLayer: lensActive ? base : null, lensActive, filtersActive: fx, width: w, height: h, ms: stats.ms, stages: stats.stages };
      },

      final(params) {
        const q = normParams(params);
        if (!filtersOn(q)) return null;
        if (lastFx && lastFx.key === fxKey(q)) return lastFx.out;
        return applyFilters(view, w, h, q, onProgress, aux);
      },

      setMask(mask, mw, mh) { aux = mask && mw > 0 && mh > 0 ? { mask, mw, mh } : null; auxVer++; lastFx = null; },
      hasMask() { return !!aux; },





      merge(p) {
        const q = normParams(p);
        const out = new Uint8ClampedArray(base.length);
        const op = q.opacity / 100, mode = q.blend;
        for (let i = 0; i < base.length; i += 4) {
          const sr = base[i] / 255, sg = base[i + 1] / 255, sb = base[i + 2] / 255;
          const r = layer[i] / 255, g = layer[i + 1] / 255, b = layer[i + 2] / 255;
          let vr, vg, vb;
          if (mode === 'linearDodge') { vr = sr + r; vg = sg + g; vb = sb + b; }
          else if (mode === 'lighten') { vr = sr > r ? sr : r; vg = sg > g ? sg : g; vb = sb > b ? sb : b; }
          else { vr = sr + r - sr * r; vg = sg + g - sg * g; vb = sb + b - sb * b; }
          out[i] = (sr + (vr - sr) * op) * 255;
          out[i + 1] = (sg + (vg - sg) * op) * 255;
          out[i + 2] = (sb + (vb - sb) * op) * 255;
          out[i + 3] = 255;
        }
        return out;
      },
      source() { return srcRGBA; },
    };
  }

  const FACTORY_PRESETS = [
    { id: 'f_portrait', name: '柔光人像', factory: true, params: { thr: 0.7, bloom: 1.6, radius: 6, soft: 0.7, streaks: 0, tint: '#ffd8a8', tintAmt: 0.3, opacity: 80, blend: 'screen' } },
    { id: 'f_neon', name: '霓虹', factory: true, params: { thr: 0.55, bloom: 3.0, radius: 3, soft: 0.35, streaks: 0, tint: '#ff66cc', tintAmt: 0.15, opacity: 100, blend: 'linearDodge' } },
    { id: 'f_backlight', name: '逆光星芒', factory: true, params: { thr: 0.75, bloom: 2.0, radius: 4, soft: 0.5, streaks: 4, slen: 18, sangle: 0, sgain: 10, tint: '#ffe2b0', tintAmt: 0.4, opacity: 100, blend: 'screen' } },
    { id: 'f_dream', name: '梦幻', factory: true, params: { thr: 0.5, bloom: 2.4, radius: 12, soft: 0.9, streaks: 2, slen: 30, sangle: 90, sgain: 5, tint: '#c8b4ff', tintAmt: 0.45, opacity: 70, blend: 'lighten' } },
    { id: 'f_cheaplens', name: '低质镜头', factory: true, params: { thr: 0.7, bloom: 1.4, radius: 5, soft: 0.6, bloomCA: 0.6, streaks: 4, slen: 12, sangle: 0, sgain: 6, streakCA: 0.7, lensCA: 0.45, lensFall: 0.6, fringe: 0.55, tint: '#ffd8a8', tintAmt: 0.2, opacity: 100, blend: 'screen' } },
  ];

  return { DEFAULTS, BLENDS, GLITCHES, HALFTONES, OILS, TRAILS, FACTORY_PRESETS, normParams, createPipeline, hexRgb, filtersOn, trailOn, applyFilters };
});
