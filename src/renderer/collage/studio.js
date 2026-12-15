'use strict'
let demoBase='',taskId='',taskName='',savedKey='',lastSent='',revision=0,scheduled,jobQueue=Promise.resolve()
const pages=()=>Array.from({length:pageCount()},(_,i)=>chunk(i))
function changePage(p){
 page=L.clamp(p,0,pageCount()-1);zoom=1;selected=''
 draw(true)
 const entry=$('#list').children[page*perPage()]
 if(entry)entry.scrollIntoView({block:'nearest'})
}
$('#prevPage').onclick=()=>changePage(page-1)
$('#nextPage').onclick=()=>changePage(page+1)
$('#perPage').onchange=e=>{
 const n=e.target.value===''?0:L.clamp(Math.round(Number(e.target.value)),1,80)
 edit(()=>{page=0;state.perPage=n;selected=''})
}
$('#protect').onchange=e=>edit(()=>{state.c.faces=e.target.checked},'',true)
function pinMenu(m){
 if(!m)return
 show('单张图片','<p>'+escapeText(assets.get(m.id).name)+'</p><div class="choice"><button id="lockPic">'+(m.fixed?'解除位置锁定':'锁定排序位置')+'</button><button id="autoFace">恢复自动取景</button></div><p class="note">锁定后，排序、打乱与换位会保留这张图的序号。更换版式仍会调整格子尺寸。</p>')
 $('#lockPic').onclick=()=>{modal.close();edit(()=>m.fixed=!m.fixed)}
 $('#autoFace').onclick=()=>{modal.close();edit(()=>Object.assign(m,L.defaults(),{manual:false}))}
}
function studioSync(){
 const n=state.images.length,c=state.c,custom=c.style==='custom'
 $('#pageNumber').textContent=(page+1)+' / '+pageCount()
 $('#prevPage').disabled=page<=0;$('#nextPage').disabled=page>=pageCount()-1
 const size=$('#perPage')
 size.value=custom?perPage():state.perPage||''
 size.disabled=custom
 size.title=custom?'自由模板每页张数等于格子数量':'每页 1 到 80 张，留空自动'
 $('#sendPS').disabled=$('#psOptions').disabled=!n;
 $('#tight').checked=!!c.tight
 $('#tightLine').hidden=c.fit!=='contain'||['custom','strip'].includes(c.style)
 $('#customHint').hidden=c.fit!=='contain'||!custom
 $('#fitStatus').textContent=c.tight?'随图调整比例':'自动齐边'
 $('#variations').disabled=chunk().length<2
 $('#protect').checked=!!c.faces
 const faces=media().reduce((s,m)=>s+(m.face?.n||0),0)
 $('#faceLabel').title=media().some(m=>m.face?.error)?'本地人脸模型未加载':'本页检测到 '+faces+' 张脸。手动取景优先。'
 $('#customLayout').classList.toggle('active',custom)
 $('#customLayout').lastChild.textContent=custom?'自由模板 · '+c.tiles.length+' 格 · 编辑':'编辑分割线与格子'
 $$('.entry').forEach((el,i)=>el.classList.toggle('here',pageCount()>1&&Math.floor(i/perPage())===page))
 if(!n||isDemo()&&!taskId&&snapshot()===demoBase){
  $('#saveState').textContent=isDemo()?'示例素材':''
  api.dirty(false);return
 }
 if(!taskId){taskId=crypto.randomUUID();taskName=(isDemo()?'示例试排':assets.get(state.images[0].id).name.replace(/\.[^.]+$/,''))+' · '+state.images.length+' 张'}
 const key=taskId+' '+page+' '+snapshot()
 if(key===savedKey&&(!lastSent||lastSent===key)){$('#saveState').textContent='已保存';api.dirty(false);return}
 if(key===lastSent)return
 lastSent=key
 const id=taskId,title=taskName,k=++revision,data={id,title,page,state:structuredClone(state)}
 $('#saveState').textContent='保存中…';api.dirty(true)
 if(scheduled)clearTimeout(scheduled.timer)
 const pictures=media(),geometry=layout
 const commit=()=>{
  scheduled=null
  jobQueue=jobQueue.then(async()=>{data.cover=await makeCover(pictures,geometry,data.state.c);return api.saveProject(data)}).then(()=>{
   if(taskId!==id||k!==revision)return
   savedKey=key;$('#saveState').textContent='已保存';api.dirty(false)
  }).catch(e=>{
   if(taskId!==id||k!==revision)return
   lastSent='';$('#saveState').textContent='保存失败';api.dirty(true);toast('工程保存失败 · '+e.message,5000)
  })
 }
 scheduled={timer:setTimeout(commit,300),commit}
}
async function flushProject(){
 if(scheduled){clearTimeout(scheduled.timer);scheduled.commit()}
 await jobQueue
}
api.blocked(()=>toast('请等保存或导出结束再关闭。'))
function replaceTask(item,id){
 if(scheduled)clearTimeout(scheduled.timer)
 scheduled=null;revision++;taskId=id||'';taskName=item?.title||'';savedKey='';lastSent=''
 historyBack=[];historyNext=[];selected='';zoom=1;page=item?.page||0
 state=item?.state||{c:L.initial(),images:[]}
 for(const entry of item?.entries||[]){assets.set(entry.id,entry);seq=Math.max(seq,entry.order+1)}
 if(item)savedKey=taskId+' '+page+' '+snapshot()
 cleanup();draw()
}

async function publish(format,quality,batch,extra={}){
 await flushProject()
 return api.publish({format,quality,pages:batch?pages():[chunk()],config:state.c,...extra})
}
function reportPublish(result){
 if(result.file){
  show(result.stopped?'已停止':'导出完成','<p>已保存 '+result.count+' 页</p><p>'+escapeText(result.file)+'</p>'+footer('查看文件','完成'))
  actions(()=>{modal.close();api.reveal()})
 }else if(result.stopped)toast('已停止传送')
 else toast(result.front===false?'已生成分层文档，请切换至 Photoshop 查看。':'已在 Photoshop 中打开分层排版。',4500)
}
