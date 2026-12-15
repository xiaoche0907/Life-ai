
const { ipcMain } = require('electron');
const ctx = require('./ctx');
const { isImageModel } = require('./model-kind');

const config = ctx.config;

const PROVIDERS = {


  momo: { label: '墨墨', base: 'https://api.momoapi.icu', currency: '¥', dynamicModels: true, models: {},
    imageActions: { '[Mo]nano-banana3': { split: 'gemini', multi: true, wideRatios: true } } },
  aji: {



    label: 'AJI', base: 'https://ai.ajiai.top', currency: '¥',
    imageActions: { 'gemini-nano-banana-3': { split: 'gemini', multi: true, wideRatios: true }, 'nano-banana-3': { split: 'gemini', multi: true, wideRatios: true } },
    models: {
      'Banana-pro-A': { name: '香蕉ProA经济', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.06, '2K': 0.08, '4K': 0.10 }, def: '2K', suffix: true },
      'Banana-pro-D': { name: '香蕉ProD', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.1, '2K': 0.1, '4K': 0.1 }, def: '2K', suffix: true },
      'AJbanana3': { name: '香蕉Pro', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.15, '2K': 0.16, '4K': 0.18 }, def: '2K', suffix: true, maxRefs: 14 },








      'gemini-nano-banana-3': { name: '香蕉3', sizes: ['1K', '2K', '4K', '8K'], prices: { '1K': 0.10, '2K': 0.10, '4K': 0.10, '8K': 0.15 }, def: '2K', suffix: true, suffixForce: true, maxRefs: 14 },
      'nano-banana-3': { name: '香蕉3轻', sizes: ['1K', '2K', '4K', '8K'], prices: { '1K': 0.10, '2K': 0.10, '4K': 0.10, '8K': 0.12 }, def: '2K', suffix: true, maxRefs: 14 },



      'banana-2.1': { name: '香蕉2.1', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.08, '2K': 0.08, '4K': 0.08 }, def: '2K', suffix: true },
      'gemini-2.5-flash-image': { name: '香蕉1', sizes: ['1K'], prices: { '1K': 0.04 }, def: '1K', suffix: false },

      'gpt-image-2.5-sunburst': { name: 'gpt-image-2.5-sunburst', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.10, '2K': 0.10, '4K': 0.10 }, def: '1K', suffix: false, api: 'openai' },
      'gpt-image-2.5-flare': { name: 'gpt-image-2.5-flare', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.09, '2K': 0.09, '4K': 0.09 }, def: '1K', suffix: false, api: 'openai' },
      'gpt-image-2': { name: 'gpt-image-2', sizes: ['1K'], prices: { '1K': 0.07 }, def: '1K', suffix: false, api: 'openai' },
    },
    chatModels: {






      'gpt-6-astra': { name: 'GPT-6 Astra', price: 0.04 },
      'gpt-5.6-sol': { name: 'GPT-5.6 Sol', price: 0.03 },
      'gpt-5.6-terra': { name: 'GPT-5.6 Terra', price: 0.03 },
    },
  },
  grs: {







    label: 'GRS', base: 'https://grsai.dakka.com.cn', currency: '积分',
    imageActions: {
      'nano-banana-3': { split: 'grs', multi: true, wideRatios: true },
      'nano-banana-2.1': { wideRatios: true },
      'nano-banana-2': { wideRatios: true },
    },
    models: {
      'nano-banana-3': { name: 'nano-banana-3', sizes: ['1K', '2K', '4K'], prices: { '1K': 1400, '2K': 1400, '4K': 1400 }, unit: '次', cny: 0.07, def: '1K', api: 'grs', transparent: true },



      'nano-banana-2.1': { name: 'nano-banana-2.1', sizes: ['1K', '2K', '4K'], prices: { '1K': 1200, '2K': 1200, '4K': 1200 }, cny: 0.06, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-2': { name: 'nano-banana-2', sizes: ['1K', '2K', '4K'], prices: { '1K': 1200, '2K': 1200, '4K': 1200 }, cny: 0.06, def: '1K', suffix: false },
      'nano-banana-2-lite': { name: 'nano-banana-2-lite', sizes: ['1K'], prices: { '1K': 440 }, cny: 0.022, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-fast': { name: 'nano-banana-fast', sizes: ['1K'], prices: { '1K': 440 }, cny: 0.022, def: '1K', suffix: false },
      'nano-banana-pro': { name: 'nano-banana-pro', sizes: ['1K', '2K', '4K'], prices: { '1K': 1800, '2K': 1800, '4K': 1800 }, cny: 0.09, def: '1K', suffix: false, maxRefs: 14 },
      'gpt-image-2': { name: 'gpt-image-2', sizes: ['1K'], prices: { '1K': 600 }, cny: 0.03, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2-vip': { name: 'gpt-image-2-vip', sizes: ['1K', '2K', '4K'], prices: { '1K': 2600, '2K': 2600, '4K': 2600 }, cny: 0.13, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.5': { name: 'gpt-image-2.5', sizes: ['1K'], prices: { '1K': 600 }, cny: 0.03, def: '1K', suffix: false, api: 'grs' },


      'gpt-image-2.5-sunburst': { name: 'gpt-image-2.5-sunburst', sizes: ['1K', '2K', '4K'], prices: { '1K': 2800, '2K': 2800, '4K': 2800 }, cny: 0.14, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.5-flare': { name: 'gpt-image-2.5-flare', sizes: ['1K', '2K', '4K'], prices: { '1K': 2600, '2K': 2600, '4K': 2600 }, cny: 0.13, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.6': { name: 'gpt-image-2.6', sizes: ['1K'], prices: { '1K': 600 }, cny: 0.03, def: '1K', api: 'grs' },
      'gpt-image-2.6-flare': { name: 'gpt-image-2.6-flare · GIF', sizes: ['1K', '2K', '4K'], prices: { '1K': 2600, '2K': 2600, '4K': 2600 }, cny: 0.13, def: '1K', api: 'grs', outputFormat: 'gif' },
      'gpt-image-2.6-sunburst': { name: 'gpt-image-2.6-sunburst · GIF', sizes: ['1K', '2K', '4K'], prices: { '1K': 2800, '2K': 2800, '4K': 2800 }, cny: 0.14, def: '1K', api: 'grs', outputFormat: 'gif' },
      'nano-banana-2-cl': { name: 'nano-banana-2-cl', sizes: ['1K'], prices: { '1K': 6000 }, cny: 0.3, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-2-2k-cl': { name: 'nano-banana-2-2k-cl', sizes: ['2K'], prices: { '2K': 9000 }, cny: 0.45, def: '2K', suffix: false, api: 'grs' },
      'nano-banana-2-4k-cl': { name: 'nano-banana-2-4k-cl', sizes: ['4K'], prices: { '4K': 13000 }, cny: 0.65, def: '4K', suffix: false, api: 'grs' },
      'nano-banana-pro-cl': { name: 'nano-banana-pro-cl', sizes: ['1K'], prices: { '1K': 10000 }, cny: 0.5, def: '1K', suffix: false, api: 'grs', maxRefs: 14 },
      'nano-banana-pro-vip': { name: 'nano-banana-pro-vip', sizes: ['1K', '2K'], prices: { '1K': 10000, '2K': 10000 }, cny: 0.5, def: '1K', suffix: false, api: 'grs', maxRefs: 14 },
      'nano-banana-pro-4k-vip': { name: 'nano-banana-pro-4k-vip', sizes: ['4K'], prices: { '4K': 18000 }, cny: 0.9, def: '4K', suffix: false, api: 'grs', maxRefs: 14 },




      'agnes-video-2.5': { name: 'agnes-video-2.5 视频', video: true, unit: '秒', sizes: ['720p', '1080p', '2k'], prices: { '720p': 2000, '1080p': 3400, '2k': 4600 }, def: '720p', secs: [4, 12], aspects: ['16:9', '9:16', '21:9', '4:3', '1:1', '3:4'], api: 'grs-video' },

      'minimax-h3': { name: 'minimax-h3 视频', video: true, unit: '秒', sizes: ['480p', '768p', '1080p'], prices: { '480p': 1000, '768p': 1400, '1080p': 3000 }, def: '768p', secs: [1, 15], secsMax: { '1080p': 10 }, aspects: ['landscape', 'portrait'], api: 'grs-video' },
      'wan-3.0': { name: 'wan-3.0 视频', video: true, unit: '秒', sizes: ['480p', '720p', '1080p'],
        prices: Date.now() < Date.parse('2026-12-31T00:00:00+08:00') ? { '480p': 2700, '720p': 5400, '1080p': 10800 } : { '480p': 3300, '720p': 6600, '1080p': 13200 },
        def: '720p', secs: [2, 30], aspects: ['16:9', '9:16', '21:9', '4:3', '1:1', '3:4'], api: 'grs-video' },
      'happywan': { name: 'happywan 视频', video: true, unit: '秒', sizes: ['480p', '720p', '1080p'], prices: { '480p': 5100, '720p': 10200, '1080p': 20400 }, def: '720p', secs: [2, 45], aspects: ['16:9', '9:16', '21:9', '4:3', '1:1', '3:4'], api: 'grs-video' },
    },


    chatModels: {
      'gemini-3.8-flash': { name: 'Gemini 3.8 Flash', price: 3.5 },
      'gpt-6.2-sol': { name: 'GPT-6.2 Sol', price: 4.5 },
      'gpt-6.2-astra': { name: 'GPT-6.2 Astra', price: 18 },
      'gpt-6.1-sol': { name: 'GPT-6.1 Sol', price: 4.5 },
      'gpt-6.1-terra': { name: 'GPT-6.1 Terra', price: 4.5 },
      'gemini-3.7-flash': { name: 'Gemini 3.7 Flash', price: 3.5 },
      'gemini-3.5-flash': { name: 'Gemini 3.5 Flash', price: 10 },
      'gemini-3.5-flash-lite': { name: 'Gemini 3.5 Flash Lite', price: 2.5 },
      'gemini-3.1-pro': { name: 'Gemini 3.1 Pro', price: 7 },
      'gemini-3.1-flash-lite': { name: 'Gemini 3.1 Flash Lite', price: 1.5 },
      'gemini-3-pro': { name: 'Gemini 3 Pro', price: 7 },
      'gemini-3-flash': { name: 'Gemini 3 Flash', price: 3 },
      'gemini-2.5-pro': { name: 'Gemini 2.5 Pro', price: 6.25 },
      'gemini-2.5-flash': { name: 'Gemini 2.5 Flash', price: 2 },
      'gpt-6-astra': { name: 'GPT-6 Astra', price: 20 },
      'gpt-5.6-terra': { name: 'GPT-5.6 Terra', price: 5.2 },
      'gpt-5.6-sol': { name: 'GPT-5.6 Sol', price: 13 },
    },
  },




  agnes: {
    label: 'Agnes', base: 'https://api.agnes-ai.cn', currency: '¥', models: {
      'agnes-image-2.5-flash': { name: 'Agnes Image 2.5 Flash', sizes: ['1K', '2K', '3K', '4K'], prices: { '1K': 0, '2K': 0, '3K': 0, '4K': 0 }, list: { '1K': 0.07, '2K': 0.12, '3K': 0.14, '4K': 0.16 }, def: '2K', suffix: false, api: 'agnes' },
      'agnes-image-2.1-flash': { name: 'Agnes Image 2.1 Flash', sizes: ['1K', '2K', '3K', '4K'], prices: { '1K': 0, '2K': 0, '3K': 0, '4K': 0 }, list: { '1K': 0.07, '2K': 0.12, '3K': 0.14, '4K': 0.16 }, def: '2K', suffix: false, api: 'agnes' },

      'agnes-video-2.5-flash': { name: 'Agnes Video 2.5 Flash 视频', video: true, unit: '秒', sizes: ['720P'], prices: { '720P': 0 }, list: { '720P': 0.15 }, def: '720P', secs: [4, 12], aspects: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], api: 'agnes-video' },
    },


    chatModels: {
      'agnes-3.0-flash': { name: 'Agnes 3.0 Flash', price: 0 },
      'agnes-2.5-flash': { name: 'Agnes 2.5 Flash', price: 0 },
      'agnes-2.5-pro': { name: 'Agnes 2.5 Pro', price: 6 },
      'agnes-2.5-pro-beta': { name: 'Agnes 2.5 Pro Beta', price: 2.1 },
    },
  },











  volc: {
    label: '火山', base: 'https://ark.cn-beijing.volces.com', currency: '¥',
    imageActions: {
      'doubao-seedream-5-5-261028': { split: 'seedream' },
      'doubao-seedream-5-0-pro-260628': { split: 'seedream' },
      'doubao-seedream-5-0-flash-260915': { split: 'seedream' },
    },
    models: {
      'doubao-seedream-5-5-261028': { name: 'Seedream 5.5', sizes: ['1K', '1.5K', '2K'], def: '2K', api: 'volc', px: [921600, 8294400], maxRefs: 10 },
      'doubao-seedream-5-0-pro-260628': { name: 'Seedream 5.0 Pro', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.30, '2K': 0.60, '4K': 0.60 }, def: '2K', suffix: false, api: 'volc', px: [921600, 4624220], maxRefs: 10 },
      'doubao-seedream-5-0-flash-260915': { name: 'Seedream 5.0 Flash', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.12, '2K': 0.12, '4K': 0.12 }, def: '2K', suffix: false, api: 'volc', px: [921600, 4624220], maxRefs: 10 },
      'doubao-seedream-5-0-260128': { name: 'Seedream 5.0 Lite', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.22, '2K': 0.22, '4K': 0.22 }, def: '2K', suffix: false, api: 'volc', px: [3686400, 16777216], maxRefs: 14, seq: true },
      'doubao-seedream-4-0-20260415': { name: 'Seedream 4.0', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.20, '2K': 0.20, '4K': 0.20 }, def: '2K', suffix: false, api: 'volc', px: [921600, 16777216], maxRefs: 14, seq: true },
      'doubao-seedance-2-5-260628': { name: 'Seedance 2.5 视频', video: true, unit: '秒', sizes: ['480p', '720p', '1080p'], prices: { '480p': 0.67, '720p': 1.51, '1080p': 3.74 }, def: '720p', secs: [4, 30], aspects: ['adaptive'], api: 'volc-video' },
      'doubao-seedance-2-0-260128': { name: 'Seedance 2.0 视频', video: true, unit: '秒', sizes: ['480p', '720p', '1080p', '4k'], prices: { '480p': 0.46, '720p': 0.99, '1080p': 2.48, '4k': 5.05 }, def: '720p', secs: [4, 15], aspects: ['adaptive'], api: 'volc-video' },
      'doubao-seedance-2-0-fast-260128': { name: 'Seedance 2.0 Fast 视频', video: true, unit: '秒', sizes: ['480p', '720p'], prices: { '480p': 0.37, '720p': 0.80 }, def: '720p', secs: [4, 15], aspects: ['adaptive'], api: 'volc-video' },
      'doubao-seedance-2-0-mini-260615': { name: 'Seedance 2.0 Mini 视频', video: true, unit: '秒', sizes: ['480p', '720p'], prices: { '480p': 0.23, '720p': 0.50 }, def: '720p', secs: [4, 15], aspects: ['adaptive'], api: 'volc-video' },
      'doubao-seedance-1-0-pro-fast-251015': { name: 'Seedance 1.0 Pro Fast 视频', video: true, unit: '秒', sizes: ['480p', '720p', '1080p'], prices: { '480p': 0.04, '720p': 0.09, '1080p': 0.21 }, def: '720p', secs: [2, 12], aspects: ['adaptive'], api: 'volc-video' },
    },
    chatModels: {
      'doubao-seed-2-1-pro-260915': { name: '豆包 Seed 2.1 Pro', price: 30 },
      'doubao-seed-2-1-lite-260915': { name: '豆包 Seed 2.1 Lite', price: 2.7 },
      'doubao-seed-2-1-turbo-260628': { name: '豆包 Seed 2.1 Turbo', price: 15 },
      'doubao-seed-evolving': { name: '豆包 Seed Evolving', price: 30 },
      'doubao-seed-2-0-lite-260428': { name: '豆包 Seed 2.0 Lite', price: 3.6 },
      'doubao-seed-2-0-mini-260428': { name: '豆包 Seed 2.0 Mini', price: 2 },
    },
  },


  evolink: {
    label: 'EvoLink', base: 'https://api.evolink.ai', fixedBase: true, currency: '¥', dynamicModels: true, api: 'evolink', models: {},
    imageActions: {
      'gemini-nano-banana-3': { mask: 'local', split: true, multi: true, upscale: true, svg: true, svgSizes: ['1K', '2K', '4K'], wideRatios: true, thinking: ['min', 'medium', 'high'] },
      'gemini-nano-banana-2.1': { wideRatios: true, thinking: ['min', 'medium', 'high'] },
      'doubao-seedream-5.5-layerize': { split: 'seedream' },
      'doubao-seedream-5.0-pro-layerize': { split: 'seedream' },
    },
  },
  google: {
    label: 'Google 官方', base: 'https://generativelanguage.googleapis.com', fixedBase: true, noBalance: true,
    imageActions: {
      'gemini-nano-banana-3': { mask: 'native', split: true, multi: true, upscale: true, svg: true, svgSizes: ['1K', '2K'], wideRatios: true, thinking: ['min', 'medium', 'high'] },
      'gemini-nano-banana-2.1': { wideRatios: true, thinking: ['min', 'medium', 'high'] },
    },
    currency: '$', models: {
      'gemini-nano-banana-3': { name: '香蕉3', sizes: ['1K', '2K', '4K', '8K'], def: '1K', maxRefs: 14, transparent: true },
      'gemini-nano-banana-2.1': { name: '香蕉2.1', sizes: ['1K', '2K', '4K'], def: '1K', maxRefs: 14 },
    },
  },
  custom: { label: '自定义', base: '', currency: '', dynamicModels: true, models: {} },
};



