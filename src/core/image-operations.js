const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ipcMain, dialog, nativeImage } = require('electron');
const { PNG } = require('pngjs');
const ctx = require('./ctx');
const { providerMask, sourcePng, wireGeometry, alphaRect, needUpscaleStage } = require('./mask-image');
const { splitSizes, imageInputLimit } = require('../image-options');

const labels = { mask: '蒙版跑图', split: '拆分图层', multi: '多图回图', upscale: '超分放大' };
const capturing = new Set();
const placing = new Set();
const isTask = (t) => !!t.operationJob;
const closeRatio = (a, b) => Math.abs(a.width * b.height - a.height * b.width) <= 2 * Math.max(a.width, a.height, b.width, b.height);
const maxUpscaleGeometry = ({ width, height }) =>
  Math.min(width, height) >= 16 && Math.max(width, height) <= 16384 && width * height <= 8192 ** 2 && Math.max(width, height) <= 8 * Math.min(width, height);
const upscaleArea = { '2K': 2048 ** 2, '4K': 4096 ** 2, '8K': 8192 ** 2 };

function checkUpscaleInput({ width, height }, size) {
  if (width * height >= upscaleArea[size]) {
    const hint = size === '8K' ? '请换一张分辨率更低的源图' : '请选择更高档位，或换一张分辨率更低的源图';
    throw new Error('源图 ' + width + '×' + height + ' 已达到或超过 ' + size + ' 档。' + hint);
  }
  if (!maxUpscaleGeometry({ width, height })) throw new Error('超分支持短边至少 16px、长边不超过 16384px、比例在 1:8 至 8:1 的图片');
}

function liveFiles(tasks) {
  const files = [...capturing];
  for (const t of tasks) if (isTask(t) && (t.status === 'running' || placing.has(t.id))) {
    files.push(t.operationJob.baseFile, t.operationJob.maskPath, t.operationJob.binaryMask, ...t.operationJob.refs,
      t.stageFile, t.file, t.svgFile, ...(t.files || []));
  }
  return files.filter(Boolean);
}

function putOnWire(bytes, wire, fill) {
  const image = PNG.sync.read(bytes);
  const canvas = new PNG({ width: wire.width, height: wire.height });
  if (fill === 'white') canvas.data.fill(255);
  if (fill === 'black') for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
  PNG.bitblt(image, canvas, 0, 0, image.width, image.height, wire.x, wire.y);
  return PNG.sync.write(canvas);
}

async function captureRgbaInput(capture, maxEdge, antiMode) {
  const rawPath = path.join(ctx.genDir(), 'input_alpha_' + crypto.randomUUID() + '.raw');
  capturing.add(rawPath);
  try {
    await fs.promises.mkdir(path.dirname(rawPath), { recursive: true });
    await fs.promises.writeFile(rawPath, '');
    const r = await ctx.sendToPSAwait({ action: 'captureOperationImage',
      params: { source: 'canvas', rawPath, docId: capture.docId, selection: capture.selection, maxEdge } }, 45000);
    if (!r.ok || !r.result) throw new Error(r.error || '无法读取带 Alpha 的 PS 源图');
    return sourcePng(await fs.promises.readFile(rawPath), r.result, antiMode).toString('base64');
  } finally {
    await fs.promises.unlink(rawPath).catch(() => {});
    capturing.delete(rawPath);
  }
}

