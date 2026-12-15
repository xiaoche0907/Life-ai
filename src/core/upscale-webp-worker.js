'use strict';
const { PNG } = require('pngjs');
const { Image } = require('node-webpmux');

async function encode(input, mime) {
  await Image.initLib();
  const image = await Image.getEmptyImage();
  let pixels;
  if (mime === 'image/png') {
    if (input[24] > 8) throw new Error('源 PNG 的通道位深超过 8 位');
    pixels = PNG.sync.read(input);
  } else if (mime === 'image/jpeg') {
    pixels = require('jpeg-js').decode(input, { useTArray: true, maxMemoryUsageInMB: 2048 });
  } else if (mime === 'image/webp') {
    await image.load(input);
    pixels = { width: image.width, height: image.height, data: await image.getImageData() };
  } else {
    throw new Error('不支持的超分源图格式');
  }
  const result = await image.setImageData(pixels.data, {
    width: pixels.width, height: pixels.height, lossless: 3, method: 2, quality: 80, exact: true,
  });
  if (result !== 0) throw new Error('无损 WebP 编码失败（' + result + '）');
  return image.save(null);
}

process.parentPort.once('message', async ({ data }) => {
  try {
    const bytes = await encode(Buffer.from(data.bytes.buffer, data.bytes.byteOffset, data.bytes.byteLength), data.mime);
    process.parentPort.postMessage(bytes.length <= data.limit ? { bytes } : { oversized: true });
  } catch (e) {
    process.parentPort.postMessage({ error: e.message });
  }
});
