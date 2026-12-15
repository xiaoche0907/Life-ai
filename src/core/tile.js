


const { ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const olog = (m, t) => ctx.olog(m, t);
const genDir = () => ctx.genDir();
const uniq = () => Date.now() + '_' + Math.random().toString(36).slice(2, 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));



function runFolder() {
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const name = '分区跑图_' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
  const dir = path.join(genDir(), name);
  try { fs.mkdirSync(dir, { recursive: true }); return dir; } catch (e) { return genDir(); }
}

function moveInto(file, dir) {
  try {
    if (!file || !dir || path.dirname(file) === dir) return file;
    if (!fs.existsSync(file)) return file;
    const to = path.join(dir, path.basename(file));
    try { fs.renameSync(file, to); }
    catch (e) { fs.copyFileSync(file, to); try { fs.unlinkSync(file); } catch (e2) {} }
    return fs.existsSync(to) ? to : file;
  } catch (e) { return file; }
}

let running = null;
let seq = 0;

let lastRun = null;

function clampRect(b, w, h) {
  let x = Math.max(0, Math.floor(Number(b.x) || 0));
  let y = Math.max(0, Math.floor(Number(b.y) || 0));
  let x2 = Math.min(w, Math.ceil((Number(b.x) || 0) + (Number(b.w) || 0)));
  let y2 = Math.min(h, Math.ceil((Number(b.y) || 0) + (Number(b.h) || 0)));
  if (x2 <= x) x2 = Math.min(w, x + 1);
  if (y2 <= y) y2 = Math.min(h, y + 1);
  return { x, y, w: x2 - x, h: y2 - y };
}


async function capture() {
  const r = await ctx.sendToPSAwait({ action: 'captureInput', params: { fullIfNoSel: true, maxEdge: 3000 } }, 30000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '读取画面失败（PS 桥接没连上？）' };
  const c = r.result || {};
  if (!c.selection) return { ok: false, error: '没有读到选区（PS 里请先框选，或打开一张文档）' };
  if (!c.image) return { ok: false, error: '选区截图失败' + (c.note ? '：' + c.note : '') };
  let sz = { width: 0, height: 0 };
  try { sz = nativeImage.createFromBuffer(Buffer.from(c.image, 'base64')).getSize(); } catch (e) {}
  if (!sz.width || !sz.height) return { ok: false, error: '截图解码失败' };
  return {
    ok: true,
    docId: c.docId,
    selection: c.selection,
    fullMode: !!c.fullMode,
    image: c.image,
    mime: c.mime || 'image/jpeg',
    w: sz.width,
    h: sz.height,
    docW: Math.max(1, Math.round(c.selection.right - c.selection.left)),
    docH: Math.max(1, Math.round(c.selection.bottom - c.selection.top)),
    note: c.note || '',
  };
}













const PARENT_NAME = '来福 分区跑图';
const folderName = (no) => '第' + no + '块';
const TARGET = { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' };

async function bpTile(docId, descs, name) {
  const all = [];
  if (docId != null && docId !== '') all.push({ _obj: 'select', _target: [{ _ref: 'document', _id: Number(docId) }] });
  for (const d of descs) all.push(d);
  await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: name || '来福：分区跑图', descriptors: all } }, 20000);
}

async function readActiveLayerId() {
  try {
    const r = await ctx.sendToPSAwait({
      action: 'batchPlay',
      params: { commandName: '来福：读当前图层 id', descriptors: [{ _obj: 'get', _target: [{ _property: 'layerID' }, TARGET] }] },
    }, 10000);


    const a = (r && r.result && (r.result.result || r.result)) || [];
    const v = Array.isArray(a) ? a[0] : a;
    const id = v && (v.layerID != null ? v.layerID : v);
    return typeof id === 'number' ? id : null;
  } catch (e) { return null; }
}

function selDesc(ids) {
  return {
    _obj: 'select',
    _target: ids.map((id) => ({ _ref: 'layer', _id: Number(id) })),
    selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' },
    makeVisible: false,
  };
}

