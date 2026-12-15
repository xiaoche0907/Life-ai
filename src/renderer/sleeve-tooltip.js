(() => {


  const box = document.createElement('div'); box.id = 'sleeveTooltip'; box.setAttribute('role', 'tooltip');
  box.style.cssText = 'position:fixed;display:none;z-index:10000;pointer-events:none;padding:calc(5px * var(--tip-zi,1));border-radius:calc(5px * var(--tip-zi,1));background:var(--option-bg,#20242b);border:1px solid var(--accent-border,#555);color:var(--text,#eee);font:400 calc(11px * var(--fz,1) * var(--tip-zi,1))/1.4 "Microsoft YaHei",sans-serif;box-shadow:0 2px 7px #0005;overflow-wrap:anywhere;text-align:center;box-sizing:border-box';
  document.body.append(box);
  let timer = null, current = null;
  function remember(el) {
    if (!el?.matches?.('[data-tool-tip]')) return;
    if (el.title) { el.dataset.toolTip = el.title; el.removeAttribute('title'); }
  }
  document.querySelectorAll('[data-tool-tip]').forEach(remember);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') remember(record.target);
      else for (const node of record.addedNodes) { remember(node); node.querySelectorAll?.('[data-tool-tip]').forEach(remember); }
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
  function hide() { clearTimeout(timer); timer = null; if (current) current.removeAttribute('aria-describedby'); current = null; box.style.display = 'none'; }
  function show(el) {
    hide(); remember(el); current = el;
    timer = setTimeout(() => {
      if (current !== el || !el.isConnected || document.hidden) return;
      box.textContent = el.dataset.toolTip || el.getAttribute('aria-label') || '';
      if (!box.textContent) return;
      const label = el.querySelector('.label');
      if (label?.clientWidth && label.scrollWidth <= label.clientWidth &&
          label.textContent.trim() === box.textContent.trim()) return;
      box.style.setProperty('--tip-zi', String(1 / (window.orange.getZoomFactor() || 1)));
      box.style.width = 'max-content'; box.style.maxWidth = Math.max(24, innerWidth - 4) + 'px'; box.style.display = 'block';
      const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
      const below = r.bottom + 4, y = below + b.height <= innerHeight - 2 ? below : r.top - b.height - 4;
      box.style.left = Math.max(2, Math.min(innerWidth - b.width - 2, r.x + r.width / 2 - b.width / 2)) + 'px';
      box.style.top = Math.max(2, Math.min(innerHeight - b.height - 2, y)) + 'px';
      el.setAttribute('aria-describedby', box.id);
    }, 100);
  }
  document.addEventListener('pointerover', e => { const el = e.target.closest('[data-tool-tip]'); if (el && el !== current) show(el); });
  document.addEventListener('pointerout', e => { if (current && !current.contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', e => { const el = e.target.closest('[data-tool-tip]'); if (el) show(el); });
  document.addEventListener('focusout', hide); document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, true); document.addEventListener('visibilitychange', hide);
  window.addEventListener('blur', hide); window.addEventListener('resize', hide);
})();
