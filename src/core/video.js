







const { BrowserWindow, ipcMain, screen, dialog, app, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const volc = require('./volc');

const PAD = 12;
const IDLE_DESTROY_MS = 30000;
const log = (m) => { try { ctx.dlog('[video] ' + m); } catch (e) {} };
const olog = (m, lv) => { try { ctx.olog(m, lv); } catch (e) {} };
const uniq = () => Date.now() + '_' + Math.random().toString(36).slice(2, 8);
const fileUrl = (p) => (p ? 'file:///' + String(p).replace(/\\/g, '/') : null);
const taskOf = (id) => ((ctx.getGenTasks && ctx.getGenTasks()) || []).find((t) => t.id === id) || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


function videoModelOf(payload) {
  const rv = ctx.resolveGen ? ctx.resolveGen(payload || {}) : null;
  return rv && rv.mconf && rv.mconf.video ? rv : null;
}
const isVideoPayload = (payload) => !!videoModelOf(payload);


function aspectFor(mc, eff, sel) {
  const sw = sel ? sel.right - sel.left : 0, sh = sel ? sel.bottom - sel.top : 0;
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(eff || ''));
  const v = m ? Number(m[1]) / Number(m[2]) : (sw > 0 && sh > 0 ? sw / sh : 1);
  if (mc.aspects.length === 1) return mc.aspects[0];
  if (mc.aspects.includes('landscape')) return v >= 1 ? 'landscape' : 'portrait';
  return ctx.nearestOfRatios ? ctx.nearestOfRatios(v >= 1 ? (v + ':1') : ('1:' + (1 / v)), mc.aspects) : mc.aspects[0];
}

function costText(rv, res, secs) {
  const mc = rv.mconf, per = mc.prices && mc.prices[res];
  if (per == null) return '';
  if (per === 0) return '现价免费' + (mc.list && mc.list[res] != null ? '（原价 ¥' + mc.list[res] + '/秒）' : '');
  const tot = per * secs;
  return rv.meta.currency === '积分' ? '约 ' + tot + ' 积分 ≈¥' + (tot / 20000).toFixed(2) : '约 ' + rv.meta.currency + (Math.round(tot * 100) / 100);
}
const errOf = (j, resp) => {
  const e = j && (j.error && (j.error.message || j.error.type || (typeof j.error === 'string' ? j.error : '')) || j.msg || j.message);
  return 'HTTP ' + (resp ? resp.status : '?') + (e ? ' — ' + String(e).slice(0, 200) : '');
};
async function getJson(url, opts, tmo) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), tmo || 30000);
  try {
    const resp = await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
    let j = null; try { j = await resp.json(); } catch (e) {}
    return { resp, j };
  } finally { clearTimeout(timer); }
}