async function layerStack(docId) {
  try {
    const r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: docId != null ? { docId: Number(docId) } : {} }, 15000);
    const res = (r && r.result) || {};
    const rows = res.layers || res.stack || (r && (r.layers || r.stack)) || [];
    if (!rows.length) return [];
    return rows.map((x) => ({
      name: x.name || '',
      kind: x.kind || '',
      depth: x.depth != null ? x.depth : (x.d != null ? x.d : 0),
      id: x.id != null ? x.id : x.layerID,
    }));
  } catch (e) { return []; }
}


async function makeFolder(docId, ids, name) {
  const list = (ids || []).filter((v) => v != null).map(Number).filter((v) => v > 0);
  if (!list.length) return { ok: false, skip: true };
  try {
    await bpTile(docId, [
      selDesc(list),
      { _obj: 'make', _target: [{ _ref: 'layerSection' }], from: TARGET, using: { _obj: 'layerSection', name: name }, name: name },
      { _obj: 'set', _target: [TARGET], to: { _obj: 'layer', color: { _enum: 'color', _value: 'red' } } },
      { _obj: 'move', _target: [TARGET], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } },
    ], '来福：分区跑图小文件夹');
  } catch (e) {
    return { ok: false, n: list.length, error: (e && e.message) || String(e) };
  }
  const id = await readActiveLayerId();
  return { ok: !!id, id, n: list.length };
}


async function sortFolders(docId, ids) {
  for (let k = ids.length - 1; k >= 0; k--) {
    const id = ids[k];
    if (id == null) continue;
    try {
      await bpTile(docId, [
        { _obj: 'select', _target: [{ _ref: 'layer', _id: Number(id) }], makeVisible: false },
        { _obj: 'move', _target: [TARGET], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } },
      ], '来福：分区跑图排序');
    } catch (e) {   }
  }
}


async function stackFolders(docId, ids) {
  const list = (ids || []).filter((v) => v != null).map(Number).filter((v) => v > 0);
  if (!list.length) return { ok: false, skip: true };
  await sortFolders(docId, list);
  try {
    await bpTile(docId, [
      selDesc(list),
      { _obj: 'make', _target: [{ _ref: 'layerSection' }], from: TARGET, using: { _obj: 'layerSection', name: PARENT_NAME }, name: PARENT_NAME },
      { _obj: 'set', _target: [TARGET], to: { _obj: 'layer', color: { _enum: 'color', _value: 'red' } } },
      { _obj: 'move', _target: [TARGET], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } },
      { _obj: 'set', _target: [TARGET], to: { _obj: 'layer', layerSectionExpanded: true } },
    ], '来福：分区跑图大文件夹');
  } catch (e) {
    return { ok: false, n: list.length, error: (e && e.message) || String(e) };
  }
  const parentId = await readActiveLayerId();

  try {
    await ctx.sendToPSAwait({
      action: 'batchPlay',
      params: { commandName: '来福：分区跑图组蒙版', descriptors: [{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }] },
    }, 15000);
  } catch (e) {}


  try { await cleanShells(docId, parentId); } catch (e) {}
  return { ok: true, parentId, n: list.length };
}


async function cleanShells(docId, keepId) {
  const rows = await layerStack(docId);
  const kill = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.name !== PARENT_NAME) continue;
    if (keepId != null && r.id === Number(keepId)) continue;
    if (String(r.kind || '') !== 'group') continue;
    const next = rows[i + 1];
    if (next && next.depth > r.depth) continue;
    kill.push(r.id);
  }
  for (const id of kill) {
    try {
      await bpTile(docId, [
        { _obj: 'select', _target: [{ _ref: 'layer', _id: Number(id) }], makeVisible: false },
        { _obj: 'delete', _target: [TARGET] },
      ], '来福：分区跑图清空壳');
    } catch (e) {}
  }
  return kill.length;
}


