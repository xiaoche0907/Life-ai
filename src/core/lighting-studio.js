const { app, ipcMain, nativeImage, dialog } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const ctx = require('./ctx');
const { sourcePng } = require('./mask-image');
const { guidance, rolesFor, labelFor, inspectFiles, identifyMaps, usablePortraitMaps, sample } = require('./lighting-maps');
const { lightingRoute } = require('./lighting-route');
const { placedBounds } = require('./image-operations');

const captures = new Map();
const busy = new Set();
const activeRequests = new Map();
ipcMain.on('studio-map-choice',(event,p)=>{
  const active=activeRequests.get(owner(event)+'/'+p?.id);
  if(!active)return;
  if(p.cancel)active.cancel();
  else if(active.token===p.token)active.choose?.(p);
});
const owner = event => [event.sender.id, event.processId, event.frameId].join('/');
require('./lighting-drafts')(captures,owner);
const modes = { space: '空间打光', portrait: '人像打光' };
const handled = fn => async (...args) => {
  try { return await fn(...args); }
  catch (err) { return { ok: false, error: err.message || String(err) }; }
};
async function release(id) {
  const cap = captures.get(id);
  if (!cap) return;
  captures.delete(id);
  if (cap.maskPath) await fs.unlink(cap.maskPath).catch(() => {});
}
ipcMain.on('studio-release', (e,id) => { if (captures.get(id)?.owner === owner(e)) void release(id); });
app.on('will-quit', () => {
  for (const cap of captures.values()) if (cap.maskPath) {
    try { require('node:fs').unlinkSync(cap.maskPath); } catch {}
  }
});
async function ps(action, params) {
  const r = await ctx.sendToPSAwait({ action, params }, 45000);
  if (!r.ok || !r.result || r.result.ok === false) throw new Error(r.error || r.result?.error || 'Photoshop 未完成操作');
  return r.result;
}
ipcMain.handle('studio-capture', handled(async (e,options) => {
  const state = await ps('docState', {});
  if (!state.docId) throw new Error('请先打开 Photoshop 文档');
  if(options?.docId && state.docId!==options.docId)throw new Error('原文档已切换，请重新读取');
  const id = randomUUID(), raw = path.join(app.getPath('temp'),'orange-light-'+id+'.raw');
  const maskPath = state.selection && !options?.fullDocument ? raw+'.mask' : null;
  let complete = false;
  try {
    let mask, selection;
    if (maskPath) {
      await fs.writeFile(maskPath,'');
      mask = await ps('captureMaskedInput',{maskPath});
      if (mask.docId !== state.docId || !mask.maskBounds) throw new Error('选区已发生变化，请重新读取');
      const b=mask.maskBounds;
      selection={left:b.left,top:b.top,right:b.left+b.width,bottom:b.top+b.height};
    }
    await fs.writeFile(raw,'');
    const cap = await ps('captureOperationImage',{source:'canvas',docId:state.docId,selection,rawPath:raw,maxEdge:0});
    if (cap.docId !== state.docId || (mask && (cap.session !== mask.session || cap.docW !== mask.docW || cap.docH !== mask.docH))) throw new Error('取图期间文档发生变化');
    const bytes=sourcePng(await fs.readFile(raw),cap);
    captures.set(id,{owner:owner(e),docId:cap.docId,session:cap.session,docW:cap.docW,docH:cap.docH,crop:cap.crop,maskPath,maskBounds:mask?.maskBounds});
    complete=true;
    return {ok:true,id,bytes};
  } finally {
    await fs.unlink(raw).catch(()=>{});
    if (!complete && maskPath) await fs.unlink(maskPath).catch(()=>{});
  }
}));



