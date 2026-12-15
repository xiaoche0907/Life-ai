




const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const ctx = require('./ctx');

const PAD = 12, W = 248;
const HEAD = 32, ROW = 32, FOOT = 24, MAX_ROWS = 11;
const log = (m) => { try { ctx.dlog('[presetpop] ' + m); } catch (e) {} };
let cur = null;

const panelH = (n) => HEAD + FOOT + ROW * Math.max(1, Math.min(MAX_ROWS, n)) + 8;


function boundsNear(ab, ph) {
  const pt = ab ? { x: Math.round(ab.x + ab.width / 2), y: Math.round(ab.y + ab.height / 2) } : screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const ww = W + PAD * 2, wh = ph + PAD * 2, gap = 2;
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

function finish(res, why) {
  const c = cur;
  cur = null;
  if (!c) return;
  try { if (!c.win.isDestroyed()) c.win.destroy(); } catch (e) {}
  log('关闭 · ' + why + (res && res.ran ? '（跑了「' + (res.name || '') + '」' + (res.ok ? '' : ' 失败') + '）' : ''));
  try { if (ctx.assertTopmost) ctx.assertTopmost('快速预设关闭'); } catch (e) {}
  try { if (ctx.returnForeground) ctx.returnForeground(); } catch (e) {}
  c.resolve(res || { ran: false });
}

ipcMain.handle('presetpop-open', (e) => new Promise((resolve) => {
  if (cur) finish({ ran: false }, '又开了一个');

  let list = [];
  try { list = (ctx.portraitListPresets && ctx.portraitListPresets()) || []; } catch (err) { log('列预设失败：' + ((err && err.message) || err)); }
  const anchor = BrowserWindow.fromWebContents(e.sender);
  const b = boundsNear(anchor && !anchor.isDestroyed() ? anchor.getBounds() : null, panelH(list.length));
  const win = new BrowserWindow(ctx.glassWinOpts(Object.assign({ show: false, focusable: true, minimizable: false, maximizable: false, movable: false }, b)));
  win.setAlwaysOnTop(true, 'screen-saver');
  cur = { win, resolve };
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.send('presetpop-data', { presets: list.map((x) => ({ id: x.id, name: x.name })) }); } catch (e2) {}
    try { win.show(); win.focus(); } catch (e2) {}
  });
  win.on('blur', () => { if (cur && cur.win === win && !cur.running) finish({ ran: false }, '点了外面'); });
  win.on('closed', () => { if (cur && cur.win === win) finish({ ran: false }, '窗口关闭'); });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'presetpop.html'));
  log('打开 · ' + list.length + ' 套预设 · 来自 ' + (anchor ? anchor.webContents.getURL().split('/').pop() : '?'));
}));

ipcMain.handle('presetpop-pick', async (e, id) => {
  if (!cur || BrowserWindow.fromWebContents(e.sender) !== cur.win) return { ok: false, error: '窗口已经关了' };
  const win = cur.win;
  const hit = (() => { try { return (ctx.portraitListPresets && ctx.portraitListPresets() || []).find((x) => x.id === id); } catch (err) { return null; } })();
  if (!hit) { finish({ ran: false }, '预设不见了'); return { ok: false, error: '预设不存在（可能被删了）' }; }

  if (cur) cur.running = true;
  log('运行「' + hit.name + '」');
  let r;
  try {
    r = ctx.portraitQuickPreset ? await ctx.portraitQuickPreset({ id }) : { ok: false, error: '一键预设没接上（重启软件）' };
  } catch (err) {
    r = { ok: false, error: (err && err.message) || String(err) };
  }
  const out = { ran: true, ok: !!(r && r.ok), name: hit.name, ms: (r && r.ms) || 0, error: (r && r.error) || '', item: (r && r.item) || null };

  try { if (!win.isDestroyed()) win.webContents.send('presetpop-done', out); } catch (e2) {}
  if (cur) cur.running = false;
  finish(out, '跑完了');
  return out;
});
