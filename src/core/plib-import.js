


const { app, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const importsDir = () => path.join(app.getPath('documents'), '橙子', 'imports');



const { classify, readText, walkDir, scanFiles } = require('./plib-parse');

ipcMain.handle('plib-scan-dir', async (_e, dir) => {
  if (!dir) {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: '选择存放提示词的文件夹' });
    if (ctx.assertTopmost) ctx.assertTopmost('导入文件夹对话框收场');
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    dir = r.filePaths[0];
  }
  if (!fs.existsSync(dir)) return { ok: false, error: '文件夹不存在' };
  const files = [];
  walkDir(dir, 0, files);
  const res = scanFiles(files, dir, ctx.plibLoad());
  return Object.assign({ ok: true, dir, label: path.basename(dir) }, res);
});




const MOD_ID_RE = /^com\.orange\.ps\.wheelchair\.mod\d*$/i;
function isModPlugin(id) { return MOD_ID_RE.test(String(id || '')); }
function orangePluginRoots() {
  const out = [];
  const base = path.join(app.getPath('appData'), 'Adobe', 'UXP', 'PluginsStorage', 'PHSP');
  let vers = [];
  try { vers = fs.readdirSync(base); } catch (e) { return out; }
  for (const v of vers) {
    for (const tier of ['External', 'Developer', 'Internal']) {
      const d = path.join(base, v, tier);
      let ids = [];
      try { ids = fs.readdirSync(d); } catch (e) { continue; }
      for (const id of ids) {
        if (!/orange/i.test(id) || /bridge/i.test(id)) continue;
        const pd = path.join(d, id, 'PluginData');
        if (fs.existsSync(pd)) out.push({ id, ver: v, tier, dir: pd });
      }
    }
  }
  return out;
}

function pluginLabel(id) {
  const m = /mod(\d*)$/i.exec(id);
  if (isModPlugin(id)) return '来福魔改版' + (m && m[1] ? ' mod' + m[1] : '');
  return String(id).replace(/^com\./, '');
}
ipcMain.handle('plib-list-plugins', () => {
  const roots = orangePluginRoots();
  if (!roots.length) return { ok: false, error: '没有找到来福系列插件的数据目录' };
  const seen = new Map();
  for (const r of roots) {
    const it = seen.get(r.id) || { id: r.id, label: pluginLabel(r.id), mod: isModPlugin(r.id), vers: [] };
    if (!it.vers.includes(r.ver)) it.vers.push(r.ver);
    seen.set(r.id, it);
  }
  const list = [...seen.values()].sort((a, b) => (b.mod - a.mod) || a.id.localeCompare(b.id));
  return { ok: true, list };
});
ipcMain.handle('plib-scan-plugins', (_e, id) => {

  const roots = orangePluginRoots().filter((r) => isModPlugin(r.id) && (!id || r.id === id));
  if (!roots.length) return { ok: false, error: id && !isModPlugin(id) ? '只有魔改版插件可以搬运' : '没有找到魔改版插件的数据目录' };
  const files = [], forge = [];
  const sources = [];
  for (const r of roots) {
    const before = files.length;

    try { for (const f of fs.readdirSync(path.join(r.dir, 'presets'))) if (/\.json$/i.test(f)) files.push(path.join(r.dir, 'presets', f)); } catch (e) {}
    try { for (const f of fs.readdirSync(r.dir)) if (/\.json$/i.test(f)) files.push(path.join(r.dir, f)); } catch (e) {}
    try {
      for (const f of fs.readdirSync(path.join(r.dir, 'forge_presets'))) {
        if (!/\.json$/i.test(f)) continue;
        const fp = path.join(r.dir, 'forge_presets', f);
        try { const j = JSON.parse(readText(fp)); if (j && j.name && j.data) forge.push({ file: fp, name: j.displayName || j.name, src: r.id }); } catch (e) {}
      }
    } catch (e) {}
    sources.push({ id: r.id, ver: r.ver, tier: r.tier, files: files.length - before });
  }
  const res = scanFiles(files, null, ctx.plibLoad());

  return Object.assign({ ok: true, label: pluginLabel(roots[0].id), sources, forge }, res);
});


