'use strict'
const Time=(()=>{
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),pad=n=>String(n).padStart(2,'0')
 function fmt(s){s=Math.max(0,Math.round(s*10));return pad(Math.floor(s/600))+':'+pad(Math.floor(s/10)%60)+'.'+s%10}
 function dimensions(c,items){
  const [a,b]=c.ratio==='原图'?[items[0]?.w||16,items[0]?.h||9]:c.ratio==='自定'?[c.rw,c.rh]:c.ratio.split(':').map(Number)
  const r=clamp(a/b,1/5,5),n=c.edge,even=x=>2*Math.round(x/2)
  return r>=1?[n,even(n/r)]:[even(n*r),n]
 }
 const defaults=()=>({duration:10,ratio:'原图',rw:4,rh:5,fit:'blur',edge:1920,fps:30,quality:18,
  locked:true,pace:'show',trans:'wipe',blend:.55,motion:'none',hook:false,labels:true,sign:'',music:'auto',volume:52,fade:.7,sync:true,offset:0,start:0,bpm:0,manual:null})
 const band=c=>c.music==='auto'?(c.pace==='fast'?'pulse':c.pace==='slow'?'dawn':'tide'):c.music
 function beats(c,m){
  if(!m)return []
  const out=[],D=c.duration
  if(c.bpm){
   const step=60/c.bpm
   for(let b=c.offset-step;b<D;b+=step)if(b>=0)out.push(b)
  }else if(m.length>0){
   const start=c.start%m.length
   for(let i=-1;i*m.length-start<D+1;i++)for(const b of m.beats){
    const t=b+i*m.length-start+c.offset
    if(t>=0&&t<D)out.push(t)
   }
  }
  return out.sort((a,b)=>a-b)
 }
 function mapCuts(c,n,m,grid,ideal,frames,step){
  const fps=c.fps
  if(!grid.length||!c.sync||c.manual?.length===n+1||n<2)return null
  const beats=grid.slice(),period=60/(c.bpm||m.bpm||110)
  if(beats[0]>0)beats.unshift(beats[0]-period)
  if(beats.at(-1)<c.duration)beats.push(beats.at(-1)+period)
  for(const division of [1,2,4,8,16,32]){
   const map=new Map()
   for(let i=0;i<beats.length-1;i++)for(let k=0;k<division;k++){
    const u=k/division,x=Math.round((beats[i]+(beats[i+1]-beats[i])*u)*fps)
    if(x<step||x>frames-step)continue
    const depth=u===0?0:u===.5?1:u*4%1===0?2:3
    if(!map.has(x)||map.get(x)>depth)map.set(x,depth)
   }
   const pool=[...map.entries()].sort((a,b)=>a[0]-b[0])
   if(pool.length<n-1)continue
   let prev=[{x:0,score:0}],ok=true
   for(let i=1;i<n;i++){
    let k=0,best=null,next=[]
    for(const [x,depth] of pool){
     if(x<step*i||x>frames-(n-i)*step)continue
     if(c.hook&&i===1&&x>fps*1.22)continue
     while(k<prev.length&&prev[k].x<=x-step){
      if(!best||prev[k].score<best.score)best=prev[k]
      k++
     }
     if(!best)continue
     const dist=(x/fps-ideal[i])/Math.min(period,c.duration/n)
     next.push({x,score:best.score+dist*dist+depth*1.3,prev:best})
    }
    if(!next.length){ok=false;break}
    prev=next
   }
   if(!ok)continue
   let node=prev.reduce((a,b)=>a.score<=b.score?a:b)
   const times=[frames/fps],sub=[]
   for(;node;node=node.prev){
    times.unshift(node.x/fps)
    if(map.get(node.x)>0)sub.unshift(node.x/fps)
   }
   return {times,sub,division}
  }
  return null
 }
 function plan(c,n,m){
  const D=c.duration,frames=Math.round(D*c.fps),grid=beats(c,m)
  if(!n)return {times:[0],grid,frames,sub:[]}
  const step=Math.max(1,Math.min(Math.floor(frames/n*.6),Math.floor(c.fps*.3)))
  const lengths=Array.from({length:n},(_,i)=>c.pace==='show'?(i===n-1?1.85:i===0?1.18:1):c.pace==='fast'?1.55-1.04*i/Math.max(1,n-1):c.pace==='slow'?(.8+.7*i/Math.max(1,n-1)):1)
  if(c.hook&&n>1){lengths[0]=.48;lengths[n-1]=Math.max(1.24,lengths[n-1])}
  const sum=lengths.reduce((a,b)=>a+b,0),times=[0]
  const intro=c.hook&&n>1?Math.min(.86,lengths[0]*D/sum):0
  let elapsed=0
  const manual=c.manual?.length===n+1
  for(let i=1;i<n;i++){
   elapsed+=lengths[i-1]
   const lo=Math.round(times[i-1]*c.fps)+step,hi=frames-(n-i)*step
   let raw=manual?c.manual[i]*D:intro?intro+(elapsed-lengths[0])*(D-intro)/(sum-lengths[0]):elapsed*D/sum
   if(!manual&&c.sync&&grid.length){
    const possible=grid.filter(b=>(!intro||i>1||b<=1.15)&&Math.round(b*c.fps)>=lo&&Math.round(b*c.fps)<=hi&&Math.abs(b-raw)<=Math.min(.72,D/n*.47))
    if(possible.length)raw=possible.reduce((a,b)=>Math.abs(a-raw)<=Math.abs(b-raw)?a:b)
   }
   times.push(clamp(Math.round(raw*c.fps),lo,hi)/c.fps)
  }
  times.push(frames/c.fps)
  const locked=c.locked?mapCuts(c,n,m,grid,times,frames,step):null
  return {times,grid,frames,step,sub:[],...locked}
 }
 function locate(times,t){
  let i=0
  while(i<times.length-2&&t>=times[i+1]-1e-7)i++
  return i
 }
 return {clamp,pad,fmt,dimensions,defaults,band,plan,locate}
})()
if(typeof module!=='undefined')module.exports=Time
