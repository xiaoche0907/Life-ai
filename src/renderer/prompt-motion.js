(() => {
  const items = document.currentScript.dataset.items;
  const lift = document.currentScript.hasAttribute('data-lift');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lights = new Map();
  let frame = 0, last = 0, cursor = null, dirty = false;

  function clear(el) {
    el.removeAttribute('data-prompt-glass');
    for (const key of ['--glow-x', '--glow-y', '--glow-opacity', '--pick-scale']) el.style.removeProperty(key);
    lights.delete(el);
  }
  function stop() {
    cancelAnimationFrame(frame);
    for (const el of lights.keys()) clear(el);
    cursor = null;
    frame = last = 0;
  }
  function schedule() {
    dirty = true;
    if (!frame) frame = requestAnimationFrame(update);
  }
  function retarget() {
    dirty = false;
    for (const light of lights.values()) light.active = false;
    if (!cursor) return;
    const { x, y } = cursor;
    const el = document.elementFromPoint(x, y)?.closest(items);
    if (!el || el.closest('.jiggling,.dragging,.holding,.busy,.gtile.del,.gtile.off,.irow.off,:disabled,[aria-disabled="true"]')) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const tx = reduced.matches ? 50 : (x - r.left) / r.width * 100;
    const ty = reduced.matches ? 50 : (y - r.top) / r.height * 100;
    const light = lights.get(el) || { x: tx, y: ty, opacity: 0, speed: 0 };
    const suggestion = el.parentElement?.id === 'promptSuggestions';
    if ((lift || suggestion) && !reduced.matches) {

      const tile = el.matches('.gtile,.dlgGrid .pick');
      const room = suggestion ? 10 : tile ? 5 : el.offsetWidth > el.parentElement.clientWidth * .65 ? 10 : 5;
      light.gain = Math.min(tile ? .078 : .055, room / Math.max(el.offsetWidth, el.offsetHeight, 1));
    }
    Object.assign(light, { active: true, tx, ty });
    lights.set(el, light);
    el.setAttribute('data-prompt-glass', '');
  }


  function update(now) {
    frame = 0;
    if (dirty) retarget();
    const dt = last ? Math.min(.05, (now - last) / 1000) : 1 / 90;
    const follow = reduced.matches ? 1 : 1 - Math.exp(-34 * dt);
    for (const [el, s] of lights) {
      if (!el.isConnected) { clear(el); continue; }
      const target = s.active ? 1 : 0;
      if (s.gain) {

        const k = target > s.opacity ? 41 : 29, decay = Math.exp(-k * dt);
        const diff = s.opacity - target, slope = s.speed + k * diff;
        s.opacity = target + (diff + slope * dt) * decay;
        s.speed = (s.speed - k * slope * dt) * decay;
        el.style.setProperty('--pick-scale', (1 + s.opacity * s.gain).toFixed(5));
      } else {
        s.opacity += (target - s.opacity) * (reduced.matches ? 1 : 1 - Math.exp(-(s.active ? 32 : 21) * dt));
      }
      s.x += (s.tx - s.x) * follow;
      s.y += (s.ty - s.y) * follow;
      if (!s.active && s.opacity < .01) { clear(el); continue; }
      el.style.setProperty('--glow-x', s.x.toFixed(2) + '%');
      el.style.setProperty('--glow-y', s.y.toFixed(2) + '%');
      el.style.setProperty('--glow-opacity', s.opacity.toFixed(3));
      if (!frame && (Math.abs(target - s.opacity) > .005 || Math.abs(s.tx - s.x) + Math.abs(s.ty - s.y) > .1))
        frame = requestAnimationFrame(update);
    }
    last = frame ? now : 0;
  }

  function move(e) {
    if (e.buttons || e.pointerType === 'touch') return;
    if (!lights.size && !e.target.closest(items)) { cursor = null; return; }
    cursor = { x:e.clientX, y:e.clientY };
    schedule();
  }
  function leave() {
    cursor = null;
    if (lights.size) schedule();
  }
  for (const type of ['pointermove', 'pointerover', 'pointerup'])
    document.addEventListener(type, move, { passive:true, capture:true });
  document.addEventListener('scroll', () => { if (cursor) schedule(); }, { passive:true, capture:true });
  document.addEventListener('pointerleave', leave);
  document.addEventListener('pointerdown', e => {

    if (lift && e.button === 0 && e.target.closest('[data-prompt-glass] .heart')) {
      cancelAnimationFrame(frame);
      frame = last = 0;
      return;
    }
    stop();
  }, true);
  for (const type of ['pointercancel', 'visibilitychange', 'dragstart'])
    document.addEventListener(type, stop, true);
  window.addEventListener('blur', stop);
  reduced.addEventListener('change', stop);
})();
