


const photoshop = require('photoshop');
const { app, core, action } = photoshop;

const WS_URL = 'ws://127.0.0.1:40125';
const statusEl = document.getElementById('status');
let ws = null;
let retryTimer = null;
const maskSession = Date.now() + '-' + Math.random().toString(36).slice(2);
const maskedPlacements = new Map();

function setStatus(connected) {
  statusEl.textContent = connected ? '● 已连接来福软件' : '● 未连接来福软件（自动重连中…）';
  statusEl.className = connected ? 'on' : 'off';
}


const uv = (x) => (x && x._value !== undefined) ? x._value : x;

function getOperationPixels(doc, options) {

  if (doc.bitsPerChannel !== photoshop.constants.BitsPerChannelType.SIXTEEN) options.componentSize = 8;
  return photoshop.imaging.getPixels({ ...options, documentID: doc.id, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1' });
}

async function operationBytes(image) {
  const raw = await image.getData({ chunky: true, fullRange: false });
  if (raw instanceof Uint8Array) return raw;
  if (!(raw instanceof Uint16Array)) throw new Error('Photoshop 返回了无法转换的像素位深');

  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = Math.min(255, Math.round(raw[i] * 255 / 32768));
  return bytes;
}

function readSelectionDOM() {
  try {
    const b = app.activeDocument.selection && app.activeDocument.selection.bounds;
    if (b && typeof b.left === 'number') {
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    }
  } catch (e) {}
  return null;
}

async function readSelectionBP() {
  try {
    const r = await action.batchPlay([{
      _obj: 'get',
      _target: [{ _property: 'selection' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }],
    }], {});
    const s = r && r[0] && r[0].selection;
    if (s && s.left !== undefined) {
      const sel = { left: uv(s.left), top: uv(s.top), right: uv(s.right), bottom: uv(s.bottom) };
      if ([sel.left, sel.top, sel.right, sel.bottom].every((n) => typeof n === 'number' && !isNaN(n))) return sel;
    }
  } catch (e) {}
  return null;
}

async function readSelection() {
  return readSelectionDOM() || (await readSelectionBP());
}















async function fitLayerToSel(layer, sel, notes, maskBounds) {
  const T = [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }];
  const sw = sel.right - sel.left, sh = sel.bottom - sel.top;
  if (!(sw > 0 && sh > 0)) return;
  await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: layer.id }], makeVisible: false }], {});

  const readB = async (prop) => {
    try {
      const r = await action.batchPlay([{ _obj: 'get', _target: [{ _property: prop }, ...T] }], {});
      const b = r && r[0] && r[0][prop];
      if (b && b.left !== undefined) {
        const o = { left: uv(b.left), top: uv(b.top), right: uv(b.right), bottom: uv(b.bottom) };
        if ([o.left, o.top, o.right, o.bottom].every((n) => typeof n === 'number' && !isNaN(n))) return o;
      }
    } catch (e) {}
    const d = layer.bounds;
    return { left: d.left, top: d.top, right: d.right, bottom: d.bottom };
  };





  const EPS = 0.35;
  const converged = (b) => {
    const lw = b.right - b.left, lh = b.bottom - b.top;
    if (!(lw > 0 && lh > 0)) return false;
    return Math.abs(lw - sw) <= EPS && Math.abs(lh - sh) <= EPS
      && Math.abs(b.left - sel.left) <= EPS && Math.abs(b.top - sel.top) <= EPS;
  };
  let b = await readB('boundsNoEffects');
  for (let pass = 0; pass < 4; pass++) {
    if (converged(b)) break;
    const lw = b.right - b.left, lh = b.bottom - b.top;
    if (!(lw > 0 && lh > 0)) break;

    const kx = sw / lw, ky = sh / lh;
    const needScale = Math.abs(lw - sw) > EPS || Math.abs(lh - sh) > EPS;

    const mx = sel.left - b.left, my = sel.top - b.top;
    const needMove = Math.abs(mx) > EPS || Math.abs(my) > EPS;
    const ds = [];
    if (needScale) {
      ds.push({
        _obj: 'transform', _target: T,
        freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSCorner0' },
        width: { _unit: 'percentUnit', _value: kx * 100 },
        height: { _unit: 'percentUnit', _value: ky * 100 },
        interfaceIconFrameDimmed: { _enum: 'interpolationType', _value: 'bicubicAutomatic' },
      });
    }


    if (needMove) {
      ds.push({
        _obj: 'move', _target: T,
        to: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: mx }, vertical: { _unit: 'pixelsUnit', _value: my } },
      });
    }
    if (!ds.length) break;
    await action.batchPlay(ds, {});
    b = await readB('boundsNoEffects');
  }
  if (!converged(b)) {


    if (maskBounds && b.right > b.left && b.bottom > b.top &&
        ['left', 'top', 'right', 'bottom'].every(edge => Math.abs(b[edge] - sel[edge]) <= 1) &&
        b.left <= maskBounds.left && b.top <= maskBounds.top &&
        b.right >= maskBounds.left + maskBounds.width && b.bottom >= maskBounds.top + maskBounds.height) return;
    const lw = b.right - b.left, lh = b.bottom - b.top;
    notes.push('对位残差 宽' + Math.round(lw) + '/' + Math.round(sw) + ' 高' + Math.round(lh) + '/' + Math.round(sh)
      + ' 偏移' + Math.round(b.left - sel.left) + ',' + Math.round(b.top - sel.top));
  }
}


