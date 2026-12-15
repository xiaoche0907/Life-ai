'use strict'
async function makeCover(images,t,c){
 try{
  if(c.marks?.image?.on&&c.marks.image.asset)await Watermarks.load(c.marks.image.asset)
  const photos=await Promise.all(images.map(async m=>{
   const img=new Image()
   img.src=m.preview
   await img.decode()
   return img
  }))
  const canvas=document.createElement('canvas')
  paintSheet(canvas,c,images,t,600,photos)
  return canvas.toDataURL('image/webp',.86)
 }catch{return ''}
}
function canLeaveTask(){
 return !taskId||!state.images.length||savedKey===taskId+' '+page+' '+snapshot()
}
function editor(){
 api.editor(true)
 document.body.classList.remove('atHome','focus')
 $('#home').hidden=true;$('#focus').classList.remove('active')
}
function startBlank(){
 editor()
 replaceTask(null)
 $('#sort').value=''
}
async function goHome(){
 if(working)return
 if(scheduled||taskId){
  busy('正在保存当前拼图…')
  if(!canLeaveTask()&&!scheduled)studioSync()
  await flushProject()
  busy()
  if(!canLeaveTask()&&state.images.length){notice('暂时无法返回主页','本次修改尚未保存，请检查磁盘空间后再试。');return}
 }
 await libraryPage()
}
async function libraryPage(){
 const tasks=await api.project({op:'list'})
 document.body.classList.remove('focus')
 api.editor(false)
 document.body.classList.add('atHome')
 $('#home').hidden=false
 $('#home').innerHTML='<div class="homeWrap"><div id="intro"><div class="introText"><h1>新建拼图</h1>'+
 '<p>拖入图片开始排版，或从 Photoshop 选择素材。</p><div class="line">'+
 '<button class="primary" id="homeImport">'+icon('plus')+'本地图片</button><button id="homeLayers">'+icon('layers')+'PS 图层</button><button id="homeDocs">'+icon('files')+'PS 文档</button></div></div>'+
 '<div class="demoArt"><img src="../../core/collage/demo/1.jpg"><img src="../../core/collage/demo/3.jpg"><img src="../../core/collage/demo/2.jpg"><img src="../../core/collage/demo/10.jpg"></div></div>'+
 '<div class="line recentHead"><h2>历史拼图</h2><span id="homeCount">'+tasks.length+'</span><span class="grow"></span>'+
 '<input id="findTask" type="search" placeholder="搜索拼图名称" autocomplete="off"><button id="newTask" data-action="new">'+icon('plus')+'空白画布</button><button id="testDemo" class="flat">'+icon('image')+'试用示例</button></div>'+
 '<div id="historyGrid"></div><div class="homeFoot">拼图与素材副本保存在本机 · 打开记录可以继续编辑</div></div>'
 $('#newTask').onclick=startBlank
 $('#homeImport').onclick=async()=>{
  const files=await api.select()
  if(files.length){startBlank();await addBatch(files,'file')}
 }
 $('#homeLayers').onclick=()=>{startBlank();psDialog(true)}
 $('#homeDocs').onclick=()=>{startBlank();psDialog(false)}
 $('#testDemo').onclick=()=>{startBlank();loadDemo()}
 const find=$('#findTask'),grid=$('#historyGrid')
 function display(){
  const shown=tasks.filter(t=>t.title.toLowerCase().includes(find.value.trim().toLowerCase()))
  grid.replaceChildren()
  if(!shown.length)grid.innerHTML='<div class="noTask">'+icon('image')+'<h3>'+(tasks.length?'找不到相符的拼图':'还没有历史拼图')+'</h3><p>'+(tasks.length?'换个关键词试试。':'添加照片或修改示例后，拼图会自动出现在这里。')+'</p></div>'
  for(const [i,t] of shown.entries()){
   const card=element('article','historyCard')
   card.innerHTML='<button class="openTask" title="继续编辑"><div class="cover"><img loading="lazy"><span>'+t.n+' 张'+(t.pages>1?' · '+t.pages+' 页':'')+'</span><b>继续编辑</b></div><strong>'+escapeText(t.title)+'</strong></button>'+
    '<div class="line"><small class="clip">'+(i===0&&!find.value?'最近 · ':'')+new Date(t.updated).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+'</small><span class="grow"></span>'+
    '<button class="flat renameTask" title="修改名称">改名</button><button class="flat deleteTask" title="移至回收站">'+icon('trash')+'</button></div>'
   card.querySelector('img').src=t.thumb
   card.querySelector('strong').title=t.title
   card.querySelector('.openTask').onclick=async()=>{
    busy('正在打开拼图…')
    try{
     const item=await api.project({op:'open',id:t.id})
     if(item.state.images.length===0)throw Error('记录中没有可读的图片')
     editor();replaceTask(item,t.id)
    }catch(e){notice('无法打开拼图',e.message)}finally{busy()}
   }
   card.querySelector('.renameTask').onclick=()=>{
    show('修改拼图名称','<input id="taskName" style="width:100%" maxlength="60">'+footer('保存'))
    const input=$('#taskName');input.value=t.title;input.select()
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#ok').click()}
    actions(async()=>{
     const title=input.value.trim()
     if(!title)return
     await api.project({op:'rename',id:t.id,title})
     t.title=title;if(taskId===t.id)taskName=title
     modal.close();display()
    })
   }
   card.querySelector('.deleteTask').onclick=()=>confirmAction('移至回收站','移除「'+t.title+'」及其素材副本。原文件保留。','移除',async()=>{
    try{
     await api.project({op:'delete',id:t.id})
     if(taskId===t.id)replaceTask(null)
     await libraryPage()
    }catch(e){notice('无法移除',e.message)}
   })
   grid.append(card)
  }
 }
 find.oninput=display;display()
}
$('#recent').onclick=goHome
$('#tight').onchange=e=>edit(()=>state.c.tight=e.target.checked,'',true)

