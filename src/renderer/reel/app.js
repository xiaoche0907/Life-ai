'use strict'
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],api=window.bridge
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const url=f=>'reel://'+task.id+'/'+f.id+'.jpg'
let task=null,imgs=new Map(),plan=null,sel=0,time=0,busy=false,stopped=false,saveTimer,saveChain=Promise.resolve(),rev=0,dirty=false,historyBack=[],historyForward=[],lastEdit=0,lastId='',toastId,tasks=[]
const modal=$('#modal'),progress=$('#progress')
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>$('#toast').hidden=true,3600)}
function dialog(title,html,ok,fn,kind=''){
 pause();modal.className=kind
 $('#inside').innerHTML=html;$('#dialogTitle').textContent=title;$('#hint').textContent=''
 $('#cancel').hidden=false;$('#ok').disabled=false;$('#ok').textContent=ok
 $('#ok').onclick=async()=>{
  $('#ok').disabled=true
  try{await fn()}catch(e){if(modal.open)$('#hint').textContent=e.message;else toast(e.message)}
  finally{$('#ok').disabled=false}
 }
 if(!modal.open)modal.showModal()
}
$('#cancel').onclick=$('#cancelX').onclick=()=>modal.close()
function alertBox(title,message,file){
 dialog(title,'<p>'+esc(message)+'</p>',file?'打开所在文件夹':'知道了',()=>{modal.close();if(file)api.window('folder')})
 $('#cancel').hidden=!file;$('#cancel').textContent='完成'
}
modal.addEventListener('close',()=>$('#cancel').textContent='取消')
function report(text,value){
 $('#message').textContent=text
 if(value==null)$('progress').removeAttribute('value');else $('progress').value=value
}
async function run(label,fn,cancel=true){
 if(busy)return
 pause();busy=true;api.project(!!task,dirty,true);stopped=false;progress.hidden=false;$('#stop').hidden=!cancel;$('#stop').disabled=false;report(label)
 try{await fn()}catch(e){if(e.message!=='已取消')alertBox('操作未完成',e.message)}
 finally{progress.hidden=true;busy=false;api.project(!!task,dirty,false)}
}
$('#stop').onclick=()=>{stopped=true;$('#stop').disabled=true;report('正在停止…')}
function mark(){
 if(!task)return
 if(!dirty)api.project(true,true,busy)
 dirty=true;rev++;clearTimeout(saveTimer);$('#status').textContent='保存中…'
 saveTimer=setTimeout(()=>flush().catch(e=>toast(e.message)),480)
}
async function flush(){
 clearTimeout(saveTimer)
 if(!task||!dirty)return saveChain
 const r=rev,obj=structuredClone(task)
 saveChain=saveChain.catch(()=>{}).then(()=>api.save(obj))
 try{
  await saveChain
  if(rev===r){dirty=false;api.project(true,false,busy);$('#status').textContent='已保存'}
 }catch{if(rev===r)$('#status').textContent='保存失败';throw Error('工程没有保存成功，请检查磁盘空间。')}
}
function before(key=''){
 const now=performance.now()
 if(!key||lastId!==key||now-lastEdit>650){
  historyBack.push(structuredClone(task));if(historyBack.length>50)historyBack.shift()
 }
 lastEdit=now;lastId=key;historyForward=[]
}
function change(fn,key='',keepTime=false){
 if(busy||!task)return
 pause();before(key);fn()
 if(!keepTime)time=Math.min(task.c.duration,time)
 refresh();mark()
}
async function undo(a,b){
 if(!a.length)return
 await run('恢复编辑…',async()=>{
  const old=a.at(-1)
  await loadFrames(old.frames)
  const audio=await loadMusic(old)
  b.push(task);task=a.pop();lastId='';applyMusic(audio);refresh();mark()
 },false)
}
$('#undo').onclick=()=>undo(historyBack,historyForward)
$('#redo').onclick=()=>undo(historyForward,historyBack)
function rename(id){
 const t=task||tasks.find(t=>t.id===id)
 dialog('修改任务名称','<input id="titleEdit" type="text" maxlength="80">','保存',async()=>{
  const name=$('#titleEdit').value.trim()
  if(!name)throw Error('请输入名称')
  if(task)change(()=>task.name=name)
  else{await api.rename({id,name});await library()}
  modal.close()
 })
 const input=$('#titleEdit');input.value=t.name;input.select()
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#ok').click()}
}
$('#name').onclick=()=>rename(task.id)
async function library(){
 await flush()
 tasks=await api.list()
 api.project(false)
 task=null;imgs.clear();Regions.clear();applyMusic(null);historyBack=[];historyForward=[];plan=null
 document.body.className='home';cards()
}
function cards(){
 $$('.task').forEach(x=>x.remove())
 const needle=$('#query').value.trim().toLowerCase()
 for(const a of tasks.filter(t=>(t.name+' '+t.names).toLowerCase().includes(needle))){
  const node=document.createElement('article');node.className='task'
  node.innerHTML='<button class="open"><div class="cover">'+(a.cover?'<img loading="lazy" src="reel://'+a.id+'/'+a.cover+'.jpg">':'')+'<span>'+a.count+' 帧 · '+a.duration+' 秒</span></div><b>'+esc(a.name)+'</b></button><div class="row"><small>'+new Date(a.updated).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})+'　'+esc(a.ratio)+'</small><i></i><button class="ghost" title="改名">'+icon('pen')+'</button><button class="ghost" title="移至回收站">'+icon('trash')+'</button></div>'
  const [open,edit,del]=node.querySelectorAll('button')
  open.onclick=()=>enter(a.id)
  edit.onclick=()=>rename(a.id)
  del.onclick=()=>dialog('移除任务','将「'+esc(a.name)+'」和它的素材副本移到回收站？源文件和已导出的视频会保留。','移到回收站',async()=>{await api.trash(a);modal.close();await library()})
  $('#grid').append(node)
 }
}
$('#query').oninput=cards
$('#back').onclick=()=>run('正在保存…',library,false)
async function loadFrames(frames){
 for(const f of frames){
  if(imgs.has(f.id))continue
  const img=new Image();img.crossOrigin='anonymous';img.src=url(f)
  try{await img.decode()}catch{throw Error('无法载入「'+f.name+'」的预览副本')}
  imgs.set(f.id,img)
 }
}
async function enter(id=null,isDemo=false){
 await run('正在打开任务…',async()=>{
  task=id?Film.upgrade(await api.open({id})):{id:await api.new(),name:isDemo?'日落峡谷 · 调色过程':'未命名视频',frames:[],c:Time.defaults()}
  try{
   await loadFrames(task.frames);applyMusic(await loadMusic(task))
  }catch(e){task=null;throw e}
  document.body.className='';$('#status').textContent=id?'已保存':'等待素材'
  historyBack=[];historyForward=[];zoom=1;lastId='';sel=0;time=0
  tab('style');refresh()
 },false)
 if(isDemo&&task)await addFrames([0,1,2,3,4].map(demo=>({demo})))
}
$('#create').onclick=()=>enter()
$('#demo').onclick=()=>enter(null,true)
async function addFrames(items){
 if(!items.length)return
 const cap=48-task.frames.length
 if(items.length>cap)return alertBox('关键帧数量限制','每个任务最多 48 帧，还能添加 '+cap+' 帧。')
 await run('正在添加关键帧…',async()=>{
  const errors=[],initial=task.frames.length
  before()
  for(const [i,item] of items.entries()){
   if(stopped)break
   report((item.ps?'正在抓取 PS 画面':'正在准备关键帧')+'　'+(i+1)+' / '+items.length,i/items.length)
   try{
    const prev=task.frames.at(-1)
    const under=i>0&&item.stage&&prev?.stage?.doc===item.ps.doc?prev.id:null
    const f=await api.add({id:task.id,...item,under})
    await loadFrames([f])
    if(!task.frames.length&&task.name==='未命名视频')task.name=(item.docName||f.name).slice(0,50)+' · 修图过程'
    task.frames.push(f);task.c.manual=null
    mark()
   }catch(e){errors.push(e.message);if(item.ps&&/超时|正忙|未连接/.test(e.message))break}
  }
  if(initial===task.frames.length)historyBack.pop()
  sel=initial?Math.min(initial,task.frames.length-1):0
  time=0;refresh()
  if(initial&&task.frames.length>initial)pick(sel,false)
  await flush()
  if(errors.length)alertBox('有 '+errors.length+' 项读取失败',errors.slice(0,3).join(' · '))
  else if(stopped)toast('已停止，保留已添加的画面')
 })
}
async function importPhotos(){
 const files=await api.browse({audio:false})
 await addFrames(files.map(file=>({file})))
}
$('#import').onclick=$('#fileStart').onclick=importPhotos
function psDialog(){
 run('读取 Photoshop 的分组与蒙版…',async()=>{
  const docs=await api.ps({mode:'docs'})
  if(!docs.length)throw Error('请先打开一个 Photoshop 文档。')
  dialog('从 Photoshop 记录修图过程','<div class="row"><select id="docs">'+docs.map(d=>'<option value="'+d.id+'" '+(d.active?'selected':'')+'>'+esc(d.name)+' · '+d.w+' × '+d.h+'</option>').join('')+'</select><button id="reload">刷新</button></div>'+
   '<div class="row"><select id="source"><option value="smart">蒙版合成 · 推荐</option><option value="through">手选图层 · 合成到此层</option><option value="isolated">单独取出图层或组</option></select><button id="top">推荐</button><button id="all">全选</button><button id="clear">清空</button></div>'+
   '<p id="sourceInfo"></p><div class="psGrid"><div id="stack"></div><div class="proof"><div id="proofView">'+icon('layers')+'<p>点步骤右侧的预览按钮<br>检查 PS 合成结果</p></div><strong id="proofName">步骤预览</strong><p id="sourceTip">组内的多个候选版本只显示 PS 实际合成的效果。勾选的步骤按列表顺序播放。</p></div></div>','添加关键帧',async()=>{
   const doc=+$('#docs').value,mode=$('#source').value
   const chosen=$$('#stack input:checked')
   if(!chosen.length)throw Error('请勾选需要记录的步骤。')
   const title=docs.find(x=>x.id===doc).name.replace(/\.[^.]+$/,'')
   const input=chosen.map(el=>({docName:title,...Stack.request(rows[+el.value],doc,mode==='smart',mode==='smart'?'through':mode)}))
   modal.close()
   await addFrames(input)
  },'ps')
  let token=0,ls=[],rows=[],proofBusy=false
  const count=()=>{
   const n=$$('#stack input:checked').length,over=n+task.frames.length>48
   $('#hint').textContent=over?'超出上限，还可加入 '+(48-task.frames.length)+' 帧':n+' 个步骤 · 从下层到上层'
   $('#ok').textContent='加入 '+n+' 帧'
   $('#ok').disabled=proofBusy||!n||over
  }
  function show(){
   const smart=$('#source').value==='smart'
   rows=smart?Stack.smart(ls):ls.slice().reverse()
   const groups=rows.filter(l=>l.mask&&l.group).length
   $('#sourceInfo').textContent=smart?'识别到 '+groups+' 个蒙版组 · 组内候选合为一步，隐藏的局部图层已跳过。':'显示全部图层。手选时，隐藏层也可以单独勾选，组与组内素材将分别生成步骤。'
   $('#sourceTip').textContent=smart?'勾选的步骤按列表顺序播放。保留蒙版、混合模式和可见图层，修后直接读取整份文档。':'“合成到此层”保留下方的可见内容。“单独取出”只显示所选图层，透明部分会补深色。'
   $('#stack').innerHTML=rows.map((l,i)=>{
    const flag=smart&&l.origin?'修前底图':smart&&l.final?'当前合成':l.group&&l.mask?'蒙版组 · '+l.count+'/'+l.children:l.clip?'剪贴':l.kind===2?'调整层':l.mask?'蒙版':l.group?'组':''
    return '<div class="stackRow row"><label style="padding-left:'+(10+Math.min(l.depth,8)*13)+'px" title="'+esc(l.name)+'"><input type="checkbox" value="'+i+'" '+(smart||l.depth===0&&l.visible?'checked':'')+'>'+icon(l.group?'folder':'layers')+'<span>'+esc(smart?Stack.label(l,i):l.name)+'</span><small>'+(!l.visible?'隐藏 ':'')+(smart?flag:(!l.group&&l.mask?'蒙版':l.group?'组':''))+'</small></label><button class="ghost" data-proof="'+i+'" title="预览这一步">'+icon('expand')+'</button></div>'
   }).join('')
   for(const b of $$('[data-proof]'))b.onclick=()=>proof(+b.dataset.proof)
   count()
  }
  function locked(on){
   proofBusy=on
   for(const el of $$('#source,#docs,#reload,[data-proof],#cancel,#cancelX'))el.disabled=on
   if(on)$('#ok').disabled=true
   else count()
  }
  const prevent=e=>{if(proofBusy)e.preventDefault()}
  modal.addEventListener('cancel',prevent)
  modal.addEventListener('close',()=>modal.removeEventListener('cancel',prevent),{once:true})
  async function proof(i){
   const view=$('#proofView'),mode=$('#source').value,l=rows[i]
   locked(true)
   $$('.stackRow').forEach((el,k)=>el.classList.toggle('previewing',k===i))
   view.textContent='正在合成预览…'
   $('#proofName').textContent=mode==='smart'?Stack.label(l,i):l.name
   try{
    const q=Stack.request(l,+$('#docs').value,mode==='smart',mode==='smart'?'through':mode)
    const image=new Image();image.src=await api.proof(q.ps);await image.decode()
    view.replaceChildren(image)
   }catch(e){view.textContent=e.message}finally{locked(false)}
  }
  async function list(){
   const seq=++token;locked(true)
   $('#stack').textContent='正在分析图层…'
   try{
    ls=await api.ps({mode:'layers',doc:+$('#docs').value})
    if(seq===token&&modal.open)show()
   }catch(e){if(seq===token&&modal.open)$('#stack').textContent=e.message}
   finally{locked(false)}
  }
  $('#stack').onchange=count
  $('#top').onclick=()=>{$('#source').value='smart';show()}
  for(const id of ['all','clear'])$('#'+id).onclick=()=>{for(const x of $$('#stack input'))x.checked=id==='all';count()}
  $('#source').onchange=show;$('#docs').onchange=$('#reload').onclick=list
  await list()
 },false)
}
$('#layers').onclick=$('#psStart').onclick=psDialog
$('#capture').onclick=async()=>{
 let doc
 await run('正在连接当前 PS 文档…',async()=>{
  doc=(await api.ps({mode:'docs'})).find(d=>d.active)
  if(!doc)throw Error('请先在 PS 打开一份文档。')
 },false)
 if(doc&&task)await addFrames([{name:'步骤 '+Time.pad(task.frames.length+1),ps:{doc:doc.id,mode:'merged'}}])
}
for(const b of $$('[data-window]'))b.onclick=()=>api.window(b.dataset.window)
api.onPause(()=>pause())
api.onClose(async()=>{
 if(busy){toast('请等待操作完成或先停止');return}
 pause()
 try{await flush();await api.window('quit')}catch(e){alertBox('暂时无法退出',e.message)}
})