const handlers = {
  async inspectRecolorDocument() { return require('./recolor.host').inspect(); },
  async placeRecolorLayers(params) { return require('./recolor.host').place(params); },
  async readMaskGroup(params) { return require('./recolor.host').read(params || {}); },
  async placeSkinMatchLayers(params) { return require('./skinmatch.host').place(params); },
  async placeProportionLayer(params) { return require('./proportion.host').place(params); },
  async placeWhiteBgLayer(params) { return require('./whitebg.host').place(params); },
  async placeShineRemoveLayer(params) { return require('./shineremove.host').place(params); },
  async placeShadowLayer(params) { return require('./shadow.host').place(params); },
  async placeToneUnifyLayer(params) { return require('./toneunify.host').place(params); },
  async placeEdgeCleanLayer(params) { return require('./edgeclean.host').place(params); },
  async placeProductAlign(params) { return require('./productalign.host').place(params); },
  async placeWrinkleLayer(params) { return require('./wrinkle.host').place(params); },
  async placeSkinTextureLayer(params) { return require('./skintexture.host').place(params); },
  async placeMaterialLayer(params) { return require('./material.host').place(params); },
  async listLayerBBoxes(params) { return require('./productalign.host').listLayerBBoxes(params); },
  async placeDefectCleanLayer(params) { return require('./defectclean.host').place(params); },
  async captureGarmentRetouch() { return require('./garment-retouch.host').capture(readSelection); },
  async placeGarmentRetouch(params) { return require('./garment-retouch.host').place(params); },


  async createLayer(params) {
    if (!app.activeDocument) throw new Error('没有打开的文档');
    let layerName = null;
    await core.executeAsModal(async () => {
      const layer = await app.activeDocument.createLayer({ name: params.name || '来福图层' });
      layerName = layer.name;
    }, { commandName: '来福：新建图层' });
    return { layerName };
  },




  async listDocs() {
    return { docs: app.documents.map((d) => ({ id: d.id, name: d.title || ('文档' + d.id) })) };
  },



  async listLayerStack() {
    const doc = app.activeDocument;
    if (!doc) return { ok: false, error: '没有打开的文档' };
    const out = [];
    const walk = (layers, depth, parent, pvis) => {
      for (const L of layers) {
        let kind = '';
        try { kind = String(L.kind); } catch (e) {}

        let vis = true;
        try { vis = !!L.visible; } catch (e) {}
        out.push({ id: L.id, name: L.name || '', kind: kind, depth: depth, parent: parent, clipped: !!L.isClippingMask, visible: vis && pvis });
        try { if (L.layers && L.layers.length) walk(L.layers, depth + 1, L.name || '', vis && pvis); } catch (e) {}
      }
    };
    walk(doc.layers, 0, '', true);
    return { ok: true, docId: doc.id, count: out.length, layers: out };
  },



  async chartDebugClip() {
    const doc = app.activeDocument;
    if (!doc) return { ok: false, error: '没有打开的文档' };
    let cur = null;
    try { cur = (doc.activeLayers && doc.activeLayers.length) ? doc.activeLayers[0] : null; } catch (e) {}
    if (!cur) return { ok: false, error: '没有选中层' };
    let sib = null, where = '';
    try {
      const par = cur.parent;
      if (par && par.layers && par.layers.length) { sib = par.layers; where = '组的子层'; }
      else { sib = doc.layers; where = '文档顶层'; }
    } catch (e) { sib = doc.layers; where = '文档顶层(取parent失败)'; }
    let next = null;
    for (let i = 0; i < sib.length; i++) {
      if (sib[i].id === cur.id) { next = sib[i + 1] || null; break; }
    }
    return { ok: true, where: where, cur: { id: cur.id, name: cur.name || '' },
      next: next ? { id: next.id, name: next.name || '', kind: String(next.kind || '') } : null,
      clipTargetIsImage: !!(next && String(next.kind || '') === 'pixel') };
  },



  async alignLayers() {
    let msg = '';
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      const tops = [];
      for (const l of doc.layers) tops.push(l);
      if (tops.length < 2) throw new Error('至少需要两个图层（上=返图，下=原图）');

      let cur = (doc.activeLayers && doc.activeLayers.length) ? doc.activeLayers[0] : null;
      let upper = null;
      while (cur) {
        for (const t of tops) { if (t.id === cur.id) { upper = t; break; } }
        if (upper) break;
        const p = cur.parent;
        cur = (p && p !== doc && typeof p.id === 'number') ? p : null;
      }
      if (!upper) upper = tops[0];
      let idx = -1;
      for (let i = 0; i < tops.length; i++) { if (tops[i].id === upper.id) { idx = i; break; } }
      const lower = (idx >= 0 && idx + 1 < tops.length) ? tops[idx + 1] : null;
      if (!lower) throw new Error('选中的已是最底层——请选中上面的返图图层再点对齐');
      const uid = upper.id, lid = lower.id;
      if (typeof uid !== 'number' || typeof lid !== 'number') {
        throw new Error('图层id读取异常（上=' + upper.name + '/' + uid + ' 下=' + lower.name + '/' + lid + '）');
      }


      const prevLock = !!lower.allLocked;
      const lockLower = (on) => action.batchPlay([
        { _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], makeVisible: false },
        { _obj: 'applyLocking', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], layerLocking: on ? { _obj: 'layerLocking', protectAll: true } : { _obj: 'layerLocking', protectNone: true } },
      ], {});
      await lockLower(true);
      try {
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: uid }], makeVisible: false }], {});
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], selectionModifier: { _enum: 'selectionModifierType', _value: 'addToSelection' }, makeVisible: false }], {});
        await action.batchPlay([{
          _obj: 'align',
          _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }],
          using: { _enum: 'alignDistributeSelector', _value: 'ADSContent' },
          apply: { _enum: 'projection', _value: 'auto' },
        }], {});
      } finally {
        if (!prevLock) { try { await lockLower(false); } catch (e) {} }
      }
      try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: uid }], makeVisible: false }], {}); } catch (e) {}
      msg = '已把「' + upper.name + '」对齐到「' + lower.name + '」';
    }, { commandName: '来福：自动对齐' });
    return { msg };
  },


  async getUIPrefs() {
    const r = await action.batchPlay([{
      _obj: 'get',
      _target: [{ _property: 'interfacePrefs' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }],
    }], {});
    const ip = r && r[0] && r[0].interfacePrefs;
    let lvl = ip && ip.kuiBrightnessLevel;
    if (lvl && lvl._value) lvl = lvl._value;
    return { brightness: String(lvl || '') };
  },

  async captureInput(params) {
    if (!app.activeDocument && !(params && params.docId)) throw new Error('没有打开的文档');

    let doc = app.activeDocument;
    let sel = null;
    let image = null;
    let note = '';


    let fullMode = false;


    let srgb = false;
    let profile = '';
    await core.executeAsModal(async () => {


      if (params && params.docId) {
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        doc = app.activeDocument;
        if (!doc || doc.id !== params.docId) throw new Error('切换到文档 ' + params.docId + ' 失败（当前=' + (doc ? doc.id : '无') + '）');
      } else if (doc && app.activeDocument && app.activeDocument.id !== doc.id) {

        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: doc.id }] }], {});
      }
      if (!doc) { note = note || '没有打开的文档'; return; }
      sel = await readSelection();



      if (!sel) {
        note = '未检测到选区';

        if (params && params.fullIfNoSel) {
          sel = { left: 0, top: 0, right: Math.round(doc.width), bottom: Math.round(doc.height) };
          fullMode = true;
          note = '无选区，按全图输入';
        }
      }

      if (params?.metadataOnly && sel) {
        srgb = true;
        try { profile = String(doc.colorProfileName || ''); } catch {}
        return;
      }
      if (sel) {
        const imaging = require('photoshop').imaging;
        const sw = sel.right - sel.left, sh = sel.bottom - sel.top;




        const cap = (params && Number(params.maxEdge) > 0) ? Number(params.maxEdge) : 1568;
        const scale = Math.min(1, cap / Math.max(sw, sh));
        const opts = {
          documentID: doc.id,
          sourceBounds: { left: sel.left, top: sel.top, right: sel.right, bottom: sel.bottom },
          applyAlpha: true,
        };
        if (scale < 1) opts.targetSize = { width: Math.round(sw * scale), height: Math.round(sh * scale) };


        opts.componentSize = 8;



        try {

          const pr = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'profile' }, { _ref: 'document', _id: doc.id }] }], {});
          profile = String((pr && pr[0] && pr[0].profile) || '');
        } catch (eP) {}
        opts.colorSpace = 'RGB';
        opts.colorProfile = 'sRGB IEC61966-2.1';
        try {
          let px;
          try { px = await imaging.getPixels(opts); srgb = true; }
          catch (eS) {
            delete opts.colorProfile; delete opts.colorSpace;
            note = (note ? note + '；' : '') + '转sRGB失败，按文档原色彩空间截图: ' + (eS.message || eS);
            try { px = await imaging.getPixels(opts); }
            catch (e8) { delete opts.componentSize; px = await imaging.getPixels(opts); }
          }
          const antiMode = (params && params.antiMode) || 0;
          if (antiMode > 0) {


            try {
              const doFlip = (antiMode === 1 || antiMode === 3);
              const doHue = (antiMode === 2 || antiMode === 3);
              const src = px.imageData;
              const w = src.width, h = src.height, comp = src.components;
              const buf = await src.getData({});
              if (doHue) {
                const cl = (v) => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
                for (let i = 0; i < w * h; i++) {
                  const o = i * comp;
                  const r = buf[o], g = buf[o + 1], b = buf[o + 2];
                  buf[o]     = cl(-0.574 * r + 1.430 * g + 0.144 * b);
                  buf[o + 1] = cl(0.426 * r + 0.430 * g + 0.144 * b);
                  buf[o + 2] = cl(0.426 * r + 1.430 * g - 0.856 * b);
                }
              }
              if (doFlip) {
                const rowBytes = w * comp;
                const tmp = new Uint8Array(rowBytes);
                for (let y = 0; y < (h >> 1); y++) {
                  const a = y * rowBytes, b2 = (h - 1 - y) * rowBytes;
                  tmp.set(buf.subarray(a, a + rowBytes));
                  buf.copyWithin(a, b2, b2 + rowBytes);
                  buf.set(tmp, b2);
                }
              }
              const nd = await imaging.createImageDataFromBuffer(buf, {
                width: w, height: h, components: comp, componentSize: 8,
                colorSpace: src.colorSpace || 'RGB',
              });
              image = await imaging.encodeImageData({ imageData: nd, base64: true });
              try { nd.dispose(); } catch (e) {}
            } catch (eT) {
              note = '抗截断变换失败(已降级原图直发): ' + (eT.message || eT);
              image = await imaging.encodeImageData({ imageData: px.imageData, base64: true });
            }
          } else {
            image = await imaging.encodeImageData({ imageData: px.imageData, base64: true });
          }
          try { px.imageData.dispose(); } catch (e) {}
        } catch (e) {
          note = '截取选区像素失败: ' + (e.message || e);
        }
      }
    }, { commandName: '来福：读取选区' });
    const bits = doc?.bitsPerChannel;
    let historyId;
    try { historyId = doc.activeHistoryState.id; } catch {}
    return { docId: doc ? doc.id : null, selection: sel, fullMode, image, mime: 'image/jpeg', note, srgb, profile, historyId,
      depth: bits === photoshop.constants.BitsPerChannelType.SIXTEEN ? 16 : bits === photoshop.constants.BitsPerChannelType.THIRTYTWO ? 32 : 8 };
  },


  async restoreSelection(params) {
    await core.executeAsModal(async () => {
      if (params.docId) {
        const targetDoc = app.documents.find((d) => d.id === params.docId);
        if (targetDoc) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        }
      }
      if (!app.activeDocument) throw new Error('没有打开的文档');
      const s = params.selection;
      if (!s) throw new Error('该任务没有记录选区');
      await action.batchPlay([{
        _obj: 'set',
        _target: [{ _ref: 'channel', _property: 'selection' }],
        to: {
          _obj: 'rectangle',
          top: { _unit: 'pixelsUnit', _value: s.top },
          left: { _unit: 'pixelsUnit', _value: s.left },
          bottom: { _unit: 'pixelsUnit', _value: s.bottom },
          right: { _unit: 'pixelsUnit', _value: s.right },
        },
      }], {});
    }, { commandName: '来福：复原选区' });
    return {};
  },




  async captureMaskedInput(params) {
    const { imaging } = photoshop;
    const storage = require('uxp').storage;
    const requestedDoc = app.activeDocument?.id;
    let result;
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (doc?.id !== requestedDoc) throw new Error('读取选区前 Photoshop 已切换文档，请在目标文档重试');
      const sel = doc && await readSelection();
      if (!sel) throw new Error('请先在 Photoshop 圈选修改区域');
      const docW = Math.round(doc.width), docH = Math.round(doc.height);
      const rect = {
        left: Math.max(0, Math.floor(sel.left)), top: Math.max(0, Math.floor(sel.top)),
        right: Math.min(docW, Math.ceil(sel.right)), bottom: Math.min(docH, Math.ceil(sel.bottom)),
      };
      if (rect.right <= rect.left || rect.bottom <= rect.top) throw new Error('选区在画布外');
      const margin = Math.max(32, Math.min(256, Math.round(Math.max(rect.right - rect.left, rect.bottom - rect.top) * 0.16)));
      const crop = {
        left: Math.max(0, rect.left - margin), top: Math.max(0, rect.top - margin),
        right: Math.min(docW, rect.right + margin), bottom: Math.min(docH, rect.bottom + margin),
      };
      const cw = crop.right - crop.left, ch = crop.bottom - crop.top;
      const scale = Math.min(1, 2048 / Math.max(cw, ch));
      const width = Math.max(1, Math.round(cw * scale)), height = Math.max(1, Math.round(ch * scale));

      const mask = await imaging.getSelection({ documentID: doc.id, sourceBounds: rect });
      let maskBounds;
      try {
        const { imageData } = mask;
        const raw = await operationBytes(imageData);
        if (imageData.components !== 1 || !raw.some((v) => v > 0)) throw new Error('读取选区灰度失败');
        const b = mask.sourceBounds || rect;
        maskBounds = { left: b.left, top: b.top, width: imageData.width, height: imageData.height };
        const entry = await storage.localFileSystem.getEntryWithUrl('file:' + params.maskPath.replace(/\\/g, '/'));
        await entry.write(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), { format: storage.formats.binary });
      } finally { mask.imageData.dispose(); }

      const pixels = await getOperationPixels(doc, { sourceBounds: crop, targetSize: { width, height }, applyAlpha: true });
      const data = pixels.imageData;
      let image;
      try {
        if (data.width === width && data.height === height && data.componentSize === 8) {
          image = await imaging.encodeImageData({ imageData: data, base64: true });
        } else {
          if (data.components !== 3) throw new Error('当前底图无法转换为不透明 RGB');
          const rgb = new Uint8Array(width * height * 3).fill(255);
          const input = await operationBytes(data);
          const step = 2 ** (pixels.level || 0);
          const b = pixels.sourceBounds || { left: crop.left / step, top: crop.top / step };
          const dx = Math.round((b.left * step - crop.left) * width / cw);
          const dy = Math.round((b.top * step - crop.top) * height / ch);
          for (let y = Math.max(0, -dy); y < Math.min(data.height, height - dy); y++) {
            const start = Math.max(0, -dx), end = Math.min(data.width, width - dx);
            if (end > start) rgb.set(input.subarray((y * data.width + start) * 3, (y * data.width + end) * 3), ((y + dy) * width + dx + start) * 3);
          }
          const padded = await imaging.createImageDataFromBuffer(rgb, { width, height, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1', components: 3, chunky: true });
          try { image = await imaging.encodeImageData({ imageData: padded, base64: true }); }
          finally { padded.dispose(); }
        }
      } finally { data.dispose(); }
      result = { docId: doc.id, docName: doc.name, docW, docH, session: maskSession, crop, maskBounds, width, height, image };
    }, { commandName: '来福：读取蒙版选区' });
    return result;
  },

  async captureOperationImage(params) {
    const { imaging } = photoshop, storage = require('uxp').storage;
    const requested = app.activeDocument?.id;
    let result;
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (!doc || doc.id !== requested || (params.docId && doc.id !== params.docId)) throw new Error('Photoshop 原取图文档已切换或关闭');
      const docW = Math.round(doc.width), docH = Math.round(doc.height);
      if (params.historyId != null && doc.activeHistoryState.id !== params.historyId) throw new Error('抓取期间文档已修改，已停止本批以避免拼接错误');
      const layer = params.source === 'layer' ? doc.activeLayers[0] : null;
      if (params.source === 'layer' && !layer) throw new Error('请先选中一个 Photoshop 图层');
      if (layer && /group/i.test(String(layer.kind || ''))) throw new Error('请选择组内图层，或改用可见画面');
      const area = layer ? (layer.boundsNoEffects || layer.bounds) : params.selection || { left: 0, top: 0, right: docW, bottom: docH };
      const crop = { left: Math.max(0, Math.floor(area.left)), top: Math.max(0, Math.floor(area.top)),
        right: Math.min(docW, Math.ceil(area.right)), bottom: Math.min(docH, Math.ceil(area.bottom)) };
      const cw = crop.right - crop.left, ch = crop.bottom - crop.top;
      if (cw < 1 || ch < 1) throw new Error('来源在画布中没有像素');
      if (!params.maxEdge && (Math.max(cw, ch) > 16384 || cw * ch > 8192 ** 2)) throw new Error('源图超过超分接口的尺寸上限，请选择较小图层');
      const scale = params.maxEdge ? Math.min(1, params.maxEdge / Math.max(cw, ch)) : 1;
      const width = Math.max(1, Math.round(cw * scale)), height = Math.max(1, Math.round(ch * scale));
      const px = await getOperationPixels(doc, { ...(layer ? { layerID: layer.id } : {}), sourceBounds: crop,
        ...(scale < 1 ? { targetSize: { width, height } } : {}), applyAlpha: false });
      const image = px.imageData;
      try {
        if (image.components !== 3 && image.components !== 4) throw new Error('无法读取来源的 RGB 像素');
        const buffer = params.nativeDepth ? await image.getData({chunky:true,fullRange:true}) : await operationBytes(image);
        if (!(buffer instanceof Uint8Array || buffer instanceof Uint16Array)) throw new Error('原图位深不支持无损读取');
        const file = await storage.localFileSystem.getEntryWithUrl('file:' + params.rawPath.replace(/\\/g, '/'));
        const payload = buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength
          ? buffer.buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
        await file.write(payload, { format: storage.formats.binary });
        const step = 2 ** (px.level || 0);
        const bounds = px.sourceBounds || { left: crop.left / step, top: crop.top / step };
        result = { docId: doc.id, docName: doc.name, docW, docH, session: maskSession, crop, width, height, components: image.components, depth: buffer.BYTES_PER_ELEMENT * 8,
          srcWidth: image.width, srcHeight: image.height,
          x: Math.round((bounds.left * step - crop.left) * width / cw), y: Math.round((bounds.top * step - crop.top) * height / ch),
          sourceLabel: layer ? layer.name : '可见画面' };
      } finally { image.dispose(); }
    }, { commandName: '来福：读取源图' });
    return result;
  },

  async placeMaskedGeneration(params) {
    return handlers.placeOperationImages({ ...params, items: [{ path: params.path, bounds: params.crop, name: '来福 蒙版跑图' }] });
  },

  async placeOperationImages(params) {
    const { imaging } = photoshop;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    if (params.session !== maskSession) throw new Error('Photoshop 会话已经变化，图保留在进度卡');
    const selectDoc = async (id) => {
      if (app.activeDocument?.id !== id) await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: id }] }], {});
      if (app.activeDocument?.id !== id) throw new Error('切换到原文档失败');
    };
    let result;
    await core.executeAsModal(async (ec) => {
      if (maskedPlacements.has(params.placementId)) { result = maskedPlacements.get(params.placementId); return; }
      const doc = app.documents.find((d) => d.id === params.docId);
      if (!doc) throw new Error('原文档已关闭，图保留在进度卡');
      if (Math.round(doc.width) !== params.docW || Math.round(doc.height) !== params.docH) throw new Error('原文档画布尺寸已经变化，图保留在进度卡');
      const open = (file) => lfs.getEntryWithUrl('file:' + String(file).replace(/\\/g, '/'));
      const b = params.maskBounds;
      let gray;
      if (params.maskPath) {
        const maskEntry = await open(params.maskPath);
        gray = new Uint8Array(await maskEntry.read({ format: storage.formats.binary }));
        if (!b || gray.length !== b.width * b.height) throw new Error('原选区蒙版文件尺寸不正确');
      }
      if (!Array.isArray(params.items) || !params.items.length) throw new Error('没有可贴回的图层');
      const current = app.activeDocument?.id;
      let history = null, committed = false;
      try {
        await selectDoc(doc.id);
        history = await ec.hostControl.suspendHistory({ documentID: doc.id, name: params.groupName || params.items[0].name });
        const ids = [];
        for (const item of params.items) {
          const image = await open(item.path);
          const front = doc.layers[0];
          if (front) await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: front.id }], makeVisible: false }], {});
          const previous = doc.activeLayers[0]?.id;
          const placed = await action.batchPlay([{
            _obj: 'placeEvent', null: { _path: lfs.createSessionToken(image), _kind: 'local' },
            freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
            _options: { dialogOptions: 'dontDisplay' },
          }], {});
          const layer = doc.activeLayers[0];
          if (placed?.some((x) => x?._obj === 'error') || !layer || layer.id === previous) throw new Error('未能新建结果图层');
          if (front && doc.layers[0]?.id !== layer.id) await layer.move(front, photoshop.constants.ElementPlacement.PLACEBEFORE);
          if (item.bounds) {
            const notes = [];
            await fitLayerToSel(layer, item.bounds, notes, gray ? b : null);
            if (notes.length) throw new Error(notes.join('；'));
          } else layer.visible = false;
          layer.name = item.name;
          if (gray) {
            const made = await action.batchPlay([{ _obj: 'make', new: { _class: 'channel' },
              at: { _ref: 'channel', _enum: 'channel', _value: 'mask' },
              using: { _enum: 'userMaskEnabled', _value: 'hideAll' } }], {});
            if (made?.some((x) => x?._obj === 'error')) throw new Error('创建黑色图层蒙版失败');
            const mask = await imaging.createImageDataFromBuffer(gray, { width: b.width, height: b.height, components: 1, chunky: true, colorSpace: 'Grayscale', colorProfile: 'Gray Gamma 2.2' });
            try { await imaging.putLayerMask({ documentID: doc.id, layerID: layer.id, kind: 'user', imageData: mask, replace: false, targetBounds: { left: b.left, top: b.top } }); }
            finally { mask.dispose(); }
          }
          ids.push(layer.id);
        }
        if (params.groupName) {
          const grouped = await action.batchPlay([
            { _obj: 'select', _target: ids.map((id) => ({ _ref: 'layer', _id: id })), selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' }, makeVisible: false },
            { _obj: 'make', _target: [{ _ref: 'layerSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
              using: { _obj: 'layerSection', name: params.groupName }, name: params.groupName },
          ], {});
          if (grouped?.some((x) => x?._obj === 'error')) throw new Error('拆分结果打组失败');
        }
        await ec.hostControl.resumeHistory(history, true);
        committed = true;
        result = { placed: ids.length, layerIds: ids, docId: doc.id };
        maskedPlacements.set(params.placementId, result);
        if (maskedPlacements.size > 200) maskedPlacements.delete(maskedPlacements.keys().next().value);
      } finally {
        try { if (!committed && history != null) await ec.hostControl.resumeHistory(history, false); }
        finally { if (current && current !== doc.id && app.documents.some((d) => d.id === current)) await selectDoc(current).catch(() => {}); }
      }
    }, { commandName: '来福：图层结果贴回' });
    return result;
  },

  async placeBatch(params) {
    const notes = [];
    const lfs = require('uxp').storage.localFileSystem;
    const layerIds = [];

    const perPath = [];
    let placedDoc = null;


    const origId = app.activeDocument ? app.activeDocument.id : null;

    const tm = { place: 0, fit: 0, so: 0, mask: 0, group: 0 };
    const tAll = Date.now();
    const fast = !!params.fast && !(params.antiMode > 0);

    const soOff = params.so === false;
    await core.executeAsModal(async (executionContext) => {



      if (params.docId) {
        const targetDoc = app.documents.find((d) => d.id === params.docId);
        if (targetDoc) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
          if (!app.activeDocument || app.activeDocument.id !== params.docId) throw new Error('切换到文档 ' + params.docId + ' 失败，未贴回（图已保留在进度卡）');
        } else if (params.group) {
          throw new Error('发起生成时的文档已关闭或找不到（id=' + params.docId + '），未贴回——重新打开原图后在进度卡点图手动贴回');
        } else {
          notes.push('原文档已关闭，已按原选区坐标贴到当前文档');
        }
      }
      if (!app.activeDocument) throw new Error('没有打开的文档');
      placedDoc = app.activeDocument.id;


      let suspensionID = null;
      try {
        if (executionContext && executionContext.hostControl && executionContext.hostControl.suspendHistory) {
          suspensionID = await executionContext.hostControl.suspendHistory({ documentID: app.activeDocument.id, name: '来福 回图 ' + ((params.paths || []).length) + ' 张' });
        }
      } catch (eH) { notes.push('历史合并失败(不影响贴回): ' + (eH.message || eH)); }
      try {

      let sel = params.selection || null;
      if (!sel) sel = await readSelection();

      for (const p of (params.paths || [])) {
        const nBefore = layerIds.length;
        try {
          const entry = await lfs.getEntryWithUrl('file:' + p.replace(/\\/g, '/'));
          const token = lfs.createSessionToken(entry);

          try {
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {});
          } catch (e) {}


          let prevId = null;
          try { prevId = app.activeDocument.activeLayers[0].id; } catch (e) {}
          let placeErr = '';
          const tP = Date.now();
          try {
            await action.batchPlay([{
              _obj: 'placeEvent',
              null: { _path: token, _kind: 'local' },
              freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
              offset: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: 0 }, vertical: { _unit: 'pixelsUnit', _value: 0 } },
              _options: { dialogOptions: 'dontDisplay' },
            }], {});
          } catch (ePlace) { placeErr = ePlace.message || String(ePlace); }
          let layer = app.activeDocument.activeLayers[0];
          if (!layer || layer.id === prevId) {

            const targetId = app.activeDocument.id;
            const tmpDoc = await app.open(entry);
            await action.batchPlay([{ _obj: 'duplicate', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'document', _id: targetId } }], {});
            await tmpDoc.closeWithoutSaving();
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: targetId }] }], {});
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {});
            layer = app.activeDocument.activeLayers[0];
            if (!layer || layer.id === prevId) throw new Error('置入失败：placeEvent 与临时文档法均未新建图层（' + (placeErr || '无返回信息') + '）');
            notes.push('placeEvent未新建图层(' + (placeErr || '静默') + ')，已走临时文档复制法');
          }
          tm.place += Date.now() - tP;
          if (sel && layer) {
            const tF = Date.now();
            try { await fitLayerToSel(layer, sel, notes); }
            catch (eFit) {




              notes.push('transform对位失败，退回两步法: ' + (eFit.message || eFit));
              try {
                const b = layer.bounds;
                const lw = b.right - b.left, lh = b.bottom - b.top;
                const sw = sel.right - sel.left, sh = sel.bottom - sel.top;
                if (lw > 0 && lh > 0 && sw > 0 && sh > 0) {
                  await layer.scale((sw / lw) * 100, (sh / lh) * 100);
                  const b2 = layer.bounds;
                  const dx = sel.left - b2.left, dy = sel.top - b2.top;
                  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) await layer.translate(dx, dy);
                }
              } catch (e2) { notes.push('两步法也失败: ' + (e2.message || e2)); }
            }
            tm.fit += Date.now() - tF;
          }
          if (layer && soOff) {
            const tS = Date.now();
            try {
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: layer.id }], makeVisible: false }], {});
              await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], {});
              if (params.antiMode === 1 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'flip', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], axis: { _enum: 'orientation', _value: 'vertical' } }], {});
              }
              if (params.antiMode === 2 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'hueSaturation', adjustment: [{ _obj: 'hueSatAdjustmentV2', hue: 180, saturation: 0, lightness: 0 }], colorize: false }], {});
              }
            } catch (e) { notes.push('栅格化' + (params.antiMode > 0 ? '/抗截断还原' : '') + '失败: ' + (e.message || e)); }
            const al0 = app.activeDocument.activeLayers[0];
            layerIds.push(al0 ? al0.id : layer.id);
            tm.so += Date.now() - tS;
          } else if (layer && fast) {




            layerIds.push(layer.id);
          } else if (layer) {
            const tS = Date.now();







            const lid = layer.id;
            const selById = async () => {
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], makeVisible: false }], {});
            };
            try {
              await selById();
              await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], {});
              if (params.antiMode === 1 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'flip', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], axis: { _enum: 'orientation', _value: 'vertical' } }], {});
              }
              if (params.antiMode === 2 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'hueSaturation', adjustment: [{ _obj: 'hueSatAdjustmentV2', hue: 180, saturation: 0, lightness: 0 }], colorize: false }], {});
              }
            } catch (e) { notes.push('栅格化' + (params.antiMode > 0 ? '/抗截断还原' : '') + '失败: ' + (e.message || e)); }
            let soOk = false;
            for (let tryN = 0; tryN < 2 && !soOk; tryN++) {
              try {
                await selById();
                await action.batchPlay([{ _obj: 'newPlacedLayer' }], {});
                soOk = true;
              } catch (e2) {
                if (tryN) notes.push('转成智能对象失败(该层双击将打不开): ' + (e2.message || e2));
                else await new Promise((r) => setTimeout(r, 120));
              }
            }
            const al = app.activeDocument.activeLayers[0];
            layerIds.push(al ? al.id : layer.id);
            tm.so += Date.now() - tS;
          }
        } catch (e) {
          notes.push('贴图失败: ' + (e.message || e));
        }
        perPath.push(layerIds.length > nBefore ? layerIds[layerIds.length - 1] : null);
        await new Promise((r) => setTimeout(r, 60));
      }



      const tM = Date.now();
      for (const id of layerIds) {
        try {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false }], {});
          await action.batchPlay([{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }], {});
        } catch (e) {
          notes.push('加蒙版失败: ' + (e.message || e));
        }
      }
      tm.mask = Date.now() - tM;
      const tG = Date.now();
      if (layerIds.length && params.group) {

        try {
          const targets = layerIds.map((id) => ({ _ref: 'layer', _id: id }));
          await action.batchPlay([{ _obj: 'select', _target: targets, selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' }, makeVisible: false }], {});

          await action.batchPlay([{ _obj: 'make', _target: [{ _ref: 'layerSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }, using: { _obj: 'layerSection', name: '来福 生成组' }, name: '来福 生成组' }], {});
          await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', color: { _enum: 'color', _value: 'red' } } }], {});
          await action.batchPlay([{ _obj: 'move', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } }], {});
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], makeVisible: false }], {});

          try {
            await action.batchPlay([{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }], {});
          } catch (eGm) { notes.push('组蒙版失败: ' + (eGm.message || eGm)); }
          await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', layerSectionExpanded: true } }], {});
        } catch (e) {
          notes.push('打组失败: ' + (e.message || e));
        }
      }
      tm.group = Date.now() - tG;
      } finally {

        if (suspensionID != null) {
          try { await executionContext.hostControl.resumeHistory(suspensionID); } catch (eR) { notes.push('历史恢复失败: ' + (eR.message || eR)); }
        }
      }

      if (params.group && origId && params.docId && origId !== params.docId && app.documents.find((d) => d.id === origId)) {
        try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: origId }] }], {}); }
        catch (e) { notes.push('切回原文档失败: ' + (e.message || e)); }
      }
    }, { commandName: '来福：批量回图' });
    notes.push('计时' + (soOff ? '(像素层)' : fast ? '(快速)' : '(原样)') + ' 置入' + tm.place + ' 对位' + tm.fit + (fast && !soOff ? '' : (soOff ? ' 栅格化' : ' 转智能对象') + tm.so) + ' 蒙版' + tm.mask + ' 打组' + tm.group + ' 共' + (Date.now() - tAll) + 'ms');
    return { placed: layerIds.length, layerIds: perPath, docId: placedDoc, note: notes.join(' | ') };
  },


  async placeImage(params) {
    return handlers.placeBatch({ paths: [params.path], docId: params.docId, selection: params.selection, antiMode: params.antiMode || 0, fast: !!params.fast, so: params.so });
  },




  async placeLayers(params) {
    const notes = [];
    const lfs = require('uxp').storage.localFileSystem;
    const ids = [];
    let placedDoc = null;
    await core.executeAsModal(async (executionContext) => {
      if (params.docId) {
        if (!app.documents.find((d) => d.id === params.docId)) throw new Error('要拆的那张图所在的文档已关闭');
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        if (!app.activeDocument || app.activeDocument.id !== params.docId) throw new Error('切换到文档 ' + params.docId + ' 失败');
      }
      if (!app.activeDocument) throw new Error('没有打开的文档');
      placedDoc = app.activeDocument.id;
      let suspensionID = null;
      try {
        if (executionContext && executionContext.hostControl && executionContext.hostControl.suspendHistory) {
          suspensionID = await executionContext.hostControl.suspendHistory({ documentID: placedDoc, name: '来福 拆分图层 ' + ((params.layers || []).length) + ' 件' });
        }
      } catch (eH) { notes.push('历史合并失败(不影响放置): ' + (eH.message || eH)); }
      try {
        for (const L of (params.layers || [])) {
          try {
            const entry = await lfs.getEntryWithUrl('file:' + String(L.path).replace(/\\/g, '/'));
            const token = lfs.createSessionToken(entry);
            try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {}); } catch (e) {}
            let prevId = null;
            try { prevId = app.activeDocument.activeLayers[0].id; } catch (e) {}
            let placeErr = '';
            try {
              await action.batchPlay([{
                _obj: 'placeEvent',
                null: { _path: token, _kind: 'local' },
                freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
                offset: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: 0 }, vertical: { _unit: 'pixelsUnit', _value: 0 } },
                _options: { dialogOptions: 'dontDisplay' },
              }], {});
            } catch (ePlace) { placeErr = ePlace.message || String(ePlace); }
            let layer = app.activeDocument.activeLayers[0];
            if (!layer || layer.id === prevId) {

              const targetId = app.activeDocument.id;
              const tmpDoc = await app.open(entry);
              await action.batchPlay([{ _obj: 'duplicate', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'document', _id: targetId } }], {});
              await tmpDoc.closeWithoutSaving();
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: targetId }] }], {});
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {});
              layer = app.activeDocument.activeLayers[0];
              if (!layer || layer.id === prevId) throw new Error('置入失败（' + (placeErr || '无返回信息') + '）');
            }
            const rect = { left: Number(L.left), top: Number(L.top), right: Number(L.left) + Number(L.w), bottom: Number(L.top) + Number(L.h) };
            if (L.w > 0 && L.h > 0) await fitLayerToSel(layer, rect, notes);
            try { await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _id: layer.id }] }], {}); } catch (eR) { notes.push('栅格化失败: ' + (eR.message || eR)); }
            await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _id: layer.id }], to: { _obj: 'layer', name: String(L.name || '道具') } }], {});
            ids.push(layer.id);
          } catch (eL) { notes.push('「' + (L.name || '?') + '」放置失败: ' + (eL.message || eL)); }
        }
        if (ids.length) {
          try {
            const gname = String(params.groupName || '来福 拆分组');
            await action.batchPlay([{ _obj: 'select', _target: ids.map((id) => ({ _ref: 'layer', _id: id })), selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' }, makeVisible: false }], {});
            await action.batchPlay([{ _obj: 'make', _target: [{ _ref: 'layerSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }, using: { _obj: 'layerSection', name: gname }, name: gname }], {});
            await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', color: { _enum: 'color', _value: 'orange' } } }], {});
            try { await action.batchPlay([{ _obj: 'move', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } }], {}); } catch (eF) {}
            await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', layerSectionExpanded: true } }], {});
          } catch (eG) { notes.push('打组失败: ' + (eG.message || eG)); }
          if (params.hideLayerId != null) {
            try { await action.batchPlay([{ _obj: 'hide', null: [{ _ref: 'layer', _id: params.hideLayerId }] }], {}); } catch (eHd) { notes.push('隐藏原结果层失败: ' + (eHd.message || eHd)); }
          }
        }
      } finally {
        if (suspensionID != null) {
          try { await executionContext.hostControl.resumeHistory(suspensionID); } catch (eR) { notes.push('历史恢复失败: ' + (eR.message || eR)); }
        }
      }
    }, { commandName: '来福：拆分图层' });
    return { placed: ids.length, layerIds: ids, docId: placedDoc, note: notes.join(' | ') };
  },




  async layerPixels(params) {
    const imaging = require('photoshop').imaging;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    let out = null;
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      const layer = doc.activeLayers && doc.activeLayers[0];
      if (!layer) throw new Error('PS 里没有选中图层');
      let kind = '';
      try { kind = String(layer.kind); } catch (e) {}
      if (/group/i.test(kind)) throw new Error('选中的是图层组，请选组里的某一层');
      let b = null;
      try {
        const bb = layer.boundsNoEffects || layer.bounds;
        b = { left: Math.max(0, Math.round(bb.left)), top: Math.max(0, Math.round(bb.top)),
          right: Math.min(Math.round(doc.width), Math.round(bb.right)), bottom: Math.min(Math.round(doc.height), Math.round(bb.bottom)) };
      } catch (e) {}
      if (!b || b.right <= b.left || b.bottom <= b.top) throw new Error('选中的图层是空的（或整层在画布外）');
      const sw = b.right - b.left, sh = b.bottom - b.top;
      const cap = Number(params && params.maxEdge) > 0 ? Number(params.maxEdge) : 2048;
      const scale = Math.min(1, cap / Math.max(sw, sh));
      const opts = { documentID: doc.id, layerID: layer.id, sourceBounds: b, componentSize: 8, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1' };
      if (scale < 1) opts.targetSize = { width: Math.max(1, Math.round(sw * scale)), height: Math.max(1, Math.round(sh * scale)) };
      let px, srgb = true;
      try { px = await imaging.getPixels(opts); }
      catch (eS) { srgb = false; delete opts.colorProfile; delete opts.colorSpace; px = await imaging.getPixels(opts); }
      const img = px.imageData;
      const raw = await img.getData({ chunky: true });
      const w = img.width, h = img.height, comp = img.components;
      const buf = (raw instanceof Uint8Array) ? raw : new Uint8Array(raw);
      try { img.dispose(); } catch (e) {}


      const url = 'file:' + String(params.outPath).replace(/\\/g, '/');
      let f = null;
      const wErr = [];
      try { if (lfs.createEntryWithUrl) f = await lfs.createEntryWithUrl(url, { overwrite: true }); } catch (e) { wErr.push('createEntryWithUrl: ' + ((e && e.message) || e)); }
      if (!f) {
        try {
          const p = String(params.outPath).replace(/\\/g, '/'), cut = p.lastIndexOf('/');
          const dir = await lfs.getEntryWithUrl('file:' + p.slice(0, cut));
          f = await dir.createFile(p.slice(cut + 1), { overwrite: true });
        } catch (e) { wErr.push('createFile: ' + ((e && e.message) || e)); }
      }
      if (!f) { const df = await lfs.getDataFolder(); f = await df.createFile('orange_cut_layer.raw', { overwrite: true }); }
      await f.write(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { format: storage.formats.binary });
      out = { ok: true, docId: doc.id, layerId: layer.id, layerName: layer.name || '', kind, bounds: b, width: w, height: h, comp, srgb,
        path: f.nativePath || params.outPath, note: wErr.join(' | ') };
    }, { commandName: '来福：读取图层' });
    return out;
  },





  async learnPixels(params) {
    const imaging = require('photoshop').imaging;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    let out = null;
    await core.executeAsModal(async () => {
      const doc = params && params.docId ? app.documents.find((d) => d.id === params.docId) : app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      const layerId = (params && params.layerId) || (doc.activeLayers && doc.activeLayers[0] && doc.activeLayers[0].id);
      if (!layerId) throw new Error('PS 里没有选中图层');
      const W = Math.round(doc.width), H = Math.round(doc.height);
      const cap = Number(params && params.maxEdge) > 0 ? Number(params.maxEdge) : 320;
      const k = Math.min(1, cap / Math.max(W, H));
      const tw = Math.max(1, Math.round(W * k)), th = Math.max(1, Math.round(H * k));




      const opts = { documentID: doc.id, sourceBounds: { left: 0, top: 0, right: W, bottom: H },
        componentSize: 8, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1', targetSize: { width: tw, height: th } };


      let useMask = false;
      let img = null, px = null;
      if (params && params.useMask) {
        try {
          const mopts = { documentID: doc.id, layerID: layerId, kind: 'user', sourceBounds: { left: 0, top: 0, right: W, bottom: H }, targetSize: { width: tw, height: th } };
          px = await imaging.getLayerMask(mopts);
          img = px.imageData; useMask = true;
        } catch (eM) { useMask = false; px = null; img = null; }
      }
      let srgb = true;
      if (!img) {
        try { px = await imaging.getPixels(opts); }
        catch (eS) { srgb = false; delete opts.colorProfile; delete opts.colorSpace; px = await imaging.getPixels(opts); }
        img = px.imageData;
      }
      const raw = await img.getData({ chunky: true });
      const w = img.width, h = img.height, comp = img.components;
      const buf = (raw instanceof Uint8Array) ? raw : new Uint8Array(raw);
      try { img.dispose(); } catch (e) {}
      const url = 'file:' + String(params.outPath).replace(/\\/g, '/');
      let f = null;
      const wErr = [];
      try { if (lfs.createEntryWithUrl) f = await lfs.createEntryWithUrl(url, { overwrite: true }); } catch (e) { wErr.push('createEntryWithUrl: ' + ((e && e.message) || e)); }
      if (!f) {
        try {
          const p = String(params.outPath).replace(/\\/g, '/'), cut = p.lastIndexOf('/');
          const dir = await lfs.getEntryWithUrl('file:' + p.slice(0, cut));
          f = await dir.createFile(p.slice(cut + 1), { overwrite: true });
        } catch (e) { wErr.push('createFile: ' + ((e && e.message) || e)); }
      }
      if (!f) { const df = await lfs.getDataFolder(); f = await df.createFile('orange_learn_px.raw', { overwrite: true }); }
      await f.write(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { format: storage.formats.binary });
      out = { ok: true, docId: doc.id, layerId, layerName: '', kind: useMask ? 'mask' : 'px', bounds: { left: 0, top: 0, right: W, bottom: H },
        docW: W, docH: H, width: w, height: h, comp, srgb, path: f.nativePath || params.outPath, note: wErr.join(' | ') };
    }, { commandName: '来福：读取图层(固定区)' });
    return out;
  },








  async selectionFromMask(params) {
    const imaging = require('photoshop').imaging;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    const notes = [];
    let how = '', refreshed = false;
    const bpErr = (res) => (res || []).map((r) => (r && r._obj === 'error' ? (r.message || r.result || '出错') : '')).filter(Boolean).join('/');
    const refreshAnts = async () => {
      const N = '来福临时选区' + Date.now();
      const res = await action.batchPlay([
        { _obj: 'duplicate', _target: [{ _ref: 'channel', _property: 'selection' }], name: N },
        { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _name: N } },
        { _obj: 'delete', _target: [{ _ref: 'channel', _name: N }] },
      ], {});
      const err = bpErr(res);
      if (!err) return true;
      notes.push('蚂蚁线刷新出错: ' + err);
      try { await action.batchPlay([{ _obj: 'delete', _target: [{ _ref: 'channel', _name: N }] }], {}); } catch (e) {}
      return false;
    };
    await core.executeAsModal(async (ec) => {
      if (params.docId) {
        if (!app.documents.find((d) => d.id === params.docId)) throw new Error('抠图的那张图所在的文档已关闭');
        if (!app.activeDocument || app.activeDocument.id !== params.docId) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        }
      }
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      const left = params.left | 0, top = params.top | 0, w = params.w | 0, h = params.h | 0;
      let susp = null;
      try { if (ec && ec.hostControl && ec.hostControl.suspendHistory) susp = await ec.hostControl.suspendHistory({ documentID: doc.id, name: '来福 抠图选区' }); } catch (e) {}
      try {
        if (!params.forceFallback) {
          try {
            const entry = await lfs.getEntryWithUrl('file:' + String(params.path).replace(/\\/g, '/'));
            const gray = new Uint8Array(await entry.read({ format: storage.formats.binary }));
            if (gray.length !== w * h) throw new Error('蒙版尺寸不对（' + gray.length + '≠' + w + '×' + h + '）');
            const id = await imaging.createImageDataFromBuffer(gray, { width: w, height: h, components: 1, chunky: true, colorSpace: 'Grayscale', colorProfile: 'Gray Gamma 2.2' });
            await imaging.putSelection({ documentID: doc.id, imageData: id, targetBounds: { left, top } });
            try { id.dispose(); } catch (e) {}
            how = 'putSelection';
          } catch (eP) {
            if (/蒙版尺寸不对/.test(String(eP && eP.message))) throw eP;
            notes.push('putSelection 不可用: ' + ((eP && eP.message) || eP));
            if (!params.pngPath) throw new Error('NO_PUTSELECTION');
          }
          if (how) { refreshed = await refreshAnts(); return; }
        }
        const prevSel = (doc.activeLayers || []).map((l) => l.id);
        const entryP = await lfs.getEntryWithUrl('file:' + String(params.pngPath).replace(/\\/g, '/'));
        const token = lfs.createSessionToken(entryP);
        await action.batchPlay([{
          _obj: 'placeEvent', null: { _path: token, _kind: 'local' },
          freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
          offset: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: 0 }, vertical: { _unit: 'pixelsUnit', _value: 0 } },
          _options: { dialogOptions: 'dontDisplay' },
        }], {});
        const layer = doc.activeLayers[0];
        if (!layer || prevSel.includes(layer.id)) throw new Error('置入蒙版失败');
        await fitLayerToSel(layer, { left, top, right: left + w, bottom: top + h }, notes);
        await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _id: layer.id }] }], {});
        await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _enum: 'channel', _value: 'transparencyEnum' } }], {});
        await action.batchPlay([{ _obj: 'delete', _target: [{ _ref: 'layer', _id: layer.id }] }], {});
        if (prevSel.length) { try { await action.batchPlay([{ _obj: 'select', _target: prevSel.map((id) => ({ _ref: 'layer', _id: id })), makeVisible: false }], {}); } catch (e) {} }
        how = 'transparency';
        refreshed = true;
      } finally {
        if (susp != null) { try { await ec.hostControl.resumeHistory(susp); } catch (e) {} }
      }
    }, { commandName: '来福：抠图选区' });
    return { ok: true, how, refreshed, note: notes.join(' | ') };
  },



  async placeFxLayer(params) {
    const lfs = require('uxp').storage.localFileSystem;
    const notes = [];
    let newId = null, docId = null;
    await core.executeAsModal(async (ec) => {
      if (params.docId) {
        if (!app.documents.find((d) => d.id === params.docId)) throw new Error('那张图所在的文档已关闭');
        if (!app.activeDocument || app.activeDocument.id !== params.docId) await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
      }
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      docId = doc.id;
      let susp = null;
      try { if (ec && ec.hostControl && ec.hostControl.suspendHistory) susp = await ec.hostControl.suspendHistory({ documentID: doc.id, name: String(params.name || '来福 景深虚化') }); } catch (e) {}
      try {

        if (params.sourceLayerId != null) {
          try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: params.sourceLayerId }], makeVisible: false }], {}); } catch (e) { notes.push('原图层没找到，贴在当前选中层上方'); }
        }
        const prevId = (doc.activeLayers && doc.activeLayers[0]) ? doc.activeLayers[0].id : null;
        const entry = await lfs.getEntryWithUrl('file:' + String(params.path).replace(/\\/g, '/'));
        const token = lfs.createSessionToken(entry);
        await action.batchPlay([{
          _obj: 'placeEvent', null: { _path: token, _kind: 'local' },
          freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
          offset: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: 0 }, vertical: { _unit: 'pixelsUnit', _value: 0 } },
          _options: { dialogOptions: 'dontDisplay' },
        }], {});
        const layer = doc.activeLayers[0];
        if (!layer || layer.id === prevId) throw new Error('置入虚化层失败');
        const L = Number(params.left), T = Number(params.top);
        await fitLayerToSel(layer, { left: L, top: T, right: L + Number(params.w), bottom: T + Number(params.h) }, notes);
        try { await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _id: layer.id }] }], {}); } catch (eR) { notes.push('栅格化失败: ' + (eR.message || eR)); }
        await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _id: layer.id }], to: { _obj: 'layer', name: String(params.name || '来福 景深虚化') } }], {});
        newId = layer.id;
      } finally {
        if (susp != null) { try { await ec.hostControl.resumeHistory(susp); } catch (e) {} }
      }
    }, { commandName: '来福：景深虚化' });
    return { ok: true, layerId: newId, docId, note: notes.join(' | ') };
  },



  async hazeLayer(params) {
    const imaging = require('photoshop').imaging;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    const notes = [];
    let newId = null, docId = null;
    await core.executeAsModal(async (ec) => {
      if (params.docId) {
        if (!app.documents.find((d) => d.id === params.docId)) throw new Error('那张图所在的文档已关闭');
        if (!app.activeDocument || app.activeDocument.id !== params.docId) await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
      }
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      docId = doc.id;
      const left = params.left | 0, top = params.top | 0, w = params.w | 0, h = params.h | 0;
      let susp = null;
      try { if (ec && ec.hostControl && ec.hostControl.suspendHistory) susp = await ec.hostControl.suspendHistory({ documentID: doc.id, name: String(params.name || '来福 空气透视') }); } catch (e) {}
      try {
        if (params.sourceLayerId != null) {
          try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: params.sourceLayerId }], makeVisible: false }], {}); } catch (e) { notes.push('原图层没找到，建在当前选中层上方'); }
        }
        const entry = await lfs.getEntryWithUrl('file:' + String(params.maskPath).replace(/\\/g, '/'));
        const gray = new Uint8Array(await entry.read({ format: storage.formats.binary }));
        if (gray.length !== w * h) throw new Error('雾蒙版尺寸不对（' + gray.length + '≠' + w + '×' + h + '）');
        const id = await imaging.createImageDataFromBuffer(gray, { width: w, height: h, components: 1, chunky: true, colorSpace: 'Grayscale', colorProfile: 'Gray Gamma 2.2' });
        await imaging.putSelection({ documentID: doc.id, imageData: id, targetBounds: { left, top } });
        try { id.dispose(); } catch (e) {}
        const c = params.color || {};
        const res = await action.batchPlay([{
          _obj: 'make', _target: [{ _ref: 'contentLayer' }],
          using: { _obj: 'contentLayer', name: String(params.name || '来福 空气透视'), opacity: { _unit: 'percentUnit', _value: Math.max(0, Math.min(100, Number(params.opacity) || 50)) },
            type: { _obj: 'solidColorLayer', color: { _obj: 'RGBColor', red: Number(c.r) || 0, grain: Number(c.g) || 0, blue: Number(c.b) || 0 } } },
        }], {});
        const bad = (res || []).find((x) => x && x._obj === 'error');
        if (bad) throw new Error('建雾层失败：' + (bad.message || bad.result || ''));
        newId = (doc.activeLayers && doc.activeLayers[0]) ? doc.activeLayers[0].id : null;
        await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } }], {});
      } finally {
        if (susp != null) { try { await ec.hostControl.resumeHistory(susp); } catch (e) {} }
      }
    }, { commandName: '来福：空气透视' });
    return { ok: true, layerId: newId, docId, note: notes.join(' | ') };
  },




  async replacePlaced(params) {
    const lfs = require('uxp').storage.localFileSystem;
    const notes = [];
    let why = '';
    let done = false;
    let oldAlive = false;
    if (params.docId == null || params.layerId == null) why = '没有记录贴在哪一层';
    else if (!app.documents.find((d) => d.id === params.docId)) why = '原文档已关闭';
    else {
      await core.executeAsModal(async (executionContext) => {
        if (!app.activeDocument || app.activeDocument.id !== params.docId) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        }
        let d = null;
        try { d = (await action.batchPlay([{ _obj: 'get', _target: [{ _ref: 'layer', _id: params.layerId }, { _ref: 'document', _id: params.docId }] }], {}))[0]; } catch (e) {}
        if (!d || d.layerID !== params.layerId) { why = '原图层已不在'; return; }
        oldAlive = true;
        if (params.antiMode > 0) { why = '抗截断模式'; return; }
        const sz = d.smartObjectMore && d.smartObjectMore.size;
        const sw = sz ? Math.round(Number(uv(sz.width))) : 0, sh = sz ? Math.round(Number(uv(sz.height))) : 0;
        if (!sw || !sh) { why = '不是智能对象'; return; }
        if (params.w && params.h && (sw !== params.w || sh !== params.h)) { why = '尺寸不一致(' + sw + 'x' + sh + '≠' + params.w + 'x' + params.h + ')'; return; }
        let sid = null;
        try {
          if (executionContext && executionContext.hostControl && executionContext.hostControl.suspendHistory) {
            sid = await executionContext.hostControl.suspendHistory({ documentID: params.docId, name: '来福 调整强度' });
          }
        } catch (eH) {}
        try {
          const entry = await lfs.getEntryWithUrl('file:' + params.path.replace(/\\/g, '/'));
          const token = lfs.createSessionToken(entry);
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: params.layerId }], makeVisible: false }], {});
          await action.batchPlay([{ _obj: 'placedLayerReplaceContents', null: { _path: token, _kind: 'local' }, _options: { dialogOptions: 'dontDisplay' } }], {});

          if (d.name) {
            try { await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _id: params.layerId }], to: { _obj: 'layer', name: d.name } }], {}); }
            catch (eN) { notes.push('恢复图层名失败: ' + (eN.message || eN)); }
          }
          done = true;
        } finally {
          if (sid != null) { try { await executionContext.hostControl.resumeHistory(sid); } catch (eR) { notes.push('历史恢复失败: ' + (eR.message || eR)); } }
        }
      }, { commandName: '来福：调整强度' });
    }
    if (done) return { replaced: true, layerIds: [params.layerId], docId: params.docId, note: notes.join(' | ') };
    const r = await handlers.placeBatch({ paths: [params.path], docId: params.docId, selection: params.selection, antiMode: params.antiMode || 0, fast: !!params.fast, so: params.so });
    if (r.placed && oldAlive) {
      try {
        await core.executeAsModal(async () => {
          await action.batchPlay([{ _obj: 'hide', null: [{ _ref: 'layer', _id: params.layerId }] }], {});
        }, { commandName: '来福：隐藏原图层' });
        r.hidOld = true;
      } catch (e) { notes.push('隐藏原图层失败: ' + (e.message || e)); }
    }
    return Object.assign(r, { replaced: false, reason: why, note: [r.note].concat(notes).filter(Boolean).join(' | ') });
  },





  async importMarqueePresets() {
    if (marqueeImport) return marqueeImport;
    marqueeImport = importMissingMarquees();
    try { return await marqueeImport; } finally { marqueeImport = null; }
  },






  async syncMarqueeAspect(params) {
    const aspect = params && params.aspect;
    if (!aspect) throw new Error('比例为空');

    const presetNames = ['来福预设_' + aspect, '来福选框_' + aspect, '橙子预设_' + aspect, '橙子选框_' + aspect];
    const diag = { readKeys: null, tried: [], verified: false };

    await core.executeAsModal(async () => {
      const run = (cmds) => action.batchPlay(cmds, { synchronousExecution: true });
      const APP_TGT = [{ _property: 'currentToolOptions' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }];
      const readOpts = async () => {
        try {
          const r = await run([{ _obj: 'get', _target: APP_TGT }]);
          const d = Array.isArray(r) ? r[0] : null;
          return (d && (d.currentToolOptions || d)) || {};
        } catch (e) { return {}; }
      };


      await run([{ _obj: 'select', _target: [{ _ref: 'marqueeRectTool' }] }]);


      if (aspect !== 'Auto') {
        for (const presetName of presetNames) {
          try {
            const pr = await run([{ _obj: 'select', _target: [{ _name: presetName, _ref: 'toolPreset' }] }]);
            const err = Array.isArray(pr) && pr.find((x) => x && x._obj === 'error');
            if (!err) { diag.verified = 'preset:' + presetName; return; }
            diag.tried.push('preset缺:' + presetName);
          } catch (e) { diag.tried.push('preset抛:' + presetName); }
        }
      }


      const opts = await readOpts();
      const dump = {};
      for (const k in opts) {
        const v = opts[k];
        if (v && typeof v === 'object' && v._enum) dump[k] = v._enum + ':' + v._value;
        else if (typeof v === 'number') dump[k] = v;
        else if (v && typeof v === 'object' && v._unit) dump[k] = v._unit + ':' + v._value;
      }
      diag.readKeys = dump;
      let styleKey = null, styleEnum = 'marqueeStyle';
      for (const k in opts) {
        const v = opts[k];
        if (v && typeof v === 'object' && v._enum
            && /style|constrain|marquee|geometr/i.test(k + ' ' + v._enum + ' ' + String(v._value))) {
          styleKey = k; styleEnum = v._enum; break;
        }
      }
      let widthKey = null, heightKey = null;
      for (const k in opts) {
        if (!widthKey && /width/i.test(k)) widthKey = k;
        if (!heightKey && /height/i.test(k)) heightKey = k;
      }

      const ratioWH = (a) => {
        if (a === '2.35:1') return [47, 20];
        const m = String(a).split(':').map(Number);
        return (m.length === 2 && m[0] > 0 && m[1] > 0) ? [m[0], m[1]] : [1, 1];
      };
      const [aw, ah] = ratioWH(aspect);
      const mirror = (sample, n) => (sample && typeof sample === 'object' && sample._unit)
        ? { _unit: sample._unit, _value: n } : n;




      const SET_TGTS = [APP_TGT, [{ _ref: 'marqueeRectTool' }]];
      const setAndRead = async (patch, label, tgtIdx) => {
        try { await run([{ _obj: 'set', _target: SET_TGTS[tgtIdx || 0], to: Object.assign({ _obj: 'currentToolOptions' }, patch) }]); }
        catch (e) { diag.tried.push(label + ':throw'); return null; }
        return readOpts();
      };
      const fullDump = (o) => {
        const d = {};
        for (const k in o) {
          const v = o[k];
          if (v == null) d[k] = String(v);
          else if (typeof v !== 'object') d[k] = typeof v === 'number' ? v : String(v);
          else if (v._unit) d[k] = v._unit + ':' + v._value;
          else if (v._enum) d[k] = v._enum + ':' + v._value;
          else d[k] = fullDump(v);
        }
        return d;
      };

      if (aspect === 'Auto') {

        for (const pn of ['来福预设_Auto', '来福选框_Auto','橙子预设_Auto','橙子选框_Auto']) {
          try {
            const pr = await run([{ _obj: 'select', _target: [{ _name: pn, _ref: 'toolPreset' }] }]);
            const err = Array.isArray(pr) && pr.find((x) => x && x._obj === 'error');
            if (!err) { diag.verified = 'preset:' + pn; break; }
          } catch (e) {}
        }
        if (!diag.verified) {


          for (const t of [1, 0]) {
            const back = await setAndRead({ selectionEnum: 0 }, 'auto0@t' + t, t);
            diag.tried.push('t' + t + ':selectionEnum=0→' + (back ? back.selectionEnum : '?'));
          }
          diag.verified = 'selectionEnum:0-forced';
        }
      } else {

        styleLoop:
        for (let t = 0; t < SET_TGTS.length; t++) {
          for (const sv of [1, 2]) {
            const back = await setAndRead({ selectionEnum: sv }, 'style' + sv + '@t' + t, t);
            diag.tried.push('t' + t + ':selectionEnum=' + sv + '→' + (back ? back.selectionEnum : '?'));
            if (!back || back.selectionEnum !== sv) continue;

            diag.afterStyle = fullDump(back);
            let wk = null, hk = null;
            for (const k in back) {
              if (/F$|feather/i.test(k)) continue;
              if (!wk && /width|W$|Wdth/i.test(k)) wk = k;
              if (!hk && /height|H$|Hght/i.test(k)) hk = k;
            }
            const families = [];
            const deffered = [];

            const inner = back.$MrqI;
            if (inner && typeof inner === 'object' && !inner._unit && !inner._enum) {
              const clone = {};
              for (const k in inner) clone[k] = inner[k];
              let iwk = null, ihk = null;
              for (const k in inner) {
                if (/F$|feather/i.test(k)) continue;
                if (!iwk && /width|W$|Wdth/i.test(k)) iwk = k;
                if (!ihk && /height|H$|Hght/i.test(k)) ihk = k;
              }
              if (!iwk || !ihk) {
                const nums = Object.keys(inner).filter((k) => typeof inner[k] === 'number' || (inner[k] && inner[k]._unit));
                if (nums.length >= 2) { iwk = nums[0]; ihk = nums[1]; }
              }
              if (iwk && ihk) {
                clone[iwk] = mirror(inner[iwk], aw);
                clone[ihk] = mirror(inner[ihk], ah);

                deffered.push({ $MrqI: clone });
                diag.mrqiKeys = iwk + '/' + ihk;
              }
            }
            if (wk && hk) deffered.push({ [wk]: mirror(back[wk], aw), [hk]: mirror(back[hk], ah) });


            families.push({ $MrqW: aw, $MrqH: ah });
            families.push({ width: aw, height: ah });
            families.push(...deffered);
            for (const fam of families) {
              const b2 = await setAndRead(fam, 'wh:' + Object.keys(fam).join('/'), t);
              if (!b2) continue;
              diag.tried.push('wh(' + Object.keys(fam).join('/') + ')→' + JSON.stringify(fullDump(b2)).slice(0, 300));
              const kk = Object.keys(fam)[0];
              let rv = b2[kk];

              if (kk === '$MrqI' && rv && typeof rv === 'object' && diag.mrqiKeys) {
                rv = rv[diag.mrqiKeys.split('/')[0]];
              }
              const rvNum = (rv && typeof rv === 'object') ? rv._value : rv;
              if (rvNum === aw) { diag.verified = 'selectionEnum:' + sv + '+' + kk + '@t' + t; break; }
            }
            if (!diag.verified) diag.verified = 'style-only:' + sv + '@t' + t;
            break styleLoop;
          }
        }

        if (!diag.verified && !params.preserveSelection && app.activeDocument) {
          try {
            const doc = app.activeDocument;
            const dw = Number(doc.width), dh = Number(doc.height);
            let sw = dw * 0.7, sh = sw * ah / aw;
            if (sh > dh * 0.7) { sh = dh * 0.7; sw = sh * aw / ah; }
            const L = Math.round((dw - sw) / 2), T = Math.round((dh - sh) / 2);
            await run([{
              _obj: 'set',
              _target: [{ _property: 'selection' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }],
              to: {
                _obj: 'rectangle',
                top: { _unit: 'pixelsUnit', _value: T },
                left: { _unit: 'pixelsUnit', _value: L },
                bottom: { _unit: 'pixelsUnit', _value: T + Math.round(sh) },
                right: { _unit: 'pixelsUnit', _value: L + Math.round(sw) },
              },
            }]);
            diag.verified = 'fallback-selection';
          } catch (e) { diag.tried.push('fallbackSel:' + (e.message || 'throw')); }
        }
      }
    }, { commandName: '同步选框比例 ' + aspect });

    return {
      synced: aspect,
      note: diag.verified ? ('联动生效(' + diag.verified + ')') : '直设未生效(见diag)',
      diag,
    };
  },





  async learnWatch(params) {
    const on = !!(params && params.on);
    const notes = [];


    try {
      await core.executeAsModal(async () => {
        if (learnEvents) { try { await action.removeNotificationListener(learnEvents, learnPush); } catch (e) {} learnEvents = null; }
        if (!on) return;
        if (!(params && params.mode === 'list')) {
          try { await action.addNotificationListener(['all'], learnPush); learnEvents = ['all']; }
          catch (e) { learnAllErr = String((e && e.message) || e); notes.push('all 不可用: ' + learnAllErr); }
        }
        if (!learnEvents) { await action.addNotificationListener(LEARN_EVENTS, learnPush); learnEvents = LEARN_EVENTS; }
      }, { commandName: '来福：学习监听' });
    } catch (e) {
      notes.push('注册出错: ' + ((e && e.message) || e));
    }
    if (!on) return { on: false, note: notes.join(' | ') };
    return { on: !!learnEvents, how: learnEvents === LEARN_EVENTS ? 'list' : (learnEvents ? 'all' : 'off'), note: notes.join(' | ') };
  },




  async learnDiag(params) {
    const out = { listening: !!learnEvents, evs: learnEvents ? learnEvents.length : 0, how: learnEvents === LEARN_EVENTS ? 'list' : (learnEvents ? 'all' : 'off'),
      logN: learnLog.length, log: learnLog.slice(-20), allOk: learnAllErr, tries: learnTries };
    if (params && params.probe) {
      const before = learnLog.length;
      let regErr = '';
      try {
        if (app.activeDocument) {
          await core.executeAsModal(async () => {
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], makeVisible: true }], {});
          }, { commandName: '来福：诊断' });
        }
      } catch (e) { regErr = 'probe1 ' + ((e && e.message) || e); }
      try {

        await core.executeAsModal(async () => {
          await action.addNotificationListener(['historyStateChanged'], (ev, desc) => { learnTries.push({ via: 'extra', ev, t: Date.now() }); learnPush(ev, desc); });
        }, { commandName: '来福：诊断 监听' });
        out.extraReg = 'ok';
      } catch (e) { out.extraReg = 'ERR ' + ((e && e.message) || e); }
      await new Promise((r) => setTimeout(r, 700));
      out.gotDuringProbe = learnLog.length - before;
      out.probeErr = regErr;
    }
    return out;
  },


  async docState() {
    const doc = app.activeDocument;
    if (!doc) return { ok: false, error: '没有打开的文档' };
    const layers = [];
    for (const l of (doc.activeLayers || [])) {
      let kind = '', mask = false;
      try { kind = String(l.kind); } catch (e) {}
      try {
        const r = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'hasUserMask' }, { _ref: 'layer', _id: l.id }] }], {});
        mask = !!(r && r[0] && r[0].hasUserMask);
      } catch (e) {}
      layers.push({ id: l.id, name: l.name || '', kind, mask });
    }
    let history = '', path = '';
    try { history = (doc.activeHistoryState && doc.activeHistoryState.name) || ''; } catch (e) {}
    try { path = doc.path || ''; } catch (e) {}
    return { ok: true, docId: doc.id, title: doc.title || '', path, width: Math.round(doc.width), height: Math.round(doc.height),
      activeLayers: layers, selection: await readSelection(), history };
  },



  async maskPixels(params) {
    const imaging = require('photoshop').imaging;
    const storage = require('uxp').storage, lfs = storage.localFileSystem;
    if (!imaging || !imaging.getLayerMask) throw new Error('这个版本的 PS 读不了图层蒙版');
    let out = null;
    await core.executeAsModal(async () => {
      const doc = params.docId ? app.documents.find((d) => d.id === params.docId) : app.activeDocument;
      if (!doc) throw new Error('文档已关闭');
      const layerId = params.layerId || (doc.activeLayers && doc.activeLayers[0] && doc.activeLayers[0].id);
      if (!layerId) throw new Error('PS 里没有选中图层');
      const W = Math.round(doc.width), H = Math.round(doc.height);
      const cap = Number(params.maxEdge) > 0 ? Number(params.maxEdge) : 512;
      const s = Math.min(1, cap / Math.max(W, H));
      const opts = { documentID: doc.id, layerID: layerId, kind: 'user', sourceBounds: { left: 0, top: 0, right: W, bottom: H } };
      if (s < 1) opts.targetSize = { width: Math.max(1, Math.round(W * s)), height: Math.max(1, Math.round(H * s)) };
      let px;
      try { px = await imaging.getLayerMask(opts); }
      catch (e) { throw new Error('这一层没有图层蒙版（或读不出来）: ' + ((e && e.message) || e)); }
      const img = px.imageData;
      const raw = await img.getData({ chunky: true });
      const w = img.width, h = img.height;
      const buf = (raw instanceof Uint8Array) ? raw : new Uint8Array(raw);
      try { img.dispose(); } catch (e) {}
      const url = 'file:' + String(params.outPath).replace(/\\/g, '/');
      let f = null;
      try { if (lfs.createEntryWithUrl) f = await lfs.createEntryWithUrl(url, { overwrite: true }); } catch (e) {}
      if (!f) { const df = await lfs.getDataFolder(); f = await df.createFile('orange_learn_mask.raw', { overwrite: true }); }
      await f.write(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { format: storage.formats.binary });
      const sb = px.sourceBounds;
      out = { ok: true, docId: doc.id, layerId, width: w, height: h, docW: W, docH: H,
        bounds: sb ? { left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom } : { left: 0, top: 0, right: W, bottom: H },
        path: f.nativePath || params.outPath };
    }, { commandName: '来福：读取蒙版' });
    return out;
  },


  async docThumb(params) {
    const imaging = require('photoshop').imaging;
    let out = null;
    await core.executeAsModal(async () => {
      const doc = params.docId ? app.documents.find((d) => d.id === params.docId) : app.activeDocument;
      if (!doc) throw new Error('文档已关闭');
      const W = Math.round(doc.width), H = Math.round(doc.height);
      const cap = Number(params.maxEdge) > 0 ? Number(params.maxEdge) : 768;
      const s = Math.min(1, cap / Math.max(W, H));
      const opts = { documentID: doc.id, sourceBounds: { left: 0, top: 0, right: W, bottom: H }, applyAlpha: true, componentSize: 8, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1' };
      if (s < 1) opts.targetSize = { width: Math.max(1, Math.round(W * s)), height: Math.max(1, Math.round(H * s)) };
      let px;
      try { px = await imaging.getPixels(opts); }
      catch (e) { delete opts.colorProfile; delete opts.colorSpace; px = await imaging.getPixels(opts); }
      const image = await imaging.encodeImageData({ imageData: px.imageData, base64: true });
      out = { ok: true, docId: doc.id, width: px.imageData.width, height: px.imageData.height, docW: W, docH: H, image };
      try { px.imageData.dispose(); } catch (e) {}
    }, { commandName: '来福：文档缩略图' });
    return out;
  },


  async batchPlay(params) {
    let result = null;
    await core.executeAsModal(async () => {
      result = await action.batchPlay(params.descriptors, {});
    }, { commandName: params.commandName || '来福：批处理' });
    return { result };
  },


  async presetImportState() { return { state: presetImportState }; },
};


