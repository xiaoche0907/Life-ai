













const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ctx = require('./ctx');

const DIR = () => path.join(app.getPath('documents'), '橙子');
const syncPath = () => path.join(DIR(), 'plib-sync.json');
const sha1 = (s) => crypto.createHash('sha1').update(String(s), 'utf8').digest('hex');





const BUILTIN_BASE = 'https://chengzi-prompt.oss-cn-hongkong.aliyuncs.com';


let syncCache = null;
function syncLoad() {
  if (syncCache) return syncCache;
  try { syncCache = JSON.parse(fs.readFileSync(syncPath(), 'utf8')); } catch { syncCache = null; }
  if (!syncCache || typeof syncCache !== 'object' || !syncCache.items || typeof syncCache.items !== 'object') {
    syncCache = { items: {} };
  } else {




    const clean = {};
    for (const [k, v] of Object.entries(syncCache.items)) {
      if (v && typeof v === 'object' && typeof v.hash === 'string') clean[k] = v;
    }
    syncCache.items = clean;
  }
  return syncCache;
}
function syncSave() {
  try {
    fs.mkdirSync(DIR(), { recursive: true });
    fs.writeFileSync(syncPath() + '.tmp', JSON.stringify(syncCache, null, 2));
    fs.renameSync(syncPath() + '.tmp', syncPath());
  } catch (e) {
    try { ctx.dlog('[plib-update] 底账写入失败: ' + (e && e.message)); } catch {}
  }
}


const pubId = (key) => 'pub_' + String(key).replace(/[^a-zA-Z0-9_-]/g, '');
const isPubId = (id) => /^pub_/.test(String(id || ''));


const trimBase = (b) => String(b || '').trim().replace(/\/+$/, '');
const isHttp = (u) => /^https?:\/\//i.test(String(u || ''));

async function fetchText(url, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}




function mergeInto(lib, remoteList, sync, now) {
  const res = { added: 0, updated: 0, skipped: 0, removed: 0 };
  for (const r of remoteList) {
    const pid = pubId(r.key);
    if (!r.text || !String(r.text).trim()) continue;
    const rHash = sha1(r.text);


    if ((lib.trash || []).some((t) => t.id === pid)) { res.skipped++; continue; }

    const groups = new Set(lib.groups.map((g) => g.id));
    const wantGroup = groups.has(r.group) ? r.group : 'other';
    const idx = lib.prompts.findIndex((x) => x.id === pid || x.id === r.key);
    let placedId;
    if (idx < 0) {

      const nt = String(r.text).replace(/\s+/g, ' ').trim();
      const dup = lib.prompts.find((x) => !isPubId(x.id) && String(x.text || '').replace(/\s+/g, ' ').trim() === nt);
      if (dup) placedId = dup.id;
      else { lib.prompts.push({ id: pid, name: r.name, text: r.text, group: wantGroup, fav: !!r.fav, ts: now }); placedId = pid; res.added++; }
    } else {
      const cur = lib.prompts[idx];
      placedId = cur.id;
      const base = sync.items[pid];



      const curHash = sha1(cur.text);
      const userEdited = base ? (curHash !== base.hash) : (curHash !== rHash);
      const stale = !base || base.remoteHash !== rHash;
      if (userEdited) {
        if (stale) res.skipped++;
      } else if (stale && curHash !== rHash) {
        cur.name = r.name; cur.text = r.text; cur.fav = !!r.fav;
        if (groups.has(r.group)) cur.group = r.group;
        res.updated++;
      }
    }

    const cur = lib.prompts.find((x) => x.id === placedId);
    if (cur) sync.items[placedId] = { key: r.key, remoteHash: rHash, hash: sha1(cur.text), name: r.name, ts: now };
  }
  return res;
}


function pruneBaseline(remoteList, sync) {
  const live = new Set(remoteList.map((r) => pubId(r.key)));
  let n = 0;
  for (const k of Object.keys(sync.items)) if (!live.has(k)) { delete sync.items[k]; n++; }
  return n;
}



async function fetchRemote(base) {
  let man;
  try {
    const txt = await fetchText(base + '/prompts/manifest.json', 15000);
    man = JSON.parse(txt);
  } catch (e) {
    try { ctx.dlog('[plib-update] 清单拉取失败: ' + (e && e.message)); } catch {}
    return { ok: false, message: '连不上更新地址', items: [] };
  }
  const raw = Array.isArray(man && man.items) ? man.items : [];
  if (!raw.length) return { ok: true, message: '云端还没有词条', items: [] };

  const items = [];
  for (const it of raw) {
    if (!it || !it.key) continue;
    let text = it.text;
    if (!text) {
      try { const j = JSON.parse(await fetchText(base + '/prompts/' + encodeURIComponent(it.key) + '.json', 15000)); text = j.text; }
      catch (e) { continue; }
    }
    items.push({ key: it.key, name: it.name || it.key, group: it.group || 'other', fav: !!it.fav, hash: it.hash || sha1(text), text });
  }
  return { ok: true, message: '', items };
}