async function capture(mode, params, rv, size) {
  const id = crypto.randomUUID(), prefix = path.join(ctx.genDir(), 'input_operation_' + id);
  const rawPath = prefix + '.raw', binaryMask = prefix + '-mask.png';
  const baseFile = prefix + '.png';
  const files = [rawPath, baseFile, binaryMask];
  let selectionPath = null;
  files.forEach((file) => capturing.add(file));
  let ready = false;
  try {
    await fs.promises.mkdir(path.dirname(prefix), { recursive: true });
    let data, bytes, sourceLabel;
    const mainRefs = Array.isArray(params.refs) ? params.refs : [];
    const refs = mode === 'mask' ? mainRefs.filter(f => typeof f === 'string' && f).slice(0, 12) : [];
    if (mode === 'multi' && mainRefs.length) {
      const limit = imageInputLimit(rv) - 1;
      if (mainRefs.length > limit) throw new Error('PS 底图占 1 张，当前模型还可添加 ' + limit + ' 张主选参考图，已选 ' + mainRefs.length + ' 张');
      for (const [i, file] of mainRefs.entries()) {
        if (typeof file !== 'string' || !file) throw new Error('第 ' + (i + 1) + ' 张主选参考图无效，请重新添加');
        const copy = prefix + '-ref-' + (i + 1) + path.extname(file);
        files.push(copy);
        capturing.add(copy);
        try {
          await fs.promises.copyFile(file, copy);
          if (!(await fs.promises.stat(copy)).size) throw new Error('文件为空');
        } catch { throw new Error('读不到第 ' + (i + 1) + ' 张主选参考图「' + path.basename(file) + '」，请在参考图卡重新添加'); }
        refs.push(copy);
      }
    }
    const actions = rv.meta.imageActions[rv.model];
    const maskMode = actions.mask;
    const svg = mode === 'split' && params.splitFormat === 'svg';
    if (mode === 'mask') {
      await fs.promises.writeFile(rawPath, '');
      const response = await ctx.sendToPSAwait({ action: 'captureMaskedInput', params: { maskPath: rawPath } }, 45000);
      if (!response.ok || !response.result?.image) throw new Error(response.error || '请确认 PS 有选区并已加载新版桥接件');
      const { image, ...geometry } = response.result;
      data = geometry;
      bytes = nativeImage.createFromBuffer(Buffer.from(image, 'base64')).toPNG();
      sourceLabel = 'PS 当前选区';
    } else {
      await fs.promises.writeFile(rawPath, '');
      const source = params.imageSource === 'layer' ? 'layer' : 'canvas';
      const target = { source, rawPath, maxEdge: mode === 'upscale' ? 0 : 2048 };
      let snapshot;
      if (source === 'canvas') {
        const state = await ctx.sendToPSAwait({ action: 'docState', params: {} }, 10000);
        if (!state.ok || !state.result?.docId) throw new Error(state.error || state.result?.error || '没有打开的 PS 文档');
        target.docId = state.result.docId;
        if (state.result.selection) {
          selectionPath = prefix + '-selection.raw';
          files.push(selectionPath);
          capturing.add(selectionPath);
        }
      }
      if (selectionPath) {
        await fs.promises.writeFile(selectionPath, '');
        const r = await ctx.sendToPSAwait({ action: 'captureMaskedInput', params: { maskPath: selectionPath } }, 45000);
        if (!r.ok || !r.result?.maskBounds) throw new Error(r.error || '无法读取 Photoshop 选区');
        const { maskBounds: b, docId, docW, docH, session } = r.result;
        if (docId !== target.docId) throw new Error('取图期间 PS 文档已变化，请重试');
        snapshot = { b, docW, docH, session };
        target.selection = { left: b.left, top: b.top, right: b.left + b.width, bottom: b.top + b.height };
      }
      const response = await ctx.sendToPSAwait({ action: 'captureOperationImage', params: target }, 45000);
      if (!response.ok || !response.result) throw new Error(response.error || '无法读取源图，请检查 Photoshop 桥接件');
      data = response.result;
      if (mode === 'upscale') checkUpscaleInput(data, size);
      if (snapshot) {
        if (data.docId !== target.docId || data.session !== snapshot.session || data.docW !== snapshot.docW || data.docH !== snapshot.docH ||
          !Object.entries(target.selection).every(([key, value]) => data.crop?.[key] === value)) throw new Error('取图期间 PS 文档或画布已变化，请重新框选');
        data.maskBounds = snapshot.b;
      }
      bytes = sourcePng(await fs.promises.readFile(rawPath), data, 0, selectionPath && await fs.promises.readFile(selectionPath));
      sourceLabel = selectionPath ? 'PS 当前选区' : source === 'canvas' ? 'PS 全图' : data.sourceLabel;
      await fs.promises.unlink(rawPath);
    }
    if (!bytes.length) throw new Error('来源没有可用的图片');
    let wire = null;
    const seedream = mode === 'split' && actions.split === 'seedream';
    if (seedream && Math.max(data.width, data.height) > 16 * Math.min(data.width, data.height)) throw new Error('Seedream 拆层支持 1:16 至 16:1 的源图');
    if (seedream && data.width * data.height < 512 ** 2) {
      const scale = 512 / Math.sqrt(data.width * data.height);
      bytes = nativeImage.createFromBuffer(bytes).resize({ width: Math.ceil(data.width * scale), height: Math.ceil(data.height * scale) }).toPNG();
    }
    if ((mode === 'mask' && maskMode === 'local') || mode === 'multi' || (mode === 'split' && !svg && !seedream)) {
      wire = wireGeometry(data.width, data.height);
    }
    if (mode === 'mask' && maskMode === 'native' && (data.width < 512 || data.height < 512)) {
      const width = Math.max(512, data.width), height = Math.max(512, data.height);
      wire = { width, height, x: Math.floor((width - data.width) / 2), y: Math.floor((height - data.height) / 2), contentW: data.width, contentH: data.height };
    }
    if (wire) bytes = putOnWire(bytes, wire, mode === 'mask' ? 'white' : undefined);
    await fs.promises.writeFile(baseFile, bytes);
    if (mode === 'mask') {
      const gray = await fs.promises.readFile(rawPath);
      const binary = providerMask(gray, data.maskBounds, data.crop, data.width, data.height);
      await fs.promises.writeFile(binaryMask, wire ? putOnWire(binary, wire, 'black') : binary);
    }
    ready = true;
    return { ...data, id, baseFile, wire, svg, sourceLabel, seedream,
      maskMode: mode === 'mask' ? maskMode : null, maskPath: mode === 'mask' ? rawPath : selectionPath,
      binaryMask: mode === 'mask' ? binaryMask : null, refs };
  } finally {
    if (!ready) await Promise.allSettled(files.map((file) => fs.promises.unlink(file)));
    files.forEach((file) => capturing.delete(file));
  }
}

