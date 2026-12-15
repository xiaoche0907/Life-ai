

const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const { isChatModel } = require('./model-kind');

const config = ctx.config;

const STORE_CAP = 500;
const CTX_CAP = 40;

const chatHistPath = () => path.join(app.getPath('documents'), '橙子', 'chat-history.json');









const { cleanModelText } = require('./llm-text');
ctx.cleanModelText = cleanModelText;







function usageOf(d) {
  const m = d && d.usageMetadata, u = d && d.usage;

  if (m && (m.promptTokenCount || m.candidatesTokenCount)) return { in: m.promptTokenCount || 0, out: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0), cached: m.cachedContentTokenCount || 0, think: m.thoughtsTokenCount || 0 };
  if (u && (u.prompt_tokens || u.completion_tokens || u.input_tokens || u.output_tokens)) {
    const pd = u.prompt_tokens_details || u.input_tokens_details || {}, cd = u.completion_tokens_details || u.output_tokens_details || {};
    return { in: u.prompt_tokens || u.input_tokens || 0, out: u.completion_tokens || u.output_tokens || 0,
      cached: pd.cached_tokens || u.prompt_cache_hit_tokens || u.cache_read_input_tokens || 0, think: cd.reasoning_tokens || 0 };
  }
  return null;
}



const THINK_BUDGET = { off: 128, minimal: 128, low: 1024, mid: 4096, high: 16384, max: 32768 };
const THINK_EFFORT = { off: 'minimal', minimal: 'minimal', low: 'low', mid: 'medium', high: 'high', max: 'high' };
const THINK_LAB = { auto: '默认', off: '极低', minimal: '极低', low: '轻度', mid: '中度', high: '重度', max: '极高' };
ctx.chatThinkLab = THINK_LAB;

const fmtN = (n) => Number(n || 0).toLocaleString('en-US');
function logUsage(tag, model, think, u, ms) {
  if (!tag) return;
  try {
    if (!u) { ctx.olog('🧮 [用量·' + tag + '] ' + model + ' · 这个渠道没回用量 · ' + (ms / 1000).toFixed(1) + 's'); return; }
    const pct = u.in ? Math.round((u.cached || 0) * 100 / u.in) : 0;
    ctx.olog('🧮 [用量·' + tag + '] 输入 ' + fmtN(u.in) + (u.cached ? '（缓存 ' + fmtN(u.cached) + ' · ' + pct + '%）' : '（没走缓存）')
      + ' · 思考 ' + fmtN(u.think) + ' · 输出 ' + fmtN(u.out) + ' · ' + model + ' · 思考档位 ' + (THINK_LAB[think] || '默认') + ' · ' + (ms / 1000).toFixed(1) + 's');
  } catch (e) {}
}
async function callLLM(opts, timeoutMs) {
  const t0 = Date.now();
  const r = await callLLMRaw(opts, timeoutMs);
  if (r && r.ok) logUsage(opts.tag, opts.model, opts.think || 'auto', r.usage, Date.now() - t0);
  return r;
}





