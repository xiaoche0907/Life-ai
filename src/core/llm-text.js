


function cleanModelText(s) {
  let t = String(s == null ? '' : s);
  t = t.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
  t = t.replace(/^\s*<\/?think(?:ing)?>\s*/i, '');
  return t.trim();
}
module.exports = { cleanModelText };
