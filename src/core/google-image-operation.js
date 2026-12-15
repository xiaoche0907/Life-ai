const fs = require('fs');

const thinkingLevels = { min: 'minimal', medium: 'medium', high: 'high' };
const ROOT = 'https://generativelanguage.googleapis.com';

async function inputImage(data, mime, key, signal, annotation, weight) {
  const input = { type: 'image', mime_type: mime };
  if (annotation) input.annotations = [{ type: 'image_metadata', reference_type: annotation }];
  if (weight <= 18 * 1024 * 1024) return { ...input, data };
  const bytes = Buffer.from(data, 'base64');
  const start = await fetch(ROOT + '/upload/v1beta/files', {
    method: 'POST', redirect: 'error', signal,
    headers: {
      'x-goog-api-key': key, 'Content-Type': 'application/json',
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.length), 'X-Goog-Upload-Header-Content-Type': mime,
    },
    body: JSON.stringify({ file: { display_name: 'Orange image operation' } }),
  });
  if (!start.ok) throw new Error('Google 文件上传初始化失败 · HTTP ' + start.status);
  const location = new URL(start.headers.get('x-goog-upload-url') || '/', ROOT);
  if (location.origin !== ROOT || !location.pathname.startsWith('/upload/')) throw new Error('Google 未返回可用的上传地址');
  const uploaded = await fetch(location, {
    method: 'POST', redirect: 'error', signal, body: bytes,
    headers: { 'Content-Type': mime, 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
  });
  const result = await uploaded.json().catch(() => null);
  if (!uploaded.ok || !result?.file?.uri) throw new Error('Google 文件上传失败 · HTTP ' + uploaded.status);
  return { ...input, uri: result.file.uri };
}

async function requestGoogleOperation(p, rv, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs > 0 ? timeoutMs : 600000);
  const mode = p.imageOperation;
  const generation_config = {};
  const response_format = { type: 'image', mime_type: 'image/png' };
  const files = p.inputImage ? [{ data: p.inputImage, mime: p.inputMime || 'image/png', reference: mode === 'mask' ? 'base_image' : undefined }] : [];
  if (mode === 'mask') files.push({ data: (await fs.promises.readFile(p.maskFile)).toString('base64'), mime: 'image/png', reference: 'mask' });
  for (const ref of p.operationRefs || []) files.push({ data: ref.buf.toString('base64'), mime: ref.mime });
  const weight = files.reduce((sum, f) => sum + f.data.length, 0);
  const input = [];
  for (const file of files) input.push(await inputImage(file.data, file.mime, rv.key, signal, file.reference, weight));
  if (mode === 'upscale') {
    generation_config.image_config = { task: 'upscale' };
    response_format.image_size = rv.effSize;
  } else {
    input.push({ type: 'text', text: p.prompt });
    if (thinkingLevels[p.thinking]) generation_config.thinking_level = thinkingLevels[p.thinking];
    if (mode === 'split' || mode === 'multi') {
      response_format.image_size = p.outputGeometry || rv.effSize;
      response_format.background = 'auto';
      if (!p.outputGeometry && p.ratio) response_format.aspect_ratio = p.ratio;
    } else if (mode === 'svg') {
      generation_config.image_config = { task: 'svg_layering' };
      response_format.image_size = rv.effSize;
    } else if (mode === 'normal') {
      response_format.image_size = rv.effSize;
      if (p.ratio && p.ratio !== 'Auto') response_format.aspect_ratio = p.ratio;
      if (rv.mconf?.transparent) response_format.background = p.transparent ? 'transparent' : 'opaque';
    }
  }
  const response = await fetch(ROOT + '/v1beta/interactions', {
    method: 'POST', redirect: 'error', signal,
    headers: { 'x-goog-api-key': rv.key, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: rv.model, input, generation_config, response_format }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.status === 'failed') {
    const detail = String(result?.error?.message || '').replaceAll(rv.key, '[Key]');
    throw new Error('Google 图像操作失败 · HTTP ' + response.status + (detail ? ' · ' + detail.slice(0, 240) : ''));
  }
  const output = (result?.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []);
  const images = output.filter((part) => part.type === 'image' && part.data && !part.thought);
  if (!images.length && result?.output_image?.data) images.push(result.output_image);
  if (!images.length) throw new Error('Google 未返回图像' + (result?.status ? ' · ' + result.status : ''));
  return (p.singleResult ? images.slice(0, 1) : images).map((part) => ({ bytes: Buffer.from(part.data, 'base64'), mime: part.mime_type || 'image/png' }));
}

module.exports = { requestGoogleOperation };
