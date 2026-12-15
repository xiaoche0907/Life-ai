'use strict';
const { Worker } = require('node:worker_threads');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs'),
  path = require('node:path');
const io = fs.promises;
const load = require('./studio-load');
const MiB = 1024 * 1024;
function serial() {
  let end = Promise.resolve();
  return (work) => {
    const next = end.then(work);
    end = next.catch(() => {});
    return next;
  };
}
function adaptiveLane() {
  const queue = [];
  let active = 0;
  function pump() {
    const limit = load.current().lanes;
    while (active < limit && queue.length) {
      const next = queue.shift();
      active++;
      Promise.resolve()
        .then(load.breathe)
        .then(next.work)
        .then(next.resolve, next.reject)
        .finally(() => {
          active--;
          pump();
        });
    }
  }
  return (work) =>
    new Promise((resolve, reject) => {
      queue.push({ work, resolve, reject });
      pump();
    });
}
const grab = serial(),
  processPixels = serial();
function modeFor(rv, settings) {
  if (!['aji', 'momo', 'google', 'evolink', 'grs'].includes(rv.prov) || !/nano-banana-?3$/i.test(rv.model)) return null;
  if (settings.transferMode === 'legacy') return null;
  return settings.transferMode === 'strict' ? 'strict' : 'auto';
}
function pixelWorker() {
  const w = new Worker(path.join(__dirname, 'large-pixels-worker.js'));
  let pending, failed;
  const fail = (e) => {
    failed = e;
    pending?.reject(e);
    pending = null;
  };
  w.on('error', fail);
  w.on('exit', (code) => fail(new Error('图片处理进程已退出 ' + code)));
  w.on('message', (message) => {
    const p = pending;
    pending = null;
    if (message.error) p.reject(new Error(message.error));
    else p.resolve(message.value);
  });
  const run = (op, args = {}) =>
    new Promise((resolve, reject) => {
      if (failed) return reject(failed);
      if (pending) return reject(Error('图片处理冲突'));
      pending = { resolve, reject };
      if (op === 'correct') args = { ...args, rasterPixels: load.current().rasterPixels };
      w.postMessage({ op, args });
    });
  return { run, stop: () => w.terminate() };
}
async function withWorker(work) {
  const w = pixelWorker();
  try {
    return await work(w.run);
  } finally {
    await w.stop();
  }
}
function remove(file) {
  return io.unlink(file).catch(() => {});
}
async function free(dir, bytes) {
  const stat = await io.statfs(dir);
  if (stat.bavail * stat.bsize < bytes + 256 * MiB)
    throw Error('缓存盘空间不足，请至少留出 ' + Math.ceil(bytes / MiB + 256) + ' MB');
}
async function take(ctx, dir, opts, mode, hooks = {}) {
  return grab(() =>
    withWorker(async (run) => {
      const modern = ctx.bridgeVer() >= 85;
      if (!modern && mode === 'strict') throw Error('严格无损需要新版 PS 桥接，请重启 Photoshop');
      const ask = async (action, params) => {
        const resp = await ctx.sendToPSAwait({ action, params }, 30000);
        if (!resp?.ok || !resp.result) throw Error(resp?.error || 'PS 没有返回图像');
        return resp.result;
      };


      const ps = await ask('captureInput', { ...opts, antiMode: 0, maxEdge: hooks.preview ? 448 : 256, metadataOnly: !hooks.preview });
      if (!ps.selection) throw Error('请在 PS 里框选生成区域，或开启无选区默认跑全图');
      const { left, top, right, bottom } = ps.selection;
      const sw = right - left, sh = bottom - top;
      if (![sw, sh].every((n) => Number.isInteger(n) && n > 0 && n <= 300000))
        throw Error('PS 选区尺寸无效');
      if (ps.depth === 32) throw Error('32 位浮点画面无法直接传给该模型，请用 16 位副本');
      const depth = ps.depth || 8;
      const limit = require('./upload-precision').edge({ transferMode:mode, uploadPrecision:hooks.edge });
      const {width,height,scaled} = require('./upload-precision').capture(sw, sh, limit, depth, load.current());
      if (hooks.preview) await hooks.preview(ps);
      ps.image = null;
      if (mode === 'strict' && opts.antiMode >= 2)
        throw Error('色相变换会改变像素，请关闭抗截断色相或改用智能原图');
      await io.mkdir(dir, { recursive: true });
      await free(dir, ((width * height * 4 * depth) / 8) * 1.03);
      const base = path.join(dir, 'input_' + randomUUID());
      const rawPath = base + '.strip',
        file = base + '.png',
        part = file + '.part';
      const alpha = true;
      const flip = [1, 3].includes(opts.antiMode);
      const band = Math.max(
        1,
        Math.min(4096, Math.floor((load.current().bandMiB * MiB) / ((width * 4 * depth) / 8)))
      );
      const step = scaled ? height : band;
      let session,
        progress = -1;
      const report = (value) => ctx.broadcast?.('original-capture', value);
      try {
        report('读取原图');
        await io.writeFile(rawPath, '', { flag: 'wx' });
        await run('start', { file: part, width, height, depth, alpha, anti: opts.antiMode || 0 });
        for (let offset = 0; offset < height; offset += step) {
          const rows = Math.min(step, height - offset);
          const sourceRows = scaled ? sh : rows;
          const y = scaled ? top : flip ? bottom - offset - rows : top + offset;
          const info = await ask('captureOperationImage', {
            docId: ps.docId,
            historyId: ps.historyId,
            nativeDepth: modern,
            source: 'canvas',
            rawPath,
            selection: { left, top: y, right, bottom: y + sourceRows },
            maxEdge: Math.max(width, rows),
          });
          if (info.docId !== ps.docId || (session && session !== info.session)) throw Error('PS 原文档已变化');
          session = info.session;
          await run('strip', { rawPath, info, height: rows, band });
          const tick = Math.floor(((offset + rows) * 20) / height);
          if (tick !== progress) report('读图 ' + tick * 5 + '%');
          progress = tick;
        }
        await run('finish');
        await io.rename(part, file);
        report('生成预览');
        const pv = await run('preview', { file });
        ctx.olog(
          (!scaled ? 'PS 原尺寸 ' : 'PS 上传副本 ' + sw + '×' + sh + ' → ') +
            width +
            '×' +
            height +
            ' · ' +
            depth +
            ' 位 sRGB · 无损 PNG' +
            (modern ? '' : ' · 旧版桥接 8 位')
        );
        return {
          ...ps,
          depth,
          image: null,
          mime: 'image/png',
          srgb: true,
          inputFile: file,
          inputThumb: pv.thumb,
          ...(scaled ? { captureFrom: sw + '×' + sh } : {}),
          proxy: pv.proxy,
        };
      } finally {
        report('');
        await run('cancel').catch(() => {});
        await remove(rawPath);
        await remove(part);
      }
    })
  );
}



