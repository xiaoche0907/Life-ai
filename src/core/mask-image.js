const { PNG } = require('pngjs');

function projectSelection(gray, mask, crop, width, height) {
  const cw = crop.right - crop.left, ch = crop.bottom - crop.top;
  if (gray.length !== mask.width * mask.height || !(cw > 0 && ch > 0 && width > 0 && height > 0)) {
    throw new Error('选区蒙版尺寸不正确');
  }
  const coverage = Buffer.alloc(width * height);

  const columns = Array.from({ length: mask.width }, (_, x) => Math.floor((x + mask.left - crop.left + 0.5) * width / cw));
  let peak = 0;
  for (let y = 0; y < mask.height; y++) {
    const row = Math.floor((y + mask.top - crop.top + 0.5) * height / ch);
    if (row < 0 || row >= height) continue;
    for (let x = 0; x < mask.width; x++) {
      const column = columns[x];
      if (column < 0 || column >= width) continue;
      const alpha = gray[y * mask.width + x];
      const i = row * width + column;
      if (alpha > coverage[i]) coverage[i] = alpha;
      if (alpha > peak) peak = alpha;
    }
  }
  if (!peak) throw new Error('选区蒙版没有可修改的像素');
  return { coverage, peak };
}

function providerMask(gray, mask, crop, width, height) {
  const { coverage, peak } = projectSelection(gray, mask, crop, width, height);
  const threshold = Math.min(128, peak);
  const image = new PNG({ width, height });
  for (let i = 0; i < coverage.length; i++) {
    const value = coverage[i] >= threshold ? 255 : 0;
    image.data.fill(value, 4 * i, 4 * i + 3);
    image.data[4 * i + 3] = 255;
  }
  return PNG.sync.write(image, { colorType: 0 });
}

function sourcePng(raw, source, antiMode = 0, selection) {
  const { width, height, srcWidth, srcHeight, components, x, y } = source;
  if (![3, 4].includes(components) || raw.length !== srcWidth * srcHeight * components) throw new Error('取图数据尺寸不正确');
  const image = new PNG({ width, height });
  for (let row = Math.max(0, -y); row < Math.min(srcHeight, height - y); row++) {
    const start = Math.max(0, -x), end = Math.min(srcWidth, width - x);
    if (end <= start) continue;
    if (components === 4) {
      raw.copy(image.data, ((row + y) * width + x + start) * 4, (row * srcWidth + start) * 4, (row * srcWidth + end) * 4);
    } else for (let col = start; col < end; col++) {
      const from = (row * srcWidth + col) * 3, to = ((row + y) * width + x + col) * 4;
      image.data[to] = raw[from]; image.data[to + 1] = raw[from + 1]; image.data[to + 2] = raw[from + 2]; image.data[to + 3] = 255;
    }
  }
  if (selection) {
    const { coverage } = projectSelection(selection, source.maskBounds, source.crop, width, height);
    for (let i = 0; i < coverage.length; i++) {
      if (!coverage[i]) image.data.fill(0, i * 4, i * 4 + 4);
    }
  }
  if (antiMode === 2 || antiMode === 3) {
    const limit = (v) => Math.max(0, Math.min(255, Math.round(v)));
    for (let i = 0; i < image.data.length; i += 4) {
      const r = image.data[i], g = image.data[i + 1], b = image.data[i + 2];
      image.data[i] = limit(-0.574 * r + 1.430 * g + 0.144 * b);
      image.data[i + 1] = limit(0.426 * r + 0.430 * g - 0.856 * b);
      image.data[i + 2] = limit(0.426 * r - 0.570 * g + 0.144 * b);
    }
  }
  if (antiMode === 1 || antiMode === 3) {
    const stride = width * 4, temp = Buffer.alloc(stride);
    for (let y = 0; y < Math.floor(height / 2); y++) {
      const a = y * stride, b = (height - y - 1) * stride;
      image.data.copy(temp, 0, a, a + stride);
      image.data.copyWithin(a, b, b + stride);
      temp.copy(image.data, b);
    }
  }
  return PNG.sync.write(image);
}

const ratios = require('../image-options').bananaRatios.map(r => r.split(':').map(Number));
function wireGeometry(width, height) {
  const wanted = width / height;
  const [a, b] = ratios.reduce((best, pair) =>
    Math.abs(Math.log(wanted / (pair[0] / pair[1]))) < Math.abs(Math.log(wanted / (best[0] / best[1]))) ? pair : best);
  const k = Math.ceil(Math.max(width / a, height / b));
  return { width: a * k, height: b * k, x: Math.floor((a * k - width) / 2), y: Math.floor((b * k - height) / 2), contentW: width, contentH: height, ratio: a + ':' + b };
}

function alphaRect(buffer, width, height) {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!buffer[(y * width + x) * 4 + 3]) continue;
    if (x < left) left = x;
    if (y < top) top = y;
    if (x + 1 > right) right = x + 1;
    if (y + 1 > bottom) bottom = y + 1;
  }
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

function needUpscaleStage(width, height) {
  return Math.max(width, height) < 4096 && Math.ceil(width / 32) * Math.ceil(height / 32) <= 2048;
}

module.exports = { providerMask, sourcePng, wireGeometry, alphaRect, needUpscaleStage };
