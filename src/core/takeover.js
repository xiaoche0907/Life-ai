





'use strict';
const { ipcMain, app, dialog, nativeImage, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const ctx = require('./ctx');

const log = (m) => { try { ctx.dlog('[takeover] ' + m); } catch (e) {} };
const olog = (m, kind) => { try { ctx.olog('🤖 [接管修图] ' + m, kind); } catch (e) {} };


const PART_DEF = {
  face: '脸部：从发际线上方一点点到下巴下方一点点，只框面部本身（不包含头发主体，不含脖子以下）',
  hair: '头发：全部头发，长发要框到发梢（及腰长发框到腰部）',
  flyhair: '飞舞的头发：离开头部轮廓、在空中飘起来/飞散开的那部分发丝和发束，框到最远的发梢（不含贴着头和身体垂下的头发）',
  upper: '上半身：从腰部（腰最细的地方）往上一直到头顶（含头发顶部），左右框到身体外沿；坐姿时腰被腿挡住，也按身体的腰部位置判断，不要框到臀部',
  chest: '胸部：只框完整的胸部本身——上沿到锁骨下方，下沿到胸部下缘（下胸围），左右到胸部外沿；不要框到肩膀、手臂和腰，不要框得很大',
  waist: '腰部：从肋骨下沿到胯骨上沿（腰最细的那一段，左右含腰两侧）',
  hip: '臀部：整个臀部，从腰下沿到臀部下沿（臀部和大腿交界处）',
  crotch: '胯部：骨盆区域，从胯骨上沿到大腿根，左右到两侧胯骨外沿',
  thigh: '大腿：两条大腿，从大腿根到膝盖（含膝盖）',
  calf: '小腿：两条小腿，从膝盖下方到脚踝',
  feet: '脚部：只框两只脚（含鞋），从脚踝到脚尖，不含小腿',
  legs: '整条腿：完整的两条腿，从大腿根（大腿骨顶端）再往上一点点开始，一直到脚底（含鞋）',
  headupper: '头部+上半身：从头顶（含头发顶部）到大腿根（胯部）',
  waisthip: '腰部+臀部：从肋骨下沿到臀部下沿',
  waistthigh: '腰部+大腿：从肋骨下沿到膝盖',
  handprop: '角色手中的道具：角色手里拿着/握着的道具整件（武器、扇子、伞、书、杯子、灯笼等），露在手外的部分全部框进去',
  nearprop: '角色身边的道具：角色身边、没拿在手里的最显眼的一件道具或布景物件（椅子、梯子、箱子、花瓶、灯等）整件',
  ground: '地面：画面里能看见的地面/地板区域（人物脚下及其延伸出去的地面，不含墙面和背景布的竖直部分）',
};
const PART_CN = { full: '全图', face: '脸部', hair: '头发', flyhair: '飞舞的头发', upper: '上半身', chest: '胸部', waist: '腰部', hip: '臀部', crotch: '胯部', thigh: '大腿', calf: '小腿', feet: '脚部', legs: '整条腿', headupper: '头部+上半身', waisthip: '腰部+臀部', waistthigh: '腰部+大腿', handprop: '手中的道具', nearprop: '身边的道具', ground: '地面', object: '指定物件' };
const NO = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';


const DEF = { source: 'ps', steps: [], follow: true, provider: '', model: '', size: '2K', count: 1, retry: 2, mask: 'box', feather: 3, output: 'keep', crash: false, remind: 'beep', remindSecs: 20, musicFile: '' };
const setFile = () => path.join(app.getPath('userData'), 'takeover.json');
let settings = null;
function loadSettings() {
  if (settings) return settings;
  let s = {};
  try { s = JSON.parse(fs.readFileSync(setFile(), 'utf8')) || {}; } catch (e) { s = {}; }
  settings = Object.assign({}, DEF, s, { shutdown: false });
  if (!Array.isArray(settings.steps)) settings.steps = [];
  return settings;
}
function saveSettings(s) {
  settings = Object.assign(loadSettings(), s || {});
  const { shutdown, ...keep } = settings;
  try { fs.writeFileSync(setFile(), JSON.stringify(keep, null, 1)); } catch (e) { log('存设置失败 ' + e.message); }
  return settings;
}
ipcMain.handle('takeover-get', () => {
  const c = ctx.config, prov = c.provider;
  const pc = (c.providers && c.providers[prov]) || {};
  const meta = (ctx.providerMeta && ctx.providerMeta(prov)) || (ctx.PROVIDERS && ctx.PROVIDERS[prov]) || {};
  let det = null, wr = null;
  try { const d = detConf(); det = { label: d.label, model: d.model, via: d.via }; } catch (e) {}
  try { const w = writeConf(); wr = w && { label: w.label, model: w.model, via: w.viaCap === 'takeoverWrite' ? 'AI 对话设置' : '跟随 AI对话' }; } catch (e) {}
  return { settings: loadSettings(), running: !!run, shapeOk: shapeAvailable(), models: { det, write: wr }, genCard: { provider: prov, provLabel: meta.label || prov, model: pc.model || '', size: (c.gen && c.gen.size) || '2K', count: Number(c.gen && c.gen.count) || 1 } };
});
ipcMain.handle('takeover-save', (_e, s) => ({ ok: true, settings: saveSettings(s) }));
ipcMain.handle('takeover-pick-file', async (_e, kind) => {
  const r = await dialog.showOpenDialog({ title: '选择提醒音乐', properties: ['openFile'], filters: [{ name: '音频', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }] });
  try { if (ctx.assertTopmost) ctx.assertTopmost('接管修图选文件'); } catch (e) {}
  return (r && !r.canceled && r.filePaths && r.filePaths[0]) || '';
});







function writeSys(extra) {
  let corpus = '';
  try { corpus = String((ctx.resolveCorpus && ctx.resolveCorpus('b_corpus').text) || '').trim(); } catch (e) { corpus = ''; }
  const base = '你是资深人像修图师，也是 AI 修图提示词写手。用户会告诉你要修的部位和想要的效果，请写一段直接发给图像生成模型的中文修图提示词：'
    + '只修改这个部位；人物身份与五官、姿势、服装款式、构图、光线方向、背景都保持原图不变；写清楚要达到的质感和效果，不要夸张变形。'
    + (extra ? '\n' + extra : '')
    + '\n只输出提示词正文，不要解释、不要标题、不要加引号。';
  return corpus ? corpus + '\n\n────────\n【这一次的任务】\n' + base : base;
}
ctx.writePromptSystem = writeSys;

ctx.writePrompt = async (p) => {
  const need = String((p && p.need) || '').trim();
  if (!need) return { ok: false, error: '先写一句你想要什么效果' };
  const rc = writeConf();
  if (!rc) return { ok: false, error: '对话渠道没准备好' };
  if (rc.err) return { ok: false, error: rc.err };
  const part = PART_CN[p.part] || p.part || '';
  const sys = writeSys('按上面这份工法写：锁住人物/画幅/色彩/透视，少而硬，不堆"严禁"。');
  const user = '部位：' + part + (p.obj ? '（' + p.obj + '）' : '') + '\n想要的效果：' + need;
  const r = await ctx.callLLM({ base: rc.base, key: rc.key, model: rc.model, system: sys, contents: [{ role: 'user', parts: [{ text: user }] }], genCfg: { temperature: 0.7, maxOutputTokens: 4096 }, tag: '写提示词' }, 90000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || '没写出来' };
  const text = String(r.text || '').replace(/^```[a-z]*\s*|```$/gi, '').trim();
  return text ? { ok: true, text, model: rc.model } : { ok: false, error: '模型没回内容' };
};
ipcMain.handle('takeover-write-prompt', (_e, p) => ctx.writePrompt(p || {}));


const ps = (action, params, t) => ctx.sendToPSAwait({ action, params }, t || 60000);
const px = (v) => ({ _unit: 'pixelsUnit', _value: v });
const SEL = [{ _ref: 'channel', _property: 'selection' }];
const rectSel = (r) => ({ _obj: 'set', _target: SEL, to: { _obj: 'rectangle', top: px(r.top), left: px(r.left), bottom: px(r.bottom), right: px(r.right) } });
const noSel = () => ({ _obj: 'set', _target: SEL, to: { _enum: 'ordinal', _value: 'none' } });

async function bp(docId, descs, name) {
  const all = (docId != null ? [{ _obj: 'select', _target: [{ _ref: 'document', _id: docId }] }] : []).concat(descs.filter(Boolean));
  const r = await ps('batchPlay', { commandName: name || '来福：接管修图', descriptors: all }, 60000);
  const list = (r && r.result && r.result.result) || [];
  const bad = list.filter((x) => x && x._obj === 'error');
  if (!r || !r.ok || bad.length) throw new Error((r && r.error) || bad.map((x) => x.message || x.result).join('/') || 'PS 命令没执行成功');
  return list;
}
async function grab(docId, rect, maxEdge) {
  await bp(docId, [rectSel(rect)], '来福：接管修图 选区');
  const r = await ps('captureInput', { docId, maxEdge }, 30000);
  const cap = r && r.result;
  if (!r || !r.ok || !cap || !cap.image) throw new Error('截不到这块画面：' + ((r && r.error) || (cap && cap.note) || '未知原因'));
  return cap;
}



function detConf() {
  const r = ctx.chatResolveDet();
  return { label: r.label, base: r.base, key: r.key, model: r.model, via: r.viaCap === 'ask' ? '半合成识图那一行' : '跟随 AI对话', err: r.err };
}

function writeConf() {
  return ctx.chatResolve ? ctx.chatResolve('takeoverWrite') : null;
}
async function detect(b64, items, signal) {
  const cp = detConf();
  if (cp.err) throw new Error('识图没法开始：' + cp.err);
  const model = cp.model;
  const prompt = '请检测图中主要人物（真人或动漫角色均可）的以下部位，给出每个部位的紧贴边界框：\n'
    + items.map((it) => '- ' + it.key + '(' + it.def + ')').join('\n')
    + '\n直接只输出一个JSON对象，不要任何思考过程、解释或代码块标记。格式：{"' + items[0].key + '":[ymin,xmin,ymax,xmax],...}\n'
    + '坐标为相对整张图的0-1000归一化整数（ymin=框上边,xmin=框左边,ymax=框下边,xmax=框右边）。图中不存在或完全出画的部位值为null。';
  let last = '';
  for (let att = 1; att <= 3; att++) {
    if (signal && signal.aborted) throw new Error('已停止');
    const r = await ctx.callLLM({ base: cp.base, key: ctx.cleanKey(cp.key), model, contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: b64 } }] }], genCfg: { temperature: 0.1, topP: 0.9, maxOutputTokens: 8192 }, signal, tag: '识图定框' }, 120000);
    if (r && r.ok) {
      const txt = String(r.text || '').replace(/```[a-z]*\n?|```/gi, '');
      const m = txt.match(/\{[\s\S]*\}/);
      try { if (m) return { boxes: JSON.parse(m[0]), model, prov: cp.label }; } catch (e) {}
      last = '识图返回的不是合法 JSON';
    } else last = (r && r.error) || '识图失败';
    log('识图第' + att + '次失败：' + last);
    if (att < 3) await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error('识图 3 次都失败：' + last);
}
const toBox = (a, W, H) => {
  if (!Array.isArray(a) || a.length !== 4 || !a.every((v) => typeof v === 'number')) return null;
  let [y1, x1, y2, x2] = a; if (y2 < y1) [y1, y2] = [y2, y1]; if (x2 < x1) [x1, x2] = [x2, x1];
  const b = { x: x1 / 1000 * W, y: y1 / 1000 * H, w: (x2 - x1) / 1000 * W, h: (y2 - y1) / 1000 * H };
  return (b.w >= 16 && b.h >= 16) ? b : null;
};




