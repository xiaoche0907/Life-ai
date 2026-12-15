const { ipcMain } = require('electron');
const ctx = require('./ctx');
const ids = new Set(['prompt-box', 'fxcombo', 'fx', 'composite', 'relight', 'tile']);
const groupId = id => ['fx', 'composite', 'relight'].includes(id) ? 'fxcombo' : id;
const keys = ['provider', 'model', 'ratio', 'textRatio', 'textReturn', 'size', 'count', 'videoSecs', 'videoRes'];
function get(id) {
  if (!ids.has(id)) throw new Error('未知生成卡牌');
  id = groupId(id);
  if (!ctx.config.generationCards[id]) {
    const g = ctx.config.gen, provider = ctx.config.provider || 'momo';
    const previous = id === 'fxcombo' && (ctx.config.generationCards.fx || ctx.config.generationCards.composite || ctx.config.generationCards.relight);
    ctx.config.generationCards[id] = { provider, model: ctx.config.providers[provider]?.model || '', ratio: g.ratio || 'Auto', size: g.size || 'Auto', count: g.count || 1, videoSecs: g.videoSecs, videoRes: g.videoRes, ...previous };
    ctx.saveConfig();
  }
  const value = ctx.config.generationCards[id];
  return { ...value, count: require('./generation-limits').countFor(value.size,value.count) };
}
ctx.getGenerationSettings = get;
ipcMain.handle('generation-settings-get', (_e, id) => get(id));
ipcMain.handle('generation-settings-set', (_e, id, patch) => {
  const next = get(id);
  id = groupId(id);
  next.models = { ...next.models, [next.provider]: next.model };
  if (patch?.provider && patch.provider !== next.provider) next.model = next.models[patch.provider] || ctx.config.providers[patch.provider]?.model || '';
  for (const key of keys) if (patch && Object.hasOwn(patch, key) && ['string', 'number'].includes(typeof patch[key])) next[key] = patch[key];
  if (id === 'prompt-box' && ['auto', 'min', 'medium', 'high'].includes(patch?.thinkingLevel) && ['normal', 'text', 'mask', 'split'].includes(patch.thinkingMode)) {
    const thinkingKey = [next.provider, next.model, patch.thinkingMode].join('/');
    next.thinkingByModel = { ...next.thinkingByModel, [thinkingKey]: patch.thinkingLevel };
  }
  next.count = require('./generation-limits').countFor(next.size, next.count);
  next.models[next.provider] = next.model;
  ctx.config.generationCards[id] = next;
  ctx.saveConfig();
  for (const target of id === 'fxcombo' ? ['fxcombo', 'fx', 'composite', 'relight'] : [id]) ctx.broadcast('generation-settings', { id: target, settings: next });
  return next;
});
