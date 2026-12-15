










(function () {
  const STYLE = [
    '.rl-view { position: relative; overflow: hidden; display: none; flex: none; }',
    '.rl-track { position: absolute; left: 0; top: 0; width: 100%; display: flex; flex-direction: column; will-change: transform; }',
    '.rl-track.rl-anim { transition: transform .22s cubic-bezier(.22,.8,.3,1); }',
    '.rl-cell { flex: none; display: flex; align-items: center; justify-content: center; }',
    '.rl-ghost { pointer-events: none; }',
    'body.rl-narrow .rl-view { display: block; }',
    'body.rl-narrow .rl-src { display: none !important; }',
  ].join('\n');
  let styled = false;
  function ensureStyle() {
    if (styled) return; styled = true;
    const st = document.createElement('style'); st.textContent = STYLE; document.head.appendChild(st);
  }


  const NARROW_RATIO = 1.8;
  const byShape = (aw, ah) => ah > 0 && aw > 0 && aw / ah < NARROW_RATIO && ah / aw < NARROW_RATIO;
  const isTall = (aw, ah) => aw > 0 && ah / aw >= NARROW_RATIO;

  function mount(grid, opts) {
    ensureStyle();
    opts = opts || {};
    const narrowWhen = opts.narrowWhen || byShape;
    grid.classList.add('rl-src');
    const host = grid.parentElement;
    const view = document.createElement('div');
    view.className = 'rl-view';
    const track = document.createElement('div');
    track.className = 'rl-track';
    view.appendChild(track);
    host.insertBefore(view, grid.nextSibling);

    let items = [], n = 0;
    let head = null, tail = null;
    let idx = 0;
    let pos = 1;
    let narrow = false, side = 0, busy = false;

    const ghostOf = (el) => {
      const g = el.cloneNode(true);
      g.removeAttribute('id');
      g.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
      g.classList.add('rl-ghost');
      return g;
    };
    function refreshGhosts() {
      if (!head || !n) return;
      head.innerHTML = ''; tail.innerHTML = '';
      tail.appendChild(ghostOf(items[n - 1]));
      head.appendChild(ghostOf(items[0]));
    }
    function place(p, anim) {
      track.classList.toggle('rl-anim', !!anim);
      track.style.transform = 'translateY(' + (-p * side) + 'px)';
    }
    function sizeCells() {
      for (const x of track.children) { x.style.width = side + 'px'; x.style.height = side + 'px'; }
      for (const it of items) { it.style.width = side + 'px'; it.style.height = side + 'px'; }
    }
    function enterNarrow() {
      track.innerHTML = '';
      tail = document.createElement('div'); tail.className = 'rl-cell';
      head = document.createElement('div'); head.className = 'rl-cell';
      track.appendChild(tail);
      for (const el of items) { const c = document.createElement('div'); c.className = 'rl-cell'; c.appendChild(el); track.appendChild(c); }
      track.appendChild(head);
      refreshGhosts();
      pos = idx + 1;
    }
    function leaveNarrow() {
      for (const el of items) { el.style.width = ''; el.style.height = ''; grid.appendChild(el); }
      track.innerHTML = ''; head = tail = null;
    }
    function setNarrow(v) {
      if (v === narrow) return;
      narrow = v;
      document.body.classList.toggle('rl-narrow', narrow);
      if (narrow) enterNarrow(); else leaveNarrow();
      if (opts.onChange) opts.onChange(idx, items[idx], narrow);
    }



    function avail() {
      const cs = getComputedStyle(host);
      return [
        host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0),
        host.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0),
      ];
    }
    function measure() {
      let [aw, ah] = avail();
      const want = n >= 2 && narrowWhen(aw, ah);
      if (want !== narrow) {
        setNarrow(want);


        [aw, ah] = avail();
      }


      document.body.classList.toggle('rl-tall', !narrow && n >= 2 && isTall(aw, ah));
      if (narrow) {
        side = Math.max(1, Math.floor(Math.min(aw, ah)));
        view.style.width = side + 'px'; view.style.height = side + 'px';
        view.style.margin = 'auto';
        sizeCells();
        place(pos, false);
      }
    }

    function step(dir) {
      if (!narrow || busy || n < 2) return;
      busy = true;
      pos += dir;
      idx = (idx + dir + n) % n;
      place(pos, true);
      const settle = () => {
        track.removeEventListener('transitionend', settle);
        clearTimeout(tm);

        if (pos === 0 || pos === n + 1) { pos = idx + 1; place(pos, false); void track.offsetHeight; }
        busy = false;
        if (opts.onChange) opts.onChange(idx, items[idx], narrow);
      };
      const tm = setTimeout(settle, 320);
      track.addEventListener('transitionend', settle);
    }


    let lockUntil = 0;
    view.addEventListener('wheel', (e) => {
      if (!narrow || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation();
      const now = Date.now();
      if (now < lockUntil) return;
      lockUntil = now + 180;
      step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });


    const mo = new MutationObserver(() => { if (narrow) refreshGhosts(); });
    function observe() { mo.disconnect(); for (const it of items) mo.observe(it, { attributes: true, attributeFilter: ['class'], subtree: true }); }


    function release() {
      if (narrow) leaveNarrow();
      busy = false;
    }
    function reload() {
      const wasNarrow = narrow;
      items = [...grid.children];
      n = items.length;
      if (idx >= n) idx = 0;
      observe();
      if (wasNarrow) { narrow = false; document.body.classList.remove('rl-narrow'); }
      measure();
    }

    const ro = new ResizeObserver(() => measure());
    ro.observe(host);
    reload();

    function go(i) {
      if (!(n > 0)) return;
      idx = ((i % n) + n) % n;
      if (narrow) { pos = idx + 1; place(pos, false); busy = false; if (opts.onChange) opts.onChange(idx, items[idx], narrow); }
    }
    return { step, go, release, reload, measure, get index() { return idx; }, get narrow() { return narrow; } };
  }

  window.ORANGE_ROLLER = { mount, isTall };
})();
