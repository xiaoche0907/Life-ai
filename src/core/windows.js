
const { app, BrowserWindow, ipcMain, screen, desktopCapturer, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const { cardMinW } = require('./layout-scale');
const LAYOUT_SCALE = require('./layout-scale');
const { attachedGeom, ballKeepMove } = require('./deck-geo');
const POPUP = require('./popup-keep');
const cardVisibility = require('./card-visibility');
const { flightAreas, sameBounds, frameKey } = require('./gather-motion');

const config = ctx.config;
const MODULES = ctx.MODULES;
const modById = ctx.modById;
const editors = require('./editor-host');
const saveConfig = () => ctx.saveConfig();
const olog = (m, t) => ctx.olog(m, t);

const BALL_WIN = 96;


const BALL_WW = 560, BALL_WH = 460;
const HUB_W = 720, HUB_H = 108;

let ballWin = null;
let hubWin = null;
const cardWins = {};

ctx.psLayerWindows = () => {
  const wins={ ...cardWins, __sleeve:hubWin, ...(ctx.getSleeveDrawerWindows?.() || {}) };
  const menu=ctx.getSleeveMenuWin?.();
  if (menu) wins.__sleeveMenu=menu;
  return wins;
};

function broadcast(channel, payload) {
  if (['gen-tasks', 'gen-vars', 'ui-vars', 'providers-changed'].includes(channel)) {
    if (stagedFlight) cancelStagedFlight();
    if (gatherState) gatherState.refreshShots = true;
  }
  if (channel === 'gen-tasks') return require('./task-feed').send(ctx,payload);
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}



function guardZoomKeys(win) {
  win.webContents.on('before-input-event', (e, input) => {
    if (stagedFlight && input.type === 'keyDown') cancelStagedFlight();
    if (!input.control && !input.meta) return;
    const k = String(input.key || '').toLowerCase();
    if (k === '-' || k === '=' || k === '+' || k === '0' || k === 'add' || k === 'subtract' || k === 'numpadadd' || k === 'numpadsubtract') e.preventDefault();
  });
  win.webContents.on('zoom-changed', (e) => { try { e.preventDefault(); } catch {} });
}




function clampToWork(x, y, w, h) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [0, 0];
  w = Number.isFinite(w) && w > 0 ? w : 1;
  h = Number.isFinite(h) && h > 0 ? h : 1;
  let wa;
  try {
    wa = screen.getDisplayMatching({ x: x | 0, y: y | 0, width: w | 0, height: h | 0 }).workArea;
  } catch { return [x | 0, y | 0]; }

  const nx = Math.min(Math.max(x, wa.x), wa.x + Math.max(0, wa.width - Math.min(w, wa.width)));
  const ny = Math.min(Math.max(y, wa.y), wa.y + Math.max(0, wa.height - Math.min(h, wa.height)));
  return [nx | 0, ny | 0];
}









const MIN_VIS = 48, MIN_VIS_H = 30;
function isReachable(x, y, w, h) {
  w = Number.isFinite(w) && w > 0 ? w : 1;
  h = Number.isFinite(h) && h > 0 ? h : 1;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  let bestW = 0, bestH = 0;
  try {
    for (const d of screen.getAllDisplays()) {
      const wa = d.bounds;
      const ow = Math.min(x + w, wa.x + wa.width) - Math.max(x, wa.x);
      const oh = Math.min(y + h, wa.y + wa.height) - Math.max(y, wa.y);
      if (ow > 0 && oh > 0 && ow * oh > bestW * bestH) { bestW = ow; bestH = oh; }
    }
  } catch (e) { return true; }
  return bestW >= MIN_VIS && bestH >= MIN_VIS_H;
}

function nudgeIntoView(x, y, w, h) {
  let best = null;
  try {
    for (const d of screen.getAllDisplays()) {
      const wa = d.workArea;
      const ow = Math.min(x + w, wa.x + wa.width) - Math.max(x, wa.x);
      const oh = Math.min(y + h, wa.y + wa.height) - Math.max(y, wa.y);
      const area = (ow > 0 && oh > 0) ? ow * oh : 0;
      if (!best || area > best.area) best = { wa, area };
    }
  } catch (e) { return [0, 0]; }
  if (!best) return [0, 0];
  const wa = best.wa;
  const nx = Math.min(Math.max(x, wa.x - w + MIN_VIS + 8), wa.x + wa.width - MIN_VIS - 8);
  const ny = Math.min(Math.max(y, wa.y), wa.y + wa.height - MIN_VIS_H - 8);
  return [(nx - x) | 0, (ny - y) | 0];
}



const PROG_MOVE_MS = 900;

let appQuitting = false;
app.on('before-quit', () => { appQuitting = true; });
function markProgMove(w) {
  if (!w || w.isDestroyed()) return w;
  try { w._progMoveAt = Date.now(); } catch (e) {}
  return w;
}
function isProgMove(w) {
  try { return !!w && (Date.now() - (w._progMoveAt || 0) < PROG_MOVE_MS); } catch (e) { return false; }
}







function recoverAllWindows() {

  if (ballWin && !ballWin.isDestroyed()) {
    const b = ballWin.getBounds();
    let cx0 = b.x + b.width / 2, cy0 = b.y + b.height / 2;
    try {
      const wa = screen.getDisplayMatching(b).workArea;
      const nx0 = Math.min(Math.max(cx0, wa.x + 20), wa.x + wa.width - 20);
      const ny0 = Math.min(Math.max(cy0, wa.y + 20), wa.y + wa.height - 20);
      if (nx0 !== cx0 || ny0 !== cy0) {
        try { ballWin.setPosition((nx0 - BALL_WW / 2) | 0, (ny0 - BALL_WH / 2) | 0); } catch {}
        ballFixSize('跨屏夹回');
        config.ballPos = [(nx0 - BALL_WIN / 2) | 0, (ny0 - BALL_WIN / 2) | 0];
      }
    } catch {}
  }





  const group = [];
  if (hubWin && !hubWin.isDestroyed()) group.push(hubWin);
  for (const id in cardWins) { const w = cardWins[id]; if (w && !w.isDestroyed()) group.push(w); }


  const vis = (w) => { try { return w.isVisible(); } catch (e) { return false; } };
  const unreachable = group.filter((w) => { const b = w.getBounds(); return vis(w) && !isReachable(b.x, b.y, b.width, b.height); });
  for (const w of unreachable) {
    try {
      const b = w.getBounds();
      const [dx, dy] = nudgeIntoView(b.x, b.y, b.width, b.height);
      if (!dx && !dy) continue;
      markProgMove(w);
      moveWin(w, (b.x + dx) | 0, (b.y + dy) | 0);
      ctx.dlog('[recover] 单张挪回 ' + (w._cardId || (w === hubWin ? 'hub' : '?')) + ' (' + b.x + ',' + b.y + ') dx=' + dx + ' dy=' + dy + '（不可达 ' + unreachable.length + '/' + group.length + ' 张）');
    } catch (e) {}
  }
  saveConfig();
}
let displayDebounce = null;
app.whenReady().then(() => {
  const onChange = () => {
    clearTimeout(displayDebounce);
    displayDebounce = setTimeout(() => { recoverAllWindows(); resetFlyPool(); }, 600);
  };
  screen.on('display-removed', onChange);
  screen.on('display-added', onChange);
  screen.on('display-metrics-changed', onChange);
});




function glassWinOpts(extra) {
  return Object.assign({
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true,
    resizable: false, skipTaskbar: true, hasShadow: false, focusable: false,
    webPreferences: {
      preload: path.join(ctx.SRC, 'preload.js'),
      contextIsolation: true, nodeIntegration: false,



      backgroundThrottling: false,
    },
  }, extra);
}

function quietHide(win) {
  try { if (ctx.win32HideKeepContent) { ctx.win32HideKeepContent(win); return; } } catch (e) {}
  try { if (win && !win.isDestroyed()) win.hide(); } catch (e) {}
}






function backToFront(windows) {
  const list = windows.filter(w => w && !w.isDestroyed());
  const rank = list.length > 1 && ctx.win32ZRank?.(list);
  if (rank?.size) list.sort((a, b) => (rank.get(b) ?? -1) - (rank.get(a) ?? -1));
  return list;
}
ctx.cardsBackToFront = backToFront;

function raiseTop(win) {
  try {
    if (!win || win.isDestroyed()) return;
    if (ctx.win32Owned && ctx.win32Owned() && ctx.win32IsCard && ctx.win32IsCard(win)) {
      if (ctx.win32RaiseAmongCards && ctx.win32RaiseAmongCards(win)) return;
      return;
    }
    if (ctx.win32RaiseTop && ctx.win32RaiseTop(win)) return;
    win.moveTop();
  } catch (e) {}
}







let wfCount = 0, wfWindowStart = 0;
ipcMain.on('want-focus', (e, on, source) => {
  let w = BrowserWindow.fromWebContents(e.sender);


  if (!w) {
    try {
      const furl = String((e.senderFrame && e.senderFrame.url) || '');
      const fname = furl.split(/[?#]/)[0].split('/').pop();
      if (fname) {
        for (const c of BrowserWindow.getAllWindows()) {
          if (!c || c.isDestroyed()) continue;
          const cw = c.webContents;
          if (!cw || cw.isDestroyed() || cw === e.sender) { if (cw === e.sender) { w = c; break; } continue; }
          let frames = [];
          try { frames = cw.mainFrame ? (cw.mainFrame.framesInSubtree || []) : []; } catch (e2) { frames = []; }
          let hit = false;
          for (const f of frames) {
            try {
              if (f === cw.mainFrame) continue;
              const u = String((f && f.url) || '').split(/[?#]/)[0].split('/').pop();
              if (u && u === fname) { hit = true; break; }
            } catch (e3) {}
          }
          if (hit) { w = c; break; }
        }
      }
    } catch (e4) {}
  }
  if (!w || w.isDestroyed()) return;
  on = !!on;


  if (on && source === 'hover') {
    if (!w.isVisible() || ctx.cardsBuried?.() || ctx.getInputPop?.()) return;
    const a = w.getBounds();
    for (const other of Object.values(ctx.psLayerWindows())) {
      if (!other || other === w || other.isDestroyed() || !other.isVisible()) continue;
      const b = other.getBounds();
      if (a.x < b.x + b.width && b.x < a.x + a.width &&
          a.y < b.y + b.height && b.y < a.y + a.height) return;
    }
  }
  if (!on && !w._wantFocusOn) return;

  const now = Date.now();
  if (now - wfWindowStart > 1000) { wfWindowStart = now; wfCount = 0; }
  if (++wfCount > 40) {
    if (wfCount === 41) { try { ctx.dlog('[wf-storm] want-focus风暴！来源=' + (e.sender.getURL() || '').split('/').pop() + ' 已熔断'); } catch {} }
    return;
  }
  if (w._wantFocusOn === on) {
    if (on && !w.isFocused()) {
      try { w.focus(); } catch {}




      try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('重复要焦点'); } catch {}
    }
    return;
  }
  w._wantFocusOn = on;
  const inputPop = !on && process.platform === 'win32' && ctx.getInputPop?.();
  if (inputPop) {

    inputPop.once('closed', () => {
      if (w.isDestroyed() || w._wantFocusOn) return;
      w.setFocusable(false);
      w.setSkipTaskbar(true);
    });
    return;
  }






  let otherTyping = false;
  if (!on) {
    try {
      for (const id in cardWins) { const c = cardWins[id]; if (c && c !== w && !c.isDestroyed() && c._wantFocusOn) { otherTyping = true; break; } }
      if (!otherTyping && hubWin && hubWin !== w && !hubWin.isDestroyed() && hubWin._wantFocusOn) otherTyping = true;
    } catch (e) {}
  }
  if (!on && w.isFocused() && !otherTyping && ctx.returnForeground) ctx.returnForeground();




  const nat = (!on && ctx.win32) ? ctx.win32() : null;
  let prevFg = null;
  try { if (nat) prevFg = nat.GetForegroundWindow(); } catch (e) {}
  try {
    w.setFocusable(on);
    if (on) w.focus();
    w.setSkipTaskbar(true);
  } catch (err) {}
  if (nat && prevFg) {
    try {
      const nowFg = nat.GetForegroundWindow();
      const nowPid = ctx.win32PidOf(nowFg), prevPid = ctx.win32PidOf(prevFg);
      if (nowPid === process.pid && prevPid && prevPid !== process.pid && String(nowFg) !== String(prevFg)) {
        nat.SetForegroundWindow(prevFg);
        try { ctx.dlog('[wf] 释放焦点时前台被抢回自己，已还给 pid=' + prevPid); } catch (e) {}
      }
    } catch (e) {}
  }


  if (on) setTimeout(() => enforceZOrder(), 80);



  try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix(on ? '输入框聚焦' : '输入框释放'); } catch (e) {}
});



let bootDeferring = false;
let bootExpected = 0, bootLoaded = 0;
function bootTrack(win) {
  if (!bootDeferring || !win) return;
  bootExpected++;
  win.webContents.once('did-finish-load', () => {
    bootLoaded++;


    if (!bootDeferring) return;
    try {
      if (ballWin && !ballWin.isDestroyed()) ballWin.webContents.send('boot-progress', { done: bootLoaded, total: bootExpected });
    } catch {}
  });
}
ctx.beginBootChoreo = () => {
  bootDeferring = true; bootExpected = 0; bootLoaded = 0;
  if (ballWin && !ballWin.isDestroyed()) ballWin._bootFx = true;
  setTimeout(() => {
    if (!bootDeferring) return;
    bootDeferring = false;
    try { ctx.dlog('[boot] ⚠ 开机静默开关 8 秒没关掉（启动流程中途抛异常？）→ 强制关掉，把已建好的卡全部显示出来'); } catch (e) {}
    for (const id in cardWins) {
      const w = cardWins[id];
      try { if (w && !w.isDestroyed() && !w.isVisible() && (config.cards[id] && config.cards[id].open)) w.show(); } catch (e) {}
    }
    try { if (hubWin && !hubWin.isDestroyed() && !hubWin.isVisible() && config.hubOpen) hubWin.show(); } catch (e) {}
    try { endBootFx(); } catch (e) {}
  }, 8000).unref();
};
function endBootFx() {
  try {
    if (ballWin && !ballWin.isDestroyed()) {
      ballWin.webContents.send('boot-progress', { finished: true });
      ballWin._bootFx = false;
    }
  } catch {}
}
ctx.finishBootChoreo = () => {
  const t0 = Date.now();
  const waiter = setInterval(() => {

    if (bootLoaded < bootExpected && Date.now() - t0 < 4000) return;
    clearInterval(waiter);
    try {

      if (ballWin && !ballWin.isDestroyed()) ballWin.webContents.send('boot-progress', { done: bootExpected || 1, total: bootExpected || 1 });
    } catch {}



    const items = [];
    if (hubWin && !hubWin.isDestroyed() && config.hubOpen) {
      const b = hubWin.getBounds();
      items.push({ id: '__hub', win: hubWin, x: b.x, y: b.y });
    }
    for (const id in cardWins) {
      const w = cardWins[id];
      if (!w || w.isDestroyed()) continue;
      if (!(config.cards[id] && config.cards[id].open)) continue;
      const b = w.getBounds();
      items.push({ id, win: w, x: b.x, y: b.y });
    }
    bootDeferring = false;
    if (!items.length) { setTimeout(endBootFx, 400); return; }



    try {
      const tops = (() => { try { return screen.getAllDisplays().map((d) => d.workArea.x + ',' + d.workArea.y + ' ' + d.workArea.width + 'x' + d.workArea.height).join(' | '); } catch (e) { return '?'; } })();
      ctx.dlog('[boot-pos] 工作区: ' + tops);
      for (const it of items) {
        const b = it.win.getBounds();
        const c = it.id === '__hub' ? { x: (config.hubPos || [])[0], y: (config.hubPos || [])[1] } : (config.cards[it.id] || {});
        const off = (c.x !== undefined && c.y !== undefined) ? ((c.x | 0) !== b.x || (c.y | 0) !== b.y) : false;
        ctx.dlog('[boot-pos] ' + it.id + ' cfg=(' + c.x + ',' + c.y + ') real=(' + b.x + ',' + b.y + ')' + (off ? ' ⚠已偏移' : ''));
      }
    } catch (e) {}


    setTimeout(() => {


      if (gatherState || gatherAnim || gatherPhase) {
        for (const it of items) {
          try { if (!it.win.isDestroyed() && !it.win.isVisible()) it.win.showInactive(); } catch {}
        }
        deckRestackAll();
        broadcastOpenStates();
        return;
      }
      gatherState = { items };
      releaseAll();
    }, 280);
    setTimeout(endBootFx, 280 + 240 + 160);
  }, 100);
};



function ballCenterFromLegacy(pos, wa) {
  const [rx, ry] = pos || [wa.x + wa.width - 130, wa.y + 120];
  const [bx, by] = clampToWork(rx, ry, BALL_WIN, BALL_WIN);
  return [bx + BALL_WIN / 2, by + BALL_WIN / 2];
}



function ballFixSize(why) {
  if (!ballWin || ballWin.isDestroyed()) return;
  const [bw2, bh2] = ballWin.getSize();
  if (Math.abs(bw2 - BALL_WW) > 1 || Math.abs(bh2 - BALL_WH) > 1) {
    try { ctx.dlog('[sizeguard] 球窗尺寸漂移 ' + BALL_WW + 'x' + BALL_WH + '→' + bw2 + 'x' + bh2 + ' 已压回' + (why ? '（' + why + '）' : '')); } catch {}
    try { ballWin.setSize(BALL_WW, BALL_WH); } catch {}
    return true;
  }
  return false;
}
ctx.ballFixSize = ballFixSize;





const BALL_KEEP = 52;
setInterval(() => {
  try {
    if (!app.isReady() || !ballWin || ballWin.isDestroyed() || !ballWin.isVisible()) return;
    if (dragActive || gatherState || ballDragOff || Date.now() < sizeGuardPauseUntil) return;
    if (ballWin._menuOpen || ballWin._bootFx) return;
    const bb = ballWin.getBounds(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
    let covered = false;
    for (const id of Object.keys(cardWins)) {
      const w = cardWins[id];
      if (!w || w.isDestroyed() || !w.isVisible() || (w._rz && w._rz.start)) continue;
      const b = w.getBounds(), m = GLASS_INSET * zoomOf(w);

      if (ballKeepMove(b, m, cx, cy, BALL_KEEP, () => screen.getDisplayMatching(b).workArea)) { covered = true; break; }
    }
    if (!covered) return;


    try {
      if (ballWin && !ballWin.isDestroyed()) raiseTop(ballWin);
      if (ctx.viewerOnTop) ctx.viewerOnTop();
      if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('球被卡盖住·抬球');
    } catch (e) {}

    const key = cx + ',' + cy;
    if (ballWin._ckKey !== key) {
      ballWin._ckKey = key;
      try { ctx.dlog('[ballkeep] 有卡压住球心 → 把球抬到最上（不挪卡）(' + cx + ',' + cy + ')'); } catch (e) {}
    }
  } catch (e) {}
}, 1500);
function createBallWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const [cx0, cy0] = ballCenterFromLegacy(config.ballPos, wa);
  ballWin = new BrowserWindow(glassWinOpts({
    width: BALL_WW, height: BALL_WH,
    x: (cx0 - BALL_WW / 2) | 0, y: (cy0 - BALL_WH / 2) | 0,
    resizable: true,
    show: false,
  }));
  ballWin.loadFile(path.join(ctx.SRC, 'renderer', 'ball.html'));
  ballWin.setAlwaysOnTop(true, 'screen-saver');
  guardZoomKeys(ballWin);
  ballFixSize('创建');
  ballWin.webContents.on('did-finish-load', () => { try { ballWin.webContents.setZoomFactor(1); } catch {} ballFixSize('页面加载完'); });

  ballWin.on('resize', () => ballFixSize('resize'));
}


ipcMain.on('pass-rects', (e, rects) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && !w.isDestroyed()) w._passRects = rects || [];
});
function cursorOnPassRect(w, p) {

  if (w._editorCard) return true;
  const rects = w._passRects;
  if (!rects || !rects.length) return false;
  const b = w.getBounds();
  const zoom = (w._rz && w._rz.zoom) || 1;

  const lx = p.x - b.x, ly = p.y - b.y;
  for (const r of rects) {
    if (lx >= r.x * zoom && lx <= (r.x + r.w) * zoom && ly >= r.y * zoom && ly <= (r.y + r.h) * zoom) return true;
  }
  return false;
}



let ignoreState = null;
let lockLoopWasOn = false;
let menuAwayTicks = 0;

let deckKeysOn = false, deckHoverStack = null;
function deckUnderCursor(p) {
  for (const s of stacks) {
    for (const m of s.members) {
      const w = cardWins[m];
      if (!w || w.isDestroyed() || !w.isVisible()) continue;
      const b = w.getBounds();
      if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return s;
    }
  }
  return null;
}
function deckKeyCut(dir) {
  const s = deckHoverStack;
  if (!s || deckAnim || !stacks.includes(s)) return;
  deckStepCut(s, dir, '方向键');
}




function deckStepCut(s, dir, via) {
  const order = deckOrder(s);
  if (order.length < 2) return;
  let next;
  if (dir > 0) {

    next = order.slice(1).concat(order[0]);
  } else {

    next = [order[order.length - 1]].concat(order.slice(0, -1));
  }
  const target = next[0];
  try { ctx.dlog('[deck] ' + (via || '') + '切牌 → ' + target + ' 序=' + next.join('>')); } catch (e) {}
  deckCutFx(s, { dir: dir > 0 ? 1 : -1 });
}

ipcMain.on('deck-wheel', (e, dir) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !w._cardId) return;
  const s = stackOf(w._cardId);
  if (!s || deckAnim) return;
  deckStepCut(s, Number(dir) > 0 ? 1 : -1, '滚轮');
});




let deckPassWins = new Set();
function deckPassTick(p) {
  if (dragActive) return;
  const want = new Set();
  if (!config.locked) {
    for (const s of stacks) {
      const order = deckOrder(s);
      for (let j = 0; j < order.length - 1; j++) {
        const w = cardWins[order[j]];
        if (!w || w.isDestroyed() || !w.isVisible() || (w._rz && w._rz.start)) continue;
        const b = w.getBounds(), i = insetOf(w);
        if (p.x >= b.x + i && p.x <= b.x + b.width - i && p.y >= b.y && p.y < b.y + i) want.add(w);
      }
    }
  } else {
    deckPassWins = new Set();
    return;
  }
  for (const w of deckPassWins) {
    if (want.has(w)) continue;
    try { if (!w.isDestroyed() && w._ignoreState) { w.setIgnoreMouseEvents(false); w._ignoreState = false; } } catch (e) {}
  }
  for (const w of want) {

    if (w._ignoreState) continue;
    try { w.setIgnoreMouseEvents(true); w._ignoreState = true; } catch (e) {}
  }
  deckPassWins = want;
}



const cursorPollMs = () => ((ctx.config && ctx.config.perf && ctx.config.perf.lite) ? 120 : 30);
let cursorTimer = null;
function startCursorPoll() {
  clearInterval(cursorTimer);
  cursorTimer = setInterval(cursorTick, cursorPollMs());
}
ctx.restartCursorPoll = () => { try { startCursorPoll(); } catch (e) {} };
function cursorTick() {
  if (!app.isReady()) return;
  const p = screen.getCursorScreenPoint();
  if (ballWin && !ballWin.isDestroyed()) {
    const b = ballWin.getBounds();
    let wantIgnore;
    if (ballWin._menuOpen) {

      const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
      wantIgnore = inside ? !cursorOnPassRect(ballWin, p) : true;
      if (!inside) { if (++menuAwayTicks > 25) openBallMenu(false); }
      else menuAwayTicks = 0;
    } else if (ballDragOff) {



      wantIgnore = false;
    } else {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const dx = p.x - cx, dy = p.y - cy;
      const radius = ballWin._sleeveHomeDiameter > 0 ? ballWin._sleeveHomeDiameter / 2 + 3 : 46;
      wantIgnore = (dx * dx + dy * dy) > radius * radius;
    }
    if (wantIgnore !== ignoreState) {
      ignoreState = wantIgnore;



      ballWin.setIgnoreMouseEvents(wantIgnore);
    }
  }


  const ds = stacks.length ? deckUnderCursor(p) : null;
  deckHoverStack = ds;
  if (!!ds !== deckKeysOn) {
    deckKeysOn = !!ds;
    try {
      if (deckKeysOn) {
        globalShortcut.register('Up', () => deckKeyCut(1));
        globalShortcut.register('Down', () => deckKeyCut(-1));
      } else {
        globalShortcut.unregister('Up');
        globalShortcut.unregister('Down');
      }
    } catch (e) {}
  }
  if (stacks.length || deckPassWins.size) deckPassTick(p);

  if (config.locked) {
    lockLoopWasOn = true;
    const others = [...Object.values(cardWins), hubWin];
    for (const cw of others) {
      if (!cw || cw.isDestroyed()) continue;
      const want = !cursorOnPassRect(cw, p);


      if (cw._ignoreState === want) { cw._ignoreWant = null; continue; }
      if (cw._ignoreWant !== want) { cw._ignoreWant = want; cw._ignoreTicks = 1; continue; }
      if (++cw._ignoreTicks < 2) continue;
      cw._ignoreState = want; cw._ignoreWant = null;


      cw.setIgnoreMouseEvents(want);
    }
  } else if (lockLoopWasOn) {
    lockLoopWasOn = false;
    for (const cw of [...Object.values(cardWins), hubWin]) {
      if (!cw || cw.isDestroyed()) continue;
      if (cw._ignoreState) {
        cw._ignoreState = false;
        cw._ignoreWant = null;
        cw.setIgnoreMouseEvents(false);
      }
    }
  }
}
startCursorPoll();





function canLayout() { return !config.locked && !config.layoutLock; }
function canMoveBall() { return !!ballWin && !ballWin.isDestroyed() && !ballWin._menuOpen && !ballWin._bootFx; }
function canBallMenu() { return !!ballWin && !ballWin.isDestroyed() && !ballWin._bootFx; }
ctx.canLayout = canLayout;

















const SQUARE_CARDS = new Set(['lock', 'align', 'colorcal', 'anti', 'layout', 'gen']);
const SQUARE_SNAP = 8;


const SQUARE_VIS_MIN = 61;





const cardScaleNow = () => Math.max(0.5, Math.min(1.5, (Number(config.ui && config.ui.cardScale) || 100) / 100));




let _sqDensityCache = { at: 0, v: 1 };
function sqDensity() {
  const now = Date.now();
  if (now - _sqDensityCache.at < 10000) return _sqDensityCache.v;
  let v = 1;
  try {
    const d = screen.getPrimaryDisplay();
    const dw = d.bounds.width || 0, dh = d.bounds.height || 0;
    if (dw > 0 && dh > 0) v = Math.sqrt((dw * dh) / (2560 * 1440));
  } catch (e) {}
  v = Math.max(0.55, Math.min(1, v));
  _sqDensityCache = { at: now, v };
  return v;
}
ctx.sqDensity = sqDensity;
ipcMain.handle('sq-density', () => sqDensity());
const ZMIN = () => 0.45 * cardScaleNow() * sqDensity();
const ZMAX = () => 2.2 * Math.max(1, cardScaleNow());
const sqVisMin = () => Math.round(SQUARE_VIS_MIN * cardScaleNow() * sqDensity());


function isSquareCard(w) { return !!(w && !w.isDestroyed() && (SQUARE_CARDS.has(w._cardId) || isMini(w))); }
function minWOf(win) {

  if (win._cardId === 'refs') return Math.max(90, Math.ceil(120 * (win._rz.zoom || 1)));
  if (!isSquareCard(win)) return Math.round(cardMinW(win._rz.baseW, 0.45) * cardScaleNow() * sqDensity());
  return Math.round(sqVisMin() + 2 * GLASS_INSET * ((win._rz && win._rz.zoom) || 1));
}
function sqMinOf(win) { return minWOf(win); }




const CARD_MIN_H = { tile: 480, refs: 90 };


const CARD_MAX_CSS_W = 1600, CARD_MAX_CSS_H = 1400;


function maxCssHOf(w) {
  const fit = Number(w && w._fitH);
  if (w && w._cardId === 'refs' && Number.isFinite(fit) && fit > 0) return Math.min(CARD_MAX_CSS_H, fit);
  return CARD_MAX_CSS_H;
}
function minHOf(win) {
  const base = CARD_MIN_H[win && win._cardId];
  if (!base) return 40;



  if (win && win._cardId === 'refs') return Math.round(base * (win._rz?.zoom || 1));
  return Math.round(base * cardScaleNow());
}
function sqSideOf(win) { return Math.round(sqVisMin() + 2 * GLASS_INSET * ((win._rz && win._rz.zoom) || 1)); }
function applyMinSize(win, on) {
  if (!win || win.isDestroyed() || !win._rz) return;
  try {
    if (win === hubWin) { const min = config.sleeve.folded ? 28 : 68; win.setMinimumSize(on ? min : 0, on ? min : 0); return; }
    if (on && win._editorCard) { win.setMinimumSize(Math.ceil(1024*win._rz.zoom),Math.ceil(680*win._rz.zoom));return; }
    if (on) win.setMinimumSize(minWOf(win), isSquareCard(win) ? minWOf(win) : minHOf(win));
    else win.setMinimumSize(0, 0);
  } catch (e) {}
}




let sizeGuardPauseUntil = 0;
function pauseSizeGuard(ms) { sizeGuardPauseUntil = Math.max(sizeGuardPauseUntil, Date.now() + ms); }







const SWP_MOVE_ONLY = 0x0001 | 0x0004 | 0x0010;



const gcdInt = (a, b) => (b ? gcdInt(b, a % b) : a);
function pxStepOf(sf) {
  if (!sf || Math.abs(sf - Math.round(sf)) < 1e-6) return 1;
  const p = Math.round(sf * 100);
  return p / gcdInt(p, 100);
}





function physOf(x, y, snap, anchor) {
  if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
    const pa = screen.dipToScreenPoint({ x: anchor.x, y: anchor.y });
    const sf = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).scaleFactor || 1;
    return [Math.round(pa.x + (x - anchor.x) * sf), Math.round(pa.y + (y - anchor.y) * sf)];
  }
  const p = screen.dipToScreenPoint({ x, y });
  let px = Math.round(p.x), py = Math.round(p.y);
  if (snap) {
    const d = screen.getDisplayNearestPoint({ x, y });
    const P = pxStepOf(d.scaleFactor);
    if (P > 1) {
      const o = screen.dipToScreenPoint({ x: d.bounds.x, y: d.bounds.y });
      px = Math.round(o.x) + Math.round((px - Math.round(o.x)) / P) * P;
      py = Math.round(o.y) + Math.round((py - Math.round(o.y)) / P) * P;
    }
  }
  return [px, py];
}
function hwndOf(nat, win) {
  if (!win._hwndPtr) win._hwndPtr = nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
  return win._hwndPtr;
}
function moveWin(win, x, y, snap, anchor) {
  x = x | 0; y = y | 0;
  try {
    const nat = ctx.win32 && ctx.win32();
    if (nat) {
      const [px, py] = physOf(x, y, snap, anchor);
      if (nat.SetWindowPos(hwndOf(nat, win), null, px, py, 0, 0, SWP_MOVE_ONLY)) return;
    }
  } catch (e) {}
  try { win.setPosition(x, y); } catch (e) {}
}









function cardSize(win) {
  return (win._cardId === 'refs' && realSizeOf(win)) || win.getSize();
}

function resizeCard(win, width, height, grip) {
  const left = grip?.mode === 'left', top = grip?.mode === 'top';
  if (win._cardId === 'refs') {
    try {
      const nat = ctx.win32?.(), r = {};
      if (nat?.SetWindowPos && nat.GetWindowRect(hwndOf(nat, win), r)) {
        const sf = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
        const pw = r.r - r.l, ph = r.b - r.t;
        const nw = Math.round(pw / sf) === width ? pw : Math.round(width * sf);
        const nh = Math.round(ph / sf) === height ? ph : Math.round(height * sf);
        if (pw === nw && ph === nh) return;

        const flags = 0x0004 | 0x0010 | (left || top ? 0 : 0x0002);
        if (nat.SetWindowPos(hwndOf(nat, win), null, left ? r.r - nw : r.l, top ? r.b - nh : r.t, nw, nh, flags)) return;
      }
    } catch {}
  }
  if (left || top) {
    win.setBounds({ x: left ? grip.x + grip.w - width : grip.x, y: top ? grip.y + grip.h - height : grip.y, width, height });
  } else if (win._cardId === 'refs') {
    const [x, y] = win.getPosition();
    win.setBounds({ x, y, width, height });
  } else win.setSize(width, height);
}
ctx.resizeCard = resizeCard;

