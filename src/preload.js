
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

const API = {
  garmentRetouchSettings: () => ipcRenderer.invoke('garment-retouch-settings'),
  garmentRetouchGenerate: (params) => ipcRenderer.invoke('garment-retouch-generate', params),
  layerSplitRun: (payload) => ipcRenderer.invoke('layersplit-run', payload),   // 图层拆分（1111）
  recolorSave: (payload) => ipcRenderer.invoke('recolor-save', payload),   // 批量改色落盘（1113）
  recolorPlace: (payload) => ipcRenderer.invoke('recolor-place', payload),   // 批量改色贴回（1113）
  readImageBytes: (p) => ipcRenderer.invoke('recolor-read-image', p),   // 批量改色读参考图字节（1113）
  skinReadImage: (p) => ipcRenderer.invoke('skinmatch-read-image', p),   // 肤色统一读参考图
  proportionPlace: (payload) => ipcRenderer.invoke('proportion-place', payload),   // 比例调整写回
  whiteBgPlace: (payload) => ipcRenderer.invoke('whitebg-place', payload),   // 白底净化写回
  shineRemovePlace: (payload) => ipcRenderer.invoke('shineremove-place', payload),   // 去油光写回
  shadowPlace: (payload) => ipcRenderer.invoke('shadow-place', payload),   // 智能阴影写回
  toneUnifyPlace: (payload) => ipcRenderer.invoke('toneunify-place', payload),   // 批量色调统一写回
  edgeCleanPlace: (payload) => ipcRenderer.invoke('edgeclean-place', payload),   // 边缘净化写回
  productAlignPlace: (payload) => ipcRenderer.invoke('productalign-place', payload),   // 产品对齐写回
  productListBBoxes: (payload) => ipcRenderer.invoke('productalign-list', payload),   // 产品对齐图层bbox
  wrinklePlace: (payload) => ipcRenderer.invoke('wrinkle-place', payload),   // 褶皱优化写回
  skinTexturePlace: (payload) => ipcRenderer.invoke('skintexture-place', payload),   // 皮肤质感写回
  materialPlace: (payload) => ipcRenderer.invoke('material-place', payload),   // 材质增强写回
  defectCleanPlace: (payload) => ipcRenderer.invoke('defectclean-place', payload),   // 瑕疵清理写回
  skinInspectDocument: () => ipcRenderer.invoke('skinmatch-inspect-document'),   // 肤色统一扫描文档
  skinReadMask: (p) => ipcRenderer.invoke('skinmatch-read-mask', p),   // 肤色统读蒙版组
  skinSave: (payload) => ipcRenderer.invoke('skinmatch-save', payload),   // 肤色统一落盘
  skinPlace: (payload) => ipcRenderer.invoke('skinmatch-place', payload),   // 肤色统一写回
  readMaskGroup: (payload) => ipcRenderer.invoke('recolor-read-mask', payload),   // 批量改色直读PS蒙版组（1114）
  inspectRecolorDocument: () => ipcRenderer.invoke('recolor-inspect-document'),

  refsDrawer: (action, anchor) => ipcRenderer.send('refs-drawer', action, anchor),
  sleeveDrawer: (id, action, anchor) => ipcRenderer.send('refs-drawer', action, anchor, id),
  onRefsDrawerState: (cb) => ipcRenderer.on('refs-drawer-state', (_e, state) => cb(state)),
  onRefsDrawerLayout: (cb) => ipcRenderer.on('refs-drawer-layout', (_e, layout) => cb(layout)),
  sleeveOrder: (order) => ipcRenderer.invoke('sleeve-order', order),
  sleeveFold: (anchor) => ipcRenderer.invoke('sleeve-fold', anchor),
  sleeveOrientation: () => ipcRenderer.invoke('sleeve-orientation'),
  sleeveGather: (point) => ipcRenderer.send('sleeve-gather', point),
  sleeveGatherPrepare: (phase, point) => ipcRenderer.send('sleeve-gather-prepare', phase, point),
  sleeveOpen: (id, bring) => ipcRenderer.send('sleeve-open', id, !!bring),
  sleeveReturn: () => ipcRenderer.send('sleeve-return'),
  sleeveSelect: (id, key) => ipcRenderer.send('sleeve-select', id, key),
  onSleeveState: (cb) => ipcRenderer.on('sleeve-state', (_e, state) => cb(state)),
  getGenerationSettings: (id) => ipcRenderer.invoke('generation-settings-get', id),
  setGenerationSettings: (id, patch) => ipcRenderer.invoke('generation-settings-set', id, patch),
  onGenerationSettings: (cb) => ipcRenderer.on('generation-settings', (_e, data) => cb(data)),
  generateModule: (id, params, count) => ipcRenderer.invoke('generate-module', { id, params, count }),
  tile: (op, data) => ipcRenderer.invoke('tile', Object.assign({ op }, data || {})),
  onTileProgress: (cb) => ipcRenderer.on('tile-progress', (_e, p) => cb(p)),
  cardTaskBusy: (on) => ipcRenderer.send('card-task-busy', !!on),

  ballDragStart: () => ipcRenderer.send('ball-drag-start'),
  ballDragEnd: () => ipcRenderer.send('ball-drag-end'),
  toggleHub: () => ipcRenderer.send('toggle-hub'),
  openHub: () => ipcRenderer.send('open-hub'),
  ballGather: () => ipcRenderer.send('ball-gather'),
  ballMenu: (open) => ipcRenderer.send('ball-menu', { open: !!open }),
  onBallMenuState: (cb) => ipcRenderer.on('ball-menu-state', (_e, s) => cb(s)),
  sleeveMenu: (open, anchor) => ipcRenderer.send('sleeve-menu', { open: !!open, anchor: anchor || null }),
  genCorr: (p) => ipcRenderer.invoke('gen-corr', p || {}),
  sleeveMenuItems: () => ipcRenderer.invoke('sleeve-menu-items'),
  sleeveMenuAct: (id) => ipcRenderer.send('sleeve-menu-act', id),
  onSleeveMenuData: (cb) => ipcRenderer.on('sleeve-menu-data', (_e, d) => cb(d)),
  onSleeveOnlyClosed: (cb) => ipcRenderer.on('sleeve-only-closed', (_e, v) => cb(!!v)),
  appMenuItems: () => ipcRenderer.invoke('app-menu-items'),
  appMenuAct: (id) => ipcRenderer.send('app-menu-act', id),

  onGlowAll: (cb) => ipcRenderer.on('glow-all', () => cb()),
  onGatherFx: (cb) => ipcRenderer.on('gather-fx', (_e, p) => cb(p)),
  onBallFx: (cb) => ipcRenderer.on('ball-fx', (_e, p) => cb(p)),
  onBootProgress: (cb) => ipcRenderer.on('boot-progress', (_e, p) => cb(p)),


  quitApp: () => ipcRenderer.send('app-quit'),
  uninstallInfo: () => ipcRenderer.invoke('uninstall-info'),
  uninstallRun: (opt) => ipcRenderer.invoke('uninstall-run', opt || {}),
  onUninstallProgress: (cb) => ipcRenderer.on('uninstall-progress', (_e, p) => cb(p)),

  reassertTop: () => ipcRenderer.send('reassert-top'),
  fgwatchState: () => ipcRenderer.invoke('fgwatch-state'),

  wantFocus: (on, source) => ipcRenderer.send('want-focus', !!on, source === 'hover' ? 'hover' : ''),


  getModules: () => ipcRenderer.invoke('get-modules'),
  openCard: (id) => ipcRenderer.send('open-card', id),
  showCard: (id) => ipcRenderer.send('show-card', id),
  sendPromptForceFill: (txt) => ipcRenderer.send('prompt-force-fill-request', txt),
  closeSelf: () => ipcRenderer.send('close-self'),
  miniSelf: () => ipcRenderer.send('mini-self'),
  onMiniState: (cb) => ipcRenderer.on('mini-state', (_e, d) => cb(d)),
  miniGet: () => ipcRenderer.invoke('mini-get'),
  cardFullscreen: () => ipcRenderer.send('card-fullscreen'),
  refPeek: (file) => ipcRenderer.send('refpeek', file || null),
  warmProgressPeek: id => ipcRenderer.send('progress-peek-warm', id),
  progressPeek: (id) => ipcRenderer.send('progress-peek', id ?? null),
  miniLaunchClick: () => ipcRenderer.send('minilaunch-click'),
  miniLaunchDrag: () => ipcRenderer.send('minilaunch-drag'),
  onMiniLaunchInit: (cb) => ipcRenderer.on('minilaunch-init', (_e, d) => cb(d)),
  onRefPeek: (cb) => ipcRenderer.on('refpeek-img', (_e, d) => cb(d)),
  onFullscreenState: (cb) => ipcRenderer.on('fullscreen-state', (_e, d) => cb(d)),
  cardScaleLive: (v, hold) => ipcRenderer.invoke('card-scale-live', v, !!hold),
  getCardStates: () => ipcRenderer.invoke('get-card-states'),
  onCardStates: (cb) => ipcRenderer.on('card-states', (_e, s) => cb(s)),


  bubbleDragStart: (id, sx, sy) => ipcRenderer.send('bubble-drag-start', { id, sx, sy }),
  bubbleDragMove: (sx, sy) => ipcRenderer.send('bubble-drag-move', { sx, sy }),
  bubbleDragEnd: () => ipcRenderer.send('bubble-drag-end'),


  armModule: (id) => ipcRenderer.send('arm-module', id),

  promptLibFill: () => ipcRenderer.send('prompt-lib-fill'),
  onPromptLibFill: (cb) => ipcRenderer.on('prompt-lib-fill-hint', () => cb()),
  onPromptCtlChanged: (cb) => ipcRenderer.on('prompt-ctl-changed', (_e, state) => cb(state)),
  promptCtl: (op, arg) => ipcRenderer.invoke('prompt-ctl', Object.assign({ op }, arg || {})),
  getArmed: () => ipcRenderer.invoke('get-armed'),
  onArmed: (cb) => ipcRenderer.on('armed', (_e, a) => cb(a)),
  fireArmed: (count) => ipcRenderer.invoke('fire-armed', { count }),

  batchFire: (modId, count, stop) => ipcRenderer.invoke('batch-fire', { modId, count, stop: !!stop }),
  psUiRefresh: () => ipcRenderer.invoke('ps-ui-refresh'),


  stackSwitch: (dir) => ipcRenderer.send('stack-switch', dir),
  stackJump: (i) => ipcRenderer.send('stack-jump', i),
  onStackState: (cb) => ipcRenderer.on('stack-state', (_e, s) => cb(s)),
  deckHover: (on) => ipcRenderer.send('deck-hover', !!on),
  deckCut: () => ipcRenderer.send('deck-cut'),
  deckWheel: (dir) => ipcRenderer.send('deck-wheel', dir),
  deckFuse: (src, dst) => ipcRenderer.invoke('deck-fuse', { src, dst }),
  deckDetach: (id) => ipcRenderer.invoke('deck-detach', id),
  deckInfo: (id) => ipcRenderer.invoke('deck-info', id),
  deckFrontResize: (id, w, h, zoom) => ipcRenderer.invoke('deck-front-resize', { id, w, h, zoom }),
  cardResizable: (id) => ipcRenderer.invoke('card-resizable', id),
  deckFuseProbe: (id, cursor) => ipcRenderer.invoke('deck-fuse-probe', { id, cursor }),
  cardBounds: (id) => ipcRenderer.invoke('card-bounds', id),
  onRefsLayoutRefresh: (cb) => ipcRenderer.on('refs-layout-refresh', () => cb()),
  refsLayout: (metrics) => ipcRenderer.invoke('refs-layout', metrics),
  miniToggle: (id, on) => ipcRenderer.invoke('mini-toggle', { id, on }),
  cardMove: (id, x, y) => ipcRenderer.invoke('card-move', { id, x, y }),


  dragStart: (alone) => ipcRenderer.send('drag-start', !!alone),
  dragEnd: () => ipcRenderer.send('drag-end'),


  gripStart: (mode) => ipcRenderer.send('grip-start', mode),
  gripEnd: () => ipcRenderer.send('grip-end'),
  gripProbe: (id, mode, dx, dy) => ipcRenderer.invoke('grip-probe', { id, mode, dx, dy }),


  setTheme: (theme) => ipcRenderer.send('set-theme', theme),
  onTheme: (cb) => ipcRenderer.on('theme', (_e, t) => cb(t)),
  onUIVars: (cb) => ipcRenderer.on('ui-vars', (_e, u) => cb(u)),
  onPerfVars: (cb) => ipcRenderer.on('perf-vars', (_e, p) => cb(p)),
  onLockState: (cb) => ipcRenderer.on('lock-state', (_e, s) => cb(s)),
  onZoomVar: (cb) => ipcRenderer.on('zoom-var', (_e, z) => cb(z)),
  getZoomFactor: () => webFrame.getZoomFactor(),
  setPassRects: (rects) => ipcRenderer.send('pass-rects', rects),


  onGeo: (cb) => ipcRenderer.on('geo', (_e, g) => cb(g)),
  getPSSource: () => ipcRenderer.invoke('get-ps-source'),
  glassLog: (msg) => ipcRenderer.send('glass-log', msg),

  ologWrite: (msg, type) => ipcRenderer.send('olog-write', { msg, type }),


  isPSConnected: () => ipcRenderer.invoke('ps-connected'),
  onPSStatus: (cb) => ipcRenderer.on('ps-status', (_e, data) => cb(data)),
  onPSReply: (cb) => ipcRenderer.on('ps-reply', (_e, data) => cb(data)),


  getConfig: () => ipcRenderer.invoke('get-config'),
  getUploadAdvice: () => ipcRenderer.invoke('get-upload-advice'),
  setConfig: (patch) => ipcRenderer.invoke('set-config', patch),


  aiGenerate: (params) => ipcRenderer.invoke('ai-generate', params),
  aiGenerateBatch: (params, count) => ipcRenderer.invoke('ai-generate-batch', { params, count }),
  getProgressTasks: () => ipcRenderer.invoke('get-progress-tasks'),
  onProgressChanged: cb => ipcRenderer.on('progress-changed',(_e,delta)=>cb(delta)),
  getGenTasks: () => ipcRenderer.invoke('get-gen-tasks'),
  returnTextBatch: (key) => ipcRenderer.invoke('return-text-batch', key),
  watchTextBatch: (cb) => {
    let updated = false;
    const emit = (tasks) => {
      const first = tasks.find(t => t.kind === 'text');
      if (!first) return cb(null);
      const key = first.batchId || first.id;
      const batch = tasks.filter(t => t.kind === 'text' && (t.batchId || t.id) === key);
      cb({ key, canvas: first.textReturn === 'canvas', running: batch.some(t => t.status === 'running'),
        ready: batch.filter(t => t.status === 'done' && t.file && !t.noPlace).length });
    };
    ipcRenderer.on('gen-tasks', (_e, tasks) => { updated = true; emit(tasks); });
    ipcRenderer.invoke('get-gen-tasks').then(tasks => { if (!updated) emit(tasks); });
  },
  onOriginalCapture: cb => ipcRenderer.on('original-capture', (_e,value)=>cb(value)),
  onGenTasks: (cb) => ipcRenderer.on('gen-tasks', (_e, t) => cb(t)),
  thumbs: (op, payload) => ipcRenderer.invoke('thumbs', Object.assign({}, payload, { op })),
  onThumbsReady: (cb) => ipcRenderer.on('thumbs-ready', (_e, d) => cb(d)),
  taskAction: (id, action) => ipcRenderer.send('task-action', { id, action }),
  imageOperationAction: (id, action) => ipcRenderer.invoke('image-operation-action', { id, action }),

  viewerOpen: (taskId) => ipcRenderer.invoke('viewer-open', taskId),
  viewerClose: () => ipcRenderer.send('viewer-close'),
  viewerState: () => ipcRenderer.invoke('viewer-state'),
  onViewerData: (cb) => ipcRenderer.on('viewer-data', (_e, d) => cb(d)),
  onViewerItems: (cb) => ipcRenderer.on('viewer-items', (_e, d) => cb(d)),
  viewerTestSeed: (p) => ipcRenderer.invoke('viewer-test-seed', p),

  tweenOpen: (taskId) => ipcRenderer.invoke('tween-open', taskId),
  tweenSelect: (taskId) => ipcRenderer.invoke('tween-select', taskId),
  tweenApply: (id, pct) => ipcRenderer.invoke('tween-apply', { id, pct }),
  tweenClose: () => ipcRenderer.send('tween-close'),
  onTweenData: (cb) => ipcRenderer.on('tween-data', (_e, d) => cb(d)),
  onTweenFrames: (cb) => ipcRenderer.on('tween-frames', (_e, d) => cb(d)),
  onTweenState: (cb) => ipcRenderer.on('tween-state', (_e, d) => cb(d)),

  videoOpen: (taskId) => ipcRenderer.invoke('video-open', taskId),
  videoPlace: (id, t, dataUrl, cropped) => ipcRenderer.invoke('video-place', { id, t, dataUrl, cropped: !!cropped }),
  videoExport: (id) => ipcRenderer.invoke('video-export', id),
  videoClose: () => ipcRenderer.send('video-close'),
  onVideoData: (cb) => ipcRenderer.on('video-data', (_e, d) => cb(d)),
  onVideoPause: (cb) => ipcRenderer.on('video-pause', (_e, d) => cb(d)),

  splitStart: () => ipcRenderer.invoke('split-start'),
  splitStop: () => ipcRenderer.invoke('split-stop'),
  splitStatus: () => ipcRenderer.invoke('split-status'),
  onSplitProgress: (cb) => ipcRenderer.on('split-progress', (_e, p) => cb(p)),

  editPreviewMove: (phase, dx, dy) => ipcRenderer.send('edit-preview-move', phase, dx, dy),
  cutoutRun: (mode) => ipcRenderer.invoke('cutout-run', mode),
  cutoutStatus: () => ipcRenderer.invoke('cutout-status'),
  onCutoutState: (cb) => ipcRenderer.on('cutout-state', (_e, s) => cb(s)),
  shotRun: (opts) => ipcRenderer.invoke('shot-run', opts),
  shotDone: (r) => ipcRenderer.send('shot-done', r),
  sqDensity: () => ipcRenderer.invoke('sq-density'),
  shotState: (s) => ipcRenderer.send('shot-state', s),
  cutoutPickOpen: () => ipcRenderer.invoke('cutout-pick-open'),
  cutoutPickClick: (x, y, add) => ipcRenderer.invoke('cutout-pick-click', { x, y, add }),
  cutoutPickBox: (box, add) => ipcRenderer.invoke('cutout-pick-box', Object.assign({ add }, box)),
  cutoutPickApply: () => ipcRenderer.invoke('cutout-pick-apply'),
  cutoutPickClose: () => ipcRenderer.send('cutout-pick-close'),
  onCutData: (cb) => ipcRenderer.on('cut-data', (_e, d) => cb(d)),
  onCutState: (cb) => ipcRenderer.on('cut-state', (_e, d) => cb(d)),

  depthfxOpen: (mode) => ipcRenderer.invoke('depthfx-open', mode),
  depthfxApply: (params) => ipcRenderer.invoke('depthfx-apply', params),
  depthfxEdit: (x, y, add) => ipcRenderer.invoke('depthfx-edit', { x, y, add }),
  depthfxQuality: (q) => ipcRenderer.invoke('depthfx-quality', q),
  depthfxStatus: () => ipcRenderer.invoke('depthfx-status'),
  depthfxClose: () => ipcRenderer.send('depthfx-close'),
  onFxData: (cb) => ipcRenderer.on('fx-data', (_e, d) => cb(d)),
  onFxReady: (cb) => ipcRenderer.on('fx-ready', (_e, d) => cb(d)),
  onFxState: (cb) => ipcRenderer.on('fx-state', (_e, d) => cb(d)),

  takeoverGet: () => ipcRenderer.invoke('takeover-get'),
  takeoverSave: (s) => ipcRenderer.invoke('takeover-save', s),
  takeoverStart: (plan) => ipcRenderer.invoke('takeover-start', plan),
  takeoverStop: () => ipcRenderer.send('takeover-stop'),
  takeoverStatus: () => ipcRenderer.invoke('takeover-status'),
  takeoverWritePrompt: (p) => ipcRenderer.invoke('takeover-write-prompt', p),
  takeoverPickFile: (kind) => ipcRenderer.invoke('takeover-pick-file', kind),
  takeoverShutdownCancel: () => ipcRenderer.send('takeover-shutdown-cancel'),
  onTakeoverProgress: (cb) => ipcRenderer.on('takeover-progress', (_e, p) => cb(p)),

  agentChat: (p) => ipcRenderer.invoke('agent-chat', p),
  agentCancel: (p) => ipcRenderer.invoke('agent-cancel', p),
  agentPickDir: (kind) => ipcRenderer.invoke('agent-pick-dir', kind),
  agentLib: () => ipcRenderer.invoke('agent-lib'),
  agentFixFolderTest: (p) => ipcRenderer.invoke('agent-fix-folder-test', p),
  onAgentAct: (cb) => ipcRenderer.on('agent-act', (_e, p) => cb(p || {})),

  tasksList: () => ipcRenderer.invoke('tasks-list'),
  taskOpen: (id) => ipcRenderer.invoke('task-open', { id }),
  taskNew: () => ipcRenderer.invoke('task-new'),
  taskRename: (id, title) => ipcRenderer.invoke('task-rename', { id, title }),
  taskPin: (id, pinned) => ipcRenderer.invoke('task-pin', { id, pinned }),
  taskDelete: (id) => ipcRenderer.invoke('task-delete', { id }),
  taskOpenFolder: () => ipcRenderer.invoke('task-open-folder'),
  onTasksChanged: (cb) => ipcRenderer.on('tasks-changed', (_e, p) => cb(p || {})),
  onTaskStep: (cb) => ipcRenderer.on('task-step', (_e, p) => cb(p || {})),
  onChatStream: (cb) => ipcRenderer.on('chat-stream', (_e, p) => cb(p || {})),

  agentRulesOpen: () => ipcRenderer.invoke('agent-rules-open'),
  agentRulesRead: () => ipcRenderer.invoke('agent-rules-read'),
  agentRulesWrite: (q) => ipcRenderer.invoke('agent-rules-write', q),
  testCloseCard: (id) => ipcRenderer.invoke('test-close-card', id),
  gatherDebug: () => ipcRenderer.invoke('test-gather-debug'),
  testCardVisible: (id) => ipcRenderer.invoke('test-card-visible', id),

  inputPop: (opts) => ipcRenderer.invoke('inputpop-open', opts),
  onInputPopData: (cb) => ipcRenderer.on('inputpop-data', (_e, d) => cb(d)),
  inputPopDone: (p) => ipcRenderer.send('inputpop-done', p),

  presetPop: () => ipcRenderer.invoke('presetpop-open'),
  onPortraitPresetsChanged: (cb) => ipcRenderer.on('portrait-presets-changed', () => cb()),
  presetPopPick: (id) => ipcRenderer.invoke('presetpop-pick', id),
  onPresetPopData: (cb) => ipcRenderer.on('presetpop-data', (_e, d) => cb(d)),
  onPresetPopDone: (cb) => ipcRenderer.on('presetpop-done', (_e, d) => cb(d)),
  tasksTest: (op) => ipcRenderer.invoke('tasks-test', op),
  onGenVars: (cb) => ipcRenderer.on('gen-vars', (_e, g) => cb(g)),
  onPromptForceFill: (cb) => ipcRenderer.on('prompt-force-fill', (_e, txt) => cb(txt)),
  aiModels: (provider) => ipcRenderer.invoke('ai-models', provider),
  modelsSync: (prov) => ipcRenderer.invoke('models-sync', prov),
  aiModelsFor: (prov) => ipcRenderer.invoke('ai-models-for', prov),
  aiBalance: (provider) => ipcRenderer.invoke('ai-balance', provider),
  getProviders: () => ipcRenderer.invoke('get-providers'),
  onShowImageSettings: cb => ipcRenderer.on('show-image-settings', () => cb()),
  onProvidersChanged: (cb) => ipcRenderer.on('providers-changed', () => cb()),
  cacheInfo: () => ipcRenderer.invoke('cache-info'),
  openCache: () => ipcRenderer.invoke('open-cache'),
  clearCache: () => ipcRenderer.invoke('clear-cache'),
  autoCleanNow: () => ipcRenderer.invoke('auto-clean-now'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  captureRef: () => ipcRenderer.invoke('capture-ref'),
  onBilling: (cb) => ipcRenderer.on('billing', (_e, b) => cb(b)),
  getOlog: () => ipcRenderer.invoke('get-olog'),
  onOlog: (cb) => ipcRenderer.on('olog', (_e, l) => cb(l)),
  onOlogClear: (cb) => ipcRenderer.on('olog-clear', () => cb()),
  clearOlog: () => ipcRenderer.send('clear-olog'),
  pickImages: () => ipcRenderer.invoke('pick-images'),

  pickFiles: (opts) => ipcRenderer.invoke('pick-files', opts),
  readImageThumb: (path, size) => ipcRenderer.invoke('read-image-thumb', { path, size }),



  bridgeState: () => ipcRenderer.invoke('bridge-state'),
  onBridgeInstall: (cb) => ipcRenderer.on('bridge-install-result', (_e, result) => cb(result)),
  bridgeReinstall: () => ipcRenderer.invoke('bridge-reinstall'),
  bridgeManualInfo: () => ipcRenderer.invoke('bridge-manual-info'),
  bridgeExportCcx: (p) => ipcRenderer.invoke('bridge-export-ccx', p),
  bridgeOpenFolder: () => ipcRenderer.invoke('bridge-open-folder'),


  plibGet: () => ipcRenderer.invoke('plib-get'),
  plibNameIndex: () => ipcRenderer.invoke('plib-name-index'),
  plibSaveCurrent: draft => ipcRenderer.invoke('plib-save-current', draft),
  plibUse: id => ipcRenderer.invoke('plib-use',id),
  plibSet: (lib) => ipcRenderer.invoke('plib-set', lib),
  plibImport: (groupId) => ipcRenderer.invoke('plib-import', groupId),
  plibExport: () => ipcRenderer.invoke('plib-export'),

  plibScanDir: (dir) => ipcRenderer.invoke('plib-scan-dir', dir),
  plibListPlugins: () => ipcRenderer.invoke('plib-list-plugins'),
  plibScanPlugins: (id) => ipcRenderer.invoke('plib-scan-plugins', id),
  plibImportApply: (payload) => ipcRenderer.invoke('plib-import-apply', payload),
  plibImportUndo: (batch) => ipcRenderer.invoke('plib-import-undo', batch),
  plibCarryStatus: () => ipcRenderer.invoke('plib-carry-status'),
  plibCarryBack: () => ipcRenderer.invoke('plib-carry-back'),
  plibImportForgePresets: (files) => ipcRenderer.invoke('plib-import-forge-presets', files),

  autofixPickDir: (kind) => ipcRenderer.invoke('autofix-pick-dir', kind),
  autofixScan: (dir) => ipcRenderer.invoke('autofix-scan', dir),
  autofixRun: (recipe) => ipcRenderer.invoke('autofix-run', recipe),
  autofixStop: () => ipcRenderer.send('autofix-stop'),
  onAutofixProgress: (cb) => ipcRenderer.on('autofix-progress', (_e, p) => cb(p)),

  autofixShutdownCancel: () => ipcRenderer.send('autofix-shutdown-cancel'),
  autofixShutdownStatus: () => ipcRenderer.invoke('autofix-shutdown-status'),
  onAutofixShutdown: (cb) => ipcRenderer.on('autofix-shutdown', (_e, p) => cb(p || {})),
  plibRestoreTrash: () => ipcRenderer.invoke('plib-restore-trash'),
  plibUpdateCheck: () => ipcRenderer.invoke('plib-update-check'),
  plibUpdatePreview: () => ipcRenderer.invoke('plib-update-preview'),
  plibUpdateApply: (keys) => ipcRenderer.invoke('plib-update-apply', keys),
  plibUpdateStatus: () => ipcRenderer.invoke('plib-update-status'),
  onPlibUpdateVars: (cb) => ipcRenderer.on('plib-update-vars', (_e, p) => cb(p || {})),
  onPlibChanged: (cb) => ipcRenderer.on('plib-changed', (_e, lib) => cb(lib)),

  updaterStatus: () => ipcRenderer.invoke('updater-status'),
  updaterCheck: () => ipcRenderer.invoke('updater-check'),
  updaterDownload: () => ipcRenderer.invoke('updater-download'),
  updaterRun: () => ipcRenderer.invoke('updater-run'),
  updaterOpenFolder: () => ipcRenderer.invoke('updater-open-folder'),
  updaterSeen: () => ipcRenderer.invoke('updater-seen'),
  onUpdaterVars: (cb) => ipcRenderer.on('updater-vars', (_e, p) => cb(p || {})),
  onUpdaterProgress: (cb) => ipcRenderer.on('updater-progress', (_e, p) => cb(p || {})),

  onFlyData: (cb) => ipcRenderer.on('fly-data', (_e, d) => cb(d)),
  onFlyPrep: (cb) => ipcRenderer.on('fly-prep', (_e, d) => cb(d)),

  onFlyCtl: (cb) => ipcRenderer.on('fly-ctl', (_e, d) => cb(d || {})),
  flyAck: (d) => ipcRenderer.send('fly-ack', d || {}),

  onImgJob: (cb) => ipcRenderer.on('imgwork-job', (_e, d) => cb(d)),
  imgSkinMask: (data) => ipcRenderer.invoke('imgwork-skin', data),
  imgJobDone: (d) => ipcRenderer.send('imgwork-done', d || {}),


  lhPrepDrag: (base64, name) => ipcRenderer.invoke('lh-prep-drag', { base64, name }),
  lhStartDrag: (file) => ipcRenderer.send('lh-start-drag', file),


  forgeTest: (url) => ipcRenderer.invoke('forge-test', { url }),
  forgeResources: (url) => ipcRenderer.invoke('forge-resources', { url }),
  forgeImg2Img: (params) => ipcRenderer.invoke('forge-img2img', params),
  forgeInterrupt: (url) => ipcRenderer.send('forge-interrupt', { url }),
  forgePresets: () => ipcRenderer.invoke('forge-presets'),
  forgeFillPos: (text) => ipcRenderer.invoke('forge-fill-pos', text),
  forgeApplyPreset: (name, text) => ipcRenderer.invoke('forge-apply-preset', { name, text }),
  forgePresetSave: (preset) => ipcRenderer.invoke('forge-preset-save', preset),
  forgeOpenFolder: () => ipcRenderer.invoke('forge-open-folder'),
  onForgeProgress: (cb) => ipcRenderer.on('forge-progress', (_e, p) => cb(p)),

  comfyTest: (url) => ipcRenderer.invoke('comfy-test', { url }),
  comfyWorkflows: () => ipcRenderer.invoke('comfy-workflows'),
  comfyOpenFolder: () => ipcRenderer.invoke('comfy-open-folder'),
  comfyLoad: (name) => ipcRenderer.invoke('comfy-load', { name }),
  comfySaveParams: (name, params) => ipcRenderer.invoke('comfy-save-params', { name, params }),
  comfyRun: (p) => ipcRenderer.invoke('comfy-run', p),
  comfyInterrupt: (url) => ipcRenderer.send('comfy-interrupt', { url }),
  onComfyProgress: (cb) => ipcRenderer.on('comfy-progress', (_e, p) => cb(p)),

  chatSend: (message, image, reqId, images) => ipcRenderer.invoke('chat-send', { message, image, images, reqId }),
  chatCancel: (reqId) => ipcRenderer.invoke('chat-cancel', { reqId }),
  clipboardWrite: (text) => ipcRenderer.invoke('clipboard-write', { text }),
  chatSaveImage: (dataUrl) => ipcRenderer.invoke('chat-save-image', { dataUrl }),
  chatClear: () => ipcRenderer.invoke('chat-clear'),
  chatGetHistory: () => ipcRenderer.invoke('chat-get-history'),
  onChatMessage: (cb) => ipcRenderer.on('chat-message', (_e, m) => cb(m)),
  onChatVars: (cb) => ipcRenderer.on('chat-vars', (_e, c) => cb(c)),
  chatBuiltinRoles: () => ipcRenderer.invoke('chat-builtin-roles'),
  chatProviders: () => ipcRenderer.invoke('chat-providers'),
  chatModelsFetch: (prov) => ipcRenderer.invoke('chat-models-fetch', { prov }),
  chatToJson: (text) => ipcRenderer.invoke('chat-to-json', { text }),
  chatAsk: (prompt, imageBase64) => ipcRenderer.invoke('chat-ask', { prompt, imageBase64 }),


  layoutList: () => ipcRenderer.invoke('layout-list'),
  layoutApply: (name) => ipcRenderer.invoke('layout-apply', name),
  layoutSave: (name) => ipcRenderer.invoke('layout-save', name),
  layoutDelete: (name) => ipcRenderer.invoke('layout-delete', name),
  layoutStripStacks: (name) => ipcRenderer.invoke('layout-strip-stacks', name),
  layoutSetDefault: () => ipcRenderer.invoke('layout-set-default'),
  layoutNext: () => ipcRenderer.invoke('layout-next'),
  onLayoutsChanged: (cb) => ipcRenderer.on('layouts-changed', () => cb()),


  peeStart: (minutes) => ipcRenderer.invoke('pee-start', minutes),
  peeStop: () => ipcRenderer.invoke('pee-stop'),
  peeStatus: () => ipcRenderer.invoke('pee-status'),
  peeAck: () => ipcRenderer.send('pee-ack'),
  onPeeAlarm: (cb) => ipcRenderer.on('pee-alarm', (_e, p) => cb(p || {})),
  onPeeAlarmClear: (cb) => ipcRenderer.on('pee-alarm-clear', () => cb()),
  placeInPS: (file, ctx) => ipcRenderer.invoke('place-in-ps', ctx ? { file, ctx } : file),

  qpList: () => ipcRenderer.invoke('qpresets-list'),
  qpRun: (id) => ipcRenderer.invoke('qpresets-run', id),
  diagRun: (p) => ipcRenderer.invoke('diag-run', p || {}),
  diagOpenFolder: () => ipcRenderer.invoke('diag-open-folder'),
  qpOpenFolder: () => ipcRenderer.invoke('qpresets-open-folder'),
  qpSave: (p) => ipcRenderer.invoke('qpresets-save', p),
  qpDelete: (id) => ipcRenderer.invoke('qpresets-delete', id),
  qpRestore: () => ipcRenderer.invoke('qpresets-restore'),
  qpActions: () => ipcRenderer.invoke('qpresets-actions'),
  psExec: (action, params, timeoutMs) => ipcRenderer.invoke('ps-exec', { action, params, timeoutMs }),
  relightBake: (payload) => ipcRenderer.invoke('relight-bake', payload),
  studioCheckLight: (params) => ipcRenderer.invoke('studio-check-light', params),
  studioCapture: () => ipcRenderer.invoke('studio-capture'),
  studioDraft: (params) => ipcRenderer.invoke('studio-draft', params),
  studioPick: (params) => ipcRenderer.invoke('studio-pick', params),
  studioRoute: () => ipcRenderer.invoke('studio-route'),
  studioMapChoice: (params) => ipcRenderer.send('studio-map-choice', params),
  studioGenerate: (params) => ipcRenderer.invoke('studio-generate', params),
  studioOutput: (params) => ipcRenderer.invoke('studio-output', params),
  studioSaveScene: (bytes) => ipcRenderer.invoke('studio-save-scene', bytes),
  studioRelease: (id) => ipcRenderer.send('studio-release', id),
  onStudioProgress: (cb) => {
    const listener = (_event, update) => cb(update);
    ipcRenderer.on('studio-progress', listener);
    return () => ipcRenderer.removeListener('studio-progress', listener);
  },
  relightAiGen: (payload) => ipcRenderer.invoke('relight-ai-gen', payload),
  relightPlaceAll: (payload) => ipcRenderer.invoke('relight-place-all', payload),
  relightLocal: (op, payload) => ipcRenderer.invoke('relight-local', Object.assign({}, payload, { op })),
  glow: (op, payload) => ipcRenderer.invoke('glow', { op, payload }),
  match: (op, payload) => ipcRenderer.invoke('match', { op, payload }),
  portrait: (op, payload) => ipcRenderer.invoke('portrait', { op, payload }),
  filePath: (file) => { try { return (webUtils && webUtils.getPathForFile(file)) || ''; } catch (e) { return ''; } },
  psAutoStart: (op, payload) => ipcRenderer.invoke('psautostart', { op, payload }),
  onPsAutoStart: (cb) => ipcRenderer.on('psautostart-state', (_e, s) => cb(s)),
  restoreSelection: (ctx) => ipcRenderer.invoke('restore-selection', ctx),


  earlyPlace: (batchId, dry) => ipcRenderer.invoke('early-place', { batchId, dry: !!dry }),

  testInjectTasks: (tasks) => ipcRenderer.invoke('test-inject-tasks', tasks),
  testUpdateTask: (id, updates) => ipcRenderer.invoke('test-update-task', { id, updates }),
  testRemoveTasks: (ids) => ipcRenderer.invoke('test-remove-tasks', ids),
};







function humanizeResult(r) {
  if (!r || typeof r !== 'object') return r;
  if (typeof r.error === 'string' && r.error) {
    const zh = ipcRenderer.sendSync('humanize-err', r.error);
    if (zh && zh !== r.error) return Object.assign({}, r, { error: zh });
  }
  return r;
}
const wrapped = {};
for (const k of Object.keys(API)) {
  const fn = API[k];
  if (typeof fn !== 'function') { wrapped[k] = fn; continue; }
  wrapped[k] = (...args) => {
    const out = fn(...args);

    return (out && typeof out.then === 'function') ? out.then(humanizeResult) : out;
  };
}
contextBridge.exposeInMainWorld('orange', wrapped);

if (process.isMainFrame && location.pathname.replaceAll('\\', '/').endsWith('/renderer/compare/index.html')) {
  const api = {
    guard: files => ipcRenderer.invoke('compare:guard', files.map(f => webUtils.getPathForFile(f))),
    protect: hashes => ipcRenderer.invoke('compare:protect', hashes),
    drag: () => ipcRenderer.send('compare:drag'),
    onHide: cb => ipcRenderer.on('compare:pause', () => cb()),
  };
  for (const name of ['begin','write','avc','finish','abort','reveal','copy','expand','project','ps']) {
    api[name] = payload => ipcRenderer.invoke('compare:' + name, payload);
  }
  contextBridge.exposeInMainWorld('compareCard', api);
}
