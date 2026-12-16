


const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const ctx = require('./ctx');

const BRIDGE_ID = 'com.orange.bridge';



const IS_MAC = process.platform === 'darwin';
const UXP_EXT_SYS = IS_MAC
  ? '/Library/Application Support/Adobe/UXP/Plugins/External'
  : 'C:\\Program Files\\Common Files\\Adobe\\UXP\\Plugins\\External';
const UXP_INFO_SYS = IS_MAC
  ? '/Library/Application Support/Adobe/UXP/PluginsInfo/v1'
  : 'C:\\Program Files\\Common Files\\Adobe\\UXP\\PluginsInfo\\v1';

const SEP = IS_MAC ? '/' : '\\';
const LEVELS = () => ([
  { ext: UXP_EXT_SYS, info: UXP_INFO_SYS, token: '$systemPlugins', tag: '机器级' },
  { ext: path.join(app.getPath('appData'), 'Adobe', 'UXP', 'Plugins', 'External'),
    info: path.join(app.getPath('appData'), 'Adobe', 'UXP', 'PluginsInfo', 'v1'),
    token: IS_MAC ? '$userPlugins' : '$localPlugins', tag: '用户级' },
]);
const UPIA_CANDIDATES = IS_MAC
  ? ['/Library/Application Support/Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent']
  : [
    'C:\\Program Files\\Common Files\\Adobe\\Adobe Desktop Common\\RemoteComponents\\UPI\\UnifiedPluginInstallerAgent\\UnifiedPluginInstallerAgent.exe',
    'C:\\Program Files (x86)\\Common Files\\Adobe\\Adobe Desktop Common\\RemoteComponents\\UPI\\UnifiedPluginInstallerAgent\\UnifiedPluginInstallerAgent.exe',
  ];



function bridgeSrcDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'ps-bridge')
    : path.join(ctx.SRC, '..', 'ps-bridge');
}
function readManifest(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return null; }
}
function findUPIA() {
  for (const p of UPIA_CANDIDATES) if (fs.existsSync(p)) return p;
  return null;
}


const STABLE_NAME = BRIDGE_ID + '_live';

function installedDirs() {
  return [
    path.join(UXP_EXT_SYS, STABLE_NAME),
    path.join(app.getPath('appData'), 'Adobe', 'UXP', 'Plugins', 'External', STABLE_NAME),
  ];
}
function sameFiles(srcDir, dstDir) {
  try {

    const names = fs.readdirSync(srcDir);
    if (names.length !== fs.readdirSync(dstDir).length) return false;
    for (const f of names) {
      const s = path.join(srcDir, f), d = path.join(dstDir, f);
      if (fs.statSync(s).isDirectory()) { if (!sameFiles(s, d)) return false; continue; }
      if (!fs.readFileSync(s).equals(fs.readFileSync(d))) return false;
    }
    return true;
  } catch { return false; }
}



function cleanupOldVersions(keepAlso) {
  const bases = [
    UXP_EXT_SYS,
    path.join(app.getPath('appData'), 'Adobe', 'UXP', 'Plugins', 'External'),
  ];
  let removed = 0;
  for (const base of bases) {
    try {
      for (const name of fs.readdirSync(base)) {
        if (name.indexOf(BRIDGE_ID + '_') === 0 && name !== STABLE_NAME && name !== keepAlso) {
          try { fs.rmSync(path.join(base, name), { recursive: true, force: true }); removed++; } catch (e) {}
        }
      }
    } catch (e) {}
  }
  if (removed) { try { ctx.dlog('[bridge-install] 已清理旧版桥接件 ' + removed + ' 个'); } catch (e) {} }
}

function removePluginEntry(infoDir) {
  const reg = path.join(infoDir, 'PS.json');
  const j = JSON.parse(fs.readFileSync(reg, 'utf8'));
  if (!Array.isArray(j.plugins)) return;
  const n = j.plugins.length;
  j.plugins = j.plugins.filter((p) => p && p.pluginId !== BRIDGE_ID);
  if (j.plugins.length !== n) fs.writeFileSync(reg, JSON.stringify(j, null, 1));
}