function fixCreateSize(win, w, h, x, y, tag) {
  try {
    if (!win || win.isDestroyed()) return false;
    const b = win.getBounds();
    if (tag === 'refs' && Number.isFinite(x) && Number.isFinite(y)) {
      const nat = ctx.win32?.();
      if (nat?.SetWindowPos) {
        const sf = screen.getDisplayMatching({ x, y, width:w, height:h }).scaleFactor || 1;
        const [px, py] = physOf(x, y);
        if (nat.SetWindowPos(hwndOf(nat, win), null, px, py, Math.round(w * sf), Math.round(h * sf), 0x0004 | 0x0010)) return true;
      }
    }
    if (Math.abs(b.width - w) <= 2 && Math.abs(b.height - h) <= 2) return false;
    try { win.setSize(w, h); } catch (e) {}
    if (Number.isFinite(x) && Number.isFinite(y)) { try { win.setPosition(x | 0, y | 0); } catch (e) {} }
    try { const nb = win.getBounds(); ctx.dlog('[dpi] ' + (tag || win._cardId || '?') + ' 混合DPI建窗被折半：要 ' + w + 'x' + h + '，实际 ' + b.width + 'x' + b.height + ' → 校正为 ' + nb.width + 'x' + nb.height); } catch (e) {}
    return true;
  } catch (e) { return false; }
}







function realSizeOf(win) {
  try {
    const nat = ctx.win32 && ctx.win32();
    if (!nat || !nat.GetWindowRect) return null;
    const r = {};
    if (!nat.GetWindowRect(hwndOf(nat, win), r)) return null;
    if (win._cardId === 'refs') {
      const sf = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
      return [Math.round((r.r - r.l) / sf), Math.round((r.b - r.t) / sf)];
    }


    try {
      const d = screen.screenToDipRect(win, { x: r.l, y: r.t, width: r.r - r.l, height: r.b - r.t });
      if (d && Number.isFinite(d.width) && Number.isFinite(d.height)) return [Math.round(d.width), Math.round(d.height)];
    } catch (e) {}
    const sf = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
    return [Math.round((r.r - r.l) / sf), Math.round((r.b - r.t) / sf)];
  } catch (e) { return null; }
}










function clearMaxSize(w) {
  try {
    if (!w || w.isDestroyed() || !w.isResizable()) return;
    const m = w.getMaximumSize();
    if (m && (m[0] > 0 || m[1] > 0)) w.setMaximumSize(0, 0);
  } catch (e) {}
}
function forceSize(w, W, H) {
  if (!w || w.isDestroyed()) return false;
  W = Math.round(W); H = Math.round(H);
  if (!(W > 0 && H > 0)) return false;
  clearMaxSize(w);
  const r0 = realSizeOf(w);
  if (r0 && Math.abs(r0[0] - W) < 1 && Math.abs(r0[1] - H) < 1) return true;
  const was = w._sgBusy; w._sgBusy = true;
  try {
    let rz = true;
    try { rz = w.isResizable(); } catch (e) {}
    if (!rz) { try { w.setResizable(true); } catch (e) {} }
    clearMaxSize(w);
    try { resizeCard(w, W, H); } catch (e) {}
    const r1 = realSizeOf(w);
    if (r1 && (Math.abs(r1[0] - W) >= 1 || Math.abs(r1[1] - H) >= 1)) {
      const nat = ctx.win32 && ctx.win32();
      if (nat && nat.SetWindowPos) {
        try {
          const sf = screen.getDisplayMatching(w.getBounds()).scaleFactor || 1;
          nat.SetWindowPos(hwndOf(nat, w), null, 0, 0, Math.round(W * sf), Math.round(H * sf), 0x0002 | 0x0004 | 0x0010);
        } catch (e) {}
      }
    }
    if (!rz) { try { if (w.isResizable()) w.setResizable(false); } catch (e) {} }
    const r2 = realSizeOf(w);
    if (r2 && (Math.abs(r2[0] - W) >= 1 || Math.abs(r2[1] - H) >= 1)) {
      try { ctx.dlog('[sizeforce] ' + (w._cardId || '?') + ' 要 ' + W + 'x' + H + '，真实还是 ' + r2[0] + 'x' + r2[1] + '（Electron 账 ' + w.getSize().join('x') + '）'); } catch (e) {}
    }
  } catch (e) {} finally { w._sgBusy = was; }
  return true;
}
ctx.forceWindowSize = forceSize;
function fixSizeMixedDpi(win, W, H, why) {
  if (!win || win.isDestroyed()) return null;



  if (!isSquareCard(win) || stackOf(win._cardId)) return null;




  if (MINI_CARDS.has(win._cardId) && win._miniAt) return null;
  W = W | 0; H = H | 0;
  if (!(W > 0 && H > 0)) return null;
  try {
    const bb = win.getBounds();
    const d = screen.getDisplayMatching(bb);
    const pd = screen.getPrimaryDisplay();
    if (!d || !pd || Math.abs(d.scaleFactor - pd.scaleFactor) < 1e-3) return null;
    const db = d.bounds;
    if (bb.x < db.x || bb.y < db.y || bb.x + bb.width > db.x + db.width || bb.y + bb.height > db.y + db.height) return null;
    const real = realSizeOf(win);
    if (!real) return null;
    const [rw, rh] = real;
    if (rw <= W + 1 && rh <= H + 1) return real;
    let nw = Math.max(W, rw), nh = Math.max(H, rh);
    if (isSquareCard(win)) nw = nh = Math.max(nw, nh);
    win._authSize = [nw, nh];
    const was = win._sgBusy; win._sgBusy = true;
    try { win.setSize(nw, nh); } catch (e) {} finally { win._sgBusy = was; }
    try { ctx.dlog('[sizefix] ' + (win._cardId || '?') + ' 副屏(' + d.scaleFactor + ')最小窗口被系统卡住：要 ' + W + 'x' + H + '、实际 ' + rw + 'x' + rh + ' → 认成 ' + nw + 'x' + nh + (why ? '（' + why + '）' : '')); } catch (e) {}
    return [nw, nh];
  } catch (e) { return null; }
}


let deferApi = null;
function deferFns() {
  if (deferApi !== null) return deferApi;
  try {
    const u = require('koffi').load('user32.dll');
    deferApi = {
      begin: u.func('void* __stdcall BeginDeferWindowPos(int n)'),
      defer: u.func('void* __stdcall DeferWindowPos(void* hdwp, void* h, void* after, int x, int y, int cx, int cy, uint32 flags)'),
      end: u.func('bool __stdcall EndDeferWindowPos(void* hdwp)'),
    };
  } catch (e) { deferApi = false; }
  return deferApi;
}
function moveMany(items, snap, anchor) {
  const live = items.filter((it) => it.win && !it.win.isDestroyed());
  if (!live.length) return;
  try {
    const nat = ctx.win32 && ctx.win32();
    const D = nat && deferFns();
    if (D) {
      let hd = D.begin(live.length);
      for (const it of live) {
        if (!hd) break;
        const [px, py] = physOf(it.x | 0, it.y | 0, snap, anchor);
        hd = D.defer(hd, hwndOf(nat, it.win), null, px, py, 0, 0, SWP_MOVE_ONLY);
      }
      if (hd && D.end(hd)) return;
    }
  } catch (e) {}
  for (const it of live) moveWin(it.win, it.x, it.y, snap, anchor);
}
ctx.moveWin = moveWin;
ctx.realSizeOf = realSizeOf;

ctx.squareSideOf = (id) => Number(lastSquareSide[id]) || 0;









function bindScale(win, baseW, baseH, initialZoom, onResized) {

  win._rz = { baseW, baseH, zoom: initialZoom || 1, get minZ() { return ZMIN(); }, get maxZ() { return ZMAX(); } };
  win._saveSize = onResized || null;




  applyMinSize(win, true);
  win._authSize = cardSize(win);








  const deckRole = () => {
    const s = win._cardId && stackOf(win._cardId);
    if (!s) return null;
    return deckOrder(s)[0] === win._cardId ? { s, front: true } : { s, front: false };
  };




  win.on('will-resize', (e) => {
    const r = deckRole();

    if (r && !r.front) { e.preventDefault(); return; }
    if (win._editorCard && !canLayout()) { e.preventDefault(); return; }
    if (!win._editorCard) e.preventDefault();
    win._userRz = Date.now();
  });
  win.on('resized', () => {
    if (win.isDestroyed()) return;
    if (Date.now() - (win._userRz || 0) < 800) {
      win._userRz = 0;
      win._authSize = cardSize(win);
      if (win._saveSize) win._saveSize();
    }
  });
  let sizeCheck = null;
  win.on('resize', () => {
    if (win._cardId !== 'refs') return guardSize();

    if (!win._sgBusy && !win._rz.start && !sizeCheck) sizeCheck = setImmediate(guardSize);
  });
  function guardSize() {
    sizeCheck = null;
    if (win.isDestroyed() || !win._authSize) return;
    if (win._rz && win._rz.start) return;
    if (Date.now() - (win._userRz || 0) < 800) {
      return;
    }
    if (Date.now() < sizeGuardPauseUntil) return;
    if (win._sgBusy) return;
    const [cw2, ch2] = cardSize(win);
    const [aw, ah] = win._authSize;
    const tol = 1;
    if (Math.abs(cw2 - aw) > tol || Math.abs(ch2 - ah) > tol) {

      if (Date.now() - (win._sgLogT || 0) > 1000) {
        win._sgLogT = Date.now();
        try { ctx.dlog('[sizeguard] 未授权尺寸变化 ' + aw + 'x' + ah + '→' + cw2 + 'x' + ch2 + ' 已压回'); } catch {}
      }
      win._sgBusy = true;
      try { resizeCard(win, aw, ah); } catch {} finally { win._sgBusy = false; }
      if (cw2 < aw * .85 || cw2 > aw * 1.18 || ch2 < ah * .85 || ch2 > ah * 1.18) settleSurface(win, '尺寸被系统从 ' + aw + 'x' + ah + ' 改成过 ' + cw2 + 'x' + ch2);




      try {
        const [rw, rh] = cardSize(win);
        if (win.isResizable() && (Math.abs(rw - aw) > tol || Math.abs(rh - ah) > tol)) {
          const minW = (win.getMinimumSize() || [0])[0] || 0;
          if (aw < minW && rw > aw && rw <= minW + tol + 2 && Math.abs(rh - ah) <= tol) {
            win._authSize = [rw, rh];
            try { ctx.dlog('[sizeguard] 系统不让压回 ' + aw + 'x' + ah + '（窄于最小宽' + minW + '），接受系统尺寸 ' + rw + 'x' + rh); } catch {}
          }
        }
      } catch {}
    }
  }
  win.webContents.on('did-finish-load', () => {
    if (!win.isDestroyed()) {
      win.webContents.setZoomFactor(win._rz.zoom);
      win.webContents.send('zoom-var', win._rz.zoom);
    }
  });
}











const surfaceCheck = require('./surface-check');
let hubRebuildAt = 0;
const mixedDpi = () => { try { const ds = screen.getAllDisplays(); return ds.length > 1 && ds.some((d) => d.scaleFactor !== ds[0].scaleFactor); } catch (e) { return false; } };
function settleSurface(win, why) {
  try {
    if (!win || win.isDestroyed() || !mixedDpi()) return;
    if (win._settling) return;
    clearTimeout(win._settleT);
    win._settleT = setTimeout(() => settleRun(win, why, 0), 300);
  } catch (e) {}
}
async function settleRun(win, why, round) {
  try {
    if (!win || win.isDestroyed()) return;
    if (dragActive || (win._rz && win._rz.start) || gatherAnim || gatherPhase) { win._settleT = setTimeout(() => settleRun(win, why, round), 300); return; }
    if (!win.isVisible() || win._miniAt) { win._settling = false; return; }

    const minW = win === hubWin ? 24 : 120, minH = win === hubWin ? 40 : 60;
    const b0 = win.getBounds(); if (b0.width < minW || b0.height < minH) { win._settling = false; return; }
    const tag = win._cardId || (win === hubWin ? '控制台' : '?');
    try {
      const want = (win._rz && win._rz.zoom) || 1;
      let got = 0; try { got = win.webContents.getZoomFactor(); } catch (e) {}
      if (got && Math.abs(got - want) > 0.01) {
        try { ctx.dlog('[dpi] ' + tag + ' 页面缩放是 ' + got.toFixed(3) + '，应为 ' + want.toFixed(3) + ' → 已重设'); } catch (e) {}
        reassertZoom(win);
      }
    } catch (e) {}
    const r = await surfaceCheck.check(win);
    if (win.isDestroyed()) return; if (r.ok === null) { win._settling = false; return; }
    if (r.ok) { win._settling = false; if (round) { try { ctx.dlog('[dpi] ' + tag + ' 重建显示后核对：对得上了（第 ' + round + ' 轮）'); } catch (e) {} } return; }
    if (round >= 3) {
      win._settling = false;
      try { ctx.dlog('[dpi] ' + tag + ' 显示重建了 3 轮还是对不上（有内容的 ' + r.busy + ' 格里 ' + r.bad + ' 格不对）：' + r.why); } catch (e) {}

      if (win === hubWin && Date.now() - hubRebuildAt > 10000) {
        hubRebuildAt = Date.now();
        try { ctx.dlog('[dpi] 卡套 换过 3 轮显示仍然不对 → 重建卡套窗口'); } catch (e) {}
        try {
          const [px, py] = win.getPosition();
          config.hubPos = [px, py];
          hubWin = null;
          try { win.destroy(); } catch (e) {}
          toggleHub(true);
        } catch (e) { try { ctx.dlog('[dpi] 重建卡套失败：' + ((e && e.message) || e)); } catch (x) {} }
      }
      return;
    }
    try { ctx.dlog('[dpi] ' + tag + ' ' + r.why + '（' + why + '；有内容的 ' + r.busy + ' 格里 ' + r.bad + ' 格不对，屏幕上 ' + r.shown.join('x') + '、页面 ' + r.page.join('x') + '）→ 重建显示，第 ' + (round + 1) + ' 轮'); } catch (e) {}
    const aw = win._authSize ? win._authSize[0] : b0.width, ah = win._authSize ? win._authSize[1] : b0.height;


    win._settling = true;
    const again = () => { win._sgBusy = false; clearTimeout(win._settleT); if (!win.isDestroyed()) win._settleT = setTimeout(() => settleRun(win, why, round + 1), 400); };
    win._sgBusy = true;
    if (round === 2) {
      try { win.hide(); } catch (e) {}
      setTimeout(() => { try { if (!win.isDestroyed()) { win.showInactive(); resizeCard(win, aw, ah); reassertZoom(win); win.webContents.invalidate(); if (ctx.assertTopmost) ctx.assertTopmost('显示重建'); } } catch (e) {} again(); }, 60);
      return;
    }
    try { resizeCard(win, aw + 2, ah + 2); if (round === 1) { const z = (win._rz && win._rz.zoom) || 1; win.webContents.setZoomFactor(z * 1.002); } } catch (e) {}
    setTimeout(() => {
      try { if (!win.isDestroyed()) { resizeCard(win, aw, ah); reassertZoom(win); win.webContents.invalidate(); } } catch (e) {}
      again();
    }, 110);
  } catch (e) { try { win._sgBusy = false; win._settling = false; } catch (x) {} }
}
ctx.settleSurface = settleSurface;
function reassertZoom(w) {
  if (!w || w.isDestroyed()) return;
  try {
    const z = (w._rz && w._rz.zoom) || 1;
    w.webContents.setZoomFactor(z);
    w.webContents.send('zoom-var', z);
  } catch {}
}






function zoomMaxOf(win) {
  try {

    let wa; try { wa = screen.getDisplayMatching(win.getBounds()).workArea; } catch (e) { wa = screen.getPrimaryDisplay().workArea; }
    const rz = win._rz || {};
    const [bw, bh] = (rz.baseW > 0 && rz.baseH > 0)
      ? [rz.baseW, rz.baseH]
      : ((win._authSize && win._authSize[0] > 0 && win._authSize[1] > 0)
        ? [win._authSize[0], win._authSize[1]]
        : [300, 200]);


    const capW = (wa.width * 1.2) / bw, capH = (wa.height * 1.2) / bh;
    return Math.min(ZMAX(), capW, capH, 3840 * Math.max(1, cardScaleNow()) / bw, 2160 * Math.max(1, cardScaleNow()) / bh);
  } catch { return ZMAX(); }
}


ctx.limitSleeveSize = (width,height,zoom) => require('./sleeve-size')(width,height,zoom,ctx.MODULES.filter(m=>!m.hidden&&!m.disabled&&m.id!=='gen').length,config.sleeve.orientation,config.ui);
function resizeSleeve(win,st,point) {
  if(config.sleeve.folded)return;
  const dx=point.x-st.cx,dy=point.y-st.cy;
  if((!st.moved&&Math.abs(dx)+Math.abs(dy)<3)||(dx===st.sleeveDx&&dy===st.sleeveDy))return;
  st.moved=true;st.sleeveDx=dx;st.sleeveDy=dy;
  let width=st.w,height=st.h,zoom=st.zoom;
  if(st.mode==='corner') {


    const factor=1+(st.w*dx+st.h*dy)/(st.w*st.w+st.h*st.h);
    if(st.sleeveMaxZoom==null){
      const area=screen.getDisplayMatching({x:st.x,y:st.y,width:st.w,height:st.h}).workArea;
      st.sleeveMaxZoom=Math.min(ZMAX(),Math.max(st.zoom,st.zoom*Math.min(area.width*1.2/st.w,area.height*1.2/st.h,3840*Math.max(1,cardScaleNow())/st.w,2160*Math.max(1,cardScaleNow())/st.h)));
    }
    const minZoom=Math.max(win._rz.minZ,st.zoom*68/st.w,st.zoom*68/st.h);
    zoom=Math.max(minZoom,Math.min(st.sleeveMaxZoom,st.zoom*factor));
    width=Math.round(st.w*zoom/st.zoom);height=Math.round(st.h*zoom/st.zoom);
  } else {
    if(st.mode==='right')width+=dx;
    if(st.mode==='left')width-=dx;
    if(st.mode==='bottom')height+=dy;
    if(st.mode==='top')height-=dy;
    [width,height]=ctx.limitSleeveSize(width,height,zoom);
  }
  if(width===(st.sleeveWidth??st.w)&&height===(st.sleeveHeight??st.h))return;
  win.setBounds({x:st.mode==='left'?st.x+st.w-width:st.x,y:st.mode==='top'?st.y+st.h-height:st.y,width,height});
  st.sleeveWidth=width;st.sleeveHeight=height;
  if(st.mode==='corner'&&Math.abs(zoom-win._rz.zoom)>0.00001){
    win._rz.zoom=zoom;win.webContents.setZoomFactor(zoom);win.webContents.send('zoom-var',zoom);
  }
}
let gripTimer = null;
ipcMain.on('grip-start', (e, mode) => {
  scaleSessEnd();
  if (!canLayout()) {
    try { ctx.dlog('[grip] 拒绝 mode=' + mode + '（锁定中）'); } catch {}
    return;
  }
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed() || !w._rz) return;
  const [cw, ch] = cardSize(w);
  const [wx, wy] = w.getPosition();
  const c = screen.getCursorScreenPoint();
  w._rz.start = { w: cw, h: ch, x: wx, y: wy, zoom: w._rz.zoom, cx: c.x, cy: c.y, mode, moved: false, t0: Date.now() };




  const deckS = (w._cardId && stackOf(w._cardId)) || null;
  const deckLive = !!(deckS && deckOrder(deckS)[0] === w._cardId);
  if (deckS) deckS._liveOrder = deckOrder(deckS).slice();
  if (deckLive) {
    for (const m of deckS._liveOrder.slice(1)) {
      const rw = cardWins[m];
      try { if (rw && !rw.isDestroyed() && !rw.isResizable()) rw.setResizable(true); clearMaxSize(rw); } catch (e) {}
    }
  }
  clearInterval(gripTimer);
  gripTimer = setInterval(() => {
    if (w.isDestroyed() || !w._rz.start) { clearInterval(gripTimer); return; }
    const st = w._rz.start;
    if (Date.now() - st.t0 > 30000) {
      clearInterval(gripTimer);
      w._rz.start = null;
      try { w._authSize = cardSize(w); if (w._saveSize) w._saveSize(); } catch (e) {}
      try { ctx.dlog('[grip] 30 秒没收尾（切屏/松手丢失？）→ 强制结束，避免卡住'); } catch (e) {}
      return;
    }
    const p = screen.getCursorScreenPoint();
    const dx = p.x - st.cx, dy = p.y - st.cy;


    if (!st.moved) {
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      st.moved = true;
    }



    try {
      if(w===hubWin){resizeSleeve(w,st,p);return;}
      const maxZ = zoomMaxOf(w);
      const minW = w._cardId === 'compare' ? Math.ceil(954 * st.zoom) : w._cardId === 'refs' ? minWOf(w) : 90;
      const minH = w._cardId === 'compare' ? Math.ceil(654 * st.zoom) : w._cardId === 'refs' ? (w._refsOpen ? Math.ceil(124 * st.zoom) : minHOf(w)) : sqSideOf(w);


      const zoomNow = (w._rz && w._rz.zoom) || 1;
      const refsLimit = w._cardId === 'refs' && w._fitW ? Math.ceil(w._fitW * zoomNow) : Infinity;
      const capW = Math.min(refsLimit, Math.max(st.w, Math.round(CARD_MAX_CSS_W * zoomNow)));

      const capH = Math.max(st.h, Math.round(maxCssHOf(w) * zoomNow));

      const sqCard = isSquareCard(w);
      const sqSnap = (v, other) => {
        if (!sqCard) return v;


        const lo = sqMinOf(w);
        if (v < lo) v = lo;
        if (other <= lo + SQUARE_SNAP && v <= lo + SQUARE_SNAP) return lo;
        return Math.abs(v - other) <= SQUARE_SNAP ? other : v;
      };
      if (st.mode === 'corner') {


        if (sqCard && !st._sqFree) { st._sqFree = true; try { w.setMinimumSize(0, 0); } catch (e) {} }
        let nz = (st.w + dx) / st.w;
        nz = Math.max(w._rz.minZ, st.zoom * nz);



        if (sqCard) {
          const css = Math.min(st.w, st.h) / st.zoom - 2 * GLASS_INSET;
          nz = Math.max(nz, css > 0 ? sqVisMin() / css : st.zoom);
        } else {

          const cssH = st.h / st.zoom - 2 * GLASS_INSET;
          if (cssH > 0) nz = Math.max(nz, sqVisMin() / cssH);


          const minHs = minHOf(w);
          if (minHs > 0 && st.h > 0) nz = Math.max(nz, st.zoom * (minHs / st.h));
        }
        nz = Math.min(maxZ, nz);
        const f2 = nz / st.zoom;
        resizeCard(w, Math.round(st.w * f2), Math.round(st.h * f2));



        if (ZOOM_CAP_CARDS.has(w._cardId) && !w._miniAt && w._rz.baseW > 0 && w._rz.baseH > 0) {
          const nw = Math.round(st.w * f2), nh = Math.round(st.h * f2);
          nz = Math.max(w._rz.minZ, Math.min(zoomCap(), nw / w._rz.baseW, nh / w._rz.baseH));
        }
        if (Math.abs(nz - w._rz.zoom) > 0.004) {
          w._rz.zoom = nz;
          w.webContents.setZoomFactor(nz);
          w.webContents.send('zoom-var', nz);

          if (w._cardId === 'refs') { try { applyMinSize(w, true); } catch (e) {} }
        }
      } else if (st.mode === 'right') {

        const [wminR] = (() => { try { return w.getMinimumSize(); } catch (e) { return [minW, minH]; } })();
        const floorR = sqCard ? sqMinOf(w) : minW;
        const nw = Math.min(refsLimit, sqSnap(snapStretchW(w, st, Math.min(capW, Math.max(floorR, st.w + dx)), 'right'), st.h));
        resizeCard(w, nw, st.h);
      } else if (st.mode === 'left') {



        const [wmin] = (() => { try { return w.getMinimumSize(); } catch (e) { return [minW, minH]; } })();
        const floorW = sqCard ? sqMinOf(w) : Math.max(minW, wmin || 0);
        const nw = Math.min(refsLimit, sqSnap(snapStretchW(w, st, Math.min(capW, Math.max(floorW, st.w - dx)), 'left'), st.h));
        resizeCard(w, nw, st.h, st);
      } else if (st.mode === 'top') {

        const [, hmin] = (() => { try { return w.getMinimumSize(); } catch (e) { return [minW, minH]; } })();
        const floorH = sqCard ? sqMinOf(w) : Math.max(minH, hmin || 0);
        const nh = sqSnap(snapStretchH(w, st, Math.min(capH, Math.max(floorH, st.h - dy)), 'top'), st.w);
        resizeCard(w, st.w, nh, st);
      } else {

        const nh = sqSnap(snapStretchH(w, st, Math.min(capH, Math.max(sqCard ? sqMinOf(w) : minH, st.h + dy)), 'bottom'), st.w);
        resizeCard(w, st.w, nh);
      }
    } catch (e) {
      try { ctx.dlog('[grip] 缩放帧异常(' + w._cardId + '): ' + (e && e.message)); } catch (e2) {}
    }

    if (deckLive) { try { deckFollowLive(deckS, true); } catch (e) {} }
  }, 8);
});

const STRETCH_SNAP = 9;
const STRETCH_ESCAPE = STRETCH_SNAP + 2;
function stretchTargets(w, axis) {



  const b = w.getBounds();
  const mi = insetOf(w);
  const L = b.x + mi, T = b.y + mi, R = b.x + b.width - mi, B = b.y + b.height - mi;
  const list = [];
  if (noGroup(w)) return list;
  const myDeck = (w._cardId && stackOf(w._cardId)) || null;
  for (const o of BrowserWindow.getAllWindows()) {
    if (o === w || o === ballWin || o.isDestroyed() || !o.isVisible() || o._isViewer || noGroup(o)) continue;
    if (myDeck && o._cardId && myDeck.members.includes(o._cardId)) continue;
    const ob = o.getBounds();
    const oi = insetOf(o);
    const t = { l: ob.x + oi, t: ob.y + oi, r: ob.x + ob.width - oi, b: ob.y + ob.height - oi };
    const nearX = Math.min(R, t.r) - Math.max(L, t.l) > -40;
    const nearY = Math.min(B, t.b) - Math.max(T, t.t) > -40;
    if (axis === 'h' ? nearX : nearY) list.push(t);
  }
  return list;
}
function pickSnap(cands, cur) {
  let best = null;
  for (const c of cands) {
    const d = c - cur;
    if (Math.abs(d) < STRETCH_SNAP && (best === null || Math.abs(d) < Math.abs(best))) best = d;
  }
  return best;
}


function stickySnap(st, key, cands, movingEdge) {
  st._snapHold = st._snapHold || {};
  const held = st._snapHold[key];
  if (held !== undefined) {
    if (Math.abs(held - movingEdge) <= STRETCH_ESCAPE) return held - movingEdge;
    delete st._snapHold[key];
    return null;
  }
  const d = pickSnap(cands, movingEdge);
  if (d === null) return null;
  st._snapHold[key] = movingEdge + d;
  return d;
}
function snapStretchW(w, st, nw, mode) {
  const myIn = insetOf(w);
  const GAP = 1;
  const cands = [];

  const movingEdge = mode === 'right' ? st.x + nw - myIn : st.x + st.w - nw + myIn;
  for (const tg of stretchTargets(w, 'w')) {
    if (mode === 'right') { cands.push(tg.r, tg.l, tg.l - GAP); }
    else { cands.push(tg.l, tg.r, tg.r + GAP); }

    const oVisW = tg.r - tg.l;
    cands.push(mode === 'right' ? st.x + myIn + oVisW : st.x + st.w - myIn - oVisW);
  }
  const d = stickySnap(st, 'w', cands, movingEdge);
  if (d === null) return nw;
  if (!st._snapLogged) { st._snapLogged = true; try { ctx.dlog('[snap] 拉伸吸附生效 ' + mode + ' Δ=' + d.toFixed(1)); } catch {} }
  return Math.round(mode === 'right' ? nw + d : nw - d);
}
function snapStretchH(w, st, nh, mode) {
  const myIn = insetOf(w);
  const GAP = 1;
  const cands = [];
  const movingEdge = mode === 'bottom' ? st.y + nh - myIn : st.y + st.h - nh + myIn;
  for (const tg of stretchTargets(w, 'h')) {
    if (mode === 'bottom') { cands.push(tg.b, tg.t, tg.t - GAP); }
    else { cands.push(tg.t, tg.b, tg.b + GAP); }
    const oVisH = tg.b - tg.t;
    cands.push(mode === 'bottom' ? st.y + myIn + oVisH : st.y + st.h - myIn - oVisH);
  }
  const d = stickySnap(st, 'h', cands, movingEdge);
  if (d === null) return nh;
  return Math.round(mode === 'bottom' ? nh + d : nh - d);
}
ipcMain.on('grip-end', (e) => {
  clearInterval(gripTimer);
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && !w.isDestroyed() && w._rz) {
    if(w===hubWin&&w._rz.start)resizeSleeve(w,w._rz.start,screen.getCursorScreenPoint());
    const zBefore = w._rz.start ? w._rz.start.zoom : zoomOf(w);
    if (w._cardId === 'refs') require('./reference-layout').rememberHeight(w, w._rz.start);
    w._rz.start = null;
    if (isSquareCard(w) && !stackOf(w._cardId)) {
      applyMinSize(w, true);

      const lo = minWOf(w), [gw, gh] = w.getSize();
      if (gw < lo || gh < lo) { try { w.setSize(Math.max(gw, lo), Math.max(gh, lo)); } catch (e2) {} }
    }
    w._authSize = cardSize(w);
    if (w._saveSize) w._saveSize();
    if (w._cardId === 'refs') w.webContents.send('refs-layout-refresh');

    const s = w._cardId && stackOf(w._cardId);
    if (s) delete s._liveOrder;
    if (s && deckOrder(s)[0] === w._cardId) { deckFrontRebase(s, w, zBefore); deckFitToFront(s); }
  }
  enforceZOrder();
});


ipcMain.handle('grip-probe', (_e, p) => {
  const w = p && cardWins[p.id];
  if (!w || w.isDestroyed() || !w._rz) return null;
  const bw = w._rz.baseW || 300, bh = w._rz.baseH || 200;
  const sw = bw * w._rz.zoom, sh = bh * w._rz.zoom;
  const dx = Number(p.dx) || 0, dy = Number(p.dy) || 0, mode = p.mode || 'corner';
  const ratioBefore = sw / sh;

  if (mode === 'corner') {
    let nz = (sw + dx) / sw;
    nz = Math.max(w._rz.minZ, w._rz.zoom * nz);
    if (isSquareCard(w)) { const css = Math.min(bw, bh) - 2 * GLASS_INSET; nz = Math.max(nz, css > 0 ? sqVisMin() / css : w._rz.zoom); }
    nz = Math.min(zoomMaxOf(w), nz);
    const nw = bw * nz, nh = bh * nz;
    const ratioAfter = nw / nh;
    return { zoom: +nz.toFixed(4), w: Math.round(nw), h: Math.round(nh), dim: 'both', proportional: Math.abs(ratioBefore - ratioAfter) < 0.01 };
  }

  const dim = (mode === 'right' || mode === 'left') ? 'w' : 'h';
  const nw = dim === 'w' ? (mode === 'left' ? sw - dx : sw + dx) : sw;
  const nh = dim === 'h' ? (mode === 'bottom' ? sh + dy : sh - dy) : sh;
  const nz = w._rz.zoom;
  return { zoom: +nz.toFixed(4), w: Math.round(nw), h: Math.round(nh), dim, single: true, proportional: false };
});


const GLASS_INSET = 12;
const SNAP = 14;