function videoWaitSec() {
  const genTmo = Number(ctx.config.gen && ctx.config.gen.genTimeout);
  return Math.max(20 * 60, genTmo > 0 ? genTmo : 30 * 60);
}
async function submitAndWait(rv, job, onTick, isDead) {
  const H = { 'Content-Type': 'application/json; charset=utf-8', Authorization: 'Bearer ' + rv.key };
  const waitSec = videoWaitSec();
  const deadline = Date.now() + waitSec * 1000;
  const api = rv.mconf.api;
  let id = null, interval = 5000;
  if (api === 'agnes-video') {

    const body = { model: rv.model, prompt: job.prompt, mode: 'keyframe', seconds: String(job.secs), size: job.res, aspect_ratio: job.aspect, first_frame: job.image };
    const { resp, j } = await getJson(rv.base + '/v1/videos', { method: 'POST', headers: H, body: Buffer.from(JSON.stringify(body), 'utf8') }, 60000);
    id = j && (j.video_id || j.id);
    if (!resp.ok || !id) return { ok: false, error: errOf(j, resp) };
    interval = 8000;
  } else if (api === 'volc-video') {


    const content = [];
    if (job.prompt) content.push({ type: 'text', text: job.prompt });
    content.push({ type: 'image_url', image_url: { url: job.image }, role: 'first_frame' });
    const body = { model: rv.model, content, resolution: job.res, ratio: 'adaptive', duration: job.secs, watermark: false };
    const { resp, j } = await getJson(rv.base + volc.BASE_V3 + '/contents/generations/tasks', { method: 'POST', headers: H, body: Buffer.from(JSON.stringify(body), 'utf8') }, 60000);
    id = j && j.id;
    if (!resp.ok || !id) { const ve = volc.volcErr(j, resp.status); return { ok: false, error: ve.text, blocked: ve.blocked }; }
  } else {
    const body = { model: rv.model, prompt: job.prompt, aspectRatio: job.aspect, resolution: job.res, duration: job.secs, replyType: 'async', images: [job.image] };
    const { resp, j } = await getJson(rv.base + '/v1/api/generate', { method: 'POST', headers: H, body: Buffer.from(JSON.stringify(body), 'utf8') }, 60000);
    id = j && j.id;
    if (!resp.ok || !id) return { ok: false, error: errOf(j, resp) };
  }
  log('提交 ' + rv.model + ' id=' + id);
  let fails = 0;
  for (;;) {
    await sleep(interval);
    if (isDead && isDead()) return { ok: false, error: '已从进度卡移除', removed: true };
    if (Date.now() > deadline) return { ok: false, error: '等了 ' + Math.round(waitSec / 60) + ' 分钟还没生成完（任务 ' + id + '）——视频排队慢，可到生图设置把「生成超时」调长' };
    let st = null;
    try {
      const url = api === 'agnes-video'
        ? rv.base + '/agnesapi?video_id=' + encodeURIComponent(id) + '&model_name=' + encodeURIComponent(rv.model)
        : api === 'volc-video'
          ? rv.base + volc.BASE_V3 + '/contents/generations/tasks/' + encodeURIComponent(id)
          : rv.base + '/v1/api/result?id=' + encodeURIComponent(id);
      const { resp, j } = await getJson(url, { headers: H }, 20000);
      if (resp.status === 429) { interval = Math.min(30000, interval + 4000); continue; }
      if (!resp.ok || !j || typeof j !== 'object') throw new Error('HTTP ' + resp.status);
      st = j; fails = 0;
    } catch (e) {
      if (++fails >= 6) return { ok: false, error: '查询生成结果连续失败（任务 ' + id + '）' };
      continue;
    }
    const status = String(st.status || '').toLowerCase();
    if (onTick) onTick(status, st.progress);
    if (api === 'agnes-video') {
      if (status === 'completed') return st.url ? { ok: true, url: st.url } : { ok: false, error: '没有返回视频地址' };
      if (status === 'failed' || status === 'cancelled' || status === 'canceled') {
        const er = (st.error && (st.error.message || st.error)) || '生成失败';
        return { ok: false, error: String(er), blocked: /审核|违规|安全|sensitive|moderation|policy/i.test(String(er)) };
      }
    } else if (api === 'volc-video') {

      if (status === 'succeeded') { const u = st.content && st.content.video_url; return u ? { ok: true, url: u } : { ok: false, error: '没有返回视频地址' }; }
      if (status === 'failed') { const ve = volc.volcErr({ error: st.error }, 200); return { ok: false, error: st.error ? ve.text : '生成失败', blocked: ve.blocked }; }
      if (status === 'expired') return { ok: false, error: '火山任务超时被终止（任务 ' + id + '）' };
      if (status === 'cancelled') return { ok: false, error: '火山任务被取消（任务 ' + id + '）' };
    } else {
      if (status === 'succeeded') { const u = st.results && st.results[0] && st.results[0].url; return u ? { ok: true, url: u } : { ok: false, error: '没有返回视频地址' }; }
      if (status === 'violation') return { ok: false, error: '渠道判定违规（' + (st.error || '') + '），这次不扣费，建议改提示词或换图', blocked: true };
      if (status === 'failed') return { ok: false, error: '生成失败: ' + (st.error || '未知') };
    }
  }
}