function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f), d = path.join(dst, f);
    if (fs.statSync(s).isDirectory()) copyDirSync(s, d);
    else fs.copyFileSync(s, d);
  }
}
function registerPlugin(infoDir, pathToken, mf, ver) {
  const reg = path.join(infoDir, 'PS.json');
  let j = null;
  try { j = JSON.parse(fs.readFileSync(reg, 'utf8')); } catch {}
  if (!j || typeof j !== 'object') j = { plugins: [] };
  if (!Array.isArray(j.plugins)) j.plugins = [];
  j.plugins = j.plugins.filter((p) => p && p.pluginId !== BRIDGE_ID);
  j.plugins.push({
    hostMinVersion: (mf.host && mf.host.minVersion) || '25.0.0',
    name: mf.name || '服装精修',
    path: pathToken + SEP + 'External' + SEP + STABLE_NAME,
    pluginId: BRIDGE_ID,
    status: 'enabled',
    type: 'uxp',
    versionString: ver,
  });
  fs.mkdirSync(infoDir, { recursive: true });
  fs.writeFileSync(reg, JSON.stringify(j, null, 1));
}
function directInstallLevel(src, mf, ver, li) {
  const t = LEVELS()[li];
  try {
    copyDirSync(src, path.join(t.ext, STABLE_NAME));
    registerPlugin(t.info, t.token, mf, ver);
    if (li === 1) { try { removePluginEntry(LEVELS()[0].info); } catch (e) {} }
    cleanupOldVersions();
    return { ok: true, updated: true, detail: '安装成功·' + t.tag + '（重启PS后自动连接，无需手动打开面板）' };
  } catch (e) { return { ok: false, error: t.tag + ':' + (e.code || e.message) }; }
}





function elevatedInstallMac(src, mf, ver) {
  return new Promise((resolve) => {
    try {
      const wd = path.join(app.getPath('temp'), 'orange-bridge-install');
      fs.mkdirSync(wd, { recursive: true });
      const dst = path.join(UXP_EXT_SYS, STABLE_NAME);
      const reg = path.join(UXP_INFO_SYS, 'PS.json');
      const donePath = path.join(wd, 'done.txt');
      try { fs.rmSync(donePath, { force: true }); } catch (e) {}

      let j = null;
      try { j = JSON.parse(fs.readFileSync(reg, 'utf8')); } catch (e) {}
      if (!j || typeof j !== 'object') j = { plugins: [] };
      if (!Array.isArray(j.plugins)) j.plugins = [];
      j.plugins = j.plugins.filter((p) => p && p.pluginId !== BRIDGE_ID);
      j.plugins.push({
        hostMinVersion: (mf.host && mf.host.minVersion) || '23.3.0',
        name: mf.name || '服装精修',
        path: '$systemPlugins/External/' + STABLE_NAME,
        pluginId: BRIDGE_ID, status: 'enabled', type: 'uxp', versionString: ver,
      });
      const regJob = path.join(wd, 'PS.json');
      fs.writeFileSync(regJob, JSON.stringify(j, null, 1));

      const sh = path.join(wd, 'el.sh');
      fs.writeFileSync(sh, [
        '#!/bin/sh',
        'set -e',
        'mkdir -p "' + UXP_EXT_SYS + '"',
        'rm -rf "' + dst + '"',
        '/bin/cp -R "' + src + '" "' + dst + '"',
        'mkdir -p "' + UXP_INFO_SYS + '"',
        '/bin/cp "' + regJob + '" "' + reg + '"',
        'for d in "' + UXP_EXT_SYS + '"/' + BRIDGE_ID + '_*; do',
        '  [ -e "$d" ] || continue',
        '  [ "$(basename "$d")" = "' + STABLE_NAME + '" ] && continue',
        '  rm -rf "$d"',
        'done',
        '/bin/echo OK > "' + donePath + '"',
      ].join('\n'), 'utf8');


      const ascSrc = 'do shell script "/bin/sh " & quoted form of "' + sh + '" with prompt "Life-ai 要把 Photoshop 插件（来福桥接）安装到这台电脑。" with administrator privileges';
      execFile('osascript', ['-e', ascSrc], { timeout: 180000 }, () => {
        let out = '';
        try { out = fs.readFileSync(donePath, 'utf8').trim(); } catch (e) {}
        if (/^OK/.test(out)) {

          try { fs.rmSync(path.join(LEVELS()[1].ext, STABLE_NAME), { recursive: true, force: true }); } catch (e) {}
          try { removePluginEntry(LEVELS()[1].info); } catch (e) {}
          resolve({ ok: true, updated: true, detail: '安装成功·机器级(管理员)（重启PS后自动连接）' });
        } else resolve({ ok: false, error: '提权安装未完成（授权框被取消或超时）' });
      });
    } catch (e) { resolve({ ok: false, error: '提权安装异常: ' + (e.message || e) }); }
  });
}






