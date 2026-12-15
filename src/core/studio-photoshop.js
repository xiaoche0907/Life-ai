const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const ctx = require('./ctx');

async function openDocument(file) {
  if (process.platform !== 'win32') return require('./agent-ps').openFile({ path: file });
  const name = path.basename(file).toLowerCase();
  const find = async () => {
    const reply = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 2500);
    return reply.result?.docs?.find(d => d.name.toLowerCase() === name);
  };
  let doc = await find();
  if (!doc) {
    const shell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await promisify(execFile)(shell, ['-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process -Name Photoshop -ErrorAction SilentlyContinue | Where-Object MainWindowHandle | Select-Object -ExpandProperty Path -Unique"],
      { windowsHide: true, timeout: 5000 });
    const exe = stdout.trim();
    if (!exe) throw Error('请先打开 Photoshop');
    if (!path.isAbsolute(exe) || /[\r\n]/.test(exe) || path.basename(exe).toLowerCase() !== 'photoshop.exe')
      throw Error('请只保留一个运行中的 Photoshop 版本再试');
    await new Promise((resolve,reject) => {
      const child = spawn(exe, [file], { windowsHide: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && !doc) {
      await new Promise(resolve => setTimeout(resolve, 320));
      doc = await find();
    }
  }
  if (!doc) throw Error('PS 尚未确认新文档，请检查弹窗。图片已保存在 '+file);
  return { ok: true, docId: doc.id, name: doc.name };
}

async function placeCurrent(file, size, ps, target) {
  const doc = await ps('docState', {});
  if (!doc.docId || !(doc.width > 0 && doc.height > 0)) throw Error('请在 PS 打开目标文档');
  if (!target || target.docId!==doc.docId || target.width!==doc.width || target.height!==doc.height)
    throw Error('渲染期间 PS 文档已切换或画布尺寸已改变，请确认目标后再贴回');
  const native = target.placement === 'native';
  const sel = target.selection;
  const matched = sel && sel.right-sel.left === size.width && sel.bottom-sel.top === size.height;
  if ((!native || matched) && ['left','top','right','bottom'].some(k => sel?.[k] !== doc.selection?.[k]))
    throw Error('渲染期间 PS 选区已改变，请确认后再贴回');
  const canvas = { left:0, top:0, right:doc.width, bottom:doc.height };
  const box = native && !matched ? canvas : sel || canvas;
  const scale = native ? 1 : Math.min((box.right-box.left)/size.width, (box.bottom-box.top)/size.height);
  const w = Math.round(size.width*scale), h = Math.round(size.height*scale);
  if (!(w>0 && h>0)) throw Error('PS 选区太小，请扩大选区');
  const left = Math.round((box.left+box.right-w)/2), top = Math.round((box.top+box.bottom-h)/2);
  const frame = { left, top, right:left+w, bottom:top+h };
  const selection = require('./image-operations').placedBounds(file,size,frame);
  if (!selection) throw Error('当前画面没有可贴回的像素');
  const result = await ps('placeImage', { path:file, docId:doc.docId, selection });
  if (result.placed !== 1 || result.docId !== doc.docId) throw Error('PS 未确认贴回，请检查图层');
  return { ok:true, docId:doc.docId, frame:{width:w,height:h,overflow:w>doc.width||h>doc.height} };
}

module.exports = { openDocument, placeCurrent };
