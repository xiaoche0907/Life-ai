
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');





ipcMain.handle('lh-prep-drag', (_e, { base64, name }) => {
  try {
    const dir = path.join(ctx.genDir(), 'lightdrag');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || '灯光示意').replace(/[<>:"/\\|?*]/g, '_').slice(0, 60);
    const file = path.join(dir, safe + '.png');
    fs.writeFileSync(file, Buffer.from(base64, 'base64'));
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});
ipcMain.on('lh-start-drag', (e, file) => {
  try {
    const { nativeImage } = require('electron');
    let icon = nativeImage.createFromPath(file);
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 64 });
    } else {

      icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    }
    e.sender.startDrag({ file, icon });
  } catch (err) {
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [lh-drag] ' + (err && err.message) + '\n'); } catch {}
  }
});


let peeDeadline = null, peeTimer = null;
function peeClear() { clearTimeout(peeTimer); peeTimer = null; peeDeadline = null; }

const PEE_QUOTES = [
  '你今天修的图真的很棒喵！',
  '休息是为了修更好的图～',
  '喝口水，伸个懒腰，世界都亮了',
  '你的审美今天也在线哦♥',
  '再厉害的修图师也要照顾好膀胱',
  '起来走两步，灵感会追上你的',
  '你已经很努力了，奖励自己一杯水',
  '远眺30秒，眼睛会谢谢你喵',
  '深呼吸～肩膀放松放松',
  '今天的你比昨天更会修图了',
  '别忘了你是最棒的喵！',
  '图不会跑，健康要紧～',
  '转转手腕，脖子也动一动',
  '灵感正在洗手间等你（真的）',
  '慢一点没关系，你一直在变强',
  '世界需要你，先去尿尿',
  '你修的不是图，是艺术喵♥',
  '站起来！让血液也活动活动',
];
ipcMain.handle('pee-start', (_e, seconds) => {
  peeClear();
  const ms = Math.max(1, Math.min(43200, Number(seconds) || 2700)) * 1000;
  peeDeadline = Date.now() + ms;
  peeTimer = setTimeout(() => {
    peeDeadline = null; peeTimer = null;
    const pool = [...PEE_QUOTES].sort(() => Math.random() - 0.5);
    let i = 0;
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed()) continue;
      w.webContents.send('pee-alarm', { phrase: pool[i++ % pool.length] });
    }
    ctx.olog('🚽 来福提醒你该尿尿了！');
  }, ms);
  return { ok: true, deadline: peeDeadline };
});
ipcMain.handle('pee-stop', () => { peeClear(); return { ok: true }; });
ipcMain.handle('pee-status', () => ({ deadline: peeDeadline }));
ipcMain.on('pee-ack', () => ctx.broadcast('pee-alarm-clear', {}));
