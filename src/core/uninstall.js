







const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const os = require('os');
const ctx = require('./ctx');

const log = (m) => { try { ctx.dlog('[uninstall] ' + m); } catch (e) {} };

const defaultModels = () => path.join(app.getPath('userData'), 'models');
const modelsCustom = () => {
  const d = ctx.config && ctx.config.modelsDir;
  return !!(typeof d === 'string' && d.trim());
};
const modelsPath = () => (modelsCustom() ? path.resolve(ctx.config.modelsDir.trim()) : defaultModels());



function findUninstaller() {
  if (!app.isPackaged) return '';
  const dir = path.dirname(process.execPath);
  const names = ['Uninstall Life-ai.exe'];
  for (const n of names) {
    const p = path.join(dir, n);
    try { if (fs.existsSync(p)) return p; } catch (e) {}
  }
  try {
    const hit = fs.readdirSync(dir).find((f) => /^uninstall.*\.exe$/i.test(f));
    if (hit) return path.join(dir, hit);
  } catch (e) {}
  return '';
}


async function dirInfo(dir) {
  let exists = false;
  try { exists = fs.existsSync(dir); } catch (e) {}
  if (!exists) return { exists: false, size: 0, files: 0 };
  const t0 = Date.now();
  let size = 0, files = 0, done = true;
  const walk = async (d, depth) => {
    if (depth > 6 || Date.now() - t0 > 3000) { done = false; return; }
    let list = [];
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) { return; }
    for (const it of list) {
      if (Date.now() - t0 > 3000) { done = false; return; }
      const p = path.join(d, it.name);
      if (it.isDirectory()) await walk(p, depth + 1);
      else if (it.isFile()) {
        try { size += (await fs.promises.stat(p)).size; files++; } catch (e) {}
      }
    }
  };
  await walk(dir, 0);
  return { exists: true, size: done ? size : 0, files, done };
}

ipcMain.handle('uninstall-info', async () => {
  const u = findUninstaller();
  const mp = modelsPath();
  const info = await dirInfo(mp);
  return {
    ok: true,
    packaged: !!app.isPackaged,
    hasUninstaller: !!u,
    uninstaller: u,
    version: app.getVersion(),
    exe: process.execPath,
    modelsPath: mp,
    modelsCustom: modelsCustom(),
    modelsExists: info.exists,
    modelsSize: info.size,
    modelsFiles: info.files,
  };
});

let busy = false;
ipcMain.handle('uninstall-run', async (e, p) => {
  const opt = p || {};
  if (busy) return { ok: false, error: '正在卸载，请稍等' };
  const u = findUninstaller();
  if (!u) {
    return {
      ok: false,
      error: app.isPackaged
        ? '没找到卸载程序：安装目录里没有「Uninstall Life-ai.exe」。可以到「设置 → 应用 → 已安装的应用」里卸载'
        : '这是开发版（源码直接运行），没有安装包也就没有卸载程序；这里不会删任何文件',
    };
  }
  busy = true;

  if (opt.models && !modelsCustom()) {
    try {
      try { e.sender.send('uninstall-progress', { stage: 'models' }); } catch (x) {}
      await fs.promises.rm(defaultModels(), { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
      log('模型文件夹已删除：' + defaultModels());
    } catch (err) {
      log('模型文件夹删除失败（继续卸载本体）：' + ((err && err.message) || err));
    }
  } else if (opt.models && modelsCustom()) {
    log('模型文件夹是用户自选的，不删：' + modelsPath());
  }

  try { e.sender.send('uninstall-progress', { stage: 'launch' }); } catch (x) {}
  try {

    const child = spawn(u, ['/S'], { detached: true, stdio: 'ignore', cwd: os.tmpdir() });
    child.unref();
  } catch (err) {
    busy = false;
    return { ok: false, error: '启动卸载程序失败：' + ((err && err.message) || err) };
  }
  log('已启动卸载程序：' + u + ' → 软件即将退出');
  setTimeout(() => { try { app.exit(0); } catch (x) {} }, 800);
  return { ok: true, quit: true };
});
