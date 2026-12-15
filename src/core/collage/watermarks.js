'use strict'
const path=require('node:path'),fs=require('node:fs/promises'),sharp=require('sharp')
const {createHash,randomUUID}=require('node:crypto')
const {dialog,ipcMain}=require('electron')
const pending=new Map()
ipcMain.on('board:stampResult',(event,id,value,err)=>{
 const task=pending.get(id)
 if(!task||event.sender!==task.wc||event.senderFrame!==task.wc.mainFrame)return
 pending.delete(id);clearTimeout(task.timeout)
 if(err)return task.reject(Error(err))
 if(!(value instanceof Uint8Array)||!value.length)return task.reject(Error('无法生成水印，请检查内容和尺寸。'))
 task.resolve(Buffer.from(value))
})
function raster(wc,marks,w,h,ps){
 return new Promise((resolve,reject)=>{
  const id=randomUUID()
  const timeout=setTimeout(()=>{pending.delete(id);reject(Error('水印渲染超时，请降低成片尺寸后重试。'))},26000)
  pending.set(id,{wc,resolve,reject,timeout})
  wc.send('board:stamp',id,{marks,w,h,ps})
 })
}
function active(m){
 return m?.on&&m.opacity>0&&(m.kind==='text'?m.text?.trim():m.asset)
}
function createRenderer(win,config){
 const marks=['text','image'].map(k=>config.marks?.[k]).filter(active)
 if(!marks.length)return null
 const cache=new Map()
 let bytes=0
 return async function(scope,w,h,ps=false){
  const group=marks.filter(m=>m.scope===scope)
  if(!group.length)return []
  const key=[scope,w,h,ps].join(':')
  if(cache.has(key))return cache.get(key)
  const result=[]
  for(const list of ps?group.map(m=>[m]):[group]){
   const png=await raster(win.webContents,list,w,h,ps)
   result.push({png,opacity:list[0].opacity,kind:list[0].kind})
   bytes+=png.length
  }
  if(bytes<24000000)cache.set(key,result)
  return result
 }
}
function install({handle,base,previous,window}){
 const root=path.join(base,'watermark-assets')
 handle('logo',async({key,file}={})=>{
  if(key){
   if(!/^[a-f0-9]{64}$/.test(key))throw Error('水印编号无效。')
   const data=await fs.readFile(path.join(root,key+'.png')).catch(()=>fs.readFile(path.join(previous,'watermark-assets',key+'.png')).catch(()=>null))
   if(!data)throw Error('图片水印副本丢失，请重新选择。')
   return {key,url:'data:image/png;base64,'+data.toString('base64')}
  }
  if(!file){
   const r=await dialog.showOpenDialog(window(),{title:'选择透明水印图片',properties:['openFile'],filters:[{name:'水印图片',extensions:['png','webp','tif','tiff','jpg','jpeg','avif']}]})
   if(r.canceled)return null
   file=r.filePaths[0]
  }
  if(!/\.(png|webp|tiff?|jpe?g|avif)$/i.test(file))throw Error('水印支持 PNG、WebP、TIFF、JPEG 或 AVIF。')
  const pic=sharp(file,{limitInputPixels:64000000}).timeout({seconds:30})
  const meta=await pic.metadata()
  if(!['png','webp','tiff','heif','jpeg'].includes(meta.format)||Math.max(meta.width,meta.height)>16384)throw Error('请使用边长不超过 16384 像素的常规图片。')
  const png=await pic.autoOrient().toColourspace('srgb').ensureAlpha().png().toBuffer()
  const alpha=(await sharp(png).extractChannel(3).stats()).channels.at(-1)
  if(!alpha.max)throw Error('选择的图片完全透明。')
  key=createHash('sha256').update(png).digest('hex')
  await fs.mkdir(root,{recursive:true})
  await fs.writeFile(path.join(root,key+'.png'),png,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e})
  return {key,name:path.basename(file),opaque:alpha.min===255,url:'data:image/png;base64,'+png.toString('base64')}
 })
}
module.exports={install,createRenderer}

