





'use strict';
const fs = require('fs');
const path = require('path');
const RD = require('../../renderer/raw-develop');

const IS_MAC = process.platform === 'darwin';
const SPACES = {
  srgb: { lab: 'sRGB', desc: 'sRGB IEC61966-2.1', files: IS_MAC
    ? ['/System/Library/ColorSync/Profiles/sRGB Profile.icc', '/Library/ColorSync/Profiles/sRGB Profile.icc']
    : ['C:\\Windows\\System32\\spool\\drivers\\color\\sRGB Color Space Profile.icm'] },
  adobe: { lab: 'Adobe RGB (1998)', desc: 'Adobe RGB (1998)', files: ['Recommended\\AdobeRGB1998.icc', 'AdobeRGB1998.icc', 'Recommended/AdobeRGB1998.icc', 'AdobeRGB1998.icc'] },
  p3: { lab: 'Display P3', desc: 'Display P3', files: ['Recommended\\image-P3.icc', 'Recommended/image-P3.icc', '/System/Library/ColorSync/Profiles/Display P3.icc'] },
  prophoto: { lab: 'ProPhoto RGB', desc: 'ProPhoto RGB', files: ['Recommended\\ProPhoto.icm', 'ProPhoto.icm', 'Recommended/ProPhoto.icm', 'ProPhoto.icm'] },
};


const ADOBE_DIRS = IS_MAC
  ? [
    '/Library/Application Support/Adobe/Color/Profiles',
    require('path').join(require('os').homedir(), 'Library', 'Application Support', 'Adobe', 'Color', 'Profiles'),
  ]
  : ['C:\\Program Files (x86)\\Common Files\\Adobe\\Color\\Profiles', 'C:\\Program Files\\Common Files\\Adobe\\Color\\Profiles'];
const ok = (b) => b && b.length > 132 && b.toString('latin1', 36, 40) === 'acsp' && b.toString('latin1', 16, 20) === 'RGB ';
const cache = new Map();

function profileOf(space) {
  if (!SPACES[space]) space = 'srgb';
  if (cache.has(space)) return cache.get(space);
  let r = null;
  for (const f of SPACES[space].files) {
    const list = path.isAbsolute(f) ? [f] : ADOBE_DIRS.map((d) => path.join(d, f));
    for (const p of list) { try { const b = fs.readFileSync(p); if (ok(b)) { r = { bytes: b, from: p }; break; } } catch (e) {} }
    if (r) break;
  }
  if (!r) r = { bytes: makeIcc(space), from: '生成' };
  cache.set(space, r);
  return r;
}


