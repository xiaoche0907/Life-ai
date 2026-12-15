'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const ctx = require('./ctx');
const { sourcePng } = require('./mask-image');
const operations = require('./image-operations');


async function captureBlocks(env, crops, stopped) {
  if (!env.docId) throw new Error('请重新从 PS 读取画面');
  for (const [i, crop] of crops.entries()) {
    try { operations.checkUpscaleInput({ width: crop.right - crop.left, height: crop.bottom - crop.top }, env.sizeId); }
    catch (e) { throw new Error('第 ' + (i + 1) + ' 块 · ' + e.message); }
  }
  const jobs = [];
  try {
    for (const [i, selection] of crops.entries()) {
      if (stopped()) throw new Error('已停止读取分块');
      env.progress({ phase: 'capturing', block: i + 1 });
      const id = randomUUID(), baseFile = path.join(env.runDir, 'tile_in_' + id + '.png');
      const rawPath = baseFile + '.raw';
      await fs.promises.writeFile(rawPath, '');
      try {
        const r = await ctx.sendToPSAwait({ action: 'captureOperationImage',
          params: { docId: env.docId, source: 'canvas', selection, maxEdge: 0, rawPath } }, 45000);
        if (!r?.ok || !r.result) throw new Error(r?.error || 'PS 读取分块失败');
        const d = r.result, first = jobs[0];
        if (d.docId !== env.docId || !d.session || (first && (d.session !== first.session || d.docW !== first.docW || d.docH !== first.docH))
          || !Object.entries(selection).every(([key, value]) => d.crop?.[key] === value)
          || d.width !== selection.right - selection.left || d.height !== selection.bottom - selection.top)
          throw new Error('PS 画布或分块尺寸已变化，请重新读取画面');
        const bytes = sourcePng(await fs.promises.readFile(rawPath), d);
        await fs.promises.writeFile(baseFile, bytes);
        jobs.push({ ...d, id, baseFile, sourceLabel: '第 ' + (i+1) + ' 块', refs: [], wire: null, svg: false });
      } finally { await fs.promises.unlink(rawPath).catch(() => {}); }
    }
    return jobs;
  } catch (e) {
    await Promise.allSettled(jobs.map(job => fs.promises.unlink(job.baseFile)));
    throw e;
  }
}

async function upscaleBlock(env, no, collect) {
  const job = env.upscaleJobs[no-1], progress = env.progress;
  const out = { files: [], layerIds: [], made: 0, placed: 0, fail: 0, error: '' };
  const prior = ctx.getGenTasks().find(t => t.id === env.tileTasks[no-1]);
  const task = prior && ['error','done','placed'].includes(prior.status) ? prior : ctx.genTaskAdd({
    batchId: env.batchId, kind: 'upscale', tileBlock: no, tag: job.sourceLabel, prompt: '',
    docId: job.docId, selection: job.crop, operationJob: job, inputFile: job.baseFile, hasInput: true,
    provider: env.provId, model: env.modelId, size: env.sizeId,
  });
  env.tileTasks[no-1] = task.id;
  progress({ block: no, phase: 'generating', k: 1 });
  if (task.status !== 'done' && task.status !== 'placed') {
    const r = await operations.generate(task, { deferPlace: true, collect });
    if (!r.ok) {
      out.fail = 1; env.counters.fail++; out.error = r.error;
      progress({ block: no, phase: 'error', error: r.error });
      ctx.olog(job.sourceLabel + ' 超分失败 · ' + r.error, 'err');
      return out;
    }
  }
  out.files.push(task.file); out.made = 1; env.counters.made++;
  progress({ block: no, phase: 'made' });
  const placed = await operations.place(task);
  if (placed.ok) {
    out.placed = 1; env.counters.placed++;
    if (task.layerId != null) out.layerIds.push(task.layerId);
    progress({ block: no, phase: 'placed' });
  } else {
    out.error = placed.error;
    progress({ block: no, phase: 'place-fail', error: placed.error });
  }
  return out;
}

module.exports = { captureBlocks, upscaleBlock };
