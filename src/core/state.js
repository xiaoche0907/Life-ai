
const { app, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const LS = require('./layout-scale');

const SRC = path.join(__dirname, '..');
const TWEEN_MODELS = ['4.6'];
const displayOptions = require('./display-options');




const MODULES_ALL = JSON.parse(fs.readFileSync(path.join(SRC, 'modules.json'), 'utf8'));
const MODULES = MODULES_ALL.filter((m) => !m.locked);
const modById = Object.fromEntries(MODULES.map((m) => [m.id, m]));


const config = {
  ballPos: null,
  hubPos: null,
  hubOpen: false,
  sleeve: { order: [], folded: false, expanded: null, orientation: 'horizontal' },
  generationCards: {},
  cards: {},



  ui: { theme: 'dark', blur: 36, tint: 0.32, accent: '#19b5bc', style: 'classic', sideLabels: true, cardTitles: true, featureNotes: true, psOnlyTop: true, psDialogTop: true, cardScale: 100, popupKeep: 120 },
  api: { base: 'https://api.momoapi.icu', key: '', model: '', models: [] },
  provider: 'aji',
  providers: {
    momo: { base: 'https://api.momoapi.icu', key: '', model: '', models: [], balance: null },
    aji: { base: 'https://ai.ajiai.top', key: '', model: 'AJbanana3', balance: null },
    grs: { base: 'https://grsai.dakka.com.cn', key: '', model: 'nano-banana-pro', balance: null },
    custom: { base: '', key: '', model: '', models: [] },
    agnes: { base: 'https://api.agnes-ai.cn', key: '', model: 'agnes-image-2.5-flash', balance: null },
    volc: { base: 'https://ark.cn-beijing.volces.com', key: '', model: 'doubao-seedream-5-0-pro-260628', balance: null },


    evolink: { base: '', key: '', model: '', models: [], balance: null },
    google: { base: '', key: '', model: 'gemini-nano-banana-3' },
  },

  gen: { ratio: 'Auto', size: '2K', noSelFull: true, genTimeout: 600, autoCleanDays: 0, returnFormat: 'jpg', toSmartObject: true, autoCalOn: true, autoAlignOn: true, videoSecs: 5, videoRes: '', preStretch: true, alignLimit: 15, transferMode: 'auto', uploadPrecision: 0, uploadEdge: 2048, transparent: false, refsBackup: [], ctlBy: {}, multi: false },
  cacheDir: null,
  locked: false,
  layoutLock: false,



  perf: { lite: false, autoClosed: false },
  psAutoStart: { on: false, byUs: false, registered: false },
  forge: { url: '' },
  comfy: { url: 'http://127.0.0.1:8188', current: '', params: {} },
  autofix: { recipes: [], last: null, retry: 2, fuseAfter: 5 },
  qpresets: { hidden: [], overrides: {} },
  tween: { preview: 768, quality: 'std', model: '4.6' },
  thumbs: { w: 0, manualW: 384 },
  depthfx: { quality: 'std', hazeColor: null },
  models: { depth: 'da2s', matte: 'lite', point: 'sam1' },
  modelsDir: '',
  relight: { mapSrc: 'local', viewFit: 'cover' },
  layouts: { default: null, custom: [] },
  chat: { provider: 'grs', model: 'gemini-3.5-flash', base: '', key: '', history: [], systemPrompt: '', presets: [], roleModels: {},






    caps: { chat: {}, json: {}, ask: {} },




    corpus: { chat: 'b_corpus', json: 'b_corpus', ask: '__none__' },



    llm: { chat: { think: 'auto', max: 8192 }, json: { think: 'off', max: 8192 }, ask: { think: 'auto', max: 8192 } },

    memChars: 24000,


    auto: false },


  chatProviders: {
    aji: { label: 'AJI', base: 'https://ai.ajiai.top', key: '', models: [] },
    grs: { label: 'GRS', base: 'https://grsai.dakka.com.cn', key: '', models: [] },


    momo: { label: '墨墨', base: 'https://api.momoapi.icu', key: '', models: [] },
    agnes: { label: 'Agnes', base: 'https://api.agnes-ai.cn', key: '', models: [] },
    volc: { label: '火山', base: 'https://ark.cn-beijing.volces.com', key: '', models: [] },


    xcode: { label: 'xcode', base: 'https://api.xcode.best', key: '', models: [] },
  },
  stacks: [],



  plibUpdate: { base: '', auto: false, lastCheck: 0, lastResult: '' },




  updater: { autoApp: false, autoPlib: false, lastCheck: 0, lastResult: '', latest: '', notes: [], seen: '', doneFile: '', doneVersion: '' },
};
const configPath = () => path.join(app.getPath('userData'), 'orange-config.json');

const genDir = () => config.cacheDir || path.join(app.getPath('temp'), 'orange-ai');



function readConfigFile() {
  const p = configPath();
  for (const f of [p, p + '.bak1', p + '.bak2', p + '.bak3']) {
    try {
      if (!fs.existsSync(f)) continue;
      const txt = fs.readFileSync(f, 'utf8');
      if (!txt.trim()) continue;
      const j = JSON.parse(txt);
      if (f !== p) {
        try { fs.copyFileSync(p, p + '.corrupt-' + Date.now()); } catch {}
        try { fs.copyFileSync(f, p); } catch {}
        setTimeout(() => { try { ctx.olog('⚠️ 配置主文件损坏，已自动从备份恢复(' + path.basename(f) + ')', 'warn'); } catch {} }, 3000);
      }
      return j;
    } catch {}
  }
  return null;
}


function readFactoryLayout() {
  try { return JSON.parse(fs.readFileSync(path.join(SRC, 'default-layout.json'), 'utf8')); } catch { return null; }
}
function readModdedLayout() {
  try { return JSON.parse(fs.readFileSync(path.join(SRC, 'layout-modded.json'), 'utf8')); } catch { return null; }
}



function readFactoryLayouts(wa) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(SRC, 'factory-layouts.json'), 'utf8'));
    const list = Array.isArray(j && j.presets) ? j.presets : [];
    return list.filter((p) => p && p.name && p.cards).map((p) => {
      const s = scaleFactory(p, wa);
      return { name: String(p.name), data: { hub: s.hub, cards: s.cards, stacks: p.stacks || [] } };
    });
  } catch { return []; }
}


function scaleFactory(fl, wa) {
  return LS.scaleFactory(fl, wa, MODULES);
}
function currentWorkArea() {
  let wa = { x: 0, y: 0, width: 2560, height: 1392 };
  try { wa = screen.getPrimaryDisplay().workArea; } catch {}
  return wa;
}
function seedFirstRun() {
  const fl = readFactoryLayout();
  if (!fl) return;


  const wa = currentWorkArea();
  const def = scaleFactory(fl, wa);

  config.ballPos = [Math.round(wa.x + wa.width - 130), Math.round(wa.y + 120)];

  const hubL = def.hub || { x: Math.round(wa.x + (wa.width - 420) / 2), y: Math.round(wa.y + (wa.height - 480) / 2), w: 420, h: 480, zoom: 1, open: true };
  config.hubPos = [hubL.x, hubL.y];
  config.hubSize = [720, 108];
  config.hubZoom = 1;
  config.hubOpen = true;
  config.ui.tint = 0.8;



  const FIRST_RUN_OPEN = new Set();



  const MINI_ON_FIRST_RUN = new Set();
  const sideOf = (n) => Math.max(40, Math.round(n * Math.max(50, Math.min(150, Number(config.ui.cardScale) || 100)) / 100));
  const zmin = () => 0.45 * Math.max(0.5, Math.min(1.5, (Number(config.ui.cardScale) || 100) / 100));
  for (const [id, c] of Object.entries(def.cards)) {
    config.cards[id] = { x: c.x, y: c.y, w: c.w, h: c.h, zoom: c.zoom, open: FIRST_RUN_OPEN.has(id) };
    if (MINI_ON_FIRST_RUN.has(id)) {

      const side = sideOf(72);
      config.cards[id] = {
        x: c.x, y: c.y, w: side, h: side, zoom: zmin(), open: true,
        miniBack: { x: c.x, y: c.y, w: c.w, h: c.h, zoom: c.zoom || 1 },
      };
    }
  }

  config.layouts.default = { hub: hubL, cards: def.cards };


  const md = readModdedLayout();
  const builtin = [];
  if (md) {
    const mm = scaleFactory(md, wa);
    builtin.push({ name: md.name || '魔改布局', data: { hub: mm.hub, cards: mm.cards } });
  }
  if (builtin.length) config.layouts.custom = builtin;
  config.peeCompactV2 = true;
  config.noSelFullV2 = true;


  if (!config.chat.caps || typeof config.chat.caps !== 'object') config.chat.caps = {};
  config.chat.caps.chat = { provider: config.chat.provider || '', model: config.chat.model || '' };
  config.schemaV = SCHEMA_V;
}


