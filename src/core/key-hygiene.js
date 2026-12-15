








function cleanKey(raw) {
  return String(raw == null ? '' : raw).replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}
function keyIssue(raw, label) {
  const k = cleanKey(raw);
  for (let i = 0; i < k.length; i++) {
    if (k.charCodeAt(i) > 126) {
      return (label ? '「' + label + '」渠道的' : '') + 'Key第' + (i + 1) + '位混进了中文/全角字符「' + k[i] + '」'
        + '——去渠道设置删掉它，或重新复制粘贴整个Key';
    }
  }
  return null;
}
module.exports = { cleanKey, keyIssue };
