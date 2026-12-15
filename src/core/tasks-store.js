













'use strict';
const fs = require('fs');
const path = require('path');

function create(root) {
  const IDX = () => path.join(root, 'index.json');
  let idx = null;
  const cache = new Map();

  const pad = (n) => String(n).padStart(2, '0');
  const newId = (t) => {
    const d = new Date(t);
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '-' + Math.random().toString(36).slice(2, 6);
  };
  const relOf = (id, t) => {
    const d = new Date(t);
    return path.join(String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate()), '任务-' + id + '.jsonl');
  };
  function saveIdx() {
    try {
      fs.mkdirSync(root, { recursive: true });
      const tmp = IDX() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(idx, null, 1));
      fs.renameSync(tmp, IDX());
    } catch (e) {}
  }

  function rebuild() {
    const tasks = [];
    const walk = (dir, depth) => {
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (depth < 3 && e.name !== '回收站') walk(p, depth + 1); continue; }
        const m = /^任务-(.+)\.jsonl$/.exec(e.name);
        if (!m) continue;
        const t = parse(p);
        if (!t) continue;
        let st = null; try { st = fs.statSync(p); } catch (e2) {}
        tasks.push({ id: t.meta.id || m[1], file: path.relative(root, p), title: t.meta.title || '新任务', pinned: !!t.meta.pinned, created: t.meta.created || (st ? st.birthtimeMs : 0), updated: st ? st.mtimeMs : 0, n: t.msgs.length });
      }
    };
    walk(root, 0);
    tasks.sort((a, b) => b.updated - a.updated);
    idx = { cur: (idx && idx.cur && tasks.some((x) => x.id === idx.cur)) ? idx.cur : (tasks[0] ? tasks[0].id : ''), tasks };
    saveIdx();
  }
  function loadIdx() {
    if (idx) return idx;
    try {
      const j = JSON.parse(fs.readFileSync(IDX(), 'utf8'));
      if (j && Array.isArray(j.tasks)) {
        idx = { cur: String(j.cur || ''), tasks: j.tasks.filter((t) => t && t.id && t.file) };

        if (idx.tasks.every((t) => fs.existsSync(path.join(root, t.file)))) return idx;
      }
    } catch (e) {}
    rebuild();
    return idx;
  }

  function parse(file) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
    const out = { meta: {}, msgs: [], steps: [], summary: null };
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      let r; try { r = JSON.parse(line); } catch (e) { continue; }
      if (!r || typeof r !== 'object') continue;
      if (r.type === 'meta') out.meta = r;
      else if (r.type === 'title') out.meta.title = r.title;
      else if (r.type === 'pin') out.meta.pinned = !!r.pinned;
      else if (r.type === 'msg') out.msgs.push({ role: r.role === 'user' ? 'user' : 'assistant', content: String(r.content || ''), ts: r.ts || 0, img: r.img || undefined, imgs: Array.isArray(r.imgs) ? r.imgs : undefined, id: r.id || undefined, usage: (r.usage && typeof r.usage === 'object') ? r.usage : undefined });
      else if (r.type === 'step') out.steps.push({ text: String(r.text || ''), ts: r.ts || 0, at: out.msgs.length });
      else if (r.type === 'summary') out.summary = { text: String(r.text || ''), upto: Number(r.upto) || 0, ts: r.ts || 0 };
    }
    return out;
  }
  const entry = (id) => loadIdx().tasks.find((t) => t.id === id) || null;
  function get(id) {
    if (cache.has(id)) return cache.get(id);
    const e = entry(id);
    if (!e) return null;
    const t = parse(path.join(root, e.file)) || { meta: { id, title: e.title }, msgs: [], steps: [], summary: null };
    cache.set(id, t);
    return t;
  }
  function append(id, rec) {
    const e = entry(id);
    if (!e) return false;
    const file = path.join(root, e.file);
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, JSON.stringify(rec) + '\n'); } catch (err) { return false; }
    e.updated = Date.now();
    const t = cache.get(id);
    if (t) {
      if (rec.type === 'msg') t.msgs.push({ role: rec.role === 'user' ? 'user' : 'assistant', content: String(rec.content || ''), ts: rec.ts || 0, img: rec.img || undefined, imgs: Array.isArray(rec.imgs) ? rec.imgs : undefined, id: rec.id || undefined, usage: (rec.usage && typeof rec.usage === 'object') ? rec.usage : undefined });
      else if (rec.type === 'step') t.steps.push({ text: rec.text, ts: rec.ts, at: t.msgs.length });
      else if (rec.type === 'summary') t.summary = { text: rec.text, upto: rec.upto, ts: rec.ts };
      else if (rec.type === 'title') t.meta.title = rec.title;
      else if (rec.type === 'pin') t.meta.pinned = !!rec.pinned;
    }
    if (rec.type === 'msg') e.n = (e.n || 0) + 1;
    if (rec.type === 'title') e.title = rec.title;
    if (rec.type === 'pin') e.pinned = !!rec.pinned;

    idx.tasks.sort((a, b) => b.updated - a.updated);
    saveIdx();
    return true;
  }

  const api = {
    root,
    list() { return loadIdx().tasks.map((t) => ({ id: t.id, title: t.title, pinned: !!t.pinned, created: t.created, updated: t.updated, n: t.n || 0 })).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated); },
    cur() {
      const i = loadIdx();
      if (i.cur && entry(i.cur)) return i.cur;
      return api.create().id;
    },
    setCur(id) { if (!entry(id)) return false; loadIdx().cur = id; saveIdx(); return true; },
    create(title, now) {
      loadIdx();
      const t = now || Date.now();
      const id = newId(t);
      const file = relOf(id, t);
      const meta = { type: 'meta', id, title: title || '新任务', created: t };
      try { fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true }); fs.writeFileSync(path.join(root, file), JSON.stringify(meta) + '\n'); } catch (e) { return { ok: false, error: e.message }; }
      idx.tasks.unshift({ id, file, title: meta.title, created: t, updated: t, n: 0 });
      idx.cur = id;
      cache.set(id, { meta, msgs: [], steps: [], summary: null });
      saveIdx();
      return { ok: true, id };
    },
    get(id) { return get(id || api.cur()); },
    msgs(id) { const t = get(id || api.cur()); return t ? t.msgs : []; },
    addMsg(id, m) { return append(id || api.cur(), Object.assign({ type: 'msg' }, m, { ts: m.ts || Date.now() })); },
    addStep(id, text) { return append(id || api.cur(), { type: 'step', text: String(text || ''), ts: Date.now() }); },
    setSummary(id, text, upto) { return append(id || api.cur(), { type: 'summary', text: String(text || ''), upto: upto | 0, ts: Date.now() }); },
    rename(id, title) { title = String(title || '').trim().slice(0, 60); if (!title) return false; return append(id, { type: 'title', title }); },
    pin(id, pinned) { return append(id, { type: 'pin', pinned: !!pinned }); },

    remove(id) {
      const e = entry(id);
      if (!e) return false;
      const src = path.join(root, e.file), dst = path.join(root, '回收站', path.basename(e.file));
      try { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.renameSync(src, dst); } catch (err) { return false; }
      idx.tasks = idx.tasks.filter((t) => t.id !== id);
      cache.delete(id);
      if (idx.cur === id) idx.cur = idx.tasks[0] ? idx.tasks[0].id : '';
      saveIdx();
      return true;
    },

    migrateLegacy(file) {
      let arr = null;
      try { arr = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return 0; }
      if (!Array.isArray(arr) || !arr.length) return 0;
      const first = arr.find((m) => m && m.ts) || {};
      const r = api.create('旧对话（' + arr.length + ' 条）', first.ts || Date.now());
      if (!r.ok) return 0;
      for (const m of arr) if (m && m.content != null) append(r.id, { type: 'msg', role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content), ts: m.ts || 0, img: m.img || undefined, id: m.id || undefined });
      try { fs.renameSync(file, file + '.已导入任务-' + Date.now()); } catch (e) {}
      return arr.length;
    },
    _reset() { idx = null; cache.clear(); },
  };
  return api;
}



function contextOf(t, memChars, opts) {
  const keepFull = (opts && opts.keepFull) || 2, oldMax = (opts && opts.oldMax) || 1500;
  const msgs = (t && t.msgs) || [];
  const sum = t && t.summary;
  const from = sum ? Math.min(sum.upto, msgs.length) : 0;
  const tail = msgs.slice(from);
  let items = tail.map((m, i, arr) => {
    let c = String(m.content || '');
    if (i < arr.length - keepFull && c.length > oldMax) c = c.slice(0, oldMax) + '…（较早的长消息已截短）';
    return { role: m.role, content: c, img: m.img, imgs: m.imgs };
  });
  const sumText = sum && sum.text ? '【前面对话的摘要】\n' + sum.text : '';
  let total = sumText.length + items.reduce((s, x) => s + x.content.length, 0);
  const rawTotal = total;
  while (items.length > keepFull && total > memChars) total -= items.shift().content.length;
  if (sumText) items = [{ role: 'user', content: sumText }, { role: 'assistant', content: '好的，我记住了前面的内容。' }].concat(items);
  while (items.length && items[0].role !== 'user') items.shift();
  return { items, over: rawTotal > memChars, tailN: tail.length, from };
}

module.exports = { create, contextOf };
