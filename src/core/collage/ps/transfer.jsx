(function(q){
 var cid=charIDToTypeID,sid=stringIDToTypeID,px=function(n){return UnitValue(n,"px")};
 var units=app.preferences.rulerUnits,dialogs=app.displayDialogs;
 var before=app.documents.length?app.activeDocument:null,doc=null,group=null,target=null,stage="init",keep=false;
 function find(id){for(var k=0;k<app.documents.length;k++)if(app.documents[k].id===id)return app.documents[k];return null}
 function color(hex){
  var col=new SolidColor();col.rgb.hexValue=hex.substr(1);return col;
 }
 function fill(hex){
  var c=color(hex),d=new ActionDescriptor(),ref=new ActionReference();
  ref.putClass(sid("contentLayer"));d.putReference(cid("null"),ref);
  var data=new ActionDescriptor(),solid=new ActionDescriptor(),rgb=new ActionDescriptor();
  rgb.putDouble(cid("Rd  "),c.rgb.red);rgb.putDouble(cid("Grn "),c.rgb.green);rgb.putDouble(cid("Bl  "),c.rgb.blue);
  solid.putObject(cid("Clr "),cid("RGBC"),rgb);
  data.putObject(cid("Type"),sid("solidColorLayer"),solid);
  d.putObject(cid("Usng"),sid("contentLayer"),data);executeAction(cid("Mk  "),d,DialogModes.NO);
  doc.activeLayer.name="背景颜色";doc.activeLayer.move(group,ElementPlacement.INSIDE);
 }
 function rectMask(b,r){
  var x=b.x,y=b.y,u=x+b.w,v=y+b.h;
  r=Math.min(b.w/2,b.h/2,r);
  if(r<.5)doc.selection.select([[x,y],[u,y],[u,v],[x,v]]);
  else{
   var points=[],k=r*.55228475;
   function pt(x,y,ax,ay,bx,by){
    var p=new PathPointInfo();p.kind=PointKind.CORNERPOINT;
    p.anchor=[x,y];p.leftDirection=[x+ax,y+ay];p.rightDirection=[x+bx,y+by];points.push(p);
   }
   pt(x+r,y,-k,0,0,0);pt(u-r,y,0,0,k,0);pt(u,y+r,0,-k,0,0);pt(u,v-r,0,0,0,k);
   pt(u-r,v,k,0,0,0);pt(x+r,v,0,0,-k,0);pt(x,v-r,0,k,0,0);pt(x,y+r,0,0,0,-k);
   var sub=new SubPathInfo();sub.closed=true;sub.operation=ShapeOperation.SHAPEADD;sub.entireSubPath=points;
   var ring=doc.pathItems.add("Layout mask",[sub]);
   try{ring.makeSelection(0,true,SelectionType.REPLACE)}finally{ring.remove()}
  }
  var d=new ActionDescriptor(),ref=new ActionReference();
  d.putClass(cid("Nw  "),cid("Chnl"));ref.putEnumerated(cid("Chnl"),cid("Chnl"),cid("Msk "));
  d.putReference(cid("At  "),ref);d.putEnumerated(cid("Usng"),cid("UsrM"),cid("RvlS"));
  executeAction(cid("Mk  "),d,DialogModes.NO);
  doc.selection.deselect();
  var set=new ActionDescriptor(),lr=new ActionReference(),m=new ActionDescriptor();
  lr.putEnumerated(cid("Lyr "),cid("Ordn"),cid("Trgt"));set.putReference(cid("null"),lr);
  m.putBoolean(sid("userMaskLinked"),false);set.putObject(cid("T   "),cid("Lyr "),m);
  executeAction(cid("setd"),set,DialogModes.NO);
 }
 function descriptor(){
  var ref=new ActionReference();ref.putEnumerated(cid("Lyr "),cid("Ordn"),cid("Trgt"));
  return executeActionGet(ref);
 }
 function geom(){
  var t=descriptor().getObjectValue(sid("smartObjectMore")).getList(sid("transform"));
  return {x:t.getDouble(0),y:t.getDouble(1),w:t.getDouble(2)-t.getDouble(0),h:t.getDouble(5)-t.getDouble(1)};
 }

 function placeStamp(mark,base){
  stage="watermark";
  var p=new ActionDescriptor();
  p.putPath(cid("null"),new File(mark.file));
  p.putEnumerated(cid("FTcs"),cid("QCSt"),cid("Qcsa"));
  p.putBoolean(sid("linked"),false);
  executeAction(cid("Plc "),p,DialogModes.NO);
  if(doc.activeLayer.kind!==LayerKind.SMARTOBJECT)executeAction(sid("newPlacedLayer"),undefined,DialogModes.NO);
  var layer=doc.activeLayer;
  if(layer.parent.typename!=="LayerSet"||layer.parent.id!==group.id)layer.move(group,ElementPlacement.INSIDE);
  doc.activeLayer=layer;layer.name=mark.name;
  var g=geom();
  if(Math.abs(g.w-mark.w)>.05||Math.abs(g.h-mark.h)>.05)layer.resize(100*mark.w/g.w,100*mark.h/g.h,AnchorPosition.MIDDLECENTER);
  g=geom();
  if(Math.abs(mark.x-g.x)>.01||Math.abs(mark.y-g.y)>.01)layer.translate(px(mark.x-g.x),px(mark.y-g.y));
  layer.opacity=mark.opacity;
  if(mark.clip)layer.grouped=true;
  else if(layer.grouped)layer.grouped=false;
  if(layer.grouped!==mark.clip)throw Error("CLIP");
 }
 function place(item){
  stage="place "+item.index;
  var file=new File(item.file);
  if(!file.exists)throw Error("SOURCE");
  doc.activeLayer=group;
  var d=new ActionDescriptor();
  d.putPath(cid("null"),file);d.putEnumerated(cid("FTcs"),cid("QCSt"),cid("Qcsa"));
  d.putBoolean(sid("linked"),false);
  executeAction(cid("Plc "),d,DialogModes.NO);
  var layer=doc.activeLayer;
  if(layer.kind!==LayerKind.SMARTOBJECT)executeAction(sid("newPlacedLayer"),undefined,DialogModes.NO);
  layer=doc.activeLayer;
  if(layer.parent.typename!=="LayerSet"||layer.parent.id!==group.id)layer.move(group,ElementPlacement.INSIDE);
  doc.activeLayer=layer;
  layer.name=item.name;
  stage="transform "+item.index;
  var g=geom();
  layer.resize(100*item.w/g.w,100*item.h/g.h,AnchorPosition.MIDDLECENTER);
  g=geom();
  layer.translate(px(item.x-g.x),px(item.y-g.y));
  stage="mask "+item.index;
  rectMask(item.box,item.radius);
  var info=descriptor(),pos=geom();
  if(!info.getBoolean(sid("hasUserMask"))||info.getBoolean(sid("userMaskLinked")))throw Error("MASK");
  if(Math.abs(pos.x-item.x)>1.6||Math.abs(pos.y-item.y)>1.6||Math.abs(pos.w-item.w)>1.6||Math.abs(pos.h-item.h)>1.6)throw Error("ALIGN");
  if(item.marks)for(var z=0;z<item.marks.length;z++)placeStamp(item.marks[z],layer);
 }
 try{
  app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;
  if(q.step==="start"||q.step==="all"){
   if(q.target){
    target=find(q.target);
    if(!target||Math.round(target.width.as("px"))!==q.w||Math.round(target.height.as("px"))!==q.h)throw Error("CHANGED");
   }
   stage="canvas";
   doc=app.documents.add(px(q.w),px(q.h),72,q.title,NewDocumentMode.RGB,DocumentFill.TRANSPARENT,1,
     q.depth===16?BitsPerChannelType.SIXTEEN:BitsPerChannelType.EIGHT,"sRGB IEC61966-2.1");
   var blank=doc.activeLayer;
   group=doc.layerSets.add();group.name=q.title;blank.remove();
   if(q.bg!=="transparent"){stage="background";fill(q.bg)}
  }else{
   doc=find(q.id);
   if(!doc||doc.name!==q.title)throw Error("CHANGED");
   group=doc.layerSets[0];
   if(!group||group.id!==q.group)throw Error("CHANGED");
   app.activeDocument=doc;
  }
  if(q.step==="discard"){doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;return "OK"}
  if(q.items)for(var i=0;i<q.items.length;i++)place(q.items[i]);
  if(q.step==="finish"||q.step==="all"){
   stage="check";
   if(group.layers.length!==q.count+(q.bg==="transparent"?0:1))throw Error("COUNT");
   doc.activeLayer=group;
   if(q.output){
    stage="psd";
    var opt=new PhotoshopSaveOptions();opt.layers=true;opt.embedColorProfile=true;opt.maximizeCompatibility=true;
    doc.saveAs(new File(q.output),opt,true,Extension.LOWERCASE);
    doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
   }else if(q.target){
    stage="target";target=find(q.target);
    if(!target||Math.round(target.width.as("px"))!==q.w||Math.round(target.height.as("px"))!==q.h)throw Error("CHANGED");
    var copy=group.duplicate(target,ElementPlacement.PLACEATBEGINNING);
    doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;app.activeDocument=target;
    keep=true;
   }else {app.activeDocument=doc;keep=true}
   if(keep)try{app.bringToFront()}catch(ignore){}
   return "OK";
  }
  return "OK|"+doc.id+"|"+group.id;
 }catch(err){
  if(doc&&(q.step==="start"||q.step==="all"))try{doc.close(SaveOptions.DONOTSAVECHANGES)}catch(ignore){}
  return "FAIL|"+stage+" "+err.line+" "+err.message;
 }finally{
  app.preferences.rulerUnits=units;app.displayDialogs=dialogs;
  if(!keep&&before)try{app.activeDocument=before}catch(ignore){}
 }
})(__REQUEST__)
