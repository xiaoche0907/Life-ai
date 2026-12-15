



'use strict';
const { ipcMain, utilityProcess, app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const { humanizeErr } = require('./err-human');

const TOTAL = 9;
const MODEL_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));
let run = null;

function progress(step, msg, extra) {
  const p = Object.assign({ state: 'running', step, total: TOTAL, msg }, extra || {});
  if (run) run.step = step;
  ctx.broadcast('split-progress', p);
}
function finish(state, msg, extra) {
  ctx.broadcast('split-progress', Object.assign({ state, step: run ? run.step : 0, total: TOTAL, msg }, extra || {}));

  lastRun = { state, msg, objects: (extra && extra.objects) || [], at: Date.now() };
}
let lastRun = null;


function startWorker() {
  const w = utilityProcess.fork(path.join(__dirname, 'split-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 拆分图层' });
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  w.on('message', (m) => {
    const p = pend.get(m.id); if (!p) return;
    if (m.progress || m.note) { if (p.onProgress) p.onProgress(m.progress, m.note); return; }
    pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
  });
  w.on('exit', (code) => { for (const p of pend.values()) p.reject(new Error(run && run.stopped ? '已停止' : '拆分工作进程意外退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : ''))); pend.clear(); });
  const call = (op, args, onProgress) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject, onProgress }); w.postMessage({ id, op, args }); });
  return { w, call };
}


const DETECT_PROMPT = `图1是原始照片；图2是在图1基础上后期加入了一些物体后的成片；图3是图2里和图1有差异的区域（其余部分涂成灰色）。图3里除了新加的物体，还可能有被顺带重画的地面、墙面、天空、远处大片环境、人物、人物手里原本就有的道具——这些都不要列。
请只列出图1里原本没有、图2里新加入的独立物体。每件单独列；同一件物体被别的东西隔成了几段，也只算一件。
贴着镜头、大幅虚化、只露出一角或被画面边框切掉一部分的前景物体（如画面边缘虚化的花枝、布料）同样要列，不要漏。
新加的花草绿植、石台、柱子、雕像、家具、摆件这类独立物件也要列（它们不是"背景"）；只有地面、墙面、天空这类大面积环境不列。
先把图2从左到右、从上到下通看一遍，把新加的东西都找出来再输出，宁多勿漏。
逐个给出：
- id：编号，从 1 开始
- name：中文名称
- box：[ymin, xmin, ymax, xmax]，0-1000 归一化坐标，框住它在图2里看得见的全部部分
- points：在它看得见的部分上取 2~5 个点 [[y, x], ...]（0-1000）。被隔成几段的，每一段至少一个点；点必须落在这件物体自己身上，不能落在别的物体、人物或背景上
- blur：根据景深推断它在图2里的虚化程度。先判断照片的对焦平面（通常在人物身上），离对焦平面越远（不论在人物前面还是后面）越虚。只填数字：0=清晰，1=轻微虚化，2=明显虚化，3=强烈虚化
- blur_reason：一句话说明判断依据（例如「前景，离镜头很近，对焦在人物上」）
- occludes：它在图2里挡住了清单里哪些物体的一部分，填那些物体的 id 数组，没有就填 []。放在别的物体上面或前面的东西算挡住了它（例如桌上的茶壶挡住了桌布，就在茶壶这一项填桌子的 id）；前景里虚化的东西盖住了后面的物体，也要填
- full：一句话描述这件物体完整时的样子，特别是被挡住、被边框切掉的那部分是什么（例如「一只蹲坐的白色陶瓷兔子，整个身体」「打开的木盒，盒里放着一对白色兔耳发箍」）
只输出一个 JSON 数组，不要任何解释。`;