let hostRegistry = {};
let hostLoadErr = '';
try {
  const HostShim = require('./host-api.js');
  require('./colorcal.host.js');
  hostRegistry = HostShim._registry;
} catch (e) {
  hostLoadErr = e.message || String(e);
  console.error('校色host模块加载失败:', e);
}

const hostCtx = {


  readSelection: () => readSelectionBP(),
  sendToPanel(channel, data) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ push: channel, data }));
  },



  logToPanel(msg, type) {
    try {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ push: 'logToPanel', data: { message: String(msg), type: type || 'info' } }));
    } catch (e) {}
  },
};




const SERIAL_SKIP = new Set(['listDocs', 'getUIPrefs', 'presetImportState', 'importMarqueePresets', 'syncMarqueeAspect', 'learnWatch', 'docState']);
let serialChain = Promise.resolve();




function runSerial(fn) {
  const prev = serialChain;
  const p = prev.then(fn, fn);
  const guarded = () => Promise.race([p, new Promise((res) => setTimeout(res, 600000))]);
  serialChain = prev.then(guarded, guarded).then(() => {}, () => {});
  return p;
}




const LEARN_QUIET = new Set(['listDocs', 'getUIPrefs', 'presetImportState', 'listLayerStack', 'chartDebugClip', 'learnWatch', 'docState', 'maskPixels', 'docThumb', 'layerPixels',


  'learnPixels']);
