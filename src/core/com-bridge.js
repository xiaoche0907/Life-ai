





const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const ctx = require('./ctx');




const IS_MAC = process.platform === 'darwin';


const RUNNER_SRC = [
  'var a = WScript.Arguments;',
  'var fso = new ActiveXObject("Scripting.FileSystemObject");',
  'function out(t) { try { var f = fso.OpenTextFile(a(1), 2, true, -1); f.Write(t); f.Close(); } catch (e) {} }',
  'try {',
  '  var ps = new ActiveXObject("Photoshop.Application");',
  '  var jsx = fso.OpenTextFile(a(0), 1, false, -1).ReadAll();',
  '  var r = ps.DoJavaScript(jsx);',
  '  out("OK" + r);',


  '} catch (e) { out("ERR" + (e.message || e.description || "COM call failed")); }',
].join('\r\n');

const SEP1 = '\u0001', SEP2 = '\u0002';
let runnerPath = null;
function ensureRunner() {
  if (runnerPath && fs.existsSync(runnerPath)) return runnerPath;
  runnerPath = path.join(os.tmpdir(), 'orange-com-runner.js');
  fs.writeFileSync(runnerPath, RUNNER_SRC);
  return runnerPath;
}

function psProcessAlive() {
  return new Promise((res) => {
    if (IS_MAC) {


      execFile('/usr/bin/pgrep', ['-i', '^Adobe Photoshop'], { timeout: 8000 }, (e, so) => {
        res(!e && String(so || '').trim().length > 0);
      });
      return;
    }
    execFile('tasklist', ['/FI', 'IMAGENAME eq Photoshop.exe', '/NH'], { windowsHide: true }, (e, so) => {
      res(!e && /Photoshop\.exe/i.test(String(so || '')));
    });
  });
}

function runJsx(jsx, timeoutMs) {
  return new Promise((resolve) => {
    if (IS_MAC) return runJsxMac(jsx, timeoutMs, resolve);
    let jf = null, of_ = null;
    try {
      const runner = ensureRunner();
      const tag = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      jf = path.join(os.tmpdir(), 'orange_jsx_' + tag + '.jsx');
      of_ = path.join(os.tmpdir(), 'orange_jsxout_' + tag + '.txt');
      fs.writeFileSync(jf, '\uFEFF' + jsx, 'utf16le');
      execFile('cscript', ['//nologo', '//E:JScript', runner, jf, of_],
        { windowsHide: true, timeout: timeoutMs === 0 ? 0 : Math.max(10000, timeoutMs || 60000) }, () => {
          let out = '';
          try { out = fs.readFileSync(of_, 'utf16le').replace(/^\uFEFF/, ''); } catch (e) {}
          try { fs.rmSync(jf, { force: true }); fs.rmSync(of_, { force: true }); } catch (e) {}
          if (out.slice(0, 2) === 'OK') resolve({ ok: true, raw: out.slice(2) });
          else resolve({ ok: false, error: (out.slice(3) || 'COM执行无响应（PS忙/弹窗中？）') });
        });
    } catch (e) {
      try { fs.rmSync(jf, { force: true }); fs.rmSync(of_, { force: true }); } catch (e2) {}
      resolve({ ok: false, error: 'COM调用失败: ' + (e.message || e) });
    }
  });
}






let macPsAnswered = false;
let macPending = 0;
let macPromptTimer = null;
const macLowered = new Set();

function lowerForMacConsent() {
  try {
    const { BrowserWindow } = require('electron');
    if (!BrowserWindow) return;
    const wins = BrowserWindow.getAllWindows();
    const front = BrowserWindow.getFocusedWindow();
    if (front) wins.sort((a,b) => Number(a === front) - Number(b === front));
    for (const w of wins) {
      if (w.isDestroyed() || !w.isAlwaysOnTop() || macLowered.has(w)) continue;
      try {
        w.setAlwaysOnTop(true, 'floating');
        macLowered.add(w);
      } catch {}
    }
  } catch {}
}

function endMacConsent() {
  clearTimeout(macPromptTimer);
  macPromptTimer = null;
  for (const w of macLowered) {
    try {
      if (!w.isDestroyed() && w.isAlwaysOnTop()) w.setAlwaysOnTop(true, 'screen-saver');
    } catch {}
  }
  macLowered.clear();
}