const DETECT_PROMPT_SINGLE = `这是一张照片。请列出画面里除人物以外的所有独立物体：道具、家具、摆件、花草绿植、石台、雕像、布料、飘在空中的东西等，每件单独列；同一件物体被别的东西隔成了几段，也只算一件。
不要列：人物本身、人物身上穿戴的和手里拿着的东西、地面、墙面、天空、远处大片环境。
贴着镜头、大幅虚化、只露出一角或被画面边框切掉一部分的前景物体同样要列。先把画面从左到右、从上到下通看一遍再输出，宁多勿漏。
逐个给出：
` + DETECT_PROMPT.slice(DETECT_PROMPT.indexOf('- id：')).replace(/图2/g, '照片');


function modelDownMsg(model, provLabel, raw) {
  const ch = provLabel ? '「' + provLabel + '」渠道' : '当前渠道';
  const why = String(raw || '').replace(/^.*?—\s*/, '').slice(0, 80);
  return '识图无法进行：' + ch + '的模型「' + model + '」当前不可用' + (why ? '（服务端返回：' + why + '）' : '') + '。'
    + '这通常是渠道侧该模型已下架或正在维护，与本地模型无关。请到「AI 对话 → 设置 → 其它功能的模型」把「半合成识图」那一行换成一个支持看图的模型后重试（这一行也管拆分图层的识图）。';
}

async function detect(imgs, signal, single) {
  const config = ctx.config;

  const rc = ctx.chatResolveDet();
  if (rc.err) throw new Error('识图无法进行：' + rc.err);
  const cp = { base: rc.base, key: rc.key, label: rc.label };
  const model = rc.model;
  const parts = [{ text: single ? DETECT_PROMPT_SINGLE : DETECT_PROMPT }].concat(imgs.map((d) => ({ inlineData: { mimeType: 'image/jpeg', data: d } })));
  const r = await ctx.callLLM({ base: cp.base, key: ctx.cleanKey(cp.key), model, contents: [{ role: 'user', parts }], genCfg: { temperature: 0.1, topP: 0.9, maxOutputTokens: 16384 }, signal, tag: '拆分识图' }, 150000);
  if (!r.ok) throw new Error(modelDownMsg(model, cp.label, r.error));
  const txt = String(r.text || '').replace(/```[a-z]*\n?|```/gi, '');
  const m = txt.match(/\[[\s\S]*\]/);
  let arr = []; try { arr = m ? JSON.parse(m[0]) : []; } catch (e) { throw new Error('识图回复的内容无法解析成清单，请重试；若反复出现，请换一个支持看图的模型。'); }
  return { objects: arr.filter((o) => o && Array.isArray(o.box)), model, prov: cp.label || wantProv };
}


const SIDE = { left: '左侧', right: '右侧', top: '上方', bottom: '下方' };
const BLUR_TEXT = ['清晰对焦', '轻微虚化', '明显虚化', '强烈虚化'];
function gridPrompt(g) {
  const lines = g.items.map((it, j) => {

    let t = `第${j + 1}格「${it.name}」` + (it.full ? `（完整的样子：${String(it.full).replace(/[\r\n]+/g, ' ').slice(0, 80)}）` : '') + `：把它补成完整的一整件——补全被挡住、缺失和断开的部分`;
    if (it.sides.length) t += `；它的${it.sides.map((s) => SIDE[s]).join('、')}被照片边框切断了，把那一侧也补画完整`;
    t += `；它在照片里是${BLUR_TEXT[it.blur] || '清晰对焦'}的，整件（包括补出来的部分）保持同样的${it.blur ? '虚化程度' : '清晰度'}`;
    return t;
  });
  return `这是一张 1:1 纯白背景的素材拼图，按 ${g.cols}×${g.rows} 的格子每格摆了一件物体（从左到右、从上到下数）。这些物体是从一张照片里抠出来的，有的被挡住缺了一部分，有的断开成几段，有的被照片边框切掉了一截。
每一格要做的事：
${lines.join('\n')}
所有补出来的部分：形状顺着原有轮廓自然延续，透视、材质、颜色、光影与已有部分一致，并与已有部分严丝合缝地接上；补画的部分画在它所在格子的空白处。
严格限制：
1. 已有部分的位置、大小、角度不变，不许挪动、缩放。
2. 每件物体只待在自己的格子里，不许跨格，不许和别的物体合并。
3. 背景保持纯白 #FFFFFF：不要加阴影、地面、格子线或任何环境。
4. 不要添加任何别的物体、文字或编号。
5. 输出保持 1:1 画幅。`;
}




