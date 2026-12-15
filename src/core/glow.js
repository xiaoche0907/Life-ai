




const { ipcMain, shell, app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const GE = require('../renderer/glow-engine.js');

const olog = (m, t) => ctx.olog(m, t);
const dlog = (m) => { try { ctx.dlog('[glow] ' + m); } catch (e) {} };
const presetDir = () => path.join(app.getPath('documents'), '橙子', 'glow-presets');
const LAYER_NAME = '来福辉光';

const b64Of = (dataUrl) => { const s = String(dataUrl || ''); return s.indexOf(',') !== -1 ? s.split(',')[1] : s; };







async function setPlacedLayer(base, docId, name, blend, opacity, layerId) {
  const mk = (tgt) => [
    { _obj: 'set', _target: tgt, to: { _obj: 'layer', mode: { _enum: 'blendMode', _value: blend }, opacity: { _unit: 'percentUnit', _value: opacity } } },
    { _obj: 'set', _target: tgt, to: { _obj: 'layer', name } },
  ];
  const targets = [];
  if (Number.isFinite(Number(layerId)) && Number(layerId) > 0) {
    if (docId) targets.push([{ _ref: 'layer', _id: Number(layerId) }, { _ref: 'document', _id: docId }]);
    targets.push([{ _ref: 'layer', _id: Number(layerId) }]);
  }
  for (const nm of [base, base + '.ret']) {
    if (docId) targets.push([{ _ref: 'layer', _name: nm }, { _ref: 'document', _id: docId }]);
    targets.push([{ _ref: 'layer', _name: nm }]);
  }
  let br = null;
  for (const tgt of targets) {
    br = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福辉光：混合与命名', descriptors: mk(tgt) } }, 30000);


    const res = (br && br.result && (Array.isArray(br.result) ? br.result : br.result.result)) || [];
    const bad = Array.isArray(res) && res.some((x) => x && x._obj === 'error');
    if (br && br.ok && !bad) return br;
    if (br && br.ok && bad) br = { ok: false, error: 'PS 拒绝了设置（' + tgt.length + '级引用）', result: br.result };
    dlog('set layer ' + name + ' 失败(' + tgt.length + '级引用): ' + (br && br.error));
  }
  return br;
}

function listPresets() {
  const out = GE.FACTORY_PRESETS.map((p) => ({ id: p.id, name: p.name, factory: true, params: Object.assign({}, p.params) }));
  const dir = presetDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!j || !j.name || !j.params) continue;
        out.push({ id: 'u_' + f.replace(/\.json$/, ''), name: String(j.name).slice(0, 40), factory: false, file: f, params: GE.normParams(j.params) });
      } catch (e) { dlog('预设解析失败 ' + f + ': ' + (e && e.message)); }
    }
  } catch (e) { dlog('预设夹不可读: ' + (e && e.message)); }
  return out;
}
const safeName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);



const CAPTURE_MAX_EDGE = 6000;
async function capture() {
  const r = await ctx.sendToPSAwait({ action: 'captureInput', params: { antiMode: 0, fullIfNoSel: true, maxEdge: CAPTURE_MAX_EDGE } }, 60000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'PS 未连接' };
  const res = r.result || {};
  if (!res.image) return { ok: false, error: res.note || '没有读到画面（PS 里有打开的文档吗？）' };
  dlog('capture doc=' + res.docId + ' sel=' + JSON.stringify(res.selection) + ' full=' + !!res.fullMode + ' maxEdge=' + CAPTURE_MAX_EDGE + (res.note ? ' note=' + res.note : ''));

  return { ok: true, docId: res.docId || null, selection: res.selection || null, fullMode: !!res.fullMode, image: res.image, mime: res.mime || 'image/jpeg', note: res.note || '', srgb: !!res.srgb, profile: res.profile || '' };
}

async function bake(p) {

  const raw = p && p.png ? p.png : null;
  const b64 = raw ? null : b64Of(p && p.dataUrl);
  if (!raw && !b64) return { ok: false, error: '辉光层数据为空' };
  const pctx = (p && p.pctx) || {};
  if (!pctx.selection) return { ok: false, error: '没有画面上下文，先点「读取画面」' };
  const params = GE.normParams(p && p.params);
  const dir = ctx.genDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const placeOpts = (file) => ({ path: file, docId: pctx.docId || null, selection: pctx.selection, antiMode: 0 });




  const lensMerged = !!(p && p.lensMerged);

  const fxMerged = !!(p && p.fxMerged);
  const merged = lensMerged || fxMerged, layerName = fxMerged ? '来福滤镜' : LAYER_NAME;


  const base = 'glow_' + stamp;
  const file = path.join(dir, base + '.png');
  fs.writeFileSync(file, raw ? Buffer.from(raw) : Buffer.from(b64, 'base64'));
  const pr = await ctx.placeWithRetry('placeImage', placeOpts(file), 120000);
  if (!pr || !pr.ok) {
    olog('[辉光] 置入失败: ' + ((pr && pr.error) || ''), 'err');
    return { ok: false, error: (pr && pr.error) || '置入失败' };
  }
  const blend = merged ? 'normal' : params.blend;
  const opacity = merged ? 100 : params.opacity;
  const placedId = pr.result && Array.isArray(pr.result.layerIds) ? pr.result.layerIds[0] : null;
  const br = await setPlacedLayer(base, pctx.docId, layerName, blend, opacity, placedId);
  const modeTxt = merged ? '正常' : (params.blend === 'linearDodge' ? '线性减淡' : params.blend === 'lighten' ? '变亮' : '滤色');
  if (!br || !br.ok) {
    olog('[辉光] 已置入但混合模式/命名设置失败（请手动改成' + modeTxt + '）: ' + ((br && br.error) || ''), 'err');
    return { ok: true, file, layer: base, warn: '混合模式未设置' };
  }
  olog('✓ [辉光] 已置入「' + layerName + '」（' + modeTxt + ' · ' + opacity + '%'
    + (pctx.fullMode ? ' · 全图' : ' · 选区') + (fxMerged ? ' · 辉光/色散/滤镜已合成一层' : lensMerged ? ' · 色散已合并进本层' : '') + ')');
  return { ok: true, file, layer: layerName };
}

