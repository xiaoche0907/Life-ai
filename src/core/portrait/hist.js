






'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const MAX_SETS = 50;
const SET_JSON = '记录.json';
const THUMB_DIR = '缩略图', PIC_DIR = '图';
const idOk = (s) => /^[^\\/:*?"<>|]{1,60}$/.test(String(s || '')) && !/^\.+$/.test(String(s || ''));


const setDir = (root, id) => { if (!idOk(id)) throw new Error('组名不对：' + id); return path.join(root, String(id)); };
const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) || def; } catch (e) { return def; } };
function writeFile(f, data) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + randomUUID() + '.tmp';
  try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, f); }
  finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
const writeJson = (f, o) => writeFile(f, JSON.stringify(o, null, 1));


function normItem(it) {
  if (!it || !it.id) return null;
  const o = { id: String(it.id).slice(0, 60), name: String(it.name || '').slice(0, 200), src: ['ps', 'raw', 'file'].includes(it.src) ? it.src : 'ps', at: Number(it.at) || Date.now() };
  if (it.queueId) o.queueId = String(it.queueId).slice(0, 60);
  if (it.docId != null) o.docId = Number(it.docId) || 0;
  if (it.layerId != null) o.layerId = Number(it.layerId) || 0;
  if (it.path) o.path = String(it.path);
  if (it.thumb) o.thumb = String(it.thumb);
  if (it.pic) o.pic = String(it.pic);
  if (it.params && typeof it.params === 'object') o.params = it.params;
  if (it.fullW) o.fullW = Number(it.fullW) || 0;
  if (it.fullH) o.fullH = Number(it.fullH) || 0;
  return o;
}

function readSet(root, id) {
  const d = setDir(root, id), j = readJson(path.join(d, SET_JSON), null);
  if (!j || !Array.isArray(j.items)) return null;
  return { id: String(id), name: String(j.name || id).slice(0, 60), at: Number(j.at) || 0, usedAt: Number(j.usedAt) || Number(j.at) || 0,
    items: j.items.map(normItem).filter(Boolean) };
}

function writeSet(root, s) {
  const d = setDir(root, s.id);
  fs.mkdirSync(d, { recursive: true });
  writeJson(path.join(d, SET_JSON), { name: s.name, at: s.at, usedAt: s.usedAt, items: s.items });
}




function enumerate(root) {
  let names = [];
  try { names = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && idOk(e.name)).map((e) => e.name); } catch (e) { return []; }
  const out = [];
  for (const n of names) {
    const s = readSet(root, n);
    if (!s) continue;
    out.push({ id: s.id, name: s.name, at: s.at, usedAt: s.usedAt, count: s.items.length,
      cover: s.items.map((x) => x.thumb).filter(Boolean).slice(0, 4), items: s.items.map((x) => ({ id: x.id, name: x.name, src: x.src, thumb: x.thumb, at: x.at })) });
  }
  out.sort((a, b) => b.usedAt - a.usedAt);
  return out;
}


const maxOf = (max) => { const n = Math.round(Number(max)); return Number.isFinite(n) ? Math.max(10, Math.min(200, n)) : MAX_SETS; };
const list = (root, max) => enumerate(root).filter((s) => s.count > 0).slice(0, maxOf(max));


function create(root, name, max) {
  const cap = maxOf(max);
  const nm = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  const id = nm || ('组 ' + new Date().toISOString().slice(0, 10));
  if (!idOk(id)) throw new Error('组名不能用');
  const ex = readSet(root, id);
  if (ex) { ex.usedAt = Date.now(); writeSet(root, ex); return { ok: true, set: ex, existing: true }; }
  fs.mkdirSync(path.join(setDir(root, id), THUMB_DIR), { recursive: true });
  fs.mkdirSync(path.join(setDir(root, id), PIC_DIR), { recursive: true });
  const s = { id, name: id, at: Date.now(), usedAt: Date.now(), items: [] };
  writeSet(root, s);

  const all = enumerate(root).filter((x) => x.id !== id);
  const dropped = [];
  while (all.length >= cap) { const old = all.pop(); try { fs.rmSync(setDir(root, old.id), { recursive: true, force: true }); dropped.push(old.name); } catch (e) {} }
  return { ok: true, set: s, dropped };
}