const LEARN_EVENTS = ['select', 'set', 'make', 'delete', 'duplicate', 'hide', 'show', 'move', 'transform', 'close', 'save', 'export', 'placeEvent',
  'fill', 'paste', 'copyEvent', 'cut', 'crop', 'imageSize', 'canvasSize', 'mergeLayersNew', 'mergeVisible', 'flattenImage', 'rasterizeLayer',
  'feather', 'expand', 'contract', 'smoothness', 'inverse', 'groupEvent', 'ungroup', 'historyStateChanged',
  'gaussianBlur', 'highPass', 'unsharpMask', 'smartSharpen', 'surfaceBlur', 'median', 'addNoise', 'dustAndScratches',
  'curves', 'levels', 'hueSaturation', 'colorBalance', 'brightnessEvent', 'selectiveColor', 'blackAndWhite', 'vibrance', 'exposure',
  'photoFilter', 'channelMixer', 'gradientMapEvent', 'invert', 'desaturate', 'applyImageEvent', 'newPlacedLayer', 'applyLocking'];
let learnEvents = null;
let learnOwn = 0, learnOwnUntil = 0;
let learnLog = [], learnAllErr = '', learnTries = [];
function learnPush(ev, desc) {
  try {
    const raw = (() => { try { return JSON.stringify(desc); } catch (e) { return ''; } })();
    learnLog.push({ t: Date.now(), ev, own: learnOwn > 0 || Date.now() < learnOwnUntil, d: raw.length > 240 ? raw.slice(0, 240) : raw });
    if (learnLog.length > 200) learnLog.shift();
  } catch (e) {}
  if (ev === 'modalStateChanged') return;
  if (!ws || ws.readyState !== 1) return;
  let d = desc;
  try { const s = JSON.stringify(desc); if (s && s.length > 8000) d = { _obj: desc && desc._obj, _trimmed: s.length, keys: Object.keys(desc || {}) }; } catch (e) { d = null; }
  let docId = null;
  try { docId = app.activeDocument ? app.activeDocument.id : null; } catch (e) {}
  try { ws.send(JSON.stringify({ push: 'psEvent', data: { ev, desc: d, docId, t: Date.now(), own: learnOwn > 0 || Date.now() < learnOwnUntil } })); } catch (e) {}
}
const learnOwnWrap = (job) => async () => {
  learnOwn++;
  try { await job(); } finally { learnOwn--; learnOwnUntil = Date.now() + 600; }
};

