





const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const ctx = require('./ctx');
const core = require('./model-sync-core');

const config = ctx.config;
const BASE = {};
const cacheFile = () => path.join(app.getPath('userData'), 'model-lists.json');
let cache = {};

const meta = (prov) => ctx.PROVIDERS && ctx.PROVIDERS[prov];
function keep() {
  for (const prov of Object.keys(core.SYNC)) { const m = meta(prov); if (!m || BASE[prov]) continue;
    BASE[prov] = { models: JSON.parse(JSON.stringify(m.models || {})), chatModels: JSON.parse(JSON.stringify(m.chatModels || {})) }; m.sync = true; }
}

function apply(prov, ids, t) {
  keep(); const m = meta(prov); if (!m || !BASE[prov]) return { ok: false, why: '渠道不存在' };
  const r = core.overlay(BASE[prov], ids, prov);
  if (!r.ok) return r;
  m.models = r.models; if (Object.keys(BASE[prov].chatModels).length) m.chatModels = r.chatModels;
  m.live = { t: t || Date.now(), added: r.added, gone: r.gone, retiring: r.retiring, videoNew: r.videoNew };
  return r;
}
function loadCache() {
  try { const j = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); if (j && typeof j === 'object') cache = j; } catch (e) { cache = {}; }
  for (const prov of Object.keys(core.SYNC)) { const c = cache[prov]; if (c && Array.isArray(c.ids) && c.ids.length) apply(prov, c.ids, c.t); }
}
function saveCache() {
  try { const f = cacheFile(), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cache)); fs.renameSync(tmp, f); } catch (e) {}
}

function access(prov) {
  const m = meta(prov) || {}, pc = (config.providers || {})[prov] || {}, cp = (config.chatProviders || {})[prov] || {};
  const clean = ctx.cleanKey || ((k) => String(k || '').trim());
  const k1 = clean(pc.key), k2 = clean(cp.key);

  let base = String(m.base || '');
  try { base = new URL(String((k1 ? pc.base : cp.base) || m.base || '').trim()).origin; } catch (e) {}
  return { key: k1 || k2, base: base.replace(/\/+$/, '') };
}

function warnSelected(prov, r) {
  const label = (meta(prov) || {}).label || prov, said = [];
  const img = ((config.providers || {})[prov] || {}).model; if (img && r.gone.image.includes(img)) said.push('生图卡选着的「' + img + '」');
  const caps = (config.chat && config.chat.caps) || {}, rows = { chat: 'AI对话', json: '转JSON', ask: '半合成识图' };
  for (const c of Object.keys(caps)) if (caps[c] && caps[c].provider === prov && caps[c].model && r.gone.chat.includes(caps[c].model)) said.push('「' + (rows[c] || c) + '」那一行选着的「' + caps[c].model + '」');
  if (said.length && ctx.olog) ctx.olog('⚠ ' + label + ' 已经下架了 ' + said.join('、') + '：软件没有替你换，请自己另选一个');
}
const inflight = {};
async function refresh(prov, why) {
  if (!core.SYNC[prov]) return { ok: false, error: '这个渠道的模型表是手工维护的，不自动更新' };
  if (inflight[prov]) return inflight[prov];
  inflight[prov] = (async () => {
    const label = (meta(prov) || {}).label || prov, a = access(prov);
    if (!a.base || !a.key) return { ok: false, error: '还没填 ' + label + ' 的 Key' };
    const kerr = ctx.keyIssue ? ctx.keyIssue(a.key, label) : ''; if (kerr) return { ok: false, error: kerr };
    try {
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 20000);
      let resp; try { resp = await fetch(a.base + core.SYNC[prov].path, { headers: { Authorization: 'Bearer ' + a.key }, signal: ctrl.signal }); } finally { clearTimeout(t); }
      if (!resp.ok) return { ok: false, error: label + ' 没给清单（HTTP ' + resp.status + '）' };
      const data = await resp.json();
      const ids = core.items(data.data || data.models || []);
      const sig = (x) => JSON.stringify((x && x.added) || {}) + JSON.stringify((x && x.gone) || {}) + JSON.stringify((x && x.videoNew) || []);
      const before = sig((meta(prov) || {}).live);
      const r = apply(prov, ids, Date.now());
      if (!r.ok) { if (ctx.dlog) ctx.dlog('[model-sync] ' + prov + ' ' + r.why); return { ok: false, error: r.why }; }
      cache[prov] = { t: Date.now(), ids }; saveCache();
      const changed = before !== sig(r);
      if (changed) { const s = core.summary(label, r); if (s && ctx.olog) ctx.olog('🔄 ' + s + (r.added.image.length ? '（新上的生图模型价格未知，以渠道后台为准）' : '')); warnSelected(prov, r); }
      if (ctx.dlog) ctx.dlog('[model-sync] ' + prov + ' ' + why + ' 清单 ' + ids.length + ' 个 · 新上 ' + (r.added.image.length + r.added.chat.length) + ' · 下架 ' + (r.gone.image.length + r.gone.chat.length));
      try { if (ctx.broadcast) { ctx.broadcast('providers-changed', {}); ctx.broadcast('chat-vars', config.chat); } } catch (e) {}
      return { ok: true, total: ids.length, added: r.added, gone: r.gone, retiring: r.retiring, videoNew: r.videoNew, changed };
    } catch (e) { return { ok: false, error: e && e.name === 'AbortError' ? label + ' 没回应（超时）' : String((e && e.message) || e).slice(0, 120) }; }
  })();
  try { return await inflight[prov]; } finally { delete inflight[prov]; }
}
async function refreshAll(why) { for (const prov of Object.keys(core.SYNC)) { try { await refresh(prov, why); } catch (e) {} } }

ipcMain.handle('models-sync', async (_e, prov) => refresh(String(prov || ''), '手动刷新'));
ctx.modelSync = refresh;


app.whenReady().then(() => {
  try { keep(); loadCache(); } catch (e) {}
  setTimeout(() => refreshAll('启动'), 6000);
  setInterval(() => refreshAll('定时'), 6 * 3600 * 1000);
});