function migrateFromOldDir() {
  try {
    const oldDir = path.join(app.getPath('appData'), '橙子');
    const oldCfg = path.join(oldDir, 'orange-config.json');
    if (!fs.existsSync(oldCfg)) return false;
    const p = configPath();


    if (fs.existsSync(p)) return false;
    fs.copyFileSync(oldCfg, p);
    for (const s of ['.bak1', '.bak2', '.bak3']) {
      try { if (fs.existsSync(oldCfg + s)) fs.copyFileSync(oldCfg + s, p + s); } catch {}
    }
    return true;
  } catch { return false; }
}
function loadConfig() {
  let saved = null;
  try {
    saved = readConfigFile();
    if (!saved && migrateFromOldDir()) saved = readConfigFile();
    if (!saved) {

      try { const p = configPath(); if (fs.existsSync(p)) fs.copyFileSync(p, p + '.corrupt-' + Date.now()); } catch {}
      seedFirstRun(); return;
    }

    Object.assign(config.api, saved.api || {});
    Object.assign(config.gen, saved.gen || {});
    delete config.gen.protectSubject;
    if (config.gen.transferMode === 'legacy') config.gen.transferMode = 'auto';
    Object.assign(config.sleeve, saved.sleeve || {});
    config.generationCards = saved.generationCards && typeof saved.generationCards === 'object' ? saved.generationCards : {};
    if (saved.providers) {
      for (const k of Object.keys(config.providers)) {
        if (saved.providers[k]) Object.assign(config.providers[k], saved.providers[k]);
      }

      for (const k of Object.keys(saved.providers)) {
        if (/^cus_[a-z0-9]{3,16}$/.test(k) && !config.providers[k]) {
          config.providers[k] = Object.assign({ base: '', key: '', model: '', models: [], label: k, hidden: false }, saved.providers[k]);
        }
      }
    }
    if (saved.provider && config.providers[saved.provider]) config.provider = saved.provider;
    if (typeof saved.live2dImage?.channel === 'string' && ['1K','2K'].includes(saved.live2dImage.size)) {
      config.live2dImage = { channel: saved.live2dImage.channel, size: saved.live2dImage.size };
    }

    if (saved.cacheDir) config.cacheDir = saved.cacheDir;
    if (saved.locked !== undefined) config.locked = !!saved.locked;

    if (saved.perf && typeof saved.perf === 'object') config.perf.lite = !!saved.perf.lite;

    if (saved.psAutoStart && typeof saved.psAutoStart === 'object') {
      config.psAutoStart.on = !!saved.psAutoStart.on;
      config.psAutoStart.byUs = !!saved.psAutoStart.byUs;
      config.psAutoStart.registered = !!saved.psAutoStart.registered;
    }
    if (saved.forge) Object.assign(config.forge, saved.forge);
    if (saved.comfy) { Object.assign(config.comfy, saved.comfy); if (!config.comfy.params || typeof config.comfy.params !== 'object') config.comfy.params = {}; }
    if (saved.autofix) Object.assign(config.autofix, saved.autofix);
    if (saved.qpresets && typeof saved.qpresets === 'object') {
      config.qpresets.hidden = Array.isArray(saved.qpresets.hidden) ? saved.qpresets.hidden.filter((x) => typeof x === 'string') : [];
      config.qpresets.overrides = (saved.qpresets.overrides && typeof saved.qpresets.overrides === 'object') ? saved.qpresets.overrides : {};
    }
    if (saved.layouts) config.layouts = saved.layouts;

    if (saved.tween && typeof saved.tween === 'object') {
      config.tween.preview = saved.tween.preview === 1024 ? 1024 : 768;
      config.tween.quality = saved.tween.quality === 'fine' ? 'fine' : 'std';
      config.tween.model = TWEEN_MODELS.includes(saved.tween.model) ? saved.tween.model : '4.6';
    }

    if (saved.thumbs && typeof saved.thumbs === 'object') {


      const tw = saved.thumbs;
      const fixed = Number(tw.manualW) > 0 && Number(tw.w) > 0;
      const previous = fixed ? tw.w : tw.manualW || tw.w;
      const manual = Math.round((Number(previous) || 384) / 64) * 64;
      config.thumbs.manualW = Math.min(1600, Math.max(256, manual));
      config.thumbs.w = fixed ? config.thumbs.manualW : 0;
    }

    if (saved.depthfx && typeof saved.depthfx === 'object') {
      config.depthfx.quality = ['fast', 'std', 'fine'].includes(saved.depthfx.quality) ? saved.depthfx.quality : 'std';
      const hc = saved.depthfx.hazeColor;
      config.depthfx.hazeColor = Array.isArray(hc) && hc.length === 3 && hc.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? hc.slice() : null;
    }

    if (saved.models && typeof saved.models === 'object') {
      const OK = { depth: ['da2s', 'da3s', 'da3b'], matte: ['lite', 'full', 'ben2', 'hair'], point: ['sam1', 'sam2'] };
      for (const g of Object.keys(OK)) if (OK[g].includes(saved.models[g])) config.models[g] = saved.models[g];
    }
    if (typeof saved.modelsDir === 'string') config.modelsDir = saved.modelsDir.trim();

    if (saved.relight && typeof saved.relight === 'object') {
      config.relight.mapSrc = saved.relight.mapSrc === 'cloud' ? 'cloud' : 'local';
      config.relight.viewFit = saved.relight.viewFit === 'contain' ? 'contain' : 'cover';
    }
    if (!Array.isArray(config.layouts.custom)) config.layouts.custom = [];

    if (!config.layouts.default && !config.layouts.noDefault) {
      const fl = readFactoryLayout();
      if (fl) { const d = scaleFactory(fl, currentWorkArea()); config.layouts.default = { hub: d.hub, cards: d.cards }; }
    }
    if (saved.chat) Object.assign(config.chat, saved.chat);
    if (!config.chat.roleModels || typeof config.chat.roleModels !== 'object') config.chat.roleModels = {};

    if (!config.chat.caps || typeof config.chat.caps !== 'object') config.chat.caps = {};
    for (const k of ['chat', 'json', 'ask']) {
      const v = config.chat.caps[k];
      config.chat.caps[k] = (v && typeof v === 'object') ? { provider: v.provider || '', model: v.model || '' } : { provider: '', model: '' };
    }


    if (!config.chat.corpus || typeof config.chat.corpus !== 'object') config.chat.corpus = {};
    if (typeof config.chat.corpus.chat !== 'string') config.chat.corpus.chat = 'b_corpus';
    if (typeof config.chat.corpus.json !== 'string') config.chat.corpus.json = 'b_corpus';
    if (typeof config.chat.corpus.ask !== 'string') config.chat.corpus.ask = '__none__';

    config.chat.llm = normLlm(config.chat.llm);
    { const m = Number(config.chat.memChars); config.chat.memChars = Number.isFinite(m) ? Math.max(4000, Math.min(64000, Math.round(m))) : 24000; }

    if (saved.chatProviders && typeof saved.chatProviders === 'object') {
      for (const k of Object.keys(saved.chatProviders)) {
        const v = saved.chatProviders[k];
        if (!v || typeof v !== 'object') continue;
        if (config.chatProviders[k]) Object.assign(config.chatProviders[k], v);
        else if (/^cc_[a-z0-9]{3,16}$/.test(k)) config.chatProviders[k] = Object.assign({ label: k, base: '', key: '', models: [] }, v);
      }
    }
    if (Array.isArray(saved.stacks)) config.stacks = saved.stacks;

    if (saved.plibUpdate && typeof saved.plibUpdate === 'object') {
      config.plibUpdate.base = typeof saved.plibUpdate.base === 'string' ? saved.plibUpdate.base : '';
      config.plibUpdate.auto = !!saved.plibUpdate.auto;
      config.plibUpdate.lastCheck = Number(saved.plibUpdate.lastCheck) || 0;
      config.plibUpdate.lastResult = typeof saved.plibUpdate.lastResult === 'string' ? saved.plibUpdate.lastResult : '';
    }

    if (saved.updater && typeof saved.updater === 'object') {
      const u = saved.updater;
      config.updater.autoApp = !!u.autoApp;
      config.updater.autoPlib = !!u.autoPlib;
      config.updater.lastCheck = Number(u.lastCheck) || 0;
      config.updater.lastResult = typeof u.lastResult === 'string' ? u.lastResult : '';
      config.updater.latest = typeof u.latest === 'string' ? u.latest : '';
      config.updater.notes = Array.isArray(u.notes) ? u.notes : [];
      config.updater.seen = typeof u.seen === 'string' ? u.seen : '';
      config.updater.doneFile = typeof u.doneFile === 'string' ? u.doneFile : '';

      config.updater.doneVersion = typeof u.doneVersion === 'string' ? u.doneVersion : '';
    }


    if (saved.cardClosedByUser && typeof saved.cardClosedByUser === 'object' && !Array.isArray(saved.cardClosedByUser)) {
      const cc = {};
      for (const k of Object.keys(saved.cardClosedByUser)) if (saved.cardClosedByUser[k]) cc[k] = true;
      config.cardClosedByUser = cc;
    }

    config.noSelFullV2 = true;
    config.peeCompactV2 = true;

    Object.assign(config.ui, displayOptions(saved.ui || {}));
    if (config.ui.style === 'whale') {
      config.ui.style = 'shark';
      if (config.ui.accent === '#62ead8') config.ui.accent = '#98d5ff';
    }
    config.ballPos = saved.ballPos || null;
    config.hubPos = saved.hubPos || null;
    if (Array.isArray(saved.hubSize)) config.hubSize = saved.hubSize;
    if (saved.hubZoom) config.hubZoom = saved.hubZoom;
    config.hubOpen = !!saved.hubOpen;
    config.cards = saved.cards || {};


    config.popupSize = {};
    if (saved.popupSize && typeof saved.popupSize === 'object' && !Array.isArray(saved.popupSize)) {
      for (const k of Object.keys(saved.popupSize)) {
        const v = saved.popupSize[k];
        if (v && Number(v.w) > 0 && Number(v.h) > 0) config.popupSize[k] = { w: Math.round(Number(v.w)), h: Math.round(Number(v.h)) };
      }
    }

    runMigrations(saved);
    applyInvariants();
  } catch (e) {



    try { ctx.dlog('[config] 回读异常（已保留原 schemaV）: ' + (e && e.message)); } catch {}
    if (saved && Number(saved.schemaV)) config.schemaV = Math.max(Number(config.schemaV) || 0, Number(saved.schemaV));
  }
}