const macAskFile = () => path.join(app.getPath('userData'), 'bridge-mac-elevate-asked');
function macShouldAsk() {
  if (!IS_MAC) return false;
  if (fs.existsSync(path.join(UXP_EXT_SYS, STABLE_NAME))) return true;
  return !fs.existsSync(macAskFile());
}
function macMarkAsked() { try { fs.writeFileSync(macAskFile(), String(Date.now())); } catch (e) {} }




function installerPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'bridge-machine-install.ps1') : path.join(ctx.SRC, '..', 'bridge-machine-install.ps1');
}
function manualInstallInfo() {
  if (!IS_MAC) {
    const srcDir = bridgeSrcDir();
    const level = LEVELS()[containsBridge(LEVELS()[0]) ? 0 : 1];
    const quote = value => "'" + value.replace(/'/g, "''") + "'";
    return {
      ok: true, platform: 'win', srcDir, version: readManifest(srcDir)?.version,
      userDir: path.join(level.ext, STABLE_NAME),
      command: 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File ' + quote(installerPath()) + ' ' + quote(srcDir) + ' ' + quote(path.join(app.getPath('appData'), 'Adobe', 'UXP')),
      steps: ['① 保存文档并完全退出 Photoshop', '② 将命令粘贴到 PowerShell 回车' + (level.token === '$systemPlugins' ? '（需管理员权限）' : ''), '③ 重新打开 Photoshop，在 Life 查看连接状态'],
    };
  }
  const src = bridgeSrcDir();
  const mf = readManifest(src) || {};
  const userExt = path.join(app.getPath('appData'), 'Adobe', 'UXP', 'Plugins', 'External');
  const userInfo = path.join(app.getPath('appData'), 'Adobe', 'UXP', 'PluginsInfo', 'v1');
  const dst = path.join(userExt, STABLE_NAME);
  const ver = mf.version || '1.0.0';




  let regJ = null;
  try { regJ = JSON.parse(fs.readFileSync(path.join(userInfo, 'PS.json'), 'utf8')); } catch (e) {}
  if (!regJ || typeof regJ !== 'object') regJ = { plugins: [] };
  if (!Array.isArray(regJ.plugins)) regJ.plugins = [];
  regJ.plugins = regJ.plugins.filter((p) => p && p.pluginId !== BRIDGE_ID);
  regJ.plugins.push({
    hostMinVersion: (mf.host && mf.host.minVersion) || '23.3.0',
    name: mf.name || '服装精修',
    path: '$userPlugins/External/' + STABLE_NAME,
    pluginId: BRIDGE_ID, status: 'enabled', type: 'uxp', versionString: ver,
  });
  const regFile = path.join(app.getPath('userData'), 'orange-bridge-psjson.json');
  try { fs.writeFileSync(regFile, JSON.stringify(regJ, null, 1)); } catch (e) {}

  const q = (s) => IS_MAC ? "'" + String(s).replace(/'/g, "'\\''") + "'" : '"' + String(s).replace(/"/g, '""') + '"';
  const mk = IS_MAC ? 'mkdir -p' : 'New-Item -ItemType Directory -Force -Path';

  const cmd = IS_MAC
    ? 'mkdir -p ' + q(userExt) + ' && rm -rf ' + q(dst) + ' && cp -R ' + q(src) + ' ' + q(dst)
      + ' && mkdir -p ' + q(userInfo) + ' && cp ' + q(regFile) + ' ' + q(path.join(userInfo, 'PS.json'))
    : mk + ' ' + q(dst) + '; Copy-Item -Path ' + q(src + '\\*') + ' -Destination ' + q(dst) + ' -Recurse -Force; '
      + mk + ' ' + q(userInfo) + '; Copy-Item ' + q(regFile) + ' ' + q(path.join(userInfo, 'PS.json')) + ' -Force';

  const srcQ = q(src), sysQ = q(UXP_EXT_SYS), dstQ = q(path.join(UXP_EXT_SYS, STABLE_NAME)), infoQ = q(UXP_INFO_SYS);
  const sudoCmd = IS_MAC
    ? 'sudo mkdir -p ' + sysQ + ' && sudo rm -rf ' + dstQ + ' && sudo cp -R ' + srcQ + ' ' + sysQ
      + ' && sudo mkdir -p ' + infoQ + ' && sudo cp ' + q(regFile) + ' ' + q(path.join(UXP_INFO_SYS, 'PS.json'))
    : 'Start-Process powershell -Verb RunAs -ArgumentList "-Command","' + cmd.replace(/"/g, '\\"') + '"';
  return {
    ok: true,
    platform: IS_MAC ? 'mac' : 'win',
    srcDir: src,
    version: ver,
    userDir: dst,
    userInfoDir: userInfo,
    sysDir: path.join(UXP_EXT_SYS, STABLE_NAME),
    sysInfoDir: UXP_INFO_SYS,
    command: cmd,
    sudoHint: sudoCmd,
    steps: IS_MAC ? [
      '① 完全退出 Photoshop（⌘Q，不是关窗口）',
      '② 复制下面那条命令到「终端」里回车（不需要密码）',
      '③ 打开 Photoshop → 菜单「增效工具 / Plugins」里应出现「服装精修」',
      '④ 没出现就把上面的终端命令换成需要 sudo 的版本再跑一次（会要密码）',
    ] : [
      '① 完全退出 Photoshop',
      '② 复制下面那条命令到 PowerShell 里回车',
      '③ 重新打开 Photoshop → 增效工具菜单里应出现「服装精修」',
    ],
  };
}

function exportCcx(outPath) {
  return new Promise((resolve) => {
    try {
      const src = bridgeSrcDir();
      const ccx = outPath || path.join(app.getPath('desktop'), 'Life-ai-bridge.ccx');
      const zip = ccx.replace(/\.ccx$/i, '') + '.zip';
      try { fs.rmSync(ccx, { force: true }); fs.rmSync(zip, { force: true }); } catch (e) {}
      const done = (err) => {
        try {
          if (!err && fs.existsSync(zip) && !fs.existsSync(ccx)) fs.renameSync(zip, ccx);
          if (fs.existsSync(ccx)) resolve({ ok: true, path: ccx });
          else resolve({ ok: false, error: '打包失败: ' + (err && err.message || '未知') });
        } catch (e) { resolve({ ok: false, error: String(e.message || e) }); }
      };
      if (IS_MAC) {
        execFile('/usr/bin/zip', ['-r', '-X', '-q', zip, '.'], { cwd: src }, done);
      } else {
        const ps = 'Compress-Archive -Path "' + src + '\\*" -DestinationPath "' + zip + '" -Force';
        execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true }, done);
      }
    } catch (e) { resolve({ ok: false, error: String(e.message || e) }); }
  });
}


