







(function () {

  let PY = null;
  function dict() {
    if (PY) return PY;
    PY = new Map();
    const raw = window.ORANGE_PINYIN_RAW;
    if (!raw) return PY;
    for (const seg of raw.split('|')) {
      const i = seg.indexOf(':');
      if (i < 0) continue;
      const v = seg.slice(i + 1);
      PY.set(seg.slice(0, i), v.indexOf(',') >= 0 ? v.split(',') : v);
    }
    return PY;
  }



  const TONE = /[̀-ͯ]/g;
  function stripTone(py) {
    return py.normalize('NFD').replace(TONE, '').replace(/ü/g, 'v').replace(/ǖ|ǘ|ǚ|ǜ/g, 'v');
  }

  function fold(s) {
    return s.replace(/zh/g, 'z').replace(/ch/g, 'c').replace(/sh/g, 's');
  }



  const cache = new Map();
  function of(text) {
    const key = text || '';
    const c = cache.get(key);
    if (c) return c;
    const d = dict();
    let full = '', init = '';
    for (const ch of key) {
      if (/[一-鿿㐀-䶿]/.test(ch)) {
        const arr = d.get(ch);
        const py = arr ? stripTone(Array.isArray(arr) ? arr[0] : arr) : '';
        if (py) { full += py; init += py[0]; continue; }
      }
      const low = ch.toLowerCase();
      full += low;
      init += low;
    }
    const r = { full, init };
    if (cache.size > 4000) cache.clear();
    cache.set(key, r);
    return r;
  }









  const RANK_ORIGIN_PREFIX = 0;
  const RANK_ORIGIN_MID = 3;
  function score(name, query) {
    const n = (name || '').toLowerCase();
    const q = (query || '').trim().toLowerCase();
    if (!q) return null;


    const at = n.indexOf(q);
    if (at >= 0) return { rank: at === 0 ? RANK_ORIGIN_PREFIX : RANK_ORIGIN_MID, at };


    const { full, init } = of(name);
    const qf = fold(q);
    if (!qf) return null;
    const fF = fold(full), iF = fold(init);
    if (fF.startsWith(qf)) return { rank: 1, at: 0 };
    if (iF.startsWith(qf)) return { rank: 2, at: 0 };


    if (qf.length < 2) return null;
    const af = fF.indexOf(qf);
    if (af >= 0) return { rank: 4, at: af };
    const ai = iF.indexOf(qf);
    if (ai >= 0) return { rank: 5, at: ai };
    return null;
  }



  function rankOf(name, query) {
    const s = score(name, query);
    return s === null ? null : s.rank * 10000 + s.at;
  }


  function rank(name, query) {
    try {
      if (window.ORANGE_PINYIN_RAW) return rankOf(name, query);
    } catch (e) {}
    return plainRankOf(name, query);
  }
  function plainRankOf(name, query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return null;
    const at = (name || '').toLowerCase().indexOf(q);
    return at < 0 ? null : (at === 0 ? RANK_ORIGIN_PREFIX : RANK_ORIGIN_MID) * 10000 + at;
  }

  function searchNames(prompts, query) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return prompts.map(p => ({ p, at: rank(p.name, q) }))
      .filter(x => x.at !== null)
      .sort((a, b) => a.at - b.at || Number(!!b.p.fav) - Number(!!a.p.fav) || (b.p.ts || 0) - (a.p.ts || 0))
      .map(x => x.p);
  }

  window.ORANGE_PINYIN = { searchNames, of, score, rankOf, rank, plainRankOf, fold, stripTone };
})();