async function cropOutput(file, wire, rotateName) {
  if (!wire || (!wire.x && !wire.y && wire.width === wire.contentW && wire.height === wire.contentH)) return file;
  const image = nativeImage.createFromPath(file), s = image.getSize();
  if (!s.width || !s.height || !closeRatio(s, wire)) return file;
  const left = Math.round(wire.x * s.width / wire.width), top = Math.round(wire.y * s.height / wire.height);
  const right = Math.round((wire.x + wire.contentW) * s.width / wire.width), bottom = Math.round((wire.y + wire.contentH) * s.height / wire.height);
  const cut = image.crop({ x: left, y: top, width: right - left, height: bottom - top });
  if (cut.isEmpty()) throw new Error('结果去除上下文补边失败');
  const target = path.join(path.dirname(file), 'gen_operation_' + rotateName + '.png');
  await fs.promises.writeFile(target, cut.toPNG());
  return target;
}

async function alignSeedreamLayer(file, box, canvasSize, name) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isInteger)) throw new Error('渠道未返回有效的图层位置');
  const [left, top, right, bottom] = box;
  if (left < 0 || top < 0 || right > canvasSize.width || bottom > canvasSize.height || right <= left || bottom <= top) {
    throw new Error('渠道返回的图层位置超出底图');
  }
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) throw new Error('渠道返回的图层无法读取');
  const resized = image.resize({ width: right - left, height: bottom - top, quality: 'best' });
  const layer = PNG.sync.read(resized.toPNG());
  const canvas = new PNG(canvasSize);
  PNG.bitblt(layer, canvas, 0, 0, layer.width, layer.height, left, top);
  const target = path.join(path.dirname(file), 'gen_operation_' + name + '.png');
  await fs.promises.writeFile(target, PNG.sync.write(canvas));
  return target;
}

