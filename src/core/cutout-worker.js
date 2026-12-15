const { app, utilityProcess } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const modelstore = require('./modelstore');
const ctx = require('./ctx');
const MODEL_DIR = () => (app.isPackaged ? path.join(process.resourcesPath, 'split-models') : path.join(ctx.SRC, '..', 'vendor', 'split-models'));

function makeWorker(onExit) {
  const w = utilityProcess.fork(path.join(__dirname, 'split-worker.js'), [], { stdio: 'pipe', serviceName: 'Life-ai 抠图' });
  const pend = new Map(); let seq = 0, errTail = '';
  w.stderr && w.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  w.on('message', (m) => {
    const p = pend.get(m.id); if (!p) return;
    if (m.progress || m.note) return;
    pend.delete(m.id); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
  });
  w.on('exit', (code) => {
    for (const p of pend.values()) p.reject(new Error('抠图工作进程退出（' + code + '）' + (errTail ? '：' + errTail.split('\n').filter(Boolean).slice(-1)[0] : '')));
    pend.clear();
    onExit?.(w);
  });
  const call = (op, args) => new Promise((resolve, reject) => { const id = ++seq; pend.set(id, { resolve, reject }); w.postMessage({ id, op, args }); });
  return { w, call, inited: call('init', modelstore.initArgs(MODEL_DIR())) };
}

async function pickImageObject({rgba,w,h,x,y}) {
  const needed=modelstore.need(['point'],'点选打光主体');
  if(needed)return needed;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||Math.max(w,h)>2048||rgba?.length!==w*h*4||
      ![x,y].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw new Error('点选画面或位置无效');
  const dir=await fs.promises.mkdtemp(path.join(app.getPath('temp'),'orange-pick-'));
  const rawPath=path.join(dir,'source.raw'),outPath=path.join(dir,'mask.raw');
  let job;
  try {
    await fs.promises.writeFile(rawPath,Buffer.from(rgba));
    job=makeWorker();await job.inited;
    await job.call('loadLayer',{rawPath,w,h,comp:4});
    await job.call('samPrep',{});
    await job.call('samClick',{x,y,add:false});
    const {cover}=await job.call('finalize',{mode:'objects',outPath,fullW:w,fullH:h});
    if(!cover)throw new Error('该位置没有识别到物体，请点在主体内部');
    return {ok:true,w,h,mask:await fs.promises.readFile(outPath)};
  } finally {
    if(job)job.w.kill();
    await Promise.all([rawPath,outPath].map(file=>fs.promises.unlink(file).catch(()=>{})));
    await fs.promises.rmdir(dir).catch(()=>{});
  }
}

module.exports={makeWorker,pickImageObject};
