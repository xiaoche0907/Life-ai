















'use strict';
const { ipcMain, dialog, app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const log = (m) => { try { ctx.dlog('[agent] ' + m); } catch (e) {} };
const olog = (m, kind) => { try { ctx.olog('🧠 [Agent] ' + m, kind); } catch (e) {} };



ctx.agentAborts = new Map();



let briefCache = null;
function brief() {
  if (briefCache != null) return briefCache;
  try { briefCache = fs.readFileSync(path.join(ctx.SRC, 'roles', 'agent-brief.md'), 'utf8'); }
  catch (e) { briefCache = ''; log('读到工作规范失败：' + e.message); }
  return briefCache;
}


const RULES_HEAD = '# 来福守则\n\n这里记的是你的长期修图习惯，Agent 每个任务都会照着做。可以直接改这个文件，一行一条。\n\n';
function rulesPath() { return path.join(app.getPath('documents'), '橙子', '对话', '橙子守则.md'); }
function rulesText() {
  try { const t = fs.readFileSync(rulesPath(), 'utf8'); return t.replace(RULES_HEAD, '').trim().slice(0, 4000); } catch (e) { return ''; }
}
function remember(a) {
  const text = String((a && a.text) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text) return { ok: false, error: '要记的内容是空的' };
  const p = rulesPath();
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, RULES_HEAD);
    const cur = fs.readFileSync(p, 'utf8');
    if (cur.includes(text)) return { ok: true, already: true, file: p };
    fs.appendFileSync(p, (cur.endsWith('\n') ? '' : '\n') + '- ' + text + '\n');
    return { ok: true, file: p, saved: text };
  } catch (e) { return { ok: false, error: e.message }; }
}
ctx.agentRulesPath = rulesPath;

