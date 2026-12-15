
const { ipcMain, dialog, nativeImage, app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const { batchDocGate } = require('./batch-doc-gate');
const { requestGoogleOperation } = require('./google-image-operation');
const imageOperations = require('./image-operations');

const config = ctx.config;
const batchLimits = require('./generation-limits');
const large = require('./large-transfer');
const wire = require('./large-wire');
const originalPlan = Symbol('originalPlan');
const olog = (m, t) => ctx.olog(m, t);
const broadcast = (c, p) => ctx.broadcast(c, p);
const saveConfig = () => ctx.saveConfig();
const genDir = () => ctx.genDir();
const sendToPSAwait = (cmd, t) => ctx.sendToPSAwait(cmd, t);

const uniq = () => Date.now() + '_' + Math.random().toString(36).slice(2, 8);




const TEST_MODE = process.argv.some((a) => String(a).startsWith('--' + 'remote' + '-' + 'debugging-port'));



const ARMED_LABELS = { 'prompt-box': '提示词输入框', 'ai-gen': '生图设置', 'composite': '半合成', 'relight': '生成式打光', 'fx': '特效', 'forge': 'Forge', 'comfy': 'ComfyUI' };

function armModule() {}
ctx.armModule = armModule;

ipcMain.on('arm-module', (e, id) => armModule(id));



const COMBO_PAGE = { fx: 'fx.html', composite: 'composite.html', relight: 'relight.html' };
function armedPage(id) {
  const w = ctx.cardWins[id];
  if (w && !w.isDestroyed()) return { exec: (js) => w.webContents.executeJavaScript(js) };
  const file = COMBO_PAGE[id], cw = file && ctx.cardWins.fxcombo;
  if (!(cw && !cw.isDestroyed())) return null;
  try {
    const main = cw.webContents.mainFrame;
    const fr = main.framesInSubtree.find((f) => f !== main && String(f.url || '').split(/[?#]/)[0].endsWith('/' + file));
    return fr ? { exec: (js) => fr.executeJavaScript(js) } : null;
  } catch (e) { return null; }
}
ctx.armedPage = armedPage;
ipcMain.handle('get-armed', () => ({ id: null, label: '' }));


async function listDocsForBatch() {
  if (ctx.bridgeVer() > 0 && ctx.bridgeVer() < 29) {
    olog('[批处理] 需要桥接件v29+（当前v' + ctx.bridgeVer() + '）——请重启一次PS完成更新', 'err');
    return { ok: false, error: '桥接件旧版' };
  }


  let ld = null;
  for (let i = 0; i < 3; i++) {
    ld = await sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
    if (ld.ok || !/modal/i.test(ld.error || '')) break;
    olog('[批处理] PS正被弹窗/对话框占用，1秒后重试…');
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (!ld.ok) {
    try { ctx.dlog('[batch] listDocs失败 err=' + (ld.error || '')); } catch {}
    olog('[批处理] 读取文档列表失败：' + (ld.error || '桥接无响应') + '（PS未连接、或有弹窗没关）', 'err');
    return { ok: false, error: ld.error || 'listDocs失败' };
  }
  const docs = (ld.result && ld.result.docs) || [];
  try { ctx.dlog('[batch] listDocs ok docs=' + docs.length); } catch {}
  if (!docs.length) {
    olog('[批处理] PS里没有打开的文档', 'err');
    return { ok: false, error: '无文档' };
  }
  return { ok: true, docs };
}







async function runBatchForCards(modId, label, fireExpr, opts) {
  const w = ctx.cardWins[modId];
  if (!(w && !w.isDestroyed())) return { ok: false, error: label + '卡未打开' };
  const bd = await listDocsForBatch();
  if (!bd.ok) return bd;
  olog('📚 批处理开始（' + label + '）：共' + bd.docs.length + '张图 —— 跑批期间请勿操作PS', 'ok');
  let okDocs = 0, skip = 0;

  const capParams = Object.assign({ antiMode: 0, fullIfNoSel: false }, (opts && opts.capParams) || {});
  for (let i = 0; i < bd.docs.length; i++) {
    if (config.gen.batchAll !== '1') { olog('📚 批处理开关已关闭，第' + i + '张后停止'); break; }
    if (opts && opts.stopRef && opts.stopRef.stop) { olog('📚 已停止批处理（跑完了 ' + i + '/' + bd.docs.length + ' 张）'); break; }
    const d = bd.docs[i];
    const probe = await sendToPSAwait({ action: 'captureInput', params: Object.assign({}, capParams, { docId: Number(d.id) }) }, 30000).catch(() => null);
    const pc = (probe && probe.ok && probe.result) || null;
    const gate = batchDocGate(probe);
    if (!gate.run) {
      skip++;
      olog('📚 跳过「' + d.name + '」：' + gate.why + '——批处理只跑框选了区域的图，没有选区不执行', 'err');
      continue;
    }
    olog('📚 批处理 ' + (i + 1) + '/' + bd.docs.length + '：' + d.name);
    try {

      await w.webContents.executeJavaScript('window.__batchCtx = ' + JSON.stringify(pc) + '; 1');
      const r = await w.webContents.executeJavaScript(fireExpr(Number(d.id)));
      if (r && r.ok) okDocs++;
      else if (r && r.error) olog('📚 「' + d.name + '」失败：' + r.error, 'err');
    } catch (e) {
      olog('📚 「' + d.name + '」异常：' + ((e && e.message) || e), 'err');
    } finally {
      try { await w.webContents.executeJavaScript('window.__batchCtx = null; 1'); } catch {}
    }

    await new Promise((res) => setTimeout(res, (opts && opts.gap) || 700));
  }
  const tail = skip ? '，跳过' + skip + '张（无选区）' : '';
  olog('📚 批处理完成（' + label + '）：' + okDocs + '/' + bd.docs.length + ' 张图处理成功' + tail, okDocs ? 'ok' : 'err');
  return { ok: true, docs: bd.docs.length, okDocs, skipped: skip };
}







let cardBatch = null;
ipcMain.handle('batch-fire', async (_e, { modId, count, stop }) => {
  if (stop) {
    if (cardBatch) { cardBatch.stop = true; olog('📚 收到停止：当前这张跑完就不再往下跑'); }
    return { ok: true, batch: !!cardBatch, stopping: !!cardBatch };
  }
  if (config.gen.batchAll !== '1') return { ok: true, batch: false };
  if (!ARMED_LABELS[modId]) return { ok: false, error: '未知模块' };
  if (cardBatch) { cardBatch.stop = true; olog('📚 批处理进行中又按了一下 → 当前这张跑完就停'); return { ok: true, batch: true, stopping: true }; }
  let fire = null, label = '';
  if (modId === 'forge') { label = 'Forge'; fire = (id) => 'window.__fireForge && window.__fireForge(' + id + ')'; }
  else if (modId === 'comfy') { label = 'ComfyUI'; fire = (id) => 'window.__fireComfy && window.__fireComfy(' + id + ', ' + (Number(count) || 1) + ')'; }
  else return { ok: false, error: '该模块暂不支持批处理' };
  const me = cardBatch = { modId, stop: false };
  const win = ctx.cardWins[modId];
  if (win && !win.isDestroyed()) win._generationBusy = (win._generationBusy || 0) + 1;
  try { return Object.assign({}, await runBatchForCards(modId, label, fire, { stopRef: me }), { batch: true }); }
  finally {
    if (win && !win.isDestroyed()) win._generationBusy = Math.max(0, win._generationBusy - 1);
    if (cardBatch === me) cardBatch = null;
  }
});


async function generateModule(armedId, count, params) {
  if (!ARMED_LABELS[armedId]) return { ok: false, error: '未知生成模块' };
  olog('▶ 生成 · 来源[' + (ARMED_LABELS[armedId] || armedId) + ']');

  const fail = (msg) => { olog('▶ 生成没有开始：' + msg, 'err'); return { ok: false, error: msg }; };
  const w = ctx.cardWins[armedId];

  if (armedId === 'forge') {
    if (!(w && !w.isDestroyed())) return fail('Forge卡未打开');
    if (config.gen.batchAll === '1') return runBatchForCards('forge', 'Forge', (id) => 'window.__fireForge && window.__fireForge(' + id + ')');
    try {
      const r = await w.webContents.executeJavaScript('window.__fireForge && window.__fireForge()');

      return (r && r.ok === false) ? { ok: false, error: r.error || 'Forge 执行失败' } : { ok: true };
    } catch (e) {


      const why = (e && e.message) || String(e);
      try { ctx.dlog('[forge] 触发失败: ' + why); } catch (e2) {}
      return fail('Forge 卡开着，但触发失败：' + why);
    }
  }

  if (armedId === 'comfy') {
    if (!(w && !w.isDestroyed())) return fail('ComfyUI 卡未打开');
    if (config.gen.batchAll === '1') return runBatchForCards('comfy', 'ComfyUI', (id) => 'window.__fireComfy && window.__fireComfy(' + id + ', ' + Number(count) + ')');
    try { const r = await w.webContents.executeJavaScript('window.__fireComfy && window.__fireComfy(null, ' + Number(count) + ')'); return r && r.ok ? { ok: true } : { ok: false, error: (r && r.error) || 'ComfyUI 执行失败' }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
  }

  if (armedId === 'relight') {
    const rp = armedPage('relight');
    if (!rp) return fail('打光卡未打开');
    try {
      const r = await rp.exec('window.__fireRelight && window.__fireRelight()');
      return r && r.ok ? { ok: true } : { ok: false, error: (r && r.error) || '打光执行失败' };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  }

  let payload = params && typeof params === 'object' ? { ...params } : null;
  const pg = armedPage(armedId);
  if (pg && !payload) {
    try {
      payload = await Promise.race([
        pg.exec('window.__getGenPayload ? window.__getGenPayload() : null'),
        new Promise((r) => setTimeout(() => r(null), 3000)),
      ]);
    } catch {}
  }


  if (!payload && (armedId === 'fx' || armedId === 'composite')) {
    return fail((ARMED_LABELS[armedId] || armedId) + '卡没有给出提示词（' + (pg ? '当前选项没有内置词或卡片没响应' : '卡片没打开') + '），本次不生成');
  }
  if (!payload) {

    const g = config.gen || {};
    if (!(g.prompt || '').trim()) return fail('提示词为空');
    payload = {
      prompt: g.prompt, ratio: g.ratio || 'Auto', size: g.size || 'Auto',
      antiMode: g.antiMode || 0, chartOn: !!g.chartOn, refs: g.refs || [],
    };
  } else if (armedId === 'fx' || armedId === 'composite') {


    payload.fromCard = armedId;
  }
  if (!(payload.prompt || '').trim() && !['split', 'upscale'].includes(payload.runMode)) return fail('该模块提示词为空');
  const ownSettings = ctx.getGenerationSettings(armedId);
  if (armedId === 'prompt-box' && payload.runMode === 'text') return runBatch({ ...ownSettings, ...payload, refs: payload.refs || [] }, count);
  if (armedId === 'prompt-box' && ['mask', 'split', 'multi', 'upscale'].includes(payload.runMode)) {
    return runImageOperation({ ...ownSettings, ...payload, refs: payload.refs || [] }, count);
  }
  if (armedId === 'prompt-box' && payload.runMode === 'normal') payload = { ...ownSettings, ...payload };
  else Object.assign(payload, ownSettings);
  if (ctx.video && ctx.video.isVideoPayload(payload) && ownSettings.videoRes) payload.size = ownSettings.videoRes;
  if (payload.secs == null && payload.videoSecs != null) payload.secs = payload.videoSecs;



  if (!payload.fromCard && ctx.video && ctx.video.isVideoPayload(payload)) {
    if (config.gen.batchAll === '1') olog('🎬 视频模型不支持批处理：这次只跑当前文档', 'err');
    return ctx.video.run(payload);
  }




  if (config.gen.batchAll === '1') {
    const bd = await listDocsForBatch();
    if (!bd.ok) return bd;
    return runBatchAllDocs(Object.assign({}, payload), count, bd.docs);
  }

  return runBatch(payload, count);
}

ipcMain.handle('generate-module', async (_e, { id, count, params }) => {
  const w = ctx.cardWins[id] || (COMBO_PAGE[id] && ctx.cardWins.fxcombo);
  if (!w || w.isDestroyed()) return { ok: false, error: '请先打开对应卡牌' };
  w._generationBusy = (w._generationBusy || 0) + 1;
  try { return await generateModule(id, count, params); }
  finally { if (!w.isDestroyed()) w._generationBusy = Math.max(0, w._generationBusy - 1); }
});
ipcMain.handle('fire-armed', (_e, { count }) => generateModule('prompt-box', count));



function resolveGen(p) {
  const PROVIDERS = ctx.PROVIDERS;
  const prov = (p && p.provider) || config.provider || 'momo';

  const meta = (ctx.providerMeta && ctx.providerMeta(prov)) || PROVIDERS[prov] || PROVIDERS.momo;
  const pc = config.providers[prov] || {};

  const base = ((meta.fixedBase ? '' : pc.base) || meta.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  const model = (p && p.model) || pc.model || '';
  const mconf = meta.models && meta.models[model];
  let effSize = (p && p.size) || 'Auto';
  const allowedSizes = p?.imageOperation === 'split' ? splitSizes(meta.imageActions?.[model], 'layers', mconf?.sizes) : mconf?.sizes;
  if (mconf && (effSize === 'Auto' || !allowedSizes.includes(effSize))) effSize = mconf.def;
  if (p?.runMode === 'text' && !mconf) {
    const info = pc.modelInfo?.[model];
    if (info?.sizes?.length && !info.sizes.includes(effSize)) effSize = [info.def, '2K'].find(s => info.sizes.includes(s)) || info.sizes[0];
  }
  let requestModel = model;
  if (mconf && mconf.suffix && (mconf.suffixForce || model.indexOf('gemini') === -1) && effSize && effSize !== 'Auto') {
    requestModel = model + '-' + effSize.toLowerCase();
  }
  const cost = (mconf && mconf.prices && mconf.prices[effSize] != null) ? mconf.prices[effSize] : null;
  return { prov, meta, pc, base, key, model, mconf, effSize, requestModel, cost };
}




const jpegCache = new Map();
function asJpeg(buf, mime, decoded) {
  if (!decoded && /jpe?g/i.test(mime || '')) return { buf, mime: 'image/jpeg' };
  try {
    const img = decoded || nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) return { buf, mime };
    const bm = img.toBitmap();
    for (let i = 3; i < bm.length; i += 4) if (bm[i] < 255) return { buf, mime };
    return { buf: img.toJPEG(92), mime: 'image/jpeg' };
  } catch (e) { return { buf, mime }; }
}
function refAsJpeg(fp, buf, mime) {
  let key = fp;
  try { key = fp + '|' + fs.statSync(fp).mtimeMs; } catch (e) {}
  const hit = jpegCache.get(key);
  if (hit) return hit;
  const r = asJpeg(buf, mime);
  jpegCache.set(key, r);
  if (jpegCache.size > 40) jpegCache.delete(jpegCache.keys().next().value);
  return r;
}


const liveImageController = Symbol('liveImageController');
ctx.generateLiveImage = (params, controller) => generateOne({ ...params, [liveImageController]: controller });
async function generateOne(p) {
  return batchLimits.submit(p && (batchLimits.large(p.size) ? p.size : resolveGen(p).effSize), () => generateRequest(p));
}
async function generateRequest(p) {
  p[taskPhase]?.('sending');

  if (p && p.inputImage && !p.imageOperation && !p[liveImageController] && !/jpe?g/i.test(p.inputMime || 'image/jpeg')) {
    const c = asJpeg(Buffer.from(p.inputImage, 'base64'), p.inputMime);
    if (c.mime === 'image/jpeg') p = Object.assign({}, p, { inputImage: c.buf.toString('base64'), inputMime: 'image/jpeg' });
  }


  if (p && p.forge) {
    if (!ctx.forgeGenerate) return { ok: false, error: 'Forge 通道未就绪（forge.js 未加载）' };
    return ctx.forgeGenerate(Object.assign({ url: config.forge && config.forge.url }, p.forge));
  }
  const rv = resolveGen(p);
  if (!rv.base || !rv.key) return { ok: false, error: '请先配置「' + rv.meta.label + '」渠道的地址和Key' };


  if (p && p.ratio) p = Object.assign({}, p, { ratio: ratioForRoute(rv, p.ratio) });
  const kerr = ctx.keyIssue(rv.key, rv.meta.label);
  if (kerr) return { ok: false, error: kerr };
  if (!rv.model) return { ok: false, error: '请先选择模型' };
  if (rv.prov === 'google' && !rv.mconf) return { ok: false, error: '请在 Google 官方渠道重新选择生图模型' };
  if (p.imageOperation === 'multi' && p.refs?.length) {
    const limit = imageInputLimit(rv) - 1;
    if (p.refs.length > limit) return { ok: false, error: '当前模型的多图回图最多可使用 ' + limit + ' 张主选参考图' };
    try { p = { ...p, [preparedRefs]: readRefs(p, limit) }; }
    catch (e) { return { ok: false, error: e.message }; }
  }
  const refWeight = p[originalPlan] ? 0 : p[preparedRefs]?.reduce((sum, ref) => sum + 4 * Math.ceil(ref.buf.length / 3), 0) || 0;
  if (!p[originalPlan] && rv.prov === 'google' && (p.imageOperation || (p.inputImage?.length || 0) + refWeight > 18 * 1024 * 1024)) {
    try {
      const output = await requestGoogleOperation({ ...p, imageOperation: p.imageOperation || 'normal', operationRefs: readRefs(p) }, rv, tmoOf(p));
      if (p[liveImageController] && p.singleResult && p.wantDataUrl) {
        const image = output.find(({ mime }) => !/svg/i.test(mime || ''));
        return image ? saveResult(rv, image.bytes, image.mime, true) : { ok: false, error: 'Google 未返回位图预览' };
      }
      const saved = output.map(({ bytes, mime }) => saveResult(rv, bytes, mime, false));
      const files = saved.filter((x) => !/\.svg$/i.test(x.file)).map((x) => x.file);
      const svgFile = saved.find((x) => /\.svg$/i.test(x.file))?.file;
      return { ok: !!files.length, file: files[0], files, svgFile, error: files.length ? undefined : 'Google 未返回位图预览' };
    } catch (e) { return { ok: false, error: errText(e, tmoOf(p)) }; }
  }

  if (rv.mconf && rv.mconf.video) return { ok: false, error: '当前选的是视频模型「' + (rv.mconf.name || rv.model) + '」，这里需要生图模型——请在生图模式卡换一个图片模型' };

  if (isRhImage(rv)) return generateViaOpenAI(p, rv);
  const api = (rv.mconf && rv.mconf.api) || (rv.meta && rv.meta.api);
  if (api === 'grs') return generateViaGrs(p, rv);
  if (api === 'openai') return generateViaOpenAI(p, rv);
  if (api === 'agnes') return generateViaAgnes(p, rv);
  if (api === 'volc') return generateViaVolc(p, rv);
  if (api === 'evolink') return generateViaEvolink(p, rv);
  return generateViaGemini(p, rv);
}




function saveResult(rv, buf, mime, wantDataUrl) {
  const ext = /svg/i.test(mime || '') ? 'svg' : /jpe?g/i.test(mime || '') ? 'jpg' : /webp/i.test(mime || '') ? 'webp' : /gif/i.test(mime || '') ? 'gif' : 'png';
  const dir = genDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'gen_' + uniq() + '.' + ext);
  fs.writeFileSync(file, buf);



  const out = { ok: true, file };
  if (wantDataUrl) out.dataUrl = 'data:' + (mime || 'image/png') + ';base64,' + buf.toString('base64');
  return out;
}

async function fetchImage(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error('下载结果图失败 HTTP ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const ct = r.headers.get('content-type') || '';
  const mime = /^GIF8[79]a$/.test(buf.toString('ascii', 0, 6)) ? 'image/gif'
    : /jpe?g/i.test(ct) ? 'image/jpeg' : (/png/i.test(ct) ? 'image/png' : (buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : 'image/png'));
  return { buf, mime };
}


async function fetchImageOwn(url) {
  const dc = new AbortController();
  const dt = setTimeout(() => dc.abort(), 90000);
  try { return await fetchImage(url, dc.signal); }
  catch (e) { if (e && e.name === 'AbortError') throw new Error('图已生成但下载超时（90 秒）'); throw e; }
  finally { clearTimeout(dt); }
}

async function saveSeedreamLayers(rv, layers, signal) {
  if (!Array.isArray(layers) || layers.length < 2) return { ok: false, error: '渠道没有返回底图和独立前景' };
  const ordered = [...layers].sort((a, b) => a.z_index - b.z_index);
  const order = ordered.map((layer) => layer.z_index);
  if (order[0] !== 0 || order.some((z) => !Number.isInteger(z)) || new Set(order).size !== order.length) {
    return { ok: false, error: '渠道返回的图层顺序不完整' };
  }
  const files = [];
  const layerBoxes = [];
  for (const layer of ordered) {
    if (layer.error || (!layer.b64_json && !layer.url)) return { ok: false, error: '渠道返回的图层文件不完整' };
    const buf = layer.b64_json ? Buffer.from(layer.b64_json, 'base64') : (await fetchImage(layer.url, signal)).buf;
    const mime = buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : 'image/png';
    files.push(saveResult(rv, buf, mime, false).file);
    layerBoxes.push(layer.bounding_box?.absolute || null);
  }
  return { ok: true, file: files[0], files, layerBoxes };
}


const preparedRefs = Symbol('preparedRefs');
function readRefs(p, limit = 12) {
  if (p[preparedRefs]) return p[preparedRefs];
  const out = [];
  if (!Array.isArray(p.refs)) return out;
  for (const fp of p.refs.slice(0, limit)) {
    try {
      const buf = fs.readFileSync(fp);
      if (!buf.length) throw new Error('参考图文件为空');
      const ext2 = path.extname(fp).toLowerCase();
      out.push(refAsJpeg(fp, buf, (ext2 === '.jpg' || ext2 === '.jpeg') ? 'image/jpeg' : (ext2 === '.webp' ? 'image/webp' : 'image/png')));
    } catch (e) {
      if (p.runMode === 'text' || p.imageOperation === 'multi') throw new Error('读不到主选参考图「' + path.basename(String(fp)) + '」，请在参考图卡重新添加');
      try { olog('⚠️ 参考图读不到，这次没带上：' + path.basename(String(fp)) + '（可能被清理了，请在参考图卡里重新添加）', 'err'); } catch (e2) {}
    }
  }
  return out;
}
const tmoOf = (p) => {

  if (p && p.timeoutMs != null) return Number(p.timeoutMs);
  const sec = (config.gen && config.gen.genTimeout != null) ? Number(config.gen.genTimeout) : 600;
  return Math.max(30, Math.min(3600, sec)) * 1000;
};
const errText = (e, tmoMs) => (e && e.name === 'AbortError') ? '请求超时(' + Math.round(tmoMs / 1000) + '秒)' : ((e && e.message) || String(e));




async function generateViaGrs(p, rv) {
  const { pixelSize, normRatio } = require('./img-size');
  const isGpt = /^gpt-image/i.test(rv.model);
  const plan = p[originalPlan];
  const body = { model: rv.model, prompt: p.prompt, images: [], replyType: 'async' };
  if (isGpt) {
    const ratio = normRatio(p.ratio);
    const pixelRatio = ratio === 'auto' && ['2K', '4K'].includes(rv.effSize) ? '1:1' : ratio;
    body.aspectRatio = rv.mconf?.sizes?.length === 1 ? ratio : pixelSize(pixelRatio, rv.effSize);
    if (rv.mconf?.outputFormat) body.outputFormat = rv.mconf.outputFormat;
  }
  else { body.aspectRatio = normRatio(p.ratio); if (rv.effSize && rv.effSize !== 'Auto') body.imageSize = rv.effSize; }
  if (rv.model === 'nano-banana-3' && p.transparent && !p.imageOperation) {
    body.prompt += '\nReturn a PNG with a transparent background and preserve the subject’s alpha edges.';
  }
  if (p.inputImage) body.images.push('data:' + (p.inputMime || 'image/jpeg') + ';base64,' + p.inputImage);
  if (!plan) for (const r of readRefs(p)) body.images.push('data:' + r.mime + ';base64,' + r.buf.toString('base64'));
  const tmoMs = tmoOf(p);
  const ctrl = p[liveImageController] || new AbortController();
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + rv.key };
  try {
    let j = { id: p.resumeGrsTaskId };
    if (!j.id) {
      if (plan) {
        const post = () => wire.request({
          action:'submitGrs',url:rv.base+'/v1/api/generate',headers:H,body,dir:plan.dir,
          session:plan.session,items:plan.items
        },ctrl.signal,p[taskPhase]);
        let reply = await wire.submit(post,ctrl.signal,olog);
        if (!reply.ok && await plan.onInputRejected(reply)) reply = await wire.submit(post,ctrl.signal,olog);
        if (!reply.ok) return {ok:false,error:'GRS HTTP '+reply.status+' '+String(reply.detail || reply.task?.error || '').replaceAll(rv.key,'[Key]').slice(0,180)};
        j=reply.task;
      } else {
      const resp = await fetch(rv.base + '/v1/api/generate', { method: 'POST', headers: H, body: Buffer.from(JSON.stringify(body), 'utf8'), signal: ctrl.signal });
      j = await resp.json().catch(() => null);
      if (!resp.ok || !j?.id) return { ok: false, error: 'HTTP ' + resp.status + (j?.error ? ' — ' + String(j.error).slice(0, 180) : '') };
      }
      p.onGrsTask?.(j.id);
    }
    let st = j;
    let polls = 0, stall = 0;




    const hardMax = tmoMs > 0 ? Infinity : 720;
    while (st.status === 'running' || !st.status) {
      await new Promise((r) => setTimeout(r, 2500));
      if (ctrl.signal.aborted) return { ok: false, error: '请求超时(' + Math.round(tmoMs / 1000) + '秒)：GRS 任务 ' + j.id + ' 还没出图' };
      if (polls >= hardMax) return { ok: false, error: '等了 30 分钟仍未出图（GRS 任务 ' + j.id + '）' };

      const pc = new AbortController();
      const onAbort = () => pc.abort();
      ctrl.signal.addEventListener('abort', onAbort, { once: true });
      const pt = setTimeout(() => pc.abort(), 20000);
      try {
        const q = await fetch(rv.base + '/v1/api/result?id=' + encodeURIComponent(j.id), { headers: H, signal: pc.signal });
        const qj = await q.json().catch(() => null);
        if (!q.ok || !qj || typeof qj !== 'object') throw new Error('HTTP ' + q.status);
        st = qj; stall = 0;
        p.onProgress?.(st.progress);
      } catch (e) {
        if (ctrl.signal.aborted) return { ok: false, error: '请求超时(' + Math.round(tmoMs / 1000) + '秒)：GRS 任务 ' + j.id + ' 还没出图' };
        st = { status: 'running' };
        if (++stall >= 5) return { ok: false, error: '查询生成结果连续失败（任务 ' + j.id + '）' };
      } finally { clearTimeout(pt); ctrl.signal.removeEventListener('abort', onAbort); }
      if (++polls === 24) olog('⏳ GRS 任务 ' + rv.model + ' 已等 1 分钟仍在生成（' + (st.progress != null ? st.progress + '%' : '渠道未报进度') + '）…');
    }
    if (st.status === 'violation') return { ok: false, remoteFailed: true, error: '安全过滤: 渠道判定违规（' + (st.error || '') + '），建议修改提示词' };
    if (st.status !== 'succeeded') return { ok: false, remoteFailed: true, error: '生成失败: ' + (st.error || st.status || '未知') };
    const results = Array.isArray(st.results) && p.singleResult ? st.results.slice(0, 1) : st.results;
    if (!Array.isArray(results) || !results.length || results.some(r => !r?.url)) return { ok: false, error: '未返回完整图片链接' };
    const dc = new AbortController();
    const dt = setTimeout(() => dc.abort(), 90000);
    try {
      if (plan) return await wire.request({action:'download',dir:plan.dir,url:results[0].url}, dc.signal);
      const saved = [];
      for (const result of results) {
        const { buf, mime } = await fetchImage(result.url, dc.signal);
        const image = saveResult(rv, buf, mime, p.wantDataUrl && !saved.length);
        if (mime === 'image/gif') {
          image.gifFile = image.file;
          image.file = await ctx.imgwork.prepareForReturn(image.gifFile, 'png');
        }
        saved.push(image);
      }
      return saved.length === 1 ? saved[0] : { ...saved[0], files: saved.map(image => image.file) };
    } catch (e) {
      return { ok: false, error: '图已生成但下载失败（GRS 任务 ' + j.id + '）：' + errText(e, 90000) };
    } finally { clearTimeout(dt); }
  } catch (e) {
    return { ok: false, error: errText(e, tmoMs) };
  } finally { clearTimeout(timer); }
}




function isRhImage(rv) {
  return /^cus_/.test(rv.prov) && /^(rh|rhpool)$/i.test((rv.meta.label || '').trim()) && /nano[-_]?banana|gemini[a-z0-9._-]*image/i.test(rv.model)
}
async function generateViaOpenAI(p, rv) {
  const { normRatio, pixelSize } = require('./img-size');
  const fields = {model:rv.model, prompt:p.prompt, n:1};
  if (isRhImage(rv)) {
    const ratio = normRatio(p.ratio);
    if (ratio !== 'auto') fields.aspect_ratio = ratio;
    if (/^[124]k$/i.test(rv.effSize)) fields.resolution = rv.effSize.toLowerCase();
  } else fields.size = pixelSize(p.ratio, rv.effSize);
  const imgs = [];
  if (p.inputImage) imgs.push({ buf: Buffer.from(p.inputImage, 'base64'), mime: p.inputMime || 'image/jpeg' });
  imgs.push(...readRefs(p));
  const tmoMs = tmoOf(p);
  const ctrl = new AbortController();
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  try {
    let resp;
    if (!imgs.length) {
      resp = await fetch(rv.base + '/v1/images/generations', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + rv.key },
        body: Buffer.from(JSON.stringify(fields), 'utf8'), signal: ctrl.signal,
      });
    } else {
      const fd = new FormData();
      for (const [key,value] of Object.entries(fields)) fd.append(key,String(value));
      imgs.forEach((im, i) => fd.append('image[]', new Blob([im.buf], { type: im.mime }), 'img' + i + (im.mime === 'image/png' ? '.png' : '.jpg')));
      resp = await fetch(rv.base + '/v1/images/edits', { method: 'POST', headers: { 'Authorization': 'Bearer ' + rv.key }, body: fd, signal: ctrl.signal });
    }
    let j = null; try { j = await resp.json(); } catch {}
    if (!resp.ok) {
      const detail = (j && j.error && (j.error.message || j.error.type)) || (j && j.message) || '';
      return { ok: false, error: 'HTTP ' + resp.status + (detail ? ' — ' + String(detail).slice(0, 180) : '') };
    }
    const d = j && j.data && j.data[0];
    if (!d) return { ok: false, error: '未返回图片' };
    if (d.b64_json) { const buf = Buffer.from(d.b64_json, 'base64'); return saveResult(rv, buf, buf[0] === 0xff ? 'image/jpeg' : 'image/png', p.wantDataUrl); }
    if (d.url) { const { buf, mime } = await fetchImageOwn(d.url); return saveResult(rv, buf, mime, p.wantDataUrl); }
    return { ok: false, error: '未返回图片' };
  } catch (e) {
    return { ok: false, error: errText(e, tmoMs) };
  } finally { clearTimeout(timer); }
}





const { agnesRatios: AGNES_IMG_RATIOS } = require('../image-options');
const ratioVal = (r) => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(r || '')); return m ? Number(m[1]) / Number(m[2]) : 0; };
function nearestOfRatios(r, list) {
  const v = ratioVal(r);
  if (!v) return list[0];
  let best = list[0], bd = Infinity;
  for (const x of list) { const d = Math.abs(Math.log(ratioVal(x) / v)); if (d < bd) { bd = d; best = x; } }
  return best;
}
ctx.nearestOfRatios = nearestOfRatios;


const EVOLINK_UPLOAD_URL = 'https://files-api.evolink.ai/api/v1/files/upload/base64';
const EVOLINK_STREAM_UPLOAD_URL = 'https://files-api.evolink.ai/api/v1/files/upload/stream';
const EVOLINK_UPSCALE_INPUT_LIMIT = 20_000_000;


const EVOLINK_BG_MODELS = [/^gemini-nano-banana-3$/i, /^doubao-seedream-5\.5$/i];
async function prepareEvolinkUpscale(buf, mime, signal) {
  if (buf.length <= EVOLINK_UPSCALE_INPUT_LIMIT) return { buf, mime };
  let fallbackReason = '无损 WebP 仍超过 20 MB';
  try {
    const lossless = await ctx.imgwork.losslessWebpForUpload(buf, mime, EVOLINK_UPSCALE_INPUT_LIMIT, signal);
    if (lossless) {
      olog('▶ EvoLink 超分上传原尺寸无损 WebP · ' + (lossless.length / 1e6).toFixed(2) + ' MB');
      return { buf: lossless, mime: 'image/webp' };
    }
  } catch (e) {
    signal?.throwIfAborted();
    fallbackReason = '无损编码未完成：' + e.message;
  }
  const image = nativeImage.createFromBuffer(buf);
  if (image.isEmpty()) throw new Error('超分源图无法读取');
  const encoded = asJpeg(buf, mime, image);
  if (encoded.mime !== 'image/jpeg') {
    const webp = await ctx.imgwork.encodeWebpForUpload(buf, EVOLINK_UPSCALE_INPUT_LIMIT);
    if (webp.length > EVOLINK_UPSCALE_INPUT_LIMIT) throw new Error('EvoLink 超分每张输入上限 20 MB。这张透明图编码后仍超过上限，请选用体积更小的透明源图');
    olog('▶ EvoLink 超分 · ' + fallbackReason + '，回退到原尺寸带透明通道的有损 WebP');
    return { buf: webp, mime: 'image/webp' };
  }
  if (!encoded.buf.length) throw new Error('超分源图编码失败');
  if (encoded.buf.length > EVOLINK_UPSCALE_INPUT_LIMIT) {
    throw new Error('EvoLink 超分每张输入上限 20 MB。请使用相同像素尺寸、文件体积更小的图片');
  }
  olog('▶ EvoLink 超分 · ' + fallbackReason + '，回退到原尺寸 JPEG');
  return encoded;
}

async function evolinkUpload(key, buf, mime = 'image/jpeg', upscaleSignal) {
  const headers = { Authorization: 'Bearer ' + key };
  let body, uploadUrl;
  if (upscaleSignal) {
    const prepared = await prepareEvolinkUpscale(buf, mime, upscaleSignal);
    const extension = { 'image/png': 'png', 'image/webp': 'webp' }[prepared.mime] || 'jpg';
    body = new FormData();
    body.append('file', new Blob([prepared.buf], { type: prepared.mime }), 'source.' + extension);
    uploadUrl = EVOLINK_STREAM_UPLOAD_URL;
  } else {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    body = Buffer.from(JSON.stringify({ base64_data: 'data:' + mime + ';base64,' + buf.toString('base64') }), 'utf8');
    uploadUrl = EVOLINK_UPLOAD_URL;
  }
  const timeout = AbortSignal.timeout(60000);
  const resp = await fetch(uploadUrl, {
    method: 'POST', headers, body,
    signal: upscaleSignal ? AbortSignal.any([upscaleSignal, timeout]) : timeout,
  });
  let j = null; try { j = await resp.json(); } catch {}
  if (!resp.ok || (j && j.success === false)) {
    const msg = (j && (j.msg || (j.error && j.error.message))) || '';
    if (upscaleSignal && resp.status === 413) throw new Error('EvoLink 文件服务拒绝了超分源图（HTTP 413），请使用更小的文件');
    throw new Error('参考图上传失败 HTTP ' + resp.status + (msg ? ' — ' + String(msg).slice(0, 120) : ''));
  }
  const d = (j && j.data) || {};
  const url = d.file_url || d.download_url;
  if (!url) throw new Error('参考图上传没拿到链接');
  return url;
}
function evolinkRatio(ratio) {
  const r = String(ratio || 'Auto');
  if (!r || r === 'Auto') return 'auto';
  return r;
}
async function generateViaEvolink(p, rv) {
  const tmoMs = tmoOf(p);
  const ctrl = p[liveImageController] || new AbortController();
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + rv.key };
  const actions = rv.meta.imageActions?.[rv.model];
  const isLayerize = p.imageOperation === 'split' && actions?.split === 'seedream';
  const isUpscale = p.imageOperation === 'upscale' || /-upscale$/i.test(rv.model);
  const isSvg = p.imageOperation === 'svg' || /-svg$/i.test(rv.model);

  const req = async (url, opt, ms) => {
    if (ctrl.signal.aborted) throw new Error('请求已停止');
    const c = new AbortController();
    const on = () => c.abort();
    ctrl.signal.addEventListener('abort', on, { once: true });
    const t = ms ? setTimeout(() => c.abort(), ms) : null;
    try { return await fetch(url, Object.assign({}, opt, { signal: c.signal })); }
    finally { if (t) clearTimeout(t); ctrl.signal.removeEventListener('abort', on); }
  };
  const submit = async () => {
    const plan = p[originalPlan];
    const urls = plan ? await wire.upload(plan, false, rv.key, ctrl.signal) : [];
    if (!plan) {
    const input = p.inputBuffer || (p.inputImage && Buffer.from(p.inputImage, 'base64'));
    if (input) urls.push(await evolinkUpload(rv.key, input, p.inputMime, isUpscale ? ctrl.signal : undefined));
    if (p.guideFile) urls.push(await evolinkUpload(rv.key, await fs.promises.readFile(p.guideFile), 'image/png'));
    for (const r of readRefs(p)) urls.push(await evolinkUpload(rv.key, r.buf, r.mime));
    }





    const body = { model: p.imageOperation === 'upscale' ? rv.model + '-upscale' : p.imageOperation === 'svg' ? rv.model + '-svg' : rv.model };
    if (!isUpscale) body.prompt = p.prompt;
    if (!isUpscale && !isLayerize) body.size = evolinkRatio(p.ratio);
    if (rv.effSize && rv.effSize !== 'Auto') body.quality = rv.effSize;
    if (urls.length) body.image_urls = urls;
    if (isLayerize && rv.model === 'doubao-seedream-5.5-layerize') body.n = 8;
    if (!isUpscale && actions?.thinking?.includes(p.thinking)) body.model_params = { thinking_level: p.thinking };



    if (!isUpscale && !isSvg && EVOLINK_BG_MODELS.some((re) => re.test(String(rv.model || '')))) {
      body.background = ['split', 'multi'].includes(p.imageOperation) ? 'auto' : p.transparent ? 'transparent' : 'opaque';
    }
    olog('▶ EvoLink 提交 ' + rv.model + ' · ' + rv.effSize + (isLayerize ? ' · 图层拆分' : body.size ? ' · 比例 ' + body.size : ' · 只放大') + (urls.length ? ' · 参考图 ' + urls.length + ' 张' : '') + (body.background === 'transparent' ? ' · 透明底' : ''));

    const resp = await req(rv.base + '/v1/images/generations', { method: 'POST', headers: H, body: Buffer.from(JSON.stringify(body), 'utf8') });
    let j = null; try { j = await resp.json(); } catch {}
    if (!resp.ok || !j || !j.id) {
      const msg = (j && j.error && (j.error.message || j.error.code)) || (j && j.message) || '';
      if (resp.status === 402) return { ok: false, error: '余额不足（EvoLink：' + (msg || 'insufficient quota') + '）' };
      if (resp.status === 401) return { ok: false, error: 'Key 不对或已经失效（EvoLink）' };
      return { ok:false, status:resp.status, detail:String(msg), retryMs:Number(resp.headers?.get?.('retry-after'))*1000, error: 'HTTP ' + resp.status + (msg ? ' — ' + String(msg).slice(0, 180) : '') };
    }
    return { ok: true, state: j };
  };
  try {
    let tid = p.resumeEvolinkTaskId, st = { status: 'pending' };
    if (!tid) {
      const submitted = p[originalPlan] ? await wire.submit(submit,ctrl.signal,olog) : await submit();
      if (!submitted.ok) return submitted;
      p[taskPhase]?.('waiting');
      st = submitted.state;
      tid = st.id;
      if (p.onEvolinkTask) p.onEvolinkTask(tid);
    }
    let polls = 0, stall = 0;
    while (st.status === 'pending' || st.status === 'processing' || !st.status) {
      await new Promise((r) => setTimeout(r, 2500));
      if (ctrl.signal.aborted) return { ok: false, error: '请求超时(' + Math.round(tmoMs / 1000) + '秒)：EvoLink 任务 ' + tid + ' 还没出图' };
      if (polls >= 720) return { ok: false, error: '等了 30 分钟仍未出图（EvoLink 任务 ' + tid + '）' };
      try {
        const q = await req(rv.base + '/v1/tasks/' + encodeURIComponent(tid), { headers: H }, 20000);
        const qj = await q.json().catch(() => null);
        if (!q.ok || !qj || typeof qj !== 'object') throw new Error('HTTP ' + q.status);
        st = qj; stall = 0;
        p.onProgress?.(st.progress);
      } catch (e) {
        if (ctrl.signal.aborted) return { ok: false, error: '请求超时(' + Math.round(tmoMs / 1000) + '秒)：EvoLink 任务 ' + tid + ' 还没出图' };
        if (++stall >= 5) return { ok: false, error: '查询生成结果连续失败（EvoLink 任务 ' + tid + '）' };
      }
      if (++polls === 24) olog('⏳ EvoLink 任务 ' + rv.model + ' 已等 1 分钟仍在生成（' + (st.progress != null ? st.progress + '%' : '渠道未报进度') + '）…');
    }
    if (st.status !== 'completed') {
      const em = (st.error && (st.error.message || st.error.code)) || st.status || '未知';
      return { ok: false, remoteFailed: ['failed', 'cancelled', 'canceled'].includes(st.status), error: '生成失败: ' + String(em).slice(0, 180) };
    }
    if (isLayerize) return await saveSeedreamLayers(rv, st.result_data, ctrl.signal);
    const list = [];
    if (Array.isArray(st.results)) for (const u of st.results) if (typeof u === 'string') list.push(u);
    if (!list.length && Array.isArray(st.result_data)) for (const d of st.result_data) if (d && (d.url || d.image_url)) list.push(d.url || d.image_url);

    const bitmaps = list.filter((u) => /\.(png|jpe?g|webp)(\?|#|$)/i.test(u));
    const use = p.singleResult ? bitmaps.slice(0, 1) : bitmaps;
    if (!use.length) return { ok: false, error: list.length ? '这个模型返回的是 SVG（不是位图），当前不能贴回' : '未返回图片' };

    const files = [];
    let svgFile;
    if (isSvg && p.imageOperation === 'svg') {
      const url = list.find((u) => /\.svg(\?|#|$)/i.test(u));
      if (url) {
        const svg = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!svg.ok) throw new Error('SVG 下载失败 HTTP ' + svg.status);
        svgFile = saveResult(rv, Buffer.from(await svg.arrayBuffer()), 'image/svg+xml', false).file;
      }
    }
    let firstDataUrl = null, transferTimes;
    for (const u of use) {
      const dc = new AbortController(); const dt = setTimeout(() => dc.abort(), 90000);
      try {
        if (p[originalPlan]) {
          const result = await wire.request({action:'download',url:u,dir:genDir()},dc.signal);
          files.push(result.file);transferTimes=result.transferTimes;
          continue;
        }
        const { buf, mime } = await fetchImage(u, dc.signal);
        const s = saveResult(rv, buf, mime, !!p.wantDataUrl);
        if (s.ok) { files.push(s.file); if (!firstDataUrl && s.dataUrl) firstDataUrl = s.dataUrl; }
      } catch (e) {
        if (!files.length || p.imageOperation === 'multi') return { ok: false, error: '图已生成但下载失败（EvoLink 任务 ' + tid + '）：' + errText(e, 90000) };
      } finally { clearTimeout(dt); }
    }
    if (!files.length) return { ok: false, error: '未返回图片' };
    const out = { ok: true, file: files[0], files, svgFile, transferTimes };
    if (firstDataUrl) out.dataUrl = firstDataUrl;
    return out;
  } catch (e) {
    return { ok: false, error: errText(e, tmoMs) };
  } finally { clearTimeout(timer); }
}

async function generateViaAgnes(p, rv) {
  const imgs = [];
  if (p.inputImage) imgs.push('data:' + (p.inputMime || 'image/jpeg') + ';base64,' + p.inputImage);
  for (const r of readRefs(p)) imgs.push('data:' + r.mime + ';base64,' + r.buf.toString('base64'));
  const body = { model: rv.model, prompt: p.prompt, size: rv.effSize && rv.effSize !== 'Auto' ? rv.effSize : '2K', ratio: nearestOfRatios(p.ratio, AGNES_IMG_RATIOS) };
  if (imgs.length) body.extra_body = { image: imgs, response_format: 'b64_json' };
  else body.return_base64 = true;
  const tmoMs = tmoOf(p);
  const ctrl = new AbortController();
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  try {
    const resp = await fetch(rv.base + '/v1/images/generations', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + rv.key },
      body: Buffer.from(JSON.stringify(body), 'utf8'), signal: ctrl.signal,
    });
    let j = null; try { j = await resp.json(); } catch {}
    if (!resp.ok) {
      const detail = (j && j.error && (j.error.message || j.error.type || (typeof j.error === 'string' ? j.error : ''))) || (j && j.message) || '';
      return { ok: false, error: 'HTTP ' + resp.status + (detail ? ' — ' + String(detail).slice(0, 180) : '') };
    }
    const d = j && j.data && j.data[0];
    if (!d) return { ok: false, error: '未返回图片' };
    if (d.b64_json) { const buf = Buffer.from(d.b64_json, 'base64'); return saveResult(rv, buf, buf[0] === 0xff ? 'image/jpeg' : 'image/png', p.wantDataUrl); }
    if (d.url) { const { buf, mime } = await fetchImageOwn(d.url); return saveResult(rv, buf, mime, p.wantDataUrl); }
    return { ok: false, error: '未返回图片' };
  } catch (e) {
    return { ok: false, error: errText(e, tmoMs) };
  } finally { clearTimeout(timer); }
}





async function generateViaVolc(p, rv) {
  const { BASE_V3, volcSize, volcErr } = require('./volc');
  const mc = rv.mconf || {};
  const imgs = [];
  if (p.inputImage) imgs.push('data:' + (p.inputMime || 'image/jpeg') + ';base64,' + p.inputImage);
  for (const r of readRefs(p)) imgs.push('data:' + r.mime + ';base64,' + r.buf.toString('base64'));
  const split = p.imageOperation === 'split' && rv.meta.imageActions?.[rv.model]?.split === 'seedream';
  const body = { model: rv.model, prompt: p.prompt, size: split ? rv.effSize : volcSize(p.ratio, rv.effSize, mc.px), response_format: 'b64_json', watermark: false };
  if (imgs.length) { const use = imgs.slice(0, mc.maxRefs || 10); body.image = use.length === 1 ? use[0] : use; }
  if (mc.seq) body.sequential_image_generation = 'disabled';
  if (split) {
    body.layer_decomposition = true;
    body.output_format = 'png';
    if (rv.model === 'doubao-seedream-5-5-261028') body.layer_decomposition_options = { max_images: 8 };
  }
  const tmoMs = tmoOf(p);
  const ctrl = new AbortController();
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  try {
    const resp = await fetch(rv.base + BASE_V3 + '/images/generations', {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + rv.key },
      body: Buffer.from(JSON.stringify(body), 'utf8'), signal: ctrl.signal,
    });
    let j = null; try { j = await resp.json(); } catch {}
    if (!resp.ok || (j && j.error && !(j.data && j.data.length))) return { ok: false, error: volcErr(j, resp.status).text };
    if (split) return await saveSeedreamLayers(rv, j?.data, ctrl.signal);
    const d = j && j.data && j.data[0];
    if (!d) return { ok: false, error: '未返回图片' };
    if (d.error) return { ok: false, error: volcErr({ error: d.error }, resp.status).text };
    if (d.b64_json) { const buf = Buffer.from(d.b64_json, 'base64'); return saveResult(rv, buf, buf[0] === 0xff ? 'image/jpeg' : 'image/png', p.wantDataUrl); }
    if (d.url) { const { buf, mime } = await fetchImageOwn(d.url); return saveResult(rv, buf, mime, p.wantDataUrl); }
    return { ok: false, error: '未返回图片' };
  } catch (e) {
    return { ok: false, error: errText(e, tmoMs) };
  } finally { clearTimeout(timer); }
}


async function generateViaGemini(p, rv) {
  const base = rv.base, key = rv.key;
  const official = rv.prov === 'google';
  const split = ['split', 'multi'].includes(p.imageOperation);

  const generationConfig = { responseModalities: ['IMAGE', 'TEXT'] };
  if (!official && !split && !p[liveImageController]) Object.assign(generationConfig, { temperature: 0.8, topP: 0.95, maxOutputTokens: 8192 });
  const imageConfig = {};



  if (rv.effSize && rv.effSize !== 'Auto' && !(rv.mconf && rv.mconf.noSizeParam)) imageConfig.imageSize = rv.effSize;


  if (p.ratio && p.ratio !== 'Auto') imageConfig.aspectRatio = ({ '2.35:1': '21:9', '1:2.35': '9:16' })[p.ratio] || p.ratio;


  if (!official && imageConfig.imageSize === '8K' && !imageConfig.aspectRatio) imageConfig.aspectRatio = '1:1';
  if (official && rv.mconf.transparent) imageConfig.background = p.transparent ? 'TRANSPARENT' : 'OPAQUE';
  if (official && rv.meta.imageActions?.[rv.model]?.thinking?.includes(p.thinking)) {
    generationConfig.thinkingConfig = { thinkingLevel: p.thinking === 'min' ? 'MINIMAL' : p.thinking.toUpperCase() };
  }
  if (Object.keys(imageConfig).length) generationConfig.imageConfig = imageConfig;


  const parts = [{ text: p.prompt }];
  if (p.inputImage) {
    parts.push({ inlineData: { mimeType: p.inputMime || 'image/jpeg', data: p.inputImage } });
  }
  const maxRefs = official ? rv.mconf.maxRefs - (p.inputImage ? 1 : 0) : 12;
  const plan = p[originalPlan];
  if (!plan) for (const ref of readRefs(p, maxRefs)) {
    parts.push({ inlineData: { mimeType: ref.mime, data: ref.buf.toString('base64') } });
  }
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig,
  };

  const ctrl = p[liveImageController] || new AbortController();


  const tmoMs = tmoOf(p);
  const timer = tmoMs > 0 ? setTimeout(() => ctrl.abort(), tmoMs) : null;
  let sentBytes = 0, receivedHeaders = false;
  const post = async () => {
    const requestModel = split ? encodeURIComponent(rv.requestModel) : rv.requestModel;
    const url = `${base}/v1beta/models/${requestModel}:generateContent`;
    if (plan) {
      const officialFiles = official ? await wire.upload(plan, true, key, ctrl.signal) : [];
      const transferNote = plan.note;
      const result = await wire.request({
        url,dir:plan.dir,session:plan.session,items:official?[]:plan.items,official,wireLimit:plan.wireLimit,
        body:{generationConfig,contents:[{role:'user',parts:[...parts,...officialFiles]}]},
        headers:{'Content-Type':'application/json; charset=utf-8',...(official?{'x-goog-api-key':key}:{Authorization:'Bearer '+key})}
      },ctrl.signal,p[taskPhase]);
      result.transferNote = transferNote;
      sentBytes = result.bytes;
      receivedHeaders = true;
      return result;
    }
    const requestBody = Buffer.from(JSON.stringify(body), 'utf8');
    sentBytes = requestBody.length;
    receivedHeaders = false;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...(official ? { 'x-goog-api-key': key } : { 'Authorization': 'Bearer ' + key }) },
      redirect: official ? 'error' : 'follow',


      body: requestBody,
      signal: ctrl.signal,
    });
    receivedHeaders = true;
    if (!resp.ok) {
      let detail = '';
      try {
        const j = await resp.json();
        detail = (j.error && (j.error.message || j.error.type)) || j.message || '';
      } catch {}
      return { ok: false, status: resp.status, detail, data: null };
    }
    return { ok: true, status: resp.status, detail: '', data: await resp.json() };
  };
  try {
    const dispatch = () => plan ? wire.submit(post,ctrl.signal,olog) : post();
    let got = await dispatch();

    if (plan && !got.ok && await plan.onInputRejected(got)) got=await dispatch();


    if (!official && !p[liveImageController] && !got.ok && got.status === 400 && /maxOutputTokens|max_output_tokens/i.test(got.detail || '')) {
      delete generationConfig.maxOutputTokens;
      olog('⚠ 该模型不认 maxOutputTokens，已去掉它重发一次（' + String(got.detail).slice(0, 80) + '）', 'err');
      got = await post();
    }
    if (!got.ok) {
      const detail = got.detail ? got.detail.replaceAll(key, '[Key]') : got.detail;
      return { ok: false, error: `HTTP ${got.status}${detail ? ' — ' + String(detail).slice(0, 180) : ''}` };
    }
    if (plan) return got;
    const data = got.data;

    if (data.promptFeedback && data.promptFeedback.blockReason) {
      return { ok: false, error: '安全过滤(输入): ' + data.promptFeedback.blockReason + '，建议修改提示词' };
    }
    const cand = data.candidates && data.candidates[0];


    if (cand && /^(SAFETY|IMAGE_SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|IMAGE_PROHIBITED_CONTENT)$/.test(String(cand.finishReason || ''))) {
      return { ok: false, error: '安全过滤(输出): 生成被拦截（' + cand.finishReason + '），建议修改提示词' };
    }

    const partsAll = split ? (data.candidates || []).flatMap((c) => c.content?.parts || []) : cand?.content?.parts || [];
    const imgs = partsAll.filter((x) => x && (!(official || split) || !x.thought))
      .map((x) => x.inlineData || x.inline_data).filter((x) => x?.data);
    if (!imgs.length) {
      const txtPart = partsAll.find((x) => x && x.text && (!official || !x.thought));
      const txt = txtPart ? txtPart.text : '';
      return { ok: false, error: '未返回图片' + (txt ? '；模型回复: ' + txt.slice(0, 150) : '') };
    }

    const outs = (p.singleResult ? imgs.slice(0, 1) : imgs).map((part) => saveResult(rv, Buffer.from(part.data, 'base64'), part.mimeType || part.mime_type || 'image/png', p.wantDataUrl));
    if (outs.length === 1) return outs[0];
    return {
      ok: true,
      file: outs[0].file,
      dataUrl: outs[0].dataUrl,
      files: outs.map((o) => o.file),
      dataUrls: outs.map((o) => o.dataUrl),
    };
  } catch (e) {
    if (plan && e.message?.includes(key)) return {ok:false,error:e.message.replaceAll(key,'[Key]')};
    const code = e.cause?.code || e.code;
    if (e.message === 'fetch failed' || ['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE'].includes(code)) {
      receivedHeaders ||= !!e.receivedHeaders;
      ctx.dlog('[生图连接] ' + rv.meta.label + ' ' + rv.requestModel + ' · 计划请求体 ' + (sentBytes || e.plannedBytes || 0) + ' 字节 · ' + (receivedHeaders ? '收到响应头' : '未收到响应头') + ' · ' + (code || e.name));
      if (['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE'].includes(code)) {
        return { ok: false, error: rv.meta.label + (receivedHeaders ? ' 回图连接中断，响应未收完整' : ' 连接中断，未收到生成接口的响应') + '。可先核对渠道记录再决定是否重试' };
      }
    }
    return { ok: false, error: e.name === 'AbortError' ? '请求超时(' + Math.round(tmoMs / 1000) + '秒)' : (e.message || String(e)) };
  } finally {
    clearTimeout(timer);
  }
}