async function ungroupParent(docId, parentId) {
  if (parentId == null) return { ok: true, none: true };
  const rows0 = await layerStack(docId);
  if (!rows0.some((r) => r.id === Number(parentId))) return { ok: true, gone: true };
  try {
    await bpTile(docId, [
      { _obj: 'select', _target: [{ _ref: 'layer', _id: Number(parentId) }], makeVisible: false },
      { _obj: 'ungroupLayers', _target: [TARGET] },
    ], '来福：分区跑图解散大文件夹');
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }

  let kids = -1;
  for (let t = 0; t < 6; t++) {
    await sleep(250);
    const rows = await layerStack(docId);
    const gi = rows.findIndex((r) => r.id === Number(parentId));
    if (gi < 0) return { ok: true, removed: true };
    const gd = rows[gi].depth;
    kids = 0;
    for (let j = gi + 1; j < rows.length; j++) { if (rows[j].depth > gd) kids++; else break; }
    if (!kids) break;
  }
  if (kids > 0) return { ok: true, left: kids };
  try {
    await bpTile(docId, [
      { _obj: 'select', _target: [{ _ref: 'layer', _id: Number(parentId) }], makeVisible: false },
      { _obj: 'delete', _target: [TARGET] },
    ], '来福：分区跑图删空壳');
  } catch (e) {}
  return { ok: true, removed: true };
}





async function genOneBlock(env, rect, no) {
  if (env.upscaleJobs) return require('./tile-upscale').upscaleBlock(env, no, file => moveInto(file, env.runDir));
  const out = { files: [], layerIds: [], made: 0, fail: 0, placed: 0, error: '', stopped: false };
  const { sz, base, sel, sx, sy, params, perBlock, runDir, batchId, token, provId, modelId, sizeId, alignOn, calOn, progress, counters } = env;
  const r = clampRect(rect, sz.width, sz.height);
  if (r.w < 8 || r.h < 8) {
    olog('第' + no + '块太小，跳过', 'err');
    out.fail = perBlock; counters.fail += perBlock;
    return out;
  }

  let blockB64 = '', blockFile = '';
  try {
    blockB64 = base.crop({ x: r.x, y: r.y, width: r.w, height: r.h }).toJPEG(92).toString('base64');
    try {
      blockFile = path.join(runDir, 'tile_in_' + uniq() + '.jpg');
      fs.writeFileSync(blockFile, Buffer.from(blockB64, 'base64'));
    } catch (e) { blockFile = ''; }
  } catch (e) {
    olog('第' + no + '块裁图失败：' + (e.message || e), 'err');
    out.fail = perBlock; counters.fail += perBlock;
    progress({ block: no, phase: 'block-fail' });
    return out;
  }

  const prefix = '[块' + no + '/' + env.blockTotal + '] ';
  const plan = ctx.genStretchIn ? ctx.genStretchIn(params, blockB64, prefix) : { ratio: params.ratio, image: blockB64, mime: 'image/jpeg', st: null };
  const blockSel = {
    left: Math.round(sel.left + r.x / sx),
    top: Math.round(sel.top + r.y / sy),
    right: Math.round(sel.left + (r.x + r.w) / sx),
    bottom: Math.round(sel.top + (r.y + r.h) / sy),
  };

  const files = [];
  const tasks = [];
  for (let k = 0; k < perBlock; k++) {
    if (!running || running.stop || running.token !== token) { out.stopped = true; break; }
    progress({ block: no, phase: 'generating', k: k + 1 });
    const previous = ctx.getGenTasks?.().find(t => t.batchId === batchId && t.kind === 'tile');
    const task = ctx.genTaskAdd ? ctx.genTaskAdd({
      batchId,
      kind: 'tile',
      noAlign: previous?.noAlign ?? !alignOn, noCalib: previous?.noCalib ?? !calOn,
      prompt: params.prompt,
      tag: '第' + no + '块',
      docId: env.docId != null ? env.docId : null,
      selection: blockSel,
      inputFile: blockFile || null,
      hasInput: true,
      noPlace: true,

      provider: provId,
      model: modelId,
      size: sizeId,
      ratio: params.ratio || '',
    }) : null;
    if (task) tasks.push(task);
    const gp = Object.assign({}, params, {
      inputImage: plan.image || blockB64,
      inputMime: plan.mime || 'image/jpeg',
    });
    let res;
    try { res = await ctx.generateOne(gp); } catch (e) { res = { ok: false, error: (e && e.message) || String(e) }; }
    if (!running || running.token !== token) { out.stopped = true; break; }
    if (!res || !res.ok) {
      counters.fail++; out.fail++;
      const msg = ctx.humanizeErr ? ctx.humanizeErr(res && res.error) : ((res && res.error) || '生成失败');
      if (!out.error) out.error = msg;
      if (task && ctx.genTaskUpdate) ctx.genTaskUpdate(task, { status: 'error', error: msg });
      olog(prefix + '✗ ' + msg, 'err');
      progress({ block: no, phase: 'error', error: msg });
      continue;
    }
    let file = moveInto(res.file, runDir);
    try { if (ctx.genStretchOut) file = ctx.genStretchOut(file, plan, prefix); } catch (e) {}

    if (task) task.rawFile = file;
    try {
      if (task && ctx.correctGenTask) file = await ctx.correctGenTask(task,prefix);
      else if (ctx.imgwork?.autoFix) file = await ctx.imgwork.autoFix(file, blockFile || null, prefix, blockSel, {noAlign:!alignOn,noCalib:!calOn});
    } catch (e) {
      if (task) task.warnings = ['对齐或校色未完成，已保留渠道原图'];
      olog(prefix + '校色处理失败，使用原图。' + e.message, 'warn');
    }
    try { if (ctx.imgwork && ctx.imgwork.prepareForReturn && ctx.config.gen.toSmartObject !== false) ctx.imgwork.prepareForReturn(file, ctx.imgwork.returnFormat()); } catch (e) {}
    counters.made++; out.made++;
    files.push(file);
    if (task && ctx.genTaskUpdate) ctx.genTaskUpdate(task, { status: 'done', file });
    progress({ block: no, phase: 'made' });
    olog(prefix + '✓ 第' + (counters.made + counters.fail) + '/' + env.total + ' 张完成');
  }

  if (files.length) {
    await ctx.waitForCorrections?.(batchId);
    if (tasks.length) files.splice(0, files.length, ...tasks.filter(t => t.file).map(t => t.file));
    const pr = await ctx.placeWithRetry('placeBatch', {
      paths: files,
      docId: env.docId != null ? env.docId : null,
      selection: blockSel,
      antiMode: 0,
      group: false,
    }, 0);
    if (pr && pr.ok) {
      const rd = (pr.result || {});
      if (Array.isArray(rd.layerIds)) for (const id of rd.layerIds) if (id != null) out.layerIds.push(Number(id));
      if (rd.docId != null) { env.docId = rd.docId; env.groupDoc = rd.docId; }
      counters.placed += files.length; out.placed = files.length;
      for (const t of tasks) if (t.file && ctx.genTaskUpdate) ctx.genTaskUpdate(t, { status: 'placed' });
      progress({ block: no, phase: 'placed' });
      olog(prefix + '⬇ 贴回 ' + files.length + ' 张（块位置 ' + blockSel.left + ',' + blockSel.top + '）', 'ok');
    } else {
      const msg = (pr && pr.error) || '贴回失败';
      if (!out.error) out.error = msg;
      olog(prefix + '⬇ 贴回失败：' + msg, 'err');
      progress({ block: no, phase: 'place-fail', error: msg });
    }
  }
  out.files = files;
  return out;
}




