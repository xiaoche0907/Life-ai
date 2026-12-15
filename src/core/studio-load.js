'use strict';


const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const MiB = 1024 * 1024;
let nextPoll = 0,
  last,
  readCommit;
function commitHeadroom() {
  if (process.platform !== 'win32' || process.arch !== 'x64') return Infinity;
  try {
    if (readCommit === undefined) {
      readCommit = null;
      const api = require('koffi').load('psapi.dll');
      readCommit = api.func('int __stdcall GetPerformanceInfo(_Out_ void *, uint32_t)');
    }
    const info = Buffer.alloc(104);
    if (readCommit && readCommit(info, info.length)) {
      const pages = info.readBigUInt64LE(16) - info.readBigUInt64LE(8);
      const page = info.readBigUInt64LE(80);
      if (page >= 4096n && page <= 65536n) return Math.max(0, Number(pages * page) / MiB);
    }
  } catch {
    readCommit = null;
  }
  return Infinity;
}

function policy(total, free, threads, commit = Infinity, previous = {}) {
  const available = Math.min(free, commit);
  const critical = available < (previous.critical ? 1050 : 720);
  const compact = total <= 10240 || available < (previous.compact ? 2800 : 2048);
  const scarce = available < 400;
  const lanes = !compact && available >= 16384 && threads >= 16 ? 2 : 1;
  return {
    total,
    available,
    commit,
    threads,
    compact,
    critical,
    scarce,
    lanes,
    bandMiB: critical ? 2 : compact ? 4 : 12,
    rasterPixels: critical ? 262144 : compact ? 524288 : 1048576,
    idleMs: critical ? 1200 : compact ? 6500 : 60000,
  };
}
function current() {
  const now = performance.now();
  if (!last || now >= nextPoll) {
    last = policy(
      os.totalmem() / MiB,
      os.freemem() / MiB,
      os.availableParallelism?.() || os.cpus().length,
      commitHeadroom(),
      last
    );
    nextPoll = now + 450;
  }
  return last;
}


async function breathe() {
  if (!current().critical) return;
  await sleep(current().scarce ? 450 : 45);
  for (let i = 0; i < 3 && current().scarce; i++) await sleep(450);
}

function availableAt(dir) {
  const s = fs.statfsSync(dir);
  return s.bavail * s.bsize;
}


function scratch(target, need) {
  const primary = path.dirname(target);
  const spare = availableAt(primary);
  if (spare < need + 2048 * MiB) {
    const temp = os.tmpdir();
    try {
      if (
        path.parse(temp).root.toLowerCase() !== path.parse(primary).root.toLowerCase() &&
        availableAt(temp) > Math.max(spare, need + 1024 * MiB)
      )
        return temp;
    } catch {}
  }
  if (spare < need + 128 * MiB) throw Error('临时空间不足，已保留原图');
  return primary;
}


function watchCard(win) {
  let sleeping = false,
    timer;
  function sync() {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    const hidden = !win.isVisible() || win.isMinimized();
    const busy = win._generationBusy || win._localTaskBusy || win._pendingCardTasks;
    const sleep = !!(hidden && !busy && current().compact);


    clearTimeout(timer);
    if (hidden) {
      timer = setTimeout(sync, 3000);
      timer.unref?.();
    }
    if (sleep === sleeping) return;
    try {
      win.webContents.setBackgroundThrottling(sleep);
      sleeping = sleep;
    } catch {}
  }
  function hidden() {
    clearTimeout(timer);
    timer = setTimeout(sync, 250);
  }
  function wake() {
    clearTimeout(timer);
    sync();
  }
  win.on('hide', hidden);
  win.on('minimize', hidden);
  win.on('show', wake);
  win.on('restore', wake);
  win.once('closed', () => clearTimeout(timer));
  return sync;
}
module.exports = { current, policy, breathe, scratch, availableAt, watchCard };
