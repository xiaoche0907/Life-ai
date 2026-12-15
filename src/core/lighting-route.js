const ctx = require('./ctx');
const { ratiosFor } = require('../image-options');

function lightingRoute({provider,model,size}, displayed) {
  if (displayed) ({provider,model,size} = displayed);
  const meta = ctx.providerMeta(provider);
  const routes = meta?.imageActions || {};
  const info = id => meta?.models?.[id] || ctx.config?.providers?.[provider]?.modelInfo?.[id] || {};
  const models = Object.keys(routes).filter(id => routes[id]?.multi && !info(id).gone && !info(id).video)
    .map(id => ({id, name:info(id).name || id}));
  const found = models.find(entry => entry.id === model) || models[0];
  const tiers = found ? info(found.id).sizes || ['1K','2K','4K'] : [];
  const sizes = tiers.filter(tier => ['1K','2K','4K','8K'].includes(tier));
  if (displayed && (!found || found.id !== model || !sizes.includes(size)))
    throw new Error('所选渠道、模型或分辨率已不可用，请重新选择');
  return {provider,models,model:found?.id || null,sizes,
    size:sizes.includes(size)?size:sizes.includes('2K')?'2K':sizes[0] || null,
    ratios:found?ratiosFor(routes[found.id]):[]};
}
module.exports = { lightingRoute };
