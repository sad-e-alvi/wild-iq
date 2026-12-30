'use strict';
/**
 * voice.js — ElevenLabs: narrator ki awaaz. Hacky Tips ENGLISH channel hai: language_code "en", awaazein English.
 * Model eleven_v4 (ya eleven_v3).
 * Kai lines ek hi request mein banti hain (Text to Dialogue + timestamps) taake awaaz ek jaisi rahe aur har line ka waqt mile.
 */
const { ENV, MOCK, needKey, fetchRetry, errText, UserError, log } = require('./core');

// Text to Dialogue (with timestamps) inhi models par chalta hai; koi aur model fallback na banayein.
const TTS_MODELS = ['eleven_v4', 'eleven_v3'];
// Narrator ke liye halki hidayat, ElevenLabs v4 docs ke andaaz mein ("[Quiet, reflective narration]", "[Building tension, measured pace]").
// 2026-12-08: owner ko awaaz sust lagi; "measured" (dheema, naap tol kar) hata kar saaf, dilchasp documentary lehja.
const MOOD_TAG = {
  calm: '[clear, friendly narration]', serious: '[serious, confident narration]', curious: '[curious, engaging narration]',
  mysterious: '[low, mysterious narration]', whispers: '[quiet, hushed narration]', dramatic: '[building tension]',
  shocked: '[surprised, emphatic narration]', excited: '[energetic, excited narration]', sad: '[soft, somber narration]', warm: '[warm, friendly narration]',
};
const moodTag = (m) => MOOD_TAG[String(m || '').toLowerCase()] || '';

/* ------------------------------------------------ paragraph tareeqa (settings.voice.paragraphs) — BAND, aur band hi rehna hai
 * Masla (owner, 2026-12-14): "ek line bol kar doosri line mein jhatka lagta hai". Khayal tha: har line apna alag input ho
 * to model har line ko nayi baat ki tarah shuru karta hai; saath wali lines EK input mein (ek hi mood tag) bheji jayen to
 * awaaz behti hai, phir har harf ke waqt (alignment) se lines wapas alag ki jati hain.
 * Faisla (asli test, 2026-12-14, 503 characters): owner ne dono recordings sunin aur farq nahi laga ("dono same lag rahi") —
 * awaaz pehle ki tarah har line alag input se banti hai. Code rakha gaya hai (tested, band rehte hue koi kharch nahi); ise
 * sirf settings mein asli `true` chalata hai ("false" / "0" / 1 nahi), aur dashboard mein is ka koi button nahi.
 * Jawab ki shakal (ElevenLabs API reference + 2026-12-07 aur 12-14 ke asli test): alignment.characters mein HAR bheja hua
 * harf hota hai — "[tag]" ke harf bhi — sab inputs ek ke baad ek, beech mein kuch nahi, bheja hua text harf ba harf wahi;
 * saath character_start_times_seconds aur character_end_times_seconds. voice_segments har input ka waqt aur us ke harfon
 * ki jagah deta hai: ek ke baad ek jure hue, aur inputs ke beech ka wakfa (0.5 s ke qareeb) zyada tar pehle wale segment
 * ke andar — 12-14 ko teen shuru mein se ek wakfe ke beech mein tha, ek us ke aakhir se 38 ms pehle, aur ek agli line ki
 * awaaz ke 12 ms ANDAR (is liye steps/voice.js lineCuts aisi kaat ko wakfe mein wapas le jata hai). */