function insetOf(w) {
  return GLASS_INSET * ((w._rz && w._rz.zoom) || 1);
}





const LONE_CARDS = new Set(['portrait', 'glow', 'chat', 'compare', 'reel', 'collage']);



const MINI_CARDS = new Set(['portrait', 'glow', 'chat', 'fxcombo', 'logs', 'qpresets']);




const NO_SNAP_CARDS = require('./no-snap-cards');
const isMini = (w) => !!(w && !w.isDestroyed() && w._miniAt);
const isLone = (w) => !!(w && !w.isDestroyed() && w._cardId && LONE_CARDS.has(w._cardId) && !isMini(w));
const isNoSnap = (w) => !!(w && !w.isDestroyed() && w._cardId && NO_SNAP_CARDS.has(w._cardId));

const noGroup = (w) => w === hubWin || !!(w && w._sleeveDrawer) || isLone(w) || isNoSnap(w);

function applySnap(win, x, y, exclude) {
  if (noGroup(win)) return [x, y];
  const b = win.getBounds();
  const myIn = insetOf(win);
  const vw = b.width - myIn * 2, vh = b.height - myIn * 2;
  const vx = x + myIn, vy = y + myIn;
  const targets = [];
  for (const o of BrowserWindow.getAllWindows()) {
    if (o === win || o === ballWin || o.isDestroyed() || !o.isVisible() || o._isViewer) continue;
    if (exclude && exclude.has(o)) continue;
    if (noGroup(o)) continue;
    const ob = o.getBounds();
    const oi = insetOf(o);
    targets.push({ l: ob.x + oi, t: ob.y + oi, r: ob.x + ob.width - oi, b: ob.y + ob.height - oi, container: false });
  }

  let das = [];
  try { das = screen.getAllDisplays().map((d) => d.workArea); } catch (e) {}
  if (!das.length) das = [screen.getPrimaryDisplay().workArea];
  for (const wa of das) targets.push({ l: wa.x, t: wa.y, r: wa.x + wa.width, b: wa.y + wa.height, container: true });

  let bestX = null, bestY = null;
  const myL = vx, myR = vx + vw, myT = vy, myB = vy + vh;
  for (const tg of targets) {
    const vOverlap = myT < tg.b + SNAP && myB > tg.t - SNAP;
    const hOverlap = myL < tg.r + SNAP && myR > tg.l - SNAP;

    const GAP = 1;
    const dcx = (tg.l + tg.r) / 2 - (myL + vw / 2);
    const dcy = (tg.t + tg.b) / 2 - (myT + vh / 2);
    const xs = tg.container ? [tg.l - myL, tg.r - myR, dcx] : [tg.r - myL + GAP, tg.l - myR - GAP, tg.l - myL, tg.r - myR, dcx];
    const ys = tg.container ? [tg.t - myT, tg.b - myB, dcy] : [tg.b - myT + GAP, tg.t - myB - GAP, tg.t - myT, tg.b - myB, dcy];
    if (vOverlap) for (const d of xs) if (Math.abs(d) < SNAP && (bestX === null || Math.abs(d) < Math.abs(bestX))) bestX = d;
    if (hOverlap) for (const d of ys) if (Math.abs(d) < SNAP && (bestY === null || Math.abs(d) < Math.abs(bestY))) bestY = d;
  }
  return [x + (bestX || 0), y + (bestY || 0)];
}


function visualRect(w) {
  const b = w.getBounds();
  const i = insetOf(w);
  return { l: b.x + i, t: b.y + i, r: b.x + b.width - i, b2: b.y + b.height - i };
}

function isAttached(a, b) {
  const ga = a.getBounds(), gb = b.getBounds();
  return attachedGeom(
    { x: ga.x, y: ga.y, w: ga.width, h: ga.height, z: (a._rz && a._rz.zoom) || 1 },
    { x: gb.x, y: gb.y, w: gb.width, h: gb.height, z: (b._rz && b._rz.zoom) || 1 },
  );
}
function collectGroup(win) {
  if (noGroup(win)) return new Set([win]);
  const wins = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && w !== ballWin && !w._isViewer && !noGroup(w));
  const group = new Set([win]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const w of wins) {
      if (group.has(w)) continue;
      for (const g of group) {
        if (isAttached(w, g)) { group.add(w); grew = true; break; }
      }
    }
  }
  return group;
}

let dragTimer = null;
let dragActive = false;
let dragFuseSrc = null, dragFuseTgt = null;
ipcMain.on('drag-start', (e, alone) => {
  if (!canLayout()) return;
  scaleSessEnd();
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed()) return;
  deckFlyFinishNow('拖动', true);
  const c = screen.getCursorScreenPoint();
  const b = w.getBounds();
  dragActive = true;
  w._dockCand = null;
  if (w === hubWin) ctx.sleeveDragStart?.();

  if (w._cardId && stackOf(w._cardId)) {
    const s0 = stackOf(w._cardId);
    if (deckAnim || s0._nudged) deckApply(s0);
  }


  const detachOnMove = !!(alone && w._cardId && stackOf(w._cardId));

  const group = alone ? new Set([w]) : collectGroup(w);

  if (!alone) {
    for (const g of [...group]) {
      const s = g._cardId && stackOf(g._cardId);
      if (s) for (const m of s.members) {
        const mw = cardWins[m];
        if (mw && !mw.isDestroyed()) group.add(mw);
      }
    }
  }
  const members = [...group].map((m) => {
    const mb = m.getBounds();

    const [aw, ah] = m._authSize || [mb.width, mb.height];
    return { w: m, x: mb.x, y: mb.y, aw, ah };
  });


  const visDragged = members.filter((m) => m.w && !m.w.isDestroyed() && m.w.isVisible() && m.w._cardId);
  const oneDeck = visDragged.length > 1 && w._cardId && stackOf(w._cardId)
    && visDragged.every((m) => stackOf(m.w._cardId) === stackOf(w._cardId));
  dragFuseSrc = visDragged.length === 1 ? visDragged[0].w : (oneDeck ? cardWins[deckOrder(stackOf(w._cardId))[0]] : null);
  dragFuseTgt = null;
  const st = { cx: c.x, cy: c.y, x: b.x, y: b.y, group, members, moved: false, tick: 0 };
  clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (w.isDestroyed()) { clearInterval(dragTimer); return; }


    if (++st.tick % 5 === 0) {
      const nat = ctx.win32 && ctx.win32();
      if (nat && nat.GetAsyncKeyState && ((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2)) & 0x8000) === 0) {
        try { ctx.dlog('[drag] 主进程检测到已松手，收尾'); } catch (e2) {}
        endCardDrag(w);
        return;
      }
    }
    const p = screen.getCursorScreenPoint();


    if (!st.moved) {
      if (Math.abs(p.x - st.cx) + Math.abs(p.y - st.cy) < 3) return;
      st.moved = true;
      if (detachOnMove && stackOf(w._cardId)) {
        stackDetach(w._cardId);
        const nb = w.getBounds();
        st.x = nb.x; st.y = nb.y;
        for (const m of st.members) if (m.w === w) { m.x = nb.x; m.y = nb.y; m.aw = nb.width; m.ah = nb.height; }
      }
    }
    const nx = st.x + (p.x - st.cx), ny = st.y + (p.y - st.cy);
    let dock = w === hubWin ? ctx.sleeveDragSnap?.({ x: nx, y: ny, width: b.width, height: b.height }) : null;
    if (!dock && w !== hubWin && w._cardId && !isNoSnap(w)) {

      const solo = st.group.size === 1 && !stackOf(w._cardId);
      dock = solo ? ctx.cardDragSnap?.(w, { x: nx, y: ny, width: b.width, height: b.height }, 12 * ((w._rz && w._rz.zoom) || 1)) : null;
      w._dockCand = dock ? { edge: dock.edge, offset: dock.offset } : null;

      if (!dock && !solo && ctx.cardDragSnap && st.members.every((m) => !m.w._cardId || !stackOf(m.w._cardId))) {
        const ox = nx - st.x, oy = ny - st.y;
        let ux0 = Infinity, uy0 = Infinity, ux1 = -Infinity, uy1 = -Infinity;
        for (const m of st.members) {
          if (m.w.isDestroyed() || !m.w.isVisible()) continue;
          const [mw, mh] = m.aw && m.ah ? [m.aw, m.ah] : m.w.getSize();
          ux0 = Math.min(ux0, m.x + ox); uy0 = Math.min(uy0, m.y + oy);
          ux1 = Math.max(ux1, m.x + ox + mw); uy1 = Math.max(uy1, m.y + oy + mh);
        }
        const u = Number.isFinite(ux0) ? ctx.cardDragSnap(w, { x: ux0, y: uy0, width: ux1 - ux0, height: uy1 - uy0 }, 12 * ((w._rz && w._rz.zoom) || 1)) : null;
        if (u) dock = { x: nx + (u.x - ux0), y: ny + (u.y - uy0), edge: u.edge, offset: u.offset };
      }
    }
    const [sx2, sy2] = dock ? [dock.x, dock.y] : applySnap(w, nx, ny, st.group);
    const dx = Math.round(sx2) - st.x, dy = Math.round(sy2) - st.y;






    if (dx !== st.ldx || dy !== st.ldy) {
      st.ldx = dx; st.ldy = dy;
      const batch = [];
      for (const m of st.members) {
        if (m.w.isDestroyed()) continue;
        let cw = 0, ch = 0;
        try { [cw, ch] = cardSize(m.w); } catch (e) {}
        if (m.aw && m.ah && (Math.abs(m.aw - cw) > 1 || Math.abs(m.ah - ch) > 1)) holdBounds(m.w, m.x + dx, m.y + dy, m.aw, m.ah);
        else batch.push({ win: m.w, x: m.x + dx, y: m.y + dy });
      }
      if (batch.length === 1) moveWin(batch[0].win, batch[0].x, batch[0].y, false, p);
      else if (batch.length) moveMany(batch, false, p);
    }

    if (dragFuseSrc && !dragFuseSrc.isDestroyed()) {
      const tgt = findFuseTarget(dragFuseSrc);
      if (tgt !== dragFuseTgt) {
        if (dragFuseTgt && !dragFuseTgt.isDestroyed()) sendFx(dragFuseTgt, { mode: 'reset' });
        if (tgt) {
          sendFx(tgt, { mode: 'fusehint' });
          sendFx(dragFuseSrc, { mode: 'fusehint' });
        } else {
          sendFx(dragFuseSrc, { mode: 'reset' });
        }
        dragFuseTgt = tgt;
      }
    }
  }, 8);
  w._dragMembers = members;
  w._dragSt = st;
});
ipcMain.on('drag-end', (e) => endCardDrag(BrowserWindow.fromWebContents(e.sender)));


const DockGeo = require('./sleeve-dock-geometry');
function refreshCardDock(win) {
  try {
    if (!win || win.isDestroyed() || win === hubWin || !win._cardId) return;
    const rec = config.cards[win._cardId] = config.cards[win._cardId] || {};
    delete rec.dockWith;
    if (isNoSnap(win) || stackOf(win._cardId)) { delete rec.dock; return; }
    const areas = ctx.sleeveDockAreas ? ctx.sleeveDockAreas(true) : null;
    if (!areas) { delete rec.dock; return; }
    const zoom = (win.webContents && win.webContents.getZoomFactor()) || 1;
    const hit = DockGeo.nearest(win.getBounds(), areas, 12 * zoom, 3);
    if (hit) rec.dock = { edge: hit.edge, offset: hit.offset };
    else delete rec.dock;
  } catch (e) {}
}
ctx.refreshCardDock = refreshCardDock;


function linkGroupDock(wins) {
  try {
    const list = wins.filter((x) => x && !x.isDestroyed() && x._cardId && x !== hubWin && !isNoSnap(x) && !stackOf(x._cardId));
    const docked = list.filter((x) => config.cards[x._cardId] && config.cards[x._cardId].dock);
    if (!docked.length) return;
    for (const x of list) {
      const rec = config.cards[x._cardId];
      if (!rec || rec.dock) continue;
      const b = x.getBounds();
      let best = null;
      for (const a of docked) {
        const ab = a.getBounds();
        const d = Math.hypot((ab.x + ab.width / 2) - (b.x + b.width / 2), (ab.y + ab.height / 2) - (b.y + b.height / 2));
        if (!best || d < best.d) best = { d, a, ab };
      }
      rec.dockWith = { id: best.a._cardId, dx: b.x - best.ab.x, dy: b.y - best.ab.y };
    }
  } catch (e) {}
}

ctx.cardGestureActive = () => {
  if (dragActive) return true;
  for (const id in cardWins) { const cw = cardWins[id]; if (cw && !cw.isDestroyed() && cw._rz && cw._rz.start) return true; }
  return false;
};
function endCardDrag(w) {

  dragActive = false;
  if (!w || w.isDestroyed() || !w._dragSt) return;
  clearInterval(dragTimer);

  const st0 = w._dragSt;
  w._dragSt = null;
  if (w === hubWin) ctx.sleeveDragEnd?.(!!st0?.moved);
  if (st0 && !st0.moved) {
    if (dragFuseSrc && !dragFuseSrc.isDestroyed()) sendFx(dragFuseSrc, { mode: 'reset' });
    dragFuseSrc = dragFuseTgt = null;
    w._dragMembers = null;
    return;
  }

  const members = w._dragMembers || [{ w }];
  for (const m of members) {
    if (m.w.isDestroyed()) continue;

    if (m.aw) {

      try {
        const [cw, ch] = cardSize(m.w);
        if (Math.abs(cw - m.aw) > 1 || Math.abs(ch - m.ah) > 1) {
          const [ex, ey] = m.w.getPosition();
          deckSetBounds(m.w, { x: ex, y: ey, width: m.aw, height: m.ah });
        }
      } catch {}
    }
    reassertZoom(m.w);
    settleSurface(m.w, '拖动落位');
    const [px, py] = m.w.getPosition();
    if (m.w === hubWin) config.hubPos = [px, py];
    else if (m.w._cardId) config.cards[m.w._cardId] = Object.assign(config.cards[m.w._cardId] || {}, { x: px, y: py, open: true });
  }

  if (dragFuseSrc && !dragFuseSrc.isDestroyed()) sendFx(dragFuseSrc, { mode: 'reset' });
  if (dragFuseTgt && !dragFuseTgt.isDestroyed()) sendFx(dragFuseTgt, { mode: 'reset' });
  if (dragFuseSrc && dragFuseTgt && !dragFuseSrc.isDestroyed() && !dragFuseTgt.isDestroyed()
      && dragFuseSrc._cardId && dragFuseTgt._cardId) {
    stackFuse(dragFuseSrc._cardId, dragFuseTgt._cardId);
  } else if (w._cardId && stackOf(w._cardId)) {
    const s2 = stackOf(w._cardId);
    deckSyncAnchor(s2);
    deckApply(s2);
  }
  dragFuseSrc = dragFuseTgt = null;
  w._dragMembers = null;



  if (w._cardId) {
    const rec = config.cards[w._cardId] = config.cards[w._cardId] || {};
    if (!stackOf(w._cardId) && w._dockCand) { rec.dock = w._dockCand; delete rec.dockWith; }
    else refreshCardDock(w);
    w._dockCand = null;
  }
  for (const m of members) if (m.w !== w) refreshCardDock(m.w);
  {

    const ids = new Set(members.map((m) => m.w && !m.w.isDestroyed() && m.w._cardId).filter(Boolean));
    for (const id in config.cards) { const r = config.cards[id]; if (r && r.dockWith && ids.has(r.dockWith.id) && !ids.has(id)) delete r.dockWith; }
  }
  linkGroupDock(members.map((m) => m.w));
  saveConfig();
  enforceZOrder();
}


function toggleHub(forceOpen) {
  if (gatherState && !gatherAnim && !gatherPhase) { releaseAll(); return; }
  if (hubWin && !hubWin.isDestroyed()) {
    if (forceOpen !== true && hubWin.isVisible() && ctx.foldSleeve) { ctx.foldSleeve(); return; }

    if (gatherState) {
      const i = gatherState.items.findIndex((it) => it.id === '__hub');
      if (i >= 0) {
        markProgMove(hubWin);
        hubWin.setPosition(gatherState.items[i].x, gatherState.items[i].y);
        hubWin.setOpacity(1);
        gatherState.items.splice(i, 1);
        if (!gatherState.items.length) { destroyGatherProxy(gatherState); gatherState = null; }
      }
    }
    if (forceOpen === true) { hubWin.show(); config.hubOpen = true; }
    else if (hubWin.isVisible()) { hubWin.hide(); config.hubOpen = false; }
    else { hubWin.show(); config.hubOpen = true; }
    saveConfig();
    enforceZOrder();
    return;
  }


  const wa = screen.getPrimaryDisplay().workArea;
  if (config.sleeve.folded) {
    const folded = { x: config.hubPos?.[0] || 0, y: config.hubPos?.[1] || 0, zoom: config.hubZoom || 1 };
    ctx.normalizeSleeveFold(config.sleeve, folded);
    config.hubSize = [folded.w, folded.h];
  }
  const size = config.hubSize || [HUB_W, HUB_H];
  const [hw, hh] = config.sleeve.folded ? size : ctx.limitSleeveSize(...size,config.hubZoom||1);
  config.hubSize = [hw,hh];
  const [rhx, rhy] = config.hubPos || [Math.round(wa.x + (wa.width - hw) / 2), Math.round(wa.y + (wa.height - hh) / 2)];
  let hx = rhx | 0, hy = rhy | 0;
  if (!isReachable(hx, hy, hw, hh)) {
    const [dx, dy] = nudgeIntoView(hx, hy, hw, hh);
    hx += dx; hy += dy;
    try { ctx.dlog('[hub] 存档坐标不可达 (' + (rhx | 0) + ',' + (rhy | 0) + ') → 搬到 (' + hx + ',' + hy + ')'); } catch (e) {}
  }

  const hubZoom = Math.min(ZMAX(), Math.max(ZMIN(), config.hubZoom || 1));


  const hubOpts = glassWinOpts({ width: hw, height: hh, x: hx, y: hy, resizable: true, show: !bootDeferring });
  hubOpts.webPreferences = Object.assign({}, hubOpts.webPreferences, { zoomFactor: hubZoom });
  hubWin = new BrowserWindow(hubOpts);
  fixCreateSize(hubWin, hw, hh, hx, hy, '卡套');
  markProgMove(hubWin);
  bootTrack(hubWin);
  guardZoomKeys(hubWin);
  hubWin.loadFile(path.join(ctx.SRC, 'renderer', 'hub.html'));
  hubWin.setAlwaysOnTop(!ctx.cardsTopSuppressed?.(), 'screen-saver');
  try {
    hubWin.once('ready-to-show', () => settleSurface(hubWin, '卡套建窗'));
    hubWin.on('show', () => settleSurface(hubWin, '卡套现身'));
    hubWin.on('moved', () => settleSurface(hubWin, '卡套换屏'));
  } catch (e) {}
  bindScale(hubWin, HUB_W, HUB_H, hubZoom, () => {
    const [w2, h2] = hubWin.getSize();
    config.hubSize = [w2, h2];
    config.hubZoom = hubWin._rz.zoom;
    saveConfig();
  });

  hubWin.setMinimumSize(config.sleeve.folded ? 28 : 68, config.sleeve.folded ? 28 : 68);
  hubWin.on('moved', () => {


    if (isProgMove(hubWin)) return;
    const [x, y] = hubWin.getPosition();
    config.hubPos = [x, y];
    saveConfig();
  });
  config.hubOpen = true;
  saveConfig();
  hubWin.webContents.on('did-finish-load', () => {
    enforceZOrder();
    const current = hubWin;
    setTimeout(() => {
      if (current && !current.isDestroyed() && !gatherAnim && !gatherPhase && !gatherState && !stagedFlight) {
        const display = screen.getDisplayMatching(current.getBounds());
        if (!flyPool.has(display.id)) warmOverlay(display, { ...display.bounds, width: 64, height: 64 });
      }
    }, 350);
  });
}




const reapTimers = {};
ipcMain.on('card-task-busy', (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && ['forge', 'comfy'].includes(win._cardId)) win._localTaskBusy = !!on;
});

const REAP_MS = () => {
  const load = require('./studio-load').current();
  return load.critical ? 8000 : (load.compact || ctx.config?.perf?.lite) ? 15000 : 60000;
};
function cancelReap(id) { clearTimeout(reapTimers[id]); delete reapTimers[id]; }
ctx.scheduleReap = (id) => scheduleReap(id);
ctx.cancelReap = cancelReap;
function scheduleReap(id) {
  cancelReap(id);
  reapTimers[id] = setTimeout(() => {
    delete reapTimers[id];
    const w = cardWins[id];
    if (!w || w.isDestroyed() || w.isVisible()) return;
    if ((id === 'compare' && w._compareProject) || (w._editorCard && (w._editorProject || w.hasEdits))) return;
    if (w._generationBusy || w._localTaskBusy || w._pendingCardTasks) { scheduleReap(id); return; }
    if (gatherState && gatherState.items.some((it) => it.id === id)) return;
    if (stackOf(id)) return;

    try { if (ctx.reapVeto && ctx.reapVeto(id)) return; } catch (e) {}
    w.close();
  }, REAP_MS());
}

ctx.rearmReaps = () => {
  for (const id in cardWins) {
    const w = cardWins[id];
    if (!w || w.isDestroyed() || w.isVisible()) continue;
    scheduleReap(id);
  }
};



ctx.applyPerf = (why) => {
  const lite = !!(ctx.config && ctx.config.perf && ctx.config.perf.lite);
  try { startCursorPoll(); } catch (e) {}
  try { ctx.rearmReaps(); } catch (e) {}
  try { ctx.broadcast('perf-vars', ctx.config.perf); } catch (e) {}
  try { ctx.dlog('[perf] 流畅优先=' + lite + (why ? ' (' + why + ')' : '')); } catch {}
};





let _densFixRan = false;
function fixDensSquaresOnce() {
  if (_densFixRan) return;
  _densFixRan = true;
  try {
    if (config.ui && config.ui.sqDensFixed) return;
    const d = screen.getPrimaryDisplay();
    const pw = (d.bounds.width || 0) * (d.scaleFactor || 1), ph = (d.bounds.height || 0) * (d.scaleFactor || 1);
    const old = pw > 0 && ph > 0 ? Math.max(1, Math.min(1.35, Math.pow((pw * ph) / (2560 * 1440), 0.25))) : 1;
    const cs = cardScaleNow();
    let n = 0;
    const fix = (o) => {
      if (!o || !(Number(o.w) > 0) || Math.abs(Number(o.w) - Number(o.h)) > 1 || !(Number(o.zoom) > 0)) return false;
      const was = Math.round(Math.round(SQUARE_VIS_MIN * cs * old) + 2 * GLASS_INSET * Number(o.zoom));
      const now = Math.round(sqVisMin() + 2 * GLASS_INSET * Number(o.zoom));
      if (Math.abs(Number(o.w) - was) > 1 || now >= was) return false;
      o.w = now; o.h = now;
      return true;
    };
    if (old > sqDensity() + 0.01) {
      for (const id of Object.keys(config.cards || {})) {
        if (!SQUARE_CARDS.has(id) && !MINI_CARDS.has(id)) continue;
        const c = config.cards[id];
        if (!c) continue;
        if (fix(c)) n++;
        if (c.miniHome && fix(c.miniHome)) n++;
      }
    }
    if (!config.ui) config.ui = {};
    config.ui.sqDensFixed = 1;
    saveConfig();
    if (n) { try { ctx.dlog('[sqmin] 上一版按屏幕密度撑大的方块收回 ' + n + ' 处'); } catch (e) {} }
  } catch (e) {}
}

const settingsPosition=require('./settings-position');
function freeSettingsPosition(bounds) {
  const display=screen.getDisplayMatching(bounds);
  const areas=[display.workArea,...screen.getAllDisplays().filter(d=>d.id!==display.id).map(d=>d.workArea)];
  const frames=Object.values(ctx.psLayerWindows()).filter(w=>w && !w.isDestroyed() &&
    w._cardId!=='settings' && w.isVisible() && !w.isMinimized()).map(w=>w.getBounds());
  return settingsPosition(bounds,areas,frames);
}
function placeSettings(win) {
  if (!win || win.isDestroyed() || stackOf('settings')) return;
  const b=win.getBounds();
  const target=freeSettingsPosition(b);
  if (target.x===b.x && target.y===b.y) return;
  markProgMove(win);
  moveWin(win,target.x,target.y);
  Object.assign(config.cards.settings,target);
  saveConfig();
}

function openCard(id, atPos, byUser) {
  if (id === 'gen') return null;

  if (id === 'lock' || id === 'batchall') return null;
  if (id === 'ai-gen') id = 'prompt-box';
  scaleSessEnd();
  const def = modById[id];
  if (!def || def.disabled) return null;
  fixDensSquaresOnce();


  if (byUser && config.cardClosedByUser && config.cardClosedByUser[id]) {
    delete config.cardClosedByUser[id];
    saveConfig();
  }
  cancelReap(id);

  if (id === 'refs' && atPos) {
    const rec = config.cards[id] ||= {};
    delete rec.dock;
    delete rec.dockWith;
    for (const other of Object.values(config.cards)) {
      if (other?.dockWith?.id === id) delete other.dockWith;
    }
    rec.x = atPos[0]; rec.y = atPos[1];
    saveConfig();
  }
  if (cardWins[id] && !cardWins[id].isDestroyed()) {



    ungather(id, !!atPos);
    if (atPos && id === 'refs') moveWin(cardWins[id], atPos[0], atPos[1]);
    else if (atPos) cardWins[id].setPosition(atPos[0], atPos[1]);

    if (!bootDeferring) {
      const s0 = stackOf(id);
      if (s0) { stackShow(s0, id); }
      else {
        cardWins[id].show(); cardWins[id].focus();
        raiseCard(cardWins[id]);
      }
    }
    return cardWins[id];
  }
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  const saved = config.cards[id];
  if (MINI_CARDS.has(id) && saved) {
    if (saved.miniBack) Object.assign(saved, saved.miniBack);
    else if (saved.w <= 100 && saved.h <= 100) Object.assign(saved, { w: def.width, h: def.height, zoom: 1 });
    saved.miniBack = null; saved.miniHome = null;
  }




  const forcedW = Math.round(cardMinW(def.width, 0.45) * cardScaleNow());
  if (MINI_CARDS.has(id) && saved && !(saved.miniBack && saved.miniBack.w > 96)
      && (Number(saved.w) <= 96 * Math.max(1, cardScaleNow()) || Math.abs(Number(saved.w) - forcedW) <= 2)
      && Number(saved.h) > 0 && Number(saved.h) <= 96 * Math.max(1, cardScaleNow()) && Number(saved.zoom) > 0 && Number(saved.zoom) <= 0.5 * cardScaleNow() + 0.01) {
    const back = miniBackFor(null, id, { x: saved.x | 0, y: saved.y | 0 });
    Object.assign(saved, { w: Math.round(72 * cardScaleNow()), h: Math.round(72 * cardScaleNow()), zoom: ZMIN(), miniBack: back });
    try { ctx.dlog('[mini] ' + id + ' 开卡时发现是压扁的（' + JSON.stringify([saved.x, saved.y]) + '），按缩小态打开，放大回 ' + back.w + 'x' + back.h); } catch (e) {}
  }





  if (MINI_CARDS.has(id) && saved && saved.miniBack && saved.miniBack.w > 96 && saved.miniBack.h > 96) {
    const mw = Number(saved.w) || 0, mh = Number(saved.h) || 0;
    const side = Math.round(sqVisMin() + 2 * GLASS_INSET * ZMIN());
    if (mw > 0 && mh > 0 && Math.abs(mw - mh) > Math.max(8, 0.08 * Math.max(mw, mh))) {

      try { ctx.dlog('[mini] ' + id + ' 开机纠偏：配置记的方块是 ' + mw + '×' + mh + '（不是方形），改成 ' + side + '×' + side); } catch (e) {}
      Object.assign(saved, { w: side, h: side, zoom: ZMIN() });
    }
  }



  if (SQUARE_CARDS.has(id) && saved) {
    const mw = Number(saved.w) || 0, mh = Number(saved.h) || 0, lim = 96 * Math.max(1, cardScaleNow());
    const d = Math.abs(mw - mh);
    if (mw > 0 && mh > 0 && mw <= lim && mh <= lim && d > 3 && d <= 24) {
      const z = Math.min(ZMAX(), Math.max(ZMIN(), Number(saved.zoom) || ZMIN()));
      const side = Math.round(sqVisMin() + 2 * GLASS_INSET * z);
      try { ctx.dlog('[sizefix] ' + id + ' 开机纠偏：配置记的方块是 ' + mw + '×' + mh + '（副屏换算多算的），改成 ' + side + '×' + side); } catch (e) {}
      Object.assign(saved, { w: side, h: side });
    }
  }
  let tw = sw, th = sh;
  try {
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const wa2 = screen.getDisplayNearestPoint({ x: saved.x | 0, y: saved.y | 0 }).workAreaSize;
      if (wa2 && wa2.width > 0 && wa2.height > 0) { tw = wa2.width; th = wa2.height; }
    }
  } catch (e) {}
  const S = Math.max(0.45, Math.min(1, Math.min(tw / 2560, th / 1392)));
  let cw = Math.max(1, Math.round((saved && saved.w) || def.width * S));
  let ch = Math.max(1, Math.round((saved && saved.h) || def.height * S));


  const small = (tw <= 1600 || th <= 900);
  const capW = Math.round(tw * (small ? 0.72 : 0.85)), capH = Math.round(th * (small ? 0.72 : 0.85));
  if (cw > capW || ch > capH) {
    const kf = Math.min(capW / cw, capH / ch);
    const nw = Math.max(1, Math.round(cw * kf)), nh = Math.max(1, Math.round(ch * kf));
    try { ctx.dlog('[openCard] ' + id + ' 比屏幕还大 ' + cw + 'x' + ch + ' → 压到 ' + nw + 'x' + nh + '（屏幕 ' + tw + 'x' + th + '）'); } catch (e) {}
    cw = nw; ch = nh;
  }
  const rx = atPos ? atPos[0] : (saved ? saved.x : Math.round((sw - cw) / 2));
  const ry = atPos ? atPos[1] : (saved ? saved.y : Math.round((sh - ch) / 2));






  let x, y;
  if (atPos) { x = rx | 0; y = ry | 0; }
  else if (isReachable(rx, ry, cw, ch)) { x = rx | 0; y = ry | 0; }
  else {
    const target = cardVisibility.rescuePosition({ x: rx | 0, y: ry | 0, width: cw, height: ch }, screen);
    if (target) { x = target.x; y = target.y; }
    else {
      const [dx, dy] = nudgeIntoView(rx | 0, ry | 0, cw, ch);
      x = (rx | 0) + dx; y = (ry | 0) + dy;
    }
    try { ctx.dlog('[openCard] ' + id + ' 存档坐标不可达 (' + (rx | 0) + ',' + (ry | 0) + ') → 搬到 (' + x + ',' + y + ')'); } catch (e) {}
  }

  if (id==='settings' && !stackOf(id)) ({x,y}=freeSettingsPosition({x,y,width:cw,height:ch}));
  const winOpts = glassWinOpts({ width: cw, height: ch, x, y, resizable: true, show: !bootDeferring });
  editors.options(id,winOpts);
  if (id === "fxcombo" || id === "progress") winOpts.webPreferences.nodeIntegrationInSubFrames = true;
  const win = new BrowserWindow(winOpts);
  fixCreateSize(win, cw, ch, x, y, id); try { win.once('ready-to-show', () => settleSurface(win, '建窗')); win.on('show', () => settleSurface(win, '现身')); } catch (e) {}
  markProgMove(win);
  bootTrack(win);
  guardZoomKeys(win);
  win._cardId = id;
  require('./studio-load').watchCard(win);
  editors.attach(id,win);
  if (win._editorCard) win.on('will-move', e => { if (!canLayout()) e.preventDefault(); });
  if (id === 'compare') ctx.attachCompare?.(win);
  if (id === 'progress') ctx.prepareProgressPreview?.(win);


  if (MINI_CARDS.has(id) && saved && saved.miniBack && saved.miniBack.w > 96 && saved.miniBack.h > 96) {
    win._miniAt = Object.assign({}, saved.miniBack);
    win.webContents.once('did-finish-load', () => sendMiniState(win));


    win.webContents.once('did-finish-load', () => setTimeout(() => { try { normalizeMiniSquare(win); } catch (e) {} }, 700));

    win.webContents.once('did-finish-load', () => setTimeout(() => {
      try {
        if (win.isDestroyed() || !win._miniAt || !ctx.miniLaunchPrewarm) return;
        const bb = win.getBounds();




        ctx.miniLaunchPrewarm(win, { x: bb.x, y: bb.y, w: bb.width, h: bb.height }, zoomOf(win));
      } catch (e) {}
    }, 1500));
  } else if (MINI_CARDS.has(id) && saved && miniHomeSane(saved.miniHome)) {
    win._miniHome = JSON.parse(JSON.stringify(saved.miniHome));

    win.webContents.once('did-finish-load', () => setTimeout(() => {
      try { if (!win.isDestroyed() && !win._miniAt && win._miniHome && ctx.miniLaunchShow) ctx.miniLaunchShow(win, win._miniHome, win._miniHome.zoom); } catch (e) {}
    }, 800));

  } else if (MINI_CARDS.has(id) && saved && saved.miniHome) {
    saved.miniHome = null;
    try { ctx.dlog('[mini] 开卡清掉不可用的旧家（不是方块 或 没有相对偏移）'); } catch (e) {}
  }

  win.loadFile(path.join(ctx.SRC, 'renderer', def.file), {
    query: { id: def.id, icon: def.icon, label: def.label },
  });
  win.setAlwaysOnTop(true, 'screen-saver');

  try { if (ctx.cardsTopSuppressed && ctx.cardsTopSuppressed()) win.setAlwaysOnTop(false); } catch (e) {}
  const cardZoom = Math.min(ZMAX(), Math.max(ZMIN(), (saved && saved.zoom) || S));
  bindScale(win, def.width, def.height, cardZoom, () => {
    const [w2, h2] = cardSize(win);


    const grow = Math.max(0, Number(win._growH) || 0);


    const rec = { w: win._deckW0 != null ? (win._deckW0 | 0) : w2, h: win._deckH0 != null ? (win._deckH0 | 0) : Math.max(40, h2 - grow), zoom: win._deckZ0 != null ? win._deckZ0 : win._rz.zoom };
    config.cards[id] = Object.assign(config.cards[id] || {}, rec);
    saveConfig();
  });

  setTimeout(() => { try { if (!win.isDestroyed() && win._authSize && !stackOf(id)) fixSizeMixedDpi(win, win._authSize[0], win._authSize[1], '建窗'); } catch (e) {} }, 300);
  win.on('moved', () => {





    const [wx, wy] = win.getPosition();





    const vis = !win.isDestroyed() && win.isVisible();
    if (isProgMove(win)) {

      config.cards[id] = Object.assign(config.cards[id] || {}, { x: wx, y: wy });
      return;
    }
    config.cards[id] = Object.assign(config.cards[id] || {}, vis ? { x: wx, y: wy, open: true } : { x: wx, y: wy });
    saveConfig();
  });
  win.on('closed', () => {
    cancelReap(id);
    delete cardWins[id];
    deckSnapCache.delete(id);
    miniSnapCache.delete(id + '|mini'); miniSnapCache.delete(id + '|full');
    if (miniFly && miniFly.id === id) miniFlyFinishNow('卡关了');



    if (appQuitting) return;
    if (stackOf(id)) stackDetach(id);
    if (config.cards[id]) { config.cards[id].open = false; saveConfig(); }
    broadcastOpenStates();
  });



  config.cards[id] = Object.assign(config.cards[id] || {}, { x, y, open: true });
  saveConfig();
  cardWins[id] = win;
  if (id==='settings') win.on('show',()=>placeSettings(win));
  const respectCardLayers = () => {
    if (cardWins.compare?.isVisible() && !ctx.cardsBuried?.()) enforceZOrder();
    else raiseSettingsLayer();
  };
  win.on('focus', respectCardLayers);
  win.on('show', respectCardLayers);


  if (id === 'refs') win.on('show', () => {
    if (!win.webContents.isDestroyed()) win.webContents.send('refs-layout-refresh');
  });
  cardVisibility.watch(win, ctx, screen);
  raiseCard(win);
  win.webContents.on('did-finish-load', () => {
    broadcastOpenStates();

    const s0 = stackOf(id);
    if (s0) stackBroadcast(s0);
  });







  const closedByUser = config.cardClosedByUser || {};
  (def.companions || []).forEach((cid) => {
    if (closedByUser[cid]) return;
    if (!cardWins[cid] || cardWins[cid].isDestroyed()) openCard(cid);
  });
  return win;
}