function finalRect(b, W, H, pad) {
  const grow = 1 + pad / 100;
  let fw = Math.max(64, b.w * grow), fh = Math.max(64, b.h * grow);
  const ratio = ctx.nearestRatio ? ctx.nearestRatio(Math.round(fw), Math.round(fh)) : 'Auto';
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(ratio));
  if (m) {
    const R = Number(m[1]) / Number(m[2]);
    if (fw / fh < R) fw = fh * R; else fh = fw / R;
  }
  fw = Math.max(64, Math.round(fw)); fh = Math.max(64, Math.round(fh));
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const ax = (c, s, dim) => { const v = Math.round(c - s / 2); return s <= dim ? Math.max(0, Math.min(dim - s, v)) : Math.max(dim - s, Math.min(0, v)); };
  const x = ax(cx, fw, W), y = ax(cy, fh, H);
  const inR = { left: Math.max(0, x), top: Math.max(0, y), right: Math.min(W, x + fw), bottom: Math.min(H, y + fh) };
  return { x, y, w: fw, h: fh, inR, ratio, ext: inR.left > x || inR.top > y || inR.right < x + fw || inR.bottom < y + fh };
}

function padToRect(b64, f, k) {
  const im = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
  const { width: cw, height: ch } = im.getSize();
  const SW = Math.max(64, Math.round(f.w * k)), SH = Math.max(64, Math.round(f.h * k));
  const ox = Math.round((f.inR.left - f.x) * k), oy = Math.round((f.inR.top - f.y) * k);
  const src = new Uint32Array(Uint8Array.from(im.toBitmap()).buffer), out = new Uint32Array(SW * SH);
  for (let y = 0; y < SH; y++) {
    const row = Math.min(ch - 1, Math.max(0, y - oy)) * cw, o = y * SW;
    for (let x = 0; x < SW; x++) out[o + x] = src[row + Math.min(cw - 1, Math.max(0, x - ox))];
  }
  return nativeImage.createFromBitmap(Buffer.from(out.buffer), { width: SW, height: SH }).toJPEG(92).toString('base64');
}

