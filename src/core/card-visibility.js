function rescuePosition(bounds, screen) {
  const { x, y, width, height } = bounds;
  const displays = screen.getAllDisplays();
  if (!displays.length || displays.some(({ bounds: d }) =>
    x < d.x + d.width && x + width > d.x && y < d.y + d.height && y + height > d.y
  )) return null;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  return {
    x: area.x + Math.max(0, Math.round((area.width - width) / 2)),
    y: area.y + Math.max(0, Math.round((area.height - height) / 2))
  };
}

function recover(win, ctx, screen) {
  if (win.isDestroyed() || !win.isVisible() || win.isMinimized() || win._miniAt ||
      ctx.isGathered?.() || ctx.cardInStack?.(win._cardId) || ctx.cardGestureActive?.()) return false;
  const b = win.getBounds(), target = rescuePosition(b, screen);
  if (!target) return false;
  ctx.moveWin(win, target.x, target.y);
  const { x, y } = win.getBounds();
  const card = ctx.config.cards[win._cardId];
  if (card) {
    Object.assign(card, { x, y });
    ctx.saveConfig();
  }
  ctx.dlog?.('[recover] ' + win._cardId + ' (' + b.x + ',' + b.y + ') → (' + x + ',' + y + ')');
  return true;
}

function watch(win, ctx, screen) {
  let timer;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed() || !win.isVisible()) return;
      if (ctx.cardGestureActive?.()) return schedule();
      recover(win, ctx, screen);
    }, 400);
  };
  win.on('move', schedule);
  win.on('show', schedule);
  win.once('closed', () => clearTimeout(timer));
}

module.exports = { rescuePosition, recover, watch };