const envelopes = {
  aji:     { edge:40960, pixels:40960*5120, wire:64*MiB },
  momo:    { edge:32768, pixels:32768*4096, inline:64*MiB },
  evolink: { edge:65536, pixels:32768*8192, targetPixels:40960*5120, file:20e6 },
  grs:     { edge:40960, pixels:40960*5120, inline:64*MiB },
  google:  { file:2e9 }
};
function safeEdge(item, route, edge = Infinity, pixels = Infinity) {
  const longest = Math.max(item.width, item.height);
  const shortest = Math.min(item.width, item.height);
  const maxPixels = Math.min(route.pixels || Infinity, pixels);
  const maxEdge = Math.min(route.edge || Infinity, edge);
  if (longest <= maxEdge && longest * shortest <= maxPixels) return 0;

  const budget = Math.min(maxPixels, route.targetPixels || Infinity);
  let target = Math.min(longest,maxEdge,Math.floor(Math.sqrt(budget * longest / shortest)));
  while (target > 1 && target * Math.ceil(target * shortest / longest) > budget) target--;
  return Math.max(1, target);
}


function inlineBudget(route, params, count) {
  if (!route.wire) return route.inline || Infinity;
  const text = Buffer.byteLength(JSON.stringify(params.prompt || ''));
  const budget = 3 * Math.floor((route.wire - text - 65536 - 256 * count) / 4);
  if (budget <= 0) throw Error('提示词超出渠道请求容量，尚未提交任务');
  return budget;
}
function budgets(originals, total, individual = Infinity) {


  if (!Number.isFinite(total)) return originals.map(() => individual);
  const limits = new Array(originals.length);
  const pending = originals.map((item,i) => ({ i, bytes: Math.min(item.bytes,individual) }))
    .sort((a,b) => a.bytes - b.bytes);
  let left = total, weight = pending.reduce((s,item) => s + item.bytes,0);
  for (let k = 0; k < pending.length; k++) {
    const {i,bytes} = pending[k];
    const keep = weight > left && bytes <= left / (pending.length - k);
    const cap = keep ? bytes : Math.floor(left * bytes / weight);
    limits[i] = Math.min(individual,cap);
    left -= limits[i];
    weight -= bytes;
  }
  return limits;
}
async function fit(run, item, limit, strict, dir, cleanup, tried, ctx) {
  if (item.bytes <= limit) return item;
  const label = '单张传输预算 ' + (limit / 1e6).toFixed(1) + ' MB';
  const edge = Math.max(item.width, item.height);
  let best = item;
  const convert = async (size, webp = false, quick = false) => {
    const target = path.join(dir, 'adapt_' + randomUUID() + (webp ? '.webp' : '.png'));
    cleanup.add(target);
    return run('convert', { file: item.file, target, edge: size, webp, quick, deep: item.depth === 16 });
  };


  const area = item.width * item.height;
  const large = area >= 12e6;
  const cached = tried.get(item.file);
  if (cached?.bytes <= limit) return cached;
  if (large && area <= 100e6 && item.mime === 'image/png' && item.depth === 8 &&
      !item.profile && edge <= 16383 && !tried.has(item.file)) {
    tried.set(item.file,null);
    const target = path.join(dir, 'adapt_' + randomUUID() + '.webp');
    cleanup.add(target);
    ctx.broadcast?.('original-capture','无损编码与像素校验');
    try {
      const result = await run('stripWebp', { item, target, limit });
      if (result.bytes <= limit) {
        tried.set(item.file, result);
        return result;
      }
    } catch (e) {
      ctx.olog('无损 WebP 未采用 · ' + e.message, 'warn');
    } finally {
      ctx.broadcast?.('original-capture','');
    }
    await remove(target);
  }

  if (item.width * item.height <= 80e6 && item.bytes < limit * 3 && item.mime === 'image/png') {


    if (large && item.bytes < limit * 2) {
      const trial = await convert(0, false, true).catch(() => null);
      if (trial && trial.bytes <= limit && await run('samePixels', { a: item.file, b: trial.file }))
        return { ...trial, lossless: true };
      if (trial) await remove(trial.file);
    }

    const codecs = large ? (strict && item.bytes < limit * 2 ? [false] : []) : [false, true];
    for (const webp of codecs) {
      if (webp && (item.depth !== 8 || item.alpha || edge > 16383)) continue;
      const out = await convert(0, webp).catch(() => null);
      if (out && out.bytes < best.bytes && (await run('samePixels', { a: item.file, b: out.file }))) {
        best = { ...out, lossless: true };
        if (out.bytes <= limit) return best;
      }
    }
  }
  if (strict) throw Error(label + '，无损文件仍为 ' + (best.bytes / 1e6).toFixed(1) + ' MB，已停止发送');
  let size = edge;
  for (let i = 0; i < 7; i++) {
    size = Math.max(1, Math.floor(size * Math.min(0.95, 0.94 * Math.sqrt(limit / best.bytes))));
    best = await convert(size);
    if (best.bytes <= limit) return { ...best, scaled: true };
  }
  throw Error(label + '，无法安全适配');
}
async function plan(ctx, rv, ps, params, dir, mode, count, precision = ctx.config?.gen?.uploadPrecision) {
  const strict = mode === 'strict';
  const selected = require('./upload-precision').edge({ transferMode:mode, uploadPrecision:precision });
  const files = [ps?.inputFile, params.guideFile, ...(params.refs || [])].filter(Boolean);
  if (files.length > 14) throw Error('香蕉 3 含底图在内最多 14 张输入');
  await io.mkdir(dir, { recursive: true });
  await free(dir, Math.min(count, 4) * (rv.effSize === '8K' ? 220 : 60) * MiB);
  const cleanup = new Set(), tried = new Map();
  const session = randomUUID();
  const dispose = async () => {
    require('./large-wire').forget(session);
    for (const f of cleanup) await remove(f);
  };
  try {
    const originals = await processPixels(() =>
      withWorker(async (run) => {
        const list = [];
        for (const file of files) {
          const item = await run('info', { file }).catch(e=>{
            if(file===ps?.inputFile)throw e;
            throw Error('读不到主选参考图「'+path.basename(String(file))+'」，请检查文件或重新添加');
          });
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(item.mime))
            throw Error('原图通道只接受 PNG、JPEG 或 WebP');
          list.push(item);
        }
        return list;
      })
    );
    const entry = { mode, dir, dispose, session, originals, uploads: new Map(), wireLimit: envelopes[rv.prov]?.wire };
    const weight = originals.reduce((s, i) => s + i.bytes, 0);
    const route = envelopes[rv.prov] || {};
    const inline = inlineBudget(route, params, originals.length);


    let stretch = null;
    if (ps?.inputFile && !strict && !params.transparent && ctx.config?.gen?.preStretch !== false &&
        params.ratio && params.ratio !== 'Auto') {
      const canvas = require('./model-canvas').get(rv.prov, rv.model, rv.effSize, params.ratio);
      const { width, height } = originals[0];
      const { stretchPlan } = require('./eff-ratio');
      stretch = stretchPlan(width, height, params.ratio, selected, canvas);

      if (stretch?.pct > 15 && !selected)
        stretch = stretchPlan(width, height, params.ratio, Math.max(width, height), canvas);
      if (stretch && stretch.w === width && stretch.h === height) stretch = null;
    }
    const targets = originals.map((item, i) => i === 0 && stretch
      ? { ...item, width: stretch.w, height: stretch.h } : item);
    const adapt = async (budget = Infinity, maxEdge = Infinity, maxPixels = Infinity) => {
      const total = Math.min(inline, budget);
      const limits = budgets(originals, total, route.file);
      const specs = targets.map((target, i) => {
        const edge = safeEdge(target, route, Math.min(maxEdge, selected || Infinity), maxPixels);
        const k = edge ? edge / Math.max(target.width, target.height) : 1;
        const shape = i === 0 && stretch ? {
          width: Math.max(1, Math.round(k * target.width)), height: Math.max(1, Math.round(k * target.height))
        } : null;
        return { item: originals[i], edge, shape, limit: limits[i] };
      });
      const blocked = specs.find(s => s.edge);
      if (strict && blocked) {
        const {width,height} = blocked.item;
        throw Error(width+'×'+height+' 超过当前渠道实测安全范围，仅原尺寸模式已在本地停止。可用自动适配保留 PS 原稿。');
      }

      const items = specs.every(s => !s.edge && !s.shape && s.item.bytes <= s.limit) ? originals :
        await processPixels(() => withWorker(async (run) => {
          const list = [];
          for (const {item,edge,shape,limit} of specs) {
            let input = item;
            if (edge || shape) {
              if (shape) await free(dir, shape.width * shape.height * item.depth / 2);
              const target = path.join(dir, 'adapt_' + randomUUID() + '.png');
              cleanup.add(target);
              input = await run('convert', {file:item.file, target, edge, shape, deep:item.depth === 16});
            }
            const value = await fit(run, input, limit, strict, dir, cleanup, tried, ctx);
            if (shape) value.stretched = true;
            if (edge) value.scaled = true;
            list.push(value);
          }
          return list;
        }));
      entry.items = items;
      entry.note = items
        .map((i, k) => {
          const orig = originals[k];
          const chosen = selected && Math.max(orig.width, orig.height) > selected;
          return (
            (k === 0 && ps?.captureFrom ? ps.captureFrom + ' → ' : '') +
            orig.width +
            '×' +
            orig.height +
            (i.stretched ? ' → ' + i.width + '×' + i.height + ' 预拉伸 ' + params.ratio +
              (stretch.canvas ? ' · 实测画幅 ' + stretch.canvas.join('×') : '') +
              (i.scaled || chosen ? ' · 限制尺寸' : '') + ' · PS 置入时还原选区比例'
              : i.scaled ? ' → ' + i.width + '×' + i.height + (chosen ? ' 限精度' : ' 自动适配') : i.rgbaHash ? ' 无损 WebP · 像素校验通过' : i.lossless ? ' 无损重编码' : k === 0 && ps?.captureFrom ? ' 上传副本' : ' 原图') +
            ' ' +
            (i.bytes / 1e6).toFixed(2) +
            ' MB'
          );
        })
        .join(' / ');
      if (items.length) ctx.olog('上传 · ' + entry.note, items.some((i) => i.scaled) ? 'warn' : undefined);
    };

    await adapt(Infinity);
    let reduced;
    entry.on413 = (maxBytes = Infinity) => {
      if (!weight) return false;
      if (!reduced) {
        const actual = entry.items.reduce((sum,item)=>sum+item.bytes,0);


        const fallback = rv.prov === 'aji' && actual > 30*MiB ? 22*MiB : 12*MiB;
        const budget = Number.isFinite(maxBytes) && maxBytes < actual
          ? maxBytes : Math.min(fallback,actual*0.55);
        reduced = adapt(budget).then(()=>true);
      }
      return reduced;
    };
    entry.onInputRejected = ({ status, detail = '' }) => {
      if (status === 413) return entry.on413();
      if (strict || !weight || ![400, 422].includes(status)) return false;
      if (
        !/input image|reference image|source image|输入图|参考图|源图/i.test(detail) ||
        !/too (?:many|large)|exceed|maximum|must be (?:at most|less)|超出|超过|过大|不得大于|不能大于/i.test(detail)
      )
        return false;
      if (/file size|mib?\b|megabytes|文件大小|文件体积/i.test(detail)) {
        const declared = detail.match(/(?:max(?:imum)?|at most|less than|不超过|上限|不能大于)\D{0,20}(\d+(?:\.\d+)?)\s*(?:mib?|megabytes)/i);
        return entry.on413(declared ? Number(declared[1])*990000 : Infinity);
      }
      if (!/pixel|mp\b|dimensions|height|width|像素|分辨率|长边|宽度|高度/i.test(detail)) return false;
      const area = detail.replace(/(\d),(?=\d{3})/g, '$1').match(/([\d.]+)\s*(megapixels?|mp\b|百万像素|pixels?|像素)/i);
      if (area) {
        const count = Math.floor(Number(area[1]) * (/^m|百万/i.test(area[2]) ? 1e6 : 1));
        if (count >= 262144 && targets.some(i => i.width * i.height > count)) {
          if (!reduced) reduced = adapt(Infinity, Infinity, count).then(()=>true);
          return reduced;
        }
      }
      const declared = detail.match(
        /(?:max(?:imum)?(?: edge| width| height| dimension| side)?|at most|不能大于|不超过|上限)\D{0,10}([0-9]{3,5})\s*(?:pixels?|px|像素)/i
      );
      const edge = declared ? Number(declared[1]) : 8192;
      if (edge < 512 || !targets.some((item) => Math.max(item.width, item.height) > edge)) return false;
      if (!reduced) reduced = adapt(Infinity, edge).then(() => true);
      return reduced;
    };
    return entry;
  } catch (e) {
    await dispose();
    throw e;
  }
}
const review = (file) =>
  processPixels(() =>
    withWorker(async (run) => ({
      ...(await run('info', { file, hash: true })),
      ...(await run('preview', { file })),
    }))
  );
module.exports = { inlineBudget, safeEdge, envelopes, modeFor, take, plan, review, withWorker, serial, adaptiveLane };
