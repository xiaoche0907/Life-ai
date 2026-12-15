

const noSnap = require('./no-snap-cards');
module.exports = function normalize(layout, modules) {
  const cards = layout.cards || (layout.cards = {}), aliases = { 'ai-gen': 'prompt-box', fx: 'fxcombo', composite: 'fxcombo', relight: 'fxcombo' };
  for (const [old, current] of Object.entries(aliases)) {
    const c = cards[old];
    if (c && (!cards[current] || (c.open && !cards[current].open))) cards[current] = { ...c };
    delete cards[old];
  }
  const retired = new Set(['gen', 'align', 'statement', 'refs', 'anti', 'colorcal', 'layout', '__hub']);

  if (Number(layout.schemaV) >= 46) retired.delete('refs');
  for (const [id, c] of Object.entries(cards)) {
    const def = modules[id];
    if (retired.has(id) || !def || def.hidden || def.disabled) { delete cards[id]; continue; }
    if (c.miniBack || c.mini || (c.w <= 100 && c.h <= 100)) {
      Object.assign(c, c.miniBack || { w: def.width, h: def.height, zoom: 1 }, { open: false });
    }
    if (noSnap.has(id)) { delete c.dock; delete c.dockWith; }
    if (noSnap.has(c.dockWith?.id)) delete c.dockWith;
    c.mini = false; c.miniBack = null; c.miniHome = null;
  }
  if (Array.isArray(layout.stacks)) {
    const used = new Set();
    layout.stacks = layout.stacks.map(s => {
      const remap = list => [...new Set((list || []).map(id => aliases[id] || id))].filter(id => !noSnap.has(id) && cards[id]?.open && !used.has(id));
      const members = remap(s.members), order = remap(s.order).filter(id => members.includes(id));
      for (const id of members) if (!order.includes(id)) order.push(id);
      if (members.length > 1) members.forEach(id => used.add(id));
      const active = aliases[s.active] || s.active;
      return { ...s, members, order, active: members.includes(active) ? active : order[0] };
    }).filter(s => s.members.length > 1);
  }
  return layout;
};
