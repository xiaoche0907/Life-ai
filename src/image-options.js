
(function () {
  const standardRatios = ['1:1', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '16:9', '9:16', '21:9'];
  const bananaRatios = [...standardRatios, '4:1', '1:4', '8:1', '1:8'];
  function ratiosFor(actions) {
    return actions?.wideRatios ? bananaRatios : standardRatios;
  }
  function splitSizes(actions, format, modelSizes) {
    if (format === 'svg' && actions?.svgSizes) return actions.svgSizes;
    return actions?.split === 'seedream' ? ['1K', '1.5K', '2K'] : modelSizes;
  }
  const agnesRatios = ['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9'];
  function imageInputLimit({ prov, model, mconf, pc }) {
    return mconf?.maxRefs || pc?.modelInfo?.[model]?.maxRefs || (prov === 'evolink' && model === 'gemini-nano-banana-3' ? 14 : 12);
  }
  function supportsTextImage(model, info, provider) {
    if (!model || info?.video || info?.gone) return false;
    const id = model.replace(/^\[[^\]]+\]/, '');
    if (/(?:^|-)(?:upscale|svg|layerize|edit|mask|i2i|image-to-image)(?:-|$)/i.test(id)) return false;
    if (['openai', 'agnes', 'grs', 'volc'].includes(info?.api)) return true;
    if (provider === 'evolink' && /^doubao-seedream-[\d.]+(?:-(?:pro|lite|flash))?$/i.test(id)) return true;
    return /^(?:(?:gemini-)?nano-banana(?:$|[-\d])|(?:AJ)?banana(?:-|\d)|gemini-[\d.]+-(?:pro|flash)(?:-lite)?-image(?:-preview)?$)/i.test(id);
  }
  function textRatios(model, actions) {
    return /^agnes-image-/i.test(model) ? agnesRatios : ratiosFor(actions);
  }
  const options = { standardRatios, bananaRatios, agnesRatios, ratiosFor, splitSizes, supportsTextImage, textRatios, imageInputLimit };
  if (typeof module !== 'undefined' && module.exports) module.exports = options;
  else window.imageOptions = options;
})();
