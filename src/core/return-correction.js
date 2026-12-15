'use strict';

function selectionFor(task) {
  const s = task.selection, box = task.alphaBox;
  if (!s || !box) return s || null;
  const w = s.right - s.left, h = s.bottom - s.top;
  if (!(w > 0 && h > 0)) return s;
  return { left: s.left + w * box[0], top: s.top + h * box[1],
    right: s.left + w * box[2], bottom: s.top + h * box[3] };
}


async function returnCorrection(ctx, task, current) {
  const docId = task.layerDoc ?? task.docId;
  if (!docId) throw Error('没有原 PS 文档记录');
  if (!ctx.psConnected?.()) throw Error('PS 未连接');
  const file = task.file;


  const params = { docId, selection: selectionFor(task), antiMode:task.antiMode || 0,
    paths:[file], group:false };
  const valid = () => current() && task.file === file && canReturn(task);
  if (!valid()) return;
  const reply = await ctx.sendToPSAwait({
    action: 'placeBatch', params, beforeCorrectionReturn: valid
  }, 45000);
  const r = reply?.result;
  if (!valid()) return;
  const layerId = r?.layerIds?.[0] ?? null;
  if (!reply?.ok || r?.ok === false || !r?.placed || r.replaced || r.hidOld ||
      (r.docId != null && r.docId !== docId) || (layerId != null && layerId === task.layerId)) {
    throw Error(reply?.error || r?.error || r?.note || 'PS 没有确认新增图层');
  }
  const patch = { status:'placed', layerId, layerDoc: docId };
  if (task.tweenPct != null) patch.tweenPct = 100;
  ctx.genTaskUpdate(task, patch);
  return 'new';
}

function canReturn(task) {

  return task.status !== 'deleted' && (!task.noPlace || (task.kind === 'tile' && task.layerId != null));
}

module.exports = { returnCorrection, selectionFor, canReturn };
