



'use strict';
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const file = () => path.join(app.getPath('userData'), 'cut-pct.json');
let memo = null;
function load() {
  if (memo) return memo;
  try { memo = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (e) { memo = null; }
  if (!memo || typeof memo !== 'object' || Array.isArray(memo)) memo = {};
  return memo;
}

const RUN_Q = { hair: 22000, full: 12000, ben2: 8000 };
const DEF = (mode, phase, q) => phase === 'run' ? (RUN_Q[q] || 5000) : phase === 'apply' ? 20000 : phase === 'quality' ? 13000 : mode === 'objects' ? 3000 : 13000;


function begin(mode, phase, q) {
  const key = mode + '|' + phase + (q ? '|' + q : '');
  const e = Number(load()[key]);
  return { key, est: e > 0 ? e : DEF(mode, phase, q), t0: Date.now() };
}
function end(run) {
  if (!run) return;
  const m = load(), dt = Date.now() - run.t0, old = Number(m[run.key]);
  m[run.key] = old > 0 ? Math.round((old + dt) / 2) : dt;
  try { fs.writeFileSync(file(), JSON.stringify(m)); } catch (e) {}
}

module.exports = { begin, end };