let running = 0;
async function run(payload) {
  const config = ctx.config;
  const rv = videoModelOf(payload);
  if (!rv) return { ok: false, error: '不是视频模型' };
  const mc = rv.mconf;
  const fail0 = (msg) => { olog('🎬 视频没有开始：' + msg, 'err'); return { ok: false, error: msg, done: 0, fail: 0, total: 1 }; };
  if (!rv.base || !rv.key) return fail0('请先在生图模式卡设置里填「' + rv.meta.label + '」渠道的 Key');
  const kerr = ctx.keyIssue && ctx.keyIssue(rv.key, rv.meta.label);
  if (kerr) return fail0(kerr);

  const res = mc.sizes.includes(payload.size) ? payload.size : (mc.sizes.includes(config.gen.videoRes) ? config.gen.videoRes : mc.def);
  const hi = Math.min(mc.secs[1], (mc.secsMax && mc.secsMax[res]) || Infinity);
  const secs = Math.max(mc.secs[0], Math.min(hi, Math.round(Number(payload.secs != null ? payload.secs : config.gen.videoSecs) || 5)));
  const prompt = ctx.applyPromptControls ? ctx.applyPromptControls(payload.prompt, { fromCard: payload.fromCard }) : payload.prompt;
  if (ctx.warnIfBridgeDown) ctx.warnIfBridgeDown('视频');

  let cap = null;
  try { cap = await ctx.sendToPSAwait({ action: 'captureInput', params: { antiMode: 0, fullIfNoSel: !!config.gen.noSelFull } }, 30000); } catch (e) { cap = { ok: false, error: (e && e.message) || String(e) }; }
  const ps = cap && cap.ok && cap.result;
  if (!ps) return fail0('读取选区失败：' + ((cap && cap.error) || '采集无返回'));
  if (!ps.selection) return fail0('没有选区——请先在 PS 里框选要生成视频的区域');
  if (!ps.image) return fail0('选区截图失败' + (ps.note ? '：' + ps.note : ''));
  const dir = ctx.genDir();
  fs.mkdirSync(dir, { recursive: true });
  const inputFile = path.join(dir, 'input_' + uniq() + '.jpg');
  try { fs.writeFileSync(inputFile, Buffer.from(ps.image, 'base64')); } catch (e) {}
  const eff = ctx.effRatio ? ctx.effRatio(payload.ratio || config.gen.ratio || 'Auto', ps.selection, !!ps.fullMode) : (payload.ratio || 'Auto');
  const aspect = aspectFor(mc, eff, ps.selection);
  const name = String(mc.name || rv.model).replace(/\s*视频$/, '');
  const batchId = ctx.genBatchId();
  const t = ctx.genTaskAdd({
    batchId, prompt, kind: 'video', tag: '[视频] ' + name + ' · ' + secs + '秒 · ' + res, noPlace: true,

    provider: rv.prov || '', model: rv.model || '', size: res || '', ratio: aspect || '',
    inputFile: fs.existsSync(inputFile) ? inputFile : null, docId: ps.docId != null ? ps.docId : null, selection: ps.selection,
    video: { prov: rv.prov, model: rv.model, secs, res, aspect },
  });
  const cost = costText(rv, res, secs);
  olog('🎬 视频开始 [' + rv.meta.label + ' / ' + name + '] ' + secs + '秒 · ' + res + ' · 画幅 ' + aspect + (cost ? ' · ' + cost : '')
    + ((mc.api === 'agnes-video' || mc.api === 'volc-video') ? ' · 首帧=选区原图' : ' · 选区原图当参考（结果可能重新构图）')
    + ' · 最多等 ' + Math.round(videoWaitSec() / 60) + ' 分钟');
  running++;
  let vOk = false;
  let lastStatus = '', lastStep = -1;
  const t0 = Date.now();
  const isDead = () => !((ctx.getGenTasks && ctx.getGenTasks()) || []).includes(t);
  let r;
  try {
    r = await submitAndWait(rv, { prompt, secs, res, aspect, image: 'data:' + (ps.mime || 'image/jpeg') + ';base64,' + ps.image }, (status, progress) => {

      const p = Number(progress);
      const step = Number.isFinite(p) ? Math.floor(p / 25) : -1;
      if (status !== lastStatus) {
        lastStatus = status;
        if (/queued|pending/.test(status)) olog('🎬 排队中…');
        else if (/running|in_progress/.test(status)) olog('🎬 生成中' + (Number.isFinite(p) ? ' ' + p + '%' : '') + '…');
      } else if (step > lastStep && step > 0 && step < 4 && /running|in_progress/.test(status)) olog('🎬 生成中 ' + p + '%');
      if (step > lastStep) lastStep = step;
    }, isDead);
  } catch (e) { r = { ok: false, error: (e && e.message) || String(e) }; }
  const secsUsed = Math.round((Date.now() - t0) / 1000);
  try {
    if (r && r.removed) { olog('🗑 视频已从进度卡移除，结果不再保留'); return { ok: false, error: r.error, done: 0, fail: 1, total: 1 }; }
    if (!r || !r.ok) {
      const msg = (ctx.humanizeErr ? ctx.humanizeErr((r && r.error) || '生成失败') : (r && r.error)) || '生成失败';
      ctx.genTaskUpdate(t, { status: r && r.blocked ? 'blocked' : 'error', error: msg });
      olog('✗ 视频' + (r && r.blocked ? '被拦截' : '失败') + '：' + String((r && r.error) || '').slice(0, 160), 'err');
      return { ok: false, error: msg, done: 0, fail: 1, total: 1 };
    }

    const vfile = path.join(dir, 'gen_video_' + uniq() + '.mp4');
    const ctrl = new AbortController();
    const dlTimer = setTimeout(() => ctrl.abort(), 180000);
    try {
      const resp = await fetch(r.url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error('下载视频失败 HTTP ' + resp.status);
      await fs.promises.writeFile(vfile, Buffer.from(await resp.arrayBuffer()));
    } catch (e) {
      const msg = (e && e.name === 'AbortError') ? '下载视频超时' : ((e && e.message) || String(e));
      ctx.genTaskUpdate(t, { status: 'error', error: msg + '（视频地址：' + r.url + '）' });
      olog('✗ 视频生成好了但下载失败：' + msg, 'err');
      return { ok: false, error: msg, done: 0, fail: 1, total: 1 };
    } finally { clearTimeout(dlTimer); }

    t.file = vfile;
    ctx.genTaskUpdate(t, { status: 'done' });
    olog('✓ 视频完成（用时 ' + secsUsed + ' 秒）——点进度卡上的视频标识：拖进度条截帧贴回 / 导出', 'ok');
    vOk = true;
    firstFrame(t, vfile).catch((e) => log('取第一帧异常 ' + ((e && e.message) || e)));
    return { ok: true, done: 1, fail: 0, total: 1 };
  } finally {
    running--;

    try { ctx.broadcast('billing', { provider: rv.prov, cost: null, currency: rv.meta.currency, done: vOk ? 1 : 0, fail: vOk ? 0 : 1 }); } catch (e) {}
  }
}
async function firstFrame(t, vfile) {
  const base = vfile.replace(/\.mp4$/i, '');
  const fr = ctx.imgwork && ctx.imgwork.videoFrame ? await ctx.imgwork.videoFrame(vfile, 0, base + '.jpg') : { error: '图片工坊未就绪' };
  if (!fr || !fr.file) { log('取第一帧失败：' + ((fr && fr.error) || '')); return; }
  let thumb = null;
  try {
    const im = nativeImage.createFromPath(fr.file);
    if (!im.isEmpty()) {
      const w = Math.min(256, im.getSize().width);
      thumb = base + '.thumb.jpg';
      fs.writeFileSync(thumb, (im.getSize().width > w ? im.resize({ width: w, quality: 'good' }) : im).toJPEG(82));
    }
  } catch (e) { thumb = null; }
  t.video = Object.assign({}, t.video, { w: fr.w, h: fr.h, dur: fr.dur });
  ctx.genTaskUpdate(t, { thumb, mid: fr.file });
  log('第一帧 ' + fr.w + 'x' + fr.h + ' 时长 ' + (fr.dur || 0).toFixed(2) + 's');
}


let win = null, idleTimer = null, topTimer = null, clickTimer = null, lastDown = true, curId = null, dialogOpen = false;
function raise() {
  try {
    if (!win || win.isDestroyed() || !win.isVisible() || dialogOpen) return;
    if (!(ctx.win32RaiseTop && ctx.win32RaiseTop(win))) win.moveTop();
  } catch (e) {}
}
const prevOnTop = ctx.viewerOnTop;
ctx.viewerOnTop = () => { if (prevOnTop) prevOnTop(); raise(); };

function dimsOf(t) {
  const v = t.video || {};
  if (v.w && v.h) return { width: v.w, height: v.h };
  try { if (t.mid) return nativeImage.createFromPath(t.mid).getSize(); } catch (e) {}
  return { width: 16, height: 9 };
}

function boundsFor(t) {
  const pw = ctx.cardWins && ctx.cardWins.progress;
  const ref = (pw && !pw.isDestroyed() && pw.isVisible()) ? pw.getBounds() : null;
  const pt = ref ? { x: Math.round(ref.x + ref.width / 2), y: Math.round(ref.y + ref.height / 2) } : screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(pt).workArea;
  const sz = dimsOf(t);
  const ar = (sz.width && sz.height) ? sz.width / sz.height : 16 / 9;
  const gap = 8;
  const right = ref ? (wa.x + wa.width) - (ref.x + ref.width) - gap : wa.width;
  const left = ref ? ref.x - wa.x - gap : 0;
  const side = right >= left ? 'right' : 'left';
  const availW = Math.max(right, left) - PAD * 2;
  let ih = Math.min(wa.height - 24 - PAD * 2, 860);
  let iw = ih * ar;
  if (iw > availW && availW >= 320) { iw = availW; ih = iw / ar; }
  if (iw > wa.width * 0.8 - PAD * 2) { iw = wa.width * 0.8 - PAD * 2; ih = iw / ar; }

  const W = Math.round(Math.max(iw, 320) + PAD * 2), H = Math.round(ih + PAD * 2);
  let x;
  if (!ref || availW < 320) x = wa.x + Math.round((wa.width - W) / 2);
  else x = side === 'right' ? ref.x + ref.width + gap : ref.x - gap - W;
  const cy = ref ? ref.y + ref.height / 2 : wa.y + wa.height / 2;
  const y = Math.max(wa.y, Math.min(Math.round(cy - H / 2), wa.y + wa.height - H));
  return { x: Math.max(wa.x, Math.min(x, wa.x + wa.width - W)), y, width: W, height: H };
}
const sameBounds = (a, b) => a && b && a.x === b.x && a.y === b.y;
function ensureWin(b) {

  if (win && !win.isDestroyed() && !sameBounds(win.getBounds(), b)) destroy('换位置');
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow(ctx.glassWinOpts(ctx.popupOpts('video', b)));
  if (ctx.popupWatch) ctx.popupWatch('video', win);
  if (ctx.popupCancel) ctx.popupCancel('video');
  win._isVideo = true;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.on('closed', () => { win = null; });
  win._queue = [];
  win.webContents.on('did-finish-load', () => {
    win._ready = true;
    const q = win._queue; win._queue = [];
    for (const [ch, p] of q) { try { win.webContents.send(ch, p); } catch (e) {} }
  });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'video.html'));
  return win;
}
function send(ch, payload) {
  if (!win || win.isDestroyed()) return;
  if (!win._ready) { win._queue.push([ch, payload]); return; }
  try { win.webContents.send(ch, payload); } catch (e) {}
}

