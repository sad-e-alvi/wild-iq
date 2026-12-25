'use strict';
/**
 * fx.js — video ke andar ki teen khaas cheezein. Malik, 2026-12-09: "kuch aisa special ho ke log hamari video dekhen".
 *   1) Shuru mein sawal (cold open): video ki pehli line logo wale intro se PEHLE chalti hai, us ka sawal screen par bara.
 *   2) "SACH ya AFSANA" ki mohar — SIRF "Islamic Myths vs Facts" (myths_facts) ki video mein (Sad e Alvi, 2026-12-18):
 *      har parkhi hui baat ke aakhir mein 3 second ka waqfa — jis baat ko parkha gaya woh likhi aati hai, phir mohar.
 *      Baqi har video mein koi mohar nahi (na AI se poochi jati hai, na AI ki di hui li jati hai).
 *   3) Bare number: jab awaaz koi number, saal ya tareekh bole to woh usi lamhe screen par bara likha aata hai — ayat,
 *      hadith aur naam ke card wali line par nahi (un ka apna card hai).
 *   4) Fehrist (malik, 2026-12-14: "5 haunted places… batana chahiye no 1 phir no 2 phir 3"): ginti wali video mein har
 *      cheez ke elaan wali line par number ka card ("01 · KOT DIJI FORT") aur jab tak us ki baat ho kone mein "1/5 · NAAM".
 *      Awaaz mein "Number aik: …" script likhne wala bolta hai (prompts.js listPlan / listWrite); yahan sirf screen.
 *      Card sirf wahin jahan number BOLA gaya ho: kaun si line kis number par hai yeh script ki elaan wali lines batati
 *      hain (lib/list.js spokenList), AI sirf naam deta hai. Ginti adhoori / ghalat ho to koi card nahi.
 * Awaaz dobara nahi banti: sab kuch bani hui narration ke upar render ke qadam mein lagta hai.
 *
 * planFx: ek AI sawal poori narration aur research parh kar naqsha deta hai. AI na chale to seedhe qaide (rulesFx):
 * pehli line cold open (bina bare lafzon ke), script ke "card" number, koi mohar nahi — mohar ka faisla sirf research
 * dekh kar hota hai, andaze se kabhi nahi.
 * applyFx: naqshe ko render ki lines par rakhta hai (cold / big / pop) aur mohar ke waqfe ki line beech mein daalta hai.
 * Shakal aur waqt: captions.js fxEvents. Mohar ki awaaz: render.js stampSound.
 */
const crypto = require('crypto');
const { llmJson } = require('./llm');
const prompts = require('./prompts');
const { log, within } = require('./core');
const { STAMP_DUR, ITEM_HIT } = require('./captions');
const { announced, spokenList } = require('./list');
const { byId } = require('./categories');

// ayat / hadith / naam ka card wali line: us par bara number nahi (apna card), aur mohar ka faisla bhi nahi
const OWN_CARD = new Set(['ayah', 'hadith', 'name']);
const ownCard = (l) => OWN_CARD.has(l?.visual?.type);

// Naqshe ka tareeqa: badle to har video ka purana naqsha dobara banta hai (mohar ke faisle aur number badal sakte hain),
// is liye fehrist ke liye NAHI badla: purane naqshe mein items nahi hote (applyFx = koi card nahi), aur purani videos
// mein bola hua elaan nahi, to naya naqsha bhi un par card nahi banata.
const FX_V = 1;
const NO_STAMP = new Set(['hook', 'intro', 'cta', 'outro']);
const COLD_MIN = 3.5; // pehli line is se chhoti ho (sec) to doosri line bhi logo se pehle
// AI ke naqshe ka intezar (2026-12-15 ki pre-flight jaanch): Gemini ke bure ghante mein yeh sawal (bade models pehle)
// 20–40 minute leta aur render awaaz ke baad hota hai — GitHub 150 minute par job kaat deta. Had ke baad seedhe qaide.
// 15 minute: teen bade models latkein to lite model ka jawab ~10 minute baad aata hai, woh rehta hai.
const FX_WAIT = 15 * 60e3;
const QUIZ_WAIT = 3; // quiz ke sawal ke baad ulti ginti ka waqfa (sec): awaaz nahi, 3-2-1 (captions.js quizCard)
const ITEM_END = new Set(['hook', 'intro', 'outro']); // fehrist: in hisson par aakhri cheez ka kone wala tag khatam

