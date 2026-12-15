'use strict'
const modal=$('#modal')
function show(title,content,width=''){
 modal.className=width
 $('#inside').innerHTML='<div class="dialogHead line"><h2 class="clip">'+escapeText(title)+'</h2><span class="grow"></span><button class="flat" id="closeModal" title="关闭">'+icon('x')+'</button></div>'+content
 $('#closeModal').onclick=()=>modal.close()
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
const footer=(yes,no='取消')=>'<div class="line dialogFoot"><button id="cancel">'+no+'</button><button id="ok" class="primary">'+yes+'</button></div>'
function actions(fn){
 $('#cancel').onclick=()=>modal.close()
 $('#ok').onclick=fn
}
function notice(title,body){
 show(title,'<p>'+escapeText(body)+'</p><div class="dialogFoot line"><button id="got" class="primary">知道了</button></div>')
 $('#got').onclick=()=>modal.close()
}
function confirmAction(title,body,yes,fn){
 show(title,'<p>'+escapeText(body)+'</p>'+footer(yes))
 actions(()=>{modal.close();fn()})
}
$('#help').onclick=()=>notice('自动排版 · 使用帮助',
 '拖入图片，或从 PS 选择文档、图层或图层组。首次添加素材会替换示例，之后可以混合追加。每个工程最多 500 张，左下可设置每页数量。\n\n在左边拖动调整顺序，在画布上拖动交换两张。双击调整单张取景。点击「换一版」会尝试其他构图。\n\n完整显示会按原图比例自动齐边。开启「画布贴合图片」可去掉整组照片外多出的留白。自由模板按手动分割线排版。\n\n在「水印」里添加文字和透明图片，整版或逐张应用。\n\n点「分层到 PS」直接新建分层文档，点右侧箭头可选当前文档。单独存盘请用「导出文件」。\n\n宽高可自由输入，留边、间距和圆角按成片像素计算。保存模板可复用布局与样式。工程自动保存在本机，退出前请确认显示已保存。右键图片可锁定排序位置。\n\nCtrl + O 导入　Ctrl + S 导出　Ctrl + Z 撤销\nTab 大图预览　Ctrl + 滚轮缩放　Delete 移除')
function saveDialog(){
 show('存为模板','<p>保存比例、尺寸、排版、水印和样式，不包含照片及单张取景。</p><br><input id="templateName" maxlength="32" placeholder="给模板起个名字">'+footer('保存'))
 const name=$('#templateName')
 name.value=(styles[state.c.style]?.[0]||'自由模板')+' · '+layout.w+' × '+layout.h
 name.select()
 name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#ok').click()}
 actions(()=>{
  if(!name.value.trim()){name.focus();return}
  const items=templates()
  items.unshift({title:name.value.trim(),cfg:state.c,perPage:state.perPage||0})
  localStorage.setItem('layout-presets',JSON.stringify(items))
  modal.close();toast('已保存到「我的模板」')
 })
}
function templates(){
 try{return JSON.parse(localStorage.getItem('layout-presets'))||[]}catch{return []}
}
function library(){
 const items=templates()
 show('我的模板','<div class="library"></div><div class="line dialogFoot"><button id="newTemplate" class="primary">保存当前排版</button></div>')
 $('#newTemplate').onclick=saveDialog
 if(!items.length)$('.library').innerHTML='<p style="padding:20px 4px">还没有模板。把常用排版存下来，下次可以直接套用。</p>'
 items.forEach((t,i)=>{
  const row=element('div','line')
  row.innerHTML='<div class="info"><span>'+escapeText(t.title)+'</span><small>'+(styles[t.cfg.style]?.[0]||'自由模板')+' · '+t.cfg.w+' × '+t.cfg.h+'</small></div><button>套用</button><button class="flat" title="删除">'+icon('trash')+'</button>'
  const [apply,del]=row.querySelectorAll('button')
  apply.onclick=()=>{modal.close();edit(()=>{state.c={...L.initial(),...t.cfg};state.perPage=t.perPage||0;page=0;state.images.forEach(im=>im.mode='inherit');zoom=1})}
  del.onclick=()=>confirmAction('删除模板','确定删除「'+t.title+'」吗？','删除',()=>{
   items.splice(i,1);localStorage.setItem('layout-presets',JSON.stringify(items));library()
  })
  $('.library').append(row)
 })
}
$('#templates').onclick=library
$('#save').onclick=saveDialog

function cropDialog(id){
 const at=state.images.findIndex(x=>x.id===id)
 if(at<0)return
 if(Math.floor(at/perPage())!==page){page=Math.floor(at/perPage());draw(true)}
 const i=state.images.findIndex(el=>el.id===id)
 if(i<0)return
 const ix=i-page*perPage(),im=media()[ix],b=layout.rects[ix],c=state.c
 const current=L.crop(im,b,c)
 if(c.faces&&im.face?.n&&!im.manual){
  if(current.sw<im.w)im.fx=current.sx/(im.w-current.sw)
  if(current.sh<im.h)im.fy=current.sy/(im.h-current.sh)
  if(current.dw<b.w||current.dh<b.h)im.mode='contain'
 }
 im.manual=true
 let drag=null,factor,p
 if(im.mode==='inherit')im.mode=c.fit
 show('调整取景 · '+im.name,
 '<div class="previewOuter"><div class="target"><img draggable="false"></div></div><div class="choice"><button id="cover">铺满裁切</button><button id="contain">完整显示</button></div>'+
 '<label>缩放<input id="enlarge" type="range" min="100" max="500" step="1"><span id="magnification"></span><button class="flat" id="centerCrop">重置</button></label>'+
 '<div class="line dialogFoot"><small class="grow">拖动图片调整位置，滚轮缩放</small><button id="cancel">取消</button><button id="ok" class="primary">应用</button></div>','crop')
 const area=$('.previewOuter'),frame=$('.target'),img=frame.querySelector('img'),range=$('#enlarge')
 img.src=im.preview
 function render(){
  factor=Math.min((area.clientWidth-24)/b.w,(area.clientHeight-24)/b.h)
  p=L.crop(im,b,c)
  frame.classList.toggle('checker',c.bg==='transparent')
  Object.assign(frame.style,{width:b.w*factor+'px',height:b.h*factor+'px',backgroundColor:c.bg,borderRadius:c.r*factor+'px'})
  placement(img,im,b,p)
  range.disabled=im.mode==='contain'
  range.value=range.disabled?100:Math.round(im.zoom*100);meter(range)
  $('#magnification').textContent=range.value+'%'
  $('#cover').classList.toggle('active',!range.disabled)
  $('#contain').classList.toggle('active',range.disabled)
 }
 frame.onpointerdown=e=>{
  if(range.disabled)return
  frame.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,px:im.fx,py:im.fy}
 }
 frame.onpointermove=e=>{
  if(!drag)return
  if(im.w>p.sw)im.fx=L.clamp(drag.px-(e.clientX-drag.x)/(factor*p.dw*(im.w/p.sw-1)),0,1)
  if(im.h>p.sh)im.fy=L.clamp(drag.py-(e.clientY-drag.y)/(factor*p.dh*(im.h/p.sh-1)),0,1)
  render()
 }
 frame.onlostpointercapture=()=>drag=null
 area.onwheel=e=>{e.preventDefault();if(!range.disabled){im.zoom=L.clamp(im.zoom+Math.sign(-e.deltaY)*.08,1,5);render()}}
 $('#cover').onclick=()=>{im.mode='cover';render()}
 $('#contain').onclick=()=>{im.mode='contain';render()}
 $('#centerCrop').onclick=()=>{Object.assign(im,L.defaults(),{mode:c.fit});render()}
 range.oninput=()=>{im.zoom=+range.value/100;render()}
 const observer=new ResizeObserver(()=>requestAnimationFrame(()=>{if(frame.isConnected)render()}))
 observer.observe(area)
 modal.addEventListener('close',()=>observer.disconnect(),{once:true})
 render()
 actions(()=>{
  const {fx,fy,zoom,mode}=im
  modal.close()
  edit(()=>state.images[i]={...state.images[i],id,fx,fy,zoom,mode,manual:true})
 })
}