function watchMacConsent() {
  if (macPsAnswered) return () => {};
  if (++macPending === 1) {
    macPromptTimer = setTimeout(lowerForMacConsent, 450);
  }
  return answered => {
    if (answered) macPsAnswered = true;
    if (--macPending === 0 || answered) endMacConsent();
  };
}

function macJsxFailure(e, stderr) {
  const detail = String(stderr || '') + ' ' + String(e?.message || '');
  const settings = '请在「系统设置 → 隐私与安全性 → 自动化」中允许Life-ai控制 Adobe Photoshop。';
  if (/-1743\b|-1744\b/.test(detail)) {
    macPsAnswered = false;
    return 'macOS 尚未授权Life-ai控制 Photoshop。' + settings;
  }
  if (e?.killed || e?.code === 'ETIMEDOUT' || /-1712\b/.test(detail)) {
    return '等待 Photoshop 响应超时。请先处理系统授权提示或 PS 弹窗，再重试。' + (macPsAnswered ? '' : settings);
  }
  if (/-600\b|-10814\b/.test(detail)) return '请启动 Photoshop，等待文档打开后重试。';
  return 'Photoshop 没有返回脚本结果。请检查 PS 是否正在编辑或显示对话框。';
}

function runJsxMac(jsx, timeoutMs, resolve) {
  let jf = null, of_ = null, asc = null;
  let finish = () => {};
  const cleanup = () => { for (const f of [jf, of_, asc]) try { if (f) fs.rmSync(f, { force: true }); } catch (e) {} };
  try {
    const tag = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    jf = path.join(os.tmpdir(), 'orange_jsx_' + tag + '.jsx');
    of_ = path.join(os.tmpdir(), 'orange_jsxout_' + tag + '.txt');
    asc = path.join(os.tmpdir(), 'orange_jsx_' + tag + '.applescript');

    const wrapped = '(function(){try{'
      + 'var __r=(function(){' + jsx + '})();'
      + 'var __F=File(' + JSON.stringify(of_) + ');__F.encoding="UTF-8";__F.lineFeed="Unix";__F.open("w");__F.write("OK"+__r);__F.close();'
      + '}catch(e){try{var __F2=File(' + JSON.stringify(of_) + ');__F2.encoding="UTF-8";__F2.open("w");'
      + '__F2.write("ERR"+(e.message||e));__F2.close();}catch(e2){}}return "done";})()';
    fs.writeFileSync(jf, wrapped, 'utf8');
    fs.writeFileSync(asc, [
      'set jsxText to (do shell script "cat " & quoted form of "' + jf + '")',
      'tell application id "com.adobe.Photoshop"',
      '  do javascript jsxText',
      'end tell',
      'return "ok"',
    ].join('\n'), 'utf8');
    finish = watchMacConsent();
    execFile('osascript', [asc],
      { timeout: timeoutMs === 0 ? 0 : Math.max(10000, timeoutMs || 60000) }, (e, stdout, stderr) => {
        let out = '';
        try { out = fs.readFileSync(of_, 'utf8'); } catch (e2) {}
        cleanup();
        finish(out.startsWith('OK') || out.startsWith('ERR'));
        if (out.slice(0, 2) === 'OK') resolve({ ok: true, raw: out.slice(2).replace(/\r\n?/g, '\n') });
        else resolve({ ok: false, error: out.startsWith('ERR') && out.slice(3) || macJsxFailure(e, stderr) });
      });
  } catch (e) {
    cleanup();
    finish(false);
    resolve({ ok: false, error: '无法启动 Photoshop 脚本，请检查临时目录和应用权限。' });
  }
}


