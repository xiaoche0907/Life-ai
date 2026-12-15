











const { ipcMain, app, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const dlog = (m) => { try { ctx.dlog('[psauto] ' + m); } catch (e) {} };
const SCRIPT_NAME = 'orange-ps-autostart.jsx';
const FROM_PS = '--from-ps';
const dirOf = () => path.join(app.getPath('documents'), '橙子', 'ps-autostart');
const files = () => { const d = dirOf(); return { dir: d, jsx: path.join(d, SCRIPT_NAME), vbs: path.join(d, 'launch-dev.vbs'), marker: path.join(d, 'launched-by-ps.txt'), flag: path.join(d, 'on.flag'), oldLnk: path.join(d, 'launch.lnk') }; };
const cfg = () => {
  const c = ctx.config;
  if (!c.psAutoStart || typeof c.psAutoStart !== 'object') c.psAutoStart = { on: false, byUs: false, registered: false };
  return c.psAutoStart;
};


const jsStr = (s) => "'" + String(s).replace(/\\/g, '/').replace(/'/g, "\\'").replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + "'";


function buildStartScript(f, target) {
  return [
    '// orange-app: "launch with Photoshop" (managed by the settings card switch; do not edit)',
    '(function () {',
    '  try {',
    '    if (!new File(' + jsStr(f.flag) + ').exists) return;',
    '    var t = new File(' + jsStr(target) + ');',
    '    if (!t.exists) t = new Folder(' + jsStr(target) + ');',
    '    if (!t.exists) return;',
    '    try { var m = new File(' + jsStr(f.marker) + '); m.open("w"); m.write(String(new Date().getTime())); m.close(); } catch (e2) {}',
    '    t.execute();',
    '  } catch (e) {}',
    '})();',
    '',
  ].join('\r\n');
}




function buildRegisterJsx(scriptPath, want, byUs) {
  return '(function(){'
    + 'var T=new File(' + jsStr(scriptPath) + '),want=' + (want ? 'true' : 'false') + ',byUs=' + (byUs ? 'true' : 'false') + ';'
    + 'var keep=false,removed=0,others=0;'
    + 'for(var i=app.notifiers.length-1;i>=0;i--){var n=app.notifiers[i],f=null;try{f=n.eventFile;}catch(e){}'
    + 'var mine=!!f&&/orange-ps-autostart\\.jsx$/i.test(f.name);'
    + 'if(!mine){others++;continue;}'
    + 'if(want&&!keep&&n.event=="Ntfy"&&f.fsName==T.fsName){keep=true;continue;}'
    + 'n.remove();removed++;}'
    + 'if(want&&!keep)app.notifiers.add("Ntfy",T);'
    + 'var was=app.notifiersEnabled;'
    + 'if(want&&!was)app.notifiersEnabled=true;'
    + 'if(!want&&byUs&&was)app.notifiersEnabled=false;'
    + 'return "R|"+(want?1:0)+"|"+(keep?1:0)+"|"+removed+"|"+others+"|"+(was?1:0)+"|"+(app.notifiersEnabled?1:0);'
    + '})()';
}
function parseResult(raw) {
  const m = /R\|(\d)\|(\d)\|(\d+)\|(\d+)\|(\d)\|(\d)/.exec(String(raw || ''));
  if (!m) return null;
  return { want: m[1] === '1', keep: m[2] === '1', removed: +m[3], others: +m[4], wasEnabled: m[5] === '1', nowEnabled: m[6] === '1' };
}



function launchTarget(f) {
  if (process.platform === 'darwin') {




    const appPath = (() => {
      const p = process.execPath;
      const i = p.indexOf('.app/');
      return i > 0 ? p.slice(0, i + 4) : p;
    })();
    try { fs.rmSync(path.join(f.dir, 'launch-mac.sh'), { force: true }); } catch (e) {}
    if (app.isPackaged) return appPath;
    const cmd = path.join(f.dir, 'launch-dev.command');
    const sq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
    fs.writeFileSync(cmd, [
      '#!/bin/sh',
      '# orange-app dev launcher for "launch with Photoshop" (generated, do not edit)',
      'open -a ' + sq(appPath) + ' --args ' + sq(app.getAppPath()) + ' ' + FROM_PS,
      '',
    ].join('\n'), 'utf8');
    try { fs.chmodSync(cmd, 0o755); } catch (e) {}
    return cmd;
  }
  if (app.isPackaged) return process.execPath;
  const q = (s) => '""' + s + '""';
  const vbs = "' orange-app dev launcher for \"launch with Photoshop\" (generated, do not edit)\r\n"
    + 'CreateObject("WScript.Shell").Run "' + q(process.execPath) + ' ' + q(app.getAppPath()) + ' ' + FROM_PS + '", 1, False\r\n';
  fs.writeFileSync(f.vbs, '\uFEFF' + vbs, 'utf16le');
  return f.vbs;
}
function writeFiles(on) {
  const f = files();
  fs.mkdirSync(f.dir, { recursive: true });
  try { fs.rmSync(f.oldLnk, { force: true }); } catch (e) {}
  if (!on) { try { fs.rmSync(f.flag, { force: true }); } catch (e) {} return f; }
  const target = launchTarget(f);
  fs.writeFileSync(f.jsx, buildStartScript(f, target), 'ascii');
  fs.writeFileSync(f.flag, 'on', 'ascii');
  return Object.assign(f, { target });
}

const FROM_PS_WINDOW = 20000;
function fromPs(argv) {
  if (Array.isArray(argv) && argv.includes(FROM_PS)) return true;
  const m = files().marker;
  try {
    const t = Number(fs.readFileSync(m, 'utf8')) || fs.statSync(m).mtimeMs;
    fs.rmSync(m, { force: true });
    return Math.abs(Date.now() - t) < FROM_PS_WINDOW;
  } catch (e) { return false; }
}


let status = { state: 'off', note: '' };
const setStatus = (s) => { status = s; try { ctx.broadcast('psautostart-state', statusOut()); } catch (e) {} };
const statusOut = () => Object.assign({ on: !!cfg().on }, status);

let syncing = null, pendingTimer = null;


let failStreak = 0;
function stopPending() { if (pendingTimer) { clearInterval(pendingTimer); pendingTimer = null; } }

function startPending() {
  if (pendingTimer) return;
  pendingTimer = setInterval(async () => {
    try {
      const alive = ctx.comBridge && await ctx.comBridge.psProcessAlive();
      if (alive) { stopPending(); setTimeout(() => { sync('PS 打开了').catch(() => {}); }, 15000); }
    } catch (e) {}
  }, 30000);
}

async function syncOnce(why) {
  const c = cfg();
  const on = !!c.on;
  writeFiles(on);

  if (!on && !c.registered) { stopPending(); setStatus({ state: 'off', note: '' }); return; }
  const cb = ctx.comBridge;
  const alive = cb && await cb.psProcessAlive();
  if (!alive) {
    if (on) { setStatus({ state: 'pending', note: 'PS 没开着，下次打开 PS 时自动设置（这一次需要你自己开Life-ai）' }); startPending(); }
    else { setStatus({ state: 'off', note: 'PS 里的登记等下次打开 PS 时删掉；在那之前开 PS 也不会自动启动' }); startPending(); }
    return;
  }
  stopPending();
  if (on) setStatus({ state: 'busy', note: '正在 PS 里设置…' });
  const r = await cb.runJsx(buildRegisterJsx(files().jsx, on, c.byUs), 20000);
  const res = r && r.ok ? parseResult(r.raw) : null;
  if (!res) {
    const err = (r && r.error) || ('PS 回的结果看不懂：' + String(r && r.raw).slice(0, 80));
    failStreak++;
    dlog(why + ' 登记失败（连续第 ' + failStreak + ' 次）: ' + err);
    if (on && failStreak < 6) {
      setStatus({ state: 'err', note: '没设置上：' + err + '（PS 有弹窗开着的话关掉，再拨一下开关）' });
      startPending();
    } else {
      setStatus({ state: 'err', note: 'PS 里没设置上（' + err + '）。PS 可能有弹窗挡着或没响应——处理完再拨一下开关' });
      stopPending();
    }
    return;
  }
  failStreak = 0;
  dlog(why + ' ' + JSON.stringify(res));
  if (on) {
    if (!res.wasEnabled && res.nowEnabled) c.byUs = true;
    c.registered = true;
    const warn = (!res.wasEnabled && res.others > 0)
      ? '注意：你 PS「脚本事件管理器」里原有 ' + res.others + ' 条别的事件，总开关打开后它们也会生效' : '';
    setStatus({ state: 'ok', note: '已设置好：下次打开 PS 会自动启动 Life-ai' + (warn ? '。' + warn : '') });
  } else {
    c.registered = false;
    if (c.byUs) c.byUs = false;
    setStatus({ state: 'off', note: '' });
  }
  try { ctx.saveConfig(); } catch (e) {}
}

let again = false;
async function sync(why) {
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    try { do { again = false; await syncOnce(why); } while (again); }
    catch (e) { dlog('sync 异常: ' + (e && e.stack || e)); setStatus({ state: 'err', note: '没设置上：' + ((e && e.message) || e) }); }
    finally { syncing = null; }
  })();
  return syncing;
}