function presetSave(p) {
  const name = safeName(p && p.name);
  if (!name) return { ok: false, error: '预设名为空' };
  const dir = presetDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name + '.json');
  fs.writeFileSync(file, JSON.stringify({ name, params: GE.normParams(p && p.params) }, null, 2), 'utf8');
  dlog('preset saved ' + file);
  return { ok: true, id: 'u_' + name, presets: listPresets() };
}
function presetDelete(id) {
  const hit = listPresets().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '预设不存在' };
  if (hit.factory) return { ok: false, error: '出厂预设不能删' };
  try { fs.unlinkSync(path.join(presetDir(), hit.file)); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, presets: listPresets() };
}





let subjBusy = false;
async function subjectMask(p) {
  const modelstore = require('./modelstore');
  const nd = modelstore.need(['matte'], '慢门拖影');
  if (nd) return nd;
  const w = Math.round(Number(p && p.w)), h = Math.round(Number(p && p.h));
  const rgba = p && p.rgba;
  if (!(w > 0 && h > 0 && w <= 4096 && h <= 4096) || !rgba || rgba.length !== w * h * 4) return { ok: false, error: '画面数据不对' };
  if (subjBusy) return { ok: false, error: '上一次识别还没完' };
  subjBusy = true;
  const t0 = Date.now(), tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dir = ctx.genDir(); fs.mkdirSync(dir, { recursive: true });
  const rawPath = path.join(dir, 'gen_glowsubj_' + tag + '.raw'), maskPath = path.join(dir, 'gen_glowsubj_' + tag + '_mask.raw');
  const { utilityProcess } = require('electron');
  const MODEL_DIR = app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models');
  let w8 = null;
  try {
    fs.writeFileSync(rawPath, Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength));
    w8 = utilityProcess.fork(path.join(__dirname, 'split-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 慢门拖影认人物' });
    const pend = new Map(); let seq = 0, errTail = '';
    w8.stderr && w8.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
    w8.on('message', (m) => { const q = pend.get(m.id); if (!q || m.progress || m.note) return; pend.delete(m.id); m.ok ? q.resolve(m.result) : q.reject(new Error(m.error)); });
    w8.on('exit', (code) => { for (const q of pend.values()) q.reject(new Error('认人物的工作进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : ''))); pend.clear(); });
    const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w8.postMessage({ id, op, args }); });
    await call('init', modelstore.initArgs(MODEL_DIR));
    await call('loadLayer', { rawPath, w, h, comp: 4 });
    const matte = modelstore.current('matte');
    await call('subject', { hair: matte === 'hair' });
    const fin = await call('finalize', { mode: 'subject', outPath: maskPath, fullW: w, fullH: h });
    const mask = new Uint8Array(fs.readFileSync(maskPath));
    dlog('认人物 ' + w + 'x' + h + ' 模型=' + matte + ' 占 ' + Math.round(fin.cover * 100) + '% ' + (Date.now() - t0) + 'ms');
    return { ok: true, mask, w, h, cover: fin.cover, model: matte, ms: Date.now() - t0 };
  } finally {
    subjBusy = false;
    try { if (w8) w8.kill(); } catch (e) {}
    for (const f of [rawPath, maskPath]) { try { fs.rmSync(f, { force: true }); } catch (e) {} }
  }
}

ipcMain.handle('glow', async (_e, msg) => {
  const op = msg && msg.op, payload = msg && msg.payload;
  try {
    switch (op) {
      case 'capture': return await capture();
      case 'bake': return await bake(payload);
      case 'subject': return await subjectMask(payload);
      case 'presets': return { ok: true, presets: listPresets() };
      case 'preset-save': return presetSave(payload);
      case 'preset-delete': return presetDelete(payload && payload.id);
      case 'open-folder': { const d = presetDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      default: return { ok: false, error: '未知操作 ' + op };
    }
  } catch (e) {
    dlog(op + ' 异常: ' + (e && e.stack || e));
    return { ok: false, error: (e && e.message) || String(e) };
  }
});


ctx.glowCapture = capture;
ctx.glowBake = bake;
ctx.glowPresets = listPresets;
