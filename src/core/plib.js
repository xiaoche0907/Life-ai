
const { app, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const plibPath = () => path.join(app.getPath('documents'), '橙子', 'prompt-library.json');
let plibCache = null;


const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const isFactoryId = (id) => /^factory_/.test(String(id || ''));








function seedFactoryPrompts(lib) {
  try {
    const dir = path.join(ctx.SRC, 'factory_prompts');
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const name = j.name || j.title;
        const text = j.text || j.content;
        if (!name || !text) continue;
        const grp = (j.group && lib.groups.find((g) => g.id === j.group)) ? j.group : 'other';
        const pid = 'factory_' + (j.id || name);

        if ((lib.trash || []).some((t) => t.id === pid)) continue;
        const ex = lib.prompts.find((x) => x.id === pid);



        const facSig = JSON.stringify([name, text, grp]);
        if (ex) {
          const curSig = JSON.stringify([ex.name, ex.text, ex.group]);
          if (ex.fsig === undefined) { ex.fsig = curSig === facSig ? facSig : ''; continue; }
          if (ex.fsig && curSig === ex.fsig) { ex.name = name; ex.text = text; ex.group = grp; ex.fsig = facSig; }
          continue;
        }

        const nt = normText(text);
        if (lib.prompts.some((x) => !isFactoryId(x.id) && normText(x.text) === nt)) continue;
        lib.prompts.push({ id: pid, name, text, group: grp, fav: false, ts: Date.now(), fsig: facSig });
      } catch (e) {
        try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 工厂词条解析失败 ' + f + ': ' + (e && e.message) + '\n'); } catch {}
      }
    }

    const facTexts = new Set(lib.prompts.filter((p) => isFactoryId(p.id)).map((p) => normText(p.text)));
    const before = lib.prompts.length;
    lib.prompts = lib.prompts.filter((p) => !(p.batch && !isFactoryId(p.id) && facTexts.has(normText(p.text))));
    const removed = before - lib.prompts.length;
    if (removed) { try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 清理与内置词条同文本的搬运副本 ' + removed + ' 条\n'); } catch {} }

    const fac = lib.groups.find((g) => g.id === 'factory');
    if (fac && !lib.prompts.some((p) => p.group === 'factory')) {
      lib.groups = lib.groups.filter((g) => g.id !== 'factory');
    }
  } catch (e) {}
}



const DEF_GROUPS = [
  ['hair', '头发'], ['face', '面部'], ['body', '全身'], ['upper', '上半身'], ['lower', '下半身'],
  ['cloth', '服饰'], ['prop', '道具'], ['scene', '场照'], ['bg', '背景'], ['gfx', '特效'], ['other', '其他'],
  ['forge', 'Forge'],
];
function seedDefaultGroups(lib) {

  const fg = lib.groups.find((g) => g.id === 'forge');
  if (fg && fg.name === 'F') { fg.name = 'Forge'; if (!fg.icon) fg.icon = 'forgeF'; plibSave(); }
  if (lib.defGroupsV1) return;

  const add = [];
  for (const [id, name] of DEF_GROUPS) {
    if (!lib.groups.find((g) => g.id === id)) add.push({ id, name, icon: id === 'forge' ? 'forgeF' : id });
  }
  lib.groups = add.concat(lib.groups);

  const dg = lib.groups.find((g) => g.id === 'default');
  if (dg && !lib.prompts.some((p) => p.group === 'default')) {
    lib.groups = lib.groups.filter((g) => g.id !== 'default');
  }
  lib.defGroupsV1 = true;
  plibSave();
}