const SCHEMA_V = 46;

ctx.normalizeSleeveFold = (sleeve, hub) => {
  if (!sleeve?.folded || !hub) return;
  const expanded = sleeve.expanded || { width: 720, height: 108 };
  const vertical = sleeve.orientation ? sleeve.orientation === 'vertical' : expanded.height > expanded.width;
  sleeve.orientation = vertical ? 'vertical' : 'horizontal';
  const side = Math.max(68, Math.round(Number(vertical ? expanded.width : expanded.height) || 108));
  [hub.w,hub.h] = require('./sleeve-size').folded(side,side,hub.zoom||1,sleeve.orientation);
  const offset = sleeve.capVersion >= 1 && sleeve.foldOffset || { x: 0, y: 0 };
  sleeve.expanded = { ...expanded, x: hub.x-offset.x, y: hub.y-offset.y };
  sleeve.foldOffset = offset;
  sleeve.capVersion = 2;
};

const LLM_THINKS = ['auto', 'off', 'minimal', 'low', 'mid', 'high', 'max'];
const LLM_DEF = { chat: { think: 'auto', max: 8192 }, json: { think: 'off', max: 8192 }, ask: { think: 'auto', max: 8192 } };
function normLlm(v) {
  const out = {};
  for (const k of Object.keys(LLM_DEF)) {
    const x = (v && typeof v === 'object' && v[k] && typeof v[k] === 'object') ? v[k] : {};
    const max = Number(x.max);
    out[k] = { think: LLM_THINKS.includes(x.think) ? x.think : LLM_DEF[k].think, max: Number.isFinite(max) ? Math.max(1024, Math.min(32768, Math.round(max))) : LLM_DEF[k].max };
  }
  return out;
}
const MIGRATIONS = [
  { v: 1, name: '无选区跑全图改默认开', up(saved) {

    if (!saved.noSelFullV2) config.gen.noSelFull = true;
  } },
  { v: 2, name: '老api字段→momo渠道', up(saved) {
    if (!saved.providers && saved.api && saved.api.key) {
      config.providers.momo.key = saved.api.key;
      config.providers.momo.base = saved.api.base || config.providers.momo.base;
      config.providers.momo.model = saved.api.model || '';
      config.providers.momo.models = saved.api.models || [];
    }
  } },
  { v: 3, name: '尿尿卡紧凑版：清掉老的宽高缩放', up(saved) {
    if (!saved.peeCompactV2 && config.cards && config.cards.pee) {
      delete config.cards.pee.w; delete config.cards.pee.h; delete config.cards.pee.zoom;
    }
  } },
  { v: 4, name: '球左键自定义挪到中键 + 自动唤醒提示词卡移除', up(saved) {

    if (!saved.ui || !saved.ui.ballMiddle) {
      const old = saved.ui && saved.ui.ballLeft;
      config.ui.ballMiddle = ['hub', 'pass'].includes(old) ? old : 'layout';
    }
    delete config.ui.ballLeft;
    delete config.ui.autoWakePrompt;
  } },
  { v: 5, name: '硬边动效v1(blueprint/obsidian)下架→落到v2(amber/steel)', up(saved) {
    const st = saved.ui && saved.ui.style;
    if (st === 'blueprint') { config.ui.style = 'amber'; config.ui.accent = '#ffb648'; }
    else if (st === 'obsidian') { config.ui.style = 'steel'; config.ui.accent = '#9fb4cc'; }
  } },
  { v: 6, name: '缩放下限0.25→0.45：低于下限的卡按0.45重算宽高（否则setMinimumSize把窗顶大而zoom账仍是旧值=内容与窗口脱节）', up(saved) {
    const base = (id) => MODULES.find((m) => m.id === id);
    for (const [id, c] of Object.entries(config.cards || {})) {
      if (!c || typeof c.zoom !== 'number' || c.zoom >= 0.45) continue;
      const d = base(id);
      c.zoom = 0.45;
      if (d) { c.w = Math.round(d.width * 0.45); c.h = Math.round(d.height * 0.45); }
    }
    if (typeof config.hubZoom === 'number' && config.hubZoom < 0.45) config.hubZoom = 0.45;
  } },
  { v: 7, name: 'AI对话默认渠道从 AJI 改为 GRS 的 Gemini（AJI 分组的 GPT/Claude 当时全部 503）', up(saved) {

    const ch = saved.chat || {};
    if (!ch.provider || ch.provider === 'aji') { config.chat.provider = 'grs'; config.chat.model = 'gemini-3.5-flash'; }
  } },
  { v: 8, name: '布局快照里低于0.45的zoom按0.45重算（v6只清了cards，layouts.default/custom漏了→每切一次布局把0.26灌回来）', up(saved) {
    const base = (id) => MODULES.find((m) => m.id === id);
    const fix = (cards) => {
      for (const [id, c] of Object.entries(cards || {})) {
        if (!c || typeof c.zoom !== 'number' || c.zoom >= 0.45) continue;
        const d = base(id);
        c.zoom = 0.45;
        if (d) { c.w = Math.round(d.width * 0.45); c.h = Math.round(d.height * 0.45); }
      }
    };
    const L = config.layouts || {};
    if (L.default) { fix(L.default.cards); if (L.default.hub && typeof L.default.hub.zoom === 'number' && L.default.hub.zoom < 0.45) L.default.hub.zoom = 0.45; }
    for (const x of (L.custom || [])) if (x && x.data) { fix(x.data.cards); if (x.data.hub && typeof x.data.hub.zoom === 'number' && x.data.hub.zoom < 0.45) x.data.hub.zoom = 0.45; }
    fix(config.cards);
  } },
  { v: 9, name: '对齐卡基准 300x200→240x220（与"生成"卡同形，按钮铺满后占比一致）：已存的对齐卡 w/h 按新基准×原zoom重算', up(saved) {
    const d = MODULES.find((m) => m.id === 'align');
    if (!d) return;
    const fix = (c) => {
      if (!c || typeof c.zoom !== 'number') return;
      c.w = Math.round(d.width * c.zoom); c.h = Math.round(d.height * c.zoom);
    };
    fix(config.cards && config.cards.align);
    const L = config.layouts || {};
    if (L.default && L.default.cards) fix(L.default.cards.align);
    for (const x of (L.custom || [])) if (x && x.data && x.data.cards) fix(x.data.cards.align);
  } },
  { v: 10, name: '默认布局里被v6/v8撑宽的锁定卡(96→144)压住右边同排的卡：同排右侧邻居整体右移让出重叠量（只动出厂默认布局那一排，自定义布局不动）', up(saved) {
    const shiftRow = (cards) => {
      const lk = cards && cards.lock;
      if (!lk || typeof lk.x !== 'number' || typeof lk.w !== 'number') return;
      const lockRight = lk.x + lk.w - 12;
      const row = Object.entries(cards).filter(([id, c]) => id !== 'lock' && c && typeof c.x === 'number' && typeof c.y === 'number'
        && Math.abs(c.y - lk.y) < 40 && c.x > lk.x);
      if (!row.length) return;
      row.sort((a, b) => a[1].x - b[1].x);
      const first = row[0][1];
      const overlap = lockRight - (first.x + 12);
      if (overlap <= 0) return;
      for (const [, c] of row) c.x = Math.round(c.x + overlap + 8);
    };
    const L = config.layouts || {};
    if (L.default) shiftRow(L.default.cards);
    shiftRow(config.cards);
  } },
  { v: 11, name: '对话渠道独立成 chatProviders（与生图解耦）：内置 aji/grs 的 Key 从生图渠道复制一份；老的 custom/cus_* 对话渠道搬成 cc_*', up(saved) {
    const gp = saved.providers || {};
    const cp = config.chatProviders;

    for (const k of ['aji', 'grs']) {
      if (!cp[k].key && gp[k] && gp[k].key) cp[k].key = gp[k].key;
    }
    const ch = saved.chat || {};
    const mk = (label, src) => {
      const id = 'cc_' + Math.random().toString(36).slice(2, 8);
      cp[id] = { label, base: (src.base || '').trim(), key: (src.key || '').trim(), models: Array.isArray(src.models) ? src.models.slice() : [] };
      return id;
    };
    let cur = ch.provider || config.chat.provider;
    if (cur === 'custom') {

      const src = (gp.custom && (gp.custom.base || gp.custom.key)) ? gp.custom : { base: ch.base, key: ch.key, models: gp.custom && gp.custom.models };
      cur = (src.base || src.key) ? mk('自定义', src) : 'grs';
    } else if (/^cus_/.test(cur) && gp[cur]) {
      cur = mk(gp[cur].label || cur, gp[cur]);
    } else if (!cp[cur]) {
      cur = 'grs';
    }
    config.chat.provider = cur;
    config.chat.base = ''; config.chat.key = '';
  } },
  { v: 12, name: '默认布局换新：原默认布局改名「魔改布局」进自定义列表（可删）；默认布局本身也可删', up(saved) {
    const L = config.layouts;
    if (!Array.isArray(L.custom)) L.custom = [];

    if (L.default && !L.custom.some((c) => c && c.name === '魔改布局')) {
      L.custom.unshift({ name: '魔改布局', data: JSON.parse(JSON.stringify(L.default)) });
    }
    if (!L.noDefault) {
      const fl = readFactoryLayout();
      if (fl) { const d = scaleFactory(fl, currentWorkArea()); L.default = { hub: d.hub, cards: d.cards }; }
    }
  } },
  { v: 13, name: '抗截断/校色两卡窗口统一 220×124（瓷砖钉成固定 DIP 后两卡要同框）：只改还停在 v12 出厂值的条目，同排右侧邻居按 10px 视觉缝顺延', up(saved) {
    const OLD = { anti: [186, 118], colorcal: [210, 124] };
    const NEW = [220, 124];
    const fix = (cards) => {
      if (!cards) return;
      let touched = false;
      for (const id of Object.keys(OLD)) {
        const c = cards[id];
        if (!c || c.w !== OLD[id][0] || c.h !== OLD[id][1]) continue;
        c.w = NEW[0]; c.h = NEW[1]; touched = true;
      }
      if (!touched || !cards.anti) return;

      const a = cards.anti;
      const row = Object.entries(cards).filter(([id, c]) => id !== 'anti' && c && typeof c.x === 'number' && Math.abs(c.y - a.y) < 40 && c.x > a.x)
        .sort((p, q) => p[1].x - q[1].x);
      let right = a.x + a.w - 12;
      for (const [, c] of row) {
        const vl = c.x + 12;
        if (vl - right < 10) c.x = Math.round(right + 10 - 12);
        right = c.x + c.w - 12;
      }
    };
    fix(config.cards);
    const L = config.layouts || {};
    if (L.default) fix(L.default.cards);
  } },
  { v: 14, name: '抗截断/校色两卡缩放统一 0.62（瓷砖已钉固定DIP，剩下的玻璃边框/标题字差来自 zoom 不同）：只改仍是出厂 zoom 且已是 220×124 的条目', up(saved) {
    const OLDZ = { anti: 0.5523201515035016, colorcal: 0.7 };
    const fix = (cards) => {
      if (!cards) return;
      for (const id of Object.keys(OLDZ)) {
        const c = cards[id];
        if (!c || c.w !== 220 || c.h !== 124 || Math.abs((c.zoom || 0) - OLDZ[id]) > 1e-6) continue;
        c.zoom = 0.62;
      }
    };
    fix(config.cards);
    const L = config.layouts || {};
    if (L.default) fix(L.default.cards);
  } },
  { v: 15, name: '抗截断/校色去标题栏后窗口改 260×100（三个正方形大按钮撑满卡身）：只改仍是 220×124/0.62 出厂值的条目，同排右侧邻居按 10px 视觉缝顺延', up(saved) {
    const fix = (cards) => {
      if (!cards) return;
      let touched = false;
      for (const id of ['anti', 'colorcal']) {
        const c = cards[id];
        if (!c || c.w !== 220 || c.h !== 124 || Math.abs((c.zoom || 0) - 0.62) > 1e-6) continue;
        c.w = 260; c.h = 100; touched = true;
      }
      if (!touched || !cards.anti) return;
      const a = cards.anti;
      const row = Object.entries(cards).filter(([id, c]) => id !== 'anti' && c && typeof c.x === 'number' && Math.abs(c.y - a.y) < 40 && c.x > a.x)
        .sort((p, q) => p[1].x - q[1].x);
      let right = a.x + a.w - 12;
      for (const [, c] of row) {
        const vl = c.x + 12;
        if (vl - right < 10) c.x = Math.round(right + 10 - 12);
        right = c.x + c.w - 12;
      }
    };
    fix(config.cards);
    const L = config.layouts || {};
    if (L.default) fix(L.default.cards);
  } },
  { v: 16, name: '生图分辨率去掉 Auto：存过 Auto/空值的按 2K（Auto 在主渠道原本就落到 2K）', up() {
    if (!['1K', '2K', '4K'].includes(config.gen.size)) config.gen.size = '2K';
  } },
  { v: 17, name: '「卡牌只浮在PS之上」改默认开：老配置一次性拨开，之后随用户', up() {
    config.ui.psOnlyTop = true;
  } },
  { v: 18, name: '清理旧版本污染进布局的假堆（切到没叠牌的老布局时把屏幕现堆写了进去）：布局里记的堆若成员位置不是叠着的（同x·各高一条）就删；真堆位置必然叠着，不会误删', up() {
    const { stackGeomOk } = require('./deck-geo');
    const clean = (name, d) => {
      if (!d || !Array.isArray(d.stacks) || !d.stacks.length) return;
      const keep = d.stacks.filter((s) => stackGeomOk(s, d.cards));
      if (keep.length !== d.stacks.length) {
        try { ctx.dlog('[config] v18 布局「' + name + '」删去假堆 ' + d.stacks.filter((s) => !keep.includes(s)).map((s) => (s.order || s.members || []).join('/')).join(' | ')); } catch {}
        d.stacks = keep;
      }
    };
    const L = config.layouts || {};
    clean('默认', L.default);
    for (const x of (L.custom || [])) if (x && x.data) clean(x.name, x.data);
  } },
  { v: 19, name: '内置角色只剩「来福语料」一个（原内置人设已移除）：老配置里的 currentPreset/角色专属模型若指向旧角色，改指来福语料，否则角色找不到、提示词区空着', up(saved) {
    const ch = config.chat || (config.chat = {});
    const OLD = 'b_orange', NEW = 'b_corpus';
    if (ch.currentPreset === OLD) ch.currentPreset = NEW;

    if (ch.roleModels && typeof ch.roleModels === 'object' && ch.roleModels[OLD]) {
      if (!ch.roleModels[NEW]) ch.roleModels[NEW] = ch.roleModels[OLD];
      delete ch.roleModels[OLD];
    }


    if (!ch.caps || typeof ch.caps !== 'object') ch.caps = {};
    for (const k of ['json', 'ask']) {
      const v = ch.caps[k];
      ch.caps[k] = (v && typeof v === 'object') ? { provider: v.provider || '', model: v.model || '' } : { provider: '', model: '' };
    }
  } },
  { v: 20, name: '出厂布局按新折算重算（2560×1600@150% 下默认布局乱：旧算法撞 0.45 下限/最小宽后卡被撑大互相压住）：存着的默认布局/魔改布局/内置预设若仍是旧算法在当前屏幕原样算出的（=用户没动过）就重算，动过的一律不碰', up() {
    const L = config.layouts;
    if (!L) return;
    const wa = currentWorkArea();
    const redo = (label, fl, data) => {
      if (!fl || !data || !data.cards) return null;
      if (!LS.sameLayout(data, LS.scaleFactoryV1(fl, wa, MODULES))) return null;
      const n = LS.scaleFactory(fl, wa, MODULES);
      try { ctx.dlog('[config] v20 「' + label + '」仍是旧折算原样，按新折算重算（工作区 ' + wa.width + 'x' + wa.height + '）'); } catch {}
      return n;
    };
    const fl = readFactoryLayout();
    const d = redo('默认布局', fl, L.default);
    if (d) L.default = Object.assign({}, L.default, { hub: d.hub || L.default.hub, cards: d.cards });
    if (!Array.isArray(L.custom)) return;
    const src = {};
    const md = readModdedLayout();
    if (md) src[md.name || '魔改布局'] = md;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(SRC, 'factory-layouts.json'), 'utf8'));
      for (const p of (j && j.presets) || []) if (p && p.name) src[String(p.name)] = p;
    } catch {}
    for (const x of L.custom) {
      if (!x || !x.data || !src[x.name]) continue;
      const n = redo(x.name, src[x.name], x.data);
      if (n) x.data = Object.assign({}, x.data, { hub: n.hub || x.data.hub, cards: n.cards });
    }
  } },
  { v: 21, name: '提示词远程更新：老配置补齐 plibUpdate 字段——地址留空、自动更新默认关（用户自己开）；只补结构，不替用户开任何开关', up(saved) {
    if (!config.plibUpdate || typeof config.plibUpdate !== 'object') config.plibUpdate = { base: '', auto: false, lastCheck: 0, lastResult: '' };
    if (typeof config.plibUpdate.base !== 'string') config.plibUpdate.base = '';
    config.plibUpdate.auto = !!config.plibUpdate.auto;
  } },
  { v: 22, name: '墨墨（momo）渠道：生图侧 momo 从休眠唤醒、对话侧补上 momo——老配置补齐这两个槽位；地址一律用内置的，用户只填 Key', up(saved) {

    if (!config.providers.momo || typeof config.providers.momo !== 'object') {
      config.providers.momo = { base: 'https://api.momoapi.icu', key: '', model: '', models: [], balance: null };
    }

    if (!config.chatProviders.momo || typeof config.chatProviders.momo !== 'object') {
      config.chatProviders.momo = { label: '墨墨', base: 'https://api.momoapi.icu', key: '', models: [] };
    }
  } },
  { v: 23, name: '模型/语料解耦：①「默认渠道/模型」那块界面删掉，槽位搬进「其它功能的模型」当 AI对话 一行（caps.chat）②转JSON 与 AI对话 各自能选语料，与模型分开（chat.corpus）——两边补空值=跟随当前角色=行为与加这两样之前完全一致', up(saved) {
    const ch = config.chat || (config.chat = {});
    if (!ch.caps || typeof ch.caps !== 'object') ch.caps = {};
    for (const k of ['chat', 'json', 'ask']) {
      const v = ch.caps[k];
      ch.caps[k] = (v && typeof v === 'object') ? { provider: v.provider || '', model: v.model || '' } : { provider: '', model: '' };
    }






    if (!ch.caps.chat.provider && ch.provider) {
      ch.caps.chat.provider = ch.provider;
      ch.caps.chat.model = ch.model || '';
    }


    if (!ch.corpus || typeof ch.corpus !== 'object') ch.corpus = { chat: '', json: '' };
    for (const k of ['chat', 'json']) {
      ch.corpus[k] = typeof ch.corpus[k] === 'string' ? ch.corpus[k] : '';
    }

  } },
  { v: 24, name: '角色专属模型整块移除：删界面前先把"实际生效的那份"搬进 caps.chat——否则新的 AI对话 行会回落到 chat.model，用户模型被静默换掉', up(saved) {
    const ch = config.chat || (config.chat = {});
    if (!ch.caps || typeof ch.caps !== 'object') ch.caps = {};
    if (!ch.caps.chat || typeof ch.caps.chat !== 'object') ch.caps.chat = { provider: '', model: '' };
    const rm = (ch.roleModels && typeof ch.roleModels === 'object') ? ch.roleModels : {};




    const cur = String(ch.currentPreset || '').trim();
    const curRm = cur && rm[cur] && rm[cur].provider ? rm[cur] : null;
    if (curRm) {
      try { ctx.dlog('[config] v24 角色专属模型搬进 AI对话 行: ' + curRm.provider + '/' + (curRm.model || '') + '（原 caps.chat=' + (ch.caps.chat.provider || '空') + '/' + (ch.caps.chat.model || '空') + '）'); } catch (e) {}
      ch.caps.chat = { provider: curRm.provider, model: curRm.model || '' };
    }

    ch.roleModels = {};

    if (!ch.corpus || typeof ch.corpus !== 'object') ch.corpus = { chat: '', json: '', ask: '__builtin__' };
    if (typeof ch.corpus.ask !== 'string' || !ch.corpus.ask) ch.corpus.ask = '__builtin__';
  } },
  { v: 25, name: '语料下拉去掉「跟随当前角色」这一档，并把两个语料名字分清楚：来福语料=内置角色 b_corpus（AI对话/转JSON 的默认）；内置语料=半合成卡写死的那套看图用词，**不是角色**，对应"不叠加角色语料"这个档。老的空值就地钉成具体角色名——不钉的话换角色时语料还会跟着变，等于没做到"精确到角色名"', up(saved) {
    const ch = config.chat || (config.chat = {});
    if (!ch.corpus || typeof ch.corpus !== 'object') ch.corpus = {};


    const cur = String(ch.currentPreset || '').trim();
    const cu = (ch.presets || []).find((p) => p && p.name === cur);
    const pinned = (cu && String(cu.prompt || '').trim()) ? cur : 'b_corpus';
    for (const k of ['chat', 'json']) {
      const v = ch.corpus[k];


      if (v === undefined || v === null || v === '' || v === '__builtin__' || v === '橙子语料') ch.corpus[k] = pinned;
    }

    const av = ch.corpus.ask;
    if (av === undefined || av === null || av === '' || av === '__builtin__' || av === 'b_corpus' || av === '橙子语料') {
      ch.corpus.ask = '__none__';
    }
  } },
  { v: 26, name: '软件更新卡：补上 config.updater（两个自动开关默认**关**）；把用户已经开过的提示词自动更新（plibUpdate.auto）搬进 updater.autoPlib，免得他升级后发现开关被重置', up(saved) {
    if (!config.updater || typeof config.updater !== 'object') {
      config.updater = { autoApp: false, autoPlib: false, lastCheck: 0, lastResult: '', latest: '', notes: [], seen: '', doneFile: '' };
    }



    if (saved.plibUpdate && saved.plibUpdate.auto) config.updater.autoPlib = true;

    config.updater.autoApp = !!config.updater.autoApp;
  } },
  { v: 27, name: '补 v23/v25 的漏网：从 ≤v22 升级上来、当时在用自定义角色的用户，语料被悄悄换成了来福语料——默认值 corpus:{chat:b_corpus} 在回读时就塞进去了，v23"留空=跟随当前角色"和 v25"空值钉成角色名"都看不到空值，没生效。只修"存档里根本没有语料设置"的那批人', up(saved) {
    const hadCorpus = !!(saved.chat && saved.chat.corpus && typeof saved.chat.corpus === 'object');
    if (hadCorpus) return;
    const ch = config.chat || (config.chat = {});
    const cur = String(ch.currentPreset || '').trim();
    const cu = (ch.presets || []).find((p) => p && p.name === cur);
    if (!cu || !String(cu.prompt || '').trim()) return;
    if (!ch.corpus || typeof ch.corpus !== 'object') ch.corpus = {};
    for (const k of ['chat', 'json']) if (!ch.corpus[k] || ch.corpus[k] === 'b_corpus') ch.corpus[k] = cur;
  } },
  { v: 28, name: 'AJI 对话模型下架清理：gpt-5.5 / gpt-5.5-plus / gpt-5.6-luna 已下架、claude-fable-5 / claude-opus-4-8 / claude-opus-5 已不可用，已从表里拿掉；还选着它们的功能格（AI对话 / 转JSON / 半合成识图）与兜底模型换成 gpt-5.6-sol，日志卡里说一声', up() {
    const GONE = ['gpt-5.5', 'gpt-5.5-plus', 'gpt-5.6-luna', 'claude-fable-5', 'claude-opus-4-8', 'claude-opus-5'];
    const TO = 'gpt-5.6-sol';
    const NAMES = { chat: 'AI对话', json: '转JSON', ask: '半合成识图' };
    const ch = config.chat || {};
    const moved = [];
    const caps = ch.caps || {};
    for (const k of Object.keys(caps)) {
      const c = caps[k];
      if (c && c.provider === 'aji' && GONE.includes(c.model)) { moved.push((NAMES[k] || k) + '（' + c.model + '）'); c.model = TO; }
    }
    if (ch.provider === 'aji' && GONE.includes(ch.model)) { moved.push('对话兜底（' + ch.model + '）'); ch.model = TO; }
    if (moved.length) {
      setTimeout(() => { try { ctx.olog('🔁 AJI 已下架这些对话模型，用到它们的地方已换成 GPT-5.6 Sol：' + moved.join('、') + '（想换别的到 AI对话 → 设置里改）', 'warn'); } catch {} }, 4000);
    }
  } },
  { v: 29, name: '无边框定为新外观：设置里「卡牌优化 · 去掉卡牌外边框」开关拆掉，theme.css 无条件无边框；存档里的 ui.cardNoBorder 已无人读，删掉', up(saved) {
    if (config.ui) delete config.ui.cardNoBorder;
    if (saved && saved.ui) delete saved.ui.cardNoBorder;
  } },
  { v: 30, name: '版本号改走 X 线：安装包号与内部版本号统一到 1.0.0，清掉旧版本留下的云端版本号与已下载的安装包记录——否则新的 1.0.0 一开机就把记着的旧版本号当成"新版本"亮红点、提示安装旧包', up() {
    const u = config.updater;
    if (!u) return;
    const major = (s) => Number(String(s || '').replace(/^v/i, '').split('.')[0]) || 0;
    if (major(u.latest) >= 2) { u.latest = ''; u.notes = []; u.seen = ''; u.lastResult = ''; }
    if (major(u.doneVersion) >= 2) { u.doneFile = ''; u.doneVersion = ''; }
  } },
  { v: 31, name: '移除自定义背景图片/视频功能：设置卡里那块和各卡的背景层都删了，存档里的 bgFile/bgOpacity/bgMode/bgTiles 已无人读，删掉（不删的话老配置设过的背景再也关不掉——界面已经没了）', up(saved) {
    for (const o of [config.ui, saved && saved.ui]) {
      if (!o) continue;
      delete o.bgFile; delete o.bgOpacity; delete o.bgMode; delete o.bgTiles;
    }
  } },
  { v: 32, name: '删掉「补白凑方」开关：生图卡上的补白按钮和整条补白链都删了（预拉伸按模型实际画布拉以后完全替代了它，补白还会带回白边），存档里的 gen.padSquare 已无人读，删掉', up(saved) {
    for (const o of [config.gen, saved && saved.gen]) { if (o) delete o.padSquare; }
  } },




  { v: 33, name: '（已废弃，不做任何事）：出厂布局不再随包种进布局列表——只在 seedFirstRun 里停种，绝不删已有的布局', up() {} },
  { v: 34, name: '（已废弃，不做任何事）v33 曾误删用户的布局，已彻底移除删除逻辑', up() {} },




  { v: 35, name: '对话模型只认界面上选的那一行：「AI对话」那一行从没选过的，把之前实际在用的渠道和模型填进这一行', up() {
    const ch = config.chat || (config.chat = {});
    if (!ch.caps || typeof ch.caps !== 'object') ch.caps = {};
    const c = (ch.caps.chat && typeof ch.caps.chat === 'object') ? ch.caps.chat : (ch.caps.chat = { provider: '', model: '' });
    if (!c.provider && ch.provider && config.chatProviders && config.chatProviders[ch.provider]) {
      c.provider = ch.provider;
      c.model = ch.model || '';
      try { ctx.dlog('[config] v35 「AI对话」那一行原来空着，填上之前实际在用的 ' + c.provider + '/' + (c.model || '空')); } catch (e) {}
    }
  } },



  { v: 36, name: '回图对齐的默认上限由 12% 提到 15%（盖住 16:9 与 21:9 两档之间的空档）：仍是旧默认值的存档跟着抬，自己调过的不动', up(saved) {
    for (const o of [config.gen, saved && saved.gen]) { if (o && Number(o.alignLimit) === 12) o.alignLimit = 15; }
  } },
  { v: 37, name: '卡套与独立生成参数', up() {
    config.hubOpen = true;
    config.hubSize = [720, 108];
    config.hubZoom = 1;
    config.sleeve = { order: [], folded: false, expanded: null };
    for (const [id, card] of Object.entries(config.cards)) {

      if (id === 'gen' || card.miniBack || (card.w <= 100 && card.h <= 100)) card.open = false;
    }
    config.stacks = config.stacks.map(s => {
      const members = (s.members || []).filter(id => id !== 'gen');
      return { ...s, members, active: s.active === 'gen' ? members[0] : s.active };
    }).filter(s => s.members.length > 1);
  } },
  { v: 38, name: '旧子卡收纳回卡套', up() {
    for (const id of ['portrait', 'glow', 'chat', 'fxcombo', 'logs', 'qpresets']) {
      const card = config.cards[id];
      if (!card) continue;
      if (card.miniBack) Object.assign(card, card.miniBack, { open: false });
      card.miniBack = null; card.miniHome = null;
    }
  } },
  { v: 39, name: '对齐常驻、工具侧栏与细条收纳', up() {
    config.gen.autoAlignOn = true;
    for (const id of ['refs', 'anti', 'align']) if (config.cards[id]) config.cards[id].open = false;
    config.sleeve.order = (config.sleeve.order || []).filter(id => id !== 'align');
    if (config.sleeve.folded) {
      const b = config.sleeve.expanded || { width: 720, height: 108 };
      config.sleeve.foldEdge = b.height > b.width ? 'left' : 'top';
      config.hubSize = b.height > b.width ? [36, 160] : [160, 36];
    }
  } },
  { v: 40, name: '原位收纳、校准内置与入口迁移', up() {
    config.gen.autoCalOn = true;
    for (const id of ['colorcal', 'statement', 'layout']) if (config.cards[id]) config.cards[id].open = false;
    const s = config.sleeve;
    s.order = (s.order || []).filter(id => id !== 'statement');
    if (s.selected?.portrait === 'preset') s.selected.qpresets = 'preset';
    if (s.selected) { delete s.selected.portrait; delete s.selected.colorcal; delete s.selected.layout; }


    if (s.folded && !s.foldOffset && s.expanded && config.hubPos) {
      const b = s.expanded, size = config.hubSize || [36,160], zoom = config.hubZoom || 1;
      const edge = s.dock?.edge || s.foldEdge || (b.height > b.width ? 'left' : 'top'); s.foldEdge = edge;
      const x = edge === 'left' ? b.width - 10 * zoom : edge === 'right' ? 10 * zoom : b.width / 2;
      const y = edge === 'top' ? b.height - 10 * zoom : edge === 'bottom' ? 10 * zoom : b.height / 2;
      s.foldOffset = { x: Math.round(x - size[0]/2), y: Math.round(y - size[1]/2) };
      b.x = config.hubPos[0] - s.foldOffset.x; b.y = config.hubPos[1] - s.foldOffset.y;
    }
  } },
  { v: 41, name: '快捷动作平铺人像预设与取消小球快捷操作', up() {
    if(config.sleeve.selected)delete config.sleeve.selected.qpresets;
    delete config.ui.ballMiddle;delete config.ui.ballTrigger;
    for(const data of [config.layouts.default,...(config.layouts.custom||[]).map(x=>x.data)])if(data?.sleeve?.selected)delete data.sleeve.selected.qpresets;
  } },
  { v: 42, name: '卡套方向改为按钮切换并独立记忆', up() {
    const s=config.sleeve,b=s.folded?s.expanded:null,size=config.hubSize||[720,108];
    s.orientation=(b?b.height>b.width:size[1]>size[0])?'vertical':'horizontal';
    for(const data of [config.layouts.default,...(config.layouts.custom||[]).map(x=>x.data)]) {
      if(!data?.sleeve)continue;
      const old=data.sleeve.folded?data.sleeve.expanded:data.hub;
      data.sleeve.orientation=((old?.height||old?.h)>(old?.width||old?.w))?'vertical':'horizontal';
    }
  } },
  { v: 43, name: '来福旁收纳按钮与紧凑卡套', up() {
    const hub = { x: config.hubPos?.[0] || 0, y: config.hubPos?.[1] || 0, zoom: config.hubZoom || 1 };
    ctx.normalizeSleeveFold(config.sleeve, hub);
    if (hub.w) config.hubSize = [hub.w, hub.h];
    for (const data of [config.layouts.default, ...(config.layouts.custom || []).map(x => x.data)]) {
      ctx.normalizeSleeveFold(data?.sleeve, data?.hub);
    }
  } },
  { v: 44, name: '放大来福与收纳入口', up() {
    const hub = { x: config.hubPos?.[0] || 0, y: config.hubPos?.[1] || 0, zoom: config.hubZoom || 1 };
    ctx.normalizeSleeveFold(config.sleeve, hub);
    if (hub.w) config.hubSize = [hub.w, hub.h];
    for (const data of [config.layouts.default, ...(config.layouts.custom || []).map(x => x.data)]) {
      ctx.normalizeSleeveFold(data?.sleeve, data?.hub);
    }
  } },
  { v: 45, name: '1208 下架模型清理：AJI 香蕉2、GRS 对话 gpt-5.5、Agnes Image 2.0 Flash、火山 Seedream 4.5 / Seedance 1.0 Pro 已从渠道下架并移出模型表，Seedream 4.0 换新版本号；还选着它们的地方换成同家替代', up() {
    const MAP = {
      aji: { AJbanana2: 'AJbanana3' },
      grs: { 'gpt-5.5': 'gpt-5.6-sol' },
      agnes: { 'agnes-image-2.0-flash': 'agnes-image-2.5-flash' },
      volc: { 'doubao-seedream-4-5-251128': 'doubao-seedream-5-0-pro-260628', 'doubao-seedream-4-0-250828': 'doubao-seedream-4-0-20260415', 'doubao-seedance-1-0-pro-250528': 'doubao-seedance-1-0-pro-fast-251015' },
    };
    const moved = [];
    const fix = (o, prov, where) => {
      if (!o || typeof o !== 'object') return;
      const to = MAP[prov] && MAP[prov][o.model];
      if (to) { moved.push(where + '（' + o.model + ' → ' + to + '）'); o.model = to; }
    };
    for (const k of Object.keys(config.providers || {})) fix(config.providers[k], k, '渠道 ' + k);
    for (const [id, c] of Object.entries(config.generationCards || {})) fix(c, c && c.provider, '卡 ' + id);
    const ch = config.chat || {};
    for (const [k, c] of Object.entries(ch.caps || {})) fix(c, c && c.provider, '对话 ' + k);
    fix(ch, ch.provider, '对话兜底');
    if (moved.length) setTimeout(() => { try { ctx.olog('🔁 这些模型渠道已下架，已换成同家替代：' + moved.join('、'), 'warn'); } catch {} }, 4000);
  } },
  { v: 46, name: '参考图卡改上下双层（本次使用 + 备用图）', up() {
    if (!Array.isArray(config.gen.refsBackup)) config.gen.refsBackup = [];
    const c = config.cards && config.cards.refs;

    if (c && (Number(c.w) || 0) <= 420 && (Number(c.h) || 0) <= 160) {
      const s = Math.max(0.5, Math.min(1.5, (Number(config.ui && config.ui.cardScale) || 100) / 100));
      c.w = Math.round(512 * s); c.h = Math.round(300 * s);
    }
  } },
];


