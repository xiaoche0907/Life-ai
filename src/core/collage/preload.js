'use strict'
const {contextBridge,ipcRenderer,webUtils}=require('electron')
let editing=false,changed=false
const emitState=()=>ipcRenderer.send('board:state',editing,changed)
const api={
 onStamp:fn=>ipcRenderer.on('board:stamp',async(_,id,data)=>{
  try{ipcRenderer.send('board:stampResult',id,await fn(data))}
  catch(e){ipcRenderer.send('board:stampResult',id,null,e.message||'水印生成失败')}
 }),
 pathOf:file=>webUtils.getPathForFile(file),
 progress:fn=>ipcRenderer.on('board:progress',(_,i,n,detail)=>fn(i,n,detail)),
 blocked:fn=>ipcRenderer.on('board:blocked',()=>fn()),
 editor:v=>{editing=!!v;emitState()},
 dirty:v=>{changed=!!v;emitState()}
}
for(const topic of ['window','select','file','samples','demo','list','capture','export','reveal','dropIds','logo','publish','stop','saveProject','project']){
 api[topic]=async(...args)=>{
  const r=await ipcRenderer.invoke('board:'+topic,...args)
  if(r.error)throw Error(r.error)
  return r.value
 }
}
contextBridge.exposeInMainWorld('board',api)