// Screen ki likhai sirf ASCII (Anton + libass). Pehle zer-zabar wale huroof apne saade harf banein ("Réunion" → "Reunion",
// "Muñecas" → "Munecas") aur terhe quotes / lambi dash seedhe; jo phir bhi ASCII na ho woh khaali jagah.
const PLAIN = { ø: 'o', Ø: 'O', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' };
// (regex code points se bante hain taake is file mein na-nazar aane wale huroof na hon)
const charClass = (...codes) => new RegExp(`[${codes.map((c) => (Array.isArray(c) ? `${String.fromCodePoint(c[0])}-${String.fromCodePoint(c[1])}` : String.fromCodePoint(c))).join('')}]`, 'g');
const QUOTE1 = charClass(0x2018, 0x2019, 0x201a, 0x02bc, 0x2032); // terhe ikehre quote, apostrophe, prime
const QUOTE2 = charClass(0x201c, 0x201d, 0x201e, 0x2033); // terhe dohre quote
const DASHES = charClass([0x2010, 0x2015], 0x2212); // hyphen se lambi dash tak, aur minus ka nishan
const ascii = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(QUOTE1, "'")
    .replace(QUOTE2, '"')
    .replace(DASHES, '-')
    .replace(/[øØßæÆœŒłŁđĐı]/g, (c) => PLAIN[c]);
const latin = (s, max) => ascii(s).replace(/[^\x20-\x7E]/g, ' ').replace(/[{}\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const upper = (s, max) => latin(s, max).toUpperCase();
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Script badli ya nahi: lines ke lafzon ka nishan (wahi script = wahi naqsha, dobara render par mohar na badle) */
function keyOf(lines) {
  return crypto.createHash('sha1').update(lines.map((l) => `${l.id}|${l.section}|${l.text_roman}|${l.visual?.card || l.visual?.name || ''}`).join('\n')).digest('hex').slice(0, 12);
}

/** Line ke kis hisse par (0–1) yeh lafz bole jate hain; na milein to null */
function shareOf(text, say) {
  const t = norm(text);
  const s = norm(say);
  if (!t || !s) return null;
  let i = t.indexOf(s);
  if (i < 0) {
    const w = s.split(' ');
    if (w.length > 1) i = t.indexOf(w.slice(0, 2).join(' '));
    if (i < 0 && w[0].length >= 4) i = t.indexOf(w[0]);
  }
  return i < 0 ? null : Math.round((i / t.length) * 100) / 100;
}

/** Script ka "card" ("2500 BCE", "1785 - 1795", "JULY 2015") → { num, unit } ya { text } */
function cardPop(card) {
  const c = upper(card, 28);
  if (!c) return null;
  const m = /^([\d.,]+(?:\s*[-X]\s*[\d.,]+)?)\s*([A-Z][A-Z .'-]{0,15})?$/.exec(c);
  return m ? { num: m[1].replace(/\s+/g, ''), unit: (m[2] || '').trim() } : { text: c };
}

/** Kahani (hisse) ki aakhri line: is line se aage jab tak section wahi rahe */
function lastOfStory(lines, i) {
  let j = i;
  while (j + 1 < lines.length && lines[j + 1].section === lines[i].section) j++;
  return lines[j];
}

/** AI ka jawab saaf: sirf woh jo script ki asli lines par theek baithta hai. myths: "Islamic Myths vs Facts" ki video (sirf usi mein mohar) */
function cleanFx(d, lines, { myths = false } = {}) {
  const at = new Map(lines.map((l, i) => [l.id, i]));
  const cold = upper(d?.cold_text, 64);
  const numbers = [];
  for (const x of Array.isArray(d?.numbers) ? d.numbers : []) {
    const i = at.get(String(x?.line || '').trim());
    const num = upper(x?.num, 13).replace(/\s*-\s*/g, '-');
    if (i === undefined || ownCard(lines[i]) || !/\d/.test(num) || num.length > 12 || numbers.some((n) => n.line === lines[i].id)) continue;
    numbers.push({ line: lines[i].id, num, unit: upper(x?.unit, 14), share: shareOf(lines[i].text_roman, x?.say) });
  }
  const stamps = [];
  for (const x of myths && Array.isArray(d?.stamps) ? d.stamps : []) {
    const i = at.get(String(x?.line || '').trim());
    const verdict = String(x?.verdict || '').toLowerCase().trim();
    const claim = upper(x?.claim, 40);
    if (i === undefined || NO_STAMP.has(lines[i].section) || !['sach', 'afsana'].includes(verdict) || claim.length < 3) continue;
    const after = lastOfStory(lines, i).id; // mohar hamesha kahani ke aakhir mein, beech mein nahi
    if (stamps.some((s) => s.after === after) || stamps.length >= 7) continue;
    stamps.push({ after, claim, verdict, why: latin(x?.why, 160) });
  }
  return { cold_text: cold.split(' ').length >= 2 ? cold : '', numbers, stamps, items: itemNames(d?.items, lines) };
}

/* ------------------------------------------------------------ fehrist (ginti wali video) */

/** Naam lafz ke beech se na kate: max huroof tak, pichhle poore lafz par */
function cutWords(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const sp = cut.lastIndexOf(' ');
  return (sp >= 6 ? cut.slice(0, sp) : s.slice(0, max)).trim();
}

/**
 * AI ke diye hue naam, saaf: [{ line, n, name, sub }] (name Latin bare huroof, 28 tak; sub 24 tak). Yeh sirf card par
 * LIKHNE ke liye hain: kaun si line kis number par hai, yeh AI se nahi poochha jata — script ki elaan wali lines batati
 * hain (listItems). Is liye yahan ginti ki koi jaanch nahi.
 */
function itemNames(list, lines) {
  const ids = new Set(lines.map((l) => l.id));
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const line = String(x?.line || '').trim();
    const name = cutWords(upper(x?.name, 60), 28);
    if (!ids.has(line) || name.length < 2 || out.some((o) => o.line === line)) continue;
    const sub = cutWords(upper(x?.sub, 40), 24);
    out.push({ line, n: Number.isInteger(Number(x?.n)) ? Number(x.n) : 0, name, sub: sub === name ? '' : sub });
  }
  return out;
}

/**
 * Fehrist ki cheezein: [{ line, n, name, sub }]. line aur n script ki boli hui ginti se (lib/list.js spokenList: har
 * elaan pehchana gaya, 1 se N tak tarteeb mein, 3 se 10 cheezein, koi elaan hook / ikhtitam mein nahi) — poori ginti
 * theek na ho to khaali, AI ne kuch bhi kaha ho. Naam: us line ke liye AI ka diya hua (us ka number bole hue number se
 * alag ho to nahi), warna visuals ka mauzu (elaan wali line ya agli do lines), warna elaan ke apne lafz.
 */
function listItems(lines, names = [], subjectOf = () => '') {
  return spokenList(lines).items.map((it) => {
    const i = lines.findIndex((l) => l.id === it.line);
    const ai = names.find((x) => x.line === it.line && (!x.n || x.n === it.n));
    if (ai) return { line: it.line, n: it.n, name: ai.name, sub: ai.sub };
    let subject = '';
    for (let j = i; !subject && j <= i + 2 && lines[j] && (j === i || !announced(lines[j])); j++) subject = subjectOf(lines[j].id);
    return { line: it.line, n: it.n, name: cutWords(upper(subject || it.rest, 60), 28), sub: '' };
  });
}

/**
 * Number card ki halki awaaz: narm si "hawa" jo ITEM_HIT par ek dheemi dhamak + halke thappe par khatam hoti hai
 * (thappa is liye ke phone ke chhote speaker gehri dhamak nahi bajate). Mohar wali awaaz (render.js stampSound) hi ka
 * narm roop: dhamak aur thappa us se ~11 dB halke, tez click nahi — bolne wali awaaz se neeche, bola hua naam saaf rahe.
 * Yahan sirf naqsha hai (ffmpeg ke sources + filter graph, sab wohi filter jo stampSound mein chal chuke hain):
 * chalata render.js itemSounds hai (elaan wali line ki awaaz ke neeche mila kar), jaanchta tools/check.js.
 */
function itemSoundSpec() {
  const hit = Math.round(ITEM_HIT * 1000);
  const dur = 1.2;
  const fit = `apad,atrim=0:${dur.toFixed(3)}`;
  return {
    dur: dur.toFixed(3),
    inputs: [
      'aevalsrc=0.9*sin(2*PI*(52+46*exp(-14*t))*t)*exp(-6*t):s=44100:d=0.9', // gehri dhamak
      'anoisesrc=d=0.3:c=brown:r=44100:a=0.9', // thappa
      `anoisesrc=d=${(ITEM_HIT + 0.06).toFixed(2)}:c=white:r=44100:a=0.5`, // hawa
    ],
    graph: [
      `[0:a]lowpass=f=300,adelay=${hit},volume=0.14,${fit}[s0]`,
      `[1:a]lowpass=f=1200,afade=t=out:st=0.02:d=0.2:curve=exp,adelay=${hit},volume=0.12,${fit}[s1]`,
      `[2:a]highpass=f=300,lowpass=f=1400,afade=t=in:st=0:d=${ITEM_HIT.toFixed(2)},afade=t=out:st=${ITEM_HIT.toFixed(2)}:d=0.05,volume=0.4,${fit}[s2]`,
      '[s0][s1][s2]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.9,aformat=sample_rates=44100:channel_layouts=stereo[a]',
    ].join(';'),
    // elaan wali line ki awaaz [0] + yeh awaaz [1]: lambai awaaz wali hi rehti hai
    mix: '[0:a]aformat=sample_rates=44100:channel_layouts=stereo[v];[1:a]aformat=sample_rates=44100:channel_layouts=stereo[s];[v][s]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[a]',
  };
}

/**
 * Card ki halki awaaz har elaan wali line (a.item) ki apni awaaz ke neeche milao: lambai wohi rehti hai, is liye
 * Shorts mein bhi saath jati hai. run(args) = ffmpeg chalane wala (render.js itemSounds deta hai), encA = awaaz ka
 * encoder. Kabhi ghalti nahi phenkta: jis line par na bane woh sirf apni awaaz ke saath rehti hai, aur log mein wohi
 * likha jata hai jo sach mein hua (kitne card par lagi, kitne par nahi). Wapas { done, failed }.
 */
async function addItemSounds(assets, run, encA = []) {
  const list = (assets || []).filter((a) => a.item && a.afile && !a.stamp); // stamp: N- wala card apni awaaz ke saath hai
  if (!list.length) return { done: 0, failed: 0 };
  const spec = itemSoundSpec();
  try {
    await run([...spec.inputs.flatMap((x) => ['-f', 'lavfi', '-i', x]), '-filter_complex', spec.graph, '-map', '[a]', '-t', spec.dur, ...encA, 'item.m4a']);
  } catch (e) {
    log(`render: fehrist ke card ki awaaz nahi bani (${String(e.message).slice(0, 200)}) — ${list.length} card bina awaaz ke`);
    return { done: 0, failed: list.length };
  }
  let done = 0;
  let why = '';
  for (const a of list) {
    const out = `item_${a.id}.wav`;
    try {
      await run(['-i', a.afile, '-i', 'item.m4a', '-filter_complex', spec.mix, '-map', '[a]', '-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2', out]);
      a.afile = out;
      done++;
    } catch (e) {
      why = why || String(e.message).slice(0, 160);
    }
  }
  const failed = list.length - done;
  log(failed ? `render: fehrist ke ${list.length} number card mein se ${done} par halki awaaz, ${failed} par nahi lagi (${why})` : `render: fehrist ke ${list.length} number card par halki awaaz`);
  return { done, failed };
}

/** Logo se pehle chalne wali lines: pehli line; bohat chhoti ho to doosri bhi (dono ek hi hisse ki) */
function coldLines(lines, durOf) {
  if (lines.length < 4) return [];
  const out = [lines[0].id];
  if ((durOf(lines[0].id) || 0) < COLD_MIN && lines[1].section === lines[0].section) out.push(lines[1].id);
  return out;
}

/**
 * Naqsha: { v, key, by: 'ai'|'rules', cold: { lines, text }, pops: [{ line, num, unit, share } | { line, text, share }],
 * stamps: [{ after, claim, verdict, why }], items?: [{ line, n, name, sub }] } — items sirf jab fehrist bani: aam video
 * ka naqsha harf ba harf pehle jaisa (items ke baghair).
 * items (fehrist): sirf script ki boli hui ginti se (listItems; AI sirf naam deta hai, subjectOf = line ka asli mauzu,
 * visuals se); ginti wali video na ho, ya ginti adhoori ho, to khaali. Purane naqshe (is kaam se pehle ke) mein
 * items hota hi nahi. Shakal na badlein: thumbnails ka kaam (branch feat/thumbs-multi ka steps/seo.js) video ke record
 * se render.fx.items isi shakal mein parhta hai (is file ko nahi bulata; naam khaali bhi ho sakta hai).
 */
function buildPlan(lines, ai, durOf, key, subjectOf) {
  const cold = { lines: coldLines(lines, durOf), text: ai?.cold_text || '' };
  let items = listItems(lines, ai?.items, subjectOf);
  if (items.some((x) => cold.lines.includes(x.line))) items = []; // logo se pehle wali lines par card nahi ban sakta
  const pops = [];
  for (const l of lines) {
    if (cold.text && l.id === cold.lines[0]) continue; // bare sawal ke saath number nahi: ek waqt mein ek cheez
    if (items.some((x) => x.line === l.id)) continue; // number card apni line par akela
    if (l.quiz || lines[lines.indexOf(l) - 1]?.quiz) continue; // quiz ka card aur jawab apni line par akele
    const n = ai?.numbers.find((x) => x.line === l.id);
    const c = n || ownCard(l) ? null : cardPop(l.visual?.card);
    if (n) pops.push(n);
    else if (c) pops.push({ line: l.id, ...c, share: null });
  }
  const stamps = (ai?.stamps || []).filter((s) => !cold.lines.includes(s.after));
  // items sirf fehrist wali video ke naqshe mein: aam video ka render.fx harf ba harf wohi jo is kaam se pehle tha
  return { v: FX_V, key, by: ai ? 'ai' : 'rules', cold, pops, stamps, ...(items.length ? { items } : {}) };
}

/**
 * Video ka naqsha. Script wohi ho aur pichhla naqsha AI ka ho to wohi (dobara render / Replace clip par mohar na badle).
 * AI ka intezar zyada se zyada FX_WAIT; phir seedhe qaide (by: 'rules' — agla render AI se dobara poochta hai).
 * llm, wait: sirf tools/check.js ke liye.
 */
async function planFx(video, settings, { llm = llmJson, wait = FX_WAIT } = {}) {
  const lines = video.script?.lines || [];
  const key = keyOf(lines);
  const old = video.render?.fx;
  if (old?.v === FX_V && old.key === key && old.by === 'ai') {
    log(`fx: pichhla naqsha (script wohi hai) — ${summary(old)}`);
    return old;
  }
  const durs = new Map((video.audio?.lines || []).map((a) => [a.id, a.dur]));
  const myths = Boolean(byId(video.idea?.category).myths) || video.script?.segment === 'myth'; // "Myth or Fact?" segment: har video mein mohar
  let ai = null;
  try {
    const { data } = await within(wait, llm({ kind: 'fx', quality: true, system: prompts.system(settings.channel), prompt: prompts.fx({ title: video.script?.title_working || video.idea?.title_roman, research: video.research, lines, myths }), temperature: 0.3 }), 'fx ka sawal');
    ai = cleanFx(data, lines, { myths });
  } catch (e) {
    log(`fx: AI se naqsha nahi bana (${String(e.message).slice(0, 200)}) — seedhe qaide: pehli line shuru mein, script ke card number, mohar nahi`);
  }
  const subject = new Map((video.visuals?.lines || []).map((v) => [v.id, v.subject || '']));
  const plan = buildPlan(lines, ai, (id) => durs.get(id), key, (id) => subject.get(id) || '');
  log(`fx: ${summary(plan)}`);
  for (const s of plan.stamps) log(`fx mohar: ${s.after} ke baad "${s.claim}" → ${s.verdict.toUpperCase()} — ${s.why}`);
  for (const it of plan.items || []) log(`fx fehrist: ${it.n}/${plan.items.length} ${it.line} "${it.name}"${it.sub ? ` (${it.sub})` : ''}`);
  // card nahi bane to ek line mein wajah — sirf tab jab script ne waqai ginne ki koshish ki ho (sikhayi hui shakal ke do
  // ya zyada elaan) ya AI ne fehrist di ho; aam video ka akela "Number ek dushman …" jumla log mein shor nahi karta
  const spoken = spokenList(lines);
  if (spoken.why && (spoken.clean >= 2 || ai?.items?.length)) log(`fx fehrist: number card nahi banenge — ${spoken.why}`);
  else if (spoken.items.length && !plan.items?.length) log('fx fehrist: number card nahi banenge — pehla elaan logo se pehle wali line par hai');
  else if (!spoken.shaped && ai?.items?.length) log(`fx fehrist: AI ne ${ai.items.length} cheezein di lekin awaaz mein koi "Number …" elaan nahi — card sirf bole hue number par bante hain`);
  return plan;
}

const summary = (p) => `shuru mein ${p.cold.lines.join('+') || 'kuch nahi'}${p.cold.text ? ` "${p.cold.text}"` : ''} | ${p.pops.length} number | ${p.stamps.length} mohar | fehrist ${p.items?.length || 'nahi'} (${p.by})`;

/**
 * Naqsha render ki lines par: shuru ki lines cold, pehli par bara sawal (big), number wali par pop, aur mohar wali line
 * ke baad waqfe ki ek line (stamp; awaaz ki jagah mohar ki dhamak, tasveer pichhli line wali).
 * Fehrist: elaan wali line par item (number card; us line par pop nahi), aur us line se agli cheez ke elaan tak har
 * line par tag (kone ka "1/5 · NAAM") — subscribe wali line par nahi, aur hook / taaruf / ikhtitam aate hi khatam.
 * Mohar ke waqfe par bhi tag rehta hai: mohar beech mein lagti hai, tag kone mein, dono takrate nahi.
 */
/**
 * Har janwar ke hisse ka naam, chapters se (malik 2026-12-24, a8d5: "pta ni chal rha abhi kis animal ki bat ho rhi"):
 * Map(section → { n, name }). Sirf body1, body2 … aur climax (fehrist ki aakhri cheez wahan hoti hai; a8d5 ki 8vin be-naam reh gayi thi); 3 se kam hon to khaali. Chapter ka naam plan se aata hai
 * ("3. The Mouse"), is liye awaaz ki ginti toot jaye to bhi yeh theek rehta hai.
 */
function sectionNames(script) {
  const lines = script?.lines || [];
  const secOf = new Map(lines.map((l) => [l.id, String(l.section || '')]));
  const by = new Map();
  for (const c of script?.chapters || []) {
    const sec = secOf.get(c.line);
    const name = cutWords(upper(String(c.label || '').replace(/^\s*#?\d{1,2}\s*[.):\-]\s*/, ''), 60), 28);
    if (sec && /^(body|climax)/i.test(sec) && name.length >= 2 && !by.has(sec)) by.set(sec, name);
  }
  if (by.size < 3) return new Map();
  return new Map([...by].map(([sec, name], k) => [sec, { n: k + 1, name }]));
}
const GUESS = 'GUESS THE ANIMAL';
// Naye janwar ka poori screen wala card (malik 2026-12-24: "dusry animal ki uper phly pura screen pr kch aye"): itne sec
const NEXT_HOLD = 2.6;

/** names: sectionNames (lambi video). Kone mein har line par janwar ka naam; "Guess the Animal" mein jawab ke BAAD */
function applyFx(lines, plan, { names = new Map() } = {}) {
  if (!plan) return lines;
  const guess = new Map(); // section → us line ka index jis se naam dikh sakta hai (quiz ka jawab)
  lines.forEach((l, i) => {
    if (l.quiz && l.quiz.head === GUESS && lines[i + 1] && !lines[i + 1].quiz) guess.set(l.section, i + 1);
  });
  const cold = new Set(plan.cold?.lines || []);
  const pops = new Map((plan.pops || []).map((p) => [p.line, p]));
  const stamps = new Map((plan.stamps || []).map((s) => [s.after, s]));
  const items = new Map((plan.items || []).map((x) => [x.line, x]));
  const total = items.size || names.size;
  let cur = null; // fehrist ki woh cheez jis ki abhi baat ho rahi hai
  const out = [];
  let lead = true; // cold sirf shuru ki lagataar lines
  let reveal = null; // pichhle quiz ka jawab: agli bolne wali line ke shuru mein
  const opened = new Set(); // jin hisson ka card aa chuka
  lines.forEach((l, i) => {
    const row = { ...l };
    lead = lead && cold.has(l.id);
    if (lead) row.cold = true;
    if (lead && i === 0 && plan.cold.text) row.big = plan.cold.text;
    const it = lead ? null : items.get(l.id);
    if (it) cur = it;
    else if (cur && ITEM_END.has(l.section)) cur = null;
    const sec = names.get(l.section);
    const hidden = guess.has(l.section) && i < guess.get(l.section);
    if (it) row.item = { n: it.n, total, name: hidden ? GUESS : it.name, sub: hidden ? '' : it.sub || '', ...(sec ? { full: true, ...(hidden ? { hide: true } : {}) } : {}) };
    // naya janwar: "Number four: …" bola jaye to card usi line par poori screen ka; na bola jaye to line se pehle apna
    // khamosh waqfa (N-<id>, awaaz render.js nextSound)
    if (sec && !lead && !opened.has(l.section)) {
      opened.add(l.section);
      if (!items.size) out.push({ id: `N-${l.id}`, section: l.section, mood: l.mood, text_ur: '', text_roman: '', stamp: { next: true }, hold: NEXT_HOLD, shots: [], item: { n: sec.n, total, name: hidden ? GUESS : sec.name, sub: '', full: true, ...(hidden ? { hide: true } : {}) } });
    }
    // naam: chapter ka (janwar ka asal naam), warna elaan wala. Ginti hamesha bole hue number se, na ho to hisse ki tarteeb se
    const about = items.size ? cur && { n: cur.n, name: sec?.name || cur.name } : sec;
    if (about && !lead && l.section !== 'cta') row.tag = { n: about.n, total, name: hidden ? GUESS : about.name };
    const p = pops.get(l.id);
    if (p && !row.big && !row.item) row.pop = p.num ? { num: p.num, unit: p.unit || '', share: p.share } : { text: p.text, share: p.share };
    if (reveal && !lead) {
      row.reveal = reveal;
      delete row.pop;
    }
    reveal = null;
    out.push(row);
    // quiz: sawal wali line ke baad 3 second ki ulti ginti (awaaz nahi, tasveer wahi), jawab agli line par
    const qz = !lead && l.quiz && lines[i + 1] && !lines[i + 1].quiz ? l.quiz : null;
    if (qz) {
      delete row.pop;
      row.quizAsk = qz;
      out.push({ id: `Q-${l.id}`, section: l.section, mood: l.mood, text_ur: '', text_roman: '', stamp: { quiz: qz }, hold: QUIZ_WAIT, shots: [], ...(row.tag ? { tag: row.tag } : {}) });
      reveal = qz;
      return;
    }
    const s = stamps.get(l.id);
    if (s && !lead) out.push({ id: `S-${l.id}`, section: l.section, mood: l.mood, text_ur: '', text_roman: '', stamp: { claim: s.claim, verdict: s.verdict }, hold: STAMP_DUR, shots: [], ...(row.tag ? { tag: row.tag } : {}) });
  });
  return out;
}

module.exports = { QUIZ_WAIT, planFx, applyFx, sectionNames, cleanFx, itemNames, listItems, buildPlan, coldLines, cardPop, shareOf, keyOf, itemSoundSpec, addItemSounds, FX_V };