function cropBack(file, f, tag) {
  const im = nativeImage.createFromPath(file);
  const { width: rw, height: rh } = im.getSize();
  const fx = rw / f.w, fy = rh / f.h;
  const c = { x: Math.round((f.inR.left - f.x) * fx), y: Math.round((f.inR.top - f.y) * fy), width: Math.round((f.inR.right - f.inR.left) * fx), height: Math.round((f.inR.bottom - f.inR.top) * fy) };
  c.width = Math.max(1, Math.min(rw - c.x, c.width)); c.height = Math.max(1, Math.min(rh - c.y, c.height));
  const out = path.join(ctx.genDir(), 'gen_tk_' + tag + '.jpg');
  fs.writeFileSync(out, im.crop(c).toJPEG(95));
  return out;
}


const { utilityProcess } = require('electron');
const MODEL_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));

const shapeAvailable = () => fs.existsSync(path.join(MODEL_DIR(), 'sam_vision_encoder.onnx'));
const SHAPE_KIND = { face: 'sam', handprop: 'sam', nearprop: 'sam', object: 'sam', ground: 'sam' };
let worker = null;
function getWorker() {
  if (worker) return worker;
  const w = utilityProcess.fork(path.join(__dirname, 'takeover-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 接管修图' });
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  w.on('message', (m) => { const p = pend.get(m.id); if (!p) return; pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); });
  w.on('exit', (code) => {
    for (const p of pend.values()) p.reject(new Error('形状蒙版工作进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : '')));
    pend.clear();
    if (worker && worker.w === w) worker = null;
  });
  const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  worker = { w, call, inited: call('init', require('./modelstore').initArgs(MODEL_DIR())) };
  return worker;
}
function killWorker() { if (worker) { try { worker.w.kill(); } catch (e) {} worker = null; } }

async function computeShape(part, capB64, box, inR, tag) {
  try {
    if (!shapeAvailable()) return { ok: false, error: '没有本地模型（阉割版不带）' };
    const nd = require('./modelstore').need([SHAPE_KIND[part] === 'sam' ? 'point' : 'matte'], '按形状擦');
    if (nd) return nd;
    const im = nativeImage.createFromBuffer(Buffer.from(capB64, 'base64'));
    const { width: cw, height: ch } = im.getSize();
    const rw = inR.right - inR.left, rh = inR.bottom - inR.top;
    const kx = cw / rw, ky = ch / rh;
    const rawPath = path.join(ctx.genDir(), 'gen_tk_' + tag + '_px.bin'), outPath = path.join(ctx.genDir(), 'gen_tk_' + tag + '_shape.bin');
    fs.writeFileSync(rawPath, im.toBitmap());
    const b = { x0: (box.x - inR.left) * kx, y0: (box.y - inR.top) * ky, x1: (box.x + box.w - inR.left) * kx, y1: (box.y + box.h - inR.top) * ky };
    const W = getWorker();
    await W.inited;
    let r;
    try { r = await W.call('shape', { rawPath, w: cw, h: ch, box: b, part, kind: SHAPE_KIND[part] || 'matte', outPath, outW: rw, outH: rh }); }
    finally { try { fs.rmSync(rawPath, { force: true }); } catch (e) {} }
    return r && r.ok ? { ok: true, path: outPath, cover: r.cover, device: r.device } : { ok: false, error: (r && r.error) || '没抠出来' };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
}
const selLayer = (gid) => (gid != null ? { _obj: 'select', _target: [{ _ref: 'layer', _id: gid }], makeVisible: false } : null);
const selMask = () => ({ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'mask' }], makeVisible: false });
const fillWith = (c) => ({ _obj: 'fill', using: { _enum: 'fillContents', _value: c }, opacity: { _unit: 'percentUnit', _value: 100 }, mode: { _enum: 'blendMode', _value: 'normal' } });
const selRGB = () => ({ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'RGB' }], makeVisible: false });
const feather = (f) => (f > 0 ? { _obj: 'feather', radius: px(f), selectionModifyEffectAtCanvasBounds: true } : null);

