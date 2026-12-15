'use strict'
const $=id=>document.getElementById(id)
const full=()=>({x:.5,y:.5,z:1})
const S={pics:[null,null],layout:'wipe',mode:'image',waterType:'text',logo:null,angle:-24,wx:.5,wy:.5,
 cam:full(),split:.5,dx:0,dy:0,areas:[],index:-1,time:0,playing:false,demo:true,drawBox:false,drag:null}
const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(x,h))
function limit(p){
 const z=clamp(p.z,1,10),f=.5/z
 return {x:clamp(p.x,f,1-f),y:clamp(p.y,f,1-f),z}
}
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const ratio=()=>S.pics[0]?S.pics[0].w/S.pics[0].h:1.5
const profiles={
 image:{aspect:'auto',fit:'contain',rw:4,rh:5},video:{aspect:'auto',fit:'contain',rw:9,rh:16}
}
function chosen(kind){
 const p=profiles[kind]
 if(p.aspect==='auto')return 0
 if(p.aspect==='custom')return clamp(p.rw/p.rh,.1,10)
 const [w,h]=p.aspect.split(':')
 return w/h
}
function natural(layout=S.layout){
 if(layout==='grid'){
  const n=Math.max(allPics().length,2),cols=Math.ceil(Math.sqrt(n*1.5/ratio()))
  const x=clamp(cols,1,n)
  return ratio()*x/Math.ceil(n/x)
 }
 return ratio()*(layout==='pair'?2:1)
}
const viewRatio=(kind=S.mode)=>chosen(kind)||natural()
function matrix(n,aspect,itemAspect){
 let best=-1,cols=1
 for(let x=1;x<=n;x++){
  const rows=Math.ceil(n/x),cell=aspect*rows/x
  const score=Math.min(cell/itemAspect,itemAspect/cell)*n/(rows*x)
  if(score>best){cols=x;best=score}
 }
 return {cols,rows:Math.ceil(n/cols)}
}
function cellAt(i,n,w,h,cols,rows,gap=0){
 const row=Math.floor(i/cols),count=Math.min(cols,n-row*cols)
 const cw=(w-(cols-1)*gap)/cols,ch=(h-(rows-1)*gap)/rows
 return {x:(i%cols+(cols-count)*.5)*(cw+gap),y:row*(ch+gap),w:cw,h:ch}
}
const isSweep=layout=>layout==='wipe'||layout==='feather'
function boxes(layout,w,h){
 if(isSweep(layout))return [{x:0,y:0,w,h}]
 const n=layout==='pair'?2:allPics().length
 const {cols,rows}=matrix(n,w/h,ratio())
 const gap=Math.max(1,Math.round(.003*Math.min(w,h)))
 return Array.from({length:n},(_,i)=>cellAt(i,n,w,h,cols,rows,gap))
}
function placement(ar,w,h,kind){
 const fill=profiles[kind].fit==='cover',factor=fill?Math.max(w/ar,h):Math.min(w/ar,h)
 const dw=factor*ar,dh=factor
 return {x:(w-dw)*.5,y:(h-dh)*.5,w:dw,h:dh}
}

function backdrop(c,pic,x,y,w,h){
 if(!pic.mat){
  const tile=canvas(112,112),g=tile.getContext('2d')
  g.fillStyle='#161923';g.fillRect(0,0,112,112)
  g.filter='blur(9px)';g.drawImage(pic.proxy||pic.im,-26,-26,164,164)
  g.filter='none';g.fillStyle='#0a0e19a8';g.fillRect(0,0,112,112)
  pic.mat=tile
 }
 c.drawImage(pic.mat,x,y,w,h)
}

