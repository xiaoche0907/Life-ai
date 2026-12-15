











const ctx = require('./ctx');
let app = null;
try { app = require('electron').app; } catch (e) {}

const config = ctx.config;
const isPS = (name) => /^photoshop/i.test(String(name || ''));

const dialogOn = () => !(config.ui && config.ui.psDialogTop === false);


function decide(s) {
  if (!s.enabled) return false;
  if (s.override) return false;
  if (!s.fgPid) return false;
  if (s.fgPid === s.selfPid) return false;
  if (isPS(s.fgName)) return false;
  return true;
}



function decideMode(s) {
  if (s.enabled && s.dlgOn && s.fgIsDialog && s.psMain && isPS(s.fgName)) return 'dialog';
  return decide(s) ? 'other' : 'top';
}

let state = { enabled: false, fgPid: 0, fgName: '', override: false, selfPid: process.pid, mode: '', dlgOn: true, fgAddr: '', fgIsDialog: false, psMain: null, fgDesc: '' };
let suppressed = false;
let curMode = 'top';

let pendingMode = '', pendingN = 0;
function log(m) { try { ctx.dlog('[fg] ' + m); } catch (e) {} }

function apply(reason, force) {
  const mode = decideMode(state);
  if (mode === curMode) { pendingMode = ''; pendingN = 0; return; }










  if (!force) {
    if (pendingMode === mode) pendingN++;
    else { pendingMode = mode; pendingN = 1; }
    if (pendingN < 2) {
      log('mode 候选 ' + mode + '（第 ' + pendingN + ' 拍，待稳定）· ' + reason);
      return;
    }
  }
  pendingMode = ''; pendingN = 0;
  curMode = mode;
  suppressed = mode !== 'top';
  log((mode === 'top' ? '卡牌置顶恢复' : mode === 'other' ? '撤卡牌置顶' : '进弹窗模式(卡牌落到 PS 主窗之上·弹窗之下)') + ' · ' + reason
    + ' · 前台=' + state.fgName + '(' + state.fgPid + ')' + (state.fgDesc ? ' ' + state.fgDesc : '') + (state.override ? ' 覆盖中' : '') + (own.active ? ' [挂靠中]' : ''));
  if (mode === 'top') { clearTimeout(retopTimer); retopTimer = null; }


  if (ownHoldN > 0) { log('PS 重活期间不改层级（不置顶）· ' + reason); return; }


  if (own.active) { if (mode === 'other') { try { ctx.applyCardsTop(false, reason); } catch (e) {} retop(); } ownOverrideSync(); return; }
  try { if (ctx.applyCardsTop) ctx.applyCardsTop(mode === 'top', reason); } catch (e) {}
  if (mode === 'other') retop();
  else if (mode === 'dialog') { diagBudget = 2; fixLayering('进弹窗模式', state.psMain); }
}
function onForeground(pid, name) {
  if (pid === state.fgPid) return;
  state.fgPid = pid; state.fgName = name;

  if (pid !== state.selfPid && !isPS(name)) state.override = false;
  apply('前台变化');
  ownOverrideSync();
}
function onClick(pid, name) {
  if (pid === state.selfPid) { if (!state.override && !own.active) { state.override = true; apply('点击来福窗口'); } return; }
  if (isPS(name)) return;
  if (state.override) { state.override = false; apply('点进其他程序'); ownOverrideSync(); }
}


let nat = null, natTimer = null, retopTimer = null;