const trackInputs = new Map();
ipcMain.handle('ai-generate', async (_e, p) => {
  const tr = p && p.track;
  const args = Object.assign({ wantDataUrl: true }, p);
  delete args.track;
  if (!tr) return generateOne(args);
  const batchId = tr.batchId || ctx.genBatchId();
  let inputFile = trackInputs.get(batchId) || null;
  if (!inputFile && p.inputImage) {
    try {
      const dir = ctx.genDir();
      fs.mkdirSync(dir, { recursive: true });
      inputFile = path.join(dir, 'input_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg');
      fs.writeFileSync(inputFile, Buffer.from(p.inputImage, 'base64'));
      trackInputs.set(batchId, inputFile);
      if (trackInputs.size > 20) trackInputs.delete(trackInputs.keys().next().value);
    } catch (e) { inputFile = null; }
  }
  const task = ctx.genTaskAdd({
    batchId, prompt: '', tag: String(tr.tag || ''), kind: String(tr.kind || ''), inputFile, hasInput: !!inputFile, noPlace: true,

    provider: args.provider || config.provider || '', model: args.model || ((config.providers && config.providers[args.provider || config.provider] || {}).model) || '',
    size: args.size || '', ratio: args.ratio || '',
  });
  try {
    const r = await generateOne(args);
    ctx.genTaskUpdate(task, r && r.ok ? { status: 'done', file: r.file, gifFile: r.gifFile }
      : { status: /安全过滤|截断|SAFETY|RECITATION/.test((r && r.error) || '') ? 'blocked' : 'error', error: (r && r.error) || '生成失败' });
    return r;
  } catch (e) {
    ctx.genTaskUpdate(task, { status: 'error', error: e.message || String(e) });
    throw e;
  }
});
ctx.generateOne = generateOne;



