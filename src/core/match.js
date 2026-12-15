












const { ipcMain, shell, app, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ctx = require('./ctx');
const CE = require('../renderer/color-engine.js');

const olog = (m, t) => ctx.olog(m, t);
const dlog = (m) => { try { ctx.dlog('[match] ' + m); } catch (e) {} };
const refDir = () => path.join(app.getPath('documents'), '橙子', '追色参考');
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff']);
const GROUP_NAME = '来福追色';
const LAYER_PRE = '来福追色-曲线(前)';
const LAYER_MIX = '来福追色-串色';
const LAYER_CURVE = '来福追色-曲线';
const CAPTURE_MAX_EDGE = 6000;
const b64Of = (dataUrl) => { const s = String(dataUrl || ''); return s.indexOf(',') !== -1 ? s.split(',')[1] : s; };
const safeName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);



async function bp(descriptors, commandName) {
  const r = await ctx.sendToPSAwait({ action: 'batchPlay', params: { descriptors, commandName: commandName || '来福：追色' } }, 60000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'PS 没有回应' };
  const res = (r.result && (Array.isArray(r.result) ? r.result : r.result.result)) || [];
  const errs = res.map((x) => (x && x._obj === 'error' ? String(x.message || x.result || '出错') : '')).filter(Boolean);
  return { ok: errs.length === 0, result: res, error: errs.join('/') };
}
const needBridge = () => {
  if (!ctx.psConnected || !ctx.psConnected()) throw new Error('PS 没连上（先打开 PS）');
};
async function activeLayerId() {
  const r = await bp([{ _obj: 'get', _target: [{ _property: 'layerID' }, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }]);
  const v = r.result && r.result[0] && r.result[0].layerID;
  return typeof v === 'number' ? v : null;
}


async function ensureDoc(docId) {
  if (docId == null) return null;
  const r = await bp([{ _obj: 'select', _target: [{ _ref: 'document', _id: docId }] }], '来福追色：切回原文档');
  const q = await bp([{ _obj: 'get', _target: [{ _property: 'documentID' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }] }]);
  const cur = q.result && q.result[0] && q.result[0].documentID;
  if (cur !== docId) return '读图的那张文档已经关掉或切不过去（' + ((r && r.error) || '当前是另一张') + '），重新「读取画面」再置入';
  return null;
}

async function activeIsBackground() {
  const r = await bp([{ _obj: 'get', _target: [{ _property: 'background' }, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }]);
  return !!(r.result && r.result[0] && r.result[0].background === true);
}

async function reselect(id) {
  if (id == null) return;
  await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false }], '来福追色：选回原图层');
}


async function capture() {
  needBridge();
  const r = await ctx.sendToPSAwait({ action: 'captureInput', params: { antiMode: 0, fullIfNoSel: true, maxEdge: CAPTURE_MAX_EDGE } }, 90000);
  if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'PS 未连接' };
  const res = r.result || {};
  if (!res.image) return { ok: false, error: '没有读到画面' + (res.note ? '（' + res.note + '）' : '（PS 里有打开的文档吗？）') };
  dlog('capture doc=' + res.docId + ' sel=' + JSON.stringify(res.selection) + ' full=' + !!res.fullMode + (res.note ? ' note=' + res.note : ''));
  return {
    ok: true, docId: res.docId || null, selection: res.selection || null, fullMode: !!res.fullMode,
    image: res.image, mime: res.mime || 'image/jpeg', srgb: !!res.srgb, profile: res.profile || '', note: res.note || '',
  };
}