const MINI_SIDE = 72;

function sendMiniState(w) {
  if (!w || w.isDestroyed()) return;
  const go = () => { try { if (!w.isDestroyed()) w.webContents.send('mini-state', { mini: !!w._miniAt }); } catch (e) {} };
  try { if (w.webContents.isLoading()) { w.webContents.once('did-finish-load', go); return; } } catch (e) {}
  go();
}




function layoutWantsMini(id, t) {
  if (!MINI_CARDS.has(id) || !t) return false;
  if (t.mini === true) return true;
  if (t.mini === false) return false;
  return (t.w | 0) > 0 && (t.w | 0) <= 96 * Math.max(1, cardScaleNow()) && (t.h | 0) > 0 && (t.h | 0) <= 96 * Math.max(1, cardScaleNow());
}

function miniBackFor(w, id, t) {
  const ok = (b) => b && Number(b.w) > 96 && Number(b.h) > 96 && Number.isFinite(b.x) && Number.isFinite(b.y);
  if (t && ok(t.miniBack)) return Object.assign({}, t.miniBack);
  if (w && ok(w._miniAt)) return Object.assign({}, w._miniAt);
  const c = config.cards[id] || {};
  if (ok(c.miniBack)) return Object.assign({}, c.miniBack);
  const def = modById[id] || { width: 700, height: 600 };
  const mx = t && Number.isFinite(t.x) ? t.x : (c.x | 0), my = t && Number.isFinite(t.y) ? t.y : (c.y | 0);
  return { x: (mx | 0) - GLASS_INSET, y: (my | 0) - GLASS_INSET, w: def.width, h: def.height, zoom: 1 };
}


const miniHook = (id, on) => { for (const f of ctx.miniHooks || []) { try { f(id, on); } catch (e) {} } };
function presetMiniForLayout(w, id, t) {
  if (!w || w.isDestroyed() || !MINI_CARDS.has(id)) return;
  delete w._miniHome;
  if (config.cards[id]) config.cards[id].miniHome = null;
  if (layoutWantsMini(id, t)) {
    if (!w._miniAt) miniHook(id, true);
    w._miniAt = miniBackFor(w, id, t);
    config.cards[id] = Object.assign(config.cards[id] || {}, { miniBack: w._miniAt });
  } else if (w._miniAt) {
    delete w._miniAt;
    miniHook(id, false);
    config.cards[id] = Object.assign(config.cards[id] || {}, { miniBack: null });
  }
  applyMinSize(w, true);
}

function miniHomeOk(h) {
  return !!(h && [h.x, h.y, h.w, h.h, h.zoom].every((v) => Number.isFinite(Number(v))) && h.w > 0 && h.h > 0 && h.zoom > 0);
}





const lastSquareSide = {};






function miniHomeSane(h) {
  if (!miniHomeOk(h)) return false;
  if (!Number.isFinite(Number(h.ox)) || !Number.isFinite(Number(h.oy))) return false;
  const w = Number(h.w), hh = Number(h.h);
  const big = Math.max(w, hh);
  if (big > 600) return false;





  if (big <= 96 * Math.max(1, cardScaleNow())) return Math.abs(w - hh) <= Math.max(3, 0.2 * big);
  return Math.abs(w - hh) <= Math.max(12, 0.12 * big);
}
function miniExpand(w) {
  if (!w || w.isDestroyed() || !w._miniAt) return;
  const id = w._cardId;



  const s0 = id && stackOf(id);
  let st = null;
  if (s0) {
    deckFlyFinishNow('放大');
    deckSyncAnchor(s0);
    st = { ord: deckOrder(s0).slice(), anchor: s0.anchor ? { vx: s0.anchor.vx, vy: s0.anchor.vy } : null,
      zoom: stackZoom(s0), visW: Number.isFinite(s0.visW) ? s0.visW : 0 };
  }


  if (s0) stackDetach(id);

  if (st && st.ord.length === 2) {
    const pw = cardWins[st.ord.find((m) => m !== id)];
    if (pw && !pw.isDestroyed()) { const pb = pw.getBounds(); st.peerAt = [pb.x, pb.y]; }
  }
  {







    const hb = w.getBounds();




    try {
      w._miniIcoInk = w.webContents.capturePage().then((img) => {
        const sz = img.getSize(), bmp = img.getBitmap();
        const x0 = Math.round(sz.width * 0.2), x1 = Math.round(sz.width * 0.8);
        const y0 = Math.round(sz.height * 0.2), y1 = Math.round(sz.height * 0.8);
        let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const i = (y * sz.width + x) * 4;
          if (bmp[i] * 0.114 + bmp[i + 1] * 0.587 + bmp[i + 2] * 0.299 > 90) {
            if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
        return maxX < 0 ? null : { w: maxX - minX + 1, h: maxY - minY + 1 };
      }).catch(() => null);
    } catch (e) { w._miniIcoInk = null; }




    let hw2 = hb.width, hh2 = hb.height;
    try { const rs = realSizeOf(w); if (rs) { hw2 = rs[0]; hh2 = rs[1]; } } catch (e) {}





    const side0 = Math.max(hw2, hh2);
    const tgt = w._miniAt;
    w._miniHome = {
      x: hb.x, y: hb.y, w: side0, h: side0, zoom: zoomOf(w),
      ox: tgt ? hb.x - Math.round(tgt.x) : null,
      oy: tgt ? hb.y - Math.round(tgt.y) : null,
      stack: st,
    };
  }
  const back = w._miniAt;
  delete w._miniAt;
  miniHook(id, false);










  try { w.webContents.send('mini-state', { mini: false }); } catch (e) {}
  pauseSizeGuard(600);
  if (w._rz) { w._rz.zoom = back.zoom; try { w.webContents.setZoomFactor(back.zoom); w.webContents.send('zoom-var', back.zoom); } catch (e) {} }
  w._authSize = [back.w, back.h];
  try { moveWin(w, back.x, back.y); } catch (e) {}
  try { w.setSize(back.w, back.h); } catch (e) {}



  fixCreateSize(w, back.w, back.h, back.x, back.y, (id || '') + ' 放大');
  applyMinSize(w, true);
  settleSurface(w, '方块展开成大卡');
  if (id && config.cards[id]) config.cards[id] = Object.assign(config.cards[id], { x: back.x, y: back.y, w: back.w, h: back.h, zoom: back.zoom, miniBack: null, miniHome: w._miniHome });
  saveConfig();
  if (id) raiseCard(w);
  try { ctx.dlog('[mini] 放大 ' + (id || '') + ' → ' + back.w + 'x' + back.h + ' @' + back.x + ',' + back.y); } catch (e) {}
  enforceZOrder();





  try { if (ctx.miniLaunchShow && w._miniHome) ctx.miniLaunchShow(w, w._miniHome, w._miniHome.zoom, w._miniIcoInk); } catch (e) {}
  w._miniIcoInk = null;
}









function normalizeMiniSquare(w) {
  try {
    if (!w || w.isDestroyed() || !w._cardId || !w._miniAt || !MINI_CARDS.has(w._cardId)) return;
    const id = w._cardId;
    if (stackOf(id)) return;
    const b0 = w.getBounds();


    const cfg = (config.cards[id] || {});
    const want = Math.round(Number(cfg.w) || b0.width || 0);
    const cur = Math.max(b0.width, b0.height);
    let side = cur;
    if (want > 24 && want < cur) side = want;
    if (Math.abs(b0.width - b0.height) <= 1 && Math.abs(b0.width - side) <= 1) { lastSquareSide[id] = cur; return; }
    w._authSize = [side, side];
    try { w.setSize(side, side); } catch (e) {}
    try { moveWin(w, b0.x, b0.y); } catch (e) {}
    const b1 = w.getBounds();
    lastSquareSide[id] = Math.max(b1.width, b1.height);
    config.cards[id] = Object.assign(cfg, { w: b1.width, h: b1.height });
    saveConfig();
    if (b1.width !== b0.width || b1.height !== b0.height) {
      try { ctx.dlog('[mini] 开机校正 ' + id + ' 方块 ' + b0.width + 'x' + b0.height + ' → ' + b1.width + 'x' + b1.height); } catch (e) {}
    }
  } catch (e) {}
}







const MINI_FLY_MS = 260;
const miniSnapCache = new Map();
let miniFly = null;
function miniFlyEnv(w) {
  const no = (why) => { try { ctx.dlog('[minifly] 不演（' + why + '），一步到位'); } catch (e) {} return null; };

  if (gatherAnim || gatherPhase) return no('收纳/释放动画在演');
  if (dragActive) return no('拖动中');


  if (deckFly) deckFlyFinishNow('展开/收回', true);
  if (deckFly) return no('切牌在演');
  try { if (!w.isVisible()) return no('卡没显示'); } catch (e) { return null; }
  let disp = null;
  try { disp = screen.getDisplayMatching(w.getBounds()); } catch (e) { return no('找不到屏'); }
  const o = poolOverlay(disp);
  if (!o || o.isDestroyed() || !o._ready) return no('替身层还没准备好');
  if (o._busy) return no('替身层占用中');
  return { o, disp };
}

function miniInstant(w, run) {
  const id0 = w && w._cardId;
  try { w.setOpacity(DECK_FLY_HIDE); } catch (e) {}
  try { run(); } catch (e) {}
  Promise.race([
    w.webContents.executeJavaScript(DECK_PAINT_JS, false).catch(() => 0),
    new Promise((r) => setTimeout(r, 250)),
  ]).then(() => {
    try { if (!w.isDestroyed()) w.setOpacity(1); } catch (e) {}

    try { if (id0 && ctx.miniLaunchDrop) ctx.miniLaunchDrop(id0); } catch (e) {}
  });
}
function miniFlyEnd(f) {
  if (miniFly === f) miniFly = null;
  clearTimeout(f.armTimer); clearTimeout(f.doneTimer);
  if (flySess && flySess.sid === f.sid) flySess = null;
}


function miniRetire(o, soft) {
  try {
    if (!o || o.isDestroyed()) return;
    o.setOpacity(0);
    o._busy = false;
    const park = () => { try { if (!o.isDestroyed() && !o._busy) { quietHide(o); o.webContents.send('fly-ctl', { op: 'morphClear' }); } } catch (e) {} };
    if (!soft) { park(); return; }
    const tok = o._parkTok = {};
    setTimeout(() => { if (o._parkTok === tok) park(); }, 120);
  } catch (e) {}
}

function miniFlyBail(f, why) {
  if (miniFly !== f) return;
  miniFlyEnd(f);
  miniRetire(f.o, false);
  try { ctx.dlog('[minifly] 没演成（' + why + '），一步到位'); } catch (e) {}
  if (!f.switched) { f.switched = true; if (f.w && !f.w.isDestroyed()) miniInstant(f.w, f.run); }
}

function miniFlyLand(f, why) {
  if (miniFly !== f) return;
  clearTimeout(f.doneTimer);
  if (flySess && flySess.sid === f.sid) flySess.onDone = null;
  if (why) { try { ctx.dlog('[minifly] ' + why + '，直接落定'); } catch (e) {} }
  const w = f.w;
  Promise.race([
    (w && !w.isDestroyed()) ? w.webContents.executeJavaScript(DECK_PAINT1_JS, false).catch(() => 0) : Promise.resolve(0),
    new Promise((r) => setTimeout(r, 60)),
  ]).then(() => {
    if (miniFly !== f) return;
    try { if (w && !w.isDestroyed()) w.setOpacity(1); } catch (e) {}
    miniRetire(f.o, true);
    miniFlyEnd(f);

    try { if (f.id && ctx.miniLaunchDrop) ctx.miniLaunchDrop(f.id); } catch (e) {}
    try { ctx.dlog('[minifly] 落定 ' + (Date.now() - f.t0) + 'ms'); } catch (e) {}
  });
}


function miniFlyFinishNow(why, soft) {
  const f = miniFly;
  if (!f || f.inRun) return;
  miniFlyEnd(f);
  if (!f.switched) { f.switched = true; try { if (f.w && !f.w.isDestroyed()) f.run(); } catch (e) {} }
  try { if (f.w && !f.w.isDestroyed()) f.w.setOpacity(1); } catch (e) {}
  miniRetire(f.o, !!soft);
  try { ctx.dlog('[minifly] 被' + (why || '其他操作') + '打断，立即落定'); } catch (e) {}
}

function miniMorph(w, want, run) {
  cancelStagedFlight();
  const id = w._cardId;
  const env = miniFlyEnv(w);
  if (!env) { miniInstant(w, run); return; }
  const { o, disp } = env;
  const db = disp.bounds;
  const sid = ++flySid;
  const f = miniFly = { sid, id, w, o, db, run, switched: false, inRun: false, armTimer: null, doneTimer: null, t0: Date.now() };
  o._busy = true;
  const A = w.getBounds();
  const kBefore = id + (want ? '|full' : '|mini'), kAfter = id + (want ? '|mini' : '|full');
  deckSnapOf(w).then((snapA) => {
    if (miniFly !== f) return;
    if (!snapA) { miniFlyBail(f, '截图失败'); return; }
    miniSnapCache.set(kBefore, snapA);
    const cached = miniSnapCache.get(kAfter) || null;
    flySess = { sid, n: 1, armed: new Set(), done: new Set(), onDone: null, onArmed: () => {
      if (miniFly !== f) return;
      clearTimeout(f.armTimer);
      try { ctx.dlog('[minifly] 交接 +' + (Date.now() - f.t0) + 'ms'); } catch (e) {}

      try { o.setOpacity(1); } catch (e) {}
      try { w.setOpacity(DECK_FLY_HIDE); } catch (e) {}
      f.switched = true;
      f.inRun = true;
      try { run(); } catch (e) {}
      f.inRun = false;
      if (w.isDestroyed()) { miniFlyEnd(f); miniRetire(o, false); return; }
      const B = w.getBounds();
      if (flySess && flySess.sid === sid) flySess.onDone = () => miniFlyLand(f);
      f.doneTimer = setTimeout(() => miniFlyLand(f, '回执超时'), MINI_FLY_MS + 1600);
      try { o.webContents.send('fly-ctl', { op: 'morphGo', sid, dur: MINI_FLY_MS, x1: B.x - db.x, y1: B.y - db.y, w1: B.width, h1: B.height, fade: want ? [0.55, 0.90] : [0, 0.35], hold: !want && !cached, expand: !want }); } catch (e) {}

      Promise.race([
        w.webContents.executeJavaScript(DECK_PAINT_JS, false).catch(() => 0),
        new Promise((r) => setTimeout(r, 250)),
      ]).then(() => (miniFly === f ? deckSnapOf(w) : null)).then((sn) => {
        if (!sn || miniFly !== f) return;
        try { ctx.dlog('[minifly] 真画面 +' + (Date.now() - f.t0) + 'ms'); } catch (e) {}
        miniSnapCache.set(kAfter, sn);
        try { o.webContents.send('fly-ctl', { op: 'morphAfter', sid, item: sn }); } catch (e) {}
      });
    } };
    try {
      ctx.dlog('[minifly] 摆替身 +' + (Date.now() - f.t0) + 'ms 缓存=' + (cached ? '有' : '无'));
      o.setOpacity(0);
      o.showInactive();
      raiseTop(o);
      o.webContents.send('fly-ctl', { op: 'morphPrep', sid, x: A.x - db.x, y: A.y - db.y, w: A.width, h: A.height, item: snapA, after: cached, debug: process.env.ORANGE_MINIFLY_DEBUG === '1' });
    } catch (e) { miniFlyBail(f, '代理层异常'); return; }
    f.armTimer = setTimeout(() => miniFlyBail(f, '代理层没摆好'), 300);
  });
}
ctx.miniToggle = (id, on) => {
  const w = cardWins[id];
  if (!w || w.isDestroyed() || !MINI_CARDS.has(id)) return { ok: false, error: '这张卡不能缩小' };
  if (miniFly) miniFlyFinishNow('又点了一下', true);
  const want = on === undefined ? !w._miniAt : !!on;
  if (want !== !!w._miniAt) {



    if (want && !w._miniAt) return ctx.returnCardToSleeve(id);
    else if (!want && w._miniAt) miniExpand(w);
    if (!w.isDestroyed()) broadcastOpenStates();
  } else broadcastOpenStates();
  return { ok: true, mini: want };
};
ipcMain.handle('mini-toggle', (_e, p) => ctx.miniToggle(p && p.id, p && p.on));


ipcMain.handle('mini-get', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  return { mini: !!(w && !w.isDestroyed() && w._miniAt) };
});

ipcMain.on('mini-self', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed() || !w._cardId) return;
  ctx.miniToggle(w._cardId);
});




const ZOOM_CAP_CARDS = new Set(['portrait', 'glow']);
const zoomCap = () => cardScaleNow();
function cardFullscreen(w) {
  if (!w || w.isDestroyed() || !w._cardId || !w._rz || w._miniAt) return;
  if (!canLayout()) return;
  const id = w._cardId;
  const setZ = (z) => { w._rz.zoom = z; try { w.webContents.setZoomFactor(z); w.webContents.send('zoom-var', z); } catch (e) {} };
  pauseSizeGuard(400);
  if (w._fsBack) {
    const bk = w._fsBack; delete w._fsBack;
    setZ(bk.zoom); applyMinSize(w, true);
    w._authSize = [bk.w, bk.h];
    try { w.setBounds({ x: bk.x, y: bk.y, width: bk.w, height: bk.h }); } catch (e) {}
  } else {
    const b = w.getBounds();
    w._fsBack = { x: b.x, y: b.y, w: b.width, h: b.height, zoom: w._rz.zoom };
    const z = Math.min(w._rz.zoom, zoomCap());
    setZ(z); applyMinSize(w, true);
    const wa = screen.getDisplayMatching(b).workArea, m = Math.round(GLASS_INSET * z);
    const nb = { x: wa.x - m, y: wa.y - m, width: wa.width + 2 * m, height: wa.height + 2 * m };
    w._authSize = [nb.width, nb.height];
    try { w.setBounds(nb); } catch (e) {}
  }
  const [aw, ah] = w.getSize(), [ax, ay] = w.getPosition();
  w._authSize = [aw, ah];
  config.cards[id] = Object.assign(config.cards[id] || {}, { x: ax, y: ay, w: aw, h: ah, zoom: w._rz.zoom });
  saveConfig();
  try { w.webContents.send('fullscreen-state', { on: !!w._fsBack }); } catch (e) {}
  try { ctx.dlog('[fullscreen] ' + id + (w._fsBack ? ' 铺满 ' : ' 还原 ') + aw + 'x' + ah + ' @' + ax + ',' + ay + ' z=' + w._rz.zoom.toFixed(3)); } catch (e) {}
}
ipcMain.on('card-fullscreen', (e) => cardFullscreen(BrowserWindow.fromWebContents(e.sender)));


let dragTarget = null;
const DRAG_OFF_X = 70, DRAG_OFF_Y = 24;



function bubbleCursor(sx, sy) {
  let p = null;
  try { p = screen.getCursorScreenPoint(); } catch (e) {}
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x | 0, y: p.y | 0 };
  if (Number.isFinite(sx) && Number.isFinite(sy)) return { x: sx | 0, y: sy | 0 };
  return null;
}
ipcMain.on('bubble-drag-start', (_e, { id, sx, sy }) => {
  if (modById[id] && modById[id].disabled) return;

  if (!canLayout()) { openCard(id, null, true); revealForUser('拖出(锁定降级) ' + id); return; }
  const c = bubbleCursor(sx, sy);
  const win = openCard(id, c ? [c.x - DRAG_OFF_X, c.y - DRAG_OFF_Y] : null, true);
  dragTarget = win || null;
  revealForUser('拖出气泡 ' + id);
});
ipcMain.on('bubble-drag-move', () => {
  if (dragTarget && !dragTarget.isDestroyed()) {
    const c = bubbleCursor();
    if (!c) return;

    const [aw, ah] = dragTarget._authSize || dragTarget.getSize();
    try { holdBounds(dragTarget, c.x - DRAG_OFF_X, c.y - DRAG_OFF_Y, aw, ah); } catch (e) {}
  }
});
ipcMain.on('bubble-drag-end', () => {
  if (dragTarget && !dragTarget.isDestroyed()) {
    reassertZoom(dragTarget);


    const id = dragTarget._cardId;
    if (id) {
      const [px, py] = dragTarget.getPosition();
      config.cards[id] = Object.assign(config.cards[id] || {}, { x: px, y: py, open: true });
      saveConfig();
    }
  }
  dragTarget = null;
});



function openStates() {
  const st = {};
  for (const id in cardWins) {
    if (cardWins[id] && !cardWins[id].isDestroyed() && cardWins[id].isVisible()) st[id] = true;
  }

  for (const s of stacks) {
    if (st[s.active]) for (const m of s.members) st[m] = true;
  }



  if (gatherState && Array.isArray(gatherState.items)) {
    for (const it of gatherState.items) { if (it && cardWins[it.id] && !cardWins[it.id].isDestroyed()) st[it.id] = true; }
  }
  return st;
}





