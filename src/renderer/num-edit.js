



(() => {
  function attach(span, opt) {
    if (!span || span.dataset.numEdit) return;
    span.dataset.numEdit = '1';
    span.style.cursor = 'text';
    const base = span.title && !/手打/.test(span.title) ? span.title + '；' : '';
    span.title = base + '点一下可以手打数值';
    span.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (span.dataset.numOpen) return;
      const parent = span.parentElement;
      if (!parent) return;
      if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
      const cur = String(span.textContent || '').trim();
      const num = parseFloat(cur.replace(/[^\d.\-]/g, ''));
      const w = Math.max(38, Math.min(70, cur.length * 8 + 16));
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.inputMode = 'decimal';
      inp.className = 'num-edit';
      inp.value = Number.isFinite(num) ? String(num) : '';
      inp.setAttribute('data-pass', '');
      inp.style.cssText = 'position:absolute;right:0;top:50%;transform:translateY(-50%);z-index:3;'
        + 'width:' + w + 'px;height:18px;padding:0 3px;text-align:center;outline:none;'
        + 'border-radius:6px;border:1px solid var(--accent-border);background:var(--inset-bg);'
        + 'color:#fff;font:inherit;line-height:16px';
      span.dataset.numOpen = '1';
      const oldVis = span.style.visibility;
      span.style.visibility = 'hidden';
      let done = false;
      const close = () => {
        span.style.visibility = oldVis || '';
        delete span.dataset.numOpen;
        inp.remove();
      };
      const apply = (commit) => {
        if (done) return;
        done = true;
        const v = parseFloat(inp.value);
        close();
        if (commit && Number.isFinite(v)) {
          try { opt.set(v); } catch (_) {}
        }
      };
      inp.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); apply(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); apply(false); }
        else if (ev.key === 'Tab') apply(true);
      });
      inp.addEventListener('blur', () => apply(true));
      parent.appendChild(inp);
      inp.focus();
      inp.select();
    });
  }

  function setByRange(span, v) {
    let box = span.parentElement, range = null, guard = 0;
    while (box && guard++ < 6) {
      range = box.querySelector('input[type="range"]');
      if (range) break;
      box = box.parentElement;
    }
    if (!range) return;
    const min = Number(range.min), max = Number(range.max);
    let n = Number(v);
    if (Number.isFinite(min) && n < min) n = min;
    if (Number.isFinite(max) && n > max) n = max;
    range.value = n;
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
  }
  window.ORANGE_NUM_EDIT = attach;
  window.ORANGE_NUM_SET = setByRange;
})();