function estTokens(str) {
  let cjk = 0, other = 0;
  for (let i = 0; i < str.length; i++) { if (str.charCodeAt(i) >= 0x2e80) cjk++; else other++; }
  return cjk + other / 4;
}
async function readEventStream(resp, onEvent, onActivity) {
  const dec = new TextDecoder('utf-8');
  let buf = '';
  const feed = (line) => {
    line = line.replace(/\r$/, '');
    if (line.slice(0, 5) !== 'data:') return;
    const d = line.slice(5).trim();
    if (!d || d === '[DONE]') return;
    let j = null;
    try { j = JSON.parse(d); } catch (e) { return; }
    onEvent(j);
  };
  for await (const chunk of resp.body) {
    onActivity();
    buf += typeof chunk === 'string' ? chunk : dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { feed(buf.slice(0, i)); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) feed(buf);
}
async function callLLMRaw({ base, key, model, system, contents: body, genCfg, signal, think, onProgress }, timeoutMs) {
  const th = (think && think !== 'auto' && THINK_BUDGET[think] != null) ? think : null;
  const sysText = String(system || '').trim();
  const contents = sysText
    ? [{ role: 'user', parts: [{ text: sysText }] }, { role: 'model', parts: [{ text: '好的，我明白了。' }] }].concat(body)
    : body;
  if (!base || !key) return { ok: false, error: '未配置渠道地址/Key' };
  if (!model) return { ok: false, error: '未选择模型' };
  const kerr = ctx.keyIssue(key);
  if (kerr) return { ok: false, error: kerr };
  const cfg = Object.assign({ temperature: 0.9, topP: 0.95, maxOutputTokens: 8192 }, genCfg || {});

  if (!(Number(cfg.maxOutputTokens) > 0)) delete cfg.maxOutputTokens;
  const baseUrl = String(base).trim().replace(/\/+$/, '').replace(/\/v1$/i, '').replace(/\/+$/, '');

  const stopped = () => !!(signal && signal.aborted);
  const post = async (url, bodyObj, pick, sk) => {
    const streaming = !!(sk && typeof onProgress === 'function');
    const ctrl = new AbortController();
    const idleMs = timeoutMs || 120000;
    let timer = setTimeout(() => ctrl.abort(), idleMs);
    const onStop = () => ctrl.abort();
    if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', onStop, { once: true }); }
    try {
      let sendUrl = url, sendBody = bodyObj;
      if (streaming && sk === 'gemini') {
        sendUrl = url.replace(/:generateContent$/, ':streamGenerateContent?alt=sse');
        const gc = bodyObj.generationConfig;

        if (gc && gc.thinkingConfig && gc.thinkingConfig.thinkingBudget > 0) sendBody = Object.assign({}, bodyObj, { generationConfig: Object.assign({}, gc, { thinkingConfig: Object.assign({}, gc.thinkingConfig, { includeThoughts: true }) }) });
      } else if (streaming) {
        sendBody = Object.assign({}, bodyObj, { stream: true, stream_options: { include_usage: true } });
      }
      const resp = await fetch(sendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + key },
        body: Buffer.from(JSON.stringify(sendBody), 'utf8'),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        let detail = '';
        try { const j = await resp.json(); detail = (j.error && (j.error.message || j.error.type)) || j.message || ''; } catch {}
        if (streaming && [400, 405, 415, 501].includes(resp.status) && !stopped()) {
          clearTimeout(timer);
          const again = await post(url, bodyObj, pick, null);
          if (again.ok || again.cancelled || again.status !== resp.status) return again;
        }
        return { ok: false, status: resp.status, error: `HTTP ${resp.status}${detail ? ' — ' + String(detail).slice(0, 160) : ''}` };
      }
      let data = null;
      const ctype = String((resp.headers && resp.headers.get && resp.headers.get('content-type')) || '');
      if (streaming && /event-stream/i.test(ctype) && resp.body) {
        let text = '', thinkEst = 0, outEst = 0, fin = '', usageG = null, usageO = null, feedback = null, errMsg = '', lastAt = 0;
        const report = (force) => {
          const now = Date.now();
          if (!force && now - lastAt < 120) return;
          lastAt = now;
          let tk = 0, ot = 0, real = false;
          if (usageG) { tk = usageG.thoughtsTokenCount || 0; ot = usageG.candidatesTokenCount || 0; real = (tk + ot) > 0; }
          else if (usageO) { const cd = usageO.completion_tokens_details || usageO.output_tokens_details || {}; tk = cd.reasoning_tokens || 0; ot = Math.max(0, (usageO.completion_tokens || usageO.output_tokens || 0) - tk); real = (tk + ot) > 0; }
          if (!real) { tk = Math.round(thinkEst); ot = Math.round(outEst); }
          try { onProgress({ think: tk, out: ot, approx: !real, text }); } catch (e) {}
        };
        await readEventStream(resp, (j) => {
          if (j.error) { errMsg = String(j.error.message || j.error.type || JSON.stringify(j.error)).slice(0, 160); return; }
          if (sk === 'gemini') {
            if (j.promptFeedback) feedback = j.promptFeedback;
            if (j.usageMetadata) usageG = j.usageMetadata;
            const cand = j.candidates && j.candidates[0];
            if (cand) {
              if (cand.finishReason) fin = cand.finishReason;
              for (const pt of ((cand.content && cand.content.parts) || [])) {
                if (!pt || pt.text == null) continue;
                if (pt.thought) thinkEst += estTokens(pt.text); else { text += pt.text; outEst += estTokens(pt.text); }
              }
            }
          } else {
            if (j.usage) usageO = j.usage;
            const ch = j.choices && j.choices[0];
            if (ch) {
              if (ch.finish_reason) fin = ch.finish_reason;
              const d = ch.delta || {};
              const rs = d.reasoning_content != null ? d.reasoning_content : d.reasoning;
              if (typeof rs === 'string' && rs) thinkEst += estTokens(rs);
              const ct = Array.isArray(d.content) ? d.content.map((x) => (x && x.text) || '').join('') : d.content;
              if (typeof ct === 'string' && ct) { text += ct; outEst += estTokens(ct); }
            }
          }
          report(false);
        }, () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), idleMs); });
        report(true);
        if (errMsg && !text) return { ok: false, error: errMsg };
        data = sk === 'gemini'
          ? { candidates: [{ content: { parts: [{ text }] }, finishReason: fin }], usageMetadata: usageG || undefined, promptFeedback: feedback || undefined }
          : { choices: [{ message: { content: text }, finish_reason: fin }], usage: usageO || undefined };
      } else data = await resp.json();
      if (data.promptFeedback && data.promptFeedback.blockReason) return { ok: false, error: '安全过滤: ' + data.promptFeedback.blockReason };
      const txt = pick(data);
      if (typeof txt === 'string' && txt.trim()) return { ok: true, text: txt, usage: usageOf(data) };


      const ch0 = data.choices && data.choices[0];
      const cand0 = data.candidates && data.candidates[0];
      const fin = (ch0 && ch0.finish_reason) || (cand0 && cand0.finishReason) || '';
      const u = data.usage || {};
      const think = (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens)
        || (data.usageMetadata && data.usageMetadata.thoughtsTokenCount) || 0;
      return { ok: false, error: '模型返回空正文' + (fin ? '(finish=' + fin + ')' : '') + (think ? '，思考已耗 ' + think + ' token' + (cfg.maxOutputTokens ? '，输出上限 ' + cfg.maxOutputTokens : '') : '') };
    } catch (e) {
      if (stopped()) return { ok: false, cancelled: true, error: '已停止' };
      return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || String(e)) };
    } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onStop); }
  };
  const pickGemini = (data) => {
    const cand = data.candidates && data.candidates[0];
    if (cand && cand.finishReason === 'SAFETY') return '';
    const parts = (cand && cand.content && cand.content.parts) || [];

    return cleanModelText(parts.filter((p) => p && p.text != null && !p.thought).map((p) => p.text).join(''));
  };


  const isVolc = /volces\.com/i.test(baseUrl);
  const openaiOnly = /agnes-ai\.cn/i.test(baseUrl) || isVolc;
  const gUrl = baseUrl + '/v1beta/models/' + model + ':generateContent';
  let g = { ok: false, error: '' };
  if (!openaiOnly) {
    if (th) {
      g = await post(gUrl, { contents, generationConfig: Object.assign({}, cfg, { thinkingConfig: { thinkingBudget: THINK_BUDGET[th] } }) }, pickGemini, 'gemini');
      if (!g.ok && g.status === 400 && !stopped()) g = await post(gUrl, { contents, generationConfig: cfg }, pickGemini, 'gemini');
    } else g = await post(gUrl, { contents, generationConfig: cfg }, pickGemini, 'gemini');
  }
  if (g.ok || g.cancelled || stopped()) return g.ok ? g : { ok: false, cancelled: true, error: '已停止' };

  const messages = sysText ? [{ role: 'system', content: sysText }] : [];
  for (const c of body) {
    const role = c.role === 'model' ? 'assistant' : 'user';
    const parts = c.parts || [];
    let content;
    if (parts.length === 1 && parts[0].text != null) content = parts[0].text;
    else {
      content = [];
      for (const p of parts) {
        if (p.inlineData && p.inlineData.data) {



          content.push({ type: 'image_url', image_url: { url: 'data:' + (p.inlineData.mimeType || 'image/jpeg') + ';base64,' + p.inlineData.data } });
          if (p.text) content.push({ type: 'text', text: p.text });
        } else if (p.text != null) content.push({ type: 'text', text: p.text });
      }
    }
    messages.push({ role, content });
  }
  const pickOpenAI = (data) => {
    const c = data.choices && data.choices[0];
    const t = c && c.message && c.message.content;
    return cleanModelText(Array.isArray(t) ? t.map((x) => x.text || '').join('') : t);
  };

  const oBody = { model, messages, temperature: cfg.temperature, top_p: cfg.topP };
  if (cfg.maxOutputTokens) oBody.max_tokens = cfg.maxOutputTokens;
  if (isVolc) oBody.thinking = { type: th ? 'enabled' : 'disabled' };
  else if (th) oBody.reasoning_effort = THINK_EFFORT[th];
  const oUrl = baseUrl + (isVolc ? '/api/v3/chat/completions' : '/v1/chat/completions');
  let o = await post(oUrl, oBody, pickOpenAI, 'openai');
  if (!o.ok && o.status === 400 && oBody.reasoning_effort && !stopped()) { delete oBody.reasoning_effort; o = await post(oUrl, oBody, pickOpenAI, 'openai'); }
  if (o.ok || o.cancelled) return o;
  if (openaiOnly) return o;
  return { ok: false, error: g.error + '；改道OpenAI端点也失败: ' + (o.error || '') };
}







