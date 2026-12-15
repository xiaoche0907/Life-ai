(() => {
  function mount({ ball, gFx, gIco, gGlow }) {
    if (!window.orange.onGenTasks) return;
    const GC = 251.3;
    let genShowing = false;
    let genDoneTimer = null;
    let lastTotal = 0, lastDone = -1, swapTimer = null;
    function ringTo(ratio) {
      const off = GC * (1 - Math.max(0, Math.min(1, ratio)));
      gFx.querySelector('.prog').style.strokeDashoffset = off;
      gFx.querySelector('.glow').style.strokeDashoffset = off;
    }

    function swapIco(html) {
      clearTimeout(swapTimer);
      gIco.classList.remove('swapin');
      gIco.classList.add('swapout');
      swapTimer = setTimeout(() => {
        gIco.innerHTML = html;
        gIco.classList.remove('swapout');
        void gIco.offsetWidth;
        gIco.classList.add('swapin');
      }, 150);
    }
    function setCount(done, total) {
      const el = gIco.querySelector('.genprog');
      if (!el) { swapIco('<span class="genprog">' + done + '/' + total + '</span>'); return; }
      el.textContent = done + '/' + total;
      el.classList.remove('tick');
      void el.offsetWidth;
      el.classList.add('tick');
    }
    function showGen(done, total) {
      clearTimeout(genDoneTimer);
      genDoneTimer = null;
      const totalChanged = lastTotal !== total;
      lastTotal = total;
      if (!genShowing) {

        genShowing = true;
        lastDone = done;
        swapIco('<span class="genprog">' + done + '/' + total + '</span>');
        gFx.classList.add('on');
        gGlow.classList.remove('burst');
        gGlow.classList.add('on');
        ringTo(total > 0 ? done / total : 0);
        return;
      }
      if (done !== lastDone || totalChanged) { lastDone = done; setCount(done, total); }
      ringTo(total > 0 ? done / total : 0);
    }
    function finishGen() {
      if (!genShowing || genDoneTimer) return;

      setCount(lastTotal, lastTotal);
      ringTo(1);
      gGlow.classList.remove('on');
      void gGlow.offsetWidth;
      gGlow.classList.add('burst');
      clearTimeout(genDoneTimer);
      genDoneTimer = setTimeout(() => {
        genDoneTimer = null;
        genShowing = false;
        lastDone = -1;
        gFx.classList.remove('on');
        gGlow.classList.remove('burst');
        swapIco(window.ORANGE_ICONS.orange);
      }, 1000);
    }
    function updateGen(tasks) {
      if (!Array.isArray(tasks)) return;
      if (ball.classList.contains('bootpulse')) return;
      const running = tasks.filter((t) => t.status === 'running');
      if (!running.length) { finishGen(); return; }

      const bid = running[0].batchId || running[0].id;
      const batch = tasks.filter((t) => (t.batchId || t.id) === bid);
      const done = batch.filter((t) => t.status !== 'running').length;
      showGen(done, batch.length);
    }
    let receivedTasks = false;
    window.orange.onGenTasks(tasks => { receivedTasks = true; updateGen(tasks); });
    if (window.orange.getGenTasks) window.orange.getGenTasks().then(tasks => { if (!receivedTasks) updateGen(tasks); }).catch(() => {});


    if (window.orange.onForgeProgress) {
      let forgeShowing = false;
      let forgeIdleTimer = null;
      window.orange.onForgeProgress((p) => {
        if (ball.classList.contains('bootpulse')) return;
        if (genShowing && !forgeShowing) return;
        if (p && p.done) {
          if (!forgeShowing) return;

          const el = gIco.querySelector('.genprog');
          if (el) { el.textContent = '100%'; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); }
          ringTo(1);
          gGlow.classList.remove('on');
          void gGlow.offsetWidth;
          gGlow.classList.add('burst');
          clearTimeout(forgeIdleTimer);
          forgeIdleTimer = setTimeout(() => {
            forgeShowing = false;
            gFx.classList.remove('on');
            gGlow.classList.remove('burst');
            swapIco(window.ORANGE_ICONS.orange);
          }, 1000);
          return;
        }
        const ratio = Math.max(0, Math.min(1, Number(p && p.progress) || 0));
        clearTimeout(forgeIdleTimer);
        if (!forgeShowing) {
          forgeShowing = true;
          swapIco('<span class="genprog">' + Math.round(ratio * 100) + '%</span>');
          gFx.classList.add('on');
          gGlow.classList.remove('burst');
          gGlow.classList.add('on');
        } else {
          const el = gIco.querySelector('.genprog');
          if (el) el.textContent = Math.round(ratio * 100) + '%';
        }
        ringTo(ratio);

        forgeIdleTimer = setTimeout(() => {
          forgeShowing = false;
          gFx.classList.remove('on');
          gGlow.classList.remove('on');
          swapIco(window.ORANGE_ICONS.orange);
        }, 15000);
      });
    }
  }
  window.ORANGE_HOME_PROGRESS = { mount };
})();
