'use strict';
/**
 * short.js — "Short only": akeli Short (9:16, 35–50 second), schedule se bahar.
 * Malik, 2026-12-14 (Ideas page par): "yahan mere paas bas short video ka bhi option hona chahiye jo main kabhi bhi
 * upload kar sakun apne schedule ke ilawa" aur "short create video ke bhi topic show ho rahe hon trending".
 *
 * Record wahi video record hai, bas kind: 'short' (state.isShort). Qadam wahi chhe hain aur wahi naam (research →
 * script → voice → visuals → render → seo), is liye "Retry", "Redo voice" aur "Replace clip" waise hi chalte hain.
 * Awaaz aur clips ka code lambi video wala hai; baqi chaar qadam yahan (run.js make() kind dekh kar inhein lagata hai):
 *   research  halki: ek hi hairat-angez sachi baat aur us ke 8–12 saboot (na chale to lambi video wali research)
 *   script    9–13 chhoti lines, 100–120 lafz; pehli line hook, aakhri line sawal. Awaaz ka kharcha: lafzon ke ~520
 *             characters + har line ka lehje wala tag (~30) = ElevenLabs ke ~850 characters (state.SHORT_EST_CHARS)
 *   render    SIRF 1080x1920 Short: captions, logo, bare number, end card (brand action wala ~3.4 sec, "Subscribe
 *             zaroor karein"; na ho to 3 sec ka saada). Lambi video, intro/outro,
 *             shuru ka sawal (cold open) aur mohar nahi.
 *   seo       title (<=60), teen line ki description (+ tasveeron aur music ka credit), tags aur 3–5 hashtags (#Shorts),
 *             YouTube ki asli searches se (lib/shortseo.js).
 *             Thumbnail nahi banta.
 * Record ki shakal lambi video jaisi rakhi hai taake Storage, safai aur "Shorts to upload" waise hi chalein:
 * render.shorts[0] = yahi Short (file videos/<id>/short-1.mp4), seo.titles[0] = us ka title, seo.shorts[0] = { title,
 * description }. render.final_url khaali rehta hai.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { llmJson, provider } = require('../lib/llm');
const prompts = require('../lib/prompts');
const { wikiExtract } = require('../lib/sources');
const { research: fullResearch } = require('./research');
const { cleanScript } = require('./script');
const { buildPlan, applyFx, keyOf, QUIZ_WAIT } = require('../lib/fx');
const Seg = require('../lib/segments'); // Wild IQ ka khaas hissa: akeli Short ki pehli line quiz
const { moodTag, voiceGap, reusableLines } = require('../lib/voice');
const US = require('../lib/units'); // miles, pounds (malik 2026-12-30)
const R = require('../lib/render');
const F = require('../lib/ffmpeg');
const { putFile, downloadTo } = require('../lib/files');
const { CATEGORIES, byId } = require('../lib/categories');
const { withTmp, log, words, ROOT, MOCK, UserError } = require('../lib/core');
const safety = require('../lib/safety'); // truth and safety: code rules + the AI second pass
const Shop = require('../lib/shop'); // "Buy it here" links from the owner's library (Settings → Shop links)

// AI se 100–120 lafz maangte hain; 75 se kam ya 130 se zyada ho to ek dafa aur. 130 lafz ≈ 46 sec awaaz + lines ke waqfe
// (13 x 0.35) ≈ 50 sec: is se lambi script ki lines render mein katne lagti hain (MAX_SEC), aur kati hui line ki awaaz zaya.
const WORDS = { min: 60, max: 95, low: 45, high: 105 }; // English: 60–95 words ≈ 25–40 s of voice
const WPS = 2.6; // English words per second (estimate only) // awaaz ki raftaar, lafz/second (eleven_v4, 2026-12-08 wali video: 1,160 lafz ~404 second) — sirf andaze ke liye
const MIN_FACTS = 4;
const END_SEC = 3; // end card (renderShort) — andaze ke liye; brand wala card ~3.4 sec (brandfx.SE.dur)
const MAX_SEC = 52; // lines ki hadd: + end card (3–3.4) = 55–55.4 second ki Short. (renderShort khud 59 − card sec ke baad ki lines kaat deta hai — aakhri sawal hi kat jata.)
const END_LINE = 'Subscribe for more animal facts'; // akeli Short ka end card: "Poori video channel par" yahan jhoot hota

const r2 = (x) => Math.round(x * 100) / 100;
const textOf = (l) => l.text_ur || l.text_roman || '';
const countWords = (lines) => lines.reduce((n, l) => n + words(textOf(l)), 0);
const countChars = (lines) => lines.reduce((n, l) => n + textOf(l).length, 0);
const latin = (s, max) => String(s ?? '').replace(/[^\x20-\x7E]/g, ' ').replace(/[{}\\<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
/** Lafz ke beech se na kate */
function cut(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  const at = head.lastIndexOf(' ');
  return (at > max * 0.5 ? head.slice(0, at) : t.slice(0, max)).replace(/[\s,;:|-]+$/, '');
}

/* ------------------------------------------------------------ research */

