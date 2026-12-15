
const { app, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const config = ctx.config;
const olog = (m, t) => ctx.olog(m, t);
const dlog = (m) => ctx.dlog(m);
const broadcast = (c, p) => ctx.broadcast(c, p);
const sendToPSAwait = (cmd, t) => ctx.sendToPSAwait(cmd, t);
const genDir = () => ctx.genDir();


const forgeDir = () => path.join(app.getPath('documents'), '橙子', 'forge-presets');
let forgeAbort = null;

async function forgeFetch(base, p, opt, timeoutMs) {
  const url = base.replace(/\/+$/, '') + p;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || 15000);
  try {
    let r;
    try { r = await fetch(url, Object.assign({ signal: ctrl.signal }, opt || {})); }
    catch (e) { const m = require('./err-human').serviceDownMsg('Forge', base.replace(/\/+$/, ''), e); if (m !== String((e && e.message) || e || '')) throw new Error(m); throw e; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}







function fitForgeWH(sw, sh) {
  return { W: Math.max(64, Math.round(sw / 8) * 8), H: Math.max(64, Math.round(sh / 8) * 8) };
}

async function forgeGenerate(p) {
  const base = ((p && p.url) || config.forge.url || '').trim().replace(/\/+$/, '');
  if (!base) return { ok: false, error: '未配置 Forge 地址（Forge 卡 → 设置）' };
  let size;
  try { size = nativeImage.createFromBuffer(Buffer.from(p.image, 'base64')).getSize(); } catch (e) { return { ok: false, error: '输入图解码失败: ' + (e.message || e) }; }
  if (!size || !size.width) return { ok: false, error: '输入图解码失败（尺寸为空）' };
  const { W, H } = fitForgeWH(size.width, size.height);

  let prompt = p.prompt || '';
  if (p.lora) prompt += ' <lora:' + p.lora + ':' + (parseFloat(p.loraWeight) || 1) + '>';
  if (p.model) {
    try {
      await forgeFetch(base, '/sdapi/v1/options', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sd_model_checkpoint: p.model }),
      }, 120000);
    } catch (e) { olog('[自动修图→Forge] 模型切换失败(继续用当前): ' + e.message, 'err'); }
  }
  const payload = {
    init_images: ['data:image/png;base64,' + p.image],
    prompt, negative_prompt: p.negPrompt || '',
    steps: parseInt(p.steps, 10) || 20, cfg_scale: parseFloat(p.cfg) || 7,
    denoising_strength: p.denoise != null ? parseFloat(p.denoise) : 0.35,
    width: W, height: H,
    sampler_name: p.sampler || 'Euler a',
    batch_size: 1,
    seed: (p.seed !== undefined && p.seed !== null) ? p.seed : -1,
  };
  if (p.scheduler && p.scheduler !== '' && p.scheduler !== 'Automatic' && p.scheduler !== 'automatic') payload.scheduler = p.scheduler;
  if (p.cnEnabled) {
    const cn = { enabled: true, module: p.cnModule || undefined, model: p.cnModel || undefined,
      weight: Number(p.cnWeight) || 1, guidance_start: 0, guidance_end: 1, pixel_perfect: true, control_mode: 0, resize_mode: 1 };
    payload.controlnet_units = [cn];
    payload.alwayson_scripts = { ControlNet: { args: [cn] } };
  }
  if (ctx.dlog) ctx.dlog('[autofix→forge] img2img ' + W + 'x' + H + ' steps=' + payload.steps + ' denoise=' + payload.denoising_strength + ' lora=' + (p.lora || '-'));
  const ctrl = new AbortController();
  const tmo = setTimeout(() => ctrl.abort(), Number(p.timeoutMs) > 0 ? Number(p.timeoutMs) : 600000);
  try {
    const resp = await fetch(base + '/sdapi/v1/img2img', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },

      body: Buffer.from(JSON.stringify(payload), 'utf8'), signal: ctrl.signal,
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    if (!data.images || !data.images.length) throw new Error('API未返回图片');
    let b64 = data.images[0];
    if (b64.indexOf(',') !== -1) b64 = b64.split(',')[1];
    const dir = genDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'forge_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '_0.png');
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    return { ok: true, file };
  } catch (e) {
    const msg = e.name === 'AbortError' ? '超时/已中断' : (e.message || String(e));
    return { ok: false, error: msg };
  } finally { clearTimeout(tmo); }
}
ctx.forgeGenerate = forgeGenerate;

