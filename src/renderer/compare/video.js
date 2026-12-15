'use strict'
function videoFrames(w,h,fps,frames){
 const c=new OffscreenCanvas(w,h),g=c.getContext('2d',{alpha:false})
 g.imageSmoothingQuality='high';g.video=true
 const pose=i=>moviePose(i/Math.max(1,frames-1))
 const same=(a,b)=>a&&b&&a.version===b.version&&a.cam.z===b.cam.z&&a.cam.x===b.cam.x&&a.cam.y===b.cam.y
 const cut=split=>[Math.round(split*w),split>.16,split<.84].join(',')
 let prev,current=pose(0)
 return {c,draw(i){
  const next=i+1<frames?pose(i+1):null
  const {cam,split,version}=current
  g.hold=same(prev,current)||same(current,next)
  const changed=!same(prev,current)||isSweep(S.layout)&&cut(split)!==cut(prev.split)
  if(changed)panel(g,w,h,cam,split,S.layout,'','video',version)
  prev=current;current=next
  if(i%3===0||i+1===frames){
   $('state').textContent=w+' × '+h+'  ·  '+fps+' fps  ·  '+(i+1)+' / '+frames+' 帧'
   $('progress').querySelector('progress').value=(i+1)/frames
  }
  return changed
 }}
}
async function compatibleVideo(w,h,fps,frames){
 const {c,draw}=videoFrames(w,h,fps,frames)
 let data,pending
 for(let i=0;i<frames;i++){
  if(stop)return
  if(draw(i)){
   const blob=await c.convertToBlob({type:'image/jpeg',quality:.971})
   data=new Uint8Array(await blob.arrayBuffer())
  }

  const error=await pending
  if(stop)return
  if(error)throw error
  pending=compareCard.write(data).then(()=>null,e=>e)
 }
 const error=await pending
 if(error)throw error
}

async function fastVideo(w,h,fps,rate,frames){
 if(!window.VideoEncoder||!window.VideoFrame||!compareCard.avc)return false
 const config={codec:fps>30?'avc1.640034':'avc1.640033',width:w,height:h,framerate:fps,bitrate:rate*1000000,
  hardwareAcceleration:'prefer-hardware',latencyMode:'realtime',avc:{format:'annexb'}}
 if(!(await VideoEncoder.isConfigSupported(config)).supported)return false
 let error,count=0
 const batch=[],timestamp=i=>Math.round(i*1000000/fps)
 const encoder=new VideoEncoder({
  error:e=>{error=e},
  output(chunk){
   if(chunk.timestamp!==timestamp(count++)){error=Error('视频帧顺序异常');return}
   const bytes=new Uint8Array(chunk.byteLength)
   chunk.copyTo(bytes);batch.push(bytes)
  }
 })
 try{
  encoder.configure(config)
  const {c,draw}=videoFrames(w,h,fps,frames)
  for(let i=0;i<frames&&!stop;i++){
   if(error)throw error
   draw(i)
   const frame=new VideoFrame(c,{timestamp:timestamp(i),duration:timestamp(i+1)-timestamp(i)})
   try{encoder.encode(frame,{keyFrame:i%fps===0})}finally{frame.close()}
   if((i+1)%fps===0||i+1===frames){
    await encoder.flush()
    if(error||count!==i+1)throw error||Error('视频帧数异常')
    if(!stop)await compareCard.avc(batch)
    batch.length=0
   }else if(encoder.encodeQueueSize>=4){
    await new Promise(resolve=>{
     const done=()=>{clearTimeout(timer);encoder.ondequeue=null;resolve()}
     const timer=setTimeout(done,100)
     encoder.ondequeue=done
    })
   }
  }
  return true
 }finally{if(encoder.state!=='closed')encoder.close()}
}
async function exportMovie(fps,rate,frames){
 const [w,h]=dimensions(true)
 try{
  if(await fastVideo(w,h,fps,rate,frames))return
 }catch(e){
  if(stop)return
  console.warn('视频硬件编码不可用，切换至兼容导出',e.message)
  await compareCard.avc(null)
 }
 if(!stop)await compatibleVideo(w,h,fps,frames)
}