ipcMain.handle('agent-rules-open', () => {
  try {
    const p = rulesPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, RULES_HEAD);
    require('electron').shell.openPath(p);
    return { ok: true, file: p };
  } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('agent-rules-read', () => {
  try {
    const p = rulesPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    if (!fs.existsSync(p)) fs.writeFileSync(p, RULES_HEAD);
    return { ok: true, text: fs.readFileSync(p, 'utf8').replace(RULES_HEAD, ''), file: p };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('agent-rules-write', (_e, q) => {
  const text = String((q && q.text) || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  try {
    const p = rulesPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, RULES_HEAD + text + '\n');
    return { ok: true, file: p };
  } catch (e) { return { ok: false, error: e.message }; }
});




function libItems() {
  let lib = null;
  try { lib = ctx.plibLoad ? ctx.plibLoad() : null; } catch (e) { lib = null; }



  const gname = new Map(((lib && lib.groups) || []).map((g) => [g.id, g.name || g.id]));
  const out = [];
  for (const it of ((lib && lib.prompts) || [])) {
    if (!it || it.hidden || !String(it.text || '').trim()) continue;
    out.push({ id: it.id, name: it.name || '', text: it.text || '', group: gname.get(it.group) || it.group || '' });
  }
  return out;
}
function itemById(id) {
  const s = String(id || '');
  if (!s) return null;
  return libItems().find((x) => String(x.id) === s) || null;
}




async function liveContext() {
  const out = { ps: false, docs: [], gen: {}, lib: [] };
  try { out.ps = !!(ctx.psConnected && ctx.psConnected()); } catch (e) {}
  if (out.ps) {
    try {
      const r = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 12000);
      const res = (r && r.result) || {};
      const list = (res.docs || res.documents || []);
      out.docs = list.map((d) => ({ id: d.id, name: d.name || d.title || ('文档' + d.id) }));
    } catch (e) { log('列文档失败：' + (e && e.message)); }
  }
  const c = ctx.config;
  const pc = (c.providers && c.providers[c.provider]) || {};
  const meta = (ctx.PROVIDERS && ctx.PROVIDERS[c.provider]) || {};
  out.gen = { provider: meta.label || c.provider || '', model: pc.model || '', size: (c.gen && c.gen.size) || '', count: Number(c.gen && c.gen.count) || 1 };
  out.lib = libItems().filter((x) => !/^forge_/.test(String(x.id))).slice(0, 200).map((x) => ({ id: x.id, name: x.name, group: x.group }));
  return out;
}




const TOOLS = ['ps_docs', 'ps_layers', 'capture', 'fix_docs', 'fix_folder', 'ask_user', 'open_file', 'list_dir', 'layer_op', 'edit_mask', 'remember', 'save_doc', 'write_prompt', 'split_layers', 'portrait_preset', 'composite_scene'];
const AgentPS = require('./agent-ps');






const AUTO_BLOCK = `
## ⚠️现在处于「全自动」模式（用户已经离开电脑前）
这一条压过下面所有"必须先反问"的规定：
1. **不要提问、不要调 ask_user**。用户不会回答。缺信息就按最保守、最不破坏原图的默认值自己定，并在最后的报告里写明你替他假设了什么。
2. **不许中途停下来等确认**。删图层/删蒙版/覆盖这类破坏性动作，本轮已获得授权，直接带 confirm 做（但只做用户这次明确要求范围内的）。
3. **失败要自己换法子重试**：换渠道/换措辞/缩小范围/退到更保守的参数，最多试三次；三次都不成就把这件记进"没做成"的清单，**继续做下一件**，不要整体放弃。
4. **全部做完再说话**。最后一份报告必须说清：①总共处理了几张/几个文件 ②每张做了什么 ③成品的保存位置 ④没做成的是哪几个、为什么 ⑤你替用户做了哪些默认决定。
`;
function autoOn() { try { return !!(ctx.config.chat && ctx.config.chat.auto); } catch (e) { return false; } }
ctx.agentAutoOn = autoOn;

function briefFor(live) {

  const docs = live.docs.length ? live.docs.map((d) => '  - ' + d.name + '（id ' + d.id + '）').join('\n') : '  （PS 里没有打开的文档' + (live.ps ? '' : '，或者 PS 没连上') + '）';
  const lib = live.lib.length ? live.lib.slice(0, 120).map((x) => '  - ' + x.name + (x.group ? '（' + x.group + '）' : '') + ' [' + x.id + ']').join('\n') : '  （提示词库是空的）';

  const rules = rulesText();
  return (autoOn() ? AUTO_BLOCK : '')
    + brief()
    + (rules ? '\n\n## 用户的长期守则（每个任务都照做；和这一轮用户说的冲突时以这一轮为准）\n' + rules + '\n' : '')
    + '\n\n## 现在的现场（不要拿这些当用户说的话，只是环境）\n'
    + '### PS 里打开的文档\n' + docs + '\n'
    + '### 当前生图设置\n  ' + live.gen.provider + ' · ' + (live.gen.model || '（没选模型）') + ' · ' + (live.gen.size || '-') + ' · 每道 ' + live.gen.count + ' 张\n'
    + (autoOn() ? '### 现在：全自动（没人回答问题，别反问）\n' : '')
    + '### 提示词库（用户提到名字就先用这里的 id，别自己编）\n' + lib + '\n';
}


function parseTool(text) {
  const s = String(text || '');
  const blocks = [...s.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/gi)].map((m) => m[1]);
  const cands = blocks.concat([s]);
  for (const c of cands) {
    const m = String(c).match(/\{[\s\S]*\}/);
    if (!m) continue;
    try {
      const o = JSON.parse(m[0]);
      if (o && typeof o === 'object' && typeof o.tool === 'string' && TOOLS.includes(o.tool)) return o;
    } catch (e) {}
  }
  return null;
}


const genDir = () => ctx.genDir();

async function toolPsDocs() {
  if (!(ctx.psConnected && ctx.psConnected())) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  const r = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
  const res = (r && r.result) || {};
  const list = (res.docs || res.documents || []);
  let active = null;
  if (r?.ok && list.length) {
    try {
      const state = await ctx.sendToPSAwait({ action: 'docState', params: {} }, 15000);
      if (state?.ok && state.result?.ok) active = state.result;
    } catch {}
  }
  return { ok: !!r?.ok, error: r?.ok ? undefined : r?.error, activeDocId: active?.docId,
    docs: list.map(d => ({ id: d.id, name: d.name || d.title || ('文档' + d.id),
      ...(active?.docId === d.id ? { width: active.width, height: active.height, unit: 'px' } : {}) })) };
}

async function toolPsLayers(args) {
  if (!(ctx.psConnected && ctx.psConnected())) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  const p = { layerId: args && args.layerId || null, docId: args && args.docId || null };

  if (p.docId) { try { await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：Agent 切文档', descriptors: [{ _obj: 'select', _target: [{ _ref: 'document', _id: Number(p.docId) }] }] } }, 15000); } catch (e) {} }
  const r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: p }, 20000);
  const res = (r && r.result) || {};
  return { ok: !!(r && r.ok && res.ok), layers: res.layers || [], docId: res.docId, error: r && !r.ok ? r.error : (res.error || '') };
}

async function toolCapture(args) {
  if (!(ctx.psConnected && ctx.psConnected())) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  const r = await ctx.sendToPSAwait({ action: 'captureInput', params: { docId: (args && args.docId) || null, fullIfNoSel: true, maxEdge: 1024 } }, 30000);
  const cap = r && r.result;
  if (!r || !r.ok || !cap || !cap.image) return { ok: false, error: (r && r.error) || (cap && cap.note) || '截图失败' };
  const f = path.join(genDir(), 'agent_cap_' + Date.now() + '.jpg');
  try { fs.mkdirSync(genDir(), { recursive: true }); fs.writeFileSync(f, Buffer.from(cap.image, 'base64')); } catch (e) {}
  return { ok: true, file: f, docId: cap.docId, size: cap.selection };
}



function resolveSteps(steps) {
  const items = libItems();
  const byName = (n) => { const s = String(n || '').trim().replace(/^@/, ''); return items.find((x) => x.name === s) || items.find((x) => x.name.toLowerCase() === s.toLowerCase()) || null; };
  const bad = [];
  const out = (steps || []).map((st0) => {
    const st = Object.assign({}, st0);
    let it = null;
    if (st.promptId) it = items.find((x) => String(x.id) === String(st.promptId)) || null;
    if (!it && st.promptName) it = byName(st.promptName);
    if (!it && /^@\S/.test(String(st.prompt || '').trim()) && !/\s/.test(String(st.prompt).trim())) it = byName(st.prompt);
    if ((st.promptId || st.promptName) && !it) { bad.push('提示词库里没有「' + (st.promptName || st.promptId) + '」'); return st; }
    if (it) {
      if (/^forge_/.test(String(it.id))) { bad.push('「' + it.name + '」是 Forge 本地预设的入口，这里用不了（换一条普通词条）'); return st; }
      const extra = (st.prompt && !/^@\S+$/.test(String(st.prompt).trim())) ? String(st.prompt).trim() : '';
      st.prompt = it.text + (extra ? '\n\n补充要求：' + extra : '');
      st.promptFrom = it.name;
    }
    return st;
  });
  return { steps: out, bad };
}


async function toolFixDocs(args) {
  if (!(ctx.psConnected && ctx.psConnected())) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  if (!ctx.agentRunSteps) return { ok: false, error: '修图链路没就绪（重启软件再试）' };
  const rs = resolveSteps(Array.isArray(args && args.steps) ? args.steps : []);
  if (rs.bad.length) return { ok: false, error: rs.bad.join('；') };
  const steps = rs.steps;
  if (!steps.length) return { ok: false, error: '没有可执行的工序' };
  let docIds = [];
  if (args && args.all) {
    const d = await toolPsDocs();
    if (!d.ok) return d;
    docIds = d.docs.map((x) => x.id);
  } else if (Array.isArray(args && args.docIds) && args.docIds.length) docIds = args.docIds.map(Number).filter((x) => x > 0);
  if (!docIds.length) {

    const c = await toolCapture({});
    if (!c.ok) return c;
    docIds = [c.docId];
  }
  const res = { ok: true, total: docIds.length, done: 0, fails: [], per: [] };
  const c0 = ctx.config;
  const rr = await ctx.agentRunSteps({
    docIds, steps,
    mask: (args && args.mask) || 'shape',
    count: Math.max(1, Math.min(8, Number(args && args.count) || Number(c0.gen && c0.gen.count) || 1)),
    follow: true,
    retry: Math.max(0, Math.min(5, Number(args && args.retry) || 2)),
    feather: args && args.feather != null ? args.feather : 3,
    tag: 'Agent',
  });

  if (rr && rr.ok === false) return rr;
  return Object.assign({ ok: !!(rr && rr.okSteps > 0), error: rr && !(rr.okSteps > 0) ? ((rr.fails || []).join('；') || '一道都没修成') : undefined }, rr || {});
}

async function toolFixFolder(args) {
  if (!ctx.agentFixFolder) return { ok: false, error: '文件夹批量没就绪（重启软件再试）' };
  const rs = resolveSteps(Array.isArray(args && args.steps) ? args.steps : []);
  if (rs.bad.length) return { ok: false, error: rs.bad.join('；') };
  const r = await ctx.agentFixFolder({
    srcDir: String((args && args.srcDir) || ''),
    outDir: String((args && args.outDir) || ''),
    format: String((args && args.format) || 'psd'),
    quality: Number((args && args.quality) || 95),
    recursive: !!(args && args.recursive),
    openIntoPS: !!(args && args.openIntoPS),
    steps: rs.steps,
    n: Math.max(1, Math.min(3, Number(args && args.count) || 1)),
  });
}


async function toolWritePrompt(args) {
  if (!ctx.writePrompt) return { ok: false, error: '写提示词的通道没就绪（重启软件再试）' };
  const r = await ctx.writePrompt({ need: String((args && args.need) || ''), part: String((args && args.part) || ''), obj: String((args && args.obj) || '') });
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '没写出来' };
  return { ok: true, prompt: r.text, model: r.model, note: '这段提示词是按来福语料写的，可以直接填进 steps[].prompt 用' };
}





async function toolSplitLayers() {
  if (!ctx.splitRunAndWait) return { ok: false, error: '拆分图层没就绪（重启软件再试）' };
  const r = await ctx.splitRunAndWait();
  if (!r || !r.ok) return { ok: false, error: (r && (r.error || r.msg)) || '拆分没完成' };
  return { ok: true, msg: r.msg, objects: (r.objects || []).map((o) => o && o.name).filter(Boolean) };
}


async function toolPortraitPreset(args) {
  if (!ctx.portraitListPresets || !ctx.portraitQuickPreset) return { ok: false, error: '人像精修没就绪（重启软件再试）' };
  let list = [];
  try { list = ctx.portraitListPresets() || []; } catch (e) { return { ok: false, error: '读预设夹失败：' + ((e && e.message) || e) }; }
  const names = list.map((x) => ({ id: x.id, name: x.name }));
  const want = String((args && (args.id || args.name)) || '').trim();
  if (!want || (args && args.list === true)) {
    return { ok: true, presets: names, note: names.length
      ? '这些是用户自己存的人像预设（没有出厂预设）。要跑哪套就把它的 name 或 id 再调一次。'
      : '用户一套人像预设都没存过——别编名字，跟他说"还没有存过预设"。' };
  }
  const low = want.toLowerCase();
  const hit = list.find((x) => String(x.id) === want || x.name === want)
    || list.find((x) => x.name.includes(want) || want.includes(x.name))
    || list.find((x) => x.name.toLowerCase().includes(low));
  if (!hit) return { ok: false, error: '人像预设里没有「' + want + '」。现有的：' + (names.map((x) => x.name).join('、') || '（一套都没有）') };
  const r = await ctx.portraitQuickPreset({ id: hit.id });
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '跑预设失败', presets: names };
  return { ok: true, preset: hit.name, layers: r.made, ms: r.ms, layerName: (r.item && r.item.name) || '' };
}