function assertTopmost(tag, hard) {
  try {








    const isTop = (w) => {
      try {
        const real = ctx.win32IsTopmost && ctx.win32IsTopmost(w);
        return real !== false && !!w.isAlwaysOnTop?.();
      } catch (e) {}
      return false;
    };
    const need = (w) => !!w && !w.isDestroyed() && !isTop(w);

    const sup = !!(ctx.cardsTopSuppressed && ctx.cardsTopSuppressed());




    const list = [];
    if (!sup) for (const w of Object.values(ctx.psLayerWindows())) { try { if (need(w)) list.push(w); } catch (e) {} }
    if (need(ballWin)) list.push(ballWin);


    for (const w of backToFront(list)) { try { w.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {} }
    const touched = list.length;




    if (hard || touched) { deckRestackAll(); enforceZOrder(); }
    if (tag) { try { ctx.dlog('[aot] 置顶重申(' + tag + ')' + (hard ? ' [硬]' : '') + ' 实际改动 ' + touched + ' 窗' + (sup ? ' [卡牌撤顶中,仅球/控制台]' : '')); } catch (e) {} }
  } catch (e) {}
}
ctx.assertTopmost = assertTopmost;




let verifyTimers = [];
function verifyCardsTopmost(tag) {
  if (!ctx.win32IsTopmost) return 0;
  if (ctx.cardsTopSuppressed && ctx.cardsTopSuppressed()) return 0;
  const lost = [];
  const managed = ctx.psLayerWindows();
  for (const id in managed) {
    const w = managed[id];
    if (!w || w.isDestroyed() || !w.isVisible()) continue;
    if (ctx.win32IsTopmost(w) !== false) continue;
    lost.push(id);
  }

  for (const w of backToFront(lost.map(id => managed[id]))) { try { w.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {} }
  if (lost.length) { enforceZOrder(); try { ctx.dlog('[aot] 系统位核验补顶(' + tag + '): ' + lost.join(',')); } catch (e) {} }
  return lost.length;
}
function scheduleTopmostVerify(tag) {
  for (const t of verifyTimers) clearTimeout(t);
  verifyTimers = [60, 250, 700].map((ms) => setTimeout(() => verifyCardsTopmost(tag + '+' + ms + 'ms'), ms));
}

ctx.applyCardsTop = (on, reason) => {
  if (on) { assertTopmost('回到PS:' + (reason || ''), false); scheduleTopmostVerify('回到PS'); return; }
  for (const t of verifyTimers) clearTimeout(t);
  verifyTimers = [];



  for (const w of backToFront(Object.values(ctx.psLayerWindows()))) {
    try {
      if (!w || w.isDestroyed()) continue;
      if (w.isAlwaysOnTop && !w.isAlwaysOnTop()) continue;
      w.setAlwaysOnTop(false);
    } catch (e) {}
  }
};


let aotStreak = 0, aotLostCount = 0, aotLastReport = 0;
setInterval(() => {
  try {
    if (!app.isReady()) return;
    const lost = [];

    const chk = (w, name) => { try { if (w && !w.isDestroyed() && w.isVisible() && (!w.isAlwaysOnTop() || (ctx.win32IsTopmost && ctx.win32IsTopmost(w) === false))) lost.push(name); } catch (e) {} };
    chk(ballWin, '球');

    if (!(ctx.cardsTopSuppressed && ctx.cardsTopSuppressed())) for (const [id, w] of Object.entries(ctx.psLayerWindows())) chk(w, id);
    if (lost.length) {
      aotStreak++; aotLostCount++;
      assertTopmost('失守:' + lost.join(','), aotStreak >= 2);
      const now = Date.now();
      if (now - aotLastReport > 60000) {
        aotLastReport = now;
        olog('📌 面板置顶被系统压掉 ' + aotLostCount + ' 次，已自动拉回（PS处于全屏模式？若仍沉底：右键小球→「拉回最前」）', 'err');
      }
    } else aotStreak = 0;
  } catch (e) {}
}, 1000);


ipcMain.on('reassert-top', () => {
  try { if (ctx.fgwatchOverride) ctx.fgwatchOverride(); } catch (e) {}
  assertTopmost('手动拉回', true);
});






function raiseSettingsLayer() {
  const win=cardWins.settings;
  if (!win || win.isDestroyed() || !win.isVisible() || ctx.cardsBuried?.() || (ctx.cardsTopSuppressed?.() && !ctx.win32Owned?.())) return;
  raiseTop(win);
  for (const w of [hubWin,...Object.values(ctx.getSleeveDrawerWindows?.() || {}),ctx.getSleeveMenuWin?.()]) {
    if (w && !w.isDestroyed() && w.isVisible()) raiseTop(w);
  }
}
ctx.raiseSettingsLayer=raiseSettingsLayer;
function raiseLoneCards() {
  try {
    if (ctx.cardsBuried && ctx.cardsBuried()) return;
    const vis = [];
    for (const id in cardWins) { const w = cardWins[id]; if (w && !w.isDestroyed() && w.isVisible()) vis.push(w); }




    const mlOf = (() => { try { return (ctx.miniLaunchMap && ctx.miniLaunchMap()) || {}; } catch (e) { return {}; } })();
    const mlWins = Object.keys(mlOf || {}).filter((k) => { const x = mlOf[k]; return x && !x.isDestroyed() && x.isVisible(); });
    const lone = vis.filter(isLone);
    if ((!lone.length && !mlWins.length) || (lone.length === vis.length && !mlWins.length)) return;
    const rank = ctx.win32ZRank ? ctx.win32ZRank(vis) : new Map();
    let moved = false;


    lone.sort((a,b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
    let previous = null;
    for (const lw of lone) {
      const r = rank.get(lw);
      const covered = r === undefined || vis.some(o => o !== cardWins.settings && !isLone(o) && rank.has(o) && rank.get(o) < r);
      if (covered) {
        if (!previous || !ctx.win32PlaceBelow?.(lw, previous)) raiseTop(lw);
        moved = true;
      }
      previous = lw;
    }
    if (mlWins.length) {
      const all = vis.concat(mlWins);
      const rk = ctx.win32ZRank ? ctx.win32ZRank(all) : new Map();
      for (const mw of mlWins) {
        const card = mlOf[mw._miniLaunchOf] && !mlOf[mw._miniLaunchOf].isDestroyed() ? mlOf[mw._miniLaunchOf] : null;
        if (!card) continue;
        const rc = rk.get(card), rm = rk.get(mw);



        if (rm !== undefined && (rc === undefined || rm < rc)) {
          if (ctx.win32PlaceBelow && ctx.win32PlaceBelow(mw, card)) moved = true;
        }
      }
    }
    if (moved && ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('人像卡压在卡牌之上');
  } catch (e) {}
}





ctx.raiseLoneCards = () => { try { raiseLoneCards(); raiseSettingsLayer(); } catch (e) {} };






function enforceZOrder() {
  try {
    raiseLoneCards();
    raiseSettingsLayer();
    if (!ctx.cardsTopSuppressed?.()) for (const w of [hubWin, ...Object.values(ctx.getSleeveDrawerWindows?.() || {}),ctx.getSleeveMenuWin?.()]) if (w && !w.isDestroyed() && w.isVisible()) raiseTop(w);
    if (ballWin && !ballWin.isDestroyed()) raiseTop(ballWin);
    if (ctx.viewerOnTop) ctx.viewerOnTop();
  } catch {}
}





function raiseCard(w) {
  try {
    if (w && !w.isDestroyed()) raiseTop(w);
    raiseLoneCards();
    raiseSettingsLayer();
  } catch (e) {}
  try {
    if (ballWin && !ballWin.isDestroyed()) raiseTop(ballWin);
    if (ctx.viewerOnTop) ctx.viewerOnTop();
  } catch (e) {}

  try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('开卡/翻卡'); } catch (e) {}
}







function revealForUser(why) {
  try {


    if (!(ctx.cardsBuried && ctx.cardsBuried())) return;
    if (!ctx.fgwatchOverride) return;
    ctx.fgwatchOverride();
    ctx.dlog('[reveal] 用户主动开卡，卡牌正被前台程序埋着→拉回最前 · ' + (why || ''));
  } catch (e) {}
}

function revealIfVisible(id, why) {
  const w = cardWins[id];
  if (w && !w.isDestroyed() && w.isVisible()) revealForUser(why + ' ' + id);
}
ctx.revealForUser = revealForUser;
function broadcastOpenStates() {
  broadcast('card-states', openStates());


}
ipcMain.handle('get-card-states', () => openStates());

ipcMain.on('toggle-hub', () => { try { ctx.dlog('[ball] toggle-hub'); } catch {} toggleHub(); });






let lastLibClickAt = 0;
ctx.libClickAt = () => lastLibClickAt;
ctx.promptLibFill = () => {
  try { ctx.dlog('[wake] 收到词条点击信号'); } catch (e) {}
  lastLibClickAt = Date.now();
  config.gen = Object.assign(config.gen || {}, { libFillAt: lastLibClickAt });
  broadcast('prompt-lib-fill-hint', { at: lastLibClickAt });


  const w = cardWins['prompt-box'];
  if (w && !w.isDestroyed() && w.isVisible()) raiseCard(w);

  setTimeout(() => {
    try { if (Date.now() - lastLibClickAt < 1500) broadcast('gen-vars', config.gen); } catch (e) {}
  }, 60);
};
ipcMain.on('prompt-lib-fill', ctx.promptLibFill);
ipcMain.on('open-hub', () => toggleHub(true));

ipcMain.on('show-card', (_e, id) => {
  if (id === 'ai-gen') id = 'prompt-box';
  cancelReap(id);

  const st0 = stackOf(id);
  if (st0) { stackShow(st0, id); return; }
  const w = cardWins[id];
  ungather(id);
  if (w && !w.isDestroyed()) { if (!w.isVisible()) w.showInactive(); raiseCard(w); }
  else openCard(id);
  broadcastOpenStates();
});


ipcMain.on('prompt-force-fill-request', (_e, txt) => {
  for (const w of Object.values(cardWins)) {
    if (w && !w.isDestroyed()) w.webContents.send('prompt-force-fill', txt);
  }
  if (hubWin && !hubWin.isDestroyed()) hubWin.webContents.send('prompt-force-fill', txt);
});




function hubFollowPos(id) {
  if (id==='settings' || id==='compare' || id==='reel' || id==='collage') return null;
  const c = config.cards[id];
  if (!c || !Array.isArray(c.hubAt) || !Array.isArray(config.hubPos)) return null;
  const dx = ((config.hubPos[0] - c.hubAt[0]) | 0), dy = ((config.hubPos[1] - c.hubAt[1]) | 0);
  c.hubAt = null;
  if (!dx && !dy) return null;
  let nx = (c.x | 0) + dx, ny = (c.y | 0) + dy;
  try {
    const wa = screen.getDisplayMatching({ x: nx, y: ny, width: (c.w | 0) || 300, height: (c.h | 0) || 200 }).workArea;
    nx = Math.min(Math.max(nx, wa.x - 40), wa.x + wa.width - 80);
    ny = Math.min(Math.max(ny, wa.y - 10), wa.y + wa.height - 60);
  } catch (e) {}
  c.x = nx; c.y = ny;
  return [nx, ny];
}


ipcMain.on('open-card', (_e, id) => {  try { ctx.dlog('[hub] open-card ' + id); } catch {}
  if (id === 'ai-gen') id = 'prompt-box';
  if (modById[id] && modById[id].disabled) return;
  enforceZOrder();

  if (stackOf(id) && stackToggle(id)) { revealIfVisible(id, '点气泡·堆牌'); return; }
  const w = cardWins[id];

  if (w && !w.isDestroyed() && ungather(id)) {
    w.show();
    revealForUser('点气泡·收纳中取出 ' + id);
    broadcastOpenStates();
    return;
  }
  if (w && !w.isDestroyed() && w.isVisible()) {
    w.hide();
    scheduleReap(id);
    if (config.cards[id]) {
      config.cards[id].open = false;

      config.cards[id].hubAt = Array.isArray(config.hubPos) ? config.hubPos.slice() : null;

      config.cardClosedByUser = Object.assign({}, config.cardClosedByUser || {}, { [id]: true });
      saveConfig();
    }
  } else if (w && !w.isDestroyed()) {
    cancelReap(id);
    const fp = hubFollowPos(id);
    if (fp) { try { markProgMove(w); w.setPosition(fp[0], fp[1]); } catch (e) {} saveConfig(); }
    w.show();
    raiseCard(w);
    revealForUser('点气泡·show ' + id);
    if (config.cards[id]) { config.cards[id].open = true; saveConfig(); }

    if (config.cardClosedByUser && config.cardClosedByUser[id]) { delete config.cardClosedByUser[id]; saveConfig(); }
  } else {
    hubFollowPos(id);
    openCard(id, null, true);
    revealForUser('点气泡·新建 ' + id);
  }
  broadcastOpenStates();
});

ipcMain.handle('test-gather-debug', () => (ctx.gatherDebug ? ctx.gatherDebug() : null));


ipcMain.handle('test-card-visible', (_e, id) => {
  const w = cardWins[id];
  return { ok: true, visible: !!(w && !w.isDestroyed() && w.isVisible()), exists: !!(w && !w.isDestroyed()) };
});
ipcMain.handle('test-close-card', (_e, id) => {
  const w = cardWins[id];
  if (!w || w.isDestroyed()) return { ok: true, note: '本来就没开' };
  try { w.hide(); } catch (e) {}
  scheduleReap(id);
  if (config.cards[id]) { config.cards[id].open = false; saveConfig(); }
  broadcastOpenStates();
  return { ok: true, id };
});
ipcMain.on('close-self', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (w._cardId && ctx.returnCardToSleeve) { ctx.returnCardToSleeve(w._cardId); return; }
  if (w === hubWin) { w.hide(); config.hubOpen = false; saveConfig(); }
  else {


    const cid = w._cardId;
    if (cid) { config.cardClosedByUser = Object.assign({}, config.cardClosedByUser || {}, { [cid]: true }); saveConfig(); }

    if (cid && !stackOf(cid) && ctx.keepOnClose && ctx.keepOnClose(cid)) {
      w.hide();
      scheduleReap(cid);
      if (config.cards[cid]) { config.cards[cid].open = false; saveConfig(); }
      broadcastOpenStates();
      return;
    }
    w.close();
  }
});


let ballDragTimer = null, ballDragOff = null, ballTick = 0;
ctx.returnCardToSleeve = (id) => {
  const w = cardWins[id];
  if (!w || w.isDestroyed()) return { ok: false };
  if (stackOf(id)) stackDetach(id);
  if (w._miniAt) miniExpand(w);
  const b = w.getBounds();
  const size = w._settling && w._authSize ? w._authSize : [b.width, b.height];
  const geometry = { x: b.x, y: b.y, w: size[0], h: size[1], zoom: w._rz?.zoom || 1 };

  const hubAt = Array.isArray(config.hubPos) ? config.hubPos.slice() : null;
  config.cards[id] = { ...config.cards[id], ...geometry, hubAt, open: false, miniBack: null, miniHome: null };
  config.cardClosedByUser = { ...config.cardClosedByUser, [id]: true };
  w.hide();
  delete w._miniHome;
  scheduleReap(id);
  if (!hubWin || hubWin.isDestroyed()) toggleHub(true);
  else if (!hubWin.isVisible() && !gatherState) hubWin.showInactive();
  saveConfig();
  broadcastOpenStates();
  return { ok: true, mini: false, returned: true };
};
function ballFollowTick() {
  if (!ballWin || ballWin.isDestroyed() || !ballDragOff) { clearInterval(ballDragTimer); ballDragTimer = null; return; }







  if (++ballTick % 5 === 0) {
    const nat = ctx.win32 && ctx.win32();
    if (nat && nat.GetAsyncKeyState) {
      if ((nat.GetAsyncKeyState(1) & 0x8000) === 0) { endBallDrag('主进程检测到已松手'); return; }
    }
  }
  const p = screen.getCursorScreenPoint();
  let cx = p.x + ballDragOff.dx, cy = p.y + ballDragOff.dy;
  try {
    const wa = screen.getDisplayNearestPoint(p).workArea;
    cx = Math.min(Math.max(cx, wa.x + 20), wa.x + wa.width - 20);
    cy = Math.min(Math.max(cy, wa.y + 20), wa.y + wa.height - 20);
  } catch {}


  const bx = (cx - BALL_WW / 2) | 0, by = (cy - BALL_WH / 2) | 0;
  let bsz = [0, 0];
  try { bsz = ballWin.getSize(); } catch (e) {}
  if (Math.abs(bsz[0] - BALL_WW) <= 1 && Math.abs(bsz[1] - BALL_WH) <= 1) moveWin(ballWin, bx, by, false, p);
  else { ballWin.setBounds({ x: bx, y: by, width: BALL_WW, height: BALL_WH }); moveWin(ballWin, bx, by, false, p); }
  if (ballFixSize('跟着光标走')) moveWin(ballWin, bx, by, false, p);
  config.ballPos = [(cx - BALL_WIN / 2) | 0, (cy - BALL_WIN / 2) | 0];
}
ipcMain.on('ball-drag-start', () => {
  cancelStagedFlight();
  if (!canMoveBall()) return;
  const c0 = screen.getCursorScreenPoint();
  const b = ballWin.getBounds();
  ballDragOff = { dx: b.x + b.width / 2 - c0.x, dy: b.y + b.height / 2 - c0.y };
  ballTick = 0;
  clearInterval(ballDragTimer);
  ballDragTimer = setInterval(ballFollowTick, 8);
});


function endBallDrag(why) {
  const was = !!ballDragOff;
  clearInterval(ballDragTimer);
  ballDragTimer = null; ballDragOff = null;
  if (!was) return;

  if (ballWin && !ballWin.isDestroyed()) {
    try {
      const [bx, by] = ballWin.getPosition();
      ballWin.setBounds({ x: bx, y: by, width: BALL_WW, height: BALL_WH });
      ballFixSize('拖动开始');
      ballWin.webContents.setZoomFactor(1);
    } catch {}
  }

  if (why) { try { ctx.dlog('[ball] 拖动收尾：' + why); } catch (e) {} }
  saveConfig();
}
ipcMain.on('ball-drag-end', () => { endBallDrag(''); });





function openBallMenu(open) {
  if (!canBallMenu()) return;
  if (!!open === !!ballWin._menuOpen) return;
  if (open) {
    const b = ballWin.getBounds();
    const bcx = b.x + b.width / 2, bcy = b.y + b.height / 2;
    let wa;
    try { wa = screen.getDisplayMatching(b).workArea; } catch { return; }
    const side = bcx > wa.x + wa.width / 2 ? 'left' : 'right';
    const below = bcy + 300 <= wa.y + wa.height;
    ballWin._menuOpen = true;
    menuAwayTicks = 0;
    enforceZOrder();
    ballWin.webContents.send('ball-menu-state', { open: true, side, below });
  } else {
    ballWin._menuOpen = false;
    ballWin._passRects = [];
    ballWin.webContents.send('ball-menu-state', { open: false });


    try { if (ctx.returnForeground) ctx.returnForeground(); } catch (e) {}
  }
}
ipcMain.on('ball-menu', (_e, p) => openBallMenu(p && p.open));



let gatherState = null;
let gatherAnim = null;
let gatherPhase = null;
let releaseDone = null;
let sleeveAnchorPending = false;
function fireGatherHooks(mode) {
  for (const f of ctx.gatherHooks || []) { try { f(mode); } catch (e) { try { ctx.dlog('[gather-hook] ' + (e && e.message)); } catch (e2) {} } }
}
function fireReleaseDone() {
  if (ballWin && !ballWin.isDestroyed()) ballWin.hide();
  const f = releaseDone; releaseDone = null;
  if (!f) return;
  try { f(); } catch (e) { try { ctx.dlog('[release] 收尾回调异常: ' + (e && e.message)); } catch (e2) {} }
}

const easeInQuart = (t) => t * t * t * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const GATHER_DURATION = 300, RELEASE_DURATION = 270;
const flightFrames = [];
const gatherVisible = (t, opening) => opening ? 1 - Math.pow(1 - t, 4) : 1 - t * t * (3 - 2 * t);
function gatherFrames(opening) {
  return flightFrames[+opening] ||= Array.from({ length: 61 }, (_, index) => {
    const offset = index / 60, visible = gatherVisible(offset, opening);
    return { offset, visible, scale: Math.pow(visible, .9), opacity: Math.min(1, visible / .14) };
  });
}

function animateFly(moves, dur, done, opening = true) {
  clearInterval(gatherAnim);
  const list = moves.filter((m) => m.win && !m.win.isDestroyed()
    && Number.isFinite(m.x0) && Number.isFinite(m.y0)
    && Number.isFinite(m.x1) && Number.isFinite(m.y1));
  if (!list.length) { if (done) done(); return; }
  pauseSizeGuard(dur + 400);
  const t0 = Date.now();
  gatherAnim = setInterval(() => {
    const t = Math.min(1, (Date.now() - t0) / dur);
    const visible = gatherVisible(t, opening), k = opening ? visible : 1 - visible;
    const batch = [];
    for (const m of list) {
      if (m.win.isDestroyed() || m.sleeve) continue;
      const x = Math.round(m.x0 + (m.x1 - m.x0) * k), y = Math.round(m.y0 + (m.y1 - m.y0) * k);
      if (m.lastX === x && m.lastY === y) continue;
      m.lastX = x; m.lastY = y;
      markProgMove(m.win);
      batch.push({ win: m.win, x, y });
    }
    if (batch.length) moveMany(batch, true);
    if (t >= 1) {
      clearInterval(gatherAnim);
      gatherAnim = null;
      if (done) done();
    }
  }, 8);
}

function sweepGhosts(tag) {
  for (const w of BrowserWindow.getAllWindows()) {
    try {

      if (!w.isDestroyed() && !w._isFly && w.isVisible() && w.getOpacity() < 0.99) {
        ctx.dlog('[ghost] ' + (tag || '') + ' 扫到隐形窗 opacity=' + w.getOpacity().toFixed(2) + ' 已恢复');
        w.setOpacity(1);
      }
    } catch {}
  }
}



function makeFlyOverlay(disp, bounds) {
  const w = new BrowserWindow(glassWinOpts({
    ...bounds,
    show: false,
  }));
  fixCreateSize(w, bounds.width, bounds.height, bounds.x, bounds.y, '飞行代理层');
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setIgnoreMouseEvents(true);
  w._display = disp;
  w._shots = new Map();
  w._area = w.getBounds();
  w._ready = false;
  w._isFly = true;
  w.webContents.once('did-finish-load', () => {
    w._ready = true;


    try {
      if (w.isDestroyed() || w.isVisible()) return;
      w.setOpacity(0); w.showInactive();
      setTimeout(() => { try { if (!w.isDestroyed() && !w._busy) quietHide(w); } catch (e) {} }, 400);
    } catch (e) {}
  });

  w.webContents.on('render-process-gone', () => { w._ready = false; try { if (!w.isDestroyed()) w.destroy(); } catch (e) {} });
  w.loadFile(path.join(ctx.SRC, 'renderer', 'flyover.html'));
  return w;
}




const flyPool = new Map();
let flyPoolStale = false;
function sameDisp(a, b) {
  return !!(a && b && a.scaleFactor === b.scaleFactor && a.bounds.x === b.bounds.x && a.bounds.y === b.bounds.y
    && a.bounds.width === b.bounds.width && a.bounds.height === b.bounds.height);
}
function poolOverlay(disp, bounds = disp.bounds) {
  const o = flyPool.get(disp.id);
  if (o && !o.isDestroyed() && sameDisp(o._display, disp)) {
    if (!o._busy && !sameBounds(o._area, bounds)) {
      o.setBounds(bounds);
      o._area = o.getBounds();
    }
    return o;
  }
  try { if (o && !o.isDestroyed()) o.destroy(); } catch (e) {}
  const n = makeFlyOverlay(disp, bounds);
  flyPool.set(disp.id, n);
  return n;
}
function resetFlyPool() {
  cancelStagedFlight();
  if (gatherAnim || gatherPhase || gatherState) { flyPoolStale = true; return; }
  flyPoolStale = false;

  let disps = [];
  try { disps = screen.getAllDisplays(); } catch (e) {}
  for (const [id, o] of flyPool) {
    const d = disps.find((x) => x.id === id);
    if (o && !o.isDestroyed() && d && sameDisp(o._display, d)) continue;
    try { if (o && !o.isDestroyed()) o.destroy(); } catch (e) {}
    flyPool.delete(id);
  }
}
function visibleFlightCards(keep) {
  const cards = [];
  for (const [id, win] of [['__hub', hubWin], ...Object.entries(cardWins)]) {
    if (keep?.has(id) || !win || win.isDestroyed() || !win.isVisible()) continue;
    const b = win.getBounds();
    cards.push({ id, win, idx: win.webContents.id, x: b.x, y: b.y, sw: b.width, sh: b.height,
      live: true, z: win.webContents.getZoomFactor() || 1 });
  }
  return cards;
}

function prepareGatherOverlays() {
  const cards = visibleFlightCards();
  if (!cards.length) return;
  const b = (cards.find(c => c.id === '__hub')?.win || ballWin).getBounds();
  for (const { display, bounds } of flightAreas(screen.getAllDisplays(), cards, b.x + b.width / 2, b.y + b.height / 2)) {
    warmOverlay(display, bounds);
  }
}

function warmOverlay(display, bounds) {
  const overlay = poolOverlay(display, bounds);
  if (overlay._busy || overlay._warming) return;
  const park = () => {
    overlay._warming = false;
    if (!overlay.isDestroyed() && !overlay._busy) parkOverlay(overlay, 'park');
  };
  if (overlay._ready) park();
  else {
    overlay._warming = true;
    overlay.webContents.once('did-finish-load', park);
  }
}

function standbyDisplay(o) {
  const owner = gatherState ? ballWin : hubWin;
  if (appQuitting || !owner || owner.isDestroyed() || !owner.isVisible()) return false;
  const b = owner.getBounds();
  return screen.getDisplayNearestPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }).id === o._display.id;
}

let stagedFlight = null, stageDelay = null;
function cancelStagedFlight() {
  clearTimeout(stageDelay);
  stageDelay = null;
  const s = stagedFlight;
  if (!s) return;
  stagedFlight = null;
  clearTimeout(s.expire);
  destroyGatherProxy(s);
}

ipcMain.on('sleeve-gather-prepare', (event, phase, point) => {
  const opening = event.sender === ballWin?.webContents;
  if (!opening && event.sender !== hubWin?.webContents) return;
  if (opening !== !!gatherState || gatherAnim || gatherPhase || sleeveAnchorPending) return;
  if (phase === 'cancel') { cancelStagedFlight(); return; }
  if (opening && !gatherState.proxyOk) return;
  if (bootDeferring || dragActive || ballDragOff || deckFly || miniFly || flySess) return;
  if (stagedFlight && performance.now() - stagedFlight.started < 300) return;
  cancelStagedFlight();
  if (!phase) {
    if (!opening) prepareGatherOverlays();
    return;
  }
  const prepare = () => {
    stageDelay = null;
    if (opening !== !!gatherState || gatherAnim || gatherPhase || sleeveAnchorPending
        || dragActive || ballDragOff || deckFly || miniFly || flySess || appQuitting) return;
    try { stageFlight(opening, point); }
    catch { cancelStagedFlight(); }
  };
  if (phase === 'press') prepare();
  else if (phase === 'enter') stageDelay = setTimeout(prepare, 18);
});

function parkOverlay(o, op) {
  try {
    if (!o || o.isDestroyed()) return;
    o._busy = false;
    o._flightToken = null;
    o.setOpacity(0);
    quietHide(o);
    if (op !== 'park') o._shots.clear();
    o.webContents.send('fly-ctl', { op: op || 'clear' });
    if (op === 'park' && o._shots.size && !o._dropShots) {
      o._dropShots = setTimeout(() => {
        o._dropShots = null;
        if (o.isDestroyed() || o._busy) return;
        o._shots.clear();
        o.webContents.send('fly-ctl', { op: 'discardShots' });
      }, 6000);
    }
    clearTimeout(o._idleRelease);
    clearTimeout(o._compact);
    o._compact = setTimeout(() => {
      if (o.isDestroyed() || o._busy || o._area.width * o._area.height <= 4096) return;
      try {
        o.setBounds({ ...o._area, width: 64, height: 64 });
        o._area = o.getBounds();
      } catch {}
    }, 3200);
    const releaseIdle = () => {
      if (o.isDestroyed() || o._busy) return;
      if (gatherAnim || gatherPhase || standbyDisplay(o)) {
        o._idleRelease = setTimeout(releaseIdle, 30000);
        return;
      }
      for (const [id, win] of flyPool) if (win === o) flyPool.delete(id);
      o._expired = true;
      o.destroy();
    };
    o._idleRelease = setTimeout(releaseIdle, 30000);
  } catch (e) {}
}
function destroyGatherProxy(gs) {
  if (!gs || !Array.isArray(gs.overlays)) return;
  for (const o of gs.overlays) parkOverlay(o, 'clear');
  gs.overlays = [];
  if (flyPoolStale) setTimeout(resetFlyPool, 0);
}



function retireGatherProxy(gs, reuse = false) {
  if (!gs || !Array.isArray(gs.overlays)) return;
  for (const o of gs.overlays) {
    try {
      if (!o || o.isDestroyed()) continue;
      o.setOpacity(0);
      o._busy = false;
      const tok = o._parkTok = {};
      setTimeout(() => {
        if (o.isDestroyed() || o._parkTok !== tok || o._busy) return;
        const bytes = [...o._shots.values()].reduce((n, entry) => n + entry.bytes, 0);
        const keep = reuse && bytes > 0 && bytes <= 16 * 1024 * 1024;
        parkOverlay(o, keep ? 'park' : 'clear');
      }, 80);
    } catch (e) {}
  }
  gs.overlays = [];
  if (flyPoolStale) setTimeout(resetFlyPool, 160);
}

function takeOverlay(o) {
  clearTimeout(o._idleRelease);
  clearTimeout(o._compact);
  clearTimeout(o._dropShots);
  o._dropShots = null;
  o._parkTok = null;
  o._busy = true;
}

function waitForOverlay(o) {
  if (o._ready || o.isDestroyed()) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      if (!o.isDestroyed()) o.webContents.removeListener('did-finish-load', done);
      resolve();
    };
    const timer = setTimeout(done, 700);
    o.webContents.once('did-finish-load', done);
  });
}

function reserveFlight(gs, cards, cx, cy) {
  gs.overlays = [];
  gs.proxyOk = false;
  gs.token = {};
  const plans = flightAreas(screen.getAllDisplays(), cards, cx, cy);
  for (const { display, bounds, ids } of plans) {
    const o = poolOverlay(display, bounds);
    if (o._busy) throw Error('动画窗口占用中');
    takeOverlay(o);
    o._flightToken = gs.token;
    o._flightIds = ids;
    o._flightBounds = bounds;
    gs.overlays.push(o);
  }
  gs.flightCenter = { cx, cy };
}

async function streamFlight(gs, cards) {
  const { overlays, token } = gs;
  const owns = o => !o.isDestroyed() && o._flightToken === token && o._busy;
  if (!overlays.length) return false;
  const ready = Promise.all(overlays.map(async o => {
    await waitForOverlay(o);
    if (gs.overlays !== overlays || !owns(o) || !o._ready) return false;
    for (const i of o._shots.keys()) if (!o._flightIds.has(i)) o._shots.delete(i);
    o.webContents.send('fly-ctl', { op: 'begin', ids: [...o._flightIds] });
    return true;
  })).then(results => results.every(Boolean)).catch(() => false);
  const sent = await Promise.all(cards.map(async it => {
    const targets = overlays.filter(o => o._flightIds.has(it.idx));
    if (!targets.length) return true;
    try {
      const image = await it.win.webContents.capturePage();
      if (image.isEmpty() || !await ready || gs.overlays !== overlays || it.win.isDestroyed() || !targets.every(owns)) return false;
      const { width, height } = image.getSize();
      it.bw = width; it.bh = height;

      const bmp = image.getBitmap();
      if (!width || !height || bmp.length !== width * height * 4 || bmp[3] >= 250) return false;
      const key = bmp.length <= 16 * 1024 * 1024 ? frameKey(it, bmp) : null;
      for (const o of targets) {
        if (key && o._shots.get(it.idx)?.key === key) continue;
        o.webContents.send('fly-prep', { i: it.idx, key, w: it.sw, h: it.sh, bw: width, bh: height, bmp });
        o._shots.set(it.idx, { key, bytes: bmp.length });
      }
      return true;
    } catch { return false; }
  }));
  return gs.overlays === overlays && sent.every(Boolean) && await ready;
}

function flightOrder(cards) {
  if (!ctx.win32ZRank) return;
  try {
    const rank = ctx.win32ZRank(cards.map(it => it.win));
    cards.sort((a, b) => (rank.get(b.win) ?? 1e9) - (rank.get(a.win) ?? 1e9));
  } catch {}
}

function initFlightSession(sid, overlays) {
  return { sid, n: overlays.length, armed: new Set(), done: new Set(),
    senders: new Set(overlays.map(o => o.webContents.id)) };
}

function sendFlight(session, overlays, cards, cx, cy, opening) {
  for (const o of overlays) {
    takeOverlay(o);
    if (!sameBounds(o._area, o._flightBounds)) {
      o.setBounds(o._flightBounds);
      o._area = o.getBounds();
    }
    const db = o._area;
    const items = cards.filter(c => o._flightIds.has(c.idx)).map(c => {
      const base = { i: c.idx, key: o._shots.get(c.idx)?.key, sleeve: c.id === '__hub',
        vertical: config.sleeve.orientation === 'vertical', z: c.z };
      const x = c.x - db.x, y = c.y - db.y;
      return opening ? { ...base, x0: Math.round(cx - c.sw / 2) - db.x, y0: Math.round(cy - c.sh / 2) - db.y, x1: x, y1: y }
        : { ...base, x, y, w: c.sw, h: c.sh };
    });
    o.setOpacity(0);
    o.showInactive();
    raiseTop(o);
    const sid = session.sid;
    if (opening) o.webContents.send('fly-data', { sid, dur: RELEASE_DURATION, frames: gatherFrames(true), items });
    else o.webContents.send('fly-ctl', { op: 'gather', sid, bx: cx - db.x, by: cy - db.y, frames: gatherFrames(false), items });
  }
}

function stageFlight(opening, point) {
  const owner = opening ? ballWin : hubWin;
  if (!owner || owner.isDestroyed() || !owner.isVisible()) return;
  const b = owner.getBounds(), z = owner.webContents.getZoomFactor();
  if (!opening && (!Number.isFinite(point?.x) || !Number.isFinite(point?.y))) return;
  const cx = opening ? b.x + b.width / 2 : Math.round(b.x + point.x * z);
  const cy = opening ? b.y + b.height / 2 : Math.round(b.y + point.y * z);
  const cards = opening ? [] : visibleFlightCards();
  if (opening) {
    for (const it of gatherState.items) {
      if (!it.live || !it.win || it.win.isDestroyed() || it.win.isVisible()) return;
      cards.push({ ...it });
    }
  }
  if (!cards.length) return;
  const s = stagedFlight = { opening, cards, orientation: config.sleeve.orientation, started: performance.now() };
  reserveFlight(s, cards, cx, cy);
  if (!s.overlays.length) return cancelStagedFlight();
  Object.assign(s, initFlightSession(++flySid, s.overlays));
  s.expire = setTimeout(() => { if (stagedFlight === s) cancelStagedFlight(); }, 500);
  s.onFailed = () => { if (stagedFlight === s) cancelStagedFlight(); };
  const reusable = opening && !gatherState.refreshShots && !flyPoolStale && s.overlays.every(o => o._ready
    && [...o._flightIds].every(i => o._shots.has(i)));
  const ready = reusable ? Promise.resolve(true) : streamFlight(s, cards);
  ready.then(ok => {
    if (stagedFlight !== s && flySess !== s) return;
    if (!ok || cards.some(c => c.win.isDestroyed())) return s.onFailed();
    flightOrder(cards);
    sendFlight(s, s.overlays, cards, cx, cy, opening);
  }).catch(() => s.onFailed());
}

function claimFlight(gs, cards, cx, cy, opening) {
  clearTimeout(stageDelay);
  stageDelay = null;
  const s = stagedFlight;
  if (!s) return null;
  const match = s.opening === opening && s.orientation === config.sleeve.orientation
    && Math.abs(s.flightCenter.cx - cx) <= 1 && Math.abs(s.flightCenter.cy - cy) <= 1
    && s.overlays.every(o => !o.isDestroyed() && o._busy && o._flightToken === s.token)
    && s.cards.length === cards.length && cards.every(c => s.cards.some(old => c.idx === old.idx
      && c.win === old.win && c.x === old.x && c.y === old.y && c.sw === old.sw && c.sh === old.sh && c.z === old.z));
  if (!match || performance.now() - s.started > 500) { cancelStagedFlight(); return null; }
  clearTimeout(s.expire);
  stagedFlight = null;
  for (const o of gs.overlays || []) if (!s.overlays.includes(o)) parkOverlay(o, 'clear');
  gs.overlays = s.overlays;
  gs.flightCenter = s.flightCenter;
  return s;
}

let flySess = null;
ipcMain.on('fly-ack', (e, d) => {
  if (d && d.phase === 'dbg') { try { ctx.dlog('[fly-dbg] ' + d.what); } catch (er) {} return; }
  const s = stagedFlight && d?.sid === stagedFlight.sid ? stagedFlight : flySess;
  if (!s || !d || d.sid !== s.sid) return;
  const id = e.sender.id;
  if (s.senders && !s.senders.has(id)) return;
  if (d.phase === 'failed') { s.onFailed?.(); return; }
  if (d.phase === 'armed') { s.armed.add(id); if (s.armed.size >= s.n && s.onArmed) { const f = s.onArmed; s.onArmed = null; f(); } }
  else if (d.phase === 'done') { s.done.add(id); if (s.done.size >= s.n && s.onDone) { const f = s.onDone; s.onDone = null; f(); } }
});

function ungather(id, keepPos) {
  if (!gatherState) return false;
  const i = gatherState.items.findIndex((it) => it.id === id);
  if (i < 0) return false;
  cancelStagedFlight();
  const it = gatherState.items[i];
  try { if (!keepPos && it.win && !it.win.isDestroyed() && Number.isFinite(it.x) && Number.isFinite(it.y)) { markProgMove(it.win); it.win.setPosition(it.x | 0, it.y | 0); } } catch (e) {}
  sendFx(it.win, { mode: 'unfreeze' });
  gatherState.items.splice(i, 1);
  if (!gatherState.items.length) { destroyGatherProxy(gatherState); gatherState = null; }
  return true;
}




function pruneGathered(why) {
  if (!gatherState || !Array.isArray(gatherState.items)) return;
  const out = [];
  gatherState.items = gatherState.items.filter((it) => {
    const w = it && it.win;
    if (!w || w.isDestroyed()) return false;
    let shown = false;
    try { shown = w.isVisible() && w.getOpacity() >= 0.5; } catch (e) {}
    if (shown) { out.push(it.id); sendFx(w, { mode: 'unfreeze' }); }
    return !shown;
  });
  if (out.length) { try { ctx.dlog('[gather] ⚠收纳清单里的卡已在外面，摘出不动(' + why + ')：' + out.join(',')); } catch (e) {} }
  if (!gatherState.items.length) { destroyGatherProxy(gatherState); gatherState = null; }
}

