'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { Worker } = require('node:worker_threads');
const { randomUUID } = require('node:crypto');
let client, idle;
function open() {
  clearTimeout(idle);
  if (client) return client;
  const worker = new Worker(path.join(__dirname, 'large-wire-worker.js'));
  const jobs = new Map();
  const state = (client = { worker, jobs });
  const fail = (e) => {
    if (client === state) client = null;
    for (const p of jobs.values()) p.reject(e);
    jobs.clear();
  };
  worker.on('error', fail);
  worker.on('exit', () => fail(Error('传输进程退出')));
  worker.on('message', ({ id, value, error, code, plannedBytes, receivedHeaders, phase }) => {
    const p = jobs.get(id);
    if (!p) return;
    if (phase) { p.progress?.(phase); return; }
    jobs.delete(id);
    if (error) p.reject(Object.assign(Error(error), { code, plannedBytes, receivedHeaders }));
    else p.resolve(value);
    if (!jobs.size && client === state) {
      idle = setTimeout(() => {
        if (client === state) {
          client = null;
          worker.terminate();
        }
      }, 3000);
      idle.unref();
      worker.unref();
    }
  });
  return state;
}
async function request(job, signal, progress) {
  signal.throwIfAborted();
  const { worker, jobs } = open(),
    id = randomUUID();
  const abort = () => worker.postMessage({ id, cancel: true });
  worker.ref();
  signal.addEventListener('abort', abort, { once: true });
  try {
    return await new Promise((resolve, reject) => {
      jobs.set(id, { resolve, reject, progress });
      worker.postMessage({ id, job });
    });
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
function forget(session) {
  client?.worker.postMessage({ forget: session });
}
function once(plan, item, fn) {
  const id = item.file;
  if (!plan.uploads.has(id)) plan.uploads.set(id, fn());
  return plan.uploads.get(id);
}
async function evoFile(item, key, signal) {
  const boundary = 'orange-' + randomUUID();
  const start = Buffer.from(
    '--' +
      boundary +
      '\r\nContent-Disposition: form-data; name="file"; filename="source.' +
      item.mime.split('/')[1] +
      '"\r\nContent-Type: ' +
      item.mime +
      '\r\n\r\n'
  );
  const end = Buffer.from('\r\n--' + boundary + '--\r\n');
  async function* send() {
    yield start;
    yield* fs.createReadStream(item.file);
    yield end;
  }
  const resp = await fetch('https://files-api.evolink.ai/api/v1/files/upload/stream', {
    method: 'POST',
    redirect: 'error',
    signal,
    body: send(),
    duplex: 'half',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'multipart/form-data; boundary=' + boundary,
      'Content-Length': String(start.length + item.bytes + end.length),
    },
  });
  const data = await resp.json().catch(() => null);
  const uri = data?.data?.file_url || data?.data?.download_url;
  if (!resp.ok || !uri || data.success === false)
    throw Object.assign(Error('EvoLink 原图上传失败 · HTTP ' + resp.status),{status:resp.status,detail:String(data?.error?.message || data?.message || '')});
  return uri;
}
const google = 'https://generativelanguage.googleapis.com';
async function googleFile(item, key, signal) {
  const start = await fetch(google + '/upload/v1beta/files', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      'x-goog-api-key': key,
      'Content-Type': 'application/json',
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(item.bytes),
      'X-Goog-Upload-Header-Content-Type': item.mime,
    },
    body: JSON.stringify({ file: { display_name: 'Orange image' } }),
  });
  const url = new URL(start.headers.get('x-goog-upload-url') || '/', google);
  if (!start.ok || url.origin !== google || !url.pathname.startsWith('/upload/'))
    throw Error('Google 上传地址无效');
  const result = await fetch(url, {
    method: 'POST',
    signal,
    redirect: 'error',
    duplex: 'half',
    body: fs.createReadStream(item.file),
    headers: {
      'Content-Length': String(item.bytes),
      'Content-Type': item.mime,
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
  });
  const f = await result.json().catch(() => null);
  if (!result.ok || !f?.file?.uri)
    throw Object.assign(Error('Google 原图上传失败 · HTTP ' + result.status),{status:result.status,detail:String(f?.error?.message || '')});
  return { fileData: { mimeType: item.mime, fileUri: f.file.uri } };
}
async function upload(plan, official, key, signal) {
  try {
    return await stage(plan, official, key, signal);
  } catch (e) {
    if (!signal.aborted && e.status && await plan.onInputRejected?.(e))
      return stage(plan, official, key, signal);
    throw e;
  }
}
async function stage(plan, official, key, signal) {

  const put = official ? googleFile : evoFile;
  return Promise.all(
    plan.items.map((item) =>
      once(plan, item, async () => {
        for (let attempt=0; ; attempt++) {
          try {
            return await put(item, key, signal);
          } catch (e) {
            const transient = e.message === 'fetch failed' ||
              ['ECONNRESET','EPIPE','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(e.cause?.code) ||
              [502,503,504].includes(e.status);
            if (signal.aborted || !transient) throw e;
            if (attempt >= 2) throw Error('原图暂存连接中断，已重试两次，尚未提交生成任务');
            await require('node:timers/promises').setTimeout(attempt ? 2200 : 650, null, {signal});
          }
        }
      })
    )
  );
}


async function submit(post, signal, notice) {
  let result = await post();
  for (let n=0; n<2 && !result.ok && result.status === 429; n++) {
    const detail = result.detail || '';
    if (/quota|credit|balance|billing|insufficient|余额|额度|欠费/i.test(detail) ||
        !/busy|too many requests|rate.?limit|try again later|繁忙|限流|稍后再试/i.test(detail) ||
        result.retryMs > 30000) break;
    const delay = Math.max(result.retryMs || 0, n===0 ? 2400 : 6500) + Math.floor(Math.random()*850);
    notice?.('渠道繁忙，约 '+Math.ceil(delay/1000)+' 秒后自动重试');
    await require('node:timers/promises').setTimeout(delay,null,{signal});
    result = await post();
  }
  return result;
}
module.exports = { request, upload, forget, submit };