const genTasks = [];
let genSeq = 0;
let batchSeq = 0;



const THUMB_W = 256;
function thumbOf(file) {
  if (!file) return null;
  try {
    const out = file.replace(/\.[a-z0-9]+$/i, '') + '.thumb.jpg';
    if (fs.existsSync(out)) return out;
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return null;
    const sz = img.getSize();
    const w = Math.min(THUMB_W, sz.width);
    const small = sz.width > w ? img.resize({ width: w, quality: 'good' }) : img;
    fs.writeFileSync(out, small.toJPEG(82));
    return out;
  } catch (e) { return null; }
}





const uploadEdgeNow = () => uploadEdge(require('./upload-precision').edge(config.gen) || config.gen.uploadEdge);
const PST = require('./prestretch');

const MC = require('./model-canvas');
const canvasFor = (rvb, ratio) => MC.get(rvb.prov, rvb.model, rvb.effSize, ratio);
function preStretch(b64, ratio, canvas, edge = uploadEdgeNow()) {
  try { return PST.preStretch(b64, ratio, edge, canvas); } catch (e) { return null; }
}
const canvasNote = (st) => (st && st.canvas ? '，按模型实际画布 ' + st.canvas[0] + '×' + st.canvas[1] : '');
function stretchNote(st, ratio) {
  return '↔ 预拉伸：选区截图 ' + st.w + '×' + st.h + ' → ' + (st.axis === 'w' ? '宽' : '高') + '拉长 ' + st.pct + '% 成 ' + st.tw + '×' + st.th + '（' + ratio + canvasNote(st) + '）发出；回图缩回选区比例'
    + (st.pct > 15 ? '。⚠拉伸超过 15%：选区比例和要出的比例差太多，模型看到的人物会明显变胖/变瘦' : '');
}

