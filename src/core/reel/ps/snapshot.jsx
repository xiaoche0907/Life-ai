(function(request,out){
 if(!app.documents.length)return "ERR:empty";
 var active=app.activeDocument,source=null,lines=[],path=null,mode=request.mode;
 function add(rec){lines.push(rec.join("\t"))}
 for(var i=0;i<app.documents.length;i++){
  var doc=app.documents[i];
  if(mode==="docs")add([doc.id,encodeURIComponent(doc.name),Math.round(doc.width.as("px")),Math.round(doc.height.as("px")),doc.id===active.id?1:0]);
  if(doc.id===request.doc)source=doc;
 }
 if(mode==="docs")return lines.join("\n");
 if(!source)return "ERR:changed";
 var parent=source,copy=null;
 function layers(parent,route,vis){
  var ls=parent.layers;
  for(var j=0;j<ls.length;j++){
   var l=ls[j],address=route.concat([j]),group=l.typename==="LayerSet",show=vis&&l.visible;
   if(mode==="layers"){
    var mask=0,kind=0,clip=0,full=0,base=0;
    try{
     var s=stringIDToTypeID,r=new ActionReference();r.putIdentifier(s("layer"),l.id);
     var o=executeActionGet(r);
     var yes=function(k){return o.hasKey(s(k))&&o.getBoolean(s(k));};
     if(yes("hasUserMask")&&(!o.hasKey(s("userMaskEnabled"))||yes("userMaskEnabled")))mask+=1;
     if(yes("hasVectorMask")&&(!o.hasKey(s("vectorMaskEnabled"))||yes("vectorMaskEnabled")))mask+=2;
     if(o.hasKey(s("layerKind")))kind=o.getInteger(s("layerKind"));
     clip=yes("group")?1:0;base=yes("background")?1:0;
     var bounds=l.bounds;
     full=bounds[0].as("px")<=1&&bounds[1].as("px")<=1&&bounds[2].as("px")>=source.width.as("px")-1&&bounds[3].as("px")>=source.height.as("px")-1?1:0;
    }catch(ignore){}
    add([l.id,encodeURIComponent(l.name),route.length,group?1:0,show?1:0,l.id===source.activeLayer.id?1:0,mask,kind,clip,full,base]);
   }else if(l.id===request.layer){path=address;return}
   if(group)layers(l,address,show);
   if(path)return;
  }
 }
 if(mode!=="merged"){
  if(mode==="layers"){
   try{if(source.id!==active.id)app.activeDocument=source;layers(source,[],true);return lines.join("\n");}
   finally{if(app.activeDocument.id!==active.id)app.activeDocument=active;}
  }
  layers(source,[],true);
  if(!path)return "ERR:changed";
 }
 var dialogs=app.displayDialogs;
 try{
  app.displayDialogs=DialogModes.NO;
  if(app.activeDocument.id!==source.id)app.activeDocument=source;
  copy=source.duplicate("Layout-copy-"+new Date().getTime(),mode==="merged");
  if(path){
   parent=copy;
   for(var d=0;d<path.length;d++){
    var siblings=parent.layers,target=path[d];
    for(var j=0;j<siblings.length;j++){
     if(j===target){if(!siblings[j].visible)siblings[j].visible=true;}
     else if((mode==="isolated"||j<target)&&siblings[j].visible)siblings[j].visible=false;
    }
    parent=siblings[target];
   }
   if(mode==="isolated"&&request.trim)try{copy.trim(TrimType.TRANSPARENT,true,true,true,true)}catch(ignore){}
  }
  if(request.keepNative){
   try{
    if(path&&mode==="isolated"){
     var owner=copy;
     for(var level=0;level<path.length;level++){
      var set=owner.layers,chosen=set[path[level]];
      for(var ix=set.length-1;ix>=0;ix--)if(ix!==path[level])set[ix].remove();
      owner=chosen;
     }
    }
    var opt=new PhotoshopSaveOptions();opt.layers=mode==="isolated";opt.embedColorProfile=true;opt.maximizeCompatibility=true;
    if(mode==="through"){var visible=copy.duplicate("Layout-merged",true);try{visible.saveAs(new File(out+".psd"),opt,true,Extension.LOWERCASE)}finally{visible.close(SaveOptions.DONOTSAVECHANGES)}}
    else copy.saveAs(new File(out+".psd"),opt,true,Extension.LOWERCASE);
   }catch(skipNative){}
  }
  if(request.proof&&Math.max(copy.width.as("px"),copy.height.as("px"))>1152){
   if(path){var proofCopy=copy.duplicate("Reel-preview",true);copy.close(SaveOptions.DONOTSAVECHANGES);copy=proofCopy;}
   var factor=1152/Math.max(copy.width.as("px"),copy.height.as("px"));
   copy.resizeImage(UnitValue(Math.round(copy.width.as("px")*factor),"px"),UnitValue(Math.round(copy.height.as("px")*factor),"px"),null,ResampleMethod.BICUBIC);
  }
  if(copy.mode!==DocumentMode.RGB)copy.changeMode(ChangeMode.RGB);
  try{copy.convertProfile("sRGB IEC61966-2.1",Intent.RELATIVECOLORIMETRIC,true,false)}catch(ignore){}
  if(copy.bitsPerChannel!==BitsPerChannelType.EIGHT)copy.bitsPerChannel=BitsPerChannelType.EIGHT;
  var options=new PNGSaveOptions();
  options.compression=2;
  copy.saveAs(new File(out),options,true,Extension.LOWERCASE);
  return "OK";
 }catch(err){return "ERR:capture"}
 finally{
  try{if(copy)copy.close(SaveOptions.DONOTSAVECHANGES)}
  finally{
   app.displayDialogs=dialogs;
   if(app.documents.length&&app.activeDocument.id!==active.id)app.activeDocument=active;
  }
 }
})(__INPUT__,__PNG__)
