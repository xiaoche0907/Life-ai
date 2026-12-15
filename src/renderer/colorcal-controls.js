(() => {
  const $ = id => document.getElementById(id), api = window.orange;
  for (const [id, key] of [['ico', 'colorcal'], ['icoLight', 'cc-light'], ['icoChart', 'cc-chart'], ['icoLut', 'cc-lut']]) if ($(id)) $(id).innerHTML = window.ORANGE_ICONS[key];
  let chartOn = false, touched = false, rlAt = '';
  function help(id, text) {
    const button = $(id);
    button.dataset.toolTip = text;
    button.removeAttribute('title');
    button.setAttribute('aria-label', text);
  }
  help('btnLight', '轻校准 · 对照下层选区，生成色阶和曲线');
  help('btnLut', 'LUT 精修 · 按下层校色，优先采样选区');
  function sync() {
    help('chartToggle', chartOn ? '色卡已开 · 根据回图色卡自动校色' : '色卡已关 · 开启后按回图色卡校色');
    $('chartToggle').classList.toggle('on', chartOn);
    $('chartToggle').setAttribute('aria-pressed', String(chartOn));
    document.body.classList.toggle('dot-on', chartOn && rlAt !== 'chartToggle');
  }
  for (const [id, command, timeout] of [['btnLight', 'colorCalibrate', 60000], ['btnLut', 'lutCalibrate', 600000]]) {
    $(id).addEventListener('click', async () => {
      const button = $(id); if (button.classList.contains('busy')) return;
      button.classList.add('busy'); button.setAttribute('aria-busy', 'true');
      const status = $('status'); if (status) { status.textContent = ''; status.classList.remove('error'); }
      try { const r = await api.psExec(command, {}, timeout); if (r?.ok === false) throw Error(r.error || '校准未完成'); }
      catch (error) { if (status) { status.textContent = error.message; status.classList.add('error'); } api.ologWrite?.(error.message, 'err'); }
      finally { button.classList.remove('busy'); button.removeAttribute('aria-busy'); }
    });
  }
  $('chartToggle').addEventListener('click', () => { touched = true; chartOn = !chartOn; sync(); api.setConfig({ gen: { chartOn } }); });
  api.getConfig().then(cfg => { if (!touched) { chartOn = !!cfg.gen.chartOn; sync(); } });
  api.onGenVars(g => { touched = true; chartOn = !!g.chartOn; sync(); });
  if (window.ORANGE_ROLLER) window.ORANGE_ROLLER.mount($('grid3'), { onChange: (_i, el) => { rlAt = el?.id || ''; sync(); } });
})();
