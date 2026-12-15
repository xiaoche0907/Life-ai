



(function () {
  'use strict';
  const MAX = 48;
  const EDGE = 2400;
  const done = new Map();
  const busy = new Map();
  function hueData(d) {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = -0.574 * r + 1.430 * g + 0.144 * b;
      d[i + 1] = 0.426 * r + 0.430 * g + 0.144 * b;
      d[i + 2] = 0.426 * r + 1.430 * g - 0.856 * b;
    }
    return d;
  }
  function touch(url) { const v = done.get(url); if (v) { done.delete(url); done.set(url, v); } return v || ''; }
  function keep(url, out) {
    done.set(url, out);
    while (done.size > MAX) { const k = done.keys().next().value; const v = done.get(k); done.delete(k); try { URL.revokeObjectURL(v); } catch (e) {} }
  }
  function hueUrl(url) {
    if (!url) return Promise.reject(new Error('empty'));
    const hit = touch(url);
    if (hit) return Promise.resolve(hit);
    if (busy.has(url)) return busy.get(url);
    const p = new Promise((ok, no) => {
      const im = new Image();
      im.onerror = () => no(new Error('load'));
      im.onload = () => {
        try {
          const s = Math.min(1, EDGE / Math.max(im.naturalWidth, im.naturalHeight, 1));
          const w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(im, 0, 0, w, h);
          const id = g.getImageData(0, 0, w, h);
          hueData(id.data);
          g.putImageData(id, 0, 0);
          c.toBlob((b) => { if (!b) return no(new Error('encode')); const out = URL.createObjectURL(b); keep(url, out); ok(out); }, 'image/jpeg', 0.9);
        } catch (e) { no(e); }
      };
      im.src = url;
    });
    busy.set(url, p);
    const clear = () => { busy.delete(url); };
    p.then(clear, clear);
    return p;
  }
  window.AntiView = {
    isFlip: (am) => am === 1 || am === 3,
    isHue: (am) => am === 2 || am === 3,
    cached: touch,
    hueUrl,
    hueData,
  };
})();
