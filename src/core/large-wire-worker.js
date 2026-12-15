'use strict';

const fs = require('node:fs'),
  path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parentPort } = require('node:worker_threads');
const { pipeline } = require('node:stream/promises');
const { parser } = require('stream-json');
const Assembler = require('stream-json/Assembler');
const active = new Map();
const tempName = (dir) => path.join(dir, 'gen_original_' + randomUUID());
const drop = (file) => {
  try {
    fs.unlinkSync(file);
  } catch {}
};
const MiB = 1024 * 1024;
function save(fd, data) {
  let written = 0;
  while (written < data.length) written += fs.writeSync(fd, data, written, data.length - written);
}
function makeFile(base, info) {
  const src = base + '.part',
    fd = fs.openSync(src, 'r');
  const header = Buffer.alloc(12);
  try {
    fs.readSync(fd, header);
  } finally {
    fs.closeSync(fd);
  }
  const type =
    header[0] === 0xff && header[1] === 0xd8
      ? 'jpg'
      : header.readUInt32BE() === 0x89504e47
        ? 'png'
        : header.toString('ascii', 8) === 'WEBP'
          ? 'webp'
          : null;
  if (!type) throw Error('渠道返回内容不是可识别的 PNG、JPEG 或 WebP');
  const file = base + '.' + type;
  fs.renameSync(src, file);
  return { ok: true, file, ...info };
}
async function parseImage(body, dir, official) {
  const a = new Assembler(),
    files = new Map(),
    temps = [];
  const tokens = parser({ packStrings: false, streamKeys: false, streamNumbers: false });
  let fd = null,
    data = '',
    decoded = 0,
    slot;
  function flush(end) {
    const cutoff = end ? data.length : data.length - (data.length % 4);
    if (!cutoff) return;
    const part = data.slice(0, cutoff);
    if (!/^[a-z0-9+/=_-]+$/i.test(part) || part.length % 4 === 1) throw Error('回图编码不完整');
    const bytes = Buffer.from(part, 'base64');
    decoded += bytes.length;
    if (decoded > 640 * MiB) throw Error('返回内容超出安全缓存容量');
    save(fd, bytes);
    data = data.slice(cutoff);
  }
  try {
    await pipeline(body, tokens, async (source) => {
      for await (const t of source) {
        if (t.name === 'startString') {
          data = '';
          if (a.key === 'data' && ['inlineData', 'inline_data'].includes(a.path.at(-1))) {
            slot = tempName(dir);
            temps.push(slot + '.part');
            fd = fs.openSync(slot + '.part', 'wx');
          }
        } else if (t.name === 'stringChunk') {
          if (fd !== null) {
            data += t.value.replace(/\s+/g, '');
            if (data.length >= 65536) flush(false);
          } else if (data.length < 65536) data += t.value;
        } else if (t.name === 'endString') {
          if (fd !== null) {
            flush(true);
            fs.closeSync(fd);
            fd = null;
            files.set(a.current, slot);
            a.stringValue(true);
          } else a.stringValue(data);
        } else if (t.name === 'keyValue' && t.value === '__proto__') throw Error('无效响应字段');
        else a.consume(t);
      }
    });
    const result = a.current,
      candidate = result?.candidates?.[0];
    const block =
      result?.promptFeedback?.blockReason ||
      (/SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(candidate?.finishReason) ? candidate.finishReason : null);
    if (block) throw Error('安全过滤 ' + block);
    for (const part of candidate?.content?.parts || []) {
      if (official && part.thought) continue;
      const base = files.get(part.inlineData || part.inline_data);
      if (base) return makeFile(base);
    }
    throw Error(
      String(
        result?.error?.message || candidate?.content?.parts?.find((x) => x.text)?.text || '渠道未返回图片'
      ).slice(0, 240)
    );
  } finally {
    if (fd !== null) fs.closeSync(fd);
    for (const f of temps) drop(f);
  }
}
function encodedLength(item) {
  return 4 * Math.ceil(item.bytes / 3);
}
const chunkCache = new Map();
async function* encoded(item, session) {
  const size = 49152;
  const file = await fs.promises.open(item.file, 'r');
  try {
    for (let pos = 0; pos < item.bytes; pos += size) {
      const key = session + '|' + item.file + '|' + pos;
      let pending = chunkCache.get(key);
      if (!pending) {
        pending = (async () => {
          const buf = Buffer.allocUnsafe(Math.min(size, item.bytes - pos));
          let n = 0;
          while (n < buf.length) {
            const read = await file.read(buf, n, buf.length - n, pos + n);
            if (!read.bytesRead) throw Error('上传源文件已被修改');
            n += read.bytesRead;
          }
          return Buffer.from(buf.toString('base64'), 'ascii');
        })();
        if (chunkCache.size >= 48) chunkCache.delete(chunkCache.keys().next().value);
        chunkCache.set(key, pending);
      }
      yield await pending;
    }
  } finally {
    await file.close();
  }
}
function jsonUpload({ body, items, session }) {
  const token = randomUUID();
  if (Array.isArray(body.images)) {
    for (const item of items) body.images.push('data:' + item.mime + ';base64,' + token);
  } else {
    const parts = body.contents[0].parts;
    for (const item of items) parts.push({ inlineData: { mimeType: item.mime, data: token } });
  }
  const pieces = JSON.stringify(body)
    .split(token)
    .map((s) => Buffer.from(s));
  const size =
    pieces.reduce((sum, p) => sum + p.length, 0) + items.reduce((sum, item) => sum + encodedLength(item), 0);
  async function* generate() {
    for (let n = 0; n < items.length; n++) {
      yield pieces[n];
      yield* encoded(items[n], session);
    }
    yield pieces.at(-1);
  }
  return { body: generate(), size };
}

