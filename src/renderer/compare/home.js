'use strict'
function createCompareLibrary(){
 const page=$('library'),grid=$('taskGrid'),msg=$('libraryMsg'),note=$('saveNote')
 const main=document.querySelector('main'),aside=document.querySelector('aside')
 const layouts={wipe:'滑动对比',feather:'羽化对比',pair:'并排对比',grid:'多图同屏'}
 const tables=['cards','drafts','images']
 const fields=[...main.querySelectorAll('input[id],select[id]')].filter(el=>el.type!=='file')
 const values=()=>Object.fromEntries(fields.map(el=>[el.id,el.type==='checkbox'?el.checked:el.value]))
 const blank={state:{...S,demo:false},profiles:structuredClone(profiles),values:values()}
 let dbPromise,current=null,items=[],serial=Promise.resolve(),timer,busy=false,editing
 const visible=()=>!page.hidden
 function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const q=indexedDB.open('OrangeCompareTasks',1)
   q.onupgradeneeded=()=>{for(const name of tables)q.result.createObjectStore(name)}
   q.onsuccess=()=>resolve(q.result)
   q.onerror=()=>{dbPromise=null;reject(q.error)}
  })
  return dbPromise
 }
 async function run(names,mode,fn){
  const storage=await db()
  return new Promise((resolve,reject)=>{
   const tx=storage.transaction(names,mode)
   tx.onabort=()=>reject(tx.error||Error('本机存储已中断'))
   try{
    const q=fn(...names.map(k=>tx.objectStore(k)))
    tx.oncomplete=()=>resolve(q?.result)
   }catch(e){tx.abort();reject(e)}
  })
 }
 const read=(store,key)=>run([store],'readonly',s=>key==null?s.getAll():s.get(key))
 function report(text,error=false){
  note.textContent=text;note.classList.toggle('problem',error)
 }
 function cover(pic){
  const img=pic.proxy||pic.im,k=Math.min(1,480/Math.max(pic.w,pic.h))
  const c=canvas(Math.max(1,Math.round(pic.w*k)),Math.max(1,Math.round(pic.h*k)))
  const g=c.getContext('2d')
  g.imageSmoothingQuality='high'
  g.drawImage(img,0,0,c.width,c.height)
  return c.toDataURL('image/webp',.82)
 }
 const canSave=()=>!visible()&&!S.demo&&S.pics.some(Boolean)
 function snapshot(task){
  const files=new Map()
  function asset(pic){
   if(!pic)return null
   if(pic.task!==task.id){pic.task=task.id;pic.assetKey=crypto.randomUUID()}
   files.set(pic.assetKey,pic.file)
   return {key:pic.assetKey,name:pic.name,match:pic.match,guard:pic.guard}
  }
  const {pics,versions,logo,drag,playing,drawBox,...state}=S
  const draft=structuredClone({state,source:asset(pics[0]),versions:versions.map(asset),active:versions.indexOf(pics[1]),
   logo:asset(logo),profiles,values:values(),preview:hasPreview,scroll:aside.scrollTop,strip:$('areas').scrollLeft})
  const pic=pics[1]||pics[0]
  if(pic.assetKey!==task.coverKey){task.image=cover(pic);task.coverKey=pic.assetKey}
  const card={id:task.id,name:task.name,updated:Date.now(),layout:S.layout,mode:S.mode,count:allPics().length,
   names:allPics().map(p=>p.name),image:task.image,keys:[...files.keys()]}
  return {card,draft,files}
 }
 async function save(){
  clearTimeout(timer)
  if(!canSave())return serial
  const pic=S.pics[0]||S.pics[1]
  current??={id:crypto.randomUUID(),name:pic.name.replace(/\.[^.]+$/,'').trim()||'未命名对比',keys:[]}
  const task=current,{card,draft,files}=snapshot(task)
  $('taskName').textContent=task.name
  report('正在保存…')
  const pending=serial.then(async()=>{
   const fresh=new Map()

   for(const [key,file] of files){
    if(task.keys.includes(key))continue
    if(!file)throw Error('缺少素材')
    fresh.set(key,new Blob([await file.arrayBuffer()],{type:file.type}))
   }
   await run(tables,'readwrite',(cards,drafts,images)=>{
    for(const [key,blob] of fresh)images.put(blob,key)
    for(const key of task.keys)if(!files.has(key))images.delete(key)
    drafts.put(draft,task.id);cards.put(card,task.id)
   })
   task.keys=card.keys
  })
  serial=pending.catch(()=>{})
  try{await pending;if(task===current)report('已保存到本机')}
  catch(e){
   const err=e.name==='QuotaExceededError'?'本机存储空间不足，请清理空间后重试。':'未能保存本机任务，请检查素材和磁盘空间后重试。'
   report('未保存',true);throw Error(err)
  }
 }
 function schedule(){
  clearTimeout(timer)
  if(!canSave()||busy)return
  timer=setTimeout(()=>{
   if(loading||worker||S.drag||running)return schedule()
   save().catch(fail)
  },1000)
 }
 function loadEditor(data,pics,versions,logo,record){
  const old=allPics().concat(S.logo)
  pause()
  if(worker){worker.terminate();worker=null}
  clearDetails()
  Object.assign(profiles,structuredClone(data.profiles))
  for(const el of fields){
   if(!Object.hasOwn(data.values,el.id))continue
   if(el.type==='checkbox')el.checked=data.values[el.id]
   else el.value=data.values[el.id]
   if(el.type==='range')fill(el)
  }
  Object.assign(S,{global:false},data.state,{pics,versions,logo,playing:false,drawBox:false,drag:null})
  hasPreview=!!data.preview
  current=record
  $('taskName').textContent=record?.name||''
  report(record?'已保存到本机':'')
  for(const id of ['layout','mode','waterType']){
   for(const btn of $(id).children)btn.classList.toggle('on',S[id]===btn.dataset.id)
  }
  applyProfile()
  $('logo').replaceChildren()
  $('logo').title=logo?'点击更换 · '+logo.name:'上传透明 Logo'
  if(logo)$('logo').append(miniature(logo))
  else $('logo').innerHTML=icon('upload')+'上传透明 Logo'
  $('rect').hidden=true
  page.hidden=true;document.body.classList.remove('library')
  resetPictures(!!record)
  aside.scrollTop=data.scroll||0;$('areas').scrollLeft=data.strip||0
  for(const pic of old)free(pic)
 }
 function fresh(){
  loadEditor(structuredClone(blank),[null,null],[],null,null)
 }
 async function resume(card){
  const data=await read('drafts',card.id)
  if(!data||!Array.isArray(data.versions))throw Error('没有找到这条任务的编辑记录。')
  const loaded=[]
  async function unpack(meta){
   if(!meta)return null
   const blob=await read('images',meta.key)
   if(!blob)throw Error('任务缺少素材，暂时无法打开。')
   const pic=await decode(new File([blob],meta.name,{type:blob.type}))
   loaded.push(pic)
   return Object.assign(pic,{task:card.id,assetKey:meta.key,match:meta.match,guard:meta.guard})
  }
  try{
   const source=await unpack(data.source),versions=[]
   for(const item of data.versions){
    const pic=await unpack(item)
    if(pic.match&&source)pic.match.source=source.id
    versions.push(pic)
   }
   const logo=await unpack(data.logo)
   await compareCard.protect(loaded.map(p=>p.guard).filter(Boolean))
   loadEditor(data,[source,versions[data.active]||null],versions,logo,{id:card.id,name:card.name,keys:card.keys})
  }catch(e){for(const p of loaded)free(p);throw e}
 }
 async function job(fn){
  if(busy||running||loading||worker||S.drag)return
  busy=true;clearTimeout(timer);$('card').inert=true
  try{await fn()}
  catch(e){fail(e)}
  finally{busy=false;$('card').inert=false}
 }
 async function enter(){
  if(!visible()){
   pause(hasPreview)
   await save()
  }
  let error=''
  try{items=await read('cards');items.sort((a,b)=>b.updated-a.updated)}
  catch(e){
   if(!visible())throw Error('无法读取本机记录，请重试。')
   items=[];error='暂时无法读取本机记录，仍可新建对比。'
  }
  clearTimeout(timer)
  for(const pic of allPics().concat(S.logo))free(pic)
  S.pics=[null,null];S.versions=[];S.logo=null;S.areas=[];S.demo=false
  current=null;clearDetails();syncProject()
  ctx.waterLayer=ctx.band=null
  view.width=view.height=1
  $('before').replaceChildren();$('after').replaceChildren();$('versions').replaceChildren()
  $('areas').replaceChildren();$('logo').replaceChildren()
  $('before').title=$('after').title=$('logo').title=''
  $('taskName').textContent='';report('')
  $('findTask').value=''
  page.hidden=false;document.body.classList.add('library')
  render();page.scrollTop=0
  if(error)msg.textContent=error
 }
 async function example(){
  const pics=await Promise.all([loadPic(sampleSVG(false),'示例-修前'),loadPic(sampleSVG(true),'示例-修后')])
  const data=structuredClone(blank)
  data.state.demo=true
  loadEditor(data,pics,[pics[1]],null,null)
 }
 function stampTime(time){
  const d=new Date(time),now=new Date()
  const pad=n=>String(n).padStart(2,'0')
  const day=d.toDateString()===now.toDateString()?'今天':(d.getFullYear()===now.getFullYear()?'':d.getFullYear()+'/')+pad(d.getMonth()+1)+'/'+pad(d.getDate())
  return day+' '+pad(d.getHours())+':'+pad(d.getMinutes())
 }
 function edit(card,remove){
  editing={card,remove}
  $('taskTitle').textContent=remove?'删除本机任务？':'重命名任务'
  $('taskHelp').textContent=remove?'将移除「'+card.name+'」的编辑记录和本机素材副本。原文件和已导出的图片、视频都会保留。':'名称仅用于最近任务，原文件名保持不变。'
  const field=$('renameText')
  field.hidden=remove;field.value=card.name
  $('taskConfirm').classList.toggle('danger',remove)
  $('taskConfirm').textContent=remove?'删除任务':'保存'
  $('taskDialog').showModal()
  if(!remove){field.focus();field.select()}
 }
 function tile(card){
  const node=document.createElement('div')
  node.className='taskEntry'
  node.innerHTML='<button class="taskOpen"><span class="taskCover"><img alt="" loading="lazy"><img alt="" loading="lazy"><i>上次编辑</i><em></em></span><span class="taskCaption"><b></b><small><span></span><time></time></small></span></button>'+
   '<div class="taskTools"><button class="taskRename" title="重命名">'+icon('edit')+'</button><button class="taskRemove" title="删除任务">'+icon('remove')+'</button></div>'
  for(const img of node.querySelectorAll('img'))img.src=card.image
  node.querySelector('i').hidden=card!==items[0]
  node.querySelector('em').textContent=card.count+' 张素材'
  node.querySelector('b').textContent=card.name
  node.querySelector('small span').textContent=layouts[card.layout]+' · '+(card.mode==='image'?'图片':'视频')
  node.querySelector('time').textContent=stampTime(card.updated)
  const open=node.querySelector('.taskOpen')
  open.title=card.name
  open.onclick=()=>job(()=>resume(card))
  for(const button of node.querySelectorAll('.taskTools button')){
   button.setAttribute('aria-label',button.title+' '+card.name)
   button.onclick=()=>edit(card,button.classList.contains('taskRemove'))
  }
  return node
 }
 function render(){
  const q=$('findTask').value.trim().toLowerCase()
  const matches=items.filter(c=>[c.name,...c.names].some(n=>n.toLowerCase().includes(q)))
  grid.replaceChildren($('startNew'),...matches.map(tile))
  $('recentHint').textContent=items.length?items.length+' 个本机任务 · 点击继续编辑':'自动保存在本机，随时回来继续编辑'
  msg.textContent=q&&!matches.length?'没有匹配的任务':!items.length?'可以直接把对比照片拖到这里。':''
 }
 $('taskCancel').onclick=()=>$('taskDialog').close()
 $('taskForm').onsubmit=e=>{
  e.preventDefault()
  const {card,remove}=editing,name=$('renameText').value.trim()
  if(!remove&&!name)return $('renameText').focus()
  $('taskDialog').close()
  job(async()=>{
   if(remove){
    await run(tables,'readwrite',(cards,drafts,images)=>{
     cards.delete(card.id);drafts.delete(card.id)
     for(const key of card.keys)images.delete(key)
    })
    items=items.filter(row=>row!==card)
   }else{
    await run(['cards'],'readwrite',cards=>cards.put({...card,name},card.id))
    card.name=name
   }
   editing=null;render()
  })
 }
 $('findTask').oninput=render
 $('toLibrary').onclick=()=>job(enter)
 $('startNew').onclick=()=>job(fresh)
 $('seeExample').onclick=()=>job(example)
 for(const event of ['click','input','change','pointerup','wheel'])main.addEventListener(event,schedule)
 return {
  start:()=>job(enter),visible,schedule,save,
  get busy(){return busy},
  newFromDrop(){if(visible())fresh()},
  async detach(){
   if(canSave())await save()
   current=null;report('');$('taskName').textContent=''
  },
  hide(){if(!visible()){pause(hasPreview);if(!loading&&!worker&&!busy)save().catch(fail)}}
 }
}