ipcMain.handle('forge-test', async (_e, { url }) => {
  try {
    const j = await forgeFetch(url, '/sdapi/v1/options', {}, 10000);
    return { ok: true, model: j.sd_model_checkpoint || '未知' };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});


ipcMain.handle('forge-resources', async (_e, { url }) => {
  const out = {};

  try { await forgeFetch(url, '/sdapi/v1/refresh-loras', { method: 'POST' }, 60000); } catch {}
  try { await forgeFetch(url, '/sdapi/v1/refresh-checkpoints', { method: 'POST' }, 60000); } catch {}
  const jobs = [
    ['models', '/sdapi/v1/sd-models', (j) => j.map((m) => ({ value: m.title || m.model_name, name: m.model_name || m.title }))],
    ['samplers', '/sdapi/v1/samplers', (j) => j.map((s) => s.name)],

    ['loras', '/sdapi/v1/loras', (j) => j.map((l) => l.name || l.alias).filter(Boolean), 60000],
    ['cnModules', '/controlnet/module_list', (j) => j.module_list || []],
    ['cnModels', '/controlnet/model_list', (j) => j.model_list || []],
  ];
  for (const [key, p, map, tmo] of jobs) {
    try { out[key] = map(await forgeFetch(url, p, {}, tmo || 15000)); }
    catch (e) { out[key] = []; olog('[Forge] 资源拉取失败 ' + p + ': ' + (e.message || e), 'err'); }
  }
  return out;
});


ipcMain.handle('forge-img2img', async (_e, p) => {
  const base = (p.url || '').replace(/\/+$/, '');
  if (!base) return { ok: false, error: '未配置Forge地址' };


  const ctrl = new AbortController();
  forgeAbort = ctrl;
  const STOPPED = { ok: false, error: '已中断' };

  const pre = p.psCtx && p.psCtx.selection && p.psCtx.image ? p.psCtx : null;
  if (!pre) olog('[Forge] 抓取选区…');
  if (ctx.warnIfBridgeDown) ctx.warnIfBridgeDown('Forge');



  const cap = pre ? { ok: true, result: pre }
    : await sendToPSAwait({ action: 'captureInput', params: { antiMode: 0, docId: p.docId != null ? p.docId : undefined, fullIfNoSel: !!config.gen.noSelFull } }, 30000);
  const pctx = (cap.ok && cap.result) || {};
  try {
    fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [forge] capture: ok=' + cap.ok
      + ' err=' + (cap.error || '') + ' sel=' + !!pctx.selection + ' img=' + !!pctx.image
      + ' note=' + (pctx.note || '') + ' 预采=' + !!pre + ' 桥接版本=' + ctx.bridgeVer() + '\n');
  } catch {}
  if (ctrl.signal.aborted) { olog('[Forge] 已中断（抓取选区后）', 'err'); return STOPPED; }

  if (!cap.ok) {
    olog('[Forge] 抓取失败: ' + (cap.error || '未知错误'), 'err');
    return { ok: false, error: cap.error || '抓取失败' };
  }

  if (!pctx.selection) {
    olog('[Forge] 没有选区——请先在PS里框选要处理的区域（批处理模式只跑框选了区域的图）', 'err');
    return { ok: false, error: '没有选区（未框选区域，不执行）' };
  }
  if (!pctx.image) {
    olog('[Forge] 选区截图失败: ' + (pctx.note || '未知原因'), 'err');
    return { ok: false, error: pctx.note || '选区截图失败' };
  }



  let inputFile = null;
  try {
    const buf = Buffer.from(pctx.image, 'base64');
    inputFile = path.join(genDir(), 'forge_' + Date.now() + '_in' + (buf[0] === 0x89 ? '.png' : '.jpg'));
    fs.writeFileSync(inputFile, buf);
  } catch (e) { inputFile = null; }
  const batchId = ctx.genBatchId();
  const taskTag = '[Forge] ' + (p.presetName || p.model || 'img2img');
  const newTask = (extra) => ctx.genTaskAdd(Object.assign({
    batchId, kind: 'forge', prompt: p.prompt || '', tag: taskTag, docId: pctx.docId || null, selection: pctx.selection || null, inputFile, hasInput: !!inputFile,

    provider: 'forge', model: p.model || '', size: p.resolution ? String(p.resolution) : '', ratio: p.ratio || '',
  }, extra || {}));
  const tasks = Array.from({ length: Math.max(1, p.batchSize || 1) }, () => newTask());
  let endErr = '已中断';

  let W, H;
  {
    const selW = pctx.selection.right - pctx.selection.left, selH = pctx.selection.bottom - pctx.selection.top;
    const longEdge = Math.max(1, Math.max(selW, selH));
    const targetLong = parseInt(p.resolution, 10) || 768;
    const scale = targetLong / longEdge;
    W = Math.max(64, Math.round(selW * scale)); H = Math.max(64, Math.round(selH * scale));
  }


  if (p.model) {
    try {
      olog('[Forge] 切换模型: ' + p.model);
      await forgeFetch(base, '/sdapi/v1/options', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sd_model_checkpoint: p.model }),
      }, 120000);
    } catch (e) { olog('[Forge] 模型切换失败(继续用当前): ' + e.message, 'err'); }
  }
  if (ctrl.signal.aborted) { olog('[Forge] 已中断（切换模型后，未开始生成）', 'err'); tasks.forEach((t) => ctx.genTaskUpdate(t, { status: 'error', error: '已中断' })); return STOPPED; }

  const payload = {
    init_images: ['data:image/png;base64,' + pctx.image],
    prompt: p.prompt || '', negative_prompt: p.negPrompt || '',
    steps: p.steps || 20, cfg_scale: p.cfg || 7,
    denoising_strength: p.denoise != null ? p.denoise : 0.35,
    width: W, height: H,
    sampler_name: p.sampler || 'Euler a',
    batch_size: p.batchSize || 1,
    seed: (p.seed !== undefined && p.seed !== null) ? p.seed : -1,
  };
  if (p.scheduler && p.scheduler !== '' && p.scheduler !== 'Automatic') payload.scheduler = p.scheduler;
  if (p.cnEnabled) {
    const cn = { enabled: true, module: p.cnModule || undefined, model: p.cnModel || undefined,
      weight: Number(p.cnWeight) || 1, guidance_start: 0, guidance_end: 1, pixel_perfect: true, control_mode: 0, resize_mode: 1 };
    payload.controlnet_units = [cn];
    payload.alwayson_scripts = { ControlNet: { args: [cn] } };
    olog('[Forge] ControlNet: ' + (p.cnModel || 'none') + ' weight=' + cn.weight);
  }

  olog('▶ [Forge] img2img ' + W + '×' + H + ' ×' + payload.batch_size);

  const timer = setInterval(async () => {
    try {
      const pd = await forgeFetch(base, '/sdapi/v1/progress', {}, 5000);
      broadcast('forge-progress', { progress: pd.progress || 0 });
    } catch {}
  }, 1000);


  let timedOut = false;
  const tmoSec = Math.max(30, Math.min(3600, Number(config.gen && config.gen.genTimeout) || 600));
  const tmo = setTimeout(() => {
    timedOut = true;
    try { ctrl.abort(); } catch (e) {}
    forgeFetch(base, '/sdapi/v1/interrupt', { method: 'POST' }, 5000).catch(() => {});
  }, tmoSec * 1000);
  try {
    const resp = await fetch(base + '/sdapi/v1/img2img', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },

      body: Buffer.from(JSON.stringify(payload), 'utf8'), signal: ctrl.signal,
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      if (/NaNs|NaNException|not a number/i.test(detail)) throw new Error('本地模型产生无效数值（NaN），请检查 Forge 的模型、VAE 和推理精度设置');
      throw new Error('HTTP ' + resp.status);
    }
    const data = await resp.json();
    clearTimeout(tmo);
    if (!data.images || !data.images.length) throw new Error('API未返回图片');

    const dir = genDir();
    fs.mkdirSync(dir, { recursive: true });
    const files = [];
    for (let i = 0; i < data.images.length; i++) {
      let b64 = data.images[i];
      if (b64.indexOf(',') !== -1) b64 = b64.split(',')[1];
      const f = path.join(dir, 'forge_' + Date.now() + '_' + i + '.png');
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      files.push(f);
    }



    const all = [];
    for (let i = 0; i < files.length; i++) {
      const t = tasks[i] || newTask();
      t.rawFile = files[i];
      if (ctx.imgwork && ctx.imgwork.autoFix) files[i] = await ctx.imgwork.autoFix(files[i], inputFile, '[Forge] ', pctx.selection, { noAlign: !!t.noAlign, noCalib: !!t.noCalib });
      ctx.genTaskUpdate(t, { status: 'done', file: files[i] });
      all.push(t);
      if (ctrl.signal.aborted) { olog('[Forge] 已中断（贴回前处理中，未贴回；图已在生图进度卡里，点圆点可手动贴回）', 'err'); return STOPPED; }
    }
    for (const t of tasks.slice(files.length)) ctx.genTaskUpdate(t, { status: 'error', error: 'Forge 少回了图' });

    if (config.gen.autoReturn === false) {
      olog('⬇ [Forge] 完成 ' + files.length + ' 张，自动回传已关闭——图在生图进度卡里，点圆点或来福悬浮球贴回', 'ok');
      return { ok: true, count: files.length, placed: false };
    }

    const go = all.filter((t) => t.status === 'done' && t.file && !t.noPlace && !t.holdPlace);
    if (!go.length) { olog('🗑 [Forge] 完成 ' + files.length + ' 张，这批已在进度卡里删掉/提前贴回过，跳过自动贴回', 'info'); return { ok: true, count: files.length, placed: false }; }

    const pkeys = [...new Set(go.map((t) => t.batchId || t.id))];
    const PB = ctx.placingBatches;
    if (PB) pkeys.forEach((k) => PB.add(k));
    let pr;
    try { pr = await ctx.placeWithRetry('placeBatch', { paths: go.map((t) => t.file), docId: pctx.docId || null, selection: pctx.selection || null, antiMode: 0, group: true }, 180000); }
    finally { if (PB) pkeys.forEach((k) => PB.delete(k)); }
    if (pr.ok) go.forEach((t) => ctx.genTaskUpdate(t, { status: 'placed' }));
    olog(pr.ok ? '✓ [Forge] 完成，贴回 ' + go.length + ' 张' : '[Forge] 贴回失败: ' + (pr.error || '') + '（图在生图进度卡里，点圆点可手动贴回）', pr.ok ? 'ok' : 'err');

    if (!pr.ok) return { ok: false, error: '贴回失败：' + (pr.error || '') + '（图在生图进度卡里）', count: files.length, files };
    return { ok: true, count: files.length };
  } catch (e) {
    const msg = e.name === 'AbortError' ? (timedOut ? ('超时（' + tmoSec + '秒没出图，已让 Forge 停下；可在生图设置里调长「生成超时」）') : '已中断') : (e.message || String(e));
    endErr = (ctx.humanizeErr ? ctx.humanizeErr(msg) : msg);
    olog('[Forge] ' + msg, 'err');
    return { ok: false, error: msg };
  } finally {
    clearTimeout(tmo);
    clearInterval(timer);
    if (forgeAbort === ctrl) forgeAbort = null;
    for (const t of tasks) if (t.status === 'running') ctx.genTaskUpdate(t, { status: 'error', error: endErr });
    broadcast('forge-progress', { progress: 1, done: true });
  }
});
ipcMain.on('forge-interrupt', async (_e, { url }) => {
  try { if (forgeAbort) forgeAbort.abort(); } catch {}
  try { await forgeFetch(url, '/sdapi/v1/interrupt', { method: 'POST' }, 5000); } catch {}
});





