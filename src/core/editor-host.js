'use strict';
const {app,ipcMain,protocol,screen} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const ctx = require('./ctx');
const types = {
  reel: ['OrangeReelPreview','reel','task.json'],
  collage: ['OrangeLayoutPreview','board','project.json']
};
if(!app.isReady()) protocol.registerSchemesAsPrivileged([{scheme:'reel', privileges:{
  standard:true,secure:true,supportFetchAPI:true,corsEnabled:true
}}]);

function options(id, opts) {
  if(!Object.hasOwn(types,id)) return;
  opts.transparent=false;
  opts.focusable=true;
  opts.backgroundColor=id==='reel'?'#141519':'#1c1d20';
  Object.assign(opts.webPreferences,{
    preload:path.join(__dirname,id,'preload.js'),sandbox:true,partition:'persist:orange-'+id
  });
}

function maximize(win) {
  const b=win.getBounds(), area=screen.getDisplayMatching(b).workArea;
  const restore=win._editorBack && ['x','y','width','height'].every(k=>Math.abs(b[k]-area[k])<=2);
  const dest=restore ? win._editorBack : area;
  win._editorBack=restore ? null : b;
  win._authSize=[dest.width,dest.height];
  win.setBounds(dest);
  win._authSize=win.getSize();
  win._saveSize?.();
}

function attach(id,win) {
  if(!Object.hasOwn(types,id)) return;
  const [legacy,prefix,filename]=types[id];
  const base=path.join(app.getPath('userData'),id);
  const previous=path.join(app.getPath('appData'),legacy);
  const archive=require('./editor-projects')(base,previous,filename);
  const surface=win.webContents;
  const channels=[];
  let requests=0, exporting=false;
  const busy=()=>{win._localTaskBusy=exporting || requests>0 || !!win._editorRunning};
  const allowed=e=>!win.isDestroyed() && e.sender===surface && e.senderFrame===surface.mainFrame;
  win._editorCard=true;
  win.setMenu(null);
  surface.setWindowOpenHandler(()=>({action:'deny'}));
  surface.on('will-navigate',e=>e.preventDefault());
  const handle=(name,fn)=>{
    const topic=prefix+':'+name;
    ipcMain.handle(topic,async(e,...args)=>{
      if(!allowed(e)) return {error:'当前卡牌已关闭'};
      requests++;busy();
      try{
        await ready;
        const value = await fn(...args);
        if(name==='begin' && value) exporting=true;
        return {value};
      }catch(error){return {error:error.message||'操作失败'}}
      finally{
        if(name==='abort'||name==='end') exporting=false;
        requests--;busy();
      }
    });
    channels.push(topic);
  };
  const control=cmd=>{
    if(cmd==='max' && !ctx.config.locked && !ctx.config.layoutLock) maximize(win);
    if(cmd==='min') ctx.returnCardToSleeve(id);
    if(cmd==='close') win.close();
  };
  const mount=id==='reel'?require('./reel/main'):require('./collage/main');
  const api=mount({win,handle,base,previous,archive,control});
  const ready=fs.mkdir(path.join(base,'projects'),{recursive:true}).then(()=>api.init?.());
  ready.catch(e=>ctx.dlog?.('[editor] '+id+' '+e.message));
  const status=(e,open,dirty,running)=>{
    if(!allowed(e))return;
    win._editorProject=!!open;
    win.hasEdits=!!dirty;
    win._editorRunning=!!running;
    busy();
  };
  ipcMain.on(prefix+':state',status);
  win.on('hide',()=>{if(!surface.isDestroyed())surface.send(prefix+':pause')});
  surface.on('render-process-gone',()=>{if(!win.isDestroyed())win.destroy()});
  win.once('closed',()=>{
    for(const key of channels)ipcMain.removeHandler(key);
    ipcMain.removeListener(prefix+':state',status);
    Promise.resolve(api.dispose?.()).catch(e=>ctx.dlog?.('[editor] '+id+' '+e.message));
  });
}


function openMedia(argv) {
  if(!Array.isArray(argv) || !app.isReady() || !ctx.openCard) return false;
  const args=argv.slice(process.defaultApp ? 2 : 1);
  if(!args.length) return false;
  const media=require('../renderer/reel/media');
  const files=args.filter(f=>typeof f==='string' && path.isAbsolute(f) && media.kind(path.basename(f)));
  if(!files.length) return false;
  const card=ctx.openCard('reel',null,true);
  if(!card?._reelImport) return false;
  card._reelImport(files);
  return true;
}
module.exports={options,attach,openMedia};

