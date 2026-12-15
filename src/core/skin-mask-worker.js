'use strict';

const seg = require('./portrait/seg');
const port = process.parentPort;
let jobs = Promise.resolve();

async function intersect({w,h,reference,sample,dir,subjects,threads}) {
  seg.init(dir,threads);
  if (!seg.has()) return null;
  const mask = new Uint8Array(w*h);
  const people = [], skins=[];
  for (const d of [reference,sample]) {
    const {skin,person} = await seg.skinMap([{w,h,d}],w,h,[]);
    if (subjects) people.push(Uint8Array.from(person, (v,i) => d[i*4+3] >= 245 ? Math.round(v*255) : 0));
    if (subjects) skins.push(Uint8Array.from(skin,v=>Math.round(v*255)));
    let hits = 0;
    for (let i=0; i<mask.length; i++) {
      const prob = d[4*i+3] >= 245 ? Math.round(skin[i]*255) : 0;
      mask[i] = d === reference ? prob : Math.min(mask[i],prob);
      if (mask[i] >= 175) hits++;
    }
    if (!subjects && hits < 72) return null;
  }
  return subjects ? {skin:mask,orig:people[0],ai:people[1],skinRef:skins[0],skinAI:skins[1],w,h} : mask;
}

port.on('message', ({data}) => {
  jobs = jobs.then(async () => {
    try { port.postMessage({id:data.id, mask:await intersect(data)}); }
    catch (err) { port.postMessage({id:data.id, error:String(err.message || err)}); }
  });
});
