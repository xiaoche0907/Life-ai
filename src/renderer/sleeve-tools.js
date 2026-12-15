(function () {
  const option = (key, label, icon, extra) => ({ key, label, icon, ...extra });
  function options(id, cfg) {
    const gen = cfg.gen || {};
    switch (id) {
      case 'colorcal': return [option('light', '轻校准', 'cc-light'), option('chart', '色卡校准', 'cc-chart', { on: !!gen.chartOn }), option('lut', 'LUT精修', 'cc-lut')];
      case 'anti': return [option('1', '翻转', 'anti', { on: gen.antiMode === 1 }), option('2', '色相', 'anti', { on: gen.antiMode === 2 }), option('3', '色相＋翻转', 'anti', { on: gen.antiMode === 3 })];
      case 'batchall': return [option('toggle', '批处理', 'batchall', { on: gen.batchAll === '1' })];
      case 'lock': return [option('toggle', cfg.locked ? '已锁定' : '布局锁定', cfg.locked ? 'lock' : 'lock-open', { on: !!cfg.locked })];
      case 'layout': return [
        ...(cfg.layouts?.default ? [option('__default', '默认布局', 'layout')] : []),
        ...(cfg.layouts?.custom || []).map(item => option('layout:' + item.name, item.name, item.icon || 'layout')),
        option('save', '保存当前布局', 'layout')
      ];
      default: return [];
    }
  }
  async function execute(id, key, cfg, api) {
    const gen = cfg.gen || {};
    if (id === 'colorcal') {
      if (key === 'light' || key === 'lut') return api.psExec(key === 'light' ? 'colorCalibrate' : 'lutCalibrate', {}, key === 'lut' ? 600000 : 60000);
      if (key === 'chart') await api.setConfig({ gen: { chartOn: !gen.chartOn } });
    } else if (id === 'anti') await api.setConfig({ gen: { antiMode: gen.antiMode === Number(key) ? 0 : Number(key) } });
    else if (id === 'batchall') await api.setConfig({ gen: { batchAll: gen.batchAll === '1' ? '0' : '1' } });
    else if (id === 'lock') await api.setConfig({ locked: !cfg.locked });
    else if (id === 'layout') {
      if (key === 'save') {
        const result = await api.inputPop({ placeholder: '布局名称（最多12字）', maxLength: 12 });
        const name = typeof result === 'string' ? result : result?.text;
        if (name) return api.layoutSave(name);
      } else return api.layoutApply(key === '__default' ? key : key.slice(7));
    }
    else api.sleeveOpen(id, false);
    return { ok: true };
  }
  const api = { options, execute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.ORANGE_SLEEVE_TOOLS = api;
})();