function installMac(opts) {
  return new Promise((resolve) => {
    (async () => {
    const src = bridgeSrcDir();
    const mf = readManifest(src);
    if (!mf) return resolve({ ok: false, error: '安装源缺失（ps-bridge/manifest.json读不到）' });
    const ver = mf.version || '1.0.0';

    const infos = [
      { dir: installedDirs()[0], info: UXP_INFO_SYS, token: '$systemPlugins' },
      { dir: installedDirs()[1], info: path.join(app.getPath('appData'), 'Adobe', 'UXP', 'PluginsInfo', 'v1'), token: IS_MAC ? '$userPlugins' : '$localPlugins' },
    ];
    for (const L of infos) {
      if (fs.existsSync(L.dir) && sameFiles(src, L.dir)) {
        try { registerPlugin(L.info, L.token, mf, ver); } catch (e) {}
        cleanupOldVersions();
        return resolve({ ok: true, updated: false, detail: '已是最新。若PS状态点不亮：完全退出并重启一次PS' });
      }
    }


    const d0 = directInstallLevel(src, mf, ver, 0);
    if (d0.ok) return resolve(d0);
    if (opts && opts.allowElevate) {
      const de = await elevatedInstallMac(src, mf, ver);
      if (de.ok) return resolve(de);
      try { ctx.dlog('[bridge-install] 提权失败: ' + de.error); } catch (e) {}
    } else if (opts && opts.auto && macShouldAsk()) {

      macMarkAsked();
      const de = await elevatedInstallMac(src, mf, ver);
      if (de.ok) return resolve(de);
      try { ctx.dlog('[bridge-install] mac 开机提权未完成: ' + de.error); } catch (e) {}
    }



    if (IS_MAC && fs.existsSync(path.join(UXP_EXT_SYS, STABLE_NAME))) {
      return resolve({ ok: false, error: 'PS 插件有新版本，更新要输入开机密码：外观设置卡 → PS 插件 →「重新安装」（旧版插件照常能用）' });
    }
    const d1 = directInstallLevel(src, mf, ver, 1);
    if (d1.ok) {
      d1.detail += '。⚠若重启PS后增效工具菜单仍无「服装精修」：请点设置「重新安装PS插件」（会请求管理员权限装到机器级）';
      return resolve(d1);
    }
    const upia = findUPIA();
    if (!upia) return resolve({ ok: false, error: '直写安装失败（' + d0.error + ' / ' + d1.error + '）' });
    const ccx = path.join(app.getPath('temp'), 'Life-ai-bridge.ccx');
    const zip = ccx.replace(/\.ccx$/, '.zip');
    try { fs.rmSync(ccx, { force: true }); fs.rmSync(zip, { force: true }); } catch {}


    const onPacked = (ez) => {
      if (ez || !fs.existsSync(ccx)) return resolve({ ok: false, error: '打包ccx失败: ' + ((ez && ez.message) || '未知') });
      execFile(upia, ['/install', ccx], { windowsHide: true }, (ei, stdout) => {
        const out = String(stdout || '');
        if (!ei && /Successful/i.test(out)) {
          cleanupOldVersions(BRIDGE_ID + '_' + ver);
          resolve({ ok: true, updated: true, detail: 'UPIA安装成功（重启PS后自动连接）' });
        } else {
          resolve({ ok: false, error: 'UPIA安装失败: ' + (out.trim() || (ei && ei.message) || '未知') });
        }
      });
    };
    if (IS_MAC) {
      execFile('/usr/bin/zip', ['-r', '-X', '-q', zip, '.'], { cwd: src }, (ez) => {
        if (!ez) { try { fs.renameSync(zip, ccx); } catch (e) {} }
        onPacked(ez);
      });
    } else {
      const ps = 'Compress-Archive -Path "' + src + '\\*" -DestinationPath "' + zip + '" -Force; Rename-Item "' + zip + '" "' + path.basename(ccx) + '"';
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true }, onPacked);
    }
    })().catch((e) => resolve({ ok: false, error: String((e && e.message) || e) }));
  });
}