async function runTiles(p) {
  if (running) return { ok: false, error: '上一轮分区跑图还没结束' };
  const blocks = Array.isArray(p.blocks) ? p.blocks : [];
  if (!blocks.length) return { ok: false, error: '没有分块' };
  if (blocks.length > 64) return { ok: false, error: '块数太多（最多 64 块）' };
  if (!p.image) return { ok: false, error: '没有画面数据，请先「读取画面」' };
  const dedicated = p.provider === 'evolink' && p.model === 'gemini-nano-banana-3-upscale';
  const upscale = dedicated || p.runMode === 'upscale';
  if (!upscale && !(p.prompt || '').trim()) return { ok: false, error: '提示词为空' };

  let base;
  try { base = nativeImage.createFromDataURL('data:' + (p.mime || 'image/jpeg') + ';base64,' + p.image); } catch (e) { base = null; }
  if (!base || base.isEmpty()) return { ok: false, error: '画面数据损坏，请重新读取' };
  const sz = base.getSize();
  const sel = p.selection || { left: 0, top: 0, right: sz.width, bottom: sz.height };
  const docW = Math.max(1, sel.right - sel.left);
  const docH = Math.max(1, sel.bottom - sel.top);
  const sx = sz.width / docW;
  const sy = sz.height / docH;

  const perBlock = upscale ? 1 : Math.min(8,require('./generation-limits').countFor(p.attrs?.size||p.size,p.count));
  const params = {
    prompt: p.prompt,
    ratio: p.ratio || 'Auto',
    provider: p.provider,
    model: p.model,
    size: p.size,
    fromCard: 'tile',
  };
  if (p.attrs && typeof p.attrs === 'object') Object.assign(params, p.attrs);
  if (upscale) {
    if (dedicated) params.model = 'gemini-nano-banana-3';
    params.prompt = '';
    params.imageOperation = 'upscale';
    params.size = p.upscaleSize || p.size;
    if (!['2K', '4K', '8K'].includes(params.size)) return { ok: false, error: '请选择 2K、4K 或 8K 超分' };
  }



  const rvb = (ctx.resolveGen && ctx.resolveGen(params)) || null;
  const provId = (rvb && rvb.prov) || params.provider || '';
  const modelId = (rvb && rvb.model) || params.model || '';
  const sizeId = (rvb && rvb.effSize) || params.size || '';
  if (upscale && (!rvb?.meta?.imageActions?.[modelId]?.upscale || sizeId !== params.size))
    return { ok: false, error: '当前渠道或模型不支持所选超分档位' };
  if (upscale && !rvb.key) return { ok: false, error: '请先填写渠道 Key' };

  const token = ++seq;
  running = { token, stop: false };
  const total = blocks.length * perBlock;
  const counters = { made: 0, place: 0, placed: 0, fail: 0 };
  const blockFolders = new Array(blocks.length).fill(null);
  const blockSeen = new Array(blocks.length).fill(false);
  let firstErr = '';
  const madeFiles = [];
  const t0 = Date.now();
  const batchId = ctx.genBatchId ? ctx.genBatchId() : 'tile' + token;
  const runDir = runFolder();

  const alignOn = !(ctx.config && ctx.config.gen && ctx.config.gen.autoAlignOn === false);
  const calOn = !(ctx.config && ctx.config.gen && ctx.config.gen.autoCalOn === false);

  const progress = (extra) => ctx.broadcast('tile-progress', Object.assign({ token, total, made: counters.made, placed: counters.placed, fail: counters.fail, block: 0, blockCount: blocks.length }, extra));

  const env = {
    sz, base, sel, sx, sy, params, perBlock, runDir, batchId, token, provId, modelId, sizeId, alignOn, calOn,
    progress, counters, blockTotal: blocks.length, total,
    docId: p.docId != null ? p.docId : null,
    groupDoc: p.docId != null ? p.docId : null,
  };

  const provLabel = (rvb && rvb.meta && rvb.meta.label) || provId;
  if (upscale) {
    try {
      const crops = blocks.map(b => {
        if (![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w <= 0 || b.h <= 0) throw new Error('分块位置无效，请重新读取画面');
        return { left: Math.round(sel.left + Math.max(0,b.x) / sx), top: Math.round(sel.top + Math.max(0,b.y) / sy),
          right: Math.round(sel.left + Math.min(sz.width,b.x + b.w) / sx), bottom: Math.round(sel.top + Math.min(sz.height,b.y + b.h) / sy) };
      });
      env.upscaleJobs = await require('./tile-upscale').captureBlocks(env, crops, () => running?.stop);
      env.tileTasks = [];
    } catch (e) {
      running = null;
      return { ok: false, error: e.message || '读取原始分块失败' };
    }
  }
  olog('🪟 分区跑图开始：' + blocks.length + ' 块 × ' + perBlock + ' 张 = ' + total + ' 张 · [' + provLabel + ' / ' + ((rvb && rvb.mconf && rvb.mconf.name) || modelId) + ' / ' + sizeId + '] · 比例 ' + params.ratio + ' · 文档 ' + Math.round(docW) + '×' + Math.round(docH));
  progress({ phase: 'start' });

  let parentId = null;
  try {
    for (let i = 0; i < blocks.length; i++) {
      if (!running || running.stop) break;
      const r = await genOneBlock(env, blocks[i], i + 1);
      blockSeen[i] = true;
      madeFiles.push(...r.files);
      if (r.error && !firstErr) firstErr = r.error;
      if (r.stopped) break;


      if (r.layerIds.length) {
        const mf = await makeFolder(env.groupDoc, r.layerIds, folderName(i + 1));
        if (mf.ok && mf.id) blockFolders[i] = mf.id;
        else if (!mf.skip) olog('🗂 第' + (i + 1) + '块的文件夹没建成：' + (mf.error || '未知原因') + '（图已经贴上，在面板里是散层）', 'err');
      }
      progress({ phase: 'block-result', block: i + 1, made: r.made, placed: r.placed, folder: blockFolders[i] != null });
    }


    if (blockFolders.some((v) => v != null)) {
      const gr = await stackFolders(env.groupDoc, blockFolders);
      if (gr.ok) {
        parentId = gr.parentId || null;
        const nFolder = blockFolders.filter((v) => v != null).length;
        olog('🗂 已按块归到 ' + nFolder + ' 个小文件夹（第1块…第' + blocks.length + '块），外面套「' + PARENT_NAME + '」', 'ok');
        progress({ phase: 'grouped', grouped: nFolder, folders: nFolder });
      } else if (!gr.skip) {
        olog('🗂 套大文件夹失败：' + (gr.error || '未知原因') + '（各块的小文件夹还在，只是没套在一起）', 'err');
      }
    }
  } finally {
    const stopped = !running || running.stop;
    running = null;
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const tail = stopped ? '已中止' : (counters.fail ? '有 ' + counters.fail + ' 张失败' : '全部完成');
    olog('🪟 分区跑图结束：生成 ' + counters.made + ' / 贴回 ' + counters.placed + ' / 失败 ' + counters.fail + ' · 用时 ' + secs + ' 秒 · ' + tail, counters.fail || stopped ? 'err' : 'ok');


    lastRun = {
      token,
      upscaleJobs: env.upscaleJobs, tileTasks: env.tileTasks,
      docId: env.groupDoc,
      parentId,
      folders: blockFolders.slice(),
      blocks: blocks.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })),
      sel, sx, sy,
      image: p.image, mime: p.mime || 'image/jpeg',
      params, perBlock, runDir, blockTotal: blocks.length,
      provId, modelId, sizeId, alignOn, calOn,
    };

    const missing = blockFolders.map((v, i) => (blockSeen[i] && v == null) ? i + 1 : null).filter(Boolean);
    progress({ phase: 'done', stopped, files: madeFiles.slice(-8), missing, folders: blockFolders.map((v) => v != null) });
  }

  return { ok: counters.made > 0, made: counters.made, placed: counters.placed, fail: counters.fail, total, error: firstErr || undefined, missing: blockFolders.map((v, i) => (blockSeen[i] && v == null) ? i + 1 : null).filter(Boolean) };
}





