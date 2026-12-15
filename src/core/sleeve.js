const { BrowserWindow, ipcMain, screen } = require('electron');
const ctx = require('./ctx');
const cardVisibility = require('./card-visibility');
ctx.fitSleeveLabels = () => {
  const win=ctx.getHubWin(),sleeve=ctx.config.sleeve;
  if(!win||win.isDestroyed()||sleeve.folded)return;
  const bounds=win.getBounds(),zoom=win.webContents.getZoomFactor();
  const vertical=sleeve.orientation==='vertical';
  const prev=sleeve.labelFit;
  const cross=vertical?bounds.width:bounds.height;
  const preferred=prev && prev.vertical===vertical && prev.size===cross && Math.abs(prev.zoom-zoom)<.001 &&
    Number.isFinite(prev.base) && prev.base>0 ? prev.base : cross;
  const [width,height]=ctx.limitSleeveSize(vertical?preferred:bounds.width,vertical?bounds.height:preferred,zoom);
  const nextCross=vertical?width:height;
  if(nextCross>preferred)sleeve.labelFit={vertical,zoom,size:nextCross,base:preferred};
  else delete sleeve.labelFit;
  if(width===bounds.width&&height===bounds.height)return;
  const area=screen.getDisplayMatching(bounds).workArea;
  const next={x:Math.round(Math.max(area.x,Math.min(bounds.x,area.x+area.width-width))),y:Math.round(Math.max(area.y,Math.min(bounds.y,area.y+area.height-height))),width,height};
  const dock=sleeve.dock,target=dock&&ctx.sleeveDockAreas?.()?.[dock.edge];
  if(target)Object.assign(next,require('./sleeve-dock-geometry').position(next,target,dock.edge,dock.offset,12*zoom));
  next.x=Math.round(next.x);next.y=Math.round(next.y);
  win._sgBusy=true;
  try {
    win._authSize=[width,height];win.setBounds(next);win._authSize=win.getSize();
    ctx.config.hubSize=win.getSize();ctx.config.hubPos=win.getPosition();sleeve.expanded=win.getBounds();
    win.webContents.send('sleeve-state',sleeve);ctx.saveConfig();
  } finally {win._sgBusy=false;}
};
ipcMain.on('sleeve-return', event => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && win._cardId) ctx.returnCardToSleeve(win._cardId);
});
ipcMain.on('sleeve-select', (_event, id, key) => {
  if (!ctx.modById[id] || typeof key !== 'string' || key.length > 512) return;
  const selected = ctx.config.sleeve.selected || (ctx.config.sleeve.selected = {});
  selected[id] = key;
  ctx.saveConfig();
});

ipcMain.handle('sleeve-order', (_event, order) => {
  const ids = new Set(ctx.MODULES.filter(m => !m.hidden && !m.disabled).map(m => m.id));
  ctx.config.sleeve.order = [...new Set(Array.isArray(order) ? order : [])].filter(id => ids.has(id));
  ctx.saveConfig();
  return ctx.config.sleeve.order;
});

ipcMain.handle('sleeve-orientation', event => {
  const win=ctx.getHubWin(), sleeve=ctx.config.sleeve;
  if(!win||win.isDestroyed()||event.sender!==win.webContents||sleeve.folded)return {ok:false};
  const bounds=win.getBounds(),zoom=win.webContents.getZoomFactor();
  sleeve.orientation=sleeve.orientation==='vertical'?'horizontal':'vertical';
  const [width,height]=ctx.limitSleeveSize(bounds.height,bounds.width,zoom);
  const area=screen.getDisplayMatching(bounds).workArea;
  let next={x:Math.round(Math.max(area.x,Math.min(bounds.x,area.x+area.width-width))),y:Math.round(Math.max(area.y,Math.min(bounds.y,area.y+area.height-height))),width,height};
  const dock=sleeve.dock, target=dock&&ctx.sleeveDockAreas?.()?.[dock.edge];
  if(target)Object.assign(next,require('./sleeve-dock-geometry').position(next,target,dock.edge,dock.offset,12*zoom));
  next.x=Math.round(next.x);next.y=Math.round(next.y);
  win._sgBusy=true;
  try {
    win._authSize=[width,height];win.setBounds(next);win._authSize=win.getSize();
    ctx.config.hubSize=win.getSize();ctx.config.hubPos=win.getPosition();sleeve.expanded=win.getBounds();
    win.webContents.send('sleeve-state',sleeve);ctx.saveConfig();
  } finally {win._sgBusy=false;}
  return {ok:true,...sleeve};
});