function chatModelList(prov) {
  const cp = config.chatProviders[prov];
  if (!cp) return [];
  const meta = ctx.PROVIDERS && ctx.PROVIDERS[prov];
  if (meta && meta.chatModels && Object.keys(meta.chatModels).length) {


    const used = JSON.stringify(config.chat || {});
    return Object.keys(meta.chatModels).filter((id) => !meta.chatModels[id].gone || used.includes(JSON.stringify(id)))
      .map((id) => ({ id, name: meta.chatModels[id].name || id, dead: !!meta.chatModels[id].dead || !!meta.chatModels[id].gone, isNew: !!meta.chatModels[id].isNew, retiring: !!meta.chatModels[id].retiring }));
  }
  return (cp.models || []).map((id) => ({ id, name: id, dead: false }));
}
function chatProvidersTable() {
  const out = {};
  for (const k of Object.keys(config.chatProviders)) {
    const c = config.chatProviders[k];
    const key = c.key || '';

    const keyMask = key ? (key.length > 10 ? key.slice(0, 3) + '••••••' + key.slice(-4) : '••••' + key.slice(-2)) : '';
    out[k] = { label: c.label || k, base: c.base || '', hasKey: !!key, keyMask, builtin: !/^cc_/.test(k), models: chatModelList(k) };
  }
  return out;
}









