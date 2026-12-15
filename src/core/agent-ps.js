




'use strict';
const fs = require('fs');
const path = require('path');
const ctx = require('./ctx');

const ps = (action, params, t) => ctx.sendToPSAwait({ action, params }, t || 60000);
const px = (v) => ({ _unit: 'pixelsUnit', _value: v });
const SEL = [{ _ref: 'channel', _property: 'selection' }];
const noSel = () => ({ _obj: 'set', _target: SEL, to: { _enum: 'ordinal', _value: 'none' } });
const selLayer = (id) => ({ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false });
const selMask = () => ({ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'mask' }], makeVisible: false });
const selRGB = () => ({ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'RGB' }], makeVisible: false });
const fillWith = (c) => ({ _obj: 'fill', using: { _enum: 'fillContents', _value: c }, opacity: { _unit: 'percentUnit', _value: 100 }, mode: { _enum: 'blendMode', _value: 'normal' } });
const LAYER = (id) => [{ _ref: 'layer', _id: id }];


async function bp(docId, descs, name) {
  const all = (docId != null ? [{ _obj: 'select', _target: [{ _ref: 'document', _id: docId }] }] : []).concat(descs.filter(Boolean));
  const r = await ps('batchPlay', { commandName: name || '来福：Agent', descriptors: all }, 60000);
  const list = (r && r.result && r.result.result) || [];
  const bad = list.filter((x) => x && x._obj === 'error');
  if (!r || !r.ok || bad.length) throw new Error((r && r.error) || bad.map((x) => x.message || x.result).join('/') || 'PS 命令没执行成功');
  return list;
}
const psOk = () => !!(ctx.psConnected && ctx.psConnected());


const OPENABLE = /\.(psd|psb|jpe?g|png|tiff?|webp|bmp|gif|heic|avif|arw|cr2|cr3|nef|nrw|raf|orf|rw2|dng|pef|srw)$/i;

const FIXABLE = /\.(jpe?g|png|webp)$/i;




async function listDir(a) {
  const dir = String((a && a.dir) || (a && a.path) || '').trim();
  if (!dir) return { ok: false, error: '没给文件夹路径' };
  let st = null;
  try { st = fs.statSync(dir); } catch (e) { return { ok: false, error: '文件夹不存在：' + dir }; }
  if (!st.isDirectory()) return { ok: false, error: '这不是文件夹：' + dir };
  const rec = !!(a && a.recursive);
  const maxN = Math.max(1, Math.min(2000, Number(a && a.limit) || 500));
  const imgs = [], others = [];
  let scanned = 0;
  const walk = (d, depth) => {
    let names = [];
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of names) {
      if (scanned > 5000) return;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { if (rec && depth < 4 && !/^\./.test(ent.name)) walk(p, depth + 1); continue; }
      scanned++;
      if (OPENABLE.test(ent.name)) { if (imgs.length < maxN) imgs.push({ name: ent.name, path: p, ext: path.extname(ent.name).toLowerCase() }); }
      else if (others.length < 40) others.push(ent.name);
    }
  };
  walk(dir, 0);

  imgs.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN', { numeric: true }));

  const notFixable = imgs.filter((x) => !FIXABLE.test(x.name));
  let bytes = 0;
  for (const x of imgs) { try { bytes += fs.statSync(x.path).size; } catch (e) {} }
  const byExt = {};
  for (const x of imgs) byExt[x.ext] = (byExt[x.ext] || 0) + 1;
  return {
    ok: true, dir, recursive: rec, count: imgs.length, bytes,
    byExt,
    images: imgs.slice(0, 200),
    tooMany: imgs.length >= maxN,
    notFixable: notFixable.length ? { count: notFixable.length, note: '这 ' + notFixable.length + ' 张是 RAW/TIFF/PSD 之类：能在 PS 里单张修，但「整个文件夹批量」那条链只吃 jpg/png/webp' } : null,
    otherFiles: others,
  };
}

