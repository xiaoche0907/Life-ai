



'use strict';
function rawOpenJsx(filePath, docName) {
  const p = JSON.stringify(String(filePath).replace(/\\/g, '/')), nm = JSON.stringify(String(docName || 'RAW'));
  return '(function(){var dd=app.displayDialogs;app.displayDialogs=DialogModes.NO;try{var f=new File(' + p + ');if(!f.exists)return "ERR:文件不在了";'
    + 'var d=app.open(f);var n=d.duplicate(' + nm + ',false);d.close(SaveOptions.DONOTSAVECHANGES);app.activeDocument=n;return "OK:"+n.id;}'
    + 'catch(e){return "ERR:"+e.message;}finally{app.displayDialogs=dd;}})()';
}
module.exports = { rawOpenJsx };
