const path=require('node:path'),fs=require('node:fs/promises'),sharp=require('sharp')
const {randomUUID}=require('node:crypto')
const {imageInfo}=require('./render')
const safe=id=>{if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('项目编号无效');return id}
module.exports=function projects(base,pool,archive){
 const root=path.join(base,'projects')
 const dir=id=>path.join(root,safe(id))
 const json=id=>path.join(dir(id),'project.json')
 const read=async id=>JSON.parse(await fs.readFile(json(id),'utf8'))
 const write=async obj=>{
  const file=json(obj.id),tmp=file+'.tmp'
  await fs.writeFile(tmp,JSON.stringify(obj))
  await fs.rename(tmp,file)
 }
 async function list(){
  const ids=await archive.ids(),out=[]
  for(const id of ids)try{
   const {title,updated,files,thumb,state,page}=await archive.read(id)
   out.push({id,title,updated,n:files.length,thumb,w:state.c.w,h:state.c.h,style:state.c.style,pages:Math.ceil(files.length/(state.c.style==='custom'?state.c.tiles.length:state.perPage||80)),page})
  }catch{}
  return out.sort((a,b)=>b.updated-a.updated)
 }
 async function persist({id,title,state,page,cover},items){
  const folder=dir(id)
  await fs.mkdir(folder,{recursive:true})
  let files=[]
  for(const [i,row] of state.images.entries()){
   const im=items[i]
   if(!im)throw Error('素材已释放')
   const key=safe(im.key||im.id),ext=path.extname(im.file)
   const local=path.join(folder,key+ext)
   if(im.file!==local){
    const stat=await fs.stat(im.file)
    if(stat.size!==im.size||stat.mtimeMs!==im.stamp)throw Error(im.name+' 已改变，请重新添加')
    await fs.copyFile(im.file,local)
    if(im.native)await fs.copyFile(im.native,local+'.psd')
    const copy=await fs.stat(local)
    im.origin=im.origin||im.file
    im.file=local;im.stamp=copy.mtimeMs;im.key=key
    if(im.native)im.native=local+'.psd'
   }
   files.push({key,ext,source:im.source,name:im.name,native:!!im.native,order:row.seq??i,origin:im.source==='本地'?im.origin:null})
  }
  const prev=await read(id).catch(()=>null)
  let thumb=cover||prev?.thumb
  if(!cover&&(!thumb||prev.files[0].key!==files[0].key)){
   const buf=await sharp(items[0].file,{limitInputPixels:320000000}).autoOrient().resize(132,98).jpeg({quality:76}).toBuffer()
   thumb='data:image/jpeg;base64,'+buf.toString('base64')
  }
  await write({id,title:prev?.title||title,updated:Date.now(),files,state,page,thumb})
  return id
 }
 async function open(id){
  const item=await read(id)
  const rows=item.state.images
  let entries=[]
  for(const [i,m] of item.files.entries()){
   if(!/^\.[a-z0-9]+$/i.test(m.ext))throw Error('素材格式无效')
   const file=path.join(dir(id),safe(m.key)+m.ext)
   const uid=randomUUID(),{preview,...info}=await imageInfo(file,uid,m.name,m.source)
   info.key=m.key;info.origin=m.origin
   if(m.native)info.native=file+'.psd'
   pool.set(uid,info);rows[i].id=uid
   entries.push({id:uid,w:info.w,h:info.h,source:m.source,name:m.name,order:m.order,preview,face:info.face,native:!!info.native})
  }
  return {state:item.state,page:item.page,title:item.title,entries}
 }
 async function action({op,id,title}){
  if(op==='list')return list()
  if(op==='delete')return archive.trash(id)
  await archive.ensure(id)
  if(op==='open')return open(id)
  if(op==='rename'&&title.trim()){const item=await read(id);item.title=title.trim().slice(0,60);await write(item)}
 }
 return {persist,action}
}
