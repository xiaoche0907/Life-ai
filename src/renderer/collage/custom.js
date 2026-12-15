'use strict'
function paintSheet(canvas,c,items,t,limit=430,photos=null){
 const s=Math.min(limit/t.w,limit*.73/t.h)
 canvas.width=Math.max(1,Math.round(t.w*s));canvas.height=Math.max(1,Math.round(t.h*s))
 const ctx=canvas.getContext('2d')
 ctx.scale(s,s)
 if(c.bg!=='transparent'){ctx.fillStyle=c.bg;ctx.fillRect(0,0,t.w,t.h)}
 t.rects.forEach((b,i)=>{
  const m=items[i],img=photos?.[i]||$('#paper').children[i]?.querySelector('img')
  if(!m||!img?.naturalWidth)return
  const p=L.crop(m,b,c),u=img.naturalWidth/m.w,v=img.naturalHeight/m.h
  ctx.save();ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,c.r);ctx.clip()
  ctx.drawImage(img,p.sx*u,p.sy*v,p.sw*u,p.sh*v,b.x+p.dx,b.y+p.dy,p.dw,p.dh);ctx.restore()
 })
 Watermarks.draw(ctx,c,items,t,photos)
}
$('#variations').onclick=()=>{
 const items=media(),c=state.c,keys=new Set(),choices=[]
 for(let variant=0;variant<8&&choices.length<9;variant++)for(const style of ['smart','grid','lead','rows','masonry']){
  const cfg={...c,style,variant,columns:0,w:layout.w,h:layout.h}
  if(c.style==='strip'){cfg.w=c.w;cfg.h=c.h}
  const t=L.calc(cfg,items)
  if(variant>=t.count)continue
  const key=t.rects.map(b=>[b.x,b.y,b.w,b.h].map(x=>Math.round(30*x/Math.max(t.w,t.h))).join(',')).join('/')
  if(keys.has(key))continue
  choices.push({cfg,t});keys.add(key)
  if(choices.length===9)break
 }
 show('选择排版方案','<div class="versions"></div><p class="note">保持图片顺序，点击任一方案即可套用。可用 Ctrl + Z 恢复。</p>','large')
 choices.forEach(({cfg,t},index)=>{
  const btn=element('button','')
  btn.innerHTML='<div><canvas></canvas></div><span>'+String(index+1).padStart(2,'0')+'　'+styles[cfg.style][0]+'</span>'
  $('.versions').append(btn)
  paintSheet(btn.querySelector('canvas'),cfg,items,t)
  btn.onclick=()=>{
   modal.close();edit(()=>{if(c.style==='custom')state.perPage=c.tiles.length;state.c=cfg;zoom=1})
  }
 })
}
function toTiles(t){
 const W=t.w-2*t.pad+t.gap,H=t.h-2*t.pad+t.gap
 return t.rects.map(b=>({x:(b.x-t.pad)/W,y:(b.y-t.pad)/H,w:(b.w+t.gap)/W,h:(b.h+t.gap)/H}))
}
function seam(tiles,index,d){
 const size=d==='x'?'w':'h',cross=d==='x'?'y':'x',length=d==='x'?'h':'w'
 const cell=tiles[index],pos=cell[d]+cell[size],close=(x,y)=>Math.abs(x-y)<.00001
 let low=cell[cross],high=low+cell[length],edges=[]
 for(let k=0;k<=tiles.length;k++){
  const n=edges.length
  tiles.forEach((b,i)=>{
   const start=b[cross],end=start+b[length],before=close(b[d]+b[size],pos)
   if(!before&&!close(b[d],pos)||end<=low+.000001||start>=high-.000001||edges.some(e=>e.i===i))return
   edges.push({i,before});low=Math.min(low,start);high=Math.max(high,end)
  })
  if(n===edges.length)break
 }
 const min=Math.max(...edges.filter(e=>e.before).map(e=>tiles[e.i][d]+Math.min(.035,tiles[e.i][size]/2)))
 const max=Math.min(...edges.filter(e=>!e.before).map(e=>tiles[e.i][d]+tiles[e.i][size]-Math.min(.035,tiles[e.i][size]/2)))
 return {min,max,pos,edges,size}
}
function mergePair(a,b){
 const eq=(x,y)=>Math.abs(x-y)<.00001
 if(eq(a.x,b.x)&&eq(a.w,b.w)&&(eq(a.y+a.h,b.y)||eq(b.y+b.h,a.y)))return {...a,y:Math.min(a.y,b.y),h:a.h+b.h}
 if(eq(a.y,b.y)&&eq(a.h,b.h)&&(eq(a.x+a.w,b.x)||eq(b.x+b.w,a.x)))return {...a,x:Math.min(a.x,b.x),w:a.w+b.w}
}

