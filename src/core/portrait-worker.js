


'use strict';
const work = require('./portrait/work');

const port = process.parentPort;
const OPS = { init: work.init, prep: work.prep, loadFull: work.loadFull, loadFullRaw: work.loadFullRaw, restore: work.restore, thumb: work.thumb, precompute: work.precompute, preflat: work.preflat, apply: work.apply, flat: work.flat, exportImg: work.exportImg, rawPsd: work.rawPsd, forget: work.forget, jawDepth: work.jawDepth, bustFind: work.bustFind };
let chain = Promise.resolve();
port.on('message', (e) => {
  const { id, op, args } = e.data || {};
  chain = chain.then(async () => {
    try {
      const fn = OPS[op];
      if (!fn) throw new Error('未知步骤 ' + op);
      port.postMessage({ id, ok: true, result: await fn(args || {}) });
    } catch (err) {
      port.postMessage({ id, ok: false, error: String((err && err.message) || err) });
    }
  });
});