const detailTiles=new Map(),visibleTiles=new Set()
let decodingTiles=0
function beginDetails(){visibleTiles.clear()}
function clearDetails(){beginDetails();endDetails()}
function endDetails(){
 for(const [key,tile] of detailTiles)if(!visibleTiles.has(key)){
  tile.bitmap?.close();detailTiles.delete(key)
 }
 for(const [key,tile] of detailTiles){
  if(decodingTiles>=2)break
  if(tile.started)continue
  tile.started=true;decodingTiles++
  const {file,x,y,w,h,resizeWidth,resizeHeight}=tile
  createImageBitmap(file,x,y,w,h,{resizeWidth,resizeHeight,resizeQuality:'high'}).then(bitmap=>{
   if(detailTiles.get(key)===tile)tile.bitmap=bitmap
   else bitmap.close()
  }).catch(()=>{tile.failed=true}).finally(()=>{decodingTiles--;requestPaint()})
 }
}
function inspectTile(pic,mx,my,u,rect){
 const px=(mx-u/2)*pic.w,py=(my-u/2)*pic.h
 const x=Math.max(0,Math.floor(px)),y=Math.max(0,Math.floor(py))
 const w=Math.min(pic.w,Math.ceil(px+u*pic.w))-x,h=Math.min(pic.h,Math.ceil(py+u*pic.h))-y
 const scale=Math.min(1,rect.w/w,rect.h/h,Math.sqrt(4200000/(w*h)))
 const resizeWidth=Math.max(1,Math.round(w*scale)),resizeHeight=Math.max(1,Math.round(h*scale))
 const key=[pic.id,x,y,w,h,resizeWidth,resizeHeight].join(',')
 visibleTiles.add(key)
 if(!detailTiles.has(key))detailTiles.set(key,{file:pic.file,x,y,w,h,resizeWidth,resizeHeight})
 return detailTiles.get(key)
}
function photo(ctx,i,cam,x,y,w,h,raw=false,pic=S.pics[i],kind=S.mode,offset=null){
 if(!pic)return
 const p=limit(cam),off=offset||{dx:S.dx,dy:S.dy},dx=raw?0:off.dx,dy=raw?0:off.dy
 const visible=1-Math.max(Math.abs(dx),Math.abs(dy))
 const u=visible/p.z,mx=.5+(p.x-.5)*visible+dx*(i? .5:-.5),my=.5+(p.y-.5)*visible+dy*(i? .5:-.5)
 const rect=placement(pic.w/pic.h,w,h,kind)
 ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip()
 if(!raw&&(rect.w<w-1||rect.h<h-1)){
  backdrop(ctx,pic,x,y,w,h)
  ctx.fillStyle='#16171b';ctx.fillRect(x+rect.x,y+rect.y,rect.w,rect.h)
 }
 const tile=ctx.preview==='inspect'&&pic.proxy&&rect.w>pic.proxy.width*u
  ?inspectTile(pic,mx,my,u,rect):null
 const proxy=(raw||ctx.preview)&&!tile?.failed&&pic.proxy
 const sw=tile?.bitmap?pic.w*tile.bitmap.width/tile.w:proxy?proxy.width:pic.w
 const sh=tile?.bitmap?pic.h*tile.bitmap.height/tile.h:proxy?proxy.height:pic.h
 const sx=mx-u/2-(tile?.bitmap?tile.x/pic.w:0),sy=my-u/2-(tile?.bitmap?tile.y/pic.h:0)
 ctx.drawImage(tile?.bitmap||proxy||pic.im,sx*sw,sy*sh,u*sw,u*sh,x+rect.x,y+rect.y,rect.w,rect.h)
 ctx.restore()
}
function stamp(c,w,h){
 if(!$('watermark').checked)return
 const logo=S.waterType==='logo',text=$('signature').value.trim()
 if(logo?!S.logo:!text)return
 const place=$('place').value
 if((c.preview||c.video)&&place==='tile'){
  const key=JSON.stringify([w,h,S.angle,logo?S.logo.id:text,$('size').value,$('opacity').value,$('color').value])
  if(c.waterLayer?.key!==key){
   const layer=canvas(Math.ceil(w),Math.ceil(h)),g=layer.getContext('2d')
   g.imageSmoothingQuality=c.imageSmoothingQuality
   paintStamp(g,w,h,place,logo,text)
   c.waterLayer={key,layer}
  }
  c.drawImage(c.waterLayer.layer,0,0)
  return
 }
 paintStamp(c,w,h,place,logo,text)
}
function paintStamp(c,w,h,place,logo,text){
 const tile=place==='tile'
 c.save()
 const size=Math.min(w,h)*$('size').value/100
 const a=S.angle*Math.PI/180
 c.font='600 48px "Segoe UI","Microsoft YaHei UI",sans-serif'
 const ar=logo?S.logo.w/S.logo.h:c.measureText(text).width/53
 const ww=Math.min(size,size*ar*1.4),hh=ww/ar
 const rw=Math.abs(Math.cos(a))*ww+Math.abs(Math.sin(a))*hh,rh=Math.abs(Math.sin(a))*ww+Math.abs(Math.cos(a))*hh
 c.globalAlpha=(100-$('opacity').value)/100
 c.fillStyle=$('color').value;c.textBaseline='middle';c.textAlign='center'
 c.font='600 '+hh*.9+'px "Segoe UI","Microsoft YaHei UI",sans-serif'
 const paint=(x,y)=>{
  c.save();c.translate(x,y);c.rotate(a)
  if(logo)c.drawImage(S.logo.im,-ww/2,-hh/2,ww,hh)
  else{c.shadowBlur=hh*.08;c.shadowColor='#0006';c.shadowOffsetY=hh*.03;c.fillText(text,0,0,ww)}
  c.restore()
 }
 if(tile){
  const gx=Math.max(w*.105,ww*1.6),gy=Math.max(h*.09,rh*1.35,size*.64)
  for(let j=-1;j*gy<h+gy;j++)for(let i=-1;i*gx<w+gx;i++)paint(gx*(i+(j%2?.24:.74)),gy*(j+.45))
 }else{
  const m=Math.min(w,h)*.035
  const [x,y]=place==='center'?[w/2,h/2]:place==='free'?[S.wx*w,S.wy*h]:
    [place.endsWith('r')?w-rw/2-m:rw/2+m,place.startsWith('b')?h-rh/2-m:rh/2+m]
  paint(clamp(x,rw/2,w-rw/2),clamp(y,rh/2,h-rh/2))
 }
 c.restore()
}
const ease=x=>.5-.5*Math.cos(Math.PI*clamp(x))
function moment(time,version){
 const points=S.layout==='grid'||version===S.pics[1]?S.areas:version?.match?.list||[]
 const list=$('tour').checked?[full(),...points]:[full()]
 const count=list.length
 const step=clamp(time)*(count+(count>1?.38:0))
 const i=Math.min(count-1,Math.floor(step)),u=step-i
 const prev=i?list[i-1]:list[0],p=list[i]
 const from=limit(u<1?prev:p),to=limit(u<1?p:full())
 const f=u<1?ease(u/.28):ease((u-1)/.38)
 const blend=(a,b)=>a+(b-a)*f
 const z=1/blend(1/from.z,1/to.z)
 const cam={x:blend(from.x,to.x),y:blend(from.y,to.y),z}
 const inset=S.layout==='feather'?0:.015
 const start=i%2?inset:1-inset,end=1-start
 const split=u>=1?end+(.5-end)*f:start+(end-start)*ease((u-(i?.30:.10))/(i?.61:.79))
 return {cam,split}
}
function moviePose(time){
 const roll=S.layout!=='grid'&&S.versions.length>1&&$('roll').checked
 const seq=roll?S.versions:[S.pics[1]],n=seq.length
 const i=Math.min(n-1,Math.floor(time*n)),local=time*n-i
 const {cam,split}=moment(local,seq[i])
 return {cam,split,version:seq[i]}
}
function movie(c,w,h,time){
 const {cam,split,version}=moviePose(time)
 panel(c,w,h,cam,split,S.layout,'','video',version)
}
function caption(c,x,y,w,h,text,right=false){
 const u=Math.max(.18,Math.min(w*.95,h)/(S.versions.length>1?305:462))
 c.save();c.translate(x,y);c.scale(u,u)
 c.font='600 15px "Microsoft YaHei UI",sans-serif';c.textBaseline='middle'
 const tw=c.measureText(text).width+24
 if(tw+20<w/u){
  const left=right?w/u-tw-13:13
  c.fillStyle='#0b0d14ba';c.beginPath();c.roundRect(left,13,tw,31,7);c.fill()
  c.fillStyle='#fff';c.fillText(text,left+12,28)
 }
 c.restore()
}

