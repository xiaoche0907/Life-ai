



'use strict';
const fs = require('fs');
const path = require('path');
const face = require('./face');
const seg = require('./seg');
const ops = require('../split/imgops');
const PE = require('../../renderer/portrait-engine');
const RD = require('../../renderer/raw-develop');
const pool = require('./dev-pool');
const psd16 = require('./psd16');
const outSpace = require('./out-space');
const { PNG } = require('pngjs');
const jpeg = require('jpeg-js');

let models = null;
let cur = null;




const WORK_EDGE = 3072;
const FACE_PROC = 1000;


function ensureProfile(meta) {
  if (!meta || !meta.icc || RD.hasProfile(meta.icc)) return;
  try { const IL = require('../../renderer/icc-lut'); RD.setProfile(meta.icc, IL.flatten(IL.parse(fs.readFileSync(meta.icc)), { id: meta.icc })); }
  catch (e) { meta.icc = ''; }
}



const DSCALE = 1 / 255;

async function dispDevelop(P, src, w, h, field, out) {
  if (P.ident) return src;
  if (!out || out === src || out.length !== w * h * 4) out = pool.sharedArray(Uint8ClampedArray, w * h * 4);
  await pool.develop(P, src, DSCALE, w, h, field, out);
  return out;
}
const hasAlpha = (s) => { for (let i = 3; i < s.length; i += 4) if (s[i] < 255) return true; return false; };

const dispOrig = () => (cur.full && cur.raw.fullSrc ? cur.raw.fullSrc : cur.raw.src8);

function init(a) {
  face.init(a && a.modelDir);
  seg.init(a && a.modelDir);
  try { models = require('../split/models'); models.init(a); } catch (e) { models = null; }
  return { face: face.has(), seg: seg.has(), pose: face.hasPose() };
}


function readRaw(p, w, h, comp) {
  const buf = fs.readFileSync(p), n = w * h;
  if (buf.length < n * comp) throw new Error('图层数据不完整（' + buf.length + '<' + (n * comp) + '）');
  if (comp === 4) return new Uint8ClampedArray(buf.buffer, buf.byteOffset, n * 4);
  const o = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { o[i * 4] = buf[i * comp]; o[i * 4 + 1] = buf[i * comp + 1]; o[i * 4 + 2] = buf[i * comp + 2]; o[i * 4 + 3] = 255; }
  return o;
}

function readU16Shared(p, n) {
  const out = pool.sharedArray(Uint16Array, n), fd = fs.openSync(p, 'r');
  try {
    const b = Buffer.from(out.buffer);
    let off = 0; while (off < b.length) { const k = fs.readSync(fd, b, off, Math.min(256 * 1024 * 1024, b.length - off), off); if (!k) break; off += k; }
    if (off < b.length) throw new Error('原始数据不完整（' + off + '<' + b.length + '）');
  } finally { fs.closeSync(fd); }
  return out;
}
const toShared = (a) => { const s = pool.sharedArray(a.constructor, a.length); s.set(a); return s; };

function cropF3(src, w, x0, y0, cw, ch) { const o = new Float32Array(cw * ch * 3); for (let y = 0; y < ch; y++) o.set(src.subarray(((y0 + y) * w + x0) * 3, ((y0 + y) * w + x0 + cw) * 3), y * cw * 3); return o; }

function writeField(p, f) { const h = Buffer.alloc(8); h.writeUInt32LE(f.w, 0); h.writeUInt32LE(f.h, 4); fs.writeFileSync(p, Buffer.concat([h, Buffer.from(f.d.buffer, f.d.byteOffset, f.d.byteLength)])); }
function readField(p) { const b = fs.readFileSync(p), w = b.readUInt32LE(0), h = b.readUInt32LE(4), d = new Float32Array(w * h); Buffer.from(d.buffer).set(b.subarray(8, 8 + w * h * 4)); return { w, h, d }; }



function reduceArea(src,w,h,tw,th,channels,stride=w,x0=0,y0=0) {
  if(tw===w && th===h && stride===w && !x0 && !y0)return src;
  const fx=w/tw,fy=h/th,len=tw*channels,inv=1/(fx*fy);
  const mid=new Float32Array(len),acc=new Float32Array(len);
  const out=channels===4?new Uint8ClampedArray(th*len):new Float32Array(th*len);
  const indices=[],target=[],weights=[];
  for(let x=0;x<tw;x++){
    const a=x*fx,b=a+fx;
    for(let i=Math.floor(a);i<Math.min(w,Math.ceil(b));i++){
      const wt=Math.min(b,i+1)-Math.max(a,i);
      if(wt>0){indices.push(i*channels);target.push(x*channels);weights.push(wt);}
    }
  }
  let row=-1;
  for(let y=0;y<th;y++){
    const a=y*fy,b=a+fy;
    acc.fill(0);
    for(let j=Math.floor(a);j<Math.min(h,Math.ceil(b));j++){
      const wt=Math.min(b,j+1)-Math.max(a,j); if(wt<=0)continue;
      if(row!==j) {
        row=j;mid.fill(0);
        const p=((j+y0)*stride+x0)*channels;
        if(channels===4){
          for(let k=0;k<indices.length;k++){
            const s=p+indices[k],d=target[k],v=weights[k];
            mid[d]+=src[s]*v;mid[d+1]+=src[s+1]*v;mid[d+2]+=src[s+2]*v;mid[d+3]+=src[s+3]*v;
          }
        }else for(let k=0;k<indices.length;k++)mid[target[k]]+=src[p+indices[k]]*weights[k];
      }
      for(let k=0;k<len;k++)acc[k]+=mid[k]*wt;
    }
    for(let k=0;k<len;k++)out[y*len+k]=channels===4?acc[k]*inv:acc[k]/(fx*fy);
  }
  return out;
}
function shrinkRGBA(src,w,h,tw,th){return reduceArea(src,w,h,tw,th,4);}
function shrinkF(src,w,h,tw,th){return reduceArea(src,w,h,tw,th,1);}
const fitWH = (w, h, long) => { const k = Math.min(1, long / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };

function cropRGBA(src, w, x0, y0, cw, ch) { const o = new Uint8ClampedArray(cw * ch * 4); for (let y = 0; y < ch; y++) o.set(src.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + cw) * 4), y * cw * 4); return o; }
function cropF(src, w, x0, y0, cw, ch) { const o = new Float32Array(cw * ch); for (let y = 0; y < ch; y++) o.set(src.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + cw), y * cw); return o; }

function mapsRGBA(A, D, n, Pm) {
  const mp = new Uint8Array(n * 4), u8 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let i = 0; i < n; i++) { mp[i * 4] = u8(A[i]); mp[i * 4 + 1] = Math.min(255, Math.round(D[i] * 32)); mp[i * 4 + 2] = Pm ? u8(Pm[i]) : 255; mp[i * 4 + 3] = 255; }
  return mp;
}

function encPNG(w, h, rgba) {
  const p={width:w,height:h,data:Buffer.from(rgba.buffer,rgba.byteOffset,w*h*4)};
  return PNG.sync.write(p, { colorType: 6, deflateLevel: 1 });
}

function bil(f, w, h, x, y) {
  x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const i = x | 0, j = y | 0, i1 = i + 1 < w ? i + 1 : i, j1 = j + 1 < h ? j + 1 : j, a = x - i, b = y - j;
  return (f[j * w + i] * (1 - a) + f[j * w + i1] * a) * (1 - b) + (f[j1 * w + i] * (1 - a) + f[j1 * w + i1] * a) * b;
}

function absBox(g,w,h){
  if(g.nz===null)return null;
  let b=g.nz;
  if(!b){
    let x0=w,y0=h,x1=-1,y1=-1;
    for(let y=0;y<h;y++)for(let x=0,i=y*w;x<w;x++,i++)if(Math.abs(g[i])>1e-6){
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=y;
    }
    if(x1<0)return null;
    b=[x0,y0,x1+1,y1+1];
  }
  return [Math.max(0,b[0]-2),Math.max(0,b[1]-2),Math.min(w,b[2]+2),Math.min(h,b[3]+2)];
}


async function personMask(rgba, W, H) {
  if (!models) return null;
  const [sw, sh] = fitWH(W, H, 1536), small = shrinkRGBA(rgba, W, H, sw, sh), n = sw * sh, rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = small[i * 4 + 3] / 255; for (let c = 0; c < 3; c++) rgb[i * 3 + c] = small[i * 4 + c] * a + 255 * (1 - a); }
  try {
    const m = await models.matte(rgb, sw, sh);
    return ops.resize(m, sw, sh, 1, W, H);
  } finally { try { await models.release('biref'); } catch (e) {} }
}

