










const MIN_Z = 0.45;
const GLASS_INSET = 12;
const DEFAULT_REF = { w: 2560, h: 1330 };


function cardMinW(baseW, minZ) {
  return Math.max(136, Math.round((baseW || 0) * (minZ || MIN_Z)));
}

function refOf(fl) { return (fl && fl.ref) || DEFAULT_REF; }
function factorOf(fl, wa) {
  const ref = refOf(fl);
  return Math.min(wa.width / ref.w, wa.height / ref.h);
}

function scaleHub(fl, wa, S) {
  if (!fl || !fl.hub) return null;
  const hw = Math.round((fl.hub.w || 420) * S), hh = Math.round((fl.hub.h || 480) * S);
  return {
    x: Math.min(Math.max(Math.round(wa.x + fl.hub.x * S), wa.x), wa.x + Math.max(0, wa.width - hw)),
    y: Math.min(Math.max(Math.round(wa.y + fl.hub.y * S), wa.y), wa.y + Math.max(0, wa.height - hh)),
    w: hw, h: hh, zoom: Math.max(MIN_Z, (fl.hub.zoom || 1) * S), open: fl.hub.open !== false,
  };
}


function scaleFactoryV1(fl, wa, modules) {
  const S = factorOf(fl, wa);
  const cards = {};
  for (const [id, c] of Object.entries((fl && fl.cards) || {})) {
    const z = Math.max(MIN_Z, (c.zoom || 1) * S);
    let w = Math.round(c.w * S), h = Math.round(c.h * S);
    if (z > (c.zoom || 1) * S) {
      const d = (modules || []).find((m) => m.id === id);
      if (d) { w = Math.round(d.width * z); h = Math.round(d.height * z); }
    }
    cards[id] = { x: Math.round(wa.x + c.x * S), y: Math.round(wa.y + c.y * S), w, h, zoom: z, open: !!c.open };
  }
  return { hub: scaleHub(fl, wa, S), cards };
}


function visRect(c) {
  const i = GLASS_INSET * (c.zoom || 1);
  return { l: c.x + i, t: c.y + i, r: c.x + c.w - i, b: c.y + c.h - i };
}
function overlapArea(a, b) {
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return (w > 0 && h > 0) ? w * h : 0;
}

const OVERLAP_EPS = 4;


function resolveOverlaps(cards, authored, wa) {
  const ids = Object.keys(cards).filter((id) => cards[id].open && authored[id]);
  const aRect = {};
  for (const id of ids) aRect[id] = visRect(authored[id]);
  const wasOverlap = (p, q) => overlapArea(aRect[p], aRect[q]) > OVERLAP_EPS;
  const S = (wa && wa._S) || 1;
  let moved = 0;
  for (let pass = 0; pass < 60; pass++) {
    let changed = false;
    for (const p of ids) for (const q of ids) {
      if (p >= q) continue;
      const vp = visRect(cards[p]), vq = visRect(cards[q]);
      if (overlapArea(vp, vq) <= OVERLAP_EPS || wasOverlap(p, q)) continue;

      const ap = aRect[p], aq = aRect[q];
      let first = p, second = q, dir = null;
      if (ap.r <= aq.l + 2) dir = 'right';
      else if (aq.r <= ap.l + 2) { first = q; second = p; dir = 'right'; }
      else if (ap.b <= aq.t + 2) dir = 'down';
      else if (aq.b <= ap.t + 2) { first = q; second = p; dir = 'down'; }
      else continue;
      const vf = visRect(cards[first]), vs = visRect(cards[second]);
      const af = aRect[first], as = aRect[second];
      const c = cards[second];
      if (dir === 'right') {
        const gap = Math.max(2, Math.round((as.l - af.r) * S));
        const nx = Math.round(c.x + (vf.r + gap - vs.l));

        if (wa && nx + c.w > wa.x + wa.width) {
          const gapV = 6;
          c.y = Math.round(c.y + (vf.b + gapV - vs.t));
        } else c.x = nx;
      } else {
        const gap = Math.max(2, Math.round((as.t - af.b) * S));
        const ny = Math.round(c.y + (vf.b + gap - vs.t));

        const nx = Math.round(c.x + (vf.r + 6 - vs.l));
        if (wa && ny + c.h > wa.y + wa.height && nx + c.w <= wa.x + wa.width) c.x = nx;
        else c.y = ny;
      }
      moved++; changed = true;
    }
    if (!changed) break;
  }

  if (wa) {
    for (const id of ids) {
      const c = cards[id];
      c.x = Math.min(Math.max(c.x, wa.x), wa.x + Math.max(0, wa.width - c.w));
      c.y = Math.min(Math.max(c.y, wa.y), wa.y + Math.max(0, wa.height - c.h));
    }
  }
  return moved;
}