function canvasLearn(rvb, ratio, sz, prefix) {
  if (!sz || !rvb) return;
  try {
    if (MC.learn(rvb.prov, rvb.model, rvb.effSize, ratio, sz.width, sz.height)) {
      olog(prefix + '📐 记下：' + (rvb.mconf ? rvb.mconf.name : rvb.model) + ' ' + (rvb.effSize || '') + ' 的 ' + ratio + ' 实际出图 ' + sz.width + '×' + sz.height + '，下次预拉伸按这个比例拉（模型不用再自己裁边）');
    }
  } catch (e) {}
}
function finishStretch(file, st, prefix) {
  if (!st || !file) return file;
  try { return PST.finishStretch(file, st); }
  catch (e) {
    olog(prefix + '↔ 预拉伸回图缩回失败（' + ((e && e.message) || e) + '），按原图贴回（贴回时逐轴拉满选区，比例照样对）', 'err');
    return file;
  }
}




const MID_W = 1600;
function midOf(file) {
  if (!file) return null;
  try {
    const out = file.replace(/\.[a-z0-9]+$/i, '') + '.mid.jpg';
    if (fs.existsSync(out)) return out;
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return null;
    const sz = img.getSize();
    const w = Math.min(MID_W, sz.width);
    const small = sz.width > w ? img.resize({ width: w, quality: 'good' }) : img;
    fs.writeFileSync(out, small.toJPEG(85));
    return out;
  } catch (e) { return null; }
}

function previewsOf(file) {
  if (!file) return { thumb: null, mid: null };
  const thumbOut = file.replace(/\.[a-z0-9]+$/i, '') + '.thumb.jpg';
  const midOut = file.replace(/\.[a-z0-9]+$/i, '') + '.mid.jpg';
  try {
    if (fs.existsSync(thumbOut) && fs.existsSync(midOut)) return { thumb: thumbOut, mid: midOut };
    const img = nativeImage.createFromPath(file);
    if (img.isEmpty()) return { thumb: null, mid: null };
    const sz = img.getSize();
    if (!fs.existsSync(thumbOut)) { const w = Math.min(THUMB_W, sz.width); fs.writeFileSync(thumbOut, (sz.width > w ? img.resize({ width: w, quality: 'good' }) : img).toJPEG(82)); }
    if (!fs.existsSync(midOut)) { const w = Math.min(MID_W, sz.width); fs.writeFileSync(midOut, (sz.width > w ? img.resize({ width: w, quality: 'good' }) : img).toJPEG(85)); }
    return { thumb: thumbOut, mid: midOut };
  } catch (e) { return { thumb: fs.existsSync(thumbOut) ? thumbOut : null, mid: fs.existsSync(midOut) ? midOut : null }; }
}



let bcTimer = null;