const GROUP = '来福 拆分组';
async function findTarget() {
  if (!ctx.psConnected || !ctx.psConnected()) throw new Error('PS 没连上桥接件');
  if (ctx.bridgeVer() < 72) throw new Error('桥接件需要更新到 v72 才能拆分（重启一次 PS 即可自动更新）');
  const r = await ctx.sendToPSAwait({ action: 'listLayerStack', params: {} }, 20000);
  const st = (r && r.result) || {};
  if (!r || !r.ok || !st.ok) throw new Error('读不到 PS 图层：' + ((r && r.error) || st.error || '未知原因'));
  const layers = st.layers || [];
  const tasks = (ctx.getGenTasks() || []).filter((t) => t.layerId != null && t.layerDoc === st.docId && t.file && t.inputFile && fs.existsSync(t.file) && fs.existsSync(t.inputFile));
  for (const L of layers) {
    if (!L.visible) continue;
    const t = tasks.find((x) => x.layerId === L.id);
    if (t) {
      if (t.antiMode) throw new Error('这张是开着抗截断生成的，暂不支持拆分');
      return { task: t, layer: L, docId: st.docId };
    }
  }
  const mine = (L) => L.name === GROUP || L.parent === GROUP;
  const idx = layers.findIndex((L) => L.visible && !mine(L) && /^(pixel|smartObject)$/i.test(L.kind));
  if (idx < 0) throw new Error('PS 当前文档里没找到可拆的图层（要一个显示着的普通图层或智能对象）');

  const alone = !layers.slice(idx + 1).some((L) => L.visible && !/group/i.test(L.kind));
  return { task: null, layer: layers[idx], docId: st.docId, alone };
}



async function capturePair(tg, tag) {
  const cap = async () => {
    const r = await ctx.sendToPSAwait({ action: 'captureInput', params: { docId: tg.docId, fullIfNoSel: true, maxEdge: 3072, antiMode: 0 } }, 60000);
    const c = r && r.result;
    if (!r || !r.ok || !c || !c.image) throw new Error('截不到 PS 画面：' + ((r && r.error) || (c && c.note) || '未知原因'));
    return c;
  };

  const bpErr = (r) => (!r || !r.ok) ? ((r && r.error) || '未知原因') : (((r.result && r.result.result) || []).find((x) => x && x._obj === 'error') || {}).message || '';
  const vis = (show) => ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：拆分取原图', descriptors: [{ _obj: show ? 'show' : 'hide', null: [{ _ref: 'layer', _id: tg.layer.id }] }] } }, 20000);
  const ai = await cap();
  let og = null;
  if (!tg.alone) {
    const he = bpErr(await vis(false));
    if (he) throw new Error('临时关掉「' + tg.layer.name + '」失败：' + he);
    try { og = await cap(); } finally { await vis(true); }

    if (og.image === ai.image) og = null;
  }
  const dir = ctx.genDir();
  const aiPath = path.join(dir, `gen_split_${tag}_ai.jpg`);
  fs.writeFileSync(aiPath, Buffer.from(ai.image, 'base64'));
  let origPath = null;
  if (og) { origPath = path.join(dir, `gen_split_${tag}_orig.jpg`); fs.writeFileSync(origPath, Buffer.from(og.image, 'base64')); }
  return { aiPath, origPath, selection: ai.selection, srgb: !!ai.srgb, noOrig: !og };
}


async function tagSrgb(files, want) {
  if (!want) return;
  const { tagSrgbFile } = require('./srgb-tag');
  for (const f of files) await tagSrgbFile(f);
}

