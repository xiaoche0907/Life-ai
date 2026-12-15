'use strict'
const keys=['sideLabels','cardTitles','featureNotes']
function displayOptions(source={}){
  const ui={...source}
  const legacy=ui.uiMode
  if(legacy!=null){
    const visible=!['blind','compact','simple','minimal'].includes(legacy)
    for(const key of keys)if(ui[key]===undefined)ui[key]=visible
    delete ui.uiMode
  }
  for(const key of keys)if(key in ui&&typeof ui[key]!=='boolean')delete ui[key]
  return ui
}
module.exports=displayOptions
