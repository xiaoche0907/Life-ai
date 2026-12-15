



const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const ctx = require('./ctx');

const PAD = 12, W = 250, H = 64;


const ICON_COLS = 8, ICON_CELL = 28;
const panelH = (n) => (n ? H + 18 + Math.ceil(n / ICON_COLS) * ICON_CELL + 4 : H);
const log = (m) => { try { ctx.dlog('[inputpop] ' + m); } catch (e) {} };
let cur = null;
ctx.getInputPop = () => cur?.win;


function boundsNear(ab, ph) {
  const pt = ab ? { x: Math.round(ab.x + ab.width / 2), y: Math.round(ab.y + ab.height / 2) } : screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const ww = W + PAD * 2, wh = (ph || H) + PAD * 2, gap = 2;
  let x, y;
  if (ab) {
    const right = (wa.x + wa.width) - (ab.x + ab.width), left = ab.x - wa.x;
    x = (right >= ww + gap || right >= left) ? ab.x + ab.width + gap : ab.x - gap - ww;
    y = Math.round(ab.y + ab.height / 2 - wh / 2);
  } else {
    x = pt.x - Math.round(ww / 2);
    y = pt.y - Math.round(wh / 2);
  }
  return {
    x: Math.max(wa.x, Math.min(x, wa.x + wa.width - ww)),
    y: Math.max(wa.y, Math.min(y, wa.y + wa.height - wh)),
    width: ww, height: wh,
  };
}
function finish(val, why, returnFocus = false) {
  const c = cur;
  cur = null;
  if (!c) return;
  clearInterval(c.outsideTimer);
  try { if (!c.win.isDestroyed()) c.win.destroy(); } catch (e) {}
  const n = val && typeof val === 'object' ? String(val.text || '').length : (val ? val.length : 0);
  log('关闭 · ' + why + (n ? '（' + n + ' 字' + (val && val.icon ? ' · 图标 ' + val.icon : '') + '）' : ''));
  try { if (ctx.assertTopmost) ctx.assertTopmost('输入框关闭'); } catch (e) {}
  try { if (returnFocus && ctx.returnForeground) ctx.returnForeground(); } catch (e) {}
  c.resolve(val);
}

ipcMain.handle('inputpop-open', (e, opts) => new Promise((resolve) => {
  if (cur) finish(null, '又开了一个');
  opts = opts || {};
  const max = Math.max(1, Math.min(200, Number(opts.maxLength) || 40));
  const icons = Array.isArray(opts.icons) ? opts.icons.filter((x) => x && typeof x.k === 'string' && typeof x.svg === 'string').slice(0, 48) : null;
  const anchor = BrowserWindow.fromWebContents(e.sender);
  const b = boundsNear(anchor && !anchor.isDestroyed() ? anchor.getBounds() : null, panelH(icons ? icons.length : 0));
  const win = new BrowserWindow(ctx.glassWinOpts(Object.assign({ show: false, focusable: true, minimizable: false, maximizable: false, movable: false }, b)));
  win.setAlwaysOnTop(true, 'screen-saver');
  cur = { win, resolve, max, icons: !!icons };
  const nat = ctx.win32?.();


  let checkOutside;
  if (nat) {
    const handle = String(win.getNativeWindowHandle().readBigUInt64LE(0));
    const buttonDown = () => !!((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2) | nat.GetAsyncKeyState(4)) & 0x8000);
    let wasDown = buttonDown();
    checkOutside = () => {
      if (!cur || cur.win !== win || !win.isVisible()) return;
      const down = buttonDown(), pressed = down && !wasDown;
      wasDown = down;
      if (!pressed) return;
      const pt = {};
      if (nat.GetCursorPos(pt) && nat.addr(nat.GetAncestor(nat.WindowFromPoint(pt), 2)) !== handle) finish(null, '点了外面');
    };
    cur.outsideTimer = setInterval(checkOutside, 25);
  }
  const ui = (ctx.config && ctx.config.ui) || {};
  win.webContents.on('did-finish-load', () => {
    try {
      win.webContents.send('inputpop-data', {
        placeholder: String(opts.placeholder || ''), value: String(opts.value || ''), maxLength: max,
        accent: ui.accent || null, blind: ui.featureNotes === false,
        icons: icons || null, icon: typeof opts.icon === 'string' ? opts.icon : null, cols: ICON_COLS, cell: ICON_CELL,
      });
    } catch (e2) {}
    try { win.show(); win.focus(); } catch (e2) {}
  });
  win.on('blur', () => {
    if (!cur || cur.win !== win) return;
    if (checkOutside) checkOutside();
    else finish(null, '窗口失焦');
  });
  win.on('closed', () => { if (cur && cur.win === win) finish(null, '窗口关闭'); });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'inputpop.html'));
  log('打开 · 来自 ' + (anchor ? anchor.webContents.getURL().split('/').pop() : '?'));
}));
ipcMain.on('inputpop-done', (e, p) => {
  if (!cur || BrowserWindow.fromWebContents(e.sender) !== cur.win) return;
  const text = p && !p.cancel ? String(p.text || '').trim().slice(0, cur.max) : '';
  const icon = p && typeof p.icon === 'string' && /^[\w-]{1,40}$/.test(p.icon) ? p.icon : undefined;
  finish(text ? (cur.icons ? { text, icon } : text) : null, text ? '回车确认' : '取消', true);
});
