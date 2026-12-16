
const { ipcMain } = require('electron');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const ctx = require('./ctx');
const psReturn = require('./ps-return-psd');
require('electron').app?.on('before-quit', psReturn.clear);

const WS_PORT = 40125;

let wss = null;
let psSocket = null;
let psBridgeVer = 0;
let cmdSeq = 0;


const SESSION_TAG = Math.random().toString(36).slice(2, 7);
const pending = new Map();
let lastLutKey = '';


function logPresetImport(state) {
  if (state === 'imported') ctx.olog('🧲 选框工具预设已装进PS（矩形选框工具→工具预设里可见）', 'ok');
  else if (String(state).indexOf('err:') === 0) ctx.olog('🧲 选框工具预设自动导入失败：' + state.slice(4) + '（切一次比例会再试）', 'err');
  try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [main] presetImport=' + state + '\n'); } catch {}
}

function pollPresetImport(socket, attempt) {
  if (attempt > 2) return;
  setTimeout(async () => {
    if (psSocket !== socket || socket.readyState !== 1) return;
    const r = await sendToPSAwait({ action: 'presetImportState', params: {} }, 8000);
    const st = r && r.ok && r.result && r.result.state;
    if (st && st !== 'pending') logPresetImport(st);
    else pollPresetImport(socket, attempt + 1);
  }, [8000, 30000, 70000][attempt]);
}