let plibReadLocked = false;
const syncSleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
function readPlibFile(f) {
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try { return { raw: fs.readFileSync(f, 'utf8'), err: null }; }
    catch (e) {
      if (e && e.code === 'ENOENT') return { raw: null, err: null };
      lastErr = e;
      syncSleep(150);
    }
  }
  return { raw: null, err: lastErr };
}
function parseLib(raw) {
  try { const j = JSON.parse(raw); return (j && Array.isArray(j.groups) && Array.isArray(j.prompts)) ? j : null; } catch (e) { return null; }
}
function loadFromBackups(p) {
  for (const s of ['.bak1', '.bak2', '.bak3']) {
    const r = readPlibFile(p + s);
    const j = r.raw != null ? parseLib(r.raw) : null;
    if (j) return { lib: j, from: path.basename(p + s) };
  }
  return null;
}
function plibLoad() {
  if (plibCache) return plibCache;
  const p = plibPath();
  const rd = readPlibFile(p);
  const raw = rd.raw;
  if (rd.err) {
    plibReadLocked = true;
    const code = (rd.err && (rd.err.code || rd.err.message)) || '未知';
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 读取失败(' + code + ')，本次会话禁止写盘\n'); } catch {}
    const bk = loadFromBackups(p);
    if (bk) plibCache = bk.lib;
    setTimeout(() => { try { ctx.olog('⚠️ 提示词库文件暂时读不出来（' + code + '），这次不会覆盖它' + (bk ? '，先显示的是备份 ' + bk.from : '') + '；本次的改动不会保存，请关掉占用它的程序（如 OneDrive 同步、杀毒软件）后重启软件', 'err'); } catch {} }, 3000);
  }
  if (raw != null) {
    try { plibCache = JSON.parse(raw); }
    catch (e) {

      plibCache = null;
      try {
        const q = p + '.corrupt-' + Date.now();
        fs.renameSync(p, q);
        const bk = loadFromBackups(p);
        if (bk) plibCache = bk.lib;
        setTimeout(() => { try { ctx.olog('⚠️ 提示词库文件损坏，已隔离保留为 ' + path.basename(q) + '（未被覆盖，可修复找回）' + (bk ? '；已从备份 ' + bk.from + ' 恢复' : ''), 'err'); } catch {} }, 3000);
      } catch (e2) {

        plibReadLocked = true;
        try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 损坏且无法隔离(' + (e2 && e2.message) + ')，本次会话禁止写盘\n'); } catch {}
      }
    }
  }
  if (!plibCache || !Array.isArray(plibCache.groups) || !Array.isArray(plibCache.prompts)) {
    plibCache = { groups: [], prompts: [], defGroupsV1: false };
  }
  seedDefaultGroups(plibCache);
  seedFactoryPrompts(plibCache);
  return plibCache;
}
let plibTimer = null;
let plibBakRotated = false;
let plibLockLogged = false;

