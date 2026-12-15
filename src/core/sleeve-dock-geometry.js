const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
function position(bounds, area, edge, offset = 0, inset = 12) {
  if (edge === 'top') return { x: clamp(area.x + offset, area.x - inset, area.x + area.width - bounds.width + inset), y: area.y + area.height + 3 - inset };
  if (edge === 'bottom') return { x: clamp(area.x + offset, area.x - inset, area.x + area.width - bounds.width + inset), y: area.y - bounds.height - 3 + inset };
  if (edge === 'left') return { x: area.x + area.width + 3 - inset, y: clamp(area.y + offset, area.y - inset, area.y + area.height - bounds.height + inset) };
  return { x: area.x - bounds.width - 3 + inset, y: clamp(area.y + offset, area.y - inset, area.y + area.height - bounds.height + inset) };
}
function nearest(bounds, areas, inset = 12, threshold = 18) {
  let best = null;
  for (const edge of ['top', 'bottom', 'left', 'right']) {
    const area = areas[edge]; if (!area) continue;
    const offset = edge === 'top' || edge === 'bottom' ? bounds.x - area.x : bounds.y - area.y;
    const p = position(bounds, area, edge, offset, inset);
    const distance = Math.hypot(p.x - bounds.x, p.y - bounds.y);
    if (distance <= threshold && (!best || distance < best.distance)) best = { ...p, edge, offset, distance };
  }
  return best;
}
module.exports = { position, nearest };
