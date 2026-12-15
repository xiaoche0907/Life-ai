
const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');


const glassLogPath = () => path.join(app.getPath('temp'), 'orange-glass.log');



const LOG_CAP = 20 * 1024 * 1024;
function rotateGlassLog() {
  try {
    const p = glassLogPath();
    const st = fs.statSync(p);
    if (st.size < LOG_CAP) return;
    const old = p.replace(/\.log$/, '.1.log');
    try { fs.rmSync(old, { force: true }); } catch (e) {}
    fs.renameSync(p, old);
  } catch (e) {}
}
rotateGlassLog();
setInterval(rotateGlassLog, 30 * 60 * 1000).unref();








let lagExpect = 0, lagStallFrom = 0;
function lagTick() {
  const now = Date.now();
  if (lagExpect && lagStallFrom) {

    const from = lagStallFrom, ms = now - lagExpect;
    lagStallFrom = 0;
    let ps = '';
    try { ps = ctx.bridgeVer && ctx.bridgeVer() > 0 ? ' · PS桥接在线' : ' · PS桥接离线'; } catch (e) {}
    try {
      fs.appendFileSync(glassLogPath(), new Date(from).toISOString() + ' [lag] ⚠ 主进程卡住 '
        + (now - from) / 1000 + ' 秒（' + new Date(from).toTimeString().slice(0, 8) + ' → ' + new Date(now).toTimeString().slice(0, 8)
        + '）' + ps + ' · 线程池 ' + (process.env.UV_THREADPOOL_SIZE || '默认4') + '\n');
    } catch (e) {}
    if (now - from > 8000) {
      try { if (ctx.diagAuto) ctx.diagAuto('主进程卡住 ' + Math.round((now - from) / 1000) + ' 秒'); } catch (e) {}
    }
  } else if (lagExpect && now - lagExpect > 3000) {
    lagStallFrom = lagExpect;
  }
  lagExpect = Date.now();
  setTimeout(lagTick, 1000).unref();
}
setTimeout(lagTick, 5000).unref();

try { fs.appendFileSync(glassLogPath(), new Date().toISOString() + ' [boot] 线程池 UV_THREADPOOL_SIZE=' + (process.env.UV_THREADPOOL_SIZE || '默认4') + '\n'); } catch (e) {}
const dlog = (msg) => { try { fs.appendFileSync(glassLogPath(), new Date().toISOString() + ' ' + msg + '\n'); } catch {} };
ipcMain.on('glass-log', (_e, msg) => {
  try { fs.appendFileSync(glassLogPath(), new Date().toISOString() + ' ' + msg + '\n'); } catch {}
});


const { humanizeErr } = require('./err-human');
ctx.humanizeErr = humanizeErr;

ipcMain.on('humanize-err', (e, msg) => { try { e.returnValue = humanizeErr(msg); } catch { e.returnValue = msg; } });


const KH = require('./key-hygiene');
ctx.cleanKey = KH.cleanKey;
ctx.keyIssue = KH.keyIssue;






const genLog = [];
function olog(msg, type) {
  const text = (type === 'err' ? humanizeErr(msg) : msg);
  const entry = { ts: Date.now(), msg: text, type: type || 'info' };
  genLog.push(entry);
  if (genLog.length > 500) genLog.shift();
  try { fs.appendFileSync(glassLogPath(), new Date().toISOString() + ' [olog]' + (type ? '(' + type + ')' : '') + ' ' + text + '\n'); } catch (e) {}
  ctx.broadcast('olog', entry);
}
ipcMain.handle('get-olog', () => genLog);

ipcMain.on('olog-write', (_e, p) => { try { olog(String((p && p.msg) || ''), (p && p.type) || 'info'); } catch (e) {} });
ipcMain.on('clear-olog', () => { genLog.length = 0; ctx.broadcast('olog-clear', {}); });

ctx.glassLogPath = glassLogPath;
ctx.dlog = dlog;
ctx.olog = olog;
