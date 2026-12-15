





const fs = require('fs');
const zlib = require('zlib');

const ICC_PATHS = process.platform === 'darwin'
  ? [

    '/System/Library/ColorSync/Profiles/sRGB Profile.icc',
    '/Library/ColorSync/Profiles/sRGB Profile.icc',
    '/System/Library/ColorSync/Profiles/Generic RGB Profile.icc',
    '/Applications/Adobe Photoshop 2025/Adobe Photoshop 2025.app/Contents/Resources/Required/AdobeRGB1998.icc',
  ]
  : [
    'C:\\Windows\\System32\\spool\\drivers\\color\\sRGB Color Space Profile.icm',
  ];
let iccCache;
function srgbIcc() {
  if (iccCache !== undefined) return iccCache;
  iccCache = null;
  for (const p of ICC_PATHS) {
    try { const b = fs.readFileSync(p); if (b.length > 128 && b.toString('latin1', 36, 40) === 'acsp') { iccCache = b; break; } } catch (e) {}
  }
  return iccCache;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);


function tagPng(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) return { buf, why: '不是PNG' };
  let off = 8, ihdrEnd = -1;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    if (type === 'iCCP' || type === 'sRGB') return { buf, why: '已带色彩配置' };
    if (type === 'IHDR') ihdrEnd = off + 12 + len;
    if (type === 'IDAT' || type === 'IEND') break;
    off += 12 + len;
  }
  if (ihdrEnd < 0) return { buf, why: '没找到IHDR' };
  const icc = srgbIcc();
  const chunk = icc
    ? pngChunk('iCCP', Buffer.concat([Buffer.from('sRGB IEC61966-2.1', 'latin1'), Buffer.from([0, 0]), zlib.deflateSync(icc)]))
    : pngChunk('sRGB', Buffer.from([0]));
  return { buf: Buffer.concat([buf.subarray(0, ihdrEnd), chunk, buf.subarray(ihdrEnd)]), tagged: icc ? 'iCCP' : 'sRGB' };
}


function tagJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return { buf, why: '不是JPEG' };
  const icc = srgbIcc();
  if (!icc || icc.length > 65519 - 16) return { buf, why: '没有可用的sRGB配置文件' };
  let off = 2, insertAt = 2;
  while (off + 4 <= buf.length && buf[off] === 0xFF) {
    const m = buf[off + 1];
    if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { off += 2; continue; }
    if (m === 0xDA || m === 0xD9) break;
    const segLen = buf.readUInt16BE(off + 2);
    if (m === 0xE2 && buf.toString('latin1', off + 4, off + 15) === 'ICC_PROFILE') return { buf, why: '已带色彩配置' };
    if (m === 0xE0 || m === 0xE1) insertAt = off + 2 + segLen;
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) break;
    off += 2 + segLen;
  }
  const head = Buffer.from([0xFF, 0xE2, 0, 0]);
  head.writeUInt16BE(2 + 14 + icc.length, 2);
  const seg = Buffer.concat([head, Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1]), icc]);
  return { buf: Buffer.concat([buf.subarray(0, insertAt), seg, buf.subarray(insertAt)]), tagged: 'APP2' };
}

function tagBuffer(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return tagPng(buf);
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xD8) return tagJpeg(buf);
  return { buf, why: '格式不认识' };
}


async function tagSrgbFile(file) {
  try {
    const buf = await fs.promises.readFile(file);
    const r = tagBuffer(buf);
    if (!r.tagged) return { why: r.why };
    await fs.promises.writeFile(file, r.buf);
    return { tagged: r.tagged };
  } catch (e) { return { why: '读写失败: ' + ((e && e.message) || e) }; }
}

module.exports = { tagSrgbFile, tagBuffer, srgbIcc, crc32 };
