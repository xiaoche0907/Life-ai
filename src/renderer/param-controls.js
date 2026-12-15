



(function () {
  const RE_PARAM = /@param:([^"\s:]+?)"\s*:\s*("[^"]*"|[-\d.]+)/g;
  const RE_BLANK = /【填空:([^=】]+?)(?:=([^】]*))?】/g;


  function parse(text) {
    const meta = {};
    let m;
    RE_PARAM.lastIndex = 0;
    while ((m = RE_PARAM.exec(text))) {
      const name = m[1], val = m[2];
      const mm = name.match(/^(.*)_(label|desc|note|range)$/);
      if (mm && val[0] === '"') (meta[mm[1]] = meta[mm[1]] || {})[mm[2]] = val.slice(1, -1);
    }
    const sliders = [], seen = new Set();
    RE_PARAM.lastIndex = 0;
    while ((m = RE_PARAM.exec(text))) {
      const name = m[1], val = m[2];
      if (/_(label|desc|note|range)$/.test(name)) continue;
      if (val[0] === '"') continue;
      if (seen.has(name)) continue;
      seen.add(name);
      sliders.push({
        name,
        label: (meta[name] && meta[name].label) || name,
        desc: (meta[name] && meta[name].desc) || '',
        def: Math.max(0, Math.min(1, parseFloat(val) || 0)),
      });
    }
    const blanks = [], bseen = new Set();
    RE_BLANK.lastIndex = 0;
    while ((m = RE_BLANK.exec(text))) {
      if (bseen.has(m[1])) continue;
      bseen.add(m[1]);
      blanks.push({ name: m[1], def: m[2] || '' });
    }
    return { sliders, blanks };
  }


  function signature(text) {
    const { sliders, blanks } = parse(text || '');
    return sliders.map((s) => 's:' + s.name + ':' + s.def).join('|')
      + '#' + blanks.map((b) => 'b:' + b.name + ':' + b.def).join('|');
  }




  function keysOf(text) {
    const { sliders, blanks } = parse(text || '');
    if (!sliders.length && !blanks.length) return '';
    return sliders.map((s) => 's:' + s.name).concat(blanks.map((b) => 'b:' + b.name)).sort().join('|');
  }









  function memory(sync) {
    let active;
    const empty = () => ({ params: {}, blanks: {} });
    function accept(record, snapshot) {
      if (record !== active) return;
      if (snapshot?.keys === record.keys && snapshot.revision >= record.revision) {
        record.revision = snapshot.revision;
        record.saved = snapshot.ctl;
      }
      record.ctl.params = { ...record.saved.params };
      record.ctl.blanks = { ...record.saved.blanks };
      for (const edit of record.pending.values()) record.ctl[edit.group][edit.name] = edit.value;
      sync(record.ctl);
    }
    window.orange.onPromptCtlChanged(snapshot => {
      if (active && snapshot.keys === active.keys) accept(active, snapshot);
    });
    return {
      select(text) {
        const keys = keysOf(text);
        if (active && active.keys === keys) { active.text = text; return active.ctl; }
        const record = { keys, text, ctl: empty(), saved: empty(), revision: -1, pending: new Map() };
        active = record;
        if (keys) window.orange.promptCtl('read', { text }).then(s => accept(record, s)).catch(console.error);
        return record.ctl;
      },
      edit(group, name, value) {
        const record = active;
        if (!record?.keys) return;
        const id = group + ':' + name, edit = { group, name, value };
        record.pending.set(id, edit);
        const finish = snapshot => {
          if (record.pending.get(id) === edit) record.pending.delete(id);
          accept(record, snapshot);
        };
        edit.write = window.orange.promptCtl('patch', { text: record.text, ctl: { [group]: { [name]: value } } })
          .then(finish, error => { console.error(error); finish(); });
      },
      settled() { return Promise.all(Array.from(active?.pending.values() || [], edit => edit.write)); },
      reset() {
        if (active?.keys) return window.orange.promptCtl('reset', { text: active.text });
      },
      get pending() { return !!active?.pending.size; }
    };
  }

  const MIN_COL_W = 100;
  const COL_GAP = 6;
  function colsFor(width, portrait, maxCols) {
    const hi = Math.max(1, Math.min(3, maxCols || 3));
    if (portrait) return 1;
    const usable = Math.max(0, Number(width) || 0) + COL_GAP;
    const n = Math.floor(usable / (MIN_COL_W + COL_GAP));
    return Math.max(1, Math.min(hi, n));
  }
  function applyCols(c, n) {
    if (c._pcCols === n) return;
    c._pcCols = n;
    c.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    c.classList.toggle('pc-one', n === 1);
  }
  function watchCols(c) {
    const sync = () => applyCols(c, colsFor(c.clientWidth, window.innerHeight > window.innerWidth, c._pcMaxCols));

    if (!c._pcRO && window.ResizeObserver) {
      c._pcRO = new ResizeObserver(() => {
        if (!c.isConnected) {
          try { c._pcRO.disconnect(); } catch (e) {}
          c._pcRO = null;
          if (c._pcWinSync) window.removeEventListener('resize', c._pcWinSync);
          return;
        }
        sync();
      });
      try { c._pcRO.observe(c); } catch (e) {}
    }
    if (!c._pcWinSync) {
      c._pcWinSync = sync;
      window.addEventListener('resize', c._pcWinSync);
    }
    sync();
  }


  let styleDone = false;
  function ensureStyle() {
    if (styleDone) return;
    styleDone = true;
    const st = document.createElement('style');
    st.textContent = [

      '.pc-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }',
      '.pc-row { display: flex; flex-direction: column; gap: 3px; padding: 6px 9px; min-width: 0;',
      '  border-radius: 11px; background: var(--inset-bg); border: 1px solid var(--inset-border); }',
      '.pc-row.pc-wide { grid-column: 1 / -1; }',

      '.pc-grid.pc-one .pc-row { padding: 8px 11px; }',
      '.pc-grid.pc-one input[type="range"] { height: 22px; }',
      '.pc-grid.pc-one .pc-name { font-size: 11.5px; }',
      '.pc-grid.pc-one .pc-val { min-width: 38px; font-size: 11px; }',
      '.pc-name { font-size: 10.5px; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      '.pc-line { display: flex; align-items: center; gap: 6px; }',
      '.pc-line input[type="range"] { flex: 1; min-width: 0; height: 14px; }',
      '.pc-val { min-width: 30px; text-align: right; font-size: 10px; color: var(--accent-text); font-variant-numeric: tabular-nums; }',
      '.pc-row input[type="text"] { width: 100%; height: 26px; padding: 0 9px; border-radius: 8px;',
      '  border: 1px solid var(--inset-border); background: rgba(0,0,0,0.22); color: var(--text);',
      '  font-size: 11px; outline: none; user-select: text; }',
      '.pc-row input[type="text"]:focus { border-color: var(--accent-border); }',
    ].join('\n');
    document.head.appendChild(st);
  }



  function render(container, text, ctl, onChange, opts) {
    ensureStyle();
    if (!ctl.params) ctl.params = {};
    if (!ctl.blanks) ctl.blanks = {};
    const { sliders, blanks } = parse(text || '');
    container.innerHTML = '';
    const refreshers = [];


    container.classList.add('pc-grid');
    container.style.display = 'grid';
    container.style.gridAutoRows = 'min-content';
    container.style.gap = COL_GAP + 'px';
    container._pcCols = null;
    container._pcMaxCols = (opts && opts.maxCols) || 3;

    for (const s of sliders) {
      const cur = (ctl.params[s.name] != null) ? ctl.params[s.name] : s.def;
      const row = document.createElement('div');
      row.className = 'pc-row';
      const name = document.createElement('div');
      name.className = 'pc-name';
      name.textContent = s.label;
      if (s.desc) name.title = s.desc;
      const line = document.createElement('div');
      line.className = 'pc-line';
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = '0'; inp.max = '1'; inp.step = '0.01'; inp.value = cur;
      const pv = document.createElement('span');
      pv.className = 'pc-val'; pv.textContent = Number(cur).toFixed(2);
      refreshers.push(() => {
        const value = ctl.params[s.name] ?? s.def;
        if (Number(inp.value) !== value) inp.value = value;
        pv.textContent = Number(value).toFixed(2);
      });
      inp.addEventListener('input', () => {
        ctl.params[s.name] = Number(inp.value);
        pv.textContent = Number(inp.value).toFixed(2);
        onChange('params', s.name, Number(inp.value));
      });

      inp.addEventListener('wheel', (e) => {
        e.preventDefault();
        const nv = Math.max(0, Math.min(1, Number(inp.value) + (e.deltaY > 0 ? -0.01 : 0.01)));
        inp.value = nv;
        ctl.params[s.name] = nv;
        pv.textContent = nv.toFixed(2);
        onChange('params', s.name, Number(inp.value));
      });
      line.appendChild(inp); line.appendChild(pv);
      row.appendChild(name); row.appendChild(line);
      container.appendChild(row);
    }

    for (const b of blanks) {
      const row = document.createElement('div');
      row.className = 'pc-row pc-wide';
      const name = document.createElement('div');
      name.className = 'pc-name';
      name.textContent = b.name;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = (ctl.blanks[b.name] != null) ? ctl.blanks[b.name] : b.def;
      inp.placeholder = b.def || '留空=空字符串注入';
      inp.title = '同名填空全篇共用这一个框（填一次全部注入）';
      refreshers.push(() => {
        const value = ctl.blanks[b.name] ?? b.def;
        if (inp.value !== value) inp.value = value;
      });
      inp.addEventListener('input', () => {
        ctl.blanks[b.name] = inp.value;
        onChange('blanks', b.name, inp.value);
      });
      row.appendChild(name); row.appendChild(inp);
      container.appendChild(row);
    }

    watchCols(container);
    return { count: sliders.length + blanks.length, sync: () => refreshers.forEach(fn => fn()) };
  }

  window.ORANGE_PARAM_CTL = { parse, render, signature, keysOf, memory };
})();