async function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg.garmentPanelRefresh) { garmentPanel?.refresh(false); return; }
  if (Number.isSafeInteger(msg.garmentPanelReply)) {
    const job = panelRequests.get(msg.garmentPanelReply);
    if (!job) return;
    panelRequests.delete(msg.garmentPanelReply);
    clearTimeout(job.timer);
    if (msg.result?.ok) job.resolve(msg.result);
    else job.reject(Error(msg.result?.error || '来福未完成操作'));
    return;
  }
  const { id, action: act, params } = msg;
  const reply = { id, ok: false };


  const expired = () => msg.deadline && Date.now() > msg.deadline;
  try {
    const fn = handlers[act];
    let job;
    if (fn) {
      job = async () => { if (expired()) throw new Error('expired：软件端已超时放弃，未执行'); reply.result = await fn(params || {}); };
    } else if (hostRegistry[act]) {


      job = async () => {
        if (expired()) throw new Error('expired：软件端已超时放弃，未执行');
        let lastFail = null;
        const callCtx = Object.assign({}, hostCtx, {
          sendToPanel(ch, data) { if (data && data.ok === false) lastFail = data.message || '失败'; hostCtx.sendToPanel(ch, data); },
        });
        await hostRegistry[act](params || {}, callCtx);
        reply.result = lastFail ? { ok: false, error: lastFail } : {};
      };
    } else {
      throw new Error('未知命令: ' + act);
    }
    if (!LEARN_QUIET.has(act)) job = learnOwnWrap(job);
    if (SERIAL_SKIP.has(act)) await job(); else await runSerial(job);
    reply.ok = true;
  } catch (e) {
    reply.error = e.message || String(e);
  }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(reply));
}


