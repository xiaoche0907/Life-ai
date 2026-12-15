


(function () {
  let observer;
  function syncNotes() {
    const off = document.body.classList.contains('hide-notes');
    if (off === !!observer) return;
    if (!off) {
      observer.disconnect();
      observer = null;
      document.querySelectorAll('[data-otitle]').forEach(el => {
        el.title = el.dataset.otitle;
        delete el.dataset.otitle;
      });
      return;
    }
    const silence = el => {
      if (!el.matches?.('[title]:not([data-tool-tip])')) return;
      const value = el.getAttribute('title');
      if (value || !el.dataset.otitle) el.dataset.otitle = value;
      el.removeAttribute('title');
    };
    document.body.querySelectorAll('[title]').forEach(silence);
    observer = new MutationObserver(records => {
      for (const item of records) {
        if (item.type === 'attributes') silence(item.target);
        else for (const el of item.addedNodes) {
          silence(el);
          el.querySelectorAll?.('[title]').forEach(silence);
        }
      }
    });
    observer.observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:['title']});
  }
  if (window.top !== window) {



    try {
      const pd = window.parent.document, pr = pd.documentElement, r = document.documentElement;
      const VARS = ['--accent', '--mirror-tint', '--ps-base', '--zi', '--zic', '--hit'];
      const ATTRS = ['data-style', 'data-perf', 'data-ps-tone'];
      const CLS = ['hide-side-labels', 'hide-card-titles', 'hide-notes', 'light'];
      const sync = () => {
        try {
          for (const k of VARS) { const v = pr.style.getPropertyValue(k); if (v) r.style.setProperty(k, v); else r.style.removeProperty(k); }
          for (const a of ATTRS) { const v = pr.getAttribute(a); if (v != null) r.setAttribute(a, v); else r.removeAttribute(a); }
          if (document.body && pd.body) for (const c of CLS) document.body.classList.toggle(c, pd.body.classList.contains(c));
          if(document.body)syncNotes();
        } catch (e) {}
      };
      sync();
      document.addEventListener('DOMContentLoaded', sync);
      const mo = new MutationObserver(sync);
      mo.observe(pr, { attributes: true, attributeFilter: ['style', 'class'].concat(ATTRS) });
      if (pd.body) mo.observe(pd.body, { attributes: true, attributeFilter: ['class'] });
      window.__embedThemeSync = sync;
    } catch (e) {}






    try {
      if (window.orange && window.orange.wantFocus) {
        const needsKb = (el) => el && el.closest && el.closest('input, textarea, select, [contenteditable]');
        let wfOn = false, wfT = null;
        const hold = () => {
          clearTimeout(wfT); wfT = null;
          if (!wfOn) { wfOn = true; window.orange.wantFocus(true); }
        };
        document.addEventListener('pointerdown', (e) => { if (needsKb(e.target)) hold(); }, true);
        document.addEventListener('focusin', (e) => { if (needsKb(e.target)) hold(); });
        document.addEventListener('focusout', (e) => {
          if (!needsKb(e.target) || needsKb(e.relatedTarget)) return;
          clearTimeout(wfT);

          wfT = setTimeout(() => {
            wfT = null;
            if (!(document.hasFocus() && needsKb(document.activeElement))) { wfOn = false; window.orange.wantFocus(false); }
          }, 150);
        });
      }
    } catch (e) {}
    return;
  }


  if (!window.orange || !window.orange.getConfig) return;

  const MAC_UI = /Mac/i.test(navigator.platform);
  try {




  function applyLabels(ui) {
    document.body.classList.toggle('hide-side-labels', ui.sideLabels === false);
    document.body.classList.toggle('hide-card-titles', ui.cardTitles === false);
    document.body.classList.toggle('hide-notes', ui.featureNotes === false);
    syncNotes();
  }
  function syncLandscape(style) {
    const host = document.querySelector('#card.lg, #panel.lg');
    if (!host) return;
    let art = host.querySelector(':scope > .landscape');
    if (!['moonsea','sakura','goldpeak','shark','crane','tides','filament','prism','ember'].includes(style)) {
      art?.remove();
      return;
    }
    if (!art) {
      art = document.createElement('span');
      art.className = 'landscape';
      art.setAttribute('aria-hidden','true');
      for (let i=0;i<3;i++) art.appendChild(document.createElement('i'));
      if (host.id === 'card') {
        const figure = document.createElement('span');
        figure.className = 'sceneFigure';
        figure.appendChild(document.createElement('span'));
        art.appendChild(figure);
      }
      host.insertBefore(art,host.querySelector(':scope > #grid') || host.firstChild);
    }
    art.dataset.landscape = style;
  }
  function applyUI(ui) {
    if (!ui) return;
    const r = document.documentElement.style;
    if (ui.tint != null) r.setProperty('--mirror-tint', String(ui.tint));
    if (ui.accent) r.setProperty('--accent', ui.accent);
    document.documentElement.dataset.psTone = ui.psTone || 'darkest';
    r.setProperty('--ps-base', ui.psTone && ui.psBase || '#323232');

    document.documentElement.setAttribute('data-style', ui.style || 'classic');
    syncLandscape(ui.style);
    userFontScale = (Number(ui.fontScale) || 100) / 100;
    applyLabels(ui);
    applyConstFont(true);
  }
  window.orange.getConfig().then((c) => applyUI(c.ui)).catch(() => {});
  if (window.orange.onUIVars) window.orange.onUIVars(applyUI);





  let perfLite = false;
  let passIntervalMs = 250;
  let lockRectTimerRef = null;
  function applyPerf(p) {
    perfLite = !!(p && p.lite);
    document.documentElement.setAttribute('data-perf', perfLite ? 'lite' : 'normal');
    passIntervalMs = perfLite ? 1000 : 250;

    if (lockRectTimerRef) {
      clearInterval(lockRectTimerRef);
      lockRectTimerRef = setInterval(() => { try { window.__reportPassRects && window.__reportPassRects(); } catch (e) {} }, passIntervalMs);
    }
  }
  window.orange.getConfig().then((c) => applyPerf(c.perf)).catch(() => {});
  if (window.orange.onPerfVars) window.orange.onPerfVars(applyPerf);






  let fontRewritten = false;
  function rewriteFontRules() {
    if (fontRewritten) return;
    fontRewritten = true;



    const walk = (rule) => {
      const st = rule.style;
      if (st) {
        try {
          const fz = st.fontSize;
          if (fz) {
            if (/^[0-9.]+px$/.test(fz)) st.fontSize = 'calc(' + fz + ' * var(--fz, 1))';
            else if (/^[0-9.]+vw$/.test(fz)) st.fontSize = 'calc(' + fz + ' * var(--fzv, 1))';
          }
        } catch (e3) {}
      }
      if (rule.cssRules && rule.cssRules.length) { for (const r of rule.cssRules) walk(r); }
    };
    try {
      for (const sheet of document.styleSheets) {
        let rules = null;
        try { rules = sheet.cssRules; } catch (e2) { continue; }
        for (const rule of rules) walk(rule);
      }
    } catch (e) {}
  }
  let constFontOn = false, lastZi = 1, userFontScale = 1;
  function updateFzVars() {
    if (/ball\.html$/.test(location.pathname)) return;
    rewriteFontRules();

    let auto = 1;
    try {
      const dipH = window.screen.height * (1 / lastZi);
      if (dipH >= 2000) auto = 1.25;
    } catch (e) {}
    const base = userFontScale * auto;
    document.documentElement.style.setProperty('--fzv', String(base));



    document.documentElement.style.setProperty('--fz', String(base));
  }
  function applyConstFont(on) {
    constFontOn = !!on;
    updateFzVars();
  }




  {
    const sw = Math.max(window.screen ? window.screen.width : 1920, window.screen ? window.screen.height : 1080);
    document.documentElement.style.setProperty('--hit', String(sw >= 3200 ? 1.6 : sw >= 2200 ? 1.3 : 1));
  }
  if (window.orange.onZoomVar) {
    window.orange.onZoomVar((z) => {
      lastZi = 1 / (Number(z) || 1);
      document.documentElement.style.setProperty('--zi', String(lastZi));




      document.documentElement.style.setProperty('--zic', String(Math.min(1.6, lastZi)));
      updateFzVars();
    });
  }


  const isBallPage = /ball\.html$/.test(location.pathname);
  const isHubPage = /hub\.html$/.test(location.pathname);










  if (window.orange.wantFocus) {
    const keyboardSelector = document.body.hasAttribute('data-text-focus')
      ? 'input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=button],[type=color]), textarea, select, [contenteditable]'
      : 'input, textarea, select, [contenteditable]';
    const needsKb = (el) => el?.closest?.(keyboardSelector);


    let wfRelease = null;
    let wfOn = false;
    const holdFocus = () => {
      clearTimeout(wfRelease);
      wfRelease = null;
      if (!wfOn) { wfOn = true; window.orange.wantFocus(true); }
    };
    document.addEventListener('pointerdown', (e) => {
      if (needsKb(e.target)) holdFocus();
    }, true);
    document.addEventListener('focusin', (e) => {
      if (needsKb(e.target)) holdFocus();
    });
    const scope = document.querySelector('dialog[data-hold-keyboard]');
    const releaseFocus = () => {
      if (!wfOn) return;
      clearTimeout(wfRelease);
      wfRelease = setTimeout(() => {
        wfRelease = null;
        if (document.hasFocus() && (needsKb(document.activeElement) || scope?.open)) return;
        wfOn = false;
        window.orange.wantFocus(false);
      }, 150);
    };
    document.addEventListener('focusout', (e) => {
      if (needsKb(e.target) && !needsKb(e.relatedTarget)) releaseFocus();
    });
    if (scope) {

      scope.addEventListener('close', releaseFocus);
      window.addEventListener('blur', releaseFocus);
    }
  }

  let deckBehind = false;
  if (window.orange.onStackState) {
    const sst = document.createElement('style');
    const BAND = 'calc(var(--deckgap, 24) * 1px * var(--zi, 1))';
    sst.textContent = [


      '.deckshade { position: absolute; left: 0; right: 0; top: 0; height: calc(' + BAND + ' + 30px); pointer-events: none; z-index: 5;',
      '  border-top-left-radius: inherit; border-top-right-radius: inherit;',
      '  background: linear-gradient(to bottom, rgba(0,0,0,0) 0, rgba(0,0,0,0) calc(var(--deckgap, 24) * 0.35px * var(--zi, 1)),',
      '    rgba(0,0,0,0.14) calc(var(--deckgap, 24) * 0.7px * var(--zi, 1)), rgba(0,0,0,0.30) ' + BAND + ', rgba(0,0,0,0.30) 100%); }',

      'body.deckbehind #head { visibility: hidden; }',

      'body.deckbehind #head .hbtn, body.deckbehind #head input, body.deckbehind #head select, body.deckbehind #head button, body.deckbehind #head textarea, body.deckbehind #head [data-pass] { pointer-events: none !important; }',
      'body.deckbehind .lg-close, body.deckbehind .lg-grip, body.deckbehind .lg-edge { display: none !important; }',
      'body.deckbehind .lg > *:not(#head):not(.deckshade):not(.decklabel):not(.glowring):not(.armburst) { visibility: hidden; }',
      'body.deckbehind .lg { border-bottom-left-radius: 0 !important; border-bottom-right-radius: 0 !important; clip-path: inset(-40px -40px calc(100% - ' + BAND + ') -40px); }',
      '.decklabel { position: absolute; left: 0; right: 0; top: 0; height: ' + BAND + '; z-index: 8; display: flex; align-items: center; gap: 0.5em;',
      '  padding: 0 14px calc(2px * var(--zi, 1)); box-sizing: border-box; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;',
      '  font-size: max(calc(11px * var(--fz, 1)), calc(9px * var(--zi, 1))); font-weight: 600; letter-spacing: 0.1em; line-height: 1; color: var(--text, #fff); }',
      '.decklabel svg { width: 1.25em; height: 1.25em; flex: none; color: var(--accent-text, var(--accent)); }',
      '.decklabel .dl-t { overflow: hidden; text-overflow: ellipsis; }',



      'body.deckbehind .lg > .glowring, body.deckbehind .lg > .armburst { bottom: auto !important; height: calc(' + BAND + ' + 48px); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }',

      'body.deckbehind.deckarmed .decklabel { color: var(--accent-text, var(--accent)); }',

      'body.deckfront .lg-edge-t { display: none !important; }',

      '.lg.fusein { animation: deckFuseIn 0.2s cubic-bezier(0.34, 1.4, 0.64, 1); }',
      '@keyframes deckFuseIn { 0% { transform: scale(0.96); } 100% { transform: scale(1); } }',
      '.lg.deckbump { animation: deckBump 0.22s ease-out; }',
      '@keyframes deckBump { 0% { transform: translateY(0); } 45% { transform: translateY(3px); } 100% { transform: translateY(0); } }',
    ].join('\n');
    document.head.appendChild(sst);

    let stackState = null;
    let armedNow = null;
    let hovering = false;




    function deckClip(lg) {
      if (!lg || !stackState) return;
      const zi = lastZi || 1;
      const band = (Number(stackState.gap) || 24) * zi;
      let r = 0;
      try { r = parseFloat(getComputedStyle(lg).borderTopLeftRadius) || 0; } catch (e) {}
      r = Math.max(0, Math.min(r + 1, band * 3));
      const f = (n) => n.toFixed(2) + 'px';
      const pts = ['-40px -40px', 'calc(100% + 40px) -40px', 'calc(100% + 40px) ' + f(band), '100% ' + f(band)];
      if (r > 0.5) {

        for (let k = 0; k <= 6; k++) {
          const t = (k / 6) * (Math.PI / 2);
          const dx = r - r * Math.cos(t), dy = r - r * Math.sin(t);
          pts.push('calc(100% - ' + f(dx) + ') ' + f(band + dy));
        }

        for (let k = 6; k >= 0; k--) {
          const t = (k / 6) * (Math.PI / 2);
          const dx = r - r * Math.cos(t), dy = r - r * Math.sin(t);
          pts.push(f(dx) + ' ' + f(band + dy));
        }
      }
      pts.push('0px ' + f(band), '-40px ' + f(band));
      lg.style.clipPath = 'polygon(' + pts.join(', ') + ')';
    }
    function applyDeck() {
      const lg = document.querySelector('.lg');
      deckBehind = !!(stackState && stackState.inStack && stackState.behind);
      document.body.classList.toggle('deckbehind', deckBehind);
      document.body.classList.toggle('deckfront', !!(stackState && stackState.inStack && !stackState.behind && stackState.total >= 2));

      document.body.classList.toggle('deckarmed', deckBehind && !!armedNow && armedNow === document.body.dataset.armId);
      if (stackState && Number.isFinite(stackState.gap)) document.documentElement.style.setProperty('--deckgap', String(stackState.gap));
      if (!lg) return;
      let sh = lg.querySelector(':scope > .deckshade');
      let lb = lg.querySelector(':scope > .decklabel');
      if (deckBehind) {
        if (!sh) { sh = document.createElement('div'); sh.className = 'deckshade'; lg.appendChild(sh); }
        if (!lb) {
          lb = document.createElement('div');
          lb.className = 'decklabel';
          lb.addEventListener('pointerdown', (e) => { if (window.__deckLabelDown) window.__deckLabelDown(e); });
          lb.addEventListener('contextmenu', (e) => e.preventDefault());
          lg.appendChild(lb);
        }
        const self = stackState.self || {};
        const ico = (window.ORANGE_ICONS && self.id && window.ORANGE_ICONS[self.id]) || '';
        const key = (self.id || '') + '|' + (self.label || '');
        if (lb.dataset.k !== key) {
          lb.dataset.k = key;
          lb.innerHTML = ico + '<span class="dl-t"></span>';
          lb.querySelector('.dl-t').textContent = self.label || '';
        }
        deckClip(lg);
      } else {
        if (sh) sh.remove();
        if (lb) lb.remove();
        lg.style.clipPath = '';
      }
      if (!deckBehind && hovering) { hovering = false; hoverRing(false); }
    }

    function hoverRing(on) {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      let ring = lg.querySelector(':scope > .deckhover');
      if (on) {
        if (!ring) { ring = document.createElement('div'); ring.className = 'glowring deckhover holdglow'; lg.appendChild(ring); }
      } else if (ring) ring.remove();
    }


    const hoverOn = () => {
      if (!deckBehind || hovering) return;
      hovering = true;
      hoverRing(true);
      if (window.orange.deckHover) window.orange.deckHover(true);
    };
    const hoverOff = () => {
      if (!hovering) return;
      hovering = false;
      hoverRing(false);
      if (window.orange.deckHover) window.orange.deckHover(false);
    };
    document.addEventListener('mouseover', (e) => { if (!(e.buttons & 1)) hoverOn(); });
    document.documentElement.addEventListener('mouseleave', hoverOff);
    document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) hoverOff(); });
    document.addEventListener('pointerdown', hoverOff, true);
    window.addEventListener('blur', hoverOff);
    window.__deckBehind = () => deckBehind;






    let wheelCutAt = 0;
    document.addEventListener('wheel', (e) => {
      const inStack = stackState && stackState.inStack && stackState.total >= 2;
      if (!inStack) return;
      const onHead = !!e.target.closest('#head');
      if (!(deckBehind || onHead || e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      const now = Date.now();
      if (now - wheelCutAt < 100) return;
      wheelCutAt = now;
      if (window.orange.deckWheel) window.orange.deckWheel(e.deltaY > 0 ? 1 : -1);
    }, { capture: true, passive: false });

    window.orange.onStackState((s) => { stackState = s; applyDeck(); });

    if (window.orange.onZoomVar) window.orange.onZoomVar(() => { if (deckBehind) deckClip(document.querySelector('.lg')); });
    if (window.orange.getArmed) window.orange.getArmed().then((a) => { armedNow = a && a.id; applyDeck(); });
    if (window.orange.onArmed) window.orange.onArmed((a) => { armedNow = a && a.id; applyDeck(); });
  }




  if (window.orange.onGatherFx) {
    const st = document.createElement('style');
    st.textContent = '.glowring.holdglow { opacity: 1 !important; animation: none !important; }';
    document.head.appendChild(st);

    function fxRing(lg) {
      let ring = lg.querySelector(':scope > .fxring');
      if (!ring) {
        ring = document.createElement('div');
        ring.className = 'glowring fxring';
        lg.appendChild(ring);
      }
      return ring;
    }




    let fxFrozen = false, unfreezeT = null;
    let gatherAnimations = [];
    function clearGatherAnimations() {
      for (const animation of gatherAnimations) animation.cancel();
      gatherAnimations = [];
    }
    function animateGather(lg, frames, duration) {
      clearGatherAnimations();
      const options = { duration, easing: 'linear', fill: 'both' };
      const cap = document.getElementById('sleeveCap');
      if (cap && lg.id === 'panel') {
        const vertical = document.body.classList.contains('vertical');
        const bounds = cap.getBoundingClientRect();
        const distance = Math.max(0, (vertical ? innerHeight : innerWidth) - 40 - (vertical ? bounds.height : bounds.width));
        const grid = document.getElementById('grid'), viewport = grid.getBoundingClientRect();
        const start = (vertical ? viewport.top : viewport.left) - 12;
        gatherAnimations.push(lg.animate(frames.map(f => ({ offset: f.offset,
          opacity: Math.min(1, f.visible * 3),
          clipPath: vertical ? 'inset(0 0 ' + distance * (1 - f.visible) + 'px 0 round 24px)' : 'inset(0 ' + distance * (1 - f.visible) + 'px 0 0 round 24px)' })), options));
        for (const element of [grid, document.getElementById('orientation')]) {
          const rect = element.getBoundingClientRect(), origin = vertical ? rect.top : rect.left, length = vertical ? rect.height : rect.width;
          gatherAnimations.push(element.animate(frames.map(f => {
            const shift = -distance * (1 - f.visible), clipped = Math.min(length, Math.max(0, start - origin - shift));
            return { offset: f.offset,
              transform: vertical ? 'translateY(' + shift + 'px)' : 'translateX(' + shift + 'px)',
              clipPath: vertical ? 'inset(' + clipped + 'px 0 0 0)' : 'inset(0 0 0 ' + clipped + 'px)' };
          }), options));
        }
      } else {
        const rect = lg.getBoundingClientRect();
        lg.style.transformOrigin = (innerWidth / 2 - rect.x) + 'px ' + (innerHeight / 2 - rect.y) + 'px';
        gatherAnimations.push(lg.animate(frames.map(f => ({ offset: f.offset, transform: 'scale(' + f.scale + ')', opacity: f.opacity })), options));
      }
    }
    const setFreeze = (on) => {
      fxFrozen = on;
      clearTimeout(unfreezeT); unfreezeT = null;
      document.documentElement.classList.toggle('fxfreeze', on);
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && fxFrozen) { clearTimeout(unfreezeT); unfreezeT = setTimeout(() => setFreeze(false), 1500); }
    });
    window.orange.onGatherFx(({ mode, dur, frames }) => {
      if (mode === 'freeze') { setFreeze(true); return; }
      if (mode === 'unfreeze') { setFreeze(false); return; }
      const lg = document.querySelector('.lg');
      if (!lg) return;
      lg.style.transformOrigin = '50% 50%';
      if (mode === 'pregather') {

        fxRing(lg).classList.add('holdglow');
        lg.style.transition = 'transform 170ms cubic-bezier(.34,1.56,.64,1)';
        lg.style.transform = 'scale(1.07)';
      } else if (mode === 'fusehint') {

        fxRing(lg).classList.add('holdglow');
      } else if (mode === 'fusein' || mode === 'bump') {

        const ring = lg.querySelector(':scope > .fxring');
        if (ring) ring.remove();
        lg.style.transition = 'none'; lg.style.transform = '';
        const cls = mode === 'fusein' ? 'fusein' : 'deckbump';
        lg.classList.remove(cls); void lg.offsetWidth; lg.classList.add(cls);
        setTimeout(() => lg.classList.remove(cls), 260);
      } else if (mode === 'gather' || mode === 'release' || mode === 'release-start') {
        lg.style.transition = 'none';
        animateGather(lg, mode === 'release-start' ? [{ ...frames[0], offset: 0 }] : frames, mode === 'release-start' ? 0 : dur);
      } else {
        clearGatherAnimations();
        lg.style.transition = 'none';
        lg.style.transform = '';
        lg.style.transformOrigin = '';
        lg.style.opacity = '';
        const ring = lg.querySelector(':scope > .fxring');
        if (ring) ring.remove();
      }
    });
  }


  if (window.orange.onPeeAlarm) {
    const ps = document.createElement('style');
    ps.textContent = [
      '.peeback { position: absolute; inset: 0; z-index: 9999; display: none; flex-direction: column;',
      ' align-items: center; justify-content: center; gap: 12px; border-radius: inherit; cursor: pointer;',
      ' padding: 18px; text-align: center;',
      ' background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 32%, rgba(30,26,20,0.97)), rgba(18,16,12,0.99));',
      ' border: 1px solid var(--accent-border); }',

      '@keyframes peeBreath { 0%,100% { box-shadow: inset 0 0 0 9999px rgba(255,255,255,0); } 50% { box-shadow: inset 0 0 0 9999px rgba(255,255,255,0.12); } }',
      '.peeback.on { display: flex; animation: peeBreath 1.9s ease-in-out infinite; }',
      '.pb-big { font-size: 17px; font-weight: 800; color: var(--accent-text); letter-spacing: 1px; }',
      '.pb-small { font-size: 12px; color: #fff; opacity: 0.85; line-height: 1.7; }',
      '.pb-quote { font-size: 11px; color: var(--accent-text); opacity: 0.92; margin-top: 4px; letter-spacing: 0.5px; }',
    ].join('\n');
    document.head.appendChild(ps);

    let peeFlipped = false;
    function peeBack(lg) {
      let back = lg.querySelector(':scope > .peeback');
      if (!back) {
        back = document.createElement('div');
        back.className = 'peeback';
        back.innerHTML = '<div class="pb-big">来福提醒你该尿尿了！</div>'
          + '<div class="pb-small">修图虽好可不要贪杯喵，该休息一下了喵喵♥</div>'
          + '<div class="pb-quote"></div>';
        back.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.orange.peeAck) window.orange.peeAck();
        });
        lg.appendChild(back);
      }
      return back;
    }
    window.orange.onPeeAlarm((p) => {
      const lg = document.querySelector('.lg');
      if (!lg || peeFlipped) return;
      peeFlipped = true;
      const back = peeBack(lg);
      const q = back.querySelector('.pb-quote');
      if (q) q.textContent = (p && p.phrase) ? '「 ' + p.phrase + ' 」' : '';

      lg.style.transition = 'transform 160ms ease-in';
      lg.style.transform = 'perspective(900px) rotateY(90deg)';
      setTimeout(() => {
        back.classList.add('on');
        lg.style.transition = 'transform 160ms ease-out';
        lg.style.transform = 'perspective(900px) rotateY(0deg)';
      }, 165);
    });
    window.orange.onPeeAlarmClear(() => {
      const lg = document.querySelector('.lg');
      if (!lg || !peeFlipped) return;
      peeFlipped = false;
      const back = lg.querySelector(':scope > .peeback');
      lg.style.transition = 'transform 160ms ease-in';
      lg.style.transform = 'perspective(900px) rotateY(90deg)';
      setTimeout(() => {
        if (back) back.classList.remove('on');
        lg.style.transition = 'transform 160ms ease-out';
        lg.style.transform = '';
      }, 165);
    });
  }


  if (window.orange.onGlowAll) {
    window.orange.onGlowAll(() => {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      let ring = lg.querySelector(':scope > .glowring');
      if (!ring) {
        ring = document.createElement('div');
        ring.className = 'glowring';
        lg.appendChild(ring);
      }
      ring.classList.remove('once');
      void ring.offsetWidth;
      ring.classList.add('once');
    });
  }





  if (window.orange.setPassRects && !isBallPage) {
    function reportPassRects() {

      const sel = 'button, input, select, textarea, a, canvas, iframe, .hbtn, .lock-btn, .bubble, .gpill, .row, .heart, .fbtn, .pill, .switch, .sq, .fx-el, .cfollow, .chip, .fp-item, .tbtn, .slot, .gpr, .gin, .gout, .gx, #btnAddRef, #presetTrig, #presetList, #carousel, #cntPill, .lg-grip, .lg-edge, #head, [data-pass]';
      const rects = [];
      document.querySelectorAll(sel).forEach((el) => {


        if (el.classList.contains('rl-ghost') || el.closest('.rl-ghost')) return;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push({ x: r.x, y: r.y, w: r.width, h: r.height });
      });

      if (window.__deckBehind && window.__deckBehind()) {
        const h = document.querySelector('.lg > .decklabel') || document.getElementById('head');
        if (h) { const r = h.getBoundingClientRect(); if (r.width > 0) rects.push({ x: r.x, y: r.y, w: r.width, h: r.height }); }
      }
      window.orange.setPassRects(rects);
    }
    window.__reportPassRects = reportPassRects;
    function setLockReporting(on) {
      document.body.classList.toggle('lockedon', !!on);
      clearInterval(lockRectTimerRef);
      lockRectTimerRef = null;
      if (on) {
        reportPassRects();
        lockRectTimerRef = setInterval(reportPassRects, passIntervalMs);
        document.addEventListener('click', reportPassRects, true);
      } else {
        document.removeEventListener('click', reportPassRects, true);
      }
    }
    window.orange.getConfig().then((c) => setLockReporting(!!c.locked)).catch(() => {});
    if (window.orange.onLockState) window.orange.onLockState(({ locked }) => setLockReporting(locked));
  }


  const head = document.getElementById('head');
  if (head && window.orange.dragStart) {


    let headDragging = false, rdragEndAt = 0;
    const headDown = (e) => {
      const el = e.currentTarget || head;




      if (e.target.closest('.hbtn') || e.target.closest('.ico-btn') || e.target.closest('[data-pass]') || e.target.closest('input') || e.target.closest('select') || e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch (e2) {}


      window.orange.dragStart(e.button === 2 || (MAC_UI && e.altKey && e.button === 0));
      headDragging = true;

      const sx = e.screenX, sy = e.screenY, btn = e.button;
      let moved = false, ended = false;
      const onVis = () => { if (document.hidden) end(); };
      const mv = (ev) => { if (Math.abs(ev.screenX - sx) + Math.abs(ev.screenY - sy) > 4) moved = true; };
      const end = () => {
        if (ended) return; ended = true;
        window.orange.dragEnd();
        headDragging = false;
        if (btn === 2 && moved) rdragEndAt = Date.now();
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);


        window.removeEventListener('blur', end);
        document.removeEventListener('visibilitychange', onVis);
        el.removeEventListener('pointermove', mv);
        el.removeEventListener('pointerup', end);
        el.removeEventListener('pointercancel', end);
        el.removeEventListener('lostpointercapture', end);
        if (!moved && btn === 0 && window.__deckBehind && window.__deckBehind() && window.orange.deckCut) window.orange.deckCut();
      };


      el.addEventListener('pointermove', mv);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);


      window.addEventListener('blur', end);
      document.addEventListener('visibilitychange', onVis);
    };
    head.addEventListener('pointerdown', headDown);
    window.__deckLabelDown = headDown;
    head.addEventListener('contextmenu', (e) => e.preventDefault());




    const NODRAG = [
      'button', 'input', 'textarea', 'select', 'a', 'canvas', '[contenteditable]',
      '#head', '.decklabel', '.lg-grip', '.lg-edge', '.peeback', '.msg-content', '[data-pass]', '[data-nodrag]',
      '.hbtn', '.lock-btn', '.bubble', '.gpill', '.row', '.heart', '.fbtn', '.pill', '.switch', '.sw', '.sq',
      '.fx-el', '.cfollow', '.chip', '.fp-item', '.tbtn', '.slot', '.pslider', '.gitem',
      '#sv', '#carousel', '#cntPill', '#presetTrig', '#presetList', '#btnAddRef', '#newMsgTip',
      '.pc-grid', '.pc-row', '#pcList',
    ].join(', ');

    const inCtlList = (t) => {
      const area = Math.max(1, innerWidth * innerHeight);
      for (let el = t, n = 0; el && el !== document.body && n < 5; el = el.parentElement, n++) {
        if (el.querySelectorAll && el.querySelectorAll('input[type="range"]').length >= 2) {
          const r = el.getBoundingClientRect();
          return r.width * r.height < area * 0.6;
        }
      }
      return false;
    };
    window.__inCtlList = inCtlList;
    let bodyDragging = false, swallowClick = false, dSx = 0, dSy = 0, dMoved = false;









    let lastDragAt = 0;
    const resetGestures = (why) => {
      if (!bodyDragging && !swallowClick && !headDragging) return;
      const had = (bodyDragging ? 'drag' : '') + (swallowClick ? ' swallow' : '') + (headDragging ? ' head' : '');
      bodyDragging = false; swallowClick = false; dMoved = false;


      headDragging = false;
      try { window.orange.dragEnd && window.orange.dragEnd(); } catch (e) {}
      try { window.__lgLog && window.__lgLog('[gesture] 复位残留手势（' + why + '）：' + had); } catch (e) {}
    };
    window.addEventListener('blur', () => resetGestures('失焦'));
    document.addEventListener('visibilitychange', () => { if (document.hidden) resetGestures('页面转隐藏'); });
    setInterval(() => {

      if (document.hidden || !bodyDragging) return;
      if (Date.now() - lastDragAt > 6000) resetGestures('超时未收尾');
    }, 1000);
    document.addEventListener('pointerdown', (e) => {

      if (!e.buttons || e.buttons === 1) { bodyDragging = false; swallowClick = false; }

      if ((e.button !== 0 && e.button !== 2) || bodyDragging) return;
      if (e.target.closest(NODRAG) || inCtlList(e.target)) return;
      try { if (getComputedStyle(e.target).userSelect === 'text') return; } catch {}
      e.preventDefault();
      bodyDragging = true; dMoved = false; dSx = e.screenX; dSy = e.screenY; lastDragAt = Date.now();
      const dBtn = e.button;
      window.orange.dragStart(e.button === 2 || (MAC_UI && e.altKey && e.button === 0));
      const move = (ev) => { lastDragAt = Date.now(); if (Math.abs(ev.screenX - dSx) + Math.abs(ev.screenY - dSy) > 4) dMoved = true; };
      let ended = false;
      const end = () => {
        if (ended) return; ended = true;
        window.orange.dragEnd();
        bodyDragging = false;
        if (dBtn === 2 && dMoved) rdragEndAt = Date.now();

        if (dMoved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 80); }
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      window.addEventListener('blur', end);
    });

    document.addEventListener('contextmenu', (e) => {
      if (!e.target.closest(NODRAG)) e.preventDefault();
    });

    document.addEventListener('click', (e) => {
      if (swallowClick) { e.stopPropagation(); e.preventDefault(); }
    }, true);









    const RING_SKIP = '.lg-grip, .lg-edge, #head, .decklabel, .peeback, button, input, textarea, select, a, [contenteditable], .hbtn, .ico-btn, .psplit, [data-ringskip]';
    const ringInfo = (e) => {
      const lg = document.querySelector('.lg');
      const t = e.target;
      if (!lg || !t || !t.closest || document.body.classList.contains('lockedon')) return null;
      const r = lg.getBoundingClientRect();
      const x = e.clientX, y = e.clientY;
      if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
      const d = Math.min(x - r.left, r.right - x, y - r.top, r.bottom - y);
      const sq = document.body.classList.contains('sqcard');
      if (sq) {
        if (t.closest('.lg-grip, .lg-edge')) return null;
        const band = Math.min(r.width, r.height) * 0.3;
        return d <= band ? { sq: true } : null;
      }
      if (t.closest(RING_SKIP)) return null;
      const stage = t.closest('#stage');

      let big = !!stage && (t === stage || t.tagName === 'CANVAS');
      if (!stage) {
        const cv = t.closest('canvas');
        if (cv) { const b = cv.getBoundingClientRect(); big = b.width * b.height >= r.width * r.height * 0.25; }
      }
      if (!big) return null;
      const band = Math.min(Math.max(8, 9 * (lastZi || 1)), Math.min(r.width, r.height) * 0.15);
      if (d <= band) return { sq: false };
      try { if (typeof window.__ringFree === 'function' && window.__ringFree(x, y, e)) return { sq: false }; } catch (e2) {}
      return null;
    };
    let ringDrag = null;
    document.addEventListener('pointerdown', (e) => {

      if (ringDrag && !e.buttons) ringDrag = null;
      if (!e.isTrusted || ringDrag || headDragging || bodyDragging) return;
      const info = ringInfo(e);
      if (!info) return;
      if (info.sq) {
        if (e.button !== 0) return;
        ringDrag = { x: e.screenX, y: e.screenY, on: false, btn: 0 };
      } else {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        ringDrag = { x: e.screenX, y: e.screenY, on: true, btn: e.button, moved: false };
        bodyDragging = true;
        window.orange.dragStart(MAC_UI && e.altKey);
      }
      const mv = (ev) => {
        if (!ringDrag) return;
        const far = Math.abs(ev.screenX - ringDrag.x) + Math.abs(ev.screenY - ringDrag.y);
        if (ringDrag.on) { if (far > 4) ringDrag.moved = true; return; }
        if (far < 5) return;
        if (headDragging || bodyDragging) { end(); return; }
        ringDrag.on = true; ringDrag.moved = true; bodyDragging = true;
        window.orange.dragStart(false);
      };
      const end = () => {
        const rd = ringDrag;
        ringDrag = null;
        window.removeEventListener('pointermove', mv, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
        window.removeEventListener('blur', end);
        if (!rd || !rd.on) return;
        try { window.orange.dragEnd(); } catch (e2) {}
        bodyDragging = false;
        if (rd.btn === 2 && rd.moved) rdragEndAt = Date.now();
        if (rd.moved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 120); }
      };
      window.addEventListener('pointermove', mv, true);
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
      window.addEventListener('blur', end);
    }, true);

    let ringCur = false;
    document.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const info = ringInfo(e);
      const on = !!(info && !info.sq);
      if (on !== ringCur) { ringCur = on; document.documentElement.classList.toggle('ringmove', on); }
    }, true);
    window.__ringInfo = (x, y) => { const t = document.elementFromPoint(x, y); return t ? ringInfo({ target: t, clientX: x, clientY: y }) : null; };







    let sqDrag = null;
    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 2 || !document.body.classList.contains('sqcard')) return;
      if (sqDrag) return;
      sqDrag = { x: e.screenX, y: e.screenY, on: false, done: false };
      const mv = (ev) => {
        if (!sqDrag || sqDrag.on) return;
        if (Math.abs(ev.screenX - sqDrag.x) + Math.abs(ev.screenY - sqDrag.y) < 6) return;


        if (headDragging || bodyDragging) { sqDrag.done = true; return; }
        sqDrag.on = true; sqDrag.done = true;
        try { document.body.classList.add('sqdrag'); } catch (e2) {}
        window.orange.dragStart(true);
      };
      const end = () => {
        if (sqDrag && sqDrag.on) { try { window.orange.dragEnd(); } catch (e2) {} swallowClick = true; setTimeout(() => { swallowClick = false; }, 120); rdragEndAt = Date.now(); }
        if (sqDrag && sqDrag.on) try { document.body.classList.remove('sqdrag'); } catch (e2) {}
        sqDrag = null;
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      window.addEventListener('blur', end);
    }, true);



    document.addEventListener('contextmenu', (e) => {
      if (document.body.classList.contains('sqdrag') || (Date.now() - rdragEndAt) < 400) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }



  (function () {
    const h = document.getElementById('head');
    const root = document.querySelector('.lg');
    if (!root || isHubPage || isBallPage || !window.orange.sleeveReturn) return;


    const hb = h && getComputedStyle(h).display !== 'none' ? (document.getElementById('headRight') || h) : root;
    const cb = document.createElement('button');
    cb.className = 'hbtn lg-close lg-return';
    cb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    cb.title = '收回卡套';
    cb.setAttribute('aria-label', '收回卡套');
    cb.setAttribute('data-pass', '');
    cb.addEventListener('click', (e) => { e.stopPropagation(); window.orange.sleeveReturn(); });
    hb.appendChild(cb);
  })();




  (function () {
    const SEL = '.bubble, .ico-btn, .sq, .tile, .sw, [data-toggle]';
    let downEl = null, wasOn = false;
    document.addEventListener('pointerdown', (e) => {
      downEl = e.target && e.target.closest ? e.target.closest(SEL) : null;
      wasOn = !!(downEl && downEl.classList.contains('on'));
    }, true);
    document.addEventListener('click', () => {
      const el = downEl, on0 = wasOn;
      downEl = null;
      if (!el || !on0) return;
      setTimeout(() => {
        if (el.classList.contains('on')) return;
        el.classList.add('hover-off');
        el.addEventListener('pointerleave', () => el.classList.remove('hover-off'), { once: true });
      }, 0);
    });
  })();



  (function () {
    const sync = () => {
      const w = innerWidth, h = innerHeight;
      document.body.classList.toggle('sqcard', Math.abs(w - h) <= Math.max(w, h) * 0.12 && Math.max(w, h) <= 260);
    };
    sync();
    window.addEventListener('resize', sync);
  })();






  const root = document.querySelector('.lg');
  if (root && window.orange.gripStart) {


    function overHead(x, y) {
      try {
        const hd = document.querySelector('#head, .decklabel');
        if (!hd) return false;
        const r = hd.getBoundingClientRect();
        return r.height > 0 && x >= r.left && x < r.right && y >= r.top && y < r.bottom;
      } catch (e) { return false; }
    }
    function makeHandle(el, mode) {
      let active = false;
      const done = () => {
        if (!active) return;
        active = false;
        window.orange.gripEnd();
        window.removeEventListener('pointerup', done);
        window.removeEventListener('pointercancel', done);
        window.removeEventListener('blur', done);
        document.removeEventListener('visibilitychange', onVis);
      };
      el.addEventListener('pointerdown', (e) => {

        if (e.button !== 0) return;

        const border = 12;
        const onOuterBorder = e.clientX < border || e.clientX >= innerWidth - border || e.clientY < border || e.clientY >= innerHeight - border;
        if (!onOuterBorder && overHead(e.clientX, e.clientY)) {
          e.preventDefault();
          window.orange.dragStart(false);
          let fin = false;
          const endDrag = () => {
            if (fin) return; fin = true;
            window.orange.dragEnd();
            window.removeEventListener('pointerup', endDrag);
            window.removeEventListener('pointercancel', endDrag);
            window.removeEventListener('blur', endDrag);
          };
          window.addEventListener('pointerup', endDrag);
          window.addEventListener('pointercancel', endDrag);
          window.addEventListener('blur', endDrag);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        active = true;
        window.orange.gripStart(mode);



        window.addEventListener('pointerup', done);
        window.addEventListener('pointercancel', done);
        window.addEventListener('blur', done);
        document.addEventListener('visibilitychange', onVis);
      });
      function onVis() { if (document.hidden) done(); }
      el.addEventListener('pointerup', done);
      el.addEventListener('pointercancel', done);
      el.addEventListener('lostpointercapture', done);



      document.body.appendChild(el);
    }


    const grip = document.createElement('div');
    grip.className = 'lg-grip';
    grip.title = '按住拖动：等比缩放';
    makeHandle(grip, 'corner');



    const er = document.createElement('div');
    er.className = 'lg-edge lg-edge-r';
    er.title = '按住拖动：调整宽度';
    makeHandle(er, 'right');

    const el = document.createElement('div');
    el.className = 'lg-edge lg-edge-l';
    el.title = '按住拖动：调整宽度';
    makeHandle(el, 'left');

    const eb = document.createElement('div');
    eb.className = 'lg-edge lg-edge-b';
    eb.title = '按住拖动：调整高度';
    makeHandle(eb, 'bottom');

    const et = document.createElement('div');
    et.className = 'lg-edge lg-edge-t';
    et.title = '按住拖动：调整高度';
    makeHandle(et, 'top');






    const HANDLES = [grip, er, el, eb, et];
    const INTER = 'button, input, select, a, [role="button"], .hbtn, .ico-btn, .tbtn, .cbtn, .bubble, .pill, .chip, .gx, .gearly, .heart, .sq, .tile, [data-act], [data-pass]';
    const SMALL = 160 * 160;
    let yielded = null;
    const restore = () => { if (yielded) { yielded.style.pointerEvents = ''; yielded = null; } };

    document.addEventListener('pointerdown', restore, true);

    let yieldT = 0;
    setInterval(() => { if (yielded && Date.now() - yieldT > 1500) restore(); }, 500);
    document.addEventListener('pointermove', (e) => {
      if (e.buttons) { restore(); return; }
      if (document.body.classList.contains('sqcard') || document.body.classList.contains('mini')) { restore(); return; }
      const x = e.clientX, y = e.clientY;
      if (x < 12 || y < 12 || x >= innerWidth - 12 || y >= innerHeight - 12) { restore(); return; }
      let hit = null;
      for (const h of HANDLES) {
        const r = h.getBoundingClientRect();
        if (r.width && x >= r.left && x < r.right && y >= r.top && y < r.bottom) { hit = h; break; }
      }
      if (!hit) { restore(); return; }
      const prev = hit.style.pointerEvents;
      hit.style.pointerEvents = 'none';
      const under = document.elementFromPoint(x, y);
      hit.style.pointerEvents = prev;
      const btn = under && under.closest && under.closest(INTER);
      let small = false;
      if (btn && !btn.closest('.lg-grip, .lg-edge')) { const b = btn.getBoundingClientRect(); small = b.width * b.height > 0 && b.width * b.height <= SMALL; }
      if (small) {
        if (yielded && yielded !== hit) restore();
        hit.style.pointerEvents = 'none'; yielded = hit; yieldT = Date.now();
      } else if (yielded === hit) restore();
    }, true);
    window.__handleYield = () => (yielded ? yielded.className : null);
  }
  } catch (e) {

    try { window.orange.glassLog('[glass.js异常] ' + location.pathname.split('/').pop() + ' → ' + (e && e.message)); } catch (_) {}
  }
})();






