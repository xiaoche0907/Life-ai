
module.exports = function packDrawer(bounds, occupied, area, hub, zoom) {
  const gap=6*zoom, b={...bounds};
  if(!occupied.length)return b;
  const sleeve={x:hub.x+12*zoom,y:hub.y+12*zoom,width:Math.max(0,hub.width-24*zoom),height:Math.max(0,hub.height-24*zoom)};
  const obstacles=[sleeve,...occupied];
  const overlap=(a,r)=>a.x<r.x+r.width+gap&&a.x+a.width+gap>r.x&&a.y<r.y+r.height+gap&&a.y+a.height+gap>r.y;
  const xs=[b.x,area.x,area.x+area.width-b.width],ys=[b.y,area.y,area.y+area.height-b.height];
  for(const r of obstacles){xs.push(Math.ceil(r.x+r.width+gap),Math.floor(r.x-b.width-gap));ys.push(Math.ceil(r.y+r.height+gap),Math.floor(r.y-b.height-gap));}
  let best=null,score=Infinity;
  for(const px of xs)for(const py of ys){
    const candidate={...b,x:Math.round(px),y:Math.round(py)};
    if(candidate.x<area.x||candidate.y<area.y||candidate.x+b.width>area.x+area.width||candidate.y+b.height>area.y+area.height||obstacles.some(r=>overlap(candidate,r)))continue;
    const distance=(candidate.x-b.x)**2+(candidate.y-b.y)**2;
    if(distance<score){best=candidate;score=distance;}
  }
  return best||b;
};
