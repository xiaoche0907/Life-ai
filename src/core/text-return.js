'use strict';

const ctx = require('./ctx');
const returning = new Map();

async function sendBatch(key) {
  const tasks = ctx.getGenTasks();
  const pending = tasks.filter(t => t.kind === 'text' && (t.batchId || t.id) === key
    && t.status === 'done' && t.file && !t.noPlace).reverse();
  if (!pending.length) return { ok: false, error: '这批没有待回传的文生图' };
  const canvas = pending[0].textReturn === 'canvas';
  let error;
  if (canvas) {
    const result = await ctx.placeTextResults(pending);
    if (!result.ok) error = result.error || '贴回原画布失败';
  } else {
    for (const task of pending) {
      if (!tasks.includes(task) || task.noPlace || task.status !== 'done') continue;
      const result = await ctx.openTextResult(task);
      if (!result.ok) { error = result.error || 'PS 打开失败'; break; }
    }
  }
  const placed = pending.filter(t => t.status === 'placed').length;
  if (placed !== pending.length && !error) error = '部分结果正在处理或已移除，请查看进度卡';
  const message = (canvas ? '已贴回原画布 ' : '已在 PS 打开 ') + placed + ' 张';
  return { ok: !error, placed, message, error: error && (placed ? message + '，' : '') + error };
}

module.exports = function returnTextBatch(_event, key) {
  if (typeof key !== 'string' || !key) return { ok: false, error: '未指定文生图批次' };
  if (!returning.has(key)) {
    returning.set(key, sendBatch(key).catch(e => ({ ok: false, error: e.message }))
      .finally(() => returning.delete(key)));
  }
  return returning.get(key);
};
