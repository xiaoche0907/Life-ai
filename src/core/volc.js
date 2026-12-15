


const BASE_V3 = '/api/v3';


const TIER_PX = { '1K': 1024 * 1024, '1.5K': 1536 * 1536, '2K': 2048 * 2048, '3K': 3072 * 3072, '4K': 4096 * 4096 };
const ratioVal = (r) => { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(r || '')); return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : 0; };





function volcSize(ratio, tier, px) {
  let r = ratioVal(ratio) || 1;
  r = Math.max(1 / 16, Math.min(16, r));
  const lo = (px && px[0]) || 921600, hi = (px && px[1]) || 16777216;
  const P = Math.max(lo, Math.min(hi, TIER_PX[tier] || TIER_PX['2K']));
  let w = Math.floor(Math.sqrt(P * r) / 16) * 16, h = Math.floor(Math.sqrt(P / r) / 16) * 16;
  if (w * h < lo) { w = Math.ceil(Math.sqrt(lo * r) / 16) * 16; h = Math.ceil(Math.sqrt(lo / r) / 16) * 16; }
  w = Math.max(16, w); h = Math.max(16, h);
  return w + 'x' + h;
}



function volcErr(j, status) {
  const e = (j && j.error && typeof j.error === 'object') ? j.error : {};
  const code = String(e.code || (j && j.code) || '');
  const msg = String(e.message || (j && typeof j.error === 'string' ? j.error : '') || (j && j.message) || '');
  if (/PrivacyInformation/.test(code)) return { text: '安全过滤：火山判定图里有真人（Seedance 2.x 不收真人照片，1.0 系可以），这次不扣费', blocked: true };
  if (/SensitiveContentDetected/.test(code)) {
    const what = /^Output/.test(code) ? '生成结果' : (/^InputImage/.test(code) ? '输入的图' : (/^InputVideo/.test(code) ? '输入的视频' : '提示词'));
    return { text: '安全过滤：火山审核没通过（' + what + (/PolicyViolation/.test(code) ? '，可能涉及版权' : '') + '），这次不扣费，建议改提示词或换图', blocked: true };
  }
  if (code === 'ModelNotOpen' || /ServiceNotOpen/.test(code) || code === 'QuotaExceeded') {
    return { text: '这个模型还没在火山方舟开通：去火山方舟控制台「开通管理」里点开通（Seedance 2.x 要账户余额满 200 元才能开通）', blocked: false };
  }
  if (code === 'AuthenticationError' || status === 401) return { text: '火山 API Key 不对：去火山方舟控制台「API Key 管理」复制长效 Key 重新填', blocked: false };
  if (code === 'AccountOverdueError') return { text: '火山账户欠费了，充值后再试', blocked: false };
  if (/ModelIDAccessDisabled/.test(code)) return { text: '这个火山账号不允许直接用模型名调用，需要在火山控制台建「推理接入点」再用接入点 ID', blocked: false };
  if (/NotFound/.test(code) || status === 404) return { text: '火山找不到这个模型，或你的账号没权限用它' + (msg ? '（' + msg.slice(0, 120) + '）' : ''), blocked: false };
  if (/RateLimit|Ipm|Rpm|Tpm|TooManyRequests/i.test(code) || status === 429) return { text: '火山限流了（同时跑得太多），稍等一会再试', blocked: false };
  return { text: 'HTTP ' + (status || '?') + (code ? ' ' + code : '') + (msg ? ' — ' + msg.slice(0, 180) : ''), blocked: false };
}

module.exports = { BASE_V3, TIER_PX, ratioVal, volcSize, volcErr };