const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
function classifyRemote(items, lib, sync) {
  const prompts = lib.prompts || [];
  const baseItems = (sync && sync.items) || {};
  return items.map((r) => {
    const pid = pubId(r.key);
    const rHash = r.hash || sha1(r.text);
    if ((lib.trash || []).some((t) => t.id === pid)) return { key: r.key, name: r.name, group: r.group, state: 'gone' };
    let cur = prompts.find((x) => x.id === pid || x.id === r.key);
    let baseId = cur ? pid : null;
    if (!cur) {
      const hit = Object.entries(baseItems).find(([, v]) => v && v.key === r.key);
      if (hit) { cur = prompts.find((x) => x.id === hit[0]); if (cur) baseId = hit[0]; }
    }
    if (!cur && r.text) {
      const nt = normText(r.text);
      if (nt && prompts.some((x) => !isPubId(x.id) && normText(x.text) === nt)) return { key: r.key, name: r.name, group: r.group, state: 'same' };
    }
    let state = 'has';
    if (cur) {
      const curHash = sha1(cur.text);
      if (curHash === rHash) state = 'same';
      else if (baseId !== pid) state = 'has';
      else {
        const base = baseItems[baseId || pid];

        const userEdited = base ? (curHash !== base.hash) : true;
        state = userEdited ? 'mine' : 'chg';
      }
    }
    return { key: r.key, name: r.name, group: r.group, state };
  });
}
function buildList(items) {
  return classifyRemote(items, ctx.plibLoad(), syncLoad());
}



async function applyItems(o) {
  const opt = o || {};
  const cfg = ctx.config || {};
  const pc = (cfg.plibUpdate) || {};
  const base = trimBase(BUILTIN_BASE || pc.base);
  const out = { ok: false, added: 0, updated: 0, skipped: 0, message: '' };
  if (!isHttp(base)) { out.message = '更新地址无效'; return out; }

  const fr = await fetchRemote(base);
  if (!fr.ok) { out.message = fr.message; return out; }
  if (!fr.items.length) { out.ok = true; out.message = '云端还没有词条'; return out; }

  const want = Array.isArray(opt.keys) && opt.keys.length ? new Set(opt.keys) : null;
  const picked = want ? fr.items.filter((x) => want.has(x.key)) : fr.items;
  if (!picked.length) { out.ok = true; out.message = '没勾选任何词条'; return out; }

  const lib = ctx.plibLoad();
  const sync = syncLoad();
  const now = Date.now();
  const r = mergeInto(lib, picked, sync, now);
  pruneBaseline(fr.items, sync);

  if (r.added || r.updated) {
    ctx.plibSave();
    if (ctx.broadcast) ctx.broadcast('plib-changed', lib);
  }
  syncSave();

  const parts = [];
  if (r.added) parts.push('新增 ' + r.added + ' 条');
  if (r.updated) parts.push('更新 ' + r.updated + ' 条');
  if (r.skipped) parts.push('跳过 ' + r.skipped + ' 条');
  out.ok = true;
  out.added = r.added; out.updated = r.updated; out.skipped = r.skipped;
  out.message = parts.length ? '完成：' + parts.join('、') : '已是最新';



  if (!opt.silent && ctx.olog) {
    const names = picked.filter((x) => {
      const pid = pubId(x.key);
      const cur = lib.prompts.find((y) => y.id === pid || y.id === x.key);
      return cur && sha1(cur.text) === x.hash;
    }).map((x) => x.name);
    if (r.added || r.updated || r.skipped) {
      const head = '☁ 提示词同步：' + parts.join('、');
      const detail = names.length ? '（' + names.slice(0, 8).join('、') + (names.length > 8 ? ' 等' + names.length + '条' : '') + '）' : '';
      ctx.olog(head + detail, 'info');
    }
  }

  pc.lastCheck = now;
  const c = ctx.config && ctx.config.plibUpdate;
  if (c) { c.lastCheck = now; c.lastResult = out.message; }
  if (ctx.saveConfig) ctx.saveConfig();
  return out;
}



let running = null;
function run(opts) {
  if (running) return running;
  running = applyItems(opts).catch((e) => {
    try { ctx.dlog('[plib-update] 异常: ' + (e && e.message)); } catch {}
    return { ok: false, message: '更新失败：' + ((e && e.message) || e) };
  }).finally(() => { running = null; });
  return running;
}


ipcMain.handle('plib-update-preview', async () => {
  const base = trimBase(BUILTIN_BASE);
  if (!isHttp(base)) return { ok: false, message: '更新地址无效', items: [] };
  const fr = await fetchRemote(base);
  if (!fr.ok) return { ok: false, message: fr.message, items: [] };
  return { ok: true, message: fr.message, items: buildList(fr.items) };
});

ipcMain.handle('plib-update-apply', (_e, keys) => run({ silent: false, keys: Array.isArray(keys) ? keys : null }));

ipcMain.handle('plib-update-check', () => run({ silent: false }));
ipcMain.handle('plib-update-status', () => {
  const c = (ctx.config && ctx.config.plibUpdate) || {};
  return { base: trimBase(BUILTIN_BASE), auto: !!c.auto, lastCheck: c.lastCheck || 0, lastResult: c.lastResult || '' };
});


app.whenReady().then(() => {
  setTimeout(() => {
    try {
      const c = ctx.config && ctx.config.plibUpdate;
      if (!c || !c.auto) return;
      if (!isHttp(BUILTIN_BASE)) return;
      run({ silent: true });
    } catch {}
  }, 8000);
});

ctx.plibUpdateRun = run;
ctx.plibUpdateMerge = mergeInto;
ctx.plibUpdateSha1 = sha1;


module.exports = { mergeInto, sha1, pruneBaseline, pubId, isPubId, classifyRemote };