function startBridgeServer() {

  setInterval(() => {
    if (ctx.psConnected() && psBridgeVer && !pending.size && ctx.config.ui.style === 'pssync') refreshPsBase();
  }, 2000).unref();
  wss = new WebSocketServer({ host: '127.0.0.1', port: WS_PORT });
  wss.on('connection', (socket) => {
    // Wait for UXP's versioned hello before routing commands or reporting a connection.
    socket.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.hello) {

        if (!Number.isSafeInteger(msg.version) || msg.version < 1) return;
        socket.orangeVersion = msg.version;
        if (psSocket && psSocket !== socket && psSocket.readyState===1 && psBridgeVer > socket.orangeVersion) return;
        psSocket=socket;
        psBridgeVer=socket.orangeVersion;
        ctx.broadcast('ps-status', { connected: true, bridgeVer: psBridgeVer });
        setTimeout(refreshPsBase, 600);
        try {
          fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [main] 桥接件版本=' + psBridgeVer
            + ' 校色actions=' + (msg.colorcal || '无') + (msg.hostErr ? ' 加载错误=' + msg.hostErr : '') + '\n');
        } catch {}


        const CUR_BRIDGE_VER = ctx.curBridgeVer || 28;
        const fatal = ctx.bridgeFatalVers && ctx.bridgeFatalVers[psBridgeVer];
        if (fatal) {
          ctx.olog('🛑 PS里跑的来福插件 v' + psBridgeVer + ' 有问题（' + fatal + '）。本软件已带 v' + CUR_BRIDGE_VER + '：请**完全退出并重启一次 PS**（任务管理器里确认没有 Photoshop.exe 再开）', 'err');
        } else if (psBridgeVer < CUR_BRIDGE_VER) {
          ctx.olog('🔌 PS桥接已连接，但PS里跑的是旧版插件（v' + psBridgeVer + '→v' + CUR_BRIDGE_VER + '）——完全退出并重启一次PS才会加载新版', 'err');
        } else {
          ctx.olog('🔌 PS桥接已连接（插件 v' + psBridgeVer + '）', 'ok');
        }
        if (msg.presetImport && msg.presetImport !== 'pending') logPresetImport(msg.presetImport);
        else if (psBridgeVer >= 52) pollPresetImport(socket, 0);

        try { if (ctx.onBridgeHello) ctx.onBridgeHello(psBridgeVer); } catch (e) {}
        return;
      }

      if (socket !== psSocket && (msg.push || !pending.has(msg.id))) return;
      if (msg.garmentPanel) {
        if (psSocket !== socket || psBridgeVer < 71 || !Number.isSafeInteger(msg.requestId)) return;
        let result;
        try { result = await ctx.garmentPanelRequest(socket, msg.garmentPanel, msg.params); }
        catch (error) { result = { ok: false, error: error.message || String(error) }; }
        if (psSocket === socket && socket.readyState === 1) socket.send(JSON.stringify({ garmentPanelReply: msg.requestId, result }));
        return;
      }
      if (msg.presetImport) { logPresetImport(msg.presetImport); return; }

      if (msg.push) {
        const d = msg.data || {};

        if (msg.push === 'psEvent') { try { if (ctx.onPsEvent) ctx.onPsEvent(d); } catch (e) {} return; }
        if (msg.push === 'lutProgress') {
          const pct = d.total > 0 ? Math.round(d.done / d.total * 100) : null;
          const key = (d.stage || '') + '|' + (pct == null ? '' : Math.floor(pct / 20));
          if (key !== lastLutKey) {
            lastLutKey = key;
            ctx.olog('[LUT精修] ' + (d.stage || '处理中') + (pct == null ? ' …' : ' ' + pct + '%'));
          }
        }
        else if (msg.push === 'colorCalResult') ctx.olog('[轻校准] ' + (d.message || ''), d.success ? 'ok' : 'err');
        else if (msg.push === 'lutCalResult') ctx.olog('[LUT精修] ' + (d.message || ''), d.success ? 'ok' : 'err');
        else if (msg.push === 'chartStampResult') ctx.olog('[色卡] ' + (d.ok ? '贴卡完成' : '贴卡失败: ' + (d.message || '')), d.ok ? 'info' : 'err');
        else if (msg.push === 'chartFinishResult') {
          ctx.olog('[色卡] ' + (d.message || ''), d.success ? 'ok' : 'err');
          const request = [...pending.values()].find(item => item.action === 'chartFinish' && !item.chartReport);
          if (request) request.chartReport = d;
        }


        else if (msg.push === 'logToPanel') {
          const ty = (d.type === 'err' || d.type === 'warn') ? 'err' : 'info';
          ctx.olog(d.message || '', ty);
        }
        ctx.broadcast('ps-reply', msg);
        return;
      }
      const p = pending.get(msg.id);
      if (p) { clearTimeout(p.timer); pending.delete(msg.id); if (p.chartReport) msg.chartReport = p.chartReport; p.resolve(msg); }
      else ctx.broadcast('ps-reply', msg);
    });
    socket.on('close', () => {
      if (!socket.orangeVersion) return;
      if (psSocket === socket) {
        psSocket = [...wss.clients].filter(c=>c!==socket && c.readyState===1 && c.orangeVersion)
          .sort((a,b)=>b.orangeVersion-a.orangeVersion)[0] || null;
        psBridgeVer = psSocket?.orangeVersion || 0;
        if(psSocket)ctx.broadcast('ps-status',{connected:true,bridgeVer:psBridgeVer});
      }



      for (const [pid, pd] of pending) {
        if (pd.sock && pd.sock !== socket) continue;
        clearTimeout(pd.timer);
        pending.delete(pid);
        try { pd.resolve({ ok: false, error: 'PS连接已断开（命令未完成）' }); } catch (e) {}
      }
      if (psSocket && psSocket.readyState === 1) return;
      ctx.broadcast('ps-status', { connected: false });
      try { ctx.olog('🔌 PS桥接已断开（PS关闭或插件被卸载；重新打开PS会自动重连）', 'err'); } catch (e) {}
    });
    socket.on('error', () => {});

    setTimeout(() => {
      if(socket!==psSocket)return;
      sendToPSAwait({ action: 'captureInput', params: {} }, 15000).then((r) => {
        try {
          fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [main] captureInput探测: ok=' + r.ok
            + ' err=' + (r.error || '') + ' sel=' + JSON.stringify((r.result && r.result.selection) || null)
            + ' img=' + (r.result && r.result.image ? Math.round(r.result.image.length / 1024) + 'KB' : '无')
            + ' note=' + ((r.result && r.result.note) || '') + '\n');
        } catch {}
      });
    }, 1500);
  });
  wss.on('error', (err) => {
    ctx.bridgeError = err.code === 'EADDRINUSE' ? '40125 端口被占用，请检查是否开了多个 Life 实例' : err.message;
    ctx.olog('🔌 ' + ctx.bridgeError, 'err');
  });
}

