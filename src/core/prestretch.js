



'use strict';
const fs = require('fs');
const { nativeImage } = require('electron');
const { stretchPlan, unstretchSize } = require('./eff-ratio');




function preStretch(b64, ratio, maxEdge, canvas) {
  const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
  if (img.isEmpty()) return null;
  const { width: w, height: h } = img.getSize();
  const plan = stretchPlan(w, h, ratio, maxEdge, canvas);
  if (!plan) return null;
  const out = img.resize({ width: plan.w, height: plan.h, quality: 'best' });
  return { image: out.toJPEG(95).toString('base64'), mime: 'image/jpeg', st: { w, h, tw: plan.w, th: plan.h, axis: plan.axis, pct: plan.pct, r: w / h, canvas: plan.canvas } };
}

function finishStretch(file, st) {
  if (!st || !file) return file;
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error('读不到回图');
  const { width: W, height: H } = img.getSize(), s = unstretchSize(W, H, st.r, st.axis);
  if (s.w === W && s.h === H) return file;
  const sm = img.resize({ width: s.w, height: s.h, quality: 'best' });
  let out = file.replace(/(\.[a-z0-9]+)$/i, '.us$1');
  let buf;
  if (/\.jpe?g$/i.test(file)) buf = sm.toJPEG(95);
  else {


    const bm = sm.toBitmap();
    let opaque = true;
    for (let i = 3; i < bm.length; i += 4) if (bm[i] !== 255) { opaque = false; break; }
    if (opaque) { buf = sm.toJPEG(97); out = file.replace(/(\.[a-z0-9]+)$/i, '.us.jpg'); }
    else buf = sm.toPNG();
  }
  fs.writeFileSync(out, buf);
  return out;
}
module.exports = { preStretch, finishStretch };
