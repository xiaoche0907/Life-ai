




const { ipcMain, dialog, nativeImage, powerSaveBlocker } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const config = ctx.config;
const olog = (m, t) => ctx.olog(m, t);
const broadcast = (c, p) => ctx.broadcast(c, p);

let running = false;
let stopFlag = false;
let stopResolve = null;



let awakeId = null;
function awakeOn() {
  try { if (awakeId == null) awakeId = powerSaveBlocker.start('prevent-app-suspension'); } catch (e) {}
}
function awakeOff() {
  try { if (awakeId != null && powerSaveBlocker.isStarted(awakeId)) powerSaveBlocker.stop(awakeId); } catch (e) {}
  awakeId = null;
}


const SHUT_DELAY = 60;
let shutDeadline = null;
function scheduleShutdown() {
  if (process.platform !== 'win32') { olog('🛠️ [自动修图] 自动关机仅支持Windows', 'err'); return; }
  execFile('shutdown', ['/s', '/t', String(SHUT_DELAY), '/c', 'Life-ai 自动修图已全部完成，' + SHUT_DELAY + '秒后关机（可在自动修图卡取消）'], { windowsHide: true }, (e) => {
    if (e) { olog('🛠️ [自动修图] 关机指令失败: ' + (e.message || e), 'err'); return; }
    shutDeadline = Date.now() + SHUT_DELAY * 1000;
    olog('⏻ [自动修图] 全部完成，' + SHUT_DELAY + '秒后自动关机——点卡上「取消关机」可撤销', 'err');
    broadcast('autofix-shutdown', { deadline: shutDeadline });
  });
}
ipcMain.on('autofix-shutdown-cancel', () => {
  execFile('shutdown', ['/a'], { windowsHide: true }, () => {});
  shutDeadline = null;
  olog('⏻ [自动修图] 已取消自动关机', 'ok');
  broadcast('autofix-shutdown', { deadline: null });
});
ipcMain.handle('autofix-shutdown-status', () => ({ deadline: shutDeadline }));



function forgePresetBy(name) {
  try {
    const list = (ctx.forgeLoadPresets && ctx.forgeLoadPresets()) || [];
    const want = String(name || '').trim();
    return list.find((p) => p.name === want || p.displayName === want) || null;
  } catch (e) { return null; }
}



const EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];
function scanDir(dir, recursive) {
  const out = [];
  const walk = (d, depth) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of list) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) { if (recursive && depth < 4 && !/^\./.test(ent.name)) walk(p, depth + 1); continue; }
      if (EXTS.includes(path.extname(ent.name).toLowerCase())) out.push(p);
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
}

ipcMain.handle('autofix-pick-dir', async (_e, kind) => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: kind === 'out' ? '选择成品PSD输出文件夹' : '选择原图文件夹' });
  if (ctx.assertTopmost) ctx.assertTopmost('文件夹对话框收场');
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const dir = r.filePaths[0];
  return { ok: true, dir, count: kind === 'out' ? 0 : scanDir(dir).length };
});
ipcMain.handle('autofix-scan', (_e, dir) => ({ count: scanDir(dir || '').length }));


function toImageData(img) {
  const sz = img.getSize();
  const b = img.toBitmap();
  const d = new Uint8ClampedArray(b.length);
  for (let i = 0; i < b.length; i += 4) {
    d[i] = b[i + 2]; d[i + 1] = b[i + 1]; d[i + 2] = b[i]; d[i + 3] = 255;
  }
  return { width: sz.width, height: sz.height, data: d };
}
function whiteMask(w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  d.fill(255);
  return { width: w, height: h, data: d };
}

const { nearestRatio } = require('./eff-ratio');
ctx.nearestRatio = nearestRatio;




const PART_DEF_TEXT = {
  face: 'face(脸部)：从发际线上方一点点到下巴下方一点点，只框面部本身（不包含头发主体，不含脖子以下）',
  hair: 'hair(头发)：全部头发，长发要框到发梢（及腰长发框到腰部）',
  upper: 'upper(上半身)：从脖子中间到大腿根（胯部）',
  chest: 'chest(胸部)：从脖子中间到腰部中间（锁骨到腰，胸腔区域）',
  lower: 'lower(下半身)：从胯部到脚跟（完整的腿，不含腰腹）',
};
const REGION_PARTS = ['face', 'hair', 'upper', 'chest', 'lower'];




const GEO_PARTS = ['top', 'bottom', 'left', 'center', 'right'];
const GEO_TALL = ['top', 'bottom'], GEO_WIDE = ['left', 'center', 'right'];
function geoBox(part, W, H) {
  if (GEO_TALL.includes(part)) {
    if (W >= H) return null;
    const s = W & ~1;
    return { x: 0, y: part === 'top' ? 0 : Math.max(0, H - s), width: s, height: s };
  }
  if (H >= W) return null;
  const s = H & ~1;
  const x = part === 'left' ? 0 : part === 'right' ? Math.max(0, W - s) : Math.max(0, Math.round((W - s) / 2)) & ~1;
  return { x, y: 0, width: s, height: s };
}