let natFailed = false;
function loadNative() {
  if (nat) return nat;
  if (natFailed || process.platform !== 'win32') return null;
  try {
    const koffi = require('koffi');
    const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
    const POINT = koffi.struct('ORANGE_POINT', { x: 'long', y: 'long' });
    koffi.struct('ORANGE_RECT', { l: 'long', t: 'long', r: 'long', b: 'long' });
    nat = {
      GetForegroundWindow: u.func('void* __stdcall GetForegroundWindow()'),
      GetWindowThreadProcessId: u.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32* pid)'),
      GetAsyncKeyState: u.func('int16 __stdcall GetAsyncKeyState(int vk)'),
      GetCursorPos: u.func('bool __stdcall GetCursorPos(_Out_ ORANGE_POINT* p)'),
      WindowFromPoint: u.func('void* __stdcall WindowFromPoint(ORANGE_POINT p)'),
      GetAncestor: u.func('void* __stdcall GetAncestor(void* h, uint32 flags)'),
      SetWindowPos: u.func('bool __stdcall SetWindowPos(void* h, void* after, int x, int y, int cx, int cy, uint32 flags)'),
      SetForegroundWindow: u.func('bool __stdcall SetForegroundWindow(void* h)'),

      BringWindowToTop: u.func('bool __stdcall BringWindowToTop(void* h)'),
      GetWindowLongW: u.func('int32 __stdcall GetWindowLongW(void* h, int i)'),
      GetWindow: u.func('void* __stdcall GetWindow(void* h, uint32 cmd)'),
      GetTopWindow: u.func('void* __stdcall GetTopWindow(void* h)'),
      GetClassNameW: u.func('int __stdcall GetClassNameW(void* h, _Out_ char16* buf, int n)'),
      GetWindowTextW: u.func('int __stdcall GetWindowTextW(void* h, _Out_ char16* buf, int n)'),
      IsWindowVisible: u.func('bool __stdcall IsWindowVisible(void* h)'),
      ShowWindow: u.func('bool __stdcall ShowWindow(void* h, int cmd)'),
      IsWindow: u.func('bool __stdcall IsWindow(void* h)'),
      GetWindowRect: u.func('bool __stdcall GetWindowRect(void* h, _Out_ ORANGE_RECT* r)'),
      GetWindowLongPtrW: u.func('intptr_t __stdcall GetWindowLongPtrW(void* h, int i)'),
      SetWindowLongPtrW: u.func('intptr_t __stdcall SetWindowLongPtrW(void* h, int i, intptr_t v)'),
      as: (v, t) => koffi.as(v, t),

      addr: (p) => (typeof p === 'bigint' ? String(p) : (p ? String(koffi.address(p)) : '0')),
      OpenProcess: k.func('void* __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
      CloseHandle: k.func('bool __stdcall CloseHandle(void* h)'),
      QueryFullProcessImageNameW: k.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32 flags, _Out_ char16* buf, _Inout_ uint32* size)'),
      POINT,
    };
    return nat;
  } catch (e) { natFailed = true; log('原生调用不可用（' + (e && e.message) + '），「只浮在PS之上」等原生功能本次关闭'); nat = null; return null; }
}
const nameCache = new Map();
function exeName(pid) {
  if (!pid) return '?';
  const c = nameCache.get(pid); if (c) return c;
  let name = '?';
  try {
    const hp = nat.OpenProcess(0x1000, false, pid);
    if (hp) { const buf = Buffer.alloc(2048); const sz = [1024]; if (nat.QueryFullProcessImageNameW(hp, 0, buf, sz)) name = buf.toString('utf16le', 0, sz[0] * 2).split('\\').pop().replace(/\.exe$/i, ''); nat.CloseHandle(hp); }
  } catch (e) {}
  if (nameCache.size > 500) nameCache.clear();
  nameCache.set(pid, name);
  return name;
}
function pidOfWindow(h) { const p = [0]; try { nat.GetWindowThreadProcessId(h, p); } catch (e) {} return p[0] | 0; }
function wstr(fn, h) { try { const b = Buffer.alloc(512); const n = fn(h, b, 256); return b.toString('utf16le', 0, Math.max(0, n) * 2); } catch (e) { return ''; } }




