


'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IccLut = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  const s15 = (b, o) => { const v = u32(b, o); return (v | 0) / 65536; };
  const sig = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

  function parse(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (sig(b, 36) !== 'acsp') throw new Error('不是 ICC 配置文件');
    const cls = sig(b, 12), space = sig(b, 16), pcs = sig(b, 20), n = u32(b, 128), tags = {};
    for (let i = 0; i < n; i++) { const o = 132 + i * 12; tags[sig(b, o)] = { off: u32(b, o + 4), size: u32(b, o + 8) }; }
    if (!tags.A2B0) throw new Error('配置文件里没有 A2B0');
    const o = tags.A2B0.off, type = sig(b, o);
    if (type !== 'mft2') throw new Error('不认得的查找表类型 ' + type);
    const inCh = b[o + 8], outCh = b[o + 9], grid = b[o + 10];
    if (inCh !== 3 || outCh !== 3) throw new Error('只认 3 进 3 出');
    const mat = []; for (let i = 0; i < 9; i++) mat.push(s15(b, o + 12 + i * 4));
    const inN = u16(b, o + 48), outN = u16(b, o + 50);
    let p = o + 52;
    const inT = [], outT = [];
    for (let c = 0; c < inCh; c++) { const t = new Float32Array(inN); for (let i = 0; i < inN; i++, p += 2) t[i] = u16(b, p) / 65535; inT.push(t); }
    const nG = Math.pow(grid, inCh), clut = new Float32Array(nG * outCh);
    for (let i = 0; i < nG * outCh; i++, p += 2) clut[i] = u16(b, p) / 65535;
    for (let c = 0; c < outCh; c++) { const t = new Float32Array(outN); for (let i = 0; i < outN; i++, p += 2) t[i] = u16(b, p) / 65535; outT.push(t); }
    let desc = '';
    if (tags.desc) { const d = tags.desc.off; if (sig(b, d) === 'desc') { const L = u32(b, d + 8); for (let i = 0; i < L - 1 && i < 200; i++) desc += String.fromCharCode(b[d + 12 + i]); } }
    return { desc, cls, space, pcs, lut: { inCh, outCh, grid, inN, outN, inT, clut, outT, mat } };
  }

  function curve(t, x) {
    const n = t.length; let f = (x < 0 ? 0 : x > 1 ? 1 : x) * (n - 1); const i = Math.min(n - 2, f | 0); f -= i;
    return t[i] + (t[i + 1] - t[i]) * f;
  }

  function clut3(L, x, y, z, o) {
    const g = L.grid, G1 = g - 1, C = L.clut, oc = L.outCh;
    let fx = x * G1, fy = y * G1, fz = z * G1;
    let ix = Math.min(G1 - 1, fx | 0), iy = Math.min(G1 - 1, fy | 0), iz = Math.min(G1 - 1, fz | 0);
    if (ix < 0) ix = 0; if (iy < 0) iy = 0; if (iz < 0) iz = 0;
    fx -= ix; fy -= iy; fz -= iz;
    const s1 = g * g * oc, s2 = g * oc, s3 = oc, base = ix * s1 + iy * s2 + iz * s3;
    for (let c = 0; c < oc; c++) {
      const b0 = base + c;
      const c000 = C[b0], c001 = C[b0 + s3], c010 = C[b0 + s2], c011 = C[b0 + s2 + s3], c100 = C[b0 + s1], c101 = C[b0 + s1 + s3], c110 = C[b0 + s1 + s2], c111 = C[b0 + s1 + s2 + s3];
      const c00 = c000 + (c001 - c000) * fz, c01 = c010 + (c011 - c010) * fz, c10 = c100 + (c101 - c100) * fz, c11 = c110 + (c111 - c110) * fz;
      const c0 = c00 + (c01 - c00) * fy, c1 = c10 + (c11 - c10) * fy;
      o[c] = c0 + (c1 - c0) * fx;
    }
    return o;
  }

  const tmp = new Float64Array(3);
  function toLab(P, r, g, b, out) {
    const L = P.lut;
    clut3(L, curve(L.inT[0], r), curve(L.inT[1], g), curve(L.inT[2], b), tmp);
    const v0 = curve(L.outT[0], tmp[0]), v1 = curve(L.outT[1], tmp[1]), v2 = curve(L.outT[2], tmp[2]);
    out = out || [0, 0, 0];
    out[0] = v0 * 65535 / 65280 * 100; out[1] = v1 * 65535 / 256 - 128; out[2] = v2 * 65535 / 256 - 128;
    return out;
  }

  function labToXyz(L, a, b, out) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200, e = 6 / 29, k = 3 * e * e;
    const f = (t) => (t > e ? t * t * t : k * (t - 4 / 29));
    out = out || [0, 0, 0];
    out[0] = 0.96422 * f(fx); out[1] = f(fy); out[2] = 0.82521 * f(fz);
    return out;
  }

  const XYZ50_TO_SRGB = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.0334540, 0.0719453, -0.2289914, 1.4052427];
  function camToLinSrgb(P, r, g, b, out) {
    const lab = toLab(P, r, g, b, [0, 0, 0]), x = labToXyz(lab[0], lab[1], lab[2], [0, 0, 0]), M = XYZ50_TO_SRGB;
    out = out || [0, 0, 0];
    out[0] = M[0] * x[0] + M[1] * x[1] + M[2] * x[2]; out[1] = M[3] * x[0] + M[4] * x[1] + M[5] * x[2]; out[2] = M[6] * x[0] + M[7] * x[1] + M[8] * x[2];
    return out;
  }





  const XYZ50_TO_PRO = [1.3459433, -0.2556075, -0.0511118, -0.5445989, 1.5081673, 0.0205351, 0, 0, 1.2118128];
  function flatten(P, opt) {
    opt = opt || {};
    const L = P.lut, G = L.grid, oc = L.outCh, n = opt.n || 1024, cmax = opt.cmax || 2, k = opt.k || 0.5, k2 = opt.k2 || Math.pow(2, -0.1), sc = k2 / k;
    const inT = [], dense = new Float32Array(G * G * G * 3), M = XYZ50_TO_PRO;
    for (let c = 0; c < 3; c++) { const t = new Float32Array(n); for (let i = 0; i < n; i++) { const q = i / (n - 1), x = cmax * q * q * q * q; t[i] = curve(L.inT[c], Math.pow(Math.min(1, x * k), 1 / 1.8)); } inT.push(t); }
    const lab = [0, 0, 0], X = [0, 0, 0];
    for (let i = 0; i < G * G * G; i++) {
      const v0 = curve(L.outT[0], L.clut[i * oc]), v1 = curve(L.outT[1], L.clut[i * oc + 1]), v2 = curve(L.outT[2], L.clut[i * oc + 2]);
      lab[0] = v0 * 65535 / 65280 * 100; lab[1] = v1 * 65535 / 256 - 128; lab[2] = v2 * 65535 / 256 - 128;
      labToXyz(lab[0], lab[1], lab[2], X);
      dense[i * 3] = (M[0] * X[0] + M[1] * X[1] + M[2] * X[2]) * sc; dense[i * 3 + 1] = (M[3] * X[0] + M[4] * X[1] + M[5] * X[2]) * sc; dense[i * 3 + 2] = (M[6] * X[0] + M[7] * X[1] + M[8] * X[2]) * sc;
    }
    return { id: opt.id || P.desc, G, n, cmax, inT, dense };
  }

  function exactPro(P, r, g, b, opt) {
    opt = opt || {}; const k = opt.k || 0.5, k2 = opt.k2 || Math.pow(2, -0.1), e = (x) => Math.pow(Math.min(1, Math.max(0, x * k)), 1 / 1.8);
    const lab = toLab(P, e(r), e(g), e(b)), X = labToXyz(lab[0], lab[1], lab[2]), M = XYZ50_TO_PRO, sc = k2 / k;
    return [(M[0] * X[0] + M[1] * X[1] + M[2] * X[2]) * sc, (M[3] * X[0] + M[4] * X[1] + M[5] * X[2]) * sc, (M[6] * X[0] + M[7] * X[1] + M[8] * X[2]) * sc];
  }
  return { parse, toLab, labToXyz, camToLinSrgb, curve, clut3, flatten, exactPro, XYZ50_TO_SRGB, XYZ50_TO_PRO };
});