const COMPOSITE_KNOBS = [
  ['studio', 'scStudio', '白棚'], ['half', 'scHalf', '半身'], ['ground', 'scGnd', '地面替换'],
  ['float', 'scFloat', '浮空特效'], ['fg', 'scFg', '前景物件'], ['relight', 'scRel', '光源替换'],
];
function jq(v) { return JSON.stringify(String(v == null ? '' : v)); }



async function compositePage() {
  const waitLoad = async (w) => {
    try {
      if (w.webContents.isLoading && w.webContents.isLoading()) {
        await new Promise((res) => { let done = false; const fin = () => { if (!done) { done = true; res(); } }; w.webContents.once('did-finish-load', fin); setTimeout(fin, 10000); });
      }
    } catch (e) {}
  };
  if (ctx.armedPage) {
    let cw = null;
    try { cw = ctx.openCard('fxcombo'); } catch (e) {}
    if (cw && !cw.isDestroyed()) {
      await waitLoad(cw);
      for (let i = 0; i < 40; i++) {
        try { await cw.webContents.executeJavaScript("(function(){var t=document.querySelector('#tabs .tab[data-t=\"composite\"]');if(t&&!t.classList.contains('on'))t.click();return 1;})()"); } catch (e) {}
        const pg = ctx.armedPage('composite');
        if (pg) { let ready = false; try { ready = !!(await pg.exec('!!window.__getGenPayload')); } catch (e) {} if (ready) return pg; }
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  const w = ctx.openCard('composite');
  if (!(w && !w.isDestroyed())) return null;
  await waitLoad(w);
  return { exec: (js) => w.webContents.executeJavaScript(js) };
}
async function toolCompositeScene(args) {
  const a = args || {};
  if (!ctx.openCard) return { ok: false, error: '卡牌模块没就绪（重启软件再试）' };
  const pg = await compositePage();
  if (!pg) return { ok: false, error: '半合成卡没打开' };
  const run = async (js) => {
    try { return await pg.exec(js); } catch (e) { return { __err: (e && e.message) || String(e) }; }
  };

  const patch = {};
  const dom = [];
  for (const [domId, cfgKey, cn] of COMPOSITE_KNOBS) {
    if (a[domId] === undefined || a[domId] === null) continue;
    const on = !!a[domId];
    patch[cfgKey] = on ? '1' : '0';
    dom.push("(function(){var e=document.getElementById('" + domId + "');if(e)e.classList.toggle('on'," + (on ? 'true' : 'false') + ');})()');
  }
  if (a.density != null) {
    const d = String(Math.max(0, Math.min(1, Number(a.density) || 0)));
    patch.scDen = d;
    dom.push("(function(){var e=document.getElementById('density');if(e)e.value=" + jq(d) + ";var n=document.getElementById('denNum');if(n)n.textContent=" + jq(d) + ';})()');
  }
  if (a.obj != null) { patch.scObj = String(a.obj); dom.push("(function(){var e=document.getElementById('obj');if(e)e.value=" + jq(a.obj) + ';})()'); }
  if (a.custom != null) { patch.scCustom = String(a.custom); dom.push("(function(){var e=document.getElementById('custom');if(e)e.value=" + jq(a.custom) + ';})()'); }
  if (Object.keys(patch).length) {
    try { ctx.config.gen = Object.assign({}, ctx.config.gen || {}, patch); if (ctx.saveConfig) ctx.saveConfig(); } catch (e) {}
    const r = await run(dom.join(';') + ';1');
    if (r && r.__err) log('改半合成卡开关失败：' + r.__err);
  }
  if (ctx.armModule) { try { ctx.armModule('composite'); } catch (e) {} }


  let list = '';
  if (a.identify) {
    const mode = (a.custom != null && String(a.custom).trim()) ? 'custom' : 'detect';
    const r = await run("(window.__ipRun ? window.__ipRun(" + jq(mode) + ") : {ok:false,error:'卡页面太旧，重启软件再试'})");
    if (r && r.__err) return { ok: false, error: '识图出错：' + r.__err };
    if (r && r.ok === false) return { ok: false, error: r.error || '识图没出清单' };
    list = String((r && r.list) || '') || String(await run("(document.getElementById('obj')||{}).value || ''") || '');
    if (!list) return { ok: false, error: '识图跑完但清单是空的（换个模型再试）' };
  }
  const payload = await Promise.race([
    run('window.__getGenPayload ? window.__getGenPayload() : null'),
    new Promise((r) => setTimeout(() => r(null), 4000)),
  ]);
  if (payload && payload.__err) return { ok: false, error: '半合成卡拼提示词出错：' + payload.__err };
  if (!payload || !String(payload.prompt || '').trim()) return { ok: false, error: '半合成卡没给出提示词（卡还没加载完，或者清单是空的）' };
  const out = { ok: true, promptChars: String(payload.prompt).length, ratio: payload.ratio, list: list || patch.scObj || '' };
  if (a.generate === false) return Object.assign(out, { note: '只设好了半合成的参数，没跑图（generate:false）' });
  if (!ctx.runBatch) return Object.assign(out, { ok: false, error: '生成链路没就绪（重启软件再试）' });
  const count = Math.max(1, Math.min(3, Number(a.count) || 1));
  const g = await ctx.runBatch(payload, count);
  Object.assign(out, { generated: g });
  if (g && g.ok === false) return Object.assign(out, { ok: false, error: g.error || '生成失败' });

  if (a.split) {
    const s = await toolSplitLayers();
    Object.assign(out, { split: s });
    if (!s.ok) { out.ok = false; out.error = s.error; }
  }
  return out;
}

async function runTool(call) {
  const t = call && call.tool, a = (call && call.args) || {};
  olog('调用 ' + t + ' ' + JSON.stringify(a).slice(0, 200));

  const act = (text) => { try { ctx.broadcast('agent-act', { tool: t, text: text || '' }); } catch (e) {} };
  act(toolLabel(t, a));
  try {
    if (t === 'ps_docs') return await toolPsDocs();
    if (t === 'ps_layers') return await toolPsLayers(a);
    if (t === 'capture') return await toolCapture(a);
    if (t === 'fix_docs') return await toolFixDocs(a);
    if (t === 'fix_folder') return await toolFixFolder(a);
    if (t === 'ask_user') return { ok: true, asked: Array.isArray(a.questions) ? a.questions : [], needUser: true };
    if (t === 'open_file') return await AgentPS.openFile(a);
    if (t === 'list_dir') return await AgentPS.listDir(a);
    if (t === 'layer_op') return await AgentPS.layerOp(a);
    if (t === 'edit_mask') return await AgentPS.editMask(a);
    if (t === 'remember') return remember(a);
    if (t === 'save_doc') return await AgentPS.saveDoc(a);
    if (t === 'write_prompt') return await toolWritePrompt(a);
    if (t === 'split_layers') return await toolSplitLayers(a);
    if (t === 'portrait_preset') return await toolPortraitPreset(a);
    if (t === 'composite_scene') return await toolCompositeScene(a);
    return { ok: false, error: '不认识的工具 ' + t };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
  finally { act(''); }
}


function toolLabel(t, a) {
  const one = (x) => (String(x || '').replace(/\s+/g, ' ').slice(0, 40));
  if (t === 'ps_docs') return '看 PS 里开了哪些图…';
  if (t === 'ps_layers') return '看图层…';
  if (t === 'capture') return '截一张预览…';
  if (t === 'fix_docs') {
    const n = a && a.all ? 'PS 里开着的全部图' : (Array.isArray(a && a.docIds) ? a.docIds.length + ' 张图' : '当前这张');
    const s = Array.isArray(a && a.steps) ? a.steps.length : 0;
    return '开始修 ' + n + (s ? '（' + s + ' 道工序）' : '') + '…';
  }
  if (t === 'fix_folder') return '开始修文件夹' + (a && a.srcDir ? '：' + one(a.srcDir) : '') + '…';
  if (t === 'ask_user') return '整理几个问题…';
  if (t === 'open_file') { const fs0 = [].concat((a && (a.path || a.paths)) || []); return '在 PS 里打开' + (fs0.length > 1 ? ' ' + fs0.length + ' 个文件' : '：' + one(path.basename(String(fs0[0] || '')))) + '…'; }
  if (t === 'list_dir') return '看一下文件夹里有哪些图' + (a && (a.dir || a.path) ? '：' + one(a.dir || a.path) : '') + '…';
  if (t === 'layer_op') return ({ show: '显示', hide: '隐藏', rename: '改名', opacity: '改不透明度', blend: '改混合模式', delete: '删除' }[a && a.op] || '改') + '图层' + (a && a.layerName ? '「' + one(a.layerName) + '」' : '') + '…';
  if (t === 'remember') return '记进长期守则…';
  if (t === 'save_doc') return '存一份 ' + String((a && a.format) || 'psd').toUpperCase() + ' 到' + (a && a.dir ? one(a.dir) : '桌面') + '…';
  if (t === 'edit_mask') return '改蒙版：' + ({ feather: '羽化', contract: '收缩', expand: '扩展', invert: '反相', delete: '删除', erase_part: '擦掉', keep_part: '只留', restore_part: '补回' }[a && a.op] || (a && a.op) || '') + (a && (a.obj || a.part) ? '「' + one(a.obj || a.part) + '」' : '') + '…';
  if (t === 'write_prompt') return '按来福语料写提示词' + (a && a.part ? '（' + one(a.part) + '）' : '') + '…';
  if (t === 'split_layers') return '把画面里的道具拆分图层（识图 + 补全 + 抠图，约 1-3 分钟）…';
  if (t === 'portrait_preset') return a && (a.name || a.id) ? '跑人像预设「' + one(a.name || a.id) + '」…' : '看一下存了哪些人像预设…';
  if (t === 'composite_scene') {
    if (a && a.generate === false) return '设置半合成参数…';
    return '半合成：' + ((a && a.identify) ? '先识图定物件 → ' : '') + '拼提示词 → 生成场景' + ((a && a.split) ? ' → 拆分图层' : '') + '…';
  }
  return t;
}

function toolResultLine(call, tr) {
  const t = call.tool, a = call.args || {};
  if (!tr || tr.ok === false) return toolLabel(t, a).replace(/…$/, '') + ' 没成：' + String((tr && tr.error) || '未知原因').slice(0, 120);
  if (t === 'ps_docs') return '读了 PS 文档 ' + (tr.docs || []).length + ' 张';
  if (t === 'ps_layers') return '读了图层 ' + (tr.layers || []).length + ' 层';
  if (t === 'capture') return '截了一张预览';
  if (t === 'open_file') return '打开了 ' + (tr.opened || []).map((o) => o.name).join('、') + (tr.fails && tr.fails.length ? '；' + tr.fails.length + ' 个没打开' : '');
  if (t === 'list_dir') return '文件夹里有 ' + (tr.count || 0) + ' 张图' + (tr.notFixable && tr.notFixable.count ? '（其中 ' + tr.notFixable.count + ' 张 RAW/TIFF/PSD 走不了文件夹批量）' : '');
  if (t === 'layer_op' || t === 'edit_mask') return '「' + (tr.layer || '') + '」' + (tr.did || '已完成');
  if (t === 'save_doc') return '存好了：' + tr.file;
  if (t === 'remember') return tr.already ? '守则里已经有这条了' : '记进了长期守则：' + String(tr.saved || '').slice(0, 60);
  if (t === 'write_prompt') return '按来福语料写好了 ' + String(tr.prompt || '').length + ' 字的提示词';
  if (t === 'split_layers') return (tr.msg || '拆分完成') + (tr.objects && tr.objects.length ? '：' + tr.objects.slice(0, 6).join('、') + (tr.objects.length > 6 ? ' 等 ' + tr.objects.length + ' 件' : '') : '');
  if (t === 'portrait_preset') {
    if (tr.presets && !tr.preset) return '存了 ' + (tr.presets.length || 0) + ' 套人像预设' + (tr.presets.length ? '：' + tr.presets.slice(0, 8).map((x) => x.name).join('、') : '');
    return '跑了人像预设「' + (tr.preset || '') + '」' + (tr.layers ? '，出了 ' + tr.layers + ' 层' : '');
  }
  if (t === 'composite_scene') {
    const g = tr.generated || {};
    return '半合成' + (tr.list ? '（清单：' + String(tr.list).slice(0, 60) + '）' : '') + (g.ok === false ? '：生成失败 ' + (g.error || '') : (g.done != null ? '：生成 ' + g.done + ' 张' : '：参数已设好'))
      + (tr.split ? (tr.split.ok ? '，已拆成 ' + (tr.split.objects || []).length + ' 件' : '，拆分没成：' + (tr.split.error || '')) : '');
  }
  if (t === 'fix_docs') return '修图完成 ' + (tr.okSteps != null ? tr.okSteps + '/' + tr.total + ' 道' : '') + (tr.fails && tr.fails.length ? '，' + tr.fails.length + ' 处没成：' + tr.fails.slice(0, 3).join('；') : '');
  if (t === 'fix_folder') {
    const f = tr.failed || [];
    return '文件夹修完 ' + (tr.done || 0) + ' 张' + (tr.fail ? '，失败 ' + tr.fail : '') + (tr.outDir ? ' → ' + tr.outDir : '')
      + (tr.opened && tr.opened.ok ? '（已开进 PS ' + (tr.opened.count || 0) + ' 张' + (tr.opened.more ? '，还有 ' + tr.opened.more + ' 张没开' : '') + '）' : '')
      + (f.length ? '；没修成：' + f.slice(0, 3).map((x) => x.file + '（' + x.why + '）').join('、') + (f.length > 3 ? ' 等 ' + f.length + ' 个' : '') : '');
  }
  return toolLabel(t, a).replace(/…$/, '') + ' 完成';
}

function slimResult(tr) {
  const o = Object.assign({}, tr || {});
  for (const k of ['docs', 'layers', 'opened', 'fails', 'per']) if (Array.isArray(o[k]) && o[k].length > 40) { o[k + 'Total'] = o[k].length; o[k] = o[k].slice(0, 40); }
  if (Array.isArray(o.layers)) o.layers = o.layers.map((l) => ({ id: l.id, name: l.name, depth: l.depth, visible: l.visible }));
  delete o.image; delete o.lines;
  return JSON.stringify(o).slice(0, 4000);
}
function toolLabelOf(call) { return toolLabel(call.tool, call.args || {}); }




const MAX_HOPS = 8;



async function askModel(rc, sys, msgs, images, signal, onProgress) {
  const contents = [];
  for (const h of (msgs || [])) {
    const t = String(h.content || '');
    if (!t.trim()) continue;
    const parts = [{ text: t }];


    for (const p of (Array.isArray(h.images) ? h.images : []).slice(0, 2)) {
      let b64 = '';
      try { b64 = fs.readFileSync(p).toString('base64'); } catch (e) {}
      if (b64) parts.push({ inlineData: { mimeType: /\.png$/i.test(p) ? 'image/png' : 'image/jpeg', data: b64 } });
    }
    contents.push({ role: h.role === 'user' ? 'user' : 'model', parts });
  }

  while (contents.length && contents[0].role !== 'user') contents.shift();
  const list = (Array.isArray(images) ? images : (images ? [images] : [])).filter((p) => typeof p === 'string' && p.trim()).slice(0, 6);
  if (list.length && contents.length) {

    const at = msgs.imageAt != null ? Math.min(msgs.imageAt, contents.length - 1) : contents.length - 1;
    for (const p of list) {
      let b64 = '';
      try { b64 = fs.readFileSync(p).toString('base64'); } catch (e) {}
      if (b64 && contents[at]) contents[at].parts.push({ inlineData: { mimeType: /\.png$/i.test(p) ? 'image/png' : 'image/jpeg', data: b64 } });
    }
  }
  const r = await ctx.callLLM({
    base: rc.base, key: ctx.cleanKey(rc.key), model: rc.model,
    system: sys, contents,
    genCfg: { temperature: 0.4, topP: 0.95, maxOutputTokens: ctx.chatLlmOf ? ctx.chatLlmOf('chat').max : 4096 },
    think: ctx.chatLlmOf ? ctx.chatLlmOf('chat').think : 'auto', tag: 'Agent',
    signal, onProgress,
  }, 180000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '模型没回话' };
  return { ok: true, text: String(r.text || '').trim(), usage: r.usage || null };
}


function expandAt(text, refs) {
  let out = String(text || '');
  for (const id of (refs || [])) {
    const it = itemById(id);
    if (!it) continue;
    const tag = '@' + it.name;
    if (out.includes(tag)) out = out.split(tag).join('\n【引用词条：' + it.name + '】\n' + it.text + '\n');
  }
  return out;
}

ipcMain.handle('agent-chat', async (_e, p) => {
  const q = (p && p.message) || '';
  const refs = Array.isArray(p && p.refs) ? p.refs : [];
  const image = (p && p.image) || null;

  const imgs = (Array.isArray(p && p.images) && p.images.length ? p.images : (image ? [image] : []))
    .filter((x) => typeof x === 'string' && x.trim()).slice(0, 6);
  const imageAt = imgs[0] || null;
  if (!String(q).trim() && !refs.length) return { ok: false, error: '说点什么' };
  const rc = ctx.chatResolve ? ctx.chatResolve('chat') : null;
  if (!rc) return { ok: false, error: '对话渠道没配好（AI 对话 → 设置）' };
  if (rc.err) return { ok: false, error: rc.err };

  const live = await liveContext();
  const sys = briefFor(live);
  let userText = expandAt(q, refs) || '（见附图）';

  const taskId = ctx.agentTaskCur ? ctx.agentTaskCur() : '';
  const hist = ctx.agentHistTail ? ctx.agentHistTail(12, taskId) : [];
  const ac = new AbortController();
  const rid = String((p && p.reqId) || '');
  if (rid) ctx.agentAborts && ctx.agentAborts.set(rid, ac);
  const step = (t) => { try { if (ctx.agentStep) ctx.agentStep(t, taskId); } catch (e) {} };

  const use = { n: 0, in: 0, out: 0, think: 0, cached: 0 };
  const addUse = (u) => { if (!u) return; use.n++; use.in += u.in || 0; use.out += u.out || 0; use.think += u.think || 0; use.cached += u.cached || 0; };
  const useOut = () => (use.n ? { in: use.in, out: use.out, think: use.think, cached: use.cached } : null);
  const save = async (reply) => (ctx.agentHistAdd ? await ctx.agentHistAdd({ user: q, reply, image: imageAt, imgs: imgs.length > 1 ? imgs : undefined, taskId, usage: useOut() }) : null);

  const msgs = hist.map((h) => ({ role: h.role, content: h.content }));
  msgs.push({ role: 'user', content: userText });
  msgs.imageAt = msgs.length - 1;
  const hops = [];
  let lastText = '';


  const acc = { think: 0, out: 0 };
  let hopNow = { think: 0, out: 0 };
  const prog = (g) => {
    hopNow = { think: (g && g.think) || 0, out: (g && g.out) || 0 };
    let tx = String((g && g.text) || '');
    const cut = tx.indexOf('```');
    if (cut >= 0) tx = tx.slice(0, cut);
    try { ctx.broadcast('chat-stream', { reqId: rid, task: taskId, think: acc.think + hopNow.think, out: acc.out + hopNow.out, approx: !!(g && g.approx), text: tx.slice(-1600) }); } catch (e) {}
  };
  try {
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const r = await askModel(rc, sys, msgs, imgs, ac.signal, prog);
      acc.think += hopNow.think; acc.out += hopNow.out; hopNow = { think: 0, out: 0 };
      addUse(r.usage);
      if (!r.ok) return { ok: false, error: r.error, cancelled: !!ac.signal.aborted, hops };
      lastText = r.text;
      const call = parseTool(r.text);
      if (!call) {

        const saved = await save(r.text);
        return { ok: true, reply: r.text, ts: saved && saved.ts, id: saved && saved.id, hops, usage: useOut() };
      }


      if (call.tool === 'ask_user' && autoOn()) {
        const qs = Array.isArray(call.args && call.args.questions) ? call.args.questions : [];
        step('· 全自动：不提问，按最保守的默认继续（本来想问：' + qs.join(' / ').slice(0, 80) + '）');
        msgs.push({ role: 'assistant', content: r.text });
        msgs.push({ role: 'user', content: '【全自动模式】用户不在电脑前，这些问题不会有人回答。按你最保守的默认值自己决定，然后继续做；只把"你替他假设了什么"记在最后报告里。现在接着给下一个动作，或者全部做完后直接报结果。' });
        continue;
      }
      if (call.tool === 'ask_user') {
        const qs = Array.isArray(call.args && call.args.questions) ? call.args.questions : [];
        const head = String(r.text).replace(/```[\s\S]*?```/g, '').trim();
        const reply = (head ? head + '\n' : '') + qs.map((x, i) => (i + 1) + '. ' + x).join('\n');
        const out = reply || '需要你说清楚一点';
        const saved = await save(out);
        return { ok: true, reply: out, needUser: true, questions: qs, ts: saved && saved.ts, id: saved && saved.id, hops, usage: useOut() };
      }
      step('▶ ' + toolLabelOf(call));
      const tr = await runTool(call);
      hops.push({ tool: call.tool, args: call.args, result: tr });
      step((tr && tr.ok === false ? '✗ ' : '✓ ') + toolResultLine(call, tr));
      if (ac.signal.aborted) { await save(lastText + '\n\n（已停止）'); return { ok: false, error: '已停止', cancelled: true, hops }; }

      msgs.push({ role: 'assistant', content: r.text });

      const capImg = call.tool === 'capture' && tr && tr.ok && tr.file ? [tr.file] : null;
      if (capImg) { const old = msgs.filter((m) => m.images); for (const m of old.slice(0, Math.max(0, old.length - 1))) delete m.images; }
      msgs.push({ role: 'user', images: capImg || undefined, content: '【动作 ' + call.tool + ' 的结果】\n' + slimResult(tr)
        + (capImg ? '\n（这张预览图已经附在这条消息里，你可以直接看画面）' : '')
        + '\n\n还需要别的动作就再给一个 json 代码块（一次一个）；做完了就按工作规范第二、五节用中文报结果：做了什么、成没成、存到哪了、有没有失败的。不要反思。' });
    }

    const out = (lastText && !parseTool(lastText) ? lastText : '') || '这一轮动作太多，先停在这儿——你再说一句我就接着做';
    const saved = await save(out);
    return { ok: true, reply: out, ts: saved && saved.ts, id: saved && saved.id, hops, usage: useOut() };
  } finally {
    if (rid && ctx.agentAborts) ctx.agentAborts.delete(rid);
  }
});


ipcMain.handle('agent-cancel', (_e, p) => {
  const ac = ctx.agentAborts && ctx.agentAborts.get(String((p && p.reqId) || ''));
  if (ac) { try { ac.abort(); } catch (e) {} }
  return { ok: !!ac };
});


ipcMain.handle('agent-pick-dir', async (_e, kind) => {
  try { if (ctx.setTopmostAll) ctx.setTopmostAll(false); } catch (e) {}
  const r = await dialog.showOpenDialog({ title: String(kind || '选择文件夹'), properties: ['openDirectory', 'createDirectory'] });
  try { if (ctx.setTopmostAll) ctx.setTopmostAll(true); } catch (e) {}
  try { if (ctx.assertTopmost) ctx.assertTopmost('Agent 选文件夹'); } catch (e) {}
  return (r && !r.canceled && r.filePaths && r.filePaths[0]) || '';
});


ipcMain.handle('agent-lib', () => ({ ok: true, items: libItems().map((x) => ({ id: x.id, name: x.name, group: x.group, preview: String(x.text || '').slice(0, 80) })) }));


ipcMain.handle('agent-fix-folder-test', async (_e, p) => {
  if (!ctx.agentFixFolder) return { ok: false, error: '文件夹批量没就绪' };
  return await ctx.agentFixFolder(Object.assign({ format: 'psd', quality: 95, n: 1 }, p || {}, { mock: true }));
});


ipcMain.handle('agent-brief-len', () => ({ len: brief().length }));

ctx.agentPlan = { brief: briefFor };
ctx.agentRunTool = runTool;
module.exports = { _test: { parseTool, expandAt, brief } };