const PARA_LINES = 4; // ek paragraph mein zyada se zyada lines (taqreeban 25–30 second ek saans mein)
const PARA_CHARS = 450; // aur zyada se zyada harf
// Bayaan ke lehje (calm / serious / curious / warm / mysterious) aapas mein ek hi khandaan hain: in ke badalne par paragraph
// nahi toot'ta, poore paragraph ko ek hi tag milta hai (jo zyada lines ka ho) — narrator har jumle par lehja nahi badalta.
// Tez mood (whispers, dramatic, shocked, excited, sad) script mein wahan aata hai jahan kahani murti hai, is liye us ki
// lines apna paragraph banati hain aur apna tag rakhti hain.
const PLAIN_MOODS = new Set(['', 'calm', 'serious', 'curious', 'warm', 'mysterious']);
const moodKey = (m) => (MOOD_TAG[String(m || '').toLowerCase()] ? String(m).toLowerCase() : '');
const moodFamily = (m) => (PLAIN_MOODS.has(moodKey(m)) ? 'plain' : moodKey(m));
const cpLen = (s) => Array.from(String(s || '')).length; // harf (code points), jaisa API ginta hai

/** Lines ko paragraphs mein baanto: saath wali lines, ek hi section, ek hi mood ka khandaan. Wapas: [[line ka number, …], …] */
function paragraphsOf(lines) {
  const out = [];
  let cur = [];
  let n = 0;
  lines.forEach((l, i) => {
    const prev = cur.length ? lines[cur[cur.length - 1]] : null;
    const len = cpLen(l.text) + 1;
    const same = prev && String(prev.section || '') === String(l.section || '') && moodFamily(prev.mood) === moodFamily(l.mood);
    if (cur.length && (!same || cur.length >= PARA_LINES || n + len > PARA_CHARS)) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(i);
    n += len;
  });
  if (cur.length) out.push(cur);
  return out;
}

/** Paragraph ka ek mood: jo sab se zyada lines ka hai; barabar hon to jo pehle aaya */
function paraMood(lines) {
  const count = new Map();
  for (const l of lines) count.set(moodKey(l.mood), (count.get(moodKey(l.mood)) || 0) + 1);
  let best = '';
  let top = 0;
  for (const [m, c] of count) {
    if (c > top) {
      best = m;
      top = c;
    }
  }
  return best;
}

const lineText = (l) => String(l.text || '').replace(/\s+/g, ' ').trim();

/**
 * Request ki body, dono tareeqon ke liye. paragraphs:false → har line apna input (pehle jaisa, harf ba harf wahi).
 * Wapas: { body, paras } — paras = null, ya [[line ka number, …], …] (input k = paragraph k).
 */
function dialogueBody({ voiceId, lines, model, settings = {}, prev = '', next = '', paragraphs = false }) {
  const v4 = model === 'eleven_v4';
  const paras = paragraphs === true ? paragraphsOf(lines) : null; // sirf asli true: "false" ya 1 jaisi cheez ise nahi chalati
  const inputs = paras
    ? paras.map((idx) => ({ text: `${moodTag(paraMood(idx.map((i) => lines[i])))} ${idx.map((i) => lineText(lines[i])).join(' ')}`.trim(), voice_id: voiceId }))
    : lines.map((l) => ({ text: `${moodTag(l.mood)} ${l.text}`.trim(), voice_id: voiceId }));
  const body = {
    inputs,
    model_id: model,
    language_code: 'en', // English channel: zuban pakki, taake model lehja na badle
    settings: { stability: [0, 0.5, 1].includes(Number(settings.stability)) ? Number(settings.stability) : 0.5, ...(v4 ? { similarity: 0.8 } : {}) },
  };
  if (v4 && prev) body.previous_text = prev.slice(-100);
  if (v4 && next) body.future_text = next.slice(0, 100);
  return { body, paras };
}

// Milaan mein in ko nazar andaz karte hain: khaali jagah, na dikhne wale jor (ZWNJ waghera) aur zer / zabar / pesh —
// API inhein badal de ya gira de to bhi line mil jaye
const SKIP_RANGES = [[0x200b, 0x200f], [0x2060, 0x2060], [0x64b, 0x65f], [0x670, 0x670], [0x6d6, 0x6ed]]; // code points: ZWSP–RLM, word joiner, zer / zabar / pesh waghera
const skip = (u) => /\s/.test(u) || SKIP_RANGES.some(([a, b]) => u.charCodeAt(0) >= a && u.charCodeAt(0) <= b);

