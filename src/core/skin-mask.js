'use strict';

const { app, ipcMain, utilityProcess } = require('electron');
const path = require('path');
const {pathToFileURL} = require('url');
const ctx = require('./ctx');
let worker, idle, seq = 0;
const requests = new Map();

function stop(child) {
  if (worker !== child) return;
  worker = null;
  clearTimeout(idle);
  for (const done of requests.values()) done(null);
  try { child.kill(); } catch {}
}

function start() {
  const child = utilityProcess.fork(path.join(__dirname,'skin-mask-worker.js'), [],
    {stdio:'ignore',serviceName:'Life-ai 肤色校准'});
  child.on('message', ({id,mask,error}) => {
    if (error) ctx.dlog?.('[skin] ' + error);
    requests.get(id)?.(mask || null);
  });
  child.once('exit', () => stop(child));
  child.once('error', () => stop(child));
  return child;
}

ipcMain.handle('imgwork-skin', (e, data) => {
  if (e.sender.getURL() !== pathToFileURL(path.join(ctx.SRC,'renderer','imgwork.html')).href) return null;
  return measure(data);
});
function measure(data){
  const {w,h,reference,sample} = data || {};
  if (![w,h].every(v => Number.isInteger(v) && v >= 8 && v <= 512) ||
      ![sample,reference].every(a => ArrayBuffer.isView(a) && a.length === 4*w*h)) return null;
  const dir = app.isPackaged ? path.join(process.resourcesPath,'split-models') : path.join(ctx.SRC,'..','vendor','split-models');
  clearTimeout(idle);
  const child = worker ||= start();
  const id = ++seq;
  return new Promise(resolve => {
    const timer = setTimeout(() => stop(child), 5000);
    requests.set(id, mask => {
      clearTimeout(timer);
      requests.delete(id);
      resolve(mask);
      if (!requests.size && child === worker) idle = setTimeout(() => stop(child),45000);
    });
    const pressure = require('./studio-load').current();
    const threads = pressure.compact ? (pressure.threads<=2 ? 1 : 2) : 4;
    try { child.postMessage({id,dir,w,h,reference,sample,threads,subjects:data.subjects===true}); }
    catch { stop(child); }
  });
}
module.exports={measure,releaseIdle(){if(worker&&!requests.size)stop(worker);}};
app.on('before-quit', () => { if (worker) stop(worker); });
