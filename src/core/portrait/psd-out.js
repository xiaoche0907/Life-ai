



const fs = require('fs');
try {
  const m = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const load = (b) => { const buf = fs.readFileSync(b.f); return { width: b.w, height: b.h, data: new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength) }; };
  const icc = m.icc ? fs.readFileSync(m.icc) : null;
  if (icc) require('ag-psd/dist/helpers').MOCK_HANDLERS = true;
  const psdWriter = require('ag-psd/dist/psdWriter');
  let est = 128 * 1024 * 1024;
  const children = m.children.map((n) => {
    const img = load(n.bin); est += img.data.byteLength;
    const o = { name: n.name, left: n.left | 0, top: n.top | 0, imageData: img };
    if (n.blendMode) o.blendMode = n.blendMode;
    return o;
  });
  const flat = load(m.flat); est += flat.data.byteLength;
  const writer = psdWriter.createWriter(Math.min(est, 1990000000));
  const doc = { width: m.width, height: m.height, children, imageData: flat };
  if (icc) doc.imageResources = { _ir1039: new Uint8Array(icc.buffer, icc.byteOffset, icc.byteLength) };
  psdWriter.writePsd(writer, doc, { generateThumbnail: false });
  fs.writeFileSync(m.out + '.part', psdWriter.getWriterBufferNoCopy(writer));
  fs.renameSync(m.out + '.part', m.out);
  process.exit(0);
} catch (e) {
  process.stderr.write(String((e && e.stack) || e));
  process.exit(1);
}