async function paintBox(docId, gid, mb, fpx, name) {
  await bp(docId, [selLayer(gid), selMask(), { _obj: 'set', _target: SEL, to: { _enum: 'ordinal', _value: 'allEnum' } }, fillWith('black'), rectSel(mb), feather(fpx), fillWith('white'), noSel(), selRGB()], '来福：接管修图 ' + name + ' 按框擦');
}

async function paintShape(docId, gid, sh, inR, fpx, name) {
  await bp(docId, [selLayer(gid), selMask(), { _obj: 'set', _target: SEL, to: { _enum: 'ordinal', _value: 'allEnum' } }, fillWith('black'), noSel()], '来福：接管修图 ' + name + ' 清蒙版');
  const r = await ps('selectionFromMask', { docId, path: sh.path, left: inR.left, top: inR.top, w: inR.right - inR.left, h: inR.bottom - inR.top }, 60000);
  const res = r && r.result;
  if (!r || !r.ok || !res || res.ok === false) throw new Error('形状做不成选区：' + ((r && r.error) || (res && res.error) || '未知原因'));

  await bp(docId, [selLayer(gid), selMask(), feather(fpx), fillWith('white'), noSel(), selRGB()], '来福：接管修图 ' + name + ' 按形状擦');
}


let run = null;
const prog = (p) => ctx.broadcast('takeover-progress', p);
function line(text, kind) {
  if (!run) return;
  run.lines.push({ text, kind: kind || 'info' });
  if (run.lines.length > 300) run.lines.shift();
  prog({ running: true, lines: run.lines, now: text, pct: run.pct || 0 });
}