function stampTaskEnds() {
  const now = Date.now();
  for (const t of genTasks) {
    if (t.status === 'running') { if (!t.live) t.live = 1; }
    else { delete t.phase; if (t.live && !t.endTs) t.endTs = now; }
  }
}
function broadcastTasks() {
  if (bcTimer) return;
  bcTimer = setTimeout(() => {
    bcTimer = null;
    for (const task of genTasks) {
      if (!task.file || !ctx.imgwork?.warningsFor) continue;
      if (!task._corrInfo && !task.correction && (task.kind === 'forge' || task.kind === 'comfy')) {
        const report = ctx.imgwork.reportFor?.(task.file);
        if (report) task.correction = report;
      }
      if (task._corrInfo) continue;
      const warnings = ctx.imgwork.warningsFor(task.file);
      if (warnings.length) task.warnings = [...new Set([...(task.warnings || []), ...warnings])];
    }
    stampTaskEnds();
    broadcast('gen-tasks', genTasks);
    try { if (ctx.viewerSync) ctx.viewerSync(); } catch (e) {}
    scheduleTasksSave();
  }, 120);
}




const TASKS_FILE = 'gen_tasks.json';
const tasksPath = () => path.join(genDir(), TASKS_FILE);
let tasksSaveTimer = null;
function scheduleTasksSave() {
  clearTimeout(tasksSaveTimer);
  tasksSaveTimer = setTimeout(writeTasksNow, 600);
}
function writeTasksNow() {
  ensureTasksLoaded();
  clearTimeout(tasksSaveTimer); tasksSaveTimer = null;
  try {
    const dir = genDir();
    fs.mkdirSync(dir, { recursive: true });

    const body = JSON.stringify({ v: 1, seq: genSeq, batchSeq, tasks: genTasks });
    const p = tasksPath(), tmp = p + '.tmp';
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, p);
  } catch (e) { try { ctx.dlog('[tasks] 写盘失败 ' + (e && e.message)); } catch {} }
}

let tasksLoaded = false;
function ensureTasksLoaded() {
  if (tasksLoaded) return;
  tasksLoaded = true;
  loadTasks();
}
function loadTasks() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(tasksPath(), 'utf8')); } catch (e) { return; }
  if (!saved || !Array.isArray(saved.tasks)) return;
  let kept = 0, dropped = 0, orphanRun = 0;
  for (const t of saved.tasks) {
    if (!t || !t.id) continue;
    if (t.corrPending) {
      const key = t.corrPending.previous ?? 'ac';
      t.noAlign = !key.includes('a'); t.noCalib = !key.includes('c');
      t.forceAlign=key.includes('A'); t.forceCalib=key.includes('C');
      delete t.corrPending;
    }
    if (t.status === 'running') { t.status = 'error'; t.error = '上次退出时未完成'; delete t.phase; orphanRun++; }
    if (!t.endTs) delete t.live;
    if (t.file && !fs.existsSync(t.file)) { dropped++; continue; }
    if (t.thumb && !fs.existsSync(t.thumb)) t.thumb = null;
    if (t.mid && !fs.existsSync(t.mid)) t.mid = null;
    if (t.inputThumb && !fs.existsSync(t.inputThumb)) t.inputThumb = null;
    if (t.inputFile && !fs.existsSync(t.inputFile)) t.inputFile = null;
    if (!t.file && t.status !== 'error' && t.status !== 'blocked') { dropped++; continue; }
    genTasks.push(t);
    kept++;
  }

  genSeq = Math.max(genSeq, Number(saved.seq) || 0);
  batchSeq = Math.max(batchSeq, Number(saved.batchSeq) || 0);
  try { ctx.dlog('[tasks] 回读 ' + kept + ' 条' + (dropped ? '，剔除 ' + dropped + ' 条（文件已不在）' : '') + (orphanRun ? '，' + orphanRun + ' 条上次未完成已标失败' : '')); } catch {}
  if (dropped || orphanRun) scheduleTasksSave();
}

ctx.tasksFileMoveTo = (newDir) => {
  try {
    writeTasksNow();
    const src = tasksPath();
    if (!fs.existsSync(src)) return;
    fs.mkdirSync(newDir, { recursive: true });
    fs.copyFileSync(src, path.join(newDir, TASKS_FILE));
    try { fs.unlinkSync(src); } catch {}
  } catch (e) { try { ctx.dlog('[tasks] 搬索引失败 ' + (e && e.message)); } catch {} }
};






function autoCleanDays() {
  const d = Number(config.gen && config.gen.autoCleanDays) || 0;
  if (!d) return 0;
  return Math.max(1, Math.min(365, Math.floor(d)));
}



async function runAutoClean(why) {
  const days = autoCleanDays();
  if (!days) return { ok: true, days: 0, deleted: 0 };
  const dir = genDir();
  const cutoff = Date.now() - days * 86400000;
  let deleted = 0, bytes = 0;
  const gone = new Set();


  const inUse = new Set();
  const addUse = (v) => {


    if (typeof v === 'string') { const s = v.replace(/^ps:/i, ''); if (s) inUse.add(path.resolve(s).toLowerCase()); }
    else if (Array.isArray(v)) v.forEach(addUse);
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => addUse(v[k]));
  };
  try { addUse(config.gen && config.gen.refs); } catch {}
  try { addUse(config.gen && config.gen.refsBackup); } catch {}
  try { addUse(config.comfy && config.comfy.params); } catch {}
  for (const file of imageOperations.liveFiles(genTasks)) addUse(file);
  try {
    const names = await fs.promises.readdir(dir);
    let n = 0;
    for (const f of names) {
      if (why === '机测' && !f.startsWith('gen_smokeclean_')) continue;
      if (!CACHE_OWN.test(f) || f === TASKS_FILE) continue;
      const p = path.join(dir, f);
      if (inUse.has(path.resolve(p).toLowerCase())) continue;
      let st = null;
      try { st = await fs.promises.stat(p); } catch { continue; }
      if (st.isDirectory() || st.mtimeMs > cutoff) continue;
      try { await fs.promises.unlink(p); deleted++; bytes += st.size; gone.add(p.toLowerCase()); } catch {}
      if (++n % 50 === 0) await new Promise((r) => setImmediate(r));
    }
  } catch (e) { return { ok: false, error: e && e.message }; }

  if (gone.size) {
    for (let i = genTasks.length - 1; i >= 0; i--) {
      const t = genTasks[i];
      if (t.file && gone.has(String(t.file).toLowerCase())) { genTasks.splice(i, 1); continue; }
      if (t.thumb && gone.has(String(t.thumb).toLowerCase())) t.thumb = null;
      if (t.mid && gone.has(String(t.mid).toLowerCase())) t.mid = null;
      if (t.inputFile && gone.has(String(t.inputFile).toLowerCase())) t.inputFile = null;
      if (t.inputThumb && gone.has(String(t.inputThumb).toLowerCase())) t.inputThumb = null;
    }
    broadcastTasks();
  }
  const mb = (bytes / 1048576).toFixed(1);
  try { ctx.dlog('[tasks] 自动清理(' + why + ') ' + days + '天：删 ' + deleted + ' 个 ' + mb + 'MB（含已贴回）'); } catch {}
  if (deleted) olog('🧹 自动清理：删除 ' + days + ' 天前的缓存图 ' + deleted + ' 个（' + mb + ' MB）');
  return { ok: true, days, deleted, spared: 0, bytes };
}
ipcMain.handle('auto-clean-now', () => runAutoClean('手动'));

app.whenReady().then(() => {
  setTimeout(() => {
    ensureTasksLoaded();
    runAutoClean('开机').catch(() => {});
    broadcastTasks();
    setInterval(() => { runAutoClean('每日').catch(() => {}); }, 86400000);
  }, 1500);
});
app.on('before-quit', () => { try { writeTasksNow(); } catch (e) {} });
ctx.flushTasks = writeTasksNow;
ipcMain.handle('get-progress-tasks', e => require('./task-feed').subscribe(ctx,e.sender));
ipcMain.handle('get-gen-tasks', e => require('./task-feed').snapshot(ctx,e.sender,ctx.getGenTasks()));
ipcMain.handle('return-text-batch', require('./text-return'));
ctx.getGenTasks = () => { ensureTasksLoaded(); return genTasks; };
ctx.midOf = midOf;

if (TEST_MODE) {
  ipcMain.handle('viewer-test-seed', (_e, p) => {
    const file = p && p.file;
    if (!file || !fs.existsSync(file)) return { ok: false, error: '文件不存在' };
    const pv = previewsOf(file);
    const t = ctx.genTaskAdd({ batchId: (p && p.batchId) || null, status: (p && p.status) || 'done', file, thumb: pv.thumb, mid: pv.mid, prompt: (p && p.prompt) || 'smoke', hasInput: false, brief: (p && p.brief) || '', noPlace: !!(p && p.brief), tag: (p && p.tag) || '', kind: (p && p.kind) || '' });
    if (p && Number(p.backTs) > 0) t.backTs = Number(p.backTs);
    return { ok: true, id: t.id, mid: pv.mid, thumb: pv.thumb };
  });

  ipcMain.handle('tasks-test', (_e, op) => {
    if (op === 'flush') { writeTasksNow(); return { ok: true, path: tasksPath() }; }
    if (op === 'reload') { writeTasksNow(); genTasks.length = 0; loadTasks(); broadcastTasks(); return { ok: true, count: genTasks.length, ids: genTasks.map((t) => t.id) }; }
    if (op === 'clean') return runAutoClean('机测');
    if (op === 'path') return { ok: true, path: tasksPath(), dir: genDir() };
    return { ok: false, error: '未知 op' };
  });

  ipcMain.handle('test-inject-tasks', (_e, tasks) => { genTasks.unshift(...tasks); broadcastTasks(); return tasks.map((t) => t.id); });
  ipcMain.handle('test-update-task', (_e, { id, updates }) => { const t = genTasks.find((x) => x.id === id); if (t) Object.assign(t, updates); broadcastTasks(); return !!t; });
  ipcMain.handle('test-remove-tasks', (_e, ids) => {
    for (const id of ids) { const i = genTasks.findIndex((x) => x.id === id); if (i >= 0) genTasks.splice(i, 1); }
    broadcastTasks();
    return true;
  });
}

ctx.genBatchId = () => { ensureTasksLoaded(); return 'b' + (++batchSeq); };
ctx.genTaskAdd = (fields) => {
  ensureTasksLoaded();
  const t = Object.assign({
    id: 'g' + (++genSeq), batchId: null, status: 'running',
    prompt: '', file: null, thumb: null, error: null, docId: null, selection: null,
    inputFile: null, inputThumb: null, antiMode: 0, hasInput: true, ts: Date.now(),
  }, fields || {});
  if (t.inputFile && !t.inputThumb) t.inputThumb = thumbOf(t.inputFile);
  genTasks.unshift(t);
  broadcastTasks();
  return t;
};
ctx.genTaskUpdate = (t, patch) => {
  Object.assign(t, patch);
  if (patch && patch.file) { const pv = previewsOf(patch.file); t.thumb = pv.thumb; t.mid = pv.mid; if (!patch.backTs) t.backTs = Date.now(); }
  broadcastTasks();
};

ipcMain.on('task-action', (_e, { id, action }) => {
  const t = genTasks.find((x) => x.id === id);
  if (!t) return;
  if (action === 'placed' || action === 'deleted') { t.status = action; broadcastTasks(); }
  else if (action === 'restore') { t.status = 'done'; broadcastTasks(); }
  else if (action === 'remove') {
    const i = genTasks.indexOf(t);
    if (i >= 0) genTasks.splice(i, 1);
    t.noPlace = true;
    broadcastTasks();
  }
  else if (action === 'remove-batch') {

    let running = 0;
    for (let i = genTasks.length - 1; i >= 0; i--) {
      if (genTasks[i].batchId && genTasks[i].batchId === t.batchId) {
        if (genTasks[i].status === 'running') running++;
        genTasks[i].noPlace = true;
        genTasks.splice(i, 1);
      }
    }
    if (running) olog('🗑 已删除进行中的批次（' + running + ' 张还在跑）：本批完成后不再自动贴回PS', 'info');
    broadcastTasks();
  }
});



const { selectionFor } = require('./return-correction');
const corrections = require('./task-corrections')(ctx);
ctx.waitForCorrections = corrections.settle;
ctx.correctGenTask = corrections.first;
ipcMain.handle('gen-corr', corrections.change);



function snapPromptControls(params) {
  if (!params || params.fromCard) return;
  const src = String(params.prompt || '');
  if (!/@param:|【填空:/.test(src)) return;
  const ctl = (ctx.promptCtl && ctx.promptCtl.getFor) ? ctx.promptCtl.getFor(src) : ((config.gen && config.gen.ctl) || {});
  const pick = (o) => { const r = {}; for (const [k, v] of Object.entries(o || {})) if (src.includes(k)) r[k] = v; return r; };
  params.promptSrc = src;
  params.ctlSnap = { params: pick(ctl.params), blanks: pick(ctl.blanks) };
}

