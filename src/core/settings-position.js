'use strict';

module.exports = function settingsPosition(bounds, areas, obstacles) {
  const {width:w,height:h}=bounds;
  let best=null;
  for (const area of areas) {
    if (area.width<w || area.height<h) continue;
    const right=area.x+area.width-w, bottom=area.y+area.height-h;
    const clampX=x=>Math.max(area.x,Math.min(x,right));
    const clampY=y=>Math.max(area.y,Math.min(y,bottom));
    const xs=new Set([area.x,right,clampX(bounds.x)]);
    const ys=new Set([area.y,bottom,clampY(bounds.y)]);
    const occupied=obstacles.filter(b=>b.x<area.x+area.width && b.y<area.y+area.height &&
      b.x+b.width>area.x && b.y+b.height>area.y);
    for (const b of occupied) {
      xs.add(clampX(b.x-w));xs.add(clampX(b.x+b.width));
      ys.add(clampY(b.y-h));ys.add(clampY(b.y+b.height));
    }
    for (const x of xs) for (const y of ys) {
      const distance=(x-bounds.x)**2+(y-bounds.y)**2;
      if (best?.overlap===0 && distance>=best.distance) continue;
      let overlap=0;
      for (const b of occupied) {
        overlap+=Math.max(0,Math.min(x+w,b.x+b.width)-Math.max(x,b.x))*
                 Math.max(0,Math.min(y+h,b.y+b.height)-Math.max(y,b.y));
      }
      if (!best || overlap<best.overlap || (overlap===best.overlap && distance<best.distance)) {
        best={x,y,overlap,distance};
        if (!overlap && !distance) return {x,y};
      }
    }
    if (!best?.overlap && best) break;
  }
  return best ? {x:best.x,y:best.y} : {x:bounds.x,y:bounds.y};
};