function scaleFactory(fl, wa, modules) {
  const S = factorOf(fl, wa);
  const cards = {};
  const src = (fl && fl.cards) || {};
  for (const [id, c] of Object.entries(src)) {
    const z0 = (c.zoom || 1) * S;
    const z = Math.max(MIN_Z, z0);
    const k = z / z0;
    let w = c.w * S * k;
    const h = c.h * S * k;
    const d = (modules || []).find((m) => m.id === id);
    if (d) w = Math.max(w, cardMinW(d.width));
    cards[id] = { x: Math.round(wa.x + c.x * S), y: Math.round(wa.y + c.y * S), w: Math.round(w), h: Math.round(h), zoom: z, open: !!c.open };
  }
  if (S < 0.999) resolveOverlaps(cards, src, Object.assign({}, wa, { _S: S }));
  return { hub: scaleHub(fl, wa, S), cards };
}








function scaleSnapshot(data, k, wa) {
  const src = JSON.parse(JSON.stringify(data || {}));
  k = Number(k) > 0 ? Number(k) : 1;
  const cards = src.cards || {};
  const ids = Object.keys(cards).filter((id) => cards[id] && Number.isFinite(cards[id].x) && Number.isFinite(cards[id].y));
  if (!ids.length && !src.hub) return { data: src, k };
  const { cx, cy } = centreOf(src);
  const mx = (x) => Math.round(cx + (x - cx) * k), my = (y) => Math.round(cy + (y - cy) * k);
  const rect = (c) => { const x = mx(c.x), y = my(c.y); c.w = Math.max(1, mx(c.x + (c.w || 0)) - x); c.h = Math.max(1, my(c.y + (c.h || 0)) - y); c.x = x; c.y = y; };
  for (const id of ids) {
    const c = cards[id];
    rect(c);
    if (Number(c.zoom) > 0) c.zoom = Number(c.zoom) * k;
    if (Number.isFinite(c.dg)) c.dg = Math.round(c.dg * k);
    if (c.miniBack && Number(c.miniBack.w) > 0) { rect(c.miniBack); if (Number(c.miniBack.zoom) > 0) c.miniBack.zoom = Number(c.miniBack.zoom) * k; }
  }
  if (src.hub && Number.isFinite(src.hub.x)) { rect(src.hub); if (Number(src.hub.zoom) > 0) src.hub.zoom = Number(src.hub.zoom) * k; }
  if (src.sleeveVersion && src.sleeve) {
    const s = src.sleeve, b = s.expanded;
    if (b) { const c = { x:b.x,y:b.y,w:b.width,h:b.height }; rect(c); s.expanded = { x:c.x,y:c.y,width:c.w,height:c.h }; }
    if (s.foldOffset) s.foldOffset = { x:Math.round(s.foldOffset.x*k), y:Math.round(s.foldOffset.y*k) };
    if (s.dock) s.dock.offset = Math.round(s.dock.offset*k);
  }
  for (const sv of (Array.isArray(src.stacks) ? src.stacks : [])) {
    if (Number.isFinite(sv.visW) && sv.visW > 0) sv.visW = Math.round(sv.visW * k);
    if (Number.isFinite(sv.zoom) && sv.zoom > 0) sv.zoom = sv.zoom * k;
    if (Number.isFinite(sv.gap) && sv.gap > 0) sv.gap = Math.round(sv.gap * k);
    if (sv.anchor && Number.isFinite(sv.anchor.vx)) { sv.anchor.vx = cx + (sv.anchor.vx - cx) * k; sv.anchor.vy = cy + (sv.anchor.vy - cy) * k; }
  }
  if (wa) {
    let a = Infinity, b = Infinity, c2 = -Infinity, d2 = -Infinity;
    const grow = (c) => { a = Math.min(a, c.x); b = Math.min(b, c.y); c2 = Math.max(c2, c.x + c.w); d2 = Math.max(d2, c.y + c.h); };
    for (const id of ids) if (cards[id].open !== false) grow(cards[id]);
    if (src.hub && src.hub.open !== false && Number.isFinite(src.hub.x)) grow(src.hub);
    if (a < Infinity) {
      let dx = 0, dy = 0;
      if (c2 - a <= wa.width) { if (c2 > wa.x + wa.width) dx = wa.x + wa.width - c2; if (a + dx < wa.x) dx = wa.x - a; }
      if (d2 - b <= wa.height) { if (d2 > wa.y + wa.height) dy = wa.y + wa.height - d2; if (b + dy < wa.y) dy = wa.y - b; }
      if (dx || dy) {
        for (const id of ids) { cards[id].x += dx; cards[id].y += dy; if (cards[id].miniBack) { cards[id].miniBack.x += dx; cards[id].miniBack.y += dy; } }
        if (src.hub && Number.isFinite(src.hub.x)) { src.hub.x += dx; src.hub.y += dy; }
        if (src.sleeveVersion && src.sleeve?.expanded) { src.sleeve.expanded.x += dx; src.sleeve.expanded.y += dy; }
        for (const sv of (Array.isArray(src.stacks) ? src.stacks : [])) if (sv.anchor && Number.isFinite(sv.anchor.vx)) { sv.anchor.vx += dx; sv.anchor.vy += dy; }
      }
    }
  }
  return { data: src, k };
}


