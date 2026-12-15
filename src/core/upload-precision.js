'use strict';


function edge(settings = {}) {
  if (settings.transferMode === 'strict') return 0;
  const n = Number(settings.uploadPrecision);
  return [2048, 4096, 8192].includes(n) ? n : 0;
}

function advice({ total, threads }) {
  const suggested =
    total >= 28 * 1024 && threads >= 8 ? 8192 : total >= 14 * 1024 && threads >= 4 ? 4096 : 2048;
  return { suggested, ram: Math.max(1, Math.round(total / 1024)), threads };
}




function capture(width, height, limit, depth, pressure = {}) {
  const full = { width, height, scaled: false };
  const longest = Math.max(width, height);
  if (!limit || longest <= limit) return full;
  const w = Math.max(1, Math.round((width * limit) / longest));
  const h = Math.max(1, Math.round((height * limit) / longest));
  const maxMiB = pressure.scarce ? 16 : pressure.critical ? 32 : 64;
  return (w * h * 4 * depth) / 8 <= maxMiB * 1048576 ? { width: w, height: h, scaled: true } : full;
}
module.exports = { edge, advice, capture };