function plibWriteNow() {
  if (!plibCache) return;
  const p = plibPath();
  if (plibReadLocked) {

    if (!plibLockLogged) { plibLockLogged = true; try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 读取失败锁定中，跳过写盘\n'); } catch {} }
    return;
  }
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });

    if (!plibBakRotated) {
      plibBakRotated = true;
      try {
        if (fs.existsSync(p) && parseLib(fs.readFileSync(p, 'utf8'))) {
          for (let i = 2; i >= 1; i--) {
            if (fs.existsSync(p + '.bak' + i)) { try { fs.copyFileSync(p + '.bak' + i, p + '.bak' + (i + 1)); } catch {} }
          }
          fs.copyFileSync(p, p + '.bak1');
        }
      } catch {}
    }
    fs.writeFileSync(p + '.tmp', JSON.stringify(plibCache, null, 2));

    for (let i = 0; ; i++) {
      try { fs.renameSync(p + '.tmp', p); break; }
      catch (e) { if (i >= 4 || !e || (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES')) throw e; syncSleep(100); }
    }
    return true;
  } catch (e) {
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 写入失败: ' + (e && e.message) + '\n'); } catch {}
  }
}
function plibSave() {
  clearTimeout(plibTimer);
  plibTimer = setTimeout(plibWriteNow, 300);
}

app.on('before-quit', () => { clearTimeout(plibTimer); plibWriteNow(); });
const attachments = require('./plib-refs');
ipcMain.handle('plib-save-current', async (_e, draft) => {
  if (!draft || typeof draft.text!=='string' || !draft.text.trim()) return {ok:false,error:'请输入提示词'};
  const refs = [...(ctx.config.gen.refs || [])];
  let files = [];
  try {
    files = await attachments.copy(refs);
    const lib = plibLoad();
    const group = lib.groups.find(g=>g.id===draft.group && g.id!=='forge') ||
      lib.groups.find(g=>g.id==='other') || lib.groups.find(g=>g.id!=='forge');
    const entry = {
      id:'p'+require('crypto').randomUUID(),
      name:String(draft.name || '').trim() || draft.text.trim().slice(0,12),
      text:draft.text,group:group?.id || 'other',fav:draft.fav===true,ts:Date.now()
    };
    if (files.length) entry.refFiles=files;
    lib.prompts.push(entry);
    if (!plibWriteNow()) {
      lib.prompts.pop();
      throw Error('提示词库无法写入，请检查文件权限或占用情况');
    }
    ctx.broadcast('plib-changed',lib);
    return {ok:true,id:entry.id,group:entry.group,label:group?.name || '其他',count:files.length,fav:entry.fav};
  } catch(error) {
    if (files.length && !plibCache?.prompts.some(p=>p.refFiles===files)) await attachments.remove(files);
    return {ok:false,error:error.message};
  }
});
ipcMain.handle('plib-use',(_e,id)=>{
  const p=plibLoad().prompts.find(item=>item.id===id);
  if (!p) return {ok:false,error:'提示词不存在'};
  try {
    const refs=attachments.paths(p);
    if (refs.some(f=>!fs.existsSync(f))) throw Error('提示词参考图缺失，请检查提示词参考图文件夹');
    ctx.promptLibFill();
    ctx.config.gen.prompt=p.text;
    if (refs.length) ctx.config.gen.refs=refs;
    ctx.armModule?.('prompt-box');
    ctx.broadcast('gen-vars',ctx.config.gen);
    ctx.saveConfig();
    return {ok:true,count:refs.length};
  } catch(error) {
    ctx.olog?.(error.message,'err');
    return {ok:false,error:error.message};
  }
});
ipcMain.handle('plib-get', () => plibLoad());

ipcMain.handle('plib-name-index', () => {
  const { prompts } = plibLoad();
  return prompts.filter(p => !p.forge && p.group !== 'forge' && !p.presetName)
    .filter(p => typeof p.name === 'string' && p.name && typeof p.text === 'string' && p.text.trim())
    .map(({id, name, fav, ts}) => ({id, name, fav, ts}));
});
ipcMain.handle('plib-set', async (_e, lib) => {
  const prev=plibLoad();
  if (!lib || !Array.isArray(lib.groups) || !Array.isArray(lib.prompts)) return prev;
  const old=new Map(prev.prompts.map(p=>[p.id,p]));
  const deleted=new Set((lib.trash || []).map(p=>p.id));
  const keep=new Set();
  for (const p of lib.prompts) {
    const before=old.get(p.id);
    if (before?.refFiles?.length) {
      p.refFiles=before.refFiles;
      for (const name of p.refFiles) keep.add(name);
    } else delete p.refFiles;
    old.delete(p.id);
  }
  const remove=new Set();
  for (const p of old.values()) {
    if (!p.refFiles?.length) continue;
    if (!deleted.has(p.id)) {
      lib.prompts.push(p);
      for(const name of p.refFiles) keep.add(name);
    } else for (const name of p.refFiles) remove.add(name);
  }
  for (const p of lib.trash || []) delete p.refFiles;
  const files=[...remove].filter(name=>!keep.has(name));
  const gone=new Set(attachments.paths({refFiles:files}));
  plibCache=lib;
  if (files.length && !plibWriteNow()) {
    plibCache=prev;
    ctx.olog?.('未能保存删除操作，提示词和参考图已保留','err');
    ctx.broadcast('plib-changed',prev);
    return prev;
  }
  if (!files.length) plibSave();
  ctx.broadcast('plib-changed',lib);
  if (files.length) {
    let changed=false;
    for (const key of ['refs','refsBackup']) {
      const refs=ctx.config.gen[key];
      if (Array.isArray(refs) && refs.some(f=>gone.has(f))) {
        ctx.config.gen[key]=refs.filter(f=>!gone.has(f));
        changed=true;
      }
    }
    if (changed) {ctx.saveConfig();ctx.broadcast('gen-vars',ctx.config.gen);}
    const failed=await attachments.remove(files);
    if (failed.length) ctx.olog?.('有 '+failed.length+' 张提示词参考图被占用，未能移除','err');
  }
  return plibCache;
});

ipcMain.handle('plib-import', async (_e, groupId) => {
  const r = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '提示词文件', extensions: ['json', 'txt'] }],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, error: '已取消' };
  const lib = plibLoad();
  let added = 0;
  for (const fp of r.filePaths) {
    try {
      const raw = fs.readFileSync(fp, 'utf8');
      if (fp.toLowerCase().endsWith('.json')) {
        const j = JSON.parse(raw);
        for (const g of (j.groups || [])) {
          if (!lib.groups.find((x) => x.id === g.id) && g.id !== 'fav') lib.groups.push({ id: g.id, name: g.name || g.id });
        }
        for (const p of (j.prompts || [])) {
          if (!p || !p.text) continue;


          if (!p.id) p.id = 'p' + Date.now() + '_imp' + added + '_' + Math.random().toString(36).slice(2, 6);
          const i = lib.prompts.findIndex((x) => x.id && x.id === p.id);
          if (i >= 0) lib.prompts[i] = p; else lib.prompts.push(p);
          added++;
        }
      } else {
        lib.prompts.push({
          id: 'p' + Date.now() + '_' + added,
          name: path.basename(fp, path.extname(fp)).slice(0, 20),
          text: raw.trim(), group: groupId || 'other', fav: false, ts: Date.now(),
        });
        added++;
      }
    } catch (e) {
      return { ok: false, error: path.basename(fp) + ' 解析失败: ' + (e && e.message) };
    }
  }
  plibSave();
  ctx.broadcast('plib-changed', lib);
  return { ok: true, added };
});