function putItem(root, id, it) {
  const s = readSet(root, id) || { id, name: id, at: Date.now(), usedAt: Date.now(), items: [] };
  const o = normItem(it);
  if (!o) throw new Error('图数据不对');
  const i = s.items.findIndex((x) => x.id === o.id);
  if (i >= 0) s.items[i] = Object.assign({}, s.items[i], o); else s.items.push(o);
  s.usedAt = Date.now();
  writeSet(root, s);
  return { ok: true, set: s };
}
function saveItem(root, id, payload) {
  const s = readSet(root, id);
  if (!s) return { ok: false, error: '先建一个组' };
  const item = normItem(payload.item);
  if (!item) return { ok: false, error: '图 id 没有' };
  delete item.thumb;
  delete item.pic;
  const previous = payload.recordId
    ? s.items.find(x => x.id === payload.recordId)
    : s.items.find(x => item.queueId && x.queueId === item.queueId);
  if (payload.recordId && !previous) return { ok: false, error: '这张历史记录已被删除，请重新加入图片' };
  item.id = previous ? previous.id : 'p' + randomUUID();
  const written = [];
  try {
    for (const kind of ['thumb', 'pic']) {
      if (!payload[kind] || (kind === 'pic' && previous?.pic)) continue;
      const f = kind === 'thumb' ? thumbPath(root, id, item.id) : picPath(root, id, item.id);
      const existed = fs.existsSync(f);
      writeFile(f, Buffer.from(String(payload[kind]).replace(/^data:image\/\w+;base64,/, ''), 'base64'));
      if (!existed) written.push(f);
      item[kind] = path.basename(f);
    }
    const r = putItem(root, id, item);
    return { ...r, itemId: item.id };
  } catch (error) {
    for (const f of written) { try { fs.unlinkSync(f); } catch {} }
    throw error;
  }
}
function delItem(root, id, itemId) {
  const s = readSet(root, id); if (!s) return { ok: false, error: '组不在了' };
  s.items = s.items.filter((x) => x.id !== itemId);
  writeSet(root, s);
  for (const f of [path.join(setDir(root, id), THUMB_DIR, itemId + '.jpg'), path.join(setDir(root, id), PIC_DIR, itemId + '.jpg')]) { try { fs.rmSync(f, { force: true }); } catch (e) {} }
  if (!s.items.length) { try { fs.rmSync(setDir(root, id), { recursive: true, force: true }); } catch (e) {} }
  return { ok: true, set: s };
}
const delSet = (root, id) => { try { fs.rmSync(setDir(root, id), { recursive: true, force: true }); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } };

const thumbPath = (root, id, itemId) => path.join(setDir(root, id), THUMB_DIR, String(itemId).slice(0, 60) + '.jpg');
const picPath = (root, id, itemId) => path.join(setDir(root, id), PIC_DIR, String(itemId).slice(0, 60) + '.jpg');


function stat(root, max) {
  let bytes = 0, pics = 0, thumbs = 0;
  const all = enumerate(root);
  const sets = all.length;
  const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }

    const base = path.basename(d);
    for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { try { bytes += fs.statSync(f).size; } catch (x) {} if (/\.jpe?g$/i.test(e.name)) { if (base === PIC_DIR) pics++; else if (base === THUMB_DIR) thumbs++; } } } };
  for (const s of all) walk(setDir(root, s.id));
  return { sets, max: maxOf(max), bytes, pics, thumbs };
}


function clean(root, days) {
  if (!(days >= 0)) return { ok: true, dropped: 0 };
  const cutoff = Date.now() - Math.max(0, Math.min(36500, days)) * 86400000;
  let dropped = 0;
  for (const s of enumerate(root)) if (s.usedAt < cutoff) { try { fs.rmSync(setDir(root, s.id), { recursive: true, force: true }); dropped++; } catch (e) {} }
  return { ok: true, dropped };
}

module.exports = { MAX_SETS, maxOf, setDir, readSet, writeSet, enumerate, list, create, putItem, saveItem, delItem, delSet, stat, clean, thumbPath, picPath, SET_JSON, THUMB_DIR, PIC_DIR };