const geoDefined = (part, W, H) => GEO_TALL.includes(part) ? W < H : (GEO_WIDE.includes(part) ? W > H : true);


async function detectRegions(img, parts, det) {
  let last = null;
  for (let att = 1; att <= 3; att++) {
    const r = await detectRegionsOnce(img, parts, det);
    if (r.ok) return r;
    last = r;
    if (ctx.dlog) ctx.dlog('[autofix] 识图第' + att + '次失败: ' + r.error);
    if (att < 3 && !stopFlag) await new Promise((res) => setTimeout(res, 1500));
  }
  return last;
}

async function detectRegionsOnce(img, parts, det) {




  const rc = ctx.chatResolveDet(det);
  if (rc.err) return { ok: false, error: rc.err };
  const wantProv = rc.prov;
  const cp = { label: rc.label };
  const base = rc.base;
  const key = ctx.cleanKey(rc.key);
  const model = rc.model;
  const kerr = ctx.keyIssue(key, cp.label || wantProv);
  if (kerr) return { ok: false, error: kerr };
  const sz = img.getSize();
  const scale = Math.max(sz.width, sz.height) > 1024 ? 1024 / Math.max(sz.width, sz.height) : 1;
  const small = scale < 1 ? img.resize({ width: Math.round(sz.width * scale), height: Math.round(sz.height * scale), quality: 'good' }) : img;
  const prompt = '请检测图中主要人物（真人或动漫角色均可）的以下部位，给出每个部位的紧贴边界框：\n'
    + parts.map((p) => '- ' + PART_DEF_TEXT[p]).join('\n')
    + '\n直接只输出一个JSON对象，不要任何思考过程、解释或代码块标记。格式：{"face":[ymin,xmin,ymax,xmax],...}\n'
    + '坐标为相对整张图的0-1000归一化整数（ymin=框上边,xmin=框左边,ymax=框下边,xmax=框右边）。图中不存在或完全出画的部位值为null。';
  const b64 = small.toJPEG(85).toString('base64');


  const g = await detFetch(base + '/v1beta/models/' + model + ':generateContent', key, {
    contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: b64 } }] }],


    generationConfig: { temperature: 0.1, topP: 0.9, maxOutputTokens: 8192 },
  }, (data) => {
    const cand = data.candidates && data.candidates[0];
    const parts = (cand && cand.content && cand.content.parts) || [];

    const raw = parts.filter((x) => x && x.text != null && !x.thought).map((x) => x.text).join('');
    return ctx.cleanModelText ? ctx.cleanModelText(raw) : raw;
  });
  let txt = g.ok ? g.text : null;
  if (!txt) {
    const o = await detFetch(base + '/v1/chat/completions', key, {
      model,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }] }],
      temperature: 0.1, max_tokens: 8192,
    }, (data) => {
      const raw = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      return ctx.cleanModelText ? ctx.cleanModelText(raw) : raw;
    });
    if (o.ok) { txt = o.text; if (ctx.dlog) ctx.dlog('[autofix] 识图改道OpenAI端点成功(' + model + ')'); }
    else return { ok: false, error: g.error + '；改道OpenAI端点也失败: ' + o.error };
  }
  const mfence = txt.match(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/);
  if (mfence) txt = mfence[1].trim();
  const js = txt.match(/\{[\s\S]*\}/);
  if (!js) return { ok: false, error: '识图返回不含JSON: ' + txt.slice(0, 80) };
  let j;
  try { j = JSON.parse(js[0]); } catch (e) { return { ok: false, error: '识图JSON解析失败: ' + txt.slice(0, 80) }; }


  if (ctx.dlog) ctx.dlog('[autofix] 识图(' + wantProv + '/' + model + ')返回 ' + js[0].replace(/\s+/g, '').slice(0, 240));
  const boxes = {};
  for (const p of parts) {
    const a = j[p];
    if (Array.isArray(a) && a.length === 4 && a.every((v) => typeof v === 'number')) {
      let [y1, x1, y2, x2] = a;
      if (y2 < y1) { const t = y1; y1 = y2; y2 = t; }
      if (x2 < x1) { const t = x1; x1 = x2; x2 = t; }
      const b = {
        x: Math.max(0, Math.round(x1 / 1000 * sz.width)),
        y: Math.max(0, Math.round(y1 / 1000 * sz.height)),
        w: Math.round((x2 - x1) / 1000 * sz.width),
        h: Math.round((y2 - y1) / 1000 * sz.height),
      };
      boxes[p] = (b.w >= 24 && b.h >= 24) ? b : null;
    } else boxes[p] = null;
  }
  return { ok: true, boxes };
}





async function detFetch(url, key, body, pickText) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + key },
      body: Buffer.from(JSON.stringify(body), 'utf8'),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      let detail = '';
      try { const j = await resp.json(); detail = (j.error && (j.error.message || j.error.type)) || j.message || ''; } catch {}
      return { ok: false, error: 'HTTP ' + resp.status + (detail ? ' — ' + String(detail).slice(0, 100) : '') };
    }
    const data = await resp.json();
    const t = pickText(data);
    return t ? { ok: true, text: String(t).trim() } : { ok: false, error: '无文本回复' };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? '超时(120秒)' : (e.message || String(e)) };
  } finally { clearTimeout(timer); }
}


