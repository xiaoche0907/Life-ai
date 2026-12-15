const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const manifest = require('../build/vendor-sha256.json');
const root = path.resolve(__dirname, '..');
for (const [name, expected] of Object.entries(manifest)) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) throw Error('缺少构建资源 ' + name + '，请参照 README 准备 vendor 目录');
  const actual = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (actual !== expected) throw Error('资源校验失败 ' + name);
}
console.log('已校验 ' + Object.keys(manifest).length + ' 个模型和媒体资源文件');
