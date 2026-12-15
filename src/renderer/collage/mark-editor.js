'use strict'
$('#water').onclick=waterEditor
async function waterEditor(){
 const wm=Watermarks
 const origin=structuredClone(state.c.marks||wm.defaults())
 let marks=structuredClone(origin),kind=marks.image.on&&!marks.text.on?'image':'text'
 let pristine=!state.c.marks,drag=null,frame=0,alive=true,hold=false,logoBusy=false
 const c=structuredClone(state.c),t=layout,items=media()
 const photos=items.map((m,i)=>$('#paper').children[i].querySelector('img'))
 const base=element('canvas','')
 paintSheet(base,{...c,marks:null},items,t,1920,photos)
 show('水印与透明图',
 '<div class="wmBody"><div class="wmLeft"><div id="wmZone"><canvas id="wmPreview"></canvas></div>'+
 '<div class="line wmTools"><button class="flat" id="wmCompare">'+icon('image')+'按住看原图</button><span class="grow"></span><small id="wmCount"></small></div>'+
 '<p id="wmFeedback">在预览上拖动可调整位置。</p></div>'+
 '<div class="wmSide"><div class="wmSeg wmTabs"><button data-kind="text">文字水印<i></i></button><button data-kind="image">图片水印<i></i></button></div>'+
 '<div id="wmSettings"></div></div></div>'+
 '<div class="line dialogFoot wmFoot"><button id="wmClear" class="flat">'+icon('trash')+'移除全部</button><button id="wmPrevious" class="flat" title="套用上次应用的整套水印参数">套用上次</button><span class="grow"></span><button id="cancel">取消</button><button class="primary" id="ok">应用水印</button></div>','wmDialog')
 const zone=$('#wmZone'),view=$('#wmPreview'),fields=$('#wmSettings'),feedback=$('#wmFeedback')
 const cur=()=>marks[kind]
 const anchors=['左上','上中','右上','左中','居中','右中','左下','下中','右下']
 const fontNames={'Microsoft YaHei':'微软雅黑',SimSun:'宋体',KaiTi:'楷体',SimHei:'黑体',FangSong:'仿宋','Segoe UI':'Segoe UI',Georgia:'Georgia','Times New Roman':'Times New Roman',Arial:'Arial'}
 function labels(){
  const m=cur()
  $$('.wmTabs button').forEach(b=>{
   b.classList.toggle('selected',b.dataset.kind===kind)
   b.classList.toggle('lit',wm.enabled(marks[b.dataset.kind]))
  })
  const n=wm.active({marks}).length
  $('#wmCount').textContent=n+' 层水印 · '+items.length+' 张图片'
  $('#ok').textContent=n?'应用水印':'关闭水印'
  const single=m.pattern==='single',tile=m.pattern==='tile'
  for(const e of $$('[data-wmkey]'))e.classList.toggle('active',m[e.dataset.wmkey]===e.dataset.val)
  for(const el of $$('.wmAnchor'))el.classList.toggle('active',Math.abs(m.x-el.dataset.x)<.001&&Math.abs(m.y-el.dataset.y)<.001)
  $('#wmAnchorBlock').hidden=!single
  $('#wmTileBlock').hidden=!tile
  $('#wmSizeRow').hidden=$('#wmAngleRow').hidden=m.pattern==='full'
  $('#wmCenter').hidden=m.pattern==='full'
  $('#wmState').checked=m.on
  $('#wmStyle').classList.toggle('muted',!m.on)
  $('#wmPrevious').disabled=!localStorage.getItem('last-watermarks')
 }
 function hint(message,err=false){
  feedback.textContent=message;feedback.classList.toggle('warn',err)
 }
 function message(){
  const m=cur()
  view.style.cursor=m.on&&m.pattern!=='full'?'':'default'
  if(!m.on)return hint('这一层已关闭。打开开关即可预览。')
  if(kind==='image'&&!m.asset)return hint('选择或拖入透明 PNG、WebP，也支持 TIFF 和 JPEG。')
  if(kind==='text'&&!m.text.trim())return hint('输入水印文字，最多 5 行。')
  if(m.pattern==='full')return hint('整幅贴合会将图片缩放到区域的宽高，适合透明边框或蒙版。')
  hint(m.scope==='photo'?'在任意照片上拖动，其他照片会同步相对位置。':'在画布上拖动水印。整张画布模式包含照片之间的留白。')
 }
 function preview(){
  if(!alive)return
  const s=Math.max(.0001,Math.min((zone.clientWidth-32)/t.w,(zone.clientHeight-32)/t.h))
  view.style.width=t.w*s+'px';view.style.height=t.h*s+'px'
  const factor=Math.min(s*devicePixelRatio,1850/Math.max(t.w,t.h))
  view.width=Math.max(1,Math.round(factor*t.w));view.height=Math.max(1,Math.round(factor*t.h))
  const ctx=view.getContext('2d')
  ctx.scale(view.width/t.w,view.height/t.h)
  ctx.drawImage(base,0,0,t.w,t.h)
  view.classList.toggle('checker',c.bg==='transparent')
  if(!hold)wm.draw(ctx,{...c,marks},items,t,photos)
 }
 function repaint(){
  cancelAnimationFrame(frame);frame=requestAnimationFrame(preview)
 }
 function changed(turnOn=true){
  pristine=false
  if(turnOn)cur().on=true
  labels();message();repaint()
 }

 function group(key,options){
  return '<div class="wmSeg">'+options.map(([v,title])=>'<button data-wmkey="'+key+'" data-val="'+v+'">'+title+'</button>').join('')+'</div>'
 }
 function range(key,title,min,max,suffix='%'){
  const m=cur(),id='wm'+key[0].toUpperCase()+key.slice(1)
  return '<div class="line wmRange" id="'+id+'Row"><label for="'+id+'">'+title+'</label><input id="'+id+'" type="range" data-slider="'+key+'" min="'+min+'" max="'+max+'" value="'+m[key]+'"><label class="wmValue"><input aria-label="'+title+'" data-num="'+key+'" type="number" min="'+min+'" max="'+max+'" value="'+m[key]+'">'+suffix+'</label></div>'
 }
 function check(key,label){
  return '<label><input type="checkbox" data-check="'+key+'" '+(cur()[key]?'checked':'')+'>'+label+'</label>'
 }
 function render(){
  const m=cur(),isText=kind==='text'
  fields.innerHTML='<div class="line wmSwitch"><label><input type="checkbox" id="wmState">启用'+(isText?'文字':'图片')+'水印</label><span class="grow"></span><button class="flat" id="wmReset">'+icon('reset')+'重置本层</button></div>'+
   (isText?'<textarea id="wmText" maxlength="200" rows="2" spellcheck="false" placeholder="输入签名、版权信息或选片提示，最多 5 行"></textarea>'+
    '<div class="line wmFont"><select aria-label="字体" id="wmFont">'+Object.entries(fontNames).map(([font,title])=>'<option value="'+font+'">'+title+'</option>').join('')+'</select>'+
    '<input id="wmColor" type="color" aria-label="自定义文字颜色" title="自定义文字颜色" value="'+m.color+'"><button class="wmWhite" title="白字"></button><button class="wmBlack" title="黑字"></button></div>'+
    '<div class="line wmChecks">'+check('bold','加粗')+check('outline','描边')+check('shadow','阴影')+'</div>':
    '<button id="wmUpload">'+(m.asset?'<img class="checker" alt=""><div class="info"><span>'+escapeText(m.name)+'</span><small>点击或拖入图片替换</small></div>':icon('plus')+'上传或拖入透明图片')+'</button><small id="wmUploadNote"></small>')+
   '<div id="wmStyle"><div class="wmCaption">作用范围</div>'+group('scope',[['sheet','整张画布'],['photo','每张照片']])+
   '<div class="wmCaption">排列方式</div>'+group('pattern',isText?[['single','单个放置'],['tile','重复平铺']]:[['single','单个'],['tile','平铺'],['full','整幅贴合']])+
   '<div id="wmRanges">'+range('opacity','不透明度',1,100)+range('size','大小',2,100)+range('angle','角度',-180,180,'°')+
   '<div id="wmTileBlock">'+range('density','密度',1,100)+'<div class="line wmChecks">'+check('stagger','交错排列')+'</div></div>'+
   '<div id="wmAnchorBlock"><div class="line wmAnchorPanel"><span>对齐</span><div id="wmAnchors">'+anchors.map((a,i)=>'<button class="wmAnchor" data-x="'+i%3/2+'" data-y="'+Math.floor(i/3)/2+'" aria-label="'+a+'" title="'+a+'"><i></i></button>').join('')+'</div><div class="grow"><small>九宫格定位</small><br><small>也可直接拖动</small></div></div>'+range('pad','边距',0,30)+'</div>'+
   (isText?range('spacing','字距',-5,60,''):'')+'</div></div>'+
   '<button id="wmCenter" class="flat">位置回到中心</button>'
  if(isText){
   const txt=$('#wmText'),font=$('#wmFont'),color=$('#wmColor')
   txt.value=m.text;font.value=m.font
   txt.oninput=()=>{m.text=txt.value.split('\n').slice(0,5).join('\n');if(m.text!==txt.value)txt.value=m.text;changed()}
   font.onchange=()=>{m.font=font.value;changed()}
   color.oninput=()=>{m.color=color.value;changed()}
   $('.wmWhite').onclick=()=>{color.value='#ffffff';color.oninput()}
   $('.wmBlack').onclick=()=>{color.value='#111111';color.oninput()}
  }else{
   const up=$('#wmUpload')
   if(m.asset){
    const img=up.querySelector('img')
    wm.load(m.asset).then(logo=>{img.src=logo.src;repaint()}).catch(()=>hint('请重新选择图片水印。',true))
    $('#wmUploadNote').textContent=m.opaque?'这张图片没有透明区域，底色也将显示。':'透明区域会保留。'
   }
   up.onclick=()=>pickLogo()
  }
  $('#wmState').onchange=e=>{
   m.on=e.target.checked
   changed(false)
   if(!isText&&m.on&&!m.asset)pickLogo()
  }
  $('#wmReset').onclick=()=>{
   marks[kind]={...wm.base(kind),on:true,...(isText?{text:m.text}:{asset:m.asset,name:m.name,opaque:m.opaque})}
   render();changed()
  }

  $$('[data-wmkey]').forEach(b=>b.onclick=()=>{
   const key=b.dataset.wmkey,val=b.dataset.val
   if(key==='pattern'&&m.pattern!==val){
    if(val==='single'){m.x=1;m.y=1;m.angle=0}
    if(val==='tile'){m.x=m.y=.5;m.angle=-26}
   }
   m[key]=val
   $$('[data-slider]').forEach(e=>{e.value=m[e.dataset.slider];meter(e)})
   $$('[data-num]').forEach(e=>e.value=m[e.dataset.num])
   changed()
  })
  $$('[data-check]').forEach(box=>box.onchange=()=>{m[box.dataset.check]=box.checked;changed()})
  $$('[data-slider]').forEach(s=>{
   const key=s.dataset.slider,num=$('[data-num="'+key+'"]')
   meter(s)
   s.oninput=()=>{m[key]=+s.value;meter(s);num.value=m[key];changed()}
   num.onchange=()=>{s.value=num.value||m[key];s.oninput()}
   num.onkeydown=e=>{if(e.key==='Enter')num.blur()}
  })
  $$('.wmAnchor').forEach(b=>b.onclick=()=>{m.x=+b.dataset.x;m.y=+b.dataset.y;changed()})
  $('#wmCenter').onclick=()=>{m.x=m.y=.5;changed()}
  labels();message();repaint()
 }
 async function pickLogo(file){
  if(logoBusy)return
  logoBusy=true;$('#ok').disabled=true
  try{
   const result=await api.logo(file?{file}:{})
   if(!result||!alive)return
   await wm.cache(result)
   if(!alive)return
   if(pristine)marks.text.on=false
   kind='image'
   Object.assign(marks.image,{asset:result.key,name:result.name,opaque:result.opaque,on:true})
   render();changed()
  }catch(e){hint('无法读取图片 · '+e.message,true)}
  finally{logoBusy=false;if(alive)$('#ok').disabled=false}
 }
 const body=$('.wmBody')
 body.ondragover=e=>{e.preventDefault();e.stopPropagation();body.classList.add('wmDrop')}
 body.ondragleave=e=>{if(!body.contains(e.relatedTarget))body.classList.remove('wmDrop')}
 body.ondrop=e=>{
  e.preventDefault();e.stopPropagation();body.classList.remove('wmDrop')
  const file=e.dataTransfer.files[0]
  if(file)pickLogo(api.pathOf(file))
 }
 $$('.wmTabs button').forEach(btn=>btn.onclick=()=>{
  kind=btn.dataset.kind
  if(pristine)marks.text.on=kind==='text'
  fields.scrollTop=0;render()
 })
 function coords(e){
  const r=view.getBoundingClientRect()
  return {x:(e.clientX-r.left)*t.w/r.width,y:(e.clientY-r.top)*t.h/r.height}
 }
 view.onpointerdown=e=>{
  const m=cur()
  if(!wm.enabled(m)||m.pattern==='full')return
  const pt=coords(e),a=m.scope==='sheet'?{x:0,y:0,w:t.w,h:t.h}:wm.tileAreas(c,t,items).find(b=>pt.x>=b.x&&pt.x<=b.x+b.w&&pt.y>=b.y&&pt.y<=b.y+b.h)
  if(!a)return
  const ctx=view.getContext('2d')
  ctx.save();const info=wm.metrics(ctx,m,a.w,a.h);ctx.restore()
  if(!info)return
  drag={...pt,u:m.x,v:m.y,w:info.tile?a.w:info.freeX,h:info.tile?a.h:info.freeY}
  view.setPointerCapture(e.pointerId)
 }
 view.onpointermove=e=>{
  if(!drag)return
  const p=coords(e),m=cur()
  if(drag.w>.001)m.x=L.clamp(drag.u+(p.x-drag.x)/drag.w,0,1)
  if(drag.h>.001)m.y=L.clamp(drag.v+(p.y-drag.y)/drag.h,0,1)
  changed()
 }
 view.onlostpointercapture=()=>drag=null
 const compare=$('#wmCompare')
 compare.onpointerdown=e=>{compare.setPointerCapture(e.pointerId);hold=true;repaint()}
 compare.onlostpointercapture=()=>{hold=false;repaint()}
 $('#wmClear').onclick=()=>{
  if(logoBusy)return
  modal.close()
  edit(()=>{delete state.c.marks},'',true)
 }
 $('#wmPrevious').onclick=async()=>{
  try{
   const last=JSON.parse(localStorage.getItem('last-watermarks'))
   if(last?.image?.on)await wm.load(last.image.asset)
   if(!alive)return
   marks=last;kind=marks.text.on?'text':'image';render();changed(false)
  }catch{hint('上次的水印不可用，请重新设置。',true)}
 }
 actions(async()=>{
  if(logoBusy)return
  if(marks.text.on&&!marks.text.text.trim()){kind='text';render();$('#wmText').focus();hint('请输入水印文字，或关闭文字层。',true);return}
  if(marks.image.on&&!marks.image.asset){kind='image';render();hint('请选择水印图片，或关闭图片层。',true);return}
  if(marks.image.on)try{await wm.load(marks.image.asset)}catch{hint('水印副本丢失，请重新选择图片。',true);return}
  if(!alive)return
  modal.close()
  if(wm.active({marks}).length)localStorage.setItem('last-watermarks',JSON.stringify(marks))
  edit(()=>state.c.marks=marks,'',true)
 })
 const observer=new ResizeObserver(repaint)
 observer.observe(zone)
 modal.addEventListener('close',()=>{alive=false;cancelAnimationFrame(frame);observer.disconnect();base.width=base.height=1},{once:true})
 if(marks.image.on&&marks.image.asset)wm.load(marks.image.asset).then(repaint).catch(()=>hint('请重新选择图片水印。',true))
 render()
}

