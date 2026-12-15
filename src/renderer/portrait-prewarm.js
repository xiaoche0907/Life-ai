'use strict';
importScripts('portrait-detail.js','portrait-engine.js');


self.onmessage=({data})=>{
  const {C,k,x0,y0}=data,PE=self.PortraitEngine;
  C.faces=C.faces.map(lm=>({lm,g:PE.geom(lm)}));
  const pieces=PE.rtUnit(C,k);
  for(const p of pieces){p.x0+=x0;p.y0+=y0;}
  self.postMessage(pieces,pieces.map(p=>p.d.buffer));
  self.close();
};