function hasTransparentPixels(file) {
  if (!/\.png$/i.test(file)) return false;
  const bitmap = nativeImage.createFromPath(file).toBitmap();
  for (let i = 3; i < bitmap.length; i += 4) if (bitmap[i] < 255) return true;
  return false;
}

function placedBounds(file, s, crop) {
  const rect = /\.(?:jpe?g)$/i.test(file) ? { left: 0, top: 0, right: s.width, bottom: s.height }
    : alphaRect(nativeImage.createFromPath(file).toBitmap(), s.width, s.height);
  if (!rect) return null;
  const x = (crop.right - crop.left) / s.width, y = (crop.bottom - crop.top) / s.height;
  return { left: crop.left + rect.left * x, top: crop.top + rect.top * y,
    right: crop.left + rect.right * x, bottom: crop.top + rect.bottom * y };
}

async function place(task, repeat = false) {
  if (task.status === 'placed' && !repeat) return { ok: true, placed: task.files?.length || 1 };
  if (task.status !== (repeat ? 'placed' : 'done') || task.noPlace || !task.file || !isTask(task)) return { ok: false, error: '没有可贴回的结果' };
  const job = task.operationJob;
  if (!job.docId || job.svg) return { ok: false, error: '此结果可在生图进度中右键保存' };
  if (placing.has(task.id)) return { ok: false, error: '这张正在贴回' };
  placing.add(task.id);
  try {
    const files = task.files || [task.file];
    if (task.kind === 'split' && files.length < 2) throw new Error('渠道只返回了一张合成图，可在生图进度中右键保存');
    if (job.maskPath && !fs.existsSync(job.maskPath)) throw new Error('原选区蒙版已从缓存移除');
    const warnings = task.outputNotice ? [task.outputNotice] : [];
    const items = files.map((file, i) => {
      const s = nativeImage.createFromPath(file).getSize();
      if (!s.width || !s.height) throw new Error('回图无法读取，可在生图进度中右键保存');
      let frame = job.crop;
      if (!closeRatio(s, job)) {
        if (!['multi', 'upscale'].includes(task.kind)) throw new Error('回图比例与原底图不一致，可在生图进度中右键保存');
        const w = frame.right - frame.left, h = frame.bottom - frame.top;
        const scale = Math.min(w / s.width, h / s.height);
        const dx = (w - s.width * scale) / 2, dy = (h - s.height * scale) / 2;
        frame = { left: frame.left + dx, top: frame.top + dy, right: frame.right - dx, bottom: frame.bottom - dy };
        warnings.push('结果 ' + (i + 1) + ' 比例与源图不同，已等比居中贴回');
      }
      return { path: file, bounds: task.kind === 'mask' ? job.crop : placedBounds(file, s, frame),
        name: task.kind === 'multi' ? '结果 ' + (i + 1) : task.kind === 'split' ? (i ? '前景 ' + i : '背景') : '来福 ' + labels[task.kind] };
    });
    const p = { placementId: job.id + '-' + task.id + (repeat ? '-' + crypto.randomUUID() : ''), docId: job.docId, docW: job.docW, docH: job.docH, session: job.session,
      items, maskPath: job.maskPath, maskBounds: job.maskBounds, groupName: ['multi', 'split'].includes(task.kind) ? '来福 ' + labels[task.kind] : undefined };
    let r = await ctx.sendToPSAwait({ action: 'placeOperationImages', params: p }, 45000);
    if (!r.ok && /对位残差/.test(r.error || '') && !task.noPlace) {
      ctx.olog('PS 对位未完成，使用原文件重新贴回一次');
      r = await ctx.sendToPSAwait({ action: 'placeOperationImages', params: p }, 45000);
    }
    if (!r.ok || r.result?.placed !== items.length) throw new Error(r.error || '贴回失败');
    ctx.genTaskUpdate(task, { status: 'placed', warnings, layerId: r.result?.layerIds?.[0], layerDoc: job.docId });
    return { ok: true, placed: items.length };
  } catch (e) {
    const error = e.message || String(e);
    ctx.genTaskUpdate(task, { warnings: [task.outputNotice, labels[task.kind] + '贴回：' + error].filter(Boolean) });
    ctx.olog('⬇ ' + error + ' · 结果保留在进度卡', 'err');
    return { ok: false, error };
  } finally { placing.delete(task.id); }
}