async function startRun() {
  const stopped = () => !run || run.stopped;
  const tag = Date.now().toString(36);
  progress(1, '找 PS 里当前显示的半合成结果');
  const tg = await findTarget();
  let src;
  if (tg.task) {
    ctx.olog('▶ 拆分图层：「' + tg.layer.name + '」');
    src = { origPath: tg.task.inputFile, aiPath: tg.task.file, selection: tg.task.selection, srgb: ctx.wantSrgbTag ? ctx.wantSrgbTag(tg.docId) : false };
  } else {
    progress(1, '截取「' + tg.layer.name + '」' + (tg.alone ? '' : '和它下面的原图'));
    src = await capturePair(tg, tag);
    ctx.olog('▶ 拆分图层：「' + tg.layer.name + '」' + (src.noOrig ? '（文档里没有原图：直接拆画面里人物以外的物件）' : '（不是本软件这次贴回的，拿它和下面的画面对比）'));
  }
  if (stopped()) return;
  const W = startWorker(); run.worker = W.w;
  await W.call('init', require('./modelstore').initArgs(MODEL_DIR()));
  progress(2, src.noOrig ? '没有原图：准备整张画面' : '对比原图找改动');
  const pr = await W.call('prep', { origPath: src.origPath, aiPath: src.aiPath }, (m) => m && progress(2, m));
  if (stopped()) return;
  if (!pr.noOrig) ctx.olog('· 改动占画面 ' + Math.round(pr.changed * 100) + '%');
  progress(3, src.noOrig ? '识图：认出画面里的物件' : '识图：认出新加的道具');
  const dt = await detect(pr.imgs, run.ctrl.signal, pr.noOrig);
  if (stopped()) return;
  if (!dt.objects.length) throw new Error(pr.noOrig ? '识图没认出画面里可拆的物件' : '识图没认出新加的道具');
  progress(4, 'SAM 切分 ' + dt.objects.length + ' 件');
  const sg = await W.call('segment', { objects: dt.objects }, (m, note) => { if (m) progress(4, m); if (note) ctx.olog('· ' + note); });
  if (stopped()) return;
  if (!sg.objects.length) throw new Error('没有可拆的道具');
  progress(5, '按远近排序', { objects: sg.objects });
  ctx.olog('✓ 认出 ' + sg.objects.length + ' 件：' + sg.objects.map((o) => o.name + '（' + o.blurName + (o.blurBy === 'local' ? '·本地估' : '') + '）').join('、'));
  progress(6, '香蕉补全中…（约 1 分钟）', { objects: sg.objects });
  const gridFile = path.join(ctx.genDir(), `gen_split_${tag}_grid.jpg`);
  const gm = await W.call('grid', { outPath: gridFile });
  if (stopped()) return;
  const g = await ctx.generateOne({ prompt: gridPrompt(gm), inputImage: fs.readFileSync(gridFile).toString('base64'), inputMime: 'image/jpeg', ratio: '1:1', size: '4K' });
  if (stopped()) return;
  if (!g || !g.ok) throw new Error('香蕉补全失败：' + ((g && g.error) || '未知原因'));
  progress(7, 'BiRefNet 抠图（收缩羽化 2px）', { objects: sg.objects });
  const bd = await W.call('build', { bananaPath: g.file, selection: src.selection, outDir: ctx.genDir(), tag }, (m, note) => {
    if (note) ctx.olog('· ' + note);
    if (!m) return; progress(/^对位|^校色|^生成图层/.test(m) ? 8 : 7, m, { objects: sg.objects });
  });
  if (stopped()) return;
  try { W.w.kill(); } catch {}
  if (!bd.layers.length) throw new Error('没有抠出可放回的图层');
  progress(9, '放进 PS', { objects: sg.objects });
  await tagSrgb(bd.layers.map((L) => L.path), src.srgb);

  const hideId = src.noOrig ? null : tg.layer.id;
  const pr9 = await ctx.sendToPSAwait({ action: 'placeLayers', params: {
    docId: tg.docId, groupName: GROUP, hideLayerId: hideId,
    layers: bd.layers.map((L) => ({ path: L.path, left: L.left, top: L.top, w: L.w, h: L.h, name: L.name })),
  } }, 0);
  const res = (pr9 && pr9.result) || {};
  if (!pr9 || !pr9.ok || !res.placed) throw new Error('放进 PS 失败：' + ((pr9 && pr9.error) || res.error || res.note || '未知原因'));

  if (hideId != null) try {
    const q = await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：拆分收尾', descriptors: [{ _obj: 'get', _target: [{ _property: 'visible' }, { _ref: 'layer', _id: hideId }, { _ref: 'document', _id: tg.docId }] }] } }, 15000);
    const v = q && q.ok && q.result && q.result.result && q.result.result[0] && q.result.result[0].visible;
    if (v === true) {
      await ctx.sendToPSAwait({ action: 'batchPlay', params: { commandName: '来福：拆分收尾', descriptors: [{ _obj: 'hide', null: [{ _ref: 'layer', _id: hideId }] }] } }, 15000);
      ctx.dlog && ctx.dlog('[split] placeLayers 没关上原结果层，已补关');
    }
  } catch (e) {}
  const msg = '拆出 ' + res.placed + ' 件，已放进 PS「来福 拆分组」' + (hideId != null ? '，原结果层已隐藏' : '');
  ctx.olog('✓ ' + msg + '；计算设备：' + (bd.device === 'dml' ? '显卡' : 'CPU') + (res.note ? '；' + res.note : ''), 'ok');
  finish('done', msg, { objects: sg.objects });
}