async function openFile(a) {
  const files = [].concat(a.path || a.paths || []).map(String).filter(Boolean).slice(0, 20);
  if (!files.length) return { ok: false, error: '没给文件路径' };
  if (!ctx.comBridge || !ctx.comBridge.runJsx) return { ok: false, error: '这台机器上没法让 PS 打开文件' };
  if (!(await ctx.comBridge.psProcessAlive())) return { ok: false, error: 'PS 没开（先打开 PS）' };
  const opened = [], fails = [];
  for (const f of files) {
    if (!fs.existsSync(f)) { fails.push({ file: f, error: '文件不存在' }); continue; }
    if (!OPENABLE.test(f)) { fails.push({ file: f, error: '不是 PS 能开的图片格式' }); continue; }
    const p = JSON.stringify(path.resolve(f).replace(/\\/g, '/'));
    const jsx = '(function(){var dd=app.displayDialogs;app.displayDialogs=DialogModes.NO;try{var f=new File(' + p + ');if(!f.exists)return "ERR:文件不在了";var d=app.open(f);return "OK:"+d.id+":"+d.width.as("px")+"x"+d.height.as("px");}catch(e){return "ERR:"+e.message;}finally{app.displayDialogs=dd;}})()';
    const r = await ctx.comBridge.runJsx(jsx, 120000);
    const raw = String((r && r.raw) || '');
    const m = /^OK:(\d+):([\d.]+)x([\d.]+)/.exec(raw);
    if (!r || !r.ok || !m) { fails.push({ file: f, error: (r && r.error) || raw.replace(/^ERR:/, '') || '打开失败' }); continue; }
    opened.push({ file: f, name: path.basename(f), docId: Number(m[1]), w: Math.round(Number(m[2])), h: Math.round(Number(m[3])) });
  }
  return { ok: opened.length > 0, opened, fails, error: opened.length ? undefined : (fails[0] && fails[0].error) };
}



async function layerStack(docId) {
  if (docId != null) await bp(docId, [], '来福：Agent 切文档');
  const r = await ps('listLayerStack', {}, 20000);
  const res = (r && r.result) || {};
  if (!r || !r.ok || res.ok === false) throw new Error('读不到图层：' + ((r && r.error) || res.error || ''));
  return { docId: res.docId, layers: res.layers || [] };
}
async function layerInfo(docId, ref) {
  const list = await bp(docId, [{ _obj: 'get', _target: [ref] }], '来福：Agent 读图层');
  const g = list[list.length - 1] || {};
  return { id: g.layerID, name: g.name, hasMask: !!g.hasUserMask };
}
async function resolveLayer(a) {
  const st = await layerStack(a.docId);
  const L = st.layers;
  let hit = null;
  if (a.layerId != null) hit = L.find((l) => Number(l.id) === Number(a.layerId));
  else if (a.layerName) {
    const n = String(a.layerName).trim();
    hit = L.find((l) => l.name === n) || L.find((l) => String(l.name || '').includes(n));
  } else {
    let cur = null;
    try { cur = await layerInfo(st.docId, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }); } catch (e) {}
    hit = cur && cur.id != null ? (L.find((l) => Number(l.id) === Number(cur.id)) || { id: cur.id, name: cur.name }) : null;
  }
  if (!hit) throw new Error(a.layerId != null || a.layerName ? '这个文档里没找到图层「' + (a.layerName || a.layerId) + '」' : '没有选中的图层，请说清楚改哪一层');
  let hasMask = false;
  try { hasMask = (await layerInfo(st.docId, { _ref: 'layer', _id: hit.id })).hasMask; } catch (e) {}
  return { docId: st.docId, layer: Object.assign({}, hit, { hasMask }) };
}


const BLEND = { 正常: 'normal', 正片叠底: 'multiply', 滤色: 'screen', 叠加: 'overlay', 柔光: 'softLight', 强光: 'hardLight', 颜色: 'color', 明度: 'luminosity', 变暗: 'darken', 变亮: 'lighten', 线性减淡: 'linearDodge', 颜色减淡: 'colorDodge', 颜色加深: 'colorBurn', 差值: 'difference', 色相: 'hue', 饱和度: 'saturation' };
const BLEND_EN = new Set(Object.values(BLEND));
async function layerOp(a) {
  if (!psOk()) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  const op = String(a.op || '');
  const { docId, layer } = await resolveLayer(a);
  const id = layer.id, nm = layer.name;
  if (op === 'show' || op === 'hide') { await bp(docId, [{ _obj: op, null: LAYER(id) }], '来福：Agent ' + (op === 'show' ? '显示' : '隐藏') + '图层'); return { ok: true, docId, layer: nm, did: op === 'show' ? '已显示' : '已隐藏' }; }
  if (op === 'rename') {
    const name = String(a.value || '').trim().slice(0, 80);
    if (!name) return { ok: false, error: '新名字是空的' };
    await bp(docId, [{ _obj: 'set', _target: LAYER(id), to: { _obj: 'layer', name } }], '来福：Agent 改名');
    return { ok: true, docId, layer: nm, did: '改名为「' + name + '」' };
  }
  if (op === 'opacity') {
    const v = Math.max(0, Math.min(100, Math.round(Number(a.value))));
    if (!Number.isFinite(v)) return { ok: false, error: '不透明度要是 0~100 的数' };
    await bp(docId, [{ _obj: 'set', _target: LAYER(id), to: { _obj: 'layer', opacity: { _unit: 'percentUnit', _value: v } } }], '来福：Agent 不透明度');
    return { ok: true, docId, layer: nm, did: '不透明度 ' + v + '%' };
  }
  if (op === 'blend') {
    const raw = String(a.value || '').trim();
    const mode = BLEND[raw] || (BLEND_EN.has(raw) ? raw : '');
    if (!mode) return { ok: false, error: '不认识的混合模式「' + raw + '」，可用：' + Object.keys(BLEND).join('、') };
    await bp(docId, [{ _obj: 'set', _target: LAYER(id), to: { _obj: 'layer', mode: { _enum: 'blendMode', _value: mode } } }], '来福：Agent 混合模式');
    return { ok: true, docId, layer: nm, did: '混合模式改成' + raw };
  }
  if (op === 'delete') {
    if (a.confirm !== true) return { ok: false, needConfirm: true, error: '删除图层「' + nm + '」要先问用户，用户同意后再带 confirm:true 调' };
    await bp(docId, [{ _obj: 'delete', _target: LAYER(id) }], '来福：Agent 删除图层');
    return { ok: true, docId, layer: nm, did: '已删除（Ctrl+Z 能撤）' };
  }
  return { ok: false, error: '不认识的图层操作 ' + op + '（可用 show/hide/rename/opacity/blend/delete）' };
}



