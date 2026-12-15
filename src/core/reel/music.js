'use strict'
const fs=require('node:fs/promises'),path=require('node:path')
const rate=44100,tau=2*Math.PI
const tracks={tide:{name:'晚风 · 律动',bpm:104,base:48},pulse:{name:'霓虹 · 快切',bpm:132,base:45},dawn:{name:'清晨 · 慢拍',bpm:80,base:50}}
function wav(pcm){
 const b=Buffer.alloc(44)
 b.write('RIFF');b.writeUInt32LE(36+pcm.length,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
 b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28)
 b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(pcm.length,40)
 return Buffer.concat([b,pcm])
}
function compose(key){
 const {bpm,base}=tracks[key],step=rate*60/bpm,n=Math.round(32*step),a=new Float32Array(n),b=new Float32Array(n)
 let seed=871
 const rand=()=>((seed=seed*16807%2147483647)/1073741824-1)
 const hz=m=>440*2**((m-69)/12)
 function put(at,len,v,pan,fn){
  const ix=Math.round(step*at),count=Math.ceil(rate*len)
  for(let i=0;i<count;i++){
   const s=fn(i/rate)*v*Math.min(1,(count-i)/800),j=(ix+i)%n
   a[j]+=s*(1-pan);b[j]+=s*(1+pan)
  }
 }
 const fast=key==='pulse',soft=key==='dawn'
 const chords=fast?[[0,3,7,10],[-4,0,3,7],[-9,-5,-2,2],[-7,-4,0,3]]:soft?[[0,4,7,11],[-3,0,4,7],[-7,-3,0,4],[-5,-1,2,5]]:[[0,4,7,11],[-1,2,7,9],[-3,0,4,7],[-7,-3,0,4]]
 for(let i=0;i<32;i++){
  const chord=chords[Math.floor(i/4)%4]
  if(i%4===0)chord.forEach((note,j)=>{
   const w=hz(base+note)*tau
   put(i+j*.017,step/rate*4.7,.062,j*.18-.31,t=>(Math.sin(w*t)+.27*Math.sin(w*2.003*t))*(1-Math.exp(-t*42))*Math.exp(-t*.95))
  })
  if(!soft||i%2===0){
   const w=tau*hz(base+chord[0]-12)
   put(i+(fast&&i%4===3?.5:0),.52,.17,.01,t=>(Math.sin(w*t)+.23*Math.sin(2*w*t))*Math.min(1,t*48)*Math.exp(-t*5))
  }
  if(!soft||i%4!==3)put(i,.38,soft?.34:.56,0,t=>Math.sin(tau*(48*t+2.6*(1-Math.exp(-t*56))))*Math.exp(-t*14))
  if(i%2)put(i,.23,soft?.085:.18,0,t=>(.8*rand()+.38*Math.sin(t*tau*181))*Math.exp(-23*t))
  for(const sub of fast?[0,.5,.75]:[.5]){
   let last=0
   put(i+sub,.09,sub===.5?.065:.032,.2,t=>{let r=rand(),s=r-last;last=r;return s*Math.exp(-t*42)})
  }
  for(const d of (soft&&i%2?[.5]:fast?[0,.5]:i%4===2?[0,.5]:[0])){
   if((i===7||i===23)&&!d)continue
   const j=[2,1,3,2,1,2,0,1,2,3,2,1,2,0,1,3][(i+(d?3:0))%16]
   const w=tau*hz(base+12+chord[j]+(i>=16&&j===0?12:0))
   const tone=t=>(Math.sin(w*t+.46*Math.sin(2*w*t)*Math.exp(-t*6))+.23*Math.sin(w*2*t)+.1*Math.sin(3*w*t))*Math.min(t*180,1)*Math.exp(-t*(fast?8:3.2))
   put(i+d,1.55,d?.09:.13,Math.sin(i*.86)*.31,tone)
   put(i+d+.75,1.6,.033,-.37,tone)
  }
 }
 const pcm=Buffer.alloc(n*4)
 for(let i=0;i<n;i++){pcm.writeInt16LE(Math.round(28800*Math.tanh(a[i]*1.12)),4*i);pcm.writeInt16LE(Math.round(28800*Math.tanh(b[i]*1.12)),4*i+2)}
 return pcm
}
function analyse(pcm,key,name){
 const n=Math.floor(pcm.length/4),len=n/rate
 if(len<.5)throw Error('音乐过短，请选择至少半秒的音频。')
 const wave=[],env=[],bass=[]
 let last=0,low=0,peak=0
 for(let i=0;i<n;i+=441){
  let e=0,l=0
  for(let j=i;j<Math.min(i+441,n);j+=3){
   const x=(pcm.readInt16LE(j*4)+pcm.readInt16LE(j*4+2))/65536
   low+=.064*(x-low);l+=Math.abs(low);e+=Math.abs(x)+.62*Math.abs(x-last);last=x
  }
  env.push(e);bass.push(l);peak=Math.max(peak,e)
 }
 if(peak<.01)throw Error('音频没有可用声音。')
 for(let i=0;i<env.length;i+=4)wave.push(Math.round(100*Math.sqrt(Math.max(...env.slice(i,i+4))/peak)))
 const result={name,length:len,wave,beats:[],reliable:true}
 if(tracks[key]){
  const bpm=tracks[key].bpm
  return {...result,bpm,beats:Array.from({length:32},(_,i)=>i*60/bpm)}
 }
 const onset=env.map((v,i)=>Math.sqrt(Math.max(0,v-(env[i-2]||0))+.9*Math.max(0,bass[i]-(bass[i-2]||0))))
 const strength=onset.reduce((s,v)=>s+v*v,0)
 const corr=lag=>{
  let sum=0
  for(let i=lag;i<onset.length;i++)sum+=onset[i]*onset[i-lag]
  return sum/(strength||1)
 }
 let best=0,hop=50
 for(let lag=33;lag<=94;lag++){
  const score=(corr(lag)+.43*corr(lag*2)+.23*corr(lag*3))*(lag>74?.91:1)
  if(score>best){best=score;hop=lag}
 }
 result.bpm=Math.round(6000/hop);result.reliable=best>.21&&len>3
 if(!result.reliable)return result
 const top=(p,d)=>{
  let at=Math.max(0,Math.round(p)),s=-1
  for(let i=Math.max(0,Math.round(p)-d);i<=Math.min(onset.length-1,Math.round(p)+d);i++){
   const w=onset[i]*(1-.56*Math.abs(i-p)/(d+1))
   if(w>s){s=w;at=i}
  }
  return [at,s]
 }
 let phase=0;best=0
 for(let start=0;start<hop;start++){
  let score=0
  for(let j=start;j<Math.min(1400,onset.length);j+=hop)score+=top(j,4)[1]
  if(score>best){best=score;phase=start}
 }
 for(let j=phase;j<onset.length;j+=hop){
  const [at,s]=top(j,Math.round(hop*.16))
  if(s>Math.sqrt(strength/onset.length)*.7){
   result.beats.push(at/100);j+=(at-j)*.45
  }else result.beats.push(j/100)
 }
 return result
}
async function sound(root,key){
 const file=path.join(root,key+'.pcm')
 let data
 try{data=await fs.readFile(file)}catch{
  if(!tracks[key])throw Error('没有找到音乐副本，请重新导入。')
  data=compose(key);await fs.writeFile(file,data)
 }
 return data
}
module.exports={tracks,analyse,wav,sound,rate}
