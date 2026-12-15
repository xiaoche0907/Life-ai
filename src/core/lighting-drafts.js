const {app,ipcMain,BrowserWindow}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

module.exports=function installDrafts(captures,owner){
  const pending=new Map();


  ipcMain.on('card-task-busy',(e,on)=>{
    const win=BrowserWindow.fromWebContents(e.sender);
    if(win?._cardId!=='fxcombo')return;
    const frames=win._lightingFrames??=new Set();
    if(on)frames.add(owner(e));else frames.delete(owner(e));
    win._localTaskBusy=frames.size>0;
  });
  async function handle(event,p){
    const dir=path.join(app.getPath('userData'),'lighting-drafts');
    const file=path.join(dir,p.mode+'.bin');
    if(p.action==='clear'){
      await fs.rm(file,{force:true});
      return {ok:true};
    }
    if(p.action==='save'){
      const capture=p.capture?captures.get(p.capture):null;
      if(p.capture&&capture?.owner!==owner(event))throw Error('原 PS 画面已失效');
      const link=capture&&{docId:capture.docId,docW:capture.docW,docH:capture.docH,session:capture.session,
        crop:capture.crop,maskBounds:capture.maskBounds};
      const mask=capture?.maskPath?await fs.readFile(capture.maskPath):Buffer.alloc(0);
      const meta=Buffer.from(JSON.stringify({version:1,meta:p.meta,link,maskSize:mask.length,size:p.bytes.byteLength}));
      if(!p.bytes.byteLength||meta.length>4e6)throw Error('场景数据异常');
      const header=Buffer.alloc(4);header.writeUInt32BE(meta.length);
      await fs.mkdir(dir,{recursive:true});
      const temp=file+'.tmp';
      try{

        const out=await fs.open(temp,'w');
        try{
          await out.writeFile(header);await out.writeFile(meta);
          await out.writeFile(mask);await out.writeFile(p.bytes);
          await out.sync();
        }finally{await out.close();}
        await fs.rename(temp,file);
      }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
      return {ok:true};
    }
    if(p.action!=='load')throw Error('无效的草稿操作');
    let data;
    try{data=await fs.readFile(file);}catch(e){if(e.code==='ENOENT')return {ok:true};throw e;}
    const offset=4+data.readUInt32BE(0);
    if(offset>data.length||offset>4e6+4)throw Error('打光草稿不完整');
    const {version,meta,link,maskSize,size}=JSON.parse(data.toString('utf8',4,offset));
    if(version!==1||meta?.mode!==p.mode||!Number.isSafeInteger(maskSize)||maskSize<0||offset+maskSize+size!==data.length)
      throw Error('打光草稿不完整');
    let capture=null;
    if(link){
      capture=randomUUID();
      const maskPath=maskSize?path.join(app.getPath('temp'),'orange-light-'+capture+'.mask'):null;
      if(maskPath)await fs.writeFile(maskPath,data.subarray(offset,offset+maskSize));
      captures.set(capture,{owner:owner(event),docId:link.docId,docW:link.docW,docH:link.docH,
        session:link.session,crop:link.crop,maskBounds:link.maskBounds,maskPath});
    }
    return {ok:true,meta,capture,bytes:data.subarray(offset+maskSize)};
  }
  ipcMain.handle('studio-draft',(event,p)=>{
    if(!['portrait','space'].includes(p?.mode))return {ok:false,error:'打光模式无效'};
    const task=(pending.get(p.mode)||Promise.resolve()).then(()=>handle(event,p))
      .catch(e=>({ok:false,error:e.message})).finally(()=>{if(pending.get(p.mode)===task)pending.delete(p.mode);});
    pending.set(p.mode,task);
    return task;
  });
};