const jsStr = (s) => "'" + String(s).replace(/\\/g, '/').replace(/'/g, "\\'") + "'";

function jsxWrap(body) {
  return '(function(){var U=app.preferences.rulerUnits;app.preferences.rulerUnits=Units.PIXELS;'
    + 'try{' + body + '}finally{app.preferences.rulerUnits=U;}})()';
}

const JSX_BYID = 'function byId(id,strict){if(!id)return app.activeDocument;'
  + 'for(var i=0;i<app.documents.length;i++){if(app.documents[i].id===id){app.activeDocument=app.documents[i];return app.activeDocument;}}'
  + 'return strict?null:app.activeDocument;}';

function jsxListDocs() {
  return jsxWrap('var s=[];for(var i=0;i<app.documents.length;i++){var d=app.documents[i];'
    + "s.push(d.id+'" + SEP1 + "'+d.name);}return s.join('" + SEP2 + "');");
}

function jsxCapture(docId, noSelFull, outPath) {
  return jsxWrap(JSX_BYID
    + "if(!app.documents.length)return 'NODOC';"
    + 'var d=byId(' + (docId || 'null') + ',true);'
    + "if(!d)return 'NODOCID';"
    + 'var sel=null;try{var b=d.selection.bounds;'
    + "sel=[Math.round(b[0].as('px')),Math.round(b[1].as('px')),Math.round(b[2].as('px')),Math.round(b[3].as('px'))];}catch(e){}"
    + "var img='';var note=sel?'':'未检测到选区';"
    + 'if(sel||' + (noSelFull ? 'true' : 'false') + '){'
    + "var dup=d.duplicate('orangetmp',true);"
    + 'if(sel)dup.crop(sel);'
    + 'try{if(dup.mode!==DocumentMode.RGB)dup.changeMode(ChangeMode.RGB);}catch(e2){}'
    + 'try{dup.bitsPerChannel=BitsPerChannelType.EIGHT;}catch(e3){}'
    + 'var f=new File(' + jsStr(outPath) + ');var o=new JPEGSaveOptions();o.quality=10;o.embedColorProfile=true;'
    + 'dup.saveAs(f,o,true,Extension.LOWERCASE);dup.close(SaveOptions.DONOTSAVECHANGES);'
    + "img=' 1';if(!sel)note='无选区，按全图输入';}"
    + 'app.activeDocument=d;'
    + "return d.id+'" + SEP1 + "'+(sel?sel.join(','):'')+'" + SEP1 + "'+img+'" + SEP1 + "'+note;");
}


function jsxPlaceBatch(paths, docId, selection, group) {
  const sel = (selection && Number.isFinite(selection.left))
    ? '[' + [selection.left, selection.top, selection.right, selection.bottom].map((n) => Math.round(n)).join(',') + ']'
    : 'null';
  return jsxWrap(JSX_BYID
    + "if(!app.documents.length)return 'NODOC';"
    + 'var orig=app.activeDocument;var d=byId(' + (docId || 'null') + ',' + (group ? 'true' : 'false') + ');'
    + "if(!d)return 'NODOCID';"
    + 'var sel=' + sel + ';var ids=[];'
    + 'function place(p){var ds=new ActionDescriptor();ds.putPath(charIDToTypeID("null"),new File(p));'
    + 'ds.putEnumerated(charIDToTypeID("FTcs"),charIDToTypeID("QCSt"),charIDToTypeID("Qcsa"));'
    + 'executeAction(charIDToTypeID("Plc "),ds,DialogModes.NO);return d.activeLayer;}'






    + 'function fit(L){if(!sel)return;var sw=sel[2]-sel[0],sh=sel[3]-sel[1];'
    + 'for(var it=0;it<3;it++){var b=L.bounds;'
    + "var bw=b[2].as('px')-b[0].as('px'),bh=b[3].as('px')-b[1].as('px');"
    + 'if(bw<1||bh<1)return;'

    + 'if(Math.abs(bw-sw)>1||Math.abs(bh-sh)>1){L.resize(sw/bw*100,sh/bh*100,AnchorPosition.TOPLEFT);b=L.bounds;'
    + "bw=b[2].as('px')-b[0].as('px');bh=b[3].as('px')-b[1].as('px');}"

    + "var mx=sel[0]-b[0].as('px'),my=sel[1]-b[1].as('px');"
    + 'if(Math.abs(mx)>0.5||Math.abs(my)>0.5)L.translate(mx,my);}}'
    + 'var ps=[' + paths.map(jsStr).join(',') + '];'
    + 'for(var i=0;i<ps.length;i++){try{var L=place(ps[i]);fit(L);ids.push(L.id);}catch(e){}}'
    + 'function selLayer(id,add){var d1=new ActionDescriptor();var r1=new ActionReference();'
    + 'r1.putIdentifier(charIDToTypeID("Lyr "),id);d1.putReference(charIDToTypeID("null"),r1);'
    + 'if(add)d1.putEnumerated(stringIDToTypeID("selectionModifier"),stringIDToTypeID("selectionModifierType"),stringIDToTypeID("addToSelection"));'
    + 'd1.putBoolean(charIDToTypeID("MkVs"),false);executeAction(charIDToTypeID("slct"),d1,DialogModes.NO);}'
    + 'function mask(){var md=new ActionDescriptor();md.putClass(charIDToTypeID("Nw  "),charIDToTypeID("Chnl"));'
    + 'var mr=new ActionReference();mr.putEnumerated(charIDToTypeID("Chnl"),charIDToTypeID("Chnl"),charIDToTypeID("Msk "));'
    + 'md.putReference(charIDToTypeID("At  "),mr);'
    + 'md.putEnumerated(charIDToTypeID("Usng"),charIDToTypeID("UsrM"),charIDToTypeID("RvlA"));'
    + 'executeAction(charIDToTypeID("Mk  "),md,DialogModes.NO);}'

    + 'for(var m=0;m<ids.length;m++){try{selLayer(ids[m],false);mask();}catch(e5){}}'
    + 'if(ids.length&&' + (group ? 'true' : 'false') + '){'
    + 'try{for(var g=0;g<ids.length;g++)selLayer(ids[g],g>0);'
    + 'var gd=new ActionDescriptor();var gr=new ActionReference();gr.putClass(stringIDToTypeID("layerSection"));'
    + 'gd.putReference(charIDToTypeID("null"),gr);var fr=new ActionReference();'
    + 'fr.putEnumerated(charIDToTypeID("Lyr "),charIDToTypeID("Ordn"),charIDToTypeID("Trgt"));'
    + 'gd.putReference(charIDToTypeID("From"),fr);gd.putString(charIDToTypeID("Nm  "),"来福 生成组");'

    + 'var ud=new ActionDescriptor();ud.putString(charIDToTypeID("Nm  "),"来福 生成组");gd.putObject(charIDToTypeID("Usng"),stringIDToTypeID("layerSection"),ud);'
    + 'executeAction(charIDToTypeID("Mk  "),gd,DialogModes.NO);try{mask();}catch(e6){}}catch(e4){}}'

    + (group ? 'try{if(orig&&orig.id!==d.id)app.activeDocument=orig;}catch(e7){}' : '')
    + "return ''+ids.length;");
}

function jsxRestoreSel(docId, s) {
  if (!s || !Number.isFinite(s.left)) return jsxWrap('return "1";');
  const l = Math.round(s.left), t = Math.round(s.top), r = Math.round(s.right), b = Math.round(s.bottom);
  return jsxWrap(JSX_BYID + 'var d=byId(' + (docId || 'null') + ');'
    + 'd.selection.select([[' + l + ',' + t + '],[' + r + ',' + t + '],[' + r + ',' + b + '],[' + l + ',' + b + ']]);'
    + "return '1';");
}



async function getUIPrefs(timeoutMs) {
  const jsx = '(function(){var s=stringIDToTypeID,r=new ActionReference();'
    + 'r.putProperty(s("property"),s("interfacePrefs"));r.putEnumerated(s("application"),s("ordinal"),s("targetEnum"));'
    + 'return typeIDToStringID(executeActionGet(r).getObjectValue(s("interfacePrefs")).getEnumerationValue(s("kuiBrightnessLevel")));})()';
  if (IS_MAC) {
    const r = await runJsx(jsx,timeoutMs);
    return r.ok ? { ok:true, result:{brightness:r.raw.trim()} } : r;
  }
  const probe = "$ErrorActionPreference='Stop';$ps=[Runtime.InteropServices.Marshal]::GetActiveObject('Photoshop.Application');$ps.DoJavaScript('" + jsx + "')";
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(probe,'utf16le').toString('base64')],
      {windowsHide:true,timeout:timeoutMs || 4500}, (error,stdout) => {
        resolve(error ? {ok:false} : {ok:true,result:{brightness:stdout.trim()}});
      });
  });
}