function settleOnDisplay(win, want, why) {
  try {
    const { screen } = require('electron');
    const got = win.getBounds();
    const dWant = screen.getDisplayMatching(want), dGot = screen.getDisplayMatching(got);
    const off = Math.abs(got.x - want.x) > 2 || Math.abs(got.y - want.y) > 2;
    ctx.dlog?.('[sleeve] ' + why + ' 目标 ' + [want.x, want.y, want.width, want.height].join(',') + '@屏' + dWant.id + ' 实际 ' + [got.x, got.y, got.width, got.height].join(',') + '@屏' + dGot.id);
    if (dWant.id === dGot.id && !off) return;
    win.setBounds(want);
    if (ctx.moveWin) ctx.moveWin(win, want.x, want.y);
    const g2 = win.getBounds();
    if (Math.abs(g2.width - want.width) > 2 || Math.abs(g2.height - want.height) > 2) win.setSize(want.width, want.height);
    const g3 = win.getBounds();
    ctx.olog?.('[sleeve] ⚠ ' + why + '后窗口被系统挪到了别的位置/屏，已放回：' + [got.x, got.y].join(',') + ' → ' + [g3.x, g3.y].join(','), 'warn');
  } catch (e) { ctx.dlog?.('[sleeve] 核对落点失败 ' + e.message); }
}
ctx.settleOnDisplay = settleOnDisplay;

function foldSleeve(anchor) {
  const win = ctx.getHubWin();
  if (!win || win.isDestroyed()) return { ok: false };
  const sleeve = ctx.config.sleeve;
  ctx.hideReferenceDrawer?.();
  const bounds = win.getBounds();
  let next;
  if (!sleeve.folded) {
    sleeve.expanded = bounds;
    const vertical = sleeve.orientation === 'vertical';
    sleeve.foldEdge = sleeve.dock?.edge || (vertical ? 'left' : 'top');
    const [width,height] = require('./sleeve-size').folded(bounds.width,bounds.height,win.webContents.getZoomFactor(),sleeve.orientation);
    next = { ...bounds, width, height };
    sleeve.foldOffset = { x: 0, y: 0 };
    sleeve.capVersion = 2;
    sleeve.folded = true;
  } else {
    const saved = sleeve.expanded || { width: 720, height: 108 };
    const offset = sleeve.foldOffset || { x: 0, y: 0 };
    const [width,height] = ctx.limitSleeveSize(saved.width,saved.height,win.webContents.getZoomFactor());
    next = { x: bounds.x-offset.x, y: bounds.y-offset.y, width, height };
    if (width !== saved.width || height !== saved.height) {
      const zoom = win.webContents.getZoomFactor(), vertical = sleeve.orientation === 'vertical';
      const center = cross => ({ x: cross/zoom/2, y: cross/zoom/2 });
      const before = anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y) ? anchor : center(vertical ? bounds.width : bounds.height);
      const after = center(vertical ? width : height);
      next.x = Math.round(bounds.x+(before.x-after.x)*zoom);
      next.y = Math.round(bounds.y+(before.y-after.y)*zoom);
      const dock = sleeve.dock, area = dock && ctx.sleeveDockAreas?.()?.[dock.edge];
      if (area) dock.offset = dock.edge === 'top' || dock.edge === 'bottom' ? next.x-area.x : next.y-area.y;
    }
    sleeve.folded = false;
  }
  win._sgBusy = true;
  try {
    win.setMinimumSize(sleeve.folded ? 28 : 68, sleeve.folded ? 28 : 68);
    win.setBounds(next);
    settleOnDisplay(win, next, sleeve.folded ? '收起' : '展开');
    win._authSize = win.getSize();
    ctx.config.hubSize = win.getSize();
    ctx.config.hubPos = win.getPosition();
    win.webContents.send('sleeve-state', sleeve);
    ctx.saveConfig();
  } finally { win._sgBusy = false; }
  return { ok: true, ...sleeve };
}
ctx.foldSleeve = foldSleeve;
ipcMain.handle('sleeve-fold', (_event, anchor) => foldSleeve(anchor));