const stopped = () => !!(run && run.stop);

async function genWithRetry(gp, retry, label) {
  let last = '';
  for (let a = 0; a <= retry; a++) {
    if (stopped()) return null;
    const r = await ctx.generateOne(gp);
    if (stopped()) return null;
    if (r && r.ok && r.file) return r.file;
    last = (r && r.error) || '没返图';
    line('　' + label + ' 第' + (a + 1) + '次没成功：' + last + (a < retry ? '，重试' : '，不再尝试'), 'err');
  }
  return null;
}




async function runAll(plan) {
  const ids = Array.isArray(plan && plan.docIds) ? plan.docIds.filter((x) => x != null) : [];
  if (!ids.length) return await runOneDoc(plan, null);
  const all = { okSteps: 0, total: 0, fails: [], docs: [] };
  for (let i = 0; i < ids.length; i++) {
    if (stopped()) break;
    const id = ids[i];
    line('—— 第 ' + (i + 1) + '/' + ids.length + ' 张 ——', 'ok');
    try {
      const r = await runOneDoc(plan, id);
      all.okSteps += r.okSteps; all.total += r.total;
      all.fails = all.fails.concat((r.fails || []).map((f) => '第' + (i + 1) + '张 ' + f));
      all.docs.push({ docId: id, ok: r.okSteps, total: r.total });
    } catch (e) {
      const em = (e && e.message) || String(e);
      line('第 ' + (i + 1) + ' 张没修成：' + em, 'err');
      all.fails.push('第' + (i + 1) + '张 ' + em);
      all.docs.push({ docId: id, error: em });
    }
  }
  return all;
}


