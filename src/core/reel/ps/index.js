const path=require('node:path')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const errors={
 offline:'未连接 Photoshop。请打开 PS，并确保两边运行权限一致。',
 empty:'Photoshop 当前没有打开的文档。',
 busy:'Photoshop 正忙。请先完成编辑或关闭弹窗，再点刷新。',
 changed:'文件或图层已经变化，请刷新后重选。',
 capture:'这项无法单独成像，试试「合成至此层」或整份文档。'
}
let reading=false
module.exports=async function read({mode,doc=0,layer=0,trim=true,native=false,proof=false},dest=''){
 if(reading)throw Error('正在读取 Photoshop，请稍候。')
 if(!['docs','layers','merged','isolated','through'].includes(mode)||![doc,layer].every(Number.isSafeInteger))throw Error('选择信息已失效')
 reading=true
 try {
  const input=JSON.stringify({mode,doc,layer,trim:!!trim,keepNative:!!native,proof:!!proof})
  const {stdout}=process.platform==='darwin'?await require('../../editor-mac').snapshot(__dirname,input,dest):await exec('powershell.exe',['-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep),'read.ps1')],{
   env:{...process.env,BOARD_PNG:dest,BOARD_INPUT:input},windowsHide:true,timeout:36000,maxBuffer:4*1024*1024
  })
  const result=stdout.trim()
  if(result.startsWith('ERR:'))throw Error(errors[result.slice(4)]||errors.busy)
  if(mode==='docs'||mode==='layers'){
   if(!result)return []
   return result.split(/\r?\n/).map(line=>{
    const [id,name,a,b,c,d,mask,kind,clip,full,base]=line.split('\t')
    if(!name||!Number.isInteger(+id))throw Error(errors.busy)
    return {id:+id,name:decodeURIComponent(name),...(mode==='docs'?{w:+a,h:+b,active:c==='1'}:
     {depth:+a,group:b==='1',visible:c==='1',active:d==='1',mask:+mask,kind:+kind,clip:clip==='1',full:full==='1',base:base==='1'})}
   })
  }
  if(result!=='OK')throw Error(errors.capture)
  return true
 }catch(e){
  if(e.killed)throw Error('Photoshop 响应超时，请等它空闲再重试。')
  if(e.code)throw Error(errors.busy)
  throw e
 }finally{reading=false}
}
