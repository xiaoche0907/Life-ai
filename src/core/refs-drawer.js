const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const ctx = require('./ctx');
const geometry = require('./refs-drawer-geometry');
const packDrawer = require('./sleeve-drawer-pack');
let placeFrame=null,openOrder=0;
function placeAll() {
  if(placeFrame)return;
  placeFrame=setImmediate(()=>{
    placeFrame=null;
    const layouts=Object.values(drawers).map(d=>d.layout()).filter(Boolean).sort((a,b)=>a.order-b.order),occupied=[];
    for(const item of layouts){const bounds=packDrawer(item.bounds,occupied,item.area,item.hub,item.zoom);item.apply(bounds);occupied.push(bounds);}
  });
}
function drawer(id, file, count) {
let win = null, owner = null, anchor = null, opened = false, ready = false, reap = null;
let order=0;
function state() {
  if (owner && !owner.isDestroyed() && !owner.webContents.isDestroyed()) owner.webContents.send('refs-drawer-state', { id, open: opened });
}
function retire() {
  clearTimeout(reap);
  reap = setTimeout(() => {
    if (!win || win.isDestroyed() || opened) return;
    if (win._pendingCardTasks) { retire(); return; }
    win.destroy();
  }, 15000);
  reap.unref();
}
function hide() {
  opened = false;
  ctx.refPeekHide?.();
  if (win && !win.isDestroyed()) { win.hide(); retire(); }
  state();
  placeAll();
}
function layout() {
  if (!opened || !win || win.isDestroyed() || !owner || owner.isDestroyed()) return null;
  if (!owner.isVisible() || ctx.config.sleeve.folded || ctx.isGathered?.()) { hide(); return; }
  const bounds = owner.getBounds(), zoom = owner.webContents.getZoomFactor();
  const area=screen.getDisplayMatching(bounds).workArea;
  const b = geometry(bounds, anchor, area, count(), zoom, { tile: Math.max(28, Math.round(Math.min(anchor.width, anchor.height))), edge: ctx.config.sleeve.dock?.edge, orientation:ctx.config.sleeve.orientation, maxSlots: id === 'layout' ? Infinity : 10 });
  return {bounds:b,hub:bounds,area,zoom,order,apply:placed=>place(placed,zoom)};
}
function place(b,zoom) {

  if (win.webContents.getZoomFactor() !== zoom) win.webContents.setZoomFactor(zoom);


  if (win.getSize()[0] !== b.width || win.getSize()[1] !== b.height) ctx.forceWindowSize(win, b.width, b.height);
  const pos=win.getPosition();if(pos[0]!==b.x||pos[1]!==b.y)ctx.moveWin(win, b.x, b.y);
  if (ready) {
    win.webContents.send('refs-drawer-layout', { vertical: b.vertical, side: b.side, tile: b.tile, fontScale: anchor.fontScale || 1, opening: !win.isVisible() });
    if (!win.isVisible()) win.showInactive();
  }
}
function detach() {
  if (owner && !owner.isDestroyed()) {
    owner.removeListener('move', placeAll); owner.removeListener('resize', placeAll);
    owner.removeListener('hide', hide); owner.removeListener('closed', close);
  }
  owner = null;
}
function close() { if (win && !win.isDestroyed()) win.destroy(); }
function ensure(hub) {
  if (win && !win.isDestroyed()) return;
  owner = hub; ready = false;
  win = new BrowserWindow(ctx.glassWinOpts({ parent: hub, show: false, width: 96, height: 96, movable: false, minimizable: false, maximizable: false }));
  win._sleeveDrawer = id;
  win._isViewer = true;
  win.setAlwaysOnTop(!ctx.cardsTopSuppressed?.(), 'screen-saver');
  owner.on('move', placeAll); owner.on('resize', placeAll); owner.on('hide', hide); owner.on('closed', close);
  win.webContents.once('did-finish-load', () => { ready = true; placeAll(); });
  win.on('closed', () => { opened = false; state(); clearTimeout(reap); detach(); win = null; ready = false; placeAll(); });
  win.loadFile(path.join(ctx.SRC, 'renderer', file));
}
function action(event, action, point) {
  const sender = BrowserWindow.fromWebContents(event.sender), hub = ctx.getHubWin();
  if (action === 'refresh' && sender === win) { placeAll(); return; }


  if (action === 'detach' && sender === win) {
    if (!win || win.isDestroyed()) return;
    if (ctx.canLayout && !ctx.canLayout()) return;
    const b = win.getBounds();
    hide();
    let x = b.x, y = b.y;
    try {
      const wa = screen.getDisplayNearestPoint({ x: b.x | 0, y: b.y | 0 }).workArea;
      x = Math.max(wa.x, Math.min(x, wa.x + wa.width - 160));
      y = Math.max(wa.y, Math.min(y, wa.y + wa.height - 90));
    } catch (e) {}
    try { ctx.openCard?.('refs', [x, y], true); } catch (e) { ctx.dlog?.('[refs] 换成卡牌失败：' + ((e && e.message) || e)); }
    try { ctx.dlog?.('[refs] 参考图栏拖出 → 原位变成独立卡牌 (' + x + ',' + y + ')'); } catch (e) {}
    return;
  }
  if (action === 'close' && sender === win) { hide(); return; }
  if (!hub || sender !== hub) return;
  if (action === 'close') { hide(); return; }
  if (!point || ![point.x, point.y, point.width, point.height].every(Number.isFinite)) return;


  anchor = action==='anchor'&&!point.visible&&anchor?{...point,x:anchor.x,y:anchor.y}:point;
  if (action === 'anchor') { placeAll(); return; }
  if (action === 'toggle' && opened) { hide(); return; }
  if (!['toggle', 'open'].includes(action) || !point.visible || ctx.config.sleeve.folded) return;
  ensure(hub); clearTimeout(reap);if(!opened)order=++openOrder;opened = true;placeAll();state();
}
return { id, action, hide, layout, get: () => win };
}
const drawers = {

  anti: drawer('anti', 'anti-drawer.html', () => 2),
  colorcal: drawer('colorcal', 'colorcal-drawer.html', () => 2),
  layout: drawer('layout', 'layout-drawer.html', () => (ctx.config.layouts.custom || []).length + (ctx.config.layouts.default ? 1 : 0)),
};
ipcMain.on('refs-drawer', (event, action, point, id = '') => drawers[id]?.action(event, action, point));
ctx.hideReferenceDrawer = () => Object.values(drawers).forEach(d => d.hide());
ctx.getReferenceDrawer = () => null;
ctx.getSleeveDrawerWindows = () => Object.fromEntries(Object.values(drawers).map(d => ['__drawer_' + d.id, d.get()]));