let psMainCache = { pid: 0, h: null };
function findPsMain(pid) {
  if (psMainCache.pid === pid && psMainCache.h && nat.IsWindow(psMainCache.h)) return psMainCache.h;
  let found = null;
  try {
    let h = nat.GetTopWindow(null);
    for (let i = 0; h && i < 600 && !found; i++) {
      if (pidOfWindow(h) === pid && nat.IsWindowVisible(h) && !nat.GetWindow(h, 4) && wstr(nat.GetClassNameW, h) === 'Photoshop') found = h;
      h = nat.GetWindow(h, 2);
    }
  } catch (e) {}
  psMainCache = { pid, h: found };
  return found;
}
function classifyFg(fg, pid) {
  let isDlg = false, main = null, desc = '';
  try {
    const owner = nat.GetWindow(fg, 4);
    const cls = wstr(nat.GetClassNameW, fg);
    if (owner) {
      isDlg = true;



      let root = fg;
      for (let i = 0; i < 16; i++) { const o = nat.GetWindow(root, 4); if (!o) break; root = o; }
      main = (wstr(nat.GetClassNameW, root) === 'Photoshop' && nat.addr(root) !== nat.addr(fg)) ? root : findPsMain(pid);
    }
    else if (cls !== 'Photoshop') {

      const r = {}; nat.GetWindowRect(fg, r);
      if (r.r - r.l >= 160 && r.b - r.t >= 100) { isDlg = true; main = findPsMain(pid); }
      else main = findPsMain(pid);
    }
    else main = fg;
    if (isDlg) desc = '[' + cls + ' "' + wstr(nat.GetWindowTextW, fg).slice(0, 24) + '"]';
  } catch (e) {}
  state.fgIsDialog = isDlg && !!main;
  state.psMain = state.fgIsDialog ? main : null;
  state.fgDesc = desc;
}

let lastHandlesDiag = '';
function cardHandles() {
  const m = new Map();
  const wins = ctx.psLayerWindows?.() || ctx.cardWins || {};
  let total = 0, hidden = 0, errs = '';
  for (const id in wins) {
    const w = wins[id]; total++;
    try {
      if (!w || w.isDestroyed()) continue;
      if (!w.isVisible()) { hidden++; continue; }
      m.set(nat.addr(w.getNativeWindowHandle().readBigUInt64LE(0)), w);
    } catch (e) { errs += id + ':' + (e && e.message) + ' '; }
  }





  try {
    const mla = ctx.miniLaunchWins ? ctx.miniLaunchWins() : [];
    for (const w of mla) {
      try {
        if (!w || w.isDestroyed() || !w.isVisible()) continue;
        m.set(nat.addr(w.getNativeWindowHandle().readBigUInt64LE(0)), w);
      } catch (e) { errs += 'ml:' + (e && e.message) + ' '; }
    }
  } catch (e) {}
  lastHandlesDiag = 'total=' + total + ' hidden=' + hidden + ' ok=' + m.size + (errs ? ' err=' + errs.slice(0, 160) : '');
  return m;
}

let insertLogAt = 0, diagArmed = false, diagBudget = 0;

function zsig(main) {
  const out = []; let h = nat.GetTopWindow(null); const cards = cardHandles(); const mainAddr = nat.addr(main);
  for (let i = 0; h && i < 700 && out.length < 40; i++) {
    const a = nat.addr(h); const pid = pidOfWindow(h);
    if (pid === state.fgPid || pid === state.selfPid) {
      const top = (nat.GetWindowLongW(h, -20) & 8) ? '^' : ''; const vis = nat.IsWindowVisible(h) ? '' : '(h)';
      if (a === mainAddr) out.push('MAIN' + top + vis);
      else if (cards.has(a)) out.push('c' + top + vis);
      else if (pid === state.selfPid) out.push('O' + top + vis);
      else out.push('P:' + wstr(nat.GetClassNameW, h).slice(0, 8) + top + vis);
    }
    h = nat.GetWindow(h, 2);
  }
  return out.join(' ');
}

