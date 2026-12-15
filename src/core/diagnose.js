






const { app, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const ctx = require('./ctx');

const outDir = () => path.join(app.getPath('documents'), '橙子', '诊断');




function redact(s) {
  let t = String(s == null ? '' : s);
  t = t.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-***');
  t = t.replace(/\b(?:pk|rk)-[A-Za-z0-9_-]{8,}/g, '**-***');
  t = t.replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1***');
  t = t.replace(
    /("?(?:api[_-]?key|apikey|access[_-]?key|secret[_-]?key|secret|token|password|passwd|authorization)"?\s*[:=]\s*"?)([A-Za-z0-9._\-/+=]{6,})/gi,
    '$1***'
  );

  t = t.replace(/([?&](?:key|token|api_key|apikey)=)([^&\s]{6,})/gi, '$1***');
  return t;
}


const pad = (n) => (n < 10 ? '0' + n : String(n));
function stamp(d) {
  d = d || new Date();
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

function uptimeText() {
  const sec = Math.max(0, Math.round(process.uptime()));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ' 小时 ' : '') + (h || m ? m + ' 分 ' : '') + s + ' 秒';
}

function sysBlock() {
  const L = [];
  let ver = '?';
  try { ver = process.getSystemVersion ? process.getSystemVersion() : os.release(); } catch (e) {}
  L.push('系统：Windows ' + ver + ' (' + os.arch() + ')');
  let cpus = [];
  try { cpus = os.cpus() || []; } catch (e) {}
  L.push('CPU：' + (cpus.length || '?') + ' 核 · ' + (cpus[0] ? String(cpus[0].model || '').trim() : '?'));
  const gb = (n) => (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  L.push('内存：总共 ' + gb(os.totalmem()) + ' · 当前可用 ' + gb(os.freemem()));

  L.push('');
  L.push('【屏幕】');
  try {
    const dis = screen.getAllDisplays() || [];
    dis.forEach((d, i) => {
      const wa = d.workArea || {};
      L.push('  ' + (i + 1) + '. ' + d.size.width + '×' + d.size.height + ' @' + Math.round((d.scaleFactor || 1) * 100) + '%'
        + '  位置(' + d.bounds.x + ',' + d.bounds.y + ')  工作区 ' + wa.width + '×' + wa.height
        + (d.internal ? '  内置屏' : ''));
    });
    if (!dis.length) L.push('  （读不到）');
  } catch (e) { L.push('  （读不到：' + (e && e.message) + '）'); }
  return L;
}

function procBlock() {
  const L = [];
  L.push('【进程】');
  const gb = (n) => (n / 1024 / 1024).toFixed(0) + ' MB';
  try {
    const m = process.memoryUsage();
    L.push('  主进程：常驻 ' + gb(m.rss) + ' · 堆 ' + gb(m.heapUsed) + '/' + gb(m.heapTotal));
  } catch (e) {}
  try {
    const metrics = app.getAppMetrics ? app.getAppMetrics() : [];
    if (metrics && metrics.length) {
      const NAME = { Browser: '浏览器进程', Tab: '渲染进程', GPU: '显卡进程', Utility: '工具进程', Zygote: '预加载进程' };
      const mb = (kb) => (Math.round((kb || 0) / 1024 * 10) / 10) + ' MB';
      const byType = {};
      metrics.forEach((x) => {
        const t = x.type || 'other';
        byType[t] = byType[t] || { n: 0, mem: 0, cpu: 0 };
        byType[t].n++;
        byType[t].mem += (x.memory && x.memory.workingSetSize) || 0;
        byType[t].cpu += (x.cpu && x.cpu.percentCPUUsage) || 0;
      });
      Object.keys(byType).forEach((t) => {
        const b = byType[t];
        L.push('  ' + (NAME[t] || t) + ' × ' + b.n + '：工作集 ' + mb(b.mem) + ' · CPU ' + b.cpu.toFixed(1) + '%');
      });
      let total = 0;
      metrics.forEach((x) => { total += (x.memory && x.memory.workingSetSize) || 0; });
      L.push('  合计：' + mb(total));
    }
  } catch (e) {}
  return L;
}

function cardBlock() {
  const L = [];
  L.push('【卡牌】');
  const wins = ctx.cardWins || {};
  const rows = [];
  Object.keys(wins).forEach((id) => {
    const w = wins[id];
    if (!w || w.isDestroyed()) return;
    try {
      const b = w.getBounds();
      const z = (w._rz && w._rz.zoom) || 1;
      rows.push('  ' + id + '  ' + b.width + '×' + b.height + ' @(' + b.x + ',' + b.y + ')'
        + '  缩放 ' + (Math.round(z * 100) / 100)
        + (w.isVisible() ? '' : '  已隐藏')
        + (w._miniAt ? '  缩小态' : '')
        + (w._authSize ? '' : '  ⚠无权威尺寸'));
    } catch (e) {}
  });
  if (rows.length) L.push.apply(L, rows); else L.push('  （没有打开的卡）');
  try {
    const cfg = ctx.config || {};
    L.push('  控制台：' + (cfg.hubOpen ? '开' : '关') + ' · 尺寸 ' + ((cfg.hubSize || []).join('×') || '?'));
  } catch (e) {}
  return L;
}


function configBlock() {
  const L = [];
  const c = ctx.config || {};
  const ui = c.ui || {};
  const gen = c.gen || {};
  const perf = c.perf || {};
  const pick = (o, k) => (o && o[k] !== undefined ? o[k] : '-');
  L.push('【配置摘要】');
  L.push('  外观：主题 ' + pick(ui, 'theme') + ' · 样式 ' + pick(ui, 'style') + ' · 主题色 ' + pick(ui, 'accent') + ' · 卡牌大小 ' + pick(ui, 'cardScale') + '%');
  L.push('  显示：' + ['侧边栏文字','卡牌标题文字','功能注释'].map((name,i) => name + (ui[['sideLabels','cardTitles','featureNotes'][i]] === false ? '关' : '开')).join(' · ') + ' · 玻璃浓度 ' + pick(ui, 'tint') + ' · 模糊 ' + pick(ui, 'blur'));
  L.push('  性能：流畅优先 ' + (perf.lite ? '开' : '关') + ' · 弹窗保留 ' + pick(ui, 'popupKeep') + ' 秒');
  L.push('  生图：批处理 ' + (gen.batchAll === '1' ? '开' : '关') + ' · 自动回传 ' + (gen.autoReturn === false ? '关' : '开')
    + ' · 无选区跑全图 ' + (gen.noSelFull ? '开' : '关') + ' · 自动对齐 ' + (gen.autoAlignOn ? '开' : '关')
    + ' · 整体校准 ' + (gen.autoCalOn ? '开' : '关'));
  L.push('  上传分辨率 ' + pick(gen, 'uploadEdge') + ' · 预拉伸 ' + (gen.preStretch ? '开' : '关') + ' · 对齐上限 ' + pick(gen, 'alignLimit') + '%');
  L.push('  卡牌缩放 ' + (Math.round((ctx.cardScaleNow ? ctx.cardScaleNow() : 1) * 1000) / 1000));
  return L;
}

function bridgeBlock() {
  const L = [];
  L.push('【PS 桥接】');
  let v = 0;
  try { v = ctx.bridgeVer ? ctx.bridgeVer() : 0; } catch (e) {}
  L.push('  状态：' + (v > 0 ? '在线' : '离线') + (v > 0 ? ' · 桥接件版本 ' + v : ''));
  return L;
}


function tailLog(maxLines, maxBytes) {
  const p = ctx.glassLogPath ? ctx.glassLogPath() : null;
  if (!p) return ['（拿不到日志路径）'];
  let buf;
  try {
    const st = fs.statSync(p);
    const size = Math.min(st.size, maxBytes || 400 * 1024);
    const fd = fs.openSync(p, 'r');
    try {
      buf = Buffer.alloc(size);
      fs.readSync(fd, buf, 0, size, Math.max(0, st.size - size));
    } finally { try { fs.closeSync(fd); } catch (e) {} }
  } catch (e) { return ['（读不到日志：' + (e && e.message) + '）']; }
  let text = buf.toString('utf8');

  const nl = text.indexOf('\n');
  if (nl >= 0) text = text.slice(nl + 1);
  const lines = text.split('\n');
  const keep = lines.slice(Math.max(0, lines.length - (maxLines || 900)));
  return keep;
}


function problemLines(lines) {
  const re = /\[lag\]|\[uncaught\]|\[unhandled\]|\[error|⚠|失败|异常|超时|崩溃|Error:|ERR_/;
  const hit = [];
  for (const l of lines) if (re.test(l)) hit.push(l);
  return hit.slice(-80);
}

function build(reason) {
  const now = new Date();
  const L = [];
  L.push('来福诊断报告');
  L.push('生成时间：' + now.toLocaleString('zh-CN'));
  let ver = '?';
  try { ver = app.getVersion(); } catch (e) {}
  L.push('软件版本：' + ver + ' · 开发版' + ' · 已运行 ' + uptimeText());
  if (reason) L.push('生成原因：' + reason);
  L.push('Electron ' + (process.versions.electron || '?') + ' · Chromium ' + (process.versions.chrome || '?') + ' · Node ' + (process.versions.node || '?'));
  L.push('');
  L.push.apply(L, sysBlock());
  L.push('');
  L.push.apply(L, procBlock());
  L.push('');
  L.push.apply(L, cardBlock());
  L.push('');
  L.push.apply(L, configBlock());
  L.push('');
  L.push.apply(L, bridgeBlock());
  L.push('');

  const tail = tailLog();
  const probs = problemLines(tail);
  L.push('【异常记录】最近 ' + tail.length + ' 行日志里有 ' + probs.length + ' 条可疑记录');
  if (probs.length) L.push.apply(L, probs.map((x) => '  ' + x));
  else L.push('  （没有卡顿/报错记录）');
  L.push('');
  L.push('【最近日志】最后 ' + tail.length + ' 行');
  L.push('----------------------------------------');
  L.push.apply(L, tail);
  L.push('----------------------------------------');
  L.push('报告结束');
  return redact(L.join('\n'));
}

function writeReport(reason, auto) {
  const dir = outDir();
  fs.mkdirSync(dir, { recursive: true });
  const name = '来福诊断_' + stamp() + (auto ? '_自动' : '') + '.txt';
  const file = path.join(dir, name);
  const text = build(reason);
  fs.writeFileSync(file, text, 'utf8');
  return { ok: true, path: file, size: text.length };
}


ipcMain.handle('diag-run', (_e, p) => {
  try {
    const r = writeReport((p && p.reason) || '', false);
    try { ctx.dlog('[diag] 已生成 ' + r.path + '（' + r.size + ' 字符）'); } catch (e) {}
    return r;
  } catch (e) {
    try { ctx.dlog('[diag] 生成失败: ' + (e && e.message)); } catch (e2) {}
    return { ok: false, error: '生成失败：' + ((e && e.message) || e) };
  }
});

ipcMain.handle('diag-open-folder', async () => {
  try {
    const dir = outDir();
    fs.mkdirSync(dir, { recursive: true });
    const err = await shell.openPath(dir);
    return { ok: !err, error: err || '' };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});



let lastAuto = 0;
ctx.diagAuto = (reason) => {
  const now = Date.now();
  if (now - lastAuto < 10 * 60 * 1000) return null;
  lastAuto = now;
  try {
    const r = writeReport(reason || '自动', true);
    try { ctx.dlog('[diag] 自动留档 ' + r.path); } catch (e) {}
    return r;
  } catch (e) { return null; }
};

ctx.diagDir = outDir;