ipcMain.handle('plib-export', async () => {
  const lib = plibLoad();
  const r = await dialog.showSaveDialog({
    defaultPath: path.join(app.getPath('desktop'), '来福提示词库_' + new Date().toISOString().slice(0, 10) + '.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false, error: '已取消' };
  try {
    fs.writeFileSync(r.filePath, JSON.stringify({ groups: lib.groups, prompts: lib.prompts }, null, 2));
    return { ok: true, file: r.filePath };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});





ipcMain.handle('plib-restore-trash', () => {
  const lib = plibLoad();
  const back = lib.trash || [];
  let skipped = 0, dropped = 0;


  const keep = [];
  for (const p of back) {
    if (lib.prompts.find((x) => x.id === p.id)) continue;
    const nt = normText(p.text);
    const dupIdx = nt ? lib.prompts.filter((x) => normText(x.text) === nt) : [];
    if (dupIdx.length) {
      if (!isFactoryId(p.id)) { skipped++; keep.push(p); continue; }
      for (const x of dupIdx) if (!isFactoryId(x.id)) keep.push(Object.assign({}, x, { delTs: Date.now() }));
      lib.prompts = lib.prompts.filter((x) => normText(x.text) !== nt);
      dropped += dupIdx.length;
    }
    const q = Object.assign({}, p);
    delete q.delTs;
    if (!lib.groups.find((g) => g.id === q.group)) q.group = 'other';
    lib.prompts.push(q);
  }
  const n = back.length;
  lib.trash = keep;
  seedFactoryPrompts(lib);
  plibSave();
  ctx.broadcast('plib-changed', lib);
  if (dropped) { try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [plib] 恢复内置词条时去掉同文本副本 ' + dropped + ' 条\n'); } catch {} }
  return { ok: true, restored: n - skipped, skipped };
});

ctx.plibLoad = plibLoad;
ctx.plibSave = plibSave;
ctx.flushPlib = plibWriteNow;