const normBase = (b) => String(b || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '').replace(/\/+$/, '');
ctx.chatNormBase = normBase;






const CAP_ROWS = { chat: 'AI对话', json: '转JSON', ask: '半合成识图' };
function resolveChat(capId) {
  const caps = config.chat.caps || {};
  const want = capId || 'chat';
  const mine = caps[want] || {};
  const own = want === 'chat' || !!(mine.provider && (CAP_ROWS[want] || (mine.model && config.chatProviders[mine.provider])));
  const via = own ? want : 'chat';
  const cap = own ? mine : (caps.chat || {});
  const row = '「' + (CAP_ROWS[via] || 'AI对话') + '」那一行';
  const where = '到 AI 对话 → 设置 →「其它功能的模型」';
  const prov = cap.provider || '';
  const cp = prov ? config.chatProviders[prov] : null;
  const out = { prov, label: (cp && cp.label) || prov || '未选渠道', base: '', key: '', model: cap.model || '', viaCap: via, err: '' };
  if (!prov) { out.err = '还没选模型：' + where + '，把' + row + '的渠道和模型选上'; return out; }
  if (!cp) { out.err = row + '选的渠道「' + prov + '」已经不在了：' + where + '重新选一个'; return out; }
  out.base = normBase(cp.base); out.key = ctx.cleanKey(cp.key);
  if (!out.base || !out.key) { out.err = '渠道「' + out.label + '」还没填 Key：到 AI 对话 → 设置 →「渠道配置」里填上'; return out; }
  if (!out.model) { out.err = row + '选了渠道「' + out.label + '」，但模型还没选：' + where + '选一个'; return out; }
  return out;
}



function resolveDet(_det) {
  return resolveChat('ask');
}

ctx.chatResolve = resolveChat;
ctx.chatResolveDet = resolveDet;
ctx.chatProvidersTable = chatProvidersTable;
ctx.callLLM = callLLM;



function llmOf(slot) { const v = (config.chat.llm && config.chat.llm[slot]) || {}; return { think: v.think || 'auto', max: 0 }; }
ctx.chatLlmOf = llmOf;
ipcMain.handle('chat-providers', () => ({ conf: chatProvidersTable(), current: config.chat.provider }));