async function ensureMask(docId, layer) {
  if (layer.hasMask) return false;
  try {
    await bp(docId, [selLayer(layer.id), { _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }], '来福：Agent 加蒙版');
    return true;
  } catch (e) {

    if (/不可用|not currently available/i.test(String(e.message))) return false;
    throw e;
  }
}
async function editMask(a) {
  if (!psOk()) return { ok: false, error: 'PS 没连上（先打开 PS）' };
  const op = String(a.op || '');
  const { docId, layer } = await resolveLayer(a);
  const id = layer.id, nm = layer.name;
  const n = Math.max(1, Math.min(500, Math.round(Number(a.px) || 0)));
  if (op === 'delete') {
    if (a.confirm !== true) return { ok: false, needConfirm: true, error: '删除「' + nm + '」的蒙版要先问用户，用户同意后再带 confirm:true 调' };
    await bp(docId, [selLayer(id), { _obj: 'delete', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'mask' }] }], '来福：Agent 删除蒙版');
    return { ok: true, docId, layer: nm, did: '蒙版已删除（Ctrl+Z 能撤）' };
  }
  const added = await ensureMask(docId, layer);
  const pre = [selLayer(id)];
  if (op === 'feather') {
    if (!(Number(a.px) > 0)) return { ok: false, error: '羽化要给像素数 px' };
    await bp(docId, pre.concat([selMask(), { _obj: 'gaussianBlur', radius: px(n) }, selRGB()]), '来福：Agent 蒙版羽化');
    return { ok: true, docId, layer: nm, did: '蒙版边缘羽化 ' + n + ' 像素' + (added ? '（原来没蒙版，先加了一张）' : '') };
  }
  if (op === 'contract' || op === 'expand') {
    if (!(Number(a.px) > 0)) return { ok: false, error: '收缩/扩展要给像素数 px' };
    const loadMask = { _obj: 'set', _target: SEL, to: { _ref: 'channel', _enum: 'channel', _value: 'mask' } };
    const mod = op === 'contract' ? { _obj: 'contract', by: px(n), selectionModifyEffectAtCanvasBounds: true } : { _obj: 'expand', by: px(n), selectionModifyEffectAtCanvasBounds: true };
    const fill = op === 'contract' ? [{ _obj: 'inverse' }, fillWith('black')] : [fillWith('white')];
    await bp(docId, pre.concat([loadMask, mod, selMask()]).concat(fill).concat([noSel(), selRGB()]), '来福：Agent 蒙版' + (op === 'contract' ? '收缩' : '扩展'));
    return { ok: true, docId, layer: nm, did: '蒙版往' + (op === 'contract' ? '里收 ' : '外扩 ') + n + ' 像素' };
  }
  if (op === 'invert') {
    await bp(docId, pre.concat([selMask(), { _obj: 'invert' }, selRGB()]), '来福：Agent 蒙版反相');
    return { ok: true, docId, layer: nm, did: '蒙版已反相' };
  }
  if (op === 'erase_part' || op === 'keep_part' || op === 'restore_part') {
    if (!ctx.agentPartSelection) return { ok: false, error: '部位识别没就绪（重启软件再试）' };
    const s = await ctx.agentPartSelection({ docId, part: String(a.part || ''), obj: a.obj });
    if (!s.ok) return s;
    const f = Number(a.feather) > 0 ? { _obj: 'feather', radius: px(Math.min(200, Math.round(Number(a.feather)))), selectionModifyEffectAtCanvasBounds: true } : null;
    let descs;
    if (op === 'erase_part') descs = [selLayer(id), selMask(), f, fillWith('black'), noSel(), selRGB()];
    else if (op === 'restore_part') descs = [selLayer(id), selMask(), f, fillWith('white'), noSel(), selRGB()];
    else descs = [selLayer(id), selMask(), f, { _obj: 'inverse' }, fillWith('black'), noSel(), selRGB()];
    await bp(s.docId, descs, '来福：Agent 蒙版按部位');
    const what = { erase_part: '擦掉', restore_part: '补回', keep_part: '只留' }[op];
    return { ok: true, docId: s.docId, layer: nm, did: '蒙版上' + what + '「' + (a.obj || a.part) + '」' + (s.shape ? '（按轮廓）' : '（' + (s.note || '按框') + '）'), shape: s.shape };
  }
  return { ok: false, error: '不认识的蒙版操作 ' + op + '（可用 feather/contract/expand/invert/delete/erase_part/keep_part/restore_part）' };
}




