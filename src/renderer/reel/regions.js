'use strict'
const Regions=(()=>{
 const samples=new Map(),pairs=new Map()
 const w=384
 function sample(f,images,h){
  const k=f.id+':'+h
  if(!samples.has(k)){
   const canvas=document.createElement('canvas')
   canvas.width=w;canvas.height=h
   const ctx=canvas.getContext('2d',{willReadFrequently:true})
   ctx.imageSmoothingQuality='high'
   ctx.drawImage(images.get(f.id),0,0,w,h)
   if(samples.size>64)samples.delete(samples.keys().next().value)
   samples.set(k,ctx.getImageData(0,0,w,h).data)
  }
  return samples.get(k)
 }
 function diff(prev,cur,images){
  if(!prev||!cur||!images?.has(prev.id)||!images.has(cur.id))return null
  if(Math.abs(prev.w/prev.h-cur.w/cur.h)>.012)return null
  const key=prev.id+cur.id
  if(pairs.has(key))return pairs.get(key)
  const h=Math.min(576,Math.max(80,Math.round(w*prev.h/prev.w)))
  const a=sample(prev,images,h),b=sample(cur,images,h)
  const xs=new Float32Array(w),ys=new Float32Array(h)
  let total=0,count=0
  for(let i=0;i<a.length;i+=4){
   const delta=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))
   if(delta<5)continue
   const wt=Math.min(95,delta-4)**1.6
   xs[(i>>2)%w]+=wt;ys[Math.floor((i>>2)/w)]+=wt
   total+=wt;count++
  }
  function q(arr,level){
   let sum=0
   for(let i=0;i<arr.length;i++)if((sum+=arr[i])>=total*level)return (i+.5)/arr.length
   return 1
  }
  let box=null
  if(count>5&&total>50){
   const l=q(xs,.048),r=q(xs,.952),t=q(ys,.048),d=q(ys,.952)
   box={x:(l+r)/2,y:(d+t)/2,w:r-l,h:d-t,local:(r-l)*(d-t)<.46&&count/(w*h)<.39}
  }
  pairs.set(key,box)
  return box
 }
 return {diff,clear(){pairs.clear();samples.clear()}}
})()
