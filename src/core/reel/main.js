'use strict'
const {app,net,dialog,shell}=require('electron')
const fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url')
const {randomUUID:uuid}=require('node:crypto'),sharp=require('sharp'),ps=require('./ps'),music=require('./music')
const {execFile}=require('node:child_process')
const media=require('../../renderer/reel/media')
const ff=require('../video-encoder')
const safe=s=>{if(typeof s!=='string'||!/^[a-f0-9-]{36}$/.test(s))throw Error('任务或素材已失效。');return s}

module.exports=function mount({win,handle,archive,control}){
const dir=archive.folder, read=archive.read
let savedFile='',exiting=false
const queue=[]
let listening=false
win._reelImport=paths=>{
 if(listening)win.webContents.send('reel:open-files',paths)
 else queue.push(...paths)
}
handle('readyForFiles',()=>{listening=true;return queue.splice(0)})
async function write(t){
 const p=path.join(dir(t.id),'task.json')
 t.updated=Date.now()
 await fs.writeFile(p+'.tmp',JSON.stringify(t))
 await fs.rename(p+'.tmp',p)
}
handle('list',async()=>{
 const a=[]
 for(const id of await archive.ids()){
  try{
   const {name,updated,frames,c}=await read(id)
   a.push({id,name,updated,cover:frames.at(-1)?.id,count:frames.length,duration:c.duration,ratio:c.ratio,names:frames.map(f=>f.name).join(' ')})
  }catch{}
 }
 return a.sort((a,b)=>b.updated-a.updated)
})
handle('new',async()=>{const id=uuid();await fs.mkdir(dir(id));return id})
handle('open',async({id})=>{await archive.ensure(id);return read(id)})
handle('save',t=>write(t))
handle('rename',async({id,name})=>{await archive.ensure(id);const t=await read(id);t.name=name;await write(t)})
handle('trash',({id})=>archive.trash(id))
handle('ps',({mode,doc})=>ps({mode:mode==='docs'?'docs':'layers',doc}))
handle('browse',async({audio})=>{
 const r=await dialog.showOpenDialog(win,{title:audio?'添加本地音乐':'选择图片作为关键帧',properties:audio?['openFile']:['openFile','multiSelections'],filters:audio?[{name:'音频和视频',extensions:[...media.audio,...media.video]}]:[{name:'照片',extensions:media.photo}]})
 return r.canceled?[]:r.filePaths
})
handle('proof',async q=>{
 const file=path.join(app.getPath('temp'),'reel-proof-'+uuid()+'.png')
 try{
  if(!['merged','through','isolated'].includes(q.mode))throw Error('取图模式无效')
  await ps({mode:q.mode,doc:q.doc,layer:q.layer,proof:true,trim:false},file)
  return 'data:image/png;base64,'+(await fs.readFile(file)).toString('base64')
 }finally{await fs.unlink(file).catch(()=>{})}
})
async function frame(q){
 const root=dir(q.id),id=uuid(),file=path.join(root,id+'.png')
 const pic=input=>sharp(input,{limitInputPixels:120000000}).timeout({seconds:32}).autoOrient().toColourspace('srgb')
 let name,source
 try{
  if(q.demo!=null){
   name=['原片','光影','色彩','细节','成片'][q.demo];source='示例'
   const p=pic(path.join(__dirname.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep),'demo.jpg'))
   const [brightness,saturation,hue,contrast]=[[.88,.28,0,.82],[1.04,.45,0,.98],[1.06,.95,-6,1],[1.08,1.13,0,1.045],[1.1,1.26,3,1.09]][q.demo]
   await p.resize({width:1500}).modulate({brightness,saturation,hue}).linear(contrast,122*(1-contrast)).sharpen(q.demo>=3?1:.4).png({compressionLevel:1}).toFile(file)
  }else if(q.ps){
   const {mode,doc,layer}=q.ps
   if(!['through','isolated','merged'].includes(mode))throw Error('请选择有效图层。')
   await ps({mode,doc,layer,trim:false},file)
   name=q.name;source=mode==='merged'?'PS 画面':mode==='through'?'PS 合成':'PS 单层'
  }else{
   if(!/\.(jpe?g|png|webp|avif|tiff?|bmp)$/i.test(q.file))throw Error('请导入 JPEG、PNG、WebP、TIFF、BMP 或 AVIF。')
   if(q.file.toLowerCase().endsWith('.bmp')){
    const x=require('electron').nativeImage.createFromPath(q.file)
    if(x.isEmpty())throw Error('请先将这张 BMP 转为 PNG。')
    await fs.writeFile(file,x.toPNG())
   }else await pic(q.file).png({compressionLevel:2}).toFile(file)
   name=path.parse(q.file).name;source='本地'
  }
  const {width:w,height:h,hasAlpha}=await sharp(file,{limitInputPixels:120000000}).metadata()
  if(q.stage&&q.under&&!q.stage.final&&!q.stage.origin&&hasAlpha){
   const previous=path.join(root,safe(q.under)+'.png')
   const m=await sharp(previous).metadata()
   if(w===m.width&&h===m.height){
    const over=path.join(root,id+'.over.png')
    try{
     await sharp(file).timeout({seconds:30}).composite([{input:previous,blend:'dest-over'}]).png({compressionLevel:1}).toFile(over)
     await fs.rename(over,file)
    }finally{await fs.unlink(over).catch(()=>{})}
   }
  }
  const thumb=sharp(file,{limitInputPixels:120000000}).resize({width:1440,height:1440,fit:'inside',withoutEnlargement:true}).flatten({background:'#141519'})
  if(hasAlpha&&(await sharp(file).resize(256,256,{fit:'inside'}).ensureAlpha().raw().toBuffer()).every((v,i)=>i%4!==3||!v))throw Error('这个图层没有可见内容，请使用逐层合成。')
  await thumb.jpeg({quality:92,chromaSubsampling:'4:4:4'}).toFile(path.join(root,id+'.jpg'))
  const stage=q.stage?{...q.stage,doc:q.ps.doc,layer:q.ps.layer}:null
  if(stage)source=stage.origin?'PS 修前':stage.final?'PS 成片':stage.mask?'PS 蒙版':'PS 合成'
  return {id,w,h,name:String(name).slice(0,96),stage,source,x:.5,y:.5,z:1,move:'inherit',transition:'inherit',label:''}
 }catch(e){
  await fs.unlink(file).catch(()=>{})
  throw Error(/timeout/i.test(e.message)?'图片处理超时，请缩小源图再试。':e.message)
 }
}
handle('add',frame)
handle('audio',async({id,key,file}={})=>{
 const root=dir(id)
 let name,temp,target
 try{
  if(file){
   key=uuid()
   const virtual=typeof file!=='string'
   name=path.basename(virtual?String(file.name||''):file)
   if(virtual){
    if(!(file.bytes instanceof Uint8Array)||!file.bytes.length||file.bytes.length>128*1024*1024)throw Error('没有收到有效的音乐文件。')
    temp=path.join(root,key+'.audio')
    await fs.writeFile(temp,file.bytes,{flag:'wx'})
   }
   const input=temp||file
   const stat=await fs.stat(input).catch(()=>null)
   if(!stat?.isFile()||!stat.size)throw Error('无法打开「'+name+'」，请确认文件已下载到本机且能正常播放。')
   target=path.join(root,key+'.pcm')
   try{
    await require('node:util').promisify(execFile)(ff,['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',input,'-map','0:a:0','-vn','-t','300','-f','s16le','-ac','2','-ar','44100',target],{windowsHide:true,timeout:35000})
   }catch(e){
    if(e.killed)throw Error('音频解码超时，请尝试截取较短片段。')
    if(/matches no streams|does not contain any stream/i.test(e.stderr))throw Error('「'+name+'」里没有找到音轨。')
    throw Error('无法解码「'+name+'」。请使用本机可播放的普通音乐文件，如 MP3、WAV 或 M4A。')
   }
  }
  const builtin=Object.hasOwn(music.tracks,key)
  if(!builtin)safe(key)
  const pcm=await music.sound(builtin?path.join(__dirname,'bin'):root,key)
  return {key,meta:music.analyse(pcm,key,name||music.tracks[key]?.name),pcm:new Uint8Array(pcm)}
 }catch(e){
  if(target)await fs.unlink(target).catch(()=>{})
  throw e
 }finally{
  if(temp)await fs.unlink(temp).catch(()=>{})
 }
})
handle('window',action=>{
 if(action==='quit'){exiting=true;win.close();return}
 if(action==='folder'&&savedFile)shell.showItemInFolder(savedFile)
 control(action)
})
const protocol=win.webContents.session.protocol
protocol.handle('reel',async req=>{
 try{
  const u=new URL(req.url), file=u.pathname.slice(1)
  if(!/^[\da-f-]{36}\.(jpg|png)$/.test(file))throw Error()
  const root=await archive.locate(safe(u.hostname))
  const response=await net.fetch(pathToFileURL(path.join(root,file)).href)
  return new Response(response.body,{status:response.status,headers:{
   'Content-Type':file.endsWith('jpg')?'image/jpeg':'image/png','Access-Control-Allow-Origin':'*'
  }})
 }catch{return new Response('Invalid asset',{status:404})}
})
const exporter=require('./export')({ff,dir,safe,win,handle,done:file=>savedFile=file})
win.on('close',e=>{
 if(!exiting && !win.webContents.isCrashed() && (win.hasEdits || win._localTaskBusy)){
  e.preventDefault()
  win.webContents.send('reel:closing')
 }
})
return {dispose(){
 protocol.unhandle('reel')
 return exporter.abort()
}}
}