function wipePhoto(c,i,cam,w,h,pic,kind,off){
 if(!c.hold)return photo(c,i,cam,0,0,w,h,false,pic,kind,off)
 const key=[pic.id,cam.x,cam.y,cam.z,off.dx,off.dy].join(',')
 const layers=c.layers??=[]
 const g=layers[i]??=canvas(w,h).getContext('2d',{alpha:false})
 if(g.key!==key){
  g.imageSmoothingQuality=c.imageSmoothingQuality
  g.fillStyle='#10141b';g.fillRect(0,0,w,h)
  photo(g,i,cam,0,0,w,h,false,pic,kind,off)
  g.key=key
 }
 c.drawImage(g.canvas,0,0)
}


function featherPhoto(c,cam,w,h,mid,source,kind,off){
 const span=Math.max(2,2*Math.round(w*Number($('feather').value)/200))
 const radius=Math.min(span/2,mid,w-mid)
 const left=mid-radius,right=mid+radius
 if(left>0){
  c.save();c.beginPath();c.rect(0,0,left,h);c.clip()
  c.fillStyle='#10141b';c.fillRect(0,0,left,h)
  wipePhoto(c,0,cam,w,h,source,kind,off)
  c.restore()
 }
 if(!radius)return
 if(c.band?.canvas.width!==span||c.band.canvas.height!==h){
  c.band=canvas(span,h).getContext('2d')
 }
 const g=c.band,bw=right-left
 g.preview=c.preview;g.imageSmoothingQuality=c.imageSmoothingQuality
 g.hold=c.hold;g.layers=c.layers
 g.save();g.beginPath();g.rect(0,0,bw,h);g.clip()
 g.fillStyle='#10141b';g.fillRect(0,0,bw,h)
 g.translate(-left,0);wipePhoto(g,0,cam,w,h,source,kind,off)
 g.restore()
 if(g.maskWidth!==bw){
  const mask=g.createLinearGradient(0,0,bw,0)
  for(let i=0;i<=16;i++)mask.addColorStop(i/16,'rgba(0,0,0,'+(1-ease(i/16))+')')
  g.mask=mask;g.maskWidth=bw
 }
 g.save();g.globalCompositeOperation='destination-in'
 g.fillStyle=g.mask;g.fillRect(0,0,bw,h);g.restore()
 c.drawImage(g.canvas,0,0,bw,h,left,0,bw,h)
}
function panel(c,w,h,cam,split,layout,ordinal='',kind=S.mode,version=S.pics[1]){
 c.save();c.beginPath();c.rect(0,0,w,h);c.clip()
 c.fillStyle='#10141b';c.fillRect(0,0,w,h)
 const source=S.pics[0],multi=S.versions.length>1,labels=$('labels').checked
 const label=pic=>ordinal+(pic===source?'修前':multi?'版本 '+(1+S.versions.indexOf(pic)):'修后')
 const offs=pic=>pic?.match||{dx:0,dy:0}
 if(isSweep(layout)){
  const mid=Math.round(w*split),off=offs(version)
  wipePhoto(c,1,cam,w,h,version,kind,off)
  if(layout==='feather')featherPhoto(c,cam,w,h,mid,source,kind,off)
  else{
   c.save();c.beginPath();c.rect(0,0,mid,h);c.clip()
   c.fillStyle='#10141b';c.fillRect(0,0,w,h)
   wipePhoto(c,0,cam,w,h,source,kind,off);c.restore()
   const line=Math.max(1,Math.round(Math.min(w,h)*.0025))
   c.fillStyle='#ffffffdf';c.fillRect(mid-line/2,0,line,h)
  }
  if(labels&&split>.16)caption(c,0,0,w,h,label(source))
  if(labels&&split<.84)caption(c,0,0,w,h,label(version),true)
 }else{
  const items=layout==='grid'?allPics():[source,version]
  boxes(layout,w,h).forEach(({x,y,w:cw,h:ch},i)=>{
   const pic=items[i],off=offs(i?pic:version)
   photo(c,i,cam,x,y,cw,ch,false,pic,kind,off)
   if($('place').value!=='free'){
    c.save();c.translate(x,y);c.beginPath();c.rect(0,0,cw,ch);c.clip();stamp(c,cw,ch);c.restore()
   }
   if(labels)caption(c,x,y,cw,ch,label(pic))
  })
 }
 if(isSweep(layout)||$('place').value==='free')stamp(c,w,h)
 c.restore()
}
function details(){
 return $('sheet').value==='all'?S.areas:[]
}
function dimensions(video){
 const kind=video?'video':'image',a=viewRatio(kind)
 if(video){
  const edge=+$('edge').value
  return [Math.max(2,Math.round(Math.min(1,a)*edge/2)*2),Math.max(2,Math.round(Math.min(1,1/a)*edge/2)*2)]
 }
 const extra=chosen('image')?0:details().length*(1/natural(S.layout==='grid'?'grid':'pair')+.008)
 const k=1/a+extra
 const w=Math.max(1,Math.floor(Math.min(+$('width').value||S.pics[0]?.w||1280,8192,15100/k,Math.sqrt(43000000/k))))
 return [w,Math.max(1,Math.round(w*k))]
}
function sheet(proof=false){
 const [W,H]=dimensions(false),s=proof?Math.min(1,2400/Math.max(W,H)):1
 const w=Math.round(W*s),h=Math.round(H*s),dest=canvas(w,h),c=dest.getContext('2d',{alpha:false})
 c.imageSmoothingQuality='high';c.fillStyle='#10141b';c.fillRect(0,0,w,h)
 const current=$('sheet').value==='current',list=details(),n=list.length
 const detailLayout=S.layout==='grid'?'grid':'pair',gap=Math.round(Math.min(w,h)*.007)
 const draw=(b,p,i=-1)=>{
  c.save();c.translate(Math.round(b.x),Math.round(b.y))
  panel(c,Math.round(b.w),Math.round(b.h),p,current?S.split:.5,i<0?S.layout:detailLayout,i<0?'':String(i+1).padStart(2,'0')+'  ','image')
  c.restore()
 }
 if(!n)draw({x:0,y:0,w,h},current?S.cam:full())
 else if(!chosen('image')){
  const first=w/natural(),unit=w/natural(detailLayout)
  draw({x:0,y:0,w,h:first},full())
  list.forEach((p,i)=>draw({x:0,y:first+(i+1)*w*.008+i*unit,w,h:unit},p,i))
 }else{
  const side=w/h>1.32
  const hero=side?{x:0,y:0,w:Math.round(w*.54),h}:{x:0,y:0,w,h:Math.round(h*(n>2?.46:.54))}
  draw(hero,full())
  const x=side?hero.w+gap:0,y=side?0:hero.h+gap
  const {cols,rows}=matrix(n,(w-x)/(h-y),natural(detailLayout))
  list.forEach((p,i)=>{
   const b=cellAt(i,n,w-x,h-y,cols,rows,gap)
   draw({...b,x:b.x+x,y:b.y+y},p,i)
  })
 }
 return dest
}
