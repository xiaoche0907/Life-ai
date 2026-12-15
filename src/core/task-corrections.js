'use strict';
const fs = require('fs');
const { returnCorrection, canReturn } = require('./return-correction');
const keyOf = t => String(t.batchId || t.id);
const flags = t => (t.noAlign ? '' : 'a') + (t.noCalib ? '' : 'c') +
  (!t.noAlign && t.forceAlign ? 'A' : '') + (!t.noCalib && t.forceCalib ? 'C' : '');
const issue = key => key==='align' ? /对齐/ : /校色|校准|色卡/;
const other = key => key === 'align' ? 'calib' : 'align';
const failed = (warnings, key) => warnings?.find(w => issue(key).test(w) && !w.includes('部分区域仍有色差'));
const label = key => key === 'align' ? '构图对齐' : key === 'calib' ? '校色' : '对齐或校色';
function without(warnings, key) {
  return (warnings || []).flatMap(w => {
    if (!issue(key).test(w)) return [w];

    return issue(other(key)).test(w) ? [label(other(key))+'未完成，'+(w.split('，').slice(1).join('，') || '处理失败')] : [];
  });
}

module.exports = function taskCorrections(ctx) {
  const active = new Map(), applied = new WeakMap(), jobs = new WeakMap();
  const version = 6;
  const notify = t => ctx.genTaskUpdate(t, {});
  function details(file, key) {
    return {
      report: key ? ctx.imgwork?.reportFor?.(file) : undefined,
      warnings: key ? ctx.imgwork?.warningsFor?.(file) || [] : [],
      alphaBox: ctx.imgwork?.alphaBoxFor?.(file) || null
    };
  }
  function store(t, key, file, info = details(file, key)) {
    if (t._corrVersion !== version || !t._corrInfo || !t._corrFiles) {
      t._corrFiles = {};
      t._corrInfo = {};
      t._corrVersion = version;
    }
    t._corrFiles[key] = file;
    t._corrInfo[key] = info;
  }
  async function result(t, key, prefix) {
    const cached = t._corrVersion === version && t._corrFiles?.[key];
    if (cached && fs.existsSync(cached)) return cached;
    if (!key) return t.rawFile;
    if (!ctx.imgwork?.autoFix) throw Error('校色服务未就绪');
    if (!jobs.has(t)) jobs.set(t, new Map());
    const pending = jobs.get(t);
    if (!pending.has(key)) {
      const work = Promise.resolve().then(() => ctx.imgwork.autoFix(t.rawFile, t.inputFile, prefix, t.selection,
        {noAlign:!key.includes('a'), noCalib:!key.includes('c'),
          forceAlign:key.includes('A'),forceCalib:key.includes('C')})).finally(() => pending.delete(key));
      pending.set(key, work);
    }
    return pending.get(key);
  }
  async function first(t, prefix) {
    for (;;) {
      const key = flags(t);
      let file;
      try {
        file = await result(t, key, prefix);
        if (!file) throw Error('未得到处理结果');
      } catch (e) {
        if (flags(t) !== key) continue;
        t.warnings = ['自动对齐或校色未完成，已保留原图'];
        ctx.olog(prefix + t.warnings[0] + '。' + e.message, 'warn');
        return t.rawFile;
      }
      store(t, key, file);
      if (flags(t) === key) { applied.set(t,key); t.warnings = t._corrInfo[key].warnings; return file; }
    }
  }
  async function settle(id) {
    const key = String(id);
    while (active.has(key)) await active.get(key).promise;
  }
  async function single(t, token) {
    const action = token.action, keep = other(action);
    const previous = applied.get(t);
    const old = t._corrFiles?.[previous] === t.file ? t._corrInfo?.[previous] : null;
    const report = { ...(old?.report || t.correction || {}) };
    const only = { ...old?.only };
    const warnings = without(t.warnings, action);
    const has = k => previous.includes(k[0]) && !failed(t.warnings,k) && !report[k]?.noop;
    const retained = has(keep), wasApplied = has(action);
    const enabled = flags(t).includes(action[0]);
    if (!retained && !report[keep]?.noop) delete report[keep];
    delete report[action];
    delete only[action];
    let file = t.file, alphaBox = t.alphaBox || null;
    if (enabled) {


      const base = t.file && fs.existsSync(t.file) ? t.file : !retained && t.rawFile;
      if (!base || !fs.existsSync(base)) throw Error('找不到当前回图');
      if (retained) only[keep] = base;
      file = await ctx.imgwork.autoFix(base, t.inputFile, '', t.selection, {
        noAlign: action !== 'align', noCalib: action !== 'calib',
        forceAlign: token.retry === 'align', forceCalib: token.retry === 'calib',
        single: true, combined: retained, aligned: !!report.align,
        subject: !!report.align?.change?.startsWith('人物')
      });
      const info = details(file, action);
      const problem = failed(info.warnings, action);
      if (problem && token.retry) throw Error(problem);
      if (problem) { file = base; token.failed++; }
      else {
        if (info.report?.[action]) report[action] = info.report[action];
        if (!retained) only[action] = file;
        alphaBox = info.alphaBox ?? (action === 'calib' ? alphaBox : null);
      }
      warnings.push(...info.warnings.filter(w => issue(action).test(w)));
    } else if (wasApplied) {
      if (!retained) file = t.rawFile;
      else if (only[keep] && fs.existsSync(only[keep])) file = only[keep];
      else {
        const restored = await ctx.imgwork.restoreCorrection(t, keep, previous, report[keep]);
        file = restored.file;
        alphaBox = restored.box || null;
        only[keep] = file;
      }
      if (file === t.rawFile || file === old?.only?.[keep]) {
        alphaBox = ctx.imgwork.alphaBoxFor?.(file) || old?.baseBox || null;
      }
    }
    return {file, info: {report, warnings:[...new Set(warnings)], alphaBox, only,
      baseBox: enabled ? t.alphaBox || null : null}};
  }

  async function redo(token, list) {
    for (const t of list) {
      const current = () => active.get(token.id) === token && ctx.getGenTasks().includes(t);
      if (!current() || !t.corrPending) continue;
      const key = flags(t), prevFile = t.file;
      let timer;
      try {
        const work = token.action ? single(t,token) : result(t,key,'').then(file => ({file}));
        const {file, info} = await Promise.race([work, new Promise((_,reject) => {
          timer = setTimeout(() => reject(Error('图片处理超时')), 55000);
        })]);
        if (!current()) continue;
        if (!file || !fs.existsSync(file)) throw Error('未找到处理结果');
        if (info || !key || t._corrFiles?.[key] !== file || t._corrVersion !== version) store(t,key,file,info);
        const saved = t._corrInfo[key];
        const extra = info ? [] : (t.warnings || []).filter(w => !/对齐|校色|校准/.test(w));
        applied.set(t,key);
        delete t.corrPending;
        ctx.genTaskUpdate(t,{file, warnings:[...new Set([...saved.warnings,...extra])], alphaBox:saved.alphaBox, backTs:t.backTs || t.endTs || t.ts});
      } catch (e) {
        if (!current()) continue;
        const prev = applied.get(t);
        t.noAlign = !prev.includes('a'); t.noCalib = !prev.includes('c');
        delete t.corrPending;
        t.forceAlign=prev.includes('A');t.forceCalib=prev.includes('C');
        token.failed++;
        if (!failed(t.warnings, token.action)) t.warnings = [...new Set([...(t.warnings || []), label(token.action)+'切换失败，保留上次结果'])];
        ctx.olog(label(token.action)+'切换失败，保留上次结果。' + e.message, 'err');
        notify(t);
        continue;
      } finally { clearTimeout(timer); }

      if (!token.send || !current() || !canReturn(t) ||
          failed(t.warnings, token.action) || (prevFile === t.file && !flags(t).includes(token.action[0]))) continue;

      try {
        const mode = await returnCorrection(ctx, t, current);
        if (mode) {
          token.returned++;
          token.newLayers++;
          ctx.olog(label(token.action) + '已回传 PS 新图层，保留原图层');
        }
      } catch (e) {
        if (!current() || !canReturn(t)) continue;
        token.returnErrors.push(e.message);
        if (t.status === 'placed') ctx.genTaskUpdate(t, {status:'done'});
        ctx.olog(label(token.action)+'的新版已保留在进度卡，未能回传 PS。'+e.message,'err');
      }
    }
  }
  return { first, settle, active, change };
  function change(_event, opts) {
    const id = String(opts?.batchId || '');
    const retry=opts?.retry, action=retry || opts?.action;
    let list = ctx.getGenTasks().filter(t => keyOf(t) === id);
    if (!list.length) return {ok:false,error:'这批任务已不在进度卡里'};
    const running = list.some(t => t.status === 'running');
    if (action && !['align','calib'].includes(action)) return {ok:false,error:'未知的校正操作'};
    if ((action && (active.has(id) || ctx.placingBatches?.has(id))) || active.get(id)?.send)
      return {ok:false,error:'本批正在处理或回传，请稍候'};
    if (retry) {
      if(running) return {ok:false,error:'本批正在处理，请稍候'};
      list=list.filter(t=>t.file && ['done','placed','deleted'].includes(t.status) && failed(t.warnings,retry));
      if(!list.length) return {ok:false,error:'本批没有需要重试的结果'};
      if(!list.some(t=>t.rawFile && t.inputFile && fs.existsSync(t.rawFile) && fs.existsSync(t.inputFile)))
        return {ok:false,error:'缺少原始回图或底图，已保留当前结果'};
    }
    const token = {id,retry,action,send:!!action && !running,failed:0,returned:0,newLayers:0,returnErrors:[]};
    active.set(id,token);
    for (const t of list) {
      const done = t.file && ['done','placed','deleted'].includes(t.status);
      if (action && !retry && flags(t).includes(action[0]) === !!opts[action]) continue;
      if (done && (!t.rawFile || !fs.existsSync(t.rawFile) || (retry && (!t.inputFile || !fs.existsSync(t.inputFile))))) {
        t.warnings = [...new Set([...(t.warnings||[]),'无法切换'+label(action)+'，原始回图或底图已不在'])];
        token.failed++;
        delete t.corrPending;
        continue;
      }
      if (!applied.has(t)) applied.set(t,flags(t));
      if (retry==='align') {t.noAlign=false;t.forceAlign=true;}
      else if (retry==='calib') {t.noCalib=false;t.forceCalib=true;}
      else {
        if (!action || action === 'align') {
          t.noAlign=!opts.align;
          if(t.noAlign) t.forceAlign=false;
        }
        if (!action || action === 'calib') {
          t.noCalib=!opts.calib;
          if(t.noCalib) t.forceCalib=false;
        }
      }
      if (done) t.corrPending = { previous: applied.get(t), retry, action };
    }
    token.promise = Promise.resolve().then(() => redo(token,list)).finally(() => {
      if (active.get(id) === token) {
        active.delete(id);
        notify(list[0]);
      }
    });
    notify(list[0]);
    if(action) return token.promise.then(()=>({
      ok:true,failed:token.failed,total:list.length,returned:token.returned,newLayers:token.newLayers,
      returnFailed:token.returnErrors.length,returnError:token.returnErrors[0],pending:running
    }));
    return {ok:true,pending:true};
  }
};
