




















const { standardRatios: RATIO_SNAP } = require('../image-options');
function nearestRatio(w, h, ratios = RATIO_SNAP) {
  const t = Math.log(w / h);
  let best = '1:1', bd = Infinity;
  for (const r of ratios) {
    const [a, b] = r.split(':').map(Number);
    const d = Math.abs(Math.log(a / b) - t);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}






function effRatio(ratio, sel, full, ratios) {
  const snap = (box) => {
    if (!box) return null;
    const w = box.right - box.left, h = box.bottom - box.top;
    return (w > 0 && h > 0) ? nearestRatio(w, h, ratios) : null;
  };
  if (full) return snap(sel) || 'Auto';
  if (ratio && ratio !== 'Auto') return ratio;
  return snap(sel) || 'Auto';
}

const UPLOAD_STOPS = [1024, 1568, 2048, 3072, 4096, 6000];
function uploadEdge(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 2048;
  let best = 2048, bd = Infinity;
  for (const s of UPLOAD_STOPS) { const d = Math.abs(s - n); if (d < bd) { bd = d; best = s; } }
  return best;
}








const ratioOf = (ratio) => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(ratio || '')); return m && Number(m[1]) > 0 && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : 0; };
function canvasNear(c, ratio) {
  const R = ratioOf(ratio);
  return !!(R && Array.isArray(c) && c[0] > 0 && c[1] > 0 && Math.abs(Math.log(c[0] / c[1] / R)) < 0.03);
}
function stretchPlan(w, h, ratio, maxEdge, canvas) {
  if (!(w > 0 && h > 0) || !ratio || ratio === 'Auto') return null;
  let R = ratioOf(ratio);
  if (!R) return null;
  const byCanvas = canvasNear(canvas, ratio);
  if (byCanvas) R = canvas[0] / canvas[1];
  const r = w / h, d = Math.log(R / r);
  if (Math.abs(d) < 0.001) return null;
  let tw = w, th = h, axis;
  if (R > r) { tw = Math.round(h * R); axis = 'w'; } else { th = Math.round(w / R); axis = 'h'; }
  const k = maxEdge > 0 ? Math.min(1, maxEdge / Math.max(tw, th)) : 1;
  tw = Math.max(1, Math.round(tw * k)); th = Math.max(1, Math.round(th * k));
  return { w: tw, h: th, axis, pct: +((Math.exp(Math.abs(d)) - 1) * 100).toFixed(1), canvas: byCanvas ? [canvas[0], canvas[1]] : null };
}

function unstretchSize(W, H, r, axis) {
  if (!(W > 0 && H > 0 && r > 0)) return { w: W, h: H };
  return axis === 'h' ? { w: W, h: Math.max(1, Math.round(W / r)) } : { w: Math.max(1, Math.round(H * r)), h: H };
}





const GEMINI_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];


function snapToRatio(ratio, list) {
  const R = String(ratio || '');
  if (!R || R === 'Auto') return R;
  if (!Array.isArray(list) || !list.length) return R;
  if (list.indexOf(R) >= 0) return R;
  const v = ratioOf(R);
  if (!v) return R;
  let best = list[0], bd = Infinity;
  for (const x of list) {
    const xv = ratioOf(x);
    if (!xv) continue;
    const d = Math.abs(Math.log(xv / v));
    if (d < bd) { bd = d; best = x; }
  }
  return best;
}
module.exports = { effRatio, nearestRatio, RATIO_SNAP, UPLOAD_STOPS, uploadEdge, stretchPlan, unstretchSize, canvasNear, GEMINI_RATIOS, snapToRatio, ratioOf };
