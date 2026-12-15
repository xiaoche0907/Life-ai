





'use strict';
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const GROUPS = [
  { id: 'flow', title: '光流', items: [{ id: '4.6', name: '4.6' }] },
  { id: 'depth', title: '深度', items: [{ id: 'da2s', name: 'V2 小号', files: ['depth_anything_v2_small.onnx'], sub: 'da2s' }] },
  { id: 'matte', title: '抠图', items: [{ id: 'lite', name: 'BiRefNet 小号', files: ['birefnet_lite.onnx'], sub: 'lite' }] },
  { id: 'point', title: '点选', items: [{ id: 'sam1', name: 'SAM 一代', files: ['sam_vision_encoder.onnx', 'sam_prompt_encoder_mask_decoder.onnx', 'sam_point_decoder.onnx'] }] },
];
const DEF = { flow: '4.6', depth: 'da2s', matte: 'lite', point: 'sam1' };
const find = (id) => { for (const g of GROUPS) { const it = g.items.find((x) => x.id === id); if (it) return { g, it }; } return null; };

const splitDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));
const rifeDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'rife') : path.join(ctx.SRC, '..', 'vendor', 'rife'));
const defDir = () => path.join(app.getPath('userData'), 'models');
const dir = () => { const d = ctx.config && ctx.config.modelsDir; return typeof d === 'string' && d.trim() ? d.trim() : defDir(); };
const has = (p) => { try { return fs.statSync(p).size > 0; } catch (e) { return false; } };

function have(it) {
  if (!it.files) return has(path.join(rifeDir(), 'rife-v' + it.id, 'flownet.bin'));
  return it.files.every((f) => has(path.join(splitDir(), f)) || (!!it.sub && has(path.join(dir(), it.sub, f))));
}

const current = (gid) => DEF[gid];
function initArgs(modelDir) {
  return { modelDir: modelDir || splitDir(), extraDir: dir(), choices: { depth: DEF.depth, matte: DEF.matte, point: DEF.point } };
}

function need(groups, what) {
  const miss = [];
  for (const g of groups || []) { const f = find(DEF[g]); if (f && !have(f.it)) miss.push(f.it.name); }
  if (!miss.length) return null;
  const msg = (what ? what + '用不了：' : '') + '软件里缺少本地模型文件' + [...new Set(miss)].map((n) => '「' + n + '」').join('') + '，重新安装一次软件就好';
  try { ctx.olog('✗ ' + msg, 'err'); } catch (e) {}
  return { ok: false, needModel: true, error: msg };
}

module.exports = { initArgs, current, need, dir, _test: { GROUPS, DEF, find, have, defDir } };
