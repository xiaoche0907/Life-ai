



(function () {
  const MIN = 320;
  function attachMove(host, canDragImage) {
    const handle = document.createElement('div');
    handle.className = 'preview-move';
    handle.title = '拖动预览窗，或按住鼠标中键拖动画面';
    handle.setAttribute('aria-label', '移动预览窗');
    host.appendChild(handle);
    const cv = document.getElementById('cv');
    let start = null, moved = false, frame = 0, dx = 0, dy = 0;
    const send = () => {
      frame = 0;
      window.orange.editPreviewMove('move', dx, dy);
    };
    function end() {
      if (!start) return;
      if (frame) { cancelAnimationFrame(frame); send(); }
      const { el, id } = start;
      start = null;
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
      host.classList.remove('preview-moving');
      window.orange.editPreviewMove('end');
    }
    host.addEventListener('pointerdown', e => {
      if (start || !e.isTrusted) return;
      moved = false;
      const el = e.target;
      const canvas = el === cv && (e.button === 1 || (e.button === 0 &&
        (e.altKey || (!e.shiftKey && !e.ctrlKey && !e.metaKey && canDragImage()))));
      if (!canvas && !(el === handle && e.button === 0)) return;
      e.stopPropagation();
      if (el === handle || e.button === 1) e.preventDefault();
      start = { el, id:e.pointerId, x:e.screenX, y:e.screenY };
      el.setPointerCapture(e.pointerId);
      window.orange.editPreviewMove('start');
    }, true);
    host.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      if (!(e.buttons & 5)) { end(); return; }
      dx = e.screenX - start.x;
      dy = e.screenY - start.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; host.classList.add('preview-moving'); }
      if (!frame) frame = requestAnimationFrame(send);
    }, true);

    host.addEventListener('click', e => {
      if (moved && e.target === cv) { e.preventDefault(); e.stopPropagation(); }
      moved = false;
    }, true);
    for (const name of ['pointerup','pointercancel','lostpointercapture'])
      host.addEventListener(name, e => { if (start?.id === e.pointerId) end(); }, true);
    window.addEventListener('blur', end);
  }

  function attach(canDragImage) {
    if (window.__reszDone) return;
    const host = document.getElementById('panel') || document.body;
    if (!host) return;
    window.__reszDone = true;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const st = document.createElement('style');
    st.textContent = [
      '.preview-move { position:absolute; top:5px; left:52%; transform:translateX(-50%); z-index:10;',
      ' width:clamp(44px,100% - 268px,82px); height:28px; cursor:grab; touch-action:none; display:grid; place-items:center; }',
      '.preview-move::before { content:""; width:76%; height:4px; background:#fffc; border-radius:9px;',
      ' box-shadow:0 0 0 3px #0006,0 1px 5px #0008; transition:background .15s, width .15s; pointer-events:none; }',
      '.preview-move:hover::before,.preview-moving .preview-move::before { background:white; width:91%; }',
      '.preview-moving,.preview-moving * { cursor:grabbing!important; }',
      '.rz-handle { position: absolute; right: 2px; bottom: 2px; width: 20px; height: 20px; z-index: 60;',
      '  cursor: nwse-resize; border-radius: 0 0 10px 0; touch-action: none; }',
      '.rz-handle::after { content: ""; position: absolute; right: 4px; bottom: 4px; width: 11px; height: 11px;',
      '  border-right: 2px solid rgba(255,255,255,0.42); border-bottom: 2px solid rgba(255,255,255,0.42);',
      '  border-radius: 0 0 3px 0; transition: border-color 120ms; }',
      '.rz-handle:hover::after, .rz-handle.on::after { border-color: var(--accent, #ff9f0a); }',
    ].join('\n');
    document.head.appendChild(st);
    if (canDragImage) attachMove(host, canDragImage);
    const h = document.createElement('div');
    h.className = 'rz-handle';
    h.title = '拖这里改弹窗大小（拉过会记住）';
    host.appendChild(h);
    let drag = null;


    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isTrusted) return;
      e.preventDefault(); e.stopPropagation();
      try { h.setPointerCapture(e.pointerId); } catch (err) {}
      h.classList.add('on');
      drag = { x: e.screenX, y: e.screenY, w: window.outerWidth || window.innerWidth, h: window.outerHeight || window.innerHeight };
    });
    const up = () => { drag = null; h.classList.remove('on'); };
    window.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!(e.buttons & 1)) { up(); return; }
      e.preventDefault();
      const w = Math.max(MIN, Math.round(drag.w + (e.screenX - drag.x)));
      const hh = Math.max(240, Math.round(drag.h + (e.screenY - drag.y)));
      try { window.resizeTo(w, hh); } catch (err) {}
    });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);

    h.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  window.attachResz = canDragImage => {
    if (document.body) attach(canDragImage);
    else document.addEventListener('DOMContentLoaded', () => attach(canDragImage), { once:true });
  };
})();