function personBoxOf(P, W, H) {
  if (!P) return null;
  const rows = new Float32Array(H), cols = new Float32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (P[y * W + x] > 0.5) { rows[y]++; cols[x]++; }
  const r = (arr, n, lim) => { let a = -1, b = -1; for (let i = 0; i < n; i++) if (arr[i] > lim) { if (a < 0) a = i; b = i; } return [a, b]; };
  const [y0, y1] = r(rows, H, W * 0.005), [x0, x1] = r(cols, W, H * 0.005);
  return y0 < 0 || x0 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}





function headBoxOf(P, W, H, lm, g) {
  if (!P) return null;
  let top0 = Infinity; for (const i of PE.IDX.oval) top0 = Math.min(top0, lm[i * 2 + 1]);
  const chin = lm[152 * 2 + 1], L = Math.max(4, chin - top0), hw = g.hw, cx = g.c[0];
  const at = (x, y) => P[y * W + x] > 0.5;
  const band = (y) => { for (let x = Math.max(0, Math.round(cx - 0.8 * hw)); x <= Math.min(W - 1, Math.round(cx + 0.8 * hw)); x++) if (at(x, y)) return true; return false; };
  let top = Math.round(top0), miss = 0;
  for (let y = Math.round(top0), lim = Math.max(0, Math.round(top0 - 3 * L)); y >= lim; y--) {
    if (band(y)) { top = y; miss = 0; } else if (++miss > Math.max(2, 0.05 * L)) break;
  }
  let l = cx - hw, r = cx + hw;
  const gapMax = Math.max(2, 0.08 * hw), x0 = Math.max(0, Math.round(cx - 3 * hw)), x1 = Math.min(W - 1, Math.round(cx + 3 * hw));
  for (let y = top; y <= Math.round(g.c[1]); y += Math.max(1, Math.round(L / 60))) {
    let gap = 0, x = Math.round(cx);
    for (; x > x0; x--) { if (at(x, y)) gap = 0; else if (++gap > gapMax) break; }
    l = Math.min(l, x + gap);
    gap = 0; x = Math.round(cx);
    for (; x < x1; x++) { if (at(x, y)) gap = 0; else if (++gap > gapMax) break; }
    r = Math.max(r, x - gap);
  }
  return [l, top, r, chin];
}




async function prep(a) {
  const t0 = Date.now(), workEdge = [2048, 3072, 4096].includes(a.workEdge) ? a.workEdge : WORK_EDGE;
  let full = null, rgba, W, H, raw = null, ana = null;
  if (a.raw) {
    const r = a.raw, u = readU16Shared(r.linPath, r.w * r.h * 3);
    ensureProfile(r.meta);
    [W, H] = fitWH(r.w, r.h, workEdge);
    const lin = toShared(RD.shrink3(u, 1 / 65535, r.w, r.h, W, H)), field = RD.baseField(lin, 1, W, H, r.meta);
    const P0 = RD.prepare(RD.zeroDev(), r.meta), P = RD.prepare(a.dev, r.meta);
    ana = await pool.develop(P0, lin, 1, W, H, field, pool.sharedArray(Uint8ClampedArray, W * H * 4));
    rgba = P.key === P0.key ? ana : await pool.develop(P, lin, 1, W, H, field, pool.sharedArray(Uint8ClampedArray, W * H * 4));
    raw = { meta: r.meta, lin, field, P, devKey: P.key, fullLin: null, fullW: r.fullW, fullH: r.fullH };
  } else if (a.isFull) {
    const src = readRaw(a.rawPath, a.w, a.h, a.comp);
    full = { w: a.w, h: a.h, rgba: src };
    [W, H] = fitWH(a.w, a.h, workEdge);
    rgba = shrinkRGBA(src, a.w, a.h, W, H);
  } else { W = a.w; H = a.h; rgba = readRaw(a.rawPath, W, H, a.comp); }

  if (!a.raw && a.display) {
    const same = !!full && full.rgba === rgba;
    const meta = RD.displayMeta(), src8 = toShared(rgba), field = RD.baseField(src8, DSCALE, W, H, meta), P = RD.prepare(a.dev, meta);
    raw = { meta, src8, field, P, devKey: P.key, fullSrc: null, fullW: full ? full.w : W, fullH: full ? full.h : H, display: true, hasAl: hasAlpha(src8) };
    ana = src8;
    rgba = await dispDevelop(P, src8, W, H, field);
    if (full) { raw.fullSrc = same ? src8 : toShared(full.rgba); full.rgba = same ? rgba : await dispDevelop(P, raw.fullSrc, full.w, full.h, field); }
  }
  ana = ana || rgba;

  const [dw, dh] = fitWH(W, H, 1536), dImg = shrinkRGBA(ana, W, H, dw, dh);
  let found = [], faceErr = '';
  if (face.has()) { try { found = await face.faces(dImg, dw, dh); } catch (e) { faceErr = String((e && e.message) || e); } }
  else faceErr = '没有人脸模型';
  const faces = found.map((f) => {
    const lmN = new Float32Array(f.lm.length);
    for (let i = 0; i < f.lm.length; i += 2) { lmN[i] = f.lm[i] / dw; lmN[i + 1] = f.lm[i + 1] / dh; }
    const lm = PE.scaleLm(lmN, W, H);

    let irisN = null;
    try { irisN = PE.findIris(ana, W, H, lm).map((q) => (q ? [q[0] / W, q[1] / H, q[2] / W] : null)); } catch (e) { irisN = null; }
    return { lmN, lm, g: PE.geom(lm), irisN, score: f.score, box: [f.box[0] / dw, f.box[1] / dh, f.box[2] / dw, f.box[3] / dh] };
  });
  const tFace = Date.now() - t0;

  let person = null, personErr = '', skinSeg = false, personP = null;
  if (seg.has()) {
    try {


      const pyr = face._test.pyramid(dImg, dw, dh);
      const m = await seg.skinMap(pyr, dw, dh, found, true);
      const up = v => dw === W && dh === H ? v : ops.resize(v,dw,dh,1,W,H);
      person = seg.refine(up(m.skin), ana, W, H, PE.faceScale(faces, W, H));
      personP = up(m.person);
      skinSeg = true;
    } catch (e) { personErr = '分割模型出错：' + String((e && e.message) || e); }
    finally { try { await seg.release(); } catch (e) {} }
  }
  if (!skinSeg) { try { person = await personMask(ana, W, H); personP = person; } catch (e) { personErr = String((e && e.message) || e); } }
  const tPerson = Date.now() - t0 - tFace;

  let pose = null;
  if (face.hasPose()) {
    try {
      const pb = personBoxOf(personP, W, H);
      if (pb) {
        const k = dw / W, pts = await face.pose(dImg, dw, dh, pb.map((v) => v * k));
        if (pts) pose = pts.map((p) => [p[0] / dw, p[1] / dh, p[2], (p[3] || 0) / dw]);
      }
    } catch (e) { personErr = (personErr ? personErr + '；' : '') + '人体关键点出错：' + String((e && e.message) || e); }
  }

  for (const f of faces) { const hb = headBoxOf(personP, W, H, f.lm, f.g); f.headN = hb ? [hb[0] / W, hb[1] / H, hb[2] / W, hb[3] / H] : null; }
  const model = PE.skinModel(ana, W, H, faces);
  const skinD = PE.skinDist(ana, W, H, model);
  const allow = PE.allowMask(W, H, faces, person, { skinSeg, rgba: ana });
  const zone = null;

  const nc = { W, H, rgba, faces, skinD, allow, zone, P: personP, person: !!person, skinSeg, pose, full, cache: null, name: a.name || '', token: a.token || null, raw };
  if (!a.noCur) cur = nc;


  if (a.cacheRaw && a.cacheAna) {
    if (raw && raw.display) {
      fs.writeFileSync(a.cacheRaw, Buffer.from(raw.src8.buffer, raw.src8.byteOffset, W * H * 4));
      writeField(a.cacheRaw + '.field', raw.field);
    } else if (raw) {
      const u = new Uint16Array(W * H * 3); for (let i = 0; i < u.length; i++) { const v = raw.lin[i]; u[i] = v <= 0 ? 0 : v >= 1 ? 65535 : v * 65535 + 0.5; }
      fs.writeFileSync(a.cacheRaw, Buffer.from(u.buffer));
      writeField(a.cacheRaw + '.field', raw.field);
    } else fs.writeFileSync(a.cacheRaw, Buffer.from(rgba.buffer, rgba.byteOffset, W * H * 4));
    fs.writeFileSync(a.cacheAna, Buffer.from(anaBytes(allow, skinD, personP, W * H).buffer));
  }


  const [pw, ph] = fitWH(W, H, a.previewMax || 1600);

  const rawPreview = (x0, y0, cw, ch, tw, th, rect, linPath) => {
    const whole = cw === W && ch === H, d = raw.display;
    const s = d ? (whole ? raw.src8 : cropRGBA(raw.src8, W, x0, y0, cw, ch)) : (whole ? raw.lin : cropF3(raw.lin, W, x0, y0, cw, ch));
    const h16 = RD.packHalf(RD.shrink3(s, d ? DSCALE : 1, cw, ch, tw, th), tw, th, raw.field, rect);
    if (linPath) fs.writeFileSync(linPath, Buffer.from(h16.buffer));
    const px = RD.developHalf(raw.P, h16, tw, th, null, rect);
    if (d && raw.hasAl) { const al = shrinkRGBA(s, cw, ch, tw, th); for (let i = 3; i < px.length; i += 4) px[i] = al[i]; }
    return px;
  };
  fs.writeFileSync(a.previewPath, encPNG(pw, ph, raw ? rawPreview(0, 0, W, H, pw, ph, null, a.previewLin) : shrinkRGBA(rgba, W, H, pw, ph)));
  fs.writeFileSync(a.mapsPath, encPNG(pw, ph, mapsRGBA(shrinkF(allow, W, H, pw, ph), shrinkF(skinD, W, H, pw, ph), pw * ph, personP ? shrinkF(personP, W, H, pw, ph) : null)));

  const views = [], vMax = Math.max(1024, Math.min(2048, Math.round((a.previewMax || 1600) * 0.8)));
  if (a.viewPrefix) faces.slice(0, 6).forEach((f, i) => {
    const b = f.box, bw = (b[2] - b[0]) * W, bh = (b[3] - b[1]) * H;
    const side = Math.max(16, Math.round(Math.min(Math.min(W, H), Math.max(bw, bh) * 2.4)));
    const cx = (b[0] + b[2]) / 2 * W, cy = (b[1] + b[3]) / 2 * H + bh * 0.25;
    const x0 = Math.round(Math.max(0, Math.min(W - side, cx - side / 2))), y0 = Math.round(Math.max(0, Math.min(H - side, cy - side / 2)));
    const out = Math.min(side, vMax);
    const preview = a.viewPrefix + i + '.png', maps = a.viewPrefix + i + '_maps.png', lin = raw ? a.viewPrefix + i + '_lin.bin' : null;
    fs.writeFileSync(preview, encPNG(out, out, raw ? rawPreview(x0, y0, side, side, out, out, [x0 / W, y0 / H, side / W, side / H], lin)
      : shrinkRGBA(cropRGBA(rgba, W, x0, y0, side, side), side, side, out, out)));
    const sq = (m) => shrinkF(cropF(m, W, x0, y0, side, side), side, side, out, out);
    fs.writeFileSync(maps, encPNG(out, out, mapsRGBA(sq(allow), sq(skinD), out * out, personP ? sq(personP) : null)));
    views.push({ x0, y0, side, pw: out, ph: out, preview, maps, lin });
  });
  return {
    W, H, pw, ph, views, person: !!person, hasP: !!personP, skinSeg, personErr, faceErr, skinModel: !(model && model.generic), ms: Date.now() - t0, tFace, tPerson,
    fullW: full ? full.w : null, fullH: full ? full.h : null, pose: pose ? pose.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)) : null,
    faces: faces.map((f) => ({ lm: Array.from(f.lmN, (v) => Math.round(v * 1e6) / 1e6), iris: f.irisN, score: f.score, box: f.box, head: f.headN ? f.headN.map((v) => Math.round(v * 1e5) / 1e5) : null })),
    raw: raw ? rawInfo(nc) : null,
  };
}