function applyPromptControls(text, opts) {
  const src0 = String(text || '');
  const ctl = (ctx.promptCtl && ctx.promptCtl.getFor) ? ctx.promptCtl.getFor(src0) : ((config.gen && config.gen.ctl) || {});
  const pv = ctl.params || {}, bv = ctl.blanks || {};
  let out = src0;



  const fromCard = !!(opts && opts.fromCard);
  if (!fromCard) {
    out = out.replace(/(@param:([^"\s:]+?)"\s*:\s*)([-\d.]+)/g, (m, pre, name) =>
      (pv[name] != null && !/_(desc|label|note|range)$/.test(name)) ? (pre + (Math.round(pv[name] * 100) / 100)) : m);
  }

  out = out.replace(/【填空:([^=】]+?)(?:=([^】]*))?】/g, (m, name, def) =>
    (!fromCard && bv[name] != null) ? bv[name] : (def || ''));
  return out;
}
ctx.applyPromptControls = applyPromptControls;


const { effRatio, uploadEdge, snapToRatio, GEMINI_RATIOS } = require('./eff-ratio');
const { ratiosFor, splitSizes, supportsTextImage, textRatios, imageInputLimit } = require('../image-options');
const routeActions = rv => rv.meta.imageActions?.[rv.model];
ctx.effRatio = effRatio;




function ratioForRoute(rvb, ratio) {
  try {
    const api = rvb && rvb.mconf && rvb.mconf.api;
    if (routeActions(rvb)?.wideRatios) return snapToRatio(ratio, ratiosFor(routeActions(rvb)));
    if (!api) return snapToRatio(ratio, GEMINI_RATIOS);
    return ratio;
  } catch (e) { return ratio; }
}

function ratioWarn(file, ratio, tag, nativeSize = false, knownSize) {
  try {
    const [ra, rb] = String(ratio || '').split(':').map(Number);
    if (!(ra > 0 && rb > 0)) return null;
    const sz = knownSize || nativeImage.createFromPath(file).getSize();
    if (sz.width && sz.height && Math.abs(Math.log((sz.width / sz.height) / (ra / rb))) > 0.12) {
      olog('⚠ ' + (tag || '') + '渠道未按请求比例出图（要' + ratio + '，回' + sz.width + 'x' + sz.height + (nativeSize ? '），保留原始尺寸' : '）——贴回会被拉伸变形，建议换模型/渠道'), 'err');
    }
    return sz;
  } catch { return null; }
}








ctx.genStretchIn = (p, imageB64, prefix) => {
  prefix = prefix || '';
  const rvb = resolveGen(p || {});
  const asked = (p && p.ratio) || 'Auto';
  const ratio = ratioForRoute(rvb, asked);
  if (ratio !== asked) olog(prefix + '📐 比例 ' + asked + ' 这条渠道不认，就近改成 ' + ratio + ' 再发');
  const plan = { rvb, ratio, st: null, image: imageB64 || null, mime: null };
  if (config.gen.preStretch !== false && imageB64 && ratio && ratio !== 'Auto') {
    const ps = preStretch(imageB64, ratio, canvasFor(rvb, ratio));
    if (ps) {
      plan.st = ps.st; plan.image = ps.image; plan.mime = ps.mime;
      olog(prefix + stretchNote(ps.st, ratio), ps.st.pct > 15 ? 'err' : undefined);
    }
  }
  return plan;
};
ctx.genStretchOut = (file, plan, prefix) => {
  if (!file || !plan) return file;
  prefix = prefix || '';
  canvasLearn(plan.rvb, plan.ratio, ratioWarn(file, plan.ratio, prefix), prefix);
  return finishStretch(file, plan.st, prefix);
};





async function placeWithRetry(action, params, timeoutMs) {
  let pr = null;
  const sent = params && Array.isArray(params.paths) ? params.paths.length : (params && params.path ? 1 : 0);

  const origFiles = params && Array.isArray(params.paths) ? params.paths.slice() : (params && params.path ? [params.path] : []);
  for (let k = 1; k <= 3; k++) {
    pr = await sendToPSAwait({ action, params }, timeoutMs);
    if (pr.ok) {



      const r = pr.result || {};
      const placed = typeof r.placed === 'number' ? r.placed : null;
      if (r.ok === false || (sent && placed !== null && placed < sent)) {
        return { ok: false, error: (placed !== null && sent ? '只贴上 ' + placed + '/' + sent + ' 张' : '贴回没成功') + (r.error ? '：' + r.error : ''), result: r, partial: placed };
      }
      recordPlacedLayers(origFiles, r, params && params.docId);

      try { if (ctx.onPlaced) ctx.onPlaced({ files: origFiles, result: r, docId: (r && r.docId != null) ? r.docId : (params && params.docId), learned: (params && params.learned) || null, selection: (params && params.selection) || null }); } catch (e) {}
      return pr;
    }

    if (/未连接|未启动|已断开|已关闭|找不到|超时|expired/.test(pr.error || '')) return pr;
    if (k < 3) {
      olog('⬇ 回图失败（第' + k + '次）：' + (pr.error || '') + ' · 2.5秒后重试（PS 有对话框开着/正在变换会导致此错，请先关掉）', 'err');
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
  return pr;
}
ctx.placeWithRetry = placeWithRetry;



function recordPlacedLayers(files, result, docId) {
  const ids = result && Array.isArray(result.layerIds) ? result.layerIds : null;
  if (!ids) return;
  const doc = result.docId != null ? result.docId : (docId != null ? docId : null);
  let n = 0;
  files.forEach((f, i) => {
    if (ids[i] == null) return;
    for (const t of genTasks) if (t.file === f) { t.layerId = ids[i]; t.layerDoc = doc; n++; }
  });
  if (n) broadcastTasks();
}
ctx.recordPlacedLayers = recordPlacedLayers;

const openingTextResults = new Map();
const placingTextResults = new Set();
ctx.placeTextResults = async function (tasks) {
  const pending = tasks.filter(t => t.kind === 'text' && t.textReturn === 'canvas' && t.docId && t.file
    && t.status === 'done' && !t.noPlace && !placingTextResults.has(t.id));
  if (!pending.length) return { ok: true };
  pending.forEach(t => placingTextResults.add(t.id));
  try {
    const groups = new Map();
    for (const task of pending) {
      const bounds = task.transparentOutput && task.outputWidth && task.outputHeight
        ? imageOperations.placedBounds(task.file, { width: task.outputWidth, height: task.outputHeight }, task.selection) : task.selection;
      const area = bounds || task.selection;
      const key = JSON.stringify([task.docId, area]);
      if (!groups.has(key)) groups.set(key, { tasks: [], area });
      groups.get(key).tasks.push(task);
    }
    for (const { tasks: group, area } of groups.values()) {
      const result = await placeWithRetry('placeBatch', { paths: group.map(t => t.file), docId: group[0].docId, selection: area, group: true }, 0);
      group.forEach((t, i) => {
        if (t.status === 'done' && (result.ok || result.result?.layerIds?.[i] != null)) ctx.genTaskUpdate(t, { status: 'placed' });
      });
      if (!result.ok) return result;
    }
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { pending.forEach(t => placingTextResults.delete(t.id)); }
};
ctx.openTextResult = function (task) {
  if (openingTextResults.has(task.id)) return openingTextResults.get(task.id);
  const opening = require('./agent-ps').openFile({ path: task.gifFile || task.file }).then(result => {
    if (result.ok && task.status === 'done' && task.textReturn !== 'canvas') ctx.genTaskUpdate(task, { status: 'placed' });
    return result;
  }).finally(() => openingTextResults.delete(task.id));
  openingTextResults.set(task.id, opening);
  return opening;
};

async function finishOriginal(task,params,r,textOnly,prefix){
  const source = r.file;
  task.rawFile = source;
  task.originalFile = source;
  const local=Date.now();
  task.transferTimes={...r.transferTimes,roundTrip:local-task.ts};
  task.transferNote = r.transferNote || params[originalPlan].note;
  try {
    const pv=await large.review(source);
    task.outputWidth=pv.width; task.outputHeight=pv.height;
    task.originalHash=pv.sha256;
    task.thumb=pv.thumb; task.mid=pv.mid;
    const rv=resolveGen(params);
    const pixels=ratioWarn(source,params.ratio,prefix,true,pv);
    if(!textOnly)canvasLearn(rv,params.ratio,pixels,prefix);
    olog(prefix+'原始回图 '+pv.width+'×'+pv.height+' · '+(pv.bytes/1e6).toFixed(2)+' MB');
    if(!textOnly)r.file=await corrections.first(task,prefix);
    if(r.file!==source){
      const base=r.file.replace(/\.\w+$/,'');
      if(fs.existsSync(base+'.thumb.jpg')&&fs.existsSync(base+'.mid.jpg')){
        task.thumb=base+'.thumb.jpg';task.mid=base+'.mid.jpg';
      }else{
        const edited=await large.review(r.file);task.thumb=edited.thumb;task.mid=edited.mid;
      }
    }
    task.alphaBox=params.transparent?(ctx.imgwork?.alphaBoxFor?.(r.file) || pv.box || null):null;
    task.file=r.file;task.status='done';task.backTs=Date.now();
    task.transferTimes.local=task.backTs-local;
    ctx.dlog?.('[原图传输] '+task.id+' ms '+JSON.stringify(task.transferTimes));
  }catch(e){
    task.file=source;task.error='已保存渠道返回文件，图片处理失败 · '+e.message;task.status='error';
    olog(task.error,'err');
  }
}


const taskPhase = Symbol('taskPhase');
function prepareBatch(params, rv, n, textFields = null) {
  const batchId = ctx.genBatchId();
  const tasks = [];
  function add() {
    const task = {
      id: 'g' + (++genSeq), batchId, status: 'running', live: 1, ts: Date.now(),
      phase: textFields ? 'prepare' : 'preview',
      prompt: params.prompt, promptSrc: params.promptSrc || null, ctl: params.ctlSnap || null,
      file: null, rawFile: null, error: null, docId: null, selection: null,
      inputFile: null, inputThumb: null, antiMode: Number(params.antiMode) || 0,
      provider: rv.prov || '', model: rv.model || '', size: rv.effSize || '',
      ratio: params.ratio || '', thinking: params.thinking || '',
      hasInput: !textFields, ...textFields,
      noAlign: config.gen.autoAlignOn === false, noCalib: config.gen.autoCalOn === false,
    };
    tasks.push(task);
    genTasks.unshift(task);
    return task;
  }
  for (let i=0;i<n;i++) add();
  function show() {
    broadcast('gen-tasks', genTasks);
    scheduleTasksSave();
  }
  show();
  function update(fields) {
    for (const t of tasks) Object.assign(t, fields);
    if (tasks.some(t=>!t.noPlace)) show();
  }
  async function preview(ps) {
    if (!ps?.selection || !ps.image || !tasks.some(t=>!t.noPlace)) return;


    const dir=genDir(), file=path.join(dir, 'input_' + uniq() + '.quick.jpg');
    try {
      await fs.promises.mkdir(dir, {recursive:true});
      await fs.promises.writeFile(file, Buffer.from(ps.image,'base64'), {flag:'wx'});
    } catch { return; }
    const tmp=tasks[0]?.quickInput && tasks[0].inputThumb;
    update({docId:ps.docId, selection:ps.selection, inputFile:null, inputThumb:file, quickInput:true, phase:'capture'});
    if (tmp) fs.promises.unlink(tmp).catch(()=>{});
  }
  function ready(ps) {
    const tmp=tasks[0]?.quickInput && tasks[0].inputThumb;
    const inputThumb=ps?.inputThumb || tmp || null;
    update({phase:'prepare', ...(ps ? {
      docId:ps.docId, selection:ps.selection, inputFile:ps.inputFile || null,
      inputThumb, quickInput:!!tmp && tmp===inputThumb
    } : {})});
    if (tmp && tmp !== inputThumb) fs.promises.unlink(tmp).catch(()=>{});
  }
  function fail(error) {
    for (const t of tasks) {
      if (t.status!=='running') continue;
      t.status='error';
      t.error=error;
      delete t.phase;
    }
    stampTaskEnds();
    show();
    return {ok:false,error,done:0,fail:0,total:n};
  }
  return {batchId,tasks,preview,ready,fail,update,add,show};
}

async function previewLegacy(options, pending) {
  try {
    const reply = await sendToPSAwait({action:'captureInput',params:{...options,antiMode:0,maxEdge:448}},10000);
    if (!reply?.ok || !reply.result?.selection) return;
    if (reply.result.docId) options.docId = reply.result.docId;
    await pending.preview(reply.result);
  } catch {}
}

async function submitTask(task, params) {
  const report = phase => {
    if (!task.noPlace && task.status === 'running' && task.phase !== phase) {
      task.phase = phase;
      broadcastTasks();
    }
  };
  const result = await generateOne({ ...params, [taskPhase]:report }).catch(e=>({ok:false,error:e.message}));
  if (result.ok) report('processing');
  return result;
}

async function runBatch(params, count, forceDocId, {requireSelection=false}={}) {
  if (['mask', 'split', 'multi', 'upscale'].includes(params.runMode)) return runImageOperation(params, count);
  const rvb = resolveGen(params);
  const largeMode = large.modeFor(rvb,config.gen);
  const textOnly = params.runMode === 'text';
  const firstReference = textOnly && params.refs?.[0];
  let textTarget = null;
  if (textOnly) {
    if (!supportsTextImage(rvb.model, rvb.mconf, rvb.prov)) return { ok: false, error: '当前模型不支持文生图' };
    const { provider, model, prompt, thinking, transparent } = params;
    if (!String(prompt || '').trim()) return { ok: false, error: '请填写文生图提示词' };
    if (params.textReturn === 'canvas') {
      try {
        const reply = await sendToPSAwait({ action: 'docState', params: {} }, 10000);
        const d = reply.result;
        if (!reply.ok || !d?.docId || !(d.width > 0 && d.height > 0)) throw new Error(d?.error || reply.error || '没有打开的 PS 文档');
        textTarget = { docId: d.docId, selection: d.selection || { left: 0, top: 0, right: d.width, bottom: d.height } };
      } catch (e) { return { ok: false, error: '贴回当前画布需要已打开的 PS 文档：' + e.message }; }
    }
    const refLimit = imageInputLimit(rvb);
    if (params.refs?.length > refLimit) return { ok: false, error: '当前模型的文生图最多可使用 ' + refLimit + ' 张主选参考图' };
    let references;
    try { references = largeMode ? params.refs || [] : readRefs(params, refLimit); }
    catch (e) { return { ok: false, error: e.message }; }
    const ratios = textRatios(rvb.model, routeActions(rvb));
    const ratio = ratios.includes(params.ratio) ? params.ratio : '1:1';
    params = { runMode: 'text', provider, model, prompt, ratio, size: rvb.effSize, thinking, transparent, [preparedRefs]: references, ...(largeMode ? {refs:references} : {}) };
  }
  const total = batchLimits.countFor(rvb.effSize, count);
  if (total < count) olog('本次按 ' + rvb.effSize + ' 上限提交 ' + total + ' 张');
  snapPromptControls(params);
  params.prompt = applyPromptControls(params.prompt, { fromCard: params.fromCard });



  const legacyEdge = uploadEdgeNow();
  const precision = largeMode ? require('./upload-precision').edge(config.gen) : 0;
  const pending = prepareBatch(params, rvb, total, textOnly ? {
    kind:'text', textReturn: textTarget ? 'canvas' : 'new',
    referenceCount:params[preparedRefs].length, transparentOutput:!!params.transparent,...textTarget
  } : null);
  const { batchId, tasks:batchTasks } = pending;
  if (firstReference) {
    const target=path.join(genDir(),'input_'+uniq()+'.quick.jpg');


    fs.promises.mkdir(path.dirname(target),{recursive:true})
      .then(()=>large.withWorker(run=>run('quickReference',{file:firstReference,target})))
      .then(()=>{
        if(!batchTasks.some(t=>t.status==='running' && !t.noPlace)) return fs.promises.unlink(target);
        for(const t of batchTasks) t.inputThumb=target;
        pending.show();
      }).catch(()=>fs.promises.unlink(target).catch(()=>{}));
  }
  let psCtx = null;
  const antiMode = Number(params.antiMode) || 0;
  try {


  const CHART_PROMPT = '\n(注意:图像最底部有一条彩色校准色卡条,它是色彩测量工具。请在输出图像中严格原样保留这条色卡:每个色块的颜色、位置、边界都不得修改、模糊、移除或美化)';
  const chartOn = !!params.chartOn;


  let chartStamped = false;
  const dropChart = async (docId) => { if (!chartStamped) return; try { await ctx.settleChartIfOn(docId || forceDocId || null); } catch (e) {} };
  if (chartOn) {
    const st = await sendToPSAwait({ action: 'chartStamp', params: {} }, 60000);


    const stFail = st.ok && st.result && st.result.ok === false;
    if (st.ok && !stFail) {
      params.prompt = (params.prompt || '') + CHART_PROMPT;
      chartStamped = true;
      olog('[色卡] 已贴卡并附加保护提示词');


    } else {
      olog('[色卡] 贴卡失败(' + (st.error || (st.result && st.result.error) || '') + ')，本批按普通模式跑', 'err');
    }
  }
  if (antiMode > 0) olog('[抗截断] 模式' + antiMode + '（' + (antiMode === 1 ? '翻转' : antiMode === 2 ? '色相' : '色相+翻转') + '）已启用');


  if (!textOnly) {
    if (ctx.bridgeVer() > 0 && ctx.curBridgeVer && ctx.bridgeVer() < ctx.curBridgeVer) {
      olog('⚠️ PS里的来福插件是旧版(v' + ctx.bridgeVer() + '→v' + ctx.curBridgeVer + ')，本批按旧行为执行——重启一次PS完成更新', 'err');
    }
    if (ctx.warnIfBridgeDown) ctx.warnIfBridgeDown('生图');
    let capErr = '';
    try {

      const grabOptions={antiMode,fullIfNoSel:!requireSelection && !!config.gen.noSelFull,docId:forceDocId||undefined,transparent:params.transparent};
      if (!largeMode) await previewLegacy(grabOptions, pending);
      const cap=largeMode ? {ok:true,result:await large.take(ctx,genDir(),grabOptions,largeMode,{edge:precision,preview:pending.preview})}
        : await sendToPSAwait({action:'captureInput',params:{...grabOptions,maxEdge:legacyEdge}},30000);
      if (cap.ok && cap.result) psCtx = cap.result;
      else capErr = cap.error || '采集无返回';
      try {
        fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [batch] capture: ok=' + cap.ok
          + ' err=' + (cap.error || '') + ' sel=' + !!(cap.result && cap.result.selection)
          + ' img=' + !!(cap.result && cap.result.image)
          + ' note=' + ((cap.result && cap.result.note) || '') + ' 桥接版本=' + ctx.bridgeVer() + '\n');
      } catch {}
    } catch (e) { capErr = (e && e.message) || String(e); }

    if (!psCtx && capErr) {
      const stale = ctx.bridgeVer() > 0 && ctx.curBridgeVer && ctx.bridgeVer() < ctx.curBridgeVer;
      olog('[中止] 读取选区失败：' + capErr + (stale ? '（PS里的插件是旧版 v' + ctx.bridgeVer() + '，请完全退出并重启一次PS）' : ''), 'err');
      await dropChart();
      return pending.fail('读取选区失败：' + capErr);
    }
    if (psCtx && psCtx.selection && !psCtx.image && !psCtx.inputFile) {
      olog('[中止] 检测到选区但截图失败' + (psCtx.note ? '：' + psCtx.note : ''), 'err');
      await dropChart(psCtx.docId);
      return pending.fail('选区截图失败');
    }

    if (!psCtx || !psCtx.selection) {
      if (config.gen.noSelFull) olog('[中止] 无选区且全图捕获未生效——PS里的来福插件是旧版（v' + ctx.bridgeVer() + '，需 v25+），请完全退出并重启一次PS完成更新', 'err');
      else olog('[中止] 没有选区——请先在PS里框选生成区域（设置里可开启"无选区默认跑全图"）', 'err');
      await dropChart(psCtx && psCtx.docId);
      return pending.fail('没有选区');
    }
  }

  if (psCtx && psCtx.profile && !/sRGB/i.test(psCtx.profile)) {
    if (psCtx.srgb) olog('🎨 文档色彩空间「' + psCtx.profile + '」：截图已转成 sRGB 发给 AI，回图标记 sRGB、由 PS 自动转回本空间');
    else olog('🎨 文档色彩空间「' + psCtx.profile + '」：这台 PS 没能把截图转成 sRGB，按原色彩空间发送（广色域文档颜色可能偏淡）', 'err');
  }
  if (psCtx && psCtx.image) {
    if (params.transparent && ctx.bridgeVer() >= 81) {
      try { psCtx.image = await imageOperations.captureRgbaInput(psCtx, legacyEdge, antiMode); psCtx.mime = 'image/png'; }
      catch (e) { await dropChart(psCtx.docId); return pending.fail('透明 PNG 取图失败：' + e.message); }
    }
    params.inputImage = psCtx.image;
    params.inputMime = psCtx.mime || 'image/jpeg';

    try {
      const dir = genDir();
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'input_' + uniq() + (psCtx.mime === 'image/png' ? '.png' : '.jpg'));
      fs.writeFileSync(f, Buffer.from(psCtx.image, 'base64'));
      psCtx.inputFile = f;
      psCtx.inputThumb = thumbOf(f);
    } catch {}
  }

  if (psCtx) pending.ready(psCtx);
  let done = 0, fail = 0;
  const ratioIn = params.ratio || 'Auto';
  const isFull = !!(psCtx && psCtx.selection && psCtx.fullMode);
  params.ratio = effRatio(params.ratio, psCtx && psCtx.selection, isFull, ratiosFor(routeActions(rvb)));

  const ratioEff = params.ratio;
  params.ratio = ratioForRoute(rvb, params.ratio);
  if (params.ratio !== ratioEff) olog('📐 当前模型使用最接近 ' + ratioEff + ' 的比例 ' + params.ratio);

  if (largeMode) {
    try { params[originalPlan] = await large.plan(ctx,rvb,psCtx,params,genDir(),largeMode,total,precision); }
    catch(e){await dropChart(psCtx?.docId);olog('原图传输准备失败 · '+e.message,'err');return pending.fail(e.message);}
  }
  let stretch = null;

  if (config.gen.preStretch !== false && !params.transparent && psCtx && psCtx.image) {
    const ps = preStretch(psCtx.image, params.ratio, canvasFor(rvb, params.ratio), legacyEdge);
    if (ps) { stretch = ps.st; params.inputImage = ps.image; params.inputMime = ps.mime; }
  }
  const ratioNote = ratioIn === params.ratio ? params.ratio
    : ratioIn + '→' + params.ratio + (isFull ? '(无选区·跟原图)' : '(跟选区)');
  olog('▶ 批次开始 [' + rvb.meta.label + ' / ' + (rvb.mconf ? rvb.mconf.name : rvb.model) + ' / ' + rvb.effSize + '] ×' + total
    + (isFull ? ' · 无选区跑全图' : psCtx && psCtx.selection ? ' · 带选区输入' : params[preparedRefs]?.length ? ' · 文生图（参考图 ' + params[preparedRefs].length + ' 张）' : ' · 纯文生图') + ' · 比例 ' + ratioNote);
  if (stretch) olog(stretchNote(stretch, params.ratio), stretch.pct > 15 ? 'err' : undefined);
  if (psCtx && psCtx.image) { try { const s = nativeImage.createFromBuffer(Buffer.from(params.inputImage || psCtx.image, 'base64')).getSize(); olog('📤 上传 ' + s.width + '×' + s.height + ' · ' + (Buffer.byteLength(params.inputImage || psCtx.image, 'base64') / 1048576).toFixed(2) + 'MB（上传分辨率上限 ' + legacyEdge + '）'); } catch (e) {} }
  if (isFull && ratioIn !== 'Auto' && ratioIn !== params.ratio) {
    olog('📐 无选区跑全图：比例按原图 ' + params.ratio + '（卡上选的 ' + ratioIn + ' 本次不生效——比例与画布不符会把出图拉伸变形）');
  }


  const queue = batchTasks.filter(t=>!t.noPlace);
  pending.update({
    ratio:params.ratio || '', phase:'queued',
    ...(largeMode ? {transferMode:largeMode, transferNote:params[originalPlan].note, inputProxy:psCtx?.proxy} : {})
  });
  const worker = async () => {
    while (queue.length) {
      const task = queue.shift();
      if (task.noPlace) continue;
      const r = await submitTask(task, { ...params, singleResult:true });
      if (r.ok && largeMode){
        await finishOriginal(task,params,r,textOnly,'');
        if(task.status==='done')done++;else fail++;
      } else if (r.ok) {
        if (r.gifFile) task.gifFile = r.gifFile;
        const pixels = ratioWarn(r.file, params.ratio, '', textOnly);
        if (!textOnly) canvasLearn(rvb, params.ratio, pixels, '');
        if (textOnly && pixels) { task.outputWidth = pixels.width; task.outputHeight = pixels.height; }
        r.file = finishStretch(r.file, stretch, '');
        task.rawFile = r.file;
        if (!textOnly) r.file = await corrections.first(task, '');
        task.alphaBox = (params.transparent && ctx.imgwork && ctx.imgwork.alphaBoxFor) ? ctx.imgwork.alphaBoxFor(r.file) : null;


        if (!textOnly && !params.transparent && ctx.imgwork && config.gen.toSmartObject !== false) ctx.imgwork.prepareForReturn(r.file, ctx.imgwork.returnFormat());
        task.status = 'done'; task.file = r.file; task.backTs = Date.now(); { const pv = previewsOf(r.file); task.thumb = pv.thumb; task.mid = pv.mid; } done++;
        olog('✓ 第' + (done + fail) + '张完成 (' + done + '/' + total + ')');
      } else {
        task.status = /安全过滤|截断|SAFETY|RECITATION/.test(r.error || '') ? 'blocked' : 'error';
        task.error = ctx.humanizeErr(r.error);
        fail++;
        olog('✗ ' + (task.status === 'blocked' ? '截断' : '失败') + ': ' + (r.error || '').slice(0, 120), 'err');
      }
      broadcastTasks();
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(4, total) }, worker)); }
  finally { await params[originalPlan]?.dispose(); }





  await corrections.settle(batchId);
  const held = batchTasks.some((t) => t.holdPlace);
  const doneTasks = batchTasks.filter((t) => t.status === 'done' && t.file && !t.noPlace && !t.holdPlace);
  if (batchTasks.some((t) => t.noPlace) && !doneTasks.length && !held) olog('🗑 本批已被删除，跳过自动贴回', 'info');
  if (held) {
    const left = batchTasks.filter((t) => t.status === 'done' && t.file && t.holdPlace).length;
    olog('⏩ 本批已提前贴回过' + (left ? '：后完成的 ' + left + ' 张留在进度卡，点图可手动贴回' : '，无需再自动贴回'));
  }

  if (!textOnly && config.gen.autoReturn === false && doneTasks.length) olog('⬇ 自动回传已关闭：本批 ' + doneTasks.length + ' 张已生成未贴回——进度卡点图可手动贴回；生图进度卡右上角的自动回传钮可重新打开', 'err');
  let placedOk = false;
  let placeError = '';
  if (textOnly) {
    if (doneTasks.length && config.gen.autoReturn === false) {
      olog('自动回传已关闭，文生图已保留。点提示词卡或生图进度卡的「回传」即可送到 PS。');
    }
    if (textTarget && config.gen.autoReturn !== false && doneTasks.length) {
      const result = await ctx.placeTextResults(doneTasks);
      if (!result.ok) olog('文生图已保留在进度卡，贴回失败：' + result.error, 'err');
    } else if (!textTarget && config.gen.autoReturn !== false && ctx.psConnected?.()) {
      for (const task of doneTasks) {
        if (task.status !== 'done' || task.noPlace || !genTasks.includes(task)) continue;
        const result = await ctx.openTextResult(task);
        if (!result.ok) { olog('文生图已保留在进度卡，PS 打开失败：' + result.error, 'err'); break; }
      }
    }
  } else if (config.gen.autoReturn !== false && doneTasks.length) {
    placingBatches.add(batchId);





    const boxedTasks = doneTasks.filter((t) => t.alphaBox);
    const plainTasks = doneTasks.filter((t) => !t.alphaBox);
    const parts = [];
    try {
      if (plainTasks.length || !boxedTasks.length) {
        parts.push(await placeWithRetry('placeBatch', {
          paths: (plainTasks.length ? plainTasks : doneTasks).map((t) => t.file),
          docId: psCtx ? psCtx.docId : null,
          selection: psCtx ? psCtx.selection : null,
          antiMode,
          group: true,
        }, 0));
      }
      for (const t of boxedTasks) {
        parts.push(await placeWithRetry('placeBatch', {
          paths: [t.file],
          docId: psCtx ? psCtx.docId : null,
          selection: selectionFor(t),
          antiMode,
          group: true,
        }, 0));
      }
    } finally { placingBatches.delete(batchId); }
    const pr = parts.length === 1 ? parts[0] : {
      ok: parts.every((x) => x && x.ok),
      error: parts.filter((x) => !(x && x.ok)).map((x) => (x && x.error) || '贴回没成功').join('；'),
      partial: parts.reduce((n, x) => n + ((x && x.partial) || 0), 0),
      result: { note: parts.map((x) => x && x.result && x.result.note).filter(Boolean).join('；') },
    };
    if (requireSelection && pr.result?.placed === 0) { pr.ok=false; pr.error=pr.result.note || 'Photoshop 没有贴回图层'; }
    if (!pr.ok) placeError = pr.error || '贴回失败';
    if (pr.ok) {
      doneTasks.forEach((t) => { t.status = 'placed'; });
      broadcastTasks();
      placedOk = true;
    } else if (pr.partial > 0) {
      placedOk = true;
    }
    const note = pr.result && pr.result.note;
    olog((pr.ok ? '⬇ 统一回图 ' + doneTasks.length + '张 完成' : '⬇ 统一回图失败: ' + (pr.error || '') + '（图已保留在进度卡，点图可手动贴回）') + (note ? ' · ' + note : ''), pr.ok ? 'ok' : 'err');
  }




  if (placedOk || held) await ctx.settleChartIfOn(psCtx ? psCtx.docId : null, batchTasks);
  else if (chartStamped && !doneTasks.length) await dropChart(psCtx ? psCtx.docId : null);



  let costTotal = null;
  if (rvb.cost != null) {
    costTotal = Math.round(rvb.cost * total * 100) / 100;
  }
  broadcast('billing', { provider: rvb.prov, cost: costTotal, currency: rvb.meta.currency, done, fail });

  return { ok: true, done, fail, total, placed:placedOk, placeError };
  } catch (err) {

    if (batchTasks.some(t=>t.status==='running')) pending.fail(err.message);
    throw err;
  }
}
ipcMain.handle('ai-generate-batch', (_e, { params, count }) => runBatch(params, count));

async function runImageOperation(params, count) {
  snapPromptControls(params);
  const prompt = String(applyPromptControls(String(params.prompt || ''), { fromCard: params.fromCard }) || '').trim();
  return imageOperations.run({ ...params, prompt }, count);
}

const placingBatches = new Set();
ctx.placingBatches = placingBatches;
async function earlyPlace(key, dry) {
  await corrections.settle(key);
  const tasks = genTasks.filter((t) => (t.batchId || t.id) === key);
  if (!tasks.length) { olog('⏩ 提前贴回：这批任务已不在进度卡里', 'err'); return { ok: false, error: '这批任务已不在进度卡里' }; }
  if (tasks[0].kind === 'text') return { ok: false, error: '文生图可按原尺寸打开' };
  if (placingBatches.has(key)) { olog('⏩ 这批正在贴回中，稍等再点', 'err'); return { ok: false, error: '这批正在贴回中' }; }
  const ready = tasks.filter((t) => t.status === 'done' && t.file && !t.noPlace);
  if (!ready.length) { olog('⏩ 提前贴回：这批还没有生成好的图', 'err'); return { ok: false, error: '这批还没有生成好的图' }; }
  const running = tasks.filter((t) => t.status === 'running').length;

  tasks.forEach((t) => { t.holdPlace = true; });
  broadcastTasks();
  if (dry) return { ok: true, dry: true, placed: 0, ready: ready.length, running, paths: ready.map((t) => t.file) };
  placingBatches.add(key);
  try {
    if (imageOperations.isTask(ready[0])) {
      let placed = 0, lastError;
      for (const t of ready) {
        const r = await imageOperations.place(t);
        if (r.ok) placed++;
        else lastError = r.error;
      }
      return { ok: placed > 0, error: placed ? undefined : lastError, placed, ready: ready.length, running };
    }

    const byDoc = new Map();
    for (const t of ready) { const k = String(t.docId || ''); if (!byDoc.has(k)) byDoc.set(k, []); byDoc.get(k).push(t); }
    let placed = 0, lastErr = '', notes = [];
    for (const g of byDoc.values()) {

      const pr = (g[0].kind === 'relight' && ctx.relightPlaceLayers)
        ? await ctx.relightPlaceLayers(g.map((t) => t.file), { docId: g[0].docId || null, selection: g[0].selection || null }, g[0].blend, g[0].opacity)
        : await placeWithRetry('placeBatch', { paths: g.map((t) => t.file), docId: g[0].docId || null, selection: g[0].selection || null, antiMode: g[0].antiMode || 0, group: true }, 0);
      if (pr.ok) { g.forEach((t) => { t.status = 'placed'; }); placed += g.length; broadcastTasks(); }
      else lastErr = pr.error || '';
      const note = pr.result && pr.result.note;
      if (note) { notes.push(note); try { ctx.dlog('[early-place] ' + note); } catch (e) {} }
    }
    const tail = (running ? ' · 本批剩余 ' + running + ' 张完成后不再自动贴回，进度卡点图可手动贴' : '') + (notes.length ? ' · ' + notes.join(' / ') : '');
    if (placed === ready.length) olog('⏩ 提前贴回 ' + placed + ' 张 完成' + tail, 'ok');
    else olog('⏩ 提前贴回：' + placed + '/' + ready.length + ' 张贴回，失败：' + lastErr + '（没贴上的仍在进度卡，点图可手动贴回）' + tail, 'err');





    if (placed > 0) {
      const docs = [];
      for (const t of ready) { const k = String(t.docId || ''); if (docs.indexOf(k) < 0) docs.push(k); }
      for (const k of docs) await ctx.settleChartIfOn(k || null, byDoc.get(k) || []);
    }
    return { ok: placed > 0, error: placed > 0 ? undefined : lastErr, placed, ready: ready.length, running };
  } finally { placingBatches.delete(key); }
}
ipcMain.handle('early-place', (_e, p) => earlyPlace(p && p.batchId, !!(p && p.dry && TEST_MODE)));




async function runBatchAllDocs(params, count, docs) {
  const limit8 = batchLimits.large(resolveGen(params).effSize);
  const perDoc = batchLimits.countFor(limit8 ? '8K' : '', count);
  if (limit8 && docs.length * perDoc > 4) olog('8K 每次最多 4 张，按文档顺序分配，超出的任务不提交。', 'err');
  snapPromptControls(params);
  params.prompt = applyPromptControls(params.prompt, { fromCard: params.fromCard });
  const antiMode = Number(params.antiMode) || 0;
  olog('📚 批处理开始：共' + docs.length + '张图 —— 先逐张采集，再全部同时进队跑图；期间请勿操作PS', 'ok');
  if (ctx.warnIfBridgeDown) ctx.warnIfBridgeDown('批处理');
  if (params.chartOn) olog('[色卡] 批处理模式暂不支持色卡校准，本批按普通模式跑', 'err');
  if (antiMode > 0) olog('[抗截断] 模式' + antiMode + '（' + (antiMode === 1 ? '翻转' : antiMode === 2 ? '色相' : '色相+翻转') + '）已启用');



  const rvb = resolveGen(params);
  const largeMode=large.modeFor(rvb, config.gen);
  const legacyEdge = uploadEdgeNow();
  const precision = largeMode ? require('./upload-precision').edge(config.gen) : 0;
  const pending = prepareBatch(params,rvb,1);
  const { batchId } = pending;
  const jobs = [];
  for (let i = 0; i < docs.length; i++) {
    if (pending.tasks[0].noPlace || (limit8 && jobs.length === 4)) break;
    if (config.gen.batchAll !== '1') { olog('📚 批处理开关已关闭，停止采集'); break; }
    const d = docs[i];




    if(largeMode){
      try{
        const psCtx=await large.take(ctx,genDir(),{antiMode,fullIfNoSel:false,docId:d.id,transparent:params.transparent},largeMode,{edge:precision,preview:pending.preview});
        pending.ready(psCtx);
        const ratio=ratioForRoute(rvb,effRatio(params.ratio,psCtx.selection,psCtx.fullMode,ratiosFor(routeActions(rvb))));
        const plan=await large.plan(ctx,rvb,psCtx,{...params,ratio},genDir(),largeMode,perDoc,precision);
        jobs.push({doc:d,psCtx,tasks:[],params:{...params,ratio,[originalPlan]:plan,singleResult:true}});
      }catch(e){olog('📚 跳过「'+d.name+'」 · '+e.message,'err')}
      continue;
    }
    await previewLegacy({ fullIfNoSel:false,docId:d.id },pending);
    const cap = await sendToPSAwait({ action: 'captureInput', params: { antiMode, fullIfNoSel: false, docId: d.id, maxEdge: legacyEdge } }, 30000).catch(() => ({ ok: false, error: '采集异常' }));
    const psCtx = (cap && cap.ok && cap.result) || null;
    if (!psCtx || !psCtx.selection || !psCtx.image) {
      const why = !psCtx ? (cap.error || '采集失败')
        : (!psCtx.selection ? '这张没有选区' : ('截图失败' + (psCtx.note ? '：' + psCtx.note : '')));
      olog('📚 跳过「' + d.name + '」：' + why + '——批处理只跑框选了区域的图', 'err');
      continue;
    }

    if (params.transparent && ctx.bridgeVer() >= 81) {
      try { psCtx.image = await imageOperations.captureRgbaInput(psCtx, legacyEdge, antiMode); psCtx.mime = 'image/png'; }
      catch (e) { olog('📚 跳过「' + d.name + '」：透明 PNG 取图失败 · ' + e.message, 'err'); continue; }
    }
    try {
      const dir = genDir(); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'input_' + uniq() + '_' + d.id + (psCtx.mime === 'image/png' ? '.png' : '.jpg'));
      fs.writeFileSync(f, Buffer.from(psCtx.image, 'base64'));
      psCtx.inputFile = f;
      psCtx.inputThumb = thumbOf(f);
    } catch {}
    pending.ready(psCtx);
    const full = !!(psCtx.selection && psCtx.fullMode);
    const rr = ratioForRoute(rvb, effRatio(params.ratio, psCtx.selection, full, ratiosFor(routeActions(rvb))));
    const sp = config.gen.preStretch !== false && !params.transparent ? preStretch(psCtx.image, rr, canvasFor(rvb, rr), legacyEdge) : null;
    jobs.push({ doc: d, psCtx, tasks: [], stretch: sp ? sp.st : null, params: Object.assign({}, params, { inputImage: sp ? sp.image : psCtx.image, inputMime: sp ? sp.mime : (psCtx.mime || 'image/jpeg'), ratio: rr }) });
    olog('📚 采集 ' + (i + 1) + '/' + docs.length + '：' + d.name + ' ✓' + (rr !== (params.ratio || 'Auto') ? ' · 比例' + (params.ratio || 'Auto') + '→' + rr + (full ? '(无选区·跟原图)' : '') : '')
      + (sp ? ' · ↔ 预拉伸 ' + (sp.st.axis === 'w' ? '宽' : '高') + '+' + sp.st.pct + '% 成 ' + sp.st.tw + '×' + sp.st.th + canvasNote(sp.st) + (sp.st.pct > 15 ? '（⚠超过 15%，人物会明显变形）' : '') : ''));
  }
  if (pending.tasks[0].noPlace) {
    for (const j of jobs) await j.params[originalPlan]?.dispose();
    return {ok:false,error:'已取消本批'};
  }
  if (!jobs.length) { olog('[批处理] 没有可跑的图（全部跳过）', 'err'); return pending.fail('无可跑文档'); }


  const entries = [];
  if (limit8) {
    for (let k=0; k<perDoc; k++) for (const j of jobs) if (entries.length < 4) entries.push(j);
  } else for (const j of jobs) for (let k = 0; k < perDoc; k++) entries.push(j);
  const totalReq = entries.length;
  olog('▶ 📚 并发批次 [' + rvb.meta.label + ' / ' + (rvb.mconf ? rvb.mconf.name : rvb.model) + ' / ' + rvb.effSize + '] '
    + jobs.length + '张图 × 每张' + perDoc + ' = ' + totalReq + '个请求进队');
  let done = 0, fail = 0, cancelled = 0, idx = 0;

  const taskOf = entries.map((j,i) => {
    const first = pending.tasks[0];
    const task = i ? pending.add() : first;
    Object.assign(task, {
      phase:'queued', quickInput:false, docId:j.psCtx.docId, selection:j.psCtx.selection,
      ...(largeMode ? {transferMode:largeMode, transferNote:j.params[originalPlan].note, inputProxy:j.psCtx.proxy} : {}),
      inputFile:j.psCtx.inputFile || null, inputThumb:j.psCtx.inputThumb || null,
      noAlign:first.noAlign, noCalib:first.noCalib, ratio:j.params.ratio || ''
    });
    j.tasks.push(task);
    return task;
  });
  broadcastTasks();
  const worker = async () => {
    while (idx < entries.length) {
      const k = idx++;
      const j = entries[k];
      const task = taskOf[k];
      if (task.noPlace || config.gen.batchAll !== '1') {

        cancelled++;
        const gi = genTasks.indexOf(task); if (gi >= 0) genTasks.splice(gi, 1);
        const ji = j.tasks.indexOf(task); if (ji >= 0) j.tasks.splice(ji, 1);
        broadcastTasks();
        continue;
      }
      const r = await submitTask(task,j.params);
      if(r.ok && largeMode){
        await finishOriginal(task,j.params,r,false,'['+j.doc.name+'] ');
        if(task.status==='done') done++;else fail++;
      } else if (r.ok) {
        canvasLearn(rvb, j.params.ratio, ratioWarn(r.file, j.params.ratio, '[' + j.doc.name + '] '), '[' + j.doc.name + '] ');
        if (r.gifFile) task.gifFile = r.gifFile;
        r.file = finishStretch(r.file, j.stretch, '[' + j.doc.name + '] ');
        task.rawFile = r.file;
        r.file = await corrections.first(task, '[' + j.doc.name + '] ');
        if (!j.params.transparent && ctx.imgwork && config.gen.toSmartObject !== false) ctx.imgwork.prepareForReturn(r.file, ctx.imgwork.returnFormat());
        task.status = 'done'; task.file = r.file; task.backTs = Date.now(); { const pv = previewsOf(r.file); task.thumb = pv.thumb; task.mid = pv.mid; } done++;
        olog('✓ [' + j.doc.name + '] 完成（总进度 ' + (done + fail) + '/' + totalReq + '）');
      } else {
        task.status = /安全过滤|截断|SAFETY|RECITATION/.test(r.error || '') ? 'blocked' : 'error';
        task.error = ctx.humanizeErr(r.error); fail++;
        olog('✗ [' + j.doc.name + '] ' + (task.status === 'blocked' ? '截断' : '失败') + ': ' + (r.error || '').slice(0, 120), 'err');
      }
      broadcastTasks();
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(10, totalReq) }, worker)); }
  finally { for(const j of jobs)await j.params[originalPlan]?.dispose(); }
  if (cancelled) olog('📚 批处理开关已关闭：' + cancelled + '个请求未发起');


  await corrections.settle(batchId);
  let okDocs = 0;
  if (config.gen.autoReturn === false) olog('⬇ 自动回传已关闭：本批图已生成未贴回——进度卡点图可手动贴回；生图进度卡右上角的自动回传钮可重新打开', 'err');
  placingBatches.add(batchId);
  try {
    for (const j of jobs) {

      const dts = j.tasks.filter((t) => t.status === 'done' && t.file && !t.noPlace && !t.holdPlace);
      if (config.gen.autoReturn === false || !dts.length) continue;
      const pr = await placeWithRetry('placeBatch', { paths: dts.map((t) => t.file), docId: j.psCtx.docId, selection: j.psCtx.selection, antiMode, group: true }, 0);
      if (pr.ok) { dts.forEach((t) => { t.status = 'placed'; }); okDocs++; broadcastTasks(); }
      const note = pr.result && pr.result.note;
      if (note) { try { ctx.dlog('[place] ' + j.doc.name + ' ' + note); } catch (e) {} }
      olog((pr.ok ? '⬇ [' + j.doc.name + '] 回图 ' + dts.length + '张 完成' : '⬇ [' + j.doc.name + '] 回图失败: ' + (pr.error || '') + '（图已保留在进度卡，点图可手动贴回）') + (note ? ' · ' + note : ''), pr.ok ? 'ok' : 'err');
    }
  } finally { placingBatches.delete(batchId); }
  olog('📚 批处理完成：' + okDocs + '/' + jobs.length + ' 张图已回贴，生成 ' + done + ' 成 ' + fail + ' 败', okDocs ? 'ok' : 'err');


  const billed = totalReq - cancelled;
  let costTotal = null;
  if (rvb.cost != null && billed > 0) {
    costTotal = Math.round(rvb.cost * billed * 100) / 100;
  }
  broadcast('billing', { provider: rvb.prov, cost: costTotal, currency: rvb.meta.currency, done, fail });
  return { ok: true, docs: jobs.length, okDocs, done, fail };
}