const FACTORY_KEEP = [
  '001_cg_face_g2_mid.json',
  '002_cg_face_g2_full.json',
  '003_cg_face_g1_mid.json',
  '004_cg_face_g1_full.json',

  '005_natural_face_x1.json',
  '006_hair_layers.json',
  '007_chest_boost.json',
  '008_cg_face_g3_mid.json',
  '009_cg_face_g3_full.json',
];
function purgeLegacyFactory(dir, isDocs) {



  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      if (FACTORY_KEEP.includes(f)) continue;
      if (/^(ff|og)_/i.test(f)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
    }
  } catch {}
}
function forgeLoadPresets() {
  const dir = forgeDir();
  fs.mkdirSync(dir, { recursive: true });
  const factory = path.join(ctx.SRC, 'factory_forge_presets');
  purgeLegacyFactory(factory, false);
  purgeLegacyFactory(dir, true);

  try {
    for (const f of fs.readdirSync(factory)) {
      if (f.endsWith('.json')) fs.copyFileSync(path.join(factory, f), path.join(dir, f));
    }
  } catch {}
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (j && j.name && j.data) { j._fileName = f; out.push(j); }
    } catch {}
  }

  try {
    const lib = ctx.plibLoad();
    if (!lib.groups.find((g) => g.id === 'forge')) lib.groups.push({ id: 'forge', name: 'Forge', icon: 'forgeF' });

    lib.prompts = lib.prompts.filter((p) => !(p.group === 'forge' && /^forge_(ff|og)_/.test(p.id || '')));
    let added = 0;
    for (const fp of out) {
      const pid = 'forge_' + (fp.id || fp.name);
      const existing = lib.prompts.find((x) => x.id === pid);
      if (existing) {
        existing.text = (fp.data && fp.data.positivePrompt) || '';
        existing.presetName = fp.name;
        existing.name = fp.displayName || fp.name;
        existing.forge = true;
      } else {
        lib.prompts.push({
          id: pid, name: fp.displayName || fp.name,
          text: (fp.data && fp.data.positivePrompt) || '',
          group: 'forge', fav: false, forge: true, presetName: fp.name, ts: Date.now() + added,
        });
        added++;
      }
    }


    const curPid = new Map(out.map((fp) => [fp.name, 'forge_' + (fp.id || fp.name)]));
    const isStale = (p) => p.forge && p.group === 'forge' && /^forge_uf_/.test(p.id || '')
      && curPid.has(p.presetName) && curPid.get(p.presetName) !== p.id;
    for (const s of lib.prompts.filter(isStale)) {
      if (!s.fav) continue;
      const cur = lib.prompts.find((x) => x.id === curPid.get(s.presetName));
      if (cur) cur.fav = true;
    }
    lib.prompts = lib.prompts.filter((p) => !isStale(p));
    ctx.plibSave();
    broadcast('plib-changed', lib);
  } catch {}
  return out;
}