ipcMain.handle('psautostart', async (_e, msg) => {
  const op = msg && msg.op, p = (msg && msg.payload) || {};
  if (op === 'get') return { ok: true, ...statusOut() };
  if (op === 'set') {
    cfg().on = !!p.on;
    try { ctx.saveConfig(); } catch (e) {}
    await sync(p.on ? '开关打开' : '开关关掉');
    return { ok: true, ...statusOut() };
  }
  if (op === 'open-folder') { fs.mkdirSync(dirOf(), { recursive: true }); shell.openPath(dirOf()); return { ok: true }; }
  return { ok: false, error: '未知操作 ' + op };
});




const prevHello = ctx.onBridgeHello;
ctx.onBridgeHello = (ver) => {
  try { if (prevHello) prevHello(ver); } catch (e) {}
  const c = cfg();
  if (c.on || c.registered) setTimeout(() => { sync('桥接握手').catch(() => {}); }, 8000);
};

app.whenReady().then(() => {
  try { if (fromPs(process.argv)) dlog('这次是 PS 启动时叫起来的'); } catch (e) {}
  setTimeout(() => {
    const c = cfg();
    if (c.on || c.registered) sync('开机').catch(() => {});
    else status = { state: 'off', note: '' };
  }, 12000);
});

ctx.psAutoStart = { sync, status: statusOut, fromPs };
module.exports = { _test: { buildStartScript, buildRegisterJsx, parseResult, jsStr, launchTarget, files, writeFiles, fromPs, sync, statusOut, cfg, SCRIPT_NAME, FROM_PS } };
