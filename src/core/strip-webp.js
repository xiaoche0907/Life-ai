'use strict';



const fs = require('node:fs');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');
const Filter = require('pngjs/lib/filter-parse');
const { crc32 } = require('pngjs/lib/crc');

function read(fd, data) {
  let n = 0;
  while (n < data.length) {
    const bytes = fs.readSync(fd, data, n, data.length - n);
    if (!bytes) throw Error('原图读取不完整');
    n += bytes;
  }
  return data;
}
function write(fd, data) {
  let n = 0;
  while (n < data.length) {
    const bytes = fs.writeSync(fd, data, n, data.length - n);
    if (!bytes) throw Error('WebP 写入不完整');
    n += bytes;
  }
}
async function rows({ file, width, height }, consume) {
  let channels,
    line,
    next,
    filter,
    offset = 0,
    count = 0;
  function setup(header) {
    if (
      header.readUInt32BE() !== width ||
      header.readUInt32BE(4) !== height ||
      header[8] !== 8 ||
      ![2, 6].includes(header[9]) ||
      header.readUIntBE(10, 3)
    )
      throw Error('需保留原 PNG');
    channels = header[9] === 6 ? 4 : 3;
    line = Buffer.allocUnsafe(width * channels + 1);
    filter = new Filter(
      { width, height, bpp: channels, depth: 8 },
      {
        read(size, cb) {
          if (size !== line.length) throw Error('PNG 行宽异常');
          next = cb;
        },
        write(b) {
          consume(b, channels, count++);
        },
        complete() {
          next = null;
        },
      }
    );
    filter.start();
  }
  async function* chunks() {
    const fd = fs.openSync(file, 'r');
    try {
      if (read(fd, Buffer.alloc(8)).toString('hex') !== '89504e470d0a1a0a') throw Error('PNG 签名异常');
      const head = Buffer.alloc(8);
      for (;;) {
        const n = read(fd, head).readUInt32BE();
        const tag = head.toString('ascii', 4);
        if (n > 4 * 1024 * 1024 || !['IHDR', 'sRGB', 'IDAT', 'IEND', 'pHYs'].includes(tag))
          throw Error('保留 PNG 元数据');
        const data = Buffer.allocUnsafe(n + 8);
        head.copy(data, 0, 4);
        read(fd, data.subarray(4));
        if (crc32(data.subarray(0, n + 4)) !== data.readInt32BE(n + 4)) throw Error('PNG 校验失败');
        const body = data.subarray(4, -4);
        if (tag === 'IHDR' && !line && n === 13) setup(body);
        else if (!line || tag === 'IHDR') throw Error('PNG 文件头错误');
        if (tag === 'IDAT') yield body;
        if (tag === 'IEND') break;
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  await pipeline(chunks(), zlib.createInflate({ chunkSize: 131072 }), async (source) => {
    for await (const part of source) {
      for (let i = 0; i < part.length; ) {
        if (!next) throw Error('PNG 行数异常');
        const n = part.copy(line, offset, i, i + line.length - offset);
        i += n;
        offset += n;
        if (offset === line.length) {

          if (!line[0]) next(Buffer.from(line));
          else next(line);
          offset = 0;
        }
      }
    }
  });
  if (count !== height || offset || next) throw Error('PNG 行数不全');
}

function reverse(n, size) {
  let r = 0;
  while (size--) {
    r = (r << 1) | (n & 1);
    n >>>= 1;
  }
  return r;
}
function tree(hist) {
  const leaves = [];
  const lengths = new Uint8Array(hist.length);
  const codes = new Uint16Array(hist.length);
  for (let i = 0; i < hist.length; i++) if (hist[i]) leaves.push(i);
  if (leaves.length <= 1) return { single: leaves[0] || 0, lengths, codes };

  for (let floor = 1; ; floor *= 2) {
    const queue = leaves
      .map((i) => ({ i, weight: Math.max(floor, hist[i]) }))
      .sort((a, b) => b.weight - a.weight);
    while (queue.length > 1) {
      const left = queue.pop(),
        right = queue.pop(),
        weight = left.weight + right.weight;
      let i = queue.length;
      while (i && queue[i - 1].weight < weight) i--;
      queue.splice(i, 0, { left, right, weight });
    }
    function assign(node, depth) {
      if (node.i != null) lengths[node.i] = depth;
      else {
        assign(node.left, depth + 1);
        assign(node.right, depth + 1);
      }
    }
    assign(queue[0], 0);
    if (Math.max(...lengths) <= 15) break;
  }
  let code = 0;
  for (let k = 1; k <= 15; k++, code <<= 1)
    for (let i = 0; i < hist.length; i++) if (lengths[i] === k) codes[i] = reverse(code++, k);
  return { lengths, codes };
}
function writeTree(put, t) {
  if (t.single != null && t.single < 256) {
    put(5, 3);
    put(t.single, 8);
    return;
  }

  put(0, 1);
  put(15, 4);
  for (const i of [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) put(i < 16 ? 4 : 0, 3);
  put(0, 1);
  for (let i = 0; i < t.lengths.length; i++) put(reverse(i === t.single ? 1 : t.lengths[i], 4), 4);
}
function mapImage(put, values) {
  const hist = new Uint32Array(280);
  for (const v of values) hist[v]++;
  const t = tree(hist);
  put(0, 1);
  writeTree(put, t);
  for (const single of [0, 0, 255, 0]) writeTree(put, { single });
  for (const v of values) put(t.codes[v], t.lengths[v]);
}



const block = 16,
  cacheBits = 10;
function sub(x, y) {
  return (
    (((x & 0x00ff00ff) + 0x01000100 - (y & 0x00ff00ff)) & 0x00ff00ff) |
    (((((x >>> 8) & 0x00ff00ff) + 0x01000100 - ((y >>> 8) & 0x00ff00ff)) << 8) & 0xff00ff00)
  );
}
function prefix(n) {
  if (n <= 4) return n - 1;
  const msb = 31 - Math.clz32(n - 1);
  return 2 * msb + (((n - 1) >>> (msb - 1)) & 1);
}
function extra(p) {
  return p < 4 ? 0 : (p - 2) >>> 1;
}
function cost(v) {
  return (v & 255 ? 1 : 0) + (v & 65280 ? 1 : 0) + (v & 16711680 ? 1 : 0) + (v >>> 24 ? 1 : 0);
}
function analyse(width, height, scratch) {
  const cols = Math.ceil(width / block);
  const modes = Buffer.alloc(cols * Math.ceil(height / block));
  const groups = Buffer.alloc(modes.length);
  const cache = new Uint32Array(1 << cacheBits);
  const hist = Array.from({ length: 16 }, () =>
    [280 + cache.length, 256, 256, 256, 40].map((n) => new Uint32Array(n))
  );
  const digest = createHash('sha256');
  const pixels = new Uint32Array(width * (block + 1));
  const residual = new Uint32Array(width * block);
  const rgba = Buffer.allocUnsafe(width * 4);
  let alpha = false;
  function row(line, channels, y) {
    let pos = ((y % block) + 1) * width;
    for (let i = 0, k = 0; i < line.length; i += channels) {
      const r = line[i],
        g = line[i + 1],
        b = line[i + 2],
        a = channels === 4 ? line[i + 3] : 255;
      if (a !== 255) alpha = true;
      pixels[pos++] = ((r - g) & 255) | (g << 8) | (((b - g) & 255) << 16) | (a << 24);
      if (channels === 3) {
        rgba[k++] = r;
        rgba[k++] = g;
        rgba[k++] = b;
        rgba[k++] = a;
      }
    }
    digest.update(channels === 4 ? line : rgba);
    if ((y + 1) % block && y !== height - 1) return;
    const lines = (y % block) + 1,
      first = y + 1 - lines;
    const base = (first / block) * cols;
    for (let x = 0; x < width; x += block) {
      const right = Math.min(x + block, width);
      let across = 0,
        down = 0;
      for (let j = 0; j < lines; j++) {
        let i = (j + 1) * width + x;
        for (let k = x; k < right; k++, i++) {
          const p = pixels[i];
          across += cost(sub(p, pixels[i - 1]));
          down += cost(sub(p, pixels[i - width]));
        }
      }
      const idx = base + x / block;
      const up = down < across;
      modes[idx] = up ? 2 : 1;
      let active = 0,
        chroma = 0;
      for (let j = 0; j < lines; j++) {
        let i = (j + 1) * width + x;
        for (let k = x; k < right; k++, i++) {
          const pred = first + j === 0 && !k ? 0xff000000 : pixels[i - (!k || (up && first + j) ? width : 1)];
          const v = sub(pixels[i], pred);
          residual[i - width] = v;
          if (v & 65280) active++;
          if (v & 0x00ff00ff) chroma++;
        }
      }
      const n = lines * (right - x);
      const bin = (v) => (v === 0 ? 0 : v * 3 < n ? 1 : v * 3 < 2 * n ? 2 : 3);
      groups[idx] = bin(active) + bin(chroma) * 4;
    }
    pixels.copyWithin(0, lines * width, (lines + 1) * width);
    write(scratch, Buffer.from(residual.buffer, 0, lines * width * 4));
    tokens(residual, lines * width, width, cols, groups, base, hist, null, cache);
  }
  return { row, modes, groups, cols, hist, hash: () => digest.digest('hex'), alpha: () => alpha };
}


function colorKey(v) {
  return (
    Math.imul(((v & 255) << 16) | ((v >>> 16) & 255) | (v & 0xff00ff00), 0x1e35a7bd) >>> (32 - cacheBits)
  );
}
function tokens(buf, end, width, cols, groups, base, tables, put, cache) {
  for (let i = 0; i < end; ) {
    const set = tables[groups[base + Math.floor((i % width) / block)]];
    const v = buf[i];
    let best = 0,
      distance = 0;
    const max = Math.min(end - i, 4096);
    for (let d = 0; d < 2; d++) {
      const step = d ? 1 : width;
      if (i < step || v !== buf[i - step]) continue;
      let n = 1;
      while (n < max && buf[i + n] === buf[i + n - step]) n++;
      if (n > best) {
        best = n;
        distance = d;
      }
      if (n === max) break;
    }
    if (best >= 3) {
      const len = prefix(best);
      if (!put) {
        set[0][256 + len]++;
        set[4][distance]++;
      } else {
        put(set[0].codes[256 + len], set[0].lengths[256 + len]);
        const bits = extra(len);
        put((best - 1) & ((1 << bits) - 1), bits);
        put(set[4].codes[distance], set[4].lengths[distance]);
      }
      for (let k = 0; k < best; k++) {
        const s = buf[i++];
        cache[colorKey(s)] = s;
      }
    } else if (cache[colorKey(v)] === v) {
      const index = 280 + colorKey(v);
      if (put) put(set[0].codes[index], set[0].lengths[index]);
      else set[0][index]++;
      i++;
    } else {
      cache[colorKey(v)] = v;
      const r = v & 255,
        g = (v >>> 8) & 255,
        b = (v >>> 16) & 255,
        a = v >>> 24;
      if (!put) {
        set[0][g]++;
        set[1][r]++;
        set[2][b]++;
        set[3][a]++;
      } else {
        put(set[0].codes[g], set[0].lengths[g]);
        put(set[1].codes[r], set[1].lengths[r]);
        put(set[2].codes[b], set[2].lengths[b]);
        put(set[3].codes[a], set[3].lengths[a]);
      }
      i++;
    }
  }
}
function emit({ width, height }, data, src, fd, limit) {
  const head = Buffer.alloc(25);
  head.write('RIFF');
  head.write('WEBPVP8L', 8);
  head[20] = 47;
  head.writeUInt32LE((width - 1) | ((height - 1) << 14) | (Number(data.alpha()) << 28), 21);
  write(fd, head);
  let bits = 0,
    n = 0,
    len = 0,
    size = 25;
  const buf = Buffer.allocUnsafe(131072);
  function flush() {
    size += len;
    if (size > limit) throw Error('无损 WebP 超出传输预算');
    write(fd, buf.subarray(0, len));
    len = 0;
  }
  function put(value, count) {
    bits |= value << n;
    n += count;
    while (n >= 8) {
      buf[len++] = bits;
      bits >>>= 8;
      n -= 8;
      if (len === buf.length) flush();
    }
  }
  put(5, 3);
  put(1, 3);
  put(2, 3);
  mapImage(put, data.modes);
  put(0, 1);
  put(1, 1);
  put(cacheBits, 4);
  const cache = new Uint32Array(1 << cacheBits);
  put(1, 1);
  put(2, 3);
  mapImage(put, data.groups);
  let max = 0;
  for (const g of data.groups) max = Math.max(max, g);
  const tables = data.hist.slice(0, max + 1).map((group) => group.map(tree));
  for (const group of tables) for (const t of group) writeTree(put, t);
  const band = new Uint32Array(width * block);
  for (let y = 0; y < height; y += block) {
    const pixels = Math.min(block, height - y) * width;
    read(src, Buffer.from(band.buffer, 0, pixels * 4));
    tokens(band, pixels, width, data.cols, data.groups, (y / block) * data.cols, tables, put, cache);
  }
  if (n) put(0, 8 - n);
  flush();
  head.writeUInt32LE(size - 20, 16);
  if (size % 2) {
    write(fd, Buffer.alloc(1));
    size++;
  }
  head.writeUInt32LE(size - 8, 4);
  if (fs.writeSync(fd, head, 0, head.length, 0) !== head.length) throw Error('WebP 写入不完整');
  return size;
}




function verify(target, { width, height }, expected) {
  const fd = fs.openSync(target, 'r');
  function check(ok) {
    if (!ok) throw Error('无损 WebP 像素校验失败');
  }
  try {
    const head = read(fd, Buffer.alloc(25));
    const size = head.readUInt32LE(16) + 20;
    check(
      head.toString('ascii', 0, 4) === 'RIFF' &&
        head.toString('ascii', 8, 16) === 'WEBPVP8L' &&
        head[20] === 47 &&
        head.readUInt32LE(21) === ((width - 1) | ((height - 1) << 14) | (Number(expected.alpha) << 28)) &&
        head.readUInt32LE(4) + 8 === fs.fstatSync(fd).size &&
        size + (size & 1) === expected.bytes &&
        expected.bytes === head.readUInt32LE(4) + 8
    );
    const input = Buffer.allocUnsafe(65536);
    let pos = 0,
      end = 0,
      bits = 0,
      available = 0,
      left = size - 25;
    function fill() {
      while (available < 16 && left) {
        if (pos === end) {
          end = Math.min(left, input.length);
          read(fd, input.subarray(0, end));
          pos = 0;
        }
        bits |= input[pos++] << available;
        left--;
        available += 8;
      }
    }
    function take(n) {
      if (available < n) fill();
      check(available >= n);
      const v = bits & ((1 << n) - 1);
      bits >>>= n;
      available -= n;
      return v;
    }
    function decodeTable(length) {
      if (take(1)) {
        check(take(2) === 2);
        const symbol = take(8);
        check(symbol < length);
        return Int32Array.of(symbol << 8);
      }
      check(take(4) === 15);
      for (const i of [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
        check(take(3) === (i < 16 ? 4 : 0));
      check(!take(1));
      const lengths = Uint8Array.from({ length }, () => reverse(take(4), 4));
      let only = -1,
        used = 0;
      for (let i = 0; i < length; i++)
        if (lengths[i]) {
          used++;
          only = i;
        }
      if (used === 1) return Int32Array.of(only << 8);
      const depth = Math.max(...lengths);
      const table = new Int32Array(1 << depth);
      let code = 0;
      for (let k = 1; k <= depth; k++) {
        for (let i = 0; i < length; i++)
          if (lengths[i] === k) {
            const stop = code + (1 << (depth - k));
            for (; code < stop; code++) table[reverse(code, depth)] = (i << 8) | k;
          }
      }
      check(code === table.length);
      return table;
    }
    function symbol(t) {
      if (available < 15) fill();
      const v = t[bits & (t.length - 1)];
      const n = v & 255;
      available -= n;
      bits >>>= n;
      check(available >= 0);
      return v >>> 8;
    }
    const cols = Math.ceil(width / block);
    function map() {
      check(take(3) === 2 && !take(1));
      const t = decodeTable(280);
      for (const [n, len] of [
        [0, 256],
        [0, 256],
        [255, 256],
        [0, 40],
      ]) {
        const c = decodeTable(len);
        check(c.length === 1 && symbol(c) === n);
      }
      return Uint16Array.from({ length: cols * Math.ceil(height / block) }, () => symbol(t));
    }
    check(take(3) === 5 && take(3) === 1);
    const modes = map();
    check(!take(1) && take(1) && take(4) === cacheBits && take(1));
    const groups = map();
    let max = 0;
    for (const v of groups) max = Math.max(max, v);
    check(max < 16);
    const cache = new Uint32Array(1 << cacheBits);
    const tables = Array.from({ length: max + 1 }, () =>
      [280 + cache.length, 256, 256, 256, 40].map(decodeTable)
    );
    const hash = createHash('sha256');
    const prev = new Uint32Array(width),
      residual = new Uint32Array(width),
      line = Buffer.allocUnsafe(width * 4);
    let run = 0,
      distance = 0,
      last = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y >> 4) * cols + (x >> 4);
        let color = 0;
        if (!run) {
          const set = tables[groups[index]];
          const green = symbol(set[0]);
          if (green < 256) {
            color = (green << 8) | (symbol(set[1]) << 16) | symbol(set[2]) | (symbol(set[3]) << 24);
          } else if (green >= 280) color = cache[green - 280];
          else {
            const p = green - 256,
              extraBits = (p - 2) >> 1;
            run = p < 4 ? p + 1 : ((2 + (p & 1)) << extraBits) + take(extraBits) + 1;
            distance = symbol(set[4]);
            check(distance <= 1 && (distance === 1 ? x || y : y));
          }
        }
        if (run) {
          color = distance ? last : residual[x];
          run--;
        }
        residual[x] = last = color;
        cache[Math.imul(color, 0x1e35a7bd) >>> (32 - cacheBits)] = color;
        const mode = modes[index];
        check(mode === 1 || mode === 2);
        const predictor = !x ? (y ? prev[x] : 0xff000000) : !y || mode === 1 ? prev[x - 1] : prev[x];
        const g = ((color >>> 8) + (predictor >>> 8)) & 255;
        const r = ((color >>> 16) + (predictor >>> 16)) & 255;
        const b = (color + predictor) & 255;
        const a = ((color >>> 24) + (predictor >>> 24)) & 255;
        prev[x] = (a << 24) | (r << 16) | (g << 8) | b;
        line[x * 4] = r + g;
        line[x * 4 + 1] = g;
        line[x * 4 + 2] = b + g;
        line[x * 4 + 3] = a;
      }
      hash.update(line);
    }
    check(!run && !left && !bits && available < 8 && hash.digest('hex') === expected.hash);
  } finally {
    fs.closeSync(fd);
  }
}

async function encode(item, target, limit = Infinity) {
  if (item.width > 16383 || item.height > 16383 || item.depth !== 8 || item.profile)
    throw Error('需保留原图格式');
  const path = require('node:path'), storage = require('./studio-load');
  const area = item.width * item.height;
  const folder = storage.scratch(target, 8 * area);
  if (folder !== path.dirname(target) && storage.availableAt(path.dirname(target)) < 4*area + 64*1024**2)
    throw Error('临时空间不足');
  const scratch = path.join(folder, path.basename(target) + '.' + require('node:crypto').randomUUID() + '.rows');
  let temp = fs.openSync(scratch, 'wx'),
    fd,
    created = false,
    complete = false;
  try {
    const data = analyse(item.width, item.height, temp);
    await rows(item, data.row);
    fs.closeSync(temp);
    temp = null;
    temp = fs.openSync(scratch, 'r');
    fd = fs.openSync(target, 'wx');
    created = true;
    const bytes = emit(item, data, temp, fd, limit);
    fs.closeSync(fd);
    fd = null;
    const expected = { bytes, hash: data.hash(), alpha: data.alpha() };
    verify(target, item, expected);
    complete = true;
    return expected;
  } finally {
    if (temp != null) fs.closeSync(temp);
    if (fd != null) fs.closeSync(fd);
    fs.unlinkSync(scratch);
    if (created && !complete) fs.unlinkSync(target);
  }
}
module.exports = { encode, verify };
