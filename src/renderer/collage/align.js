(function(root,make){
 if(typeof module==='object')module.exports=make()
 else root.fitEdges=make()
})(this,function(){
 'use strict'

 function group(direction,children,g){
  if(children.length===1)return children[0]
  let a=0,b=g*(children.length-1)
  if(direction==='x'){
   for(const t of children){a+=t.a;b+=t.b}
  }else{
   for(const t of children){a+=1/t.a;b-=t.b/t.a}
   a=1/a;b=-a*b
  }
  return {a,b,direction,children}
 }
 function build(plan,images,g,cursor){
  if(typeof plan==='number'){
   const idx=cursor.i++,m=images[idx]
   return {idx,a:m.w/m.h,b:0}
  }
  return group(plan.d,plan.kids.map(k=>build(k,images,g,cursor)),g)
 }
 function solve(plan,images,box,g){
  const tree=build(plan,images,g,{i:0})
  const H=Math.min(box.h,(box.w-tree.b)/tree.a),W=tree.a*H+tree.b
  if(!(H>=1&&W>=1&&W<=box.w+.001))return null
  const rects=[]
  function fill(node,x,y,w,h){
   if(!node.children){
    const left=Math.round(x),top=Math.round(y)
    const r={x:left,y:top,w:Math.round(x+w)-left,h:Math.round(y+h)-top,aligned:true}
    if(w<1||h<1||r.w<1||r.h<1)return false
    rects[node.idx]=r
    return true
   }
   for(const child of node.children){
    if(node.direction==='x'){
     const width=child.a*h+child.b
     if(!fill(child,x,y,width,h))return false
     x+=width+g
    }else{
     const height=(w-child.b)/child.a
     if(!fill(child,x,y,w,height))return false
     y+=height+g
    }
   }
   return true
  }
  if(!fill(tree,box.x+(box.w-W)/2,box.y+(box.h-H)/2,W,H))return null
  const area=rects.reduce((a,b)=>a+b.w*b.h,0),avg=area/images.length
  const variance=rects.reduce((a,b)=>a+Math.log(b.w*b.h/avg)**2,0)/rects.length
  return {bs:rects,score:1-area/(box.w*box.h)+.155*variance}
 }
 return {solve}
})