function runMigrations(saved) {
  const from = Number(saved.schemaV) || 0;



  const retry = Array.isArray(saved.migFailed) ? saved.migFailed.map(Number).filter(Number.isFinite) : [];
  const failed = [];
  for (const m of MIGRATIONS) {
    if (m.v <= from && !retry.includes(m.v)) continue;
    try {
      m.up(saved);
      try { ctx.dlog('[config] 迁移 v' + m.v + ' ' + m.name + (m.v <= from ? '（上次失败，重试成功）' : '')); } catch {}
    } catch (e) {
      failed.push(m.v);
      try { ctx.dlog('[config] 迁移 v' + m.v + ' 失败: ' + (e && e.message)); } catch {}
    }
  }
  config.schemaV = SCHEMA_V;
  config.migFailed = failed;
}

function applyInvariants() {
  const retired = new Set(['gen', 'align', 'statement', 'anti', 'colorcal', 'layout', '__hub', 'live2d']);
  if (Array.isArray(config.sleeve.order)) config.sleeve.order = config.sleeve.order.filter(id => id !== 'live2d');
  for (const id of retired) if (config.cards[id]) config.cards[id].open = false;
  config.stacks = (config.stacks || []).map(s => {
    const members = (s.members || []).filter(id => !retired.has(id));
    return { ...s, members, order:(s.order || members).filter(id => members.includes(id)), active:members.includes(s.active) ? s.active : members[0] };
  }).filter(s => s.members.length > 1);




  config.layoutLock = config.locked;
  config.gen.forgePos = '';
  config.ui.theme = 'dark';

  const MK = require('./model-kind');
  for (const k of Object.keys(config.providers)) {
    const pc = config.providers[k];
    if (!pc) continue;
    if (Array.isArray(pc.models)) pc.models = pc.models.filter(MK.isImageModel);
    const dynamic = k === 'momo' || k === 'custom' || /^cus_/.test(k);
    if (dynamic && pc.model && !MK.isImageModel(pc.model)) pc.model = '';
  }
  for (const k of Object.keys(config.chatProviders)) {
    const cp = config.chatProviders[k];
    if (cp && Array.isArray(cp.models)) cp.models = cp.models.filter(MK.isChatModel);
  }
  if (config.chat.model && !MK.isChatModel(config.chat.model)) config.chat.model = '';
}



