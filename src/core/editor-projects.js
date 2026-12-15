'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const valid = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);



module.exports = function archive(base, previous, filename) {
  const root = path.join(base, 'projects');
  const older = path.join(previous, 'projects');
  const hidden = path.join(base, 'imported');
  const pending = new Map();
  const folder = id => {
    if (!valid(id)) throw Error('项目编号无效');
    return path.join(root,id);
  };
  async function exists(file) {
    try { await fs.access(file); return true; }
    catch (e) { if (e.code === 'ENOENT') return false; throw e; }
  }
  const entries = async p => fs.readdir(p).catch(e => {
    if (e.code !== 'ENOENT') throw e;
    return [];
  });
  async function ids() {
    const [local, legacy, removed] = await Promise.all([root,older,hidden].map(entries));
    const skip = new Set(removed);
    return [...new Set([...local, ...legacy.filter(id=>!skip.has(id))])].filter(valid);
  }
  async function locate(id) {
    const dest = folder(id);
    if (await exists(dest) || await exists(path.join(hidden,id))) return dest;
    return path.join(older,id);
  }
  const read = async id => JSON.parse(await fs.readFile(path.join(await locate(id),filename),'utf8'));
  async function copy(id) {
    const dest=folder(id), source=await locate(id);
    if (source === dest) return;
    const dir = await fs.lstat(source);
    if (!dir.isDirectory() || dir.isSymbolicLink()) throw Error('旧工程目录无效');
    const tmp = path.join(root,'.import-'+randomUUID());
    const manifest = await fs.readFile(path.join(source,filename),'utf8');
    if (JSON.parse(manifest).id !== id) throw Error('旧工程编号不匹配');
    const files = await fs.readdir(source,{withFileTypes:true});
    await fs.mkdir(tmp,{recursive:true});
    try {
      for (const f of files) {
        if (!f.isFile() || f.name === filename || f.name.endsWith('.tmp')) continue;
        await fs.copyFile(path.join(source,f.name),path.join(tmp,f.name));
      }
      if (manifest !== await fs.readFile(path.join(source,filename),'utf8'))
        throw Error('独立版正在保存，等保存完成后再打开');
      await fs.writeFile(path.join(tmp,filename),manifest);
      await fs.rename(tmp,dest);
    } catch (e) {
      await fs.rm(tmp,{recursive:true,force:true}).catch(()=>{});
      if (e.code==='ENOSPC') throw Error('本地空间不足，未导入工程。原文件仍保留在独立版。');
      throw e;
    }
  }
  function ensure(id) {
    if (!pending.has(id)) pending.set(id,copy(id).finally(()=>pending.delete(id)));
    return pending.get(id);
  }
  async function trash(id) {
    const p=folder(id);
    await read(id);
    if (await exists(path.join(older,id))) {
      await fs.mkdir(hidden,{recursive:true});
      await fs.writeFile(path.join(hidden,id),'');
    }
    if (await exists(p)) await require('electron').shell.trashItem(p);
  }
  return {ids,ensure,folder,locate,read,trash};
};

