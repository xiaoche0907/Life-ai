'use strict'
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)]
const api=window.board,L=window.Layout
let state={c:L.initial(),images:[]},assets=new Map(),seq=0,historyBack=[],historyNext=[],selected='',saved='',scale=1,zoom=1
let layout,dragId=null,lastKey='',lastTime=0,toastTimer,stop=false,working=false
let page=0
const perPage=()=>state.c.style==='custom'?state.c.tiles.length:state.perPage||80
const pageCount=()=>Math.max(1,Math.ceil(state.images.length/perPage()))
const chunk=(p=page)=>state.images.slice(p*perPage(),(p+1)*perPage())
const media=()=>chunk().map(i=>({...assets.get(i.id),...i}))
const isDemo=()=>state.images.length>0&&state.images.every(m=>assets.get(m.id)?.source==='示例')
const escapeText=v=>String(v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const snapshot=()=>JSON.stringify(state)
const element=(tag,cls)=>{const e=document.createElement(tag);e.className=cls;return e}
function toast(msg,time=3000){
 clearTimeout(toastTimer);$('#toast').textContent=msg;$('#toast').hidden=false
 toastTimer=setTimeout(()=>$('#toast').hidden=true,time)
}
function busy(msg='',amount=null,allowStop=false){
 working=!!msg;$('#busy').hidden=!working;$('#status').textContent=msg
 if(amount==null)$('progress').removeAttribute('value')
 else $('progress').value=amount
 $('#stop').hidden=!allowStop
}
$('#stop').onclick=()=>{stop=true;api.stop();$('#stop').hidden=true}
function cleanup(){
 const used=new Set(state.images.map(p=>p.id))
 for(const item of historyBack.concat(historyNext))for(const p of JSON.parse(item).images)used.add(p.id)
 const drop=[...assets.keys()].filter(id=>!used.has(id))
 if(drop.length){drop.forEach(id=>assets.delete(id));api.dropIds(drop)}
}
function edit(fn,key='',light=false){
 const old=snapshot()
 fn()
 if(old===snapshot()){sync();return}
 const now=performance.now()
 if(!key||lastKey!==key||now-lastTime>650){
  historyBack.push(old)
  if(historyBack.length>36)historyBack.shift()
 }
 lastTime=now;lastKey=key
 historyNext=[]
 if(!light)cleanup()
 draw(light)
}
function travel(from,to){
 if(!from.length)return
 to.push(snapshot());state=JSON.parse(from.pop());lastKey='';selected=''
 $('#sort').value='';draw()
}
$('#undo').onclick=()=>travel(historyBack,historyNext)
$('#redo').onclick=()=>travel(historyNext,historyBack)
function config(mut,key=''){
 edit(()=>{mut(state.c);state.c.variant=0},key,true)
}
function choose(id){
 selected=id
 $$('.cell,.entry').forEach(el=>el.classList.toggle('sel',el.dataset.id===id))
 $('#hint').textContent=id?'双击调整取景 · Delete 移除':'拖动换位 · 双击调整取景'
}
function remove(id){
 if(!id)return
 edit(()=>{state.images=state.images.filter(it=>it.id!==id);selected=''})
}
function move(id,other,swap){
 const a=state.images,i=a.findIndex(o=>o.id===id),j=a.findIndex(o=>o.id===other)
 if(i<0||j<0||i===j)return
 if(a[i].fixed||a[j].fixed)return toast('请先取消图片锁定')
 if(!swap&&a.slice(Math.min(i,j),Math.max(i,j)+1).some(m=>m.fixed))swap=true
 $('#sort').value=''
 edit(()=>{
  if(swap)[a[i],a[j]]=[a[j],a[i]]
  else a.splice(j,0,a.splice(i,1)[0])
  selected=id
 })
}
function draggable(el,id,swap){
 el.draggable=true;el.dataset.id=id
 el.ondragstart=e=>{dragId=id;e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move'}
 el.ondragend=()=>{dragId=null;$$('.over').forEach(el=>el.classList.remove('over'))}
 el.ondragover=e=>{if(dragId){e.preventDefault();e.dataTransfer.dropEffect='move';el.classList.add('over')}}
 el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.classList.remove('over')}
 el.ondrop=e=>{
  if(!dragId)return
  e.preventDefault();el.classList.remove('over');move(dragId,id,swap);dragId=null
 }
 el.onclick=()=>{
  const target=Math.floor(state.images.findIndex(i=>i.id===id)/perPage())
  if(target>=0&&page!==target){page=target;selected=id;draw(true)}else choose(id)
 }
 el.ondblclick=()=>cropDialog(id)
}
function populate(){
 const list=$('#list'),top=list.scrollTop
 list.replaceChildren()
 state.images.forEach((ref,i)=>{
  const m=assets.get(ref.id)
  const entry=element('div','entry line')
  entry.dataset.page=Math.floor(i/perPage())
  entry.title=m.name+' · '+m.source+'\n拖动排序，双击调整取景'
  entry.innerHTML='<div class="n">'+String(i+1).padStart(2,'0')+icon('drag')+'</div><img draggable="false"><div class="info"><span>'+escapeText(m.name)+'</span><small>'+m.w+' × '+m.h+(m.source==='示例'||m.source==='本地'?'':' · '+m.source)+'</small></div><button class="flat" title="移除">'+icon('x')+'</button>'
  const thumb=entry.querySelector('img');thumb.loading='lazy';thumb.src=m.preview
  if(m.face?.n)entry.querySelector('small').textContent+=' · '+m.face.n+' 人'
  if(ref.fixed)entry.classList.add('fixed')
  entry.oncontextmenu=e=>{e.preventDefault();pinMenu(ref)}
  entry.querySelector('button').onclick=e=>{e.stopPropagation();remove(m.id)}
  draggable(entry,m.id,false)
  list.append(entry)
 })
 if(!list.childElementCount)list.innerHTML='<p class="note" style="padding:3px 11px">拖入图片即可开始排版</p>'
 list.scrollTop=top
}

function placement(img,im,b,p){
 Object.assign(img.style,{
  left:100*(p.dx-p.sx*p.dw/p.sw)/b.w+'%',top:100*(p.dy-p.sy*p.dh/p.sh)/b.h+'%',
  width:100*im.w*p.dw/p.sw/b.w+'%',height:100*im.h*p.dh/p.sh/b.h+'%'
 })
}
function paint(){
 if(!layout)return
 const paper=$('#paper'),vp=$('#viewport'),c=state.c,{w,h,rects}=layout
 const w0=vp.offsetWidth-56,h0=vp.offsetHeight-50
 scale=Math.max(.0001,Math.min(w0/w,h0/h))*zoom
 paper.style.width=w*scale+'px';paper.style.height=h*scale+'px'
 paper.style.backgroundColor=c.bg
 paper.classList.toggle('transparent',c.bg==='transparent')
 $('#level').textContent=Math.round(scale*1000)/10+'%'
 $('#less').disabled=zoom<=.5;$('#more').disabled=zoom>=12
 paper.hidden=!rects.length;$('#empty').hidden=!!rects.length
 const items=media()
 if(rects.length!==paper.childElementCount-(paper.querySelector(':scope > #sheetMarks')?1:0)||items.some((im,i)=>paper.children[i]?.dataset.id!==im.id)) {
  paper.replaceChildren()
  for(const im of items){
   const cell=element('div','cell')
   cell.innerHTML='<div class="frame"><img draggable="false"></div><div class="controls"><button class="flat" title="调整取景">'+icon('crop')+' 取景</button><button title="移除" class="flat">'+icon('x')+'</button></div>'
   cell.querySelector('img').onload=()=>Watermarks.paint()
   cell.querySelector('img').src=im.preview
   cell.title=im.name+' · 右键锁定位置'
   cell.oncontextmenu=e=>{e.preventDefault();pinMenu(state.images.find(i=>i.id===im.id))}
   const [crop,del]=cell.querySelectorAll('button')
   crop.onclick=e=>{e.stopPropagation();cropDialog(im.id)}
   del.onclick=e=>{e.stopPropagation();remove(im.id)}
   draggable(cell,im.id,true)
   paper.append(cell)
  }
 }
 rects.forEach((b,i)=>{
  const cell=paper.children[i],m=items[i]
  cell.classList.toggle('fixed',!!m.fixed)
  cell.classList.toggle('tiny',b.w*scale<107||b.h*scale<50)
  Object.assign(cell.style,{left:100*b.x/w+'%',top:100*b.y/h+'%',width:100*b.w/w+'%',height:100*b.h/h+'%',borderRadius:c.r*scale+'px'})
  cell.firstChild.style.borderRadius='inherit'
  placement(cell.querySelector('img'),m,b,L.crop(m,b,c))
 })
 choose(selected)
 Watermarks.paint()
}
function meter(input){
 input.style.setProperty('--pct',100*(input.value-input.min)/(input.max-input.min)+'%')
}
function sync(){
 const c=state.c,n=state.images.length,long=c.style==='strip'
 $('#count').textContent=n
 $('#canvashead').textContent=isDemo()?'示例画布':'画布'
 $('#dims').textContent=layout.w+' × '+layout.h+' px'
 $('#w').value=layout.w;$('#h').value=layout.h
 $('#swap').disabled=$('#h').disabled=long
 $('#stripNote').hidden=!long
 $('#undo').disabled=!historyBack.length;$('#redo').disabled=!historyNext.length
 $('#water').disabled=$('#export').disabled=$('#clear').disabled=!n
 $('#next').disabled=layout.count<2
 $('#next').title=layout.count>1?'保持顺序，切换布局 '+(c.variant%layout.count+1)+' / '+layout.count:'当前只有一种排列'
 $('#shuffle').disabled=$('#sort').disabled=n<2
 $('#cols').value=c.columns;$('#gridOpt').hidden=c.style!=='grid'
 $$('#ratios button').forEach(btn=>btn.classList.toggle('active',!long&&!(c.tight&&c.fit==='contain'&&c.style!=='custom')&&Math.abs(c.w/c.h-Number(btn.dataset.ratio))<.0005))
 $$('#layouts button').forEach(btn=>btn.classList.toggle('active',c.style===btn.dataset.layout))
 $$('#method button').forEach(btn=>btn.classList.toggle('active',c.fit===btn.dataset.m))
 for(const key of ['gap','pad','r']){
  const bar=$('#bar'+key),num=$('#val'+key)
  if(document.activeElement!==num)num.value=c[key]
  bar.value=c[key];meter(bar)
  const actual=layout[key]
  num.title=actual!=null&&actual!==c[key]?'自动限制至 '+actual+' px':'像素'
 }
 $$('.swatch').forEach(b=>b.classList.toggle('chosen',b.dataset.bg===c.bg))
 $('#custom').classList.toggle('chosen',!$('.swatch.chosen'))
 if(c.bg!=='transparent')$('#color').value=c.bg
 studioSync()
}
function draw(light=false){
 const {c}=state
 page=L.clamp(page,0,pageCount()-1)
 layout=L.calc(c,media())
 if(!light)populate()
 sync();paint()
}
let drawFrame
new ResizeObserver(()=>{
 cancelAnimationFrame(drawFrame);drawFrame=requestAnimationFrame(paint)
}).observe($('#viewport'))
$('#viewport').onclick=e=>{if(!e.target.closest('.cell'))choose('')}
$('#focus').onclick=()=>{document.body.classList.toggle('focus');$('#focus').classList.toggle('active')}
function magnify(value){zoom=L.clamp(value,.5,12);paint()}
$('#less').onclick=()=>magnify(zoom/1.25)
$('#more').onclick=()=>magnify(zoom*1.25)
$('#fit').onclick=$('#level').onclick=()=>magnify(1)
$('#viewport').onwheel=e=>{if(e.ctrlKey){e.preventDefault();magnify(zoom*(e.deltaY>0?.9:1.1))}}

const ratios=['1:1','4:3','3:4','4:5','3:2','2:3','16:9','9:16']
for(const label of ratios){
 const [a,b]=label.split(':').map(Number),btn=element('button','')
 btn.textContent=label;btn.dataset.ratio=a/b
 btn.onclick=()=>{
  const side=Math.max(state.c.w,state.c.h)
  const unit=Math.max(Math.ceil(64/Math.min(a,b)),Math.floor(Math.min(side/Math.max(a,b),Math.sqrt(64000000/(a*b)))))
  config(c=>{c.tight=false;c.w=a*unit;c.h=b*unit;if(c.style==='strip')c.style='smart'})
 }
 $('#ratios').append(btn)
}
for(const key of ['w','h']){
 const field=$('#'+key)
 field.onchange=()=>{
  const size={...state.c,[key]:Math.round(+field.value)}
  if(!L.valid(size.w,size.h)){toast('每边 64 – 16384 px，总面积不超过 6400 万像素。');sync();return}
  config(c=>{c.tight=false;c[key]=size[key]})
 }
}
$('#swap').onclick=()=>config(c=>{c.tight=false;[c.w,c.h]=[c.h,c.w]})
$('#reset').onclick=()=>edit(()=>{state.c=L.initial();state.images=state.images.map(i=>({id:i.id,seq:i.seq,...L.defaults()}));zoom=1})
$('#next').onclick=()=>edit(()=>state.c.variant=(state.c.variant+1)%layout.count,'',true)
const styles={
 smart:['智能拼贴','按素材比例选择裁切更少的组合',[[0,0,17,30],[19,0,21,12],[19,14,9,16],[30,14,10,16]]],
 grid:['均分网格','选择每行张数，最后一行自动铺满',[[0,0,19,14],[21,0,19,14],[0,16,19,14],[21,16,19,14]]],
 lead:['主图突出','把第一张设为主图，拖动素材可更换',[[0,0,25,30],[27,0,13,9],[27,11,13,8],[27,21,13,9]]],
 rows:['等高拼接','同一行等高，按比例分配宽度',[[0,0,14,14],[16,0,24,14],[0,16,24,14],[26,16,14,14]]],
 masonry:['瀑布流','按列排列，按比例分配高度',[[0,0,12,19],[0,21,12,9],[14,0,12,11],[14,13,12,17],[28,0,12,19],[28,21,12,9]]],
 strip:['纵向长图','一张接一张，自动计算长边',[[7,0,26,9],[7,11,26,8],[7,21,26,9]]]
}
for(const [key,[title,hint,blocks]] of Object.entries(styles)){
 const btn=element('button','');btn.dataset.layout=key;btn.title=hint
 btn.innerHTML='<svg viewBox="0 0 40 30">'+blocks.map(([x,y,w,h])=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="1.6"/>').join('')+'</svg>'+title
 btn.onclick=()=>config(c=>c.style=key)
 $('#layouts').append(btn)
}
for(let n=0;n<=12;n++)$('#cols').add(new Option(n?n+' 张':'自动',n))
$('#cols').onchange=e=>config(c=>c.columns=Number(e.target.value))
$$('#method button').forEach(btn=>btn.onclick=()=>edit(()=>{
 state.c.fit=btn.dataset.m
 for(const im of state.images)im.mode='inherit'
},'',true))
for(const [key,name,max] of [['gap','间距',160],['pad','留边',320],['r','圆角',200]]){
 const lbl=element('label','')
 lbl.innerHTML=name+'<input id="bar'+key+'" type="range" min="0" max="'+max+'"><input id="val'+key+'" aria-label="'+name+'像素" type="number" min="0" max="1200">'
 $('#sliders').append(lbl)
 const bar=$('#bar'+key),num=$('#val'+key)
 const apply=v=>edit(()=>state.c[key]=L.clamp(Math.round(+v),0,1200),key,true)
 bar.oninput=()=>apply(bar.value)
 num.onchange=()=>{apply(num.value);num.value=state.c[key]}
}
for(const bg of ['#ffffff','#f5efe2','#d8d9df','#404149','#101113','transparent']){
 const b=element('button','swatch'+(bg==='transparent'?' checker':''))
 b.dataset.bg=bg;b.style.backgroundColor=bg;b.title=bg==='transparent'?'透明背景':bg
 b.onclick=()=>edit(()=>state.c.bg=bg,'',true)
 $('#colors').append(b)
}
$('#color').oninput=e=>edit(()=>state.c.bg=e.target.value,'color',true)

$('#sort').onchange=e=>{
 const mode=e.target.value
 const a=state.images.filter(m=>!m.fixed)
 const compare={
  order:(a,b)=>a.order-b.order,name:(a,b)=>a.name.localeCompare(b.name,'zh-Hans',{numeric:true}),
  big:(a,b)=>b.w*b.h-a.w*a.h,wide:(a,b)=>b.w/b.h-a.w/a.h,tall:(a,b)=>a.w/a.h-b.w/b.h
 }
 if(mode==='rev'||compare[mode])edit(()=>{
  if(mode==='rev'){a.reverse();e.target.value=''}
  else a.sort((i,j)=>compare[mode](assets.get(i.id),assets.get(j.id)))
  state.images=state.images.map(m=>m.fixed?m:a.shift())
 })
}
$('#shuffle').onclick=()=>{
 $('#sort').value=''
 edit(()=>{
  const a=state.images.filter(m=>!m.fixed)
  for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
  state.images=state.images.map(m=>m.fixed?m:a.shift())
 })
}
async function addBatch(list,type,reset=false){
 if(working||!list.length)return
 const replace=reset||isDemo()
 const separate=taskId&&(replace||!state.images.length)
 if(separate)await flushProject()
 const limit=500-(replace?0:state.images.length)
 if(limit<=0){toast('每个工程最多 500 张，单页最多 80 张。');return}
 const batch=list.slice(0,limit),added=[],errors=[]
 stop=false
 for(const [i,item] of batch.entries()){
  if(stop)break
  busy((type==='capture'?'正在读取 Photoshop':'正在载入图片')+'  '+(i+1)+' / '+batch.length,i/batch.length,batch.length>1)
  try{
   const im=await api[type](item)
   assets.set(im.id,{...im,order:seq++})
   added.push({id:im.id,seq:seq-1,...L.defaults()})
  }catch(err){
   errors.push((item.name||String(item).split(/[\\/]/).pop())+' · '+err.message)
  }
 }
 busy()
 if(added.length){
  if(separate){if(!canLeaveTask()){toast('保存失败，当前拼图已保留。');return} taskId='';taskName='';lastSent='';savedKey='';revision++;historyBack=[];historyNext=[];state.images=[]}
  $('#sort').value='';selected='';zoom=1
  const apply=()=>{if(replace)page=0;state.images=replace?added:state.images.concat(added);state.c.variant=0;if(reset)demoBase=snapshot()}
  if(reset&&!state.images.length&&!historyBack.length){apply();draw()}
  else edit(apply)
 }
 if(errors.length||list.length>limit){
  notice('已添加 '+added.length+' 张',errors.slice(0,5).join('\n')+(errors.length>5?'\n另有 '+(errors.length-5)+' 项失败。':'')+(list.length>limit?'\n每个工程最多放 500 张，超出部分已跳过。':''))
 }else if(stop)toast('已停止，成功载入 '+added.length+' 张。')
}
async function loadDemo(){await addBatch(await api.samples(),'demo',true)}
$('#open').onclick=$('#emptyOpen').onclick=async()=>addBatch(await api.select(),'file')
$('#samples').onclick=()=>state.images.length&&!isDemo()?confirmAction('载入示例','示例将替换当前素材。可用撤销恢复。','载入示例',loadDemo):loadDemo()
$('#clear').onclick=()=>confirmAction('清空画布','从当前画布移除全部素材，原文件会保留。','清空',()=>edit(()=>{state.images=[];selected=''}))
let dragTimer
window.ondragover=e=>{
 e.preventDefault()
 if(!dragId&&!working&&!$('#modal').open&&e.dataTransfer.types.includes('Files')){
  $('#drop').hidden=false;clearTimeout(dragTimer);dragTimer=setTimeout(()=>$('#drop').hidden=true,220)
 }
}
window.ondrop=e=>{
 e.preventDefault();$('#drop').hidden=true
 if(!working&&!$('#modal').open&&document.body.classList.contains('atHome')&&e.dataTransfer.files.length)startBlank()
 if(!working&&!$('#modal').open)addBatch([...e.dataTransfer.files].map(f=>api.pathOf(f)).filter(Boolean),'file')
}
$$('[data-win]').forEach(b=>b.onclick=()=>api.window(b.dataset.win))
document.addEventListener('keydown',e=>{
 if(working||$('#modal').open)return
 if(document.body.classList.contains('atHome')){
  if(e.ctrlKey&&e.key.toLowerCase()==='o')$('#homeImport').click()
  return
 }
 if(e.target.matches('input,select,textarea')){if(e.key==='Enter')e.target.blur();return}
 const k=e.key.toLowerCase()
 if(k==='tab'){e.preventDefault();$('#focus').click()}
 if(k==='escape'){if(document.body.classList.contains('focus'))$('#focus').click();else choose('')}
 if(k==='delete')remove(selected)
 if(e.ctrlKey){
  if(k==='z')$(e.shiftKey?'#redo':'#undo').click()
  if(k==='y')$('#redo').click()
  if(k==='o')$('#open').click()
  if(k==='s')$('#export').click()
  if(k==='0')magnify(1)
 }
})