const sendFx = (w, payload) => { try { if (w && !w.isDestroyed()) w.webContents.send('gather-fx', payload); } catch {} };
const ballFx = (mode) => { try { if (ballWin && !ballWin.isDestroyed()) ballWin.webContents.send('ball-fx', { mode }); } catch {} };

let flySid = 0;

function gatherAll(after, keep) {
  ctx.hideReferenceDrawer?.();
  if (gatherAnim || gatherPhase) return;
  scaleSessEnd();
  deckFlyFinishNow('收纳');
  const b = ballWin.getBounds();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const wins = visibleFlightCards(keep);
  if (!wins.length) { cancelStagedFlight(); if (after) after(); return; }
  pauseSizeGuard(400 + GATHER_DURATION + 500);
  const items = wins.slice();
  const moves = wins.map(({ win, id, x, y, sw, sh }) => ({
    win, sleeve: id === '__hub', x0: x, y0: y, x1: cx - sw / 2, y1: cy - sh / 2,
  }));

  if (gatherState) {
    destroyGatherProxy(gatherState);
    for (const old of gatherState.items) {

      if (!items.some((n) => n.id === old.id)) items.push({ id: old.id, win: old.win, x: old.x, y: old.y });
    }
  }
  gatherState = { items };

  const gs = gatherState, live = items.filter(it => it.live);
  const staged = claimFlight(gs, live, cx, cy, false);
  try { if (!staged) reserveFlight(gs, live, cx, cy); }
  catch { destroyGatherProxy(gs); }

  const finish = () => {

    for (const { win } of wins) {
      if (win.isDestroyed()) continue;
      if (win.isVisible()) quietHide(win);
      if (win.getOpacity() !== 1) win.setOpacity(1);
      sendFx(win, { mode: 'reset' });
    }
    broadcastOpenStates();
    fireGatherHooks('gather');
    if (after) after();
  };

  const realGather = () => {
    const frames = gatherFrames(false);
    for (const m of moves) sendFx(m.win, { mode: 'gather', dur: GATHER_DURATION, frames });
    animateFly(moves, GATHER_DURATION, finish, false);
  };



  const t0 = Date.now();
  for (const { win } of wins) sendFx(win, { mode: 'freeze' });
  ballFx('inhale');
  if (!gs.overlays.length) {
    gatherPhase = setTimeout(() => { gatherPhase = null; realGather(); }, 0);
    return;
  }
  const sid = staged?.sid ?? ++flySid;
  let phase = 'wait';
  const fallback = (why) => {
    if (phase !== 'wait') return;
    phase = 'fallback';
    clearTimeout(gatherPhase); gatherPhase = null;
    if (flySess && flySess.sid === sid) flySess = null;

    destroyGatherProxy(gs);
    try { ctx.dlog('[proxy] 代理收纳没赶上(' + why + ')，使用窗口归拢'); } catch (e) {}
    gatherPhase = setTimeout(() => { gatherPhase = null; realGather(); }, 0);
  };
  const flip = () => {
    if (phase !== 'wait') return;
    if (gs.overlays.some(o => o.isDestroyed())) return fallback('动画窗口已关闭');
    gs.proxyOk = true;
    phase = 'flown';
    clearTimeout(gatherPhase); gatherPhase = null;
    const pre = Date.now() - t0, DUR = GATHER_DURATION;


    for (const o of gs.overlays) {
      try {
        o.setOpacity(1);
        o.webContents.send('fly-ctl', { op: 'go', sid, dur: DUR, pre, frames: gatherFrames(false) });
      } catch {}
    }
    for (const { win } of wins) {
      if (win.isDestroyed()) continue;
      quietHide(win);
      if (win.isVisible()) win.setOpacity(0);
    }
    const end = () => {
      if (gatherPhase) { clearTimeout(gatherPhase); gatherPhase = null; }
      if (flySess && flySess.sid === sid) flySess = null;
      for (const o of gs.overlays) parkOverlay(o, 'park');
      try { ctx.dlog('[proxy] 代理收纳 ' + wins.length + '张 · ' + gs.overlays.length + '屏 · 前奏' + pre + 'ms'); } catch (e) {}
      finish();
    };
    if (flySess && flySess.sid === sid) flySess.onDone = end;
    gatherPhase = setTimeout(end, DUR + 400);
  };
  gatherPhase = setTimeout(() => fallback('超时'), 900);
  if (staged) {
    flySess = staged;
    staged.onFailed = () => fallback('画面未就绪');
    staged.onArmed = flip;
    if (staged.armed.size === staged.n) flip();
    return;
  }
  streamFlight(gs, live).catch(() => false).then((ok) => {
    if (phase !== 'wait') return;
    if (!ok || gs.overlays.some(o => o.isDestroyed() || !o._ready)) { fallback('快照不可用'); return; }
    if (live.some(it => it.win.isDestroyed())) { fallback('卡片已关闭'); return; }

    flightOrder(live);
    flySess = initFlightSession(sid, gs.overlays);
    flySess.onArmed = flip;
    flySess.onFailed = () => fallback('画面未就绪');
    try { sendFlight(flySess, gs.overlays, live, cx, cy, false); }
    catch { fallback('动画窗口已关闭'); }
  });
}



async function releaseAll(direct = false) {
  scaleSessEnd();
  if (gatherAnim || gatherPhase || !gatherState) return;
  miniFlyFinishNow('释放');
  pruneGathered('释放');
  if (!gatherState) { broadcastOpenStates(); return; }
  pauseSizeGuard(RELEASE_DURATION + 600);
  const b = ballWin.getBounds();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const gs = gatherState;
  const items = gs.items;
  gatherState = null;
  const moves = [];
  for (const it of items) {
    if (!it.win || it.win.isDestroyed()) continue;
    if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) {

      try { if (!it.win.isVisible()) it.win.showInactive(); it.win.setOpacity(1); } catch {}
      continue;
    }
    const wb = it.win.getBounds();


    let tx = it.x, ty = it.y;
    try {
      if (!isReachable(tx, ty, wb.width, wb.height)) {
        const [dx, dy] = nudgeIntoView(tx, ty, wb.width, wb.height);
        tx = (tx + dx) | 0; ty = (ty + dy) | 0;
        try { ctx.dlog('[gather] 释放目标不可达(屏幕变了) ' + (it.id || '') + ' → 搬回 (' + tx + ',' + ty + ')'); } catch (e) {}
      }
    } catch (e) {}
    moves.push({
      win: it.win,
      x0: Math.round(cx - wb.width / 2), y0: Math.round(cy - wb.height / 2),
      x1: tx, y1: ty,
      idx: it.idx, id: it.id, sw: wb.width, sh: wb.height, x: tx, y: ty,
      changed: it.sw !== wb.width || it.sh !== wb.height || tx !== it.x || ty !== it.y,
      sleeve: it.id === '__hub', z: it.z,
    });
  }
  if (direct) cancelStagedFlight();
  else ballFx('exhale');

  const staged = !direct && claimFlight(gs, moves, cx, cy, true);
  if (!direct && !staged && gs.proxyOk && moves.length && (gs.refreshShots || flyPoolStale || gs.flightCenter.cx !== cx || gs.flightCenter.cy !== cy
      || moves.some(m => m.changed) || gs.overlays.some(o => o._expired || (!o.isDestroyed() && !o._shots.size)))) {
    destroyGatherProxy(gs);
    gatherPhase = setTimeout(() => {}, 1000);
    let timer;
    try {
      reserveFlight(gs, moves, cx, cy);
      gs.proxyOk = await Promise.race([streamFlight(gs, moves), new Promise(r => { timer = setTimeout(() => r(false), 800); })]);
    } catch { gs.proxyOk = false; }
    finally { clearTimeout(timer); clearTimeout(gatherPhase); gatherPhase = null; }
  }
  const useProxy = staged || (gs.proxyOk && gs.overlays.length && moves.length
    && gs.overlays.every(o => !o.isDestroyed() && o._ready));
  if (direct || useProxy) {
    if (!direct) try { ctx.dlog('[proxy] 代理飞行 ' + moves.length + '张 · ' + gs.overlays.length + '屏'); } catch (e) {}
    const DUR = RELEASE_DURATION;
    const sid = staged?.sid ?? ++flySid;
    let phase = 'wait';

    flightOrder(moves);

    const PAINT_JS = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))';
    const finishRelease = () => {
      if (phase === 'placing' || phase === 'done') return;
      phase = 'placing';
      clearTimeout(gatherPhase);
      if (direct) gatherPhase = setTimeout(() => {}, 500);
      if (flySess?.sid === sid) flySess = null;
      const tPlace = Date.now();
      for (const m of moves) {
        try {
          m.win.setOpacity(0);
          const [aw, ah] = m.win._authSize || [0, 0];
          const now = m.win.getBounds();
          if (now.x !== m.x1 || now.y !== m.y1 || (aw && ah && (now.width !== aw || now.height !== ah)) || flyPoolStale) {
            markProgMove(m.win);
            holdBounds(m.win, m.x1 | 0, m.y1 | 0, aw, ah, true);
            if (m.sleeve && ctx.settleOnDisplay) { const b1 = m.win.getBounds(); ctx.settleOnDisplay(m.win, { x: m.x1 | 0, y: m.y1 | 0, width: b1.width, height: b1.height }, "释放"); }
          }
          if (Math.abs(m.win.webContents.getZoomFactor() - (m.win._rz?.zoom || 1)) > .001) reassertZoom(m.win);

          m.win.showInactive();
        } catch (e) {}
      }
      const placeMs = Date.now() - tPlace;
      Promise.all(moves.filter(m => !m.win.isDestroyed()).map((m) => Promise.race([
        m.win.webContents.executeJavaScript(PAINT_JS, false).catch(() => 0),
        new Promise((r) => setTimeout(r, 300)),
      ]))).then(() => {
        try { ctx.dlog('[proxy] 释放真窗安置 ' + moves.length + '张 ' + placeMs + 'ms · 等首帧 ' + (Date.now() - tPlace - placeMs) + 'ms'); } catch (e) {}




        if (direct && ballWin && !ballWin.isDestroyed()) ballWin.hide();
        const tf0 = Date.now(), tf = [];
        const mark = (n) => tf.push(n + (Date.now() - tf0));
        for (const m of moves) { try { if (!m.win.isDestroyed()) m.win.setOpacity(1); } catch (e) {} }
        mark('亮');
        retireGatherProxy(gs, true);
        for (const m of moves) sendFx(m.win, { mode: 'unfreeze' });
        mark('撤');
        sweepGhosts('释放收尾');
        mark('扫');
        deckRestackAll();
        mark('堆');

        broadcastOpenStates();
        assertTopmost('释放代理收尾');
        mark('顶');
        fireGatherHooks('release');
        fireReleaseDone();
        phase = 'done';
        gatherPhase = null;
        if (Date.now() - tf0 > 120) { try { ctx.dlog('[proxy] ⚠释放收尾慢 ' + tf.join(' ')); } catch (e) {} }
      });
    };

    if (direct) return finishRelease();
    flySess = staged || initFlightSession(sid, gs.overlays);
    flySess.onDone = finishRelease;
    flySess.onFailed = finishRelease;
    flySess.onArmed = () => {
      if (phase !== 'wait') return;
      phase = 'playing';
      clearTimeout(gatherPhase);
      gatherPhase = setTimeout(finishRelease, DUR + 1200);
      try {
        for (const overlay of gs.overlays) {
          if (overlay.isDestroyed()) return finishRelease();
          overlay.setOpacity(1);
          overlay.webContents.send('fly-ctl', { op: 'go', sid, dur: DUR, frames: gatherFrames(true) });
        }
      } catch { finishRelease(); }
    };
    gatherPhase = setTimeout(finishRelease, 2000);
    if (staged) {
      if (staged.armed.size === staged.n) staged.onArmed();
    } else {
      try { sendFlight(flySess, gs.overlays, moves, cx, cy, true); }
      catch { finishRelease(); }
    }
    return;
  }

  destroyGatherProxy(gs);
  gatherPhase = setTimeout(() => {}, 1000);
  for (const m of moves) {
    try {
      m.win.setOpacity(0);
      sendFx(m.win, { mode: 'release-start', frames: gatherFrames(true) });
      sendFx(m.win, { mode: 'unfreeze' });
      markProgMove(m.win);
      moveWin(m.win, m.sleeve ? m.x1 : m.x0, m.sleeve ? m.y1 : m.y0, true);
      m.win.showInactive();
    } catch {}
  }
  await Promise.all(moves.map(m => Promise.race([
    m.win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))').catch(() => {}),
    new Promise(resolve => setTimeout(resolve, 200)),
  ])));
  clearTimeout(gatherPhase); gatherPhase = null;
  for (const m of moves) {
    if (m.win.isDestroyed()) continue;
    sendFx(m.win, { mode: 'release', dur: RELEASE_DURATION, frames: gatherFrames(true) });
    m.win.setOpacity(1);
  }
  animateFly(moves, RELEASE_DURATION, () => {
    for (const m of moves) {
      if (m.win.isDestroyed()) continue;

      try { m.win.setOpacity(1); sendFx(m.win, { mode: 'reset' }); } catch {}
      try {

        markProgMove(m.win);
        const [aw, ah] = m.win._authSize || [0, 0];
        holdBounds(m.win, m.x1 | 0, m.y1 | 0, aw, ah, true);
        if (m.sleeve && ctx.settleOnDisplay) { const b1 = m.win.getBounds(); ctx.settleOnDisplay(m.win, { x: m.x1 | 0, y: m.y1 | 0, width: b1.width, height: b1.height }, "释放"); }
        reassertZoom(m.win);
      } catch {}
    }
    sweepGhosts('释放收尾');
    deckRestackAll();

    broadcastOpenStates();
    enforceZOrder();
    fireGatherHooks('release');
    fireReleaseDone();
  });
}

async function ballGatherToggle(point, direct = false) {
  if (!ballWin || ballWin.isDestroyed()) return;
  if (gatherAnim || gatherPhase || sleeveAnchorPending) return;
  if (bootDeferring) return;
  ctx.hideReferenceDrawer?.();
  sweepGhosts('收纳入口');
  pruneGathered('点球');
  if (gatherState) releaseAll(direct);
  else {
    sleeveAnchorPending = true;
    try { await ctx.syncSleeveHomeAnchor?.(point); }
    finally { sleeveAnchorPending = false; }
    if (!ballWin || ballWin.isDestroyed()) return;
    ballWin.showInactive();
    gatherAll();
  }
}
ipcMain.on('ball-gather', () => {
  try { ctx.dlog('[ball] ball-gather'); } catch {}
  ballGatherToggle(undefined, true);
});
ctx.ballGatherToggle = ballGatherToggle;
ctx.isGathered = () => !!gatherState;

ctx.gatherDebug = () => ({
  anim: !!gatherAnim, phase: !!gatherPhase, hasState: !!gatherState,
  items: gatherState ? gatherState.items.length : 0,
  live: gatherState ? gatherState.items.filter((i) => i.live).length : 0,
  proxied: gatherState ? !!(gatherState.proxyOk) : false,
  winVis: Object.keys(cardWins).filter((k) => cardWins[k] && !cardWins[k].isDestroyed() && cardWins[k].isVisible()),
});







const DECK_STRIP = 24;
const DECK_STRIP_FULL = 48;





const DECK_GAP_MIN = 25;
function deckFontScale() { const f = Number(config.ui && config.ui.fontScale) || 100; return Math.max(0.5, Math.min(3, f / 100)); }
const deckStripGap = (z) => Math.max(Math.round(DECK_GAP_MIN * cardScaleNow()), Math.round(15 * (deckFontScale() + 1) * (z || 1)));
let stackSeq = 0;
let stacks = [];
let deckAnim = null;
function stackOf(id) { return stacks.find((s) => s.members.includes(id)) || null; }

ctx.cardWin = (id) => cardWins[id];
ctx.cardInStack = (id) => !!stackOf(id);
function deckOrder(s) {
  if (!Array.isArray(s.order) || s.order.length !== s.members.length || s.order.some((m) => !s.members.includes(m))) {
    s.order = [s.active].concat(s.members.filter((m) => m !== s.active));
  }
  s.active = s.order[0];
  return s.order;
}

function stackSnapshot() {
  return stacks.map((s) => ({
    members: s.members.slice(),
    order: deckOrder(s).slice(),
    active: s.active,
    anchor: s.anchor ? { vx: s.anchor.vx, vy: s.anchor.vy } : null,
    visW: Number.isFinite(s.visW) ? s.visW : undefined,
    zoom: (Number.isFinite(s.zoom) && s.zoom > 0) ? s.zoom : undefined,
    gap: deckStripGap(stackZoom(s)),
    hidden: !(cardWins[s.active] && !cardWins[s.active].isDestroyed() && cardWins[s.active].isVisible()),
  }));
}
function stackSave() {
  config.stacks = stackSnapshot();
  saveConfig();
}
function stackBroadcast(s) {
  if (!s) return;
  const order = deckOrder(s);
  for (const mid of s.members) {
    const w = cardWins[mid];
    if (!w || w.isDestroyed()) continue;
    const depth = order.indexOf(mid);
    try {
      w.webContents.send('stack-state', {
        inStack: true, total: s.members.length,
        depth, behind: depth > 0,
        activeIndex: s.members.indexOf(s.active),
        members: s.members.map((m) => ({ id: m, label: (modById[m] && modById[m].label) || m })),

        self: { id: mid, label: (modById[mid] && modById[mid].label) || mid },
        gap: deckStripGap(zoomOf(w)),
      });
    } catch (e) {}
  }
}
function stackClearState(id) {
  const w = cardWins[id];
  if (w && !w.isDestroyed()) { try { w.webContents.send('stack-state', null); } catch (e) {} }
}
const zoomOf = (w) => (w._rz && w._rz.zoom) || 1;
function stackPulse(win) { try { if (win && !win.isDestroyed()) win.webContents.send('glow-all', {}); } catch (e) {} }






function deckVisibleW(w) {



  const real = realSizeOf(w);
  const ww = Math.max(real ? real[0] : w.getBounds().width, minWOf(w) || 0);
  return ww - 2 * insetOf(w);
}

function deckEnsureVisW(s) {
  if (Number.isFinite(s.visW) && s.visW > 0) return;
  let v = 0;
  for (const m of deckOrder(s)) {
    const w = cardWins[m];
    if (w && !w.isDestroyed()) v = Math.max(v, deckVisibleW(w));
  }
  s.visW = v;
}
function deckUnifyWidth(s) {
  const wins = deckOrder(s).map((m) => cardWins[m]).filter((w) => w && !w.isDestroyed());
  deckEnsureVisW(s);

  for (const w of wins) { const lo = (minWOf(w) || 0) - 2 * insetOf(w); if (lo > s.visW + 0.5) s.visW = lo; }
  const visW = s.visW;
  for (const w of wins) {
    const b = w.getBounds();
    const want = Math.round(visW + 2 * insetOf(w));




    const real = realSizeOf(w);
    const rw = real ? real[0] : b.width;
    if (Math.abs(want - rw) < 1 && (!w._authSize || Math.abs(w._authSize[0] - want) < 1)) continue;
    if (w._deckW0 == null) w._deckW0 = rw;
    try { ctx.dlog('[deckw] ' + (w._cardId || '?') + ' 账宽 ' + Number(visW).toFixed(1) + ' → 窗宽要 ' + want + '（真实 ' + rw + '，Electron ' + b.width + '，缩放 ' + zoomOf(w).toFixed(3) + '）'); } catch (e) {}

    w._authSize = [want, (w._authSize || [0, b.height])[1]];
    if (Math.abs(want - rw) >= 1) forceSize(w, want, w._authSize[1]);
    else deckSetBounds(w, { x: b.x, y: b.y, width: want, height: w._authSize[1] });
    if (w._cardId) config.cards[w._cardId] = Object.assign(config.cards[w._cardId] || {}, { w: want });
  }
}



function deckSetBounds(w, b) {
  if (!w || w.isDestroyed()) return;



  if (!(w._rz && w._rz.start) && !dragActive) markProgMove(w);



  let cw = 0, chh = 0;
  const real = realSizeOf(w);
  if (real) { cw = real[0]; chh = real[1]; } else { [cw, chh] = w.getSize(); }
  if ((b.width == null || Math.abs(b.width - cw) <= 1) && (b.height == null || Math.abs(b.height - chh) <= 1)) {
    moveWin(w, b.x, b.y);
    return;
  }
  let resizable = true;
  try { resizable = w.isResizable(); } catch (e) {}
  if (resizable) { clearMaxSize(w); try { w.setBounds(b); } catch (e) {} diagSize(w, b); return; }
  try { w.setResizable(true); } catch (e) {}
  clearMaxSize(w);
  try { w.setBounds(b); } catch (e) {}
  try { w.setResizable(false); } catch (e) {}
  diagSize(w, b);
}


function diagSize(w, b) {
  if (!b || b.width == null || b.height == null) return;
  try {
    const r = realSizeOf(w);
    if (!r) return;
    if (Math.abs(r[0] - b.width) > 1 || Math.abs(r[1] - b.height) > 1) {
      if (Date.now() - (w._dsLogT || 0) > 800) {
        w._dsLogT = Date.now();
        try { ctx.dlog('[decksize] ' + (w._cardId || '?') + ' 落位要 ' + b.width + 'x' + b.height + '，真实 ' + r[0] + 'x' + r[1] + '（Electron 账 ' + w.getSize().join('x') + '，缩放 ' + zoomOf(w).toFixed(3) + '）'); } catch (e) {}
      }
    }
  } catch (e) {}
}




function holdBounds(w, x, y, aw, ah, snap) {
  if (!w || w.isDestroyed()) return;
  let cw = 0, ch = 0;
  try { [cw, ch] = cardSize(w); } catch (e) {}
  if (aw && ah && Math.abs(aw - cw) <= 1 && Math.abs(ah - ch) <= 1) {
    if (!(w._rz && w._rz.start) && !dragActive) markProgMove(w);
    moveWin(w, x, y, snap);
    return;
  }
  deckSetBounds(w, aw && ah ? { x, y, width: aw, height: ah } : { x, y });
}

function deckSetZoom(w, z) {
  if (!w || w.isDestroyed() || !w._rz) return;

  z = Math.min(w._rz.maxZ || 2.2, Math.max(w._rz.minZ || 0.45, Number(z) || 1));
  if (Math.abs(w._rz.zoom - z) < 0.001) return;
  w._rz.zoom = z;
  try { w.webContents.setZoomFactor(z); w.webContents.send('zoom-var', z); } catch (e) {}
}
function deckRestoreSize(w) {
  if (!w || w.isDestroyed()) return;
  try { if (!w.isResizable()) w.setResizable(true); } catch (e) {}
  clearMaxSize(w);
  applyMinSize(w, true);
  if (w._deckW0 == null && w._deckH0 == null && w._deckZ0 == null) return;
  if (w._deckZ0 != null) { deckSetZoom(w, w._deckZ0); delete w._deckZ0; }
  applyMinSize(w, true);
  const b = w.getBounds();
  let W = w._deckW0 != null ? (w._deckW0 | 0) : (w._authSize || [b.width])[0];
  let H = w._deckH0 != null ? (w._deckH0 | 0) : (w._authSize || [0, b.height])[1];

  if (isSquareCard(w)) { const lo = minWOf(w); W = Math.max(W, lo); H = Math.max(H, lo); }
  delete w._deckW0; delete w._deckH0;
  w._authSize = [W, H];
  try { w.setBounds({ x: b.x, y: b.y, width: W, height: H }); } catch (e) {}
  fixSizeMixedDpi(w, W, H, '出堆复原');


  try {
    const [aw, ah] = cardSize(w);
    w._authSize = [aw, ah];
    reassertZoom(w);
  } catch (e) {}
  if (w._cardId && config.cards[w._cardId]) {
    const [aw, ah] = cardSize(w);
    config.cards[w._cardId] = Object.assign(config.cards[w._cardId] || {}, { w: aw, h: ah, zoom: zoomOf(w) });
  }
}









const DECK_TAIL = 40;
const deckStripH = (w) => Math.max(Math.round(48 * cardScaleNow()), Math.round((GLASS_INSET * 2 + DECK_STRIP_FULL) * zoomOf(w)) + Math.round(DECK_TAIL * cardScaleNow()));
function deckSetHeight(w, h) {
  const b = w.getBounds();
  const W = (w._authSize || [b.width])[0];
  w._authSize = [W, h];
  deckSetBounds(w, { x: b.x, y: b.y, width: W, height: h });
}




function stackZoom(s) {
  if (!(Number.isFinite(s.zoom) && s.zoom > 0)) {
    const f = cardWins[deckOrder(s)[0]];
    s.zoom = (f && !f.isDestroyed()) ? zoomOf(f) : 1;
  }
  return s.zoom;
}

function deckScaledH(w, h0, z0, z1) {
  let h = Math.round(h0 * z1 / (z0 || 1));
  try { const wa = screen.getDisplayMatching(w.getBounds()).workArea; h = Math.min(h, wa.height); } catch (e) {}
  return Math.max(Math.round(48 * cardScaleNow()), h);
}
function deckExpand(w, zs) {
  if (!w || w.isDestroyed()) return;
  try { if (!w.isResizable()) w.setResizable(true); } catch (e) {}
  clearMaxSize(w);

  if (w._deckZ0 == null) w._deckZ0 = zoomOf(w);
  if (w._deckH0 == null) w._deckH0 = (w._authSize || w.getSize())[1];
  if (w._deckW0 == null) w._deckW0 = (w._authSize || w.getSize())[0];
  if (Number.isFinite(zs) && zs > 0) deckSetZoom(w, zs);
  const h = deckScaledH(w, w._deckH0, w._deckZ0, zoomOf(w));



  const raw = Math.max(1, Math.min(Math.round(w._deckH0 * zoomOf(w) / (w._deckZ0 || 1)), (() => { try { return screen.getDisplayMatching(w.getBounds()).workArea.height; } catch (e) { return 99999; } })()));
  applyMinSize(w, true);
  try { if (raw + 1 < (w.getMinimumSize()[1] || 0)) w.setMinimumSize(w.getMinimumSize()[0], raw); } catch (e) {}
  if ((w._authSize || [])[1] !== raw) deckSetHeight(w, raw);
  let gotH = raw;
  try { gotH = w.getSize()[1]; } catch (e) {}
  if (Math.abs(gotH - raw) > 1 && Math.abs(gotH - h) > 1) { try { w.setMinimumSize(w.getMinimumSize()[0], Math.max(40, h)); } catch (e) {} deckSetHeight(w, h); }
}
function deckShrink(w, zFront) {
  if (!w || w.isDestroyed()) return;
  applyMinSize(w, false);
  if (w._deckH0 == null) w._deckH0 = (w._authSize || w.getSize())[1];


  if (w._deckW0 == null) w._deckW0 = (w._authSize || w.getSize())[0];
  if (w._deckZ0 == null) w._deckZ0 = zoomOf(w);
  if (Number.isFinite(zFront) && zFront > 0) deckSetZoom(w, zFront);
  const sh = deckStripH(w);
  if ((w._authSize || [])[1] !== sh) deckSetHeight(w, sh);
  try { if (w.isResizable()) w.setResizable(false); } catch (e) {}
}
function deckShape(s) {
  const order = deckOrder(s);
  const zs = stackZoom(s);
  const front = cardWins[order[0]];
  if (front && !front.isDestroyed()) deckExpand(front, zs);
  for (let k = 1; k < order.length; k++) deckShrink(cardWins[order[k]], zs);
}


function deckFrontRebase(s, w, zBefore) {
  if (!w || w.isDestroyed()) return;
  const [cw, ch] = w._authSize || w.getSize();
  const z = zoomOf(w);
  if (w._deckZ0 == null || !Number.isFinite(zBefore) || Math.abs(z - zBefore) > 0.001) {
    w._deckZ0 = z; w._deckH0 = ch; delete w._deckW0;
  } else {
    const z0 = w._deckZ0;
    w._deckH0 = Math.round(ch * z0 / (z || 1));
    w._deckW0 = Math.round(cw - 2 * GLASS_INSET * z + 2 * GLASS_INSET * z0);
  }
  s.zoom = z;
}


function deckSyncAnchor(s) {
  const front = cardWins[deckOrder(s)[0]];
  if (!front || front.isDestroyed()) return;
  const b = front.getBounds();
  const i = insetOf(front);
  s.anchor = { vx: b.x + i, vy: b.y + i };
}


function deckTargets(s) {
  const order = deckOrder(s);
  const front = cardWins[order[0]];
  if (!front || front.isDestroyed()) return null;
  if (!s.anchor || !Number.isFinite(s.anchor.vx) || !Number.isFinite(s.anchor.vy)) deckSyncAnchor(s);
  const vx = s.anchor.vx;
  const fy = Math.round(s.anchor.vy - insetOf(front));
  const out = new Map();
  out.set(order[0], { x: Math.round(vx - insetOf(front)), y: fy });
  let prevY = fy, prevZ = zoomOf(front);
  for (let k = 1; k < order.length; k++) {
    const w = cardWins[order[k]];
    if (!w || w.isDestroyed()) continue;
    const z = zoomOf(w);
    const y = Math.round(prevY + GLASS_INSET * prevZ - GLASS_INSET * z - deckStripGap(z));
    out.set(order[k], { x: Math.round(vx - insetOf(w)), y });
    prevY = y; prevZ = z;
  }
  return out;
}


function deckRestack(s) {
  const order = deckOrder(s);
  const t0 = Date.now();




  let inOrder = false;
  try {
    const wins = order.map((m) => cardWins[m]).filter((w) => w && !w.isDestroyed() && w.isVisible());
    if (wins.length === order.length && ctx.win32ZRank) {
      const rank = ctx.win32ZRank(wins);
      inOrder = wins.every((w) => rank.has(w)) && wins.every((w, i) => i === 0 || rank.get(w) > rank.get(wins[i - 1]));
    }
  } catch (e) { inOrder = false; }
  if (!inOrder) {
    for (let k = order.length - 1; k >= 0; k--) {
      const w = cardWins[order[k]];
      try { if (w && !w.isDestroyed() && w.isVisible()) raiseTop(w); } catch (e) {}
    }
  }
  const t1 = Date.now();
  enforceZOrder();
  const t2 = Date.now();
  try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('堆牌重排'); } catch (e) {}
  const t3 = Date.now();
  if (t3 - t0 > 100) { try { ctx.dlog('[deck] ⚠重排慢 抬卡' + (t1 - t0) + (inOrder ? '(次序已对,未抬)' : '') + ' 铁序' + (t2 - t1) + ' 压回' + (t3 - t2) + 'ms（' + order.length + '张）'); } catch (e) {} }
}
function deckRestackAll() { for (const s of stacks) deckRestack(s); }

ctx.deckRelayoutAll = () => {
  for (const s of stacks) {
    try {
      const front = cardWins[deckOrder(s)[0]];
      if (!front || front.isDestroyed() || !front.isVisible()) continue;
      deckApply(s);
      stackBroadcast(s);
    } catch (e) {}
  }
};



function deckFollowLive(s, withWidth) {
  const order = s._liveOrder || deckOrder(s);
  const front = cardWins[order[0]];
  if (!front || front.isDestroyed()) return;
  const fb = front.getBounds();
  const fi = insetOf(front);
  const vx = fb.x + fi;
  const visW = fb.width - 2 * fi;
  let prevY = fb.y, prevZ = zoomOf(front);
  for (let k = 1; k < order.length; k++) {
    const w = cardWins[order[k]];
    if (!w || w.isDestroyed()) continue;
    const z = zoomOf(w);
    const y = Math.round(prevY + GLASS_INSET * prevZ - GLASS_INSET * z - deckStripGap(z));
    const x = Math.round(vx - insetOf(w));
    prevY = y; prevZ = z;
    const b = w.getBounds();
    const want = Math.round(visW + 2 * insetOf(w));
    if (withWidth && Math.abs(want - b.width) >= 1) {
      if (w._deckW0 == null) w._deckW0 = b.width;
      w._authSize = [want, (w._authSize || [0, b.height])[1]];
      deckSetBounds(w, { x, y, width: want, height: w._authSize[1] });
    } else if (b.x !== x || b.y !== y) {


      if (Number.isFinite(x) && Number.isFinite(y)) { try { markProgMove(w); moveWin(w, x | 0, y | 0); } catch (e) {} }
    }
  }
}


