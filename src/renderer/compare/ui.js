'use strict'
const view=$('view'),stage=$('stage'),ctx=view.getContext('2d',{alpha:false})
let worker,loading=false,running=false,stop=false,toastTimer,importKind,playingFrom=0,hasPreview=false,pendingPaint=0
const ready=()=>S.pics.every(Boolean)
function say(message){
 clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false
 toastTimer=setTimeout(()=>$('toast').hidden=true,3500)
}
function fail(e){say(String(e.message||e).split('Error: ').at(-1))}
let pictureId=0
async function loadPic(src,name,file){
 const im=new Image()
 im.decoding='async'
 await new Promise((resolve,reject)=>{
  im.onload=resolve;im.onerror=()=>reject(Error('无法加载图片'));im.src=src
 })
 im.onload=im.onerror=null
 const w=im.naturalWidth,h=im.naturalHeight
 if(!w||!h||w*h>165000000)throw Error('图片尺寸异常或超过 1.65 亿像素')
 const scale=Math.min(1,2304/Math.max(w,h),Math.sqrt(3600000/(w*h)))
 let proxy=null
 if(file&&scale<1){

  const resizeWidth=Math.max(1,Math.round(w*scale)),resizeHeight=Math.max(1,Math.round(h*scale))
  try{proxy=await createImageBitmap(file,{resizeWidth,resizeHeight,resizeQuality:'high'})}
  catch{await im.decode()}
 }else await im.decode()
 return {id:++pictureId,im,w,h,name,src,proxy,file}
}
function miniature(pic){
 if(!pic.proxy)return pic.im.cloneNode()
 const scale=400/Math.max(pic.w,pic.h)
 const c=canvas(Math.max(1,Math.round(pic.w*scale)),Math.max(1,Math.round(pic.h*scale)))
 c.getContext('2d').drawImage(pic.proxy,0,0,c.width,c.height)
 return c
}
function free(pic){
 pic?.proxy?.close()
 if(pic?.src.startsWith('blob:'))URL.revokeObjectURL(pic.src)
}
async function decode(file){
 if(!file||!/^image\/(jpeg|webp|png|avif)$/i.test(file.type))throw Error('请选择 JPG、PNG、WebP 或 AVIF 图片')
 const url=URL.createObjectURL(file)
 try{return await loadPic(url,file.name,file)}catch(e){URL.revokeObjectURL(url);throw Error('无法读取 '+file.name+'，请检查图片尺寸和格式')}
}
async function ingest(files,kind){
 if(running||loading||library.busy||!files.length||document.querySelector('dialog[open]'))return
 loading=true;pause()
 const added=[]
 try{
  if(files.length>MAX_PICS&&kind!=='logo')throw Error('每组最多 '+MAX_PICS+' 张，请分批导入')
  const list=kind==='logo'?files.slice(0,1):files
  for(const file of list)added.push(await decode(file))
  const keys=await compareCard.guard(list)
  added.forEach((pic,i)=>{pic.guard=keys[i]})
  library.newFromDrop()
  if(kind==='logo'){
   free(S.logo);S.logo=added[0];syncProject()
   $('logo').replaceChildren(miniature(S.logo))
   $('logo').title='点击更换 · '+S.logo.name
   select('waterType','logo')
   return
  }
  if(kind==='both'&&added.length>1)await library.detach()
  replacePictures(added,kind)
 }catch(e){added.forEach(free);fail(e)}
 finally{loading=false;refresh();library.schedule()}
}
function choose(kind){
 importKind=kind
 $('file').multiple=kind==='both'||kind==='add'
 $('file').click()
}
$('file').onchange=e=>{const list=[...e.target.files];e.target.value='';ingest(list,importKind)}
$('both').onclick=()=>choose('both')
$('before').onclick=()=>choose(0)
$('after').onclick=()=>choose(1)
$('logo').onclick=()=>choose('logo')
sourceEvents()
window.ondragover=e=>{
 e.preventDefault()
 if(e.dataTransfer.types.includes('Files')&&!running){
  if(library.visible()){$('library').classList.add('dragging');return}
  const target=e.target.closest('.source,#logo')
  $('drop').hidden=!!target
  $('drop').textContent=e.dataTransfer.items.length>=2?'松开导入多张图':'松开导入'+(S.demo||!S.pics[0]?'修前图':'修后图')
 }
}
window.ondragleave=e=>{if(!e.relatedTarget){$('drop').hidden=true;$('library').classList.remove('dragging')}}
window.ondrop=e=>{
 e.preventDefault();$('drop').hidden=true;$('library').classList.remove('dragging')
 const target=e.target.closest('.source,#logo')
 ingest([...e.dataTransfer.files],target?(target.id==='logo'?'logo':+target.dataset.slot):'both')
}
window.onpaste=e=>{if(!e.target.matches('input'))ingest([...e.clipboardData.files],'both')}
function syncProject(){
 compareCard.project(!!S.logo||(!S.demo&&S.pics.some(Boolean))).catch(fail)
}
function resetPictures(restoring=false){
 syncProject()
 pause(restoring&&hasPreview)
 if(worker)worker.terminate()
 worker=null;S.drawBox=false
 if(!restoring){
  S.dx=S.dy=S.time=0;S.areas=[];S.global=false
  S.index=-1;S.cam=full();S.split=.5
 }
 $('example').hidden=!S.demo
 $('empty').querySelector('b').textContent=S.pics.some(Boolean)?'添加另一张照片':'添加对比照片'
 for(const [i,id] of ['before','after'].entries()){
  const node=$(id),pic=S.pics[i],span=document.createElement('span')
  span.textContent=i?(S.versions.length>1?'修后 · 版本 '+(1+S.versions.indexOf(pic)):'修后'):'修前'
  node.replaceChildren()
  if(pic)node.append(miniature(pic))
  else node.insertAdjacentHTML('afterbegin',icon('plus'))
  node.append(span)
  node.title=pic?pic.name+' · '+pic.w+' × '+pic.h:'添加'+span.textContent+'图片'
 }
 showVersions();describeSources()
 $('detected').textContent=restoring&&ready()?detailSummary():''
 areas();refresh()
 if(ready()&&(!restoring||S.versions.some(pic=>!pic.match)))detect()
 if(!restoring)library.schedule()
}
function detect(force=false){
 if(!ready()||running)return
 pause();S.dx=S.dy=0
 if(worker)worker.terminate()
 worker=null
 const align=$('align').checked,source=S.pics[0].id
 const jobs=S.versions.filter(pic=>force||!pic.match||pic.match.source!==source||pic.match.align!==align)
 for(const pic of jobs)pic.match=null
 if(!jobs.length)return mergeAreas()
 $('detected').textContent='正在识别…'
 const w=Math.max(2,Math.round(Math.min(1,ratio())*864)),h=Math.max(2,Math.round(Math.min(1,1/ratio())*864))
 const c=canvas(w,h).getContext('2d',{willReadFrequently:true})
 const get=(i,pic)=>{
  c.fillStyle='#14151a';c.fillRect(0,0,w,h)
  photo(c,i,full(),0,0,w,h,true,pic)
  return c.getImageData(0,0,w,h).data
 }
 const before=get(0,S.pics[0]),active=worker=new Worker('diff.js')
 let cursor=0
 function submit(){
  const after=get(1,jobs[cursor])
  $('detected').textContent='识别中 '+(cursor+1)+' / '+jobs.length
  active.postMessage({before:cursor?null:before,after,w,h,align},cursor?[after.buffer]:[before.buffer,after.buffer])
 }
 active.onerror=()=>{if(active===worker){worker.terminate();worker=null;$('detected').textContent='可手动框选';refresh()}}
 active.onmessage=e=>{
  if(worker!==active)return
  jobs[cursor++].match={...e.data,source,align}
  if(cursor<jobs.length)return submit()
  worker.terminate();worker=null
  mergeAreas()
 }
 submit();refresh()
}
function mergeAreas(){
 if(!ready()||worker)return
 const match=S.pics[1].match
 S.dx=match?.dx||0;S.dy=match?.dy||0;S.global=!!match?.global
 const out=S.areas.filter(p=>!p.auto)
 const active=S.layout==='grid'?S.versions:[S.pics[1]]
 for(let i=0;i<5;i++)for(const v of active){
  const p=v.match?.list[i]
  if(p&&out.length<8&&out.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>.16))out.push({...p})
 }
 S.areas=out
 describeSources();focusArea(-1)
 library.schedule()
}
$('detect').onclick=()=>detect(true);$('align').onchange=()=>detect()
function detailSummary(){
 return S.areas.length?S.areas.length+' 处 · 点击放大':S.global?'以整体调整为主':'无明显局部变化'
}
function focusArea(index){
 pause()
 S.index=index;S.cam=limit(S.areas[index]||full());S.split=.5
 if(!worker)$('detected').textContent=ready()?detailSummary():''
 areas();refresh()
}
function addArea(p){
 if(S.areas.length>=8)return say('最多保留 8 处细节，可先移除一处')
 S.areas.push({...limit(p),auto:false});S.drawBox=false;focusArea(S.areas.length-1)
}
let settleTimer,interacting=false
function moved(p){
 S.cam=limit(p)
 if(S.index>=0)S.areas[S.index]={...S.cam,auto:false}
 interaction()
}
function interaction(){
 interacting=true
 clearTimeout(settleTimer)
 settleTimer=setTimeout(()=>{
  interacting=false
  if(S.index>=0)areas()
  requestPaint()
 },130)
 requestPaint()
}
function areaNode(i){
 const el=document.createElement('div')
 el.className='area';el.tabIndex=0
 el.append(canvas(216,134),document.createElement('span'))
 el.onclick=()=>focusArea(i)
 el.onkeydown=e=>{if(e.key==='Enter')focusArea(i)}
 if(i>=0){
  const b=document.createElement('button')
  b.title='移除此处';b.innerHTML=icon('close')
  b.onclick=e=>{e.stopPropagation();S.areas.splice(i,1);focusArea(-1)}
  el.append(b)
 }
 return el
}
function areas(){
 const row=$('areas')
 if(!ready()){row.replaceChildren();return}
 $('regionsEmpty')?.remove()
 while(row.children.length>S.areas.length+1)row.lastChild.remove()
 for(let i=-1;i<S.areas.length;i++){
  const p=S.areas[i]||full(),el=row.children[i+1]||areaNode(i)
  if(!el.parentNode)row.append(el)
  el.classList.toggle('active',i===S.index)
  const key=[S.pics[0].id,S.pics[1].id,S.dx,S.dy,p.x,p.y,p.z,profiles[S.mode].fit].join(',')
  if(el.dataset.key===key)continue
  const c=el.firstChild.getContext('2d')
  const w=Math.max(216,134*ratio()),h=w/ratio()
  c.clearRect(0,0,216,134)
  c.preview=true
  photo(c,1,p,(216-w)/2,(134-h)/2,w,h)
  el.children[1].textContent=i<0?'全图':String(i+1).padStart(2,'0')+'  ·  '+p.z.toFixed(1)+'×'
  el.dataset.key=key
 }
 if(!S.areas.length){
  const msg=document.createElement('div');msg.id='regionsEmpty'
  msg.textContent=worker?'正在对比两张照片…':'点击「框选细节」手动添加放大区域'
  row.append(msg)
 }
}
function select(group,key){
 const previous=S[group]
 S[group]=key
 if(group==='mode')applyProfile()
 if(group==='layout'&&previous!==key&&(previous==='grid'||key==='grid'))mergeAreas()
 for(const b of $(group).children)b.classList.toggle('on',b.dataset.id===key)
 pause();refresh()
}
for(const id of ['mode','layout','waterType']){
 for(const b of $(id).children)b.onclick=()=>{select(id,b.dataset.id);if(id==='waterType'&&S.waterType==='logo'&&!S.logo)choose('logo')}
}
function clock(t){return [Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')}
function fill(el){
 el.style.setProperty('--fill',100*(el.value-el.min)/(el.max-el.min)+'%')
 if(el.nextElementSibling?.tagName==='OUTPUT')el.nextElementSibling.value=el.value+'%'
}
function requestPaint(){
 if(!pendingPaint)pendingPaint=requestAnimationFrame(frame)
}
function frame(at){
 pendingPaint=0
 if(S.playing){
  S.time=clamp((at-playingFrom)/(+$('duration').value*1000))
  if(S.time>=1)pause(true)
  else requestPaint()
 }
 draw()
}
function draw(){
 if(library.visible())return
 const loaded=ready()
 if(view.hidden===loaded)view.hidden=!loaded
 if($('empty').hidden!==loaded)$('empty').hidden=loaded
 const hideHandle=!loaded||!isSweep(S.layout)||hasPreview||S.drawBox||freeLogo()
 if($('handle').hidden!==hideHandle)$('handle').hidden=hideHandle
 if(!loaded||S.layout!=='feather')ctx.band=null
 if(!loaded){clearDetails();ctx.waterLayer=null;return}
 const aspect=viewRatio(hasPreview?'video':S.mode)
 const W=stage.clientWidth,H=stage.clientHeight,w=Math.max(2,Math.min(W,H*aspect)),h=w/aspect
 const k=Math.min(window.devicePixelRatio||1,1800/w,2048/h)
 const pw=Math.max(1,Math.round(w*k)),ph=Math.max(1,Math.round(h*k))
 if(pw!==view.width||ph!==view.height){view.width=pw;view.height=ph}
 if(view.style.width!==w+'px')view.style.width=w+'px'
 if(view.style.height!==h+'px')view.style.height=h+'px'
 ctx.preview=interacting||S.playing?'fast':'inspect'
 beginDetails()
 if(hasPreview)movie(ctx,pw,ph,S.time)
 else panel(ctx,pw,ph,S.cam,S.split,S.layout)
 endDetails()
 if(!hideHandle){
  const y=S.layout==='feather'?(H+h)/2-30:H/2
  $('handle').style.transform='translate3d('+(clamp((W-w)/2+w*S.split,17,W-17)-16)+'px,'+(y-16)+'px,0)'
 }
 const cursor=S.drawBox?'crosshair':freeLogo()?'move':isSweep(S.layout)?'ew-resize':'grab'
 if(view.style.cursor!==cursor)view.style.cursor=cursor
 const seek=$('seek'),value=Math.round(S.time*1000)
 if(seek.valueAsNumber!==value){seek.value=value;fill(seek)}
 const time=clock(S.time*+$('duration').value),zoom=S.cam.z===1?'适应':S.cam.z.toFixed(1)+'×'
 if($('clock').textContent!==time)$('clock').textContent=time
 if($('zoom').textContent!==zoom)$('zoom').textContent=zoom
}
function refresh(){
 const v=S.mode==='video'
 $('toLibrary').disabled=$('reset').disabled=!!worker||running||loading
 $('featherRow').hidden=S.layout!=='feather'
 $('handle').classList.toggle('soft',S.layout==='feather')
 $('append').disabled=loading||running||S.versions.length>=MAX_PICS-1
 $('rollLabel').hidden=S.versions.length<2||S.layout==='grid'
 $('empty').hidden=ready()
 $('save').innerHTML=icon('save')+'导出'+(v?'视频':'图片')
 $('movie').hidden=!v;$('picture').hidden=v
 $('wmBody').hidden=!$('watermark').checked
 $('signature').hidden=$('color').hidden=S.waterType==='logo'
 $('logo').hidden=S.waterType!=='logo'
 $('qualityRow').hidden=$('format').value==='png'
 $('markArea').classList.toggle('on',S.drawBox)
 $('zoom').textContent=S.cam.z===1?'适应':S.cam.z.toFixed(1)+'×'
 $('end').textContent=clock(+$('duration').value)
 for(const id of ['save','copy','play','seek','markArea','more','less','zoom','preview','detect']){
  $(id).disabled=!ready()||!!worker||running||loading
 }
 const [w,h]=dimensions(v)
 $('spec').textContent=ready()?w+' × '+h+(v?' · MP4':''):''
 requestPaint()
}
function pause(keep=false){
 if(S.playing)$('play').innerHTML=icon('play')
 S.playing=false;hasPreview=keep
 requestPaint()
}
$('play').onclick=()=>{
 if(S.playing){pause(true);return}
 if(S.time>=1)S.time=0
 S.drawBox=false;S.playing=hasPreview=true;$('play').innerHTML=icon('pause')
 playingFrom=performance.now()-S.time*+$('duration').value*1000
 refresh()
}
$('seek').oninput=()=>{pause(true);fill($('seek'));S.time=+$('seek').value/1000;interaction()}
$('markArea').onclick=()=>{
 pause();S.drawBox=!S.drawBox
 if(S.drawBox)say('在画面上拖出想放大的区域，点一下也能添加')
 refresh()
}
function freeLogo(){return $('watermark').checked&&$('place').value==='free'}
function zoomTo(z,x=.5,y=.5){
 pause()
 const p=S.cam,d=1/p.z-1/clamp(z,1,10)
 moved({x:p.x+(x-.5)*d,y:p.y+(y-.5)*d,z})
}
$('more').onclick=()=>zoomTo(S.cam.z*1.25)
$('less').onclick=()=>zoomTo(S.cam.z/1.25)
$('zoom').onclick=()=>focusArea(-1)
function pos(e){
 const r=view.getBoundingClientRect()
 const x=clamp((e.clientX-r.left)/r.width),y=clamp((e.clientY-r.top)/r.height)
 const cells=boxes(S.layout,r.width,r.height),px=x*r.width,py=y*r.height
 const index=cells.findIndex(b=>px>=b.x&&px<=b.x+b.w&&py>=b.y&&py<=b.y+b.h)
 const b=cells[Math.max(index,0)],p=placement(ratio(),b.w,b.h,S.mode)
 return {x,y,left:r.left,top:r.top,w:r.width,h:r.height,index,u:(px-b.x-p.x)/p.w,v:(py-b.y-p.y)/p.h,cw:p.w,ch:p.h}
}
view.onwheel=e=>{
 e.preventDefault()
 const p=pos(e)
 zoomTo(S.cam.z*Math.exp(-e.deltaY*.0018),clamp(p.u),clamp(p.v))
}
view.onpointerdown=e=>{
 if(e.button>1||worker||running)return
 pause()
 const a=pos(e),pair=!isSweep(S.layout)
 const type=S.drawBox?'area':e.button===1||e.shiftKey?'pan':freeLogo()?'logo':pair?'pan':
    (Math.abs(a.x-S.split)*a.w<34||S.cam.z<=1)?'split':'pan'
 S.drag={type,a,cam:S.cam,pair}
 view.setPointerCapture(e.pointerId);view.onpointermove(e)
}
view.onpointermove=e=>{
 if(!S.drag)return
 const {type,a,cam}=S.drag,b={x:clamp((e.clientX-a.left)/a.w),y:clamp((e.clientY-a.top)/a.h)}
 if(type==='split')S.split=S.layout==='feather'?b.x:clamp(b.x,.01,.99)
 if(type==='logo'){S.wx=b.x;S.wy=b.y}
 if(type==='pan')moved({x:cam.x+(a.x-b.x)*a.w/a.cw/cam.z,y:cam.y+(a.y-b.y)*a.h/a.ch/cam.z,z:cam.z})
 if(type==='area'){
  $('rect').hidden=false
  Object.assign($('rect').style,{left:(view.offsetLeft+Math.min(a.x,b.x)*a.w)+'px',top:(view.offsetTop+Math.min(a.y,b.y)*a.h)+'px',width:Math.abs(a.x-b.x)*a.w+'px',height:Math.abs(a.y-b.y)*a.h+'px'})
 }
 requestPaint()
}
view.onpointerup=e=>{
 if(!S.drag)return
 const {type,a,cam,pair}=S.drag,b=pos(e)
 S.drag=null;$('rect').hidden=true
 if(type==='area'){
  if(a.index<0||a.index!==b.index)return say('请在同一张图内框选')
  const u=(clamp(a.u)+clamp(b.u))/2,v=(clamp(a.v)+clamp(b.v))/2
  const f=Math.max(Math.abs(a.u-b.u),Math.abs(a.v-b.v))
  addArea({x:cam.x+(u-.5)/cam.z,y:cam.y+(v-.5)/cam.z,z:clamp(cam.z/(f<.025?.27:f*1.12),1.15,10)})
 }
 requestPaint()
}
view.onlostpointercapture=()=>{S.drag=null;$('rect').hidden=true}

for(const input of document.querySelectorAll('input:not([type=file]),select')){
 if(input.type==='range')fill(input)
 if(input.id==='seek')continue
 input.addEventListener('input',()=>{
  if(input.type==='range')fill(input)
  if(input.id==='place'){
   S.angle=input.value==='tile'?-24:0
   if(freeLogo())say('在预览上拖动水印，按住 Shift 拖动画面')
  }
  if(input.id==='duration')pause()
  refresh()
 })
}
$('rotate').onclick=()=>{S.angle=({0:-24,'-24':-45,'-45':24,24:0})[S.angle];refresh()}
$('expand').onclick=()=>compareCard.expand().catch(fail)
compareCard.onHide(()=>library.hide())
$('closeProof').onclick=()=>$('proof').close()
$('preview').onclick=()=>{
 pause()
 try{
  const src=sheet(true)
  $('paper').replaceWith(src);src.id='paper';$('proof').showModal()
 }catch(e){fail(e)}
}
$('closeDone').onclick=()=>$('done').close()
$('reveal').onclick=()=>compareCard.reveal()
$('drag').ondragstart=e=>{e.preventDefault();compareCard.drag()}
$('drag').onclick=()=>compareCard.reveal()
$('cancel').onclick=()=>{stop=true;$('cancel').disabled=true;compareCard.abort()}
$('progress').oncancel=e=>{e.preventDefault();$('cancel').click()}
new ResizeObserver(refresh).observe(stage)

const encode=(c,type,quality)=>new Promise((resolve,reject)=>c.toBlob(blob=>{
 if(!blob||blob.type!==type){reject(Error('当前画面无法编码，请降低分辨率'));return}
 blob.arrayBuffer().then(b=>resolve(new Uint8Array(b)),reject)
},type,quality))
async function output(copy=false){
 if(running||!ready()||worker)return
 if($('watermark').checked&&(S.waterType==='text'?!$('signature').value.trim():!S.logo))return say('请填入水印内容，或关闭水印')
 const video=S.mode==='video'&&!copy
 if(video&&!$('rate').reportValidity())return
 pause();running=true;stop=false
 const fps=+$('fps').value,rate=+$('rate').value,frames=fps*+$('duration').value
 const ext=video?'mp4':copy?'png':$('format').value
 const name=(S.versions.length>1&&(S.layout==='grid'||video&&$('roll').checked)?S.pics[0]:S.pics[1]).name.replace(/\.[^.]+$/,'')+'-修图对比'
 let started=false
 try{
  refresh()
  if(!copy){
   started=await compareCard.begin({ext,name,fps,rate,frames})
   if(!started)return
  }
  $('cancel').disabled=false;$('action').textContent=copy?'正在复制':video?'正在生成对比视频':'正在生成对比图片'
  $('state').textContent='准备画面…';$('progress').querySelector('progress').value=0
  $('progress').showModal()
  if(video){
   await exportMovie(fps,rate,frames)
  }else{
   const bytes=await encode(sheet(),ext==='jpg'?'image/jpeg':'image/'+ext,+$('quality').value/100)
   if(stop)return
   if(copy){await compareCard.copy(bytes);say('已复制对比图，可直接粘贴到聊天窗口');return}
   await compareCard.write(bytes)
  }
  if(stop)return
  $('cancel').disabled=true;$('state').textContent='正在保存…'
  const saved=await compareCard.finish();started=false
  $('progress').close()
  $('path').textContent=saved.path+'  ·  '+(saved.bytes/1048576).toFixed(2)+' MB'
  $('done').showModal()
 }catch(e){if(!stop)fail(e)}
 finally{
  if(started)await compareCard.abort().catch(()=>{})
  running=false;$('progress').close();refresh()
  if(stop)say('已取消导出')
 }
}
$('rate').required=true
$('save').onclick=()=>output(false)
$('copy').onclick=()=>output(true)
window.onkeydown=e=>{
 if(library.visible()||library.busy||e.target.matches('input,select,button')||document.querySelector('dialog[open]'))return
 if(e.code==='Space'){e.preventDefault();$('play').click()}
 if(e.code==='Escape'){S.drawBox=false;pause();refresh()}
}
const library=createCompareLibrary()
library.start()

