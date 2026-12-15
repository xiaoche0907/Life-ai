'use strict'
const {app,screen,ipcMain,dialog,clipboard,nativeImage,shell}=require('electron')
const path=require('node:path'),fs=require('node:fs'),fsp=fs.promises
const {randomUUID,createHash}=require('node:crypto'),{spawn}=require('node:child_process')
const ctx=require('../ctx')
const ffmpeg=require('../video-encoder')
const icon=path.join(ctx.SRC,'icon-256.png')
const inputPaths=new Set()
let win,current,lastFile
function dispose(card){
 if(win!==card)return
 const j=current
 current=null
 lastFile=null
 inputPaths.clear()
 card._compareProject=false
 card._localTaskBusy=false
 void clean(j)
}
ctx.attachCompare=card=>{
 win=card
 const surface=card.webContents
 surface.setWindowOpenHandler(()=>({action:'deny'}))
 surface.on('will-navigate',e=>e.preventDefault())
 surface.on('render-process-gone',()=>dispose(card))
 surface.on('did-start-navigation',(_event,_url,inPlace,main)=>{if(main&&!inPlace)dispose(card)})
 card.on('hide',()=>{if(!surface.isDestroyed())surface.send('compare:pause')})
 card.once('closed',()=>{if(win===card){dispose(card);win=null}})
}
function allowed(e){
 return win&&!win.isDestroyed()&&e.sender===win.webContents&&e.senderFrame===e.sender.mainFrame
}
function handle(name,fn){
 ipcMain.handle('compare:'+name,(e,p)=>{
  if(!allowed(e))throw Error('窗口已失效')
  return fn(p)
 })
}
handle('ps',require('./ps'))
handle('project',active=>{win._compareProject=!!active})
handle('expand',()=>{
 const b=win.getBounds(),wa=screen.getDisplayMatching(b).workArea
 const back=win._compareBack
 const restore=back&&['x','y','width','height'].every(key=>Math.abs(wa[key]-b[key])<=2)
 const dest=restore?back:wa
 win._compareBack=restore?null:b
 win._authSize=[dest.width,dest.height]
 win.setBounds(dest)
 win._authSize=win.getSize()
 win._saveSize?.()
 return !restore
})
const pathKey=p=>createHash('sha256').update(path.resolve(p).toLowerCase()).digest('hex')
handle('guard',paths=>paths.map(p=>{
 if(!p)return null
 const key=pathKey(p)
 inputPaths.add(key)
 return key
}))
handle('protect',keys=>{
 for(const key of keys)if(typeof key==='string'&&/^[0-9a-f]{64}$/.test(key))inputPaths.add(key)
})
handle('reveal',()=>{if(lastFile)shell.showItemInFolder(lastFile)})
ipcMain.on('compare:drag',e=>{
 if(allowed(e)&&lastFile&&fs.existsSync(lastFile))e.sender.startDrag({file:lastFile,icon})
})
function validBuffer(bytes){
 if(!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>260*1024*1024)throw Error('图片数据无效或过大')
 return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
}
handle('copy',bytes=>{
 const i=nativeImage.createFromBuffer(validBuffer(bytes))
 if(i.isEmpty())throw Error('无法复制图片')
 clipboard.writeImage(i)
})
function stop(j){if(j?.proc)j.proc.kill()}
async function clean(j){
 if(!j)return
 stop(j)
 if(j.done)await j.done
 await Promise.all(j.temps.map(p=>fsp.unlink(p).catch(()=>{})))
}
function ensure(j){if(current!==j||!j)throw Error('已取消导出')}
handle('abort',async()=>{
 const j=current;current=null
 win._localTaskBusy=false
 await clean(j)
})
handle('begin',async p=>{
 if(current)throw Error('请等当前导出结束')
 const {ext,fps,rate,frames}=p,video=ext==='mp4'
 if(!['mp4','png','jpg','webp'].includes(ext))throw Error('格式不支持')
 if(video&&(![24,25,30,50,60].includes(fps)||!Number.isInteger(rate)||rate<1||rate>150||!Number.isInteger(frames)||frames<1||frames>14400))throw Error('请检查帧率、码率和时长')
 const stem=String(p.name||'修图对比').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,92)
 const name=stem+'.'+ext
 const card=win
 if(video&&!fs.existsSync(ffmpeg))throw Error('未找到视频编码器，请检查软件资源')
 const save=await dialog.showSaveDialog(card,{
  title:video?'保存对比视频':'保存对比图片',defaultPath:path.join(lastFile?path.dirname(lastFile):app.getPath('desktop'),name),
  filters:[{name:ext.toUpperCase(),extensions:[ext]}]})
 if(!save.filePath||save.canceled||win!==card||card.isDestroyed()||current)return false
 const file=save.filePath
 if(inputPaths.has(pathKey(file)))throw Error('请换个文件名，避免覆盖原图')
 if(path.extname(file).toLowerCase()!=='.'+ext)throw Error('文件后缀与导出格式不一致')
 const prefix=path.join(path.dirname(file),'.compare-'+randomUUID())
 const tmp=prefix+'.'+ext
 win._localTaskBusy=true
 current={file,tmp,prefix,video,fps,rate,frames:video?frames:1,parts:[],count:0,temps:[tmp]}
 return true
})
function run(j,args){
 ensure(j)
 const child=j.proc=spawn(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,cwd:path.dirname(j.tmp),stdio:['pipe','ignore','pipe']})
 let err=''
 child.stderr.on('data',s=>{err=(err+s).slice(-420)})
 child.stdin.on('error',e=>err=err||e.message)
 j.done=new Promise(resolve=>{
  const timer=setTimeout(()=>{err='编码超时，请降低分辨率';child.kill()},46000)
  child.once('error',e=>{clearTimeout(timer);resolve(e.message)})
  child.once('close',code=>{clearTimeout(timer);resolve(code===0?'':err||'编码中断')})
 })
}
async function finishPipe(j){
 j.proc.stdin.end()
 const error=await j.done
 ensure(j)
 j.proc=null;j.done=null
 if(error)throw Error(error)
}
function segment(j){
 const file=j.prefix+'-'+j.parts.length+'.mp4'
 j.parts.push(file);j.temps.push(file)
 const max=Math.round(j.rate*1.45)+'M'
 run(j,['-f','image2pipe','-framerate',String(j.fps),'-vcodec','mjpeg','-i','pipe:0',
  '-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-c:v','libx264','-preset','veryfast','-threads','6',
  '-b:v',j.rate+'M','-maxrate',max,'-bufsize',2*j.rate+'M','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-video_track_timescale','60000',file])
}