async function tryCall(cmd, timeoutMs) {
  const act = cmd.action;
  if (!(await psProcessAlive())) {
    return { ok: false, error: 'PS未连接：请先启动PS' };
  }
  if (act === 'getUIPrefs') return getUIPrefs(timeoutMs);
  if (act === 'ping') {

    const r = await runJsx(jsxWrap('return app.version;'), timeoutMs || 12000);
    return r.ok ? { ok: true, result: { version: r.raw } } : r;
  }
  if (act === 'listDocs') {
    const r = await runJsx(jsxListDocs(), timeoutMs);
    if (!r.ok) return r;
    const docs = r.raw ? r.raw.split(SEP2).map((s) => {
      const p = s.split(SEP1);
      return { id: Number(p[0]), name: p[1] || ('文档' + p[0]) };
    }) : [];
    return { ok: true, result: { docs } };
  }
  if (act === 'captureInput') {
    const p = cmd.params || {};
    const outPath = path.join(os.tmpdir(), 'orange_cap_' + Date.now() + '.jpg');


    const wantFull = p.fullIfNoSel != null ? !!p.fullIfNoSel : (p.noSelFull !== false);
    const r = await runJsx(jsxCapture(p.docId, wantFull, outPath), timeoutMs);
    if (!r.ok) return r;
    if (r.raw === 'NODOC') return { ok: false, error: '没有打开的文档' };
    if (r.raw === 'NODOCID') return { ok: false, error: '指定的文档已关闭或找不到（id=' + p.docId + '）' };
    const seg = r.raw.split(SEP1);
    let sel = seg[1] ? (() => { const n = seg[1].split(',').map(Number); return { left: n[0], top: n[1], right: n[2], bottom: n[3] }; })() : null;
    let image = null;
    if (seg[2]) {
      try { image = fs.readFileSync(outPath).toString('base64'); } catch (e) {}
      try { fs.rmSync(outPath, { force: true }); } catch (e) {}
    }


    let fullMode = false;
    if (!sel && image) {
      try {
        const sz = require('electron').nativeImage.createFromBuffer(Buffer.from(image, 'base64')).getSize();
        if (sz.width && sz.height) { sel = { left: 0, top: 0, right: sz.width, bottom: sz.height }; fullMode = true; }
      } catch (e) {}
    }
    return { ok: true, result: { docId: Number(seg[0]), selection: sel, fullMode, image, mime: 'image/jpeg', note: (seg[3] || '') + '（COM通道）' } };
  }
  if (act === 'placeBatch' || act === 'placeImage') {
    const p = cmd.params || {};
    const paths = act === 'placeImage' ? [p.path] : (p.paths || []);
    if (!paths.length) return { ok: false, error: '没有可置入的文件' };
    const r = await runJsx(jsxPlaceBatch(paths, p.docId, p.selection, act === 'placeBatch' ? p.group !== false : false), timeoutMs);
    if (!r.ok) return r;
    if (r.raw === 'NODOC') return { ok: false, error: '没有打开的文档' };
    if (r.raw === 'NODOCID') return { ok: false, error: '发起生成时的文档已关闭或找不到（id=' + p.docId + '），未贴回——重新打开原图后在进度卡点图手动贴回' };
    const note = (p.antiMode > 0 ? 'COM通道暂不支持抗截断自动还原，请手动翻转/反色；' : '') + 'COM通道置入';
    return { ok: true, result: { placed: Number(r.raw) || 0, note } };
  }
  if (act === 'restoreSelection') {
    const p = cmd.params || {};
    const r = await runJsx(jsxRestoreSel(p.docId, p.selection), timeoutMs);
    return r.ok ? { ok: true, result: {} } : r;
  }
  return { ok: false, error: 'COM兜底通道不支持「' + act + '」——此功能需要PS里装好桥接插件（设置→重新安装PS插件）' };
}


let comOnline = false;
setInterval(async () => {
  try {
    if (ctx.psConnected && ctx.psConnected()) { comOnline = false; return; }
    const alive = await psProcessAlive();
    if (alive && ctx.config?.ui?.style === 'pssync' && !ctx.psConnected?.()) ctx.refreshPsBase?.();
    if (alive !== comOnline) {
      comOnline = alive;
      ctx.broadcast('ps-status', { connected: alive, bridgeVer: 0, via: 'com' });
      try { ctx.dlog('[com-bridge] COM兜底通道' + (alive ? '上线（零安装模式，PS v全版本）' : '下线')); } catch (e) {}
      if (alive) ctx.olog('🔌 PS插件未连接，已切换COM兜底通道（零安装·功能子集：生成/贴回/批处理可用）');
    }
  } catch (e) {}
}, 12000);

ctx.comBridge = { tryCall, psProcessAlive, runJsx };
