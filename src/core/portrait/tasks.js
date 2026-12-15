'use strict';

const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const image = /\.(?:jpe?g|png|webp|arw|cr2|cr3|nef|nrw|raf|orf|rw2|dng|pef|srw|iiq|3fr|fff|erf|kdc|dcr|mos|mef|mrw|rwl|srf|sr2)$/i;
const read = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const exists = file => fs.stat(file).then(s => s.isFile(), () => false);
const title = name => String(name || '').trim().slice(0, 120) || '未命名精修';

async function commit(file, data) {
  const temp = file + '.tmp';
  try {
    await fs.writeFile(temp, JSON.stringify(data));
    await fs.rename(temp, file);
  } finally { await fs.unlink(temp).catch(() => {}); }
}


module.exports = function portraitTasks(root) {
  let tail = Promise.resolve();
  async function run({ action, id, name, draft, cover, previews }) {
    if (action === 'list') {
      await fs.mkdir(root, { recursive: true });
      const cards = [];
      let skipped = 0;
      for (const entry of await fs.readdir(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !uuid.test(entry.name)) continue;
        try {
          const card = await read(path.join(root, entry.name, 'card.json'));
          if (card.id === entry.name && Array.isArray(card.names)) cards.push(card);
          else skipped++;
        } catch (e) { if (e.code !== 'ENOENT') skipped++; }
      }
      return { ok: true, cards: cards.sort((a, b) => b.updated - a.updated), skipped };
    }
    if (typeof id !== 'string' || !uuid.test(id)) throw Error('任务编号无效');
    const dir = path.join(root, id), index = path.join(dir, 'card.json');
    if (action === 'delete') {
      await fs.rm(dir, { recursive: true, force: true });
      return { ok: true };
    }
    if (action === 'rename') {
      const card = await read(index);
      card.name = title(name);
      await commit(index, card);
      return { ok: true, name: card.name };
    }
    if (action === 'open') {
      const card = await read(index);
      if (!uuid.test(card.version)) throw Error('任务版本无效');
      const state = await read(path.join(dir, card.version + '.json'));
      for (const it of state.items) {
        const copy = path.join(dir, it.id, path.basename(it.asset || 'preview.jpg'));
        if (it.src === 'ps') {
          if (await exists(copy)) it.previewPath = copy;
        } else if (it.asset && await exists(copy)) {
          it.path = copy;
        }
      }
      return { ok: true, draft: state };
    }
    if (action !== 'save' || !draft?.items?.length) throw Error('没有可保存的照片');
    await fs.mkdir(dir, { recursive: true });
    const ids = new Set();
    let linked = 0;
    for (const it of draft.items) {
      if (typeof it.id !== 'string' || it.id[0] !== 'q' || !uuid.test(it.id.slice(1))) throw Error('素材编号无效');
      ids.add(it.id);
      const folder = path.join(dir, it.id);
      const ps = it.src === 'ps', data = previews?.[it.id];
      const file = ps ? 'preview.jpg' : path.basename(it.path || '');
      if (!ps && (!image.test(file) || file.includes(':') || !path.isAbsolute(it.path))) throw Error('不支持的图片路径');
      const copy = path.join(folder, file);
      if (ps && !data) continue;
      if (!ps && await exists(copy)) { it.asset = file; continue; }
      if (!ps && !await exists(it.path)) { linked++; continue; }
      await fs.mkdir(folder, { recursive: true });
      const temp = copy + '.tmp';
      try {
        if (ps) {
          if (!data.startsWith('data:image/jpeg;base64,')) throw Error('预览格式无效');
          await fs.writeFile(temp, Buffer.from(data.slice(23), 'base64'));
        } else {
          await fs.copyFile(it.path, temp);
        }
        await fs.rename(temp, copy);
        it.asset = file;
      } finally { await fs.unlink(temp).catch(() => {}); }
    }
    const version = randomUUID();
    const card = { id, version, name: title(name), updated: Date.now(), image: cover,
      names: draft.items.map(it => it.name), edited: draft.items.filter(it => it.edited).length };
    await commit(path.join(dir, version + '.json'), draft);
    await commit(index, card);

    for (const f of await fs.readdir(dir, { withFileTypes: true })) {
      if (f.isFile() && f.name.endsWith('.json') && uuid.test(f.name.slice(0, -5)) && f.name !== version + '.json')
        await fs.unlink(path.join(dir, f.name)).catch(() => {});
      if (f.isDirectory() && f.name[0] === 'q' && uuid.test(f.name.slice(1)) && !ids.has(f.name))
        await fs.rm(path.join(dir, f.name), { recursive: true, force: true }).catch(() => {});
    }
    return { ok: true, linked };
  }
  return payload => {
    const next = tail.then(() => run(payload));
    tail = next.catch(() => {});
    return next;
  };
};
