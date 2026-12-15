
(() => {
  if (window.parent === window || new URLSearchParams(location.search).get('view') !== 'toolbar') return;
  const api = window.parent.orange;
  const id = new URLSearchParams(location.search).get('card') || 'prompt-box';
  const ownKeys = new Set(['provider', 'model', 'ratio', 'textRatio', 'textReturn', 'size', 'count', 'videoSecs', 'videoRes']);
  let pending = Promise.resolve();
  const settings = async () => { await pending; return api.getGenerationSettings(id); };
  const scoped = {
    ...api,
    aiModels: async () => api.aiModels((await settings()).provider),
    aiBalance: async () => api.aiBalance((await settings()).provider),
    getConfig: async () => { const [cfg, own] = await Promise.all([api.getConfig(), settings()]); return { ...cfg, provider: own.provider, gen: { ...cfg.gen, ...own } }; },
    getProviders: async () => {
      const [p, own] = await Promise.all([api.getProviders(), settings()]);
      p.current = own.provider;
      for (const [provider, model] of Object.entries({ ...own.models, [own.provider]: own.model })) {
        if (p.conf[provider]) p.conf[provider] = { ...p.conf[provider], model };
      }
      return p;
    },
    setConfig: patch => {
      const own = {}, shared = { ...patch };
      if (patch.gen) { shared.gen = { ...patch.gen }; for (const key of ownKeys) if (key in patch.gen) { own[key] = patch.gen[key]; delete shared.gen[key]; } if (!Object.keys(shared.gen).length) delete shared.gen; }
      if (patch.provider) { own.provider = patch.provider; delete shared.provider; }
      if (id === 'prompt-box' && patch.thinkingLevel) {
        own.thinkingLevel = patch.thinkingLevel; own.thinkingMode = patch.thinkingMode;
        delete shared.thinkingLevel; delete shared.thinkingMode;
      }
      if (patch.providers) {
        shared.providers = {};
        for (const [provider, conf] of Object.entries(patch.providers)) { const rest = { ...conf }; if (Object.hasOwn(rest, 'model')) { own.model = rest.model; delete rest.model; } if (Object.keys(rest).length) shared.providers[provider] = rest; }
        if (!Object.keys(shared.providers).length) delete shared.providers;
      }
      const update = pending.then(async () => {
        if (Object.keys(own).length) await api.setGenerationSettings(id, own);
        if (Object.keys(shared).length) await api.setConfig(shared);
      });

      pending = update.catch(() => {});
      return update;
    },
    onGenVars: callback => api.onGenVars(async g => callback({ ...g, ...await settings() })),
    armModule: () => {},
  };
  window.cardOrange = scoped;
  api.onGenerationSettings(({ id: changed, settings: own }) => {
    if (changed !== id) return;
    window.genBarEvents?.onGenVars?.(own);
    window.genBarEvents?.onProvidersChanged?.();
  });
})();
