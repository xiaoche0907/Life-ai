

'use strict';
const pipeline = require('./split/pipeline');
const cutout = require('./split/cutout');
const depthfx = require('./split/depthfx');
const models = require('./split/models');

const port = process.parentPort;
port.on('message', async (e) => {
  const { id, op, args } = e.data || {};
  const progress = (msg, note) => port.postMessage({ id, progress: msg || null, note: note || null });
  try {
    if (op === 'init') { models.init(args); port.postMessage({ id, ok: true, result: {} }); return; }
    const fn = [pipeline, cutout, depthfx].map((m) => (typeof m[op] === 'function' ? m[op] : null)).find(Boolean);
    if (!fn) throw new Error('未知步骤 ' + op);
    const result = await fn(args || {}, progress);
    port.postMessage({ id, ok: true, result });
  } catch (err) {
    port.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
});