async function psDialog(layers){
 show(layers?'从 Photoshop 添加图层':'从 Photoshop 添加文档',
 '<div class="line"><label class="grow" id="docLabel" '+(layers?'':'hidden')+'><select style="width:0" id="docSelect"></select></label><button id="refresh" class="flat">'+icon('reset')+'刷新</button></div>'+
 '<input style="margin:12px 0 8px" placeholder="按名称查找" id="search"><div class="line"><button class="flat" id="all">全选</button><button class="flat" id="none">清空</button>'+(layers?'<button class="flat" id="visible">可见图层</button>':'')+'<span class="grow"></span><small id="selectedCount"></small></div>'+
 '<div id="psList"></div>'+
 (layers?'<label>取图方式<select id="psMode"><option value="isolated">仅此层 / 组</option><option value="through">合成至此层</option></select></label><label><input type="checkbox" id="trim" checked>裁去透明留边</label><p class="note" style="margin-top:9px">调整层和剪贴图层建议使用「合成至此层」，保留它下方的可见内容。</p>':'<p class="note">读取所选文档当前可见的合成画面，包括尚未保存的修改。</p>')+footer('添加到画布'),'wide')
 const panel=$('#psList'),docField=$('#docSelect'),ok=$('#ok'),search=$('#search')
 let rows=[],picks=new Set(),loading=false,ticket=0,error=''
 if(layers)$('#psMode').onchange=()=>$('#trim').disabled=$('#psMode').value!=='isolated'
 function matches(){return rows.filter(r=>r.name.toLowerCase().includes(search.value.toLowerCase()))}
 function counts(){
  if(!panel.isConnected)return
  $('#selectedCount').textContent='已选 '+picks.size+' / '+rows.length
  ok.disabled=loading||!picks.size
 }
 function refresh(){
  if(!panel.isConnected)return
  panel.replaceChildren()
  counts()
  const shown=matches()
  if(loading||error||!shown.length){
   panel.textContent=loading?'正在读取 Photoshop…':error||'没有匹配的项目'
   return
  }
  for(const row of shown){
   const line=element('label','')
   if(layers)line.style.paddingLeft=9+Math.min(8,row.depth)*16+'px'
   line.title=row.name
   line.innerHTML='<input type="checkbox">'+(layers?icon(row.group?'folder':'image'):'')+'<span class="clip">'+escapeText(row.name)+'</span><small>'+(row.active?'当前  ':'')+(layers?(!row.visible?'隐藏':''):row.w+' × '+row.h)+'</small>'
   const box=line.querySelector('input')
   box.checked=picks.has(row.id)
   box.onchange=()=>{box.checked?picks.add(row.id):picks.delete(row.id);counts()}
   panel.append(line)
  }
 }
 async function query(reload){
  const no=++ticket
  loading=true;error='';rows=[];picks.clear();search.value='';refresh()
  try{
   if(reload){
    const docs=await api.list({mode:'docs'})
    if(no!==ticket||!panel.isConnected)return
    if(!layers)rows=docs
    else{
     docField.replaceChildren()
     for(const doc of docs)docField.add(new Option(doc.name,doc.id,false,doc.active))
    }
   }
   if(layers)rows=await api.list({mode:'layers',doc:Number(docField.value)})
   if(no!==ticket)return
   picks=new Set(rows.filter(r=>r.active).map(r=>r.id))
  }catch(e){error=e.message}
  finally{if(no===ticket){loading=false;refresh()}}
 }
 docField.onchange=()=>query(false)
 $('#refresh').onclick=()=>{if(!loading)query(true)}
 search.oninput=refresh
 $('#all').onclick=()=>{matches().forEach(r=>picks.add(r.id));refresh()}
 $('#none').onclick=()=>{picks.clear();refresh()}
 if(layers)$('#visible').onclick=()=>{picks=new Set(matches().filter(r=>r.visible&&!r.group).map(r=>r.id));refresh()}
 actions(()=>{
  const list=rows.filter(r=>picks.has(r.id)).map(r=>layers?
   {mode:$('#psMode').value,doc:+docField.value,layer:r.id,trim:$('#trim').checked,name:r.name}:
   {mode:'merged',doc:r.id,name:r.name})
  modal.close()
  addBatch(list,'capture')
 })
 await query(true)
}
$('#docs').onclick=()=>psDialog(false)
$('#layers').onclick=()=>psDialog(true)

