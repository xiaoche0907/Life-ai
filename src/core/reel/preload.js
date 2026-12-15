const {contextBridge,ipcRenderer,webUtils}=require('electron')
const api={file:f=>webUtils.getPathForFile(f),onClose:fn=>ipcRenderer.on('reel:closing',()=>fn())}
api.project=(open,dirty,running)=>ipcRenderer.send('reel:state',open,dirty,running)
api.onPause=fn=>ipcRenderer.on('reel:pause',()=>fn())
api.onFiles=fn=>{ipcRenderer.on('reel:open-files',(_,files)=>fn(files))}
for(const key of ['readyForFiles','list','new','open','save','rename','trash','ps','proof','browse','add','audio','window','begin','write','end','abort','picture','full']){
 api[key]=async q=>{
  const r=await ipcRenderer.invoke('reel:'+key,q)
  if(r.error)throw Error(r.error)
  return r.value
 }
}
contextBridge.exposeInMainWorld('bridge',api)