async function runOneDoc(plan, docIdWant) {
  const s = plan;
  const steps = (s.steps || []).filter((st) => st && st.part && String(st.prompt || '').trim());
  if (!steps.length) throw new Error('没有可执行的工序（每道都要有提示词）');
  if (!ctx.psConnected || !ctx.psConnected()) throw new Error('PS 没连上（先打开 PS）');
  const c = ctx.config;
  const follow = s.follow !== false;
  const count = Math.min(8,require('./generation-limits').countFor(follow?c.gen?.size:s.size,follow?c.gen?.count:s.count));
  const retry = Math.max(0, Math.min(5, Number(s.retry) || 0));
  const size = follow ? ((c.gen && c.gen.size) || '2K') : (['1K', '2K', '4K'].includes(s.size) ? s.size : '2K');
  const provider = follow ? undefined : (s.provider || undefined);
  const model = follow ? undefined : (s.model || undefined);


  line('读取 PS 当前文档…');
  await bp(docIdWant, [noSel()], '来福：接管修图 取消选区');
  const r0 = await ps('captureInput', Object.assign({ fullIfNoSel: true, maxEdge: 1024 }, docIdWant != null ? { docId: docIdWant } : {}), 30000);
  const cap0 = r0 && r0.result;
  if (!r0 || !r0.ok || !cap0 || !cap0.image || !cap0.selection) throw new Error('读不到 PS 当前文档：' + ((r0 && r0.error) || (cap0 && cap0.note) || '没有打开的文档'));
  const docId = cap0.docId, W = cap0.selection.right, H = cap0.selection.bottom;
  line('文档 ' + W + '×' + H + ' · ' + steps.length + ' 道工序 · 每道 ' + count + ' 张 · ' + size + (follow ? '（跟随生图卡）' : ''), 'ok');


  const items = [];
  steps.forEach((st, i) => {
    if (st.part === 'full') return;
    if (st.part === 'object') items.push({ key: 'obj' + i, def: '指定物件：画面里的「' + String(st.obj || '物件').slice(0, 40) + '」整件', step: i });
    else if (!items.find((x) => x.key === st.part)) items.push({ key: st.part, def: PART_DEF[st.part] || st.part });
  });
  let boxes = {};
  if (items.length) {
    line('识图：' + items.map((it) => it.key.startsWith('obj') ? '指定物件' : PART_CN[it.key]).join(' / ') + '…');
    const d = await detect(cap0.image, items, run.ctrl.signal);

    if (stopped()) return { okSteps: 0, total: steps.length, fails: ['已停止（识图阶段）'] };
    boxes = d.boxes || {};
    line('识图完成（' + d.prov + ' · ' + d.model + '）', 'ok');
  }


  let okSteps = 0;
  const fails = [];
  for (let i = 0; i < steps.length; i++) {
    if (stopped()) break;
    const st = steps[i];
    const name = NO[i] + (PART_CN[st.part] || st.part) + (st.part === 'object' && st.obj ? '：' + st.obj : '');
    run.pct = Math.round(i / steps.length * 100);
    let box;
    if (st.part === 'full') box = { x: 0, y: 0, w: W, h: H };
    else {
      box = toBox(boxes[st.part === 'object' ? 'obj' + i : st.part], W, H);
      if (!box) { line(name + '：识图没找到这个部位，跳过', 'err'); fails.push(name + '（没找到部位）'); continue; }
    }
    const full = st.part === 'full';

    const pad = full ? 0 : Math.max(0, Math.min(60, Number(st.pad) || 0));
    let fr, ratio, b64, k, shapeP = null;
    if (full) {
      fr = { x: 0, y: 0, w: W, h: H, inR: { left: 0, top: 0, right: W, bottom: H }, ext: false };
      ratio = ctx.nearestRatio ? ctx.nearestRatio(W, H) : 'Auto';
      const cap = await grab(docId, fr.inR, 1568);
      b64 = cap.image;
    } else {
      fr = finalRect(box, W, H, pad);
      ratio = fr.ratio || '1:1';
      k = Math.min(1, 1568 / Math.max(fr.w, fr.h));
      const rw = fr.inR.right - fr.inR.left, rh = fr.inR.bottom - fr.inR.top;
      const cap = await grab(docId, fr.inR, Math.max(1, Math.round(Math.max(rw, rh) * k)));
      b64 = fr.ext ? padToRect(cap.image, fr, k) : cap.image;

      if ((st.mask || s.mask) === 'shape') shapeP = computeShape(st.part, cap.image, box, fr.inR, Date.now().toString(36) + '_s' + i);
    }
    if (stopped()) break;
    line(name + '：选区 ' + (full ? '整张图' : fr.w + '×' + fr.h + 'px（' + ratio + '，外扩 ' + pad + '%' + (fr.ext ? '，超出画布的部分已补边' : '') + '）') + '，生成 ' + count + ' 张…');

    const promptText = String(st.prompt).replace(/【填空:([^=】]+?)(?:=([^】]*))?】/g, (m, nm, def) => def || '');
    const gp = { prompt: promptText, provider, model, ratio, size, inputImage: b64, inputMime: 'image/jpeg', refs: [], antiMode: 0 };
    const files = (await Promise.all(Array.from({ length: count }, (_, n) => genWithRetry(gp, retry, name + ' 第' + (n + 1) + '张')))).filter(Boolean);

    const dropShape = () => { if (shapeP) shapeP.then((sh) => { if (sh && sh.ok) fs.rmSync(sh.path, { force: true }); }).catch(() => {}); };
    if (stopped()) { dropShape(); break; }
    if (!files.length) { dropShape(); line(name + '：' + count + ' 张都没生成出来，这道跳过', 'err'); fails.push(name + '（生成失败）'); continue; }
    const tag = Date.now().toString(36) + '_' + i;
    const toPlace = fr.ext ? files.map((f, n) => cropBack(f, fr, tag + '_' + n)) : files;
    line(name + '：回来 ' + files.length + ' 张，贴回 PS…');
    const pr = await ctx.placeWithRetry('placeBatch', { paths: toPlace, docId, selection: fr.inR, group: true, antiMode: 0,

      learned: { part: st.part || 'full', prompt: promptText, model: model || '', provider: provider || '', size, ratio, pad } }, 180000);
    if (!pr || !pr.ok) { dropShape(); line(name + '：贴回失败：' + ((pr && pr.error) || '未知原因'), 'err'); fails.push(name + '（贴回失败）'); continue; }

    const gname = '来福 接管·' + name;
    let gid = null;
    try {
      const res = await bp(docId, [{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', name: gname } },
        { _obj: 'get', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], '来福：接管修图 组名');
      const g = res.find((x) => x && x.layerID != null); gid = g ? g.layerID : null;
    } catch (e) { line(name + '：组改名没成功（图已贴上）：' + e.message, 'err'); }


    let how = full ? 'none' : (st.mask || s.mask || 'none');
    const mb = { left: Math.max(0, Math.round(box.x)), top: Math.max(0, Math.round(box.y)), right: Math.min(W, Math.round(box.x + box.w)), bottom: Math.min(H, Math.round(box.y + box.h)) };
    const fpx = Math.round(Math.min(mb.right - mb.left, mb.bottom - mb.top) * Math.max(0, Math.min(10, Number(s.feather) || 0)) / 100);
    if (how === 'shape') {
      const sh = shapeP ? await shapeP : { ok: false, error: '没算形状' };
      if (sh.ok) {
        try { await paintShape(docId, gid, sh, fr.inR, fpx, name); line(name + '：按部位形状擦好了（框里抠到 ' + Math.round(sh.cover * 100) + '%）'); }
        catch (e) { how = 'box'; line(name + '：按形状擦没成功，改按框擦：' + e.message, 'err'); }
        try { fs.rmSync(sh.path, { force: true }); } catch (e) {}
      } else { how = 'box'; line(name + '：没抠出部位形状（' + sh.error + '），改按框擦', 'err'); }
    }
    if (how === 'box') {
      try { await paintBox(docId, gid, mb, fpx, name); }
      catch (e) { line(name + '：擦蒙版没成功（图已贴上，蒙版是整块白）：' + e.message, 'err'); }
    }
    okSteps++;
    line(name + '：完成 ✓（' + files.length + ' 张，组「' + gname + '」）', 'ok');
  }
  try { await bp(docId, [noSel()], '来福：接管修图 收尾'); } catch (e) {}
  return { okSteps, total: steps.length, fails };
}


const SHUT_DELAY = 60;
let shutDeadline = null;
function scheduleShutdown() {

  if (process.platform === 'darwin') {
    execFile('osascript', ['-e', 'tell application "System Events" to shut down in ' + SHUT_DELAY], { timeout: 15000 }, (e) => {
      if (e) { olog('自动关机没排上：' + e.message, 'err'); return; }
      shutDeadline = Date.now() + SHUT_DELAY * 1000;
      prog({ running: false, shutdown: shutDeadline });
    });
    return;
  }
  execFile('shutdown', ['/s', '/t', String(SHUT_DELAY), '/c', 'Life-ai 接管修图已全部完成，' + SHUT_DELAY + '秒后关机（可在接管修图卡取消）'], { windowsHide: true }, (e) => {
    if (e) { olog('自动关机没排上：' + e.message, 'err'); return; }
    shutDeadline = Date.now() + SHUT_DELAY * 1000;
    prog({ running: false, shutdown: shutDeadline });
  });
}
ipcMain.on('takeover-shutdown-cancel', () => {
  if (process.platform === 'darwin') {

    shutDeadline = null;
    prog({ running: false, shutdown: null });
    olog('已取消自动关机（macOS 若系统已弹出关机倒计时，请点「取消」）');
    return;
  }
  execFile('shutdown', ['/a'], { windowsHide: true }, () => {});
  shutDeadline = null;
  prog({ running: false, shutdown: null });
  olog('已取消自动关机');
});

ipcMain.handle('takeover-start', async (_e, plan) => startTakeover(plan, {}));



function startTakeover(plan, opts) {
  opts = opts || {};
  if (run) return { ok: false, error: '已经在跑了' };
  const s = Object.assign({}, loadSettings(), plan || {});
  if (!opts.noSave) saveSettings(s);
  run = { stop: false, ctrl: new AbortController(), lines: [], pct: 0, awake: null };
  try { run.awake = powerSaveBlocker.start('prevent-app-suspension'); } catch (e) {}
  const t0 = Date.now();
  olog('开始：' + (s.steps || []).length + ' 道工序');
  prog({ running: true, lines: [], now: '开始', pct: 0 });
  setImmediate(async () => {
    let res = null, error = '';
    try { res = await runAll(s); } catch (e) { error = (e && e.message) || String(e); }
    killWorker();
    const cur = run, manual = cur && cur.stop;
    try { if (cur && cur.awake != null && powerSaveBlocker.isStarted(cur.awake)) powerSaveBlocker.stop(cur.awake); } catch (e) {}
    const secs = Math.round((Date.now() - t0) / 1000);
    let summary;
    if (manual) summary = '已停止（用了 ' + secs + ' 秒）';
    else if (error) summary = '没跑完：' + error;
    else summary = '完成：' + res.okSteps + '/' + res.total + ' 道工序修好（' + secs + ' 秒）' + (res.fails.length ? '；没成的：' + res.fails.join('、') : '');
    olog(summary, error || (res && res.fails.length) ? 'err' : 'ok');
    const lines = (cur ? cur.lines : []).concat([{ text: summary, kind: error ? 'err' : 'ok' }]);
    run = null;
    prog({ running: false, lines, now: summary, pct: 100, done: true, error: !!error, manual, remind: manual ? null : { mode: s.remind, secs: s.remindSecs, file: s.musicFile } });
    if (opts.onDone) { try { opts.onDone({ res, error, manual, secs, lines }); } catch (e) {} }
    if (s.shutdown && !manual && !error) scheduleShutdown();
  });
  return { ok: true };
}
ctx.takeoverStart = (plan, opts) => startTakeover(plan, opts || {});
ctx.takeoverRunning = () => !!run;




ctx.agentRunSteps = async (plan) => {
  if (run) return { ok: false, error: '已经有一次修图在跑了' };
  run = { stop: false, ctrl: new AbortController(), lines: [], pct: 0, awake: null };
  let awake = null;
  try { awake = powerSaveBlocker.start('prevent-app-suspension'); run.awake = awake; } catch (e) {}
  try {
    return await runAll(Object.assign({}, plan || {}, { follow: (plan && plan.follow) !== false }));
  } finally {
    killWorker();
    try { if (awake != null && powerSaveBlocker.isStarted(awake)) powerSaveBlocker.stop(awake); } catch (e) {}
    run = null;
  }
};




ctx.agentPartSelection = async ({ docId, part, obj }) => {
  if (!ctx.psConnected || !ctx.psConnected()) return { ok: false, error: 'PS 没连上' };
  if (!PART_DEF[part] && part !== 'object') return { ok: false, error: '不认识的部位：' + part };
  const own = !run;
  if (own) run = { stop: false, ctrl: new AbortController(), lines: [], pct: 0, awake: null };
  try {
    await bp(docId, [noSel()], '来福：Agent 取消选区');
    const r0 = await ps('captureInput', Object.assign({ fullIfNoSel: true, maxEdge: 1024 }, docId != null ? { docId } : {}), 30000);
    const cap0 = r0 && r0.result;
    if (!r0 || !r0.ok || !cap0 || !cap0.image || !cap0.selection) return { ok: false, error: '读不到文档：' + ((r0 && r0.error) || (cap0 && cap0.note) || '') };
    const did = cap0.docId, W = cap0.selection.right, H = cap0.selection.bottom;
    const key = part === 'object' ? 'obj0' : part;
    const def = part === 'object' ? '指定物件：画面里的「' + String(obj || '物件').slice(0, 40) + '」整件' : (PART_DEF[part] || part);
    const d = await detect(cap0.image, [{ key, def }], run.ctrl.signal);
    const box = toBox((d.boxes || {})[key], W, H);
    if (!box) return { ok: false, error: '图里没认出「' + (part === 'object' ? (obj || '物件') : (PART_CN[part] || part)) + '」' };
    const inR = { left: 0, top: 0, right: W, bottom: H };
    const sh = await computeShape(part, cap0.image, box, inR, Date.now().toString(36) + '_ag');
    if (sh && sh.ok) {
      const r = await ps('selectionFromMask', { docId: did, path: sh.path, left: 0, top: 0, w: W, h: H }, 60000);
      const res = r && r.result;
      try { fs.rmSync(sh.path, { force: true }); } catch (e) {}
      if (r && r.ok && res && res.ok !== false) return { ok: true, docId: did, shape: true, box };
    }

    await bp(did, [rectSel({ left: Math.round(box.x), top: Math.round(box.y), right: Math.round(box.x + box.w), bottom: Math.round(box.y + box.h) })], '来福：Agent 按框选区');
    return { ok: true, docId: did, shape: false, box, note: (sh && sh.error) ? '没做成轮廓（' + sh.error + '），按框选的' : '按框选的' };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
  finally { if (own) { killWorker(); run = null; } }
};

ipcMain.on('takeover-stop', () => {
  if (!run) return;
  run.stop = true;
  try { run.ctrl.abort(); } catch (e) {}
  prog({ running: true, lines: run.lines, now: '正在停止…（在途的请求回来后丢弃）', pct: run.pct || 0 });
});
ipcMain.handle('takeover-status', () => ({ running: !!run, lines: run ? run.lines : [], shutdown: shutDeadline }));

module.exports = { _test: { finalRect, toBox, padToRect, cropBack, computeShape, killWorker, PART_DEF, PART_CN } };