ipcMain.handle('chat-models-fetch', async (_e, { prov }) => {
  const cp = config.chatProviders[prov];
  if (!cp) return { ok: false, error: '渠道不存在' };
  const base = normBase(cp.base), key = ctx.cleanKey(cp.key);
  if (!base || !key) return { ok: false, error: '请先填该渠道的地址和Key' };
  const kerr = ctx.keyIssue(key, cp.label || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
    const resp = await fetch(base + '/v1/models', { headers: { 'Authorization': 'Bearer ' + key }, signal: ctrl.signal });
    clearTimeout(t);
    if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
    const data = await resp.json();

    const all = (data.data || data.models || []).map((m) => m.id || m.name).filter(Boolean).map((s) => String(s).replace(/^models\//, ''));
    const ids = all.filter(isChatModel).sort();
    cp.models = ids;
    ctx.saveConfig();
    ctx.broadcast('chat-vars', config.chat);
    return { ok: true, models: ids, total: all.length };
  } catch (e) { return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || String(e)) }; }
});




const TasksStore = require('./tasks-store');
let store = null;
function S() {
  if (store) return store;
  store = TasksStore.create(path.join(app.getPath('documents'), '橙子', '对话'));
  try {
    const old = chatHistPath();
    if (fs.existsSync(old)) { const n = store.migrateLegacy(old); if (n) ctx.olog('📁 对话记录改成按任务存：原来的 ' + n + ' 条导成「旧对话」任务（文档/来福/对话）'); }

    if (Array.isArray(config.chat.history) && config.chat.history.length) {
      const r = store.create('更早的对话（' + config.chat.history.length + ' 条）');
      if (r.ok) for (const m of config.chat.history) if (m && m.content != null) store.addMsg(r.id, { role: m.role, content: String(m.content), ts: m.ts || 0, img: m.img, id: m.id });
      config.chat.history = []; ctx.saveConfig();
    }
  } catch (e) {}
  return store;
}
ctx.tasksStore = () => S();
const memChars = () => { const m = Number(config.chat && config.chat.memChars); return Number.isFinite(m) && m >= 4000 ? m : 24000; };
function broadcastTasks() { try { ctx.broadcast('tasks-changed', { cur: S().cur(), list: S().list() }); } catch (e) {} }
ctx.broadcastTasks = broadcastTasks;


const COMPACT_KEEP = 4;
const compacting = new Set();
async function maybeCompact(taskId) {
  try {
    const t = S().get(taskId);
    if (!t || compacting.has(taskId)) return;
    const c = TasksStore.contextOf(t, memChars());
    if (!c.over) return;
    const upto = t.msgs.length - COMPACT_KEEP;
    const from = t.summary ? t.summary.upto : 0;
    if (upto <= from + 2) return;
    const rc = resolveChat('chat');
    if (!rc.base || !rc.key || !rc.model) return;
    compacting.add(taskId);
    const lines = [];
    if (t.summary && t.summary.text) lines.push('【之前的摘要】\n' + t.summary.text);
    for (const m of t.msgs.slice(from, upto)) lines.push((m.role === 'user' ? '用户：' : '助手：') + String(m.content || '').slice(0, 4000));
    const sys = '你在给一段修图助手的对话做摘要，摘要会代替原文给助手接着用。只输出摘要正文，条目式，600 字以内。必须保留：用户的修图要求和偏好（部位、效果、强度、格式、文件夹路径）、已经完成的操作（修了哪些文档/图层/文件、贴回到哪）、还没做完或用户说了以后要做的事、用户纠正过助手的地方。不要客套话。';
    const r = await callLLM({ base: rc.base, key: rc.key, model: rc.model, system: sys, contents: [{ role: 'user', parts: [{ text: lines.join('\n\n') }] }], genCfg: { temperature: 0.2, maxOutputTokens: 2048 }, think: 'off', tag: '对话压缩' }, 120000);
    if (r && r.ok && r.text && r.text.trim()) {
      S().setSummary(taskId, r.text.trim(), upto);
      try { ctx.olog('🗜️ 对话太长，自动把前 ' + upto + ' 条压缩成摘要（原文还在任务文件里）'); } catch (e) {}
    }
  } catch (e) {} finally { compacting.delete(taskId); }
}
ctx.chatMaybeCompact = maybeCompact;