function rawInfo(c) {
  const r = (c || cur).raw, as = RD.asShotMul(r.meta), tt = RD.ttFromMul(as, r.meta);
  return { meta: r.meta, shot: { temp: Math.round(tt.temp), tint: Math.round(tt.tint * 10) / 10 }, devKey: r.devKey, fullW: r.fullW, fullH: r.fullH, alpha: !!r.hasAl };
}

async function loadFull(a) {
  if (!cur) throw new Error('还没读图');
  if (a.token && cur.token !== a.token) return { ok: false, stale: true };
  cur.full = { w: a.w, h: a.h, rgba: readRaw(a.rawPath, a.w, a.h, a.comp) };
  const r = cur.raw;
  if (r && r.display) {
    r.fullSrc = toShared(cur.full.rgba); r.fullW = a.w; r.fullH = a.h;
    cur.full.rgba = await dispDevelop(r.P, r.fullSrc, a.w, a.h, r.field);
  }
  cur.cache = null;
  return { ok: true };
}

function anaBytes(allow, skinD, P, n) {
  const o = new Uint8Array(n * 3), u8 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  for (let i = 0; i < n; i++) { const j = i * 3; o[j] = u8(allow[i]); o[j + 1] = Math.min(255, Math.round(skinD[i] * 32)); o[j + 2] = P ? u8(P[i]) : 255; }
  return o;
}


async function restore(a) {
  const W = a.W, H = a.H, n = W * H, ana = fs.readFileSync(a.anaPath);
  if (ana.length < n * 3) throw new Error('缓存不完整');
  let rgba, raw = null;
  if (a.raw && a.raw.meta && a.raw.meta.display) {
    const src8 = toShared(readRaw(a.rawPath, W, H, 4)), field = readField(a.rawPath + '.field'), P = RD.prepare(a.dev, a.raw.meta);
    rgba = await dispDevelop(P, src8, W, H, field);
    raw = { meta: a.raw.meta, src8, field, P, devKey: P.key, fullSrc: null, fullW: a.raw.fullW, fullH: a.raw.fullH, display: true, hasAl: hasAlpha(src8) };
  } else if (a.raw) {
    const u = readU16Shared(a.rawPath, n * 3), lin = pool.sharedArray(Float32Array, n * 3);
    for (let i = 0; i < lin.length; i++) lin[i] = u[i] / 65535;
    const field = readField(a.rawPath + '.field');
    ensureProfile(a.raw.meta);
    const P = RD.prepare(a.dev, a.raw.meta);
    rgba = await pool.develop(P, lin, 1, W, H, field, pool.sharedArray(Uint8ClampedArray, n * 4));
    raw = { meta: a.raw.meta, lin, field, P, devKey: P.key, fullLin: null, fullW: a.raw.fullW, fullH: a.raw.fullH };
  } else rgba = readRaw(a.rawPath, W, H, 4);
  const allow = new Float32Array(n), skinD = new Float32Array(n), P = a.hasP ? new Float32Array(n) : null;

  const B = ana.length >= n * 5 ? 5 : 3;
  for (let i = 0; i < n; i++) { const j = i * B; allow[i] = ana[j] / 255; skinD[i] = ana[j + 1] / 32; if (P) P[i] = ana[j + 2] / 255; }
  const faces = (a.faces || []).map((f) => {
    const lmN = Float32Array.from(f.lm), lm = PE.scaleLm(lmN, W, H);
    return { lmN, lm, g: PE.geom(lm), irisN: f.iris || null, score: f.score, box: f.box, headN: f.head || null };
  });
  const zone = null;
  cur = { W, H, rgba, faces, skinD, allow, zone, P, person: !!a.person, skinSeg: !!a.skinSeg, pose: a.pose || null, full: null, cache: null, name: a.name || '', token: a.token || null, raw };
  return { ok: true, raw: raw ? rawInfo() : null };
}


async function loadFullRaw(a) {
  if (!cur || !cur.raw) throw new Error('还没读图');
  if (a.token && cur.token !== a.token) return { ok: false, stale: true };
  const t0 = Date.now(), fullLin = readU16Shared(a.linPath, a.w * a.h * 3);
  if (a.token && cur.token !== a.token) return { ok: false, stale: true };
  const rgba = await pool.develop(cur.raw.P, fullLin, 1 / 65535, a.w, a.h, cur.raw.field, pool.sharedArray(Uint8ClampedArray, a.w * a.h * 4));
  if (a.token && cur.token !== a.token) return { ok: false, stale: true };
  cur.raw.fullLin = fullLin; cur.raw.fullW = a.w; cur.raw.fullH = a.h;
  cur.full = { w: a.w, h: a.h, rgba };
  cur.cache = null;
  return { ok: true, ms: Date.now() - t0, threads: pool.threads() };
}

