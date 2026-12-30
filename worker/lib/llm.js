'use strict';
/**
 * llm.js — AI se JSON mangna. Default Gemini (free tier), LLM_PROVIDER=claude par Claude (Anthropic SDK).
 * grounded:true  → AI web search ke saath jawab deta hai (research ke liye) aur sources bhi wapas karta hai.
 * MOCK=1         → koi API nahi, mock.js ke nakli jawab.
 */
const { ENV, MOCK, needKey, hasKey, fetchRetry, errText, parseJsonLoose, UserError, log, sleep } = require('./core');

// Pasand ki tarteeb. Yeh na chalein (band / masroof / limit) to geminiCandidates() Google ki list se doosre flash models khud le leta hai.
const GEMINI_MODELS = (ENV.GEMINI_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite').split(',').map((s) => s.trim()).filter(Boolean);
const CLAUDE_MODEL = ENV.CLAUDE_MODEL || 'claude-opus-5-5';
/**
 * Kaun sa AI kis kaam ke liye:
 *   likhne ke kaam (plan, write, script, fixurdu, seo) → Claude, agar ANTHROPIC_API_KEY lagi ho (Urdu sab se behtar likhta hai)
 *   baqi (topics, entities, research with Google search, clips with tasveerein) → Gemini (free)
 *   LLM_PROVIDER=claude → sab kuch Claude ; LLM_PROVIDER=gemini → sab kuch Gemini (Claude band)
 * Jo pehle chuna gaya woh fail ho (credit khatam, masroof, bekaar jawab) to doosra khud chal jata hai: withBackup().
 */
const WRITING = new Set(['plan', 'write', 'script', 'fixurdu', 'seo', 'shortscript', 'shortseo']); // short*: akeli Short (steps/short.js)
let claudeOff = false; // is run mein Claude ki key / credit ka masla nikla: baqi run Gemini par
const usable = (p) => (p === 'claude' ? Boolean(ENV.ANTHROPIC_API_KEY) && ENV.LLM_PROVIDER !== 'gemini' && !claudeOff : Boolean(ENV.GEMINI_API_KEY));
function provider(kind = '') {
  if (!usable('claude')) return 'gemini';
  return ENV.LLM_PROVIDER === 'claude' || WRITING.has(kind) ? 'claude' : 'gemini';
}

/** Pehla AI fail ho to doosra (agar us ki key lagi ho). run(p) us AI se jawab lata hai. */
async function withBackup(first, run, canUse = usable) {
  const other = first === 'claude' ? 'gemini' : 'claude';
  try {
    return await run(first);
  } catch (e) {
    if (first === 'claude' && (e.status === 401 || e.status === 403 || /credit balance|billing|api[_ -]?key/i.test(String(e.message)))) claudeOff = true;
    if (!canUse(other)) throw e;
    log(`AI: ${first} nahi chala (${String(e.message).slice(0, 200)}) — ${other} se pooch rahe hain`);
    return run(other);
  }
}

const modelMissing = (status, msg) => status === 404 || (status === 400 && /not found|not supported|unknown model|invalid model/i.test(msg));

/** Is key par jo models waqai chalte hain (har run mein ek dafa poochte hain). Naam bina "models/" ke; fail ho to []. */
let listedModels = null;
async function listGeminiModels(key) {
  if (listedModels) return listedModels;
  try {
    const res = await fetchRetry('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, timeout: 30e3 }, 'Gemini', 2);
    listedModels = res.ok
      ? ((await res.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name || '').replace(/^models\//, ''))
      : [];
  } catch (e) {
    listedModels = [];
  }
  return listedModels;
}

/**
 * Kis tarteeb se models aazmane hain: pehle GEMINI_MODELS (jo is key par mojood hain), phir Google ki list se
 * doosre flash / flash-lite models (naye pehle). Is tarah koi model band ho jaye ya masroof ho to robot rukta nahi.
 */
async function geminiCandidates(key, quality = false) {
  const list = await geminiList(key);
  // quality 'lite': SIRF chhote (lite) models — parakhne ke liye (cliptest ka from=lite: lines ke mauzu wala sawal
  // lite model se, jaisa us din hota hai jab bade models latak jayein). Koi aam run yeh nahi mangta. Is key par lite
  // model ho hi na to poori list.
  if (quality === 'lite') {
    const lite = list.filter((m) => /lite/.test(m));
    return lite.length ? lite : list;
  }
  // quality: bade flash models pehle (script ke lafz behtar), lite baad mein
  return quality ? [...list].sort((a, b) => Number(/lite/.test(a)) - Number(/lite/.test(b))) : list;
}
async function geminiList(key) {
  const have = await listGeminiModels(key);
  if (!have.length) return GEMINI_MODELS;
  const version = (n) => Number((/^gemini-(\d+(?:\.\d+)?)/.exec(n) || [])[1] || 0);
  const extras = have
    .filter((n) => /^gemini-/.test(n) && /flash/.test(n) && !/image|tts|audio|live|embed|vision|robot|computer|native|dialog|learn|nano/i.test(n))
    .filter((n) => !GEMINI_MODELS.includes(n))
    .sort((a, b) => Number(/preview|exp/.test(a)) - Number(/preview|exp/.test(b)) || version(b) - version(a) || Number(/lite/.test(b)) - Number(/lite/.test(a)))
    .slice(0, 4);
  const list = [...GEMINI_MODELS.filter((m) => have.includes(m)), ...extras];
  return list.length ? list : GEMINI_MODELS;
}

/**
 * parts: [{ text } | { image: { mime, data(base64) } }] — prompt ke baad (tasveerein dikhane ke liye).
 * Aam sawalon mein parts null hota hai: `(parts || [])` zaroori hai (default "= []" null par nahi lagta —
 * 2026-12-08 ka daily run isi par toota). tools/check.js isay null ke saath chalata hai.
 */
const geminiParts = (prompt, parts) => [{ text: prompt }, ...(parts || []).map((p) => (p.image ? { inlineData: { mimeType: p.image.mime, data: p.image.data } } : { text: String(p.text || '') }))];
const claudeParts = (prompt, parts) => [{ type: 'text', text: prompt }, ...(parts || []).map((p) => (p.image ? { type: 'image', source: { type: 'base64', media_type: p.image.mime, data: p.image.data } } : { type: 'text', text: String(p.text || '') }))];

// Is run mein jo model masroof / sust nikla: kuch der ke liye list ke aakhir mein (har sawal par us ka intezar na ho)
const slowUntil = new Map();
const VISION_TIMEOUT = 60e3; // tasveeron ka chhota jawab 2–5 second mein aata hai; 2026-12-29 ek latka hua sawal 3 minute 20 second kha gaya (orca Short)
const GEMINI_TIMEOUT = 200e3; // ek model ka intezar; is ke baad agla model (2026-12-08: bara model 3 min latka raha aur video fail hui)

/** Models ki tarteeb, sust wale aakhir mein */
function orderModels(list, now = Date.now()) {
  const slow = (m) => slowUntil.get(m) > now;
  return [...list.filter((m) => !slow(m)), ...list.filter(slow)];
}

async function geminiJson({ system, prompt, grounded, temperature, quality, parts }) {
  const key = needKey('gemini');
  const models = orderModels(await geminiCandidates(key, quality));
  const body = {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents: [{ role: 'user', parts: geminiParts(prompt, parts) }],
    // model ki "soch" bhi isi had mein ginti hai: had chhoti ho to jawab beech mein kat jata hai (adhoora JSON)
    generationConfig: { temperature: temperature ?? 0.7, maxOutputTokens: 40000 },
  };
  // Google Search + JSON mode ek saath nahi chalte: grounded mein text mangte hain aur khud JSON nikalte hain
  if (grounded) body.tools = [{ google_search: {} }];
  else body.generationConfig.responseMimeType = 'application/json';
  const fails = {}; // model → { kind: 'missing' | 'quota' | 'busy' | 'bad', status }
  let bad = ''; // kisi model ka jawab aaya magar kaam ka nahi tha (khaali / adhoora JSON)
  for (let round = 0; round < 2; round++) {
    if (round) {
      log('gemini', 'sab models masroof — 45 second ruk kar ek dafa aur');
      await sleep(45e3);
    }
    for (const model of models) {
      if (fails[model] && fails[model].kind !== 'busy') continue; // band, limit khatam ya bekaar jawab: dobara ka faida nahi
      let res;
      try {
        res = await fetchRetry(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), timeout: parts?.length ? VISION_TIMEOUT : GEMINI_TIMEOUT },
          'Gemini',
          1,
        );
      } catch (e) {
        // jawab waqt par nahi aaya ya connection toota: yeh model chhoro, agla
        fails[model] = { kind: 'busy', status: 0 };
        slowUntil.set(model, Date.now() + 10 * 60e3);
        log('gemini', `${model}: jawab nahi aaya (${e.message}) — agla model`);
        continue;
      }
      if (!res.ok) {
        const msg = await errText(res);
        const kind = modelMissing(res.status, msg) ? 'missing' : res.status === 429 ? 'quota' : res.status >= 500 ? 'busy' : '';
        if (!kind) throw new Error(`Gemini: ${msg}`);
        fails[model] = { kind, status: res.status };
        if (kind !== 'missing') slowUntil.set(model, Date.now() + 5 * 60e3);
        log('gemini', `${model}: ${res.status} (${kind}) — agla model`);
        continue;
      }
      const j = await res.json().catch(() => ({}));
      const cand = j.candidates?.[0];
      const out = cand?.content?.parts || [];
      const text = out.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
      let data = null;
      let why = text ? '' : `khaali jawab (${cand?.finishReason || j.promptFeedback?.blockReason || 'wajah nahi batai'})`;
      if (text) {
        try {
          data = parseJsonLoose(text);
        } catch (e) {
          why = cand?.finishReason === 'MAX_TOKENS' ? 'jawab adhoora aaya (lambai ki had)' : e.message;
        }
      }
      if (why) {
        // ek model ka bekaar jawab poora qadam fail na kare: agle model se poochho
        fails[model] = { kind: 'bad', status: 200 };
        bad = why;
        log('gemini', `${model}: ${why} — agla model`);
        continue;
      }
      const sources = (cand?.groundingMetadata?.groundingChunks || []).map((c) => c.web).filter(Boolean).map((w) => ({ url: w.uri, title: w.title || '' }));
      if (model !== models[0]) log('gemini', `jawab ${model} se aaya`);
      return { data, sources, model };
    }
    if (!Object.values(fails).some((f) => f.kind === 'busy')) break;
  }
  const names = (kind) => Object.keys(fails).filter((m) => fails[m].kind === kind).join(', ');
  if (bad) throw new Error(`Gemini: ${bad}`);
  if (names('busy')) throw new UserError(`Gemini ke models abhi masroof hain (${names('busy')}). 10–15 minute baad dobara chalayein.`, 503);
  if (names('quota')) throw new UserError(`Gemini ki free limit aaj ke liye khatam (${names('quota')}). Kal dobara, ya billing on karein.`, 429);
  throw new Error(`Gemini: koi model nahi chala (${names('missing') || 'koi model nahi mila'})`);
}

async function claudeJson({ system, prompt, grounded, parts }) {
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: needKey('claude'), timeout: 300e3 });
  const req = {
    model: CLAUDE_MODEL,
    max_tokens: 32000, // model ki "soch" bhi isi mein ginti hai
    system: `${system || ''}\nReply with JSON only, no prose around it.`.trim(),
    messages: [{ role: 'user', content: parts?.length ? claudeParts(prompt, parts) : prompt }],
  };
  if (grounded) req.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }];
  let res;
  try {
    // Server-side fallback: safety refusal par doosra model khud jawab de deta hai
    // stream + finalMessage: lambe jawab par connection beech mein nahi toot-ta
    res = await client.beta.messages.stream({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage();
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    res = await client.messages.stream(req).finalMessage();
  }
  if (res.stop_reason === 'refusal') throw new UserError(`Claude ne yeh topic mana kar diya (${res.stop_details?.category || 'safety'}). Doosra topic lein.`);
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const sources = [];
  for (const b of res.content) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url) sources.push({ url: r.url, title: r.title || '' });
  }
  return { data: parseJsonLoose(text), sources, model: res.model };
}

