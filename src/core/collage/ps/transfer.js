'use strict'
const exec=require('node:util').promisify(require('node:child_process').execFile)
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const L=require('../../../renderer/collage/layout')
const slash=s=>s.replaceAll('\\','/')
async function send(q){
 const plan=path.join(os.tmpdir(),'orange-board-'+randomUUID()+'.json')
 try{
  await fs.writeFile(plan,JSON.stringify(q).replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029'))
  const {stdout}=process.platform==='darwin'?await require('../../editor-mac').transfer(__dirname,plan):await exec('powershell.exe',['-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',path.join(__dirname.replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep),'send.ps1')],{
   env:{...process.env,BOARD_PLAN:plan,BOARD_RESTORE:q.step==='start'||q.step==='all'?'1':'0'},windowsHide:true,timeout:40000,maxBuffer:1024*1024
  })
  const [result,a,b]=stdout.trim().split('|')
  if(result!=='OK')throw Error(a==='OFFLINE'?'请先打开 Photoshop。':a?.includes('CHANGED')?'目标文档已变化，请刷新后重试。':'Photoshop 未完成操作 · '+(a||'请先结束编辑'))
  return {id:+a,group:+b}
 }catch(e){if(e.killed)throw Error('Photoshop 响应超时，请检查临时排版文档。');throw e}
 finally{await fs.unlink(plan).catch(()=>{})}
}
async function makePlan(c,images,options){
 const t=L.calc(c,images)
 const {target,output,transparent}=options
 const w=target?.w||t.w,h=target?.h||t.h
 const scale=Math.min(w/t.w,h/t.h),ox=(w-scale*t.w)/2,oy=(h-scale*t.h)/2
 const items=[]
 for(const [i,m] of images.entries()){
  const b=t.rects[i],p=L.crop(m,b,c),src=m.native||m.file
  const stat=await fs.stat(m.file).catch(()=>null)
  if(!stat||stat.size!==m.size||stat.mtimeMs!==m.stamp)throw Error(m.name+' 源文件已变化，请重新导入。')
  const pixelBox={x:ox+(b.x+p.dx)*scale,y:oy+(b.y+p.dy)*scale,pw:p.dw,ph:p.dh,scale}
  items.push({pixelBox,file:slash(src),name:String(i+1).padStart(2,'0')+'  '+m.name.slice(0,180),index:i+1,
   x:ox+(b.x+p.dx-p.sx*p.dw/p.sw)*scale,y:oy+(b.y+p.dy-p.sy*p.dh/p.sh)*scale,
   w:m.w*p.dw/p.sw*scale,h:m.h*p.dh/p.sh*scale,radius:c.r*scale,
   box:{x:ox+b.x*scale,y:oy+b.y*scale,w:b.w*scale,h:b.h*scale}})
 }
 return {sheetBox:{x:ox,y:oy,pw:t.w,ph:t.h,scale},w,h,title:'来福 · 自动排版 '+randomUUID().slice(0,6),target:target?.id||0,depth:options.depth||8,
  output:output?slash(output):'',count:items.length,bg:transparent?'transparent':c.bg,items}
}
async function transfer(c,images,opts,progress,stop){
 const {items,sheetBox,...head}=await makePlan(c,images,opts)
 const files=[]
 async function add(item,scope,area){
  if(!opts.stamp)return
  const layers=await opts.stamp(scope,area.pw,area.ph,true)
  for(const layer of layers){
   const file=path.join(os.tmpdir(),'orange-mark-'+randomUUID()+'.png')
   files.push(file)
   await fs.writeFile(file,layer.png)
   const kind=layer.kind==='image'?'图片水印':'文字水印'
   const clip=scope==='photo'
   const name=(clip?String(item.index).padStart(2,'0'):'整版')+' · '+kind
   item.marks.push({file:slash(file),name,clip,opacity:layer.opacity,x:area.x,y:area.y,w:area.pw*area.scale,h:area.ph*area.scale})
   head.count++
  }
 }
 let tmp
 try{
  progress(0,items.length)
  tmp=await send({...head,step:'start'})
  for(let i=0;i<items.length;i++){
   if(stop())throw Error('已停止传送。')
   const item=items[i]
   item.marks=[]
   await add(item,'photo',item.pixelBox)
   if(i===items.length-1)await add(item,'sheet',sheetBox)
   if(stop())throw Error('已停止传送。')
   await send({...head,...tmp,step:'part',items:[item]})
   progress(i+1,items.length)
  }
  if(stop())throw Error('已停止传送。')
  await send({...head,...tmp,step:'finish'})
  return head.title
 }catch(e){
  if(tmp)await send({...head,...tmp,step:'discard'}).catch(()=>{})
  throw e
 }finally{
  for(const file of files)await fs.unlink(file).catch(()=>{})
 }
}
module.exports={transfer,send,makePlan}