function operationPrompt(task) {
  const { kind, prompt, operationJob: job } = task;
  if (kind === 'upscale') return '';
  if (kind === 'multi') return [prompt,
    job.refs?.length && 'The first input image is the Photoshop source. Subsequent input images are references in the order provided. Use them as directed in the request.',
    'Return each requested output as a separate image, in the order requested. Match the source framing and preserve the position and scale of its contents across all outputs. Do not combine the outputs into a grid or contact sheet.',
  ].filter(Boolean).join('\n');
  if (job.svg) return prompt || 'Convert this image into an editable layered SVG. Preserve the layout and make text editable.';
  if (job.seedream) return prompt || '将主体与装饰拆成独立透明图层，保留原位置，并补全底图。';
  if (kind === 'split') return ['Decompose the provided image into separate images, all on the same full-size canvas and at their original positions. Return the inpainted background first, then separate transparent foreground PNG layers in bottom-to-top order. Keep each layer aligned and do not crop to subject bounds.', prompt].filter(Boolean).join('\n');
  if (job.maskMode === 'local') return ['Edit the first image. The second image is a black and white editing guide, white marks the edit region. Preserve the canvas framing and keep the source layout. Do not draw the guide into the result.', prompt].join('\n');
  return prompt;
}

async function request(task, input, size) {
  const job = task.operationJob, kind = job.svg ? 'svg' : task.kind;
  const resuming = task.remoteId;
  let source = task.provider === 'grs' ? { resumeGrsTaskId: resuming } : { resumeEvolinkTaskId: resuming };
  if (!resuming) {
    for (const ref of job.refs) await fs.promises.access(ref);
    let bytes = await fs.promises.readFile(input);
    let mime = /\.jpe?g$/i.test(input) ? 'image/jpeg' : /\.webp$/i.test(input) ? 'image/webp' : 'image/png';
    if (task.provider === 'aji' && ['split', 'multi'].includes(kind) && mime === 'image/png' && bytes.length >= 4 * 1024 * 1024) {
      try {
        const compact = await ctx.imgwork.losslessWebpForUpload(bytes, mime, bytes.length - 1);
        if (compact) {
          ctx.dlog('[AJI] 原图无损压缩 ' + bytes.length + ' → ' + compact.length + ' 字节');
          bytes = compact;
          mime = 'image/webp';
        }
      } catch (e) { ctx.dlog('[AJI] 无损编码未完成，沿用 PNG：' + e.message); }
    }
    const pixels = kind === 'upscale' && task.provider === 'evolink' ? { inputBuffer: bytes } : { inputImage: bytes.toString('base64') };
    source = { ...pixels, inputMime: mime,
      refs: job.refs, maskFile: job.maskMode === 'native' ? job.binaryMask : undefined, guideFile: job.maskMode === 'local' ? job.binaryMask : undefined };
  }
  if (task.noPlace) throw new Error('任务已移除');
  const shape = job.wire || job, pixels = shape.width * shape.height;
  const outputGeometry = !job.wire && pixels >= 512 ** 2 && pixels <= 2048 ** 2 && Math.max(shape.width, shape.height) <= 8 * Math.min(shape.width, shape.height)
    ? shape.width + 'x' + shape.height : undefined;
  const rememberRemote = id => { task.remoteId = id; ctx.flushTasks(); };
  const r = await ctx.generateOne({
    ...source, provider: task.provider, model: task.model, size, prompt: operationPrompt(task), imageOperation: kind,
    ratio: job.wire?.ratio, thinking: task.thinking, outputGeometry, singleResult: !['split', 'multi'].includes(task.kind),
    onEvolinkTask: rememberRemote, onGrsTask: rememberRemote,
  });
  if (!r.ok) {
    if (r.remoteFailed) task.remoteId = null;
    throw new Error(r.error || '图像任务失败');
  }
  return r;
}

