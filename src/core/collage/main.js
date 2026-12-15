'use strict'
const {app,dialog,shell}=require('electron')
const {randomUUID}=require('node:crypto')
const fs=require('node:fs/promises'),path=require('node:path')
const {imageInfo,render}=require('./render'),ps=require('./ps')
module.exports=function mount({win,handle,base,previous,archive,control}){
const pool=new Map()
const shots=path.join(base,'snapshots',randomUUID())
let lastExport,processing=false
const sampleNames={1:'马蹄湾',2:'纪念碑谷',3:'羚羊峡谷',5:'公路尽头',8:'落日剪影',10:'山巅日出'}
async function register(file,name,source) {
 const id=randomUUID()
 const {preview,...info}=await imageInfo(file,id,name,source)
 if(source==='图层'||source==='文档'){
  try{if((await fs.stat(file+'.psd')).size>100)info.native=file+'.psd'}catch{}
 }
 pool.set(id,info)
 return {id,name,w:info.w,h:info.h,source,preview,face:info.face,native:!!info.native}
}
handle('samples',()=>[1,2,3,5,8,10])
handle('demo',n=>{
 if(!Object.hasOwn(sampleNames,n))throw Error('示例无效')
 return register(path.join(__dirname.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep),'demo',n+'.jpg'),sampleNames[n]+'.jpg','示例')
})
handle('select',async()=>{
 const r=await dialog.showOpenDialog(win,{title:'添加图片',properties:['openFile','multiSelections'],filters:[
  {name:'图片',extensions:['png','jpg','jpeg','webp','tiff','tif','avif','gif','jfif']}]})
 return r.canceled?[]:r.filePaths
})
handle('file',file=>register(file,path.basename(file),'本地'))
handle('list',({mode,doc})=>{
 if(!['docs','layers'].includes(mode))throw Error('无效类型')
 return ps({mode,doc})
})
handle('capture',async(req)=>{
 if(!['merged','isolated','through'].includes(req.mode))throw Error('无效类型')
 const file=path.join(shots,randomUUID()+'.png')
 try{
  await ps({...req,native:true},file)
  return await register(file,req.name,req.mode==='merged'?'文档':'图层')
 }catch(e){await fs.unlink(file).catch(()=>{});throw e}
})
handle('dropIds',async ids=>{
 for(const id of ids) {
  const item=pool.get(id)
  pool.delete(id)
  if(item&&path.dirname(item.file)===shots)await fs.unlink(item.file).catch(()=>{})
 }
})
const wm=require('./watermarks')
wm.install({handle,base,previous,window:()=>win})
const studio=require('./studio')({handle,base,pool,archive,window:()=>win,report:file=>{lastExport=file}})
handle('export',async({config,images,format,quality})=>{
 if(processing||!['png','jpg','webp','tif'].includes(format))throw Error('请先完成当前导出')
 processing=true
 try{
  const entries=images.map(({id,fx,fy,zoom,mode,manual})=>{
   const im=pool.get(id)
   if(!im)throw Error('素材失效，请重新导入')
   return {...im,fx,fy,zoom,mode,manual}
  })
  const d=new Date(),tag=[d.getHours(),d.getMinutes(),d.getSeconds()].map(x=>String(x).padStart(2,'0')).join('')
  const result=await dialog.showSaveDialog(win,{title:'导出排版',defaultPath:path.join(lastExport?path.dirname(lastExport):app.getPath('pictures'),'自动排版_'+tag+'.'+format),
   filters:[{name:format.toUpperCase(),extensions:[format]}]})
  if(result.canceled)return null
  const file=result.filePath
  if(path.extname(file).toLowerCase()!=='.'+format)throw Error('文件后缀需为 .'+format)
  if([...pool.values()].some(im=>[im.file,im.origin,im.native].some(f=>f&&path.resolve(f).toLowerCase()===path.resolve(file).toLowerCase())))throw Error('请使用新文件名，以免覆盖素材。')
  const info=await render(config,entries,file,format,quality,(i,n)=>win.webContents.send('board:progress',i,n),wm.createRenderer(win,config))
  lastExport=file
  return {...info,file}
 }finally{processing=false}
})
handle('reveal',()=>{if(lastExport)shell.showItemInFolder(lastExport)})

handle('window',control)
win.on('close',e=>{
 if(win.webContents.isCrashed())return
 if(processing||studio.busy()){e.preventDefault();win.webContents.send('board:blocked');return}
 if(win.hasEdits){
  if(!win.isVisible())win.show()
  if(dialog.showMessageBoxSync(win,{type:'question',buttons:['继续编辑','关闭排版'],defaultId:0,cancelId:0,
    title:'关闭自动排版',message:'当前修改尚未保存，确定关闭吗？',detail:'建议等待自动保存完成。已保存的工程可在最近任务中找回。'})!==1)e.preventDefault()
 }
})
return {
 init:()=>fs.mkdir(shots,{recursive:true}),
 async dispose(){
  pool.clear()
  for(const name of await fs.readdir(shots).catch(()=>[])){
   if(/^[\da-f-]+\.png(?:\.psd)?$/i.test(name))await fs.unlink(path.join(shots,name)).catch(()=>{})
  }
  await fs.rmdir(shots).catch(()=>{})
 }
}
}
