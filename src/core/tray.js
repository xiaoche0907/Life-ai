


const { app, Tray, Menu, nativeImage, ipcMain } = require('electron');
const path = require('path');
const ctx = require('./ctx');

let tray = null;

function pullFront(tag) {
  try { if (ctx.isGathered && ctx.isGathered() && ctx.ballGatherToggle) ctx.ballGatherToggle(); } catch (e) {}
  try { if (ctx.fgwatchOverride) ctx.fgwatchOverride(); } catch (e) {}
  try { if (ctx.assertTopmost) ctx.assertTopmost(tag, true); } catch (e) {}
}


function menuSpec() {
  const gathered = !!(ctx.isGathered && ctx.isGathered());
  return [
    {
      id: 'gather', ico: 'orange', label: gathered ? '释放卡牌' : '收纳卡牌',
      act: () => { try { ctx.ballGatherToggle && ctx.ballGatherToggle(); } catch (e) {} },
    },
    { id: 'restart', ico: 'refresh', label: '重启软件', act: () => { try { app.relaunch(); } catch (e) {} app.quit(); } },
    { id: 'quit', ico: 'power', label: '退出Life-ai · 来福', quit: true, act: () => app.quit() },
  ];
}

function buildMenu() {
  return Menu.buildFromTemplate(menuSpec().map((it) => ({ label: it.label, click: () => it.act() })));
}

function menuForBall() {
  return menuSpec().map(({ id, ico, label, quit }) => ({ id, ico, label, quit: !!quit }));
}


ctx.trayMenuSpec = menuSpec;
ipcMain.handle('app-menu-items', () => menuForBall());
ipcMain.on('app-menu-act', (_e, id) => {
  const it = menuSpec().find((x) => x.id === id);
  if (!it) return;
  try { it.act(); } catch (e) {}
});
function createTray() {
  if (tray) return;
  try {
    const img = nativeImage.createFromPath(path.join(ctx.SRC, 'icon-256.png'));

    const trayImg = img.isEmpty() ? nativeImage.createEmpty()
      : (process.platform === 'darwin' ? nativeImage.createFromBuffer(img.resize({ width: 36, height: 36 }).toPNG(), { scaleFactor: 2 }) : img.resize({ width: 32, height: 32 }));
    tray = new Tray(trayImg);
    tray.setToolTip('Life-ai · 来福');


    const IS_MAC = process.platform === 'darwin';
    tray.on('click', () => {
      if (IS_MAC) { try { tray.popUpContextMenu(buildMenu()); } catch (e) {} return; }
      pullFront('托盘左键');
    });
    tray.on('right-click', () => { try { tray.popUpContextMenu(buildMenu()); } catch (e) {} });
    try { ctx.dlog('[tray] 托盘图标已创建'); } catch (e) {}
  } catch (e) {
    try { ctx.dlog('[tray] 创建失败: ' + (e && e.message)); } catch (e2) {}
  }
}

app.whenReady().then(() => setTimeout(createTray, 800));
ctx.getTray = () => tray;