async function saveDoc(a) {
  if (!ctx.comBridge || !ctx.comBridge.runJsx) return { ok: false, error: '这台机器上没法让 PS 存文件' };
  if (!(await ctx.comBridge.psProcessAlive())) return { ok: false, error: 'PS 没开' };
  const fmt = String(a.format || 'psd').toLowerCase().replace('jpeg', 'jpg');
  if (!['psd', 'jpg', 'png'].includes(fmt)) return { ok: false, error: '只能存 psd / jpg / png' };
  let dir = String(a.dir || '').trim();
  if (!dir || /^(桌面|desktop)$/i.test(dir)) { try { dir = require('electron').app.getPath('desktop'); } catch (e) { return { ok: false, error: '找不到桌面' }; } }
  if (!fs.existsSync(dir)) { try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return { ok: false, error: '文件夹建不了：' + dir }; } }
  const name = String(a.name || '').replace(/[\\/:*?"<>|]/g, '_').replace(/\.(psd|jpe?g|png)$/i, '').slice(0, 120);
  const q = Math.max(0, Math.min(12, Math.round((Number(a.quality) || 95) / 100 * 12)));
  const J = (v) => JSON.stringify(v);
  const jsx = '(function(){var dd=app.displayDialogs;app.displayDialogs=DialogModes.NO;try{'
    + 'var ID=' + (Number(a.docId) > 0 ? Number(a.docId) : -1) + ',d=null;'
    + 'for(var i=0;i<app.documents.length;i++){if(ID>0&&app.documents[i].id==ID){d=app.documents[i];break;}}'
    + 'if(!d){if(ID>0)return "ERR:那张文档已经关了";if(!app.documents.length)return "ERR:PS 里没有打开的文档";d=app.activeDocument;}'
    + 'var base=' + J(name) + ';if(!base){base=String(d.name).replace(/\\.[^.]+$/,"");}'
    + 'var ext=' + J('.' + fmt) + ',dir=' + J(dir.replace(/\\/g, '/')) + ';'
    + 'var f=new File(dir+"/"+base+ext),n=2;while(f.exists){f=new File(dir+"/"+base+" ("+n+")"+ext);n++;}'
    + 'var o;if(ext==".psd"){o=new PhotoshopSaveOptions();o.layers=true;o.maximizeCompatibility=true;o.embedColorProfile=true;}'
    + 'else if(ext==".jpg"){o=new JPEGSaveOptions();o.quality=' + q + ';o.embedColorProfile=true;}else{o=new PNGSaveOptions();}'
    + 'd.saveAs(f,o,true,Extension.LOWERCASE);return "OK:"+d.id+"|"+f.fsName;'
    + '}catch(e){return "ERR:"+e.message;}finally{app.displayDialogs=dd;}})()';
  const r = await ctx.comBridge.runJsx(jsx, 300000);
  const raw = String((r && r.raw) || '');
  if (!r || !r.ok || !/^OK:/.test(raw)) return { ok: false, error: '存文件失败：' + ((r && r.error) || raw.replace(/^ERR:/, '') || '未知原因') };
  const m = /^OK:(\d+)\|(.+)$/.exec(raw);
  const file = m ? m[2] : '';
  let size = 0; try { size = fs.statSync(file).size; } catch (e) {}
  return { ok: !!size, docId: m ? Number(m[1]) : null, file, size, format: fmt, did: '存了一份副本 ' + file + '（PS 里的文档没关、没改名）', error: size ? undefined : '存完没找到文件：' + file };
}

async function wrap(fn, a) { try { return await fn(a || {}); } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; } }
module.exports = {
  openFile: (a) => wrap(openFile, a),
  listDir: (a) => wrap(listDir, a),
  layerOp: (a) => wrap(layerOp, a),
  editMask: (a) => wrap(editMask, a),
  saveDoc: (a) => wrap(saveDoc, a),
  _test: { BLEND, FIXABLE },
};
