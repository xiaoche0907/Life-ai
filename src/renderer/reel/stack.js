'use strict'
const Stack=(()=>{
 function smart(ls){
  const rows=[],bottom=ls.filter(l=>!l.depth).reverse()
  const base=bottom.find(l=>l.base&&l.full)||bottom.find(l=>l.full&&!l.group&&!l.clip&&!l.mask&&[1,5].includes(l.kind))
  const top=ls.find(l=>l.visible&&!l.depth)
  for(let i=0;i<ls.length;){
   const l=ls[i]
   let end=i+1
   while(end<ls.length&&ls[end].depth>l.depth)end++
   if(!l.visible&&l!==base){i=end;continue}
   const children=ls.slice(i+1,end),count=children.filter(x=>x.visible&&!x.group).length
   if(l.group&&!l.mask&&!l.clip&&children.some(x=>x.mask&&x.visible&&x.group)){i++;continue}
   if(l.group&&!count){i=end;continue}

   if(l.kind===2&&l!==top){i=end;continue}
   const row={...l,children:children.filter(x=>!x.group).length,count,origin:l===base,final:l===top}
   rows.push(row);i=end
  }
  if(!rows.some(l=>l.final)&&top)rows.unshift({...top,final:true})

  let clipped=false
  return rows.filter(l=>{
   const skip=clipped&&!l.origin
   clipped=!!l.clip
   return !skip
  }).reverse()
 }
 function label(l,i){
  if(l.final)return '修后'
  if(l.origin)return '修前'
  if(/^temp[_ -]?(raw|image)|^[0-9a-f-]{24,}/i.test(l.name))return l.mask||l.stage?.mask?'局部调整':'步骤 '+String(i+1).padStart(2,'0')
  return l.name
 }
 function request(l,doc,smartMode=true,mode='through'){
  return {name:l.name,ps:{doc,layer:l.id,mode:smartMode&&l.final?'merged':mode},stage:smartMode?{origin:!!l.origin,final:!!l.final,mask:l.mask,group:l.group,kind:l.kind}:null}
 }
 return {smart,label,request}
})()
if(typeof module!=='undefined')module.exports=Stack
