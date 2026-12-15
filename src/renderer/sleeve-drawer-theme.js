(() => {
  const api = window.orange;
  let blind = false;
  function titles() { if (blind) for (const el of document.querySelectorAll('[title]:not([data-tool-tip])')) { el.dataset.title = el.title; el.removeAttribute('title'); } }
  function theme(ui, perf) {
    const root = document.documentElement;
    if (ui) {
      root.dataset.style = ui.style || 'classic';
      root.dataset.psTone = ui.psTone || 'darkest';
      for (const [key, value] of [['--accent', ui.accent], ['--mirror-tint', ui.tint], ['--ps-base', ui.psTone && ui.psBase || '#323232']]) if (value != null) root.style.setProperty(key, value);
      blind = ui.featureNotes === false;
      document.body.classList.toggle('hide-side-labels', ui.sideLabels === false);
      document.body.classList.toggle('hide-notes', blind);
      for (const el of document.querySelectorAll('[title],[data-title]')) { if (el.hasAttribute('data-tool-tip')) continue; if (blind) { if (el.title) el.dataset.title = el.title; el.removeAttribute('title'); } else if (el.dataset.title) el.title = el.dataset.title; }
    }
    if (perf) root.dataset.perf = perf.lite ? 'lite' : 'normal';
  }
  api.getConfig().then(c => theme(c.ui, c.perf)); api.onUIVars(ui => theme(ui)); api.onPerfVars(perf => theme(null, perf));
  new MutationObserver(titles).observe(document.getElementById('refsRow'), { childList: true, subtree: true });
  api.onRefsDrawerLayout(layout => {
    document.documentElement.style.setProperty('--slot-side', layout.tile + 'px');
    document.documentElement.style.setProperty('--fz', String(layout.fontScale || 1));
    document.documentElement.style.setProperty('--zi',String(1/(api.getZoomFactor()||1)));
    document.body.classList.toggle('vertical', layout.vertical); document.body.dataset.side = layout.side;
    if (layout.opening) { document.body.classList.remove('reveal'); void document.body.offsetWidth; document.body.classList.add('reveal'); }
  });
})();
