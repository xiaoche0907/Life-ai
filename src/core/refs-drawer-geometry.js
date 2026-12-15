

module.exports = function drawerBounds(hub, anchor, area, count, zoom = 1, options = {}) {
  const sleeveVertical = options.orientation ? options.orientation === 'vertical' : hub.height > hub.width;
  const vertical = !sleeveVertical;
  const tile = options.tile || 72;
  const slots = Math.min(options.maxSlots || 10, Math.max(1, count + 1));
  const length = (slots * tile + (slots - 1) * 8 + 24) * zoom;
  let width = Math.min(area.width, Math.round((vertical ? tile + 24 : length / zoom) * zoom));
  let height = Math.min(area.height, Math.round((vertical ? length / zoom : tile + 24) * zoom));
  const ax = hub.x + anchor.x * zoom, ay = hub.y + anchor.y * zoom;




  const mapped = ({ left:'right', right:'left', top:'bottom', bottom:'top' })[options.edge];
  const alongWith = sleeveVertical ? ['right','left'] : ['bottom','top'];
  let side = mapped && alongWith.indexOf(mapped) >= 0 ? mapped : (sleeveVertical ? 'right' : 'bottom');
  const opposite={left:'right',right:'left',top:'bottom',bottom:'top'};
  const room={left:hub.x-area.x+6*zoom,right:area.x+area.width-hub.x-hub.width+6*zoom,top:hub.y-area.y+6*zoom,bottom:area.y+area.height-hub.y-hub.height+6*zoom};
  const needed=side==='left'||side==='right'?width:height;
  if(needed>room[side]&&room[opposite[side]]>room[side])side=opposite[side];

  if(side==='left'||side==='right')width=Math.max(1,Math.min(width,Math.floor(room[side])));
  else height=Math.max(1,Math.min(height,Math.floor(room[side])));
  let x = side === 'right' ? hub.x + hub.width - 6 * zoom : side === 'left' ? hub.x - width + 6 * zoom : ax - 12 * zoom;
  let y = side === 'bottom' ? hub.y + hub.height - 6 * zoom : side === 'top' ? hub.y - height + 6 * zoom : ay - 12 * zoom;
  return { x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))), y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - height))), width, height, vertical, side, tile };
};