/**
 * Har line ka waqt, harfon ke waqt se. texts = lines ke lafz, tarteeb se (tag ke baghair).
 * Wapas: [{ start, end }] har line ke liye, ya null jab alignment istemal ke qabil na ho (shakal ghalat, line na mile, waqt ulta).
 */
function lineTimes(al, texts) {
  const ch = al?.characters;
  const st = al?.character_start_times_seconds;
  const en = al?.character_end_times_seconds;
  if (!Array.isArray(ch) || !Array.isArray(st) || !Array.isArray(en) || !ch.length || st.length !== ch.length || en.length !== ch.length) return null;
  let hay = '';
  const at = []; // hay ke har harf ke liye: alignment ki kaun si entry
  ch.forEach((c, i) => {
    for (const u of String(c)) {
      if (skip(u)) continue;
      hay += u;
      for (let k = 0; k < u.length; k++) at.push(i);
    }
  });
  const out = [];
  let cursor = 0;
  for (const t of texts) {
    const needle = Array.from(String(t || '')).filter((u) => !skip(u)).join('');
    const pos = needle ? hay.indexOf(needle, cursor) : -1;
    if (pos < 0) return null;
    const start = Number(st[at[pos]]);
    const end = Number(en[at[pos + needle.length - 1]]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    out.push({ start, end });
    cursor = pos + needle.length;
  }
  for (let i = 0; i < out.length; i++) {
    if (out[i].end - out[i].start < 0.2) return null;
    if (i && out[i].start < out[i - 1].end - 0.05) return null;
  }
  return out;
}

/** Harfon ka waqt na ho to: har paragraph ka waqt (voice_segments) us ki lines mein harfon ke hisaab se. Na ho sake to null. */
function shareTimes(segs, paras, texts) {
  if (!Array.isArray(segs) || !segs.length || !paras) return null;
  const out = new Array(texts.length).fill(null);
  for (const [k, idx] of paras.entries()) {
    const mine = segs.filter((s) => s.dialogue_input_index === k);
    if (!mine.length) return null;
    const S = Math.min(...mine.map((s) => Number(s.start_time_seconds)));
    const E = Math.max(...mine.map((s) => Number(s.end_time_seconds)));
    if (!Number.isFinite(S) || !Number.isFinite(E) || E - S < 0.2 * idx.length) return null;
    const lens = idx.map((i) => cpLen(texts[i]) || 1);
    const sum = lens.reduce((a, b) => a + b, 0);
    let t = S;
    idx.forEach((i, n) => {
      const d = ((E - S) * lens[n]) / sum;
      out[i] = { start: t, end: t + d };
      t += d;
    });
  }
  return out;
}

/**
 * API ke jawab se har line ka waqt. Wapas: { segments: [{ start, end } | null], by }
 * by: 'segments' (purana tareeqa: har line ka apna input) | 'alignment' (harfon ke waqt se) | 'share' (andaza: paragraph ka
 * waqt harfon ke hisaab se banta) | 'none' (kuch nahi mila — qadam poori take ko harfon ke hisaab se baant'ta hai).
 */
function readDialogue(j, lines, paras) {
  const seg = Array.isArray(j?.voice_segments) ? j.voice_segments : [];
  if (!paras) {
    const segments = lines.map((_, i) => {
      const mine = seg.filter((s) => s.dialogue_input_index === i);
      return mine.length ? { start: Math.min(...mine.map((s) => s.start_time_seconds)), end: Math.max(...mine.map((s) => s.end_time_seconds)) } : null;
    });
    return { segments, by: 'segments' };
  }
  const texts = lines.map(lineText);
  let times = lineTimes(j?.alignment, texts);
  // harfon ka waqt apne paragraph ke waqt se bahar nikle to us par bharosa nahi
  if (times && seg.length) {
    const span = (k) => {
      const mine = seg.filter((s) => s.dialogue_input_index === k);
      return mine.length ? [Math.min(...mine.map((s) => Number(s.start_time_seconds))), Math.max(...mine.map((s) => Number(s.end_time_seconds)))] : null;
    };
    const inside = paras.every((idx, k) => {
      const sp = span(k);
      return !sp || idx.every((i) => times[i].start >= sp[0] - 0.4 && times[i].end <= sp[1] + 0.4);
    });
    if (!inside) times = null;
  }
  if (times) return { segments: times, by: 'alignment' };
  const rough = shareTimes(seg, paras, texts);
  return rough ? { segments: rough, by: 'share' } : { segments: lines.map(() => null), by: 'none' };
}

/**
 * English narrator voice? ElevenLabs marks the language on the voice (labels.language "en", verified_languages); a
 * voice with no language mark is judged by its accent (the ready-made voices carry "american", "british" ...).
 */
const isEnglishVoice = (v) => {
  const langs = [v.labels?.language, v.language, ...(v.verified_languages || []).map((l) => l.language)].filter(Boolean).join(' ');
  if (/\b(en|english)\b/i.test(langs)) return true;
  if (langs) return false;
  return /american|british|australian|irish|canadian|english|transatlantic|standard/i.test([v.labels?.accent, v.accent].join(' '));
};

async function elevenVoices() {
  if (MOCK) return require('./mock').voices();
  const res = await fetchRetry('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': needKey('eleven') } }, 'ElevenLabs');
  if (!res.ok) throw new Error(`ElevenLabs: ${await errText(res)}`);
  const j = await res.json();
  return (j.voices || []).map((v) => ({
    id: v.voice_id,
    name: v.name,
    gender: String(v.labels?.gender || '').toLowerCase(),
    age: String(v.labels?.age || '').toLowerCase(),
    accent: v.labels?.accent || '',
    use: String(v.labels?.use_case || v.labels?.['use case'] || '').toLowerCase(),
    style: String(v.labels?.descriptive || v.labels?.description || '').toLowerCase(),
    english: isEnglishVoice(v),
    preview: v.preview_url || '',
  }));
}

