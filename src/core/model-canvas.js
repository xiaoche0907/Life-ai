





'use strict';
const fs = require('fs'), path = require('path');
const { canvasNear } = require('./eff-ratio');

const MAX = 300;
let FILE = null, mem = null;
function fileOf() {
  if (!FILE) FILE = path.join(require('electron').app.getPath('userData'), 'model-canvas.json');
  return FILE;
}
function load() {
  if (mem) return mem;
  try { mem = JSON.parse(fs.readFileSync(fileOf(), 'utf8')); } catch (e) { mem = null; }
  if (!mem || typeof mem !== 'object' || Array.isArray(mem)) mem = {};
  return mem;
}
const keyOf = (prov, model, size, ratio) => [prov || '', model || '', size || '', ratio || ''].join('|');


function get(prov, model, size, ratio) {
  const v = load()[keyOf(prov, model, size, ratio)];
  return Array.isArray(v) && canvasNear(v, ratio) ? [v[0], v[1]] : null;
}

function learn(prov, model, size, ratio, w, h) {
  w = Math.round(Number(w)); h = Math.round(Number(h));
  if (!canvasNear([w, h], ratio)) return false;
  const m = load(), k = keyOf(prov, model, size, ratio), v = m[k];
  if (Array.isArray(v) && v[0] === w && v[1] === h) return false;
  delete m[k];
  m[k] = [w, h];
  const ks = Object.keys(m);
  for (let i = 0; i < ks.length - MAX; i++) delete m[ks[i]];
  try { fs.mkdirSync(path.dirname(fileOf()), { recursive: true }); fs.writeFileSync(fileOf(), JSON.stringify(m)); } catch (e) {}
  return true;
}

function useFile(f) { FILE = f; mem = null; }

module.exports = { get, learn, useFile };
