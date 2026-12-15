(() => {

  const $ = (id) => document.getElementById(id);
  const S24 = (p) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  if ($('ico')) $('ico').innerHTML = window.ORANGE_ICONS.anti;

  const SHIELD = '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>';
  const HALF = '<path d="M12 2.3C10.4 3.7 7.2 5 5 5a1 1 0 0 0-1 1v7c0 5 3.5 7.5 7.67 8.94l.33.06z" fill="currentColor" stroke="none" opacity="0.45"/>';
  const FLIP = '<line x1="12" y1="8" x2="12" y2="16"/><polyline points="9.9 10.1 12 8 14.1 10.1"/><polyline points="9.9 13.9 12 16 14.1 13.9"/>';
  $('ico1').innerHTML = S24(SHIELD + FLIP);
  $('ico2').innerHTML = S24(SHIELD + HALF);
  $('ico3').innerHTML = S24(SHIELD + HALF + FLIP);


  let antiMode = 0, rlMode = 0, touched = false;
  function syncDot() { document.body.classList.toggle('dot-on', !!antiMode && rlMode !== antiMode); }
  function sync() {
    document.querySelectorAll('[data-mode]').forEach((b) => {
      const on = Number(b.dataset.mode) === antiMode;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      let ring = b.querySelector('.ref-pulse-ring');
      if (on && !ring) { ring = document.createElement('span'); ring.className = 'ref-pulse-ring'; b.append(ring); }
      else if (!on) ring?.remove();
    });
    syncDot();
  }
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      touched = true;
      const m = Number(b.dataset.mode);
      antiMode = (antiMode === m) ? 0 : m;
      sync();
      window.orange.setConfig({ gen: { antiMode } });
    });
  });

  (async () => {
    let cfg = null;
    try { cfg = await window.orange.getConfig(); } catch (e) { return; }

    if (touched) return;
    antiMode = Number(cfg.gen.antiMode) || 0;
    sync();
  })();

  if (window.ORANGE_ROLLER) window.ORANGE_ROLLER.mount(document.getElementById('grid3'), { onChange: (i, el, narrow) => { rlMode = narrow && el ? Number(el.dataset.mode) : 0; syncDot(); } });
  window.orange.onGenVars(g => { touched = true; antiMode = Number(g.antiMode) || 0; sync(); });
  document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('reference-paused', document.hidden));

})();