const queuePlacement = require('./large-transfer').serial();
function sendToPSAwait(cmd, timeoutMs = 60000) {
  const p = cmd?.params;
  if (cmd?.action === 'placeBatch' && p?.docId && p.paths?.some(f => /(?:^|[\\/])gen_original_/i.test(f))) {


    return queuePlacement(async () => {
      ctx.releaseImageAnalysis?.();
      await require('./studio-load').breathe();
      return sendNow(cmd, timeoutMs);
    });
  }
  return sendNow(cmd, timeoutMs);
}
function sendNow(cmd, timeoutMs) {



  const isPlace = !!(cmd && (cmd.action === 'placeBatch' || cmd.action === 'placeImage' || cmd.action === 'replacePlaced'));
  const viaUxp = !!(psSocket && psSocket.readyState === 1);
  const run = () => psReturn.dispatch(cmd, packet => rawSendToPS(packet, timeoutMs)).then((r) => {
    try {
      if (cmd && cmd.action === 'captureInput' && r && r.ok && r.result && r.result.docId != null) captureSrgb.set(r.result.docId, !!r.result.srgb);
    } catch (e) {}
    return r;
  });


  if (isPlace && cmd.beforeCorrectionReturn) {
    const valid = cmd.beforeCorrectionReturn, socket = psSocket;
    cmd = { action: cmd.action, params: cmd.params };
    return (async () => {
      if (!viaUxp) return { ok:false, error:'PS 未连接' };
      await tagForPlace(cmd);
      const docs = await rawSendToPS({ action:'listDocs', params:{} }, 5000);
      if (!docs?.ok) return { ok:false, error:docs?.error || '无法读取 PS 文档' };
      if (!docs.result?.docs?.some(d => d.id === cmd.params.docId)) return { ok:false, error:'原 PS 文档已关闭' };
      if (!valid() || socket !== psSocket || socket.readyState !== 1) return { ok:false, error:'任务或 PS 连接已变化' };
      return run();
    })();
  }
  return (isPlace && viaUxp) ? tagForPlace(cmd).catch(() => {}).then(run) : run();
}
const captureSrgb = new Map();

ctx.wantSrgbTag = (docId) => ((docId != null && captureSrgb.has(docId)) ? captureSrgb.get(docId) : (psBridgeVer >= 68));
async function tagForPlace(cmd) {
  const p = cmd.params || {};



  const assets = p.paths || (p.path ? [p.path] : []);
  const pristine = assets.length && assets.every(f=>/(?:^|[\\/])gen_original_/i.test(f));
  if (pristine) {
    p.so = ctx.config?.gen?.toSmartObject !== false;
    p.fast = p.so;
    cmd.params = p;
    return;
  }
  const fmt = (ctx.imgwork && ctx.imgwork.returnFormat) ? ctx.imgwork.returnFormat() : 'legacy';

  const soOff = !!(ctx.config && ctx.config.gen && ctx.config.gen.toSmartObject === false);
  if (soOff) { p.so = false; cmd.params = p; }
  if (!soOff && fmt !== 'legacy' && ctx.imgwork) {
    try {
      if (Array.isArray(p.paths)) p.paths = await Promise.all(p.paths.map((f) => ctx.imgwork.prepareForReturn(f, fmt)));
      else if (p.path) p.path = await ctx.imgwork.prepareForReturn(p.path, fmt);
      p.fast = true;
      cmd.params = p;
    } catch (e) {}
  }
  const docId = p.docId != null ? p.docId : null;

  try { await bleedForPlace(cmd); } catch (e) { try { ctx.dlog('[bleed] 出错，照原图贴: ' + ((e && e.message) || e)); } catch (e2) {} }

  const want = (docId != null && captureSrgb.has(docId)) ? captureSrgb.get(docId) : (psBridgeVer >= 68);
  if (!want) return;
  const q = cmd.params || {};
  const files = Array.isArray(q.paths) ? q.paths : (q.path ? [q.path] : []);
  const { tagSrgbFile } = require('./srgb-tag');
  let n = 0;
  const skip = [];
  for (const f of files) {
    if (/(?:^|[\\\/])gen_original_/i.test(f)) continue;
    const r = await tagSrgbFile(f);
    if (r.tagged) n++;
    else if (r.why && r.why !== '已带色彩配置') skip.push(r.why);
  }
  try { ctx.dlog('[srgb] 回图打 sRGB 标记 ' + n + '/' + files.length + ' 张' + (skip.length ? '（没打：' + [...new Set(skip)].join('/') + '）' : '')); } catch (e) {}
}