/**
 * Settings → Voice ki list: account ki apni awaazein, English wali pehle, aur narration ke liye teen behtareen par
 * "suggested" (malik teeno sun kar ek chunta hai). Malik ke ElevenLabs account mein KUCH add nahi hota: har account
 * mein ElevenLabs ki bani banayi English awaazein pehle se hoti hain. (Purana engine yahan Voice Library se Urdu
 * awaazein add karta tha — is channel par nahi.) Argument "Reload voices" button ke liye rakha hai.
 */
async function ensureNarratorVoices() {
  return sortVoices(await elevenVoices());
}
/**
 * Life-hack narration ke liye munasib awaazein: English, saaf aur dostana, narration wali; American lehja duniya bhar
 * mein sab se zyada samjha jata hai. Sirf ElevenLabs ke labels se — sunna phir bhi zaroori hai (Play sample).
 * Teen par suggested:true (ho sake to mard aur aurat dono), sab se upar wali par recommended:true aur why.
 */
function markRecommended(voices) {
  const scored = voices.map((v) => {
    const why = [];
    let score = 0;
    if (v.english) { score += 40; why.push('English'); }
    if (/narrat|documentar|story|informative|educational/.test(v.use || '')) { score += 20; why.push('narration ke liye bani'); }
    else if (/conversational|social|news/.test(v.use || '')) score += 10;
    else if (/character|animation/.test(v.use || '')) score -= 8;
    if (/american/i.test(v.accent || '')) { score += 8; why.push('American lehja'); }
    else if (/british|australian|canadian|standard|transatlantic/i.test(v.accent || '')) score += 5;
    if (v.age === 'middle_aged' || v.age === 'middle aged' || v.age === 'young') score += 6;
    if (/warm|friendly|clear|calm|upbeat|confident|casual|professional|pleasant|natural/.test(v.style || '')) { score += 10; why.push('saaf, dostana'); }
    return { ...v, score, why: why.join(' · ') };
  });
  const eng = scored.filter((v) => v.english).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const top = [];
  const add = (v) => v && !top.includes(v.id) && top.push(v.id);
  add(eng[0]);
  add(eng.find((v) => v.gender && eng[0]?.gender && v.gender !== eng[0].gender)); // ek doosri jins ki awaaz bhi
  for (const v of eng) if (top.length < 3) add(v);
  return scored.map((v) => ({ ...v, suggested: top.includes(v.id), recommended: v.id === top[0] }));
}
const sortVoices = (voices) => markRecommended(voices).sort((a, b) => Number(b.recommended) - Number(a.recommended) || Number(b.suggested) - Number(a.suggested) || (a.suggested && b.suggested ? b.score - a.score : 0) || Number(b.english) - Number(a.english) || a.name.localeCompare(b.name));

