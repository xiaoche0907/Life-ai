



const fs = require('fs');

function white2() { const d = new Uint8ClampedArray(16); d.fill(255); return { width: 2, height: 2, data: d }; }

const binCache = new Map();
function loadBin(b) {
  if (!binCache.has(b.f)) {
    const buf = fs.readFileSync(b.f);
    binCache.set(b.f, { width: b.w, height: b.h, data: new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength) });
  }
  return binCache.get(b.f);
}

function buildNode(n) {
  const out = { name: n.name };
  if (n.opened !== undefined) out.opened = n.opened;
  if (n.hidden) out.hidden = true;
  if (n.left !== undefined) out.left = n.left;
  if (n.top !== undefined) out.top = n.top;
  if (n.mask) out.mask = { top: 0, left: 0, right: 2, bottom: 2, defaultColor: 255, disabled: false, imageData: white2() };
  if (n.bin) out.imageData = loadBin(n.bin);
  if (n.children) out.children = n.children.map(buildNode);
  return out;
}

try {
  const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));


  const psdWriter = require('ag-psd/dist/psdWriter');
  const psd = {
    width: manifest.width, height: manifest.height,
    children: manifest.children.map(buildNode),
    imageData: loadBin(manifest.flat),
  };


  let est = 128 * 1024 * 1024;
  for (const v of binCache.values()) est += v.data.byteLength;
  est = Math.min(est, 1990000000);
  const writer = psdWriter.createWriter(est);
  psdWriter.writePsd(writer, psd, { generateThumbnail: false });
  const u8 = psdWriter.getWriterBufferNoCopy(writer);
  fs.writeFileSync(manifest.out + '.tmp', u8);
  fs.renameSync(manifest.out + '.tmp', manifest.out);
  process.exit(0);
} catch (e) {
  process.stderr.write(String((e && e.stack) || e));
  process.exit(1);
}