function installMachine(src, userRoot, elevate) {
  const script = installerPath();
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, src, userRoot];
  const quote = value => "'" + value.replace(/'/g, "''") + "'";
  const launch = elevate
    ? ['-NoProfile', '-EncodedCommand', Buffer.from(
      "$ErrorActionPreference='Stop'; $p=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList " +
      quote(args.map(arg => '"' + arg + '"').join(' ')) + '; exit $p.ExitCode', 'utf16le').toString('base64')]
    : args;
  return new Promise(resolve => {
    execFile('powershell.exe', launch, { windowsHide: true }, (error, _stdout, stderr) => {
      if (error?.code === 2) return resolve({ ok: false, deferred: true, error: '请先保存文档并完全退出 Photoshop，来福会继续修复插件' });
      if (error) return resolve({ ok: false, error: String(stderr || '').trim() || (elevate ? '管理员安装未完成' : error.message) });
      const level = verifiedLevel(src, readManifest(src)?.version);
      if (!level) return resolve({ ok: false, error: '桥接目录或登记校验失败，请检查插件目录权限' });
      resolve({ ok: true, updated: true, detail: level.tag + '插件已部署，请打开 Photoshop 等待连接' });
    });
  });
}

function containsBridge(level) {
  try {
    if (fs.readdirSync(level.ext).some(name => name === BRIDGE_ID || name.startsWith(BRIDGE_ID + '_'))) return true;
  } catch (e) { if (e.code !== 'ENOENT') return true; }
  try {
    const registry = JSON.parse(fs.readFileSync(path.join(level.info, 'PS.json'), 'utf8'));
    return registry.plugins?.some(entry => entry?.pluginId === BRIDGE_ID) || false;
  } catch (e) { return e.code !== 'ENOENT'; }
}