async function rerunBlock(idx) {
  if (running) return { ok: false, error: '还在跑，等这一轮结束再重跑' };
  const R = lastRun;
  if (!R) return { ok: false, error: '没有上一轮的记录（软件或页面重启过），请重新点「生成」跑一遍' };
  const i = Number(idx);
  if (!(i >= 0 && i < R.blocks.length)) return { ok: false, error: '没有第 ' + (Number(idx) + 1) + ' 块' };
  if (!R.image) return { ok: false, error: '上一轮的画面数据没了，请重新读取画面' };

  let base;
  try { base = nativeImage.createFromDataURL('data:' + (R.mime || 'image/jpeg') + ';base64,' + R.image); } catch (e) { base = null; }
  if (!base || base.isEmpty()) return { ok: false, error: '上一轮的画面数据坏了，请重新读取画面' };
  const sz = base.getSize();

  const token = ++seq;
  running = { token, stop: false };
  const counters = { made: 0, placed: 0, fail: 0 };
  const no = i + 1;
  const progress = (extra) => ctx.broadcast('tile-progress', Object.assign({ token, rerun: true, blockCount: R.blockTotal || R.blocks.length, block: no, made: counters.made, placed: counters.placed, fail: counters.fail }, extra));
  const env = {
    sz, base, sel: R.sel, sx: R.sx, sy: R.sy, params: R.params, perBlock: R.perBlock, runDir: R.runDir,
    upscaleJobs: R.upscaleJobs, tileTasks: R.tileTasks,
    batchId: ctx.genBatchId ? ctx.genBatchId() : 'tileR' + token, token,
    provId: R.provId, modelId: R.modelId, sizeId: R.sizeId, alignOn: R.alignOn, calOn: R.calOn,
    progress, counters, blockTotal: R.blockTotal || R.blocks.length, total: R.perBlock,
    docId: R.docId, groupDoc: R.docId,
  };

  olog('🔁 分区跑图：重跑第' + no + '块（' + R.perBlock + ' 张）');
  progress({ phase: 'rerun-start' });

  let folderId = null, parentId = R.parentId;
  try {
    const r = await genOneBlock(env, R.blocks[i], no);
    if (r.stopped) return { ok: false, error: '已取消', stopped: true };
    if (!r.layerIds.length) {
      olog('🔁 第' + no + '块重跑还是没出图' + (r.error ? '：' + r.error : ''), 'err');
      progress({ phase: 'rerun-done', ok: false, error: r.error || '还是没出图' });
      return { ok: false, error: r.error || '还是没出图', made: r.made, fail: r.fail };
    }


    if (parentId != null) {
      const ug = await ungroupParent(env.groupDoc, parentId);
      if (!ug.ok) olog('🔁 大文件夹解散失败：' + (ug.error || '') + '，先把这块放到最上面', 'err');
      parentId = null;
    }

    const mf = await makeFolder(env.groupDoc, r.layerIds, folderName(no));
    if (!mf.ok || !mf.id) {
      olog('🔁 第' + no + '块的文件夹没建成：' + (mf.error || '未知原因') + '（图已经贴上，在面板里是散层）', 'err');
      progress({ phase: 'rerun-done', ok: false, error: '图贴上了，但文件夹没建成' });
      return { ok: false, error: '图贴上了，但文件夹没建成', made: r.made };
    }
    folderId = mf.id;

    const folders = R.folders.slice();
    folders[i] = folderId;
    const gr = await stackFolders(env.groupDoc, folders);
    if (gr.ok) {
      R.folders = folders;
      R.parentId = gr.parentId || null;
      olog('🗂 第' + no + '块已补进「' + PARENT_NAME + '」，小文件夹重新排好（第1块…第' + folders.length + '块）', 'ok');
      progress({ phase: 'rerun-done', ok: true, placed: r.placed });
      return { ok: true, made: r.made, placed: r.placed, folderId };
    }
    R.folders = folders;
    R.parentId = null;
    olog('🔁 第' + no + '块已贴回（文件夹在最上面），但重新套大文件夹失败：' + (gr.error || '未知原因'), 'err');
    progress({ phase: 'rerun-done', ok: true, placed: r.placed, warn: '没套回大文件夹' });
    return { ok: true, made: r.made, placed: r.placed, folderId, warn: '没套回大文件夹' };
  } catch (e) {
    const msg = (e && e.message) || String(e);
    olog('🔁 第' + no + '块重跑出错：' + msg, 'err');
    progress({ phase: 'rerun-done', ok: false, error: msg });
    return { ok: false, error: msg };
  } finally {
    running = null;
    const secs = ((Date.now() - Date.now()) / 1000).toFixed(1);
    void secs;
  }
}

ipcMain.handle('tile', async (_e, msg) => {
  const op = (msg && msg.op) || '';
  try {
    if (op === 'capture') return await capture();
    if (op === 'run') return await runTiles(msg || {});
    if (op === 'rerun') return await rerunBlock(msg && msg.block);
    if (op === 'stop') { if (running) { running.stop = true; return { ok: true }; } return { ok: true, idle: true }; }
    if (op === 'status') return { ok: true, running: !!running, last: lastRun ? { blocks: lastRun.blocks.length, folders: lastRun.folders.map((v) => v != null) } : null };
    return { ok: false, error: '未知操作 ' + op };
  } catch (e) {
    olog('[分区跑图] ' + ((e && e.message) || e), 'err');
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

ctx.tileRunning = () => !!running;
ctx.tileMakeFolder = makeFolder;
ctx.tileStackFolders = stackFolders;
ctx.tileUngroup = ungroupParent;
ctx.tileRun = runTiles;
ctx.tileRerun = rerunBlock;
