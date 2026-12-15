'use strict'
;(()=>{
 const cover=$('#drop')
 let timer,receiving=false
 function clear(){
  clearTimeout(timer)
  cover.hidden=true
  document.body.classList.remove('fileOver')
 }
 function external(dt){
  return dt&&drag<0&&(dt.types.includes('Files')||dt.types.includes('text/uri-list')||dt.types.includes('text/plain')||dt.files.length)
 }
 function hover(e){
  const dt=e.dataTransfer
  if(!external(dt))return
  e.preventDefault()
  e.stopPropagation()
  dt.dropEffect=dt.effectAllowed==='link'?'link':'copy'
  if(modal.open||busy||receiving)return
  if(cover.hidden){
   const audio=Array.from(dt.items||[]).some(it=>/^(audio|video)\//.test(it.type))
   cover.textContent=audio?'松开导入配乐':'松开以导入图片或音频'
   cover.hidden=false
   document.body.classList.add('fileOver')
  }
  clearTimeout(timer);timer=setTimeout(clear,1800)
 }
 function filesFrom(dt){
  const files=Array.from(dt.files||[])
  if(!files.length)for(const item of Array.from(dt.items||[])){
   const f=item.kind==='file'?item.getAsFile():null
   if(f)files.push(f)
  }
  if(files.length)return files.map(f=>{
   let path=''
   try{path=api.file(f)}catch{}
   return {path,name:f.name,file:f,type:f.type}
  })
  const text=dt.getData('text/uri-list')||dt.getData('text/plain')
  return text.split(/\r?\n/).map(ReelMedia.localPath).filter(Boolean).map(path=>({path,name:path.split('\\').at(-1)}))
 }
 async function receive(entries){
  if(modal.open){$('#hint').textContent='请先关闭弹窗，再拖入文件';return}
  if(receiving||busy){toast('当前步骤完成后再拖入文件');return}
  receiving=true
  try{
   const photos=[],sounds=[],unknown=[]
   for(const f of entries){
    const kind=ReelMedia.kind(f.name,f.type)
    if(kind==='audio')sounds.push(f)
    else if(kind==='photo'&&f.path)photos.push({file:f.path})
    else unknown.push(f.name)
   }
   if(!sounds.length&&!photos.length){
    if(!entries.length)throw Error('拖入的内容没有提供可读取的文件。请从文件夹拖入本地音频，或点击音乐区选取文件。')
    throw Error('未识别「'+unknown[0]+'」。请拖入本地音频、视频或照片。')
   }
   const song=sounds[0]
   let file=song?.path
   if(song&&!file){
    if(!song.file?.size||song.file.size>128*1024*1024)throw Error('当前来源没有提供可用的本地路径，请把音频保存到文件夹后再拖入。')
    file={name:song.name,bytes:new Uint8Array(await song.file.arrayBuffer())}
   }
   if(!task)await enter()
   if(!task)return
   if(file)await chooseMusic(null,file)
   if(modal.open)return
   if(photos.length)await addFrames(photos)
   if(file&&!modal.open){
    const extra=sounds.length>1?' · 多首音乐仅使用第一首':''
    toast('已导入配乐 · '+track.name+extra)
   }else if(unknown.length&&!modal.open)toast('跳过 '+unknown.length+' 个不支持的文件')
  }catch(e){alertBox('无法导入文件',e.message)}
  finally{receiving=false}
 }
 const openPaths=paths=>receive(paths.map(path=>({path,name:path.split(/[\\/]/).at(-1)})))
 libraryReady.then(async()=>{
  api.onFiles(openPaths)
  const paths=await api.readyForFiles()
  if(paths.length)await openPaths(paths)
 }).catch(e=>toast(e.message))
 for(const type of ['dragenter','dragover'])window.addEventListener(type,hover,true)
 window.addEventListener('dragleave',e=>{if(!e.relatedTarget)clear()},true)
 window.addEventListener('dragend',clear,true)
 window.addEventListener('drop',e=>{
  clear()
  if(drag>=0)return
  e.preventDefault();e.stopPropagation()
  try{receive(filesFrom(e.dataTransfer))}catch(err){alertBox('拖入失败',err.message)}
 },true)
 window.addEventListener('paste',e=>{
  if(e.target.matches('input,textarea,[contenteditable]')||modal.open||!e.clipboardData?.files?.length)return
  e.preventDefault();receive(filesFrom(e.clipboardData))
 })
})()