async function setDev(dev) {
  if (!cur || !cur.raw) return false;
  const r = cur.raw, P = RD.prepare(dev, r.meta);
  if (P.key === r.devKey) return false;
  const t0 = Date.now();
  if (r.display) {
    cur.rgba = await dispDevelop(P, r.src8, cur.W, cur.H, r.field, cur.rgba);
    if (r.fullSrc === r.src8 && cur.full) cur.full.rgba = cur.rgba;
    else if (r.fullSrc && cur.full) cur.full.rgba = await dispDevelop(P, r.fullSrc, cur.full.w, cur.full.h, r.field, cur.full.rgba);
  } else {
    await pool.develop(P, r.lin, 1, cur.W, cur.H, r.field, cur.rgba);
    if (r.fullLin && cur.full) await pool.develop(P, r.fullLin, 1 / 65535, cur.full.w, cur.full.h, r.field, cur.full.rgba);
  }
  r.P = P; r.devKey = P.key; cur.cache = null;
  return Date.now() - t0;
}


async function rawPsd(a) {
  if (!cur || !cur.raw) throw new Error('图层数据已经过期，重新读一次');
  await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const r = cur.raw;
  if (!r.fullLin) throw new Error('原尺寸还没解完');

  const space = a.space && RD.OUTS[a.space] ? a.space : 'srgb', bits = a.bits === 8 ? 8 : 16;
  const P = space === 'srgb' ? r.P : Object.assign({}, r.P, { oSpace: space });
  const t0 = Date.now(), W = r.fullW, H = r.fullH, D = psd16.open(a.out, W, H, { icc: iccFor(space), bits }), STEP = 512, chunk = pool.sharedArray(Uint16Array, W * STEP * 3);
  const c8 = bits === 8 ? new Uint8Array(W * STEP * 3) : null;
  try {
    for (let y = 0; y < H; y += STEP) {
      const y1 = Math.min(H, y + STEP), part = chunk.subarray(0, (y1 - y) * W * 3);
      await pool.develop(P, r.fullLin, 1 / 65535, W, H, r.field, part, { mode: 'rgb16', rows: [y, y1] });
      if (c8) { const o = c8.subarray(0, part.length); for (let i = 0; i < o.length; i++) o[i] = (part[i] + 128) / 257; D.write(y, o); }
      else D.write(y, part);
    }
    D.close();
  } catch (e) { D.abort(); throw e; }
  return { ok: true, w: W, h: H, ms: Date.now() - t0 };
}

function thumb(a) {
  const src = readRaw(a.rawPath, a.w, a.h, a.comp), [tw, th] = fitWH(a.w, a.h, a.max || 160);
  fs.writeFileSync(a.out, encPNG(tw, th, shrinkRGBA(src, a.w, a.h, tw, th)));
  return { w: tw, h: th };
}






function ctxOf(p) {
  p = p || {};
  const q = norm(p), tol = q.ng.tol;
  cur.cache = cur.cache || { st: new Map(), liq: new Map(), liqL: null, rtL: null, s0: null };
  const cc = cur.cache, skeys = {}, keys = {};
  for (const id of PE.MASK_SECS) { skeys[id] = JSON.stringify(PE.strokesOf(q.strokes, id)); keys[id] = tol + '|' + skeys[id]; }
  const live = new Set(Object.values(keys));
  for (const k of [...cc.st.keys()]) if (!live.has(k)) cc.st.delete(k);
  const sec = (id) => {
    const k = keys[id];
    let s = cc.st.get(k);
    if (!s) {
      if (!cc.s0 || cc.s0.tol !== tol) cc.s0 = { tol, S: PE.skinFrom(cur.skinD, cur.allow, tol) };
      const sm = PE.strokeMasks(PE.strokesOf(q.strokes, id), cur.W, cur.H);
      s = { key: k, S: id==='jaw' ? cc.s0.S : PE.applyStrokes(cc.s0.S, sm), sm, rt: new Map(), ng: null, fc: null };
      cc.st.set(k, s);
    }
    return s;
  };
  return { p, q, skeys, sec, cc };
}
const srcFull = () => cur.full || { w: cur.W, h: cur.H, rgba: cur.rgba };

async function jawDepth(a={}) {
  const img=cur;
  if(!img || a.token && a.token!==img.token) return {ok:false,stale:true};
  if(img.zmap===undefined && img.faces.length && models) {
    const [w,h]=fitWH(img.W,img.H,336);
    const raw=shrinkRGBA(img.rgba,img.W,img.H,w,h), rgb=new Float32Array(w*h*3);
    for(let i=0;i<w*h;i++){
      const a=raw[i*4+3]/255;
      for(let j=0;j<3;j++)rgb[3*i+j]=raw[4*i+j]*a+255*(1-a);
    }
    try {
      const z=await models.depth(rgb,w,h,420);
      img.zmap={d:Uint8Array.from(z,v=>Math.round(v*255)),w,h};
    } catch(e) {
      img.zmap=null;
      console.warn('[portrait] jaw depth unavailable',String(e.message||e));
    } finally { await models.release('depth').catch(()=>{}); }
  }
  return {ok:true,zmap:img.zmap||null};
}
function withJaw(G,C) {
  G.zmap=cur.zmap;
  G.guides=PE.strokesOf(C.q.strokes,'jaw');
  return G;
}
function workCtx(s) {
  return { w: cur.W, h: cur.H, rgba: cur.rgba, S: s.S, E: s.sm.any ? s.sm.erase : null, P: cur.P || null, zone: cur.zone, faces: cur.faces.map((f) => ({ lm: f.lm, g: f.g })), F: PE.faceScale(cur.faces, cur.W, cur.H),
    pose: cur.pose ? cur.pose.map((p) => [p[0] * cur.W, p[1] * cur.H, p[2], (p[3] || 0) * cur.W]) : null };
}

function faceCtx(s, i) {
  s.fc = s.fc || {};
  const ck = 'f' + i;
  if (s.fc[ck]) return s.fc[ck];
  const f = cur.faces[i], src = srcFull(), FW = src.w, FH = src.h;
  const lmF = PE.scaleLm(f.lmN, FW, FH), gF = PE.geom(lmF), Ffull = 2 * gF.hw;
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let k = 0; k < lmF.length; k += 2) { bx0 = Math.min(bx0, lmF[k]); bx1 = Math.max(bx1, lmF[k]); by0 = Math.min(by0, lmF[k + 1]); by1 = Math.max(by1, lmF[k + 1]); }


  const extra=Math.max(.92*gF.D,.38*Ffull)+8, B=[bx0-extra,by0-extra,bx1+extra,by1+extra];
  const neck=.9*Math.max(gF.D,Math.abs((lmF[304]-lmF[20])*(-gF.uy)+(lmF[305]-lmF[21])*gF.ux));
  const pad=.06*Ffull+5;
  for(const id of [172,136,150,149,176,148,152,377,400,378,379,365,397]){
    const x=lmF[id*2]-neck*gF.uy,y=lmF[id*2+1]+neck*gF.ux;
    B[0]=Math.min(B[0],x-pad); B[1]=Math.min(B[1],y-pad);
    B[2]=Math.max(B[2],x+pad); B[3]=Math.max(B[3],y+pad);
  }
  const x0 = Math.max(0, Math.floor(B[0])), y0 = Math.max(0, Math.floor(B[1])), x1 = Math.min(FW, Math.ceil(B[2])), y1 = Math.min(FH, Math.ceil(B[3]));
  const cw = x1 - x0, ch = y1 - y0, sp = Math.min(1, FACE_PROC / Math.max(1, Ffull));
  const pw = Math.max(8, Math.round(cw * sp)), ph = Math.max(8, Math.round(ch * sp)), sx = cw / pw, sy = ch / ph;
  cur.cache.facePixels ||= [];
  const rgba=cur.cache.facePixels[i] ||= sp<1?reduceArea(src.rgba,cw,ch,pw,ph,4,FW,x0,y0):cropRGBA(src.rgba,FW,x0,y0,cw,ch);

  const S = new Float32Array(pw * ph), Em = s.sm.any ? new Float32Array(pw * ph) : null, kx = cur.W / FW, ky = cur.H / FH;
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const u = (x0 + (x + 0.5) * sx) * kx - 0.5, v = (y0 + (y + 0.5) * sy) * ky - 0.5;
    S[y * pw + x] = bil(s.S, cur.W, cur.H, u, v);
    if (Em) Em[y * pw + x] = bil(s.sm.erase, cur.W, cur.H, u, v);
  }
  const lm = new Float32Array(lmF.length);
  for (let k = 0; k < lm.length; k += 2) { lm[k] = (lmF[k] - x0) / sx; lm[k + 1] = (lmF[k + 1] - y0) / sy; }
  const g = PE.geom(lm);
  const C = { w: pw, h: ph, rgba, S, E: Em, faces: [{ lm, g }], F: 2 * g.hw, X0: x0, Y0: y0, sx, sy, rect:[x0/FW,y0/FH,cw/FW,ch/FH] };
  s.fc[ck] = C;
  return C;
}