api.progress((i,n,d)=>d?busy('第 '+d.page+' / '+d.total+' 页　'+(d.ps?'分层置入 PS':'导出')+'  '+i+' / '+n,(d.page-1+i/n)/d.total,true):busy(i===n?'正在写入图片…':'正在渲染原图  '+(i+1)+' / '+n,(i+.3)/(n+1)))
function exportDialog(){
 const t=layout,items=media(),c=state.c
 const summary=document.createElement('canvas')
 const s=220/Math.max(t.w,t.h)
 summary.width=t.w*s;summary.height=t.h*s
 const ctx=summary.getContext('2d')
 ctx.scale(s,s)
 if(c.bg!=='transparent'){ctx.fillStyle=c.bg;ctx.fillRect(0,0,t.w,t.h)}
 let enlarged=0
 t.rects.forEach((b,i)=>{
  const m=items[i],p=L.crop(m,b,c)
  if(p.scale>1.01)enlarged++
  const img=$('#paper').children[i].querySelector('img')
  if(!img.naturalWidth)return
  const u=img.naturalWidth/m.w,v=img.naturalHeight/m.h
  ctx.save();ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,c.r);ctx.clip()
  ctx.drawImage(img,p.sx*u,p.sy*v,p.sw*u,p.sh*v,b.x+p.dx,b.y+p.dy,p.dw,p.dh);ctx.restore()
 })
 Watermarks.draw(ctx,c,items,t)
 show('导出文件','<div class="summary"><img src="'+summary.toDataURL()+'"><div><strong>'+t.w+' × '+t.h+' px</strong><small>'+items.length+' 张素材　·　8 位 sRGB</small></div></div>'+
 '<h2>文件格式</h2><div id="formats"><button data-ext="png">PNG　无损</button><button data-ext="tif">TIFF　无损</button><button data-ext="jpg">JPEG　压缩</button><button data-ext="webp">WebP　压缩</button></div>'+
 '<label style="margin-bottom:12px" id="qLabel">质量<input type="range" min="1" max="100" id="quality" value="92"><span id="qNumber"></span></label><p id="formatTip" class="note"></p>'+
 (enlarged?'<p class="note" style="color:#ffc57e;margin-top:8px">'+enlarged+' 张素材会放大，减小画布尺寸可避免细节变软。</p>':'')+
 (t.gap!==c.gap||t.pad!==c.pad?'<p class="note">受画布尺寸限制，实际间距 '+t.gap+' px，留边 '+t.pad+' px。</p>':'')+footer('选择保存位置'))
 if(pageCount()>1)$('.dialogFoot').insertAdjacentHTML('beforebegin','<label style="margin-top:12px"><input type="checkbox" id="batch" checked>导出全部 '+pageCount()+' 页，按页码命名</label>')
 $('.dialogFoot').insertAdjacentHTML('beforebegin','<div class="line saveChoices"><button id="quickPS">'+icon('layers')+'直接分层到 PS</button><button id="savePSD">'+icon('files')+'另存 PSD 文件</button></div>')
 $('#quickPS').onclick=()=>directToPS()
 $('#savePSD').onclick=savePSDDialog
 let format='png'
 const quality=$('#quality')
 quality.oninput=()=>{$('#qNumber').textContent=quality.value+'%';meter(quality)}
 quality.oninput()
 function change(ext){
  format=ext
  $$('[data-ext]').forEach(b=>b.classList.toggle('active',b.dataset.ext===ext))
  $('#qLabel').hidden=ext==='png'||ext==='tif'
  $('#formatTip').textContent=({png:'无损编码，支持透明背景。',tif:'LZW 无损压缩，支持透明背景，导出为合并图像。',jpg:'有损压缩，透明区域将以白色填充。',webp:'有损压缩，支持透明背景。'})[ext]
 }
 $$('[data-ext]').forEach(btn=>btn.onclick=()=>change(btn.dataset.ext))
 change('png')
 actions(async()=>{
  modal.close()
  busy('选择保存位置…')
  try{
   if(pageCount()>1&&$('#batch')?.checked){
    const job=await publish(format,+quality.value,true)
    if(job)reportPublish(job)
    return
   }
   await flushProject()
   const res=await api.export({config:c,images:chunk(),format,quality:+quality.value})
   if(!res)return
   saved=snapshot();api.dirty(!isDemo()&&savedKey!==taskId+' '+page+' '+snapshot())
   show('导出完成','<p>'+res.width+' × '+res.height+' px　·　'+format.toUpperCase()+'　·　'+(res.bytes/1048576).toFixed(2)+' MB</p><br><p>'+escapeText(res.file)+'</p>'+footer('打开所在文件夹','完成'))
   actions(()=>{modal.close();api.reveal()})
  }catch(e){notice('未能导出图片',e.message)}
  finally{busy()}
 })
}
$('#export').onclick=exportDialog
