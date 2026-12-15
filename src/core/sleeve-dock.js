const { app, screen } = require('electron');
const ctx = require('./ctx');
const geometry = require('./sleeve-dock-geometry');
const noSnap = require('./no-snap-cards');
let dragging = false, candidate = null, targetCache = null, readAt = 0, timer = null;
let main = null;
function readAreas(force = false) {
  if (!force && Date.now() - readAt < 350) return targetCache;
  readAt = Date.now(); targetCache = null;
  if (process.platform !== 'win32') return null;
  const native = ctx.win32?.(); if (!native) return null;
  const name = hwnd => { const b = Buffer.alloc(256); const n = native.GetClassNameW(hwnd, b, 128); return b.toString('utf16le', 0, Math.max(0, n) * 2); };
  const rect = hwnd => {
    const r = {}; if (!native.GetWindowRect(hwnd, r)) return null;
    return screen.screenToDipRect(null, { x: r.l, y: r.t, width: r.r - r.l, height: r.b - r.t });
  };
  try {
    if (!main || !native.IsWindow(main)) {
      main = null;
      for (let h = native.GetTopWindow(null), n = 0; h && n < 1200; h = native.GetWindow(h, 2), n++) {
        if (name(h) === 'Photoshop' && !native.GetWindow(h, 4)) { main = h; break; }
      }
    }
    if (!main || !native.IsWindowVisible(main)) return null;
    const bounds = rect(main);
    if (!bounds || bounds.x < -20000 || bounds.y < -20000 || bounds.width < 200 || bounds.height < 150) return null;
    const areas = { bounds, top: null, bottom: null, left: null, right: null };
    let doc = null, barH = 0;
    const appPid = [0]; native.GetWindowThreadProcessId(main, appPid);
    function walk(parent, depth) {
      for (let h = native.GetTopWindow(parent), n = 0; h && n < 150; h = native.GetWindow(h, 2), n++) {
        if (!native.IsWindowVisible(h)) continue;
        const pid = [0]; native.GetWindowThreadProcessId(h, pid); if (pid[0] !== appPid[0]) continue;
        const cls = name(h), r = rect(h); if (!r || r.width < 8 || r.height < 8) continue;
        if (/^OWL\.(Dock|TabPane|TabGroup)$/.test(cls) && r.width >= bounds.width * .4 && r.height >= bounds.height * .5) {
          if (!doc || r.width * r.height > doc.width * doc.height) doc = r;
        }
        if (cls === 'OWL.ControlBar') barH = Math.max(barH, r.height);
        if (/OWL\./.test(cls) && r.width >= bounds.width * .4 && r.height <= 150 && r.y < bounds.y + 180) {
          if (!areas.top || r.y + r.height > areas.top.y + areas.top.height) areas.top = r;
        }
        if (/OWL\.|StatusBar/.test(cls) && r.width >= bounds.width * .4 && r.height <= 100 && r.y > bounds.y + bounds.height - 150) {
          if (!areas.bottom || r.y < areas.bottom.y) areas.bottom = r;
        }
        if (/Tool|Dock|Palette/.test(cls) && r.height > 180 && r.width < bounds.width * .3) {
          if (Math.abs(r.x - bounds.x) < 40 && (!areas.left || r.width < areas.left.width)) areas.left = r;
          if (Math.abs(r.x + r.width - bounds.x - bounds.width) < 40 && (!areas.right || r.width < areas.right.width)) areas.right = r;
        }
        if (depth < 2 && /OWL\./.test(cls)) walk(h, depth + 1);
      }
    }
    walk(main, 0);


    if (doc) {
      const unit = barH > 10 ? barH : 33;
      const tabH = Math.round(unit * 0.8), statusH = Math.round(unit * 0.7);
      areas.doc = doc;
      if (areas.top) areas.top = { x: areas.top.x, y: areas.top.y, width: areas.top.width, height: Math.max(areas.top.height, doc.y + tabH - areas.top.y) };
      else areas.top = { x: doc.x, y: doc.y, width: doc.width, height: tabH };
      if (!areas.bottom) areas.bottom = { x: doc.x, y: doc.y + doc.height - statusH, width: doc.width, height: statusH };
    }
    targetCache = areas;
    return areas;
  } catch (error) { ctx.dlog?.('[sleeve-dock] ' + error.message); return null; }
}
function notify() {
  const hub = ctx.getHubWin?.();
  if (hub && !hub.isDestroyed()) hub.webContents.send('sleeve-state', ctx.config.sleeve);
}
ctx.sleeveDragStart = () => { dragging = true; candidate = null; };
function expandedBounds(bounds) {
  const sleeve = ctx.config.sleeve;
  if (!sleeve?.folded || !sleeve.foldOffset || !sleeve.expanded) return bounds;
  return { ...sleeve.expanded, x: bounds.x - sleeve.foldOffset.x, y: bounds.y - sleeve.foldOffset.y };
}
function fromExpanded(point) {
  const sleeve = ctx.config.sleeve, offset = sleeve?.folded && sleeve.foldOffset;
  return offset ? { ...point, x: point.x + offset.x, y: point.y + offset.y } : point;
}
function foldedAnchor(bounds, edge) {
  const expanded = ctx.config.sleeve.expanded;
  return { ...expanded,
    x: bounds.x - (edge === 'right' ? expanded.width - bounds.width : 0),
    y: bounds.y - (edge === 'bottom' ? expanded.height - bounds.height : 0),
  };
}
ctx.sleeveDragSnap = (bounds) => {
  const areas = readAreas();
  const hub = ctx.getHubWin();
  if (ctx.config.sleeve?.folded && ctx.config.sleeve.expanded) {
    candidate = null;
    if (areas) for (const edge of ['top','bottom','left','right']) {
      const virtual = foldedAnchor(bounds,edge);
      const hit = geometry.nearest(virtual,{[edge]:areas[edge]},12*hub.webContents.getZoomFactor());
      if (hit && (!candidate || hit.distance<candidate.distance)) candidate={...hit,foldX:bounds.x-virtual.x,foldY:bounds.y-virtual.y};
    }
    return candidate ? {...candidate,x:candidate.x+candidate.foldX,y:candidate.y+candidate.foldY} : null;
  }
  candidate = areas ? geometry.nearest(expandedBounds(bounds), areas, 12 * hub.webContents.getZoomFactor()) : null;
  return candidate ? fromExpanded(candidate) : null;
};
ctx.sleeveDragEnd = (moved) => {
  dragging = false;
  if (moved) {
    ctx.config.sleeve.dock = candidate ? { edge: candidate.edge, offset: candidate.offset } : null;
    const s=ctx.config.sleeve, hub=ctx.getHubWin();
    if (s.folded && s.expanded) {
      const b=hub.getBounds();
      s.foldEdge=s.dock?.edge || (s.orientation==='vertical'?'left':'top');
      const virtual = s.dock ? foldedAnchor(b,s.dock.edge) : expandedBounds(b);
      s.foldOffset={x:b.x-virtual.x,y:b.y-virtual.y};
      s.expanded=virtual;
    }
    ctx.saveConfig(); notify();
  }
  candidate = null;
};
ctx.sleeveDockAreas = readAreas;