function deckFitToFront(s, live) {
  clearInterval(deckAnim); deckAnim = null;
  const order = deckOrder(s);
  const front = cardWins[order[0]];
  if (!front || front.isDestroyed()) return;
  deckSyncAnchor(s);
  deckShape(s);

  s.visW = deckVisibleW(front);
  deckUnifyWidth(s);
  const T = deckTargets(s);
  if (!T) return;
  for (const [m, t] of T) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    const [aw, ah] = w._authSize || w.getSize();
    deckSetBounds(w, { x: t.x | 0, y: t.y | 0, width: aw, height: ah });
    config.cards[m] = Object.assign(config.cards[m] || {}, { x: t.x | 0, y: t.y | 0 });
  }
  if (live) return;
  deckRestack(s);
  stackSave();
}

function deckApply(s) {
  clearInterval(deckAnim); deckAnim = null;
  deckEnsureVisW(s);
  deckShape(s);
  deckUnifyWidth(s);
  const T = deckTargets(s);
  if (!T) return;
  for (const [m, t] of T) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    const [aw, ah] = w._authSize || w.getSize();
    deckSetBounds(w, { x: t.x | 0, y: t.y | 0, width: aw, height: ah });
    config.cards[m] = Object.assign(config.cards[m] || {}, { x: t.x | 0, y: t.y | 0 });
  }
  s._nudged = null;
  deckRestack(s);
}

function deckTween(moves, dur, detourId, done) {
  clearInterval(deckAnim);
  const list = moves.filter((m) => m.win && !m.win.isDestroyed()
    && [m.x0, m.y0, m.x1, m.y1].every(Number.isFinite));
  if (!list.length) { if (done) done(); return; }
  const t0 = Date.now();
  deckAnim = setInterval(() => {
    let t = (Date.now() - t0) / dur;
    if (t > 1) t = 1;
    const k = 1 - Math.pow(1 - t, 3);
    for (const m of list) {
      if (m.win.isDestroyed()) continue;
      const side = m.id === detourId ? Math.sin(Math.PI * t) * m.detour : 0;
      try {
        const [aw, ah] = m.win._authSize || m.win.getSize();
        holdBounds(m.win, Math.round(m.x0 + (m.x1 - m.x0) * k + side) | 0, Math.round(m.y0 + (m.y1 - m.y0) * k) | 0, aw, ah);
      } catch (e) {}
    }
    if (t >= 1) { clearInterval(deckAnim); deckAnim = null; if (done) done(); }
  }, 8);
}









const DECK_FLY_MS = 145, DECK_FLY_CHAIN_MS = 145;
const DECK_PAINT_JS = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))';
const DECK_PAINT1_JS = 'new Promise((r) => requestAnimationFrame(() => r(1)))';



const DECK_FLY_HIDE = 0.01;
let deckFly = null;



const deckSnapCache = new Map();
function deckSnapOf(w) {
  if (!w || w.isDestroyed()) return Promise.resolve(null);
  return Promise.race([
    w.webContents.capturePage().then((img) => {
      const [sw, sh] = w.getSize();
      const isz = img.getSize();
      return { w: sw, h: sh, bw: isz.width, bh: isz.height, bmp: img.toBitmap() };
    }),
    new Promise((r) => setTimeout(() => r(null), 250)),
  ]).catch(() => null);
}
function deckCacheSet(id, kind, sn) {
  const w = cardWins[id];
  if (!sn || !w || w.isDestroyed()) return;
  const e = deckSnapCache.get(id) || {};
  e[kind] = { kind, z: zoomOf(w), w: sn.w, h: sn.h, bw: sn.bw, bh: sn.bh, bmp: sn.bmp };
  deckSnapCache.set(id, e);
}
const deckCacheGet = (id, kind) => { const e = deckSnapCache.get(id); return (e && e[kind]) || null; };

function deckPlan(s, req) {
  const order = deckOrder(s);
  if (!req || order.length < 2) return null;
  if (req.dir) {
    const next = req.dir > 0 ? order.slice(1).concat(order[0]) : [order[order.length - 1]].concat(order.slice(0, -1));
    return { target: next[0], order: next, dir: req.dir > 0 ? 1 : -1 };
  }
  if (req.target && s.members.includes(req.target) && req.target !== order[0]) return { target: req.target, order: null, dir: 0 };
  return null;
}
function deckFlyEnv(s) {
  if (gatherState || gatherAnim || gatherPhase || dragActive) return null;


  const wins = deckOrder(s).map((m) => cardWins[m]);
  if (wins.some((w) => !w || w.isDestroyed() || !w.isVisible())) return null;
  let disp = null;
  try { disp = screen.getDisplayMatching(wins[0].getBounds()); } catch (e) { return null; }
  const o = poolOverlay(disp);
  if (!o || o.isDestroyed() || !o._ready || o._busy) return null;
  return { o, disp };
}
function deckCutFx(s, req) {
  cancelStagedFlight();
  if (!s || !stacks.includes(s)) return;
  if (deckFly) {


    if (deckFly.s === s && deckFly.flipped && !deckFly.landing && deckFlyMembersOk(deckFly)) { const p = deckPlan(s, req); if (p) deckFlyStep(deckFly, p, DECK_FLY_CHAIN_MS); return; }
    if (deckFly.s === s && deckFly.pending.length < 2) deckFly.pending.push(req);
    return;
  }
  const plan = deckPlan(s, req);
  if (!plan) return;
  const instant = () => deckCut(s, plan.target, plan.order ? { order: plan.order } : undefined);
  const env = deckFlyEnv(s);
  if (!env) { instant(); return; }
  const { o, disp } = env;
  const sid = ++flySid;
  const order0 = deckOrder(s).slice();
  const fly = deckFly = { sid, s, o, db: disp.bounds, members: order0.slice(), pending: [], step: 0, flipped: false, t0: Date.now(), armTimer: null, doneTimer: null };
  o._busy = true;
  const bail = (why) => {
    if (deckFly !== fly) return;
    clearTimeout(fly.armTimer);
    deckFly = null;
    if (flySess && flySess.sid === sid) flySess = null;
    parkOverlay(o, 'clear');
    try { ctx.dlog('[deckfly] 没演成（' + why + '），一步到位'); } catch (e) {}
    instant();
    for (const r of fly.pending) { const p = deckPlan(s, r); if (p) deckCut(s, p.target, p.order ? { order: p.order } : undefined); }
  };
  Promise.all(order0.map((m) => deckSnapOf(cardWins[m]))).then((snaps) => {
    if (deckFly !== fly) return;
    if (snaps.some((x) => !x)) { bail('截图失败'); return; }

    order0.forEach((m, i) => deckCacheSet(m, i === 0 ? 'full' : 'strip', snaps[i]));

    const after = plan.order || [plan.target].concat(order0.filter((m) => m !== plan.target));
    const zUp = after.slice().reverse();
    const items = [];
    for (const m of zUp) {
      const i = order0.indexOf(m);
      const w = cardWins[m];
      if (i < 0 || !w || w.isDestroyed()) continue;
      const b = w.getBounds();
      items.push(Object.assign({ id: m, x: b.x - fly.db.x, y: b.y - fly.db.y, kind: i === 0 ? 'full' : 'strip' }, snaps[i]));
    }
    flySess = { sid, n: 1, armed: new Set(), done: new Set(), onDone: null, onArmed: () => {
      if (deckFly !== fly) return;
      clearTimeout(fly.armTimer);

      try { o.setOpacity(1); } catch (e) {}
      for (const m of fly.members) { const w = cardWins[m]; try { if (w && !w.isDestroyed()) w.setOpacity(DECK_FLY_HIDE); } catch (e) {} }
      fly.flipped = true;
      try { ctx.dlog('[deckfly] 交接 ' + (Date.now() - fly.t0) + 'ms'); } catch (e) {}
      deckFlyStep(fly, plan, DECK_FLY_MS);
    } };
    try {
      o.setOpacity(0);
      o.showInactive();
      raiseTop(o);
      o.webContents.send('fly-ctl', { op: 'deckPrep', sid, items });
    } catch (e) { bail('代理层异常'); return; }
    fly.armTimer = setTimeout(() => bail('代理层没摆好'), 300);
  });
}

function deckFlyStep(fly, plan, dur) {
  const s = fly.s;
  const prevFront = deckOrder(s)[0];
  deckCut(s, plan.target, plan.order ? { order: plan.order } : undefined);
  const after = deckOrder(s).slice();
  const step = ++fly.step;
  const cards = [], cached = [], changed = [];
  for (const m of after) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    const b = w.getBounds();
    const role = (m === after[0] && m !== prevFront) ? 'promote' : ((m === prevFront && m !== after[0]) ? 'demote' : 'stay');
    cards.push({ id: m, x1: b.x - fly.db.x, y1: b.y - fly.db.y, w1: b.width, h1: b.height, role });
    if (role === 'stay') continue;
    const kind = role === 'promote' ? 'full' : 'strip';
    changed.push([m, kind]);
    const c = deckCacheGet(m, kind);
    const [cw, ch] = cardSize(w);
    if (c && c.w === cw && c.h === ch && Math.abs(c.z - zoomOf(w)) < 0.001) {
      cached.push({ id: m, kind, w: c.w, h: c.h, bw: c.bw, bh: c.bh, bmp: c.bmp });
    }
  }
  if (flySess && flySess.sid === fly.sid) flySess.onDone = () => deckFlyDone(fly);
  clearTimeout(fly.doneTimer);
  fly.doneTimer = setTimeout(() => deckFlyDone(fly, '回执超时'), dur + 1600);
  try { fly.o.webContents.send('fly-ctl', { op: 'deckGo', sid: fly.sid, step, dur, dir: plan.dir || 0, order: after.slice().reverse(), cards, after: cached }); } catch (e) {}

  Promise.all(changed.map(([m, kind]) => {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) return null;
    return Promise.race([
      w.webContents.executeJavaScript(DECK_PAINT_JS, false).catch(() => 0),
      new Promise((r) => setTimeout(r, 200)),
    ]).then(() => deckSnapOf(w)).then((sn) => { if (!sn) return null; deckCacheSet(m, kind, sn); return Object.assign({ id: m, kind }, sn); });
  })).then((items) => {

    if (deckFly !== fly) return;
    items = items.filter(Boolean);
    if (items.length) { try { fly.o.webContents.send('fly-ctl', { op: 'deckAfter', sid: fly.sid, step, items }); } catch (e) {} }
  });
}
function deckFlyMembersOk(fly) {
  return stacks.includes(fly.s) && fly.members.every((m) => { const w = cardWins[m]; return w && !w.isDestroyed() && w.isVisible() && fly.s.members.includes(m); });
}
function deckFlyDone(fly, why) {
  if (deckFly !== fly) return;
  clearTimeout(fly.doneTimer);
  if (flySess && flySess.sid === fly.sid) flySess.onDone = null;
  if (why) { try { ctx.dlog('[deckfly] ' + why + '，直接落定'); } catch (e) {} }

  if (!why && fly.pending.length && deckFlyMembersOk(fly)) {
    const plan = deckPlan(fly.s, fly.pending.shift());
    if (plan) { deckFlyStep(fly, plan, DECK_FLY_CHAIN_MS); return; }
  }
  deckFlyLand(fly);
}


function deckFlyLand(fly) {
  fly.landing = true;
  const wins = fly.members.map((m) => cardWins[m]).filter((w) => w && !w.isDestroyed());
  Promise.all(wins.map((w) => Promise.race([
    w.webContents.executeJavaScript(DECK_PAINT1_JS, false).catch(() => 0),
    new Promise((r) => setTimeout(r, 60)),
  ]))).then(() => {
    if (deckFly !== fly) return;
    for (const w of wins) { try { if (!w.isDestroyed()) w.setOpacity(1); } catch (e) {} }
    retireGatherProxy({ overlays: [fly.o] });
    deckFly = null;
    if (flySess && flySess.sid === fly.sid) flySess = null;
    try { ctx.dlog('[deckfly] 落定 共' + fly.step + '段 ' + (Date.now() - fly.t0) + 'ms'); } catch (e) {}

    const more = fly.pending.slice();
    if (more.length && stacks.includes(fly.s)) deckCutFx(fly.s, more[0]);
  });
}



function deckFlyFinishNow(why, soft) {
  miniFlyFinishNow(why, soft);
  const fly = deckFly;
  if (!fly) return;
  deckFly = null;
  clearTimeout(fly.armTimer); clearTimeout(fly.doneTimer);
  if (flySess && flySess.sid === fly.sid) flySess = null;
  for (const m of fly.members) { const w = cardWins[m]; try { if (w && !w.isDestroyed()) w.setOpacity(1); } catch (e) {} }
  if (soft) retireGatherProxy({ overlays: [fly.o] });
  else parkOverlay(fly.o, 'clear');
  try { ctx.dlog('[deckfly] 被' + (why || '其他操作') + '打断，立即落定'); } catch (e) {}
}
function deckCut(s, targetId, opts) {
  if (!s || !s.members.includes(targetId)) return;
  clearInterval(deckAnim); deckAnim = null;
  const order = deckOrder(s);
  const prevFront = order[0];
  deckSyncAnchor(s);

  const forced = opts && Array.isArray(opts.order) && opts.order.length === order.length && opts.order.every((m) => order.includes(m)) ? opts.order.slice() : null;
  if (forced) s.order = forced;
  else if (targetId !== prevFront) s.order = [targetId].concat(order.filter((m) => m !== targetId));
  s.active = targetId;
  s._nudged = null;
  const tw = cardWins[targetId];
  if (!tw || tw.isDestroyed()) return;
  deckEnsureVisW(s);



  stackBroadcast(s);
  const tCut = Date.now();
  deckExpand(tw, stackZoom(s));
  deckShape(s);
  deckUnifyWidth(s);
  const T = deckTargets(s);
  if (T) {
    for (const [m, t] of T) {
      const w = cardWins[m];
      if (!w || w.isDestroyed()) continue;
      const [aw, ah] = w._authSize || w.getSize();
      deckSetBounds(w, { x: t.x | 0, y: t.y | 0, width: aw, height: ah });
      config.cards[m] = Object.assign(config.cards[m] || {}, { x: t.x | 0, y: t.y | 0 });
    }
  }
  deckRestack(s);
  if (ctx.tryArm) ctx.tryArm(targetId);
  broadcastOpenStates();
  stackSave();
  try { ctx.dlog('[deck] 切牌就位 ' + (Date.now() - tCut) + 'ms'); } catch (e) {}
}


ipcMain.on('deck-hover', () => {});
ipcMain.on('deck-cut', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !w._cardId) return;
  const s = stackOf(w._cardId);
  if (!s) return;
  try { ctx.dlog('[deck] 切牌 → ' + w._cardId); } catch (e2) {}
  deckCutFx(s, { target: w._cardId });
});

ipcMain.handle('deck-fuse', (_e, p) => {
  const src = p && p.src, dst = p && p.dst;
  const a = cardWins[src], b = cardWins[dst];
  if (!a || a.isDestroyed() || !b || b.isDestroyed() || src === dst) return { ok: false, error: '卡未打开' };
  if (isNoSnap(a) || isNoSnap(b)) return { ok: false, error: '独立卡片不能堆叠' };
  stackFuse(src, dst);
  const s = stackOf(dst);
  return { ok: !!s, order: s ? deckOrder(s).slice() : [] };
});
ipcMain.handle('deck-detach', (_e, id) => { stackDetach(id); return { ok: true, inStack: !!stackOf(id) }; });

ipcMain.handle('deck-fuse-probe', (_e, p) => {
  const w = p && cardWins[p.id];
  if (!w || w.isDestroyed()) return { target: null, error: '卡未打开' };
  const t = findFuseTarget(w, (p.cursor && Number.isFinite(p.cursor.x)) ? p.cursor : undefined);
  return { target: t ? t._cardId : null };
});
ipcMain.handle('card-resizable', (_e, id) => { const w = cardWins[id]; try { return w && !w.isDestroyed() ? w.isResizable() : null; } catch (e) { return null; } });

ipcMain.handle('deck-front-resize', (_e, p) => {
  const w = p && cardWins[p.id];
  if (!w || w.isDestroyed() || !w._rz) return { ok: false };
  const s = stackOf(p.id);
  if (!s || deckOrder(s)[0] !== p.id) return { ok: false, error: '不是堆的前卡' };
  const b = w.getBounds();


  const nz = Number.isFinite(p.zoom) ? Math.min(zoomMaxOf(w), Math.max(w._rz.minZ, p.zoom)) : zoomOf(w);
  const nw = Math.round((w._rz.baseW || b.width) * nz), nh = Math.round((w._rz.baseH || b.height) * nz);
  const zBefore = zoomOf(w);
  w._rz.start = { w: b.width, h: b.height, x: b.x, y: b.y, zoom: zBefore, cx: 0, cy: 0, mode: 'corner' };
  deckSetZoom(w, nz);
  try { w.setBounds({ x: b.x, y: b.y, width: nw, height: nh }); } catch (e) {}
  w._rz.start = null;
  w._authSize = cardSize(w);
  if (w._saveSize) w._saveSize();
  deckFrontRebase(s, w, zBefore);
  deckFitToFront(s);
  return { ok: true };
});

ipcMain.handle('card-bounds', (_e, id) => {
  const w = cardWins[id];
  if (!w || w.isDestroyed()) return null;
  const b = w.getBounds();
  return { x: b.x, y: b.y, w: b.width, h: b.height, vis: w.isVisible() };
});
ipcMain.handle('refs-layout', require('./reference-layout'));
ipcMain.handle('card-move', (_e, p) => {
  const w = p && cardWins[p.id];
  if (!w || w.isDestroyed() || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return { ok: false };
  const [aw, ah] = w._authSize || w.getSize();
  deckSetBounds(w, { x: p.x | 0, y: p.y | 0, width: aw, height: ah });
  config.cards[p.id] = Object.assign(config.cards[p.id] || {}, { x: p.x | 0, y: p.y | 0 });
  saveConfig();
  return { ok: true };
});
ipcMain.handle('deck-info', (_e, id) => {
  const s = stackOf(id);
  if (!s) return { inStack: false };
  const T = deckTargets(s) || new Map();
  const geo = {};
  for (const m of deckOrder(s)) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    const b = w.getBounds();
    geo[m] = { x: b.x, y: b.y, w: b.width, h: b.height, z: zoomOf(w), tx: (T.get(m) || {}).x, ty: (T.get(m) || {}).y, vis: w.isVisible(),
      h0: w._deckH0 != null ? w._deckH0 : null, z0: w._deckZ0 != null ? w._deckZ0 : null, stripH: deckStripH(w), authH: (w._authSize || [0, 0])[1],
      authW: (w._authSize || [0, 0])[0], w0: w._deckW0 != null ? w._deckW0 : null, min: (() => { try { return w.getMinimumSize(); } catch (e) { return null; } })(),
      real: realSizeOf(w),
      resizable: (() => { try { return w.isResizable(); } catch (e) { return null; } })() };
  }
  return { inStack: true, order: deckOrder(s).slice(), active: s.active, anchor: s.anchor || null, zoom: stackZoom(s), gap: deckStripGap(stackZoom(s)), geo };
});



function stackFuse(srcId, dstId) {

  if (isLone(cardWins[srcId]) || isLone(cardWins[dstId])) return;
  if (NO_SNAP_CARDS.has(srcId) || NO_SNAP_CARDS.has(dstId)) return;
  deckFlyFinishNow('成堆');
  const srcStack = stackOf(srcId), dstStack = stackOf(dstId);
  if (srcStack && srcStack === dstStack) return;
  const dstWin = cardWins[dstId];
  if (!dstWin || dstWin.isDestroyed()) return;
  const srcOrder = srcStack ? deckOrder(srcStack).slice() : [srcId];
  let s = dstStack;
  if (!s) { s = { id: 'st' + (++stackSeq), members: [dstId], order: [dstId], active: dstId }; stacks.push(s); }
  stackZoom(s);
  deckSyncAnchor(s);
  const dstOrder = deckOrder(s).slice();
  if (srcStack) stacks = stacks.filter((x) => x !== srcStack);
  for (const m of srcOrder) if (!s.members.includes(m)) s.members.push(m);


  {
    let v = (Number.isFinite(s.visW) && s.visW > 0) ? s.visW : 0;
    if (!v) for (const m of dstOrder) { const w = cardWins[m]; if (w && !w.isDestroyed()) v = Math.max(v, deckVisibleW(w)); }
    if (srcStack && Number.isFinite(srcStack.visW) && srcStack.visW > 0) v = Math.max(v, srcStack.visW);
    else { const sw = cardWins[srcId]; if (sw && !sw.isDestroyed()) v = Math.max(v, deckVisibleW(sw)); }
    s.visW = v;
  }

  s.order = srcOrder.concat(dstOrder.filter((m) => !srcOrder.includes(m)));
  s.active = s.order[0];
  s._nudged = null;
  for (const m of s.members) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    cancelReap(m);
    ungather(m);
    if (!w.isVisible()) w.showInactive();
    if (config.cards[m]) { config.cards[m].open = true; delete config.cards[m].dock; delete config.cards[m].dockWith; }
  }
  deckUnifyWidth(s);
  const T = deckTargets(s);
  if (!T) return;
  const moves = [];
  for (const [m, t] of T) {
    const w = cardWins[m];
    if (!w || w.isDestroyed()) continue;
    const b = w.getBounds();
    moves.push({ id: m, win: w, x0: b.x, y0: b.y, x1: t.x, y1: t.y, detour: 0 });
    if (srcOrder.includes(m)) sendFx(w, { mode: 'fusein' });
    else sendFx(w, { mode: 'bump' });
  }
  deckRestack(s);
  deckTween(moves, 170, null, () => {

    deckShape(s);
    deckUnifyWidth(s);
    const T2 = deckTargets(s) || T;
    for (const [m, t] of T2) {
      const w = cardWins[m];
      if (!w || w.isDestroyed()) continue;
      const [aw, ah] = w._authSize || w.getSize();
      deckSetBounds(w, { x: t.x | 0, y: t.y | 0, width: aw, height: ah });
      config.cards[m] = Object.assign(config.cards[m] || {}, { x: t.x | 0, y: t.y | 0 });
    }
    deckRestack(s);
    if (ctx.tryArm) ctx.tryArm(s.active);
    stackPulse(cardWins[s.active]);
    stackBroadcast(s);
    broadcastOpenStates();
    stackSave();
  });
  olog('🃏 堆牌：' + deckOrder(s).map((m) => (modById[m] && modById[m].label) || m).join(' / '));
}


function stackShow(s, targetId) {
  if (!s || !s.members.includes(targetId)) return;
  for (const m of s.members) {
    const w = cardWins[m];

    ungather(m);
    if (w && !w.isDestroyed() && !w.isVisible()) w.showInactive();
    if (config.cards[m]) config.cards[m].open = true;
  }
  deckCut(s, targetId, { quick: true });
}


function stackDetach(id) {
  const s = stackOf(id);
  if (!s) return;
  deckSnapCache.delete(id);
  deckFlyFinishNow('拆牌');
  clearInterval(deckAnim); deckAnim = null;
  deckSyncAnchor(s);


  const ord = deckOrder(s).filter((m) => m !== id);
  s.members = s.members.filter((m) => m !== id);
  s.order = ord;
  s.active = s.order[0];
  stackClearState(id);
  deckRestoreSize(cardWins[id]);
  if (s.members.length <= 1) {
    if (s.members[0]) { stackClearState(s.members[0]); deckRestoreSize(cardWins[s.members[0]]); }
    stacks = stacks.filter((x) => x !== s);
  } else {
    deckApply(s);
    stackBroadcast(s);
  }
  broadcastOpenStates();
  stackSave();
}





function stackRejoin(id, st) {
  const w = cardWins[id];
  if (!w || w.isDestroyed() || isNoSnap(w) || !st || !Array.isArray(st.ord) || stackOf(id)) return false;
  const liveOk = (m) => m !== id && cardWins[m] && !cardWins[m].isDestroyed() && cardWins[m].isVisible() && !noGroup(cardWins[m]);
  const peers = st.ord.filter(liveOk);
  if (!peers.length) return false;
  let s = stacks.find((x) => peers.some((m) => x.members.includes(m)));
  if (s) {
    deckFlyFinishNow('收回入堆');
    clearInterval(deckAnim); deckAnim = null;
    deckSyncAnchor(s);
  } else {
    const peer = peers[0], pw = cardWins[peer];
    if (peers.length !== 1 || stackOf(peer) || !Array.isArray(st.peerAt) || !st.anchor) return false;
    const pb = pw.getBounds();
    if (Math.abs(pb.x - st.peerAt[0]) > 2 || Math.abs(pb.y - st.peerAt[1]) > 2) return false;
    s = { id: 'st' + (++stackSeq), members: [peer], order: [peer], active: peer, anchor: { vx: st.anchor.vx, vy: st.anchor.vy } };
    if (st.zoom > 0) s.zoom = st.zoom;
    if (st.visW > 0) s.visW = st.visW;
    stacks.push(s);
  }
  const cur = deckOrder(s).slice();
  s.members.push(id);
  const ord = st.ord.filter((m) => m === id || cur.includes(m)).concat(cur.filter((m) => !st.ord.includes(m)));
  s.order = ord;
  s.active = ord[0];
  s._nudged = null;
  deckApply(s);
  stackBroadcast(s);
  broadcastOpenStates();
  stackSave();
  return true;
}


function stackToggle(id) {
  const s = stackOf(id);
  if (!s) return false;
  const activeWin = cardWins[s.active];
  const visible = activeWin && !activeWin.isDestroyed() && activeWin.isVisible();
  if (visible && s.active === id) {
    for (const m of s.members) {
      const w = cardWins[m];
      if (w && !w.isDestroyed() && w.isVisible()) w.hide();
      if (config.cards[m]) config.cards[m].open = false;
    }
    stackSave();
  } else {
    stackShow(s, id);
  }
  broadcastOpenStates();
  return true;
}


ipcMain.on('stack-switch', (e, dir) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !w._cardId) return;
  const s = stackOf(w._cardId);
  if (!s || s.members.length < 2) return;
  const i = s.members.indexOf(s.active);
  const n = (i + (Number(dir) > 0 ? 1 : -1) + s.members.length) % s.members.length;
  deckCut(s, s.members[n]);
});
ipcMain.on('stack-jump', (e, idx) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || !w._cardId) return;
  const s = stackOf(w._cardId);
  if (!s) return;
  const t = s.members[Math.max(0, Math.min(s.members.length - 1, Number(idx) || 0))];
  deckCut(s, t);
});




function findFuseTarget(dw, cursor) {
  if (noGroup(dw)) return null;
  const A = visualRect(dw);
  const areaA = Math.max(1, (A.r - A.l) * (A.b2 - A.t));
  const myStack = dw._cardId ? stackOf(dw._cardId) : null;
  const p = cursor || (() => { try { return screen.getCursorScreenPoint(); } catch (e) { return null; } })();
  let best = null, bestScore = 0;
  for (const id in cardWins) {
    const w = cardWins[id];
    if (!w || w.isDestroyed() || !w.isVisible() || w === dw || noGroup(w)) continue;
    if (myStack && myStack.members.includes(id)) continue;
    const B = visualRect(w);
    const ow = Math.max(0, Math.min(A.r, B.r) - Math.max(A.l, B.l));
    const oh = Math.max(0, Math.min(A.b2, B.b2) - Math.max(A.t, B.t));
    if (!ow || !oh) continue;
    const areaB = Math.max(1, (B.r - B.l) * (B.b2 - B.t));
    const ratio = (ow * oh) / Math.min(areaA, areaB);
    const cursorIn = !!p && p.x >= B.l && p.x <= B.r && p.y >= B.t && p.y <= B.b2;
    const hit = ratio > 0.5 || (cursorIn && ratio >= 0.25);
    if (!hit) continue;
    const score = ratio + (cursorIn ? 1 : 0);
    if (score > bestScore) { bestScore = score; best = w; }
  }
  return best;
}



function restoreStacks() {
  for (const sv of (config.stacks || [])) {
    for (const m of (sv.members || [])) {
      if (modById[m] && !NO_SNAP_CARDS.has(m) && (!cardWins[m] || cardWins[m].isDestroyed())) openCard(m);
    }
    const members = (sv.members || []).filter((m) => modById[m] && !NO_SNAP_CARDS.has(m) && !noGroup(cardWins[m]));
    if (members.length < 2) continue;
    const valid = members.filter((m) => cardWins[m] && !cardWins[m].isDestroyed());
    if (valid.length < 2) continue;
    const active = valid.includes(sv.active) ? sv.active : valid[0];
    const order = (Array.isArray(sv.order) ? sv.order : []).filter((m) => valid.includes(m));
    for (const m of valid) if (!order.includes(m)) order.push(m);
    if (order[0] !== active) { const i = order.indexOf(active); if (i > 0) { order.splice(i, 1); order.unshift(active); } }
    const s = { id: 'st' + (++stackSeq), members: valid, order, active: order[0] };
    if (Number.isFinite(sv.visW) && sv.visW > 0) s.visW = sv.visW;
    if (Number.isFinite(sv.zoom) && sv.zoom > 0) s.zoom = sv.zoom;
    if (sv.anchor && Number.isFinite(sv.anchor.vx) && Number.isFinite(sv.anchor.vy)) s.anchor = { vx: sv.anchor.vx, vy: sv.anchor.vy };
    else deckSyncAnchor(s);
    stacks.push(s);
    for (const m of valid) {
      const w = cardWins[m];
      cancelReap(m);
      if (sv.hidden) { if (w.isVisible()) w.hide(); }
      else if (!w.isVisible() && !bootDeferring) w.showInactive();
      if (config.cards[m]) config.cards[m].open = !sv.hidden;
    }
    deckApply(s);
    stackBroadcast(s);
  }
  broadcastOpenStates();
}


function captureLayout() {
  const data = { sleeveVersion: 1, sleeve: JSON.parse(JSON.stringify(config.sleeve)), hub: null, cards: {} };
  if (hubWin && !hubWin.isDestroyed()) {
    const b = hubWin.getBounds();
    data.hub = { x: b.x, y: b.y, w: b.width, h: b.height, zoom: (hubWin._rz && hubWin._rz.zoom) || 1, open: hubWin.isVisible() };
  }
  for (const id in cardWins) {
    const w = cardWins[id];
    if (!w || w.isDestroyed()) continue;
    const b = w.getBounds();

    const rw = w._deckW0 != null ? (w._deckW0 | 0) : b.width;
    const rh = w._deckH0 != null ? (w._deckH0 | 0) : b.height;
    const rz = w._deckZ0 != null ? w._deckZ0 : ((w._rz && w._rz.zoom) || 1);
    data.cards[id] = { x: b.x, y: b.y, w: rw, h: rh, zoom: rz, open: w.isVisible() };

    if (MINI_CARDS.has(id)) {
      data.cards[id].mini = !!w._miniAt;
      if (w._miniAt) data.cards[id].miniBack = Object.assign({}, w._miniAt);
    }

    const ds = stackOf(id);
    if (ds && deckOrder(ds).indexOf(id) > 0) data.cards[id].dg = deckStripGap(stackZoom(ds));
  }


  data.stacks = stackSnapshot();
  ctx.mergeGenCard(data);
  data.scale = cardScaleNow();
  return data;
}