/**
 * kind: 'topics' | 'entities' | 'research' | 'plan' | 'write' | 'script' | 'fixurdu' | 'clips' | 'seo' (mock ke liye)
 * parts: prompt ke baad aur hisse, tasveerein bhi ({ image: { mime, data } }) — clip chunne ke liye
 * quality: true = bade flash models pehle; 'lite' = sirf lite models (sirf cliptest ka from=lite; geminiCandidates dekhein)
 * wapas: { data, sources:[{url,title}], model } — model = jis model ne jawab diya (visuals.js isi se jaanta hai ke
 * mauzu wala jawab bade model ka hai ya chhote ka)
 */
async function llmJson({ kind, system, prompt, grounded = false, temperature, quality = false, parts = null }) {
  if (MOCK) return require('./mock').llm(kind, { prompt, parts });
  return withBackup(provider(kind), (p) => {
    log(`AI (${p}${grounded ? ', search' : ''}${parts?.length ? `, ${parts.filter((x) => x.image).length} images` : ''}): ${kind}`);
    return p === 'claude' ? claudeJson({ system, prompt, grounded, parts }) : geminiJson({ system, prompt, grounded, temperature, quality, parts });
  });
}

module.exports = { llmJson, provider, GEMINI_MODELS, CLAUDE_MODEL, geminiCandidates, geminiParts, claudeParts, geminiJson, withBackup };
