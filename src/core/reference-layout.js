'use strict';

const { BrowserWindow, screen } = require('electron');
const ctx = require('./ctx');



function rememberHeight(win, drag) {
  if (!drag?.moved || (drag.mode !== 'top' && drag.mode !== 'bottom')) return;
  const card = ctx.config.cards.refs;
  const [, height] = ctx.realSizeOf(win) || win.getSize();
  if (!card || drag.h === height) return;
  const key = win._refsOpen ? 'refsExpandedHeight' : 'refsFoldedHeight';
  const css = height / (win._rz.zoom || 1);
  if (Math.ceil(css) >= win._fitH) delete card[key];
  else card[key] = css;
  win._growH = win._refsOpen ? Math.max(0, height - (win._refsCollapsed || height)) : 0;
}

function fitHeight(natural, chosen, zoom) {
  const max = Math.ceil(Math.min(1400, natural) * zoom);
  return chosen > 0 ? Math.min(max, Math.round(chosen * zoom)) : max;
}

function fitReferences(event, metrics) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win !== ctx.cardWins.refs || win.isDestroyed() || !win._rz) return;
  const { width, base, extra } = metrics || {};
  if (![width, base, extra].every(Number.isFinite) || width <= 0 || base <= 0 || extra < 0) return;
  win._refsOpen = extra > 0;
  win._fitW = Math.ceil(width);
  win._fitH = Math.ceil(base + extra);
  if (!win.isVisible() || win._miniAt || ctx.cardInStack?.('refs')) return;
  if (win._sgBusy || win._rz.start || ctx.cardGestureActive?.()) return { defer: true };

  const zoom = win._rz.zoom || 1;
  const b = win.getBounds(), [minW, minH] = win.getMinimumSize();
  const display = screen.getDisplayMatching(b), area = display.workArea;
  const real = ctx.realSizeOf(win);
  const [currentW, currentH] = real || win.getSize();
  const tolerance = Number.isInteger(display.scaleFactor) ? 0 : real ? 1 : 2;
  const nextW = Math.max(minW, Math.min(currentW, Math.ceil(win._fitW * zoom)));
  const saved = ctx.config.cards.refs;
  const collapsed = Math.max(minH, fitHeight(base, saved?.refsFoldedHeight, zoom));
  win._refsCollapsed = collapsed;
  const available = Math.max(collapsed, area.y + area.height - b.y);
  const target = extra ? Math.max(Math.ceil(124 * zoom), fitHeight(base + extra, saved?.refsExpandedHeight, zoom)) : collapsed;
  const nextH = Math.min(available, target);
  if (Math.abs(nextW - currentW) > tolerance || Math.abs(nextH - currentH) > tolerance) {
    const busy = win._sgBusy;
    win._sgBusy = true;
    try { ctx.resizeCard(win, nextW, nextH); } finally { win._sgBusy = busy; }
  }
  const [w, h] = ctx.realSizeOf(win) || win.getSize();
  win._authSize = [w, h];
  win._growH = Math.max(0, h - collapsed);
  if (!saved || saved.w !== w || saved.h !== h - win._growH || saved.zoom !== zoom) win._saveSize?.();
}

module.exports = fitReferences;
module.exports.rememberHeight = rememberHeight;
