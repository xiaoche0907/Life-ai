'use strict'
const Watermarks=(()=>{
 const logos=new Map(),loading=new Map()
 const kinds=['text','image']
 const enabled=m=>!!(m?.on&&m.opacity>0&&(m.kind==='text'?m.text?.trim():m.asset))
 const active=c=>kinds.map(k=>c?.marks?.[k]).filter(enabled)
 const base=kind=>({
  kind,on:kind==='text',scope:kind==='text'?'sheet':'photo',pattern:kind==='text'?'tile':'single',
  size:kind==='text'?18:22,opacity:kind==='text'?28:82,angle:kind==='text'?-26:0,density:55,
  x:kind==='text'?.5:1,y:kind==='text'?.5:1,pad:5,stagger:true,
  ...(kind==='text'?{text:'仅供选片',font:'Microsoft YaHei',bold:true,color:'#ffffff',spacing:5,shadow:false,outline:false}:
   {asset:'',name:'',opaque:false})
 })
 const defaults=()=>({text:base('text'),image:base('image')})
 async function cache(result){
  if(logos.has(result.key))return logos.get(result.key)
  const img=new Image()
  img.src=result.url
  await img.decode()
  if(logos.size>=12)logos.delete(logos.keys().next().value)
  logos.set(result.key,img)
  return img
 }
 async function load(key){
  if(!key)return
  if(logos.has(key))return logos.get(key)
  if(!loading.has(key))loading.set(key,api.logo({key}).then(cache).finally(()=>loading.delete(key)))
  return loading.get(key)
 }
 function metrics(ctx,m,w,h){
  const theta=m.angle*Math.PI/180
  const cos=Math.abs(Math.cos(theta)),sin=Math.abs(Math.sin(theta))
  let iw,ih,draw
  if(m.kind==='text'){
   const lines=m.text.replaceAll('\r','').split('\n').slice(0,5)
   ctx.font=(m.bold?'bold ':'')+'100px "'+m.font+'", "Microsoft YaHei", sans-serif'
   ctx.textAlign='center';ctx.textBaseline='alphabetic'
   ctx.letterSpacing=m.spacing+'px'
   const sizes=lines.map(line=>ctx.measureText(line||' '))
   const top=Math.max(...sizes.map(s=>s.actualBoundingBoxAscent),50),bottom=Math.max(0,...sizes.map(s=>s.actualBoundingBoxDescent))
   iw=Math.max(20,...sizes.map(s=>Math.max(s.width,s.actualBoundingBoxLeft+s.actualBoundingBoxRight)))+10
   ih=top+bottom+(lines.length-1)*124+10
   ctx.fillStyle=m.color;ctx.lineJoin='round'
   ctx.strokeStyle='#131417';ctx.lineWidth=6
   draw=()=>{
    const start=-ih/2+top+5
    lines.forEach((line,i)=>{
     if(m.outline)ctx.strokeText(line,0,start+124*i)
     ctx.fillText(line,0,start+124*i)
    })
   }
  }else{
   const image=logos.get(m.asset)
   if(!image)return null
   iw=image.naturalWidth;ih=image.naturalHeight
   draw=()=>ctx.drawImage(image,-iw/2,-ih/2,iw,ih)
  }
  const pad=Math.min(w,h)*m.pad/100
  const full=m.pattern==='full',tile=m.pattern==='tile'
  const sc=tile?Math.min(w*m.size/100/iw,h*.9/ih):Math.min(w*m.size/100/iw,(w-2*pad)/(iw*cos+ih*sin),(h-2*pad)/(iw*sin+ih*cos))
  const sx=full?w/iw:sc,sy=full?h/ih:sc
  const tw=sx*iw,th=sy*ih
  const freeX=Math.max(0,w-2*pad-tw*cos-th*sin)
  const freeY=Math.max(0,h-2*pad-tw*sin-th*cos)
  return {theta,draw,sx,sy,tw,th,freeX,freeY,full,tile}
 }
 function stamp(ctx,m,w,h,ps=false){
  ctx.save()
  try{

   if(!ps&&m.opacity<100&&(m.outline||m.shadow)){
    const layer=document.createElement('canvas'),tr=ctx.getTransform()
    layer.width=Math.max(1,Math.round(w*Math.abs(tr.a)))
    layer.height=Math.max(1,Math.round(h*Math.abs(tr.d)))
    const ink=layer.getContext('2d')
    ink.scale(layer.width/w,layer.height/h)
    stamp(ink,m,w,h,true)
    ctx.globalAlpha=m.opacity/100
    ctx.drawImage(layer,0,0,w,h)
    layer.width=layer.height=1
    return
   }
   const a=metrics(ctx,m,w,h)
   if(!a)return
   const {theta,draw,sx,sy,tw,th,freeX,freeY,full,tile}=a
   ctx.globalAlpha=ps?1:m.opacity/100
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
   if(m.shadow){
    const px=Math.abs(ctx.getTransform().a)*sy*100
    ctx.shadowColor='#000b';ctx.shadowOffsetY=px*.055;ctx.shadowBlur=px*.09
   }
   ctx.translate(w/2,h/2)
   if(full){
    ctx.scale(sx,sy);draw()
   }else if(!tile){
    ctx.translate((m.x-.5)*freeX,(m.y-.5)*freeY)
    ctx.rotate(theta);ctx.scale(sx,sy);draw()
   }else{
    const max=Math.max(w,h),gap=(1-m.density/100)**1.5
    const dx=Math.max(tw+max*(.012+gap*.48),max*.054),dy=Math.max(th+max*(.009+gap*.32),max*.045)
    const shiftX=(m.x-.5)*w,shiftY=(m.y-.5)*h
    const u=shiftX*Math.cos(theta)+shiftY*Math.sin(theta)
    const v=shiftY*Math.cos(theta)-shiftX*Math.sin(theta)
    const rx=(w*Math.abs(Math.cos(theta))+h*Math.abs(Math.sin(theta))+tw)/2
    const ry=(h*Math.abs(Math.cos(theta))+w*Math.abs(Math.sin(theta))+th)/2
    ctx.rotate(theta)
    for(let j=Math.floor((-ry-v)/dy);j<=Math.ceil((ry-v)/dy);j++){
     const ax=u+(m.stagger&&j%2?dx/2:0)
     for(let i=Math.floor((-rx-ax)/dx);i<=Math.ceil((rx-ax)/dx);i++){
      ctx.save();ctx.translate(i*dx+ax,j*dy+v);ctx.scale(sx,sy);draw();ctx.restore()
     }
    }
   }
  }finally{ctx.restore()}
 }

 function tileAreas(c,t,items){
  return t.rects.slice(0,items.length).map((b,i)=>{
   const m=items[i],p=L.crop(m,b,c)
   return {x:b.x+p.dx,y:b.y+p.dy,w:p.dw,h:p.dh,b,p,m}
  })
 }
 function draw(ctx,c,items,t,photos=null){
  const marks=active(c)
  if(!marks.length)return
  const local=marks.filter(m=>m.scope==='photo')
  if(local.length){
   const tmp=document.createElement('canvas'),s=Math.abs(ctx.getTransform().a)
   for(const [i,a] of tileAreas(c,t,items).entries()){
    const {x,y,w,h,b,p,m}=a
    tmp.width=Math.max(1,Math.ceil(s*w));tmp.height=Math.max(1,Math.ceil(s*h))
    const part=tmp.getContext('2d')
    part.scale(tmp.width/w,tmp.height/h)
    local.forEach(k=>stamp(part,k,w,h))
    const photo=photos?.[i]||$('#paper').children[i]?.querySelector('img')
    if(photo?.naturalWidth){
     const u=photo.naturalWidth/m.w,v=photo.naturalHeight/m.h
     part.globalCompositeOperation='destination-in'
     part.drawImage(photo,p.sx*u,p.sy*v,p.sw*u,p.sh*v,0,0,w,h)
    }
    ctx.save()
    ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,Math.min(c.r,b.w/2,b.h/2));ctx.clip()
    ctx.drawImage(tmp,x,y,w,h)
    ctx.restore()
   }
   tmp.width=tmp.height=1
  }
  marks.filter(m=>m.scope==='sheet').forEach(m=>stamp(ctx,m,t.w,t.h))
 }
 let frame=0,loadFail=''
 function paint(){
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(()=>{
   const c=state.c,t=layout,marks=active(c)
   const btn=$('#water')
   btn.classList.toggle('active',marks.length>0)
   btn.title=marks.length?'编辑水印 · '+marks.map(m=>m.kind==='text'?'文字':'图片').join(' + '):'添加水印或透明图片'
   let canvas=$('#sheetMarks')
   if(!marks.length||!t.rects.length){
    if(canvas)canvas.remove()
    return
   }
   if(!canvas){
    canvas=element('canvas','waterOverlay');canvas.id='sheetMarks'
    $('#paper').append(canvas)
   }
   const s=Math.min(scale*devicePixelRatio,3600/Math.max(t.w,t.h))
   canvas.width=Math.max(1,Math.round(t.w*s));canvas.height=Math.max(1,Math.round(t.h*s))
   const ctx=canvas.getContext('2d')
   ctx.scale(canvas.width/t.w,canvas.height/t.h)
   draw(ctx,c,media(),t)
   const key=marks.find(m=>m.kind==='image')?.asset
   if(key&&!logos.has(key)&&key!==loadFail)load(key).then(paint).catch(e=>{loadFail=key;toast(e.message)})
  })
 }
 api.onStamp(async({marks,w,h,ps})=>{
  const canvas=document.createElement('canvas')
  try{
   if(!L.valid(Math.max(64,w),Math.max(64,h))||w<1||h<1)throw Error('水印尺寸无效')
   canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d')
   for(const m of marks){
    if(m.kind==='image')await load(m.asset)
    stamp(ctx,m,w,h,ps)
   }
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
   if(!blob)throw Error('无法生成水印图层')
   return new Uint8Array(await blob.arrayBuffer())
  }finally{canvas.width=canvas.height=1}
 })
 return {active,enabled,load,cache,logos,base,defaults,paint,draw,stamp,metrics,tileAreas}
})()

