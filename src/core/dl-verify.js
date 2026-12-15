


'use strict';
const fs = require('fs');
const crypto = require('crypto');

function rmQuiet(p) { try { fs.rmSync(p, { force: true }); } catch (e) {} }

async function renameRetry(from, to) {
  let last = null;
  for (let i = 0; i < 6; i++) {
    try { rmQuiet(to); fs.renameSync(from, to); return; } catch (e) { last = e; await new Promise((r) => setTimeout(r, 150 * (i + 1))); }
  }
  throw last;
}


async function downloadVerified({ url, dest, sha256, size, signal, onProgress, timeoutMs }) {
  const part = dest + '.part';
  const ctrl = new AbortController();
  let why = '';
  const onAbort = () => { if (!why) why = 'cancel'; ctrl.abort(); };
  if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  const to = setTimeout(() => { if (!why) why = 'timeout'; ctrl.abort(); }, timeoutMs || 20 * 60 * 1000);
  let fd = null;
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('下载地址回了 HTTP ' + r.status + '（模型可能被挪走了）');
    const total = size || Number(r.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    fd = fs.openSync(part, 'w');
    let got = 0, lastPct = -1, lastEmit = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      fs.writeSync(fd, value);
      hash.update(value);
      got += value.length;
      if (size && got > size) throw new Error('下载的文件比应有的大，不是这个模型');
      const pct = total ? Math.min(99, Math.floor(got / total * 100)) : -1;
      const now = Date.now();
      if (onProgress && (pct !== lastPct || now - lastEmit > 300)) { lastPct = pct; lastEmit = now; try { onProgress({ got, total, pct }); } catch (e) {} }
    }
    fs.closeSync(fd); fd = null;
    if (size && got !== size) throw new Error('下载不完整（' + got + '/' + size + ' 字节），请重试');
    const hex = hash.digest('hex');
    if (sha256 && hex !== String(sha256).toLowerCase()) throw new Error('下载的文件校验对不上（可能中途损坏），已删掉，请重试');
    await renameRetry(part, dest);
    if (onProgress) { try { onProgress({ got, total: got, pct: 100, done: true }); } catch (e) {} }
    return { file: dest, size: got };
  } catch (e) {

    try { ctrl.abort(); } catch (e2) {}
    if (fd !== null) { try { fs.closeSync(fd); } catch (e2) {} }
    rmQuiet(part);
    if (why === 'cancel') throw new Error('已取消下载');
    if (why === 'timeout') throw new Error('下载超时（网太慢），请稍后重试');
    if (e && /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|terminated|socket/i.test(String(e.message) + ' ' + String(e.cause && e.cause.code))) throw new Error('网络断了或连不上模型网站（魔搭），请检查网络后重试');
    throw e;
  } finally {
    clearTimeout(to);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

module.exports = { downloadVerified };
