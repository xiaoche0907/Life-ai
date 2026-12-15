







'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const arr = (v, n) => { const a = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []; return Array.from({ length: n }, (_, i) => num(a[i])); };

function metaOf(m, out) {
  const cd = m.color_data || {};
  return {
    make: String(m.camera_make || m.normalized_make || '').trim(), model: String(m.camera_model || m.normalized_model || '').trim(),
    lens: String((m.lens && (m.lens.Lens || (m.lens.makernotes && m.lens.makernotes.Lens))) || '').trim(),
    iso: num(m.iso_speed), shutter: num(m.shutter), aperture: num(m.aperture), focal: num(m.focal_len), timestamp: num(m.timestamp),
    width: num(m.width), height: num(m.height), flip: num(m.flip),
    camMul: arr(cd.cam_mul, 4), preMul: arr(cd.pre_mul, 4),
    rgbCam: [0, 1, 2].map((r) => arr(cd.rgb_cam && (cd.rgb_cam[r] || Object.values(cd.rgb_cam)[r]), 4)),
    camXyz: [0, 1, 2, 3].map((r) => arr(cd.cam_xyz && (cd.cam_xyz[r] || Object.values(cd.cam_xyz)[r]), 3)),
    black: num(cd.black), maximum: num(cd.maximum), colors: num(m.colors), filters: num(m.filters),
    out: out || null,
  };
}

async function run(job) {
  const t0 = Date.now();
  const lib = await import(pathToFileURL(path.join(job.lib, 'libraw.mjs')).href);
  const M = await lib.default({ wasmBinary: fs.readFileSync(path.join(job.lib, 'libraw.wasm')) });
  const buf = new Uint8Array(fs.readFileSync(job.file));
  const tRead = Date.now() - t0;
  const r = new M.LibRaw();
  if (job.mode === 'thumb') {
    r.open(buf, {});
    const meta = metaOf(r.metadata(true));
    let th = null;
    try { th = r.thumbnailData(); } catch (e) { th = null; }
    let thumb = null;
    if (th && th.format === 'jpeg' && th.data && th.data.length > 100) {
      fs.writeFileSync(job.out + '.jpg', Buffer.from(th.data.buffer, th.data.byteOffset, th.data.byteLength));
      thumb = { w: th.width, h: th.height };
    }
    fs.writeFileSync(job.out + '.json', JSON.stringify(meta));
    return { ok: true, thumb, meta, ms: Date.now() - t0, tRead };
  }
  const half = job.mode === 'half';
  r.open(buf, { halfSize: half, useCameraWb: true, outputColor: 0, outputBps: 16, noAutoBright: true, gamm: [1, 1], highlight: 0, userQual: 3, userFlip: -1 });
  const meta0 = r.metadata(true);
  const im = r.imageData();
  if (!im || !im.data || !(im.width > 0)) throw new Error('解不出像素');
  const d = im.data, n = im.width * im.height;
  if (d.length < n * 3) throw new Error('像素数据不完整（' + d.length + '<' + n * 3 + '）');
  const u16 = d instanceof Uint16Array ? d : Uint16Array.from(d);
  fs.writeFileSync(job.out + '.bin', Buffer.from(u16.buffer, u16.byteOffset, n * 3 * 2));
  const meta = metaOf(meta0, { w: im.width, h: im.height, half });
  fs.writeFileSync(job.out + '.json', JSON.stringify(meta));
  return { ok: true, w: im.width, h: im.height, meta, ms: Date.now() - t0, tRead };
}



const port = process.parentPort;
(async () => {
  let res;
  try { res = await run(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))); }
  catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
  if (port) port.postMessage(res);
  else { process.stdout.write(JSON.stringify(res) + '\n', () => process.exit(res.ok ? 0 : 1)); }
})();