/**
 * Kai lines ek hi "take" mein (Text to Dialogue, with-timestamps): awaaz ek jaisi rehti hai aur har line ka waqt milta hai.
 * lines: [{ text, mood }] → { buffer (mp3, sab lines), segments: [{ start, end } | null] har line ke liye, model }
 * strict:true → sirf diya hua model (ek video ke beech model na badle). settings: { stability 0|0.5|1 }
 * Yaad rahe (asli test, Dec 2026): eleven_v3 previous_text / next_text par 400 deta hai; hawala sirf v4 ko jata hai.
 * lines mein section bhi ho aur paragraphs:true ho to saath wali lines ek input mein jati hain (upar "paragraph tareeqa");
 * tab bhi segments har LINE ke liye hote hain, aur by batata hai waqt kahan se aaya ('alignment' | 'share' | 'none').
 * tries: connection / 5xx par kitni koshish (test mein 1, taake ek request do dafa na lage). raw:true → jawab awaaz ke baghair bhi.
 * live:true → MOCK mein bhi asli rasta (tools/check.js nakli fetch ke saath isi se guzarta hai).
 */
async function ttsLines({ voiceId, lines, model, settings = {}, prev = '', next = '', strict = false, paragraphs = false, tries = 3, raw = false, live = false }) {
  if (MOCK && !live) return { ...(await require('./mock').tts(lines.map((l) => l.text).join(' '))), segments: lines.map(() => null) };
  const key = needKey('eleven');
  const want = TTS_MODELS.includes(model) ? model : TTS_MODELS[0];
  const order = strict ? [want] : [want, ...TTS_MODELS.filter((m) => m !== want)];
  let last = '';
  for (const m of order) {
    const { body, paras } = dialogueBody({ voiceId, lines, model: m, settings, prev, next, paragraphs: paragraphs === true });
    const res = await fetchRetry(
      'https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_128',
      { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body), timeout: 240e3 },
      'ElevenLabs',
      tries,
    );
    if (res.ok) {
      const j = await res.json();
      const buffer = Buffer.from(j.audio_base64 || '', 'base64');
      if (buffer.length > 500) {
        const { segments, by } = readDialogue(j, lines, paras);
        if (paras && by !== 'alignment') log(`voice: KHABARDAR harfon ka waqt istemal ke qabil nahi (${by === 'share' ? 'paragraph ka waqt harfon ke hisaab se baanta' : 'koi waqt nahi mila'}) — dobara record nahi kiya`);
        const sent = body.inputs.reduce((n, x) => n + cpLen(x.text), 0);
        return { buffer, segments, model: m, by, sent, inputs: body.inputs.length, ...(paras ? { paras } : {}), ...(raw ? { raw: { ...j, audio_base64: undefined } } : {}) };
      }
      last = 'khaali awaaz wapas aayi';
    } else {
      last = await errText(res);
    }
    log(`voice: ${m} se nahi bani (${res.status}) — ${last.slice(0, 200)}`);
    if ([401, 402, 403, 429].includes(res.status)) break;
  }
  if (/quota|credit|insufficient|exceeds/i.test(last)) throw new UserError(`ElevenLabs ke credits khatam (${last.slice(0, 100)}). Plan upgrade karein.`, 402);
  if (/401|invalid api key|unauthorized/i.test(last)) throw new UserError('ElevenLabs ki key ghalat hai.', 401);
  throw new Error(`Awaaz nahi bani (ElevenLabs ${last})`);
}

