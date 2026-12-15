(function (root, factory) {
  if (typeof module === 'object') module.exports=factory()
  else root.Layout=factory()
})(this,function () {
'use strict'
const edge=typeof module==='object'?require('./align'):window.fitEdges
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const sum=a=>a.reduce((s,v)=>s+v,0)
const initial=()=>({w:3600,h:2700,style:'smart',variant:0,pad:54,gap:24,r:0,bg:'#ffffff',fit:'contain',columns:0,faces:true})
const defaults=()=>({fx:.5,fy:.5,zoom:1,mode:'inherit'})
function ratio(im){ return clamp(im.w/im.h, .08,12.5) }
function valid(w,h){return Number.isInteger(w)&&Number.isInteger(h)&&Math.min(w,h)>=64&&Math.max(w,h)<=16384&&w*h<=64000000}
function roundRect(x,y,w,h){
 return {x:Math.round(x),y:Math.round(y),w:Math.round(x+w)-Math.round(x),h:Math.round(y+h)-Math.round(y)}
}
function parts(total,gap,weights) {
 const s=sum(weights),len=total-gap*(weights.length-1)
 if(len<weights.length)return null
 const out=[]
 let x=0
 for(const v of weights){
  const z=len*v/s
  if(z<1)return null
  out.push([x,z]); x+=z+gap
 }
 return out
}

function bands(area,ratios,gap,vertical,grid=false,cols=0) {
 const n=ratios.length, out=[]
 const W=vertical?area.h:area.w,H=vertical?area.w:area.h
 const a=ratios.map(x=>vertical?1/x:x)
 const visited=new Set()
 function make(ns) {
  const key=ns.join('-')
  if(visited.has(key))return
  visited.add(key)
  let k=0
  const slices=ns.map(m=>{
   const ar=a.slice(k,k+m); k+=m
   const avg=sum(ar)/m
   const width=W-(m-1)*gap
   const u=ar.map(x=>grid?1:Math.pow(clamp(x/avg,.34,3),.87))
   return {cells:parts(W,gap,u),weight:grid?1:Math.pow(width/sum(ar),.82)}
  })
  if(slices.some(s=>!s.cells))return
  const lines=parts(H,gap,slices.map(s=>s.weight))
  if(!lines)return
  const rects=[]
  lines.forEach(([y,h],row)=>slices[row].cells.forEach(([x,w])=>rects.push(vertical?
    roundRect(area.x+y,area.y+x,h,w):roundRect(area.x+x,area.y+y,w,h))))
  if(rects.some(b=>b.w<1||b.h<1))return
  rects.plan={d:vertical?'x':'y',kids:ns.map(m=>({d:vertical?'y':'x',kids:Array(m).fill(1)}))}
  out.push(rects)
 }
 if(grid&&cols) {
  const ns=[]
  for(let i=0;i<n;i+=cols)ns.push(Math.min(n-i,cols))
  make(ns)
  return out
 }
 const center=Math.sqrt(sum(a)*H/W)
 for(let rows=1;rows<=n;rows++){
  if(n>12 && Math.abs(rows-center)>3 && rows!==1 && rows!==n)continue
  const q=Math.floor(n/rows),rem=n%rows
  const even=Array.from({length:rows},(_,i)=>q+(i<rem?1:0))
  make(even);make(even.slice().reverse())
  if(rem)make(even.map((_,i)=>Math.round((i+1)*n/rows)-Math.round(i*n/rows)))
  if(grid||rows===1)continue
  const target=sum(a)/rows,weighted=[]
  let count=0,acc=0
  for(let i=1;i<rows;i++){
   const start=count
   do{acc+=a[count++]}while(count<n-(rows-i)&&acc+a[count]/2<target*i)
   weighted.push(count-start)
  }
  make(weighted.concat(n-count))
  if(rows<9&&n<=24){
   for(let i=1;i<rows;i++)for(const d of [-1,1]){
    let ns=even.slice();ns[i-1]+=d;ns[i]-=d
    if(ns[i]>0&&ns[i-1]>0)make(ns)
   }
  }
 }
 return out
}
function cost(bs,rs) {
 const unit=sum(bs.map(b=>b.w*b.h))/bs.length
 return sum(bs.map(({w,h},i)=>{
  const loss=Math.abs(Math.log((w/h)/rs[i]))
  const area=Math.log(w*h/unit)
  return loss+.38*loss*loss+.23*area*area
 }))/bs.length
}

function candidates(box,rs,g,style,columns) {
 const horiz=()=>bands(box,rs,g,false)
 const vert=()=>bands(box,rs,g,true)
 if(style==='grid')return bands(box,rs,g,false,true,columns)
 if(style==='rows')return horiz()
 if(style==='masonry')return vert()
 let list=style==='lead'?[]:horiz().concat(vert())
 if(rs.length===1){const one=[box];one.plan=1;return [one]}
 if(style==='lead'||(style==='smart'&&rs.length<11)){
  const target=clamp(2.9/(rs.length+1.9),.25,.62)
  for(const vertical of [false,true]){
   const axis=vertical?'h':'w',origin=vertical?'y':'x'
   const match=vertical?box.w/rs[0]/box.h:box.h*rs[0]/box.w
   const floor=style!=='lead'?.25:rs.length===2?.615:rs.length<=4?.56:rs.length<=7?.51:.385
   const pct=clamp(.52*target+.48*match,floor,.63)
   const first={...box},rest={...box}
   first[axis]=Math.round((box[axis]-g)*pct)
   rest[origin]+=first[axis]+g;rest[axis]-=first[axis]+g
   if(first[axis]<1||rest[axis]<1)continue
   for(const v of [true,false]){
    const options=bands(rest,rs.slice(1),g,v)
    for(const group of options){
     const bs=[first,...group]
     bs.plan={d:vertical?'y':'x',kids:[1,group.plan]}
     list.push(bs)
    }
   }
  }
 }
 return list
}
function calc(c,images){
 const n=images.length,rs=images.map(ratio)
 let {w,h,pad,gap}=c
 if(!n)return {w,h,pad,gap,rects:[],count:0}
 if(c.style==='custom'&&c.tiles?.length){
  pad=Math.min(pad,Math.floor(Math.min(w,h)*.24))
  const W=w-2*pad,H=h-2*pad
  const min=Math.min(...c.tiles.map(b=>Math.min(b.w*W,b.h*H)))
  gap=Math.max(0,Math.min(gap,Math.floor(min*.64)))
  const rects=c.tiles.slice(0,n).map(b=>{
   const clampX=x=>Math.min(w-pad-1,Math.max(pad,Math.round(x)))
   const clampY=y=>Math.min(h-pad-1,Math.max(pad,Math.round(y)))
   const x=clampX(pad+b.x*(W+gap)),y=clampY(pad+b.y*(H+gap))
   return {x,y,w:Math.max(1,Math.round(pad+(b.x+b.w)*(W+gap)-gap)-x),h:Math.max(1,Math.round(pad+(b.y+b.h)*(H+gap)-gap)-y)}
  })
  return {w,h,pad,gap,count:1,rects}
 }
 if(c.style==='strip'){
  const k=sum(images.map(m=>m.h/m.w))
  function fits(x) {
   const p=Math.min(pad,Math.floor(x*.2)),g=Math.min(gap,Math.floor(x*.1))
   const y=Math.max(64,Math.round((x-2*p)*k+g*(n-1)+2*p))
   return valid(x,y)
  }
  if(!fits(w)){
   let lo=64,hi=w
   while(hi-lo>1){
    const mid=Math.floor((lo+hi)/2)
    if(fits(mid))lo=mid
    else hi=mid
   }
   w=lo
  }
  pad=Math.min(pad,Math.floor(w*.2))
  const limit=Math.min(16384,Math.floor(64000000/w))
  gap=Math.min(gap,Math.floor(w*.1),Math.floor((limit-n-2*pad)/Math.max(1,n-1)))
  const weights=images.map(m=>m.h/m.w)
  h=clamp(Math.round((w-2*pad)*k+gap*(n-1)+2*pad),Math.max(64,n+2*pad+gap*(n-1)),limit)
  const rows=parts(h-2*pad,gap,weights.map(v=>Math.max(v,k*2/Math.max(1,h-2*pad-gap*(n-1)))))
  if(rows)return {w,h,gap,pad,count:1,rects:rows.map(([y,b])=>roundRect(pad,y+pad,w-2*pad,b))}
 }
 pad=clamp(pad,0,Math.floor(Math.min(w,h)*.28))
 const box={x:pad,y:pad,w:w-2*pad,h:h-2*pad}
 let list
 do {
  list=candidates(box,rs,gap,c.style,c.columns)
  if(list.length||!gap)break
  gap=Math.floor(gap*.6)
 }while(true)
 if(!list.length)list=bands(box,rs,0,false,true,Math.ceil(Math.sqrt(n)))
 const keys=new Set()
 const smartFit=c.fit==='contain'&&c.align!==false
 let available=smartFit?list.map(bs=>bs.plan&&edge.solve(bs.plan,images,box,gap)).filter(Boolean):[]
 if(c.style==='lead'&&available.length&&n>1){
  const major=available.filter(({bs})=>bs[0].w*bs[0].h>=Math.max(...bs.slice(1).map(r=>r.w*r.h)))
  if(major.length)available=major
 }
 if(!available.length)available=list.map(bs=>({bs,score:cost(bs,rs)}))
 const options=available.sort((a,b)=>a.score-b.score).filter(({bs})=>{
  const k=bs.map(b=>[b.x,b.y,b.w,b.h].map(x=>Math.round(x*20/Math.max(w,h))).join(',')).join('/')
  if(keys.has(k))return false
  keys.add(k);return true
 })
 const count=Math.min(options.length,8)
 const rects=options[c.variant%count].bs
 if(c.tight&&smartFit&&rects[0]?.aligned){
  const left=Math.min(...rects.map(b=>b.x)),top=Math.min(...rects.map(b=>b.y))
  const dx=Math.min(left-pad,Math.floor((w-64)/2)),dy=Math.min(top-pad,Math.floor((h-64)/2))
  if(dx>0||dy>0){
   for(const b of rects){b.x-=dx;b.y-=dy}
   w-=dx*2;h-=dy*2
  }
 }
 return {w,h,pad,gap,count,rects}
}

function crop(im,b,c) {
 const cover=(im.mode==='inherit'?c.fit:im.mode)==='cover'
 if(cover&&c.faces&&im.face?.n&&!im.manual){
  const {x1,y1,x2,y2}=im.face
  const z=Math.max(b.w/im.w,b.h/im.h),u=b.w/(z*im.w),v=b.h/(z*im.h)
  if(x2-x1>u+.00001||y2-y1>v+.00001)return crop({...im,mode:'contain'},b,c)
  const aim=(a,d,f,center)=>f>=.99999?.5:clamp(clamp((a+d)/2-f*center,d-f,a)/(1-f),0,1)
  im={...im,fx:aim(x1,x2,u,.5),fy:aim(y1,y2,v,.40),zoom:1}
 }
 const scale=cover?Math.max(b.w/im.w,b.h/im.h)*im.zoom:Math.min(b.w/im.w,b.h/im.h)
 const sw=cover?clamp(Math.round(b.w/scale),1,im.w):im.w
 const sh=cover?clamp(Math.round(b.h/scale),1,im.h):im.h
 const dw=cover||b.aligned?b.w:clamp(Math.round(scale*im.w),1,b.w)
 const dh=cover||b.aligned?b.h:clamp(Math.round(scale*im.h),1,b.h)
 return {sx:Math.round((im.w-sw)*im.fx),sy:Math.round((im.h-sh)*im.fy),sw,sh,
  dx:Math.floor((b.w-dw)/2),dy:Math.floor((b.h-dh)/2),dw,dh,scale}
}
return {calc,crop,clamp,valid,initial,defaults}
})

