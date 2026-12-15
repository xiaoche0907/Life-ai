'use strict'
const {app}=require('electron')
const path=require('node:path')
const mac=process.platform==='darwin'
const dir=app.isPackaged?path.join(process.resourcesPath,'compare'):path.resolve(__dirname,'../../vendor',mac?'ffmpeg-mac':'live2d')
module.exports=path.join(dir,mac?'ffmpeg':'ffmpeg.exe')