ipcMain.handle('split-start', () => {
  if (run) return { ok: false, error: '上一次拆分还在进行' };
  const nd = require('./modelstore').need(['depth', 'matte', 'point'], '拆分图层');
  if (nd) return nd;
  beginRun();
  return { ok: true };
});
ipcMain.handle('split-stop', () => {
  if (!run) return { ok: false };
  run.stopped = true; try { run.ctrl.abort(); } catch {} if (run.worker) { try { run.worker.kill(); } catch {} }
  ctx.olog('■ 拆分图层已停止');
  return { ok: true };
});
ipcMain.handle('split-status', () => ({ running: !!run, step: run ? run.step : 0, total: TOTAL, last: lastRun }));


function beginRun() {
  run = { ctrl: new AbortController(), stopped: false, step: 0, worker: null };
  startRun().then(() => {
    if (run && run.stopped) finish('stopped', '已停止');
  }).catch((e) => {
    const raw = run && run.stopped ? '已停止' : String((e && e.message) || e);

    const msg = run && run.stopped ? raw : (humanizeErr(raw) || raw);
    if (!(run && run.stopped)) ctx.olog('✗ 拆分图层：' + msg, 'err');
    finish(run && run.stopped ? 'stopped' : 'error', msg);
  }).finally(() => { if (run && run.worker) { try { run.worker.kill(); } catch {} } run = null; });
}



ctx.splitRunAndWait = async () => {
  if (run) return { ok: false, error: '上一次拆分还在进行' };
  const nd = require('./modelstore').need(['depth', 'matte', 'point'], '拆分图层');
  if (nd) return Object.assign({ ok: false }, nd);
  lastRun = null;
  const t0 = Date.now();
  beginRun();

  for (let i = 0; i < 1000; i++) {
    await new Promise((res) => setTimeout(res, 600));
    if (lastRun && lastRun.at >= t0) return { ok: lastRun.state === 'done', state: lastRun.state, msg: lastRun.msg, objects: lastRun.objects || [] };
    if (!run) break;
  }
  return lastRun ? { ok: lastRun.state === 'done', state: lastRun.state, msg: lastRun.msg, objects: lastRun.objects || [] }
    : { ok: false, state: 'error', msg: '拆分超时（10 分钟没出结果）' };
};

module.exports = { _gridPrompt: gridPrompt, _detectPrompt: DETECT_PROMPT };
