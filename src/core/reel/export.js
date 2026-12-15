'use strict'
const {dialog}=require('electron'),path=require('node:path'),fs=require('node:fs/promises'),{randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process'),sharp=require('sharp'),music=require('./music'),Time=require('../../renderer/reel/timing')
module.exports=function({ff,dir,safe,win,handle,done}){
 let job=null
 const target=async(name,image=false)=>{
  const ext=image?'png':'mp4'
  const f=await dialog.showSaveDialog(win,{title:image?'保存无损图片':'导出修图视频',defaultPath:name.replace(/[\\/:*?"<>|]/g,'_')+'.'+ext,filters:[{name:image?'PNG · 无损图片':'MP4 · H.264',extensions:[ext]}]})
  return f.canceled?null:f.filePath
 }
 const tmp=(file,ext)=>path.join(path.dirname(file),'.orange-'+randomUUID()+'.'+ext)
 const cleanup=async j=>{for(const f of [j.temp,j.audio])if(f)await fs.unlink(f).catch(()=>{})}
 async function abort(){
  const j=job
  if(!j)return
  job=null
  if(j.proc){j.proc.kill();await j.closed}
  await cleanup(j)
 }
 handle('abort',abort)
 handle('picture',async({name,png})=>{
  const file=await target(name,true)
  if(!file)return
  const temp=tmp(file,'png')
  try{
   await sharp(Buffer.from(png)).withIccProfile('srgb').png({compressionLevel:6}).timeout({seconds:35}).toFile(temp)
   await fs.rename(temp,file)
   done(file);return file
  }finally{await fs.unlink(temp).catch(()=>{})}
 })
 handle('full',async({id,key,edge})=>{
  const limit=Math.min(7000,Math.max(640,Math.ceil(edge)))
  const f=path.join(dir(id),safe(key)+'.png')
  const b=await sharp(f,{limitInputPixels:120000000}).timeout({seconds:30}).resize({width:limit,height:limit,fit:'inside',withoutEnlargement:true}).flatten({background:'#141519'}).png({compressionLevel:1}).toBuffer()
  return new Uint8Array(b)
 })
 async function prepareMusic(j,id,c,band){
  const root=Object.hasOwn(music.tracks,band)?path.join(__dirname,'bin'):dir(id)
  if(root!==path.join(__dirname,'bin'))safe(band)
  const pcm=await music.sound(root,band)
  if(pcm.length<4)throw Error('音乐副本已损坏，请重新选择')
  const audio=Buffer.alloc(Math.round(music.rate*c.duration)*4)
  let src=Math.floor(c.start*music.rate)*4%pcm.length
  for(let pos=0;pos<audio.length;){
   const n=pcm.copy(audio,pos,src)
   if(!n)throw Error('无效的音频起始位置')
   pos+=n;src=0
  }
  j.audio=tmp(j.file,'wav')
  await fs.writeFile(j.audio,music.wav(audio))
 }
 handle('begin',async({id,name,c,frames})=>{
  if(job)throw Error('上一段视频仍在导出。')
  if(![24,25,30,50,60].includes(c.fps)||!(c.duration>=3&&c.duration<=120))throw Error('请检查时长与帧率')
  const file=await target(name)
  if(!file)return false
  const j=job={file,temp:tmp(file,'mp4'),error:'',count:0,total:Math.round(c.duration*c.fps)}
  try{
   const args=['-nostdin','-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(c.fps),'-c:v','mjpeg','-i','pipe:0']
   const band=Time.band(c)
   if(band!=='none'&&c.volume>0){
    await prepareMusic(j,id,c,band)
    const fade=Math.min(c.fade,c.duration/2)
    args.push('-i',j.audio,'-c:a','aac','-b:a','192k','-af','volume='+Number(c.volume)/100+(fade>0?',afade=t=in:d='+Math.min(.25,fade)+',afade=t=out:st='+(c.duration-fade)+':d='+fade:''))
   }else args.push('-an')
   if(job!==j)throw Error('已取消')
   args.push('-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-threads','6','-preset','veryfast','-crf',String(c.quality),'-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-t',String(c.duration),'-movflags','+faststart',j.temp)
   const p=j.proc=spawn(ff,args,{windowsHide:true,stdio:['pipe','ignore','pipe']})
   p.on('error',e=>j.error=e.message)
   p.stderr.on('data',b=>{j.error=(j.error+b).slice(-640)})
   p.stdin.on('error',()=>{})
   j.closed=new Promise(resolve=>p.once('close',code=>resolve(code)))
   return true
  }catch(e){job=null;await cleanup(j);throw e}
 })
 handle('write',async({bytes,times=1})=>{
  const j=job
  if(!j?.proc||j.count+times>j.total||!Number.isInteger(times)||times<1||times>12)throw Error('导出已停止')
  const input=Buffer.from(bytes)
  for(let i=0;i<times;i++){
   if(job!==j||j.proc.stdin.destroyed)throw Error(j.error||'编码已停止')
   await new Promise((res,rej)=>j.proc.stdin.write(input,e=>e?rej(Error(j.error||'视频编码失败')):res()))
   j.count++
  }
 })
 handle('end',async()=>{
  const j=job
  if(!j?.proc||j.count!==j.total)throw Error('导出帧数不完整')
  j.proc.stdin.end()
  try{
   const code=await j.closed
   if(code!==0||job!==j)throw Error(j.error||'导出已停止')
   await fs.rename(j.temp,j.file)
   done(j.file)
   return j.file
  }finally{job=null;await cleanup(j)}
 })
 return {abort}
}