function centreOf(data) {
  const cards = (data && data.cards) || {};
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (c, w, h) => { if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return; if (c.x < x0) x0 = c.x; if (c.y < y0) y0 = c.y; if (c.x + w > x1) x1 = c.x + w; if (c.y + h > y1) y1 = c.y + h; };
  for (const id of Object.keys(cards)) if (cards[id] && cards[id].open !== false) add(cards[id], cards[id].w || 0, cards[id].h || 0);
  if (data && data.hub && data.hub.open !== false) add(data.hub, data.hub.w || 0, data.hub.h || 0);
  if (!(x0 < Infinity)) return { cx: 0, cy: 0 };
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}


function sameLayout(a, b) {  if (!a || !b || !a.cards || !b.cards) return false;
  const ka = Object.keys(a.cards).sort(), kb = Object.keys(b.cards).sort();
  if (ka.join('|') !== kb.join('|')) return false;
  const near = (p, q) => Math.abs((p || 0) - (q || 0)) <= 1;
  for (const id of ka) {
    const p = a.cards[id], q = b.cards[id];
    if (!near(p.x, q.x) || !near(p.y, q.y) || !near(p.w, q.w) || !near(p.h, q.h)) return false;
    if (Math.abs((p.zoom || 1) - (q.zoom || 1)) > 1e-6 || !!p.open !== !!q.open) return false;
  }
  return true;
}

module.exports = { scaleFactory, scaleFactoryV1, scaleSnapshot, centreOf, resolveOverlaps, sameLayout, cardMinW, visRect, overlapArea, MIN_Z, OVERLAP_EPS };