function verifiedLevel(src, version) {
  const levels = LEVELS();
  const i = containsBridge(levels[0]) ? 0 : 1;
  const level = levels[i];
  if (containsBridge(levels[1 - i]) || !sameFiles(src, installedDirs()[i])) return null;
  try {
    if (fs.readdirSync(level.ext).some(n => n === BRIDGE_ID || (n.startsWith(BRIDGE_ID + '_') && n !== STABLE_NAME))) return null;
    const reg = JSON.parse(fs.readFileSync(path.join(level.info, 'PS.json'), 'utf8'));
    const entries = reg.plugins.filter(entry => entry?.pluginId === BRIDGE_ID);
    const [entry] = entries;
    return entries.length === 1 && entry.status === 'enabled' && entry.versionString === version &&
      entry.path === level.token + '\\External\\' + STABLE_NAME ? level : null;
  } catch { return null; }
}

async function installWindows(opts) {
  const src = bridgeSrcDir(), mf = readManifest(src);
  if (mf?.id !== BRIDGE_ID || !mf.version || !['index.html', 'bridge.js', 'garment-panel.js', 'presets/marquee.tpl'].every(n => fs.statSync(path.join(src, n)).isFile())) {
    return { ok: false, error: '桥接安装源不完整，请重新下载安装包' };
  }
  if (!opts.force && verifiedLevel(src, mf.version)) return { ok: true, updated: false };
  if (await ctx.comBridge?.psProcessAlive()) return { ok: false, deferred: true, error: '请保存文档并完全退出 Photoshop，Life 将自动继续重装' };
  const root = path.join(app.getPath('appData'), 'Adobe', 'UXP');
  let result = await installMachine(src, root, false);
  if (!result.ok && !result.deferred && containsBridge(LEVELS()[0])) {
    if (opts.allowElevate) result = await installMachine(src, root, true);
    if (!result.ok && !result.deferred) return { ok: false, error: '旧机器级桥接修复失败，请点重新安装并允许管理员权限。' + result.error };
  }
  return result;
}

