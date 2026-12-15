



const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const ctx = require('./ctx');

const PAD = 12, W = 228, ITEM = 40, GAP = 6;
const WIN_W = W + PAD * 2;

function menuHeight() {
  const n = Math.max(1, itemsForMenu().length);
  return ITEM * n + GAP * (n - 1) + PAD * 2;
}

let win = null, ready = false, opened = false, hookedHub = null, reap = null;

const log = (m) => { try { ctx.dlog('[sleeveMenu] ' + m); } catch (e) {} };

function onlyClosed() { return !!(ctx.config && ctx.config.sleeve && ctx.config.sleeve.onlyClosed); }
function isGathered() { try { return !!(ctx.isGathered && ctx.isGathered()); } catch (e) { return false; } }


function itemsForMenu() {
  const base = (ctx.trayMenuSpec ? ctx.trayMenuSpec() : []).map((it) => ({ id: it.id, ico: it.ico, label: it.label, quit: !!it.quit }));
  const out = [];
  for (const it of base) {
    out.push(it);
    if (it.id === 'gather' && !isGathered()) {
      out.push({ id: 'onlyClosed', ico: 'orange', label: '只显示未展开卡牌', toggle: true, on: onlyClosed() });
    }
  }
  return out;
}

function hubAnchor(point) {
  const hub = ctx.getHubWin && ctx.getHubWin();
  if (!hub || hub.isDestroyed()) return null;
  let b;
  try { b = hub.getBounds(); } catch (e) { return null; }
  let zoom = 1;
  try { zoom = hub.webContents.getZoomFactor() || 1; } catch (e) {}
  const r = point && [point.x, point.y, point.width, point.height].every(Number.isFinite) ? point : { x: 0, y: 0, width: b.width / zoom, height: b.height / zoom };
  return {
    x: Math.round(b.x + r.x * zoom), y: Math.round(b.y + r.y * zoom),
    width: Math.round(r.width * zoom), height: Math.round(r.height * zoom),
  };
}


function placeNear(ab) {
  let wa;
  try { wa = screen.getDisplayNearestPoint({ x: Math.round(ab.x + ab.width / 2), y: Math.round(ab.y + ab.height / 2) }).workArea; }
  catch (e) { wa = screen.getPrimaryDisplay().workArea; }
  const gap = 10, WIN_H = menuHeight();
  const right = (wa.x + wa.width) - (ab.x + ab.width), left = ab.x - wa.x;
  let x = (right >= WIN_W + gap || right >= left) ? ab.x + ab.width + gap : ab.x - gap - WIN_W;
  let y = Math.round(ab.y + ab.height / 2 - WIN_H / 2);
  const bar=ctx.getHubWin()?.getBounds();
  if (bar && ctx.config.sleeve.orientation!=='vertical') {
    const below=bar.y+bar.height, above=bar.y-WIN_H;
    if (below+WIN_H<=wa.y+wa.height || above>=wa.y) {
      x=ab.x-12;
      y=below+WIN_H<=wa.y+wa.height ? below : above;
    }
  }
  x = Math.round(Math.max(wa.x, Math.min(x, wa.x + wa.width - WIN_W)));
  y = Math.round(Math.max(wa.y, Math.min(y, wa.y + wa.height - WIN_H)));
  return { x, y, width: WIN_W, height: WIN_H };
}

function sendItems() {
  if (!win || win.isDestroyed() || !ready) return;
  try { win.webContents.send('sleeve-menu-data', { items: itemsForMenu(), width: W }); } catch (e) {}
}

function detachHub() {
  if (!hookedHub || hookedHub.isDestroyed()) { hookedHub = null; return; }
  try { hookedHub.removeListener('hide', close); } catch (e) {}
  try { hookedHub.removeListener('moved', close); } catch (e) {}
  try { hookedHub.removeListener('resize', close); } catch (e) {}
  hookedHub = null;
}

function retire() {
  clearTimeout(reap);
  reap = setTimeout(() => {
    if (!win || win.isDestroyed() || opened) return;
    try { win.destroy(); } catch (e) {}
  }, 20000);
  reap.unref();
}