/** Ek line ki awaaz (sample ke liye). Wapas: { buffer (mp3), model } */
async function tts({ voiceId, text, mood, model, settings = {} }) {
  const { buffer, model: used } = await ttsLines({ voiceId, lines: [{ text, mood }], model, settings });
  return { buffer, model: used };
}

/** ElevenLabs characters ka andaza paison mein (Creator plan: ~$22 / 100k chars) */
const estVoiceUsd = (chars) => Math.round((chars / 100000) * 22 * 100) / 100;

/**
 * Kya is video (ya akeli Short) ki pehle wali awaaz hi chalegi — dobara record nahi hoti, kuch kharch nahi hota?
 * Tab, jab wahi awaaz, wahi model, wahi tareeqa (paragraph tareeqa sirf asli `true` ginta hai) aur har line ke wahi lafz
 * hon, aur har line ki file ka link mojood ho.
 * Yeh usool EK hi jagah hai, taake do jagah alag alag na ho jaye: awaaz ka qadam (steps/voice.js makeVoice) isi se
 * faisla karta hai ke dobara record karna hai ya nahi, aur awaaz ka hisaab (guards.js needVoiceBudget) isi se jaanta hai
 * ke characters lagenge ya nahi. Pehle dono mein alag likha tha: yahan "tareeqa" wali shart aayi to guards.js peeche reh
 * gaya — woh "kuch nahi lagega" kehta aur qadam poori awaaz dobara banata, hisaab dekhe baghair.
 * Adhoora record (audio.partial) kabhi "poori awaaz" nahi: us ki rakhi hui lines reusableLines deta hai.
 * redo: dashboard ka "Redo voice" (make from voice) — wahan awaaz usi model ki honi chahiye jo ab chuna hua hai (storedLines).
 */
function audioReusable(video, settings, { redo = false } = {}) {
  const old = video?.audio;
  const kept = old && !old.partial ? storedLines(video, settings, false, redo) : null;
  return Boolean(kept) && (video.script?.lines || []).every((l) => kept.has(l.id));
}

/**
 * Adhoore record (audio.partial: awaaz ke qadam mein kuch lines ki file nahi bani ya rakhi na ja saki, steps/voice.js)
 * ki kaun si lines dobara record NAHI hongi — Map(id → audio ki line). Wahi usool line dar line: wahi narrator, wahi model,
 * wahi tareeqa, line ka link mojood aur us ke lafz script ki line ke lafz. Un ke paise dobara kabhi nahi lagte; sirf baqi
 * lines record hoti hain, aur awaaz ka hisaab (guards.js needVoiceBudget) bhi sirf unhi ke characters maangta hai.
 * Poori bani hui awaaz (partial nahi) par yeh khaali hai: woh ya poori chalti hai (audioReusable) ya poori dobara banti
 * hai, pehle jaisa — purani Blob wali videos ki lines (store band) kabhi nayi awaaz mein na mil jayen.
 */
function reusableLines(video, settings) {
  return (video?.audio?.partial === true && storedLines(video, settings, true)) || new Map();
}