ctx.agentStep = (text, taskId) => { try { S().addStep(taskId || S().cur(), text); ctx.broadcast('task-step', { task: taskId || S().cur(), text: String(text || ''), ts: Date.now() }); } catch (e) {} };
ctx.agentTaskCur = () => S().cur();

const taskView = (id) => { const t = S().get(id); if (!t) return null; return { id, title: t.meta.title || '新任务', msgs: t.msgs, steps: t.steps, summary: t.summary ? { upto: t.summary.upto } : null }; };
ipcMain.handle('tasks-list', () => ({ ok: true, cur: S().cur(), list: S().list(), dir: S().root }));
ipcMain.handle('task-open', (_e, p) => {
  const id = String((p && p.id) || '') || S().cur();
  if (!S().setCur(id)) return { ok: false, error: '这个任务不在了' };
  broadcastTasks();
  return Object.assign({ ok: true }, taskView(id));
});
ipcMain.handle('task-new', () => { const r = S().create(); broadcastTasks(); return Object.assign({ ok: !!r.ok }, r.ok ? taskView(r.id) : { error: r.error }); });
ipcMain.handle('task-rename', (_e, p) => { const ok = S().rename(String((p && p.id) || ''), (p && p.title) || ''); broadcastTasks(); return { ok }; });
ipcMain.handle('task-pin', (_e, p) => { const ok = S().pin(String((p && p.id) || ''), p && p.pinned); broadcastTasks(); return { ok }; });
ipcMain.handle('task-delete', (_e, p) => { const ok = S().remove(String((p && p.id) || '')); broadcastTasks(); return { ok, cur: S().cur() }; });
ipcMain.handle('task-open-folder', () => { try { require('electron').shell.openPath(S().root); return { ok: true }; } catch (e) { return { ok: false }; } });
function histLoad() { return S().msgs(); }
function histAdd(m, taskId) { return S().addMsg(taskId || S().cur(), m); }







const BUILTIN_ROLES = [
  { id: 'b_orange', name: '来福', file: 'orange.txt' },
  { id: 'b_corpus', name: '来福语料', file: 'corpus.txt' },
];
let rolesCache = null;
function loadBuiltinRoles() {
  if (rolesCache) return rolesCache;
  rolesCache = BUILTIN_ROLES.map((r) => {
    let prompt = '';
    try { prompt = fs.readFileSync(path.join(ctx.SRC, 'roles', r.file), 'utf8'); } catch (e) {}
    return { id: r.id, name: r.name, hidden: !!r.hidden, prompt };
  });
  return rolesCache;
}




ipcMain.handle('chat-builtin-roles', () => loadBuiltinRoles().map((r) => ({
  id: r.id, name: r.name, hidden: r.hidden, prompt: r.id === 'b_orange' ? r.prompt : '',
})));












const CORPUS_NONE = '__none__';
function resolveCorpus(pick, fallback) {
  const p = String(pick || '').trim();
  if (p && p !== CORPUS_NONE) {

    const cu = (config.chat.presets || []).find((x) => x && x.name === p);
    if (cu && String(cu.prompt || '').trim()) return { text: cu.prompt, from: cu.name, id: p };

    if (cu) return { text: '', from: cu.name, id: p };
    const bi = loadBuiltinRoles().find((r) => r.id === p || r.name === p);
    if (bi && String(bi.prompt || '').trim()) return { text: bi.prompt, from: bi.name, id: bi.id };


    if (fallback && fallback !== p && fallback !== CORPUS_NONE) {
      try { ctx.dlog('[chat] 语料 ' + p + ' 找不到（角色可能已删），按界面显示的默认 ' + fallback + ' 用'); } catch (e) {}
      return resolveCorpus(fallback);
    }
    try { ctx.dlog('[chat] 语料 ' + p + ' 找不到（角色可能已删），本次不叠加角色语料'); } catch (e) {}
  }

  return { text: '', from: '', id: '' };
}
ctx.resolveCorpus = resolveCorpus;

const imgMime = (p) => { const ext = path.extname(String(p || '')).toLowerCase(); return ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : (ext === '.gif' ? 'image/gif' : 'image/jpeg')); };