async function generate(task, options = {}) {
  const job = task.operationJob;
  ctx.genTaskUpdate(task, { status: 'running', error: null, warnings: [] });
  try {
    if (task.kind === 'upscale') checkUpscaleInput(job, task.size);
    let input = job.baseFile;
    if (task.kind === 'upscale' && task.size === '8K' && needUpscaleStage(job.width, job.height)) {
      if (!task.stageFile) {
        ctx.olog('▶ 超分第一步：升到 2K，再请求 8K');
        const stage = await request(task, input, '2K');
        ctx.genTaskUpdate(task, { stageFile: stage.file, remoteId: null });
        ctx.flushTasks();
      }
      input = task.stageFile;
      const stage = nativeImage.createFromPath(input).getSize();
      if (needUpscaleStage(stage.width, stage.height)) throw new Error('第一步回图仍低于渠道的 8K 输入门槛，已保留此次放大图');
    }
    const r = await request(task, input, task.size);
    const originals = ['split', 'multi'].includes(task.kind) ? r.files || [r.file] : [r.file];
    const baseSize = r.layerBoxes && nativeImage.createFromPath(originals[0]).getSize();
    const files = [];
    for (const [i, file] of originals.entries()) {
      const name = task.id + '-' + i;
      files.push(baseSize && i ? await alignSeedreamLayer(file, r.layerBoxes[i], baseSize, name) : await cropOutput(file, job.wire, name));
    }
    if (task.kind === 'split' && !job.svg && (files.length < 2 || !files.slice(1).some(hasTransparentPixels))) {
      throw new Error('渠道未返回可用的透明前景图层');
    }
    const output = nativeImage.createFromPath(files[0]).getSize();
    if (!output.width || !output.height) throw new Error('渠道回图无法解码，请重新取回原任务');
    if (options.collect) files[0] = options.collect(files[0]);
    const patch = { status: 'done', file: files[0], files, svgFile: r.svgFile || null, outputWidth: output.width, outputHeight: output.height };
    if (task.kind === 'upscale' && output.width * output.height <= job.width * job.height) {
      patch.outputNotice = '源图 ' + job.width + '×' + job.height + '，回图 ' + output.width + '×' + output.height + '，像素未增加，已保留渠道原图';
      patch.warnings = [patch.outputNotice];
      ctx.olog(patch.outputNotice);
    }
    ctx.genTaskUpdate(task, patch);
    if (!options.deferPlace && job.docId && !job.svg && ctx.config.gen.autoReturn !== false && !task.holdPlace && !task.noPlace) await place(task);
    return { ok: true };
  } catch (e) {
    const error = e.code === 'ENOENT' ? '原始输入已从缓存移除，请重新采集后再生成' : (e.message || String(e));
    ctx.genTaskUpdate(task, { status: 'error', error });
    return { ok: false, error };
  }
}

