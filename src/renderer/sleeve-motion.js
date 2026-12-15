(() => {
  const grid = document.getElementById('grid');
  const glow = document.createElement('span');
  glow.id = 'sleeveGlint';
  glow.setAttribute('aria-hidden','true');
  const mask = document.createElement('span');
  mask.id = 'sleeveGlintMask';
  mask.appendChild(glow);
  grid.before(mask);
  let origin, light = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const springs = new Map();
  let frame = 0, last = 0, point = null, dirty = false, tiles = null;
  const blocked = () => reduced.matches || document.hidden ||
    document.body.matches('.sorting,.folding,.folded,.sleeve-moving');
  function schedule() {
    dirty = true;
    if (!frame) frame = requestAnimationFrame(update);
  }
  function release() {
    point = null;
    if (springs.size || light) schedule();
  }
  function reset() {
    cancelAnimationFrame(frame);
    for (const el of springs.keys()) clear(el);
    springs.clear();
    frame = last = 0;
    tiles = point = light = null;
    glow.style.opacity='0';
  }
  function clear(el) {
    for (const k of ['--lift','--shine','--mx','--my']) el.style.removeProperty(k);
  }
  function target() {
    dirty = false;
    for (const s of springs.values()) s.to = 0;
    if (!point) return;
    if (!tiles) {
      origin = grid.parentElement.getBoundingClientRect();
      tiles = Array.from(grid.children, el => {
        const r = el.getBoundingClientRect();
        return { el, x:r.left+r.width/2, y:r.top+r.height/2, size:el.offsetWidth };
      });
    }
    const tx=point.x-origin.left, ty=point.y-origin.top;
    if (!light) light={x:tx,y:ty};
    light.tx=tx;
    light.ty=ty;
    for (const {el,x,y,size} of tiles) {
      if (!size || el.matches('.busy,:disabled')) continue;
      const dx = (point.x-x)/size, dy = (point.y-y)/size;
      const d = Math.max(Math.abs(dx),Math.abs(dy));
      if (d >= 1) continue;
      let s = springs.get(el);
      if (!s) {
        s = { value:0, speed:0 };
        springs.set(el,s);
      }
      const t = Math.min(1,Math.max(0,(d-.32)/.68));
      s.to = (1-t*t*(3-2*t)) * (point.down ? .38 : 1);
      s.gain = Math.min(.085,8/size);
      el.style.setProperty('--mx',Math.round(50+dx*88)+'%');
      el.style.setProperty('--my',Math.round(50+dy*88)+'%');
    }
  }
  function update(now) {
    if (blocked()) return reset();
    frame = 0;
    const dt = last ? Math.min(.05,(now-last)/1000) : 1/90;
    if (dirty) target();
    if (light) {
      const alpha = 1-Math.exp(-34*dt);
      light.x += (light.tx-light.x)*alpha;
      light.y += (light.ty-light.y)*alpha;
      glow.style.transform='translate3d('+light.x+'px,'+light.y+'px,0) translate(-50%,-50%)';
      glow.style.opacity=point ? '1' : '0';
      if (!point) light=null;
      else if (Math.abs(light.tx-light.x)+Math.abs(light.ty-light.y)>.15) frame=requestAnimationFrame(update);
    }
    for (const [el,s] of springs) {
      const k = s.to > s.value ? 41 : 29, ease = Math.exp(-k*dt);
      const diff = s.value - s.to, slope = s.speed + k*diff;
      s.value = s.to + (diff+slope*dt)*ease;
      s.speed = (s.speed-k*slope*dt)*ease;
      if (Math.abs(s.value-s.to)<.001 && Math.abs(s.speed)<.04) {
        s.value=s.to;
        s.speed=0;
        if (!s.to) { clear(el); springs.delete(el); continue; }
      } else if (!frame) frame = requestAnimationFrame(update);
      el.style.setProperty('--lift',(1+s.value*s.gain).toFixed(5));
      el.style.setProperty('--shine',s.value.toFixed(3));
    }
    last = frame ? now : 0;
  }
  function move(e) {
    if (blocked() || e.pointerType==='touch') return;
    point={x:e.clientX,y:e.clientY,down:e.buttons===1};
    schedule();
  }
  for (const type of ['pointerenter','pointermove','pointerdown','pointerup']) grid.addEventListener(type,move,{passive:true});
  for (const type of ['pointerleave','pointercancel']) grid.addEventListener(type,release);
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',reset);
  reduced.addEventListener('change',reset);
  function measure(){ tiles=null; if(point) schedule(); }
  grid.addEventListener('scroll',measure,{passive:true});
  const observer = new ResizeObserver(measure);
  function observeTiles(){
    observer.disconnect();
    observer.observe(grid);
    for (const el of grid.children) observer.observe(el);
    measure();
  }
  observeTiles();
  new MutationObserver(observeTiles).observe(grid,{childList:true});
  new MutationObserver(()=>blocked()?reset():measure()).observe(document.body,{attributes:true,attributeFilter:['class']});
})();