ctx.cardDragSnap = (win, bounds, inset) => {
  if (noSnap.has(win?._cardId)) return null;
  const areas = readAreas();
  if (!areas) return null;
  return geometry.nearest(bounds, areas, inset || 12, Math.max(14, 18 * ((inset || 12) / 12)));
};
function followCards(areas, cards) {
  if (dragging || ctx.isGathered?.() || ctx.cardGestureActive?.()) return;
  for (const id in cards) {
    const d = cards[id] && cards[id].dock;
    if (!d || !d.edge || noSnap.has(id)) continue;
    const win = ctx.cardWin?.(id);
    if (!win || win.isDestroyed() || !win.isVisible()) continue;
    if (win._dragSt || (win._rz && win._rz.start)) continue;
    if (ctx.cardInStack?.(id)) continue;
    const area = areas[d.edge];
    if (!area) continue;
    const b = win.getBounds();
    const zoom = win.webContents.getZoomFactor() || 1;
    const p = geometry.position(b, area, d.edge, d.offset, 12 * zoom);
    if (Math.abs(b.x - p.x) <= 1 && Math.abs(b.y - p.y) <= 1) continue;
    ctx.moveWin(win, Math.round(p.x), Math.round(p.y));
    cards[id].x = Math.round(p.x); cards[id].y = Math.round(p.y);
  }

  for (const id in cards) {
    const dw = cards[id] && cards[id].dockWith;
    if (!dw || !dw.id || cards[id].dock || noSnap.has(id) || noSnap.has(dw.id)) continue;
    const anchor = cards[dw.id];
    if (!anchor || !anchor.dock) continue;
    const win = ctx.cardWin?.(id), aw = ctx.cardWin?.(dw.id);
    if (!win || win.isDestroyed() || !win.isVisible() || !aw || aw.isDestroyed() || !aw.isVisible()) continue;
    if (win._dragSt || (win._rz && win._rz.start)) continue;
    if (ctx.cardInStack?.(id)) continue;
    const ab = aw.getBounds(), b = win.getBounds();
    const x = ab.x + dw.dx, y = ab.y + dw.dy;
    if (Math.abs(b.x - x) <= 1 && Math.abs(b.y - y) <= 1) continue;
    ctx.moveWin(win, x, y);
    cards[id].x = x; cards[id].y = y;
  }
}
function followSleeve(areas, hub) {
  const dock = ctx.config.sleeve?.dock;
  if (!dock || dragging || !hub || hub.isDestroyed() || hub._rz?.start || ctx.isGathered?.()) return;
  if (!hub.isVisible()) return;
  if (!areas[dock.edge]) return;
  const bounds = hub.getBounds(), p = fromExpanded(geometry.position(expandedBounds(bounds), areas[dock.edge], dock.edge, dock.offset, 12 * hub.webContents.getZoomFactor()));
  if (Math.abs(bounds.x - p.x) <= 1 && Math.abs(bounds.y - p.y) <= 1) return;
  ctx.moveWin(hub, Math.round(p.x), Math.round(p.y));
  ctx.config.hubPos = [Math.round(p.x), Math.round(p.y)];
}
function follow() {
  const hub = ctx.getHubWin?.();
  const cards = ctx.config.cards || {};
  const sleeveDock = !!ctx.config.sleeve?.dock;
  const cardDock = Object.keys(cards).some((id) => cards[id] && cards[id].dock);
  if ((!sleeveDock && !cardDock) || dragging) return;
  const areas = readAreas();
  if (!areas) return;
  if (sleeveDock) followSleeve(areas, hub);
  if (cardDock) followCards(areas, cards);
}
ctx.sleeveDockFollow = follow;
app.whenReady().then(() => { timer = setInterval(follow, 400); timer.unref(); });
app.on('before-quit', () => clearInterval(timer));
