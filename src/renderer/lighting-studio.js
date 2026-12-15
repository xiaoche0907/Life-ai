import { LightingView, guideInput, loadGuideMaps, unpackAtlas, canvas2d, newLamp } from './lighting-view.js';
import { createLampMap, lampButton } from './lighting-map.js';
import { mountPresets } from './lighting-presets.js';
import { lightEffects, shapeDefaults } from './lighting-effects.js';
import { verifyPortrait } from './lighting-check.js';
import { createDraft } from './lighting-draft.js';

const $=id=>document.getElementById(id);
const mode=new URLSearchParams(location.search).get('mode')==='space'?'space':'portrait';
const portrait=mode==='portrait';
document.body.classList.toggle('portrait',portrait);
$('title').textContent=portrait?'人像打光':'空间打光';
if(portrait)$('tool').querySelector('[value=subject]').remove();
const api=window.orange;
const repairKey='studio.autoRepair.'+mode;
try{$('autoRepair').checked=localStorage.getItem(repairKey)!=='no';}catch{}
$('autoRepair').onchange=()=>{try{localStorage.setItem(repairKey,$('autoRepair').checked?'yes':'no');}catch{}};
let currentReview;
let routeWrite=Promise.resolve();
let routeSeq=0,routeAllowed=false,routeRatios=['1:1'],displayedRoute;
async function showRoute(){
  const seq=++routeSeq,settings=await api.studioRoute();
  if(seq!==routeSeq)return;
  routeRatios=settings.ratios?.length?settings.ratios:['1:1'];
  const provider=$('provider');
  if(!Array.from(provider.options).some(o=>o.value===settings.provider))provider.add(new Option('请选择香蕉 3 渠道',settings.provider));
  provider.value=settings.provider;
  const models=settings.models||[],model=$('model');
  const signature=JSON.stringify(models);
  if(model.dataset.options!==signature){
    model.replaceChildren(...models.map(m=>new Option(m.name,m.id)));
    if(!models.length)model.add(new Option('无多图模型',''));
    model.dataset.options=signature;
  }
  model.value=settings.model||'';model.title=settings.model||'当前渠道无可用多图模型';
  const sizes=$('mapSize'),sizeSignature=settings.sizes.join(',');
  if(sizes.dataset.options!==sizeSignature){sizes.replaceChildren(...settings.sizes.map(s=>new Option(s,s)));sizes.dataset.options=sizeSignature;}
  sizes.value=settings.size||'';
  displayedRoute={provider:settings.provider,model:settings.model,size:settings.size};
  routeAllowed=!!settings.model&&!!settings.size;updateButtons();
  if(!routeAllowed)status('请选择支持多图回图的渠道');
}
showRoute().catch(e=>status(e.message));
api.onGenerationSettings(data=>{if(data.id==='fxcombo')showRoute().catch(e=>status(e.message));});
window.addEventListener('studio-activate',()=>showRoute().catch(e=>status(e.message)));
for(const [id,key] of [['provider','provider'],['model','model'],['mapSize','size']])$(id).onchange=()=>{
  const value=$(id).value;routeWrite=routeWrite.catch(()=>{}).then(()=>api.setGenerationSettings('fxcombo',{[key]:value})).then(showRoute);
  routeWrite.catch(e=>status(e.message));
};
let source,cap,view,originalFile,selected=0,request=null,working=false,scheduled=false;
let svgDoc,svgNodes=[],svgRevision=0,svgReady=Promise.resolve();
let texts=[],textIndex=0,stageMessage='',percent=null,started=0;
let guideFiles=[],guideRect,shots=[],emptyPerson=false;
let pickMode='',chosenMask=null,pendingMask=null,appliedSelection=null;
const draft=createDraft(mode,api,creationControls);
const inspectionMask=()=>chosenMask&&chosenMask!==appliedSelection?chosenMask:view?.maps[2]||chosenMask;
const sliders=[];
const currentLamp=()=>view?.lamps[selected], currentText=()=>texts[textIndex];
const map=portrait?createLampMap({scene:()=>view,selection:()=>selected,select:i=>{selected=i;refresh();},update:schedule,blocked:()=>working||!!pickMode}):null;
$('mapOption').hidden=!portrait;
$('showMap').onchange=()=>{updateButtons();schedule();};
const lampZone=l=>l.z>.12?'front':l.z<-.12?'back':'side';
const depthButtons=Array.from($('lampDepth').querySelectorAll('button'));
$('lampDepth').hidden=!portrait;
for(const button of depthButtons)button.onclick=()=>{
  const lamp=currentLamp();if(!lamp)return;
  const zone=button.dataset.depth;
  lamp.z=zone==='front' ? .72 : zone==='back' ? -.65 : 0;
  if(zone==='side'&&Math.abs(lamp.x)<.32)lamp.x=lamp.x<0?-.32:.32;
  refresh();
};
const status=s=>{$('status').textContent=s;};
function updateButtons(){
  $('lampMap').hidden=!portrait||!view||!!pickMode||!$('showMap').checked;
  $('dragControls').hidden=portrait||!view||!!pickMode;
  $('tool').disabled=$('cameraMotion').disabled=$('cameraReset').disabled=portrait||working;
  $('cameraSettings').hidden=portrait;
  $('fromFile').disabled=$('fromPS').disabled=working;
  $('clearDraft').disabled=working;
  $('autoRepair').disabled=working;
  $('generate').disabled=working||!routeAllowed||!!pickMode;
  $('pick').disabled=working||!source;
  $('inspectCut').hidden=!view&&!chosenMask;
  $('inspectCut').disabled=working;
  $('pickActions').hidden=!pickMode;
  $('confirmPick').hidden=pickMode!=='confirm';
  $('saveCut').hidden=!['confirm','inspect'].includes(pickMode);
  $('resetPick').hidden=!chosenMask;
  $('pickActions').querySelectorAll('button').forEach(b=>b.disabled=working);
  $('provider').disabled=working;$('model').disabled=$('mapSize').disabled=working||!routeAllowed;
  $('edit').disabled=!view||working||!!pickMode;
  $('place').disabled=!view||working||!!pickMode;
  $('placeSize').hidden=!!cap||!view;
  $('placeSize').disabled=$('place').disabled;
  $('place').title=$('placeSize').title=cap?'按读取时的位置贴回原 PS 文档，新建图层':
    $('placeSize').value==='native'?'保持原图像素尺寸，放在等大的选区内，否则在画布居中。超过画布的部分会在画布外':'等比适配当前 PS 选区，无选区时适配画布';
  $('saveScene').disabled=!view||working||!!pickMode;
}
$('placeSize').onchange=()=>{updateButtons();draft.changed();};
function setBusy(on){working=on;api.cardTaskBusy(on);updateButtons();}
function refreshProgress(){
  if(!request)return;
  const time=Math.floor((Date.now()-started)/1000);
  status(stageMessage+(percent==null?'':' · '+percent+'%')+' · '+time+' 秒');
  $('progress').hidden=false;
  if(percent==null)$('progress').removeAttribute('value');else $('progress').value=percent;
}
function hideReview(){
  currentReview=null;$('mapReview').hidden=true;$('edit').hidden=false;$('reviewImages').replaceChildren();
}
function showReview(review){
  currentReview=review;
  const inputs=review.images.map(({preview,options},i)=>{
    const label=document.createElement('label'),img=document.createElement('img'),select=document.createElement('select');
    img.src=preview;img.alt='回图 '+(i+1);select.setAttribute('aria-label','第 '+(i+1)+' 张回图的类型');
    if(options.length>1)select.add(new Option('选择类型',''));
    for(const role of options)select.add(new Option(review.roles[role],role));
    select.disabled=options.length===1;label.append(img,select);return label;
  });
  $('reviewImages').replaceChildren(...inputs);$('mapReview').hidden=false;$('edit').hidden=true;
  $('settings').scrollTop=0;
  function validate(){
    const picks=[...$('reviewImages').querySelectorAll('select')].map(s=>s.value);
    $('confirmMaps').disabled=!review.choices.some(c=>c.every((r,i)=>r===picks[i]));
    return picks;
  }
  $('reviewImages').onchange=validate;validate();
  $('confirmMaps').onclick=()=>{
    const roles=validate();if($('confirmMaps').disabled||currentReview!==review)return;
    api.studioMapChoice({id:request,token:review.token,roles});hideReview();
  };
  $('cancelMaps').onclick=()=>{api.studioMapChoice({id:request,cancel:true});hideReview();};
}
function confirmRepair({token,attempts,names,lastError,received,total}){
  const dialog=$('repairDialog'),id=request;
  const progress=attempts?'已补跑 '+attempts+' 次，':'';
  $('repairInfo').textContent=progress+'已收到 '+received+'/'+total+' 张，缺少「'+names.join('、')+'」。已有回图会保留，本次只补 1 张，渠道可能按新单计费。';
  $('continueRepair').textContent='只补'+names[0];
  $('repairReason').hidden=!lastError;
  $('repairReason').textContent=lastError?'上次补跑未完成，'+lastError:'';
  const answer=proceed=>{
    if(!dialog.open||id!==request)return;
    dialog.close();
    api.studioMapChoice({id,token,continueRepair:proceed});
  };
  $('stopRepair').onclick=()=>answer(false);
  $('continueRepair').onclick=()=>answer(true);
  dialog.oncancel=event=>{event.preventDefault();answer(false);};
  dialog.showModal();
}
api.onStudioProgress(p=>{
  if(p.id!==request)return;
  stageMessage=p.stage;percent=p.percent??null;
  if(p.review)showReview(p.review);
  if(p.continueRepair)confirmRepair(p.continueRepair);
  refreshProgress();
});
const clip=(v,min,max)=>Math.min(max,Math.max(min,v));
function range(host,key,name,min,max,step,target,unit='',transform=1){
  const label=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input'),out=document.createElement('output');
  span.textContent=name;input.type='range';input.min=min;input.max=max;input.step=step;input.dataset.key=key;input.setAttribute('aria-label',name);
  label.append(span,input,out);$(host).append(label);
  const refresh=()=>{const obj=target();input.disabled=!obj;if(!obj){out.textContent='';return;}
    if(key==='yaw'||key==='pitch'){
      const limit=obj.motion==='turn'?view.turnLimits[key]:max;
      input.min=-limit;input.max=limit;
    }
    const value=+(obj[key]*transform).toFixed(2);input.value=value;
    const shift=obj.motion==='shift'&&(key==='yaw'||key==='pitch');
    span.textContent=shift?(key==='yaw'?'左右视差':'上下视差'):name;input.setAttribute('aria-label',span.textContent);
    out.textContent=shift?Math.round(value*100/max)+'%':value+unit;};
  input.oninput=()=>{const obj=target();if(!obj)return;obj[key]=+input.value/transform;if(key==='focal'){view.pose.fisheye=false;$('lens').value='custom';}refresh();schedule();};
  sliders.push(refresh);
}
$('gobo').replaceChildren(...lightEffects.map(([id,title])=>new Option(title,id)));
$('gobo').onchange=()=>{if(currentLamp()){currentLamp().effect=$('gobo').value;refresh();}};
$('goboReset').onclick=()=>{
  const lamp=currentLamp();
  if(lamp){Object.assign(lamp,shapeDefaults,{effect:lamp.effect});refresh();}
};
range('goboSliders','goboScale','大小',20,300,1,currentLamp,'%');
range('goboSliders','goboAngle','旋转',-180,180,1,currentLamp,'°');
range('goboSliders','goboStrength','光效强度',0,100,1,currentLamp,'%');
range('goboSliders','goboBlur','虚化',0,100,1,currentLamp,'%');
range('goboSliders','goboX','水平偏移',-100,100,1,currentLamp,'%');
range('goboSliders','goboY','垂直偏移',-100,100,1,currentLamp,'%');
range('lightSliders','power','强度',0,350,1,currentLamp,'%');
range('lightSliders','softness','软硬 · 柔',0,100,1,currentLamp,'%');
range('lightSliders','kelvin','色温',1800,12000,50,currentLamp,'K');
range('lightSliders','hue','色相',0,360,1,currentLamp,'°');
range('lightSliders','saturation','饱和度',0,100,1,currentLamp,'%');
if(portrait)range('lightSliders','originalLight','原光保留',0,100,1,()=>view,'%');
if(!portrait){
  for(const [k,name] of [['x','左右'],['y','高低'],['z','前后']])range('lightSliders',k,name,-2,2,.01,currentLamp);
  const pose=()=>view?.pose;
  range('cameraSliders','sceneDepth','空间纵深',0,100,1,()=>view,'%');
  range('cameraSliders','focal','焦距',10,200,1,pose,'mm');
  range('cameraSliders','yaw','水平机位',-90,90,1,pose,'°',180/Math.PI);
  range('cameraSliders','pitch','俯仰',-70,70,1,pose,'°',180/Math.PI);
  range('cameraSliders','dolly','机距',.45,2.5,.01,pose,'×');
  range('objectSliders','z','前景纵深',-.6,.6,.01,()=>view?.subject);
}
range('typeSliders','size','字号',1,25,.1,currentText,'%');
function refresh(){
  $('cameraMotion').value=view?.pose.motion||'turn';
  $('tool').querySelector('[value=camera]').textContent=view?.pose.motion==='shift'?'移动视点':'转动镜头';
  $('lamp').replaceChildren(...(view?.lamps||[]).map((l,i)=>new Option(l.name+' '+(i+1),i)));
  $('lamp').value=selected;$('enabled').checked=currentLamp()?.enabled||false;
  const fx=currentLamp()?.effect||'none';
  $('gobo').value=lightEffects.some(([id])=>id===fx)?fx:'none';
  $('gobo').disabled=!currentLamp();
  $('goboReset').hidden=$('goboSliders').hidden=$('gobo').value==='none';
  $('enabled').disabled=$('remove').disabled=!currentLamp();
  $('add').disabled=$('rim').disabled=(view?.lamps.length||0)>=8;
  $('textControls').hidden=!texts.length;
  $('textList').replaceChildren(...texts.map((t,i)=>new Option(t.value.slice(0,10)||'文字 '+(i+1),i)));
  $('textList').value=textIndex;
  $('textValue').value=currentText()?.value||'';$('textColor').value=currentText()?.color||'#ffffff';
  sliders.forEach(f=>f());updateButtons();schedule();
}


