const path=require('node:path'),fs=require('node:fs/promises'),{randomUUID}=require('node:crypto')
const {dialog,app}=require('electron')
const {transfer}=require('./ps/transfer')
const bridge=require('./ps/connect')
const {render}=require('./render')
module.exports=({handle,base,pool,archive,window,report})=>{
 const projects=require('./projects')(base,pool,archive)
 let saving=0,waiting=Promise.resolve(),running=false,stopped=false
 handle('saveProject',args=>{
  const entries=args.state.images.map(m=>pool.get(m.id))
  saving++
  const current=waiting.then(()=>projects.persist(args,entries))
  waiting=current.catch(()=>{}).finally(()=>saving--)
  return current
 })
 handle('project',async args=>{await waiting;return projects.action(args)})
 handle('stop',()=>{stopped=true})
 handle('publish',async({config,pages,format,quality,target,transparent,depth})=>{
  if(running||!['png','webp','jpg','tif','psd','ps'].includes(format))throw Error('暂时无法开始导出')
  running=true;stopped=false
  try{
   await waiting
   let out=null,directory=null
   const win=window(),total=pages.length
   if(format!=='ps'){
    if(total===1){
     const dest=await dialog.showSaveDialog(win,{title:'保存分层 PSD',defaultPath:path.join(app.getPath('pictures'),'自动排版_'+Date.now()+'.psd'),filters:[{name:'Photoshop',extensions:['psd']}]})
     if(dest.canceled)return null
     if(!/\.psd$/i.test(dest.filePath))throw Error('请选择 .psd 文件')
     out=dest.filePath
    }else{
     const dest=await dialog.showOpenDialog(win,{title:'选择分页导出目录',properties:['openDirectory','createDirectory']})
     if(dest.canceled)return null
     directory=path.join(dest.filePaths[0],'自动排版_'+Date.now())
     await fs.mkdir(directory)
    }
   }
   if(format==='ps'||format==='psd')await bridge.connect(()=>stopped)
   const stamp=require('./watermarks').createRenderer(win,config)
   let n=0,final
   for(const page of pages){
    if(stopped)break
    const entries=page.map(({id,fx,fy,zoom,mode,manual})=>{
     const source=pool.get(id)
     if(!source)throw Error('素材无法读取，请重新导入')
     return {...source,fx,fy,zoom,mode,manual}
    })
    const file=directory?path.join(directory,String(n+1).padStart(3,'0')+'.'+format):out
    if(file&&[...pool.values()].some(im=>[im.file,im.origin,im.native].some(f=>f&&path.resolve(f).toLowerCase()===path.resolve(file).toLowerCase())))throw Error('请选择新的文件名。')
    const progress=(i,k)=>win.webContents.send('board:progress',i,k,{page:n+1,total,ps:format.startsWith('ps')})
    if(format==='ps'||format==='psd'){
     const temp=file&&path.join(path.dirname(file),'board-'+randomUUID()+'.psd')
     try{
      await transfer(config,entries,{output:temp,target,transparent,depth,stamp},progress,()=>stopped)
      if(temp)await fs.rename(temp,file)
     }finally{if(temp)await fs.unlink(temp).catch(()=>{})}
    }else await render(config,entries,file,format,quality,progress,stamp)
    final=file;n++
    if(file)report(file)
   }
   let front=true
   if(format==='ps'&&n)front=(await bridge.focus().catch(()=>''))==='OK'
   return {count:n,file:directory||final,stopped,front}
  }finally{running=false}
 })
 return {busy:()=>saving>0||running}
}
