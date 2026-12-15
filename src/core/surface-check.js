





'use strict';
let nat = null;
function load() {
  if (nat) return nat;
  if (process.platform !== 'win32') return null;
  const koffi = require('koffi');
  const u = koffi.load('user32.dll'), g = koffi.load('gdi32.dll');
  const G = globalThis.__orangeSurf || (globalThis.__orangeSurf = {});
  if (!G.ok) {
    const BIH = koffi.struct('ORANGE_SC_BIH', { biSize: 'uint32', biWidth: 'int32', biHeight: 'int32', biPlanes: 'uint16', biBitCount: 'uint16', biCompression: 'uint32', biSizeImage: 'uint32', biXPelsPerMeter: 'int32', biYPelsPerMeter: 'int32', biClrUsed: 'uint32', biClrImportant: 'uint32' });
    koffi.struct('ORANGE_SC_BMI', { bmiHeader: BIH, bmiColors: koffi.array('uint32', 1) });
    koffi.struct('ORANGE_SC_RECT', { l: 'int32', t: 'int32', r: 'int32', b: 'int32' });
    G.ok = true;
  }
  nat = { koffi,
    GetDC: u.func('void* __stdcall GetDC(void* h)'), ReleaseDC: u.func('int __stdcall ReleaseDC(void* h, void* dc)'),
    PrintWindow: u.func('bool __stdcall PrintWindow(void* h, void* dc, uint32 f)'), GetWindowRect: u.func('bool __stdcall GetWindowRect(void* h, _Out_ ORANGE_SC_RECT* r)'),
    CreateCompatibleDC: g.func('void* __stdcall CreateCompatibleDC(void* dc)'), CreateDIBSection: g.func('void* __stdcall CreateDIBSection(void* dc, ORANGE_SC_BMI* bmi, uint32 usage, _Out_ void** bits, void* hSection, uint32 off)'),
    SelectObject: g.func('void* __stdcall SelectObject(void* dc, void* obj)'), DeleteObject: g.func('bool __stdcall DeleteObject(void* o)'), DeleteDC: g.func('bool __stdcall DeleteDC(void* dc)') };
  return nat;
}
const GX = 16, GY = 12;


function gridOf(buf, W, H) {
  const lum = new Float32Array(GX * GY), det = new Float32Array(GX * GY), L = (p) => (buf[p + 3] === 0 && (buf[p] | buf[p + 1] | buf[p + 2]) === 0 ? 0 : buf[p] * .114 + buf[p + 1] * .587 + buf[p + 2] * .299);
  const step = Math.max(1, Math.round(W / 700));
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    let s = 0, e = 0, n = 0;
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) {
      const x = Math.min(W - 1 - step, Math.floor((gx + (i + .5) / 9) / GX * W)), y = Math.min(H - 1 - step, Math.floor((gy + (j + .5) / 9) / GY * H)), p = (y * W + x) * 4, v = L(p);
      s += v; e += Math.abs(v - L(p + step * 4)) + Math.abs(v - L(p + step * W * 4)); n++;
    }
    lum[gy * GX + gx] = s / n; det[gy * GX + gx] = e / n;
  }
  return { lum, det };
}

function diff(a, b) {
  let busy = 0, bad = 0, sum = 0;
  for (let i = 0; i < a.lum.length; i++) {
    const dl = Math.abs(a.lum[i] - b.lum[i]), ea = a.det[i], eb = b.det[i], em = Math.max(ea, eb); sum += dl;
    if (em > 1.2 || dl > 38) { busy++; if (dl > 38 || Math.abs(ea - eb) > Math.max(1, em * .65)) bad++; }
  }
  return { busy, bad, mean: sum / a.lum.length };
}

function shown(win) {
  const n = load(); if (!n || !win || win.isDestroyed()) return null;
  const h = n.koffi.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*'), r = {};
  if (!n.GetWindowRect(h, r)) return null;
  const W = r.r - r.l, H = r.b - r.t; if (!(W > 1 && H > 1) || W * H > 12000 * 8000) return null;
  const sdc = n.GetDC(null), mdc = n.CreateCompatibleDC(sdc); let hbm = null, old = null;
  try {
    const bits = [null];
    hbm = n.CreateDIBSection(sdc, { bmiHeader: { biSize: 40, biWidth: W, biHeight: -H, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0 }, bmiColors: [0] }, 0, bits, null, 0);
    if (!hbm || !bits[0]) return null;
    old = n.SelectObject(mdc, hbm);
    if (!n.PrintWindow(h, mdc, 2)) return null;
    return { W, H, buf: Buffer.from(n.koffi.decode(bits[0], n.koffi.array('uint8', W * H * 4, 'Typed'))) };
  } finally {
    try { if (old) n.SelectObject(mdc, old); } catch (e) {} try { if (hbm) n.DeleteObject(hbm); } catch (e) {} try { n.DeleteDC(mdc); } catch (e) {} try { n.ReleaseDC(null, sdc); } catch (e) {}
  }
}

async function check(win) {
  try {
    if (!win || win.isDestroyed() || !win.isVisible()) return { ok: null, why: '没显示' };
    const s = shown(win); if (!s) return { ok: null, why: '取不到屏幕上的画面' };
    const img = await win.webContents.capturePage(); if (win.isDestroyed()) return { ok: null, why: '窗口没了' };
    const sz = img.getSize(); if (!(sz.width > 1 && sz.height > 1)) return { ok: null, why: '取不到页面的画面' };
    const r = diff(gridOf(s.buf, s.W, s.H), gridOf(img.getBitmap(), sz.width, sz.height));
    const sizeOff = Math.abs(s.W - sz.width) > Math.max(6, sz.width * .04) || Math.abs(s.H - sz.height) > Math.max(6, sz.height * .04);

    const ok = !(sizeOff || (r.busy >= 8 && r.bad >= Math.max(6, r.busy * .4)) || r.mean > 30);
    return { ok, busy: r.busy, bad: r.bad, mean: Math.round(r.mean * 10) / 10, shown: [s.W, s.H], page: [sz.width, sz.height], why: ok ? '' : sizeOff ? '屏幕上的窗口大小和页面的大小对不上' : '屏幕上显示的和页面画的对不上' };
  } catch (e) { return { ok: null, why: String((e && e.message) || e).slice(0, 120) }; }
}
module.exports = { check, shown, gridOf, diff, _n: [GX, GY] };