ipcMain.handle('plib-import-apply', (_e, payload) => {
  const items = (payload && Array.isArray(payload.items)) ? payload.items : [];
  if (!items.length) return { ok: false, error: '没有选中任何词条' };
  const lib = ctx.plibLoad();
  const batch = 'imp' + Date.now();

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const existing = new Set(lib.prompts.map((p) => norm(p.text)));
  let added = 0, skipped = 0;
  const ts = Date.now();
  for (const it of items) {
    const text = String(it.text || '').trim();
    if (!text) continue;
    const nt = norm(text);
    if (existing.has(nt) && !payload.allowDup) { skipped++; continue; }
    existing.add(nt);
    const group = lib.groups.find((g) => g.id === it.group) ? it.group : 'other';


    lib.prompts.push({ id: batch + '_' + added, name: String(it.name || '').trim().slice(0, 40) || text.slice(0, 12), text, group, fav: false, ts: ts + added, batch, src: payload.source === 'plugin' ? 'plugin' : 'folder' });
    added++;
  }
  ctx.plibSave();
  ctx.broadcast('plib-changed', lib);

  if (payload.source === 'plugin' && added) lib.lastCarry = batch;

  try {
    fs.mkdirSync(importsDir(), { recursive: true });
    const f = path.join(importsDir(), new Date(ts).toISOString().slice(0, 19).replace(/[:T]/g, '-') + '_' + String(payload.label || '导入').replace(/[<>:"/\\|?*]/g, '_').slice(0, 30) + '.json');
    fs.writeFileSync(f, JSON.stringify({ groups: lib.groups, prompts: lib.prompts.filter((p) => p.batch === batch) }, null, 2));
  } catch (e) {}
  ctx.olog('📥 提示词导入：新增 ' + added + ' 条' + (skipped ? '，跳过重复 ' + skipped + ' 条' : '') + '（备份已存入导入目录）', 'ok');
  return { ok: true, added, skipped, batch };
});
ipcMain.handle('plib-import-undo', (_e, batch) => {
  if (!batch) return { ok: false };
  const lib = ctx.plibLoad();
  const n = lib.prompts.length;
  lib.prompts = lib.prompts.filter((p) => p.batch !== batch);
  const removed = n - lib.prompts.length;
  if (lib.lastCarry === batch) delete lib.lastCarry;
  ctx.plibSave();
  ctx.broadcast('plib-changed', lib);
  ctx.olog('📥 已撤销本次导入（移除 ' + removed + ' 条）');
  return { ok: true, removed };
});





function resolveCarryBatch(lib) {
  if (lib.lastCarry && lib.prompts.some((p) => p.batch === lib.lastCarry)) return lib.lastCarry;
  let best = null, bestTs = -1;
  for (const p of lib.prompts) {
    if (!p.batch || !/^imp\d+/.test(p.batch)) continue;
    if (p.src === 'folder') continue;
    const ts = Number(p.batch.slice(3)) || 0;
    if (ts > bestTs) { bestTs = ts; best = p.batch; }
  }
  return best;
}


function carryForgeList(lib) {
  return Array.isArray(lib.carryForge) ? lib.carryForge.filter((f) => /^user_[^\\/]+\.json$/.test(f)) : [];
}
function carryForgeApplies(lib, batch) {
  const files = carryForgeList(lib);
  if (!files.length) return false;
  return !batch || !lib.carryForgeBatch || lib.carryForgeBatch === batch;
}
ipcMain.handle('plib-carry-status', () => {
  const lib = ctx.plibLoad();
  const batch = resolveCarryBatch(lib);
  const count = batch ? lib.prompts.filter((p) => p.batch === batch).length : 0;
  const forgeN = carryForgeApplies(lib, batch) ? carryForgeList(lib).length : 0;
  return { batch: (count || forgeN) ? (batch || 'forge-only') : null, count: count + forgeN };
});
ipcMain.handle('plib-carry-back', () => {
  const lib = ctx.plibLoad();
  const batch = resolveCarryBatch(lib);
  const doForge = carryForgeApplies(lib, batch);
  const forgeFiles = doForge ? carryForgeList(lib) : [];
  if (!batch && !forgeFiles.length) return { ok: false, error: '没有可搬回的批次' };
  const n = lib.prompts.length;
  if (batch) lib.prompts = lib.prompts.filter((p) => p.batch !== batch);
  let removed = n - lib.prompts.length;
  if (lib.lastCarry === batch) delete lib.lastCarry;


  let forgeRemoved = 0;
  if (forgeFiles.length) {
    const dir = path.join(app.getPath('documents'), '橙子', 'forge-presets');
    for (const f of forgeFiles) {
      try { const fp = path.join(dir, f); if (fs.existsSync(fp)) { fs.unlinkSync(fp); forgeRemoved++; } } catch (e) {}
    }
    delete lib.carryForge;
    delete lib.carryForgeBatch;

    const slugs = new Set(forgeFiles.map((f) => 'forge_' + f.replace(/\.json$/, '')));
    const n2 = lib.prompts.length;
    lib.prompts = lib.prompts.filter((p) => !(p.forge && slugs.has(p.id)));
    removed += n2 - lib.prompts.length;
  }
  ctx.plibSave();
  ctx.broadcast('plib-changed', lib);
  if (forgeRemoved && ctx.forgeLoadPresets) { try { ctx.forgeLoadPresets(); } catch (e) {} }
  ctx.olog('📥 搬回完成：移除词条 ' + removed + ' 条' + (forgeRemoved ? ' + Forge预设 ' + forgeRemoved + ' 个' : '') + '（库里原有内容未动，插件侧文件完好）');
  return { ok: true, removed, forgeRemoved };
});

ipcMain.handle('plib-import-forge-presets', (_e, files) => {
  const dir = path.join(app.getPath('documents'), '橙子', 'forge-presets');
  fs.mkdirSync(dir, { recursive: true });
  let copied = 0, skipped = 0;
  const copiedNames = [];
  for (const fp of (files || [])) {
    try {
      const j = JSON.parse(readText(fp));
      if (!j || !j.name || !j.data) { skipped++; continue; }
      const slug = String(j.displayName || j.name).replace(/[<>:"/\\|?*\s]/g, '_').slice(0, 40);
      const fname = 'user_' + slug + '.json';
      const dst = path.join(dir, fname);
      if (fs.existsSync(dst)) { skipped++; continue; }
      j.id = 'user_' + slug;
      delete j._isFactory;
      fs.writeFileSync(dst, JSON.stringify(j, null, 2));
      copied++;
      copiedNames.push(fname);
    } catch (e) { skipped++; }
  }


  if (copiedNames.length) {
    const lib = ctx.plibLoad();
    lib.carryForge = [...new Set((Array.isArray(lib.carryForge) ? lib.carryForge : []).concat(copiedNames))];
    lib.carryForgeBatch = lib.lastCarry || ('forgeonly' + Date.now());
    ctx.plibSave();
  }
  if (copied && ctx.forgeLoadPresets) { try { ctx.forgeLoadPresets(); } catch (e) {} }
  ctx.olog('📥 Forge预设搬运：复制 ' + copied + ' 个' + (skipped ? '，跳过 ' + skipped + ' 个（已存在/格式不符）' : ''), 'ok');
  return { ok: true, copied, skipped };
});

ctx.plibClassify = classify;