/**
 * Record ki jo lines script se milti hain (link + wahi lafz), jab awaaz wahi narrator / model / tareeqa ho; warna null.
 * Model: poori awaaz (audioReusable) par jis model se bani (audio.model) wahi chuna hua hona chahiye. Adhoore record
 * (partial) par woh model ginta hai jo MAANGA gaya tha (audio.want_model, steps/voice.js likhta hai): pehli take par
 * chuna hua model (v4) ElevenLabs ki ghalti (500 / 503) par na chale to awaaz doosre model (v3) se banti hai, aur poori
 * video usi se (makeVoice strict). Pehle yahan audio.model dekha jata tha: aisa adhoora record agli dafa kabhi istemal na
 * hota, poori script (~8,800 characters) dobara lagti aur naye upload purani paid files bhi mita dete (money review,
 * 2026-12-15, finding 1). Baqi lines rakhe hue record ke model (audio.model) se hi banti hain, is liye awaaz ek jaisi
 * rehti hai. Purana adhoora record (want_model ke baghair): audio.model. Adhoore record par jis model se bani (audio.model)
 * woh bhi chalta hai: v3 se bani adhoori awaaz ke baad owner setting hi v3 kar de to woh lines nahi phenki jatin.
 * Poori awaaz par bhi dono (2026-12-15 ki doosri jaanch, F2): v4 chuna tha, ElevenLabs ne v3 se poori banayi (model v3,
 * want_model v4) — pehle woh kabhi dobara istemal na hoti: awaaz likhne aur qadam "done" likhne ke beech database ka jhatka,
 * ya Retry, aur poori script (~8,800 characters) dobara. Sirf "Redo voice" (redo) mein maanga hua model kaafi nahi: owner
 * ne dobara maangi hai, to awaaz usi model se banti hai jo ab chuna hua hai (audio.model === chuna hua).
 */
function storedLines(video, settings, partial = false, redo = false) {
  const scriptText = (l) => (l ? l.text_ur || l.text_roman || '' : ''); // script ki line ke woh lafz jo awaaz parhti hai (steps/voice.js textOf)
  const old = video?.audio;
  const v = settings?.voice || {};
  const want = TTS_MODELS.includes(v.model) ? v.model : TTS_MODELS[0];
  // MOCK (laptop, selftest) mein nakli awaaz ka model "mock" hota hai: us poori awaaz par model nahi dekha jata. Koi asli
  // model likha ho (check ke records) to MOCK mein bhi asli usool; adhoore record par hamesha asli usool
  const fake = MOCK && old?.model === 'mock';
  const modelOk = partial ? old?.want_model === want || old?.model === want : fake || old?.model === want || (!redo && old?.want_model === want);
  if (!old || old.voice_id !== v.voice_id || !modelOk || (old.paragraphs === true) !== (v.paragraphs === true)) return null;
  const had = new Map((old.lines || []).filter(Boolean).map((a) => [a.id, a]));
  const out = new Map();
  for (const l of video.script?.lines || []) {
    const a = had.get(l.id);
    if (a && a.url && a.text === scriptText(l)) out.set(l.id, a);
  }
  return out;
}

/**
 * Render se pehle: awaaz poori hai? Wapas '' (haan) ya wajah — adhoori awaaz (audio.partial), ya script ki koi line jis ki
 * awaaz record par nahi. Aisi video render ho kar "ready" ho jati aur us ki lines khamosh hotin (steps/render.js aur
 * steps/short.js inkaar karte hain; money review 2026-12-15, finding 5).
 */
function voiceGap(video) {
  const have = new Set((video?.audio?.lines || []).filter(Boolean).map((a) => a.id));
  const n = (video?.script?.lines || []).filter((l) => !have.has(l.id)).length;
  if (n) return `${n} lines ki awaaz nahi`;
  return video?.audio?.partial === true ? 'adhoori awaaz' : '';
}

module.exports = { voiceGap, elevenVoices, ensureNarratorVoices, tts, ttsLines, moodTag, estVoiceUsd, TTS_MODELS, paragraphsOf, paraMood, dialogueBody, lineTimes, shareTimes, readDialogue, cpLen, audioReusable, reusableLines };
