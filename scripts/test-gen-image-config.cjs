const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/core/gen.js'), 'utf8');
const start = source.indexOf('async function generateViaChat(');
const end = source.indexOf('// ---- 路③', start);
assert(start >= 0 && end > start);

// New API v1.0.0-rc.44: relaykit/relayconvert/internal/oai_chat/to_gemini_chat_req.go
// Only extra_body.google.image_config is converted in this deployed version.
function convertRc44(body) {
  const config = body.extra_body?.google?.image_config;
  if (!config) return {};
  const result = {};
  if (config.image_size) result.imageSize = config.image_size;
  if (config.aspect_ratio) result.aspectRatio = config.aspect_ratio;
  return result;
}

async function request(size, ratio) {
  let body;
  const context = {
    Buffer, AbortController, setTimeout, clearTimeout,
    readRefs: () => [], tmoOf: () => 0,
    fetch: async (_url, options) => {
      body = JSON.parse(options.body.toString('utf8'));
      return { ok: true, json: async () => ({ data: [{ b64_json: 'YQ==' }] }) };
    },
    saveResult: () => ({ ok: true }), errText: String,
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  const result = await context.generateViaChat({ prompt: 'test', ratio }, {
    effSize: size, model: 'nano-banana-pro', base: 'https://example.invalid', key: 'test',
  });
  assert.equal(result.ok, true);
  return body;
}

async function requestImage(model, background, edit, meta = { label: '测试' }) {
  let body;
  const context = vm.createContext({
    Buffer, Blob, FormData, AbortController, setTimeout, clearTimeout,
    require: () => require('../src/core/img-size'),
    resolveGen: () => ({ api: 'openai', model, base: 'https://example.invalid', key: 'test', effSize: '2K', meta }),
    ctx: { keyIssue: () => '' },
    readRefs: () => [], tmoOf: () => 0,
    fetch: async (url, options) => {
      assert.ok(url.endsWith(edit ? '/edits' : '/generations'));
      body = edit ? Object.fromEntries(options.body) : JSON.parse(options.body.toString('utf8'));
      return { ok: true, json: async () => ({ data: [{ b64_json: 'YQ==' }] }) };
    },
    saveResult: () => ({ ok: true }), errText: String,
  });
  vm.runInContext(source.slice(source.indexOf('const TRANSPARENT_UNSUPPORTED'), source.indexOf('// 把结果落盘')), context);
  vm.runInContext(source.slice(source.indexOf('async function generateViaOpenAI('), start), context);
  const params = { prompt: '测试', ratio: '1:1', background };
  if (edit) params.inputImage = 'YQ==';
  const result = await context.generateOne(params);
  return { body, result };
}

(async () => {
  // Regression: fields sent by 6.0.23 are discarded by rc.44.
  assert.deepEqual(convertRc44({ imageConfig: { imageSize: '2K' }, image_config: { image_size: '2K' } }), {});
  for (const size of ['1K', '2K', '4K']) {
    for (const ratio of ['Auto', '3:4', '16:9']) {
      const body = await request(size, ratio);
      const expected = { imageSize: size };
      if (ratio !== 'Auto') expected.aspectRatio = ratio;
      assert.deepEqual(convertRc44(body), expected);
      assert.deepEqual(body.imageConfig, expected);
      assert.equal(body.image_config.image_size, size);
    }
  }
  const auto = await request('Auto', 'Auto');
  assert.equal(auto.extra_body, undefined);
  for (const edit of [false, true]) {
    for (const mode of ['auto', 'opaque', 'transparent']) {
      const { body, result } = await requestImage('gpt-image-1.5', mode, edit);
      assert.equal(result.ok, true);
      assert.equal(body.background, mode === 'transparent' ? 'transparent' : 'opaque');
      assert.equal(body.output_format, mode === 'transparent' ? 'png' : undefined);
    }
    const supportedDefault = await requestImage('gpt-image-1.5', undefined, edit);
    assert.equal(supportedDefault.body.background, undefined);
    const unsupported = await requestImage('seedream-4.5', 'auto', edit);
    assert.equal(unsupported.body.background, undefined);
    const rejected = await requestImage('seedream-4.5', 'transparent', edit);
    assert.equal(rejected.body, undefined);
    assert.match(rejected.result.error, /不支持透明背景/);

    const mode = edit ? 'image-to-image' : 'text-to-image';
    const model = 'nano-banana-2.1-' + mode + '-economy';
    const rh = await requestImage(model, 'auto', edit, { label: 'rh', rhpool: true });
    assert.equal(rh.result.ok, true);
    assert.equal(rh.body.model, model);
    assert.equal(rh.body.resolution, '2k');
    assert.equal(rh.body.aspect_ratio, '1:1');
    assert.equal(rh.body.size, undefined);
    if (edit) assert.equal(rh.body['image[]'].size, 1);
  }
  console.log('通过：尺寸比例映射、背景模式、RHPool 文生图和图生图请求');
})().catch((error) => { console.error(error); process.exitCode = 1; });