async function doForgeFillPos(text) {
  const w = ctx.openCard('forge');
  if (!w) { dlog('[fill] openCard返回空'); return { ok: false, error: '无法打开Forge卡' }; }
  ctx.broadcastOpenStates();

  let ready = false;
  for (let i = 0; i < 10; i++) {
    try { ready = await w.webContents.executeJavaScript('!!window.__setForgePos'); } catch (e) { dlog('[fill] 探测异常#' + i + ': ' + (e.message || e)); }
    if (ready) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) {
    dlog('[fill] 2秒内__setForgePos未就绪(疑forge.html脚本报错)');
    olog('[提示词库→Forge] 填入失败：Forge卡脚本未就绪', 'err');
    return { ok: false, error: 'Forge卡脚本未就绪' };
  }
  try {
    await w.webContents.executeJavaScript('window.__setForgePos(' + JSON.stringify(String(text || '')) + ')');
    dlog('[fill] 注入成功 len=' + String(text || '').length);
    olog('[提示词库→Forge] 已填入正向提示词');
    return { ok: true };
  } catch (e) {
    dlog('[fill] 注入异常: ' + (e.message || e));
    olog('[提示词库→Forge] 注入异常: ' + (e.message || e), 'err');
    return { ok: false, error: e.message || String(e) };
  }
}
ipcMain.handle('forge-fill-pos', (_e, text) => { dlog('[fill] 收到IPC len=' + String(text || '').length); return doForgeFillPos(text); });



