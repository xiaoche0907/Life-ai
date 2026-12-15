'use strict'
const bytes=async(canvas,type='image/png',quality)=>new Uint8Array(await (await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('图像编码失败，请降低分辨率。')),type,quality))).arrayBuffer())
const canvasOf=(w,h)=>{const b=document.createElement('canvas');b.width=w;b.height=h;return b}
async function fullImages(cache,wanted,edge){
 const ids=new Set(wanted.map(f=>f.id))
 for(const [id,b] of cache)if(!ids.has(id)){b.close();cache.delete(id)}
 for(const f of wanted)if(!cache.has(f.id)){
  if(stopped)throw Error('已取消')
  const data=await api.full({id:task.id,key:f.id,edge:Math.min(7000,edge*f.z*(task.c.motion==='none'&&f.move==='inherit'?1:1.3))})
  const img=await createImageBitmap(new Blob([data],{type:'image/png'}))
  cache.set(f.id,img)
 }
}
function release(cache){for(const img of cache.values())img.close();cache.clear()}
function wantedAt(p,t){
 return Film.required(p,t)
}
async function video(){
 const {c,frames,id,name}=task
 await flush()
 if(!await api.begin({c,id,name,frames:frames.length}))return
 const [w,h]=Time.dimensions(c,frames),canvas=canvasOf(w,h),cache=new Map()
 let last=null,jpeg,ok=false
 try{
  for(let n=0;n<plan.frames;){
   if(stopped)throw Error('已取消')
   const t=n/c.fps,{a,b}=Film.at(plan,t),fixed=a===b
   report('正在生成视频　'+Math.floor(n/plan.frames*100)+'%　·　'+Time.fmt(t)+' / '+Time.fmt(c.duration),n/plan.frames)
   if(!fixed||last!==a){
    await fullImages(cache,wantedAt(plan,t),Math.max(w,h))
    Film.draw(canvas,plan,t,cache)
    jpeg=await bytes(canvas,'image/jpeg',c.quality===15?.99:.965)
   }
   last=fixed?a:null
   let times=1
   if(fixed)while(times<12&&n+times<plan.frames){
    const following=Film.at(plan,(n+times)/c.fps)
    if(following.a!==a||following.b!==a)break
    times++
   }
   await api.write({bytes:jpeg,times})
   n+=times
  }
  if(stopped)throw Error('已取消')
  $('#stop').disabled=true;report('正在写入 MP4…',1)
  const file=await api.end()
  ok=true
  alertBox('视频已导出',w+' × '+h+'　·　'+c.fps+' fps　·　'+c.duration+' 秒　'+file,true)
 }finally{
  release(cache);canvas.width=canvas.height=1
  if(!ok){await api.abort();if(stopped)toast('已停止导出，未覆盖原文件')}
 }
}
$('#export').onclick=()=>run('请选择视频保存位置…',video)
async function picture(mode,previewOnly){
 const {frames,c}=task,[w,h]=Time.dimensions(c,frames)
 const cache=previewOnly?imgs:new Map()
 try{
  if(mode==='current'){
   const s=previewOnly?600/Math.max(w,h):1
   const canvas=canvasOf(Math.round(w*s),Math.round(h*s))
   if(!previewOnly)await fullImages(cache,wantedAt(plan,time),Math.max(w,h))
   Film.draw(canvas,plan,time,cache);return canvas
  }
  const items=mode==='pair'?[frames[0],frames.at(-1)]:frames
  const count=items.length
  const ratio=items.map(f=>Time.clamp(f.w/f.h,.38,2.5)),avg=ratio.reduce((a,b)=>a+b,0)/count
  const rows=count<4?1:Math.max(1,Math.round(Math.sqrt(count*avg/1.18)))
  const layout=[]
  for(let r=0,i=0;r<rows;r++){
   const n=Math.ceil((count-i)/(rows-r))
   const a=ratio.slice(i,i+n),height=(1-(n+1)*.005)/a.reduce((a,v)=>a+v,0)
   let left=.005
   for(let j=0;j<n;j++){
    const width=a[j]*height
    layout.push({x:left,y:r,w:width,h:height});left+=width+.005
   }
   i+=n
  }
  const rowHeights=Array.from({length:rows},(_,r)=>layout.find(b=>b.y===r).h)
  const caption=Math.min(.075,.15*layout.reduce((x,b)=>x+b.w,0)/count,Math.min(...layout.map(b=>b.w))*.48)
  const aspect=rowHeights.reduce((x,y)=>x+y,0)+rows*(caption+.005)+.005
  const W=Math.round(Math.min(previewOnly?710:Math.min(5120,2300*count),(previewOnly?520:7600)/aspect))
  const canvas=canvasOf(W,Math.ceil(W*aspect)),ctx=canvas.getContext('2d')
  ctx.fillStyle='#121316';ctx.fillRect(0,0,canvas.width,canvas.height)
  for(let j=0;j<items.length;j++){
   const f=items[j],i=frames.indexOf(f),box=layout[j]
   const tw=Math.round(W*box.w),th=Math.round(W*box.h),g=Math.round(W*.004),band=caption*W
   if(!previewOnly){report('生成过程图　'+(j+1)+' / '+items.length,j/items.length);await fullImages(cache,[f],Math.max(tw,th))}
   const im=cache.get(f.id),s=Math.min(tw/im.width,th/im.height)
   const x=Math.round(W*box.x),y=Math.round(W*(.005+rowHeights.slice(0,box.y).reduce((a,b)=>a+b+caption+.005,0)))
   ctx.fillStyle='#1a1c20';ctx.fillRect(x,y,tw,th)
   ctx.drawImage(im,x+(tw-s*im.width)/2,y+(th-s*im.height)/2,im.width*s,im.height*s)
   ctx.font='600 '+Math.max(6,Math.round(band*.44))+'px "Microsoft YaHei UI"';ctx.textBaseline='middle'
   ctx.fillStyle='#ffb557';ctx.fillText(Time.pad(i+1),x+g,y+th+band/2)
   ctx.fillStyle='#fff';ctx.fillText(f.label||(i===0?'修前':i===frames.length-1?'修后':Stack.label(f,i)),x+g+band*.95,y+th+band/2,tw-g*2-band)
  }
  return canvas
 }finally{if(!previewOnly)release(cache)}
}
$('#picture').onclick=()=>{
 dialog('导出无损图片','<select id="picMode"><option value="all">全部关键帧 · 修图过程图</option>'+(task.frames.length>1?'<option value="pair">修前与修后 · 并排对比</option>':'')+'<option value="current">当前视频画面</option></select><img id="sample"><p>过程图和对比图保留完整照片，当前画面包含对照、转场和标签。</p>','保存 PNG',()=>{
  const mode=$('#picMode').value;modal.close()
  return run('准备无损图片…',async()=>{
   await flush()
   const image=await picture(mode,false)
   const png=await bytes(image)
   if(stopped)return
   $('#stop').disabled=true
   const file=await api.picture({png,name:task.name+' · '+({all:'过程图',pair:'修前修后',current:'画面'})[mode]})
   if(file)alertBox('图片已导出',image.width+' × '+image.height+'　·　PNG　'+file,true)
  })
 })
 const select=$('#picMode')
 select.onchange=async()=>{try{const canvas=await picture(select.value,true);$('#sample').src=canvas.toDataURL()}catch(e){$('#hint').textContent=e.message}}
 select.onchange()
}
