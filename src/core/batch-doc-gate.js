



function batchDocGate(probe) {
  if (!probe) return { run: false, why: '桥接无响应' };
  if (!probe.ok) return { run: false, why: probe.error || '读取失败' };
  const pc = probe.result || null;
  if (!pc) return { run: false, why: '桥接没有返回数据' };
  if (!pc.selection) return { run: false, why: '这张图没有选区' };
  if (!pc.image) return { run: false, why: '截图失败' + (pc.note ? '：' + pc.note : '') };
  return { run: true };
}
module.exports = { batchDocGate };