function pollClick() {
  if (!win || win.isDestroyed() || !win.isVisible() || dialogOpen) return;
  const nat = ctx.win32 && ctx.win32();
  if (!nat || !nat.GetAsyncKeyState) return;
  const down = ((nat.GetAsyncKeyState(1) | nat.GetAsyncKeyState(2)) & 0x8000) !== 0;
  if (down && !lastDown) {
    const p = screen.getCursorScreenPoint();
    const inside = (b) => b && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    const pw = ctx.cardWins && ctx.cardWins.progress;
    if (!inside(win.getBounds()) && !(pw && !pw.isDestroyed() && pw.isVisible() && inside(pw.getBounds()))) hide('点了视频窗外面');
  }
  lastDown = down;
}
async function open(id) {
  const t = taskOf(id);
  if (!t || t.kind !== 'video' || !t.file || !fs.existsSync(t.file)) { olog('🎬 这条视频的文件不在了（可能被缓存清理删掉）', 'err'); return; }

  if (!(t.video && t.video.w && t.video.h)) { try { await firstFrame(t, t.file); } catch (e) {} }
  clearTimeout(idleTimer); idleTimer = null;
  curId = id;
  const w = ensureWin(boundsFor(t));
  const ui = (ctx.config && ctx.config.ui) || {};
  const v = t.video || {};
  const s = t.selection, selAspect = s && s.right > s.left && s.bottom > s.top ? (s.right - s.left) / (s.bottom - s.top) : 0;
  send('video-data', { id, url: fileUrl(t.file), poster: fileUrl(t.mid), name: (t.tag || '').replace(/^\[视频\]\s*/, ''), dur: v.dur || 0, selAspect, accent: ui.accent || null, blind: ui.featureNotes === false });
  try { w.setOpacity(1); } catch (e) {}
  try { w.showInactive(); } catch (e) {}
  raise();
  clearInterval(topTimer); topTimer = setInterval(raise, 350);
  lastDown = true;
  clearInterval(clickTimer); clickTimer = setInterval(pollClick, 60);
  log('打开 ' + id);
}
function hide(why) {
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;
  curId = null;
  if (!win || win.isDestroyed()) return;
  send('video-pause', {});
  if (win.isVisible()) {
    try { win.setOpacity(0); } catch (e) {}
    try { win.hide(); } catch (e) {}
    try { win.setOpacity(1); } catch (e) {}
    try { if (ctx.assertTopmost) ctx.assertTopmost('视频窗收起'); } catch (e) {}
  }
  clearTimeout(idleTimer);
  const km = ctx.popupKeepSec ? ctx.popupKeepSec() * 1000 : IDLE_DESTROY_MS;
  if (km <= 0) { destroy('弹窗保留设为 0'); return; }
  idleTimer = setTimeout(() => destroy('空闲超时'), km);
  log('收起 · ' + (why || ''));
}
function destroy(why) {
  clearInterval(topTimer); topTimer = null;
  clearInterval(clickTimer); clickTimer = null;
  clearTimeout(idleTimer); idleTimer = null;
  if (win && !win.isDestroyed()) { try { win.setOpacity(0); } catch (e) {} try { win.destroy(); } catch (e) {} }
  win = null;
  try { if (ctx.assertTopmost) ctx.assertTopmost('视频窗销毁'); } catch (e) {}
  log('销毁 · ' + (why || ''));
}



