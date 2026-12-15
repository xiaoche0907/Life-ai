const exec=require('node:util').promisify(require('node:child_process').execFile)
const path=require('node:path')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function signal(action){
 if(process.platform==='darwin')return require('../../editor-mac').signal(action)
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep),'connect.ps1')],{
  env:{...process.env,BOARD_ACTION:action},windowsHide:true,timeout:5500,maxBuffer:16384
 })
 return stdout.trim()
}
async function connect(cancel=()=>false,send=signal){
 const end=Date.now()+41000
 let action='connect'
 while(Date.now()<end){
  if(cancel())throw Error('已停止连接 Photoshop。')
  const result=await send(action)
  if(result==='OK')return
  if(result==='MISSING')throw Error('找不到 Photoshop。请确认已安装，或手动启动后重试。')
  if(result==='BUSY')throw Error('Photoshop 暂时不可用，请先完成正在进行的操作。')
  action='poll'
  await sleep(650)
 }
 throw Error('Photoshop 还没有就绪。请等启动完成，确认两边运行权限一致，再点「分层到 PS」。')
}
module.exports={connect,focus:()=>signal('focus'),signal}