const panelRequests = new Map();
let panelSequence = 0;
let garmentPanel;
function requestGarmentPanel(method, params) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) { reject(Error('请先启动来福')); return; }
    const requestId = ++panelSequence;
    const timer = method === 'settings' ? setTimeout(() => {
      panelRequests.delete(requestId);
      reject(Error('来福未响应，请确认已更新到支持侧栏的版本。'));
    }, 8000) : null;
    panelRequests.set(requestId, { resolve, reject, timer });
    try { ws.send(JSON.stringify({ garmentPanel: method, requestId, params })); }
    catch (error) { clearTimeout(timer); panelRequests.delete(requestId); reject(error); }
  });
}

try {
  garmentPanel = require('./garment-panel.js')(requestGarmentPanel);
} catch (error) {
  const message = '服装精修载入失败：' + (error.message || String(error));
  document.getElementById('garment-status').textContent = message;
  console.error(message);
}

function connect() {
  try { ws = new WebSocket(WS_URL); } catch { scheduleRetry(); return; }

  ws.onopen = () => {
    setStatus(true);

    try {
      ws.send(JSON.stringify({
        hello: true, version: 87,
        presetImport: presetImportState,
        colorcal: Object.keys(hostRegistry).join(','),
        hostErr: hostLoadErr || undefined,
      }));
    } catch (e) {}
    garmentPanel?.connected(true);
  };
  ws.onmessage = (e) => handleMessage(e.data);
  ws.onclose = () => {
    setStatus(false);
    garmentPanel?.connected(false);
    for (const job of panelRequests.values()) {
      clearTimeout(job.timer);
      job.reject(Error('与来福的连接已断开，请检查任务结果后重试。'));
    }
    panelRequests.clear();
    scheduleRetry();
  };

  ws.onerror = () => {   };
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, 3000);
}





