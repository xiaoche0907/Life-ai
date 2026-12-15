
'use strict';
const fs = require('fs');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');


function decode(fileOrBuf) {
  const buf = Buffer.isBuffer(fileOrBuf) ? fileOrBuf : fs.readFileSync(fileOrBuf);
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const p = PNG.sync.read(buf);
    return { w: p.width, h: p.height, rgba: new Uint8Array(p.data.buffer, p.data.byteOffset, p.data.length) };
  }
  const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048, maxResolutionInMP: 400 });
  return { w: j.width, h: j.height, rgba: j.data };
}
function encodePNG(w, h, rgba) {
  const p = new PNG({ width: w, height: h });
  Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length).copy(p.data);
  return PNG.sync.write(p, { colorType: 6 });
}
function encodeJPEG(w, h, rgba, q = 92) {
  return jpeg.encode({ data: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length), width: w, height: h }, q).data;
}

function rgbToRGBA(rgb, n) {
  const o = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { const v = rgb[i * 3 + c]; o[i * 4 + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v); } o[i * 4 + 3] = 255; }
  return o;
}

module.exports = { decode, encodePNG, encodeJPEG, rgbToRGBA };