function rtPieces(C, vk) {
  const s = C.sec(PE.rtSec(vk)), ck = PE.rtCacheKey(vk, C.q.mkc);
  if (s.rt.has(ck)) return s.rt.get(ck);
  let v;
  if (PE.rtIsFace(vk)) v = { kind: 'face', per: cur.faces.map((f, i) => { const G = faceCtx(s, i); G.mkc = C.q.mkc; if(PE.rtSec(vk)==='jaw')withJaw(G,C); return PE.rtUnit(G, vk); }) };
  else { const G = workCtx(s); G.mkc = C.q.mkc; v = { kind: 'body', pieces: PE.rtUnit(G, vk) }; }
  if(ck!==vk || PE.RT_MAP[vk]?.col || PE.rtSec(vk)==='jaw') {
    for(const old of s.rt.keys())if(old.split(/[@|]/)[0]===vk)s.rt.delete(old);
  }
  s.rt.set(ck, v);
  return v;
}

function ngFields(C) {
  const s = C.sec('ng'), key = C.q.ng.size;
  const body=C.q.ng.body||C.q.ng.depthB;
  if(s.ng && s.ng.key===key && !(s.ng.fs.stride&&body))return s.ng.fs;
  const F=PE.faceScale(cur.faces,cur.W,cur.H);
  if(!cur.zone && cur.faces.length)cur.zone=PE.faceZone(cur.faces,cur.W,cur.H,F);
  const fs2=PE.ngField(PE.lumaOf(cur.rgba,cur.W*cur.H),s.S,cur.W,cur.H,F,key,body?null:cur.zone);
  s.ng = { key, fs: fs2 };
  return fs2;
}
const ngOn = (ng) => PE.ngIsOn(ng);
function grayOff(C) { return PE.ngGray(ngFields(C), cur.faces.length ? (cur.zone ||= PE.faceZone(cur.faces,cur.W,cur.H,PE.faceScale(cur.faces,cur.W,cur.H))) : null, C.q.ng, cur.W * cur.H); }
function norm(p) {
  p = p || {};
  const rt = PE.normRt(p.rt), ng = PE.normNg(p.ng), tpl = PE.normFace(p.tpl), shape = PE.normShape(p.shape);
  const fps = cur.faces.map((f, i) => (Array.isArray(p.faces) && p.faces[i] ? PE.normFace(p.faces[i]) : tpl));
  return { rt, ng, fps, shape, mkc: PE.normMkc(p.mkc), strokes: PE.normStrokes(p.strokes), cups: PE.normCups(p.cups) };
}
const rtOn = (q) => PE.RT_TERMS.filter((k) => !PE.kZero(PE.rtK(q.rt, k)));
async function precompute(a) {
  if (!cur || (a.token && cur.token !== a.token)) return { ok: false, stale: true };
  const tDev = await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const t0 = Date.now(), C = ctxOf(a.params), q = C.q;
  if (ngOn(q.ng)) ngFields(C);
  for (const k of rtOn(q)) rtPieces(C, k);


  const any = ngOn(q.ng) || rtOn(q).length || liqOn(q) || (cur.raw && !cur.raw.P.ident && cur.raw.display);
  return { ok: true, ms: Date.now() - t0, full: !!cur.full, states: C.cc.st.size, dev: tDev || 0, flat: !!any };
}

async function preflat(a) {
  if (!cur || (a.token && cur.token !== a.token)) return { ok: false, stale: true };
  await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const t0 = Date.now(), C = ctxOf(a.params), q = C.q;
  const any = ngOn(q.ng) || rtOn(q).length || liqOn(q) || (cur.raw && !cur.raw.P.ident && cur.raw.display);
  if (!any) return { ok: true, flat: false, ms: 0 };
  const hit = !!(C.cc.flat && C.cc.flat.key === flatKeyOf(C));
  flatCached(C);
  return { ok: true, flat: true, hit, ms: Date.now() - t0 };
}




function deltaBufs(C) {
  const q = C.q, bufs = [], src = srcFull(), FW = src.w, FH = src.h, on = rtOn(q);
  const faceKeys = on.filter((k) => PE.rtIsFace(k)), bodyKeys = on.filter((k) => !PE.rtIsFace(k));
  cur.faces.forEach((f, i) => {
    if (!faceKeys.length) return;
    const G=faceCtx(C.sec(PE.rtSec(faceKeys[0])),i),skin=[],all=[];
    for(const k of faceKeys){
      const ps=rtPieces(C,k).per[i];if(!ps?.length)continue;
      const gain=PE.rtK(q.rt,k);
      if(PE.detail.skinKeys.includes(k))skin.push([k,ps,gain]);else all.push([ps,gain]);
    }
    if(skin.length===1)all.push([skin[0][1],skin[0][2]]);
    else if(skin.length)all.push([PE.detail.combineSkin(skin),1]);
    if(!all.length)return;
    let x0=G.w,y0=G.h,x1=0,y1=0;
    for(const [ps] of all)for(const p of ps){
      x0=Math.min(x0,p.x0);y0=Math.min(y0,p.y0);x1=Math.max(x1,p.x0+p.w);y1=Math.max(y1,p.y0+p.h);
    }
    x0=Math.max(0,x0-1);y0=Math.max(0,y0-1);
    const w=Math.min(G.w,x1+1)-x0,h=Math.min(G.h,y1+1)-y0,d=new Float32Array(w*h*3);
    for(const [ps,gain] of all)PE.addPieces(d,w,ps.map(p=>({...p,x0:p.x0-x0,y0:p.y0-y0})),gain);
    bufs.push({X0:G.X0+x0*G.sx,Y0:G.Y0+y0*G.sy,sx:G.sx,sy:G.sy,w,h,d});
  });
  if (bodyKeys.length) {
    let box = null; const all = [];
    for (const k of bodyKeys) for (const pc of rtPieces(C, k).pieces) { all.push([k, pc]); box = !box ? [pc.x0, pc.y0, pc.x0 + pc.w, pc.y0 + pc.h] : [Math.min(box[0], pc.x0), Math.min(box[1], pc.y0), Math.max(box[2], pc.x0 + pc.w), Math.max(box[3], pc.y0 + pc.h)]; }
    if (box) {
      const bw = box[2] - box[0], bh = box[3] - box[1], d = new Float32Array(bw * bh * 3);
      for (const [k, pc] of all) PE.addPieces(d, bw, [{ x0: pc.x0 - box[0], y0: pc.y0 - box[1], w: pc.w, h: pc.h, d: pc.d, s: pc.s }], PE.rtK(q.rt, k));
      const kx = FW / cur.W, ky = FH / cur.H;
      bufs.push({ X0: box[0] * kx, Y0: box[1] * ky, sx: kx, sy: ky, w: bw, h: bh, d });
    }
  }
  return bufs;
}

