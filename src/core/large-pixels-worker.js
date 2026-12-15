'use strict';

const fs = require('node:fs');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { parentPort } = require('node:worker_threads');
const { crc32 } = require('pngjs/lib/crc');
const { createHash } = require('node:crypto');

function sampler(width, height, channels, bytes) {
  const k = 2048 / Math.max(width, height);
  const w = Math.max(1, Math.round(width * k)),
    h = Math.max(1, Math.round(height * k));
  const pixels = Buffer.allocUnsafe(w * h * channels);
  const offsets = Int32Array.from(
    { length: w * 4 },
    (_, i) => Math.floor(((i + 0.5) * width) / (4 * w)) * channels * bytes
  );
  const sums = new Uint16Array(w * channels);
  let next = 0;
  return {
    row(data, start, y) {
      while (next < 4 * h && Math.floor(((next + 0.5) * height) / (4 * h)) === y) {
        for (let x = 0, j = 0; x < w; x++) {
          const a = start + offsets[4 * x],
            b = start + offsets[4 * x + 1],
            c = start + offsets[4 * x + 2],
            d = start + offsets[4 * x + 3];
          for (let i = 0; i < channels * bytes; i += bytes)
            sums[j++] += data[a + i] + data[b + i] + data[c + i] + data[d + i];
        }
        if (next % 4 === 3) {
          const at = (next >> 2) * sums.length;
          for (let i = 0; i < sums.length; i++) pixels[at + i] = (sums[i] + 8) >> 4;
          sums.fill(0);
        }
        next++;
      }
    },
    async save(file) {
      if (next !== 4 * h) throw Error('预览分块不完整');
      await sharp(pixels, { raw: { width: w, height: h, channels } })
        .png({ compressionLevel: 2 })
        .toFile(file);
    },
  };
}
let prepared;
let output;
function chunk(kind, data) {
  const b = Buffer.allocUnsafe(data.length + 12);
  b.writeUInt32BE(data.length);
  b.write(kind, 4, 4, 'ascii');
  data.copy(b, 8);
  b.writeInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
  return b;
}
function write(buf) {
  let pos = 0;
  while (pos < buf.length) pos += fs.writeSync(output.fd, buf, pos, buf.length - pos);
}
function start({ file, width, height, depth, alpha, anti }) {
  const zip = zlib.createDeflate({ level: 3, chunkSize: 65536 });
  const channels = alpha ? 4 : 3;
  output = { fd: fs.openSync(file, 'wx'), depth, width, height, channels, anti, zip, rows: 0 };
  if (width * height > 70000000 || Math.max(width, height) > 24000)
    output.preview = sampler(width, height, channels, depth / 8);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = alpha ? 6 : 2;
  write(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  write(chunk('IHDR', header));
  write(chunk('sRGB', Buffer.from([0])));
  zip.on('data', (data) => {
    try {
      write(chunk('IDAT', data));
    } catch (e) {
      zip.destroy(e);
    }
  });
  zip.on('error', (err) => {
    if (output) output.error = err;
  });
}


async function readResized(rawPath, info, height, band) {
  const {srcWidth,srcHeight,components,y:dy} = info;
  const stride = srcWidth * components * output.depth / 8;
  const flip = output.anti === 1 || output.anti === 3;
  if (info.width !== output.width || info.height !== height ||
      ![3,4].includes(components) || (info.depth||8)!==output.depth ||
      fs.statSync(rawPath).size !== stride*srcHeight)
    throw Error('PS 缩放副本尺寸或位深不一致，已停止发送');
  const fd=fs.openSync(rawPath,'r');
  try {
    for(let offset=0; offset<height; offset+=band) {
      const rows=Math.min(band,height-offset);
      const top=flip ? height-offset-rows : offset;
      const from=Math.max(0,top-dy);
      const count=Math.max(0,Math.min(srcHeight,top+rows-dy)-from);
      const buf=Buffer.allocUnsafe(count*stride);
      let read=0;
      while(read<buf.length) {
        const n=fs.readSync(fd,buf,read,buf.length-read,from*stride+read);
        if(!n) throw Error('PS 缩放副本不完整');
        read+=n;
      }
      await strip({raw:buf,info:{...info,srcHeight:count,height:rows,y:dy+from-top},height:rows});
    }
  } finally { fs.closeSync(fd); }
}
async function strip({ raw, rawPath, info, height, band }) {
  if (!raw && band>0 && band<height) return readResized(rawPath, info, height, band);
  const { width, channels, depth, zip, anti } = output;
  if (output.error) throw output.error;
  const { srcWidth: sw, srcHeight: sh, components: c, x: dx, y: dy } = info;
  const size = depth / 8,
    stride = width * channels * size,
    pixel = channels * size;
  const input = raw ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength) : fs.readFileSync(rawPath);
  if (
    (info.depth || 8) !== depth ||
    ![3, 4].includes(c) ||
    input.length !== sw * sh * c * size ||
    info.width !== width ||
    info.height !== height
  )
    throw Error('PS 分块位深或尺寸不一致，已停止发送');
  const data = Buffer.allocUnsafe((stride + 1) * height);
  const max = depth === 16 ? 65535 : 255;
  const src = size === 1 ? input : new Uint16Array(input.buffer, input.byteOffset, input.length / 2);
  for (let row = 0; row < height; row++) {
    const y = (anti === 1 || anti === 3 ? height - 1 - row : row) - dy;
    const start = row * (stride + 1) + 1;
    data[start - 1] = 1;
    if (c === channels && dx === 0 && sw === width && y >= 0 && y < sh && anti < 2) {
      input.copy(data, start, y * stride, (y + 1) * stride);
      if (size === 2) data.subarray(start, start + stride).swap16();
    } else if (channels === 3 && c === 4 && size === 1 && anti < 2 && !dx && sw === width && y >= 0 && y < sh) {

      for (let p = start, i = y * sw * 4; p < start + stride; i += 4) {
        const a = input[i + 3];
        if (a === 255) {
          data[p++] = input[i];
          data[p++] = input[i + 1];
          data[p++] = input[i + 2];
        } else {
          for (let j = 0; j < 3; j++) data[p++] = Math.round(255 + (input[i + j] - 255) * a / 255);
        }
      }
    } else {
      const cl = (v) => Math.min(max, Math.max(0, Math.round(v)));
      for (let x = 0, pos = start; x < width; x++) {
        const hit = y >= 0 && y < sh && x >= dx && x < dx + sw;
        const i = (y * sw + x - dx) * c;
        const a = hit ? (c === 4 ? src[i + 3] : max) : 0;
        let r = hit ? src[i] : 0,
          g = hit ? src[i + 1] : 0,
          b = hit ? src[i + 2] : 0;
        if (channels === 3 && a !== max) {
          r = cl(max + ((r - max) * a) / max);
          g = cl(max + ((g - max) * a) / max);
          b = cl(max + ((b - max) * a) / max);
        }
        if (anti >= 2) {
          const l = 0.426 * r + 1.43 * g + 0.144 * b;
          r = cl(l - r);
          g = cl(l - g);
          b = cl(l - b);
        }
        if (size === 1) {
          data[pos++] = r;
          data[pos++] = g;
          data[pos++] = b;
          if (channels === 4) data[pos++] = a;
        } else {
          data.writeUInt16BE(r, pos);
          data.writeUInt16BE(g, pos + 2);
          data.writeUInt16BE(b, pos + 4);
          if (channels === 4) data.writeUInt16BE(a, pos + 6);
          pos += pixel;
        }
      }
    }
    if (output.psd) {
      try { output.psd.row(data, start, row, height); }
      catch { output.psd.discard(); output.psd = null; }
    }
    if (output.preview) output.preview.row(data, start, output.rows + row);

    for (let j = start + stride - 1; j >= start + pixel; j--) data[j] -= data[j - pixel];
  }
  output.rows += height;
  if (!zip.write(data)) await once(zip, 'drain');
  if (output.error) throw output.error;
}
async function finish() {
  if (output.rows !== output.height || output.error) throw output.error || Error('PS 分块不完整');
  const end = once(output.zip, 'end');
  output.zip.end();
  await end;
  if (output.error) throw output.error;
  write(chunk('IEND', Buffer.alloc(0)));
  fs.closeSync(output.fd);
  prepared = output.preview;
  output = null;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const b of fs.createReadStream(file)) hash.update(b);
  return hash.digest('hex');
}
const sharp = require('sharp');
sharp.cache(false);
sharp.concurrency(1);
const open = (file) => sharp(file, { limitInputPixels: false, sequentialRead: true, failOn: 'error' });
async function info({ file, hash }) {
  const m = await open(file).metadata();
  if (!m.width || !m.height || m.width > 300000 || m.height > 300000) throw Error('无效图片尺寸');
  return {
    file,
    width: m.width,
    height: m.height,
    bytes: fs.statSync(file).size,
    mime: 'image/' + m.format,
    depth: m.depth === 'ushort' ? 16 : 8,
    alpha: m.hasAlpha,
    profile: m.hasProfile,
    sha256: hash ? await digest(file) : undefined,
  };
}
async function preview({ file }) {
  const base = file.replace(/\.[a-z0-9]+$/i, '');
  const mid = base + '.mid.jpg',
    thumb = base + '.thumb.jpg',
    proxy = base + '.proxy.png';
  const scaled = open(file).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true });
  if (prepared) {
    await prepared.save(proxy);
    prepared = null;
  } else await scaled.png({ compressionLevel: 2 }).toFile(proxy);
  await open(proxy)
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .jpeg({ quality: 86 })
    .toFile(mid);
  await open(mid)
    .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 83 })
    .toFile(thumb);
  let box = null;
  const meta = await open(proxy).metadata();
  if (meta.hasAlpha) {
    const sample = await open(proxy)
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width: w, height: h } = sample.info;
    let x1 = w,
      x2 = 0,
      y1 = h,
      y2 = 0;
    for (let y = 0, i = 3; y < h; y++)
      for (let x = 0; x < w; x++, i += 4)
        if (sample.data[i] > 8) {
          x1 = Math.min(x1, x);
          x2 = Math.max(x2, x + 1);
          y1 = Math.min(y1, y);
          y2 = Math.max(y2, y + 1);
        }
    if (x2 > x1 && y2 > y1 && (x1 / w > 0.005 || y1 / h > 0.005 || x2 / w < 0.995 || y2 / h < 0.995))
      box = [x1 / w, y1 / h, x2 / w, y2 / h];
  }
  return { thumb, mid, proxy, box };
}
async function convert({ file, target, edge, shape, webp, deep, quick }) {
  let image = open(file);
  if (shape) image = image.resize({ ...shape, fit: 'fill', kernel: 'lanczos3' });
  else if (edge)
    image = image.resize({
      width: edge,
      height: edge,
      fit: 'inside',
      withoutEnlargement: true,
      kernel: 'lanczos3',
    });
  if (deep) image = image.toColourspace('rgb16');
  if (!edge || shape) image = image.keepIccProfile();
  if (webp) image = image.webp({ lossless: true, effort: 3 });
  else image = image.png({ compressionLevel: (edge || shape || quick) ? 4 : 8, adaptiveFiltering: !edge || !!shape });
  await image.toFile(target);
  return info({ file: target });
}
async function samePixels({ a, b }) {
  async function checksum(file) {
    const h = createHash('sha256');
    const m = await open(file).metadata();
    h.update(JSON.stringify([m.width, m.height, m.depth, m.orientation || 1, m.hasAlpha]));
    if (m.icc) h.update(m.icc);

    const tiled = b + '.verify.tif';
    try {
      await open(file)
        .toColourspace(m.depth === 'ushort' ? 'rgb16' : 'srgb')
        .ensureAlpha()
        .tiff({ compression: 'none', tile: true, tileWidth: 256, tileHeight: 256, predictor: 'none' })
        .toFile(tiled);
      const step = Math.max(4, Math.min(256, Math.floor(1048576 / m.width)));
      for (let y = 0; y < m.height; y += step) {
        const strip = sharp(tiled, { sequentialRead: false }).extract({
          left: 0,
          top: y,
          width: m.width,
          height: Math.min(step, m.height - y),
        });
        if (m.depth === 'ushort') strip.toColourspace('rgb16');
        h.update(await strip.raw({ depth: m.depth }).toBuffer());
      }
    } finally {
      try {
        fs.unlinkSync(tiled);
      } catch {}
    }
    return h.digest('hex');
  }
  return (await checksum(a)) === (await checksum(b));
}
function cancel() {
  if (output) {
    output.psd?.discard();
    output.zip.destroy();
    fs.closeSync(output.fd);
    output = null;
  }
}
async function correct({ file, target, geometry, cal, stage, rasterPixels = 1048576 }) {

  if (process.platform === 'win32') {
    try {
      const win = require('koffi').load('kernel32.dll');
      win.func('int SetThreadPriority(void *, int)')(win.func('void *GetCurrentThread()')(), -1);
    } catch {}
  }
  const { coordinates, warp } = require('./large-warp');
  const { applyInPlace } = require('../renderer/autocal-engine');
  const { width, height, alpha, depth } = await info({ file });
  if (depth !== 8) throw Error('保留 16 位原始回图，当前校准只支持 8 位输出');
  const map = geometry && coordinates(geometry, width, height, !alpha);
  const cache = {};
  const storage = require('./studio-load');
  const path = require('node:path');
  const workDir = storage.scratch(target, width * height * 9);
  const tiled = path.join(workDir, path.basename(target) + '.' + require('node:crypto').randomUUID() + '.tiles.tif'),
    part = target + '.part';
  const step = Math.max(8, Math.min(256, Math.floor(rasterPixels / width)));
  try {
    const stat = fs.statfsSync(require('node:path').dirname(file));
    if (stat.bavail * stat.bsize < width * height * (workDir === path.dirname(target) ? 9 : 5) + 128 * 1024 ** 2) throw Error('磁盘空间不足，已保留原图');
    await open(file)
      .toColourspace('srgb')
      .ensureAlpha()
      .tiff({ compression: 'none', tile: true, tileWidth: 512, tileHeight: 128, predictor: 'none' })
      .toFile(tiled);
    start({ file: part, width, height, depth: 8, alpha, anti: 0 });


    const pixels = width * height;
    if (stage && !alpha && pixels >= 16e6 && pixels <= 80e6 &&
        stat.bavail * stat.bsize > 4 * 1024 ** 3 + pixels * 12) {
      try {
        const sample = await sharp({create:{width:1, height:1, channels:3, background:'#000'}})
          .withIccProfile('srgb').png().toBuffer();
        const {icc} = await sharp(sample).metadata();
        output.psd = require('./ps-return-psd').begin(stage, width, height, icc);
      } catch {}
    }
    for (let y = 0; y < height; y += step) {
      if (rasterPixels < 1048576 && y && !(y % (step * 8))) await storage.breathe();
      const rows = Math.min(height - y, step);
      const c = map && map(y, rows);
      const area = { left: 0, top: c ? c.y0 : y, width, height: c ? c.rows : rows };
      if (width * area.height > 24 * 1024 * 1024) throw Error('局部形变范围超出内存预算');
      const pixels = await sharp(tiled, { sequentialRead: false }).extract(area).ensureAlpha().raw().toBuffer();
      const data = c ? warp(pixels, width, c, alpha) : pixels;
      if (cal) applyInPlace(data, cal, 1, true, { width, height, y, cache });
      await strip({
        raw: data,
        height: rows,
        info: { width, height: rows, srcWidth: width, srcHeight: rows, components: 4, x: 0, y: 0 },
      });
    }
    let staged = false;
    if (output.psd) {
      try { output.psd.finish(); staged = true; }
      catch { output.psd.discard(); }
      output.psd = null;
    }
    await finish();
    fs.renameSync(part, target);
    return { ...await preview({ file: target }), staged };
  } finally {
    cancel();
    for (const f of [part, tiled])
      try {
        fs.unlinkSync(f);
      } catch {}
  }
}
async function tweenInputs({ original, result, w, h, a, b, previewOnly }) {
  const output = async (p, file) =>
    previewOnly ? p.jpeg({ quality: 95 }).toFile(file) : p.png({ compressionLevel: 2 }).toFile(file);
  const scaled = (file) => open(file).resize({ width: w, height: h, fit: 'fill' }).flatten({ background: '#fff' });
  await output(scaled(original), a);
  if ((await open(result).metadata()).hasAlpha) {
    const overlay = await open(result)
      .resize({ width: w, height: h, fit: 'fill' })
      .png({ compressionLevel: 1 })
      .toBuffer();
    await output(open(a).composite([{ input: overlay }]).removeAlpha(), b);
  } else await output(scaled(result), b);
}
async function stripWebp({ item, target, limit }) {
  const { hash, bytes } = await require('./strip-webp').encode(item, target, limit);
  const out = await info({ file: target });
  if (out.mime !== 'image/webp' || out.width !== item.width || out.height !== item.height || bytes !== out.bytes)
    throw Error('WebP 元数据不一致');
  return { ...out, lossless: true, rgbaHash: hash };
}
async function quickReference({file,target}) {
  await open(file).rotate().resize({width:448,height:448,fit:'inside',withoutEnlargement:true})
    .flatten({background:'#fff'}).jpeg({quality:82}).toFile(target);
}
const ops = {
  quickReference,
  stripWebp,
  tweenInputs,
  correct,
  start,
  strip,
  finish,
  cancel,
  info,
  preview,
  convert,
  samePixels,
};
parentPort.on('message', async ({ op, args }) => {
  try {
    parentPort.postMessage({ value: await ops[op](args) });
  } catch (e) {
    cancel();
    parentPort.postMessage({ error: e.message });
  }
});
