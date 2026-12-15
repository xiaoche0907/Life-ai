'use strict'
let ac,buffer=null,track=null,source=null,gain=null,timer=0,playing=false,zoom=1,drag=-1,loop=false,playOrigin=0
function applyMusic(m){
 if(!m){buffer=track=null;return}
 if(m.current)return
 if(!ac)ac=new AudioContext({sampleRate:44100})
 track=m.meta
 const pcm=new Int16Array(m.pcm.buffer,m.pcm.byteOffset,m.pcm.byteLength/2)
 buffer=ac.createBuffer(2,pcm.length/2,44100)
 for(let ch=0;ch<2;ch++){
  const data=buffer.getChannelData(ch)
  for(let i=0;i<data.length;i++)data[i]=pcm[i*2+ch]/32768
 }
}
async function loadMusic(t){
 const key=Time.band(t.c)
 if(key==='none')return null
 const r=await api.audio({id:t.id,key})
 if(!r.meta.name)r.meta.name=t.song?.name||'本地音乐'
 return r
}
function pause(){
 if(source){source.stop();source.disconnect();source=null;gain?.disconnect()}
 cancelAnimationFrame(timer);playing=false;$('#play').innerHTML=icon('play')
}
function fadeLevel(t){
 const c=task.c,d=Math.min(c.fade,c.duration/2)
 return c.volume/100*(d?Time.clamp(Math.min(t/Math.min(.25,d),(c.duration-t)/d),0,1):1)
}
async function play(){
 if(playing){pause();return}
 if(!task?.frames.length||busy)return
 if(time>=task.c.duration-.01)time=0
 const c=task.c
 if(ac&&ac.state!=='running')await ac.resume()
 if(buffer&&track){
  source=ac.createBufferSource();gain=ac.createGain();source.buffer=buffer;source.loop=true
  source.connect(gain);gain.connect(ac.destination)
  const start=ac.currentTime
  gain.gain.setValueAtTime(fadeLevel(time),start)
  for(const x of [Math.min(.25,c.fade),c.duration-Math.min(c.fade,c.duration/2),c.duration])if(x>time)gain.gain.linearRampToValueAtTime(fadeLevel(x),start+x-time)
  source.start(start,(c.start+time)%track.length,c.duration-time)
 }
 playing=true;$('#play').innerHTML=icon('pause')
 const clock=()=>source?ac.currentTime:performance.now()/1000
 playOrigin=clock()-time
 const step=()=>{
  if(!playing)return
  time=Math.min(c.duration,clock()-playOrigin)
  preview()
  if(time>=c.duration){pause();if(loop)play();return}
  timer=requestAnimationFrame(step)
 }
 step()
}
function preview(){
 if(!plan||!task)return
 const c=task.c
 $('#seek').value=Math.round(time*1000/c.duration)
 $('#clock').textContent=Time.fmt(time);$('#end').textContent=Time.fmt(c.duration)
 $('#needle').style.left=100*time/c.duration+'%'
 const i=Time.locate(plan.times,time)
 if(playing){
  if(plan.shots[i]&&sel!==plan.shots[i].i){sel=plan.shots[i].i;clipPanel()}
  const scroll=$('#scroll'),x=$('#rail').offsetWidth*time/c.duration
  if(x>scroll.scrollLeft+scroll.clientWidth-5||x<scroll.scrollLeft)scroll.scrollLeft=Math.max(0,x-40)
 }
 $$('.cut').forEach((n,k)=>n.classList.toggle('selected',k===i))
 Film.draw($('#monitor'),plan,time,imgs)
}
function resize(){
 if(!task)return
 const [w,h]=Time.dimensions(task.c,task.frames)
 const stage=$('#stage'),v=$('#monitor'),s=Math.max(.01,Math.min((stage.clientWidth-26)/w,(stage.clientHeight-26)/h))
 const d=Math.min(s*devicePixelRatio,1680/Math.max(w,h))
 v.style.width=w*s+'px';v.style.height=h*s+'px'
 v.width=Math.round(w*d);v.height=Math.round(h*d)
 $('#spec').textContent=w+' × '+h+'　'+task.c.fps+' fps'
 preview()
}
function seek(t){
 pause();time=Time.clamp(t,0,task.c.duration)
 sel=plan.shots[Time.locate(plan.times,time)]?.i||0
 clipPanel();preview()
}
function pick(i,open=true){
 const k=plan.shots.findIndex(s=>s.i===i&&!s.intro)
 if(k<0)return
 seek((plan.times[k]+plan.times[k+1])/2)
 if(open)tab('clip')
}
function skip(d){
 const i=Time.clamp(Time.locate(plan.times,time)+d,0,plan.shots.length-1)
 if(plan.shots[i])seek((plan.times[i]+plan.times[i+1])/2)
}
$('#prev').onclick=()=>skip(-1);$('#next').onclick=()=>skip(1)
$('#seek').oninput=e=>seek(+e.target.value*task.c.duration/1000)
$('#play').onclick=$('#monitor').onclick=play
$('#loop').onclick=()=>$('#loop').classList.toggle('on',loop=!loop)
$('#big').onclick=()=>document.body.classList.toggle('big')
new ResizeObserver(resize).observe($('#stage'))
function wave(){
 if(!task||!plan)return
 const v=$('#wave'),w=v.width=Math.min(15600,Math.round(v.clientWidth*devicePixelRatio)),h=v.height=Math.max(2,v.clientHeight*devicePixelRatio),ctx=v.getContext('2d'),c=task.c
 $('#songName').textContent=track?track.name+' · '+(c.bpm||track.bpm)+' BPM'+(c.sync&&!c.manual&&plan.grid.length?'　自动卡点':''):'点击添加配乐'
 if(!track)return
 const step=Math.max(2,Math.round(3*devicePixelRatio))
 ctx.fillStyle='#6bccc09c'
 for(let i=0;i<w;i+=step){
  const f=(i/w*c.duration+c.start)%track.length/track.length
  const ht=Math.max(2,(track.wave[Math.floor(f*track.wave.length)]||0)/100*h*.94)
  ctx.fillRect(i,(h-ht)/2,step*.55,ht)
 }
 ctx.fillStyle='#96f6fb'
 for(const b of plan.sub||[]){
  const x=w*b/c.duration
  ctx.fillRect(x,0,devicePixelRatio,h*.63);ctx.fillRect(x-2,0,5,4)
 }
 ctx.fillStyle='#ffcc79cc'
 for(const b of plan.grid){
  const x=w*b/c.duration
  ctx.fillRect(x,0,devicePixelRatio,h);ctx.fillRect(x-2,0,5,4)
 }
}
function reorder(from,to){
 if(from<0||to<0||to>=task.frames.length||from===to)return
 change(()=>{task.frames.splice(to,0,task.frames.splice(from,1)[0]);sel=to})
 pick(to)
}
function timeline(){
 if(!task||!plan)return
 const {times,shots}=plan,c=task.c,D=c.duration,rail=$('#rail')
 const min=Math.min(...shots.map((_,i)=>times[i+1]-times[i]))
 const w=Math.round(Math.min(14400,Math.max($('#scroll').clientWidth-10,Math.ceil(62*D/min))*zoom))
 rail.style.width=w+'px'
 const marks=Math.ceil(D/Math.max(1,Math.floor(w/70)))
 $('#ruler').innerHTML=Array.from({length:Math.ceil(D/marks)},(_,i)=>'<span style="left:'+i*marks*100/D+'%">'+i*marks+'s</span>').join('')
 $('#total').textContent=task.frames.length+' 帧'+(shots[0]?.intro?' + 开场':'')+' · '+D+' 秒'
 $('#auto').textContent=c.manual?'恢复并试听':'卡点试听';$('#auto').insertAdjacentHTML('afterbegin',icon('spark'))
 $('#auto').classList.toggle('on',!!track&&!!plan.grid.length&&c.sync&&!c.manual)
 $('#beatReport').textContent=beatSummary()
 $('#spaced').textContent='看清每一步 · 推荐 '+comfortable()+' 秒'
 $('#spaced').disabled=!track||task.frames.length<2
 $('#auto').title='重新计算切点并从头试听，橙色为主拍，浅蓝为分拍'
 $('#shots').replaceChildren()
 for(const [k,s] of shots.entries()){
  const d=times[k+1]-times[k]
  const card=document.createElement('div')
  card.className='cut';card.draggable=!s.intro
  card.style.cssText='left:'+times[k]/D*100+'%;width:calc('+100*d/D+'% - 3px)'
  card.title=(s.intro?'固定开场':s.f.name)+' · '+d.toFixed(2)+' 秒'
  card.innerHTML='<img draggable="false" src="'+url(s.f)+'"><small>'+d.toFixed(2)+'s</small><strong>'+(s.intro?'预览':Time.pad(s.i+1)+'　'+esc(s.title))+'</strong>'
  card.onclick=()=>{seek(times[k]+d*.5);tab(s.intro?'style':'clip')}
  if(!s.intro){
   card.ondragstart=e=>{pause();drag=s.i;e.dataTransfer.setData('text/plain',String(s.i));e.dataTransfer.effectAllowed='move'}
   card.ondragover=e=>{if(drag>=0){e.preventDefault();card.classList.add('here')}}
   card.ondragleave=()=>card.classList.remove('here')
   card.ondrop=e=>{e.preventDefault();card.classList.remove('here');reorder(drag,s.i);drag=-1}
   card.ondragend=()=>drag=-1
  }
  $('#shots').append(card)
  if(k>0){
   const grip=document.createElement('div')
   grip.className='grip';grip.style.left=times[k]*100/D+'%';grip.title='拖动切点，按住 Shift 暂时关闭吸附'
   grip.onpointerdown=e=>{
    pause()
    const anchor=times[k],x=e.clientX,rect=rail.getBoundingClientRect()
    e.preventDefault()
    try{grip.setPointerCapture(e.pointerId)}catch{}
    const left=grip.parentElement.querySelectorAll('.cut')[k-1],limit=plan.step/c.fps
    const move=ev=>{
     let t=anchor+(ev.clientX-x)*D/rect.width
     if(c.sync&&!ev.shiftKey){
      const beat=plan.grid.find(b=>Math.abs(b-t)<Math.min(.11,9*D/rect.width))
      if(beat!=null)t=beat
     }
     t=Time.clamp(Math.round(t*c.fps)/c.fps,times[k-1]+limit,times[k+1]-limit)
     times[k]=t
     grip.style.left=card.style.left=t*100/D+'%'
     for(const [node,len] of [[left,t-times[k-1]],[card,times[k+1]-t]]){
      node.style.width='calc('+len*100/D+'% - 3px)';node.querySelector('small').textContent=len.toFixed(2)+'s'
     }
     seek(t)
    }
    const finish=()=>{
     window.removeEventListener('pointermove',move)
     window.removeEventListener('pointerup',finish)
     window.removeEventListener('pointercancel',finish)
     window.removeEventListener('blur',finish)
     if(Math.abs(anchor-times[k])>.0001)change(()=>c.manual=times.map(t=>t/D))
    }
    window.addEventListener('pointermove',move)
    for(const type of ['pointerup','pointercancel','blur'])window.addEventListener(type,finish)
   }
   $('#shots').append(grip)
  }
 }
 wave();preview()
}
$('#ruler').onpointerdown=e=>{
 const el=e.currentTarget,rc=el.getBoundingClientRect()
 const move=p=>seek(task.c.duration*(p.clientX-rc.left)/rc.width)
 el.setPointerCapture(e.pointerId);el.onpointermove=move;el.onlostpointercapture=()=>el.onpointermove=null;move(e)
}
$('#audioLane').onclick=e=>{tab('sound');const rc=e.currentTarget.getBoundingClientRect();seek(task.c.duration*(e.clientX-rc.left)/rc.width)}
$('#zoomIn').onclick=()=>{zoom=Math.min(5,zoom+.5);timeline()}
$('#zoomOut').onclick=()=>{zoom=Math.max(1,zoom-.5);timeline()}
$('#reverse').onclick=()=>change(()=>{task.frames.reverse();sel=0;time=0})
function comfortable(){
 const beat=60/(task.c.bpm||track?.bpm||110)
 const span=beat*Math.max(1,Math.ceil(.86/beat))
 return Math.min(120,Math.max(4,Math.ceil((task.frames.length-1)*span+1.75+(task.c.hook?.65:0))))
}
function beatSummary(){
 if(!task?.frames.length||!track)return '选择音乐后可以自动卡点'
 if(!plan.grid.length)return '节拍较弱，可设置 BPM 后重试'
 if(!task.c.sync||task.c.manual)return task.c.manual?'正在使用手动切点':'自动卡点已关闭'
 const all=plan.times.length-2
 let main=0
 for(const t of plan.times.slice(1,-1))if(plan.grid.some(v=>Math.abs(t-v)<=.5/task.c.fps+1e-6))main++
 return all<1?'至少两帧才能展示变化':main+' 个主拍'+(plan.sub?.length?' + '+plan.sub.length+' 个分拍':'')+' · '+all+' 次切换'
}
async function autoBeat(slow=false){
 if(busy||!task)return
 if(task.frames.length<2){toast('请先添加至少两张关键帧');return}
 if(!track||!plan.grid.length){tab('sound');toast(!track?'请先选择配乐':'节拍较弱，请填写手动定速');return}
 const previous=plan.times.slice()
 change(()=>{
  if(slow){
   task.c.duration=comfortable();task.c.pace='show'
   if(task.c.music==='auto')task.c.music=track.bpm===132?'pulse':track.bpm===80?'dawn':'tide'
  }
  Object.assign(task.c,{manual:null,sync:true,locked:true})
  time=0;sel=0
 })
 const moved=plan.times.filter((t,i)=>Math.abs(previous[i]-t)>.001&&i&&i<plan.times.length-1).length
 $('#scroll').scrollLeft=0
 const tip=$('#beatInfo')
 tip.hidden=false
 tip.textContent=(moved?'已移动 '+moved+' 个切点':'切点已对齐')+'　'+beatSummary()+'　·　'+task.c.duration+' 秒'
 clearTimeout(beatTimer)
 beatTimer=setTimeout(()=>tip.hidden=true,4500)
 $('#audioLane').getAnimations().forEach(a=>a.cancel())
 $('#audioLane').animate([{boxShadow:'inset 0 0 0 2px #ffbd60'},{boxShadow:'inset 0 0 0 0 transparent'}],{duration:1500})
 await play()
}
let beatTimer
$('#auto').onclick=()=>autoBeat()

new ResizeObserver(()=>requestAnimationFrame(()=>{if(task&&plan&&!document.body.classList.contains('big'))timeline()})).observe($('#scroll'))
$('#compare').onpointerdown=e=>{
 if(!task?.frames.length||busy)return
 e.preventDefault();pause()
 const end=()=>{
  for(const k of ['pointerup','pointercancel','blur'])window.removeEventListener(k,end)
  $('#compare').classList.remove('on');preview()
 }
 $('#compare').classList.add('on')
 Film.draw($('#monitor'),plan,time,imgs,true)
 for(const k of ['pointerup','pointercancel','blur'])window.addEventListener(k,end)
}