const dragPreview=(()=>{
  const scales=[1,.82,.66,.5];
  let pointer=null,level=0,late=0,timer=0,sample=0;
  function settle(){
    clearTimeout(timer);timer=0;
    if(sample)cancelAnimationFrame(sample);
    sample=0;late=0;
    if(level){level=0;queuePreview();}
  }
  function moving(){
    clearTimeout(timer);
    timer=setTimeout(settle,160);
  }
  function release(e){
    if(pointer!==null&&(!e||e.pointerId===pointer)){pointer=null;settle();}
  }
  if(portrait){
    document.addEventListener('pointerdown',e=>{
      if(view&&!working&&!pickMode&&e.target.closest('#stage,#mapScene,#lightSliders,#goboSliders'))pointer=e.pointerId;
    },true);
    document.addEventListener('pointermove',e=>{if(e.pointerId===pointer)moving();},true);
    document.addEventListener('wheel',e=>{if(view&&!working&&!pickMode&&e.target.closest('#stage,#mapScene'))moving();},{capture:true,passive:true});
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(ev,release,true);
    window.addEventListener('blur',()=>{pointer=null;settle();});
  }
  return time=>{
    if(timer&&!sample&&level<scales.length-1&&Number.isFinite(time)){
      sample=requestAnimationFrame(next=>{
        sample=0;
        late=next-time>23?late+1:Math.max(0,late-1);
        if(late>=3){level++;late=0;}
      });
    }
    return scales[level];
  };
})();
function schedule(){draft.changed();queuePreview();}
function queuePreview(){
  if(scheduled)return;
  scheduled=true;
  requestAnimationFrame(time=>{scheduled=false;try{draw(time);}catch(e){status(e.message);}});
}
function originalView(){
  if(view.lamps.some(l=>l.enabled&&l.power>0))return false;
  const s=view.subject;
  return view.atOriginalCamera()&&!s.x&&!s.y&&!s.z;
}
function draw(time){
  if(!source)return;
  const box=$('stage').getBoundingClientRect();
  if(!box.width||!box.height)return;
  const scale=Math.min(box.width/source.width,box.height/source.height);
  const w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
  const frame=$('frame');frame.style.width=w+'px';frame.style.height=h+'px';
  const pixel=Math.min(2,devicePixelRatio||1);
  const rw=Math.max(1,Math.round(w*pixel)),rh=Math.max(1,Math.round(h*pixel));
  const orig=$('original');
  if(orig.width!==rw||orig.height!==rh||orig.dataset.dirty==='1'){
    orig.width=rw;orig.height=rh;orig.getContext('2d').drawImage(view?.source||source,0,0,rw,rh);orig.dataset.dirty='';
  }
  orig.hidden=!!view&&!originalView();
  const preview=$('cutPreview');preview.hidden=!pickMode;
  if(pickMode){
    $('handles').replaceChildren();
    const mask=pickMode==='confirm'?pendingMask:pickMode==='inspect'?inspectionMask():null;
    paintCutPreview(preview,rw,rh,mask);
    return;
  }
  if(!view)return;
  $('render').hidden=originalView();
  if($('render').hidden)view.sync();
  else{
    const ratio=dragPreview(time);
    view.draw(Math.max(1,Math.round(rw*ratio)),Math.max(1,Math.round(rh*ratio)));
  }
  drawHandles(w,h);
  map?.draw();
  $('labels').replaceChildren(...texts.map((t,i)=>{
    const el=document.createElement('span');el.textContent=t.value;el.dataset.text=i;
    Object.assign(el.style,{left:(t.x*100)+'%',top:(t.y*100)+'%',fontSize:(h*t.size/100)+'px',fontFamily:'Microsoft YaHei, sans-serif',color:t.color});
    return el;
  }));
}
function drawHandles(w,h){
  const holder=$('handles');
  if(portrait)for(const b of depthButtons){
    b.disabled=!currentLamp();
    b.setAttribute('aria-pressed',!!currentLamp()&&b.dataset.depth===lampZone(currentLamp()));
  }
  if(!$('markers').checked){holder.replaceChildren();return;}
  while(holder.childElementCount>view.lamps.length)holder.lastElementChild.remove();
  const pad=Math.min(22,w/2,h/2);
  view.lamps.forEach((l,i)=>{
    const [u,v,behind]=view.project(l);
    const x=clip(u*w,pad,w-pad),y=clip(v*h,pad,h-pad);
    const edge=x!==u*w||y!==v*h;
    const b=lampButton(l,i,selected,holder.children[i]);
    delete b.dataset.side;delete b.dataset.edge;b.classList.remove('side-left');
    b.title=l.name+' '+(i+1)+(behind?' · 镜头后方':'')+(edge?' · 画面边缘，拖回画内':' · 拖动灯位');
    if(portrait&&i===selected){
      b.dataset.side=depthButtons.find(button=>button.dataset.depth===lampZone(l)).textContent;
      b.classList.toggle('side-left',x>w/2);
      b.title+=' · '+b.dataset.side+' · 滚轮调远近';
    }
    b.setAttribute('aria-label',b.title);
    if(edge){
      b.dataset.edge='true';
      b.style.setProperty('--angle',Math.atan2(v*h-y,u*w-x)+'rad');
    }
    Object.assign(b.style,{left:x+'px',top:y+'px'});
    if(!b.isConnected)holder.append(b);
  });
}
function releaseCap(){if(cap){api.studioRelease(cap);cap=null;}}
function clearView(){view?.dispose();view=null;selected=0;texts=[];textIndex=0;$('handles').replaceChildren();$('labels').replaceChildren();
  shots=[];updateShots();guideFiles=[];emptyPerson=false;
  const canvas=document.createElement('canvas');canvas.id='render';$('render').replaceWith(canvas);}