async function request(job, signal, progress) {
  const started = Date.now();
  const { dir, url, headers } = job;
  if (job.action === 'download') {
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error('下载返回 HTTP ' + response.status);
    const base = tempName(dir),
      part = base + '.part';
    try {
      let n = 0;
      await pipeline(
        response.body,
        async function* (src) {
          for await (const buf of src) {
            if ((n += buf.length) > 640 * MiB) throw Error('回图过大');
            yield buf;
          }
        },
        fs.createWriteStream(part, { flags: 'wx' })
      );
      return makeFile(base, { transferTimes: { receive: Date.now() - started } });
    } finally {
      drop(part);
    }
  }
  let sent, wire, res;


  for (let attempt = 0; attempt < 2; attempt++) {
    wire = jsonUpload({ ...job, body: structuredClone(job.body) });

    if (job.wireLimit && wire.size > job.wireLimit) {
      return {ok:false,status:413,detail:'请求超过本地传输预算，尚未发送',bytes:wire.size};
    }
    progress('sending');
    let produced = 0;
    async function* measured() {
      for await (const chunk of wire.body) {
        produced += chunk.length;
        yield chunk;
      }
      sent = Date.now();
      progress('waiting');
    }
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { ...headers, 'Content-Length': String(wire.size) },
        signal, redirect: 'error', duplex: 'half', body: measured()
      });
      break;
    } catch (e) {
      const code = e.cause?.code || e.code;
      const incomplete = produced < wire.size && ['ECONNRESET','UND_ERR_SOCKET','EPIPE'].includes(code);
      if (attempt || signal.aborted || (!incomplete && code !== 'UND_ERR_CONNECT_TIMEOUT')) {
        e.plannedBytes = wire.size;
        throw e;
      }
      await require('node:timers/promises').setTimeout(600, null, { signal });
    }
  }
  const headersAt = Date.now();
  if (!res.ok) {
    let data = '';
    for await (const b of res.body) {
      data += Buffer.from(b).toString('utf8');
      if (data.length > 8192) break;
    }
    let detail = '';
    try {
      const reply = JSON.parse(data);
      detail = String(reply.error?.message || reply.message || (typeof reply.error === 'string' && reply.error) || '').slice(0, 260);
    } catch {}
    const retry = res.headers.get('retry-after');
    const retryMs = !retry ? 0 : /^\d+$/.test(retry) ? Number(retry)*1000 : Date.parse(retry)-Date.now();
    return { ok: false, status: res.status, detail, bytes: wire.size, retryMs };
  }
  if (job.action === 'submitGrs') {
    const task = await res.json();
    return { ok: !!task?.id, task, bytes: wire.size, status: res.status };
  }
  progress('receiving');
  const result = await parseImage(res.body, dir, job.official).catch(e=>{
    e.receivedHeaders = true;
    e.plannedBytes = wire.size;
    throw e;
  });
  return {
    ...result,
    bytes: wire.size,
    transferTimes: {
      supply: (sent || started) - started,
      untilHeaders: headersAt - started,
      receive: Date.now() - headersAt,
    },
  };
}
parentPort.on('message', async ({ id, job, cancel, forget }) => {
  if (forget) {
    for (const k of chunkCache.keys()) if (k.startsWith(forget + '|')) chunkCache.delete(k);
    return;
  }
  if (cancel) {
    active.get(id)?.abort();
    return;
  }
  const ctrl = new AbortController();
  active.set(id, ctrl);
  try {
    parentPort.postMessage({ id, value: await request(job, ctrl.signal, phase=>parentPort.postMessage({ id, phase })) });
  } catch (e) {
    parentPort.postMessage({
      id,
      error: ctrl.signal.aborted ? '请求已取消或超时' : e.message,
      code: e.cause?.code || e.code, plannedBytes: e.plannedBytes, receivedHeaders: e.receivedHeaders,
    });
  } finally {
    active.delete(id);
  }
});