function metaOf(prov) {
  if (PROVIDERS[prov]) return PROVIDERS[prov];
  if (/^cus_/.test(prov) && config.providers[prov]) {
    return { label: config.providers[prov].label || prov, base: '', currency: '', dynamicModels: true, models: {}, custom: true };
  }
  return null;
}

function metaTable() {
  const out = Object.assign({}, PROVIDERS);
  for (const k of Object.keys(config.providers)) if (/^cus_/.test(k)) out[k] = metaOf(k);
  return out;
}







const BALANCE_TIMEOUT = 20000;
const queryCache = new Map();
function sharedQuery(kind, provider, query) {
  const prov = (typeof provider === 'string' && provider) || config.provider || 'aji';
  const pc = config.providers[prov] || {};
  const key = require('crypto').createHash('sha256').update(JSON.stringify([kind, prov, pc.base, pc.key])).digest('hex');
  const cached = queryCache.get(key);
  if (cached && (cached.pending || cached.until > Date.now())) return cached.promise;
  const entry = { pending: true, until: 0, promise: null };
  entry.promise = Promise.resolve().then(() => query({}, prov)).then(result => {
    entry.pending = false;
    entry.until = result.retryAt || Date.now() + (result.ok ? 30000 : 5000);
    return result;
  }, error => {
    queryCache.delete(key);
    throw error;
  });
  queryCache.set(key, entry);
  if (queryCache.size > 100) queryCache.delete(queryCache.keys().next().value);
  return entry.promise;
}
async function fetchWithTimeout(url, opt, timeoutMs) {
  return fetch(url, { ...opt, signal: AbortSignal.timeout(timeoutMs || BALANCE_TIMEOUT) });
}
function balanceHttpError(response) {
  if (response.status === 401) return { ok: false, error: '渠道拒绝了当前 Key，请检查所选渠道的 Key 是否有效' };
  if (response.status !== 429) return { ok: false, error: 'HTTP ' + response.status };
  const after = response.headers.get('retry-after');
  const until = /^\d+$/.test(after) ? Date.now() + Number(after) * 1000 : Date.parse(after);
  return { ok: false, error: 'HTTP 429', retryAt: until > Date.now() ? until : Date.now() + 60000 };
}
async function queryBalance(_event, provider) {
  const prov = (typeof provider === 'string' && provider) || config.provider || 'aji';
  const pc = config.providers[prov] || {};
  const meta = metaOf(prov) || {};
  if (meta.noBalance) return { ok: false, error: '请在 Google AI Studio 查看用量和账单' };
  const base = ((meta.fixedBase ? '' : pc.base) || meta.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  if (!base || !key) return { ok: false, error: '未配置地址/Key' };
  const kerr = ctx.keyIssue(key, meta.label || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    if (prov === 'aji') {
      const resp = await fetchWithTimeout(base + '/api/usage/token', {
        headers: { 'Authorization': 'Bearer ' + key },
      });
      if (!resp.ok) return balanceHttpError(resp);
      const j = await resp.json();
      if (j && j.data && j.data.total_available !== undefined) {
        return { ok: true, usd: j.data.total_available / 500000, currency: '$' };
      }
      return { ok: false, error: '无法解析额度数据' };
    }
    if (prov === 'grs') {
      const resp = await fetchWithTimeout(base + '/client/openapi/getAPIKeyCredits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      });
      if (!resp.ok) return balanceHttpError(resp);
      const j = await resp.json();
      if (j.code === 0 && j.data) return { ok: true, credits: j.data.credits, currency: '积分' };
      return { ok: false, error: j.msg || '积分查询异常' };
    }

    if (prov === 'agnes') return { ok: false, error: 'Agnes 没有余额查询接口（flash 系现价免费）' };
    if (prov === 'volc') return { ok: false, error: '火山方舟的余额要到火山控制台「费用中心」看（API Key 查不了余额）' };
    if (prov === 'evolink') {
      const resp = await fetchWithTimeout(base + '/v1/credits', { headers: { 'Authorization': 'Bearer ' + key } });
      if (!resp.ok) return balanceHttpError(resp);
      const j = await resp.json();
      const d = (j && j.data) || {};

      const nums = [d.token && d.token.remaining_credits, d.user && d.user.remaining_credits]
        .filter((v) => typeof v === 'number' && isFinite(v));
      if (!nums.length) return { ok: false, error: '无法解析额度数据' };
      const min = Math.min.apply(null, nums);
      return { ok: true, credits: Math.round(min * 100) / 100, currency: '积分', note: '账号 / 本 Key 剩余取较小值' };
    }
    const resp = await fetchWithTimeout(base + '/api/usage/token/', {
      headers: { 'Authorization': 'Bearer ' + key },
    });
    if (!resp.ok) return balanceHttpError(resp);
    const j = await resp.json();
    const d = j.data || j;
    return { ok: true, cny: d.balance_cny, usd: d.balance_usd, unlimited: !!d.unlimited_quota };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' || e.name === 'AbortError' ? '余额查询超时，请重试' : e.message || String(e) };
  }
}
ipcMain.handle('ai-balance', (_event, provider) => sharedQuery('balance', provider, queryBalance));



const EVOLINK_MODELS_URL = 'https://direct.evolink.ai/v1/models';
const EVOLINK_PRICING_URL = 'https://api.evolink.ai/web/api/models/pricing';
let evolinkPriceCache = null;
let evolinkPriceAt = 0;
async function evolinkCatalog() {
  if (evolinkPriceCache && Date.now() - evolinkPriceAt < 10 * 60000) return evolinkPriceCache;
  const resp = await fetchWithTimeout(EVOLINK_PRICING_URL, {}, 30000);
  if (!resp.ok) throw new Error('价格目录 HTTP ' + resp.status);
  const j = await resp.json();
  const rows = (j && j.data) || [];
  const by = new Map();
  for (const r of rows) {
    if (!r || r.model_type !== 'image' || !r.model_name) continue;
    if (!by.has(r.model_name)) by.set(r.model_name, []);
    by.get(r.model_name).push(r);
  }
  evolinkPriceCache = by;
  evolinkPriceAt = Date.now();
  return by;
}
const EVOLINK_TIER_ORDER = ['1K', '1.5K', '2K', '3K', '4K', '8K'];


const EVOLINK_TIER_DOC = { 'gemini-nano-banana-3-upscale': ['2K', '4K', '8K'] };
function evolinkInfoOf(rows, id) {
  const tierPrice = {};
  let flat = null;
  for (const r of rows || []) {

    if (!r || (r.billing_rule && r.billing_rule !== 'per_image')) continue;
    const sku = String(r.sku_name || '');
    if (/input image/i.test(sku)) continue;

    const m1 = /-\s*(\d+(?:\.\d+)?)\s*K\s+Output\s*$/i.exec(sku);
    const m2 = /-\s*Output Image\s+([\d.K\/\s]+)$/i.exec(sku);
    const tiers = m1 ? [m1[1] + 'K'] : (m2 ? m2[1].split('/').map((s) => s.replace(/\s+/g, '')).filter(Boolean) : null);
    if (tiers) {
      for (const t0 of tiers) {
        const t = t0.toUpperCase();
        if (tierPrice[t] == null && r.cny_price != null) tierPrice[t] = Number(r.cny_price) || 0;
      }
    } else if (flat == null && !/\s-\s/.test(sku) && r.cny_price != null) {


      flat = Number(r.cny_price) || 0;
    }
  }
  const sizes = Object.keys(tierPrice);
  if (!sizes.length) return flat == null ? null : { sizes: [], prices: {}, flat, def: '2K' };
  if (flat != null && tierPrice['2K'] == null) tierPrice['2K'] = flat;
  let list = Object.keys(tierPrice).sort((a, b) => EVOLINK_TIER_ORDER.indexOf(a) - EVOLINK_TIER_ORDER.indexOf(b));
  const docTiers = id && EVOLINK_TIER_DOC[id];
  if (docTiers) list = list.filter((t) => docTiers.includes(t));
  if (!list.length) return null;
  return { sizes: list, prices: tierPrice, flat, def: list.includes('2K') ? '2K' : list[0] };
}
async function queryModelsEvolink(pc, key) {
  let ids = null, modelErr = '';
  try {
    const resp = await fetchWithTimeout(EVOLINK_MODELS_URL, { headers: { 'Authorization': 'Bearer ' + key } }, 25000);
    if (resp.ok) {
      const data = await resp.json();
      ids = (data.data || []).map((m) => m && m.id).filter(Boolean).map(String);
    } else modelErr = '模型清单 HTTP ' + resp.status;
  } catch (e) { modelErr = (e && e.message) || String(e); }

  let cat = new Map();
  let catErr = '';
  try { cat = await evolinkCatalog(); } catch (e) { catErr = (e && e.message) || String(e); }


  let list = [];
  if (cat.size) {
    list = [...cat.keys()].filter((id) => isImageModel(id));
    if (ids) { const have = new Set(ids); list = list.filter((id) => have.has(id)); }
  } else if (ids) {
    list = ids.filter((id) => isImageModel(id));
  }
  if (!list.length) return { ok: false, error: modelErr || catErr || '没拿到生图模型（检查 Key 或稍后再试）' };

  list.sort();
  const info = {};
  for (const id of list) { const inf = evolinkInfoOf(cat.get(id), id); if (inf) info[id] = inf; }
  pc.models = list;
  pc.modelInfo = info;
  if (pc.model && !list.includes(pc.model)) pc.model = '';
  ctx.saveConfig();
  if (ctx.broadcast) ctx.broadcast('providers-changed', {});
  return { ok: true, models: list, total: list.length, tiers: Object.keys(info).filter((k) => info[k].sizes.length > 1).length, hint: catErr || '' };
}


async function queryModels(_event, provider) {

  const prov = (typeof provider === 'string' && provider) || config.provider;
  const meta = metaOf(prov);
  if (!meta || !meta.dynamicModels) return { ok: false, error: '该渠道模型为内置列表' };
  const pc = config.providers[prov];



  const base = ((meta.fixedBase ? '' : pc.base) || meta.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  if (!base || !key) return { ok: false, error: '请先填写该渠道的地址和Key' };
  const kerr = ctx.keyIssue(key, (meta && meta.label) || prov);
  if (kerr) return { ok: false, error: kerr };
  if (prov === 'evolink') {
    try { return await queryModelsEvolink(pc, key); }
    catch (e) { return { ok: false, error: e.name === 'TimeoutError' || e.name === 'AbortError' ? '请求超时（网络或代理没通）' : (e.message || String(e)) }; }
  }
  try {

    const resp = await fetchWithTimeout(base + '/v1/models', {
      headers: { 'Authorization': 'Bearer ' + key },
    }, 25000);
    if (!resp.ok) return balanceHttpError(resp);
    const data = await resp.json();

    const all = (data.data || []).map((m) => m.id).filter(Boolean);
    const ids = all.filter(isImageModel).sort();
    pc.models = ids;
    if (pc.model && !ids.includes(pc.model)) pc.model = '';
    ctx.saveConfig();
    return { ok: true, models: ids, total: all.length };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' || e.name === 'AbortError' ? '请求超时（网络或代理没通）' : (e.message || String(e)) };
  }
}
ipcMain.handle('ai-models', (_event, provider) => sharedQuery('models', provider, queryModels));



async function queryModelsFor(_e, prov) {
  const meta = metaOf(prov);
  if (!meta) return { ok: false, error: '渠道不存在' };
  const pc = config.providers[prov];
  if (!pc) return { ok: false, error: '渠道不存在' };
  if (meta.dynamicModels) return queryModels(_e, prov);
  if (prov === 'volc') return { ok: true, models: Object.keys(meta.models), total: Object.keys(meta.models).length, builtin: true };

  const base = ((meta.fixedBase ? '' : pc.base) || meta.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  if (!base || !key) return { ok: false, error: '请先填该渠道的 Key' };
  const kerr = ctx.keyIssue(key, meta.label || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    if (prov === 'google') {
      const models = Object.keys(meta.models);
      const model = models.includes(pc.model) ? pc.model : models[0];
      const resp = await fetchWithTimeout(base + '/v1beta/models/' + model, {
        headers: { 'x-goog-api-key': key }, redirect: 'error',
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => null);
        if (resp.status === 429) return balanceHttpError(resp);
        const detail = data?.error?.message?.replaceAll(key, '[Key]').slice(0, 210);
        return { ok: false, error: `HTTP ${resp.status}${detail ? ' — ' + detail : ''}` };
      }
      const info = await resp.json();
      if (info.name !== 'models/' + model) return { ok: false, error: 'Google 未返回所选模型的信息' };
      return { ok: true, models: [model], total: 1, builtin: true };
    }
    const resp = await fetchWithTimeout(base + '/v1/models', { headers: { Authorization: 'Bearer ' + key } }, 25000);
    if (!resp.ok) return balanceHttpError(resp);
    const data = await resp.json();
    const all = (data.data || data.models || []).map((m) => (typeof m === 'string' ? m : (m.id || m.name))).filter(Boolean).map(String);
    const ids = all.filter(isImageModel).sort();
    pc.models = ids;
    if (pc.model && !ids.includes(pc.model)) pc.model = '';
    ctx.saveConfig();
    if (ctx.broadcast) ctx.broadcast('providers-changed', {});
    return { ok: true, models: ids, total: all.length };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' || e.name === 'TimeoutError' ? '请求超时' : (e.message || String(e)) };
  }
}
ipcMain.handle('ai-models-for', (_event, provider) => sharedQuery(metaOf(provider)?.dynamicModels ? 'models' : 'models-for', provider, queryModelsFor));


ipcMain.handle('get-providers', () => ({
  current: config.provider,
  meta: metaTable(),
  conf: config.providers,
}));

ctx.PROVIDERS = PROVIDERS;
ctx.providerMeta = metaOf;
