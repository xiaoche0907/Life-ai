'use strict'
const Film=(()=>{
 const {clamp}=Time
 const moves={none:'固定全图',detail:'全图 + 局部对照',pair:'上一步与当前并排',original:'修前与当前并排'}
 const effects={cut:'直接切换',wipe:'扫线对比',fade:'原位叠化',split:'中心展开',local:'从改动处显现'}
 const presets={
  clean:{name:'逐步回放',trans:'wipe',motion:'none',pace:'show',hook:false,blend:.56,ratio:'原图',duration:10,music:'auto',labels:true},
  detail:{name:'放大改动',trans:'local',motion:'detail',pace:'show',hook:false,blend:.36,ratio:'4:5',duration:12,music:'auto',labels:true},
  reveal:{name:'原片对照',trans:'fade',motion:'original',pace:'even',hook:false,blend:.28,ratio:'原图',duration:8,music:'auto',labels:true},
  pop:{name:'节拍快切',trans:'cut',motion:'none',pace:'fast',hook:true,blend:.18,ratio:'9:16',duration:8,music:'auto',labels:true}
 }
 const smooth=x=>x*x*(3-2*x)
 function upgrade(t){
  const c=t.c
  if(!Object.hasOwn(moves,c.motion))c.motion='none'
  if(!Object.hasOwn(effects,c.trans))c.trans='wipe'
  for(const f of t.frames){
   if(!Object.hasOwn(moves,f.move))f.move='inherit'
   if(!Object.hasOwn(effects,f.transition))f.transition='inherit'
  }
  return t
 }
 const parts=(task,audio)=>{
  const {frames,c}=task
  const shots=frames.map((f,i)=>{
   const title=f.label||(i===0?'修前':i===frames.length-1?'修后':Stack.label(f,i))
   const region=i?Regions.diff(frames[i-1],f,imgs):null
   return {f,i,title,region}
  })
  if(c.hook&&shots.length>1)shots.unshift({f:frames.at(-1),i:frames.length-1,title:'成片预览',intro:true})
  return {...Time.plan(c,shots.length,audio),shots,c,items:frames}
 }
 function mode(p,i,key){
  const s=p.shots[i],t=key==='move'
  if(s.intro)return t?'none':'cut'
  if(!t&&s.i===0)return 'cut'
  if(!t&&(s.i===1||s.i===p.items.length-1)&&mode(p,i,'move')==='detail')return 'cut'
  return s.f[key]!=='inherit'?s.f[key]:p.c[t?'motion':'trans']
 }
 function at(p,t){
  const {shots,times,c}=p,i=Time.locate(times,t)
  for(const j of [i,i+1]){
   if(!j||j>=shots.length)continue
   const fx=mode(p,j,'transition')
   if(fx==='cut')continue
   const d=Math.min(c.blend,(times[j]-times[j-1])*.75,(times[j+1]-times[j])*.75)
   if(d>0&&Math.abs(times[j]-t)<d/2)return {i,a:j-1,b:j,u:clamp(.5+(t-times[j])/d,0,1),fx}
  }
  return {i,a:i,b:i,u:0,fx:'cut'}
 }
 function required(p,t){
  const {i,a,b}=at(p,t),s=p.shots[i],m=mode(p,i,'move')
  const list=[p.shots[a].f,p.shots[b].f]
  if(m!=='none')list.push(p.items[m==='original'?0:Math.max(0,s.i-1)])
  return [...new Set(list)]
 }
 function badge(ctx,text,x,y,size,light=false){
  ctx.save()
  ctx.font='600 '+size+'px "Microsoft YaHei UI"'
  ctx.textAlign='left';ctx.textBaseline='middle'
  while(text.length>2&&ctx.measureText(text).width>ctx.canvas.width*.54)text=text.slice(0,-2)+'…'
  ctx.fillStyle=light?'#ffb354':'#0b0d11ce'
  ctx.beginPath();ctx.roundRect(x,y,ctx.measureText(text).width+size*1.32,size*1.92,size*.35);ctx.fill()
  ctx.fillStyle=light?'#18130e':'#ffffff'
  ctx.fillText(text,x+size*.66,y+size*.99)
  ctx.restore()
 }
 function box(ctx,img,f,x,y,w,h,fit){
  const r=fit==='crop'?Math.max(w/img.width,h/img.height):Math.min(w/img.width,h/img.height)
  const iw=r*img.width*f.z,ih=r*img.height*f.z
  const px=x+(w-iw)*(iw>w?f.x:.5),py=y+(h-ih)*(ih>h?f.y:.5)
  ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip()
  if(iw<w-.1||ih<h-.1){
   ctx.fillStyle=fit==='white'?'#fff':fit==='black'?'#000':'#111217'
   ctx.fillRect(x,y,w,h)
   if(fit==='blur'){
    const k=Math.max(w/img.width,h/img.height)*1.25
    ctx.save();ctx.filter='blur('+Math.max(4,Math.round(Math.max(w,h)/41))+'px) brightness(43%)'
    ctx.drawImage(img,x+(w-img.width*k)/2,y+(h-img.height*k)/2,img.width*k,img.height*k)
    ctx.restore()
   }
  }
  ctx.drawImage(img,px,py,iw,ih);ctx.restore()
  return {x:px,y:py,w:iw,h:ih}
 }
 function crop(f,region,ratio){
  const aspect=f.w/f.h
  const target=f.aim?{x:f.x,y:f.y}:region?.local?region:{x:.5,y:.5}
  const zoom=region?.local?clamp(Math.max(region.w*1.58,region.h*ratio/aspect*1.58),.14,.95):.67
  const w=Math.min(1,ratio/aspect,zoom/f.z),h=w*aspect/ratio
  return {x:clamp(target.x-w*.5,0,1-w),y:clamp(target.y-h*.5,0,1-h),w,h}
 }
 function inset(ctx,img,r,x,y,w,h){
  ctx.drawImage(img,r.x*img.width,r.y*img.height,r.w*img.width,r.h*img.height,x,y,w,h)
 }
 function draw(canvas,p,t,images,peek=false){
  if(!p.shots.length)return
  const {width:w,height:h}=canvas,ctx=canvas.getContext('2d',{alpha:false})
  const {i,a,b,u,fx}=at(p,t),s=p.shots[i],c=p.c,m=mode(p,i,'move')
  const size=Math.max(9,Math.round(Math.min(w,h)*.031)),pad=Math.round(size*.78),gap=Math.max(2,Math.round(size*.24))
  ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
  ctx.fillStyle='#111215';ctx.fillRect(0,0,w,h)
  let x=0,y=0,W=w,H=h,marks=[]
  const prev=p.items[m==='original'?0:Math.max(0,s.i-1)],cur=s.f,pre=images.get(prev.id)
  const region=s.region||p.shots[i+1]?.region
  const detail=m==='detail'&&s.i>0&&s.i<p.items.length-1,side=m==='pair'||m==='original'
  const across=w/h>cur.w/cur.h
  if(detail){
   if(w/h>1.15)W=Math.round(w*.64)-gap
   else H=Math.round(h*.6)-gap
  }else if(side){
   if(across){W=(w-gap)/2;x=W+gap}else{H=(h-gap)/2;y=H+gap}
   box(ctx,pre,cur,0,0,W,H,c.fit)
   marks.push([m==='original'||s.i<=1?'修前':'上一步',pad,pad,size])
  }
  const put=j=>{
   const f=p.shots[j].f
   return box(ctx,peek?pre:images.get(f.id),side||peek?cur:f,x,y,W,H,c.fit)
  }
  const dest=put(peek?i:a)
  if(!peek&&b!==a){
   const q=smooth(u),r=p.shots[b].region
   ctx.save()
   ctx.beginPath();ctx.rect(x,y,W,H);ctx.clip()
   if(fx==='fade')ctx.globalAlpha=q
   else{
    ctx.beginPath()
    if(fx==='local'&&r?.local){
     const cx=dest.x+r.x*dest.w,cy=dest.y+r.y*dest.h
     const radius=Math.hypot(Math.max(cx-x,x+W-cx),Math.max(cy-y,y+H-cy))
     ctx.arc(cx,cy,q*radius,0,Math.PI*2)
    }else if(fx==='local')ctx.globalAlpha=q
    else ctx.rect(x+(fx==='split'?(1-q)*W/2:0),y,W*q,H)
    if(!(fx==='local'&&!r?.local))ctx.clip()
   }
   put(b);ctx.restore()
   if(fx==='wipe'){
    const left=x+W*q
    ctx.fillStyle='#ffffffee';ctx.fillRect(left,y,Math.max(1,W*.002),H)
   }
  }
  if(detail){
   const horizontal=w/h<=1.15
   const dw=horizontal?(w-gap)/2:w-W-gap,dh=horizontal?h-H-gap:(h-gap)/2
   const dx=horizontal?0:W+gap,dy=horizontal?H+gap:0
   const dx2=horizontal?dw+gap:dx,dy2=horizontal?dy:dh+gap
   const r=crop(cur,region,dw/dh)
   {
    inset(ctx,pre,r,dx,dy,dw,dh)
    inset(ctx,peek?pre:images.get(cur.id),r,dx2,dy2,dw,dh)
    marks.push([s.i===1?'修前':'上一步',dx+pad,dy+pad,size*.85],[peek?'上一步':'本步',dx2+pad,dy2+pad,size*.85,true])
    if(region?.local||cur.aim){
     ctx.save();ctx.beginPath();ctx.rect(x,y,W,H);ctx.clip()
     ctx.lineWidth=Math.max(1,size*.065)
     ctx.strokeStyle='#ffbc60e0'
     ctx.strokeRect(dest.x+dest.w*r.x,dest.y+dest.h*r.y,dest.w*r.w,dest.h*r.h);ctx.restore()
    }
   }
  }
  if(c.labels){
   for(const mark of marks)badge(ctx,...mark)
   if(!peek)badge(ctx,(!s.intro&&p.items.length>2?Time.pad(s.i+1)+' / '+Time.pad(p.items.length)+'   ':'')+s.title,x+pad,y+pad,size)
  }
  if(peek)badge(ctx,prev===cur?'修前':m==='original'?'原片':'查看上一步',x+pad,y+pad,size,true)
  if(c.sign){
   ctx.font='500 '+Math.round(size*.85)+'px "Microsoft YaHei UI"';ctx.textAlign='right'
   ctx.fillStyle='#ffffffd9';ctx.shadowColor='#0009';ctx.shadowBlur=size*.28;ctx.fillText(c.sign,w-pad,h-pad,w*.73)
  }
  ctx.restore()
 }
 return {draw,parts,mode,at,moves,effects,presets,required,upgrade}
})()