async function setInput(blob,id){
  let image,doc;
  try{
    if(blob.type==='image/svg+xml'||/\.svg$/i.test(blob.name||'')){
      doc=new DOMParser().parseFromString(await blob.text(),'image/svg+xml');
      if(doc.documentElement.localName!=='svg'||doc.querySelector('parsererror'))throw new Error('SVG 内容无法读取');
      image=await svgImage(doc);
    }else image=await createImageBitmap(blob,{imageOrientation:'from-image'});
    if(image.width*image.height>8192**2 || Math.max(image.width,image.height)>16384)throw new Error('图片超过 6400 万像素或长边 16384px，请缩小选区');
  }catch(e){image?.close();if(id)api.studioRelease(id);throw e;}
  draft.flush();draft.detach();
  pickMode='';pendingMask=chosenMask=appliedSelection=null;
  releaseCap();clearView();source?.close();source=image;cap=id;originalFile=blob;
  svgDoc=doc;svgRevision++;svgReady=Promise.resolve();svgNodes=[];
  if(doc){
    const walk=doc.createTreeWalker(doc.documentElement,NodeFilter.SHOW_TEXT);
    while(walk.nextNode())if(walk.currentNode.textContent.trim()&&walk.currentNode.parentElement?.closest('text'))svgNodes.push(walk.currentNode);
  }
  $('svgControls').hidden=!svgNodes.length;
  $('svgTextList').replaceChildren(...svgNodes.map((n,i)=>new Option(n.nodeValue,i)));
  $('svgText').value=svgNodes[0]?.nodeValue||'';
  $('original').dataset.dirty='1';$('empty').hidden=true;$('fill').value='#26272a';$('lens').value='50';$('markers').checked=true;
  status('正在准备画面…');refresh();
}
async function svgImage(doc){
  const root=doc.documentElement;
  if(!root.hasAttribute('width')&&!root.hasAttribute('height')&&root.hasAttribute('viewBox')){
    const box=root.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
    if(box[2]>0&&box[3]>0){root.setAttribute('width',box[2]);root.setAttribute('height',box[3]);}
  }
  const blob=new Blob([new XMLSerializer().serializeToString(doc)],{type:'image/svg+xml'});
  const url=URL.createObjectURL(blob),img=new Image();
  try{img.src=url;await img.decode();return await createImageBitmap(img);}finally{URL.revokeObjectURL(url);}
}
$('svgTextList').onchange=()=>{$('svgText').value=svgNodes[+$('svgTextList').value].nodeValue;};
$('svgText').oninput=()=>{
  const node=svgNodes[+$('svgTextList').value];if(!node)return;
  node.nodeValue=$('svgText').value;$('svgTextList').selectedOptions[0].textContent=node.nodeValue;
  const seq=++svgRevision;
  svgReady=svgImage(svgDoc).then(image=>{
    if(seq!==svgRevision){image.close();return;}
    source.close();source=image;view?.setPhoto(image);$('original').dataset.dirty='1';schedule();
  }).catch(e=>status(e.message));
};
async function capture(){
  const r=await api.studioCapture();if(!r.ok)throw new Error(r.error);
  await setInput(new Blob([r.bytes],{type:'image/png'}),r.id);
  await saveCreation();
  status(source.width+' × '+source.height+' · 就绪');
}
async function action(fn){
  if(working)return;setBusy(true);
  try{await fn();}catch(e){status(e.message||String(e));}finally{setBusy(false);}
}
$('fromPS').onclick=()=>action(async()=>{status('正在读取 Photoshop');await capture();});
$('fromFile').onclick=()=>$('file').click();
$('file').onchange=()=>{const file=$('file').files[0];$('file').value='';if(file)action(()=>openFile(file));};
for(const event of ['dragover','drop','dragleave']) document.addEventListener(event,e=>{
  e.preventDefault();$('stage').classList.toggle('drag',event==='dragover'&&!working);
  if(event==='drop'&&e.dataTransfer.files[0])action(()=>openFile(e.dataTransfer.files[0]));
});
async function generate(){
  if(working)return {ok:false,error:'当前操作尚未结束'};
  if(pickMode)return {ok:false,error:'请先完成主体点选'};
  setBusy(true);let timer;
  try{
    await routeWrite;await svgReady;
    if(!source){status('正在读取 Photoshop');await capture();}
    const route={...displayedRoute};
    if(!route.model||!route.size)throw Error('请选择支持多图回图的模型和分辨率');
    request=crypto.randomUUID();started=Date.now();stageMessage='正在准备 '+route.model+' 输入';percent=null;refreshProgress();
    timer=setInterval(refreshProgress,1000);
    const wire=await guideInput(source,routeRatios,parseInt(route.size)*1024,route.provider);
    const selection=chosenMask?await paddedSelection(wire,chosenMask):undefined;
    const reply=await api.studioGenerate({id:request,mode,input:wire.input,inputMime:wire.inputMime,
      photoSample:portrait?undefined:wire.sample,ratio:wire.ratio,route,selection,autoRepair:$('autoRepair').checked});
    if(!reply.ok)throw new Error(reply.error);
    stageMessage='正在建立打光场景';percent=null;refreshProgress();
    const files=reply.maps.map(bytes=>new Blob([bytes]));
    const maps=await loadGuideMaps(files,wire.rect);
    const canvas=document.createElement('canvas');canvas.id='render';
    const next=new LightingView(canvas,source,maps,portrait,!chosenMask&&!reply.scope&&!svgDoc);
    next.sceneDepth=!portrait||reply.scope==='full'?70:0;
    next.lamps=[newLamp('主光')];next.draw(8,8,portrait);
    clearInterval(timer);draft.flush();draft.detach();
    clearView();$('render').replaceWith(canvas);view=next;view.fill=$('fill').value;guideFiles=files;guideRect=wire.rect;appliedSelection=chosenMask;emptyPerson=!!reply.scope;
    $('tool').value=portrait?'lamp':'camera';
    $('lens').value='50';refresh();status('就绪'+(reply.repaired?' · 已补回'+reply.repaired:'')+' · '+files.length+' 张辅助图，每张 '+reply.width+' × '+reply.height+' · 原图 '+source.width+' × '+source.height+(reply.scope==='full'?' · 未检出人物，当前为整图打光，可点选主体':reply.scope==='selected'?' · 使用已点选主体':''));
    await saveCreation();
    return {ok:true};
  }catch(e){status(e.message);return {ok:false,error:e.message};}
  finally{hideReview();$('repairDialog').close();clearInterval(timer);request=null;$('progress').hidden=true;setBusy(false);}
}
$('generate').onclick=generate;
function addLight(type){
  if(!view||view.lamps.length>=8)return;
  const lamp=newLamp(type);
  for(let i=0;i<8&&view.lamps.some(l=>Math.hypot(l.x-lamp.x,l.y-lamp.y)<.1);i++){
    lamp.x=(i%2?-1:1)*Math.min(.28,view.aspect*.32);
    lamp.y=.24-Math.floor(i/2)*.16;
  }
  view.lamps.push(lamp);selected=view.lamps.length-1;refresh();
}
$('add').onclick=()=>addLight('点光');$('rim').onclick=()=>addLight('轮廓光');
$('remove').onclick=()=>{view.lamps.splice(selected,1);selected=Math.max(0,Math.min(view.lamps.length-1,selected));refresh();};
$('lamp').onchange=()=>{selected=+$('lamp').value;refresh();};
$('enabled').onchange=()=>{currentLamp().enabled=$('enabled').checked;schedule();};$('markers').onchange=schedule;
$('fill').oninput=()=>{view.fill=$('fill').value;schedule();};
$('lens').onchange=()=>{view.pose.fisheye=$('lens').value==='fish';view.pose.focal=view.pose.fisheye?12:+$('lens').value;refresh();};
$('cameraMotion').onchange=()=>{
  view.pose.motion=$('cameraMotion').value;
  if(view.pose.motion==='turn'){
    for(const key of ['yaw','pitch']){
      const limit=view.turnLimits[key]*Math.PI/180;
      view.pose[key]=clip(view.pose[key],-limit,limit);
    }
  }
  $('tool').value='camera';refresh();
};
$('cameraReset').onclick=()=>{view.resetCamera();$('lens').value='50';refresh();};
function updateShots(){$('shots').replaceChildren(new Option('已存机位',''),...shots.map((p,i)=>new Option('机位 '+(i+1)+' · '+p.focal+' mm',i)));}
$('rememberCamera').onclick=()=>{shots.push({...view.pose});updateShots();$('shots').value=shots.length-1;draft.changed();};
$('shots').onchange=()=>{if($('shots').value!==''){view.pose={...shots[+$('shots').value]};$('lens').value=view.pose.fisheye?'fish':'custom';refresh();}};
$('resetSubject').onclick=()=>{view.subject={x:0,y:0,z:0};refresh();};
$('addText').onclick=()=>{texts.push({value:'文字',x:.35,y:.5,color:'#ffffff',size:7});textIndex=texts.length-1;refresh();$('textValue').focus();$('textValue').select();};
$('removeText').onclick=()=>{texts.splice(textIndex,1);textIndex=Math.max(0,textIndex-1);refresh();};
$('textList').onchange=()=>{textIndex=+$('textList').value;refresh();};
$('textValue').oninput=()=>{currentText().value=$('textValue').value;$('textList').selectedOptions[0].textContent=currentText().value||'文字';schedule();};
$('textColor').oninput=()=>{currentText().color=$('textColor').value;schedule();};
let drag;
$('stage').onpointerdown=e=>{
  if(working)return;
  if(pickMode==='point'){pickAt(e);return;}
  if(pickMode||!view)return;
  const hit=e.target.closest('[data-lamp]'),text=e.target.closest('[data-text]');
  const tool=portrait||hit?'lamp':text?'text':$('tool').value;
  if(hit)selected=+hit.dataset.lamp;if(text)textIndex=+text.dataset.text;
  if(tool==='lamp'&&!currentLamp())return;
  drag={x:e.clientX,y:e.clientY,tool,id:e.pointerId,edge:!!hit?.dataset.edge};
  $('stage').setPointerCapture(e.pointerId);refresh();e.preventDefault();
};
$('stage').onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId||!view)return;
  const rect=$('frame').getBoundingClientRect(),dx=(e.clientX-drag.x)/rect.width,dy=(drag.y-e.clientY)/rect.height;
  const u=(e.clientX-rect.left)/rect.width,v=(e.clientY-rect.top)/rect.height;
  drag.x=e.clientX;drag.y=e.clientY;
  if(drag.tool==='text'){currentText().x+=dx;currentText().y-=dy;}
  else if(drag.tool==='camera'){
    const turn=view.pose.motion==='turn';
    const yawMax=turn?view.turnLimits.yaw*Math.PI/180:Math.PI/2,pitchMax=turn?view.turnLimits.pitch*Math.PI/180:70*Math.PI/180;
    view.pose.yaw=clip(view.pose.yaw-dx*(turn?2*yawMax:2),-yawMax,yawMax);
    view.pose.pitch=clip(view.pose.pitch-dy*(turn?2*pitchMax:1.6),-pitchMax,pitchMax);
  }
  else if(drag.tool==='pan'){view.pose.panX-=dx*view.aspect;view.pose.panY-=dy;}
  else{
    const obj=drag.tool==='lamp'?currentLamp():view.subject;
    view.dragObject(obj,u-dx,v+dy,u,v,drag.edge);
    const world=view.lampWorld(obj);
    drag.edge=portrait&&(Math.abs(world.x)>=view.aspect*.5||Math.abs(world.y)>=.5);
  }
  sliders.forEach(f=>f());schedule();
};
$('stage').onlostpointercapture=$('stage').onpointercancel=$('stage').onpointerup=()=>{drag=null;};
$('stage').ondblclick=e=>{
  const label=e.target.closest('[data-text]');if(!label)return;
  textIndex=+label.dataset.text;$('textControls').closest('details').open=true;refresh();$('textValue').focus();$('textValue').select();
};
$('stage').onwheel=e=>{
  if(!view||working||pickMode)return;
  if(portrait)return map.wheel(e);
  view.pose.dolly=clip(view.pose.dolly*Math.exp(e.deltaY*.001),.45,2.5);
  e.preventDefault();sliders.forEach(f=>f());schedule();
};
const pngBlob=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('无法编码原尺寸 PNG')),'image/png'));
function creationControls(){
  return {subjectRelative:portrait,lamps:view?.lamps,pose:view?.pose,subject:view?.subject,originalLight:view?.originalLight,
    sceneDepth:view?.sceneDepth,markers:$('markers').checked,fill:view?.fill,tool:$('tool').value,texts,shots,
    lightIndex:selected,textIndex,shot:$('shots').value,showMap:$('showMap').checked,placement:$('placeSize').value,
    svgTexts:svgNodes.map(n=>n.nodeValue),svgIndex:$('svgTextList').selectedIndex};
}
function sceneInfo(src){
  return {mode,mime:src.type,rect:view?guideRect:null,lengths:guideFiles.map(f=>f.size),selected:!!appliedSelection,emptyPerson};
}
function saveCreation(){
  return draft.save(async()=>{
    const mask=chosenMask&&chosenMask!==appliedSelection?await pngBlob(chosenMask):null;
    return {assets:new Blob([originalFile,...guideFiles,...(mask?[mask]:[])]),
      meta:{...sceneInfo(originalFile),capture:cap,sourceSize:originalFile.size,maskSize:mask?.size||0,hasChoice:!!chosenMask}};
  });
}
async function restoreCreation(m,controls,assets,id){
  const end=assets.size-m.maskSize;
  if(!m.sourceSize||m.sourceSize> end||m.lengths.reduce((a,b)=>a+b,m.sourceSize)!==end)throw Error('保存的打光素材不完整');
  const src=assets.slice(0,m.sourceSize,m.mime);
  if(m.lengths.length){
    await installScene({...m,...controls},src,assets.slice(m.sourceSize,end),m.lengths.length===1?'OL01':'OL02',id);
  }else await setInput(src,id);
  if(m.maskSize){
    const mask=await createImageBitmap(assets.slice(end));
    try{chosenMask=canvas2d(mask.width,mask.height);chosenMask.getContext('2d').drawImage(mask,0,0);}
    finally{mask.close();}
  }else if(!m.hasChoice)chosenMask=null;
  if(svgDoc&&controls.svgTexts?.length===svgNodes.length){
    svgNodes.forEach((node,i)=>{node.nodeValue=controls.svgTexts[i];$('svgTextList').options[i].textContent=node.nodeValue;});
    $('svgTextList').selectedIndex=controls.svgIndex;
    $('svgText').value=svgNodes[controls.svgIndex]?.nodeValue||'';
    const image=await svgImage(svgDoc);source.close();source=image;view?.setPhoto(image);$('original').dataset.dirty='1';
  }
  $('placeSize').value=controls.placement==='fit'?'fit':'native';
  $('showMap').checked=controls.showMap!==false;
  if(view){
    selected=clip(controls.lightIndex||0,0,Math.max(0,view.lamps.length-1));
    textIndex=clip(controls.textIndex||0,0,Math.max(0,texts.length-1));
    $('shots').value=controls.shot??'';
  }
  if(view&&id&&portrait){
    status('正在核对上次创作的 PS 底图…');
    try{
      const matched=await verifyPortrait(api,id,source,view);
      $('original').dataset.dirty='1';
      if(matched){refresh();status('已恢复上次创作 · '+matched);return;}
    }catch(err){refresh();status('已恢复草稿 · '+err.message);return;}
  }
  refresh();status('已恢复上次创作 · '+source.width+' × '+source.height+(view?'':' · 原图就绪'));
}
async function openFile(file){
  if(!/\.orange-light$/i.test(file.name)){
    await setInput(file,null);await saveCreation();
    status(source.width+' × '+source.height+' · 就绪');return;
  }
  const head=await file.slice(0,16).arrayBuffer(),sig=new TextDecoder().decode(head.slice(0,4));
  if(!['OL01','OL02'].includes(sig)||head.byteLength!==16)throw new Error('无法识别此场景文件');
  const sizes=new DataView(head),metaLen=sizes.getUint32(4),sourceLen=sizes.getUint32(8),mapLen=sizes.getUint32(12);
  if(metaLen>2e6||!sourceLen||!mapLen||16+metaLen+sourceLen+mapLen!==file.size)throw new Error('场景文件不完整');
  const start=16+metaLen,m=JSON.parse(await file.slice(16,start).text());
  await installScene(m,file.slice(start,start+sourceLen,m.mime),file.slice(start+sourceLen),sig,null);
  await saveCreation();
  status('已恢复场景 · '+source.width+' × '+source.height);
}
async function installScene(m,input,payload,sig,captureId){
  const mapLen=payload.size;
  if(m.mode!==mode)throw new Error('请在「'+(m.mode==='space'?'空间打光':'人像打光')+'」打开此场景');
  if(!Array.isArray(m.rect)||m.rect.length!==4||!m.rect.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!m.rect[2]||!m.rect[3])throw new Error('场景缺少辅助图范围');
  const obj=(values,template)=>{
    const result={...template};for(const [key,fallback] of Object.entries(template)){
      const v=values?.[key];if(typeof v===typeof fallback&&(typeof v!=='number'||Number.isFinite(v)))result[key]=v;
    }return result;
  };
  const lights=(m.lamps||[]).slice(0,8).map(l=>obj(l,newLamp()));
  let files,maps;
  if(sig==='OL01'){
    files=[payload];const atlas=await createImageBitmap(payload);
    try{maps=unpackAtlas(atlas,m.rect);}finally{atlas.close();}
  }else{
    if(!Array.isArray(m.lengths)||!(mode==='space'?[4,5]:[4]).includes(m.lengths.length)||!m.lengths.every(n=>Number.isSafeInteger(n)&&n>0)||m.lengths.reduce((sum,n)=>sum+n,0)!==mapLen)throw new Error('场景辅助图不完整');
    let offset=0;files=m.lengths.map(n=>{const f=payload.slice(offset,offset+n);offset+=n;return f;});
    maps=await loadGuideMaps(files,m.rect);
  }
  await setInput(input,captureId);
  const canvas=document.createElement('canvas');canvas.id='render';view=new LightingView(canvas,source,maps,portrait,!m.selected&&!m.emptyPerson&&!svgDoc);
  $('render').replaceWith(canvas);guideFiles=files;guideRect=m.rect;emptyPerson=!!m.emptyPerson;chosenMask=appliedSelection=m.selected?maps[2]:null;view.lamps=portrait&&!m.subjectRelative?lights.map(l=>view.relativeLamp(l)):lights;
  const preset={...view.pose};
  const readPose=saved=>{
    const p=obj(saved,preset);
    if(!['turn','shift','orbit'].includes(saved?.motion)){
      p.motion=typeof saved?.parallel==='boolean'?(saved.parallel?'shift':'orbit'):p.yaw||p.pitch?'orbit':'turn';
    }
    return p;
  };
  view.sceneDepth=Number.isFinite(m.sceneDepth)?clip(m.sceneDepth,0,100):portrait&&emptyPerson&&!m.selected?70:0;
  if(portrait)$('tool').value='lamp';
  else{
    view.pose=readPose(m.pose);view.subject=obj(m.subject,view.subject);
    shots=(m.shots||[]).slice(0,100).map(readPose);updateShots();
    $('tool').value=Array.from($('tool').options).some(o=>o.value===m.tool)?m.tool:'camera';
  }
  view.fill=/^#[0-9a-f]{6}$/i.test(m.fill)?m.fill:'#26272a';$('fill').value=view.fill;
  view.originalLight=clip(Number(m.originalLight??75),0,100);$('markers').checked=m.markers!==false;
  $('lens').value=view.pose.fisheye?'fish':Array.from($('lens').options).some(o=>o.value===String(view.pose.focal))?String(view.pose.focal):'custom';
  texts=(m.texts||[]).slice(0,100).map(t=>obj(t,{value:'',x:.5,y:.5,color:'#ffffff',size:7}));
  refresh();
}
if(portrait)mountPresets({
  read:()=>view&&({subjectRelative:true,lamps:view.lamps,originalLight:view.originalLight,selected}),
  apply:p=>{
    view.lamps=p.lamps.map(l=>{
      const lamp={...newLamp(),...l};
      return p.subjectRelative?lamp:view.relativeLamp(lamp);
    });
    view.originalLight=clip(p.originalLight??75,0,100);
    selected=clip(p.selected||0,0,view.lamps.length-1);refresh();
  },
  status,blocked:()=>working||!!pickMode
});
else $('saveScene').onclick=()=>action(async()=>{
  await svgReady;
  const src=svgDoc?new Blob([new XMLSerializer().serializeToString(svgDoc)],{type:'image/svg+xml'}):originalFile;
  const meta=new TextEncoder().encode(JSON.stringify({...sceneInfo(src),...creationControls()}));
  const header=new Uint8Array(16);header.set(new TextEncoder().encode(guideFiles.length===1?'OL01':'OL02'));
  const lens=new DataView(header.buffer);[meta.length,src.size,guideFiles.reduce((n,f)=>n+f.size,0)].forEach((n,i)=>lens.setUint32(4+i*4,n));
  const bytes=new Uint8Array(await new Blob([header,meta,src,...guideFiles]).arrayBuffer());
  const r=await api.studioSaveScene(bytes);if(!r.ok&&!r.canceled)throw new Error(r.error);
  status(r.canceled?'已取消保存':'已保存场景，可重新打开并继续调灯');
});
export async function output(destination){
  if(!view)return;
  let aligned='';
  if(cap&&portrait&&destination==='current'){
    status('正在核对 PS 当前人物位置…');
    aligned=await verifyPortrait(api,cap,source,view);
    $('original').dataset.dirty='1';schedule();
  }
  const save=destination==='save';
  let target;
  if(!cap&&destination==='current'){
    status('正在确认 PS 目标画布…');
    const reply=await api.studioOutput({mode,destination:'target'});
    if(!reply.ok)throw Error(reply.error);
    target={...reply.target,placement:$('placeSize').value};
  }
  await svgReady;
  const onlyLight=portrait&&view.atOriginalCamera()&&destination==='current'&&!!cap;
  const w=source.width,h=source.height;
  if(onlyLight&&!view.lamps.some(l=>l.enabled&&l.power>0))throw new Error('请先开启至少一盏灯');
  status('正在按原尺寸渲染');await new Promise(r=>requestAnimationFrame(r));
  let blob;
  if(!onlyLight&&originalView()&&!texts.length&&originalFile.type==='image/png')blob=originalFile;
  else {
    const c=canvas2d(w,h),context=c.getContext('2d');if(!context)throw new Error('原尺寸画布分配失败');
    const plain=originalView()&&!onlyLight;
    if(plain)context.drawImage(source,0,0);

    try{
      for(let y=0;!plain&&y<h;y+=1536)for(let x=0;x<w;x+=1536){
        const tw=Math.min(1536,w-x),th=Math.min(1536,h-y);
        view.camera.setViewOffset(w,h,x,y,tw,th);
        view.draw(tw,th,onlyLight);context.drawImage(view.renderer.domElement,x,y);
      }
      if(!portrait)for(const t of texts){
        context.font=(h*t.size/100)+'px Microsoft YaHei, sans-serif';context.textBaseline='top';context.fillStyle=t.color;context.fillText(t.value,t.x*w,t.y*h);
      }
      blob=await pngBlob(c);
    }finally{view.camera.clearViewOffset();schedule();}
  }
  if(!save)status('正在贴回 PS 图层…');
  const result=await api.studioOutput({mode,bytes:new Uint8Array(await blob.arrayBuffer()),capture:cap,save,destination,target});
  if(!result.ok&&!result.canceled)throw new Error(result.error);
  const placed=result.frame?' · '+result.frame.width+' × '+result.frame.height+(result.frame.overflow?' · 部分超出画布':''):'';
  status(result.canceled?'已取消保存':save?'已保存原尺寸 PNG':(aligned?aligned+' · ':'')+'已贴回 PS 新图层'+placed);
}
$('place').onclick=()=>action(()=>output('current'));

