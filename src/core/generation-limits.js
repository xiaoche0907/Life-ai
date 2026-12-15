'use strict';
const large = (size) => /^8k$/i.test(String(size || '').trim());
const countFor = (size, count) => Math.min(large(size) ? 4 : 100, Math.max(1, Math.floor(Number(count) || 1)));
let busy = 0;
const pending = [];
async function submit(size, work) {
  if (!large(size)) return work();
  if (busy >= 4) await new Promise((resolve) => pending.push(resolve));
  else busy++;
  try {
    return await work();
  } finally {
    if (pending.length) pending.shift()();
    else busy--;
  }
}
module.exports = { large, countFor, submit };