function cleanResearch(out, wikiText) {
  const d = US.deep(out.data || {});
  const facts = (Array.isArray(d.facts) ? d.facts : []).filter((f) => f && f.fact).map((f) => ({ fact: String(f.fact).slice(0, 400), source: String(f.source || '').slice(0, 300), confidence: ['high', 'medium', 'low'].includes(f.confidence) ? f.confidence : 'medium' }));
  const urls = new Set([...(out.sources || []).map((s) => s.url), ...facts.map((f) => f.source)].filter((u) => /^https?:\/\//i.test(u)));
  const tc = d.title_check && typeof d.title_check === 'object' ? d.title_check : null;
  const list = (x, n) => (Array.isArray(x) ? x : []).slice(0, n);
  return {
    title_check: tc ? { claim: String(tc.claim || '').slice(0, 300), verdict: ['true', 'partly', 'false'].includes(tc.verdict) ? tc.verdict : 'partly', explain: String(tc.explain || '').slice(0, 600) } : null,
    summary: String(d.summary || '').slice(0, 2000),
    facts,
    hacks: list(d.hacks, 4).filter((h) => h && h.name),
    products: list(d.products, 8).map((p) => String(p).slice(0, 60)),
    timeline: list(d.timeline, 10),
    people_places: list(d.people_places, 12),
    visual_entities: list(d.visual_entities, 12),
    twists: list(d.twists, 4),
    open_questions: list(d.open_questions, 4),
    sensitivity: d.sensitivity || {},
    sources: [...urls].slice(0, 12),
    provider: out.model || provider(),
    wiki_chars: wikiText.length,
    light: true, // Short wali halki research
  };
}

/** Malik ki apni likhi hui Short (lib/ownshort.js): baat us ki, research nahi hoti (sach / safety ki jaanch script ke qadam mein) */
const isOwn = (video) => Boolean(video?.own_script?.text);

/** Halki research: Wikipedia ka text + ek AI sawal (search ke saath; na chale to us ke baghair). Kam facts → lambi video wali research. */
async function research(video, settings) {
  const idea = video.idea;
  if (isOwn(video)) return { ...cleanResearch({ data: { summary: 'Aap ki apni likhi hui script — is par robot research nahi karta.' }, model: 'own' }, ''), own: true };
  const system = prompts.system(settings.channel);
  try {
    let wikiText = '';
    try {
      const { data } = await llmJson({ kind: 'entities', system, prompt: prompts.entities({ idea }), temperature: 0.2 });
      const titles = (Array.isArray(data?.wikipedia) ? data.wikipedia : []).slice(0, 3);
      const texts = MOCK ? [] : await Promise.all(titles.map((t) => wikiExtract(t)));
      wikiText = texts.filter(Boolean).join('\n\n');
      log(`short research: wikipedia ${titles.length} titles, ${wikiText.length} chars`);
    } catch (e) {
      log('short research wiki', e.message);
    }
    const ask = (grounded) => llmJson({ kind: 'research', system, prompt: prompts.shortResearch({ idea, wikiText, grounded }), grounded, temperature: 0.3 });
    const out = await ask(true).catch((e) => {
      log('short research: search ke saath nahi chali, us ke baghair —', e.message);
      return ask(false);
    });
    const r = cleanResearch(out, wikiText);
    if (r.facts.length + r.hacks.length < MIN_FACTS) throw new Error(`sirf ${r.hacks.length} hacks, ${r.facts.length} facts`);
    if (r.title_check) log(`short research: topic ka dawa "${r.title_check.claim.slice(0, 120)}" → ${r.title_check.verdict}`);
    log(`short research: ${r.facts.length} facts, ${r.sources.length} sources`);
    return r;
  } catch (e) {
    log(`short research: halki research nahi bani (${e.message}) — lambi video wali research`);
    return fullResearch(video, settings);
  }
}

/* -------------------------------------------------------------- script */

/** AI ka jawab → saaf script (lines ke ids L1…, title, upar wale lafz). Lines lambi video wale cleanLine se hi guzarti hain. */
function shape(d, idea) {
  const lines = cleanScript({ lines: Array.isArray(d?.lines) ? d.lines : [] }, 0).lines;
  const title = cut(String(d?.title_roman || idea.title_roman || '').replace(/[<>]/g, '').replace(/\s*#shorts?\b/gi, ''), 60);
  let hook = latin(d?.hook_text, 40).toUpperCase();
  if (hook.length < 4) hook = cut(latin(lines[0]?.text_roman, 200), 34).toUpperCase();
  return {
    title,
    title_en: cut(String(d?.title_en || '').replace(/[<>]/g, ''), 100),
    hook,
    category: CATEGORIES.some((c) => c.id === d?.category && !c.special) ? d.category : '',
    comment_question: String(d?.comment_question || '').slice(0, 300),
    products: [...new Set((Array.isArray(d?.products) ? d.products : []).map((p) => String(p || '').trim().slice(0, 60)).filter(Boolean))].slice(0, 8),
    lines,
  };
}
/** Maangi hui lambai se kitni door (kam = behtar). Lambi script zyada buri: us ki lines katti hain. */
function miss(s) {
  const w = countWords(s.lines);
  return (s.lines.length < 5 ? 50 : 0) + (w < WORDS.min ? WORDS.min - w : w > WORDS.max ? (w - WORDS.max) * 1.5 : 0);
}

/**
 * A Short that came out too long: drop lines from the end side (never the hook, never the last two lines: the result
 * and the question). Returns { lines, dropped }.
 */
function trimLong(lines, { over = (ls) => countWords(ls) > WORDS.high, min = 6 } = {}) {
  const out = lines.slice();
  const dropped = [];
  while (over(out) && out.length > min) {
    // a step line is the hack itself: drop the "why it works" / extra lines first
    let k = -1;
    const first = out[0]?.quiz ? 2 : 1; // quiz ka jawab (line 2) kabhi nahi katta
    for (let i = out.length - 3; i >= first; i--) {
      if (!out[i].step) {
        k = i;
        break;
      }
    }
    if (k < 0) k = out.length - 3;
    if (k < first) break;
    dropped.push(out.splice(k, 1)[0]);
  }
  return { lines: out, dropped };
}

/** The safety pass on a Short: its one hack through the code rules and the AI second pass. Returns { ok, why, tip }. */
async function safeShort(s, idea, system, ask = llmJson) {
  const text = s.lines.map((l) => l.text_roman).join(' ');
  const res = await safety.checkHacks([{ id: 'H1', name: s.title || idea.title_roman || 'hack', text }], { title: s.title, category: idea.category || s.category, system, ask });
  const d = res.dropped[0];
  return d ? { ok: false, why: d.why, by: d.by } : { ok: true, tip: res.fixes.get('H1') || '' };
}

/**
 * The Short's script. Returns { script, idea }: idea gets only what was empty (the group of an own topic, the
 * English title) — the topic's name stays what the owner wrote or chose.
 */
async function writeScript(video, settings, io = {}) {
  const llmJson = io.llm || require('../lib/llm').llmJson;
  if (isOwn(video)) return writeOwn(video, settings, llmJson);
  const idea = video.idea || {};
  const system = prompts.system(settings.channel);
  const seg = await Seg.forVideo(video, { short: true });
  log(`short script: khaas hissa — ${seg.name}`);
  const ask = async (extra = '') => {
    const { data: raw } = await llmJson({ kind: 'shortscript', quality: true, system, temperature: 0.8, prompt: prompts.shortScript({ idea, research: video.research, wordsMin: WORDS.min, wordsMax: WORDS.max, settingsCats: idea.custom ? null : settings.categories, segment: seg.id }) + extra });
    const data = US.deep(raw); // AI ne phir bhi km / kg likha ho: code miles / pounds karta hai
    const out = shape(data, idea);
    // quiz line ke bajaye script ke upar likha ho (AI ki aam ghalti): pehli line par laga do
    if (out.lines[0] && !out.lines.some((l) => l.quiz) && Seg.cleanQuiz(data?.quiz)) out.lines[0].quiz = Seg.cleanQuiz(data.quiz);
    const vs = idea.style === 'versus' ? Seg.cleanVersus(data?.versus) : null; // "Kaun jeetega?" ka score board
    if (vs) out.versus = vs;
    return out;
  };
  let s = await ask();
  let w = countWords(s.lines);
  const why = s.lines.length < 5 || w < WORDS.low ? 'short' : w > WORDS.high ? 'long' : '';
  if (why) {
    log(`short script: ${s.lines.length} lines, ${w} words (${WORDS.min}–${WORDS.max} chahiye) — dobara`);
    const extra =
      why === 'short'
        ? `\n\nIMPORTANT: your previous answer had only ${w} English words in ${s.lines.length} lines. That is too short. Write ${WORDS.min} to ${WORDS.max} English words in 6 to 10 lines.`
        : `\n\nIMPORTANT: your previous answer had ${w} English words. That does not fit in a Short. Write at most ${WORDS.max} English words in 6 to 10 lines: keep the hook, the steps, the result and the closing question.`;
    const again = await ask(extra).catch((e) => (log('short script: dobara wala jawab nahi bana —', e.message), null));
    if (again && miss(again) < miss(s)) s = again;
  }
  if (s.lines.length < 5) throw new Error(`Short ki script mein sirf ${s.lines.length} lines; dobara chalayein.`);
  // quiz channel ka hook hai: AI ne "quiz" field nahi di (2026-12-23 ki asli Short) to ek dafa saaf lafzon mein dobara
  if (seg.quiz && !s.lines[0]?.quiz) {
    log('short script: AI ne quiz nahi diya — ek dafa dobara maang rahe hain');
    const again = await ask('\n\nIMPORTANT: your previous answer had no "quiz" field. Line 1 MUST be the quiz question with the options said aloud, and line 1 MUST carry the "quiz" field exactly as described above: "q", "options", "answer" as a number (0 = the first option) and "fact".').catch((e) => (log('short script: quiz wala dobara jawab nahi bana —', e.message), null));
    if (again && again.lines.length >= 5 && again.lines[0]?.quiz) s = again;
  }
  // safety: the one hack through the code rules and the AI second pass; unsafe / untrue = once more with the reason
  let check = await safeShort(s, idea, system, llmJson).catch((e) => {
    throw new UserError(`Safety check nahi chala (${e.message}). Dobara chalayein.`);
  });
  const dropped = [];
  if (!check.ok) {
    dropped.push({ name: s.title, why: check.why, by: check.by });
    log(`short script: SAFETY — fact rad: "${s.title}" (${check.why}) — doosra fact mangwa rahe hain`);
    const again = await ask(`\n\nIMPORTANT: the fact in your previous answer was rejected by our safety and truth check: ${check.why}. Choose a DIFFERENT fact on this topic that is surely true and safe, and write the Short again.${seg.quiz ? ' Line 1 is again the quiz and carries the "quiz" field.' : ''}`).catch(() => null);
    if (again && again.lines.length >= 5) {
      s = again;
      check = await safeShort(s, idea, system, llmJson);
    }
    if (!check.ok) throw new UserError(`Is topic par sahi aur safe fact nahi mila (${check.why}). Doosra topic chunein.`);
  }
  if (check.tip) {
    // the missing safety tip: one short line before the result
    const at = Math.max(1, s.lines.findIndex((l) => l.section === 'payoff'));
    const t = `Safety tip: ${check.tip.replace(/^safety tip:\s*/i, '').replace(/\.?$/, '.')}`.slice(0, 120);
    s.lines.splice(at > 0 ? at : s.lines.length - 1, 0, { ...s.lines[Math.max(0, at - 1)], section: 'body', step: 0, text_ur: t, text_roman: t, mood: 'serious', visual: { ...s.lines[Math.max(0, at - 1)].visual, card: 'SAFETY TIP' } });
    log('short script: safety tip laga');
  }
  // Quiz HAMESHA (malik 2026-12-24, beaver Short bd2d: safety ne pehla fact rad kiya, naye jawab mein quiz nahi tha aur kisi
  // ne dobara nahi poocha). Ab sirf quiz ki ek nayi pehli line likhwate hain; woh bhi na bane to awaaz se pehle ruk jao.
  let head = seg.head;
  let segId = seg.id;
  if (seg.quiz && !s.lines[0]?.quiz && (!MOCK || io.llm)) {
    log('short script: quiz ab bhi nahi — sirf quiz ki pehli line alag se likhwa rahe hain');
    const q = await quizLine({ title: s.title, lines: s.lines, settings, ask: llmJson, tries: 3 });
    if (!q.line) throw new UserError(`Is Short ka quiz nahi ban saka (${q.why}). Robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Thori der baad Retry dabayein.`, 503);
    s.lines.unshift(q.line);
    segId = 'quiz';
    head = Seg.byId('quiz').head;
  }
  // still long: drop extra lines before the result (never a step first)
  const trim = trimLong(s.lines);
  s.lines = trim.lines;
  if (trim.dropped.length) log(`short script: ${trim.dropped.length} line nikali (lambai ${WORDS.high} words se zyada thi): ${trim.dropped.map((l) => String(l.text_roman || '').slice(0, 40)).join(' | ')}`);
  s.lines.forEach((l, i) => (l.id = `L${i + 1}`));
  // quiz sirf pehli line par (aur doosri line ho jo jawab de)
  s.lines = s.lines.map((l, i) => {
    if (!l.quiz) return l;
    const { quiz, ...rest } = l;
    return i === 0 && s.lines.length > 1 ? { ...rest, quiz: { ...quiz, head } } : rest;
  });
  log(`short script: ${s.lines[0]?.quiz ? `quiz "${s.lines[0].quiz.q}" (${s.lines[0].quiz.options.join(' / ')})` : 'quiz nahi bana (AI ne nahi diya)'}`);
  return record(s, video, { segId, dropped, tip: check.tip });
}

/** Saaf script → video record ka "script" + idea (robot ki likhi aur malik ki likhi, dono) */
function record(s, video, { segId = '', dropped = [], tip = '', extra = {} } = {}) {
  const idea = video.idea || {};
  const w = countWords(s.lines);
  const chars = countChars(s.lines);
  const sent = s.lines.reduce((n, l) => n + `${moodTag(l.mood)} ${textOf(l)}`.trim().length, 0); // what ElevenLabs gets: every line + its tone tag
  const seconds = Math.round(w / WPS + s.lines.length * R.GAP + END_SEC);
  const title = s.title || cut(idea.title_roman || 'Short', 60);
  log(`short script: "${title}" — ${s.lines.length} lines, ${w} words (~${seconds} sec), voice: ${chars} characters, with tags ${sent}, top "${s.hook}"`);
  const script = {
    kind: 'short',
    segment: segId,
    title_working: title,
    title_en: s.title_en || title,
    title_changed: false,
    promise: String(video.research?.title_check?.claim || idea.angle || '').slice(0, 400),
    hook: s.hook,
    ...(s.versus ? { versus: s.versus } : {}),
    lines: s.lines,
    chapters: [],
    // the whole script is one Short: renderShort gets this piece
    shorts: [{ title_roman: title, hook: s.hook, from: 'L1', to: `L${s.lines.length}` }],
    products: s.products,
    comment_question: s.comment_question,
    words: w,
    chars,
    voice_chars: sent,
    est_seconds: seconds,
    est_minutes: Math.round((seconds / 60) * 10) / 10,
    safety: { checked: 1 + dropped.length, kept: 1, dropped, tips: tip ? 1 : 0, at: new Date().toISOString() },
    ...extra,
  };
  const known = CATEGORIES.some((c) => c.id === idea.category);
  return { script, idea: { ...idea, category: known ? idea.category : s.category || byId('').id, title_en: idea.title_en || s.title_en || '' } };
}

/**
 * Malik ki apni likhi hui Short ("Paste your script" → Create Short, 2026-12-29). Lines code banata hai (lib/ownshort.js):
 * malik ka ek lafz bhi na badalta hai na nikalta hai. AI sirf un ke gird ki cheezein bharta hai: lehja, manzar, upar ke
 * lafz, category (prompts.ownShort). Quiz sirf jab malik ki pehli line khud options bolti ho. Baat sach / safe na ho ya
 * script lambi ho to awaaz se pehle ruk kar wajah batata hai.
 */
async function writeOwn(video, settings, llm) {
  const own = require('../lib/ownshort').parseOwn(video.own_script.text, video.own_script.title);
  if (own.why) throw new UserError(own.why);
  const idea = video.idea || {};
  const system = prompts.system(settings.channel);
  const ids = own.lines.map((l, i) => ({ ...l, id: `L${i + 1}` }));
  log(`short script (malik ki): ${ids.length} lines, ${own.words} words${own.notes ? `, clips ki hidayat: "${own.notes.slice(0, 160)}"` : ''}`);
  const { data } = await llm({ kind: 'ownshort', system, temperature: 0.3, prompt: prompts.ownShort({ title: own.title, lines: ids, notes: own.notes, settingsCats: settings.categories }) });
  const by = new Map((Array.isArray(data?.lines) ? data.lines : []).map((x) => [String(x?.id || ''), x]));
  const s = shape({
    title_roman: own.title,
    title_en: own.title,
    hook_text: own.screen || data?.hook_text,
    category: data?.category,
    products: data?.products,
    comment_question: data?.comment_question || (ids[ids.length - 1].text.endsWith('?') ? ids[ids.length - 1].text : ''),
    lines: ids.map((l, i) => {
      const x = by.get(l.id) || {};
      return { section: l.section, text: l.text, mood: x.mood, step: 0, visual: { type: 'scene', scene: x.scene || '', card: i && i < ids.length - 1 ? x.card || '' : '' } };
    }),
  }, idea);
  const quiz = /\bor\b[^?]*\?/i.test(ids[0].text) && ids.length > 1 ? Seg.cleanQuiz(data?.quiz, Seg.byId('quiz').head) : null;
  if (quiz) s.lines[0].quiz = { ...quiz, head: Seg.byId('quiz').head };
  const check = await safeShort(s, idea, system, llm).catch((e) => {
    throw new UserError(`Safety check nahi chala (${e.message}). Dobara chalayein.`);
  });
  if (!check.ok) throw new UserError(`Aap ki script mein yeh baat sahi ya safe nahi: ${check.why}. Script theek kar ke dobara paste karein. Robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga.`);
  if (check.tip) log(`short script (malik ki): safety ka mashwara (script mein nahi joda): ${check.tip}`);
  return record(s, video, { segId: quiz ? 'quiz' : '', extra: { own: true, ...(own.notes ? { notes: own.notes } : {}) } });
}

/* -------------------------------------------------------------- bani hui Short mein quiz */

/**
 * Sirf quiz ki EK nayi pehli line (sawal + teen jaanwar + quiz field): addQuiz (bani hui Short) aur writeScript (script mein
 * quiz na aaya ho). Wapas { line (bina id) ya null, why }.
 */
async function quizLine({ title, lines, settings, ask, tries = 2 }) {
  const seg = Seg.byId('quiz');
  const QC = require('../lib/quizclips');
  let why = '';
  for (let i = 0; i < tries; i++) {
    const extra = why ? `\n\nIMPORTANT: your previous answer was not usable: ${why}. Follow the rules exactly.` : '';
    const { data } = await ask({ kind: 'shortquiz', quality: true, system: prompts.system(settings.channel), temperature: 0.7, prompt: prompts.shortQuizLine({ title, lines: lines.map(textOf) }) + extra });
    const quiz = Seg.cleanQuiz(data?.quiz, seg.head);
    const text = String(data?.text || '').replace(/\s+/g, ' ').trim();
    const n = words(text);
    why = !quiz ? 'the "quiz" field was missing or wrong'
      : quiz.options.length !== 3 || !QC.animalOptions(quiz) ? 'the options must be exactly 3 animal names'
      : n < 6 || n > 24 ? `the line had ${n} words (10 to 18 wanted)`
      : safety.hardRule(text).length ? 'the line broke a safety rule'
      : '';
    if (why) {
      log(`quiz ki line: AI ka jawab nahi chala (${why})${i < tries - 1 ? ' — ek dafa dobara' : ''}`);
      continue;
    }
    const clean = cleanScript({ lines: [{ section: 'hook', text, mood: data.mood || 'curious', visual: { type: 'scene', scene: data.scene } }] }, 0).lines[0];
    return { line: { ...clean, quiz }, why: '' };
  }
  return { line: null, why };
}

const QUIZ_ID = 'L0'; // nayi pehli line ka id: purani lines ke ids aur un ki awaaz ki files (audio/L1.mp3 …) wahi rehti hain

/**
 * Bani hui Short ke shuru mein quiz (malik 2026-12-23: "mujhe isi video mai bhi chye, ya short mujhe acha laga hy").
 * AI sirf EK nayi line likhta hai (sawal + teen jaanwar, quiz field). Baqi lines, un ki awaaz aur un ki clips waisi hi:
 *   - awaaz "adhoori" (audio.partial) likhi jati hai → awaaz ka qadam sirf nayi line record karta hai (lib/voice.js
 *     reusableLines: wahi lafz, wahi narrator, wahi model = dobara paise nahi), ~100 characters;
 *   - clips ka qadam sirf nayi line aur quiz ke khanon ki clips dhoondta hai (steps/visuals.js: line ka sig wahi = clip wahi).
 * Narrator ya model Settings mein badal chuka ho to inkaar: warna poori awaaz dobara banti (paise).
 * Wapas { script, audio, need } — record par likhna aur qadam chalana run.js (addQuiz) ka kaam. io.llm: tests.
 */
async function addQuiz(video, settings, io = {}) {
  const old = video?.script?.lines || [];
  if (video?.script?.kind !== 'short' || old.length < 2) throw new UserError('Quiz sirf bani hui akeli Short mein jurta hai.');
  if (old.some((l) => l.quiz)) throw new UserError('Is Short mein quiz pehle se hai.');
  if (old.some((l) => l.id === QUIZ_ID)) throw new UserError('Is Short ke shuru mein pehle hi ek line jori ja chuki hai.');
  const audio = video.audio;
  const voiced = new Set((audio?.lines || []).filter((a) => a?.url).map((a) => a.id));
  if (!audio || audio.partial || old.some((l) => !voiced.has(l.id))) throw new UserError('Is Short ki awaaz poori nahi bani. Pehle "Retry" se Short poori karein, phir quiz jorein.');
  const seg = Seg.byId('quiz');
  const title = video.script.title_en || video.script.title_working || video.idea?.title_roman || '';
  const { line: made, why } = await quizLine({ title, lines: old, settings, ask: io.llm || llmJson });
  const line = made && { ...made, id: QUIZ_ID };
  if (!line) throw new UserError(`Quiz ki line nahi ban saki (${why}). Dobara dabayein.`);
  const lines = [line, ...old];
  // paise ki hifazat: purani HAR line ki awaaz dobara istemal honi chahiye (wahi narrator / model) — warna poori awaaz banti
  const next = { ...audio, partial: true };
  const kept = reusableLines({ ...video, script: { ...video.script, lines }, audio: next }, settings);
  if (kept.size !== old.length) throw new UserError('Settings → Voice ki awaaz ya model is Short ki awaaz se alag hai: quiz jorne par poori awaaz dobara banti. Settings mein wohi awaaz chunein jis se yeh Short bani thi, phir dobara dabayein.');
  const w = countWords(lines);
  const chars = countChars(lines);
  const tagged = (ls) => ls.reduce((n, l) => n + `${moodTag(l.mood)} ${textOf(l)}`.trim().length, 0); // jo ElevenLabs ko jata hai: lafz + lehje ka tag
  const seconds = Math.round(w / WPS + lines.length * R.GAP + END_SEC);
  const need = tagged([line]);
  log(`add quiz: "${textOf(line)}" — ${line.quiz.options.join(' / ')}, jawab ${line.quiz.options[line.quiz.answer]}; nayi awaaz sirf is line ki (${need} characters)`);
  const first = (video.script.shorts || [])[0] || {};
  const script = { ...video.script, segment: seg.id, lines, shorts: [{ ...first, from: QUIZ_ID, to: old[old.length - 1].id }], words: w, chars, voice_chars: tagged(lines), est_seconds: seconds, est_minutes: Math.round((seconds / 60) * 10) / 10, quiz_added_at: new Date().toISOString() };
  return { script, audio: next, need };
}

/* -------------------------------------------------------------- render */

/** Bare number: script ke apne "card" (koi AI sawal nahi). Shuru ka sawal (cold open) aur mohar Short mein nahi. */
function soloFx(video) {
  const lines = video.script.lines;
  const durs = new Map((video.audio?.lines || []).map((a) => [a.id, a.dur]));
  return { ...buildPlan(lines, null, (id) => durs.get(id), keyOf(lines)), cold: { lines: [], text: '' }, stamps: [] };
}

/** Script ki lines + un ki awaaz + un ke shots (steps/render.js jaisa), bare number lage hue */
function renderLines(video, fx) {
  const audio = new Map((video.audio?.lines || []).map((a) => [a.id, a]));
  const vis = new Map((video.visuals?.lines || []).map((v) => [v.id, v]));
  const QC = require('../lib/quizclips'); // quiz ke options ki chalti clips (run.js visuals → visuals.quizzes)
  const rows = applyFx(
    video.script.lines.map((l) => {
      const a = audio.get(l.id);
      const v = vis.get(l.id);
      const shots = v?.shots?.length ? v.shots.filter((x) => x?.url) : v?.url ? [{ kind: v.kind, url: v.url }] : [];
      const quizClips = QC.clipsOf(video, l);
      return { ...l, audio_url: a?.url, audio_dur: a?.dur, shots, ...(quizClips ? { quizClips } : {}) };
    }),
    fx,
  );
  // "Kaun jeetega?" ka score board: jawab ke BAAD wali line par aata hai (jawab ki line par quiz ka sunehra jawab hota
  // hai) aur us se agli line tak rehta hai; aakhri line (sawal) par kabhi nahi. Choti script (5 se kam) mein jawab ki line par.
  const vs = video.script.versus;
  const sl = video.script.lines;
  if (vs && sl.length >= 3) {
    const i = sl.length >= 5 ? 2 : 1;
    const hold = i + 1 < sl.length - 1 ? sl[i + 1].id : '';
    for (const r of rows) {
      if (r.id === sl[i].id) r.versus = vs;
      else if (hold && r.id === hold) r.versusHold = true;
    }
  }
  return QC.onRows(rows); // ginti ka waqfa aur jawab ki line bhi wohi clips (render.js: teeno ek hi silsila)
}

/**
 * Lines MAX_SEC se lambi na hon (awaaz andaze se sust nikli ho). renderShort hadd ke baad ki lines kaat deta hai, yani
 * aakhri sawal hi kat jata — is liye yahan jawab aur sawal se pehle wali lines nikalti hain: aakhri do lines (jawab,
 * sawal) kabhi nahi, aur 5 se kam lines kabhi nahi. Wapas { lines, dropped: [ids] }.
 * Lambai wahi ginti jati hai jo render mein hogi: har line ki awaaz + us ke baad ka asli waqfa (R.setPauses: usi hisse
 * mein 0.2 s, naya hissa / aakhir 0.5 s — purana 0.35 s nahi). Line nikalne par waqfe dobara lagte hain, kyunke us se
 * pehle wali line ke baad ab koi aur line aati hai. Lines par gap yahin lag jata hai (render ko alag se nahi lagana).
 * audio_dur woh hona chahiye jo render mein chalega: asli render mein awaaz ki safai ke BAAD wala (dekho prepare).
 */
function fitLines(lines, max = MAX_SEC) {
  if (lines.some((l) => l.quiz)) max -= QUIZ_WAIT; // quiz ke baad 3 sec ki ulti ginti bhi Short ki hadd mein
  // ayat / hadith aur un ka hawala kabhi akela nahi katta (trimLong)
  const t = trimLong(lines, { over: (ls) => R.setPauses(ls).reduce((n, l) => n + R.lineDur(l), 0) > max, min: 5 });
  return { lines: t.lines, dropped: t.dropped.map((l) => l.id) };
}

/**
 * Render ki lines tayyar: files utaro → awaaz ki safai (R.tidyVoice har line ke siron ki khamoshi kaat'ta hai, asli
 * awaaz par ~0.5 s fi line) → tab faisla ke kaun si lines MAX_SEC mein aati hain (fitLines).
 * Pehle yeh faisla safai se PEHLE hota tha, kachi lambai aur purane 0.35 s ke waqfe par: jo line safai ke baad aaram se
 * aa jati woh bhi nikal jati thi — aur us ki awaaz ke characters lag chuke hote hain. Is ke liye sab lines ki files
 * utarti hain (zyada se zyada 13), nikalne wali ki bhi.
 * Safai na ho sake (ffmpeg ki ghalti) to kachi lambai par faisla hota hai: Short is wajah se nahi rukti.
 * io: fetchAssets / tidyVoice (asal mein lib/render.js ke; tools/check.js nakli deta hai). Wapas { lines, dropped }.
 */
async function prepare(dir, lines, io = R) {
  const assets = await io.fetchAssets(dir, lines);
  try {
    await io.tidyVoice(dir, assets);
  } catch (e) {
    log('short render: awaaz ki safai nahi hui —', String(e.message).slice(0, 200));
  }
  return fitLines(assets);
}

function timesOf(rows) {
  let t = 0;
  return rows.map((a) => {
    const d = R.lineDur(a);
    const row = { id: a.id, start: r2(t), end: r2(t + d) };
    t += d;
    return row;
  });
}

/** Channel ka logo: setting wala (storage se), na khule to repo wala (brand/logo.*); kuch na ho to '' (Short bina logo ke) */
async function logoFile(dir, settings) {
  const url = settings.channel.logo_url;
  const file = path.join(dir, `brand_logo${/\.svg/i.test(url || '') ? '.svg' : '.png'}`);
  const got = url ? await downloadTo(url, file).then(() => true, () => false) : false;
  return got ? file : ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => fs.existsSync(f)) || '';
}

/** Render ka qadam: sirf Short. Wapas wahi "render" record jo lambi video ka hota hai (final_url khaali, shorts[0] = yeh Short). */
async function render(video, settings, onProgress = async () => {}, keepDir = false) {
  if ((video.audio?.lines || []).some((a) => !a.url)) throw new UserError('Is Short ki awaaz ki files Storage se hata di gayi hain, is liye yeh dobara nahi ban sakti. Is topic par nayi Short banayein.');
  // awaaz adhoori ho to bhi nahi: "ready" Short mein khamosh lines (lib/voice.js voiceGap)
  const gap = voiceGap(video);
  if (gap) throw new UserError(`Is Short ki awaaz poori nahi (${gap}), is liye render nahi hua — khamosh lines wali Short nahi banti. "Retry" dabayein: sirf baqi lines ki awaaz banegi.`, 409);
  const s0 = video.script;
  const fx = soloFx(video);
  const all = renderLines(video, fx); // script ki sab lines; kaun si rehti hain yeh awaaz ki safai ke baad tay hota hai
  const kept = (fit) => {
    if (fit.dropped.length) log(`short render: ${MAX_SEC} sec mein lane ke liye ${fit.dropped.length} line nikali (${fit.dropped.join(', ')})`);
    return fit.lines;
  };
  const segOf = (lines) => ({ title_roman: s0.title_working, hook: s0.hook || s0.title_working, from: lines[0].id, to: lines[lines.length - 1].id });
  const base = { kind: 'short', final_url: '', srt_url: '', chapters: '', intro_dur: 0, cold_dur: 0, captions: settings.video.captions, fx };

  if (MOCK && !F.available()) {
    log('short render: MOCK bina ffmpeg — nakli record');
    const lines = kept(fitLines(all)); // ffmpeg ke baghair safai nahi hoti: kachi lambai, lekin waqfe asli
    const seg = segOf(lines);
    const timeline = timesOf(lines);
    const dur = Math.round(timeline[timeline.length - 1].end + END_SEC);
    return { ...base, shorts: [{ url: '', duration: dur, title_roman: seg.title_roman, hook: seg.hook, lines: lines.map((l) => l.id) }], frames: [], duration: dur, size_mb: 0, timeline, music: '', music_credit: '', shots: 0, mock: true, lines: lines.length };
  }
  F.need();
  return withTmp(async (dir) => {
    await onProgress('download', 'clips aur awaaz');
    const fonts = await F.fonts();
    Object.assign(fonts, await R.fxFont(fonts));
    // Awaaz ka wohi sulook jo lambi video ke Shorts ko renderVideo se milta hai, har cheez ek hi dafa:
    //   prepare: files → awaaz ki safai (R.tidyVoice: siron ki khamoshi) → har line ke baad ka waqfa (R.setPauses) →
    //            tab faisla ke kaun si lines rehti hain;
    //   R.renderShort khud: aakhri boli hui line ke baad lamba waqfa (shortTail) aur music ek satah par (mixAudio).
    const assets = kept(await prepare(dir, all));
    // Rehne wali kisi boli jane wali line ki awaaz teen dafa dobara maangne par bhi na utre: Short nahi banti (13 lines
    // mein ek khamosh jumla sunne wale ko foran pata chalta hai). Awaaz record par mehfooz, "Retry" render se muft.
    // Lambi video do lines tak khamoshi ke saath banti hai (render.silent); Short ki hadd 0 (2026-12-15, doosri jaanch).
    R.voiceHoles(assets, { allow: 0, noun: 'Short' });
    log(R.pauseNote(assets));
    const seg = segOf(assets);
    if (assets.some((a) => !a.afile)) await F.run(['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-t', '2', ...F.ENC_MP3, 'silence.mp3'], dir);
    const mark = await R.logoMark(dir, await logoFile(dir, settings), 512);
    const music = settings.video.music === false ? null : await R.pickMusic(byId(video.idea?.category).mood, dir).catch((e) => (log('music', e.message), null));

    await onProgress('short', 'shots, captions aur logo');
    // end card: brand action ka akeli Short wala ("Subscribe zaroor karein"); na ho to renderShort ka purana saada card
    const shortEndFile = await R.fetchShortEnd(dir, settings.channel.short_end_solo_url, 'brand_short_end_solo.mp4');
    const brand = { name: settings.channel.name, captions: settings.video.captions, shortEndFile };
    const s = await R.renderShort(dir, { assets, timeline: [], seg, brand, logo: mark, fonts, index: 'solo', music: music?.file || null, endLine: END_LINE });
    const shown = assets.filter((a) => s.lines.includes(a.id));
    const timeline = timesOf(shown);
    const shots = shown.reduce((n, a) => n + R.splitShots(a.srcs, R.lineDur(a)).length, 0);

    // dashboard ke card ki tasveer: Short ka ek frame (end card se pehle)
    let frame = '';
    try {
      frame = await R.frameAt(dir, s.file, Math.max(0.5, (s.duration - END_SEC) * 0.35), 'frame_solo.jpg');
    } catch (e) {
      log('short frame', e.message);
    }

    // selftest: quiz ke lamhon ke frame (khane andar aate hue, sawal, ginti, jawab, sahi clip, us ke baad) — artifact mein
    if (keepDir) {
      let at = 0;
      const marks = [];
      for (const a of shown) {
        const D = R.lineDur(a);
        if (a.quizAsk) marks.push(['ask_in', at + 0.3], ['ask', at + Math.max(0.9, D - 0.4)]);
        if (a.stamp?.quiz) marks.push(['count', at + 1.3]);
        if (a.reveal) marks.push(['reveal', at + 0.6], ['answer', at + Math.min(D - 0.2, 2.3)], ['after', at + Math.min(D - 0.1, 4.2)]);
        at += D;
      }
      for (const [name, sec] of marks) await R.frameAt(dir, s.file, sec, `frame_quiz_${name}.jpg`).catch((e) => log('quiz frame', name, e.message.slice(0, 120)));
      if (marks.length) log(`selftest: quiz ke ${marks.length} frame — frame_quiz_*.jpg`);
    }

    await onProgress('upload', 'file storage par');
    const root = `videos/${video.id}`;
    const fresh = { version: true }; // wahi naam dobara: link par naya ?v= (browser purani file na dikhaye)
    const url = await putFile(`${root}/short-1.mp4`, `file:${path.join(dir, s.file)}`, 'video/mp4', fresh);
    const frames = frame ? [await putFile(`${root}/frame-0.jpg`, `file:${path.join(dir, frame)}`, 'image/jpeg', fresh)] : [];
    const size = (await fsp.stat(path.join(dir, s.file))).size;
    log(`short render: ${Math.round(s.duration)}s, ${(size / 1e6).toFixed(1)} MB, ${s.lines.length} lines, ${shots} shots, ${timeline.length ? fx.pops.filter((p) => s.lines.includes(p.line)).length : 0} bare number, music ${music ? `"${music.title}"` : 'nahi'}`);
    return {
      ...base,
      shorts: [{ url, duration: Math.round(s.duration), title_roman: seg.title_roman, hook: seg.hook, lines: s.lines }],
      frames, duration: Math.round(s.duration), size_mb: Math.round(size / 1e5) / 10, timeline, music: music?.title || '', music_credit: music?.credit || '', shots,
    };
  }, keepDir);
}

/* ----------------------------------------------------------------- seo */

const tagOf = (t) => {
  const w = String(t || '').replace(/^#+/, '').replace(/[^\p{L}\p{N}_]+/gu, '');
  return w ? `#${w}` : '';
};

/** AI ka jawab (ya khaali) → title, 2–4 lines, hashtags, tags. Jo na mile woh script se. */
function cleanSeo(d, video, settings) {
  const s = video.script;
  const ad = (t) => t;
  const title = cut(ad(String(d?.title || s.title_working || video.idea?.title_roman || 'Short').replace(/[<>]/g, '').replace(/\s*#\w+/g, '')), 60) || 'Short';
  const two = String(d?.description || '').replace(/[<>]/g, '').split(/\n+/).map((x) => x.replace(/#\w+/g, '').replace(/\s+/g, ' ').trim()).filter((x) => x && !/poori video|full video|link (in |mein )?description/i.test(x)).slice(0, 4).map((x) => cut(ad(x), 240));
  if (!two.length) two.push(cut(s.promise || s.lines[0]?.text_roman || title, 200));
  if (two.length < 2 && s.comment_question) two.push(cut(s.comment_question, 200));
  const animal = String(s.clipfit?.action?.animal || '').trim().split(/\s+/).pop(); // "egg-eating snake" → #Snake
  const tags = [...new Set(['#Shorts', ...(animal ? [tagOf(animal[0].toUpperCase() + animal.slice(1).toLowerCase())] : []), ...(Array.isArray(d?.hashtags) ? d.hashtags : []).map(tagOf).filter((t) => t && !/^#shorts?$/i.test(t))])];
  for (const t of [tagOf('AnimalFacts'), tagOf(settings.channel.name)]) if (tags.length < 3 && t && !tags.includes(t)) tags.push(t);
  return {
    title,
    text: two.join('\n'),
    hashtags: tags.slice(0, 5),
    tags: (Array.isArray(d?.tags) ? d.tags : []).map((t) => String(t).replace(/[<>#]/g, '').trim().slice(0, 40)).filter(Boolean).slice(0, 15),
    pinned_comment: String(ad(d?.pinned_comment || s.comment_question || '')).slice(0, 300),
  };
}

/**
 * The whole description (ready to paste): two lines + the shop links of the products used (only the owner's own
 * links, lib/shop.js, with the disclosure) + credits (licence terms) + hashtags.
 */
function describe(t, video, shopBlock = '') {
  const parts = [t.text];
  if (shopBlock) parts.push(shopBlock);
  const photos = video.visuals?.photo_credits || [];
  if (photos.length) parts.push(`Photos (Wikimedia Commons): ${photos.join(' · ').slice(0, 600)}`); // CC tasveerein: naam aur license lazmi
  const clips = require('../lib/seotext').clipCredits(video.visuals);
  if (clips.length) parts.push(`Clips (Wikimedia Commons):\n${clips.join('\n').slice(0, 1200)}`); // CC BY clips: naam, licence, link lazmi
  if (video.render?.music_credit) parts.push(video.render.music_credit); // CC BY: credit lazmi
  parts.push(t.hashtags.join(' '));
  return parts.filter(Boolean).join('\n').replace(/[<>]/g, '').slice(0, 4900);
}

/**
 * SEO ka qadam. Script wohi ho (dobara render, Replace clip) to pichhla title aur lines hi rehte hain — malik unhein
 * copy ya edit kar chuka ho sakta hai — sirf credits naye clips ke hisaab se badalte hain; aur description malik ne
 * khud badli ho to woh bhi waisi hi rehti hai. AI na chale to title aur lines script se (awaaz ban chuki hoti hai,
 * Short is wajah se nahi rukti). opts.redo ("Redo SEO"): naya title, description aur tags, script wahi ho tab bhi.
 */
async function seo(video, settings, opts = {}) {
  const key = keyOf(video.script.lines);
  const old = !opts.redo && video.seo?.kind === 'short' && video.seo.key === key && video.seo.titles?.[0] ? video.seo : null;
  let t;
  if (old) {
    t = { title: old.titles[old.chosen_title || 0] || old.titles[0], text: old.text || '', hashtags: old.hashtags || ['#Shorts'], tags: old.tags || [], pinned_comment: old.pinned_comment || '', main: old.main || '', searches: old.searches || [] };
    log('short seo: script wohi hai — pichhla title aur description rakhe, credits taza');
  } else {
    // log jo likhte hain us se title, tags aur description (lib/shortseo.js, malik 2026-12-29)
    const ask = async (prompt) => (await llmJson({ kind: 'shortseo', system: prompts.system(settings.channel), prompt, temperature: 0.7 })).data;
    const r = await require('../lib/shortseo').make(video, settings, { ask, io: opts.io });
    t = { ...cleanSeo(r.data, video, settings), main: r.main, searches: r.searches };
  }
  const shop = await Shop.forVideo(video).catch((e) => (log('short seo: shop links nahi aaye —', e.message), null));
  const auto = describe(t, video, shop?.block || '');
  const edited = old && old.description && old.auto_description && old.description !== old.auto_description;
  const description = edited ? old.description : auto;
  log(`short seo: "${t.title}"${t.main ? ` (search: "${t.main}")` : ''} | ${t.tags.length} tags | ${t.hashtags.join(' ')}`);
  return {
    kind: 'short', key,
    titles: [t.title], chosen_title: 0,
    text: t.text, description, auto_description: auto, main: t.main || '', searches: t.searches || [],
    tags: t.tags, hashtags: t.hashtags, playlist: '', pinned_comment: t.pinned_comment,
    thumbnails: [], chosen_thumb: 0,
    shorts: [{ title: t.title, description }], // lambi video ke Shorts jaisa joda (video ke page ka "Shorts" hissa yahi parhta hai); asal = titles[0] aur description
    end_tease: '',
    shop: shop ? { used: shop.used, missing: shop.missing, pk_only: shop.pk_only || [] } : { used: [], missing: [], pk_only: [] },
  };
}

module.exports = { research, writeScript, writeOwn, addQuiz, QUIZ_ID, render, seo, shape, cleanSeo, describe, fitLines, trimLong, prepare, soloFx, renderLines, WORDS, END_LINE, MAX_SEC };