let placing = false;
async function placeFrame(id, tSec, dataUrl, cropped) {
  const t = taskOf(id);
  if (!t) return { ok: false, error: '这条视频记录已经不在了' };
  if (placing) return { ok: false, error: '上一帧还在贴，等一下' };
  const buf = Buffer.from(String(dataUrl || '').split(',')[1] || '', 'base64');
  if (!buf.length) return { ok: false, error: '没截到画面' };
  placing = true;
  try {
    const sec = Math.max(0, Number(tSec) || 0);

    const f = path.join(ctx.genDir(), 'gen_vframe_' + sec.toFixed(2) + 's_' + Date.now() + '.png');
    fs.writeFileSync(f, buf);
    let file = f, note = cropped ? '（视频画幅和选区比例差太多，已从中间裁成选区比例）' : '';
    if (t.inputFile && fs.existsSync(t.inputFile) && ctx.imgwork && ctx.imgwork.postProcess) {
      const calib = !!(ctx.config.gen && ctx.config.gen.autoCalOn);
      const r = await ctx.imgwork.postProcess(f, t.inputFile, { align: true, calib }, t.selection);
      if (r && r.changed && r.file) file = r.file;
      const a = r && r.align;
      if (r && r.error) note += '（对齐出错，按原样贴：' + r.error + '）';
      else if (a && a.ok && !a.noop) note += '（已对齐原图：错位 ' + a.stats.before + ' → ' + a.stats.after + ' 像素）';
      else if (a && !a.ok) note += '（没对齐：' + a.reason + '）';
    }
    const r2 = await ctx.sendToPSAwait({ action: 'placeImage', params: { path: file, docId: t.docId != null ? t.docId : null, selection: t.selection || null, antiMode: 0 } }, 0);
    if (!r2 || !r2.ok || (r2.result && r2.result.ok === false)) {
      const err = (r2 && (r2.error || (r2.result && r2.result.error))) || '贴回没成功';
      olog('🎬 第 ' + sec.toFixed(1) + ' 秒那一帧贴回失败：' + err, 'err');
      return { ok: false, error: err };
    }
    olog('🎬 已把视频第 ' + sec.toFixed(1) + ' 秒那一帧贴回 PS' + note, 'ok');
    return { ok: true, msg: '第 ' + sec.toFixed(1) + ' 秒已贴回 PS' };
  } catch (e) {
    olog('🎬 截帧贴回异常：' + ((e && e.message) || e), 'err');
    return { ok: false, error: String((e && e.message) || e) };
  } finally { placing = false; }
}