async function run(params, count) {
  const mode = params.runMode;
  const rv = ctx.resolveGen(params);
  const actions = rv.meta.imageActions?.[rv.model];
  const modelInfo = rv.mconf || rv.pc?.modelInfo?.[rv.model];
  const sizes = splitSizes(actions, mode === 'split' ? params.splitFormat : null, modelInfo?.sizes || ['1K', '2K', '4K']);
  const defaultSplit = ['gemini', 'seedream'].includes(actions?.split) ? '1K' : '2K';
  const usesSize = ['split', 'multi'].includes(mode);
  const size = mode === 'upscale' ? params.upscaleSize : usesSize ? params.size || defaultSplit : '2K';
  if (usesSize && !sizes.includes(size)) return { ok: false, error: labels[mode] + '支持 ' + sizes.join('、') };
  if (mode === 'upscale' && !['2K', '4K', '8K'].includes(size)) return { ok: false, error: '请选择 2K、4K 或 8K 放大档位' };
  if (!actions?.[mode] || (params.splitFormat === 'svg' && mode === 'split' && !actions.svg)) return { ok: false, error: '当前渠道和模型不支持该图像操作' };
  if (!rv.key) return { ok: false, error: '请先填写 ' + rv.meta.label + ' 的 Key' };
  const bridge = ctx.bridgeVer?.();
  if (mode === 'multi' && !String(params.prompt || '').trim()) return { ok: false, error: '请在提示词里写出要分别生成哪些图' };
  if (mode !== 'mask' && params.imageSource && !['auto', 'layer', 'canvas', 'selection'].includes(params.imageSource)) {
    return { ok: false, error: '请选择跟随 PS 选区或 PS 当前图层作为源图' };
  }
  if (bridge > 0 && bridge < 81) {
    return { ok: false, error: '当前 PS 桥接件版本为 v' + bridge + '，请重启开发版和 Photoshop 以加载新版桥接件' };
  }
  if (mode === 'mask' && !params.prompt) return { ok: false, error: '请填写要做的局部修改' };
  let job;
  try { job = await capture(mode, params, rv, size); }
  catch (e) {
    let error = e.message || String(e);
    if (bridge === 81 && /-32005/.test(error)) error = '请重启开发版和 Photoshop 加载 v82，以读取 16 位图层（PS -32005）';
    const source = mode === 'mask' ? 'PS 当前选区' : params.imageSource === 'layer' ? 'PS 当前图层' : '跟随 PS 选区';
    ctx.olog('✗ ' + labels[mode] + '取图失败 · ' + source + ' · ' + size + ' · ' + error, 'err');
    return { ok: false, error };
  }
  const total = mode === 'mask' ? Math.max(1, Math.min(100, Math.round(Number(count) || 1))) : 1;
  const batchId = ctx.genBatchId();
  const tasks = Array.from({ length: total }, () => ctx.genTaskAdd({
    batchId, kind: mode, provider: rv.prov, model: rv.model, size, prompt: params.prompt || '',
    docId: job.docId || null, selection: job.crop || null, inputFile: job.baseFile, operationJob: job,
    thinking: mode === 'upscale' ? '' : params.thinking || '', promptSrc: params.promptSrc || null, ctl: params.ctlSnap || null,
  }));
  ctx.olog('▶ ' + labels[mode] + ' · ' + job.sourceLabel + ' · ' + job.width + '×' + job.height + ' · ' + rv.meta.label);
  let done = 0, fail = 0, lastError;
  const pending = tasks.slice();
  await Promise.all(Array.from({ length: Math.min(4, total) }, async () => {
    while (pending.length) {
      const r = await generate(pending.shift());
      if (r.ok) done++;
      else { fail++; lastError = r.error; ctx.olog('✗ ' + labels[mode] + '：' + lastError, 'err'); }
    }
  }));
  ctx.broadcast('billing', { provider: rv.prov, cost: null, currency: rv.meta.currency, done, fail });
  return { ok: done > 0, error: done > 0 ? undefined : lastError, done, fail, total };
}

