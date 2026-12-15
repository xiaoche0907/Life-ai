'use strict'
S.versions=[]
const MAX_PICS=16
const allPics=()=>[S.pics[0],...S.versions].filter(Boolean)
function replacePictures(pics,kind){
 const old=allPics()
 let [a,b]=S.demo?[null,null]:S.pics
 let variants=S.demo?[]:[...S.versions]
 if(kind==='both'&&pics.length>1||kind==='fresh'){
  a=pics[0];variants=pics.slice(1);b=variants[0]||null
 }else if(kind===0||kind===1){
  if(kind===0)a=pics[0]
  else{if(b)variants[variants.indexOf(b)]=pics[0];else variants.unshift(pics[0]);b=pics[0]}
  variants.push(...pics.slice(1));b??=variants[0]||null
 }else{
  const input=pics.slice()
  if(!a)a=input.shift()
  if(input.length){variants.push(...input);b=input[0]}
 }
 if(variants.length>=MAX_PICS)throw Error('每组最多 '+MAX_PICS+' 张，请先减少素材')
 S.demo=false;S.pics=[a,b];S.versions=variants
 for(const item of old)if(!allPics().includes(item))free(item)
 if(variants.length>1&&pics.length>1)select('layout','grid')
 resetPictures()
}
function showVersions(){
 const list=$('versions'),multi=S.versions.length>1
 const btn=$('layout').querySelector('[data-id="grid"]')
 btn.disabled=!multi
 btn.title=multi?'同时展示全部 '+(S.versions.length+1)+' 张图':'导入 3 张或更多图片后启用'
 if(!multi&&S.layout==='grid')select('layout','wipe')
 $('append').disabled=loading||!ready()||S.demo||S.versions.length>=MAX_PICS-1
 $('append').hidden=S.demo||!ready()
 list.hidden=!multi;list.replaceChildren()
 if(!multi)return
 for(const [i,item] of S.versions.entries()){
  const active=S.pics[1]===item,node=document.createElement('div')
  node.className='variant'+(active?' active':'')
  const click=document.createElement('button'),span=document.createElement('span')
  span.textContent='版本 '+(i+1)
  click.append(miniature(item),span)
  click.title='与修前对比 · '+item.name
  click.onclick=()=>{
   if(loading||running)return
   S.pics[1]=item
   if(S.layout==='grid')select('layout','wipe')
   resetPictures()
  }
  const del=document.createElement('button')
  del.className='delete';del.title='移除版本 '+(i+1);del.innerHTML=icon('close')
  del.onclick=()=>{
   if(loading||running)return
   S.versions.splice(i,1);free(item)
   if(active)S.pics[1]=S.versions[Math.min(i,S.versions.length-1)]
   resetPictures()
  }
  node.append(click,del);list.append(node)
  if(active)list.scrollLeft=node.offsetLeft-list.offsetLeft
 }
}
function describeSources(){
 const multi=S.versions.length>1,changed=allPics().some(p=>Math.abs(ratio()*p.h/p.w-1)>.015)
 const text=multi?'共 '+allPics().length+' 张 · 点击版本切换对比':'点击或拖入换图'
 $('sourceNote').textContent=(ready()?text:'拖入照片，先修前，后修后')+(changed?' · 各图画幅不同':'')+(S.dx||S.dy?' · 已对齐':'')
}
function sourceEvents(){
 $('append').onclick=()=>choose('add')
 $('swap').onclick=()=>{
  if(loading||running)return
  const [a,b]=S.pics
  if(b)S.versions.splice(S.versions.indexOf(b),1,...(a?[a]:[]))
  else if(a)S.versions=[a]
  S.pics=[b,a];resetPictures()
 }
 $('reset').onclick=async()=>{
  if(running||loading||worker)return
  loading=true;refresh()
  try{await library.detach()}catch(e){fail(e);return}
  finally{loading=false;refresh()}
  for(const pic of allPics())free(pic)
  S.pics=[null,null];S.versions=[];S.demo=false;resetPictures()
 }
}
function photoshopUI(){
 const panel=$('psPanel'),info=$('psInfo'),target=$('psTarget'),mode=$('psMethod')
 let doc=null,selection=[],locked=false
 function status(){
  $('psImport').disabled=locked||!selection.length
  $('psClear').disabled=locked||!selection.length
  for(const id of ['psSync','psSearch','psTarget','psMethod','psClose'])$(id).disabled=locked
  $('psRows').inert=locked
  if(!locked&&doc)info.textContent=selection.length?'已选 '+selection.length+' 项 · '+(mode.value==='through'?'含下方可见图层':'按序读取，保留透明区域'):'依次点击修前、修后图层'
 }
 function rows(){
  const q=$('psSearch').value.toLowerCase().trim()
  const list=$('psRows');list.replaceChildren()
  for(const l of [{id:0,name:'当前可见合成',depth:0,visible:true},...doc.layers]){
   if(!l.name.toLowerCase().includes(q))continue
   const b=document.createElement('button'),order=selection.findIndex(item=>item.id===l.id)
   b.style.paddingLeft=(7+Math.min(l.depth,8)*13)+'px'
   b.classList.toggle('chosen',order>=0)
   b.innerHTML='<b></b>'+icon(l.group?'layers':'image')+'<span class="title"></span><small></small>'
   b.querySelector('b').textContent=order<0?'':order+1
   b.querySelector('.title').textContent=l.name
   b.lastChild.textContent=l.id===doc.active?'当前层':!l.visible?'已隐藏':l.group?'组':''
   b.onclick=()=>{
    if(order>=0)selection.splice(order,1)
    else if(selection.length<MAX_PICS)selection.push(l)
    else{info.textContent='单组最多 '+MAX_PICS+' 张';return}
    rows()
   }
   list.append(b)
  }
  status()
 }
 const error=e=>String(e.message||e).split('Error: ').at(-1)
 async function sync(){
  if(locked)return
  locked=true;selection=[];doc=null;status()
  $('psRows').replaceChildren();$('psSearch').value='';info.textContent=''
  $('psDoc').textContent='正在读取 Photoshop…'
  try{
   doc=await compareCard.ps({mode:'list'})
   $('psDoc').textContent=doc.name+'  ·  '+doc.w+' × '+doc.h+'  ·  '+doc.layers.length+' 个图层'
   rows()
  }catch(e){$('psDoc').textContent=error(e)}
  finally{locked=false;status()}
 }
 $('psRead').onclick=()=>{
  if(loading||running)return
  pause();target.value=S.demo||!S.pics.some(Boolean)?'both':'add'
  panel.showModal();sync()
 }
 $('psSearch').oninput=()=>{if(doc)rows()}
 $('psClose').onclick=()=>panel.close()
 $('psSync').onclick=sync
 $('psClear').onclick=()=>{selection=[];rows()}
 mode.onchange=status
 panel.oncancel=e=>{if(locked)e.preventDefault()}
 $('psImport').onclick=async()=>{
  if(locked||!selection.length)return
  if(selection.length>1&&['0','1'].includes(target.value)){info.textContent='替换单张时请只选一个图层';return}
  if(target.value==='add'&&!S.demo&&allPics().length+selection.length>MAX_PICS){info.textContent='加入后超过 '+MAX_PICS+' 张，请减少选项';return}
  const added=[]
  loading=locked=true;status()
  try{
   for(const [i,layer] of selection.entries()){
    info.textContent='正在读取 '+(i+1)+' / '+selection.length+' · '+layer.name
    const data=await compareCard.ps({mode:layer.id?mode.value:'merged',doc:doc.id,id:layer.id})
    added.push(await decode(new File([data],layer.name+'.png',{type:'image/png'})))
   }
   if(target.value==='both')await library.detach()
   replacePictures(added,target.value==='both'?'fresh':target.value==='add'?'add':Number(target.value))
   panel.close()
  }catch(e){added.forEach(free);info.textContent=error(e)}
  finally{
   const text=info.textContent
   loading=locked=false;status();refresh()
   if(panel.open)info.textContent=text
  }
 }
}
photoshopUI()
const ratios=['auto','1:1','3:4','4:3','2:3','3:2','4:5','5:4','9:16','16:9','21:9','custom']
$('aspect').replaceChildren(...ratios.map(r=>new Option(r==='auto'?'自动比例':r==='custom'?'自定义':r,r)))
function applyProfile(){
 const p=profiles[S.mode]
 $('aspect').value=p.aspect;$('fitMode').value=p.fit
 $('rw').value=p.rw;$('rh').value=p.rh
 $('manualRatio').hidden=p.aspect!=='custom'
}
for(const id of ['aspect','fitMode','rw','rh'])$(id).addEventListener('input',()=>{
 const p=profiles[S.mode]
 p.aspect=$('aspect').value;p.fit=$('fitMode').value
 for(const field of ['rw','rh'])p[field]=clamp(Math.round(+$(field).value||1),1,9999)
 $('manualRatio').hidden=p.aspect!=='custom'
 pause();refresh()
})
