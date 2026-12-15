




const IMG_RE = /image|banana|flux|dall-?e|imagen|stable-?diffusion|sdxl|\bsd3|seedream|kolors|midjourney|\bmj\b|ideogram|recraft|hidream|kontext|cogview|playground-v|wanx|hunyuan-image|gpt-image|z-image|firefly|janus|pixart|dreamshaper|juggernaut|omnigen|bagel|jimeng|香蕉|生图|绘图|画图|文生图|图生图/i;
const NONCHAT_RE = /embed|\btts\b|whisper|audio|speech|transcri|rerank|moderation|video|\bveo\b|sora|kling|runway|hailuo|\bwan\d|wan-|realtime|\bclip\b|bge-|\be5-|voice|music|suno|upscale|remove-?bg|rembg|\bocr\b|trellis|hunyuan3d/i;

function isImageModel(id) { return IMG_RE.test(String(id || '')); }
function isChatModel(id) {
  const s = String(id || '');
  return !!s && !IMG_RE.test(s) && !NONCHAT_RE.test(s);
}

module.exports = { isImageModel, isChatModel };