const chatAborts = new Map();
const HIST_KEEP_FULL = 2, HIST_OLD_MAX = 1500, HIST_TOTAL_MAX = 24000, IMG_FOLLOW_MSGS = 6;
ipcMain.handle('chat-send', async (_e, { message, image, images, reqId }) => {

  const imgs = (Array.isArray(images) && images.length ? images : (image ? [image] : []))
    .filter((p) => typeof p === 'string' && p.trim()).slice(0, 6);
  if ((!message || !message.trim()) && !imgs.length) return { ok: false, error: '消息不能为空' };



  const { base, key, model, label, err: rcErr } = resolveChat('chat');
  if (rcErr) return { ok: false, error: rcErr };


  const taskAt = S().cur();
  const contents = [];



  const cp = config.chat.currentPreset || '';
  const sysRes = resolveCorpus((config.chat.corpus || {}).chat, 'b_corpus');
  let sys = String(sysRes.text || '').trim();
  if (sys && sysRes.id) { try { ctx.dlog('[chat] 语料=' + sysRes.from + '（' + sysRes.id + '）'); } catch {} }

  const bi = loadBuiltinRoles().find((r) => r.id === cp);
  if (bi && config.chat.systemPrompt) { config.chat.systemPrompt = ''; ctx.saveConfig(); }





  const ctxr = TasksStore.contextOf(S().get(taskAt), memChars(), { keepFull: HIST_KEEP_FULL, oldMax: HIST_OLD_MAX });
  const items = ctxr.items.map((x) => ({ h: { role: x.role, img: x.img }, t: x.content }));


  let imgAt = -1;
  if (!imgs.length) {
    for (let i = items.length - 1; i >= Math.max(0, items.length - IMG_FOLLOW_MSGS); i--) {
      if (items[i].h.role === 'user' && items[i].h.img) { imgAt = i; break; }
    }
  }
  items.forEach((x, i) => {
    const parts = [{ text: x.t }];
    if (i === imgAt) {
      try { parts.push({ inlineData: { mimeType: imgMime(x.h.img), data: fs.readFileSync(x.h.img).toString('base64') } }); } catch (e) {}
    }
    contents.push({ role: x.h.role === 'user' ? 'user' : 'model', parts });
  });

  const userParts = [];
  const msgText = (message || '').trim();
  if (msgText) userParts.push({ text: msgText });
  for (const p of imgs) {
    try { userParts.push({ inlineData: { mimeType: imgMime(p), data: fs.readFileSync(p).toString('base64') } }); } catch (e) {}
  }
  if (!userParts.length) return { ok: false, error: '消息不能为空' };
  contents.push({ role: 'user', parts: userParts });

  const ac = new AbortController();
  const rid = String(reqId || '');
  if (rid) chatAborts.set(rid, ac);
  let r;
  const onProgress = (g) => { try { ctx.broadcast('chat-stream', { reqId: rid, task: taskAt, think: (g && g.think) || 0, out: (g && g.out) || 0, approx: !!(g && g.approx), text: String((g && g.text) || '').slice(-1600) }); } catch (e) {} };
  try { r = await callLLM({ base, key, model, system: sys, contents, signal: ac.signal, think: llmOf('chat').think, tag: 'AI对话', genCfg: { maxOutputTokens: llmOf('chat').max }, onProgress }, 120000); }
  finally { if (rid) chatAborts.delete(rid); }
  if (!r.ok) return { ok: false, error: r.error, cancelled: !!r.cancelled };
  const reply = r.text;

  const rts = Date.now();
  const msgId = 'm' + rts + '_' + Math.random().toString(36).slice(2, 7);

  histAdd({ role: 'user', content: msgText || '[图片]', ts: rts, img: imgs[0] || undefined, imgs: imgs.length > 1 ? imgs : undefined }, taskAt);
  histAdd({ role: 'assistant', content: reply, ts: rts, id: msgId, usage: r.usage || undefined }, taskAt);
  maybeCompact(taskAt);


  ctx.broadcast('chat-message', { role: 'assistant', content: reply, ts: rts, id: msgId, task: taskAt, usage: r.usage || null });
  return { ok: true, reply, ts: rts, id: msgId, usage: r.usage || null };
});



ipcMain.handle('chat-save-image', async (_e, { dataUrl }) => {
  const m = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,(.+)$/i.exec(String(dataUrl || ''));
  if (!m) return { ok: false, error: '不是能识别的图片（支持 png / jpg / webp / gif / bmp）' };
  try {
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 20 * 1024 * 1024) return { ok: false, error: '图片太大（超过 20MB），请先缩小再贴' };
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    const dir = ctx.genDir();
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'ref_paste_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '.' + ext);
    fs.writeFileSync(f, buf);
    return { ok: true, file: f };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
});


