(function(){
 var docId=__DOC__,layerId=__LAYER__,mode='__MODE__',dest=__PATH__;
 if(!app.documents.length)return 'ERR:EMPTY';
 var src=app.activeDocument;
 if(mode!=='list'&&src.id!==docId)return 'ERR:CHANGED';
 var lines=[],path=null;
 function visit(parent,indices){
  var items=parent.layers;
  for(var i=0;i<items.length;i++){
   var l=items[i],route=indices.concat(i),group=l.typename==='LayerSet';
   if(mode==='list')lines.push([l.id,indices.length,group?1:0,l.visible?1:0,encodeURIComponent(l.name)].join('\t'));
   else if(l.id===layerId){path=route;return;}
   if(group)visit(l,route);
   if(path)return;
  }
 }
 if(mode==='list'){
  visit(src,[]);
  return ['DOC',src.id,src.activeLayer.id,encodeURIComponent(src.name),src.width.as('px'),src.height.as('px')].join('\t')+'\n'+lines.join('\n');
 }
 if(mode!=='merged'){
  visit(src,[]);
  if(!path)return 'ERR:CHANGED';
 }
 var tmp=null,dialogs=app.displayDialogs;
 try{
  app.displayDialogs=DialogModes.NO;
  tmp=src.duplicate('Compare-'+new Date().getTime(),mode==='merged');
  if(path){
   var container=tmp;
   for(var d=0;d<path.length;d++){
    var siblings=container.layers,k=path[d];
    for(var j=0;j<siblings.length;j++){
     if(j===k)siblings[j].visible=true;
     else if(mode==='only'||j<k)siblings[j].visible=false;
    }
    container=siblings[k];
   }
  }
  if(tmp.mode!==DocumentMode.RGB)tmp.changeMode(ChangeMode.RGB);
  if(tmp.bitsPerChannel!==BitsPerChannelType.EIGHT)tmp.bitsPerChannel=BitsPerChannelType.EIGHT;
  var opt=new PNGSaveOptions();opt.compression=2;
  tmp.saveAs(new File(dest),opt,true,Extension.LOWERCASE);
  return 'OK';
 }catch(err){return 'ERR:CAPTURE';}
 finally{
  try{if(tmp)tmp.close(SaveOptions.DONOTSAVECHANGES);}
  finally{app.displayDialogs=dialogs;if(app.documents.length&&app.activeDocument.id!==src.id)app.activeDocument=src;}
 }
})()
