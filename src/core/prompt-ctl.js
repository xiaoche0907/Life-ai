


const crypto = require('crypto');
const ctx = require('./ctx');

const MAX_ENTRIES = 400;
const EMPTY = () => ({ params: {}, blanks: {} });

function norm(text) {
  return String(text == null ? '' : text).replace(/\r\n/g, '\n').trim();
}



const RE_PARAM = /@param:([^"\s:]+?)"\s*:\s*("[^"]*"|[-\d.]+)/g;
const RE_BLANK = /【填空:([^=】]+?)(?:=([^】]*))?】/g;

function namesOf(text) {
  const t = norm(text);
  if (!t) return [];
  const names = [];
  const seenS = new Set();
  RE_PARAM.lastIndex = 0;
  let m;
  while ((m = RE_PARAM.exec(t))) {
    const n = m[1];
    if (/_(label|desc|note|range)$/.test(n)) continue;
    if (m[2][0] === '"') continue;
    if (seenS.has(n)) continue;
    seenS.add(n);
    names.push('s:' + n);
  }
  const seenB = new Set();
  RE_BLANK.lastIndex = 0;
  while ((m = RE_BLANK.exec(t))) {
    if (seenB.has(m[1])) continue;
    seenB.add(m[1]);
    names.push('b:' + m[1]);
  }
  return names;
}
function keysOf(text) {
  return namesOf(text).sort().join('|');
}
function hash(names) {
  return names && crypto.createHash('sha1').update(names).digest('hex').slice(0, 16);
}
function keyOf(text) {
  return hash(keysOf(text));
}
function storedKey(t, s) {
  const names = namesOf(t);
  const oldKey = hash(names.join('|')), key = hash(names.sort().join('|'));
  if (oldKey && oldKey !== key && s[oldKey]) {
    if (!s[key] || s[oldKey].ts > s[key].ts) s[key] = s[oldKey];
    delete s[oldKey];
    ctx.saveConfig?.();
  }
  return key;
}

function store() {
  const g = (ctx.config && ctx.config.gen) || null;
  if (!g) return {};
  if (!g.ctlBy || typeof g.ctlBy !== 'object' || Array.isArray(g.ctlBy)) g.ctlBy = {};
  return g.ctlBy;
}

function clean(ctl) {
  const out = EMPTY();
  const p = (ctl && ctl.params) || {};
  const b = (ctl && ctl.blanks) || {};
  for (const [k, v] of Object.entries(p)) {
    const n = Number(v);
    if (Number.isFinite(n)) out.params[k] = Math.max(0, Math.min(1, Math.round(n * 100) / 100));
  }
  for (const [k, v] of Object.entries(b)) out.blanks[k] = String(v);
  return out;
}

function isEmpty(ctl) {
  return !Object.keys(ctl.params).length && !Object.keys(ctl.blanks).length;
}


function getFor(text) {
  const t = norm(text);
  if (!t) return EMPTY();
  const s = store();
  const key = storedKey(t, s);
  if (!key) return EMPTY();
  const hit = s[key];
  if (hit && hit.ctl) return clean(hit.ctl);


  const legacy = (!Object.keys(s).length && ctx.config && ctx.config.gen && ctx.config.gen.ctl) || null;
  if (legacy) {
    const p = {}, b = {}, names = new Set(namesOf(t));
    for (const [k, v] of Object.entries(legacy.params || {})) if (names.has('s:' + k)) p[k] = v;
    for (const [k, v] of Object.entries(legacy.blanks || {})) if (names.has('b:' + k)) b[k] = v;
    return clean({ params: p, blanks: b });
  }
  return EMPTY();
}

function prune(s) {
  const keys = Object.keys(s);
  if (keys.length <= MAX_ENTRIES) return 0;
  keys.sort((a, b) => (Number(s[b] && s[b].ts) || 0) - (Number(s[a] && s[a].ts) || 0));
  let n = 0;
  for (const k of keys.slice(MAX_ENTRIES)) { delete s[k]; n++; }
  return n;
}


let revision = 0;
function snapshot(text) {
  return { keys: keysOf(text), revision, ctl: getFor(text) };
}
function changed(text) {
  revision++;
  if (ctx.broadcast) ctx.broadcast('prompt-ctl-changed', snapshot(text));
}

function setFor(text, ctl) {
  const t = norm(text);
  if (!t) return { ok: false, reason: 'empty' };
  const c = clean(ctl);
  const s = store(), k = storedKey(t, s);
  if (!k) return { ok: false, reason: 'no-controls' };
  if (isEmpty(c)) delete s[k];
  else s[k] = { ctl: c, ts: Date.now(), head: t.slice(0, 60) };
  prune(s);

  try { ctx.config.gen.ctl = c; } catch (e) {}
  if (ctx.saveConfig) ctx.saveConfig();
  changed(t);
  return { ok: true, key: k };
}


function resetFor(text) {
  const t = norm(text);
  if (!t) return EMPTY();
  const s = store();
  const k = storedKey(t, s);
  if (!k) return EMPTY();
  if (s[k]) delete s[k];
  try { ctx.config.gen.ctl = EMPTY(); } catch (e) {}
  if (ctx.saveConfig) ctx.saveConfig();
  changed(t);
  return EMPTY();
}


function migrate() {
  const g = ctx.config && ctx.config.gen;
  if (!g) return 0;
  const s = store();
  if (Object.keys(s).length) return 0;
  const text = norm(g.prompt);
  if (!text) return 0;
  const legacy = g.ctl;
  if (!legacy || isEmpty(clean(legacy))) return 0;
  const c = getFor(text);
  if (!isEmpty(c)) setFor(text, c);
  return isEmpty(c) ? 0 : 1;
}

ctx.promptCtl = { keyOf, keysOf, getFor, setFor, resetFor, migrate, clean };

let ipcMain = null;
try { ipcMain = require('electron').ipcMain; } catch (e) {}
if (ipcMain && typeof ipcMain.handle === 'function') {
  ipcMain.handle('prompt-ctl', (_e, arg) => {
    const op = (arg && arg.op) || 'get';
    const text = (arg && arg.text) || '';
    if (op === 'read') return snapshot(text);
    if (op === 'patch') {
      const current = getFor(text), delta = clean(arg.ctl);
      Object.assign(current.params, delta.params);
      Object.assign(current.blanks, delta.blanks);
      setFor(text, current);
      return snapshot(text);
    }
    if (op === 'set') return setFor(text, arg && arg.ctl);
    if (op === 'reset') return resetFor(text);
    return getFor(text);
  });
}