ipcMain.handle('studio-check-light',handled(async(e,{id,full=false})=>{
  const cap=captures.get(id);
  if(!cap||cap.owner!==owner(e))throw Error('请重新读取原 PS 画面');
  const state=await ps('docState',{});
  if(state.docId!==cap.docId)throw Error('请切回读取打光时的 PS 文档，再贴回');
  const rawPath=path.join(app.getPath('temp'),'orange-light-check-'+randomUUID()+'.raw');
  try{
    await fs.writeFile(rawPath,'');
    const current=await ps('captureOperationImage',{source:'canvas',docId:cap.docId,selection:cap.crop,rawPath,maxEdge:full?0:1280});
    if(current.session!==cap.session||current.docId!==cap.docId||current.docW!==cap.docW||current.docH!==cap.docH||
      ['left','top','right','bottom'].some(k=>cap.crop[k]!==current.crop[k]))
      throw Error('PS 文档或画布尺寸已变，请重新读取画面');
    const {srcWidth,srcHeight,width,height,components,x,y}=current;
    const raw=await fs.readFile(rawPath);
    const bytes=!x&&!y&&width===srcWidth&&height===srcHeight&&[3,4].includes(components)&&raw.length===width*height*components
      ?await require('sharp')(raw,{raw:{width,height,channels:components}}).png({compressionLevel:1}).toBuffer()
      :sourcePng(raw,current);
    return {ok:true,bytes};
  }finally{await fs.unlink(rawPath).catch(()=>{});}
}));
ipcMain.handle('studio-route',()=>lightingRoute(ctx.getGenerationSettings('fxcombo')));
async function generateMaps(e,p,settings,priorTask) {
  if (!modes[p.mode]) throw new Error('未知打光模式');
  const key=owner(e)+'/'+p.mode;
  if(busy.has(key)) throw new Error('本卡有生成任务正在进行');
  const {provider,model:found,size:outputSize,ratios}=lightingRoute(settings,p.route);
  if(!found) throw new Error('请在卡片顶部选择支持 Banana 3 的渠道');
  if(typeof p.input!=='string' || !p.input.length || p.input.length>32*1024*1024) throw new Error('辅助图输入无效');
  const inputImage=p.input,inputMime=p.inputMime||'image/png';
  if(!['image/png','image/jpeg','image/webp'].includes(inputMime))throw new Error('打光参考图格式无效');
  if(!ratios.includes(p.ratio))throw new Error('生成比例与当前渠道不符，请重新选择分辨率');
  const selection=p.selection?Buffer.from(p.selection):null;
  if(selection&&(selection.length>24*1024**2||nativeImage.createFromBuffer(selection).isEmpty()))throw new Error('点选蒙版无效');
  const frame=e.senderFrame;
  const report=(stage,percent)=>{try{frame.send('studio-progress',{id:p.id,stage,percent});}catch{}};

  const priorTag=priorTask?.tag;
  const sameMode=priorTag===modes[p.mode]||(p.mode==='portrait'&&['人像实时打光','实时打光'].includes(priorTag));
  if(priorTask&&(!ctx.getGenTasks().includes(priorTask)||priorTask.status!=='error'||priorTask.kind!=='打光辅助图'||
    priorTask.provider!==provider||priorTask.model!==found||priorTask.size!==outputSize||priorTask.ratio!==p.ratio||
    !sameMode||!priorTask.files?.length))throw new Error('原任务与当前打光设置不匹配');
  const batchId=priorTask?.batchId||ctx.genBatchId();
  const task=priorTask||ctx.genTaskAdd({batchId,provider,model:found,size:outputSize,ratio:p.ratio,tag:modes[p.mode],kind:'打光辅助图',noPlace:true});
  if(priorTask)ctx.genTaskUpdate(task,{status:'running',error:null,endTs:null});
  busy.add(key);
  const requestKey=owner(e)+'/'+p.id;
  const active={cancelled:false,cancel(){this.cancelled=true;this.choose?.(null);}};
  const stop=()=>active.cancel();
  activeRequests.set(requestKey,active);
  e.sender.once?.('destroyed',stop);
  let selectionFile;
  function ensureOpen(){
    if(active.cancelled||e.sender.isDestroyed?.()||frame.detached||ctx.getGenTasks&&!ctx.getGenTasks().includes(task))
      throw new Error('卡片已关闭或任务已取消，已保留收到的回图');
  }
  async function ask(stage,kind,details){
    ensureOpen();
    const token=randomUUID();
    try{
      return await new Promise((resolve,reject)=>{
        active.choose=resolve;active.token=token;
        try{frame.send('studio-progress',{id:p.id,stage,[kind]:{...details,token}});}
        catch{reject(new Error('卡片已关闭，已保留回图'));}
      });
    }finally{delete active.choose;delete active.token;}
  }
  try {
    report('正在提交 '+found);
    const count=rolesFor(p.mode).length;
    report(priorTask?'正在恢复已有辅助图':'等待 '+found+' 一次返回 '+count+' 张辅助图');
    ctx.dlog?.('[打光上传] '+provider+' '+outputSize+' · '+inputMime+' · '+Buffer.byteLength(inputImage,'base64')+' 字节');
    if(selection){
      selectionFile=path.join(app.getPath('temp'),'orange-light-mask-'+randomUUID()+'.png');
      await fs.writeFile(selectionFile,selection);
    }
    async function submit(role,refs,attempt){
      ensureOpen();
      const label=role?'第 '+attempt+' 次补跑「'+labelFor(role,p.mode)+'」':'渠道';
      const accepted=()=>report(label+'已接单，正在生成');
      const result=await ctx.generateOne({provider,model:found,size:outputSize,ratio:p.ratio,imageOperation:'multi',singleResult:false,
        refs:refs.map(r=>r.file),prompt:guidance(p.mode,refs.some(r=>r.kind==='matte'),role,refs.map(r=>r.description)),inputImage,inputMime,
        onGrsTask:accepted,onEvolinkTask:accepted,onProgress:value=>{if(value!=null&&value!==''&&Number.isFinite(Number(value)))report(label+'正在生成',Math.min(100,Math.max(0,Number(value))));}});
      if(!result?.ok)throw new Error(result?.error||'渠道未返回辅助图');
      return result.files?.length?result.files:result.file?[result.file]:[];
    }
    const refs=selectionFile?[{file:selectionFile,kind:'matte',description:'white-on-black selection guide'}]:[];
    const files=priorTask?priorTask.files.slice():await submit(null,refs);
    ctx.genTaskUpdate(task,{files,file:files[0]});
    report('收到 '+files.length+' 张，正在核对类型和尺寸');
    if(files.length>count)throw new Error('需要 '+count+' 张，实际返回 '+files.length+' 张，已保留回图');
    ensureOpen();
    const review=async details=>(await ask('请核对辅助图类型','review',details))?.roles;
    const options={ratio:p.ratio,size:outputSize,mode:p.mode,selection,review};
    let list=await inspectFiles(files,options);
    if(p.mode==='space'&&list.some(item=>Number.isFinite(item.depth))){
      const reference=inputMime==='image/webp'?p.photoSample:inputImage;
      if(reference)options.photo=sample(nativeImage.createFromBuffer(Buffer.from(reference,'base64')));
    }
    let {maps,missing,assigned}=await identifyMaps(list,options);
    const repaired=[];
    let attempts=0,lastError='';
    while(missing.length){
      ensureOpen();
      const role=missing[0],name=labelFor(role,p.mode);
      const names=missing.map(r=>labelFor(r,p.mode));
      if(p.autoRepair===false||attempts>=3){
        const stage='已收到 '+list.length+'/'+count+' 张，等待确认补跑「'+name+'」';
        const reply=await ask(stage,'continueRepair',{attempts,names,lastError,received:list.length,total:count});
        if(reply?.continueRepair!==true)throw new Error('已停止补跑，已保留 '+list.length+' 张，仍缺「'+names.join('、')+'」');
        ensureOpen();
      }
      attempts++;
      report('第 '+attempts+' 次补跑「'+name+'」 · 还缺 '+missing.length+' 张');
      const references=[...refs];
      const addRef=(slot,kind,description)=>{
        if(slot&&role!==kind&&!references.some(r=>r.kind===kind))references.push({file:slot.file,kind,description});
      };
      addRef(maps[2],'matte','white-on-black selection guide');
      if(role==='depth'||role==='bgDepth'||role==='matte')addRef(maps[3],'plate',p.mode==='space'?'clean background with the subject removed':'neutral albedo of the original person');
      if(role==='bgDepth')addRef(maps[0],'depth','scene inverse depth; match its scale exactly');
      if(role==='depth')addRef(maps[4],'bgDepth','inverse depth of the empty background, encoded in green or grayscale; match its scale');
      const repairTask=ctx.genTaskAdd({batchId,provider,model:found,size:outputSize,ratio:p.ratio,tag:modes[p.mode],kind:'补跑'+name,noPlace:true});
      try{
        const extra=await submit(role,references,attempts);
        ctx.genTaskUpdate(repairTask,{files:extra,file:extra[0]});
        ensureOpen();
        if(extra.length!==1)throw new Error('补跑「'+name+'」需要 1 张，实际返回 '+extra.length+' 张');
        const all=await inspectFiles(extra,options,list);
        const next=await identifyMaps(all,{...options,known:[...assigned,role]});
        ensureOpen();
        list=all;
        ({maps,missing,assigned}=next);
        repaired.push(name);
        lastError='';
        ctx.genTaskUpdate(repairTask,{status:'done',outputWidth:all[0].width,outputHeight:all[0].height});
        ctx.genTaskUpdate(task,{files:list.map(m=>m.file)});
      }catch(err){
        lastError=err.message||String(err);
        ctx.genTaskUpdate(repairTask,{status:'error',error:lastError});
        ensureOpen();
      }
    }
    ensureOpen();
    const {width,height}=maps[0];
    const usable=usablePortraitMaps(p.mode,maps,selection);
    ctx.genTaskUpdate(task,{status:'done',file:maps[0].file,files:maps.map(m=>m.file),outputWidth:width,outputHeight:height});
    return {ok:true,maps:usable.bytes,scope:usable.scope,width,height,repaired:repaired.join('、')};
  } catch(err) {
    ctx.genTaskUpdate(task,{status:'error',error:err.message});
    throw err;
  } finally {activeRequests.delete(requestKey);e.sender.removeListener?.('destroyed',stop);busy.delete(key);if(selectionFile)await fs.unlink(selectionFile).catch(()=>{});}
}
ipcMain.handle('studio-generate',handled((e,p)=>generateMaps(e,p,ctx.getGenerationSettings('fxcombo'))));
ipcMain.handle('studio-pick',handled((_e,p)=>require('./cutout-worker').pickImageObject(p)));
module.exports={generateMaps};
ipcMain.handle('studio-save-scene',handled(async(_e,bytes)=>{
  const {filePath,canceled}=await dialog.showSaveDialog({defaultPath:'打光场景.orange-light',filters:[{name:'Life-ai 打光场景',extensions:['orange-light']}]});
  if(canceled||!filePath)return {ok:false,canceled:true};
  await fs.writeFile(filePath,Buffer.from(bytes));return {ok:true};
}));
ipcMain.handle('studio-output',handled(async(e,p)=>{
  if(p.destination==='target'){
    const {docId,width,height,selection}=await ps('docState',{});
    if(!docId||!width||!height)throw Error('请先在 PS 打开目标文档');
    return {ok:true,target:{docId,width,height,selection}};
  }
  const bytes=Buffer.from(p.bytes), image=nativeImage.createFromBuffer(bytes), size=image.getSize();
  if(!modes[p.mode] || !size.width || !size.height) throw new Error('导出画面无效');
  if(p.save) {
    const {filePath,canceled}=await dialog.showSaveDialog({defaultPath:modes[p.mode]+(p.cutout?'主体':'')+'.png',filters:[{name:'PNG',extensions:['png']}]});
    if(canceled || !filePath) return {ok:false,canceled:true};
    await fs.writeFile(filePath,bytes);
    return {ok:true};
  }
  if(p.destination!=='current')throw Error('请选择贴回 PS');
  if(!p.capture){
    const file=path.join(ctx.genDir(),'studio_'+randomUUID()+'.png');
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,bytes);
    const studioPS=require('./studio-photoshop');
    return studioPS.placeCurrent(file,size,ps,p.target);
  }
  const cap=captures.get(p.capture);
  if(!cap || cap.owner!==owner(e)) throw new Error('请重新读取目标 Photoshop 画面');
  if(size.width!==cap.crop.right-cap.crop.left || size.height!==cap.crop.bottom-cap.crop.top) throw new Error('回传尺寸与原图不一致');
  const file=path.join(ctx.genDir(),'studio_'+randomUUID()+'.png');
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,bytes);
  const bounds=placedBounds(file,size,cap.crop);
  if(!bounds) throw new Error('当前灯光没有照亮可见像素');
  const {docId,docW,docH,session,maskPath,maskBounds}=cap;
  const r=await ps('placeOperationImages',{docId,docW,docH,session,maskPath,maskBounds,placementId:randomUUID(),
    items:[{path:file,bounds,name:modes[p.mode]}]});
  if(r.placed!==1) throw new Error('Photoshop 未确认新建结果图层');
  return {ok:true};
}));
