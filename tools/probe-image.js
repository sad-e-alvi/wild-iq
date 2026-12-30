'use strict';
/**
 * Muft test (sirf GitHub par, probe.yml se): AI se thumbnail ki tasveer kis raaste se ban sakti hai.
 *   1) Cloudflare Workers AI (CF_ACCOUNT_ID + CF_AI_TOKEN lagi hon): har FLUX model se tasveer — PROMPT yahan manzar hai
 *   2) warna Gemini key par tasveer banane wale models ki list, aur har ek se ek tasveer
 *   3) Pollinations (bina key) — sirf POLL=1 par
 * Tasveerein probe-out/ mein (workflow artifact). Key kabhi print nahi hoti.
 */
const fs = require('fs');
const path = require('path');

const KEY = process.env.GEMINI_API_KEY || '';
const PROMPT = process.env.PROMPT || 'Dramatic cinematic photo of an ancient desert fort at night under a huge full moon, eerie teal fog, one small man with a lantern at the gate, high contrast, ultra detailed, no text';
const REF = process.env.REF || ''; // asli tasveer ka link: AI isi imarat ko dramatic banaye
const SUBJECT = process.env.SUBJECT || ''; // us imarat / cheez ka naam (Cloudflare ke prompt mein)
const OUT = 'probe-out';
fs.mkdirSync(OUT, { recursive: true });
const short = (s) => String(s || '').replace(/\s+/g, ' ').slice(0, 900);
const save = (name, b64OrBuf) => {
  const buf = Buffer.isBuffer(b64OrBuf) ? b64OrBuf : Buffer.from(b64OrBuf, 'base64');
  const type = buf[0] === 0x89 ? 'png' : buf[0] === 0xff ? 'jpg' : 'webp';
  const file = path.join(OUT, `${name.replace(/[^a-z0-9.-]+/gi, '_')}.${type}`);
  fs.writeFileSync(file, buf);
  return `${file} (${Math.round(buf.length / 1024)} KB)`;
};
const post = async (url, body, ms = 120e3) => {
  const t = Date.now();
  const res = await fetch(url, { method: 'POST', headers: { 'x-goog-api-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* json nahi */
  }
  return { status: res.status, json, text, sec: ((Date.now() - t) / 1000).toFixed(1) };
};

async function refPart() {
  if (!REF) return null;
  try {
    const res = await fetch(REF, { headers: { 'user-agent': 'SadEAlvi/1.0 (YouTube channel; stock footage lookup)' }, signal: AbortSignal.timeout(40e3) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    console.log(`ref: ${Math.round(buf.length / 1024)} KB`);
    return { inlineData: { mimeType: String(res.headers.get('content-type') || 'image/jpeg').split(';')[0], data: buf.toString('base64') } };
  } catch (e) {
    console.log('ref nahi utri:', e.message);
    return null;
  }
}

async function gemini() {
  if (!KEY) return console.log('gemini: key nahi');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': KEY } });
  const j = await res.json().catch(() => ({}));
  const all = (j.models || []).map((m) => ({ name: String(m.name).replace(/^models\//, ''), methods: m.supportedGenerationMethods || [] }));
  console.log(`gemini: ${all.length} models`);
  const img = all.filter((m) => /image|imagen|banana/i.test(m.name));
  for (const m of img) console.log(`  tasveer wala model: ${m.name} [${m.methods.join(',')}]`);
  const ref = await refPart();
  for (const m of img.filter((m) => ['gemini-3.1-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image'].includes(m.name))) {
    try {
      if (m.methods.includes('predict')) {
        const r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${m.name}:predict`, { instances: [{ prompt: PROMPT }], parameters: { sampleCount: 1, aspectRatio: '16:9' } });
        const b64 = r.json?.predictions?.[0]?.bytesBase64Encoded;
        console.log(`${m.name} predict → ${r.status} ${r.sec}s ${b64 ? save(m.name, b64) : short(r.json?.error?.message || r.text)}`);
      } else if (m.methods.includes('generateContent')) {
        for (const [tag, parts] of [['text', [{ text: PROMPT }]], ...(ref ? [['ref', [{ text: `${PROMPT}\nUse the attached real photo as the reference: keep this exact building / place recognisable, only change the mood, light and sky.` }, ref]]] : [])]) {
          let r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent`, { contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9' } } });
          if (r.status === 400) r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent`, { contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } });
          const b64 = (r.json?.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data)?.inlineData.data;
          console.log(`${m.name} ${tag} → ${r.status} ${r.sec}s ${b64 ? save(`${m.name}-${tag}`, b64) : short(r.json?.error?.message || r.json?.candidates?.[0]?.finishReason || r.text)}`);
          if (r.status === 429 || r.status === 404) break;
        }
      }
    } catch (e) {
      console.log(`${m.name} ERR ${e.message}`);
    }
  }
}

async function pollinations() {
  const q = encodeURIComponent(PROMPT);
  for (const [name, url] of [
    ['pollinations-flux', `https://image.pollinations.ai/prompt/${q}?width=1280&height=720&model=flux&nologo=true&seed=7`],
    ['pollinations-default', `https://image.pollinations.ai/prompt/${q}?width=1280&height=720&nologo=true&seed=11`],
    ['pollinations-gen', `https://gen.pollinations.ai/image/${q}?width=1280&height=720&model=flux&seed=7`],
  ]) {
    const t = Date.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120e3) });
      const type = String(res.headers.get('content-type') || '');
      const buf = Buffer.from(await res.arrayBuffer());
      console.log(`${name} → ${res.status} ${type} ${((Date.now() - t) / 1000).toFixed(1)}s ${res.ok && /^image\//.test(type) ? save(name, buf) : short(buf.toString('utf8'))}`);
    } catch (e) {
      console.log(`${name} ERR ${e.message}`);
    }
  }
}

/** Cloudflare Workers AI (muft): asli code (lib/aiimage.js) se har model ki ek tasveer, bina aur saath asli tasveer ke */
async function cloudflare() {
  const AI = require('../worker/lib/aiimage');
  if (!AI.cfReady()) return console.log('cloudflare: CF_ACCOUNT_ID / CF_AI_TOKEN nahi lagi') || false;
  const ref = await refPart();
  // yahan sharp nahi hota: REF ka link pehle se chhota ho (500px wali Wikimedia thumbnail)
  const small = ref ? await AI.smallRef({ mime: ref.inlineData.mimeType, data: ref.inlineData.data }) : null;
  // PROMPT mein kai manzar "|" se alag ho sakte hain (andaaz ka muqabla). MODELS se models (khaali = lib wale).
  // ONLY_REF=1: sirf asli tasveer ke saath (muft hissa bachane ke liye). RAW=1: manzar jaisa likha hai waisa hi, lib ka "look" nahi.
  // Manzar ke shuru mein "tall:" / "panel:" / "strip:" = list wali thumbnail ki patti: usi shakal ka prompt aur usi size par
  // (lib/aiimage.js "Tasveer ki shakal"; size lib/thumb.js listSizes ke — chaar cheezon wali list). Na ho to 1280x720.
  const SHAPES = { tall: [544, 720], panel: [560, 448], strip: [384, 448] };
  const scenes = PROMPT.split('|').map((s) => s.trim()).filter(Boolean);
  const models = (process.env.MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const [si, written] of scenes.entries()) {
    const pre = /^(tall|panel|strip)\s*:\s*/i.exec(written);
    const shape = pre ? pre[1].toLowerCase() : 'wide';
    const scene = pre ? written.slice(pre[0].length) : written;
    const [width, height] = SHAPES[shape] || [AI.WIDE.width, AI.WIDE.height];
    for (const model of models.length ? models : AI.CF_MODELS) {
      const tags = [['text', false], ...(small ? [['ref', true]] : [])].filter(([, withRef]) => !(process.env.ONLY_REF === '1' && small && !withRef));
      for (const [tag, withRef] of tags) {
        const t = Date.now();
        try {
          const prompt = process.env.RAW === '1' ? scene : AI.fluxPrompt({ scene, subject: SUBJECT, hasRef: withRef, shape });
          const r = await AI.cfAsk(model, { prompt, ref: withRef ? small : null, width, height });
          console.log(`s${si + 1} ${shape} ${width}x${height} ${model} ${tag} ≈${AI.neurons(model, width, height, withRef)} neurons → ${r.status} ${((Date.now() - t) / 1000).toFixed(1)}s ${r.img ? save(`cf-s${si + 1}-${shape}-${model.split('/').pop()}-${tag}`, r.img) : AI.cfWhy(r).text}`);
        } catch (e) {
          console.log(`s${si + 1} ${model} ${tag} ERR ${e.message}`);
        }
      }
    }
  }
  return true;
}

(async () => {
  const cf = await cloudflare().catch((e) => console.log('cloudflare ERR', e.message));
  if (!cf) await gemini().catch((e) => console.log('gemini ERR', e.message));
  if (process.env.POLL) await pollinations();
})();