(function syncRanges() {
  try {
    const pOf = (el) => {
      const mn = Number(el.min || 0), mx = Number(el.max || 100), v = Number(el.value);
      return mx > mn ? Math.max(0, Math.min(100, (v - mn) / (mx - mn) * 100)) : 0;
    };
    const paint = (el) => { if (el && el.type === 'range') el.style.setProperty('--p', pOf(el).toFixed(2)); };
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (desc && desc.set && !HTMLInputElement.prototype.__rangeSync) {
      Object.defineProperty(HTMLInputElement.prototype, '__rangeSync', { value: true });
      Object.defineProperty(HTMLInputElement.prototype, 'value', {
        configurable: true, enumerable: desc.enumerable,
        get() { return desc.get.call(this); },
        set(v) { desc.set.call(this, v); if (this.type === 'range') paint(this); },
      });
    }
    document.addEventListener('input', (e) => paint(e.target), true);
    document.addEventListener('change', (e) => paint(e.target), true);
    document.querySelectorAll('input[type="range"]').forEach(paint);

    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'attributes') { paint(m.target); continue; }
        m.addedNodes.forEach((n) => { if (n.nodeType !== 1) return; if (n.matches && n.matches('input[type="range"]')) paint(n); else if (n.querySelectorAll) n.querySelectorAll('input[type="range"]').forEach(paint); });
      }
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['min', 'max', 'value'] });
  } catch (e) {
    try { window.orange.glassLog('[glass.js滑块异常] ' + location.pathname.split('/').pop() + ' → ' + (e && e.message)); } catch (_) {}
  }
})();