function stackDissolveAll() {
  deckFlyFinishNow('解散');
  deckSnapCache.clear();
  clearInterval(deckAnim); deckAnim = null;
  for (const s of stacks) for (const m of s.members) { stackClearState(m); deckRestoreSize(cardWins[m]); }
  stacks = [];
  config.stacks = [];
  saveConfig();
}
async function applyLayoutData(data, persist, onApplied) {
  if (!data || !ballWin || ballWin.isDestroyed() || gatherAnim || gatherPhase || sleeveAnchorPending) return false;
  sleeveAnchorPending = true;
  try { await ctx.syncSleeveHomeAnchor?.(); }
  finally { sleeveAnchorPending = false; }
  if (!ballWin || ballWin.isDestroyed()) return false;
  ballWin.showInactive();
  ctx.mergeGenCard(data);
  ctx.hideReferenceDrawer?.();
  let legacyHub;


  if (!data.sleeveVersion) {
    const b = hubWin && !hubWin.isDestroyed() ? hubWin.getBounds() : null;
    legacyHub = b ? { x:b.x,y:b.y,w:b.width,h:b.height,zoom:hubWin.webContents.getZoomFactor(),open:true } : null;
    data.sleeve = JSON.parse(JSON.stringify(config.sleeve));
  }
  scaleSessEnd();




  const legacy = !Array.isArray(data.stacks);
  const inferred = legacy ? require('./deck-geo').inferStacks(data.cards) : null;
  {
    const k = cardScaleNow() / (Number(data.scale) > 0 ? Number(data.scale) : 1);
    if (Math.abs(k - 1) > 0.001) {
      data = LAYOUT_SCALE.scaleSnapshot(data, k, screen.getPrimaryDisplay().workArea).data;
      data.scale = cardScaleNow();
    }
  }


  if (!data.sleeveVersion) { data.hub = legacyHub; data.sleeve = JSON.parse(JSON.stringify(config.sleeve)); }
  const openIn = (id) => !!(data.cards && data.cards[id] && data.cards[id].open && modById[id] && !modById[id].disabled);
  const targets = [];
  const src = legacy ? inferred : data.stacks;
  for (const sv of src) {
    const order = ((Array.isArray(sv.order) && sv.order.length) ? sv.order : (sv.members || [])).filter(openIn);
    for (const m of (sv.members || [])) if (openIn(m) && !order.includes(m)) order.push(m);
    if (order.length < 2) continue;
    targets.push({ order, visW: (Number.isFinite(sv.visW) && sv.visW > 0) ? sv.visW : undefined, zoom: (Number.isFinite(sv.zoom) && sv.zoom > 0) ? sv.zoom : undefined });
  }
  if (stacks.length) stackDissolveAll();




  const lw0 = cardWins['layout'];
  const layoutKeep = (lw0 && !lw0.isDestroyed() && lw0.isVisible())
    ? { x: lw0.getBounds().x, y: lw0.getBounds().y } : null;  const lt = data.cards && data.cards.layout;
  const layoutStay = !!layoutKeep && !targets.some((t) => t.order.includes('layout')) && (!lt || !lt.open || (() => {
    const [w0, h0] = lw0.getSize(), z0 = (lw0._rz && lw0._rz.zoom) || 1;
    return Math.abs((lt.w | 0) - w0) <= 2 && Math.abs((lt.h | 0) - h0) <= 2 && Math.abs((Number(lt.zoom) || 1) - z0) < 0.01;
  })());
  const doApply = () => {
    const b = ballWin.getBounds();
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const items = [];
    if (data.sleeve) {
      ctx.normalizeSleeveFold(data.sleeve, data.hub);
      const b=data.sleeve.folded?data.sleeve.expanded:data.hub;
      Object.assign(config.sleeve,data.sleeve,{orientation:data.sleeve.orientation||((b?.height||b?.h)>(b?.width||b?.w)?'vertical':'horizontal')});
    }
    if (data.hub && !config.sleeve.folded) [data.hub.w,data.hub.h]=ctx.limitSleeveSize(data.hub.w,data.hub.h,data.hub.zoom||1);
    if (hubWin && !hubWin.isDestroyed()) { const min = config.sleeve.folded ? 28 : 68; hubWin.setMinimumSize(min,min); }


    const clampZ = (win, z) => {
      const lo = (win && win._rz && win._rz.minZ) || ZMIN();
      return Math.min(ZMAX(), Math.max(lo, Number(z) || 1));
    };
    const prep = (win, t) => {
      try {
        t.zoom = clampZ(win, t.zoom);



        win._authSize = [t.w | 0, t.h | 0];
        win.setBounds({ x: Math.round(cx - t.w / 2) | 0, y: Math.round(cy - t.h / 2) | 0, width: t.w | 0, height: t.h | 0 });
        if (win._rz) {
          win._rz.zoom = t.zoom;
          win.webContents.setZoomFactor(t.zoom);
          win.webContents.send('zoom-var', t.zoom);
        }
      } catch {}
    };
    if (data.hub && data.hub.open) {
      if (!hubWin || hubWin.isDestroyed()) { toggleHub(true); if (hubWin) hubWin.hide(); }
      if (hubWin && !hubWin.isDestroyed()) {
        prep(hubWin, data.hub);
        hubWin.webContents.send('sleeve-state', config.sleeve);


        let chx = data.hub.x | 0, chy = data.hub.y | 0;
        if (!isReachable(chx, chy, data.hub.w, data.hub.h)) {
          const [dx, dy] = nudgeIntoView(chx, chy, data.hub.w, data.hub.h);
          chx += dx; chy += dy;
          try { ctx.dlog('[layout] hub 快照坐标不可达 → 搬到 (' + chx + ',' + chy + ')'); } catch (e) {}
        }
        items.push({ id: '__hub', win: hubWin, x: chx, y: chy });
        config.hubPos = [data.hub.x | 0, data.hub.y | 0];
        config.hubSize = [data.hub.w, data.hub.h];
        config.hubZoom = Math.min(ZMAX(), Math.max(ZMIN(), data.hub.zoom || 1));
        config.hubOpen = true;
      }
    } else if (hubWin && !hubWin.isDestroyed()) { hubWin.hide(); config.hubOpen = false; }
    const COMBO_IDS = ["fx", "composite", "relight"];
    const comboOpen = COMBO_IDS.find((k) => data.cards && data.cards[k] && data.cards[k].open);
    if (comboOpen && (!cardWins.fxcombo || cardWins.fxcombo.isDestroyed())) { const cw = openCard("fxcombo"); if (cw) { cw.hide(); const ct = data.cards[comboOpen]; if (ct && Number.isFinite(ct.x)) { try { cw.setBounds({ x: ct.x | 0, y: ct.y | 0, width: ct.w | 0, height: ct.h | 0 }); } catch (e) {} } } }
    for (const [id, t] of Object.entries(data.cards || {})) {
      if (!modById[id] || modById[id].disabled || !t.open) continue;
      if (modById[id].hidden) { const ow = cardWins[id]; if (ow && !ow.isDestroyed()) { try { ow.close(); } catch (e) {} } continue; }
      if (id === 'layout' && layoutStay) continue;
      if (!cardWins[id] || cardWins[id].isDestroyed()) {
        const w = openCard(id);
        if (w) w.hide();
      }
      const w = cardWins[id];
      if (!w || w.isDestroyed()) continue;

      const miniWas = !!w._miniAt;
      presetMiniForLayout(w, id, t);




      prep(w, t);
      if (MINI_CARDS.has(id)) {
        applyMinSize(w, true);
        if (miniWas !== !!w._miniAt || w._miniAt) sendMiniState(w);
      }


      let cx2 = t.x | 0, cy2 = t.y | 0;
      if (!isReachable(cx2, cy2, t.w, t.h)) {
        const [dx, dy] = nudgeIntoView(cx2, cy2, t.w, t.h);
        cx2 += dx; cy2 += dy;
        try { ctx.dlog('[layout] ' + id + ' 快照坐标不可达 → 搬到 (' + cx2 + ',' + cy2 + ')'); } catch (e) {}
      }
      items.push({ id, win: w, x: cx2, y: cy2 });
      config.cards[id] = Object.assign(config.cards[id] || {}, { x: t.x | 0, y: t.y | 0, w: t.w, h: t.h, zoom: t.zoom || 1, open: true });

      delete config.cards[id].dock; delete config.cards[id].dockWith;
    }

    const lw = cardWins['layout'];
    if (layoutStay && lw && !lw.isDestroyed()) {

      let lx = layoutKeep.x | 0, ly = layoutKeep.y | 0;
      if (lt && lt.open && Number.isFinite(lt.x) && Number.isFinite(lt.y) && ((lt.x | 0) !== lx || (lt.y | 0) !== ly)
        && isReachable(lt.x | 0, lt.y | 0, lt.w, lt.h)) {
        lx = lt.x | 0; ly = lt.y | 0;
        try { markProgMove(lw); moveWin(lw, lx, ly, true); } catch (e) {}
      }
      config.cards['layout'] = Object.assign(config.cards['layout'] || {}, { x: lx, y: ly, open: true });
    } else if (layoutKeep && lw && !lw.isDestroyed() && !items.find((i) => i.id === 'layout')) {
      items.push({ id: 'layout', win: lw, x: layoutKeep.x | 0, y: layoutKeep.y | 0 });
      config.cards['layout'] = Object.assign(config.cards['layout'] || {}, { x: layoutKeep.x, y: layoutKeep.y, open: true });
    }

    for (const id in cardWins) {
      const w = cardWins[id];
      if (!w || w.isDestroyed()) continue;
      if (id === 'layout' && layoutStay) continue;
      if (!items.find((i) => i.win === w)) {
        w.hide();
        scheduleReap(id);
        if (config.cards[id]) config.cards[id].open = false;
      }
    }
    saveConfig();


    const formed = [];
    for (const t of targets) {
      const order = t.order.filter((m) => !noGroup(cardWins[m]) && cardWins[m] && !cardWins[m].isDestroyed() && items.find((i) => i.id === m));
      if (order.length < 2) continue;
      const s = { id: 'st' + (++stackSeq), members: order.slice(), order: order.slice(), active: order[0] };
      if (t.visW) s.visW = t.visW;
      if (t.zoom) s.zoom = t.zoom;
      stacks.push(s);
      deckEnsureVisW(s);
      deckShape(s);
      deckUnifyWidth(s);
      const front = cardWins[order[0]];
      const fi = items.find((i) => i.id === order[0]);
      s.anchor = { vx: fi.x + insetOf(front), vy: fi.y + insetOf(front) };
      const T = deckTargets(s);
      if (T) for (const [m, p] of T) { const it = items.find((i) => i.id === m); if (it) { it.x = p.x | 0; it.y = p.y | 0; config.cards[m] = Object.assign(config.cards[m] || {}, { x: it.x, y: it.y }); } }
      stackBroadcast(s);
      formed.push(s);
    }
    if (formed.length) { stackSave(); try { ctx.dlog('[layout] 堆牌' + (legacy ? '(老快照·按位置反推)' : '') + ' ' + formed.map((s) => s.order.join('/')).join(' | ')); } catch (e) {} }
    else if (legacy) { try { ctx.dlog('[layout] 老快照按位置反推：无堆'); } catch (e) {} }



    if (gatherState) destroyGatherProxy(gatherState);
    gatherState = { items };

    releaseDone = () => {
      for (const s of formed) { if (stacks.includes(s)) { deckApply(s); stackBroadcast(s); } }
      if (formed.length) stackSave();
      if (legacy && persist) { try { persist(stackSnapshot()); } catch (e) {} }
      onApplied?.();
    };
    releaseAll();
    if (gatherState) releaseDone = null;
  };

  const keep = layoutStay ? new Set(['layout']) : null;
  const anyVisible = (hubWin && !hubWin.isDestroyed() && hubWin.isVisible())
    || Object.entries(cardWins).some(([id, w]) => !(keep && keep.has(id)) && w && !w.isDestroyed() && w.isVisible());
  if (anyVisible && !gatherState) gatherAll(doApply, keep);
  else {


    if (gatherState) destroyGatherProxy(gatherState);
    gatherState = null; doApply();
  }
  return true;
}

ipcMain.handle('layout-list', () => ({
  hasDefault: !!config.layouts.default,
  lastApplied: config.layouts.lastApplied || null,
  custom: (config.layouts.custom || []).map((c) => c.name),

  icons: Object.fromEntries((config.layouts.custom || []).filter((c) => c.icon).map((c) => [c.name, c.icon])),
}));

function layoutPersistStacks(name) {
  return (snap) => {
    const stored = name === '__default' ? config.layouts.default : ((config.layouts.custom || []).find((c) => c.name === name) || {}).data;
    if (!stored || Array.isArray(stored.stacks)) return;


    const f = (Number(stored.scale) > 0 ? Number(stored.scale) : 1) / cardScaleNow();
    if (Math.abs(f - 1) > 0.001) snap = snap.map((t) => Object.assign({}, t, {
      zoom: Number.isFinite(t.zoom) ? t.zoom * f : t.zoom, visW: Number.isFinite(t.visW) ? Math.round(t.visW * f) : t.visW,
      gap: Number.isFinite(t.gap) ? t.gap * f : t.gap, anchor: null }));
    stored.stacks = snap;
    saveConfig();
    try { ctx.dlog('[layout] 老布局「' + (name === '__default' ? '默认' : name) + '」已补记 ' + (snap.length ? ('堆牌 ' + snap.map((s) => s.order.join('/')).join(' | ')) : '"无堆"')); } catch (e) {}
  };
}
ipcMain.handle('layout-apply', async (_e, name) => {
  const data = name === '__default'
    ? config.layouts.default
    : ((config.layouts.custom || []).find((c) => c.name === name) || {}).data;
  if (!data) return { ok: false, error: '布局不存在' };
  const accepted = await applyLayoutData(JSON.parse(JSON.stringify(data)), layoutPersistStacks(name), () => {
    const exists = name === '__default' ? config.layouts.default : (config.layouts.custom || []).some(c => c.name === name);
    if (exists) { config.layouts.lastApplied = name; saveConfig(); }
  });
  if (!accepted) return { ok: false, error: '布局正在切换，请稍后再试' };
  olog('📐 切换布局: ' + (name === '__default' ? '默认' : name));
  return { ok: true };
});

ipcMain.handle('layout-strip-stacks', (_e, name) => {
  const stored = name === '__default' ? config.layouts.default : ((config.layouts.custom || []).find((c) => c.name === name) || {}).data;
  if (!stored) return { ok: false };
  delete stored.stacks;
  saveConfig();
  return { ok: true };
});
ipcMain.handle('layout-save', (_e, arg) => {

  const name = String((arg && typeof arg === 'object' ? arg.name : arg) || '').trim().slice(0, 12);
  const icon = arg && typeof arg === 'object' && typeof arg.icon === 'string' && /^[\w-]{1,40}$/.test(arg.icon) ? arg.icon : null;
  if (!name) return { ok: false, error: '名称为空' };
  const snap = captureLayout();
  const ex = (config.layouts.custom || []).find((c) => c.name === name);
  if (ex) { ex.data = snap; if (icon) ex.icon = icon; }
  else config.layouts.custom.push(icon ? { name, icon, data: snap } : { name, data: snap });
  saveConfig();
  broadcast('layouts-changed', {});
  olog('📐 已保存布局「' + name + '」');
  return { ok: true };
});

ipcMain.handle('layout-set-default', () => {
  const snap = captureLayout();
  if (!Object.keys(snap.cards).length && !snap.hub) return { ok: false, error: '当前没有开着的卡片' };
  config.layouts.default = snap;
  config.layouts.noDefault = false;
  saveConfig();
  broadcast('layouts-changed', {});
  olog('📐 已用当前排布原样收录为默认布局');
  return { ok: true };
});

ipcMain.handle('layout-delete', (_e, name) => {
  if (config.layouts.lastApplied === name) delete config.layouts.lastApplied;
  if (name === '__default') {
    config.layouts.default = null;
    config.layouts.noDefault = true;
    olog('📐 已删除默认布局（右键「存当前」可用当前排布重新收录）');
  } else {
    config.layouts.custom = (config.layouts.custom || []).filter((c) => c.name !== name);
  }
  saveConfig();
  broadcast('layouts-changed', {});
  return { ok: true };
});

let layoutCursor = -1;
ipcMain.handle('layout-next', () => {
  const seq = [];
  if (config.layouts.default) seq.push({ name: '__default', data: config.layouts.default });
  for (const c of (config.layouts.custom || [])) if (c && c.data) seq.push({ name: c.name, data: c.data });
  if (!seq.length) { olog('📐 还没有任何布局：先在「布局重置」卡存一个', 'err'); return { ok: false, error: '无布局' }; }
  layoutCursor = (layoutCursor + 1) % seq.length;
  const t = seq[layoutCursor];
  olog('📐 切换布局: ' + (t.name === '__default' ? '默认' : t.name) + '（' + (layoutCursor + 1) + '/' + seq.length + '）');
  applyLayoutData(JSON.parse(JSON.stringify(t.data)), layoutPersistStacks(t.name));
  return { ok: true, name: t.name };
});

ipcMain.handle('get-modules', () => ctx.MODULES_ALL || MODULES);


ipcMain.handle('get-ps-source', async () => {
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'] });
    const primary = sources.find((s) => s.display_id === String(screen.getPrimaryDisplay().id)) || sources[0];
    return primary ? primary.id : null;
  } catch (e) {
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [main] getSources异常: ' + (e && e.message) + '\n'); } catch {}
    return null;
  }
});


app.whenReady().then(() => setTimeout(() => {
  try {
    const vis = Object.entries(cardWins).filter(([, w]) => w && !w.isDestroyed() && w.isVisible());
    if (vis.length < 2) { ctx.dlog('[snaptest] 可见卡不足2张，跳过'); return; }
    const [idA, a] = vis[0], [idB, b] = vis[1];
    const ab = a.getBounds(), bb = b.getBounds();
    const st = { x: ab.x, y: ab.y, w: ab.width, h: ab.height };
    const bVisW = bb.width - 2 * insetOf(b);
    const near = Math.round(bVisW + 2 * insetOf(a)) + 5;
    const out = snapStretchW(a, st, near, 'right');
    ctx.dlog('[snaptest] a=' + idA + ' b=' + idB + ' 输入宽=' + near + ' 输出宽=' + out
      + ' b可见宽=' + bVisW.toFixed(1)
      + ' → ' + (out !== near ? '吸附生效(Δ=' + (out - near) + ')' : '吸附未生效!'));
  } catch (e) { ctx.dlog('[snaptest] 异常: ' + (e && e.message)); }
}, 6000));








let scaleSess = null, scaleSessT = 0, scalePend = null;

function scaleMiniHome(h, mx, my, k) {

  const o = {
    x: mx(h.x), y: my(h.y), w: Math.round(h.w * k), h: Math.round(h.h * k), zoom: h.zoom * k, stack: null,
    ox: Number.isFinite(Number(h.ox)) ? Math.round(Number(h.ox) * k) : null,
    oy: Number.isFinite(Number(h.oy)) ? Math.round(Number(h.oy) * k) : null,
  };
  const s = h.stack;
  if (s && Array.isArray(s.ord)) {
    o.stack = { ord: s.ord.slice(), anchor: s.anchor ? { vx: mx(s.anchor.vx), vy: my(s.anchor.vy) } : null,
      zoom: (Number(s.zoom) || 0) * k, visW: s.visW > 0 ? Math.round(s.visW * k) : 0 };
    if (Array.isArray(s.peerAt)) o.stack.peerAt = [mx(s.peerAt[0]), my(s.peerAt[1])];
  }
  return o;
}
function scaleSnapshotNow(s0) {
  const items = [];
  const add = (key, w) => {
    if (!w || w.isDestroyed() || !w._rz) return;
    const b = w.getBounds(), a = w._authSize || [b.width, b.height];
    items.push({ key, w, x: b.x, y: b.y, W: a[0], H: a[1], z: zoomOf(w), vis: w.isVisible(),
      z0: w._deckZ0, w0: w._deckW0, h0: w._deckH0, mini: w._miniAt ? Object.assign({}, w._miniAt) : null,
      home: w._miniHome ? JSON.parse(JSON.stringify(w._miniHome)) : null });
  };
  for (const id in cardWins) add(id, cardWins[id]);
  if (hubWin && !hubWin.isDestroyed()) add('__hub', hubWin);
  const gather = gatherState ? gatherState.items.map((it) => ({ it, x: it.x, y: it.y })) : null;

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y, w, h) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); };
  for (const it of items) if (it.vis) grow(it.x, it.y, it.W, it.H);
  if (!(x0 < Infinity) && gather) for (const g of gather) { const w = g.it.win; if (w && !w.isDestroyed()) { const b = w.getBounds(); grow(g.x, g.y, b.width, b.height); } }
  if (!(x0 < Infinity)) { const wa = screen.getPrimaryDisplay().workArea; grow(wa.x, wa.y, wa.width, wa.height); }

  const cfg = {};
  for (const id in config.cards) {
    if (cardWins[id] && !cardWins[id].isDestroyed()) continue;
    const c = config.cards[id];
    if (c && Number.isFinite(c.w)) cfg[id] = { x: c.x, y: c.y, w: c.w, h: c.h, zoom: c.zoom, miniBack: c.miniBack ? Object.assign({}, c.miniBack) : null,
      miniHome: c.miniHome ? JSON.parse(JSON.stringify(c.miniHome)) : null };
  }
  const st = stacks.map((s) => ({ s, zoom: s.zoom, visW: s.visW, ax: s.anchor && s.anchor.vx, ay: s.anchor && s.anchor.vy }));


  const hubAt = {};
  for (const id in config.cards) { const c = config.cards[id]; if (c && Array.isArray(c.hubAt)) hubAt[id] = c.hubAt.slice(); }
  const hubCfg = (!hubWin || hubWin.isDestroyed()) ? { size: Array.isArray(config.hubSize) ? config.hubSize.slice() : null, zoom: Number(config.hubZoom) || null, pos: Array.isArray(config.hubPos) ? config.hubPos.slice() : null } : null;
  return { s0, items, gather, cfg, st, hubAt, hubCfg, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, holdW: null, lastS: null };
}

function scaleApply(sess, s, skipW) {
  const k = s / sess.s0;
  sess.lastS = s;
  sess.holdW = skipW || null;

  let sx = 0, sy = 0;
  {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of sess.items) {
      if (!it.vis || !it.w || it.w.isDestroyed()) continue;
      const ax = sess.cx + (it.x - sess.cx) * k, ay = sess.cy + (it.y - sess.cy) * k;
      x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, ax + it.W * k); y1 = Math.max(y1, ay + it.H * k);
    }
    if (x0 < Infinity) {
      let wa = null;
      try { wa = screen.getDisplayNearestPoint({ x: Math.round(sess.cx), y: Math.round(sess.cy) }).workArea; } catch (e) {}
      if (wa && x1 - x0 <= wa.width && y1 - y0 <= wa.height) {
        if (x0 < wa.x) sx = wa.x - x0; else if (x1 > wa.x + wa.width) sx = wa.x + wa.width - x1;
        if (y0 < wa.y) sy = wa.y - y0; else if (y1 > wa.y + wa.height) sy = wa.y + wa.height - y1;
      }
    }
  }
  const mx = (x) => Math.round(sess.cx + (x - sess.cx) * k + sx), my = (y) => Math.round(sess.cy + (y - sess.cy) * k + sy);
  const gathered = new Set(sess.gather ? sess.gather.map((g) => g.it.win) : []);
  pauseSizeGuard(1200);
  for (const it of sess.items) {
    const w = it.w;
    if (!w || w.isDestroyed()) continue;
    if (skipW && w === skipW) continue;
    const z = it.z * k;
    w._rz.zoom = z;
    try { w.webContents.setZoomFactor(z); w.webContents.send('zoom-var', z); } catch (e) {}
    const x = mx(it.x), y = my(it.y), W = Math.max(1, mx(it.x + it.W) - x), H = Math.max(1, my(it.y + it.H) - y);
    if (it.z0 != null) w._deckZ0 = it.z0 * k;
    if (it.w0 != null) w._deckW0 = Math.round(it.w0 * k);
    if (it.h0 != null) w._deckH0 = Math.round(it.h0 * k);
    if (it.mini) w._miniAt = { x: mx(it.mini.x), y: my(it.mini.y), w: Math.round(it.mini.w * k), h: Math.round(it.mini.h * k), zoom: it.mini.zoom * k };
    if (it.home) w._miniHome = scaleMiniHome(it.home, mx, my, k);

    const sk = it.key !== '__hub' && stackOf(it.key);
    const behind = !!(sk && deckOrder(sk)[0] !== it.key);
    if (!behind) applyMinSize(w, true);
    w._authSize = [W, H];
    try {
      if (gathered.has(w)) resizeCard(w, W, H);
      else deckSetBounds(w, { x, y, width: W, height: H });
    } catch (e) {}
    if (it.key === '__hub') {
      config.hubSize = [W, H]; config.hubZoom = z;
      if (!gathered.has(w)) config.hubPos = [x, y];
    } else {
      const own = { w: w._deckW0 != null ? w._deckW0 : W, h: w._deckH0 != null ? w._deckH0 : H, zoom: w._deckZ0 != null ? w._deckZ0 : z };
      if (!gathered.has(w)) { own.x = x; own.y = y; }
      if (it.mini) own.miniBack = w._miniAt;
      if (it.home) own.miniHome = w._miniHome;
      config.cards[it.key] = Object.assign(config.cards[it.key] || {}, own);
    }
  }
  if (sess.gather) for (const g of sess.gather) {
    g.it.x = mx(g.x); g.it.y = my(g.y);
    if (g.it.id === '__hub') config.hubPos = [g.it.x, g.it.y];
    else if (g.it.id && config.cards[g.it.id]) Object.assign(config.cards[g.it.id], { x: g.it.x, y: g.it.y });
  }
  for (const id in sess.cfg) {
    const c = sess.cfg[id];
    const nx = mx(c.x), ny = my(c.y);
    const v = { x: nx, y: ny, w: Math.max(1, mx(c.x + c.w) - nx), h: Math.max(1, my(c.y + c.h) - ny), zoom: (Number(c.zoom) || 1) * k };
    if (c.miniBack) v.miniBack = { x: mx(c.miniBack.x), y: my(c.miniBack.y), w: Math.round(c.miniBack.w * k), h: Math.round(c.miniBack.h * k), zoom: (Number(c.miniBack.zoom) || 1) * k };
    if (miniHomeSane(c.miniHome)) v.miniHome = scaleMiniHome(c.miniHome, mx, my, k);
    config.cards[id] = Object.assign(config.cards[id] || {}, v);
  }
  for (const id in sess.hubAt) {
    const c = config.cards[id];
    if (c && Array.isArray(c.hubAt)) c.hubAt = [mx(sess.hubAt[id][0]), my(sess.hubAt[id][1])];
  }
  if (sess.hubCfg && (!hubWin || hubWin.isDestroyed())) {
    const h = sess.hubCfg;
    if (h.size) config.hubSize = [Math.max(1, Math.round(h.size[0] * k)), Math.max(1, Math.round(h.size[1] * k))];
    if (h.zoom) config.hubZoom = h.zoom * k;
    if (h.pos) config.hubPos = [mx(h.pos[0]), my(h.pos[1])];
  }

  for (const t of sess.st) {
    const s2 = t.s;
    if (!stacks.includes(s2)) continue;
    if (Number.isFinite(t.zoom) && t.zoom > 0) s2.zoom = t.zoom * k;
    if (Number.isFinite(t.visW) && t.visW > 0) s2.visW = Math.round(t.visW * k);
    if (Number.isFinite(t.ax)) s2.anchor = { vx: sess.cx + (t.ax - sess.cx) * k + sx, vy: sess.cy + (t.ay - sess.cy) * k + sy };
    try { deckApply(s2); } catch (e) {}
  }
}


function scaleSessEnd() {
  const s = scaleSess;
  if (!s) return;
  scaleSess = null;
  if (s.holdW && s.lastS != null) {
    try { scaleApply(s, s.lastS, null); stackSave(); saveConfig(); } catch (e) { try { ctx.dlog('[cardScale] 收尾异常 ' + (e && e.message)); } catch (e2) {} }
  }
}
ctx.scaleCards = (fromS, toS, why, skipW) => {
  const a = Math.max(0.5, Math.min(1.5, Number(fromS) || 1)), b = Math.max(0.5, Math.min(1.5, Number(toS) || 1));
  if (Math.abs(a - b) < 1e-4 && !scaleSess) return false;

  if (gatherAnim || gatherPhase) {
    scalePend = { a: scalePend ? scalePend.a : a, b, why, skipW: skipW || null };
    setTimeout(() => { const p = scalePend; scalePend = null; if (p) ctx.scaleCards(p.a, p.b, p.why, p.skipW); }, 250);
    return false;
  }
  try {

    if (!scaleSess || (!scaleSess.holdW && Date.now() - scaleSessT > 1500)) scaleSess = scaleSnapshotNow(a);
    scaleSessT = Date.now();
    scaleApply(scaleSess, b, skipW);
    stackSave();
    saveConfig();
    try { ctx.dlog('[cardScale] ' + Math.round(scaleSess.s0 * 100) + '% → ' + Math.round(b * 100) + '%' + (why ? '（' + why + '）' : '')); } catch (e) {}
    return true;
  } catch (e) {
    try { ctx.dlog('[cardScale] 异常 ' + ((e && e.stack) || e)); } catch (e2) {}
    return false;
  }
};


ipcMain.handle('card-scale-live', (e, v, hold) => {
  const prev = cardScaleNow();
  const now = Math.max(50, Math.min(150, Math.round(Number(v) || 100)));
  config.ui.cardScale = now;
  let skip = null;
  if (hold) { try { skip = BrowserWindow.fromWebContents(e.sender); } catch (e2) {} }
  return { ok: ctx.scaleCards(prev, now / 100, '拖动', skip), scale: now };
});
ctx.cardScaleNow = cardScaleNow;
ctx.scaleSessEnd = scaleSessEnd;

ctx.broadcast = broadcast;
ctx.cardWins = cardWins;
ctx.glassWinOpts = glassWinOpts;




ctx.popupOpts = (kind, b) => {
  const bb = b || {};



  const bw = Number(bb.width) || 0, bh = Number(bb.height) || 0;
  let wa;
  try { wa = screen.getDisplayNearestPoint({ x: Math.round((Number(bb.x) || 0) + bw / 2), y: Math.round((Number(bb.y) || 0) + bh / 2) }).workArea; }
  catch (e) { wa = screen.getPrimaryDisplay().workArea; }
  const sz = POPUP.clampSize((config.popupSize || {})[kind], wa, bb);
  let x = Number.isFinite(Number(bb.x)) ? Number(bb.x) : wa.x, y = Number.isFinite(Number(bb.y)) ? Number(bb.y) : wa.y;
  if (bw > 0 && bh > 0) {
    let ref = null;
    try { const p = cardWins.progress; if (p && !p.isDestroyed() && p.isVisible()) ref = p.getBounds(); } catch (e) {}
    if (ref && (x + bw / 2) < (ref.x + ref.width / 2)) x = x + bw - sz.w;
    y = Math.round(y + bh / 2 - sz.h / 2);
  }
  x = Math.round(Math.max(wa.x, Math.min(x, wa.x + wa.width - sz.w)));
  y = Math.round(Math.max(wa.y, Math.min(y, wa.y + wa.height - sz.h)));
  return POPUP.winOpts(Object.assign({}, bb, { x, y, width: sz.w, height: sz.h, show: false, movable: kind === 'cut' || kind === 'fx' }));
};
ctx.popupWatch = (kind, win) => {
  if (kind === 'cut' || kind === 'fx') win._editPreview = true;
  return POPUP.watch(kind, win, () => config, saveConfig);
};
ipcMain.on('edit-preview-move', (event, phase, dx, dy) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win?._editPreview || win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame) return;
  if (phase === 'start') { win._previewOrigin = win.getPosition(); return; }
  if (phase === 'end') { win._previewOrigin = null; return; }
  if (phase !== 'move' || !win._previewOrigin || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const [x, y] = win._previewOrigin;
  moveWin(win, x + Math.round(dx), y + Math.round(dy));
});
ctx.popupKeepSec = () => {
  const n = Number(config.ui && config.ui.popupKeep);
  return Number.isFinite(n) ? Math.max(0, Math.min(3600, Math.round(n))) : 120;
};
ctx.popupHold = (kind, fn) => POPUP.hold(kind, ctx.popupKeepSec(), fn);
ctx.popupCancel = (kind) => POPUP.cancel(kind);
ctx.popupMin = () => ({ w: POPUP.MIN_W, h: POPUP.MIN_H });


ctx.getBallWin = () => ballWin;
ctx.getHubWin = () => hubWin;
ctx.createBallWindow = createBallWindow;
ctx.toggleHub = toggleHub;
ctx.openCard = openCard;
ctx.broadcastOpenStates = broadcastOpenStates;
ctx.captureLayout = captureLayout;
ctx.applyLayoutData = applyLayoutData;
ctx.restoreStacks = restoreStacks;
ctx.recoverAllWindows = recoverAllWindows;