function listRefs() {
  const dir = refDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { dlog('参考图夹建不出来: ' + (e && e.message)); return []; }
  const out = [];
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!IMG_EXT.has(path.extname(f).toLowerCase())) continue;
      const full = path.join(dir, f);
      let st = null;
      try { st = fs.statSync(full); } catch (e) { continue; }
      if (!st.isFile() || !st.size) continue;
      out.push({ id: f, name: f.replace(/\.[^.]+$/, ''), path: full, size: st.size, mtime: st.mtimeMs });
    }
  } catch (e) { dlog('参考图夹读不出来: ' + (e && e.message)); }
  out.sort((a, b) => b.mtime - a.mtime);

  for (const x of out) { try { x.file = pathToFileURL(x.path).href + '?t=' + Math.round(x.mtime); } catch (e) { x.file = ''; } }
  return out;
}
function refGet(id) {
  const hit = listRefs().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '这张参考图不在了（可能被删了）' };
  let img;
  try { img = nativeImage.createFromPath(hit.path); } catch (e) { return { ok: false, error: '这张图打不开：' + ((e && e.message) || e) }; }
  if (!img || img.isEmpty()) return { ok: false, error: '这张图打不开（只认 jpg / png / webp / tif）' };
  const sz = img.getSize();
  const k = Math.min(1, 1600 / Math.max(1, sz.width, sz.height));
  if (k < 1) img = img.resize({ width: Math.max(1, Math.round(sz.width * k)), height: Math.max(1, Math.round(sz.height * k)), quality: 'good' });
  const s2 = img.getSize();
  return { ok: true, id: hit.id, name: hit.name, w: s2.width, h: s2.height, dataUrl: 'data:image/jpeg;base64,' + img.toJPEG(92).toString('base64') };
}
function refAdd(p) {
  const dir = refDir();
  fs.mkdirSync(dir, { recursive: true });
  const b64 = b64Of(p && p.dataUrl);
  if (!b64) return { ok: false, error: '图片数据为空' };
  let name = safeName((p && p.name) || '').replace(/\.[^.]+$/, '') || ('参考' + Date.now());
  let file = path.join(dir, name + '.jpg'), n = 1;
  while (fs.existsSync(file)) { file = path.join(dir, name + '(' + (++n) + ').jpg'); }
  try { fs.writeFileSync(file, Buffer.from(b64, 'base64')); } catch (e) { return { ok: false, error: '存不进参考图夹：' + ((e && e.message) || e) }; }
  dlog('ref added ' + file);
  return { ok: true, id: path.basename(file), refs: listRefs() };
}
function refDel(id) {
  const hit = listRefs().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '这张参考图不在了' };
  try { fs.unlinkSync(hit.path); } catch (e) { return { ok: false, error: '删不掉：' + ((e && e.message) || e) }; }
  return { ok: true, refs: listRefs() };
}



const identity = (m, add) => (!m || m.every((v, i) => Math.abs(v - (i % 4 === 0 ? 1 : 0)) < 0.015)) && (!add || add.every((v) => Math.abs(v) < 0.006));




const pctU = (v) => ({ _unit: 'percentUnit', _value: Math.round(v * 1000) / 10 });
function descMixer(mix, add, green) {
  const G = green || 'grain', A = add || [0, 0, 0];
  const row = (k) => ({ _obj: 'channelMatrix', red: pctU(mix[k * 3]), [G]: pctU(mix[k * 3 + 1]), blue: pctU(mix[k * 3 + 2]), constant: pctU(A[k]) });
  return {
    _obj: 'channelMixer',
    presetKind: { _enum: 'presetKindType', _value: 'presetKindCustom' },
    red: row(0), [G]: row(1), blue: row(2),
    monochromatic: false,
  };
}


async function verifyMixer(layerId, mix) {
  const r = await bp([{ _obj: 'get', _target: [{ _ref: 'layer', _id: layerId }] }], '来福追色：核对');
  const L = r.result && r.result[0];
  const adj = L && (Array.isArray(L.adjustment) ? L.adjustment[0] : L.adjustment);
  if (!adj || typeof adj !== 'object') return null;


  const num = (o) => (o && typeof o._value === 'number' ? o._value : (typeof o === 'number' ? o : null));
  const pick = (o, k) => (o ? (k === 'g' ? (o.grain !== undefined ? o.grain : o.green) : o[k]) : undefined);
  const keys = ['red', 'g', 'blue'];
  let seen = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const v = num(pick(pick(adj, keys[i]), keys[j]));
    if (v == null) continue;
    seen++;
    if (Math.abs(v - mix[i * 3 + j] * 100) > 1.5) return false;
  }
  return seen ? true : null;
}