function mockBoxes(parts, W, H) {
  const S = Math.min(W, H);
  const at = { face: [0.5, 0.22, 0.28], hair: [0.5, 0.28, 0.42], upper: [0.5, 0.5, 0.5], chest: [0.5, 0.4, 0.36], lower: [0.5, 0.78, 0.5] };
  const boxes = {};
  for (const p of parts) {
    const a = at[p] || [0.5, 0.5, 0.5];
    const side = Math.round(S * a[2]);
    boxes[p] = { x: Math.round(W * a[0] - side / 2), y: Math.round(H * a[1] - side / 2), w: side, h: side };
  }
  return boxes;
}


async function runPool(items, limit, worker) {
  let idx = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  const ws = [];
  for (let i = 0; i < n; i++) {
    ws.push((async () => {
      while (idx < items.length && !stopFlag) {
        const it = items[idx++];
        await worker(it);
      }
    })());
  }
  await Promise.all(ws);
}


function applyCtl(text, ctl) {
  const pv = (ctl && ctl.params) || {}, bv = (ctl && ctl.blanks) || {};
  let out = String(text || '');
  out = out.replace(/(@param:([^"\s:]+?)"\s*:\s*)([-\d.]+)/g, (m, pre, name) =>
    (pv[name] != null && !/_(desc|label|note|range)$/.test(name)) ? (pre + (Math.round(pv[name] * 100) / 100)) : m);

  out = out.replace(/【填空:([^=】]+?)(?:=([^】]*))?】/g, (m, name, def) =>
    (bv[name] != null) ? bv[name] : (def || ''));
  return out;
}





function squarify(b, W, H, padPct) {
  if (!b) return null;
  const g = 1 + (Number(padPct) || 0) / 100;
  let fw = Math.min(W, Math.max(64, b.w * g)), fh = Math.min(H, Math.max(64, b.h * g));
  const r = nearestRatio(Math.round(fw), Math.round(fh));
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(r));
  if (m) {
    const R = Number(m[1]) / Number(m[2]);
    if (fw / fh < R) fw = Math.min(W, fh * R); else fh = Math.min(H, fw / R);
  }
  const w = Math.max(64, Math.round(fw)) & ~1, h = Math.max(64, Math.round(fh)) & ~1;
  if (w > W || h > H) return { x: 0, y: 0, width: Math.min(w, W) & ~1, height: Math.min(h, H) & ~1 };
  let x = Math.round(b.x + b.w / 2 - w / 2);
  let y = Math.round(b.y + b.h / 2 - h / 2);
  x = Math.max(0, Math.min(W - w, x));
  y = Math.max(0, Math.min(H - h, y));
  return { x, y, width: w, height: h };
}


function pasteRegion(base, patch, box) {
  const sz = base.getSize();
  const bb = Buffer.from(base.toBitmap());
  const ps = patch.getSize();
  const p2 = (ps.width === box.width && ps.height === box.height) ? patch : patch.resize({ width: box.width, height: box.height, quality: 'best' });
  const pb = p2.toBitmap();
  for (let r = 0; r < box.height; r++) {
    pb.copy(bb, ((box.y + r) * sz.width + box.x) * 4, r * box.width * 4, (r + 1) * box.width * 4);
  }
  return nativeImage.createFromBitmap(bb, { width: sz.width, height: sz.height });
}


function mockGenerate(img) {
  const sz = img.getSize();
  const b = Buffer.from(img.toBitmap());
  for (let i = 0; i < b.length; i += 4) { b[i] = 255 - b[i]; b[i + 1] = 255 - b[i + 1]; b[i + 2] = 255 - b[i + 2]; }
  return nativeImage.createFromBitmap(b, { width: sz.width, height: sz.height });
}

ipcMain.on('autofix-stop', () => {
  stopFlag = true;
  if (stopResolve) stopResolve();
  olog('🛠️ [自动修图] 收到停止指令，立即中断（正在装配PSD的那张会收尾保住）', 'err');
});




let starting = false;
ipcMain.handle('autofix-run', async (_e, recipe) => {
  if (running || starting) return { ok: false, error: '已有批次在跑' };
  starting = true; stopFlag = false;
  try { return await autofixRunInner(recipe); }
  finally { starting = false; }
});
async function autofixRunInner(recipe) {

  const steps = (recipe && recipe.steps || []).filter((s) => s && (s.provider === 'forge' || (s.prompt || '').trim()));
  if (!steps.length) return { ok: false, error: '没有可执行的工序（云端工序需要提示词；Forge 工序需要选预设）' };
  if (!recipe.srcDir || !fs.existsSync(recipe.srcDir)) return { ok: false, error: '源文件夹无效' };
  if (!recipe.outDir) return { ok: false, error: '未设置输出文件夹' };
  const defN = Math.max(1, Math.min(3, Number(recipe.n) || 1));
  steps.forEach((s) => {
    if (s.part === 'body') s.part = 'upper';
    s.n = Math.max(1, Math.min(3, Number(s.n) || defN));
  });
  const files = scanDir(recipe.srcDir, !!(recipe.recursive));
  if (!files.length) return { ok: false, error: '源文件夹里没有图片（支持 jpg / png / tif；相机原始文件请先在 PS 里打开，走单张修图）' };
  try { fs.mkdirSync(recipe.outDir, { recursive: true }); } catch (e) { return { ok: false, error: '输出文件夹创建失败: ' + e.message }; }


  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];

    if (s.provider === 'forge') {
      if (!((config.forge && config.forge.url) || '').trim()) return { ok: false, error: '工序' + (i + 1) + ' 选了 Forge，但没配 Forge 地址（Forge 卡 → 设置）' };
      if (!(s.model || '').trim()) return { ok: false, error: '工序' + (i + 1) + ' 没选 Forge 预设（词条⚙里选）' };
      continue;
    }
    const prov = s.provider || config.provider;
    const pmeta = ctx.PROVIDERS[prov];
    const pc = config.providers[prov] || {};
    if (!pmeta) return { ok: false, error: '工序' + (i + 1) + ' 渠道无效（' + prov + '）' };
    if (recipe.mock) continue;
    if (!(pc.base || pmeta.base) || !pc.key) return { ok: false, error: '工序' + (i + 1) + '「' + (s.label || '') + '」的渠道「' + (pmeta.label || prov) + '」未配置地址/Key' };
    if (!(s.model || pc.model)) return { ok: false, error: '工序' + (i + 1) + ' 渠道「' + (pmeta.label || prov) + '」未选模型（词条⚙里选）' };
  }
  const needPartsAll = [...new Set(steps.map((s) => s.part).filter((p) => REGION_PARTS.includes(p)))];
  let precheck = null;
  if (needPartsAll.length && !recipe.mock) {
    olog('🛠️ [自动修图] 识图预检：拿第一张试探，不成整批不开跑…');
    const firstImg = nativeImage.createFromPath(files[0]);
    if (!firstImg.isEmpty()) {
      const dr = await detectRegions(firstImg, needPartsAll, recipe.det);
      if (!dr.ok) return { ok: false, error: '识图预检失败：' + dr.error + '（整批未开始，分文未花生成费）' };
      precheck = { file: files[0], dr };
      olog('🛠️ [自动修图] 识图预检通过 ✓', 'ok');
    }
  }

  const chain = recipe.chain !== false;
  if (stopFlag) return { ok: false, error: '已停止（识图预检阶段，还没开始生成，分文未花生成费）' };
  running = true;
  if (recipe.keepAwake !== false) awakeOn();
  let fused = false;
  const stopP = new Promise((r) => { stopResolve = r; });
  const raceStop = (p) => Promise.race([p, stopP.then(() => ({ ok: false, error: '已停止' }))]);
  const total = files.length;
  const perImg = steps.reduce((a, s) => a + s.n, 0);
  const reqTotal = total * perImg;
  let reqDone = 0;
  olog('🛠️ [自动修图] 开始：' + total + '张图 × 每图' + perImg + '张（' + steps.length + '道工序）= 最多' + reqTotal + '次生成' + (recipe.mock ? '（mock测试模式·零消耗）' : '') + (chain ? '' : '（盖印链关：每道独立对原图跑）'), 'ok');
  broadcast('autofix-progress', { running: true, done: 0, total, reqDone, reqTotal, msg: '开始' });

  let okCount = 0, skip = 0, fail = 0, detMiss = 0, detSkipped = 0;
  let consecDetFail = 0;
  let consecFail = 0;
  let pendingAssembly = null;


  const baseSeen = {};
  for (const f of files) { const k = path.basename(f, path.extname(f)).toLowerCase(); baseSeen[k] = (baseSeen[k] || 0) + 1; }

  const failed = [];
  const made = [];
  const pushFail = (name, why) => { if (failed.length < 200) failed.push({ file: name, why: String(why || '').slice(0, 200) }); };

  const fuseN = Math.max(2, Math.min(20, Number(config.autofix && config.autofix.fuseAfter) || 5));
  try {
    for (let fi = 0; fi < files.length; fi++) {
      if (stopFlag) break;
      const src = files[fi];
      const ext0 = path.extname(src).toLowerCase();
      const base0 = path.basename(src, path.extname(src));
      const base = baseSeen[base0.toLowerCase()] > 1 ? base0 + '_' + ext0.slice(1) : base0;
      const outPsd = path.join(recipe.outDir, base + '.psd');
      if (fs.existsSync(outPsd)) { skip++; broadcast('autofix-progress', { running: true, done: fi + 1, total, msg: base + ' 已存在，跳过' }); continue; }
      broadcast('autofix-progress', { running: true, done: fi, total, msg: '处理中: ' + base });
      let tmpDir = null;
      try {
        const srcImg = nativeImage.createFromPath(src);


        if (srcImg.isEmpty() && ext0 === '.webp') {
          skip++;
          olog('🛠️ [自动修图] ' + path.basename(src) + '：webp 格式暂时解不开，已跳过（请转成 jpg/png）', 'err');
          broadcast('autofix-progress', { running: true, done: fi + 1, total, msg: base + ' 是 webp，跳过' });
          continue;
        }
        const { width: W, height: H } = srcImg.getSize();
        if (!W || !H) throw new Error('图片解码失败');


        tmpDir = path.join(recipe.outDir, '.aftmp-' + base);
        fs.mkdirSync(tmpDir, { recursive: true });
        let binSeq = 0;
        const spool = (imgData) => {
          const f = path.join(tmpDir, 'L' + (binSeq++) + '.bin');
          fs.writeFileSync(f, Buffer.from(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength));
          return { f, w: imgData.width, h: imgData.height };
        };
        let working = srcImg;
        let composite = srcImg;
        const children = [{ name: '原图', bin: spool(toImageData(srcImg)) }];


        let boxes = {};
        const needParts = needPartsAll;
        if (needParts.length) {
          if (recipe.mock) {
            boxes = mockBoxes(needParts, W, H);
            olog('🛠️ [自动修图] ' + base + ' mock占位框（真识图请跑正式批次）');
          } else {
            broadcast('autofix-progress', { running: true, done: fi, total, reqDone, reqTotal, msg: base + ' · 识图定框…' });
            const dr = (precheck && precheck.file === src) ? precheck.dr : await raceStop(detectRegions(srcImg, needParts, recipe.det));
            if (stopFlag) throw new Error('已停止');

            if (!dr.ok) throw new Error('识图3次均失败（' + dr.error + '），跳过此图');
            consecDetFail = 0;
            boxes = dr.boxes;
            const miss = needParts.filter((p) => !boxes[p]);
            if (miss.length) { detMiss += miss.length; throw new Error('部位未识别（' + miss.join('/') + '），跳过此图'); }
            olog('🛠️ [自动修图] ' + base + ' 识图完成 ' + needParts.map((p) => p + '✓').join(' '), 'ok');
          }
        }

        const PART_CN = { full: '全图', face: '脸部', hair: '头发', upper: '上半身', chest: '胸部', lower: '下半身', top: '竖构图-上区域', bottom: '竖构图-下区域', left: '横构图-左侧', center: '横构图-中间', right: '横构图-右侧', bg: '背景' };
        const stepBox = (st) => REGION_PARTS.includes(st.part) ? squarify(boxes[st.part], W, H, st.pad != null ? st.pad : 30)
          : (GEO_PARTS.includes(st.part) ? geoBox(st.part, W, H) : null);

        const stepSkipped = (st) => GEO_PARTS.includes(st.part) && !geoDefined(st.part, W, H);
        const skipWhy = (st) => GEO_TALL.includes(st.part) ? '（上/下区域仅竖构图）' : '（左/中/右区域仅横构图）';
        let ranSteps = 0;


        const stepRatio = (st, box, tw, th) => box ? nearestRatio(box.width, box.height)
          : (REGION_PARTS.includes(st.part) ? nearestRatio(tw, th)
            : ((st.ratio && st.ratio !== '跟原图' && st.ratio !== 'Auto') ? st.ratio : nearestRatio(tw, th)));

        const stepSize = (st) => (['1K', '2K', '4K'].includes(st.tier) ? st.tier : '2K');







        const retryN = Math.max(0, Math.min(5, Number(ctx.config.autofix && ctx.config.autofix.retry) || 2));
        let lastGenErr = '';
        const genOnceTry = async (st, si, k, N, b64, ratio, tw, th, fullFrame) => {
          for (let att = 0; att <= retryN; att++) {
            if (stopFlag) return null;
            lastGenErr = '';
            const f = await genOnce(st, si, k, N, b64, ratio, tw, th, fullFrame);
            if (f) { if (att) olog('🛠️ [自动修图] ' + base + ' 工序' + (si + 1) + ' 第' + (k + 1) + '张 第' + (att + 1) + '次终于回了', 'ok'); return f; }
            if (stopFlag) return null;
            if (att < retryN) {
              const wait = 1500 * (att + 1);
              olog('🛠️ [自动修图] ' + base + ' 工序' + (si + 1) + ' 第' + (k + 1) + '张没回图（' + (lastGenErr || '未知') + '），' + (wait / 1000) + ' 秒后重试（第' + (att + 1) + '/' + retryN + '次）', 'err');
              await new Promise((res) => setTimeout(res, wait));
            }
          }
          return null;
        };
        const genOnce = async (st, si, k, N, b64, ratio, tw, th, fullFrame) => {
          if (stopFlag) return null;
          broadcast('autofix-progress', { running: true, done: fi, total, reqDone, reqTotal, msg: base + ' · 工序' + (si + 1) + '/' + steps.length + ' 第' + (k + 1) + '/' + N + '张生成中…' });


          if (st.provider === 'forge') {
            const fp = forgePresetBy(st.model);
            if (!fp) { lastGenErr = '找不到 Forge 预设「' + (st.model || '(未选)') + '」'; olog('🛠️ [自动修图] ' + base + ' 工序' + (si + 1) + '：' + lastGenErr + '（Forge 卡 → 预设列表里重新选）', 'err'); return null; }
            const d = fp.data || {};
            const fr = await raceStop(ctx.generateOne({
              forge: {
                image: b64,
                prompt: d.positivePrompt || '',
                negPrompt: d.negativePrompt || '',
                steps: d.step, cfg: d.cfg, denoise: d.redrawAmount,
                sampler: d.selectedName, scheduler: d.selectedScheduler,
                model: d.model, lora: d.lora, loraWeight: d.loraWeight,
                cnEnabled: !!(d.controlNetModel && d.controlNetModel !== 'None'),
                cnModule: d.selectedControlNetModule, cnModel: d.controlNetModel, cnWeight: d.controlNetWeight,
                timeoutMs: 600000,
              },
            }));
            if (stopFlag) return null;
            reqDone++;
            broadcast('autofix-progress', { running: true, done: fi, total, reqDone, reqTotal, msg: base + ' · 已回 ' + reqDone + '/' + reqTotal + ' 次' });
            if (!fr || !fr.ok) { lastGenErr = (fr && fr.error) || '未知'; olog('🛠️ [自动修图] ' + base + ' 工序' + (si + 1) + ' 第' + (k + 1) + '张失败: ' + lastGenErr, 'err'); return null; }
            return fr.file;
          }
          if (ctx.dlog) ctx.dlog('[autofix] 发 ' + (st.provider || '全局') + '/' + (st.model || '渠道当前') + ' ratio=' + ratio + ' size=' + stepSize(st) + ' 入图' + tw + 'x' + th);
          const r = await raceStop(ctx.generateOne({

            prompt: applyCtl(st.prompt, st.ctl) + (fullFrame ? '\n\n本图画幅比例' + ratio + '，输出保持该画幅与原构图，画面内容不发生位移。' : ''),
            provider: st.provider || undefined,
            model: st.model || undefined,
            ratio, size: stepSize(st),
            inputImage: b64, inputMime: 'image/jpeg',


            refs: [], antiMode: 0, timeoutMs: Math.max(300, Math.min(3600, Number(ctx.config.gen && ctx.config.gen.genTimeout) || 600)) * 1000,
          }));
          if (stopFlag) return null;
          reqDone++;
          broadcast('autofix-progress', { running: true, done: fi, total, reqDone, reqTotal, msg: base + ' · 已回 ' + reqDone + '/' + reqTotal + ' 次' });
          if (!r || !r.ok) { lastGenErr = (r && r.error) || '未知'; olog('🛠️ [自动修图] ' + base + ' 工序' + (si + 1) + ' 第' + (k + 1) + '张失败: ' + lastGenErr, 'err'); return null; }
          return r.file;
        };

        const decodeOut = (f, box, ratio, si) => {
          if (!f) return null;
          let img = nativeImage.createFromPath(f);
          if (img.isEmpty()) return null;
          const osz = img.getSize();
          if (ctx.dlog) ctx.dlog('[autofix] 回 ' + osz.width + 'x' + osz.height);

          const [ra, rb] = ratio.split(':').map(Number);
          if (ra && rb && osz.width && osz.height && Math.abs(Math.log((osz.width / osz.height) / (ra / rb))) > 0.12) {
            olog('🛠️ [自动修图] ⚠ ' + base + ' 工序' + (si + 1) + ' 渠道未按请求比例出图（要' + ratio + '，回' + osz.width + 'x' + osz.height + '），建议换模型/渠道', 'err');
          }
          if (box) { if (osz.width !== box.width || osz.height !== box.height) img = img.resize({ width: box.width, height: box.height, quality: 'best' }); }
          else if (osz.width !== W || osz.height !== H) img = img.resize({ width: W, height: H, quality: 'best' });
          return img;
        };

        const assembleStep = (st, si, box, cands) => {
          if (!cands.length) throw new Error('工序' + (si + 1) + '「' + (st.label || '') + '」全部生成失败');
          const partCn = PART_CN[st.part] || st.part || '全图';
          const gname = '①②③④⑤⑥⑦⑧'[si] + partCn + '·' + (st.label || '工序' + (si + 1));
          if (box) {

            children.push({
              name: gname.slice(0, 60), opened: false, mask: true,
              children: cands.map((c, ci) => ({
                name: partCn + '-' + (ci + 1), hidden: ci !== 0, left: box.x, top: box.y, bin: spool(toImageData(c)), mask: true,
              })).reverse(),
            });
            composite = pasteRegion(chain ? working : composite, cands[0], box);
            if (chain) {
              working = composite;
              children.push({ name: '盖印' + '①②③④⑤⑥⑦⑧'[si], bin: spool(toImageData(working)) });
            }
          } else {

            const layers = cands.map((c, ci) => ({ name: partCn + '-' + (ci + 1), hidden: ci !== 0, bin: spool(toImageData(c)), mask: true }));
            const firstBin = layers[0].bin;
            children.push({ name: gname.slice(0, 60), opened: false, mask: true, children: layers.reverse() });
            composite = cands[0];
            if (chain) {
              working = cands[0];
              children.push({ name: '盖印' + '①②③④⑤⑥⑦⑧'[si], bin: firstBin });
            }
          }
          broadcast('autofix-progress', { running: true, done: fi, total, reqDone, reqTotal, msg: base + ' · 工序' + (si + 1) + '/' + steps.length + ' 完成' });
          ranSteps++;
        };

        if (recipe.mock) {

          for (let si = 0; si < steps.length; si++) {
            if (stopFlag) throw new Error('已停止');
            const st = steps[si];
            if (stepSkipped(st)) { olog('🛠️ [自动修图] ' + base + ' 构图不符跳过工序' + (si + 1) + '「' + (PART_CN[st.part]) + '」' + skipWhy(st)); continue; }
            const box = stepBox(st);
            const srcBase = chain ? working : srcImg;
            const inputImg = box ? srcBase.crop(box) : srcBase;
            const cands = [];
            for (let k = 0; k < st.n; k++) { cands.push(mockGenerate(inputImg)); reqDone++; }
            assembleStep(st, si, box, cands);
          }
        } else if (chain) {

          for (let si = 0; si < steps.length; si++) {
            if (stopFlag) throw new Error('已停止');
            const st = steps[si];
            if (stepSkipped(st)) { olog('🛠️ [自动修图] ' + base + ' 构图不符跳过工序' + (si + 1) + '「' + (PART_CN[st.part]) + '」' + skipWhy(st)); continue; }
            const box = stepBox(st);
            const inputImg = box ? working.crop(box) : working;
            const tw = box ? box.width : W, th = box ? box.height : H;
            const ratio = stepRatio(st, box, tw, th);
            const b64 = inputImg.toJPEG(92).toString('base64');
            const outs = new Array(st.n).fill(null);


            await runPool(outs.map((_, k) => k), st.provider === 'forge' ? 1 : 4, async (k) => { outs[k] = await genOnceTry(st, si, k, st.n, b64, ratio, tw, th, !box); });
            if (stopFlag) throw new Error('已停止');
            assembleStep(st, si, box, outs.map((f) => decodeOut(f, box, ratio, si)).filter(Boolean));
          }
        } else {

          const runSteps = steps.map((st, si) => ({ st, si })).filter((x) => {
            if (stepSkipped(x.st)) { olog('🛠️ [自动修图] ' + base + ' 构图不符跳过工序' + (x.si + 1) + '「' + (PART_CN[x.st.part]) + '」' + skipWhy(x.st)); return false; }
            return true;
          });
          if (!runSteps.length) throw new Error('全部工序都被构图跳过，跳过此图');
          const plans = runSteps.map(({ st, si }) => {
            const box = stepBox(st);
            const inputImg = box ? srcImg.crop(box) : srcImg;
            const tw = box ? box.width : W, th = box ? box.height : H;
            const ratio = stepRatio(st, box, tw, th);
            const b64 = inputImg.toJPEG(92).toString('base64');
            return { st, si, box, tw, th, ratio, b64, outs: new Array(st.n).fill(null) };
          });
          const tasks = [];
          plans.forEach((p) => { for (let k = 0; k < p.st.n; k++) tasks.push({ p, k }); });

          const anyForge = plans.some((p) => p.st.provider === 'forge');
          await runPool(tasks, anyForge ? 1 : 4, async (t) => { t.p.outs[t.k] = await genOnceTry(t.p.st, t.p.si, t.k, t.p.st.n, t.p.b64, t.p.ratio, t.p.tw, t.p.th, !t.p.box); });
          if (stopFlag) throw new Error('已停止');
          for (const p of plans) {
            assembleStep(p.st, p.si, p.box, p.outs.map((f) => decodeOut(f, p.box, p.ratio, p.si)).filter(Boolean));
          }
        }



        if (!ranSteps) throw new Error('全部工序都被构图跳过，跳过此图');


        const fmt = String(recipe.format || 'psd').toLowerCase();
        if (fmt === 'jpg' || fmt === 'png') {
          const q = Math.max(40, Math.min(100, Number(recipe.quality) || 95));
          const outImg = path.join(recipe.outDir, base + (fmt === 'png' ? '.png' : '.jpg'));
          const buf = fmt === 'png' ? composite.toPNG() : composite.toJPEG(q);
          if (!buf || !buf.length) throw new Error('写成 ' + fmt.toUpperCase() + ' 失败');
          fs.writeFileSync(outImg, buf);
          okCount++;
          made.push(outImg);
          consecFail = 0;
          olog('🧠 [Agent] ✓ ' + path.basename(outImg) + '（' + (fi + 1) + '/' + total + '）', 'ok');
          try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e2) {}
          tmpDir = null;
          broadcast('autofix-progress', { running: true, done: fi + 1, total, reqDone, reqTotal, msg: base + ' 完成' });
          continue;
        }
        const flatBin = chain ? children[children.length - 1].bin : spool(toImageData(composite));
        const manifest = { width: W, height: H, out: outPsd, children, flat: flatBin };
        const mf = path.join(tmpDir, 'manifest.json');
        fs.writeFileSync(mf, JSON.stringify(manifest));
        if (pendingAssembly) await pendingAssembly;
        const myTmp = tmpDir, myBase = base, myIdx = fi;
        tmpDir = null;
        pendingAssembly = (async () => {
          try {
            await new Promise((resolve, reject) => {
              const { utilityProcess } = require('electron');
              const child = utilityProcess.fork(path.join(__dirname, 'psd-writer.js'), [mf], { stdio: 'pipe' });
              let errBuf = '';
              if (child.stderr) child.stderr.on('data', (d) => { errBuf += d; });
              child.on('exit', (code) => { code === 0 ? resolve() : reject(new Error('PSD装配失败(code' + code + '): ' + errBuf.slice(0, 400))); });
            });
            okCount++;
            made.push(outPsd);
            consecFail = 0;
            olog('🛠️ [自动修图] ✓ ' + myBase + '.psd（' + (myIdx + 1) + '/' + total + '）', 'ok');
          } catch (e) {
            fail++;
            pushFail(myBase, '装配 PSD 失败：' + (e.message || e));
            olog('🛠️ [自动修图] ✗ ' + myBase + ' 装配失败: ' + (e.message || e), 'err');
          } finally {
            try { fs.rmSync(myTmp, { recursive: true, force: true }); } catch (e2) {}
          }
        })();
      } catch (e) {
        const em = String(e.message || e);
        if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e2) {} }
        if (em.indexOf('跳过此图') !== -1) {

          detSkipped++;
          pushFail(base, em);
          olog('🛠️ [自动修图] ⏭ ' + base + ': ' + em, 'err');


          if (em.indexOf('识图3次均失败') !== -1) {
            consecDetFail++;
            if (consecDetFail >= 3) { fused = true; olog('🛠️ [自动修图] 连续' + consecDetFail + '张识图请求失败，熔断中止批次——先检查自动修图卡里「检测」用的渠道/模型/Key 再重跑', 'err'); break; }
          } else consecDetFail = 0;
          continue;
        }
        fail++;
        consecFail++;
        pushFail(base, em);
        olog('🛠️ [自动修图] ✗ ' + base + ': ' + em, 'err');
        if (em.indexOf('已停止') !== -1) break;
        if (consecFail >= fuseN) { fused = true; olog('🛠️ [自动修图] 连续' + consecFail + '张整图失败，熔断中止批次——先检查渠道/模型/Key再重跑（熔断门槛 ' + fuseN + ' 张，可在自动修图设置里调）', 'err'); break; }
      }
    }
  } finally {
    awakeOff();

    if (pendingAssembly) {
      broadcast('autofix-progress', { running: true, done: total, total, reqDone, reqTotal, msg: '最后一张装配收尾…' });
      try { await pendingAssembly; } catch (e) {}
      pendingAssembly = null;
    }
    running = false;
    stopResolve = null;
    const endMsg = '完成 ' + okCount + ' 张' + (skip ? ' · 已有跳过' + skip : '') + (fail ? ' · 失败' + fail : '') + (detSkipped ? ' · 识图不成跳过' + detSkipped + '图' : '') + (stopFlag ? ' · 手动停止' : '');
    olog('🛠️ [自动修图] 批次结束：' + endMsg, okCount ? 'ok' : 'err');

    if (failed.length) olog('🛠️ [自动修图] 没修成的：' + failed.map((x) => x.file + '（' + x.why + '）').join('；'), 'err');
    broadcast('autofix-progress', { running: false, done: total, total, reqDone, reqTotal, msg: endMsg });

    if (recipe.shutdownAfter && !stopFlag && !fused) scheduleShutdown();
  }
  return { ok: true, done: okCount, skip, fail, detMiss, detSkipped, fused, failed, made, outDir: recipe.outDir, format: String(recipe.format || 'psd') };
}