ipcMain.handle('cache-info', () => genDir());


ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: '选择生图缓存文件夹' });
  if (ctx.assertTopmost) ctx.assertTopmost('文件夹对话框收场');
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const p = r.filePaths[0];
  try { fs.mkdirSync(p, { recursive: true }); fs.accessSync(p, fs.constants.W_OK); } catch (e) { return { ok: false, error: '文件夹不可写: ' + (e.message || e) }; }
  return { ok: true, path: p };
});
ipcMain.handle('open-cache', () => {
  const dir = genDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return require('electron').shell.openPath(dir);
});


const CACHE_OWN = /^(gen|input|ref|forge|comfy)_/i;
ipcMain.handle('clear-cache', () => {
  const dir = genDir();
  let count = 0, kept = 0;

  const live = genTasks.filter((t) => t.status === 'running');
  const liveFiles = new Set();
  for (const t of live) for (const k of ['file', 'rawFile', 'originalFile', 'thumb', 'mid', 'inputFile', 'inputThumb', 'inputProxy']) if (t[k]) liveFiles.add(String(t[k]).toLowerCase());
  for (const file of imageOperations.liveFiles(genTasks)) liveFiles.add(file.toLowerCase());
  for (const t of genTasks) if (imageOperations.isTask(t) && t.files?.some((f) => liveFiles.has(f.toLowerCase())) && !live.includes(t)) live.push(t);
  const liveBatches = new Set(live.map((t) => t.batchId).filter(Boolean));


  const comfyRefs = new Set();
  const walk = (v) => {
    if (typeof v === 'string') { const s = v.replace(/^ps:/i, ''); if (s) comfyRefs.add(path.resolve(s).toLowerCase()); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k]));
  };
  try { walk(config.comfy && config.comfy.params); } catch {}
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try {
        if (!CACHE_OWN.test(f) || fs.statSync(p).isDirectory()) { kept++; continue; }
        if (liveFiles.has(p.toLowerCase())) continue;
        if (comfyRefs.has(path.resolve(p).toLowerCase())) { kept++; continue; }
        fs.unlinkSync(p); count++;
      } catch {}
    }
  } catch {}

  for (let i = genTasks.length - 1; i >= 0; i--) if (!liveBatches.has(genTasks[i].batchId)) genTasks.splice(i, 1);
  broadcastTasks();
  config.gen.refs = [];


  try {
    if (Array.isArray(config.gen.refsBackup)) {
      config.gen.refsBackup = config.gen.refsBackup.filter((p) => {
        try { return fs.existsSync(String(p).replace(/^ps:/i, '')); } catch (e) { return false; }
      });
    }
  } catch {}
  saveConfig();
  broadcast('gen-vars', config.gen);
  olog('🧹 已清除缓存图片 ' + count + ' 个' + (kept ? '（文件夹里另 ' + kept + ' 项不是来福写的，原样保留）' : '') + (liveBatches.size ? '；正在跑的 ' + liveBatches.size + ' 批先留着' : ''));
  return { ok: true, count, busy: liveBatches.size };
});


