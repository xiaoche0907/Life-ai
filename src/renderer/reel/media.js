'use strict'
const ReelMedia=(()=>{
 const audio='mp3 wav wave m4a aac flac ogg oga opus wma aif aiff aifc amr ape mka caf ac3 eac3 m4b mp2 mpga weba au wv alac 3ga'.split(' ')
 const video='mp4 m4v mov mkv webm avi 3gp mpg mpeg mts m2ts'.split(' ')
 const photo='jpg jpeg png webp avif tif tiff bmp'.split(' ')
 function kind(name,mime=''){
  const ext=name.split('.').at(-1).toLowerCase()
  if(photo.includes(ext))return 'photo'
  if(audio.includes(ext)||video.includes(ext)||/^(audio|video)\//i.test(mime))return 'audio'
  return ''
 }
 function localPath(text){
  text=text.trim().replace(/^"(.*)"$/,'$1')
  if(/^file:/i.test(text)){
   try{
    const u=new URL(text)
    if(u.hostname&&u.hostname!=='localhost')return ''
    text=decodeURIComponent(u.pathname).replace(/^\/([a-z]:)/i,'$1')
   }catch{return ''}
  }
  return /^[a-z]:[\\/]/i.test(text)&&!/[<>|"*\r\n?]/.test(text)?text.replaceAll('/','\\'):''
 }
 return {audio,video,photo,kind,localPath}
})()
if(typeof module!=='undefined')module.exports=ReelMedia