ctx.agentFixFolder = async (p) => {
  const r = await autofixRunInner({
    srcDir: p.srcDir, outDir: p.outDir, format: p.format, quality: p.quality, recursive: !!p.recursive,
    steps: (p.steps || []).map((st) => ({
      part: st.part || 'full', prompt: st.prompt || '', obj: st.obj || '',
      pad: st.pad != null ? st.pad : 30, n: Number(p.n) || 1,
      provider: st.provider || '', model: st.model || '', tier: st.tier || '',
    })),
    chain: true, keepAwake: true,

    mock: !!p.mock,
    det: p.det || null,
  });
  if (r && r.ok === false) return r;
  const out = Object.assign({}, r, { srcDir: p.srcDir, outDir: p.outDir });
  if (p.openIntoPS) {
    const files = (r && Array.isArray(r.made) ? r.made : []).slice(0, 20);
    if (!files.length) { out.opened = { ok: false, error: '没有可打开的成品（这批一张都没修成）' }; return out; }
    try {
      const o = await require('./agent-ps').openFile({ paths: files });
      out.opened = { ok: !!(o && o.ok), count: (o && o.opened || []).length, fails: (o && o.fails || []).length, more: Math.max(0, ((r.made || []).length - files.length)) };
    } catch (e) { out.opened = { ok: false, error: (e && e.message) || String(e) }; }
  }
  return out;
};
