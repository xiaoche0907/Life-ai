





const GLASS_INSET = 12, DECK_STRIP = 24, DECK_STRIP_FULL = 48, DECK_STRIP_MIN = 40;
const stripGap = (z) => Math.max(DECK_STRIP_MIN, DECK_STRIP * z);
const nudgeOf = (z) => Math.max(0, DECK_STRIP_FULL * z - stripGap(z));
const TOL = 3;






function behindOk(prev, next, zf, gapExact) {
  if (!prev || !next) return false;
  if (Math.abs((next.x | 0) - (prev.x | 0)) > 1) return false;
  const dy = prev.y - next.y;
  const exact = Number.isFinite(gapExact) && gapExact > 0 ? gapExact : (Number.isFinite(next.dg) && next.dg > 0 ? next.dg : null);
  if (exact != null) return Math.abs(dy - exact) <= TOL;
  const gap = stripGap(zf);
  return Math.abs(dy - gap) <= TOL || Math.abs(dy - gap - nudgeOf(zf)) <= TOL;
}

function stackGeomOk(sv, cards) {
  const order = ((Array.isArray(sv.order) && sv.order.length) ? sv.order : (sv.members || []));
  if (order.length < 2) return false;
  const cs = order.map((id) => cards && cards[id]);
  if (cs.some((c) => !c || !Number.isFinite(c.x) || !Number.isFinite(c.y))) return false;
  const zf = Number(cs[0].zoom) > 0 ? Number(cs[0].zoom) : 1;
  const g = Number.isFinite(sv.gap) && sv.gap > 0 ? sv.gap : null;
  for (let k = 1; k < cs.length; k++) if (!behindOk(cs[k - 1], cs[k], zf, g)) return false;
  return true;
}

function inferStacks(cards) {
  const list = Object.entries(cards || {})
    .filter(([, c]) => c && c.open !== false && Number.isFinite(c.x) && Number.isFinite(c.y))
    .map(([id, c]) => ({ id, x: c.x, y: c.y, zoom: Number(c.zoom) > 0 ? Number(c.zoom) : 1, dg: Number(c.dg) > 0 ? Number(c.dg) : undefined }))
    .sort((a, b) => b.y - a.y);
  const used = new Set();
  const out = [];
  for (const f of list) {
    if (used.has(f.id)) continue;
    const chain = [f];
    let cur = f;
    for (;;) {
      const nx = list.find((c) => !used.has(c.id) && !chain.includes(c) && behindOk(cur, c, f.zoom));
      if (!nx) break;
      chain.push(nx); cur = nx;
    }
    if (chain.length < 2) continue;
    for (const c of chain) used.add(c.id);
    const order = chain.map((c) => c.id);
    out.push({ members: order.slice(), order, active: order[0], anchor: null, hidden: false });
  }
  return out;
}






function attachedGeom(a, b) {
  if (!a || !b) return false;
  const vis = (c) => { const i = GLASS_INSET * (c.z || 1); return { l: c.x + i, t: c.y + i, r: c.x + c.w - i, b2: c.y + c.h - i }; };
  const A = vis(a), B = vis(b);
  const T = 3 + Math.round(Math.abs(GLASS_INSET * (a.z || 1) - GLASS_INSET * (b.z || 1))) + 1;
  const overlapW = Math.max(0, Math.min(A.r, B.r) - Math.max(A.l, B.l));
  const overlapH = Math.max(0, Math.min(A.b2, B.b2) - Math.max(A.t, B.t));
  if (overlapW > 6 && overlapH > 6) return false;
  const touchX = Math.abs(A.r - B.l) <= T || Math.abs(A.l - B.r) <= T;
  const touchY = Math.abs(A.b2 - B.t) <= T || Math.abs(A.t - B.b2) <= T;
  return (touchX && overlapH > 0) || (touchY && overlapW > 0);
}






function ballKeepMove(b, m, cx, cy, keep, wa) {
  const L = b.x + m, R = b.x + b.width - m, T = b.y + m, B = b.y + b.height - m;
  const dx = Math.max(L - cx, 0, cx - R), dy = Math.max(T - cy, 0, cy - B);
  if (dx * dx + dy * dy >= keep * keep) return null;
  const area = typeof wa === 'function' ? wa() : wa;
  if (!area) return null;
  const far = (v) => (v < 0 ? Math.floor(v) : Math.ceil(v));
  const K = keep + 1;
  const cands = [[cx - K - R, 0], [cx + K - L, 0], [0, cy - K - B], [0, cy + K - T]]
    .map(([ox, oy]) => [far(ox), far(oy)])
    .filter(([ox, oy]) => (ox || oy)
      && b.x + ox + m >= area.x && b.x + b.width + ox - m <= area.x + area.width
      && b.y + oy + m >= area.y && b.y + b.height + oy - m <= area.y + area.height)
    .sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - Math.abs(q[0]) - Math.abs(q[1]));
  if (!cands.length) return null;
  return { x: b.x + cands[0][0], y: b.y + cands[0][1] };
}
module.exports = { inferStacks, stackGeomOk, behindOk, stripGap, nudgeOf, attachedGeom, ballKeepMove, GLASS_INSET };