ipcMain.handle('pick-images', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  return r.canceled ? [] : r.filePaths;
});


ipcMain.handle('pick-files', async (_e, opts) => {
  const { multi, filters } = opts || {};
  const r = await dialog.showOpenDialog({
    properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: filters || [{ name: '所有文件', extensions: ['*'] }],
  });
  return r.canceled ? [] : r.filePaths;
});


ipcMain.handle('read-image-thumb', async (_e, { path, size }) => {
  const s = Number(size) || 120;
  const img = nativeImage.createFromPath(path);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const scale = Math.min(s / width, s / height, 1);
  const thumb = img.resize({ width: Math.round(width * scale), height: Math.round(height * scale) });
  return thumb.toDataURL();
});




const refDir = () => path.join(app.getPath('documents'), '橙子', '参考图');
const refStamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
};
ipcMain.handle('capture-ref', async () => {
  const cap = await sendToPSAwait({ action: 'captureInput', params: { maxEdge: uploadEdgeNow() } }, 25000);
  if (!cap.ok) return { ok: false, error: cap.error };
  const res = cap.result || {};
  if (!res.image) return { ok: false, error: (res.note || '未检测到选区——请先在PS里框选') };
  try {
    const dir = refDir();
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'ref_' + refStamp() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg');
    fs.writeFileSync(f, Buffer.from(res.image, 'base64'));
    return { ok: true, file: f };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});

ctx.runBatch = runBatch;
ctx.resolveGen = resolveGen;
ctx.getArmedId = () => null;
ctx.tryArm = () => {};