async function directToPS(extra={}){
 if(!state.images.length||working)return
 if(modal.open)modal.close()
 if(isDemo()&&!taskId){demoBase='';studioSync()}
 busy('正在连接或启动 Photoshop…',null,true)
 try{
  const result=await publish('ps',100,false,{depth:Number(localStorage.getItem('ps-depth'))===16?16:8,...extra})
  if(result)reportPublish(result)
 }catch(e){notice('未完成 PS 分层传送',e.message)}
 finally{busy()}
}
$('#sendPS').onclick=()=>directToPS()
$('#psOptions').onclick=async()=>{
 show('分层到 Photoshop','<p>每张图片置入独立智能对象。默认新建文档，传送后直接在 PS 中编辑。</p><div class="choice"><button data-to="new" class="active">新建分层文档</button><button data-to="current">插入当前文档</button></div>'+
 '<p id="destination" class="note"></p><br><label>文档色深<select id="depth"><option value="8">8 位 RGB</option><option value="16">16 位 RGB</option></select></label>'+
 '<label><input id="transparent" type="checkbox">不添加背景色层</label>'+
 (media().some(m=>['图层','文档'].includes(m.source)&&!m.native)?'<p class="note">部分 PS 素材只有 8 位快照。</p>':'')+footer('分层到 PS'))
 const hint=$('#destination'),depth=$('#depth'),ok=$('#ok')
 depth.value=localStorage.getItem('ps-depth')||'8'
 let current=false,target
 async function select(v){
  current=v;target=null
  $$('[data-to]').forEach(b=>b.classList.toggle('active',(b.dataset.to==='current')===v))
  depth.disabled=current;$('#transparent').checked=current
  ok.disabled=current
  if(!v){hint.textContent=layout.w+' × '+layout.h+' px · 新建文档，无需选择保存位置。';return}
  hint.textContent='正在获取当前文档…'
  try{
   const docs=await api.list({mode:'docs'})
   if(!current||!hint.isConnected)return
   target=docs.find(d=>d.active)
   if(!target||Math.max(target.w,target.h)>30000)throw Error('请在 PS 打开边长不超过 30000 像素的普通文档。')
   hint.textContent=target.name+'　'+target.w+' × '+target.h+' px，将等比居中插入图层组。'
   ok.disabled=false
  }catch(e){if(current)hint.textContent=e.message}
 }
 $$('[data-to]').forEach(b=>b.onclick=()=>select(b.dataset.to==='current'));select(false)
 actions(()=>{
  if(!current)localStorage.setItem('ps-depth',depth.value)
  directToPS({depth:+depth.value,target:current?target:null,transparent:$('#transparent').checked})
 })
}
function savePSDDialog(){
 show('另存分层 PSD 文件','<p>仅保存文件。想直接在 Photoshop 里继续编辑，请用「分层到 PS」。</p><br>'+
 '<label>文档色深<select id="psdDepth"><option value="8">8 位 RGB</option><option value="16">16 位 RGB</option></select></label>'+
 (pageCount()>1?'<label><input id="saveAllPSD" type="checkbox" checked>保存全部 '+pageCount()+' 页</label>':'')+
 '<div class="line dialogFoot"><button id="alsoDirect">分层到 PS</button><span class="grow"></span><button id="cancel">取消</button><button class="primary" id="ok">选择保存位置</button></div>')
 $('#alsoDirect').onclick=()=>directToPS({depth:+$('#psdDepth').value})
 actions(async()=>{
  const depth=+$('#psdDepth').value,batch=$('#saveAllPSD')?.checked
  modal.close();busy('准备另存 PSD…')
  try{
   const result=await publish('psd',100,batch,{depth})
   if(result)reportPublish(result)
  }catch(e){notice('无法保存 PSD',e.message)}finally{busy()}
 })
}
draw()
libraryPage().catch(e=>{startBlank();notice('读取历史拼图失败',e.message)})