const BRAD = [1.0478112, 0.0228866, -0.0501270, 0.0295424, 0.9904844, -0.0170491, -0.0092345, 0.0150436, 0.7521316];
const m3 = (a, b) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return o; };
const s15 = (v) => Math.round(v * 65536) | 0;
const pad4 = (b) => (b.length & 3 ? Buffer.concat([b, Buffer.alloc(4 - (b.length & 3))]) : b);
function tagXYZ(x, y, z) { const b = Buffer.alloc(20); b.write('XYZ ', 0, 'latin1'); b.writeInt32BE(s15(x), 8); b.writeInt32BE(s15(y), 12); b.writeInt32BE(s15(z), 16); return b; }
function tagCurvGamma(g) { const b = Buffer.alloc(14); b.write('curv', 0, 'latin1'); b.writeUInt32BE(1, 8); b.writeUInt16BE(Math.round(g * 256), 12); return b; }
function tagCurvTable(f, n) { const b = Buffer.alloc(12 + 2 * n); b.write('curv', 0, 'latin1'); b.writeUInt32BE(n, 8); for (let i = 0; i < n; i++) b.writeUInt16BE(Math.max(0, Math.min(65535, Math.round(f(i / (n - 1)) * 65535))), 12 + 2 * i); return b; }
function tagDesc(s) {
  const a = Buffer.from(s + '\0', 'latin1'), b = Buffer.alloc(12 + a.length + 4 + 4 + 2 + 1 + 67);
  b.write('desc', 0, 'latin1'); b.writeUInt32BE(a.length, 8); a.copy(b, 12);
  return b;
}
function tagText(s) { const a = Buffer.from(s + '\0', 'latin1'), b = Buffer.alloc(8 + a.length); b.write('text', 0, 'latin1'); a.copy(b, 8); return b; }
const sdec = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
function makeIcc(space) {
  const S = RD.OUTS[space] || RD.OUTS.srgb, d50 = space === 'prophoto';

  const M = m3(BRAD, S.toXYZ65);
  const wt = d50 ? [0.9642, 1, 0.8249] : [0.95047, 1, 1.08883];
  const trc = space === 'adobe' ? tagCurvGamma(RD.ADOBE_G) : space === 'prophoto' ? tagCurvGamma(RD.PRO_GAM) : tagCurvTable(sdec, 1024);
  const tags = [
    ['desc', tagDesc(SPACES[space].desc)], ['cprt', tagText('No copyright, use freely')], ['wtpt', tagXYZ(wt[0], wt[1], wt[2])],
    ['rXYZ', tagXYZ(M[0], M[3], M[6])], ['gXYZ', tagXYZ(M[1], M[4], M[7])], ['bXYZ', tagXYZ(M[2], M[5], M[8])],
    ['rTRC', trc], ['gTRC', trc], ['bTRC', trc],
  ];

  const blobs = [], offs = new Map(); let at = 128 + 4 + 12 * tags.length;
  const table = Buffer.alloc(4 + 12 * tags.length); table.writeUInt32BE(tags.length, 0);
  tags.forEach(([sig, data], i) => {
    let o = offs.get(data);
    if (o == null) { o = at; offs.set(data, o); const p = pad4(data); blobs.push(p); at += p.length; }
    table.write(sig, 4 + 12 * i, 'latin1'); table.writeUInt32BE(o, 8 + 12 * i); table.writeUInt32BE(data.length, 12 + 12 * i);
  });
  const head = Buffer.alloc(128), now = new Date();
  head.writeUInt32BE(at, 0); head.writeUInt32BE(0x02100000, 8); head.write('mntr', 12, 'latin1'); head.write('RGB ', 16, 'latin1'); head.write('XYZ ', 20, 'latin1');
  [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds()].forEach((v, i) => head.writeUInt16BE(v, 24 + 2 * i));
  head.write('acsp', 36, 'latin1'); head.write('MSFT', 40, 'latin1');
  head.writeInt32BE(s15(0.9642), 68); head.writeInt32BE(s15(1), 72); head.writeInt32BE(s15(0.8249), 76);
  return Buffer.concat([head, table].concat(blobs));
}


function jpegWithIcc(buf, icc) {
  if (!icc || icc.length > 65519 - 16 || buf[0] !== 0xFF || buf[1] !== 0xD8) return buf;
  let off = 2, insertAt = 2;
  while (off + 4 <= buf.length && buf[off] === 0xFF) {
    const m = buf[off + 1];
    if (m === 0xDA || m === 0xD9 || (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC)) break;
    const len = buf.readUInt16BE(off + 2);
    if (m === 0xE2 && buf.toString('latin1', off + 4, off + 15) === 'ICC_PROFILE') return buf;
    if (m === 0xE0 || m === 0xE1) insertAt = off + 2 + len;
    off += 2 + len;
  }
  const h = Buffer.from([0xFF, 0xE2, 0, 0]); h.writeUInt16BE(2 + 14 + icc.length, 2);
  return Buffer.concat([buf.subarray(0, insertAt), h, Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1]), icc, buf.subarray(insertAt)]);
}


function normOut(o, fmt) {
  o = o && typeof o === 'object' ? o : {};
  const space = SPACES[o.space] ? o.space : 'srgb';
  const bits = fmt === 'jpg' ? 8 : Number(o.bits) === 8 ? 8 : 16;
  return { space, bits };
}

module.exports = { SPACES, profileOf, makeIcc, jpegWithIcc, normOut };