async function exportResult(task) {
  const files = task.gifFile ? [task.gifFile] : task.svgFile ? [task.svgFile, ...(task.files || [task.file])] : task.files || [task.file || task.stageFile];
  if (!files[0] || files.some((f) => !f || !fs.existsSync(f))) return { ok: false, error: '结果文件已从缓存移除' };
  const selected = await dialog.showOpenDialog({ title: '选择结果保存位置', properties: ['openDirectory', 'createDirectory'] });
  if (selected.canceled) return { ok: false };
  const names = [];
  for (const file of files) {
    const original = path.parse(file);
    let number = 0;
    for (;;) {
      const dest = path.join(selected.filePaths[0], original.name + (number ? '-' + number : '') + original.ext);
      try {
        if (path.resolve(file) !== path.resolve(dest)) await fs.promises.copyFile(file, dest, fs.constants.COPYFILE_EXCL);
        names.push(dest);
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        number++;
      }
    }
  }
  return { ok: true, files: names };
}

const manualBatches = new Set();
async function returnBatch(id, repeat) {
  const tasks = ctx.getGenTasks();
  const first = tasks.find(t => t.id === id);
  if (!first) return { ok: false, error: '任务已移除' };
  const key = first.batchId || first.id;
  await ctx.waitForCorrections?.(key);
  if (manualBatches.has(key)) return { ok: false, error: '本批正在回传' };
  if ((first.kind === 'tile' || first.tileBlock) && ctx.tileRunning?.()) return { ok: false, error: '请等分区贴回完成' };
  const batch = tasks.filter(t => (t.batchId || t.id) === key && t.file && t.status === (repeat ? 'placed' : 'done')
    && (!t.noPlace || t.kind === 'tile') && t.kind !== 'video' && !t.operationJob?.svg).reverse();
  if (!batch.length) return { ok: false, error: '当前没有可回传的结果' };
  manualBatches.add(key);
  let placed = 0;
  try {
    for (const t of batch) {
      if (!tasks.includes(t) || t.status !== (repeat ? 'placed' : 'done')) continue;
      let result;
      if (isTask(t)) result = await place(t, repeat);
      else if (t.kind === 'text') {
        result = t.textReturn === 'canvas' ? await ctx.placeTextResults([repeat ? { ...t, status: 'done' } : t]) : await ctx.openTextResult(t);
      } else if (t.kind === 'relight' && ctx.relightPlaceLayers) {
        result = await ctx.relightPlaceLayers([t.file], { docId: t.docId, selection: t.selection }, t.blend, t.opacity);
      } else {
        result = await ctx.placeWithRetry('placeBatch', { paths: [t.file], docId: t.docId || null, selection: t.selection || null, antiMode: t.antiMode || 0, group: false }, 0);
      }
      if (!result?.ok) return { ok: false, placed, error: result?.error || '回传失败，原图已保留' };
      if (t.status === 'done') ctx.genTaskUpdate(t, { status: 'placed' });
      placed++;
    }
    return { ok: !!placed, placed };
  } catch (e) { return { ok: false, placed, error: e.message }; }
  finally { manualBatches.delete(key); }
}

ipcMain.handle('image-operation-action', async (_e, { id, action } = {}) => {
  if (action === 'repeat-batch' || action === 'return-batch') return returnBatch(id, action === 'repeat-batch');
  const task = ctx.getGenTasks().find((t) => t.id === id && (isTask(t) || (action === 'export' && t.gifFile) || (t.originalFile && ['export-original','export'].includes(action)) || (t.kind === 'text' && ['open', 'export', 'place'].includes(action))));
  if (!task) return { ok: false, error: '找不到原图像任务' };
  try {
    if (action === 'open' && task.kind === 'text' && task.file) return await ctx.openTextResult(task);
    if (action === 'place' && task.kind === 'text') return task.textReturn === 'canvas' ? await ctx.placeTextResults([task]) : { ok: false, error: '此文生图任务的回图位置为新建文档' };
    if (action === 'place') return place(task);
    if (action === 'export-original' && task.originalFile) return await exportResult({file:task.originalFile});
    if (action === 'export') return await exportResult(task);
    if (action === 'retry' && task.status === 'error' && !task.file) return await generate(task);
    return { ok: false, error: '当前任务不能执行这个操作' };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});

module.exports = { isTask, run, generate, checkUpscaleInput, place, placedBounds, liveFiles, captureRgbaInput };