function fgDesc() {
  try { const fg = nat.GetForegroundWindow(); return wstr(nat.GetClassNameW, fg).slice(0, 12) + '(' + pidOfWindow(fg) + ')'; } catch (e) { return '?'; }
}
function insertCardsAboveMain(reason, mainArg) {
  const main = mainArg || state.psMain;
  if (!main || !nat) return;
  try {
    const cards = cardHandles();
    if (!cards.size) { log('弹窗模式落位：没有可见卡牌句柄 ' + lastHandlesDiag); return; }
    const ordered = [];
    let h = nat.GetTopWindow(null);
    for (let i = 0; h && i < 600; i++) { if (cards.has(nat.addr(h))) ordered.push(h); h = nat.GetWindow(h, 2); }
    const diag = diagArmed || diagBudget > 0; diagArmed = false; if (diagBudget > 0) diagBudget--;
    if (diag) log('  落位前(' + reason + '): ' + zsig(main) + ' · fg=' + fgDesc());


    let fails = 0, firstPrev = '';
    for (const ch of ordered) {
      const prev = nat.GetWindow(main, 3);
      const after = (prev && !(nat.GetWindowLongW(prev, -20) & 8)) ? prev : null;
      if (diag && !firstPrev) firstPrev = prev ? (wstr(nat.GetClassNameW, prev) + (nat.IsWindowVisible(prev) ? '' : '(h)') + (after ? '' : ' →HWND_TOP')) : 'null';
      if (!nat.SetWindowPos(ch, after, 0, 0, 0, 0, 0x213)) fails++;
    }
    if (diag) log('  落位后: ' + zsig(main) + ' · 首个prev=' + firstPrev + ' 失败=' + fails);
    const now = Date.now();
    if (now - insertLogAt > 2000) { insertLogAt = now; log('弹窗模式落位 ' + ordered.length + ' 张 · ' + reason); }
  } catch (e) { log('弹窗模式落位异常: ' + (e && e.message)); }
}


function cardsMisplaced(main, psPid) {
  if (!main) return '';
  const cards = cardHandles();
  if (!cards.size) return '';
  const mainAddr = nat.addr(main);
  let seenCard = false, passedMain = false, cardsBelowMain = 0;
  let h = nat.GetTopWindow(null);
  for (let i = 0; h && i < 600; i++) {
    const a = nat.addr(h);
    if (a === mainAddr) passedMain = true;
    else if (cards.has(a)) { if (passedMain) cardsBelowMain++; seenCard = true; }
    else if (!passedMain && seenCard && nat.IsWindowVisible(h) && pidOfWindow(h) === psPid) {
      return 'PS窗夹在卡牌之间: ' + wstr(nat.GetClassNameW, h) + ' "' + wstr(nat.GetWindowTextW, h).slice(0, 20) + '" owner=' + nat.addr(nat.GetWindow(h, 4));
    }
    h = nat.GetWindow(h, 2);
  }
  return cardsBelowMain > 0 ? ('主窗压在 ' + cardsBelowMain + ' 张卡牌之上') : '';
}



let churn = [], churnLogAt = 0;
function noteChurn(reason) {
  const now = Date.now();
  churn.push(now); churn = churn.filter((t) => now - t < 1000);
  if (churn.length >= 4 && now - churnLogAt > 2000) {
    churnLogAt = now; diagArmed = true;
    log('⚠层序反复被打乱 ' + churn.length + '次/秒 · ' + reason + ' · 当前: ' + zsig(own.main || state.psMain));
  }
}
let btnDown = false;
function nativeTick() {
  try {
    const fg = nat.GetForegroundWindow();
    const pid = pidOfWindow(fg);

    const addr = nat.addr(fg);
    const winChanged = addr !== state.fgAddr;
    if (winChanged) {
      state.fgAddr = addr;
      if (pid && isPS(exeName(pid))) classifyFg(fg, pid);
      else { state.fgIsDialog = false; state.psMain = null; state.fgDesc = ''; }
    }
    if (pid && pid !== state.fgPid) onForeground(pid, exeName(pid));
    else if (winChanged) apply('前台窗口变化');
    else if (pendingMode) apply('候选复核');
    ownTick();
    if (!own.active && curMode === 'dialog') fixLayering('弹窗模式层序', state.psMain);

    const down = ((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2) | nat.GetAsyncKeyState(4)) & 0x8000) !== 0;
    if (down && !btnDown) {
      const pt = {}; if (nat.GetCursorPos(pt)) {
        const w = nat.GetAncestor(nat.WindowFromPoint(pt), 2);
        const cp = pidOfWindow(w);
        if (cp) onClick(cp, exeName(cp));


        const cn = cp ? exeName(cp) : '';




        if (cp && cp !== state.selfPid && isPS(cn) && own.active && !own.topmost) fixLayering('点进 PS', own.main);
      }
    }
    btnDown = down;
  } catch (e) { log('原生轮询异常: ' + (e && e.message)); }
}