new ResizeObserver(schedule).observe($('stage'));
window.addEventListener('pagehide',()=>{api.cardTaskBusy(false);if(request)api.studioMapChoice({id:request,cancel:true});releaseCap();map?.dispose();view?.dispose();source?.close();});
updateButtons();
function setPickMode(mode,message) {
  pickMode=mode;updateButtons();schedule();
  if(message)status(message);
}
function paintCutPreview(canvas,w,h,mask,checker=true) {
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!mask){ctx.drawImage(source,0,0,w,h);return;}
  ctx.drawImage(mask,0,0,w,h);
  const alpha=ctx.getImageData(0,0,w,h);
  for(let i=0;i<alpha.data.length;i+=4)alpha.data[i+3]=alpha.data[i]*alpha.data[i+3]/255;
  ctx.putImageData(alpha,0,0);
  ctx.globalCompositeOperation='source-in';ctx.drawImage(source,0,0,w,h);
  ctx.globalCompositeOperation='source-over';
  if(!checker)return;
  ctx.globalCompositeOperation='destination-over';
  for(let y=0;y<h;y+=14)for(let x=0;x<w;x+=14){
    ctx.fillStyle=((x+y)/14)%2?'#515258':'#343539';ctx.fillRect(x,y,14,14);
  }
  ctx.globalCompositeOperation='source-over';
}
async function paddedSelection(wire,mask) {
  const k=Math.min(1,2048/Math.max(wire.width,wire.height));
  const c=canvas2d(Math.max(1,Math.round(wire.width*k)),Math.max(1,Math.round(wire.height*k)));
  const ctx=c.getContext('2d'),[x,y,w,h]=wire.rect;
  ctx.fillStyle='black';ctx.fillRect(0,0,c.width,c.height);
  ctx.drawImage(mask,x*c.width,y*c.height,w*c.width,h*c.height);
  return new Uint8Array(await (await pngBlob(c)).arrayBuffer());
}
function pickAt(e) {
  const r=$('frame').getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  if(!r.width||!r.height||![x,y].every(v=>v>=0&&v<=1))return;
  action(async()=>{
    status('正在本机识别点选的物体');
    const k=Math.min(1,2048/Math.max(source.width,source.height));
    const c=canvas2d(Math.max(1,Math.round(source.width*k)),Math.max(1,Math.round(source.height*k)));
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height);
    const result=await api.studioPick({x,y,w:c.width,h:c.height,rgba:pixels.data});
    if(!result.ok)throw Error(result.error||'未识别到物体');
    const mask=result.mask;
    for(let i=0;i<mask.length;i++){const j=i*4;pixels.data[j]=pixels.data[j+1]=pixels.data[j+2]=mask[i];pixels.data[j+3]=255;}
    ctx.putImageData(pixels,0,0);pendingMask=c;
    setPickMode('confirm','检查棋盘格上的抠图边缘，确认后用于下一次生成');
  });
}
$('pick').onclick=()=>{pendingMask=null;setPickMode('point','请在原图上点一下要抠出的物体');};
$('saveCut').onclick=()=>action(async()=>{
  const mask=pickMode==='confirm'?pendingMask:inspectionMask();
  if(!mask)return;
  const c=canvas2d(source.width,source.height);
  paintCutPreview(c,c.width,c.height,mask,false);
  const bytes=new Uint8Array(await (await pngBlob(c)).arrayBuffer());
  const result=await api.studioOutput({mode,cutout:true,save:true,bytes});
  if(!result.ok&&!result.canceled)throw Error(result.error);
  status(result.canceled?'已取消保存':'已按原尺寸保存透明主体');
});
$('inspectCut').onclick=()=>setPickMode('inspect',view&&inspectionMask()===view.maps[2]?'当前场景的主体抠图':'已选主体抠图');
$('cancelPick').onclick=()=>{pendingMask=null;setPickMode('',chosenMask?'已保留点选主体':'已返回画面');};
async function applyPortraitMask(mask){
  const image=await createImageBitmap(guideFiles[2]);
  const c=canvas2d(image.width,image.height);image.close();
  const ctx=c.getContext('2d'),[x,y,w,h]=guideRect;
  ctx.fillStyle=mask?'black':'white';ctx.fillRect(0,0,c.width,c.height);
  if(mask)ctx.drawImage(mask,x*c.width,y*c.height,w*c.width,h*c.height);
  const blob=await pngBlob(c),[map]=await loadGuideMaps([blob],guideRect);
  view.setPortraitMatte(map);guideFiles[2]=blob;appliedSelection=chosenMask=mask;pendingMask=null;
  setPickMode('',mask?'已用本地抠图限定打光范围':'已恢复整图打光');
  await saveCreation();
}
$('resetPick').onclick=()=>action(async()=>{
  if(portrait&&emptyPerson&&view)return applyPortraitMask(null);
  pendingMask=chosenMask=null;setPickMode('','下次生成自动识别主体');
  await saveCreation();
});
$('confirmPick').onclick=()=>action(async()=>{
  if(portrait&&emptyPerson&&view)return applyPortraitMask(pendingMask);
  chosenMask=pendingMask;pendingMask=null;setPickMode('','已选定主体，点击开始生成');
  await saveCreation();
});
$('tool').addEventListener('change',draft.changed);
$('svgTextList').addEventListener('change',draft.changed);
$('clearDraft').onclick=()=>$('clearDialog').showModal();
$('keepDraft').onclick=()=>$('clearDialog').close();
$('confirmClear').onclick=()=>action(async()=>{
  $('clearDialog').close();
  await draft.clear();
  releaseCap();clearView();source?.close();source=originalFile=svgDoc=null;svgNodes=[];svgRevision++;
  chosenMask=appliedSelection=pendingMask=null;pickMode='';drag=null;
  $('original').width=0;$('original').dataset.dirty='1';$('cutPreview').hidden=true;
  $('svgControls').hidden=true;$('svgTextList').replaceChildren();$('svgText').value='';
  $('empty').hidden=false;refresh();status('已清空本卡草稿');
});
setBusy(true);
draft.restore(restoreCreation).catch(e=>status('无法恢复上次创作 · '+e.message))
  .finally(()=>{setBusy(false);window.__fireRelight=generate;});