$('#customLayout').onclick=()=>{
 const c=state.c,items=media(),start=page*perPage()
 let tiles=c.style==='custom'?structuredClone(c.tiles):items.length?toTiles(layout):[{x:0,y:0,w:1,h:1}]
 const original=structuredClone(tiles),cfg={...c,style:'custom',w:layout.w,h:layout.h,variant:0}
 let first=0,second=-1,move=null,editScale=1,t
 const back=[]
 show('自由模板','<div class="editorBar line"><button id="splitX">左右拆分</button><button id="splitY">上下拆分</button><button id="mergeTiles">合并两格</button><span class="grow"></span><button id="backCell" class="flat">撤销</button><button id="startOver" class="flat">还原</button></div>'+
 '<div id="studioPad"><div id="tileMap"><canvas></canvas><div id="guides"></div></div></div><p id="editorHint" class="note"></p><div class="line dialogFoot"><span id="tileCount" class="grow"></span><button id="cancel">取消</button><button class="primary" id="ok">套用排版</button></div>','large')
 const board=$('#tileMap'),pad=$('#studioPad'),guides=$('#guides')
 const remember=()=>back.push(structuredClone(tiles))
 function update(live=false){
  cfg.tiles=tiles;t=L.calc(cfg,tiles)
  editScale=Math.min((pad.clientWidth-26)/t.w,(pad.clientHeight-26)/t.h)
  board.style.width=t.w*editScale+'px';board.style.height=t.h*editScale+'px'
  paintSheet(board.querySelector('canvas'),cfg,items,t,live?650:1200)
  guides.replaceChildren()
  t.rects.forEach((b,i)=>{
   const box=element('div','tile'+(first===i||second===i?' marked':''))
   box.style.cssText='left:'+b.x*editScale+'px;top:'+b.y*editScale+'px;width:'+b.w*editScale+'px;height:'+b.h*editScale+'px'
   box.innerHTML='<span>'+(i+1)+'</span>'
   box.onclick=()=>{
    if(second===-1&&i!==first&&mergePair(tiles[first],tiles[i]))second=i
    else {first=i;second=-1}
    update()
   }
   box.oncontextmenu=e=>{
    e.preventDefault();first=i;second=-1;update()
    $('#editorHint').textContent='已选第 '+(i+1)+' 格，点击上方拆分，或再点相邻格合并。'
   }
   guides.append(box)
   for(const d of ['x','y']){
    if(tiles[i][d]+tiles[i][d==='x'?'w':'h']>.99999)continue
    const seamInfo=seam(tiles,i,d)
    if(!Number.isFinite(seamInfo.max))continue
    const line=element('div','edge '+d)
    line.style.setProperty('--offset',t.gap*editScale/2+'px')
    line.onpointerdown=e=>{
     e.stopPropagation();e.preventDefault()
     remember();const run=seam(tiles,i,d)
     move={...run,d,origin:d==='x'?e.clientX:e.clientY,source:structuredClone(tiles)}
     board.setPointerCapture(e.pointerId)
    }
    box.append(line)
   }
  })
  $('#backCell').disabled=!back.length
  $('#splitX').disabled=tiles.length>=80||tiles[first].w<.035
  $('#splitY').disabled=tiles.length>=80||tiles[first].h<.035
  $('#mergeTiles').disabled=second===-1
  $('#tileCount').textContent='每页 '+tiles.length+' 格 · 共 '+Math.ceil(Math.max(1,state.images.length)/tiles.length)+' 页'
  $('#editorHint').textContent='拖动分割线调整大小，点击格子拆分，连续点击两块可拼成矩形的相邻格即可合并。图片会按顺序重新分页。'
 }
 board.onpointermove=e=>{
  if(!move)return
  const {d,origin,size,edges,min,max,pos,source}=move
  const raw=pos+((d==='x'?e.clientX:e.clientY)-origin)/(editScale*((d==='x'?t.w:t.h)-2*t.pad+t.gap))
  const v=L.clamp(Math.abs(raw-.5)<.009?.5:raw,min,max)
  for(const {i,before} of edges){
   const b=tiles[i],prev=source[i]
   if(before)b[size]=v-b[d]
   else {b[d]=v;b[size]=prev[d]+prev[size]-v}
  }
  update(true)
 }
 board.onlostpointercapture=()=>{move=null;update()}
 function split(d,s){
  remember()
  const b=tiles[first];b[s]/=2
  tiles.splice(first+1,0,{...b,[d]:b[d]+b[s]})
  second=-1;update()
 }
 $('#splitX').onclick=()=>split('x','w')
 $('#splitY').onclick=()=>split('y','h')
 $('#mergeTiles').onclick=()=>{
  const b=mergePair(tiles[first],tiles[second])
  if(!b)return
  remember();tiles.splice(Math.max(first,second),1)
  first=Math.min(first,second);tiles[first]=b;second=-1;update()
 }
 $('#backCell').onclick=()=>{tiles=back.pop();first=0;second=-1;update()}
 $('#startOver').onclick=()=>{remember();tiles=structuredClone(original);first=0;second=-1;update()}
 actions(()=>{
  modal.close()
  edit(()=>{state.c={...cfg,tiles};page=Math.floor(start/tiles.length);selected='';zoom=1})
 })
 const observer=new ResizeObserver(()=>requestAnimationFrame(()=>{if(board.isConnected)update()}))
 observer.observe(pad);modal.addEventListener('close',()=>observer.disconnect(),{once:true})
 update()
}