handle('avc',async batch=>{
 const j=current;ensure(j)
 if(!j.video||j.writing||j.proc||j.parts.length)throw Error('写入顺序异常')
 if(batch===null){
  if(j.avc){j.count=0;j.avc=null}
  return
 }
 if(!Array.isArray(batch)||!batch.length||batch.length>60||batch.length+j.count>j.frames)throw Error('视频帧数异常')
 const buffers=batch.map(validBuffer)
 if(buffers.reduce((n,b)=>n+b.length,0)>128*1024*1024)throw Error('视频帧过大')
 j.writing=true
 try{
  if(!j.avc){j.avc=j.prefix+'.h264';j.temps.push(j.avc)}
  await fsp.appendFile(j.avc,Buffer.concat(buffers),{flag:j.count?'a':'wx'})
  ensure(j)
  j.count+=batch.length
 }finally{j.writing=false}
})
handle('write',async bytes=>{
 const j=current;ensure(j)
 if(j.avc||j.writing||j.count>=j.frames)throw Error('写入顺序异常')
 j.writing=true
 try{
  const buffer=validBuffer(bytes)
  if(j.video){
   if(!j.proc)segment(j)
   await new Promise((resolve,reject)=>j.proc.stdin.write(buffer,e=>e?reject(e):resolve()))
   ensure(j)
   if((j.count+1)%120===0)await finishPipe(j)
  }else await fsp.writeFile(j.tmp,buffer,{flag:'wx'})
  j.count++
 }finally{j.writing=false}
})
handle('finish',async()=>{
 const j=current;ensure(j)
 try{
  if(j.writing||j.count!==j.frames)throw Error('导出尚未完成')
  if(j.avc){
   run(j,['-f','h264','-framerate',String(j.fps),'-i',j.avc,'-an','-c:v','copy','-video_track_timescale','60000','-movflags','+faststart',j.tmp])
   await finishPipe(j)
  }else if(j.video){
   if(j.proc)await finishPipe(j)
   const index=j.prefix+'.txt';j.temps.push(index)
   await fsp.writeFile(index,j.parts.map(p=>"file '"+path.basename(p)+"'").join('\n')+'\n')
   run(j,['-f','concat','-safe','0','-i',path.basename(index),'-c','copy','-movflags','+faststart',j.tmp])
   await finishPipe(j)
  }
  const stat=await fsp.stat(j.tmp)
  ensure(j)
  if(stat.size<32)throw Error('输出为空')
  await fsp.rename(j.tmp,j.file)
  ensure(j)
  lastFile=j.file
  return {path:lastFile,bytes:stat.size}
 }finally{
  if(j===current){current=null;win._localTaskBusy=false}
  await clean(j)
 }
})