function descCurves(curves) {
  const chs = ['red', 'grain', 'blue'];
  return [0, 1, 2].map((c) => ({
    _obj: 'curvesAdjustment',
    channel: { _ref: 'channel', _enum: 'channel', _value: chs[c] },
    curve: CE.CURVE_XS.map((x, i) => ({ _obj: 'paint', horizontal: x, vertical: Math.max(0, Math.min(255, Math.round(curves[c][i]))) })),
  }));
}
const curveIdentity = (curves) => !curves || curves.every((c) => c.every((v, i) => Math.abs(v - CE.CURVE_XS[i]) < 3));



async function maskFromLayer(gid, srcId) {
  const TMP = '来福追色临时选区' + Date.now();
  const saved = await bp([{ _obj: 'duplicate', _target: [{ _ref: 'channel', _property: 'selection' }], name: TMP }], '来福追色：暂存选区');
  const r = await bp([
    { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: [{ _ref: 'channel', _enum: 'channel', _value: 'transparencyEnum' }, { _ref: 'layer', _id: srcId }] } },
    { _obj: 'select', _target: [{ _ref: 'layer', _id: gid }], makeVisible: false },
    { _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealSelection' } },
  ], '来福追色：组蒙版');
  if (saved.ok) {
    await bp([
      { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _name: TMP } },
      { _obj: 'delete', _target: [{ _ref: 'channel', _name: TMP }] },
    ], '来福追色：放回选区');
  } else {
    await bp([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } }], '来福追色：取消选区');
  }
  return r;
}