function deltaAt(bufs, X, Y, o) {
  o[0] = o[1] = o[2] = 0;
  for (const b of bufs) {
    let u = (X + 0.5 - b.X0) / b.sx - 0.5, v = (Y + 0.5 - b.Y0) / b.sy - 0.5;
    if (u < -0.5 || v < -0.5 || u > b.w - 0.5 || v > b.h - 0.5) continue;
    u = u < 0 ? 0 : u > b.w - 1 ? b.w - 1 : u; v = v < 0 ? 0 : v > b.h - 1 ? b.h - 1 : v;
    const i = u | 0, j = v | 0, i1 = i + 1 < b.w ? i + 1 : i, j1 = j + 1 < b.h ? j + 1 : j, a = u - i, c = v - j, d = b.d, w = b.w;
    const k00 = (j * w + i) * 3, k10 = (j * w + i1) * 3, k01 = (j1 * w + i) * 3, k11 = (j1 * w + i1) * 3;
    const w00 = (1 - a) * (1 - c), w10 = a * (1 - c), w01 = (1 - a) * c, w11 = a * c;
    for (let ch = 0; ch < 3; ch++) o[ch] += d[k00 + ch] * w00 + d[k10 + ch] * w10 + d[k01 + ch] * w01 + d[k11 + ch] * w11;
  }
  return o;
}
function bufsBox(bufs, FW, FH) {
  let b = null;
  for (const x of bufs) {
    const bb = [Math.floor(x.X0), Math.floor(x.Y0), Math.ceil(x.X0 + x.w * x.sx), Math.ceil(x.Y0 + x.h * x.sy)];
    b = !b ? bb : [Math.min(b[0], bb[0]), Math.min(b[1], bb[1]), Math.max(b[2], bb[2]), Math.max(b[3], bb[3])];
  }
  return b && [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(FW, b[2]), Math.min(FH, b[3])];
}

function liqMap(C, SW, SH, step) {
  const facesX = cur.faces.map((f) => { const lm = PE.scaleLm(f.lmN, SW, SH); return { lm, g: PE.geom(lm), iris: f.irisN ? f.irisN.map((q) => (q ? [q[0] * SW, q[1] * SH, q[2] * SW] : null)) : null, head: f.headN ? [f.headN[0] * SW, f.headN[1] * SH, f.headN[2] * SW, f.headN[3] * SH] : null }; });
  const poseX = cur.pose ? cur.pose.map((p) => [p[0] * SW, p[1] * SH, p[2], (p[3] || 0) * SW]) : null;

  const cupsN = C.q.cups || (PE.cupsOn(C.q.shape) ? autoCups() : null);
  const prims = PE.liqPrims(facesX, C.q.fps, poseX, C.q.shape, [0, 0, SW, SH], PE.cupsPx(cupsN, [0, 0, 1, 1], SW, SH));
  if (C.q.rt.jawLift || C.q.fps.some(f=>f.jawTight)) prims.push(...PE.detail.jawPrims(withJaw(workCtx(C.sec('jaw')),C),facesX,C.q.fps,C.q.rt));
  if (!prims.length) return null;
  const byGrp = {}; let any = false;
  for (const g of PE.LIQ_SECS) { const s = C.sec(g); if (s.sm.any) { byGrp[g] = { d: s.sm.erase, w: cur.W, h: cur.H }; any = true; } }
  return PE.buildMap(prims, SW, SH, step, any ? { byGrp } : null);
}
const liqKeyOf = (C, SW, SH) => JSON.stringify([C.q.fps, C.q.shape, C.q.cups, C.q.rt.jawLift, !!cur.zmap]) + '|' + PE.LIQ_SECS.map((g) => C.skeys[g]).join('#') + '|' + SW + 'x' + SH;

function autoCups() {
  if (!cur) return null;
  if (cur.cupsAuto === undefined) {
    const W = cur.W, H = cur.H, poseX = cur.pose ? cur.pose.map((p) => [p[0] * W, p[1] * H, p[2], (p[3] || 0) * W]) : null;
    const facesX = cur.faces.map((f) => ({ lm: f.lm, g: f.g }));
    let r = null; try { r = poseX ? PE.bustFind(cur.rgba, W, H, cur.P || null, poseX, facesX) : null; } catch (e) { r = null; }
    cur.cupsAuto = PE.cupsNorm(r, W, H, true);
  }
  return cur.cupsAuto;
}
async function bustFind() {
  if (!cur) throw new Error('还没读图');
  const t0 = Date.now(), cups = autoCups();
  return { ok: true, cups, ms: Date.now() - t0 };
}

function liqCached(C, SW, SH, step) {
  const key = liqKeyOf(C, SW, SH), m0 = C.cc.liq;
  if (m0.has(key)) return m0.get(key);
  const m = liqMap(C, SW, SH, step);


  const suf = '|' + SW + 'x' + SH;
  for (const k of [...m0.keys()]) if (k !== key && k.endsWith(suf)) m0.delete(k);
  m0.set(key, m);
  return m;
}

const fullStep = (FW, FH) => 2;
const workStep = () => 2;
const liqOn = (q) => !!q.rt.jawLift || !PE.shapeIsZero(q.shape) || q.fps.some((f) => !PE.faceIsZero(f));


function liqLayer(C) {
  const src = srcFull(), FW = src.w, FH = src.h, map = liqCached(C, FW, FH, fullStep(FW, FH));
  if (!map) return null;
  const key = liqKeyOf(C, FW, FH);
  if (C.cc.liqL && C.cc.liqL.key === key) return C.cc.liqL;
  const r = PE.warpRGBA(src.rgba, FW, FH, map, true), o = [0, 0];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    PE.mapAt(map, r.x0 + x + 0.5, r.y0 + y + 0.5, o);
    const m = Math.hypot(o[0], o[1]), k = (y * r.w + x) * 4;
    const t = m <= 0.02 ? 0 : m >= 0.15 ? 1 : (m - 0.02) / 0.13;
    r.data[k + 3] = Math.round(r.data[k + 3] * t * t * (3 - 2 * t));
  }
  for (const [x, y] of [[0, 0], [r.w - 1, 0], [0, r.h - 1], [r.w - 1, r.h - 1]]) { const k = (y * r.w + x) * 4; if (r.data[k + 3] < 1) r.data[k + 3] = 1; }
  C.cc.liqL = { key, png: encPNG(r.w, r.h, r.data), box: { x0: r.x0, y0: r.y0, w: r.w, h: r.h }, lambda: map.lambda };
  return C.cc.liqL;
}

function retouchedAt(src, FW, FH, bufs, x, y, tmp, o) {
  PE.sampleCubic(src, FW, FH, x, y, tmp, 0);
  deltaAt(bufs, x, y, o);
  return Math.max(Math.abs(o[0]), Math.abs(o[1]), Math.abs(o[2]));
}