ctx.syncSleeveHomeAnchor = async (point) => {
  const hub = ctx.getHubWin(), ball = ctx.getBallWin();
  if (!hub || hub.isDestroyed() || !ball || ball.isDestroyed() || ctx.isGathered()) return;
  if (!point) {
    let timer;
    try {
      point = await Promise.race([
        hub.webContents.executeJavaScript("(()=>{const r=document.getElementById('sleeveHome')?.getBoundingClientRect(),icon=document.getElementById('sleeveHomeIco')?.getBoundingClientRect();return r?.width?{x:r.x+r.width/2,y:r.y+r.height/2,width:r.width,iconScale:icon?.width/r.width}:null})()"),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); }),
      ]);
    } catch {} finally { clearTimeout(timer); }
  }
  if (hub.isDestroyed() || ball.isDestroyed()) return;
  const bounds = hub.getBounds();
  const zoom = hub.webContents.getZoomFactor();
  const valid = point && Number.isFinite(point.x) && Number.isFinite(point.y);
  const x = valid ? bounds.x + point.x * zoom : bounds.x + bounds.width / 2;
  const y = valid ? bounds.y + point.y * zoom : bounds.y + bounds.height / 2;
  const size = ball.getSize();





  ctx.moveWin(ball, Math.round(x - size[0] / 2), Math.round(y - size[1] / 2), false, { x: Math.round(x), y: Math.round(y) });
  if (valid && Number.isFinite(point.width)) {
    ball._sleeveHomeDiameter = Math.min(point.width * zoom, size[0] - 16, size[1] - 16);
    const iconScale = Number.isFinite(point.iconScale) && point.iconScale > 0 ? point.iconScale : .546;
    ball.webContents.send('ball-fx', { mode: 'home', size: ball._sleeveHomeDiameter, iconScale });
  }
};

ipcMain.on('sleeve-gather', (event, point) => {
  const hub = ctx.getHubWin();
  if (!hub || event.sender !== hub.webContents || ctx.isGathered()) return;
  ctx.ballGatherToggle(point);
});

ipcMain.on('sleeve-open', (_event, id, bring) => {

  if (id === 'lock') {
    ctx.config.locked = !ctx.config.locked;
    ctx.config.layoutLock = ctx.config.locked;
    ctx.saveConfig();
    ctx.broadcast('lock-state', { locked: ctx.config.locked });
    return;
  }

  if (id === 'batchall') {
    ctx.config.gen = ctx.config.gen || {};
    ctx.config.gen.batchAll = ctx.config.gen.batchAll === '1' ? '0' : '1';
    ctx.saveConfig();
    ctx.broadcast('gen-vars', ctx.config.gen);
    return;
  }
  const def = ctx.modById[id];
  if (!def || def.hidden || def.disabled) return;
  let win = ctx.cardWins[id];
  if (win && !win.isDestroyed() && win.isVisible() && !bring && !cardVisibility.recover(win, ctx, screen)) {
    ctx.returnCardToSleeve(id);
    return;
  }
  ctx.cancelReap(id);
  if (!win || win.isDestroyed()) {
    const card = ctx.config.cards[id];
    if (card && card.miniBack) {
      Object.assign(card, card.miniBack, { miniBack: null, miniHome: null });
    } else if (card && card.w <= 100 && card.h <= 100 && def.width > 260) {
      const zoom = Math.max(0.6, (Number(ctx.config.ui.cardScale) || 100) / 100);
      Object.assign(card, { w: Math.round(def.width * zoom), h: Math.round(def.height * zoom), zoom });
    }
    win = ctx.openCard(id, null, true);
  } else {
    ctx.openCard(id, null, true);
    if (win._miniAt) ctx.miniToggle(id, false);
  }
  if (ctx.config.cards[id]) ctx.config.cards[id].open = true;
  ctx.saveConfig();
  ctx.revealForUser('卡套打开 ' + id);
  if (win && !win.isDestroyed()) {
    if (bring) {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const bounds = win.getBounds();
      if (bounds.x < area.x || bounds.y < area.y || bounds.x + bounds.width > area.x + area.width || bounds.y + bounds.height > area.y + area.height) {
        ctx.moveWin(win, Math.round(area.x + Math.max(0, area.width - bounds.width) / 2), Math.round(area.y + Math.max(0, area.height - bounds.height) / 2));
      }
    }
    win.moveTop();
    ctx.raiseSettingsLayer?.();
  }
  ctx.broadcastOpenStates();
});