let own = { active: false, main: null, mainAddr: '', psPid: 0, lastScan: 0, topmost: false };




let ownHoldN = 0;


let ownRecover = 0;
const ownWanted = () => !!(state.enabled && state.dlgOn && nat && ownHoldN === 0);
ctx.ownHold = (on, why) => {
  ownHoldN = Math.max(0, ownHoldN + (on ? 1 : -1));
  if (on && ownHoldN === 1 && own.active) {


    const m = own.main;
    try { ownRelease('PS 重活期间暂不挂靠：' + (why || '')); } catch (e) {}
    try {
      if (m && nat && nat.IsWindow(m)) {
        const bad = cardsMisplaced(m, pidOfWindow(m));
        if (bad) insertCardsAboveMain('PS 重活期间暂不挂靠：' + bad, m);
      }
    } catch (e) {}
  }
  if (!on && ownHoldN === 0) {


    ownRecover = state.enabled ? Date.now() + 1500 : 0;
    log('PS 重活结束，恢复挂靠：' + (why || ''));
  }
};

ctx.returnForeground = () => {
  if (!nat || !own.main || !own.active || ctx.getInputPop?.()) return;
  try { nat.SetForegroundWindow(own.main); nat.BringWindowToTop(own.main); } catch (e) {}
};
function scanPsMain() {
  let h = nat.GetTopWindow(null);
  for (let i = 0; h && i < 700; i++) {
    if (nat.IsWindowVisible(h) && !nat.GetWindow(h, 4) && wstr(nat.GetClassNameW, h) === 'Photoshop') { const pid = pidOfWindow(h); if (isPS(exeName(pid))) return h; }
    h = nat.GetWindow(h, 2);
  }
  return null;
}
function ownerOf(h) { try { return String(nat.GetWindowLongPtrW(h, -8)); } catch (e) { return '?'; } }
function setOwner(h, ownerNum) {
  nat.SetWindowLongPtrW(h, -8, ownerNum);


  nat.SetWindowPos(h, null, 0, 0, 0, 0, 0x4 | 0x13 | 0x20);
}
function ownTick() {
  if (!ownWanted()) { if (own.active) ownRelease('开关关闭'); return; }
  if (own.main && !nat.IsWindow(own.main)) ownRelease('PS 主窗消失');
  if (!own.main) {
    const now = Date.now();
    if (now - own.lastScan < 1000) return;
    own.lastScan = now;
    const m = scanPsMain();
    if (!m) return;
    own.main = m; own.mainAddr = nat.addr(m); own.psPid = pidOfWindow(m); own.active = true; own.topmost = false;
    ownRecover = 0;
    log('挂靠 PS 主窗 ' + own.mainAddr + ' (pid ' + own.psPid + ')');
  }

  const cards = cardHandles();
  let adopted = 0;
  for (const [a, w] of cards) {
    if (a === own.mainAddr) continue;
    const h = nat.as(BigInt(a), 'void*');
    if (ownerOf(h) === own.mainAddr) continue;
    try { w.setAlwaysOnTop(false); } catch (e) {}
    try { setOwner(h, Number(own.mainAddr)); adopted++; } catch (e) { log('收养失败 ' + (e && e.message)); }
  }
  if (adopted) {


    try { fixLayering('收养 ' + adopted + ' 张', own.main); } catch (e) {}


    if (own.topmost) {
      const wins = ctx.psLayerWindows?.() || ctx.cardWins || {};
      setCardBand(wins, true);
      log('收养后重申临时置顶（拉回最前中）');
    }
  }









  if (!own.topmost) fixLayering('层序自纠', own.main);
}
function ownRelease(reason) {
  const wins = ctx.psLayerWindows?.() || ctx.cardWins || {};
  let n = 0, reshown = 0;



  const cfg = ctx.config || {};
  const gathered = !!(ctx.isGathered && ctx.isGathered());
  for (const id in wins) {
    const w = wins[id];
    try {
      if (!w || w.isDestroyed()) continue;
      const want = !gathered && (id === '__sleeve' ? cfg.hubOpen : cfg.cards?.[id]?.open) === true;
      const h = nat.as(w.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
      const owned = ownerOf(h) !== '0';
      if (owned) { setOwner(h, 0); n++; }


      if (want && !w.isVisible()) { try { w.showInactive(); reshown++; } catch (e) {} }
    } catch (e) {}
  }
  log('解除挂靠 ' + n + ' 张 · ' + reason + (reshown ? ' · 亮回被PS最小化藏起的 ' + reshown + ' 张' : ''));
  own = { active: false, main: null, mainAddr: '', psPid: 0, lastScan: 0, topmost: false };
  ownRecover = state.enabled ? Date.now() + 1500 : 0;
  curMode = '';
  apply('解除挂靠');
}

function setCardBand(wins, top) {
  const list = Object.values(wins);
  for (const w of ctx.cardsBackToFront?.(list) || list) {
    try {
      if (w && !w.isDestroyed() && w.isVisible() &&
          (w.isAlwaysOnTop() !== top || ctx.win32IsTopmost(w) !== top))
        w.setAlwaysOnTop(top, 'screen-saver');
    } catch (e) {}
  }
}
function ownOverrideSync() {
  if (!own.active) return;
  const want = !!(state.override && state.fgPid && state.fgPid !== state.selfPid && !isPS(state.fgName));
  if (want === own.topmost) return;
  own.topmost = want;
  const wins = ctx.psLayerWindows?.() || ctx.cardWins || {};
  setCardBand(wins, want);
  log('挂靠中' + (want ? '临时置顶（拉回最前·压过 ' + state.fgName + '）' : '撤临时置顶（override=' + state.override + ' 前台=' + state.fgName + '(' + state.fgPid + ')' + (state.fgPid === state.selfPid ? '=自己' : '') + '）'));
  if (!want) fixLayering('撤临时置顶', own.main);
}
function nativeRetop() {
  try { const fg = nat.GetForegroundWindow(); if (fg && pidOfWindow(fg) !== state.selfPid) nat.SetWindowPos(fg, null, 0, 0, 0, 0, 0x13); } catch (e) {}
}
function retop() {
  nativeRetop();
  clearTimeout(retopTimer);
  retopTimer = setTimeout(nativeRetop, 250);
}

function start() {
  if (state.mode) return;
  if (!loadNative()) {

    state.mode = '';

    if (process.platform === 'darwin') {
      try { ctx.olog('📌 macOS 上「只浮在 PS 之上」用系统原生层序代替（无需开启，卡牌照常跟随 PS 显示）'); } catch (e) {}
      log('macOS：跳过 Win32 前台监测');
      return;
    }
    if (process.platform !== 'win32') { log('非 Windows 平台：跳过原生前台监测'); return; }
    try { ctx.olog('📌 「卡牌只浮在PS之上」没能启动：原生窗口接口不可用（koffi 加载失败）——本功能暂不生效，卡牌保持普通置顶', 'err'); } catch (e) {}
    log('koffi 不可用，不启动前台监测');
    return;
  }
  state.mode = 'native';
  btnDown = false;
  natTimer = setInterval(nativeTick, 100);
  log('原生监测已启动（koffi，100ms）');
}
function stop() {
  if (state.mode === 'native') { if (own.active) ownRelease('监测停止'); clearInterval(natTimer); natTimer = null; clearTimeout(retopTimer); retopTimer = null; log('原生监测已停止'); }
  state.mode = '';
}

function sync() {
  const on = !!(config.ui && config.ui.psOnlyTop);
  state.dlgOn = dialogOn();


  if (on === state.enabled && (on === !!state.mode)) { apply('设置变化', true); return; }
  state.enabled = on;
  if (on) start();
  else { stop(); state.fgPid = 0; state.fgName = ''; state.fgAddr = ''; state.fgIsDialog = false; state.psMain = null; state.override = false; apply('开关关闭', true); }
}

ctx.cardsTopSuppressed = () => suppressed || ownHoldN > 0 || Date.now() < ownRecover || (own.active && !own.topmost);


ctx.win32Owned = () => !!(own.active && !own.topmost) || !!(state.enabled && ownHoldN > 0 && nat);


ctx.cardsBuried = () => !!(state.enabled && decide(state));




function insertMisplacedAboveMain(reason, mainArg) {
  const main = mainArg || state.psMain;
  if (!main || !nat) return 0;
  try {
    const cards = cardHandles();
    if (!cards.size) return 0;
    const mainAddr = nat.addr(main), psPid = pidOfWindow(main);


    let h = nat.GetTopWindow(null), passed = false, lastPs = -1, idx = 0;
    const under = [], abovePs = [];
    for (let i = 0; h && i < 600; i++, idx++) {
      const a = nat.addr(h);
      if (a === mainAddr) passed = true;
      else if (cards.has(a)) { if (passed) under.push(h); else abovePs.push([idx, h]); }
      else if (!passed && nat.IsWindowVisible(h) && pidOfWindow(h) === psPid) lastPs = idx;
      h = nat.GetWindow(h, 2);
    }

    const over = abovePs.filter(([i]) => i < lastPs).map(([, w]) => w);
    if (!passed || (!over.length && !under.length)) return 0;


    const firstInside = abovePs.find(([i]) => i > lastPs)?.[1] || main;
    let moved = 0;
    function insertBefore(boundary, windows) {
      for (const ch of windows) {
        const prev = nat.GetWindow(boundary, 3);
        if (prev && nat.addr(ch) === nat.addr(prev)) continue;
        const after = (prev && !(nat.GetWindowLongW(prev, -20) & 8)) ? prev : null;
        if (nat.SetWindowPos(ch, after, 0, 0, 0, 0, 0x213)) moved++;
      }
    }
    insertBefore(firstInside, over);
    insertBefore(main, under);
    const now = Date.now();
    if (now - insertLogAt > 2000) { insertLogAt = now; log('层序纠正 ' + moved + ' 张（压在主窗下 ' + under.length + ' / 压在 PS 窗上 ' + over.length + '）· ' + reason); }
    return moved;
  } catch (e) { log('层序纠正异常: ' + (e && e.message)); return 0; }
}



let lastFullFix = 0;
function fixLayering(reason, mainArg) {
  const main = mainArg || own.main || state.psMain;
  if (!main || !nat) return 0;
  const bad = cardsMisplaced(main, pidOfWindow(main) || state.psPid || state.fgPid);
  if (!bad) return 0;
  noteChurn(bad);
  let n = 0;
  try { n = insertMisplacedAboveMain((reason || '层序纠正') + '：' + bad, main); } catch (e) {}
  if (n) return n;
  const now = Date.now();
  if (now - lastFullFix < 700) { log('层序纠正：精确修不动，整组重排节流中 · ' + bad); return 0; }
  lastFullFix = now;
  try { insertCardsAboveMain((reason || '层序纠正') + '：' + bad, main); return 1; } catch (e) { return 0; }
}



ctx.fgwatchLayerFix = (why) => {
  try {
    if (!own.active || own.topmost) return;
    fixLayering(why || '抬卡后压回', own.main);
  } catch (e) {}
};






ctx.win32RaiseAmongCards = (win) => {
  try {
    if (!win || win.isDestroyed() || !loadNative()) return false;
    const cards = cardHandles();
    const selfH = nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
    const self = nat.addr(win.getNativeWindowHandle().readBigUInt64LE(0));
    if (!cards.has(self)) return false;
    const others = new Map(cards); others.delete(self);
    if (!others.size) return true;

    let h = nat.GetTopWindow(null), topOther = null;
    const above = [];
    for (let i = 0; h && i < 700; i++) {
      const a = nat.addr(h);
      if (a === self) break;
      if (others.has(a)) { if (!topOther) topOther = h; above.push(h); }
      h = nat.GetWindow(h, 2);
    }
    if (!topOther) return true;

    const prev = nat.GetWindow(topOther, 3);
    if (prev && !(nat.GetWindowLongW(prev, -20) & 8)) {
      return !!nat.SetWindowPos(selfH, prev, 0, 0, 0, 0, 0x213);
    }


    let anchor = selfH, okAll = true;
    for (const ch of above) { if (!nat.SetWindowPos(ch, anchor, 0, 0, 0, 0, 0x213)) okAll = false; anchor = ch; }
    return okAll;
  } catch (e) { return false; }
};

ctx.win32IsCard = (win) => {
  try { const wins = ctx.psLayerWindows?.() || ctx.cardWins || {}; for (const id in wins) if (wins[id] === win) return true; } catch (e) {}

  try { if (win && win._miniLaunchOf) return true; } catch (e) {}
  return false;
};
ctx.fgwatchSync = sync;
ctx.fgwatchStop = stop;


ctx.fgwatchOverride = () => {
  if (!state.enabled) return;
  state.override = true;
  apply('拉回最前', true);
  if (own.active) { ownOverrideSync(); if (!own.topmost) log('拉回最前：挂靠中且前台是 PS，弹窗/面板赢，不置顶 ' + state.fgDesc); }
  else if (curMode === 'dialog') log('拉回最前被弹窗模式让位 ' + state.fgDesc);
};
ctx.fgwatchDecide = decide;
ctx.fgwatchDecideMode = decideMode;

ctx.win32 = () => loadNative();
ctx.win32PidOf = (h) => (nat ? pidOfWindow(h) : 0);




ctx.win32RaiseTop = (win) => {
  try {
    if (!win || win.isDestroyed() || !loadNative()) return false;
    return !!nat.SetWindowPos(nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*'), null, 0, 0, 0, 0, 0x213);
  } catch (e) { return false; }
};





ctx.win32HideKeepContent = (win) => {
  try {
    if (!win || win.isDestroyed()) return false;
    if (loadNative()) { nat.ShowWindow(nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*'), 0); return true; }
  } catch (e) {}
  try { if (win && !win.isDestroyed()) win.hide(); } catch (e) {}
  return false;
};


ctx.win32PlaceBelow = (win, anchor) => {
  try {
    if (!win || win.isDestroyed() || !anchor || anchor.isDestroyed() || !loadNative()) return false;
    const h = nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
    const a = nat.as(anchor.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
    return !!nat.SetWindowPos(h, a, 0, 0, 0, 0, 0x213);
  } catch (e) { return false; }
};

ctx.win32IsTopmost = (win) => {
  try {
    if (!loadNative()) return null;
    const h = nat.as(win.getNativeWindowHandle().readBigUInt64LE(0), 'void*');
    return (nat.GetWindowLongW(h, -20) & 8) !== 0;
  } catch (e) { return null; }
};


ctx.win32ZRank = (wins) => {
  const rank = new Map();
  try {
    if (!loadNative()) return rank;
    const byAddr = new Map();
    for (const w of wins || []) { try { if (w && !w.isDestroyed()) byAddr.set(nat.addr(w.getNativeWindowHandle().readBigUInt64LE(0)), w); } catch (e) {} }
    let h = nat.GetTopWindow(null);
    for (let i = 0; h && i < 3000 && rank.size < byAddr.size; i++) {
      const w = byAddr.get(nat.addr(h));
      if (w) rank.set(w, rank.size);
      h = nat.GetWindow(h, 2);
    }
  } catch (e) {}
  return rank;
};
ctx.fgwatchState = () => Object.assign({ suppressed, curMode, owned: own.active, ownMain: own.mainAddr || null, ownTopmost: own.topmost }, state, { psMain: state.psMain ? nat.addr(state.psMain) : null });
try { require('electron').ipcMain.handle('fgwatch-state', () => ctx.fgwatchState()); } catch (e) {}

if (app && app.whenReady) {
  app.whenReady().then(() => setTimeout(sync, 1500));
  app.on('before-quit', stop);
}
module.exports = { decide, decideMode };
