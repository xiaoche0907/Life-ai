'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { app } = require('electron');
const root = () => path.join(app.getPath('documents'), '橙子', '提示词参考图');
const fileOf = name => {
  if (typeof name !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-z0-9]{1,10}$/i.test(name)) throw Error('提示词参考图记录异常');
  return path.join(root(),name);
};
function paths(prompt) {
  return (prompt.refFiles || []).map(fileOf);
}
async function remove(files) {
  const failures = [];
  for (const name of files) {
    try {
      await fs.promises.rm(fileOf(name),{force:true,maxRetries:2});
    } catch { failures.push(name); }
  }
  return failures;
}
async function copy(refs) {
  const files = [];
  if (!refs.length) return files;
  await fs.promises.mkdir(root(),{recursive:true});
  try {
    for (const source of refs) {
      const ext = path.extname(source).toLowerCase();
      if (!/^\.(png|jpe?g|webp|bmp|gif|tiff?|avif|heic|heif|jfif|jpe|psd|jxl)$/i.test(ext)) throw Error('参考图格式不受支持');
      const name = randomUUID()+ext;
      await fs.promises.copyFile(source,fileOf(name),fs.constants.COPYFILE_EXCL);
      files.push(name);
    }
    return files;
  } catch (error) {
    await remove(files);
    throw Error('第 '+(files.length+1)+' 张参考图未能保存，请检查原图和存储空间');
  }
}
module.exports = {paths,copy,remove};