async function doForgeApply(presetName, fallbackText) {
  const w = ctx.openCard('forge');
  if (!w) return { ok: false, error: '无法打开Forge卡' };
  ctx.broadcastOpenStates();
  let res = 'notready';
  for (let i = 0; i < 12; i++) {
    try {
      res = await w.webContents.executeJavaScript(
        'window.__applyForgePreset ? window.__applyForgePreset(' + JSON.stringify(String(presetName || '')) + ') : "notready"');
    } catch (e) { res = 'err:' + (e.message || e); }
    if (res === true || res === false) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (res === true) {
    dlog('[fill] 整预设应用成功: ' + presetName);
    olog('[提示词库→Forge] 已应用整套预设「' + presetName + '」');
    return { ok: true, mode: 'preset' };
  }
  dlog('[fill] 整预设应用失败(' + res + ') 退回只填正向词');
  return doForgeFillPos(fallbackText);
}
ipcMain.handle('forge-apply-preset', (_e, { name, text }) => { dlog('[fill] IPC applyPreset: ' + name); return doForgeApply(name, text); });

ipcMain.handle('forge-presets', () => forgeLoadPresets());
ipcMain.handle('forge-preset-save', (_e, preset) => {
  try {
    const dir = forgeDir();
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(preset.name || 'preset').replace(/[<>:"/\\|?*]/g, '_').slice(0, 50);
    const target = path.join(dir, 'user_' + safe + '.json');


    try { if (fs.existsSync(target)) { const old = JSON.parse(fs.readFileSync(target, 'utf8')); if (old && old.id) preset.id = old.id; } } catch (e) {}
    fs.writeFileSync(target, JSON.stringify(preset, null, 2));
    return { ok: true, presets: forgeLoadPresets() };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});
ipcMain.handle('forge-open-folder', () => {
  const dir = forgeDir();
  fs.mkdirSync(dir, { recursive: true });
  return require('electron').shell.openPath(dir);
});



ctx.doForgeFillPos = doForgeFillPos;
ctx.forgeLoadPresets = forgeLoadPresets;