function present() {
  if (!opened || !ready || !win || win.isDestroyed()) return;
  const w=win;
  try {
    const top=!ctx.cardsTopSuppressed?.();
    if (w.isAlwaysOnTop()!==top) w.setAlwaysOnTop(top,'screen-saver');
    if (!w.isVisible()) w.showInactive();
    if (ctx.win32Owned?.() && ctx.win32RaiseAmongCards) ctx.win32RaiseAmongCards(w);
    else if (!ctx.win32RaiseTop?.(w)) w.moveTop();
  } catch(e) { log('菜单显示失败 '+e.message); }
  clearTimeout(w._showCheck);
  w._showCheck=setTimeout(()=>{
    if (!opened || win!==w || w.isDestroyed() || w.isVisible()) return;
    try { w.showInactive();w.moveTop(); } catch(e) { log('菜单再次显示失败 '+e.message); }
  },90);
  w._showCheck.unref?.();
}
ctx.getSleeveMenuWin=()=>opened && win && !win.isDestroyed() ? win : null;
function ensure() {
  if (win && !win.isDestroyed()) return win;
  ready = false;
  win = new BrowserWindow(ctx.glassWinOpts({ width: WIN_W, height: menuHeight(), show: false, movable: false, minimizable: false, maximizable: false }));
  win._sleeveMenu = true;
  win.setAlwaysOnTop(!ctx.cardsTopSuppressed?.(), 'screen-saver');
  win.webContents.on('did-finish-load', () => {
    ready = true;
    try { win.webContents.setZoomFactor(1); } catch (e) {}
    sendItems();
    present();
  });
  win.on('closed', () => { opened = false; ready = false; win = null; detachHub(); clearTimeout(reap); });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'sleeve-menu.html'));
  return win;
}

function open(point) {
  const ab = hubAnchor(point);
  if (!ab) return;
  const w = ensure();
  if (w.isDestroyed()) return;
  const b = placeNear(ab);
  try {
    if (w.getSize()[0] !== b.width || w.getSize()[1] !== b.height) ctx.forceWindowSize(w, b.width, b.height);
    w.setBounds(b);
  } catch (e) {}
  opened = true;
  clearTimeout(reap);
  const hub = ctx.getHubWin && ctx.getHubWin();
  if (hub && hookedHub !== hub) {
    detachHub();
    hookedHub = hub;
    try { hub.on('hide', close); hub.on('moved', close); hub.on('resize', close); } catch (e) {}
  }
  sendItems();
  present();
}

function close() {
  if (!opened) return;
  opened = false;
  clearTimeout(reap);
  if (win && !win.isDestroyed()) { clearTimeout(win._showCheck); clearInterval(win._oMon); win._oMon = 0; }
  detachHub();
  if (win && !win.isDestroyed()) { try { win.hide(); } catch (e) {} retire(); }
}

function stateToHub() {
  const hub = ctx.getHubWin && ctx.getHubWin();
  if (hub && !hub.isDestroyed()) { try { hub.webContents.send('sleeve-only-closed', onlyClosed()); } catch (e) {} }
}




function watchOutside(w) {
  const nat = ctx.win32?.();
  if (!nat) return;
  clearInterval(w._oMon);
  const handle = String(w.getNativeWindowHandle().readBigUInt64LE(0));
  const down = () => !!((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2) | nat.GetAsyncKeyState(4)) & 0x8000);
  let wasDown = down();
  const timer = setInterval(() => {
    if (!opened || !win || win.isDestroyed() || win !== w) { clearInterval(timer); if (w._oMon === timer) w._oMon = 0; return; }
    const d = down(), pressed = d && !wasDown;
    wasDown = d;
    if (!pressed) return;
    const pt = {};
    if (nat.GetCursorPos(pt) && nat.addr(nat.GetAncestor(nat.WindowFromPoint(pt), 2)) !== handle) close();
  }, 25);
  w._oMon = timer;
  timer.unref?.();
}

ipcMain.on('sleeve-menu', (_e, p) => {
  const isOpen = !!(p && p.open);
  const point = p && p.anchor;
  if (isOpen) {
    ctx.revealForUser?.('侧栏右键菜单');
    open(point);
    if (win && !win.isDestroyed()) watchOutside(win);
  } else if (opened) close();
});

ipcMain.handle('sleeve-menu-items', () => itemsForMenu());

ipcMain.on('sleeve-menu-act', (_e, id) => {
  if (id === 'onlyClosed') {
    if (!ctx.config.sleeve) ctx.config.sleeve = {};
    ctx.config.sleeve.onlyClosed = !onlyClosed();
    try { ctx.saveConfig && ctx.saveConfig(); } catch (e) {}
    stateToHub();
    sendItems();
    log('只显示未展开卡牌 → ' + (onlyClosed() ? '开' : '关'));
    return;
  }
  close();
  const spec = (ctx.trayMenuSpec ? ctx.trayMenuSpec() : []).find((x) => x.id === id);
  if (!spec) return;
  try { spec.act(); } catch (e) {}
});

ctx.sleeveMenuClose = close;
