

window.mountPromptSuggestions = function (ta, list, apply) {
  let index, pending, query = '', composing = false, pasting = false;
  let timer, revision = 0, matches = [];
  function hide() {
    clearTimeout(timer);
    query = '';
    matches = [];
    highlight(null);
    list.hidden = true;
    list.replaceChildren();
  }
  function load() {
    if (!pending) {
      const version = revision;
      pending = window.orange.plibNameIndex().then(rows => {
        if (version === revision) index = rows;
      }).catch(() => {
        if (version === revision) pending = null;
      });
    }
    return pending;
  }
  function show() {
    if (!query || composing || ta.value.trim() !== query || !index) return;
    highlight(null);
    matches = window.ORANGE_PINYIN.searchNames(index, query);
    if (!matches.length) { list.hidden = true; list.replaceChildren(); return; }
    list.replaceChildren();
    more();
    list.hidden = false;
    list.scrollTop = 0;
  }
  function row(p) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = p.id;
    const label = document.createElement('span');
    const at = p.name.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) label.textContent = p.name;
    else {
      const mark = document.createElement('mark');
      mark.textContent = p.name.slice(at, at + query.length);
      label.append(p.name.slice(0,at), mark, p.name.slice(at + query.length));
    }
    b.append(label);
    return b;
  }
  function more() {
    const start = list.childElementCount;
    list.append(...matches.slice(start, start + 30).map(row));
  }
  let active, keyboard = false;
  function highlight(b, fromKeys = false) {
    keyboard = fromKeys;
    if (b === active) return;
    active?.classList.remove('active');
    active = b;
    b?.classList.add('active');
  }
  list.addEventListener('pointermove', e => highlight(e.target.closest('button')));
  list.addEventListener('pointerleave', () => highlight(null));
  ta.addEventListener('keydown', e => {
    if (list.hidden || e.isComposing || composing || e.keyCode === 229 ||
        e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const down = e.key === 'ArrowDown';
      if (down && active === list.lastElementChild) more();
      const target = down ? active?.nextElementSibling : active?.previousElementSibling;
      highlight(target || (down ? list.firstElementChild : list.lastElementChild), true);
      active?.scrollIntoView({block:'nearest'});
    } else if (e.key === 'Enter' && keyboard && active) {
      e.preventDefault();
      active.click();
    }
  });
  list.addEventListener('scroll', () => {
    if (list.childElementCount < matches.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 40) more();
  });
  function update() {
    clearTimeout(timer);
    const text = ta.value.trim();
    if (!text || /[\r\n]/.test(text)) return hide();
    if (!index) hide();
    query = text;
    if (index) return show();
    timer = setTimeout(async () => {
      await load();
      if (query === text) show();
    }, 30);
  }
  ta.addEventListener('focus', load);
  ta.addEventListener('compositionstart', () => { composing = true; hide(); });
  ta.addEventListener('compositionend', () => { composing = false; if (!pasting) update(); });
  ta.addEventListener('paste', () => {
    pasting = true;
    hide();
    setTimeout(() => { pasting = false; }, 0);
  });
  ta.addEventListener('input', e => {
    if (pasting || composing || e.isComposing || /Paste|Drop|Replacement|^history/.test(e.inputType || '')) return hide();
    update();
  });
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !query || query !== ta.value.trim()) return;
    hide();
    apply(b.dataset.id);
  });
  for (const node of [ta, list]) {
    node.addEventListener('focusout', e => {
      if (e.relatedTarget !== ta && !list.contains(e.relatedTarget)) hide();
    });
    node.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.isComposing && !list.hidden) { hide(); ta.focus(); }
    });
  }
  window.orange.onPlibChanged(() => {
    revision++;
    index = pending = null;
    if (query) update();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  return { hide };
};