ipcMain.handle('chat-to-json', async (_e, { text }) => {
  const t = (text || '').trim();
  if (!t) return { ok: false, error: '内容为空' };



  const { base, key, model, err: rcErr } = resolveChat('json');
  if (rcErr) return { ok: false, error: rcErr };
  const corpusText = resolveCorpus((config.chat.corpus || {}).json, 'b_corpus').text || '';
  const contents = [];
  contents.push({ role: 'user', parts: [{ text:
    '将下面的自然语言需求直接转换为完整JSON格式提示词。本次为一键转换：不要提问，信息不足处按推荐默认直接决定（你看着办）。只输出提示词正文（放在```代码块中），不加任何其他说明：\n\n' + t }] });
  const r = await callLLM({ base, key, model, system: corpusText, contents, genCfg: { temperature: 0.7, topP: 0.95, maxOutputTokens: llmOf('json').max }, think: llmOf('json').think, tag: '转JSON' }, 180000);
  if (!r.ok) return { ok: false, error: r.error };

  const m = r.text.match(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/);
  return { ok: true, prompt: (m ? m[1] : r.text).trim() };
});



ipcMain.handle('chat-ask', async (_e, { prompt, imageBase64 }) => {
  const t = (prompt || '').trim();
  if (!t) return { ok: false, error: '内容为空' };

  const { base, key, model, err: rcErr } = resolveChat('ask');
  if (rcErr) return { ok: false, error: rcErr };
  const parts = [{ text: t }];
  if (imageBase64) parts.push({ inlineData: { mimeType: 'image/jpeg', data: imageBase64 } });





  const askSys = String(resolveCorpus((config.chat.corpus || {}).ask || CORPUS_NONE).text || '').trim();
  const contents = [{ role: 'user', parts }];



  const r = await callLLM({ base, key, model, system: askSys, contents, genCfg: { temperature: 0.8, topP: 0.95, maxOutputTokens: llmOf('ask').max }, think: llmOf('ask').think, tag: '半合成识图' }, 120000);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, text: r.text.trim() };
});

ipcMain.handle('chat-clear', () => {


  S().create();
  broadcastTasks();
  return { ok: true };
});

ipcMain.handle('chat-get-history', () => histLoad());




const AGENT_PENDING_MAX = 8;
const agentPending = [];
ctx.agentHistAdd = async ({ user, reply, image, imgs, taskId, usage }) => {
  try {
    const ts = Date.now();
    const msgId = 'm' + ts + '_' + Math.random().toString(36).slice(2, 7);
    const tid = taskId || S().cur();


    if (user) histAdd({ role: 'user', content: String(user), ts, img: image || undefined, imgs: Array.isArray(imgs) && imgs.length > 1 ? imgs : undefined }, tid);
    if (reply) histAdd({ role: 'assistant', content: String(reply), ts, id: msgId, usage: usage || undefined }, tid);
    maybeCompact(tid);
    try { ctx.broadcast('chat-message', { role: 'assistant', content: String(reply || ''), ts, id: msgId, task: tid, usage: usage || null }); } catch (e) {}
    return { ok: true, id: msgId, ts };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
};

ctx.agentHistPend = (m) => {
  if (!m) return;
  agentPending.push({ role: m.role || 'assistant', content: String(m.content || ''), ts: Date.now() });
  while (agentPending.length > AGENT_PENDING_MAX) agentPending.shift();
};
ctx.agentHistTakePend = () => agentPending.splice(0, agentPending.length);


ctx.agentHistTail = (n, taskId) => TasksStore.contextOf(S().get(taskId || S().cur()), memChars()).items.slice(-(Math.max(1, Number(n) || 8) + 2));



ipcMain.handle('chat-cancel', (_e, p) => {
  const ac = chatAborts.get(String((p && p.reqId) || ''));
  if (ac) { try { ac.abort(); } catch (e) {} }
  return { ok: !!ac };
});


ipcMain.handle('clipboard-write', (_e, p) => {
  try { require('electron').clipboard.writeText(String((p && p.text) || '')); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message || String(e) }; }
});
