







const { isImageModel, isChatModel } = require('./model-kind');

const VIDEO_RE = /video|seedance|minimax|\bveo\b|sora|kling|hailuo/i;

const kindByName = (it) => (VIDEO_RE.test(it.id) ? 'video' : isImageModel(it.id) ? 'image' : isChatModel(it.id) ? 'chat' : '');


const VOLC_KIND = { ImageGeneration: 'image', VideoGeneration: 'video', LLM: 'chat', VLM: 'chat' };

function volcName(id, chat) {
  if (!/^doubao-/i.test(id)) return id;
  const p = id.replace(/^doubao-/i, '').replace(/-\d{6,8}$/, '').split('-').filter(Boolean), out = [];
  for (const s of p) { if (/^\d+$/.test(s) && out.length && /^\d+$/.test(out[out.length - 1])) out[out.length - 1] += '.' + s; else out.push(/^\d/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1)); }
  return (chat ? '豆包 ' : '') + out.join(' ');
}


const SYNC = {
  grs: { path: '/v1/models', tpl: { sizes: ['1K', '2K', '4K'], def: '1K', suffix: false, api: 'grs' } },
  agnes: { path: '/v1/models', tpl: { sizes: ['1K', '2K', '3K', '4K'], def: '2K', suffix: false, api: 'agnes' } },


  volc: { path: '/api/v3/models', tpl: { sizes: ['1K', '2K', '4K'], def: '2K', suffix: false, api: 'volc', px: [3686400, 4624220], maxRefs: 10 },
    kind: (it) => VOLC_KIND[it.domain] || '', skipNew: (it) => it.status === 'Retiring',
    imageName: (id) => volcName(id, false), chatName: (id) => volcName(id, true) },
};

const clone = (o) => JSON.parse(JSON.stringify(o || {}));
const toks = (id) => String(id).toLowerCase().split(/[-_.]/).filter(Boolean);

function siblingOf(id, table) {
  const a = toks(id); let best = null, score = 0;
  for (const k of Object.keys(table || {})) {
    const m = table[k]; if (!m || m.video) continue;
    const b = toks(k); let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++;
    if (n < 2) continue;

    const la = a[a.length - 1], lb = b[b.length - 1], ver = /^\d+$/.test(la) && /^\d+$/.test(lb) ? 1.5 : 0;
    const s = n * 2 + (la === lb ? 3 : 0) + ver - Math.abs(a.length - b.length) * .5;
    if (s > score) { score = s; best = k; }
  }
  return best;
}

function sizeHint(id) { const m = /(?:^|[-_])([1234])k(?:[-_]|$)/i.exec(String(id)); return m ? m[1] + 'K' : ''; }

function prettyName(id) {
  const p = String(id).split('-').filter(Boolean); if (!p.length) return String(id);
  const cap = (s) => (/^\d/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));
  if (/^gpt$/i.test(p[0])) return 'GPT' + (p[1] ? '-' + p[1] : '') + (p.length > 2 ? ' ' + p.slice(2).map(cap).join(' ') : '');
  return p.map(cap).join(' ');
}

function items(list) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const id = String((typeof x === 'string' ? x : x && (x.id || x.name)) || '').replace(/^models\//, '').trim(); if (!id || seen.has(id)) continue; seen.add(id);
    out.push({ id, domain: x && typeof x === 'object' ? String(x.domain || '') : '', status: x && typeof x === 'object' ? String(x.status || '') : '' });
  }
  return out;
}



function overlay(base, list, prov) {
  const cfg = SYNC[prov], src = { models: clone(base && base.models), chatModels: clone(base && base.chatModels) };
  const out = { ok: false, why: '', models: src.models, chatModels: src.chatModels, added: { image: [], chat: [] }, gone: { image: [], chat: [] }, retiring: [], videoNew: [] };
  if (!cfg) { out.why = '这个渠道的模型表是手工维护的'; return out; }
  const live = items(list), byId = new Map(live.map((it) => [it.id, it])), kind = cfg.kind || kindByName;


  const known = Object.keys(src.models).filter((k) => !src.models[k].video).concat(Object.keys(src.chatModels)), hit = known.filter((k) => byId.has(k)).length;
  if (live.length < 3 || hit < Math.max(2, Math.ceil(known.length * .3))) { out.why = '渠道回的清单和软件里的表对不上（' + live.length + ' 个里只认得 ' + hit + ' 个），这次没有用它'; return out; }
  const names = new Set(Object.keys(src.models).map((k) => src.models[k].name).concat(Object.keys(src.chatModels).map((k) => src.chatModels[k].name)));
  const uniq = (name, id) => { if (!names.has(name)) { names.add(name); return name; } const v = (/-(\d{6,8})$/.exec(id) || [])[1], n2 = v ? name + '（' + v + '）' : id; names.add(n2); return n2; };
  const retire = (m, id) => { const it = byId.get(id); if (it && it.status === 'Retiring') { m.retiring = true; out.retiring.push(id); } };

  for (const k of Object.keys(src.models)) { const m = src.models[k]; if (!m.video && !byId.has(k)) { m.gone = true; out.gone.image.push(k); } else retire(m, k); }
  for (const it of live) {
    const id = it.id, kd = kind(it); if (src.models[id]) continue;
    if (kd === 'video') { if (!(cfg.skipNew && cfg.skipNew(it))) out.videoNew.push(id); continue; }
    if (kd !== 'image' || (cfg.skipNew && cfg.skipNew(it))) continue;
    const sib = siblingOf(id, base.models), from = sib ? clone(base.models[sib]) : clone(cfg.tpl), hint = sizeHint(id);
    const m = { name: uniq(cfg.imageName ? cfg.imageName(id) : id, id), sizes: from.sizes, def: from.def, suffix: !!from.suffix, prices: {}, noPrice: true, isNew: true };
    if (from.api) m.api = from.api; if (from.px) m.px = from.px; if (from.maxRefs) m.maxRefs = from.maxRefs; if (from.seq) m.seq = from.seq;
    if (hint) { m.sizes = [hint]; m.def = hint; }
    if (!sib) m.untested = true; else m.like = sib;
    src.models[id] = m; out.added.image.push(id);
  }

  for (const k of Object.keys(src.chatModels)) { if (!byId.has(k)) { src.chatModels[k].gone = true; out.gone.chat.push(k); } else retire(src.chatModels[k], k); }
  if (Object.keys(src.chatModels).length) for (const it of live) {
    const id = it.id; if (src.chatModels[id] || kind(it) !== 'chat' || (cfg.skipNew && cfg.skipNew(it))) continue;
    src.chatModels[id] = { name: uniq(cfg.chatName ? cfg.chatName(id) : prettyName(id), id), isNew: true }; out.added.chat.push(id);
  }
  out.ok = true; return out;
}

function summary(label, r) {
  if (!r || !r.ok) return '';
  const add = r.added.image.concat(r.added.chat), gone = r.gone.image.concat(r.gone.chat), cut = (a) => a.slice(0, 6).join('、') + (a.length > 6 ? ' 等 ' + a.length + ' 个' : '');
  if (!add.length && !gone.length && !r.videoNew.length) return '';
  return label + ' 的模型表跟着渠道更新了：' + [add.length ? '新上 ' + cut(add) : '', gone.length ? '下架 ' + cut(gone) : '', r.videoNew.length ? '另有新的视频模型 ' + cut(r.videoNew) + '（视频的时长、画幅规则拉不到，要等软件更新才能用）' : ''].filter(Boolean).join('；');
}

module.exports = { SYNC, overlay, items, siblingOf, sizeHint, prettyName, volcName, summary, VIDEO_RE };