let bakRotated = false;
function rotateBackups() {
  const p = configPath();
  try {
    if (!fs.existsSync(p)) return;
    for (let i = 2; i >= 1; i--) {
      if (fs.existsSync(p + '.bak' + i)) { try { fs.copyFileSync(p + '.bak' + i, p + '.bak' + (i + 1)); } catch {} }
    }
    fs.copyFileSync(p, p + '.bak1');
  } catch {}
}
function writeConfigNow() {
  const p = configPath();
  try {
    if (!bakRotated) { rotateBackups(); bakRotated = true; }
    fs.writeFileSync(p + '.tmp', JSON.stringify(config, null, 2));
    fs.renameSync(p + '.tmp', p);
  } catch (e) {
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [config] 保存失败: ' + (e && e.message) + '\n'); } catch {}
  }
}
let saveTimer = null;
function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeConfigNow, 400);
}

app.on('before-quit', () => { clearTimeout(saveTimer); writeConfigNow(); });





const NO_ARM_KEYS = new Set(['progressCount', 'chartOn', 'autoCalOn', 'autoAlignOn', 'jsonPair', 'returnFormat', 'toSmartObject', 'preStretch', 'alignLimit', 'transferMode', 'uploadPrecision', 'uploadEdge', 'transparent', 'libFillAt', 'antiMode', 'autoReturn', 'refsBackup', 'multi']);
ipcMain.handle('get-config', () => config);
ipcMain.handle('get-upload-advice', () => require('./upload-precision').advice(require('./studio-load').current()));
ipcMain.handle('set-config', (e, patch) => {
  if (patch.api) Object.assign(config.api, patch.api);
  if (patch.gen) {
    Object.assign(config.gen, patch.gen);
    if (config.gen.transferMode === 'legacy') config.gen.transferMode = 'auto';



    if (patch.gen.prompt !== undefined && ctx.libClickAt) {
      const at = ctx.libClickAt();
      if (at && Date.now() - at < 1500) config.gen.libFillAt = at;
    }



    if ((patch.gen.prompt !== undefined || patch.gen.ctl !== undefined) && ctx.armModule) {
      ctx.armModule('prompt-box');
    } else if (patch.gen.scDen !== undefined || patch.gen.scRel !== undefined || patch.gen.scStudio !== undefined || patch.gen.scHalf !== undefined || patch.gen.scObj !== undefined || patch.gen.scIp !== undefined || patch.gen.scGnd !== undefined || patch.gen.scFloat !== undefined || patch.gen.scFg !== undefined || patch.gen.scCustom !== undefined) {

      if (ctx.armModule && ctx.modById && ctx.modById['composite']) ctx.armModule('composite');
    } else if (patch.gen.fxCurrent !== undefined) {

      if (ctx.armModule && ctx.modById && ctx.modById['fx']) ctx.armModule('fx');
    } else if (Object.keys(patch.gen).some((k) => k !== 'prompt' && k !== 'batchAll' && k !== 'genTimeout' && k !== 'autoCleanDays' && k !== 'noSelFull' && k !== 'forgeFields' && k !== 'forgeStarred' && !k.startsWith('sc') && k !== 'fxCurrent' && !NO_ARM_KEYS.has(k))) {

      ctx.armModule('prompt-box');
    }
  }
  if (patch.ui) {
    const prevScale = Number(config.ui.cardScale) || 100;
    patch.ui = displayOptions(patch.ui);
    Object.assign(config.ui, patch.ui);

    if (patch.ui.cardScale !== undefined && ctx.scaleCards) {
      const now = Math.max(50, Math.min(150, Math.round(Number(config.ui.cardScale) || 100)));
      config.ui.cardScale = now;
      if (now !== prevScale) { try { ctx.scaleCards(prevScale / 100, now / 100); } catch (e) { try { ctx.dlog('[cardScale] 缩放失败 ' + (e && e.message)); } catch {} } }
    }
    ctx.broadcast('ui-vars', config.ui);
    if (patch.ui.sideLabels !== undefined || patch.ui.fontScale !== undefined) ctx.fitSleeveLabels?.();
    if ((patch.ui.psOnlyTop !== undefined || patch.ui.psDialogTop !== undefined) && ctx.fgwatchSync) { try { ctx.fgwatchSync(); } catch (e) {} }
    if (patch.ui.fontScale !== undefined && ctx.deckRelayoutAll) { try { ctx.deckRelayoutAll(); } catch (e) {} }
  }
  if (patch.gen) ctx.broadcast('gen-vars', config.gen);
  const previousProvider = config.provider;
  if (patch.provider && config.providers[patch.provider]) config.provider = patch.provider;
  if (patch.providers) {
    for (const k of Object.keys(patch.providers)) {
      const v = patch.providers[k];
      if (v === null) {
        if (/^cus_/.test(k)) { delete config.providers[k]; if (config.provider === k) config.provider = 'aji'; }
        continue;
      }
      if (config.providers[k]) Object.assign(config.providers[k], v);
      else if (/^cus_[a-z0-9]{3,16}$/.test(k)) {

        config.providers[k] = Object.assign({ base: '', key: '', model: '', models: [], label: k, hidden: false }, v);
      }
    }
  }
  if ((patch.providers || config.provider !== previousProvider) && ctx.broadcast) ctx.broadcast('providers-changed', {});
  if (patch.providers || patch.gen || config.provider !== previousProvider) ctx.refreshGarmentPanel?.();

  if (patch.perf && typeof patch.perf === 'object') {
    Object.assign(config.perf, patch.perf);
    try { if (ctx.applyPerf) ctx.applyPerf('设置卡切换'); } catch (e) {}
    ctx.broadcast('perf-vars', config.perf);
    try { ctx.dlog('[perf] 流畅优先=' + !!config.perf.lite); } catch {}
  }
  if (patch.locked !== undefined) {

    try { ctx.dlog('[lock] locked→' + !!patch.locked + ' 来自 ' + ((e && e.sender && e.sender.getURL()) || '?').split('/').pop()); } catch {}

    config.locked = !!patch.locked;
    config.layoutLock = config.locked;
    ctx.broadcast('lock-state', { locked: config.locked });
  }
  if (patch.tween && typeof patch.tween === 'object') {
    if (patch.tween.preview !== undefined) config.tween.preview = patch.tween.preview === 1024 ? 1024 : 768;
    if (patch.tween.quality !== undefined) config.tween.quality = patch.tween.quality === 'fine' ? 'fine' : 'std';
    if (patch.tween.model !== undefined) config.tween.model = TWEEN_MODELS.includes(patch.tween.model) ? patch.tween.model : '4.6';
  }
  if (patch.forge) {
    Object.assign(config.forge, patch.forge);

    if (ctx.armModule && ctx.modById && ctx.modById['forge']) ctx.armModule('forge');
  }
  if (patch.comfy) {
    Object.assign(config.comfy, patch.comfy);

    if (ctx.armModule && ctx.modById && ctx.modById['comfy']) ctx.armModule('comfy');
  }

  if (patch.cacheDir !== undefined) {
    const p = (typeof patch.cacheDir === 'string') ? patch.cacheDir.trim() : '';
    const before = genDir();
    config.cacheDir = p || null;
    const after = genDir();

    if (before !== after && ctx.tasksFileMoveTo) { try { ctx.tasksFileMoveTo(after); } catch (e) {} }
    try { ctx.dlog('[cache] 缓存文件夹 → ' + (config.cacheDir || '(默认)')); } catch (e) {}
  }
  if (patch.autofix) {
    Object.assign(config.autofix, patch.autofix);

    if (config.autofix.retry != null) config.autofix.retry = Math.max(0, Math.min(5, Number(config.autofix.retry) || 0));
    if (config.autofix.fuseAfter != null) config.autofix.fuseAfter = Math.max(2, Math.min(20, Number(config.autofix.fuseAfter) || 5));

    if (ctx.armModule && ctx.modById && ctx.modById['autofix']) ctx.armModule('autofix');
  }
  if (patch.chat) {
    Object.assign(config.chat, patch.chat);

    if (patch.chat.llm) config.chat.llm = normLlm(Object.assign({}, config.chat.llm, patch.chat.llm));
    if (patch.chat.memChars != null) { const m = Number(config.chat.memChars); config.chat.memChars = Number.isFinite(m) ? Math.max(4000, Math.min(64000, Math.round(m))) : 24000; }

    if (patch.chat.auto !== undefined) config.chat.auto = patch.chat.auto === true || patch.chat.auto === '1';
    ctx.broadcast('chat-vars', config.chat);
  }
  if (patch.chatProviders && typeof patch.chatProviders === 'object') {

    for (const k of Object.keys(patch.chatProviders)) {
      const v = patch.chatProviders[k];
      if (v === null) {
        if (/^cc_/.test(k)) { delete config.chatProviders[k]; if (config.chat.provider === k) config.chat.provider = 'grs'; }
        continue;
      }
      if (!v || typeof v !== 'object') continue;
      if (config.chatProviders[k]) Object.assign(config.chatProviders[k], v);
      else if (/^cc_[a-z0-9]{3,16}$/.test(k)) config.chatProviders[k] = Object.assign({ label: k, base: '', key: '', models: [] }, v);
    }
    ctx.broadcast('chat-vars', config.chat);
  }
  if (patch.plibUpdate && typeof patch.plibUpdate === 'object') {

    if (typeof patch.plibUpdate.base === 'string') config.plibUpdate.base = patch.plibUpdate.base.trim().replace(/\/+$/, '');
    if (patch.plibUpdate.auto !== undefined) config.plibUpdate.auto = !!patch.plibUpdate.auto;
    ctx.broadcast('plib-update-vars', config.plibUpdate);
  }
  if (patch.updater && typeof patch.updater === 'object') {



    if (patch.updater.autoApp !== undefined) config.updater.autoApp = !!patch.updater.autoApp;
    if (patch.updater.autoPlib !== undefined) config.updater.autoPlib = !!patch.updater.autoPlib;
    if (typeof patch.updater.seen === 'string') config.updater.seen = patch.updater.seen;
    ctx.broadcast('updater-vars', config.updater);
  }
  saveConfig();
  return config;
});
ipcMain.on('set-theme', (_e, theme) => {
  config.ui.theme = theme;
  saveConfig();
  ctx.broadcast('theme', theme);
});

ctx.SRC = SRC;
ctx.MODULES = MODULES;
ctx.MODULES_ALL = MODULES_ALL;
ctx.modById = modById;
ctx.config = config;
ctx.configPath = configPath;
ctx.genDir = genDir;
ctx.loadConfig = loadConfig;

ctx.mergeGenCard = layout => require('./layout-compat')(layout, modById);
ctx.saveConfig = saveConfig;
ctx.flushConfig = writeConfigNow;
