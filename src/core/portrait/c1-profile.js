


'use strict';
const fs = require('fs');
const path = require('path');

let dirs = null;

function profileDirs() {
  if (dirs) return dirs;
  dirs = [];

  const roots = process.platform === 'darwin'
    ? ['/Applications']
    : [process.env.ProgramFiles, process.env.ProgramW6432, 'C:\\Program Files'].filter(Boolean);
  for (const root of [...new Set(roots)]) {
    let ents = []; try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) {
      if (!e.isDirectory() || !/^(capture one|phase one)/i.test(e.name)) continue;
      const base = path.join(root, e.name);

      const macSubs = process.platform === 'darwin'
        ? ['Contents/Color Profiles/DSLR', 'Contents/Resources/Color Profiles/DSLR']
        : [];
      for (const sub of macSubs) {
        const d = path.join(base, sub);
        try { if (fs.statSync(d).isDirectory() && !dirs.includes(d)) dirs.push(d); } catch (x) {}
      }
      for (const sub of ['', 'Capture One', ...(() => { try { return fs.readdirSync(base).filter((n) => /^capture one/i.test(n)); } catch (x) { return []; } })()]) {
        const d = path.join(base, sub, 'Color Profiles', 'DSLR');
        try { if (fs.statSync(d).isDirectory() && !dirs.includes(d)) dirs.push(d); } catch (x) {}
      }
    }
  }
  return dirs;
}
let listing = null;
function files() {
  if (listing) return listing;
  listing = [];
  for (const d of profileDirs()) { try { for (const f of fs.readdirSync(d)) if (/\.icm$/i.test(f)) listing.push({ dir: d, f, key: norm(f.replace(/\.icm$/i, '')) }); } catch (e) {} }
  return listing;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[\s_\-.]/g, '');
const ROMAN = { 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

function brandOf(make) {
  const m = String(make || '').toLowerCase();
  if (m.includes('sony')) return 'Sony';
  if (m.includes('canon')) return 'Canon';
  if (m.includes('nikon')) return 'Nikon';
  if (m.includes('fuji')) return 'Fuji';
  if (m.includes('panasonic')) return 'Panasonic';
  if (m.includes('om digital')) return 'OMSystem';
  if (m.includes('olympus')) return 'Olympus';
  if (m.includes('leica')) return 'Leica';
  if (m.includes('hasselblad')) return 'Hasselblad';
  if (m.includes('pentax') || m.includes('ricoh')) return 'Pentax';
  return String(make || '').split(/\s+/)[0];
}

function modelCands(brand, model) {
  const m = String(model || '').trim(), out = new Set([m]);
  if (brand === 'Sony') { out.add(m.replace(/^ILC[EA]-/i, 'A')); out.add(m.replace(/^DSC-/i, '')); out.add(m.replace(/^ZV-/i, 'ZV')); }
  if (brand === 'Canon') {
    out.add(m.replace(/m(\d)$/i, 'Mk$1'));

    const DIG = { II: 2, III: 3, IV: 4, V: 5 }, RM = { 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };
    out.add(m.replace(/\s*Mark\s*(II|III|IV|V)\b/i, (x, r) => 'Mk' + DIG[r.toUpperCase()]));
    out.add(m.replace(/\s*Mark\s*(II|III|IV|V)\b/i, (x, r) => 'Mk' + r.toUpperCase()));
    out.add(m.replace(/\s*Mark\s*(II|III|IV|V)\b/i, (x, r) => String(DIG[r.toUpperCase()])));
    out.add(m.replace(/m(\d)$/i, (x, d) => 'Mk' + (RM[d] || d)));
  }
  if (brand === 'Nikon') { const r = m.replace(/_(\d)$/, (x, d) => ROMAN[d] || d); out.add(r); out.add('Nikon' + r); }
  if (brand === 'Fuji') { out.add(m.replace(/^X-/i, 'X')); }
  return [...out];
}

const cache = new Map();
function profileFor(meta) {
  if (!meta || !meta.model) return '';
  const k = (meta.make || '') + '|' + meta.model;
  if (cache.has(k)) return cache.get(k);
  const brand = brandOf(meta.make), L = files();
  let hit = '';
  for (const mc of modelCands(brand, meta.model)) {
    const base = norm(brand + mc);
    const pick = (suf) => L.find((x) => x.key === base + norm(suf));
    const f = pick('-ProStandard') || pick('-Generic');
    if (f) { hit = path.join(f.dir, f.f); break; }
  }
  cache.set(k, hit);
  return hit;
}

function readProfile(p) {
  const abs = path.resolve(String(p || ''));
  if (!/\.icm$/i.test(abs) || !profileDirs().some((d) => path.dirname(abs).toLowerCase() === path.resolve(d).toLowerCase())) throw new Error('不是本机已装相机软件的配置文件');
  return fs.readFileSync(abs);
}
module.exports = { profileFor, readProfile, profileDirs, _modelCands: modelCands, _brandOf: brandOf };