const rtKeyOf = (C, FW, FH) => JSON.stringify(rtOn(C.q).map((k) => [PE.rtCacheKey(k, C.q.mkc), PE.rtK(C.q.rt, k), C.skeys[PE.rtSec(k)]])) + '|' + liqKeyOf(C, FW, FH);
function rtLayer(C, map, bufs) {
  const src = srcFull(), FW = src.w, FH = src.h, on = rtOn(C.q);
  if (!on.length) return null;
  const key = rtKeyOf(C, FW, FH);
  if (C.cc.rtL && C.cc.rtL.key === key) return C.cc.rtL.v;
  bufs = bufs || deltaBufs(C);
  let box = bufsBox(bufs, FW, FH), v = null;

  if (box && map) { const e = Math.ceil(map.maxD) + 2; box = [Math.max(0, box[0] - e), Math.max(0, box[1] - e), Math.min(FW, box[2] + e), Math.min(FH, box[3] + e)]; }
  if (box) {
    const bw = box[2] - box[0], bh = box[3] - box[1], out = new Uint8ClampedArray(bw * bh * 4), tmp = new Float64Array(4), o = [0, 0, 0], mo = [0, 0];
    const mb = map ? map.box : null;
    let x0 = bw, y0 = bh, x1 = -1, y1 = -1;
    for (let y = 0; y < bh; y++) {
      const Y = box[1] + y;
      for (let x = 0; x < bw; x++) {
        const X = box[0] + x, di = (y * bw + x) * 4;
        if (mb && X >= mb[0] && X < mb[2] && Y >= mb[1] && Y < mb[3] && (PE.mapAt(map, X + 0.5, Y + 0.5, mo), Math.abs(mo[0]) + Math.abs(mo[1]) > 0.004)) {
          if (retouchedAt(src.rgba, FW, FH, bufs, X + mo[0], Y + mo[1], tmp, o) < 0.5) continue;
          out[di] = tmp[0] + o[0]; out[di + 1] = tmp[1] + o[1]; out[di + 2] = tmp[2] + o[2]; out[di + 3] = tmp[3];
        } else {
          deltaAt(bufs, X, Y, o);
          if (Math.max(Math.abs(o[0]), Math.abs(o[1]), Math.abs(o[2])) < 0.5) continue;
          const si = (Y * FW + X) * 4;
          out[di] = src.rgba[si] + o[0]; out[di + 1] = src.rgba[si + 1] + o[1]; out[di + 2] = src.rgba[si + 2] + o[2]; out[di + 3] = src.rgba[si + 3];
        }
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 >= 0) {
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, c = cw === bw && ch === bh ? out : new Uint8ClampedArray(cw * ch * 4);
      if (c !== out) for (let y = 0; y < ch; y++) c.set(out.subarray(((y0 + y) * bw + x0) * 4, ((y0 + y) * bw + x0 + cw) * 4), y * cw * 4);
      for (const [x, y] of [[0, 0], [cw - 1, 0], [0, ch - 1], [cw - 1, ch - 1]]) { const k = (y * cw + x) * 4; if (c[k + 3] < 1) c[k + 3] = 1; }
      v = { png: encPNG(cw, ch, c), box: { x0: box[0] + x0, y0: box[1] + y0, w: cw, h: ch } };
    }
  }
  C.cc.rtL = { key, v };
  return v;
}






async function apply(a) {
  if (!cur) throw new Error('图层数据已经过期，重新读一次');
  await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const t0 = Date.now(), C = ctxOf(a.params), q = C.q, src = srcFull(), FW = src.w, FH = src.h;

  const ngS = C.cc.st.get(PE.normNg(q.ng).tol + '|' + C.skeys.ng);
  const hit = { states: C.cc.st.size, ng: !!(ngS && ngS.ng && ngS.ng.key === q.ng.size), liqL: !!(C.cc.liqL && C.cc.liqL.key === liqKeyOf(C, FW, FH)), rtL: !!(C.cc.rtL && C.cc.rtL.key === rtKeyOf(C, FW, FH)), full: !!cur.full };
  const T = { hit };
  const lap = (k, t) => { T[k] = Date.now() - t; };
  let t1 = Date.now();
  const map = liqCached(C, FW, FH, fullStep(FW, FH));
  lap('准备', t1);
  let liq = null, rt = null, gray = false, lambda = 1;
  if (map && a.outLiq) {
    t1 = Date.now();
    const L = liqLayer(C);
    fs.writeFileSync(a.outLiq, L.png);
    liq = L.box;
    lambda = L.lambda;
    lap('液化', t1);
  }
  if (rtOn(q).length && a.outRt) {
    t1 = Date.now();
    const L = rtLayer(C, map);
    if (L) { fs.writeFileSync(a.outRt, L.png); rt = L.box; }
    lap('祛瑕疵', t1);
  }
  if (ngOn(q.ng) && a.outGray) {
    t1 = Date.now();
    const W = cur.W, H = cur.H;
    let g1 = grayOff(C);
    const mp = liqCached(C, W, H, workStep());
    if (mp) g1 = PE.warpScalar(g1, W, H, mp);

    const gb = absBox(g1, W, H);
    if (gb) {
      const gw = gb[2] - gb[0], gh = gb[3] - gb[1], out = new Uint8Array(gw * gh * 3);
      let touched = 0;
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const v = PE.grayOf(g1[(gb[1] + y) * W + gb[0] + x], 1), o = (y * gw + x) * 3; if (v !== 128) touched++; out[o] = out[o + 1] = out[o + 2] = v; }
      if (touched) {
        const pn = new PNG({ width: gw, height: gh, colorType: 2, inputColorType: 2, inputHasAlpha: false });
        pn.data = Buffer.from(out.buffer, out.byteOffset, out.length);
        fs.writeFileSync(a.outGray, PNG.sync.write(pn, { colorType: 2, inputColorType: 2, inputHasAlpha: false, deflateLevel: 1 }));
        gray = { x0: gb[0], y0: gb[1], w: gw, h: gh, ww: W, wh: H };
      }
    }
    lap('中性灰', t1);
  }

  let dev = null;
  if (a.outDev && cur.raw && cur.raw.display && !cur.raw.P.ident) {
    t1 = Date.now();
    const opaque = !hasAlpha(src.rgba);
    let file;
    if (opaque) {
      file = a.outDev + '.psd';
      const D = psd16.open(file, FW, FH, { icc: !!a.srgb }), STEP = 512, rows = new Uint16Array(FW * STEP * 3);
      try {
        for (let y = 0; y < FH; y += STEP) {
          const y1 = Math.min(FH, y + STEP), part = rows.subarray(0, (y1 - y) * FW * 3);
          for (let i = 0, j = y * FW * 4; i < part.length; i += 3, j += 4) { part[i] = src.rgba[j] * 257; part[i + 1] = src.rgba[j + 1] * 257; part[i + 2] = src.rgba[j + 2] * 257; }
          D.write(y, part);
        }
        D.close();
      } catch (e) { D.abort(); throw e; }
    } else {
      file = a.outDev + '.png';
      const out = Uint8ClampedArray.from(src.rgba);
      for (const i of [0, FW - 1, (FH - 1) * FW, FH * FW - 1]) out[i * 4 + 3] = Math.max(1, out[i * 4 + 3]);
      fs.writeFileSync(file, encPNG(FW, FH, out));
    }
    dev = { file, png: !opaque, x0: 0, y0: 0, w: FW, h: FH };
    lap('调色层', t1);
  }
  return { liq, rt, gray, dev, lambda, sw: FW, sh: FH, ms: Date.now() - t0, T };
}



function composite(C) {
  const q = C.q, src = srcFull(), FW = src.w, FH = src.h;
  const map = liqCached(C, FW, FH, fullStep(FW, FH));
  const bufs = deltaBufs(C);
  const out = Uint8ClampedArray.from(src.rgba), tmp = new Float64Array(4), o = [0, 0, 0], mo = [0, 0];
  const box = bufsBox(bufs, FW, FH);
  if (box) for (let Y = box[1]; Y < box[3]; Y++) for (let X = box[0]; X < box[2]; X++) {
    deltaAt(bufs, X, Y, o); const i = (Y * FW + X) * 4;
    out[i] = src.rgba[i] + o[0]; out[i + 1] = src.rgba[i + 1] + o[1]; out[i + 2] = src.rgba[i + 2] + o[2];
  }
  if (map) {
    const mb = map.box, patch = new Uint8ClampedArray((mb[2] - mb[0]) * (mb[3] - mb[1]) * 4), pw = mb[2] - mb[0];
    for (let Y = mb[1]; Y < mb[3]; Y++) for (let X = mb[0]; X < mb[2]; X++) {
      const pi = ((Y - mb[1]) * pw + X - mb[0]) * 4;
      PE.mapAt(map, X + 0.5, Y + 0.5, mo);
      if (Math.abs(mo[0]) + Math.abs(mo[1]) <= 0.004) { const i = (Y * FW + X) * 4; patch[pi] = out[i]; patch[pi + 1] = out[i + 1]; patch[pi + 2] = out[i + 2]; patch[pi + 3] = out[i + 3]; continue; }
      retouchedAt(src.rgba, FW, FH, bufs, X + mo[0], Y + mo[1], tmp, o);
      patch[pi] = tmp[0] + o[0]; patch[pi + 1] = tmp[1] + o[1]; patch[pi + 2] = tmp[2] + o[2]; patch[pi + 3] = tmp[3];
    }
    for (let Y = mb[1]; Y < mb[3]; Y++) out.set(patch.subarray((Y - mb[1]) * pw * 4, (Y - mb[1] + 1) * pw * 4), (Y * FW + mb[0]) * 4);
  }
  let g1 = null;
  if (ngOn(q.ng)) {
    g1 = grayOff(C);
    const mp = liqCached(C, cur.W, cur.H, workStep());
    if (mp) g1 = PE.warpScalar(g1, cur.W, cur.H, mp);
    const kx = cur.W / FW, ky = cur.H / FH;
    const gb = absBox(g1, cur.W, cur.H);
    if (gb) for (let Y = Math.floor(gb[1] / ky); Y < Math.min(FH, Math.ceil(gb[3] / ky)); Y++) for (let X = Math.floor(gb[0] / kx); X < Math.min(FW, Math.ceil(gb[2] / kx)); X++) {
      const v = bil(g1, cur.W, cur.H, (X + 0.5) * kx - 0.5, (Y + 0.5) * ky - 0.5); if (!v) continue;
      let G = 0.5 + v; G = G < 0 ? 0 : G > 1 ? 1 : G;
      const i = (Y * FW + X) * 4;
      for (let c = 0; c < 3; c++) out[i + c] = PE.softLight(out[i + c] / 255, G) * 255;
    }
  }
  return { out, map, bufs, g1, FW, FH };
}


