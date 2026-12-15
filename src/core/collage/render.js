const fs=require('node:fs/promises'),path=require('node:path')
const sharp=require('sharp'),L=require('../../renderer/collage/layout')
const {randomUUID}=require('node:crypto')
const limitInputPixels=320000000
const read=file=>sharp(file,{limitInputPixels,failOn:'error',sequentialRead:true}).timeout({seconds:35})
const allowed=/\.(png|jpe?g|webp|tiff?|avif|gif|jfif)$/i
async function imageInfo(file,id,name,source){
 if(!allowed.test(file))throw Error('暂不支持该格式，请使用 PNG、JPG、WebP、TIFF、AVIF 或 GIF。')
 const stat=await fs.stat(file)
 if(!stat.isFile())throw Error('请选择图片文件')
 let meta,pre
 try{
  meta=await read(file).metadata()
  if(!['png','jpeg','webp','tiff','heif','gif'].includes(meta.format))throw Error()
  pre=await read(file).autoOrient().resize({width:1500,height:1500,fit:'inside',withoutEnlargement:true})
   .toColourspace('srgb').webp({quality:90,alphaQuality:100}).toBuffer()
 }catch(err){throw Error('无法解码，可能格式不支持、文件损坏或超过 3.2 亿像素。')}
 if(source==='图层'&&meta.hasAlpha){
  const {channels}=await sharp(pre).ensureAlpha().stats()
  if(!channels[3].max)throw Error('图层透明或为空，可尝试「合成至此层」。')
 }
 let face=null
 try{face=await require('./models/detector')(pre)}catch{face={error:true}}
 const {width,height}=meta.autoOrient
 return {id,file,name,w:width,h:height,source,face,size:stat.size,stamp:stat.mtimeMs,
   preview:'data:image/webp;base64,'+pre.toString('base64')}
}
async function render(c,entries,output,format,quality,progress=()=>{},stamp=null){
 if(!L.valid(c.w,c.h)||!entries.length||entries.length>80)throw Error('请检查画布尺寸和素材数量。')
 if(!['png','tif','jpg','webp'].includes(format))throw Error('导出格式无效')
 const t=L.calc(c,entries)
 if(!L.valid(t.w,t.h))throw Error('超出画布尺寸上限。')
 const layers=[]
 for(const [i,im] of entries.entries()){
  progress(i,entries.length)
  if(path.resolve(output).toLowerCase()===path.resolve(im.file).toLowerCase())throw Error('请选择其他文件名，避免覆盖原图。')
  const stat=await fs.stat(im.file).catch(()=>null)
  if(!stat||stat.size!==im.size||stat.mtimeMs!==im.stamp)throw Error(im.name+' 已移动或修改，请重新导入。')
  const b=t.rects[i],p=L.crop(im,b,c)
  let pipe=read(im.file).autoOrient().extract({left:p.sx,top:p.sy,width:p.sw,height:p.sh})
    .resize(p.dw,p.dh,{fit:'fill',kernel:'lanczos3'}).toColourspace('srgb').ensureAlpha()
  const r=Math.min(c.r,b.w/2,b.h/2)
  if(r>0){
   const mask='<svg width="'+p.dw+'" height="'+p.dh+'" xmlns="http://www.w3.org/2000/svg"><rect x="'+(-p.dx)+'" y="'+(-p.dy)+'" width="'+b.w+'" height="'+b.h+'" rx="'+r+'" fill="white"/></svg>'
   pipe=pipe.composite([{input:Buffer.from(mask),blend:'dest-in'}])
  }
  let data=await pipe.raw().toBuffer()
  if(stamp){
   const [mark]=await stamp('photo',p.dw,p.dh)
   if(mark)data=await sharp(data,{raw:{width:p.dw,height:p.dh,channels:4}}).composite([{input:mark.png,blend:'atop'}]).raw().toBuffer()
  }
  layers.push({input:data,raw:{width:p.dw,height:p.dh,channels:4},left:b.x+p.dx,top:b.y+p.dy})
 }
 progress(entries.length,entries.length)
 if(stamp){
  const [mark]=await stamp('sheet',t.w,t.h)
  if(mark)layers.push({input:mark.png,left:0,top:0})
 }
 const background=c.bg==='transparent'?(format==='jpg'?'#fff':'#00000000'):c.bg
 const canvas=sharp({create:{width:t.w,height:t.h,channels:4,background}}).composite(layers).withIccProfile('srgb')
 const q=L.clamp(Math.round(quality)||92,1,100)
 if(format==='jpg')canvas.jpeg({quality:q,chromaSubsampling:'4:4:4'})
 if(format==='webp')canvas.webp({quality:q,alphaQuality:100})
 if(format==='png')canvas.png({compressionLevel:6,palette:false})
 if(format==='tif')canvas.tiff({compression:'lzw',predictor:'horizontal'})
 const temp=path.join(path.dirname(output),'.board-'+randomUUID()+'.'+format)
 try{
  const info=await canvas.timeout({seconds:40}).toFile(temp)
  await fs.rename(temp,output)
  return {width:info.width,height:info.height,bytes:info.size}
 }finally{await fs.unlink(temp).catch(()=>{})}
}
module.exports={render,imageInfo}
