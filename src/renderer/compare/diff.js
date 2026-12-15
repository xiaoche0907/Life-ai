'use strict'

function features(data,w,h){
 const lum=new Float32Array(w*h),edges=new Float32Array(w*h)
 for(let i=0;i<lum.length;i++)lum[i]=data[i*4]*.26+data[i*4+1]*.65+data[i*4+2]*.09
 for(let i=w+1;i<lum.length-w-1;i++)edges[i]=Math.min(94,Math.abs(lum[i-1]-lum[i+1])+Math.abs(lum[i-w]-lum[i+w]))
 return edges
}
function displacement(a,b,w,h){
 const r=Math.min(26,Math.floor(Math.min(w,h)*.035)),pad=r+3
 if(r<2)return [0,0]
 function score(dx,dy,step){
  let sum=0
  for(let y=pad;y<h-pad;y+=step)for(let x=pad+(y%3);x<w-pad;x+=step){
   const i=y*w+x
   sum+=Math.min(45,Math.abs(a[i]-b[i+dy*w+dx]))
  }
  return sum
 }
 let dx=0,dy=0,best=score(0,0,8)
 for(let y=-r;y<=r;y+=2)for(let x=-r;x<=r;x+=2){
  const n=score(x,y,8)
  if(n<best){dx=x;dy=y;best=n}
 }
 const start=score(0,0,3),[u,v]=[dx,dy];best=start
 dx=dy=0
 for(let y=v-2;y<=v+2;y++)for(let x=u-2;x<=u+2;x++){
  const n=score(x,y,3)
  if(n<best){dx=x;dy=y;best=n}
 }
 if(best>=start*.77||score(dx,dy,1)>=score(0,0,1)*.8)return [0,0]
 return [dx,dy]
}
function compare({before,after,w,h,align},baseEdges){
 const a=baseEdges||features(before,w,h),b=features(after,w,h)
 const [dx,dy]=align?displacement(a,b,w,h):[0,0]
 const padX=Math.abs(dx)+2,padY=Math.abs(dy)+2
 const hist=Array.from({length:3},()=>new Int32Array(511)),shift=dy*w+dx
 let count=0
 for(let y=padY;y<h-padY;y+=3)for(let x=padX;x<w-padX;x+=3){
  const i=(y*w+x)*4
  count++
  for(let k=0;k<3;k++)hist[k][after[i+k+4*shift]-before[i+k]+255]++
 }
 const bias=hist.map(row=>{let n=0;for(let i=0;i<511;i++){n+=row[i];if(n>=count/2)return i-255}return 0})
 const block=Math.max(5,Math.round(Math.min(w,h)/40)),cols=Math.ceil(w/block),rows=Math.ceil(h/block)
 const boxes=Array.from({length:rows*cols},()=>({s:0,x:0,y:0}))
 let changed=0,total=0
 for(let y=padY;y<h-padY;y++)for(let x=padX;x<w-padX;x++){
  const i=y*w+x,j=i+shift
  const r=after[j*4]-before[i*4]-bias[0],g=after[j*4+1]-before[i*4+1]-bias[1],blue=after[j*4+2]-before[i*4+2]-bias[2]
  const color=Math.sqrt(.3*r*r+.48*g*g+.22*blue*blue)
  const delta=.61*color+.6*Math.abs(a[i]-b[j])
  total+=delta;changed+=delta>9
  if(delta<5)continue
  const weight=Math.min(90,delta-5)**1.6
  const box=boxes[Math.floor(y/block)*cols+Math.floor(x/block)]
  box.x+=x*weight;box.y+=y*weight;box.s+=weight
 }
 const areas=[]
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  let s=0,mx=0,my=0
  for(let j=Math.max(y-2,0);j<=Math.min(y+2,rows-1);j++)for(let i=Math.max(x-2,0);i<=Math.min(x+2,cols-1);i++){
   const box=boxes[j*cols+i],k=1/(1+.45*((i-x)**2+(j-y)**2))
   s+=box.s*k;mx+=box.x*k;my+=box.y*k
  }
  if(s>block*block*5)areas.push({x:mx/s/w,y:my/s/h,s})
 }
 areas.sort((a,b)=>b.s-a.s)
 const list=[]
 const noise=areas.length>20?areas[Math.floor(areas.length*.6)].s:0
 for(const p of areas){
  if(list.length>=5||p.s<areas[0].s*.045||p.s<noise*1.65)break
  if(list.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<.208))continue
  list.push({x:p.x,y:p.y,z:3.6,auto:true})
 }
 const global=changed>w*h*.26||Math.max(...bias.map(Math.abs))>4||total>w*h*3
 return {dx:dx/w,dy:dy/h,list,global}
}
if(typeof module!=='undefined')module.exports=compare
else{
 let before,baseEdges
 self.onmessage=({data})=>{
  if(data.before){
   before=data.before
   baseEdges=features(before,data.w,data.h)
  }
  self.postMessage(compare({...data,before},baseEdges))
 }
}
