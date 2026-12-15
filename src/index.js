







const { app, ipcMain } = require('electron');
require('./core/window-input');
const _path = require('path');










process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '64';



try { app.setPath('userData', _path.join(app.getPath('appData'), '橙AIper')); } catch (e) {}



if (process.platform === 'win32') {
  try { app.setAppUserModelId('com.orange.aiper'); } catch {}
}






app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');





app.commandLine.appendSwitch('disable-renderer-accessibility');


if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {

const ctx = require('./core/ctx');





const _elogPath = () => { try { return require('path').join(app.getPath('temp'), 'orange-glass.log'); } catch (e) { return null; } };
const _elog = (tag, v) => {
  try { const p = _elogPath(); if (p) require('fs').appendFileSync(p, new Date().toISOString() + ' ' + tag + ' ' + String(v).slice(0, 800) + '\n'); } catch (e) {}
};
process.on('unhandledRejection', (reason) => {
  _elog('[unhandled]', (reason && (reason.stack || reason.message)) || String(reason));
});
let quitting = false;
process.on('uncaughtException', (err) => {
  const txt = String((err && (err.stack || err.message)) || err);
  if (/Render frame was disposed|Object has been destroyed|ERR_ABORTED/.test(txt)) return;
  _elog('[uncaught]', txt);
  if (quitting) { try { app.exit(0); } catch (e) {} }
});
app.on('before-quit', () => {
  quitting = true;
  setTimeout(() => {
    try { _elog('[quit] 3 秒没退干净，强制结束'); } catch (e) {}
    try { app.exit(0); } catch (e) {}
  }, 3000).unref();
});

require('./core/card-tasks');
require('./core/state');
require('./core/prompt-ctl');
require('./core/log');
require('./core/windows');
require('./core/bridge');
require('./core/bridge-install');
require('./core/fgwatch');
require('./core/com-bridge');
require('./core/providers');
require('./core/plib');
require('./core/plib-import');
require('./core/plib-update');
require('./core/updater');
require('./core/gen');
require('./core/garment-retouch');
require('./core/recolor');
require('./core/skinmatch');
require('./core/layersplit');
require('./core/tile');
require('./core/imgwork');
require('./core/viewer');
require('./core/tween');
require('./core/modelstore');
require('./core/uninstall');
require('./core/screenshot');
require('./core/thumbs');
require('./core/video');
require('./core/inputpop');
require('./core/presetpop');
require('./core/refpeek');
require('./core/minilaunch');
require('./core/sleeve');
require('./core/refs-drawer');
require('./core/sleeve-menu');
require('./core/sleeve-dock');
require('./core/generation-settings');
require('./core/chat');
require('./core/model-sync');
require('./core/forge');
require('./core/comfy');
require('./core/relight');
require('./core/lighting-studio');
require('./core/compare/main');
require('./core/glow');
require('./core/match');
require('./core/autofix');
require('./core/takeover');
require('./core/agent');
require('./core/qpresets');
require('./core/split');
require('./core/cutout');
require('./core/depthfx');
require('./core/portrait');
require('./core/diagnose');



require('./core/psautostart');
require('./core/misc');
require('./core/tray');





let shuttingDown = false;
ctx.shutdownNow = (why) => {
  if (shuttingDown) return;
  shuttingDown = true;
  try { ctx.dlog('[quit] 系统会话结束(' + why + ')：立即落盘并退出'); } catch {}
  try { ctx.flushConfig && ctx.flushConfig(); } catch {}
  try { ctx.flushPlib && ctx.flushPlib(); } catch {}
  try { ctx.flushTasks && ctx.flushTasks(); } catch {}
  try { ctx.fgwatchStop && ctx.fgwatchStop(); } catch {}
  app.exit(0);
};
app.on('browser-window-created', (_e, w) => {
  try { w.on('session-end', () => ctx.shutdownNow('session-end')); } catch {}
});

app.on('second-instance', (_e, argv) => {

  if ((Array.isArray(argv) && argv.includes('--from-ps')) || (ctx.psAutoStart && ctx.psAutoStart.fromPs(argv))) { try { ctx.dlog('[psauto] PS 启动时又拉了一次，已经开着，不打扰'); } catch (e) {} return; }

  if (require('./core/editor-host').openMedia(argv)) return;
  ctx.toggleHub(true);
  if (ctx.revealForUser) ctx.revealForUser('再次启动');
});


app.whenReady().then(() => {



  if (process.platform === 'darwin') {
    try {
      const { Menu } = require('electron');
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
        { role: 'editMenu' },
      ]));
    } catch (e) {}
  }
  ctx.loadConfig();
  ctx.mergeGenCard(ctx.config);

  try { ctx.promptCtl && ctx.promptCtl.migrate(); } catch (e) {}

  try {
    ctx.olog('Life-ai 6.0.47 · 来福已启动，原作信息见外观设置中的声明。');
  } catch (e) {}


  try { ctx.applyPerf && ctx.applyPerf('启动'); } catch (e) {}
  ctx.startBridgeServer();
  ctx.createBallWindow();
  const config = ctx.config;

  ctx.beginBootChoreo();
  ctx.toggleHub(true);
  const COMBO = ["fx", "composite", "relight"];
  let comboOpen = false;
  for (const [id, c] of Object.entries(config.cards)) {
    if (!c.open || !ctx.modById[id]) continue;
    if (ctx.modById[id].hidden) { if (COMBO.includes(id)) comboOpen = true; continue; }
    ctx.openCard(id);
  }
  if (comboOpen && ctx.modById.fxcombo) ctx.openCard("fxcombo");
  ctx.restoreStacks();
  ctx.recoverAllWindows();
  ctx.finishBootChoreo();
  require('./core/editor-host').openMedia(process.argv);



  setTimeout(() => {
    try {
      if (config.perf && config.perf.lite) return;
      const gb = require('os').totalmem() / 1024 / 1024 / 1024;
      if (gb < 8) {
        ctx.olog('💡 这台机器内存 ' + gb.toFixed(1) + 'GB，可到设置卡开「流畅优先（低配电脑）」——'
          + '开启后收起卡片更早释放内存、少跑装饰动画，能明显缓解卡顿', 'info');
      }
    } catch (e) {}
  }, 6000);




  setTimeout(() => {
    if (!config.layouts.default && !config.layouts.noDefault) {
      const snap = ctx.captureLayout();
      if (Object.keys(snap.cards).length || snap.hub) {
        config.layouts.default = snap;
        ctx.saveConfig();
        ctx.olog('📐 已将当前布局原样收录为默认布局');
      }
    }
  }, 3000);



});

app.on('window-all-closed', () => app.quit());
ipcMain.on('app-quit', () => app.quit());
}