let installing, retryTimer, manualPending = false;
function installBridge(opts = {}) {
  if (opts.force) manualPending = true;
  if (installing) return installing;
  const run = async () => {
    const manual = manualPending;
    const result = await (IS_MAC ? installMac(opts) : installWindows({ ...opts, force: manual, allowElevate: manual }))
      .catch(e => ({ ok: false, error: e.message }));
    if (!manual && manualPending) return run();
    if (result.deferred) {
      if (!retryTimer) retryTimer = setTimeout(() => {
        retryTimer = null;
        return installBridge().then(logInstall);
      }, 4000);
    } else {
      manualPending = false;
      if (manual) ctx.broadcast?.('bridge-install-result', result);
    }
    return result;
  };
  installing = run().finally(() => { installing = null; });
  return installing;
}

function logInstall(r) {
  if (r.ok && r.updated) ctx.olog('🔌 ' + r.detail);
  else if (!r.ok && !r.deferred) ctx.olog('🔌 ' + r.error, 'err');
}

app.whenReady().then(() => setTimeout(async () => {
  const r = await installBridge({ auto: true });
  if (r.deferred) { ctx.olog('🔌 ' + r.error); return; }
  try {
    ctx.dlog('[bridge-install] ' + JSON.stringify(r));
    if (r.ok && r.updated) ctx.olog('🔌 PS插件已自动安装/更新：' + (r.detail || '重启PS后生效'));
    else if (!r.ok) ctx.olog('🔌 PS插件自动安装失败: ' + r.error + '（外观设置卡 → PS 插件：点「重新安装」，还不行点「手动安装」）', 'err');
  } catch {}


  setTimeout(async () => {
    try {
      if (r.ok && !(ctx.psConnected && ctx.psConnected())
          && ctx.comBridge && (await ctx.comBridge.psProcessAlive())) {
        let vTip = '';
        try {
          const pv = await ctx.comBridge.tryCall({ action: 'ping', params: {} }, 12000);
          const v = pv && pv.ok && pv.result && String(pv.result.version || '');
          if (v) {
            vTip = '（检测到PS版本' + v + (parseFloat(v) < 23.3 ? '——低于插件最低要求23.3，此PS只能用COM兜底通道' : '') + '）';
          }
        } catch (e) {}
        ctx.olog('🔌 插件已装好但还没连接' + vTip + '：请完全退出并重启一次PS' + (IS_MAC ? '（⌘Q，只关窗口不算）' : '') + '（重启后自动连接，无需打开面板）；重启后还不亮：外观设置卡 → PS 插件 →「重新安装」或「手动安装」', 'err');
      }
    } catch {}
  }, 25000);
}, 2500));

ipcMain.handle('bridge-reinstall', () => installBridge({ force: true, allowElevate: true }));
ipcMain.handle('bridge-state', () => ({
  waiting: manualPending, error: ctx.bridgeError, expected: ctx.curBridgeVer, version: ctx.bridgeVer?.() || 0,
}));

ipcMain.handle('bridge-manual-info', () => { try { return manualInstallInfo(); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('bridge-export-ccx', (_e, p) => exportCcx(p));

ipcMain.handle('bridge-open-folder', async () => {
  try {
    const dir = path.join(app.getPath('appData'), 'Adobe', 'UXP', 'PluginsInfo', 'v1');
    fs.mkdirSync(dir, { recursive: true });
    await require('electron').shell.openPath(dir);
    return { ok: true, path: dir };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

ctx.installBridge = installBridge;
ctx.bridgeManualInfo = manualInstallInfo;