let presetImportState = 'pending';
let marqueeImport = null;
async function importMissingMarquees() {
  const r = await action.batchPlay([{
    _obj: 'get',
    _target: [{ _property: 'presetManager' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }],
  }], { synchronousExecution: true });
  const pm = r && r[0] && r[0].presetManager;
  if (!Array.isArray(pm)) throw new Error('presetManager 不可读');
  const names = new Set(pm.flatMap(k => Array.isArray(k?.name) ? k.name : []));
  const missing = [['marquee.tpl', ['Auto']], ['marquee-wide.tpl', ['4:1', '1:4', '8:1', '1:8']]]
    .filter(([, ratios]) => ratios.some(ratio => !names.has('来福预设_' + ratio)));
  if (!missing.length) return { ok: true, skipped: 'exists' };
  const lfs = require('uxp').storage.localFileSystem;
  const dir = await (await lfs.getPluginFolder()).getEntry('presets');
  await core.executeAsModal(async () => {
    for (const [file] of missing) {
      const token = await lfs.createSessionToken(await dir.getEntry(file));
      const result = await action.batchPlay([{
        _obj: 'set', _target: [{ _property: 'toolPreset', _ref: 'property' }, { _enum: 'ordinal', _ref: 'application', _value: 'targetEnum' }],
        append: true, to: { _kind: 'local', _path: token },
      }], { synchronousExecution: true });
      if (result[0]?._obj === 'error') throw new Error(result[0].message || '导入选框预设失败');
    }
  }, { commandName: '来福：导入选框工具预设' });
  return { ok: true, imported: true };
}
async function ensureMarqueePresets(attempt) {
  try {
    const r = await handlers.importMarqueePresets();
    presetImportState = r.skipped || 'imported';
  } catch (e) {
    presetImportState = 'err:' + (e.message || e);
  }
  if (presetImportState.indexOf('err:') === 0 && attempt < 2) {
    setTimeout(() => ensureMarqueePresets(attempt + 1), [15000, 40000][attempt]);
    return;
  }

  try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ presetImport: presetImportState })); } catch (e) {}
}
setTimeout(() => ensureMarqueePresets(0), 4000);

setStatus(false);
connect();
