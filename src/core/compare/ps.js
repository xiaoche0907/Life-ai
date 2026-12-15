'use strict'
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const {randomUUID}=require('node:crypto')
const errors={
 OFFLINE:'请先打开 Photoshop，确保两个程序使用相同权限运行',
 EMPTY:'请先在 Photoshop 打开一份文档',CHANGED:'文档或图层已变动，请刷新列表',
 BUSY:'Photoshop 未响应，请结束编辑或关闭弹窗后重试',
 CAPTURE:'无法读取该层，请检查图层是否为空，或尝试「合成至此层」'
}
const script=path.join(__dirname,'../../native/compare/photoshop.ps1').replace('app.asar','app.asar.unpacked')
let busy=false
module.exports=async function photoshop({mode='list',doc=0,id=0}={}){
 if(process.platform!=='win32')throw Error('当前仅 Windows 支持抓取 PS 图层，请拖入图片')
 if(busy)throw Error('正在读取 Photoshop，请稍候')
 if(!['list','merged','only','through'].includes(mode)||![doc,id].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('无效的图层选择')
 const file=path.join(os.tmpdir(),'OrangeCompare-'+randomUUID()+'.png')
 busy=true
 try{
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-STA','-File',script],{
   env:{...process.env,OC_DOC:String(doc),OC_LAYER:String(id),OC_MODE:mode,OC_PNG:file},windowsHide:true,timeout:42000,maxBuffer:12*1024*1024
  })
  const text=stdout.trim()
  if(text.startsWith('ERR:'))throw Error(errors[text.slice(4)]||'读取失败')
  if(mode==='list'){
   const [header,...rows]=text.split(/\r?\n/)
   const [tag,document,active,name,w,h]=header.split('\t')
   if(tag!=='DOC')throw Error('未收到 PS 图层列表')
   const layers=rows.filter(Boolean).map(row=>{
    const [key,depth,group,visible,title]=row.split('\t')
    return {id:+key,depth:+depth,group:group==='1',visible:visible==='1',name:decodeURIComponent(title)}
   })
   return {id:+document,active:+active,name:decodeURIComponent(name),w:+w,h:+h,layers}
  }
  if(text!=='OK')throw Error('未收到 PS 图层图片')
  return await fs.readFile(file)
 }catch(e){
  if(e.killed||e.code==='ETIMEDOUT')throw Error('Photoshop 读取超时，请等待 PS 空闲后重试')
  if(e.code)throw Error('读取 Photoshop 失败，请检查临时目录与运行权限')
  throw e
 }finally{busy=false;await fs.unlink(file).catch(()=>{})}
}
