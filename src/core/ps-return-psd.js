'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');



function begin(file, width, height, icc) {
  if (width > 30000 || height > 30000 || !icc?.length) return null;
  const bytes = width * height;
  const resource = Buffer.alloc(12 + icc.length + (icc.length & 1));
  resource.write('8BIM', 0);
  resource.writeUInt16BE(1039, 4);
  resource.writeUInt32BE(icc.length, 8);
  icc.copy(resource, 12);
  const header = Buffer.alloc(34 + resource.length + 6);
  header.write('8BPS', 0);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(3, 12);
  header.writeUInt32BE(height, 14);
  header.writeUInt32BE(width, 18);
  header.writeUInt16BE(8, 22);
  header.writeUInt16BE(3, 24);
  header.writeUInt32BE(resource.length, 30);
  resource.copy(header, 34);

  let fd = fs.openSync(file, 'wx'), offset = 0, planes;
  function write(buffer, start, size, at) {
    let n = 0;
    while (n < size) {
      const written = fs.writeSync(fd, buffer, start + n, size - n, at + n);
      if (!written) throw Error('incomplete PSD write');
      n += written;
    }
  }
  function discard() {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} fd = null; }
    try { fs.unlinkSync(file); } catch {}
  }
  try { write(header, 0, header.length, 0); }
  catch (e) { discard(); throw e; }
  return {

    row(rgb, start, row, count) {
      if (!row && (!planes || planes.length < count * width * 3))
        planes = Buffer.allocUnsafe(count * width * 3);
      const n = count * width;
      for (let p = row * width, end = p + width, i = start; p < end; p++, i += 3) {
        planes[p] = rgb[i];
        planes[p + n] = rgb[i + 1];
        planes[p + 2*n] = rgb[i + 2];
      }
      if (row === count - 1) {
        for (let c = 0; c < 3; c++) write(planes, c*n, n, header.length + c*bytes + offset);
        offset += n;
      }
    },
    finish() {
      if (offset !== bytes || fs.fstatSync(fd).size !== header.length + 3*bytes)
        throw Error('incomplete PSD');
      fs.closeSync(fd);
      fd = null;
    },
    discard
  };
}

const cache = new Map();
const MAX_FILES = 4;
let writing = 0;
const drop = f => fs.promises.unlink(f).catch(() => {});
function expire(original) {
  const item = cache.get(original);
  if (!item) return;
  clearTimeout(item.timer);
  cache.delete(original);
  return drop(item.file);
}
async function prepare(original, work) {
  if (cache.size + writing >= MAX_FILES || !/^gen_original_/i.test(path.basename(original)))
    return work();
  const file = original + '.' + randomUUID() + '.psd';
  writing++;
  try {
    const result = await work(file);
    if (result.staged) {
      try {
        const [src, tmp] = await Promise.all([original,file].map(f => fs.promises.stat(f)));
        await expire(original);
        const timer = setTimeout(() => expire(original), 180000);
        timer.unref();
        cache.set(original, { file, timer, size:tmp.size, mtime:src.mtimeMs, bytes:src.size });
      } catch { await drop(file); }
    }
    return result;
  } catch (e) {
    await drop(file);
    throw e;
  } finally { writing--; }
}


async function dispatch(cmd, send) {
  const p = cmd.params;
  if (cmd.action !== 'placeBatch' || !p?.fast || !p.so || p.antiMode || !Array.isArray(p.paths) || !cache.size)
    return send(cmd);
  const used = [];
  const paths = p.paths.map(f => {
    const item = cache.get(f);
    if (!item) return f;
    clearTimeout(item.timer);
    cache.delete(f);
    used.push(item.file);
    try {
      const src = fs.statSync(f);
      if (src.size === item.bytes && src.mtimeMs === item.mtime && fs.statSync(item.file).size === item.size)
        return item.file;
    } catch {}
    return f;
  });
  try {
    return await send(used.length ? {...cmd, params:{...p, paths}} : cmd);
  } finally { await Promise.all(used.map(drop)); }
}
function clear() {
  for (const value of cache.values()) {
    clearTimeout(value.timer);
    try { fs.unlinkSync(value.file); } catch {}
  }
  cache.clear();
}
module.exports = { begin, prepare, dispatch, clear };