const docSizeCache = new Map();
async function docSizeOf(docId) {
  const hit = docSizeCache.get(docId);
  if (hit && Date.now() - hit.t < 5000) return hit.v;
  const get = (prop) => ({ _obj: 'get', _target: [{ _property: prop }, { _ref: 'document', _id: docId }] });
  const r = await rawSendToPS({ action: 'batchPlay', params: { commandName: '来福：读画布尺寸', descriptors: [get('width'), get('height'), get('resolution')] } }, 8000);
  const res = (r && r.ok && r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || [];
  const val = (o, k) => { const v = o && o[k]; return v && typeof v === 'object' ? { n: Number(v._value), u: v._unit || '' } : { n: Number(v), u: '' }; };
  const ppi = val(res[2], 'resolution').n;

  const px = (v) => (v.u === 'distanceUnit' ? (ppi > 0 ? v.n * ppi / 72 : NaN) : v.n);
  const w = Math.round(px(val(res[0], 'width'))), h = Math.round(px(val(res[1], 'height')));
  if (!(w > 0 && h > 0)) return null;
  const v = { w, h };
  docSizeCache.set(docId, { t: Date.now(), v });
  return v;
}
async function bleedForPlace(cmd) {
  const p = cmd.params || {}, sel = p.selection;
  if (!sel || p.docId == null || !ctx.imgwork || !ctx.imgwork.bleedFile) return;
  if (p.antiMode === 1 || p.antiMode === 3) return;
  const files = Array.isArray(p.paths) ? p.paths : (p.path ? [p.path] : []);
  if (!files.length) return;
  const ds = await docSizeOf(p.docId);
  if (!ds) return;
  const sides = { l: sel.left <= 0, t: sel.top <= 0, r: sel.right >= ds.w, b: sel.bottom >= ds.h };
  if (!(sides.l || sides.t || sides.r || sides.b)) return;
  const out = [];
  let E = null;
  for (const f of files) {
    const r = await ctx.imgwork.bleedFile(f, sel, sides, E);
    if (!r) return;
    if (!E) E = { x: Math.max(r.pad.l, r.pad.r) * r.kx, y: Math.max(r.pad.t, r.pad.b) * r.ky };

    else if ((sides.l || sides.r) && Math.abs(Math.max(r.pad.l, r.pad.r) * r.kx - E.x) > 0.25 || (sides.t || sides.b) && Math.abs(Math.max(r.pad.t, r.pad.b) * r.ky - E.y) > 0.25) {
      try { ctx.dlog('[bleed] 这批图尺寸不一样，外扩量对不齐，不补（照原样贴）'); } catch (e) {}
      return;
    }
    out.push(r);
  }
  const f0 = out[0], q = Object.assign({}, p);
  q.selection = { left: sel.left - f0.pad.l * f0.kx, top: sel.top - f0.pad.t * f0.ky, right: sel.right + f0.pad.r * f0.kx, bottom: sel.bottom + f0.pad.b * f0.ky };
  if (Array.isArray(p.paths)) q.paths = out.map((r) => r.file); else q.path = f0.file;

  if (p.w && p.h) { q.w = f0.w + f0.pad.l + f0.pad.r; q.h = f0.h + f0.pad.t + f0.pad.b; }
  cmd.params = q;
  try { ctx.dlog('[bleed] 画布 ' + ds.w + 'x' + ds.h + ' 贴边 ' + ['l', 't', 'r', 'b'].filter((k) => sides[k]).join('') + ' · 补 ' + JSON.stringify(f0.pad) + ' AI 像素 · 选区外扩 ' + [f0.pad.l * f0.kx, f0.pad.t * f0.ky, f0.pad.r * f0.kx, f0.pad.b * f0.ky].map((v) => v.toFixed(2)).join('/') + ' · ' + files.length + ' 张'); } catch (e) {}
}
function rawSendToPS(cmd, timeoutMs = 60000) {
  return new Promise((resolve) => {
    if (!psSocket || psSocket.readyState !== 1) {

      if (ctx.comBridge) {
        ctx.comBridge.tryCall(cmd, timeoutMs).then(resolve);
        return;
      }
      resolve({ ok: false, error: 'PS未连接：请启动PS（插件已随软件自动安装；刚装的话重启一次PS）' });
      return;
    }
    const id = 'm_' + SESSION_TAG + '_' + (++cmdSeq);
    cmd.id = id;






    const eff = timeoutMs > 0 ? timeoutMs : 10 * 60 * 1000;
    if (eff > 0) cmd.deadline = Date.now() + eff;


    pending.set(id, {
      resolve,
      action: cmd.action,
      sock: psSocket,
      timer: eff > 0 ? setTimeout(() => { pending.delete(id); resolve({ ok: false, error: timeoutMs > 0 ? 'PS执行超时' : 'PS 太久没回应（可能被弹窗挡住）——把 PS 里的事处理完再试' }); }, eff) : null,
    });
    psSocket.send(JSON.stringify(cmd));
  });
}

ipcMain.handle('ps-connected', () => !!(psSocket && psSocket.readyState === 1));



ctx.warnIfBridgeDown = (tag) => {
  if (psSocket && psSocket.readyState === 1) return true;
  const t = tag ? '[' + tag + '] ' : '';
  ctx.comBridge && ctx.comBridge.psProcessAlive && ctx.comBridge.psProcessAlive().then((alive) => {
    ctx.olog(t + '🔌 PS桥接未连接' + (alive
      ? '：PS在跑但插件没接上——本次走COM兜底通道（功能受限）；完全退出并重启一次PS可恢复'
      : '：PS未启动——请先打开PS（插件已随软件自动安装）'), 'err');
  });
  if (!(ctx.comBridge && ctx.comBridge.psProcessAlive)) ctx.olog(t + '🔌 PS桥接未连接：请先打开PS；刚装的话完全退出并重启一次PS', 'err');
  return false;
};


ipcMain.handle('ps-exec', (_e, { action, params, timeoutMs }) =>
  sendToPSAwait({ action, params: params || {} }, timeoutMs || 60000)
);




ipcMain.handle('restore-selection', (_e, ctx2) =>
  sendToPSAwait({ action: 'restoreSelection', params: { docId: ctx2.docId || null, selection: ctx2.selection || null } }, 30000)
);








async function settleChartIfOn(docId, tasks = []) {
  try {
    if (!ctx.config || !ctx.config.gen || !ctx.config.gen.chartOn) return;
    await new Promise((r) => setTimeout(r, 700));






    const r = await sendToPSAwait({ action: 'chartFinish', params: { docId: docId || null } }, 120000);
    const report = r?.chartReport;
    const warning = !r?.ok ? '色卡校准未完成，' + (r?.error || 'PS 未返回结果')
      : report && (!report.success || /跳过|遮卡失败/.test(report.message || '')) && !/没有待结算/.test(report.message || '')
        ? '色卡校准未完全完成，' + (report.message || '色卡无法识别') : '';
    if (warning) for (const task of tasks) ctx.genTaskUpdate?.(task, { warnings: [...new Set([...(task.warnings || []), warning])] });
    try { ctx.dlog('[chart] settle doc=' + String(docId) + ' ok=' + !!(r && r.ok) + (r && r.error ? ' err=' + r.error : '')); } catch (e2) {}
    return r;
  } catch (e) {
    for (const task of tasks) ctx.genTaskUpdate?.(task, { warnings: [...new Set([...(task.warnings || []), '色卡校准未完成，' + (e?.message || String(e))])] });
    try { if (ctx.olog) ctx.olog('[色卡] 结算异常: ' + ((e && e.message) || e), 'err'); } catch (e2) {}
  }
}
ctx.settleChartIfOn = settleChartIfOn;

ipcMain.handle('place-in-ps', async (_e, payload) => {

  let file = typeof payload === 'string' ? payload : payload.file;
  const pctx = (payload && payload.ctx) || {};
  if (pctx.taskId) {
    const task = ctx.getGenTasks().find(t => t.id === pctx.taskId);
    if (!task) return {ok:false,error:'任务已移除'};
    await ctx.waitForCorrections?.(task.batchId || task.id);
    if (!task.file || !ctx.getGenTasks().includes(task)) return {ok:false,error:'回图已移除'};
    file = task.file;
  }


  const rt = ctx.getGenTasks && (ctx.getGenTasks() || []).find((t) => t.file === file && t.kind === 'relight');
  if (rt && ctx.relightPlaceLayers) {
    const rr = await ctx.relightPlaceLayers([file], { docId: pctx.docId || rt.docId || null, selection: pctx.selection || rt.selection || null }, rt.blend, rt.opacity);
    return rr && rr.ok ? { ok: true, result: { placed: rr.n } } : { ok: false, error: (rr && rr.error) || '贴回失败' };
  }
  const r = await sendToPSAwait({
    action: 'placeImage',
    params: { path: file, docId: pctx.docId || null, selection: pctx.selection || null, antiMode: pctx.antiMode || 0 },
  }, 0);
  try {
    const note = r.result && r.result.note;
    if (note) fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [place] ' + note + '\n');
  } catch {}
  if (r && r.ok && ctx.recordPlacedLayers) ctx.recordPlacedLayers([file], r.result, pctx.docId || null);

  if (r && r.ok) await settleChartIfOn(pctx.docId || null, (ctx.getGenTasks?.() || []).filter(task => task.file === file));
  return r;
});



const PS_GREYS = new Map([
  ['kPanelBrightnessDarkGray', ['darkest', '#323232']],
  ['kPanelBrightnessMediumGray', ['dark', '#535353']],
  ['kPanelBrightnessLightGray', ['light', '#b8b8b8']],
  ['kPanelBrightnessOriginal', ['lightest', '#f0f0f0']],
]);
let readingUi = null;
async function refreshPsBase() {
  const ui = ctx.config.ui;
  if (!ui || ui.style !== 'pssync') return { ok: false };
  if (readingUi) return readingUi;
  const socket = psSocket;
  readingUi = sendToPSAwait({ action: 'getUIPrefs', params: {} }, 4500).then(r => {
    const lvl = r && r.ok && r.result && r.result.brightness;
    const colors = PS_GREYS.get(lvl && (lvl._value || lvl));
    if (!colors || ui.style !== 'pssync' || socket !== psSocket || ctx.config.ui !== ui) return { ok: false };
    const [tone, base] = colors;
    if (ui.psBase !== base || ui.psTone !== tone) {
      ui.psBase = base;
      ui.psTone = tone;
      ctx.broadcast('ui-vars', ui);
      ctx.saveConfig?.();
    }
    return { ok: true, tone, base };
  }).catch(() => ({ ok: false })).finally(() => { readingUi = null; });
  return readingUi;
}
ctx.refreshPsBase = refreshPsBase;
ipcMain.handle('ps-ui-refresh', refreshPsBase);
ctx.startBridgeServer = startBridgeServer;
ctx.sendToPSAwait = sendToPSAwait;
ctx.psConnected = () => !!(psSocket && psSocket.readyState === 1);
ctx.bridgeVer = () => psBridgeVer;
ctx.isCurrentPSSocket = (socket) => socket === psSocket && socket.readyState === 1;
ctx.refreshGarmentPanel = () => {
  if (psBridgeVer >= 71 && psSocket?.readyState === 1) psSocket.send(JSON.stringify({ garmentPanelRefresh: true }));
};
ctx.curBridgeVer = 87;


ctx.bridgeFatalVers = { 56: 'v56 采集选区必失败（fullMode 作用域错误）' };