async function bakeAdjust(p) {
  const fit = p.fit || {};
  if (!fit.mix || !fit.curves) return { ok: false, error: '没有算好的匹配参数，先点一张参考图' };
  const strength = Math.max(0, Math.min(100, Number(p.strength) == null ? 100 : Number(p.strength)));
  if (strength <= 0) return { ok: false, error: '强度是 0，没有可置入的效果' };
  const notes = [];

  let spaceWarn = '';
  if (p.profile && !/srgb/i.test(String(p.profile))) spaceWarn = '文档是「' + String(p.profile).slice(0, 30) + '」，可编辑层按文档色彩空间算，颜色会和预览略有出入；要完全一致请选「精确」';
  { const de = await ensureDoc(p.docId); if (de) return { ok: false, error: de }; }
  const srcId = await activeLayerId();
  if (srcId == null) notes.push('没读到当前选中的图层，调整层建在文档最上面');
  const onBg = await activeIsBackground();
  const created = [], names = [];
  const undoAll = async () => { for (const id of created) await bp([{ _obj: 'delete', _target: [{ _ref: 'layer', _id: id }] }], '来福追色：撤掉半成品'); };

  const makeCurve = async (name, pts) => {
    const r = await bp([{
      _obj: 'make', _target: [{ _ref: 'adjustmentLayer' }],
      using: { _obj: 'adjustmentLayer', name, type: {
        _obj: 'curves',
        presetKind: { _enum: 'presetKindType', _value: 'presetKindCustom' },
        adjustment: descCurves(pts),
      } },
    }], '来福追色：' + name);
    if (!r.ok) return '这个 PS 不认曲线的写法：' + r.error;
    const id = await activeLayerId();
    if (id != null) { created.push(id); names.push(name); }
    return '';
  };


  if (fit.pre && !curveIdentity(fit.pre)) {
    const err = await makeCurve(LAYER_PRE, fit.pre);
    if (err) { await undoAll(); return { ok: false, error: err, fallback: true }; }
  }


  if (!identity(fit.mix, fit.add)) {
    let okId = null, why = '';
    for (const green of ['grain', 'green']) {
      const r = await bp([{
        _obj: 'make', _target: [{ _ref: 'adjustmentLayer' }],
        using: { _obj: 'adjustmentLayer', name: LAYER_MIX, type: descMixer(fit.mix, fit.add, green) },
      }], '来福追色：串色层');
      if (!r.ok) { why = r.error; continue; }
      const id = await activeLayerId();
      if (id == null) { why = '建完读不到层 id'; break; }
      const v = await verifyMixer(id, fit.mix);
      if (v === false) {
        why = '系数没写进去（' + green + ' 写法）';
        await bp([{ _obj: 'delete', _target: [{ _ref: 'layer', _id: id }] }], '来福追色：撤掉没写对的层');
        continue;
      }
      if (v === null) notes.push('串色层的系数读不回来核对（写法 ' + green + '）');
      okId = id;
      break;
    }
    if (okId == null) { await undoAll(); return { ok: false, error: '这个 PS 不认通道混合器的写法：' + why, fallback: true }; }
    created.push(okId); names.push(LAYER_MIX);
  }

  if (!curveIdentity(fit.curves)) {
    const err = await makeCurve(LAYER_CURVE, fit.curves);
    if (err) { await undoAll(); return { ok: false, error: err, fallback: true }; }
  }
  if (!created.length) return { ok: false, error: '这次参考图几乎不用调色（矩阵和曲线都是原样），没东西可置入' };
  const modeTxt = names.map((n) => n.replace(/^来福追色-/, '')).join('+');









  let warn = '';
  if (created.length === 1) {
    const ds = [
      { _obj: 'select', _target: [{ _ref: 'layer', _id: created[0] }], makeVisible: false },
      { _obj: 'set', _target: [{ _ref: 'layer', _id: created[0] }], to: { _obj: 'layer', opacity: { _unit: 'percentUnit', _value: strength } } },
    ];
    if (!onBg) ds.push({ _obj: 'groupEvent', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] });
    const r = await bp(ds, '来福追色：剪贴');
    if (!r.ok) { warn = '没能自动剪贴到你的图层（请手动右键「创建剪贴蒙版」）'; notes.push(r.error); }
  } else {
    const groupDs = [
      { _obj: 'select', _target: created.map((id) => ({ _ref: 'layer', _id: id })), selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' }, makeVisible: false },
      { _obj: 'make', _target: [{ _ref: 'layerSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }, using: { _obj: 'layerSection', name: GROUP_NAME }, name: GROUP_NAME },
      { _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', color: { _enum: 'color', _value: 'orange' } } },
      { _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', opacity: { _unit: 'percentUnit', _value: strength } } },
    ];
    const g = await bp(groupDs, '来福追色：成组');
    if (!g.ok) {


      notes.push('打组失败：' + g.error);
      if (!onBg) for (const id of created) await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false }, { _obj: 'groupEvent', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], '来福追色：逐层剪贴');
      warn = '调整层已建，但没能自动打组（请手动把「' + names.join('」「') + '」框起来打组，强度在组的不透明度上调）';
      olog('⚠ [追色] 调整层已建，但打组没成功：' + g.error, 'err');
    } else if (!onBg && srcId != null) {
      const gid = await activeLayerId();
      const mk = await maskFromLayer(gid, srcId);
      if (!mk.ok) { notes.push('组蒙版失败：' + mk.error); warn = '组没加上蒙版：你的图层透明的地方，下面的层也会被调色（可以手动给组加蒙版）'; }
    }
  }
  if (spaceWarn) warn = warn ? warn + '；' + spaceWarn : spaceWarn;
  await reselect(srcId);
  const layerName = created.length > 1 ? GROUP_NAME : names[0];
  olog('✓ [追色] 已置入「' + layerName + '」（' + modeTxt + ' · 强度 ' + Math.round(strength) + '%'
    + (p.refName ? ' · 参考：' + String(p.refName).slice(0, 20) : '') + (p.fullMode ? ' · 全图' : ' · 选区') + (onBg ? ' · 背景层上不剪贴' : '') + (warn ? ' · ' + warn : '') + '）');
  return { ok: true, mode: 'adjust', layer: layerName, layers: modeTxt, warn, note: notes.join(' | ') };
}



function pngBytesOf(p) {
  const raw = p && (p.png || p.dataUrl);
  if (!raw) return null;
  if (typeof raw === 'string') return Buffer.from(b64Of(raw), 'base64');
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) return Buffer.from(raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw);
  if (ArrayBuffer.isView(raw)) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  return null;
}
async function bakePixels(p) {
  const buf = pngBytesOf(p);
  if (!buf || !buf.length) return { ok: false, error: '没有可置入的画面数据' };
  if (!p.selection) return { ok: false, error: '没有画面上下文，先点「读取画面」' };

  { const de = await ensureDoc(p.docId); if (de) return { ok: false, error: de }; }
  const srcId = await activeLayerId();
  const srcBg = await activeIsBackground();
  const dir = ctx.genDir();
  fs.mkdirSync(dir, { recursive: true });
  const stamp = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const file = path.join(dir, 'match_' + stamp + '.png');
  fs.writeFileSync(file, buf);

  if (p.srgb) { try { require('./srgb-tag').tagSrgbFile(file); } catch (e) { dlog('sRGB 标记失败: ' + ((e && e.message) || e)); } }
  const pr = await ctx.placeWithRetry('placeImage', { path: file, docId: p.docId || null, selection: p.selection, antiMode: 0 }, 180000);
  if (!pr || !pr.ok) {
    olog('[追色] 置入失败: ' + ((pr && pr.error) || ''), 'err');
    return { ok: false, error: (pr && pr.error) || '置入失败' };
  }
  const placed = pr.result && Array.isArray(pr.result.layerIds) ? pr.result.layerIds[0] : null;
  const notes = [];
  if (placed == null) return { ok: true, warn: '图已置入，但没拿到图层 id（可能没剪贴到你的图层上）' };
  const ds = [];


  if (srcId != null && srcId !== placed) {
    const q = await bp([{ _obj: 'get', _target: [{ _property: 'itemIndex' }, { _ref: 'layer', _id: srcId }] }]);
    const srcIdx = q.result && q.result[0] && q.result[0].itemIndex;
    ds.push({ _obj: 'select', _target: [{ _ref: 'layer', _id: placed }], makeVisible: false });
    if (typeof srcIdx === 'number') ds.push({ _obj: 'move', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'layer', _index: srcIdx }, adjustment: false, version: 5, layerID: [placed] });
  }
  ds.push({ _obj: 'select', _target: [{ _ref: 'layer', _id: placed }], makeVisible: false });
  ds.push({ _obj: 'set', _target: [{ _ref: 'layer', _id: placed }], to: { _obj: 'layer', name: GROUP_NAME } });
  if (!srcBg) ds.push({ _obj: 'groupEvent', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] });
  const r = await bp(ds, '来福追色：精确层');
  let warn = '';
  if (!r.ok) {
    notes.push('挪位或剪贴失败：' + r.error);
    warn = '已置入，但没能挪到你的图层上方/剪贴（请手动拖到你的图层上面）';
    olog('⚠ [追色] 精确层已置入，但挪位/剪贴没成功：' + r.error, 'err');
  } else if (srcId != null) {

    const idx = async (id) => { const q = await bp([{ _obj: 'get', _target: [{ _property: 'itemIndex' }, { _ref: 'layer', _id: id }] }]); const v = q.result && q.result[0] && q.result[0].itemIndex; return typeof v === 'number' ? v : null; };
    const a = await idx(placed), b = await idx(srcId);
    if (a != null && b != null && a !== b + 1) { warn = '已置入，但它没落在你的图层正上方（请手动拖过去）'; notes.push('层序 ' + a + ' vs 原层 ' + b); }
  }
  await reselect(srcId);
  olog('✓ [追色] 已置入「' + GROUP_NAME + '」精确层（强度已烘在图里'
    + (p.refName ? ' · 参考：' + String(p.refName).slice(0, 20) : '') + (p.fullMode ? ' · 全图' : ' · 选区') + (warn ? ' · ' + warn : '') + '）');
  return { ok: true, mode: 'bake', layer: GROUP_NAME, file, warn, note: notes.join(' | ') };
}

async function bake(p) {
  needBridge();
  const mode = (p && p.mode === 'bake') ? 'bake' : 'adjust';
  return mode === 'bake' ? bakePixels(p || {}) : bakeAdjust(p || {});
}

ipcMain.handle('match', async (_e, msg) => {
  const op = msg && msg.op, payload = msg && msg.payload;
  try {
    switch (op) {
      case 'capture': return await capture();
      case 'refs': return { ok: true, refs: listRefs() };
      case 'ref-get': return refGet(payload && payload.id);
      case 'ref-add': return refAdd(payload);
      case 'ref-del': return refDel(payload && payload.id);
      case 'open-folder': { const d = refDir(); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); return { ok: true }; }
      case 'bake': return await bake(payload);
      default: return { ok: false, error: '未知操作 ' + op };
    }
  } catch (e) {
    dlog(op + ' 异常: ' + (e && e.stack || e));
    return { ok: false, error: (e && e.message) || String(e) };
  }
});


ctx.matchCapture = capture;
ctx.matchBake = bake;
ctx.matchRefs = listRefs;