const flatKeyOf = (C) => { const s = srcFull(); return [rtKeyOf(C, s.w, s.h), JSON.stringify(C.q.ng), C.skeys.ng, cur.raw ? cur.raw.devKey : '', s.w + 'x' + s.h].join('|'); };
function flatCached(C) {
  const key = flatKeyOf(C);
  if (C.cc.flat && C.cc.flat.key === key) return C.cc.flat.v;
  C.cc.flat = null;
  const v = composite(C);
  C.cc.flat = { key, v: {out:v.out, FW:v.FW, FH:v.FH, map:v.map} };
  return v;
}





async function outRows(F, space, bits, onRows) {
  const FW = F.FW, FH = F.FH, R = F.out, S = srcFull().rgba, r = cur.raw, STEP = 512;
  if (!r) throw new Error('没有调色数据');
  const P = space === 'srgb' ? r.P : Object.assign({}, r.P, { oSpace: space });
  const src = r.display ? dispOrig() : r.fullLin, scale = r.display ? 1 / 255 : 1 / 65535;
  if (!src) throw new Error(r.display ? '原图不在了' : '原尺寸还没解完');
  const base = pool.sharedArray(Uint16Array, FW * STEP * 3), out8 = bits === 8 ? new Uint8Array(FW * STEP * 3) : null;
  const a = new Float64Array(3), b = new Float64Array(3);
  for (let y = 0; y < FH; y += STEP) {
    const y1 = Math.min(FH, y + STEP), n = (y1 - y) * FW, part = base.subarray(0, n * 3);
    await pool.develop(P, src, scale, FW, FH, r.field, part, { mode: 'rgb16', rows: [y, y1] });
    for (let i = 0, j = y * FW * 4; i < n; i++, j += 4) {
      if (R[j] === S[j] && R[j + 1] === S[j + 1] && R[j + 2] === S[j + 2]) continue;
      if (space === 'srgb') { for (let c = 0; c < 3; c++) { const v = part[i * 3 + c] + (R[j + c] - S[j + c]) * 257; part[i * 3 + c] = v < 0 ? 0 : v > 65535 ? 65535 : v; } continue; }
      RD.srgbTo(space, R[j] / 255, R[j + 1] / 255, R[j + 2] / 255, a, 0); RD.srgbTo(space, S[j] / 255, S[j + 1] / 255, S[j + 2] / 255, b, 0);
      for (let c = 0; c < 3; c++) { const v = part[i * 3 + c] + (a[c] - b[c]) * 65535 + 0.5; part[i * 3 + c] = v < 0 ? 0 : v > 65535 ? 65535 : v; }
    }
    if (out8) { const o = out8.subarray(0, n * 3); for (let i = 0; i < o.length; i++) o[i] = (part[i] + 128) / 257; onRows(y, o); }
    else onRows(y, part);
  }
}
const iccFor = (space, tagSrgb) => (space === 'srgb' ? (tagSrgb === false ? false : undefined) : outSpace.profileOf(space).bytes);


async function flat(a) {
  if (!cur) throw new Error('图层数据已经过期，重新读一次');
  await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const t0 = Date.now(), C = ctxOf(a.params), hit = !!(C.cc.flat && C.cc.flat.key === flatKeyOf(C)), F = flatCached(C), FW = F.FW, FH = F.FH, out = F.out;
  const tC = Date.now() - t0, opaque = !hasAlpha(out);
  let file;
  if (opaque && a.space) {
    file = a.out + '.psd';
    const bits = a.bits === 8 ? 8 : 16, D = psd16.open(file, FW, FH, { icc: iccFor(a.space), bits });
    try { await outRows(F, a.space, bits, (y, rows) => D.write(y, rows)); D.close(); } catch (e) { D.abort(); throw e; }
  } else if (opaque) {

    file = a.out + '.psd';
    const b8 = a.bits === 8, D = psd16.open(file, FW, FH, { icc: !!a.srgb, bits: b8 ? 8 : 16 }), STEP = 512, rows = b8 ? new Uint8Array(FW * STEP * 3) : new Uint16Array(FW * STEP * 3);
    try {
      for (let y = 0; y < FH; y += STEP) {
        const y1 = Math.min(FH, y + STEP), part = rows.subarray(0, (y1 - y) * FW * 3), k = b8 ? 1 : 257;
        for (let i = 0, j = y * FW * 4; i < part.length; i += 3, j += 4) { part[i] = out[j] * k; part[i + 1] = out[j + 1] * k; part[i + 2] = out[j + 2] * k; }
        D.write(y, part);
      }
      D.close();
    } catch (e) { D.abort(); throw e; }
  } else {
    file = a.out + '.png';
    const c = Uint8ClampedArray.from(out);
    for (const i of [0, FW - 1, (FH - 1) * FW, FH * FW - 1]) c[i * 4 + 3] = Math.max(1, c[i * 4 + 3]);
    fs.writeFileSync(file, encPNG(FW, FH, c));
  }
  return { file, png: !opaque, x0: 0, y0: 0, w: FW, h: FH, sw: FW, sh: FH, lambda: F.map ? F.map.lambda : 1, ms: Date.now() - t0, T: { hit, 合成: tC, 写文件: Date.now() - t0 - tC } };
}



async function exportImg(a) {
  if (!cur) throw new Error('图层数据已经过期，重新读一次');
  await setDev(a.params && a.params.dev);
  if (cur && cur.zmap===undefined && PE.detail.jawOn(a.params)) await jawDepth(a);
  const t0 = Date.now(), p = a.params || {}, C = ctxOf(p);
  const F = flatCached(C), { out, FW, FH } = F;

  const space = !a.noIcc && a.space && RD.OUTS[a.space] ? a.space : 'srgb', icc = a.noIcc ? null : outSpace.profileOf(space).bytes, conv = space !== 'srgb' && !!cur.raw;
  if (a.fmt !== 'psd') {
    let px = out;
    if (conv) {
      px = new Uint8ClampedArray(FW * FH * 4);
      await outRows(F, space, 8, (y, rows) => { for (let i = 0, j = y * FW * 4; i < rows.length; i += 3, j += 4) { px[j] = rows[i]; px[j + 1] = rows[i + 1]; px[j + 2] = rows[i + 2]; px[j + 3] = 255; } });
    }
    const enc = jpeg.encode({ data: Buffer.from(px.buffer, px.byteOffset, px.length), width: FW, height: FH }, Math.max(50, Math.min(100, a.quality || 95)));
    fs.writeFileSync(a.outPath + '.part', outSpace.jpegWithIcc(enc.data, icc)); fs.renameSync(a.outPath + '.part', a.outPath);
    return { ok: true, ms: Date.now() - t0, w: FW, h: FH, space };
  }


  const bits = a.bits === 16 ? 16 : 8;
  const D = psd16.open(a.outPath, FW, FH, { icc: a.noIcc ? false : iccFor(space), bits });
  try {
    if (cur.raw) await outRows(F, space, bits, (y, rows) => D.write(y, rows));
    else {
      const STEP = 512, k = bits === 8 ? 1 : 257, rows = bits === 8 ? new Uint8Array(FW * STEP * 3) : new Uint16Array(FW * STEP * 3);
      for (let y = 0; y < FH; y += STEP) {
        const y1 = Math.min(FH, y + STEP), part = rows.subarray(0, (y1 - y) * FW * 3);
        for (let i = 0, j = y * FW * 4; i < part.length; i += 3, j += 4) { part[i] = out[j] * k; part[i + 1] = out[j + 1] * k; part[i + 2] = out[j + 2] * k; }
        D.write(y, part);
      }
    }
    D.close();
  } catch (e) { D.abort(); throw e; }
  return { ok: true, ms: Date.now() - t0, w: FW, h: FH, space, bits, merged: true };
}

function forget() { cur = null; }
async function releaseAll() { try { await face.release(); } catch (e) {} try { if (models) await models.releaseAll(); } catch (e) {} }

module.exports = { init, prep, loadFull, loadFullRaw, restore, thumb, precompute, preflat, apply, flat, exportImg, rawPsd, forget, releaseAll, bustFind, jawDepth, _test: { readRaw, shrinkRGBA, shrinkF, current: () => cur, norm, ctxOf, deltaBufs, composite, setDev } };
