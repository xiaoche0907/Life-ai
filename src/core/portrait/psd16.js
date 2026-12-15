




'use strict';
const fs = require('fs');
const { srgbIcc } = require('../srgb-tag');

function open(file, W, H, opt) {
  if (W > 30000 || H > 30000) throw new Error('PSD 最大 30000 像素一边');


  const icc = opt && opt.icc === false ? null : opt && Buffer.isBuffer(opt.icc) ? opt.icc : srgbIcc();
  const bits = opt && opt.bits === 8 ? 8 : 16, bpc = bits / 8;

  let res = Buffer.alloc(0);
  if (icc) {
    const pad = icc.length & 1, r = Buffer.alloc(4 + 2 + 2 + 4 + icc.length + pad);
    r.write('8BIM', 0, 'latin1'); r.writeUInt16BE(1039, 4); r.writeUInt16BE(0, 6); r.writeUInt32BE(icc.length, 8); icc.copy(r, 12);
    res = r;
  }
  const head = Buffer.alloc(26 + 4 + 4 + res.length + 4 + 2);
  let o = 0;
  head.write('8BPS', o, 'latin1'); o += 4; head.writeUInt16BE(1, o); o += 2; o += 6;
  head.writeUInt16BE(3, o); o += 2; head.writeUInt32BE(H, o); o += 4; head.writeUInt32BE(W, o); o += 4; head.writeUInt16BE(bits, o); o += 2; head.writeUInt16BE(3, o); o += 2;
  head.writeUInt32BE(0, o); o += 4;
  head.writeUInt32BE(res.length, o); o += 4; res.copy(head, o); o += res.length;
  head.writeUInt32BE(0, o); o += 4;
  head.writeUInt16BE(0, o); o += 2;
  const base = o, plane = W * H * bpc;
  const fd = fs.openSync(file + '.part', 'w');
  fs.writeSync(fd, head, 0, head.length, 0);
  let rows = 0;
  return {
    write(y0, px) {
      const n = px.length / (W * 3);
      if (bits === 8) {
        const pl = Buffer.alloc(n * W);
        for (let c = 0; c < 3; c++) { for (let i = 0, k = c; i < pl.length; i++, k += 3) pl[i] = px[k]; fs.writeSync(fd, pl, 0, pl.length, base + c * plane + y0 * W); }
      } else {
        const pl = new Uint16Array(n * W), buf = Buffer.from(pl.buffer);
        for (let c = 0; c < 3; c++) {
          for (let i = 0, k = c; i < pl.length; i++, k += 3) pl[i] = px[k];
          buf.swap16();
          fs.writeSync(fd, buf, 0, buf.length, base + c * plane + y0 * W * 2);
        }
      }
      rows += n;
    },
    close() {
      fs.closeSync(fd);
      if (rows !== H) { try { fs.rmSync(file + '.part', { force: true }); } catch (e) {} throw new Error('PSD 行数不对（' + rows + '/' + H + '）'); }
      fs.renameSync(file + '.part', file);
    },
    abort() { try { fs.closeSync(fd); } catch (e) {} try { fs.rmSync(file + '.part', { force: true }); } catch (e) {} },
  };
}

function read(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) !== '8BPS') throw new Error('不是 PSD');
  const ch = b.readUInt16BE(12), H = b.readUInt32BE(14), W = b.readUInt32BE(18), depth = b.readUInt16BE(22), mode = b.readUInt16BE(24);
  let o = 26; o += 4 + b.readUInt32BE(o);
  const rl = b.readUInt32BE(o); o += 4;
  let icc = null, p = o;
  while (p < o + rl) { const id = b.readUInt16BE(p + 4), nl = b[p + 6], np = (nl + 1 + 1) & ~1, sz = b.readUInt32BE(p + 6 + np); if (id === 1039) icc = b.subarray(p + 10 + np, p + 10 + np + sz); p += 6 + np + 4 + sz + (sz & 1); }
  o += rl; o += 4 + b.readUInt32BE(o);
  const comp = b.readUInt16BE(o); o += 2;
  const bpc = depth / 8, plane = W * H * bpc, img = o;
  return { w: W, h: H, channels: ch, depth, mode, compression: comp, icc, size: b.length, expect: img + plane * 3, at: (i, c) => (bpc === 1 ? b[img + c * plane + i] : b.readUInt16BE(img + c * plane + i * 2)) };
}
module.exports = { open, read };
