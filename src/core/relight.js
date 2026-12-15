








const { ipcMain, utilityProcess, app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const olog = (m, t) => ctx.olog(m, t);

ipcMain.handle('relight-bake', async (_e, p) => bakeLight(p));

async function bakeLight(p) {
  try {
    const pctx = (p && p.pctx) || {};
    const maskMode = (p && p.maskMode) || 'all';
    const dir = ctx.genDir();
    fs.mkdirSync(dir, { recursive: true });
    const base = 'relight_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    let file = path.join(dir, base + '.png');
    if (p && p.file && fs.existsSync(p.file)) {

      file = path.join(dir, base + (path.extname(p.file) || '.png'));
      fs.copyFileSync(p.file, file);
    } else {
      const dataUrl = (p && p.dataUrl) || '';
      const b64 = dataUrl.indexOf(',') !== -1 ? dataUrl.split(',')[1] : dataUrl;
      if (!b64) return { ok: false, error: '灯光层数据为空' };
      fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    }



    const chName = '来福主体_' + Date.now();
    let subjectReady = false;
    if (maskMode !== 'all') {
      const sr = await ctx.sendToPSAwait({
        action: 'batchPlay',
        params: {
          commandName: '来福打光：识别主体',
          descriptors: [
            { _obj: 'autoCutout', sampleAllLayers: true },
            { _obj: 'duplicate', _target: [{ _ref: 'channel', _property: 'selection' }], name: chName },
          ],
        },
      }, 60000);
      subjectReady = !!sr.ok;

      try {
        const sres = (sr && sr.result && (Array.isArray(sr.result) ? sr.result : sr.result.result)) || [];
        if (Array.isArray(sres) && sres.some((x) => x && x._obj === 'error')) subjectReady = false;
      } catch (e) {}
      if (!subjectReady) olog('[生成式打光] 主体识别失败（本层按全画面置入）: ' + (sr.error || 'PS 拒绝了选择主体'), 'err');
    }


    const pr = await ctx.placeWithRetry('placeImage', { path: file, docId: pctx.docId || null, selection: pctx.selection || null, antiMode: 0 }, 120000);
    if (!pr.ok) {
      olog('[生成式打光] 置入失败: ' + (pr.error || ''), 'err');
      return { ok: false, error: pr.error || '置入失败' };
    }


    const blend = (p && p.blend) || 'softLight';
    const opacity = (p && p.opacity != null) ? Number(p.opacity) : 100;


    const lid = pr.result && Array.isArray(pr.result.layerIds) && pr.result.layerIds[0] != null ? pr.result.layerIds[0] : null;
    const layerRef = lid != null ? [{ _ref: 'layer', _id: lid }] : [{ _ref: 'layer', _name: base }];
    const descs = [];
    if (subjectReady) {
      descs.push({ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _name: chName } });
      if (maskMode === 'background') descs.push({ _obj: 'inverse' });
      descs.push({ _obj: 'select', _target: layerRef, makeVisible: false });
      descs.push({ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealSelection' } });
      descs.push({ _obj: 'delete', _target: [{ _ref: 'channel', _name: chName }] });
    }
    descs.push({
      _obj: 'set',
      _target: layerRef,
      to: {
        _obj: 'layer',
        mode: { _enum: 'blendMode', _value: blend },
        opacity: { _unit: 'percentUnit', _value: opacity },
      },
    });
    const br = await ctx.sendToPSAwait({
      action: 'batchPlay',
      params: { commandName: '来福打光：蒙版与混合', descriptors: descs },
    }, 30000);

    const bres = (br && br.result && (Array.isArray(br.result) ? br.result : br.result.result)) || [];
    const bbad = Array.isArray(bres) ? bres.filter((x) => x && x._obj === 'error').length : 0;
    if (!br.ok || bbad) olog('[生成式打光] 已置入但蒙版/混合模式设置失败（请手动补）: ' + (br.error || (bbad + ' 条命令被 PS 拒绝')), 'err');
    else {
      const scope = maskMode === 'subject' ? '只照人物' : maskMode === 'background' ? '只照背景' : '全画面';
      olog('✓ [生成式打光] 灯光层已置入（' + scope + ' · ' + opacity + '%），蒙版可手动擦除微调');
    }


    if (subjectReady && pctx.selection) {
      try {
        await ctx.sendToPSAwait({
          action: 'restoreSelection',
          params: { docId: pctx.docId || null, selection: pctx.selection },
        }, 15000);
      } catch {}
    }
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}


ipcMain.handle('relight-ai-gen', async (_e, p) => {
  const count = require('./generation-limits').countFor(p?.size,p?.count);
  const pctx = (p && p.pctx) || {};
  const label = (p && p.label) ? String(p.label) : '';
  olog('▶ [生成式打光] AI灯光层生成 ×' + count + (label ? '（' + label + '）' : ''));


  const batchId = ctx.genBatchId();
  let inputFile = null;
  try {
    const dir = ctx.genDir();
    fs.mkdirSync(dir, { recursive: true });
    inputFile = path.join(dir, 'input_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg');
    fs.writeFileSync(inputFile, Buffer.from(p.inputImage, 'base64'));
  } catch { inputFile = null; }






  const ratio0 = ctx.effRatio ? ctx.effRatio(p.ratio, pctx.selection, false) : p.ratio;
  let send = null;
  try { if (ctx.genStretchIn) send = ctx.genStretchIn({ provider: p.provider, model: p.model, size: p.size || '2K', ratio: ratio0 }, p.inputImage, '[生成式打光] '); }
  catch (e) { send = null; olog('[生成式打光] 预拉伸没做成（' + ((e && e.message) || e) + '），按原截图发', 'err'); }
  const sendImage = (send && send.image) || p.inputImage;
  const sendMime = (send && send.mime) || p.inputMime || 'image/png';
  const sendRatio = send ? send.ratio : ratio0;

  const fixLight = async (file) => {
    let f = file;
    try { if (send && ctx.genStretchOut) f = ctx.genStretchOut(f, send, '[生成式打光] ') || f; } catch (e) {}
    try {

      if (ctx.imgwork && ctx.imgwork.autoFix) f = (await ctx.imgwork.autoFix(f, inputFile, '[生成式打光] ', pctx.selection || null, { noCalib: true })) || f;
    } catch (e) {}
    return f;
  };

  let done = 0;
  const tasks = [];
  const jobs = Array.from({ length: count }, () => () => {
    const task = ctx.genTaskAdd({
      batchId,
      prompt: p.prompt || '',
      tag: '[生成式打光] ' + (label || '灯光层'),



      kind: 'relight', blend: p.blend || 'softLight', opacity: p.opacity != null ? p.opacity : 100,

      provider: p.provider || '', model: p.model || '', size: p.size || '2K', ratio: sendRatio || ratio0 || '',
      docId: pctx.docId || null,
      selection: pctx.selection || null,
      inputFile,
    });
    tasks.push(task);
    return ctx.generateOne({
      prompt: p.prompt, inputImage: sendImage, inputMime: sendMime,
      provider: p.provider, model: p.model, timeoutMs: 0,
      size: p.size || '2K',
      ratio: sendRatio,
    }).then(async (r) => {
      const k = ++done;
      if (r.ok) {
        r.file = await fixLight(r.file);
        ctx.genTaskUpdate(task, { status: 'done', file: r.file });
        olog('[生成式打光] 灯光层 ' + k + '/' + count + ' 完成');
      } else {
        ctx.genTaskUpdate(task, {
          status: /安全过滤|截断|SAFETY|RECITATION/.test(r.error || '') ? 'blocked' : 'error',
          error: r.error,
        });
        olog('[生成式打光] 灯光层 ' + k + '/' + count + ' 失败: ' + (r.error || ''), 'err');
      }
      return r;
    }).catch((e) => {
      done++;
      ctx.genTaskUpdate(task, { status: 'error', error: e.message || String(e) });
      olog('[生成式打光] 灯光层 ' + done + '/' + count + ' 异常: ' + (e.message || e), 'err');
      return { ok: false, error: e.message || String(e) };
    });
  });
  const rs = [];
  for (let start = 0; start < jobs.length; start += 4) rs.push(...await Promise.all(jobs.slice(start, start + 4).map(job => job())));
  const oks = rs.filter((r) => r && r.ok).map((r) => ({ file: r.file }));
  const firstErr = (rs.find((r) => r && !r.ok) || {}).error || '';
  if (!oks.length) {
    olog('[生成式打光] AI灯光层全部失败: ' + firstErr, 'err');
    return { ok: false, error: firstErr || '生成失败' };
  }
  olog('✓ [生成式打光] AI灯光层生成完成 ' + oks.length + '/' + count);



  let placed = false;
  if (ctx.config.gen.autoReturn !== false) {
    const go = tasks.filter((t) => t.status === 'done' && t.file && !t.noPlace && !t.holdPlace);
    if (go.length) {
      const pl = await placeLayers(go.map((t) => t.file), pctx, p.blend, p.opacity);
      placed = !!pl.ok;
      if (pl.ok) go.forEach((t) => ctx.genTaskUpdate(t, { status: 'placed' }));
    } else if (tasks.some((t) => t.noPlace)) olog('🗑 [生成式打光] 这批已在进度卡里删掉，跳过自动贴回', 'info');
  } else {
    olog('⬇ [生成式打光] 自动回传已关闭：灯光层已生成未置入——生成式打光页点「置入PS」手动落地', 'err');
  }
  return { ok: true, results: oks, placed, error: oks.length < count ? firstErr : '' };
});




async function placeLayers(srcFiles, pctx, blendIn, opacityIn) {
  pctx = pctx || {};
  const dir = ctx.genDir();
  const files = [];
  for (let i = 0; i < (srcFiles || []).length; i++) {
    try {
      if (!srcFiles[i] || !fs.existsSync(srcFiles[i])) continue;
      const fName = 'relight_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + (i > 0 ? '_' + i : '') + (path.extname(srcFiles[i]) || '.png');
      const fPath = path.join(dir, fName);
      fs.copyFileSync(srcFiles[i], fPath);
      files.push(fPath);
    } catch (e) {
      olog('[生成式打光] 落盘失败 #' + (i + 1) + ': ' + (e.message || e), 'err');
    }
  }
  if (!files.length) {
    olog('[生成式打光] 所有灯光层落盘失败', 'err');
    return { ok: false, error: '落盘失败' };
  }
  const blend = blendIn || 'softLight';
  const opacity = opacityIn != null ? opacityIn : 100;

  const params = { paths: files, docId: pctx.docId || null, selection: pctx.selection || null, antiMode: 0, group: true };
  const pr = await ctx.placeWithRetry('placeBatch', params, 0);
  const targets = layerTargets(pr && pr.result, pctx.docId, params.paths || files);
  if (!pr.ok) {

    if (pr.result && Array.isArray(pr.result.layerIds) && targets.length) { try { await setLayerBlend(targets, blend, opacity); } catch (e) {} }
    olog('[生成式打光] 批量置入失败: ' + (pr.error || ''), 'err');
    return { ok: false, error: pr.error || '置入失败' };
  }


  const sb = await setLayerBlend(targets, blend, opacity);
  if (sb.bad) olog('[生成式打光] 已打组贴回 ×' + files.length + '，但 ' + sb.bad + ' 层混合模式没设上（请手动设为柔光 ' + opacity + '%）' + (sb.error ? ': ' + sb.error : ''), 'err');
  else olog('✓ [生成式打光] 灯光层已打组贴回 ×' + files.length + '（每层柔光 ' + opacity + '% · 组和每层都带白蒙版，可擦除微调）');
  return { ok: true, n: files.length };
}






function layerTargets(result, docIdHint, sentPaths) {
  const r = result || {};
  const doc = r.docId != null ? r.docId : (docIdHint != null ? docIdHint : null);
  const docRef = doc != null ? [{ _ref: 'document', _id: doc }] : [];
  const ids = Array.isArray(r.layerIds) ? r.layerIds.filter((id) => id != null) : [];
  if (ids.length) return ids.map((id) => [{ _ref: 'layer', _id: id }].concat(docRef));
  if (Array.isArray(r.layerIds)) return [];
  return (sentPaths || []).map((f) => [{ _ref: 'layer', _name: path.basename(f, path.extname(f)) }].concat(docRef));
}



async function setLayerBlend(targets, blend, opacity) {
  if (!targets || !targets.length) return { bad: 0, error: '' };
  const mk = (t) => ({ _obj: 'set', _target: t, to: { _obj: 'layer', mode: { _enum: 'blendMode', _value: blend }, opacity: { _unit: 'percentUnit', _value: opacity } } });
  const run = async (list) => {
    const br = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福打光：设置混合模式', descriptors: list.map(mk) } }, 30000);
    const res = (br && br.result && (Array.isArray(br.result) ? br.result : br.result.result)) || [];
    return { ok: !!(br && br.ok), res: Array.isArray(res) ? res : [], error: (br && br.error) || '' };
  };
  const good = (x) => !!x && x._obj !== 'error';
  const all = await run(targets);
  if (all.ok && all.res.length >= targets.length && all.res.slice(0, targets.length).every(good)) return { bad: 0, error: '' };
  if (!all.ok && /未连接|未启动|已断开|已关闭|超时/.test(all.error)) return { bad: targets.length, error: all.error };
  let bad = 0, error = all.error;
  for (const t of targets) {
    const one = await run([t]);
    if (!(one.ok && one.res.length && good(one.res[0]))) { bad++; error = error || one.error; }
  }
  return { bad, error };
}
ipcMain.handle('relight-place-all', (_e, p) => placeLayers((p && p.files) || [], p && p.pctx, p && p.blend, p && p.opacity));
ctx.relightPlaceLayers = placeLayers;







const LOCAL_WORKER = path.join(__dirname, 'relight-local-worker.js');
const localModelDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));

const localOk = () => {
  try { return fs.existsSync(LOCAL_WORKER) && fs.existsSync(localModelDir()); } catch (e) { return false; }
};
const rcfg = () => { const c = ctx.config; if (!c.relight || typeof c.relight !== 'object') c.relight = { mapSrc: 'local', viewFit: 'cover' }; return c.relight; };
const srcNow = () => (rcfg().mapSrc === 'cloud' ? 'cloud' : 'local');
function runLocalMaps(b64) {
  return new Promise((resolve) => {
    let w;
    try { w = utilityProcess.fork(LOCAL_WORKER, [], { stdio: 'pipe', serviceName: 'Life-ai 人像打光' }); }
    catch (e) { resolve({ ok: false, error: '本地分析进程起不来: ' + (e.message || e) }); return; }
    let done = false, errTail = '';
    const finish = (r) => {
      if (done) return; done = true; clearTimeout(tmo);
      try { w.kill(); } catch (e) {}
      resolve(r);
    };
    const tmo = setTimeout(() => finish({ ok: false, error: '本地分析超时（90 秒）' }), 90000);
    w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
    w.stdout && w.stdout.on('data', () => {});
    w.on('message', (m) => {
      if (!m || m.id === 1 && m.ok) return;
      finish(m.ok ? Object.assign({ ok: true }, m.result) : { ok: false, error: m.error || '本地分析失败' });
    });
    w.on('exit', (code) => finish({ ok: false, error: '本地分析进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : '') }));
    w.postMessage({ id: 1, op: 'init', args: require('./modelstore').initArgs(localModelDir()) });
    w.postMessage({ id: 2, op: 'maps', args: { b64 } });
  });
}
let localRunning = false;
ipcMain.handle('relight-local', async (_e, p) => {
  const op = p && p.op;
  if (op === 'status') return { ok: true, available: localOk(), src: srcNow() };
  if (op === 'setSrc') {
    rcfg().mapSrc = p.src === 'cloud' ? 'cloud' : 'local';
    try { ctx.saveConfig(); } catch (e) {}
    return { ok: true, src: srcNow() };
  }
  if (op === 'setFit') {
    rcfg().viewFit = p.fit === 'contain' ? 'contain' : 'cover';
    try { ctx.saveConfig(); } catch (e) {}
    return { ok: true, fit: rcfg().viewFit };
  }
  if (op === 'maps') {
    if (!localOk()) return { ok: false, error: '这个版本没带本地模型，请切到「云端」' };
    if (localRunning) return { ok: false, error: '上一张还在算，稍等' };
    const nd = require('./modelstore').need(['depth', 'matte'], '本地打光');
    if (nd) return nd;
    const b64 = p && typeof p.image === 'string' ? p.image : '';
    if (!b64) return { ok: false, error: '没有图片' };
    localRunning = true;
    const t0 = Date.now();
    try {
      const r = await runLocalMaps(b64);
      if (!r.ok) { olog('[人像打光] 本地分析失败: ' + r.error, 'err'); return r; }
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      olog('[人像打光] 本地法线+深度 ' + r.w + '×' + r.h + ' · ' + sec + ' 秒（' + (r.device === 'dml' ? '显卡' : 'CPU') + '，不花钱）');
      return { ok: true, normal: 'data:image/png;base64,' + r.normal, depth: 'data:image/png;base64,' + r.depth, sec: +sec, w: r.w, h: r.h, device: r.device };
    } finally { localRunning = false; }
  }
  return { ok: false, error: '未知操作 ' + op };
});
