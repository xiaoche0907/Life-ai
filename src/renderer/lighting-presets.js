import { lampRGB,newLamp } from './lighting-view.js';

const key='studio.portrait.positions.v1';
const $=id=>document.getElementById(id);
async function readOldLights(file){
  const header=new DataView(await file.slice(0,16).arrayBuffer());
  const sig=new TextDecoder().decode(new Uint8Array(header.buffer,0,4)),length=header.getUint32(4);
  if(!['OL01','OL02'].includes(sig)||length>2e6||16+length+header.getUint32(8)+header.getUint32(12)!==file.size)throw Error('无效的场景');
  const data=JSON.parse(await file.slice(16,16+length).text());
  if(data.mode!=='portrait'||!Array.isArray(data.lamps)||!data.lamps.length||data.lamps.length>8)throw Error('没有可导入的人像灯光');
  const lamps=data.lamps.map(l=>{
    const clean=newLamp();
    for(const [key,defaultValue] of Object.entries(clean)){
      if(typeof l[key]===typeof defaultValue&&(typeof defaultValue!=='number'||Number.isFinite(l[key])))clean[key]=l[key];
    }
    return clean;
  });
  return {subjectRelative:data.subjectRelative===true,lamps,originalLight:Number.isFinite(data.originalLight)?data.originalLight:75,selected:0};
}
export function mountPresets({read,apply,status,blocked}){
  const panel=$('presets'),list=$('presetList'),dialog=$('presetDialog'),input=$('presetName');
  let remove=null;
  function entries(){
    const data=JSON.parse(localStorage.getItem(key)||'[]');
    return data.filter(p=>typeof p.name==='string'&&p.lamps?.length>0&&p.lamps.length<=8);
  }
  function render(){
    list.replaceChildren();
    const data=entries();
    if(!data.length)list.textContent='保存光位后，可在这里一键调用';
    for(const p of data){
      const item=document.createElement('div'),use=document.createElement('button'),del=document.createElement('button');
      const name=document.createElement('span');name.textContent=p.name;name.className='presetLabel';
      use.title='调用「'+p.name+'」 · '+p.lamps.length+' 盏灯';
      const swatch=document.createElement('span');swatch.className='presetSwatch';
      const colors=p.lamps.map(l=>'rgb('+lampRGB(l).map(c=>Math.round(c*255)).join(',')+')');
      swatch.style.background=colors.length===1?colors[0]:'conic-gradient('+colors.map((c,i)=>c+' '+i*100/colors.length+'% '+(i+1)*100/colors.length+'%').join(',')+')';
      use.append(swatch,name);
      use.onclick=()=>{
        if(blocked())return;
        if(!read())return status('请先生成打光场景或打开已有场景');
        apply(structuredClone(p));status('已调用「'+p.name+'」 · '+p.lamps.length+' 盏灯');
      };
      del.className='presetRemove';del.textContent='×';del.title='删除「'+p.name+'」';
      del.setAttribute('aria-label',del.title);
      del.onclick=()=>{if(!blocked())edit(p);};
      item.append(use,del);list.append(item);
    }
  }
  function edit(p){
    remove=p||null;
    input.hidden=input.disabled=!!p;
    $('presetTitle').textContent=p?'删除光位「'+p.name+'」？':'保存光位';
    $('presetConfirm').textContent=p?'删除':'保存';
    if(!p){
      const names=new Set(entries().map(v=>v.name));let i=1;
      while(names.has('光位 '+i))i++;
      input.value='光位 '+i;
    }
    dialog.showModal();
    if(p)$('presetCancel').focus();else input.select();
  }
  $('presetCancel').onclick=()=>dialog.close();
  $('presetForm').onsubmit=e=>{
    e.preventDefault();
    if(blocked())return;
    try{
      let items=entries();
      if(remove)items=items.filter(v=>v.id!==remove.id);
      else{
        const name=input.value.trim();
        if(!name||items.some(p=>p.name===name)){input.setCustomValidity(name?'名称已存在，请换一个名称':'请输入光位名称');input.reportValidity();return;}
        const scene=read();if(!scene?.lamps.length)return;
        items.unshift({id:crypto.randomUUID(),name,...scene});
      }
      localStorage.setItem(key,JSON.stringify(items));
      status(remove?'已删除「'+remove.name+'」':'已保存「'+input.value.trim()+'」');
      render();list.scrollLeft=0;
    }catch{status('无法保存光位，请检查本地存储空间');}
    dialog.close();
  };
  input.oninput=()=>input.setCustomValidity('');
  dialog.onclose=()=>input.setCustomValidity('');
  $('importLights').onclick=()=>{if(!blocked())$('presetFiles').click();};
  $('presetFiles').onchange=async()=>{
    const files=Array.from($('presetFiles').files);
    $('presetFiles').value='';
    if(!files.length||blocked())return;
    const imported=[];
    for(const file of files){
      try{imported.push({name:file.name.replace(/\.orange-light$/i,'').slice(0,32),...await readOldLights(file)});}catch{}
    }
    try{
      const items=entries();let added=0;
      for(const p of imported){
        if(items.some(v=>!!v.subjectRelative===p.subjectRelative&&v.name===p.name&&v.originalLight===p.originalLight&&JSON.stringify(v.lamps)===JSON.stringify(p.lamps)))continue;
        let name=p.name,i=1;
        while(items.some(v=>v.name===name))name=p.name+' '+(++i);
        items.push({...p,name,id:crypto.randomUUID()});added++;
      }
      if(added){localStorage.setItem(key,JSON.stringify(items));render();list.scrollLeft=list.scrollWidth;}
      status('已导入 '+added+' 组光位'+(added<files.length?'，已跳过重复或无效的人像场景':''));
    }catch{status('无法导入光位，请检查本地存储空间');}
  };
  $('saveScene').textContent='保存光位';
  $('saveScene').onclick=()=>{
    if(!read()?.lamps.length)return status('请先添加一盏灯');
    edit();
  };
  list.onwheel=e=>{if(list.scrollWidth>list.clientWidth){e.preventDefault();list.scrollLeft+=e.deltaY||e.deltaX;}};
  panel.hidden=false;
  try{render();}catch{status('光位预设读取失败');}
}
