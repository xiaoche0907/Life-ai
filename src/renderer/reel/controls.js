'use strict'
const ratios=['原图','9:16','16:9','1:1','4:5','3:4','4:3','自定']
const options=a=>Object.entries(a).map(([key,v])=>'<option value="'+key+'">'+v+'</option>').join('')
$('[data-c=fps]').innerHTML=options(Object.fromEntries([24,25,30,50,60].map(v=>[v,v+' fps'])))
$('[data-c=motion]').innerHTML=options(Film.moves)
$('[data-c=trans]').innerHTML=options(Film.effects)
$('[data-f=move]').innerHTML=options({inherit:'跟随全局',...Film.moves})
$('[data-f=transition]').innerHTML=options({inherit:'跟随全局',...Film.effects})
$('#styles').innerHTML=Object.entries(Film.presets).map(([k,p],i)=>'<button data-style="'+k+'">'+icon(['spark','layers','film','swap'][i])+p.name+'</button>').join('')
$('#ratios').innerHTML=ratios.map(r=>'<button data-ratio="'+r+'">'+r+'</button>').join('')
function tab(id){
 for(const b of $$('[data-tab]'))b.classList.toggle('on',b.dataset.tab===id)
 for(const panel of $$('.settings'))panel.hidden=panel.id!==id
}
for(const b of $$('[data-tab]'))b.onclick=()=>tab(b.dataset.tab)
async function chooseMusic(key,file=null,modify=null){
 await run('分析音乐波形与节拍…',async()=>{
  const copy=structuredClone(task)
  if(modify)modify(copy)
  if(file||key&&key!==copy.c.music){copy.c.start=0;copy.c.offset=0;copy.c.bpm=0;copy.c.manual=null}
  let audio
  if(file){
   audio=await api.audio({id:task.id,file})
   copy.song={name:audio.meta.name,key:audio.key};copy.c.music=audio.key
  }else{
   if(key)copy.c.music=key
   audio=await loadMusic(copy)
  }
  before();task=copy;applyMusic(audio)
  if(track&&task.c.start>=track.length)task.c.start=0
  if(file){
   tab('sound')
   $('#sound').scrollTop=0
   if(!task.frames.length&&task.name==='未命名视频')task.name=track.name.replace(/\.[^.]+$/,'').slice(0,60)+' · 修图过程'
   toast('已导入配乐 · '+track.name)
  }
  time=0;sel=0;refresh();mark()
 },false)
}
$('#addMusic').onclick=async()=>{
 pause()
 const [file]=await api.browse({audio:true})
 if(file)await chooseMusic(null,file)
}
for(const b of $$('[data-style]'))b.onclick=()=>chooseMusic(null,null,t=>{
 const {name,...style}=Film.presets[b.dataset.style],custom=t.song?.key===t.c.music
 if(custom||t.c.music==='none')delete style.music
 if(b.dataset.style!=='pop'&&t.frames.length>7)style.duration=Math.max(style.duration,comfortable())
 Object.assign(t.c,style,{manual:null,sync:true,locked:true})
 if(!custom)Object.assign(t.c,{start:0,offset:0,bpm:0})
})
for(const b of $$('[data-ratio]'))b.onclick=()=>change(()=>task.c.ratio=b.dataset.ratio)
function syncField(el,obj,k){
 const val=obj[k]
 if(el.type==='checkbox')el.checked=val
 else if(el!==document.activeElement||el.type!=='text')el.value=val
 if(el.type==='range'&&el.nextElementSibling.tagName==='OUTPUT'){
  el.nextElementSibling.textContent=k==='volume'?val+'%':k==='z'?Math.round(val*100)+'%':(+val).toFixed(2)+'s'
 }
}
function clipPanel(){
 const f=task.frames[sel]
 $('#clipEmpty').hidden=!!f;$('#clipOptions').hidden=!f
 if(!f)return
 $('#origin').textContent=f.name;$('#details').textContent=f.source+' · '+f.w+' × '+f.h
 for(const x of [$('#thumb'),$('#position img')])if(x.src!==url(f))x.src=url(f)
 const step=plan.shots.find(s=>!s.intro&&s.i===sel),region=step?.region
 const aim=!f.aim&&region?.local&&(f.move==='detail'||f.move==='inherit'&&task.c.motion==='detail')?region:f
 $('#position span').style.cssText='left:'+aim.x*100+'%;top:'+aim.y*100+'%'
 $('#details').textContent+=aim!==f?' · 自动定位':f.aim?' · 手动定位':''
 $('[data-f=label]').placeholder=sel===0?'修前':sel===task.frames.length-1?'修后':f.name
 for(const el of $$('[data-f]'))syncField(el,f,el.dataset.f)
 $('#earlier').disabled=sel<=0;$('#later').disabled=sel>=task.frames.length-1
}
function controls(){
 const {c,frames}=task
 $('#name').textContent=task.name
 $('#compare').disabled=frames.length<2
 $('#resetBeat').disabled=$('#spaced').disabled=frames.length<2
 $('#undo').disabled=!historyBack.length;$('#redo').disabled=!historyForward.length
 for(const key of ['next','prev','play','picture','export','seek','reverse','auto'])$('#'+key).disabled=!frames.length
 $('#empty').hidden=!!frames.length;$('#monitor').hidden=!frames.length
 $('#custom').hidden=c.ratio!=='自定'
 for(const b of $$('[data-ratio]'))b.classList.toggle('on',c.ratio===b.dataset.ratio)
 for(const b of $$('[data-style]')){
  let v=Film.presets[b.dataset.style]
  b.classList.toggle('on',['trans','motion','pace','hook'].every(k=>v[k]===c[k]))
 }
 const choices=[['auto','自动配乐','跟随节奏'],['pulse','霓虹 · 快切','132 BPM'],['tide','晚风 · 律动','104 BPM'],['dawn','清晨 · 慢拍','80 BPM'],['none','无音乐','']]
 if(task.song)choices.splice(1,0,[task.song.key,task.song.name,'本地'])
 $('#tracks').innerHTML=choices.map(([key,title,note])=>'<button class="'+(key===c.music?'on':'')+'" data-song="'+key+'">'+icon(key==='auto'?'spark':'music')+esc(title)+'<small>'+note+'</small></button>').join('')
 for(const b of $$('[data-song]'))b.onclick=()=>chooseMusic(b.dataset.song)
 $('#songNote').textContent=track?track.name+' · '+(track.reliable?'约 '+track.bpm+' BPM':'节拍较弱，建议手动定速')+' · '+Time.fmt(track.length):'导出静音视频'
 $('[data-c=start]').max=Math.max(0,(track?.length||0)-.05)
 for(const el of $$('[data-c]'))syncField(el,c,el.dataset.c)
 clipPanel()
}
function refresh(){
 if(!task)return
 sel=Time.clamp(sel,0,Math.max(0,task.frames.length-1));time=Time.clamp(time,0,task.c.duration)
 plan=Film.parts(task,track)
 controls();resize();timeline()
}
for(const el of $$('[data-c],[data-f]')){
 const k=el.dataset.c||el.dataset.f
 const set=()=>{
  if(!task||busy)return
  const o=el.dataset.c?task.c:task.frames[sel]
  if(!o)return
  let value=el.type==='checkbox'?el.checked:el.value
  if(typeof o[k]==='number'){
   value=Number(value)
   if(el.type==='number')value=Time.clamp(Math.round(value),+el.min,+el.max)
   if(k==='bpm'&&value>0)value=Math.max(40,value)
  }
  if(k==='pace'&&task.c.music==='auto')return chooseMusic(null,null,t=>{t.c.pace=value;t.c.manual=null;t.c.start=0;t.c.bpm=0;t.c.offset=0})
  change(()=>{
   o[k]=value
   if(['offset','start','bpm','sync','pace','hook'].includes(k)){task.c.manual=null;task.c.locked=true}
  },k)
 }
 if(el.type==='range'||el.type==='text')el.oninput=set
 else el.onchange=set
 if(el.type==='number'||el.type==='text')el.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el.blur()}
}
$('#position').onclick=e=>{
 const r=$('#position img').getBoundingClientRect()
 change(()=>{const f=task.frames[sel];f.aim=true;f.x=Time.clamp((e.clientX-r.left)/r.width,0,1);f.y=Time.clamp((e.clientY-r.top)/r.height,0,1)})
}
$('#earlier').onclick=()=>reorder(sel,sel-1)
$('#later').onclick=()=>reorder(sel,sel+1)
$('#remove').onclick=()=>{
 if(!task.frames.length)return
 change(()=>{task.frames.splice(sel,1);task.c.manual=null})
 pick(sel,false)
}
$('#resetClip').onclick=()=>change(()=>Object.assign(task.frames[sel],{aim:false,move:'inherit',transition:'inherit',label:'',z:1,x:.5,y:.5}))
$('#resetBeat').onclick=()=>autoBeat()
$('#spaced').onclick=()=>autoBeat(true)
window.onkeydown=e=>{
 if(e.isComposing||busy||!task||modal.open||e.target.matches('input,select,textarea'))return
 const k=e.key.toLowerCase()
 const f=e.ctrlKey?({s:'export',o:'import',z:e.shiftKey?'redo':'undo',y:'redo'})[k]:({arrowleft:'prev',arrowright:'next',delete:'remove',tab:'big',' ':'play'})[k]
 if(f){e.preventDefault();$('#'+f).click()}
 if(k==='escape'){pause();document.body.classList.remove('big')}
}
const libraryReady=library().catch(e=>toast(e.message))