async function exportVideo(id) {
  const t = taskOf(id);
  if (!t || !t.file || !fs.existsSync(t.file)) return { ok: false, error: '视频文件不在了' };
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const stamp = d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '_' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
  dialogOpen = true;

  try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); } catch (e) {}
  let r;
  try {
    r = await dialog.showSaveDialog({ title: '导出视频', defaultPath: path.join(app.getPath('desktop'), 'Life-ai视频_' + stamp + '.mp4'), filters: [{ name: 'MP4 视频', extensions: ['mp4'] }] });
  } finally {
    dialogOpen = false;
    lastDown = true;
    try { if (win && !win.isDestroyed()) win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
    try { if (ctx.assertTopmost) ctx.assertTopmost('视频导出对话框'); } catch (e) {}
    raise();
  }
  if (!r || r.canceled || !r.filePath) return { ok: false, cancelled: true };
  try { await fs.promises.copyFile(t.file, r.filePath); }
  catch (e) { return { ok: false, error: '写不进去（' + ((e && e.code) || e) + '）' }; }
  olog('🎬 视频已导出：' + r.filePath, 'ok');
  return { ok: true, path: r.filePath };
}

ipcMain.handle('video-open', (_e, id) => {
  setImmediate(() => { open(id).catch((e) => log('打开失败 ' + (e && e.message))); });
  return { ok: true };
});
ipcMain.handle('video-place', (_e, p) => placeFrame(p && p.id, p && p.t, p && p.dataUrl, !!(p && p.cropped)));
ipcMain.handle('video-export', (_e, id) => exportVideo(id));
ipcMain.on('video-close', () => hide('页面关闭'));

ctx.video = { isVideoPayload, run, busy: () => running > 0 };
module.exports = ctx.video;
