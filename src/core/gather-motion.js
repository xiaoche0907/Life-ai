'use strict';

const { createHash } = require('node:crypto');



function flightAreas(displays, cards, cx, cy) {
  const areas = [];
  for (const display of displays) {
    const b = display.bounds;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const ids = new Set();
    for (const card of cards) {
      const { x, y, sw, sh } = card;
      const fixed = card.id === '__hub';
      const dx = fixed ? 2 : Math.ceil(sw * .02) + 2;
      const dy = fixed ? 2 : Math.ceil(sh * .02) + 2;
      const l = Math.max(b.x, Math.min(x, fixed ? x : cx) - dx);
      const r = Math.min(b.x + b.width, Math.max(x + sw, fixed ? x + sw : cx) + dx);
      const t = Math.max(b.y, Math.min(y, fixed ? y : cy) - dy);
      const d = Math.min(b.y + b.height, Math.max(y + sh, fixed ? y + sh : cy) + dy);
      if (!(r > l && d > t)) continue;
      ids.add(card.idx);
      left = Math.min(left, l); right = Math.max(right, r);
      top = Math.min(top, t); bottom = Math.max(bottom, d);
    }
    if (!ids.size) continue;
    const width = Math.min(b.width, Math.max(64, Math.ceil(right) - Math.floor(left)));
    const height = Math.min(b.height, Math.max(64, Math.ceil(bottom) - Math.floor(top)));
    const x = Math.min(Math.floor(left), b.x + b.width - width);
    const y = Math.min(Math.floor(top), b.y + b.height - height);
    areas.push({ display, ids, bounds: { x, y, width, height } });
  }
  return areas;
}

function sameBounds(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function frameKey(card, bmp) {
  return [card.bw, card.bh, card.sw, card.sh, createHash('sha256').update(bmp).digest('base64')].join('/');
}

module.exports = { flightAreas, sameBounds, frameKey };
