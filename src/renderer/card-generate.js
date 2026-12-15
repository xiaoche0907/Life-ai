(() => {
  const id = location.pathname.split('/').pop().replace('.html', '');
  if (!['prompt-box', 'fxcombo', 'fx', 'composite', 'relight'].includes(id)) return;
  const root = document.getElementById('card');
  const shared = window.parent !== window && window.parent.document.body.dataset.generationGroup === 'fxcombo';
  const settingsHost = shared ? window.parent : window;
  window.getCardGenerationConfig = async () => {
    const toolbar = settingsHost.document.getElementById('genBar')?.contentWindow.cardOrange;
    if (!toolbar) throw new Error('生成设置正在加载，请稍后重试');
    return toolbar.getConfig();
  };
  const css = document.createElement('style');
  css.textContent = '.card-gen-settings{flex:none;margin:6px 14px;display:flex;min-width:0}.card-gen-settings iframe{position:static!important;display:block!important;width:100%;height:26px;border:0;background:transparent}.card-gen-foot{flex:none;display:flex;align-items:center;gap:7px;padding:6px 18px 12px}.card-gen-foot #genStatus{flex:1;min-width:0;font-size:10px;color:var(--text-dim)}.card-generate{flex:none;border:1px solid var(--accent-border);background:var(--accent-soft);color:var(--accent-text);border-radius:50%;width:30px;height:30px;padding:0;display:flex;align-items:center;justify-content:center;gap:5px;font:600 12px "Microsoft YaHei";cursor:pointer;margin-left:auto;overflow:hidden}.card-generate svg{width:14px;height:14px;flex:none}.card-generate .gtxt:empty{display:none}.card-generate.has-txt{width:auto;border-radius:15px;padding:0 12px}.card-generate:hover{background:var(--btn-bg-hover)}.card-generate:disabled{opacity:.55;cursor:wait}#card>#genModels.show{display:block;position:absolute;z-index:200;left:12px;right:12px;top:var(--gen-menu-top,60px);max-height:200px;overflow:auto;border-radius:9px;background:var(--option-bg);box-shadow:0 4px 12px #0006}#genModels{display:none}#genModels .mi{padding:6px 10px;cursor:pointer;font-size:12px;overflow-wrap:anywhere}#genModels .mi:hover{background:var(--accent-soft)}';
  document.head.append(css);
  const I_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 5.4v13.2L19 12z" fill="currentColor"/></svg>';
  if (id !== 'prompt-box' && !shared) {
    const bar = document.createElement('div'); bar.className = 'card-gen-settings'; bar.dataset.pass = '';
    const frame = document.createElement('iframe'); frame.id = 'genBar'; frame.title = '当前卡牌的生成参数'; frame.src = 'ai-gen.html?view=toolbar&card=' + id; bar.append(frame);
    root.insertBefore(bar, id === 'fxcombo' ? root.firstChild : document.getElementById('body'));
    const menu = document.createElement('div'); menu.id = 'genModels'; menu.dataset.pass = ''; root.append(menu);
    new ResizeObserver(() => root.style.setProperty('--gen-menu-top', (bar.offsetTop + bar.offsetHeight + 3) + 'px')).observe(bar);
    document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) menu.classList.remove('show'); }, true);
  }
  if (id === 'fxcombo') return;
  let foot = id === 'prompt-box' ? (document.getElementById('footAct') || document.getElementById('foot')) : null;
  if (!foot) { foot = document.createElement('div'); foot.className = 'card-gen-foot'; const status = document.createElement('span'); status.id = 'genStatus'; status.setAttribute('aria-live','polite'); foot.append(status); root.append(foot); }
  const button = document.createElement('button'); button.className = 'card-generate'; button.dataset.pass = ''; button.id = 'cardGenerate'; button.innerHTML = I_PLAY + '<span class="gtxt"></span>'; button.title = '使用当前卡牌的参数生成'; foot.append(button);
  if (id === 'relight') {
    const old = document.getElementById('btnAi'); old.style.display = 'none';
    button.querySelector('.gtxt').textContent = '生成式打光'; button.classList.add('has-txt');
    document.getElementById('controlRow').append(button);
    css.textContent += '#card:not(.mode-ai)>.card-gen-foot{display:none}';
  }
  if (id === 'prompt-box') {

    css.textContent += '#footAct .card-generate{flex:0 1 32%;min-width:36px;max-width:112px;width:auto;height:38px;border-radius:12px;justify-content:center;margin-left:auto;gap:4px;font-size:13px}'
      + '#footAct .card-generate svg{width:18px;height:18px}'
      + '#footAct .card-generate.has-txt{width:auto;padding:0 5px}'
      + '#footAct .card-generate .gtxt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
    const sheet = document.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = 'reference-state.css'; document.head.append(sheet);
    let version = 0;
    let gen;
    window.refreshPromptGenerateButton = () => {
      const mode = document.getElementById('runMode').value;
      const source = document.getElementById('imageSource');
      const refs = Array.isArray(gen?.refs) ? gen.refs.length : 0;
      const count = ['normal', 'text', 'multi'].includes(mode) ? refs : mode === 'mask' ? Math.min(refs, 12) : 0;
      const anti = mode === 'normal' && [1, 2, 3].includes(Number(gen?.antiMode));
      const batch = mode === 'normal' && gen?.batchAll === '1';
      const active = count > 0 || anti || batch;
      const parts = [];
      if (count) parts.push('参考');
      if (anti) parts.push('抗截断');
      if (batch) parts.push('批量');
      button.querySelector('.gtxt').textContent = parts.length ? parts.join('·') + '生成' : '';
      button.classList.toggle('has-txt', parts.length > 0);
      const subject = mode === 'normal' ? (count ? '使用 ' + count + ' 张参考图' : '使用当前提示词')
        : mode === 'text' ? '文生图 · ' + (count ? '使用 ' + count + ' 张主选参考图' : '仅使用提示词') + ' · ' + document.getElementById('textReturn').selectedOptions[0].textContent
        : mode === 'mask' ? '编辑 PS 选区' + (count ? ' · 参考图 ' + count + ' 张' : '')
        : document.getElementById('runMode').selectedOptions[0].textContent + ' · ' + source.selectedOptions[0].textContent
          + (mode === 'multi' && count ? ' · ' + count + ' 张主选参考图' : '');
      button.title = subject + (anti ? ' · 抗截断：' + ({ 1: '翻转', 2: '色相', 3: '色相＋翻转' }[gen.antiMode]) : '') + (batch ? ' · 批量：PS 里每张文档各生成一张' : '') + ' · 生成';
      button.classList.toggle('reference-active', active);
      button.classList.toggle('anti-warning', anti || batch);
      let ring = root.querySelector(':scope > .ref-pulse-ring');
      if (active && !ring) { ring = document.createElement('span'); ring.className = 'ref-pulse-ring'; root.append(ring); }
      else if (!active) ring?.remove();
    };
    const referenceState = value => { version++; gen = value; window.refreshPromptGenerateButton(); };
    window.orange.onGenVars(referenceState);
    const initialVersion = version;
    window.orange.getConfig().then(c => { if (version === initialVersion) referenceState(c.gen); });
    document.addEventListener('visibilitychange', () => document.documentElement.classList.toggle('reference-paused', document.hidden));
  }
  let preparing = false, activeBatches = 0;
  button.addEventListener('click', async () => {
    if (preparing) return;
    preparing = true;
    button.disabled = true;
    const status = document.getElementById('genStatus');
    let pending;
    try {
      const config = await window.getCardGenerationConfig();
      let payload = id === 'relight' ? null : await window.__getGenPayload?.();
      if (id !== 'relight' && !payload) throw new Error('请先填写提示词并选择模型');
      pending = window.orange.generateModule(id, payload, config.gen.count || 1);
    } catch (error) {
      status.textContent = error.message; status.title = error.message;
      return;
    } finally { preparing = false; button.disabled = false; }
    activeBatches++;
    status.textContent = '生成中 ' + activeBatches + ' 批，可继续生成';
    status.title = '';
    let message = '已完成';
    try {
      const result = await pending;
      if (!result?.ok) throw new Error(result?.error || '生成未开始');
      if (result.fail) message = '本批完成 ' + (result.done || 0) + ' 张，失败 ' + result.fail + ' 张';
    } catch (error) { message = error.message; }
    finally {
      activeBatches--;
      status.textContent = activeBatches ? '生成中 ' + activeBatches + ' 批，可继续生成' : message;
      status.title = message;
    }
  });
})();
