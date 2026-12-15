'use strict';
const fs = require('node:fs/promises');
const sharp = require('sharp');
sharp.cache(false);
sharp.concurrency(1);



const port = process.parentPort;
port.on('message', async ({data}) => {
  const { id, src, out, w } = data;
  const tmp = out + '.' + process.pid + '.part';
  try {
    const result = await sharp(src, { sequentialRead: true })
      .resize({ width:w, height:1600, fit:'inside', withoutEnlargement:true })
      .flatten({background:'#fff'}).jpeg({quality:85}).toFile(tmp);
    await fs.rename(tmp, out);
    port.postMessage({id, ok:true, iw:result.width, ih:result.height});
  } catch (err) {
    await fs.unlink(tmp).catch(()=>{});
    port.postMessage({id, ok:false, error:err.message});
  }
});
